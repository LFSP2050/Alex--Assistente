# ALEX Browser Navigation — phase 1

## Runtime
ALEX uses the Cloudflare Browser Run binding through the existing Cloudflare Worker. The binding is named `BROWSER`; the Worker route `POST /api/browser/read` calls the read-only Playwright adapter in `lib/browser-navigation.ts`.

## Phase 1 scope
- Requires the existing authenticated ALEX Google owner session.
- Accepts one HTTP(S) URL per request.
- Reads rendered page text and extracts up to 40 visible links.
- Allows only HTTP(S) hostnames (literal IP addresses are rejected), blocks localhost/local hostnames and common private ranges, and checks every browser request/redirect. Browser Run guardrails restrict the session to the requested hostname and its subdomains; third-party hosts are blocked.
- Does not click, submit forms, upload, download, purchase, post, or change external accounts.
- Applies a small per-owner request throttle and response size cap.
- Always closes the browser session.

## Free-tier guardrail
Cloudflare Workers Free includes 10 minutes of Browser Run time per day. Usage is shared across Browser Run methods. The application does not enable paid billing or automatic top-ups. If the daily allowance is exhausted, requests fail closed and the user must wait for the quota reset.

## Central chat integration
- The central chat planner routes web research requests to the free DuckDuckGo-backed ALEX Web Search route.
- Requests containing a public HTTP(S) URL and an explicit open/read/visit instruction are routed to `POST /api/browser/read`.
- Browser responses are returned in the chat history so the user can ask follow-up questions.
- The dashboard also exposes a dedicated read-only Browser Run panel.
- Google Calendar chat reads now include all selected calendars, with pagination and recurring-event expansion.
- The development-agent task screen can resume completed or failed tasks while preserving history and using D1 compare-and-swap to avoid overwriting concurrent changes.

## Remaining phases
1. Add interactive browser actions only after designing per-action confirmation, domain allowlists, and a separate security review. Current Browser Run intentionally remains read-only.
2. Validate real authenticated browser reading and free-tier quota behavior on the live Worker.
3. Enable autonomous development-agent execution only after the GitHub App ID, installation ID, and private key are configured; current diagnostics previously reported all three missing.
4. Complete live Google OAuth, Calendar, Todoist, Cron, and iPhone smoke tests before treating this instance as the user's daily primary assistant.

## Deployment
This change belongs to the isolated `cloudflare/metricool-port` branch. It does not change `main` or Vercel Production. A successful CI build alone is not proof of live OAuth, browser quota, or third-party integration behavior.
