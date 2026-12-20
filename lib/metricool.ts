export type MetricoolNetwork =
  | "facebook" | "instagram" | "tiktok" | "youtube" | "linkedin"
  | "twitter" | "pinterest" | "threads" | "bluesky" | "gmb";

export function normalizeMetricoolProfiles(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["data", "profiles", "brands"]) {
      if (Array.isArray(record[key])) return (record[key] as unknown[]).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
    }
  }
  return [];
}

/** Select the same primary Metricool brand across status and command APIs. */
export function selectMetricoolProfile(profiles: Array<Record<string, unknown>>): Record<string, unknown> | null {
  return profiles[0] ?? null;
}

export function normalizeMetricoolNetworks(profile: Record<string, unknown>): string[] {
  const data = profile.networksData;
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const names: Record<string, string> = {
    facebookData: "Facebook", instagramData: "Instagram", tiktokData: "TikTok",
    youtubeData: "YouTube", linkedinData: "LinkedIn", twitterData: "X",
    pinterestData: "Pinterest", threadsData: "Threads", blueskyData: "Bluesky",
    gmbData: "Google Business Profile",
  };
  return Object.entries(data as Record<string, unknown>)
    .filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false)
    .map(([key]) => names[key])
    .filter((name): name is string => Boolean(name));
}

export function isAllowedMetricoolMediaUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2_048) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
    if (!hostname.includes(".") || hostname === "localhost" || hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".test") ||
      hostname.endsWith(".invalid") || hostname.endsWith(".example") ||
      hostname.endsWith(".lan") || hostname.endsWith(".home") || hostname.endsWith(".home.arpa")) return false;
    // Reject IP literals and shortened numeric IPv4 forms.
    if (/^[0-9.]+$/.test(hostname) || hostname.includes(":")) return false;
    return true;
  } catch {
    return false;
  }
}

function formatInTimeZone(timestamp: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day + "T" + values.hour + ":" + values.minute;
}

function offsetAt(timestamp: number, timezone: string): number {
  const label = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
    .formatToParts(new Date(timestamp)).find(part => part.type === "timeZoneName")?.value ?? "GMT";
  const match = label.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  return match ? (match[1] === "+" ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
}

export function parseMetricoolLocalDateTime(value: unknown, timezone = "Europe/Lisbon"): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return Number.NaN;
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Sample offsets on both sides of the local wall time. This finds both candidates
  // during the autumn DST overlap instead of silently choosing one of them.
  const offsets = new Set([
    offsetAt(wallClockAsUtc - 36 * 60 * 60_000, timezone),
    offsetAt(wallClockAsUtc, timezone),
    offsetAt(wallClockAsUtc + 36 * 60 * 60_000, timezone),
  ]);
  const candidates = [...offsets]
    .map(offset => wallClockAsUtc - offset * 60_000)
    .filter(timestamp => formatInTimeZone(timestamp, timezone) === value);
  return candidates.length === 1 ? candidates[0] : Number.NaN;
}


const mediaExtensionsByNetwork: Record<string, Set<string>> = {
  facebook: new Set(["jpg", "jpeg", "png", "gif", "mp4", "mov"]),
  instagram: new Set(["jpg", "jpeg", "png", "mp4", "mov"]),
  tiktok: new Set(["jpg", "jpeg", "webp", "mp4", "mov"]),
  youtube: new Set(["mp4", "mov"]),
  linkedin: new Set(["jpg", "jpeg", "png", "gif", "mp4"]),
  twitter: new Set(["jpg", "jpeg", "png", "gif", "mp4", "mov"]),
  threads: new Set(["jpg", "jpeg", "png", "gif", "mp4", "mov"]),
  bluesky: new Set(["jpg", "jpeg", "webp", "heic", "heif", "mp4", "mov"]),
};

export function isMetricoolMediaCompatible(value: unknown, networks: string[]): boolean {
  if (typeof value !== "string") return false;
  try {
    const extension = new URL(value).pathname.split(".").pop()?.toLowerCase() ?? "";
    if (!extension || extension === new URL(value).pathname.toLowerCase()) return false;
    return networks.length > 0 && networks.every(network => mediaExtensionsByNetwork[network]?.has(extension));
  } catch {
    return false;
  }
}
