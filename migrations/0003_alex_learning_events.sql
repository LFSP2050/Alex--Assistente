CREATE TABLE IF NOT EXISTS alex_learning_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  owner_hash TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('correction', 'success', 'failure', 'preference')),
  sealed_payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alex_learning_owner_created
  ON alex_learning_events (owner_hash, created_at DESC);
