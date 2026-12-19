# ALEX Browser Navigation — phase 1

## Runtime
ALEX uses the Cloudflare Browser Run binding through the existing Cloudflare Worker. The binding is named `BROWSER`; the Worker route `POST /api/browser/read` calls the read-only Playwright adapter in `lib/browser-navigation.ts`.

## Phase 1 scope
- Requires the existing authenticated ALEX Google owner session.
- Accepts one HTTP(S) URL per request.
- Reads rendered page text and extracts up to 40 visible links.
- Blocks non-HTTP(S), localhost, local hostnames, and common private IPv4 ranges for the initial URL and every browser request/redirect.
- Does not click, submit forms, upload, download, purchase, post, or change external accounts.
- Applies a small per-owner request throttle and response size cap.
- Uses Cloudflare Browser Run hostname guardrails to allow only the exact requested hostname; cross-domain redirects and third-party assets are blocked by default.
- The Worker rejects oversized request bodies while streaming them, before buffering the full payload.
- Always closes the browser session.

## Free-tier guardrail
Cloudflare Workers Free includes 10 minutes of Browser Run time per day. Usage is shared across Browser Run methods. The application does not enable paid billing or automatic top-ups. If the daily allowance is exhausted, requests fail closed and the user must wait for the quota reset.

## Next phases
1. Add task classification and safe action planning in the central ALEX router.
2. Add interactive Playwright actions behind explicit per-task confirmation and allowlisted domains.
3. Add a provider fallback chain (Cloudflare Browser Run, then configured external providers such as TinyFish) without silently retrying billable providers.
4. Add integration tests for authentication, redirects, private-network blocking, quota failures, and session cleanup.

## Deployment
This branch is isolated. The change must pass CI and be reviewed before any staging deployment. It does not change `main` or Vercel Production.


## ALEX chat integration

- When the user explicitly asks to open, read, inspect, summarize, or analyze a public URL, the chat interface detects the URL and sends it to `POST /api/browser/read` on the same origin.
- The response is shown in the conversation with page title, final URL, HTTP status, visible text, and up to 12 extracted links.
- Requests without an explicit HTTP(S) URL continue through the existing ALEX command and model routing.
- This phase remains read-only. The browser does not click links, submit forms, sign in to third-party sites, download, upload, purchase, post, or modify external accounts.
- The route requires the authenticated Google owner session. A missing session or exhausted free quota fails closed; no paid provider fallback is attempted.


## Session resilience

- Browser navigation requires the current Google owner session cookie and verifies it against the encrypted owner session persisted in the private EU D1 store. A stored token alone must never authenticate a request without the matching owner cookie.
- Portuguese chat routing recognizes both accented and unaccented read verbs, including `lê`, `ler`, `consulta`, `analisa`, and `pesquisa`, when an explicit URL is present.


## Security regression check — 19/12/2026

- Browser Run requires the active owner Google cookie and validates it against the encrypted session in EU D1. A persisted token alone is never sufficient to authenticate a browser request.
- Staging deployment requested after this security correction; production Vercel remains untouched.
