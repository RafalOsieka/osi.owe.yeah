-- Erases an Expense's earlier Revisions, keeping only the version it is at: for when the
-- Expense was corrected (or edited, then deleted) in the app and the old values must go too.
-- `expense` is the Expense's id, from `export.sql`. Says DELETE <n>; DELETE 0 when no Trip has
-- the id `id`, the Expense isn't in it, or it has no earlier Revision.
--
--   psql -U postgres -d owe_yeah -v id=<id> -v expense=<expense id> < erase-revisions.sql
--
-- Safe for the app: Revisions are read from the server whenever they are shown, the Trip
-- names who made each Expense's current version from its current Revision, and
-- Notifications compare a new version only with the one before it, the current one.
DELETE FROM revisions r
USING expenses e
WHERE r.expense_id = e.id
  AND r.version < e.version
  AND e.id = :'expense'
  AND e.trip_id = :'id';
