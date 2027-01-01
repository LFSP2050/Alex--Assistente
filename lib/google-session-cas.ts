export type RefreshableGoogleSession = { expires_at: number };

/** Persist a refreshed Google session with optimistic concurrency control. */
export async function saveGoogleRefreshWithCas<T extends RefreshableGoogleSession>(options: {
  refreshed: T;
  expectedVersion: number;
  save: (session: T, expectedVersion: number) => Promise<boolean>;
  readLatest: () => Promise<T | null>;
  now?: number;
}): Promise<T> {
  if (await options.save(options.refreshed, options.expectedVersion)) return options.refreshed;
  const latest = await options.readLatest();
  const now = options.now ?? Date.now();
  if (!latest || latest.expires_at <= now + 60_000) {
    throw new Error("A renovação Google entrou em conflito. Tenta novamente.");
  }
  return latest;
}
