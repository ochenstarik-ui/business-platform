BEGIN;

REVOKE ALL ON FUNCTION find_login_challenge(TEXT) FROM krona_app;
DROP FUNCTION IF EXISTS find_login_challenge(TEXT);
DROP TABLE IF EXISTS login_challenges;

DELETE FROM schema_migrations WHERE version = '202609160040';
COMMIT;
