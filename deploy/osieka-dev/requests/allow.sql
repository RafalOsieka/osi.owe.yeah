-- Puts an email on the Allowlist, so a sign-in with it can create an Account. Lowercased, as
-- the server compares verified emails; an email on it already stays as it was. Says
-- INSERT 0 1, or INSERT 0 0 when the email was on it.
--
--   psql -U postgres -d owe_yeah -v email=<email> < allow.sql
--
-- An entry stays once its Account exists. To withdraw one no Account has used yet:
--
--   DELETE FROM allowlist WHERE email = lower('<email>')
--   AND NOT EXISTS (SELECT FROM accounts WHERE accounts.email = allowlist.email);
INSERT INTO allowlist (email)
VALUES (lower(btrim(:'email')))
ON CONFLICT (email) DO NOTHING;
