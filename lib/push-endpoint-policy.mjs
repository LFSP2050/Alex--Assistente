const ALLOWED_HOSTS = new Set([
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

/** Accept only known browser push-service origins; prevents arbitrary HTTPS targets. */
export function isAllowedPushEndpoint(value) {
  if (typeof value !== "string" || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ALLOWED_HOSTS.has(url.hostname.toLowerCase()) &&
      !url.username && !url.password &&
      (!url.port || url.port === "443") &&
      Boolean(url.pathname && url.pathname !== "/");
  } catch {
    return false;
  }
}
