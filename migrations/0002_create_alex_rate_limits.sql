CREATE TABLE IF NOT EXISTS alex_rate_limits (
  bucket_key TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0)
);
CREATE INDEX IF NOT EXISTS idx_alex_rate_limits_window ON alex_rate_limits(window_start);
