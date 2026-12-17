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

export function normalizeMetricoolNetworks(profile: Record<string, unknown>): string[] {
  const data = profile.networksData;
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const names: Record<string, string> = {
    facebookData: "Facebook", instagramData: "Instagram", tiktokData: "TikTok",
    youtubeData: "YouTube", linkedinData: "LinkedIn", twitterData: "X",
    pinterestData: "Pinterest", threadsData: "Threads", blueskyData: "Bluesky",
    gmbData: "Google Business Profile",
  };
  return Object.keys(data as Record<string, unknown>).map(key => names[key]).filter((name): name is string => Boolean(name));
}

export function parseMetricoolLocalDateTime(value: unknown, timezone = "Europe/Lisbon"): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return Number.NaN;
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const offsetLabel = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
    .formatToParts(new Date(wallClockAsUtc)).find(part => part.type === "timeZoneName")?.value ?? "GMT";
  const match = offsetLabel.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  const offsetMinutes = match ? (match[1] === "+" ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
  const timestamp = wallClockAsUtc - offsetMinutes * 60_000;
  const actual = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const parts = Object.fromEntries(actual.map(part => [part.type, part.value]));
  const roundTrip = parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
  return roundTrip === value ? timestamp : Number.NaN;
}
