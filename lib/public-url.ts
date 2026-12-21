export function isPublicHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    // Reject literal IP addresses entirely. Browser navigation is hostname-only;
    // this avoids alternate IPv4 encodings and direct IPv6/private-address targets.
    if (host.includes(":") || /^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(host)) return null;
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host === "metadata.google.internal" ||
      host === "metadata" ||
      host === "0.0.0.0" ||
      host === "::" ||
      host === "::1" ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^::ffff:(127\.|10\.|192\.168\.|169\.254\.)/i.test(host)
    ) return null;
    return url;
  } catch {
    return null;
  }
}
