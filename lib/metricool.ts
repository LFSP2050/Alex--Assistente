const API_BASE = "https://app.metricool.com/api";
const REQUEST_TIMEOUT_MS = 15_000;

export type MetricoolNetwork =
  | "facebook" | "instagram" | "tiktok" | "youtube" | "linkedin"
  | "twitter" | "pinterest" | "threads" | "bluesky" | "gmb";

export type MetricoolConfig = {
  token: string;
  userId: string;
  brandId: string;
};

export function getMetricoolConfig(): MetricoolConfig | null {
  const token = process.env.METRICOOL_API_TOKEN?.trim();
  const userId = process.env.METRICOOL_USER_ID?.trim();
  const brandId = process.env.METRICOOL_BRAND_ID?.trim();
  if (!token || !userId || !brandId) return null;
  if (!/^\d+$/.test(userId) || !/^\d+$/.test(brandId)) return null;
  return { token, userId, brandId };
}

export function getMetricoolConfigurationStatus() {
  return {
    configured: Boolean(getMetricoolConfig()),
    missing: [
      ...(!process.env.METRICOOL_API_TOKEN?.trim() ? ["METRICOOL_API_TOKEN"] : []),
      ...(!process.env.METRICOOL_USER_ID?.trim() ? ["METRICOOL_USER_ID"] : []),
      ...(!process.env.METRICOOL_BRAND_ID?.trim() ? ["METRICOOL_BRAND_ID"] : []),
    ],
  };
}

export async function metricoolRequest<T = unknown>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "DELETE"; query?: Record<string, string>; body?: unknown } = {},
): Promise<T> {
  const config = getMetricoolConfig();
  if (!config) throw new Error("Metricool ainda não está configurado no servidor do ALEX.");

  const url = new URL(API_BASE + path);
  url.searchParams.set("userId", config.userId);
  if (path !== "/admin/simpleProfiles") url.searchParams.set("blogId", config.brandId);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers: {
      "X-Mc-Auth": config.token,
      "Accept": "application/json",
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); }
    catch { data = { message: "Resposta inválida do Metricool." }; }
  }
  if (!response.ok) {
    const message = data && typeof data === "object" && "message" in data && typeof data.message === "string"
      ? data.message.slice(0, 300)
      : "O Metricool recusou o pedido.";
    throw new Error("Metricool (" + response.status + "): " + message);
  }
  return data as T;
}

export function normalizeMetricoolProfiles(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
    if (Array.isArray(record.profiles)) return record.profiles.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  }
  return [];
}

export function normalizeMetricoolNetworks(profile: Record<string, unknown>): string[] {
  const data = profile.networksData;
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const names: Record<string, string> = {
    facebookData: "Facebook",
    instagramData: "Instagram",
    tiktokData: "TikTok",
    youtubeData: "YouTube",
    linkedinData: "LinkedIn",
    twitterData: "X",
    pinterestData: "Pinterest",
    threadsData: "Threads",
    blueskyData: "Bluesky",
    gmbData: "Google Business Profile",
  };
  return Object.keys(data as Record<string, unknown>).map(key => names[key]).filter((name): name is string => Boolean(name));
}

export function parseMetricoolLocalDateTime(value: unknown, timezone = "Europe/Lisbon"): number {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(value)) return Number.NaN;
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const offsetLabel = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
    .formatToParts(new Date(wallClockAsUtc)).find(part => part.type === "timeZoneName")?.value ?? "GMT";
  const match = offsetLabel.match(/^GMT([+-])(\\d{2}):(\\d{2})$/);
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
