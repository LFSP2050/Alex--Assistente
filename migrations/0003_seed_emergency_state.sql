-- Seed the emergency controller once. INSERT OR IGNORE preserves an existing state on upgrades.
INSERT OR IGNORE INTO alex_private_records (record_key, record_value, version, updated_at)
VALUES (
  'alex/system/emergency-state',
  '{"status":"active","updatedAt":"2026-12-20T00:00:00.000Z","reason":null,"actorHash":null}',
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
);
