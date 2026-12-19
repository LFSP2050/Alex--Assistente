export type D1RunResult = { meta?: { changes?: number } };
export type D1Record = { record_key: string; record_value: string; version: number; updated_at: string };
export type D1Statement = { bind(...values: unknown[]): D1Statement; first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>; run(): Promise<D1RunResult> };
export type D1Database = { prepare(query: string): D1Statement };
export type PrivateRecord = { key: string; value: string; version: number; updatedAt: string };
function assertKey(key: string) { if (typeof key !== "string" || key.length < 1 || key.length > 512 || key.includes(String.fromCharCode(0))) throw new Error("Invalid private record key."); }
function assertValue(value: string) { if (typeof value !== "string" || value.length > 1_000_000) throw new Error("Invalid private record value."); }
function mapRecord(row: D1Record | null): PrivateRecord | null {
  if (!row) return null;
  if (typeof row.record_key !== "string" || typeof row.record_value !== "string" || !Number.isSafeInteger(row.version) || row.version < 1 || typeof row.updated_at !== "string") throw new Error("D1 private record is malformed; refusing to overwrite it.");
  return { key: row.record_key, value: row.record_value, version: row.version, updatedAt: row.updated_at };
}
export function createD1PrivateStore(db: D1Database) {
  if (!db || typeof db.prepare !== "function") throw new Error("ALEX_DB is not configured.");
  async function createOnly(key: string, value: string): Promise<boolean> {
    assertKey(key); assertValue(value);
    const result = await db.prepare("INSERT OR IGNORE INTO alex_private_records (record_key, record_value, version, updated_at) VALUES (?1, ?2, 1, ?3)").bind(key, value, new Date().toISOString()).run();
    return result.meta?.changes === 1;
  }
  async function read(key: string): Promise<PrivateRecord | null> {
    assertKey(key);
    const row = await db.prepare("SELECT record_key, record_value, version, updated_at FROM alex_private_records WHERE record_key = ?1").bind(key).first<D1Record>();
    return mapRecord(row);
  }
  return {
    async read(key: string) { return read(key); },
    async createOnly(key: string, value: string) { return createOnly(key, value); },
    async consumeRateLimit(key: string, windowStart: number): Promise<number> {
      assertKey(key);
      const row = await db.prepare("INSERT INTO alex_rate_limits (bucket_key, window_start, request_count) VALUES (?1, ?2, 1) ON CONFLICT(bucket_key) DO UPDATE SET request_count = CASE WHEN alex_rate_limits.window_start = excluded.window_start THEN alex_rate_limits.request_count + 1 ELSE 1 END, window_start = excluded.window_start RETURNING request_count").bind(key, windowStart).first<{ request_count: number }>();
      if (!row || !Number.isSafeInteger(row.request_count) || row.request_count < 1) throw new Error("D1 rate-limit counter returned an invalid result.");
      return row.request_count;
    },
    async compareAndSwap(key: string, expectedVersion: number | null, value: string): Promise<boolean> {
      assertKey(key); assertValue(value);
      if (expectedVersion === null) return createOnly(key, value);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error("Invalid expected record version.");
      const result = await db.prepare("UPDATE alex_private_records SET record_value = ?1, version = version + 1, updated_at = ?2 WHERE record_key = ?3 AND version = ?4").bind(value, new Date().toISOString(), key, expectedVersion).run();
      return result.meta?.changes === 1;
    },
    async write(key: string, value: string): Promise<PrivateRecord> {
      assertKey(key); assertValue(value);
      await db.prepare("INSERT INTO alex_private_records (record_key, record_value, version, updated_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(record_key) DO UPDATE SET record_value = excluded.record_value, version = alex_private_records.version + 1, updated_at = excluded.updated_at").bind(key, value, new Date().toISOString()).run();
      const saved = await read(key); if (!saved) throw new Error("D1 write could not be verified."); return saved;
    },
    async delete(key: string, expectedVersion?: number): Promise<boolean> {
      assertKey(key);
      if (expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)) throw new Error("Invalid expected record version.");
      const result = expectedVersion === undefined ? await db.prepare("DELETE FROM alex_private_records WHERE record_key = ?1").bind(key).run() : await db.prepare("DELETE FROM alex_private_records WHERE record_key = ?1 AND version = ?2").bind(key, expectedVersion).run();
      return result.meta?.changes === 1;
    },
    async listPrefix(prefix: string, limit = 100, afterKey?: string, newestFirst = false): Promise<PrivateRecord[]> {
      if (typeof prefix !== "string" || prefix.length > 512 || prefix.includes(String.fromCharCode(0))) throw new Error("Invalid private record prefix.");
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("Invalid private record page size.");
      const order = newestFirst ? "DESC" : "ASC";
      const statement = afterKey ? db.prepare("SELECT record_key, record_value, version, updated_at FROM alex_private_records WHERE substr(record_key, 1, length(?1)) = ?1 AND record_key " + (newestFirst ? "<" : ">") + " ?2 ORDER BY record_key " + order + " LIMIT ?3").bind(prefix, afterKey, limit) : db.prepare("SELECT record_key, record_value, version, updated_at FROM alex_private_records WHERE substr(record_key, 1, length(?1)) = ?1 ORDER BY record_key " + order + " LIMIT ?2").bind(prefix, limit);
      const result = await statement.all<D1Record>();
      return (result.results || []).map(row => { const record = mapRecord(row); if (!record) throw new Error("D1 returned an empty private record."); return record; });
    },
  };
}
export type D1PrivateStore = ReturnType<typeof createD1PrivateStore>;
