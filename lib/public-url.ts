export function isPublicHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\\[|\\]$/g, "");

    // Reject IPv6 literals entirely in this first release. This avoids gaps in
    // compressed, mapped and transition-address representations of private IPs.
    if (host.includes(":")) return null;

    const ipv4 = host.match(/^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$/);
    if (ipv4) {
      const octets = ipv4.map(Number).slice(1);
      if (octets.some((part) => part < 0 || part > 255)) return null;
      const [a, b] = octets;
      if (
        a === 0 || a === 10 || a === 127 || a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && (b === 0 || b === 168)) ||
        (a === 198 && (b === 18 || b === 19)) ||
        (a === 203 && b === 0)
      ) return null;
    }

    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host === "metadata.google.internal" ||
      host === "metadata"
    ) return null;

    return url;
  } catch {
    return null;
  }
}
