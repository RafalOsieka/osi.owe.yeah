-- The Trip with the id `id`, and how much is stored with it: one row, or none when no Trip has
-- that id (a mistyped one, or an erased Trip). A blocked Trip is found too, with `blocked`
-- true. `accounts` are the verified emails of the Accounts in it, to check that a request about
-- the Trip comes from one of them.
--
--   psql -U postgres -d owe_yeah -v id=<id> < find.sql
\x on
SELECT
  t.id,
  t.name,
  t.currency,
  t.blocked_at IS NOT NULL AS blocked,
  t.created_at,
  t.updated_at,
  (SELECT string_agg(a.email, ', ' ORDER BY p.joined_at)
   FROM participants p JOIN accounts a ON a.id = p.account_id
   WHERE p.trip_id = t.id) AS accounts,
  (SELECT count(*) FROM participants p WHERE p.trip_id = t.id) AS participants,
  (SELECT count(*) FROM expenses e WHERE e.trip_id = t.id) AS expenses,
  (SELECT count(*) FROM revisions r WHERE r.trip_id = t.id) AS revisions,
  (SELECT count(*) FROM reminders m WHERE m.trip_id = t.id) AS reminders,
  (SELECT count(*) FROM notification_subscriptions s WHERE s.trip_id = t.id) AS notification_subscriptions
FROM trips t
WHERE t.id = :'id';
