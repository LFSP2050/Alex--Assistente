const buckets = new Map();

export function consumeChatRateLimit(key, now = Date.now(), limit = 20, windowMs = 60_000) {
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
  bucket.count += 1;
  buckets.set(key, bucket);
  if (buckets.size > 2000) {
    for (const [entry, value] of buckets) if (value.resetAt <= now) buckets.delete(entry);
  }
  return { allowed: bucket.count <= limit, remaining: Math.max(0, limit - bucket.count), retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
}
