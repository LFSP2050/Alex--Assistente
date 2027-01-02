# ALEX Browser Navigation — phase 1

## Runtime
A conversa autónoma usa leitura HTTP direta de páginas públicas em `lib/browser-navigation.ts`. O leitor não carrega `@cloudflare/playwright` nem depende do binding Browser Run, mantendo o bundle Next.js/OpenNext independente do Chromium.

## Phase 1 scope
- Reads public pages without requiring an authenticated third-party session; private ALEX data remains separately owner-bound.
- Accepts one HTTP(S) URL per request.
- Reads public HTML text and extracts up to 40 public links. Pages that require JavaScript rendering are not currently supported.
- Allows only HTTP(S) hostnames (literal IP addresses are rejected), blocks localhost/local hostnames and common private ranges, and validates every redirect before following it; private, local and literal-IP destinations are rejected.
- Does not click, submit forms, upload, download, purchase, post, or change external accounts.
- Applies a small per-owner request throttle and response size cap.
- Uses bounded response size, timeout and redirect limits.

## Free-tier guardrail
The direct-fetch reader does not consume Browser Run minutes. It is read-only and does not use a paid browser service.

## Central chat integration
- The central chat planner routes web research requests to the free DuckDuckGo-backed ALEX Web Search route.
- Requests containing a public HTTP(S) URL and an explicit open/read/visit instruction are routed to the `browser.read` assistant tool.
- Browser responses are returned in the chat history so the user can ask follow-up questions.
- The assistant returns extracted text and links in the conversation.
- Google Calendar chat reads now include all selected calendars, with pagination and recurring-event expansion.
- The development-agent task screen can resume completed or failed tasks while preserving history and using D1 compare-and-swap to avoid overwriting concurrent changes.

## Remaining phases
1. Add JavaScript-rendered page support only through a separately bundled and tested provider adapter. Interactive browser actions require per-action confirmation, domain allowlists, and a separate security review.
2. Validate real authenticated browser reading and free-tier quota behavior on the live Worker.
3. Enable autonomous development-agent execution only after the GitHub App ID, installation ID, and private key are configured; current diagnostics previously reported all three missing.
4. Complete live Google OAuth, Calendar, Todoist, Cron, and iPhone smoke tests before treating this instance as the user's daily primary assistant.

## Deployment
This change belongs to the isolated `cloudflare/metricool-port` branch. It does not change `main` or Vercel Production. A successful CI build alone is not proof of live OAuth, browser quota, or third-party integration behavior.
