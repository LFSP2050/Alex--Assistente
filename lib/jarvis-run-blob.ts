import { get, list, put } from "@vercel/blob";
import {
  appendRunEventWithStore,
  listRecentRunsWithStore,
  reserveJarvisRunWithStore,
  type RunEvent,
} from "@/lib/jarvis-run-store";

export async function reserveJarvisRun(
  owner: string,
  idempotencyKey: string,
  metadata: { capabilityId: string; agent: string },
) {
  return reserveJarvisRunWithStore(
    owner,
    idempotencyKey,
    async (pathname, value) => {
      await put(pathname, value, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "application/json",
      });
    },
    async (pathname) => {
      const result = await get(pathname, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      return new Response(result.stream).text();
    },
    { capabilityId: metadata.capabilityId, agent: metadata.agent },
  );
}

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
      const blobs: Array<{ pathname: string; uploadedAt: Date }> = [];
      let cursor: string | undefined;
      for (let pageNumber = 0; pageNumber < 5; pageNumber += 1) {
        const page = await list({ prefix, limit: 1_000, ...(cursor ? { cursor } : {}) });
        blobs.push(...page.blobs.map((blob) => ({ pathname: blob.pathname, uploadedAt: blob.uploadedAt })));
        if (!page.hasMore || !page.cursor) break;
        cursor = page.cursor;
      }
      return blobs
        .sort((left, right) => right.uploadedAt.getTime() - left.uploadedAt.getTime())
        .slice(0, maxItems);
    },
    async (pathname) => {
      const result = await get(pathname, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) throw new Error("Run event unavailable.");
      return new Response(result.stream).text();
    },
    async (prefix, maxItems) => {
      const blobs: Array<{ pathname: string; uploadedAt: Date }> = [];
      let cursor: string | undefined;
      for (let pageNumber = 0; pageNumber < 5; pageNumber += 1) {
        const page = await list({ prefix, limit: 1_000, ...(cursor ? { cursor } : {}) });
        blobs.push(...page.blobs.map((blob) => ({ pathname: blob.pathname, uploadedAt: blob.uploadedAt })));
        if (!page.hasMore || !page.cursor) break;
        cursor = page.cursor;
      }
      return blobs.sort((left, right) => right.uploadedAt.getTime() - left.uploadedAt.getTime()).slice(0, maxItems);
    },
    async (pathname) => {
      const result = await get(pathname, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) throw new Error("Run reservation unavailable.");
      return new Response(result.stream).text();
    },
  );
}
