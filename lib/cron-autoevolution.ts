import { createHash } from "node:crypto";
import { getD1PrivateStore } from "./d1-runtime.ts";
import { getPersistentGoogleSession, seal, unseal } from "./google-auth.ts";
import { canTransitionEvolutionJob, type EvolutionJobStatus, type PatchFile } from "./autoevolution-executor.ts";
import { createEvolutionPullRequest, getEvolutionPullRequestChecks } from "./github-app-evolution.ts";

type EvolutionJob = {
  id: string;
  proposalId: string;
  status: EvolutionJobStatus;
  createdAt: string;
  branch: string;
  patch: PatchFile[];
  validation: { fileCount: number; totalBytes: number };
  execution: "not_started" | "claimed" | "tests_passed" | "failed";
  policy: "isolated_branch_only";
  claimedAt?: string;
  patchSha256?: string;
  pullRequestNumber?: number;
  pullRequestUrl?: string;
  pullRequestHeadSha?: string;
  completedAt?: string;
  failureCode?: string;
};

function ownerPrefix(owner: string) {
  return "autoevolution:execution:" + createHash("sha256").update(owner).digest("hex") + ":";
}
function parseJob(value: string): EvolutionJob | null {
  try {
    const envelope = JSON.parse(value) as { sealed?: string };
    return typeof envelope.sealed === "string" ? unseal<EvolutionJob>(envelope.sealed) : null;
  } catch { return null; }
}
async function save(store: NonNullable<ReturnType<typeof getD1PrivateStore>>, key: string, version: number, job: EvolutionJob) {
  return store.compareAndSwap(key, version, JSON.stringify({ sealed: seal(job) }));
}

/**
 * Cloudflare Cron consumer for the private ALEX evolution queue.
 * Creates only isolated branches and Draft PRs. CI results are observed;
 * merges, deployments and production changes are deliberately impossible.
 */
export async function runScheduledAutoevolution() {
  const store = getD1PrivateStore();
  if (!store) throw new Error("ALEX autoevolution requires the D1 private store.");
  const owner = await getPersistentGoogleSession();
  if (!owner || !owner.sub) {
    console.warn("ALEX autoevolution skipped: no persistent owner session.");
    return { claimed: 0, opened: 0, passed: 0, failed: 0 };
  }

  const prefix = ownerPrefix(owner.sub);
  let claimed = 0, opened = 0, passed = 0, failed = 0;
  let afterKey: string | undefined;
  while (true) {
    const records = await store.listPrefix(prefix, 1000, afterKey, false);
    if (!records.length) break;
    for (const record of records) {
    const job = parseJob(record.value);
    if (!job || job.policy !== "isolated_branch_only") continue;

    if (job.status === "queued" && job.execution === "not_started") {
      if (!canTransitionEvolutionJob("queued", "validating")) continue;
      const patchSha256 = createHash("sha256").update(JSON.stringify(job.patch)).digest("hex");
      const claimedJob: EvolutionJob = {
        ...job, status: "validating", execution: "claimed",
        claimedAt: new Date().toISOString(), patchSha256,
      };
      if (!await save(store, record.key, record.version, claimedJob)) continue;
      claimed++;
      try {
        const pr = await createEvolutionPullRequest(job.id, job.branch, job.patch);
        const latest = await store.read(record.key);
        const current = latest ? parseJob(latest.value) : null;
        if (!latest || !current || current.status !== "validating" || current.patchSha256 !== patchSha256) continue;
        const withPr: EvolutionJob = {
          ...current, pullRequestNumber: pr.number,
          pullRequestUrl: pr.url, pullRequestHeadSha: pr.headSha,
        };
        if (await save(store, record.key, latest.version, withPr)) opened++;
      } catch (error) {
        // Keep the claimed job recoverable. The next Cron retries the same
        // deterministic branch and resumes any partially completed GitHub work.
        console.error("ALEX isolated PR creation deferred for recovery", job.id, error instanceof Error ? error.name : "unknown");
      }
      continue;
    }

    if (job.status === "validating" && job.execution === "claimed" && !job.pullRequestHeadSha) {
      try {
        const pr = await createEvolutionPullRequest(job.id, job.branch, job.patch);
        const latest = await store.read(record.key);
        const current = latest ? parseJob(latest.value) : null;
        if (!latest || !current || current.status !== "validating" ||
            current.execution !== "claimed" || current.patchSha256 !== job.patchSha256) continue;
        const withPr: EvolutionJob = {
          ...current, pullRequestNumber: pr.number,
          pullRequestUrl: pr.url, pullRequestHeadSha: pr.headSha,
        };
        if (await save(store, record.key, latest.version, withPr)) opened++;
      } catch (error) {
        console.error("ALEX isolated PR recovery deferred", job.id, error instanceof Error ? error.name : "unknown");
      }
      continue;
    }

    if (job.status === "validating" && job.execution === "claimed" && job.pullRequestHeadSha) {
      try {
        const checks = await getEvolutionPullRequestChecks(job.pullRequestHeadSha);
        if (checks.state === "pending") continue;
        const latest = await store.read(record.key);
        const current = latest ? parseJob(latest.value) : null;
        if (!latest || !current || current.status !== "validating" || current.pullRequestHeadSha !== job.pullRequestHeadSha) continue;
        if (checks.state === "success" && canTransitionEvolutionJob("validating", "tests_passed")) {
          const next: EvolutionJob = { ...current, status: "tests_passed", execution: "tests_passed" };
          if (await save(store, record.key, latest.version, next)) passed++;
        } else if (canTransitionEvolutionJob("validating", "failed")) {
          const next: EvolutionJob = {
            ...current, status: "failed", execution: "failed",
            completedAt: new Date().toISOString(), failureCode: "pull_request_checks_failed",
          };
          if (await save(store, record.key, latest.version, next)) failed++;
        }
      } catch (error) {
        console.error("ALEX PR checks lookup failed", job.id, error instanceof Error ? error.name : "unknown");
      }
      continue;
    }

    if (job.status === "tests_passed" && canTransitionEvolutionJob("tests_passed", "review_required")) {
      const latest = await store.read(record.key);
      const current = latest ? parseJob(latest.value) : null;
      if (!latest || !current || current.status !== "tests_passed") continue;
      // The next state is intentionally review_required: no autonomous merge.
      const review: EvolutionJob = { ...current, status: "review_required" };
      await save(store, record.key, latest.version, review);
    }
    }
    afterKey = records[records.length - 1].key;
    if (records.length < 1000) break;
  }

  return { claimed, opened, passed, failed };
}
