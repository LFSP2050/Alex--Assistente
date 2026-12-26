# ALEX chat owner-session security gate

Date: 2026-12-22

The chat route requires a valid browser session cookie before reading private Google Calendar, Todoist, or learning-memory data.

On the Cloudflare D1 runtime, the Google browser session is checked against the durable owner session. Todoist browser sessions are checked against the active durable Todoist session and owner identity. Missing, revoked, or mismatched durable sessions fail closed.

Anonymous chat remains available without access to private account data.

Validation before deployment:
- GitHub Actions Cloudflare validation: 262 tests passed, zero failures.
- Next.js build and Cloudflare Worker adapter build passed.
- D1 migrations and local Worker smoke tests passed.
- Live read-only dispatcher, OAuth metadata, and unauthenticated private-route rejection passed.

The change was merged through PR #106. It does not change Vercel Production.
