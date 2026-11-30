-- Erases the Account with the email `email`, and whatever else is stored about that email, so
-- it also serves an email with no Account: the Account with its sessions and their
-- notification subscriptions, the email's Allowlist entry, and the email on any Invitation,
-- whose link then only shows its Trip read-only.
--
-- In every Trip the Account is in, its Participant stays, with its name, Expenses and History,
-- as one without an Account, as on leaving: the other Participants' Balances rely on it. A Trip
-- the Account owns passes to the Admin who joined it earliest, else to the Account that joined
-- it earliest. A Trip with no other Account is erased, with everything stored with it, as
-- erase.sql does.
--
--   psql -U postgres -d owe_yeah -v email=<email> < erase-account.sql
--
-- Says what it did, Trip by Trip. Otherwise it erases nothing and fails with the reason:
-- nothing is stored about the email, or a table with a trip_id isn't deleted with the Trip
-- (no foreign key to trips ON DELETE CASCADE: fix the schema first). The checks and the
-- changes are one statement, so one transaction.
\set ON_ERROR_STOP on
SET erase.email = :'email';

DO $$
DECLARE
  erased_email text := lower(btrim(current_setting('erase.email')));
  erased_account uuid;
  membership record;
  successor uuid;
  holders text[];
  uncovered text;
  holder text;
  left_over boolean;
  cleared integer;
  anything boolean := false;
BEGIN
  -- As erase.sql: every table that holds rows of a Trip keeps its id in trip_id, and goes with
  -- the Trip.
  SELECT array_agg(table_name::text ORDER BY table_name) INTO holders
  FROM information_schema.columns
  WHERE table_schema = 'public' AND column_name = 'trip_id';

  SELECT string_agg(h, ', ') INTO uncovered
  FROM unnest(holders) AS h
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_constraint k
    JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
    WHERE k.contype = 'f'
      AND k.conrelid = format('public.%I', h)::regclass
      AND k.confrelid = 'public.trips'::regclass
      AND k.confdeltype = 'c'
      AND a.attname = 'trip_id'
  );
  IF uncovered IS NOT NULL THEN
    RAISE EXCEPTION 'Nothing erased: % would keep rows of a Trip (no ON DELETE CASCADE from trips)', uncovered;
  END IF;

  SELECT id INTO erased_account FROM accounts WHERE email = erased_email;
  IF erased_account IS NOT NULL THEN
    anything := true;
    FOR membership IN
      SELECT p.id, p.trip_id, p.role
      FROM participants p
      WHERE p.account_id = erased_account
      ORDER BY p.trip_id
    LOOP
      -- As the server does before any change of a Trip's people.
      PERFORM 1 FROM trips WHERE id = membership.trip_id FOR UPDATE;
      UPDATE participants
      SET account_id = NULL, role = NULL, joined_at = NULL, updated_at = now()
      WHERE id = membership.id;

      IF membership.role = 'owner' THEN
        -- The Owner has just let go, so any role left is an Admin's.
        SELECT id INTO successor
        FROM participants
        WHERE trip_id = membership.trip_id AND account_id IS NOT NULL
        ORDER BY role IS NULL, joined_at, id
        LIMIT 1;

        IF successor IS NULL THEN
          DELETE FROM trips WHERE id = membership.trip_id;
          FOREACH holder IN ARRAY holders LOOP
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE trip_id = $1)', holder)
              INTO left_over USING membership.trip_id;
            IF left_over THEN
              RAISE EXCEPTION 'Nothing erased: % still holds rows of Trip %', holder, membership.trip_id;
            END IF;
          END LOOP;
          RAISE NOTICE 'Erased Trip %: it had no other Account', membership.trip_id;
          CONTINUE;
        END IF;

        UPDATE participants SET role = 'owner', updated_at = now() WHERE id = successor;
        RAISE NOTICE 'Left Trip %, now owned by Participant %', membership.trip_id, successor;
      ELSE
        RAISE NOTICE 'Left Trip %', membership.trip_id;
      END IF;

      -- So every device's next pull brings the Trip's people as they are.
      UPDATE trips SET version = version + 1, updated_at = now() WHERE id = membership.trip_id;
    END LOOP;

    DELETE FROM accounts WHERE id = erased_account;
    RAISE NOTICE 'Erased Account %, with its sessions and notification subscriptions', erased_account;
  END IF;

  DELETE FROM allowlist WHERE email = erased_email;
  IF FOUND THEN
    anything := true;
    RAISE NOTICE 'Erased the Allowlist entry';
  END IF;

  UPDATE invitations SET email = NULL WHERE email = erased_email;
  GET DIAGNOSTICS cleared = ROW_COUNT;
  IF cleared > 0 THEN
    anything := true;
    RAISE NOTICE 'Cleared the email from % Invitation(s)', cleared;
  END IF;

  IF NOT anything THEN
    RAISE EXCEPTION 'Nothing erased: no Account, Allowlist entry or Invitation has this email';
  END IF;
END
$$;
