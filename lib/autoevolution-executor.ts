export type PatchFile = { path: string; operation: "add" | "update"; content: string };
export type PatchValidation = { valid: boolean; reason: string; fileCount: number; totalBytes: number };

const MAX_FILES = 20;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024;
const ALLOWED_ROOTS = ["app/", "lib/", "tests/", "docs/"];
const PROTECTED = [
  /^\.github\//i, /^migrations\//i, /^\.wrangler\//i,
  /(^|\/)(?:auth|security|api-security|autoevolution-policy|autoevolution-executor)(?:\.|\/)/i,
  /^app\/api\/development-agent\/route\.tsx?$/i,
  /(^|\/)(?:package\.json|package-lock\.json|wrangler\.jsonc|next\.config\.[^/]+|tsconfig\.json)$/i,
  /(^|\/)(?:\.env|\.dev\.vars)(?:\.|$)/i,
];
const SECRET = /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)\s*[:=])/i;

export function validateEvolutionPatch(input: unknown): PatchValidation {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_FILES) {
    return { valid: false, reason: "Patch must contain between 1 and 20 files.", fileCount: 0, totalBytes: 0 };
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { valid: false, reason: "Malformed patch file.", fileCount: input.length, totalBytes };
    const file = raw as Partial<PatchFile>;
    if (typeof file.path !== "string" || file.path.length > 180 || file.path.startsWith("/") ||
        file.path.includes("\\") || file.path.split("/").some(part => !part || part === "." || part === "..") ||
        !ALLOWED_ROOTS.some(root => file.path!.startsWith(root))) {
      return { valid: false, reason: "File path is outside the permitted source roots.", fileCount: input.length, totalBytes };
    }
    if (PROTECTED.some(pattern => pattern.test(file.path!))) {
      return { valid: false, reason: "Patch touches a protected security, deployment, dependency or migration file.", fileCount: input.length, totalBytes };
    }
    if (seen.has(file.path!)) return { valid: false, reason: "Duplicate file paths are not allowed.", fileCount: input.length, totalBytes };
    seen.add(file.path!);
    if (file.operation !== "add" && file.operation !== "update") return { valid: false, reason: "Only add/update operations are allowed; deletion and rename are blocked.", fileCount: input.length, totalBytes };
    if (typeof file.content !== "string" || file.content.includes("\u0000")) return { valid: false, reason: "File content must be valid plain text.", fileCount: input.length, totalBytes };
    const bytes = new TextEncoder().encode(file.content).byteLength;
    if (bytes > MAX_FILE_BYTES) return { valid: false, reason: "A file exceeds the 64 KB limit.", fileCount: input.length, totalBytes };
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) return { valid: false, reason: "Patch exceeds the 256 KB total limit.", fileCount: input.length, totalBytes };
    if (SECRET.test(file.content)) return { valid: false, reason: "Possible credential material detected; patch rejected.", fileCount: input.length, totalBytes };
  }
  return { valid: true, reason: "Patch passed structural limits; it has not been applied or executed.", fileCount: input.length, totalBytes };
}

export type EvolutionJobStatus = "queued" | "validating" | "tests_passed" | "review_required" | "completed" | "failed" | "cancelled";
const TRANSITIONS: Record<EvolutionJobStatus, readonly EvolutionJobStatus[]> = {
  queued: ["validating", "cancelled", "failed"],
  validating: ["tests_passed", "failed", "cancelled"],
  tests_passed: ["review_required", "failed"],
  review_required: ["completed", "failed"],
  completed: [], failed: [], cancelled: [],
};
export function canTransitionEvolutionJob(from: EvolutionJobStatus, to: EvolutionJobStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}
