-- The Trip with the id `id`, and how much is stored with it: one row, or none when no Trip has
-- that id (a mistyped one, or an erased Trip). A blocked Trip is found too, with `blocked`
-- true. `owner` and `accounts` are the verified emails of its Owner and of every Account in it,
-- to check who a request about the Trip comes from. With `token`, the part of an Invitation's
-- link after `#`, `invitation` is the Participant a live Invitation to this Trip with that token
-- is for, or empty: holding the link shows the requester may ask about the Trip.
--
--   psql -U postgres -d owe_yeah -v id=<id> < find.sql
--   psql -U postgres -d owe_yeah -v id=<id> -v token=<token> < find.sql
\if :{?token}
\else
\set token ''
\endif
\x on
SELECT
  t.id,
  t.name,
  t.currency,
  t.blocked_at IS NOT NULL AS blocked,
  t.created_at,
  t.updated_at,
  (SELECT a.email
   FROM participants p JOIN accounts a ON a.id = p.account_id
   WHERE p.trip_id = t.id AND p.role = 'owner') AS owner,
  (SELECT string_agg(a.email, ', ' ORDER BY p.joined_at)
   FROM participants p JOIN accounts a ON a.id = p.account_id
   WHERE p.trip_id = t.id) AS accounts,
  (SELECT p.name
   FROM invitations i JOIN participants p ON p.id = i.participant_id
   WHERE i.trip_id = t.id
     AND i.token_hash = encode(sha256(convert_to(btrim(:'token'), 'UTF8')), 'hex')) AS invitation,
  (SELECT count(*) FROM participants p WHERE p.trip_id = t.id) AS participants,
  (SELECT count(*) FROM expenses e WHERE e.trip_id = t.id) AS expenses,
  (SELECT count(*) FROM revisions r WHERE r.trip_id = t.id) AS revisions,
  (SELECT count(*) FROM invitations i WHERE i.trip_id = t.id) AS invitations,
  (SELECT count(*) FROM reminders m WHERE m.trip_id = t.id) AS reminders,
  (SELECT count(*) FROM notification_subscriptions s WHERE s.trip_id = t.id) AS notification_subscriptions
FROM trips t
WHERE t.id = :'id';
