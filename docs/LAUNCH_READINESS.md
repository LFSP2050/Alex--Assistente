# ALEX — Launch readiness

Last reviewed: 2026-12-16  
Release branch: `feature/jarvis-model-router`  
Current implementation baseline: `cf5d7410bc13b4a593f1d8364c2967136a7b741a`

## Release rule

Do not merge this branch into `main` or change Production until all required GitHub checks pass, a Preview exists for the exact release commit, and the runtime checklist below is completed. A Vercel deployment marked READY only proves that the deployment build completed; it does not prove that OAuth, Blob, model providers, scheduled jobs, or push notifications work.

## Current implementation map

| Area | Code present | Runtime proof still required |
| --- | --- | --- |
| ALEX chat / orchestration | `/api/chat`, `/api/orchestrate`, `lib/model-router.ts` | Owner session, selected provider response, fallback behavior on both interfaces |
| JARVIS voice/text UI | `/jarvis` | iOS Safari microphone and speech synthesis compatibility |
| Agent catalogue | `lib/agents.ts`, `/api/agents` | Check catalogue wording against actual account connections |
| Google Calendar | OAuth and `/api/calendar` routes | OAuth callback, refresh, read, create/update/delete with confirmation |
| ALEX tasks | `/api/tasks`, confirmation token helpers | Create, complete, reschedule and ownership isolation |
| Todoist | OAuth and `/api/todoist/tasks` | OAuth, read/create, refresh and confirmation |
| Firecrawl | `/api/research`, `/api/orchestrate`, reservation helper | Real private Blob create-only collision and one authenticated provider request |
| Enable Banking | `/api/banking/enable` and security helpers | Consent, callback state, owner binding, account read; no money movement without a separately approved scope |
| Push notifications | `/api/push/*`, service worker | iOS installed web app, permission, subscribe, delivery and unsubscribe |
| Scheduled reminders | `vercel.json`, `/api/cron/*` | Both schedules execute in Europe/Lisbon and are idempotent |
| Home Assistant | Catalogue only | Not integrated; needs a Home Assistant server and secure connection |
| TinyFish | Catalogue only | Not integrated into the ALEX website; requires a supported API/workflow and explicit cost controls |
| Metricool | Catalogue only | Not integrated; API plan/access needs separate validation |

## Provider and cost policy

- Gemini is the default model provider. A server key is configured in Vercel environments, but key validity, model availability and the account's free quota have not yet been verified by a live request.
- Groq is optional and disabled by default. Do not enable until a free account and its current free-tier limits have been confirmed. Required variables: `GROQ_ENABLED=true`, `GROQ_API_KEY`; optional `GROQ_MODEL`.
- Claude and Muse are optional paid APIs. Keep disabled unless the owner explicitly approves billing. Claude uses `CLAUDE_ENABLED`, `CLAUDE_API_KEY`, `CLAUDE_MODEL`; Muse uses `MUSE_ENABLED`, `MODEL_API_KEY`, `MUSE_MODEL`.
- Firecrawl currently permits one search per task, reserving 2 credits before the upstream request. This is below 25 credits per task, but it is not an aggregate per-user/day/month ledger. Replays of the same owner/key are blocked by deterministic private Blob create-only storage. Real Blob collision semantics remain untested.
- Never put secret values in Git, issues, logs, screenshots or this document. Configure secrets only in Vercel project settings.

## Schedules and Hobby usage

- Vercel Schedules are used instead of legacy Cron Jobs; the project schedules use the `schedule/v1beta` private function trigger and `handleSchedule`.
- Push reminders run every 15 minutes in `Europe/Lisbon`; task rescheduling runs every 30 minutes in `Europe/Lisbon`.
- At these cadences the two schedules generate approximately 4,464 executions in a 31-day month (2,976 reminder runs + 1,488 rescheduler runs), below the Hobby allowance of 5,000 schedule runs/month. Recheck if the cadence or plan changes.
- Hobby supports schedules as frequent as every 15 minutes; the schedule service applies its configured timing window, so do not promise exact-to-the-minute delivery.
- Schedules can be tested on Preview and run manually from the Vercel Schedules dashboard, but real data and push delivery still need controlled runtime tests.

## Required environment inventory

Verify presence and correct scope (Preview and Production as appropriate), without printing secret values:

- Core: `AUTH_SECRET`, `ALEX_ALLOWED_GOOGLE_EMAIL`
- Google OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- AI: `GEMINI_API_KEY` (optional provider variables only when intentionally enabled)
- Research: `FIRECRAWL_API_KEY`, `BLOB_READ_WRITE_TOKEN`
- Schedules: `CRON_SECRET` if required by the configured handlers
- Push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (verify exact variable names against `lib/push-notifications.ts`)
- Todoist OAuth: verify the exact variable names in `lib/todoist-auth.ts`
- Enable Banking: verify the exact variable names in `lib/enable-banking.ts` and the callback URL registered with the provider

