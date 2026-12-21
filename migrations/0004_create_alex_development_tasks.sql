CREATE TABLE IF NOT EXISTS alex_development_tasks (
  owner_hash TEXT NOT NULL,
  task_id TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_hash, task_id)
);

CREATE INDEX IF NOT EXISTS idx_alex_development_tasks_expiry
  ON alex_development_tasks (expires_at);
