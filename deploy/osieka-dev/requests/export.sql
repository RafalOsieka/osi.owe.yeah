-- Everything stored about the Trip with the id `id`, blocked or not, or about the email
-- `email` (given both, the email), as one JSON document.
--
--   psql -U postgres -d owe_yeah -At -v id=<id> < export.sql > trip.json
--   psql -U postgres -d owe_yeah -At -v email=<email> < export.sql > account.json
--
-- A Trip's export holds its Participants (each names its Account by id only, with its role),
-- Expenses, Revisions, changes, live Invitations, Reminders and notification subscriptions; no
-- output when no Trip has the id. An email's export holds its Account, the Account's sessions,
-- its notification subscriptions, every Trip it is in, as a Trip's export, and the email's
-- Allowlist entry and pending Invitations; `account` is null when no Account has the email.
--
-- Left out of both: every token hash; the emails of Accounts and Invitations, but the
-- requester's own; and each subscription's endpoint and keys, which would let the reader push
-- to the browser of whoever subscribed (only the push service is kept). Keep it in step with
-- the schema: one key per table with a trip_id.
\set QUIET on
\set ON_ERROR_STOP on

CREATE FUNCTION pg_temp.trip_export(t trips) RETURNS jsonb LANGUAGE sql STABLE AS $$
SELECT jsonb_build_object(
  'trip', to_jsonb(t),
  'participants', (
    SELECT coalesce(jsonb_agg(to_jsonb(p) - 'trip_id' ORDER BY p.created_at), '[]')
    FROM participants p WHERE p.trip_id = t.id
  ),
  'expenses', (
    SELECT coalesce(jsonb_agg(to_jsonb(e) - 'trip_id' ORDER BY e.created_at), '[]')
    FROM expenses e WHERE e.trip_id = t.id
  ),
  'revisions', (
    SELECT coalesce(jsonb_agg(to_jsonb(r) - 'trip_id' ORDER BY r.expense_id, r.version), '[]')
    FROM revisions r WHERE r.trip_id = t.id
  ),
  'changes', (
    SELECT coalesce(jsonb_agg(to_jsonb(c) - 'trip_id' ORDER BY c.created_at), '[]')
    FROM changes c WHERE c.trip_id = t.id
  ),
  'invitations', (
    SELECT coalesce(jsonb_agg(
      to_jsonb(i) - 'trip_id' - 'email' - 'token_hash' ORDER BY i.created_at
    ), '[]')
    FROM invitations i WHERE i.trip_id = t.id
  ),
  'reminders', (
    SELECT coalesce(jsonb_agg(to_jsonb(m) - 'trip_id' ORDER BY m.sent_at), '[]')
    FROM reminders m WHERE m.trip_id = t.id
  ),
  'notification_subscriptions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'account_id', se.account_id,
      'push_service', substring(s.endpoint FROM '^https://[^/]+'),
      'created_at', s.created_at,
      'updated_at', s.updated_at
    ) ORDER BY s.created_at), '[]')
    FROM notification_subscriptions s JOIN sessions se ON se.id = s.session_id
    WHERE s.trip_id = t.id
  )
)
$$;

\if :{?email}
WITH requested AS (
  SELECT lower(btrim(:'email')) AS email
), account AS (
  SELECT a.* FROM accounts a JOIN requested USING (email)
)
SELECT jsonb_pretty(jsonb_build_object(
  'account', (SELECT to_jsonb(account) FROM account),
  'sessions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'created_at', se.created_at,
      'last_seen_at', se.last_seen_at,
      'expires_at', se.expires_at
    ) ORDER BY se.created_at), '[]')
    FROM sessions se JOIN account ON account.id = se.account_id
  ),
  'notification_subscriptions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'trip_id', s.trip_id,
      'push_service', substring(s.endpoint FROM '^https://[^/]+'),
      'created_at', s.created_at,
      'updated_at', s.updated_at
    ) ORDER BY s.created_at), '[]')
    FROM notification_subscriptions s
    JOIN sessions se ON se.id = s.session_id
    JOIN account ON account.id = se.account_id
  ),
  'trips', (
    SELECT coalesce(jsonb_agg(pg_temp.trip_export(t) ORDER BY p.joined_at), '[]')
    FROM trips t
    JOIN participants p ON p.trip_id = t.id
    JOIN account ON account.id = p.account_id
  ),
  'allowlist', (SELECT to_jsonb(l) FROM allowlist l JOIN requested USING (email)),
  'invitations', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'trip_id', t.id,
      'trip', t.name,
      'participant', p.name,
      'created_at', i.created_at
    ) ORDER BY i.created_at), '[]')
    FROM invitations i
    JOIN requested USING (email)
    JOIN trips t ON t.id = i.trip_id
    JOIN participants p ON p.id = i.participant_id
  )
))
FROM requested;
\else
SELECT jsonb_pretty(pg_temp.trip_export(t))
FROM trips t
WHERE t.id = :'id';
\endif
