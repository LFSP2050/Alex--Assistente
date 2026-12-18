CREATE TABLE IF NOT EXISTS alex_private_records (
  record_key TEXT PRIMARY KEY NOT NULL,
  record_value TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alex_private_records_updated_at
  ON alex_private_records (updated_at);
