-- Everything stored about the Trip with the id `id`, blocked or not, as one JSON document; no
-- output when no Trip has that id. Left out: the Accounts' emails (a Participant names its
-- Account by id only), each Invitation's email and token hash, and each notification
-- subscription's endpoint and keys, which would let the reader push to the browser of whoever
-- subscribed (only the push service is kept). Keep it in step with the schema: one key per
-- table with a trip_id.
--
--   psql -U postgres -d owe_yeah -At -v id=<id> < export.sql > trip.json
WITH trip AS (
  SELECT *
  FROM trips
  WHERE id = :'id'
)
SELECT jsonb_pretty(jsonb_build_object(
  'trip', to_jsonb(trip),
  'participants', (
    SELECT coalesce(jsonb_agg(to_jsonb(p) - 'trip_id' ORDER BY p.created_at), '[]')
    FROM participants p WHERE p.trip_id = trip.id
  ),
  'expenses', (
    SELECT coalesce(jsonb_agg(to_jsonb(e) - 'trip_id' ORDER BY e.created_at), '[]')
    FROM expenses e WHERE e.trip_id = trip.id
  ),
  'revisions', (
    SELECT coalesce(jsonb_agg(to_jsonb(r) - 'trip_id' ORDER BY r.expense_id, r.version), '[]')
    FROM revisions r WHERE r.trip_id = trip.id
  ),
  'changes', (
    SELECT coalesce(jsonb_agg(to_jsonb(c) - 'trip_id' ORDER BY c.created_at), '[]')
    FROM changes c WHERE c.trip_id = trip.id
  ),
  'invitations', (
    SELECT coalesce(jsonb_agg(
      to_jsonb(i) - 'trip_id' - 'email' - 'token_hash' ORDER BY i.created_at
    ), '[]')
    FROM invitations i WHERE i.trip_id = trip.id
  ),
  'reminders', (
    SELECT coalesce(jsonb_agg(to_jsonb(m) - 'trip_id' ORDER BY m.sent_at), '[]')
    FROM reminders m WHERE m.trip_id = trip.id
  ),
  'notification_subscriptions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'account_id', se.account_id,
      'push_service', substring(s.endpoint FROM '^https://[^/]+'),
      'created_at', s.created_at,
      'updated_at', s.updated_at
    ) ORDER BY s.created_at), '[]')
    FROM notification_subscriptions s JOIN sessions se ON se.id = s.session_id
    WHERE s.trip_id = trip.id
  )
))
FROM trip;
