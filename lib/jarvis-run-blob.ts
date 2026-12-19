import { get, list, put } from "@vercel/blob";
import {
  appendRunEventWithStore,
  listRecentRunsWithStore,
  reserveJarvisRunWithStore,
  type RunEvent,
} from "@/lib/jarvis-run-store";
import { getD1PrivateStore } from "./d1-runtime.ts";

export async function reserveJarvisRun(
  owner: string,
  idempotencyKey: string,
  metadata: { capabilityId: string; agent: string },
 ) {
  const d1 = getD1PrivateStore();
  if (d1) {
    return reserveJarvisRunWithStore(
      owner,
      idempotencyKey,
      async (pathname, value) => {
        if (!(await d1.createOnly(pathname, value))) throw new Error("Jarvis idempotency reservation already exists.");
      },
      async pathname => (await d1.read(pathname))?.value ?? null,
      { environment: "cloudflare", capabilityId: metadata.capabilityId, agent: metadata.agent },
    );
  }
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
  const d1 = getD1PrivateStore();
  if (d1) {
    return appendRunEventWithStore(owner, runId, event, async (pathname, value) => {
      if (!(await d1.createOnly(pathname, value))) throw new Error("Jarvis run event already exists.");
    }, { environment: "cloudflare" });
  }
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
  const d1 = getD1PrivateStore();
  if (d1) {
    const listD1 = async (prefix: string, maxItems: number) => {
      const records: Array<{ pathname: string; uploadedAt: string }> = [];
      let afterKey: string | undefined;
      while (records.length < maxItems) {
        const page = await d1.listPrefix(prefix, Math.min(1000, maxItems - records.length), afterKey);
        if (!page.length) break;
        records.push(...page.map(record => ({ pathname: record.key, uploadedAt: record.updatedAt })));
        afterKey = page[page.length - 1].key;
        if (page.length < Math.min(1000, maxItems - (records.length - page.length))) break;
      }
      return records;
    };
    return listRecentRunsWithStore(
      owner,
      limit,
      listD1,
      async pathname => {
        const record = await d1.read(pathname);
        if (!record) throw new Error("Jarvis run event unavailable.");
        return record.value;
      },
      listD1,
      async pathname => {
        const record = await d1.read(pathname);
        if (!record) throw new Error("Jarvis run reservation unavailable.");
        return record.value;
      },
      { environment: "cloudflare" },
    );
  }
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
