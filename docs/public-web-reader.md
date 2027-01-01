# ALEX public web reader

The public page reader uses direct HTTP fetch as its default path. It is intended for public HTML pages and does not require the Cloudflare Browser Run binding for ordinary HTML content.

## Runtime behaviour

- Accepts HTTP and HTTPS URLs only; rejects URL credentials, literal IP addresses, localhost, metadata and explicitly private address ranges.
- Follows at most five redirects manually, validating each destination.
- Uses a 12-second fetch timeout and a 1.5 MB HTML response limit.
- Extracts a bounded title, visible text and up to 40 public links.
- Uses a 24,000-character text limit.
- Remains read-only: no clicks, form submissions, logins, uploads or downloads.
- Cloudflare's deployed Workers global fetch enforces additional outbound IP protections, including blocking hostnames that resolve to private, loopback and link-local ranges.

## Dynamic pages

Pages that require JavaScript may use the optional Cloudflare Browser Run fallback when its binding is configured. Browser Run has its own usage limits, so the direct HTTP reader remains the default.

A provider-neutral remote Playwright adapter is under separate review. It is not enabled until a compatible HTTPS browser service is hosted and its URL and bearer token are configured. Any such service must independently validate DNS resolution, redirects and subresource destinations at connection time.

## Endpoint

The authenticated Worker endpoint is `POST /api/browser/read`. It requires the owner's Google browser session and is rate-limited. Responses are not cached.

## Validation

The direct reader was integrated through PR #102 after successful Next.js build, application tests, Cloudflare Worker build, local D1 migrations and local Worker smoke tests. The code is deployed only through the isolated Cloudflare workflow; Vercel Production and the repository's `main` branch are separate.
