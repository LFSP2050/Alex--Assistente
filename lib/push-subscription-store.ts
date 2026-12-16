export type PushSubscriptionSnapshot<T> = {
  records: T[];
  etag: string | null;
};

function isWriteConflict(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const value = error as { status?: unknown; statusCode?: unknown; code?: unknown; name?: unknown };
  return value.status === 409 || value.statusCode === 409 || value.status === 412 ||
    value.statusCode === 412 || value.code === "blob_precondition_failed" ||
    value.name === "BlobPreconditionFailedError";
}

/**
 * Applies a read-modify-write update with optimistic concurrency.
 * The caller must provide an ETag for existing data and a create-only write
 * when the object does not yet exist. Concurrent writers retry from fresh data.
 */
export async function mutatePushSubscriptionsWithStore<T>(
  read: () => Promise<PushSubscriptionSnapshot<T>>,
  write: (records: T[], etag: string | null) => Promise<void>,
  update: (records: T[]) => T[],
  maxAttempts = 5,
): Promise<T[]> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const snapshot = await read();
    const next = update(snapshot.records);
    try {
      await write(next, snapshot.etag);
      return next;
    } catch (error) {
      if (!isWriteConflict(error) || attempt === maxAttempts - 1) throw error;
    }
  }
  throw new Error("Não foi possível atualizar as subscrições push após vários conflitos.");
}
