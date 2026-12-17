import { get, list, put } from "@vercel/blob";
import {
  appendRunEventWithStore,
  listRecentRunsWithStore,
  type RunEvent,
} from "@/lib/jarvis-run-store";

export async function appendJarvisRunEvent(
  owner: string,
  runId: string,
  event: Omit<RunEvent, "schemaVersion" | "runId" | "ownerHash" | "occurredAt">,
) {
  return appendRunEventWithStore(owner, runId, event, async (pathname, value) => {
    await put(pathname, value, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
  });
}

export async function listRecentJarvisRuns(owner: string, limit = 20) {
  return listRecentRunsWithStore(
    owner,
    limit,
    async (prefix, maxItems) => {
      const result = await list({ prefix, limit: maxItems });
      return result.blobs.map((blob) => ({ pathname: blob.pathname, uploadedAt: blob.uploadedAt }));
    },
    async (pathname) => {
      const result = await get(pathname, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) throw new Error("Run event unavailable.");
      return new Response(result.stream).text();
    },
  );
}