Do not copy Preview-only credentials into Production or vice versa. Verify OAuth redirect URLs match the deployed hostname.

## Runtime release checklist

### Build and supply chain
- [ ] GitHub Actions workflow passes on the exact release SHA.
- [ ] `npm audit` has no high/critical findings.
- [ ] Vercel Preview is READY for the exact same SHA.
- [ ] No deployment protection or authentication control was disabled to run tests.

### Authentication and storage
- [ ] Google OAuth state and PKCE callback succeeds; wrong state, expired state and tampered cookie fail.
- [ ] Google owner identity is restricted to the configured owner.
- [ ] Google session persists in private Blob and survives a fresh browser session.
- [ ] Todoist OAuth, owner binding and refresh succeed.
- [ ] Blob create-only writes reject replay for action-confirmation nonce and Firecrawl reservation.
- [ ] Conditional Blob writes preserve concurrent push-subscription additions and reject stale ETags in Preview.
- [ ] Preview data is isolated from Production data.

### Core functions
- [ ] Dashboard chat and JARVIS both use the shared model router and return a real response with an owner session; anonymous requests are rejected.
- [ ] Optional provider failure falls back to Gemini without exposing credentials.
- [ ] The dashboard chat model-specific rate limit is enforced in addition to the general chat limit.
- [ ] Calendar list works; create/update/delete require confirmation and are bound to owner and payload.
- [ ] ALEX tasks and Todoist create/complete work only with owner session and confirmation.
- [ ] Firecrawl performs one real, authenticated search only after successful reservation; repeat same idempotency key does not call upstream again.
- [ ] Enable Banking consent and callback validate state and owner; only read scopes are tested.
- [ ] Push subscription and a real test notification reach the installed iPhone web app.
- [ ] Both scheduled jobs execute with their configured cadence, use Europe/Lisbon, and do not duplicate reminders or reschedules.

### Browser and user experience
- [ ] Test classic panel and `/jarvis` in iPhone Safari.
- [ ] Test voice input, voice output, permissions and text-only fallback.
- [ ] Confirm every status label distinguishes code implementation from verified account connectivity.
- [ ] Confirm sign-out/disconnect removes or invalidates the relevant stored session and subscriptions.
- [ ] Verify responsive layout, error messages, loading states and empty states.

## Known release blockers / boundaries

- The current Vercel Hobby quota previously blocked deployments for this branch. Do not repeatedly trigger deployments while quota is exhausted.
- The most recent READY deployment previously observed was for an older SHA, not the current release head.
- Runtime verification of real Blob, OAuth, Gemini, Firecrawl, push and scheduled jobs is outstanding.
- Push reminder claims are at-most-once: a delivery failure after the claim will not be automatically retried. This prevents duplicate attempts but can miss an individual notification.
- The JARVIS interface is not a universal autonomous agent executor. The current orchestration route supports conversation, read-only research, read-only calendar queries, and informational agent/status commands. Write actions are handled by separate endpoints and require server-side confirmation.
- Home Assistant, TinyFish and Metricool are not integrated into the ALEX web application yet. Do not label them operational.
- No banking transfers, purchases, social posts or device-control actions should be enabled by default.

## Release sequence

1. Wait until Vercel confirms that the free deployment/build quota is available.
2. Trigger exactly one Preview build for the final candidate SHA.
3. Run the runtime checklist against Preview only; record evidence and fix failures.
4. Re-run GitHub Actions after every code change and create a fresh Preview only when necessary.
5. Confirm owner approval of the release candidate, then merge through the agreed PR process.
6. Verify Production health and the key user journeys after deployment. Keep rollback available.


## JARVIS allow-listed execution planner — 16/12/2026

- `lib/orchestrator-core.ts` defines a deterministic allow-list for `model.chat`, `research.search`, `calendar.read`, `agents.list`, `system.status` and `help.show`. All capabilities are explicitly `read_only`.
- Unknown requests and verbs associated with writes, financial operations, messaging or device control remain ordinary model conversation; they do not dispatch tools or execute actions.
- `/api/orchestrate` returns the selected capability for traceability. Metered chat/research still requires an authenticated ALEX account; calendar reads require the owner-bound browser Google cookie.
- Firecrawl research retains the private, owner-scoped, create-only idempotency reservation and the 2-credit reservation against the 25-credit per-task ceiling. Do not remove this gate when changing the planner.
- Runtime verification of the new planner on a Vercel Preview is still required. Unit and HTTP tests do not prove live provider, Blob, OAuth or schedule behavior.
