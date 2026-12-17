import { getCloudflareContext } from "@opennextjs/cloudflare";

type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
};

type D1DatabaseLike = {
  prepare(query: string): D1Statement;
};

function database(): D1DatabaseLike {
  const { env } = getCloudflareContext();
  const db = (env as unknown as { ALEX_DB?: D1DatabaseLike }).ALEX_DB;
  if (!db) {
    throw new Error("ALEX_DB não está configurada. O armazenamento persistente Cloudflare não está disponível.");
  }
  return db;
}

/** Reads one private JSON record from D1. Values are encrypted by the calling domain module when needed. */
export async function readPrivateRecord(key: string): Promise<string | null> {
  const row = await database()
    .prepare("SELECT record_value FROM alex_private_records WHERE record_key = ?1")
    .bind(key)
    .first<{ record_value: string }>();
  return typeof row?.record_value === "string" ? row.record_value : null;
}

/** Atomically inserts or replaces one private JSON record. */
export async function writePrivateRecord(key: string, value: string): Promise<void> {
  await database()
    .prepare("INSERT INTO alex_private_records (record_key, record_value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(record_key) DO UPDATE SET record_value = excluded.record_value, updated_at = excluded.updated_at")
    .bind(key, value, new Date().toISOString())
    .run();
}

export async function deletePrivateRecord(key: string): Promise<void> {
  await database()
    .prepare("DELETE FROM alex_private_records WHERE record_key = ?1")
    .bind(key)
    .run();
}
