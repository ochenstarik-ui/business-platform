BEGIN;

CREATE OR REPLACE FUNCTION generate_ulid() RETURNS VARCHAR(26) AS $$
DECLARE
  encoding TEXT := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  time_part BIGINT;
  ulid TEXT := '';
  i INT;
  rand_val INT;
BEGIN
  time_part := (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT;
  FOR i IN REVERSE 9..0 LOOP
    ulid := ulid || substr(encoding, (((time_part >> (i * 5)) & 31)::INT) + 1, 1);
  END LOOP;
  FOR i IN 1..16 LOOP
    rand_val := floor(random() * 32)::INT;
    ulid := ulid || substr(encoding, rand_val + 1, 1);
  END LOOP;
  RETURN ulid;
END;
$$ LANGUAGE plpgsql VOLATILE;

DELETE FROM schema_migrations WHERE version = '202609220010';

COMMIT;
