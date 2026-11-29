-- Blocks the Trip with the id `id`: no Account reaches it any more, as if it were erased, but
-- its data stays, so a decision can be reviewed and the block lifted. The other scripts still
-- find, export and erase it. Says UPDATE 1, or UPDATE 0 when no Trip has that id or it is
-- blocked already. A device that still syncs it can't bring it back: the Trip's id is taken.
--
--   psql -U postgres -d owe_yeah -v id=<id> < block.sql
--
-- To lift the block:
--
--   UPDATE trips SET blocked_at = NULL WHERE id = '<id>';
UPDATE trips
SET blocked_at = now()
WHERE id = :'id'
  AND blocked_at IS NULL;
