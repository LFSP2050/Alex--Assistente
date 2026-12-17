CREATE TABLE IF NOT EXISTS alex_private_records (
  record_key TEXT PRIMARY KEY NOT NULL,
  record_value TEXT NOT NULL,
  updated_at TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_alex_private_records_updated_at
  ON alex_private_records(updated_at);
