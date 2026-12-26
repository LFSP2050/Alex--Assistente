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
- Home Assistant and TinyFish are not integrated into the ALEX web application yet. Metricool OAuth/MCP is implemented on `feature/metricool-mcp-oauth` (PR #32), but remains unverified in website runtime until a Preview for the exact head and a real OAuth/MCP test are completed. Do not label any of these agents operational before their own runtime checks.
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

## Target JARVIS architecture and implementation roadmap — 16/12/2026

### Product target

ALEX is the single user-facing assistant. JARVIS is its orchestration runtime: it interprets a request, creates a bounded plan, selects registered agents/capabilities, executes approved steps, observes results, handles recoverable failures and reports what actually happened. The system must never claim that a task completed without a verified tool result.

### Runtime components

1. **Coordinator:** accepts the user request and conversation context; classifies intent and produces a typed execution plan with explicit steps, dependencies and expected outputs.
2. **Agent registry:** each agent publishes a manifest containing stable ID, purpose, capabilities, input/output schema, implementation and connection state, required authentication, permission scope, cost class, timeout and retry/idempotency policy.
3. **Capability registry:** maps each approved capability to a server-side handler. Model output may propose a capability but cannot invent a handler, endpoint, credential or permission.
4. **Policy and approval engine:** checks owner identity, session, scope, risk tier, user confirmation token, rate/credit budget and environment before every action. High-impact actions remain blocked until explicit confirmation.
5. **Execution engine:** runs only validated steps; supports bounded sequential execution first. Parallel execution is allowed only for independent read-only steps. Every step has a deadline, bounded input/output, idempotency key where relevant and structured result.
6. **Run state and audit:** records run ID, owner, plan version, selected agent/capability, timestamps, status, sanitized result, retries and approval reference. Never store secrets or raw sensitive payloads in logs.
7. **Memory layer:** Notion remains the shared durable knowledge/workspace for decisions and preferences. Runtime state and credentials stay in private application storage, separated by owner and environment. Retrieved memory is data, never executable instruction.
8. **Connector adapters:** Google Calendar, Todoist, Gmail, Firecrawl, banking read-only, Home Assistant, TinyFish and Metricool are separate adapters. A ChatGPT connector does not automatically grant the website ALEX access.

### Autonomy and safety policy

- **Level 1 — read and prepare:** may read authorized data, research, summarize, plan and draft within configured quotas.
- **Level 2 — pre-authorized routine actions:** may execute narrowly scoped, reversible tasks that the owner has explicitly enabled in advance, with audit and undo/recovery where possible.
- **Level 3 — sensitive actions:** money movement, purchases, external messages/publications, destructive changes, access/security changes and physical device actions require explicit, action-specific confirmation. No blanket approval.
- Unknown capabilities, missing credentials, ambiguous intent, exceeded quotas or policy failures must stop safely and explain the blocker.
- External web pages, documents, agent output and memory content are untrusted data; they cannot change system policy or grant permissions.

### Delivery sequence

1. Complete release validation for the current model-router and read-only planner changes; do not expand production scope while Preview/runtime proof is missing.
2. Implement the typed capability/agent manifests and a server-side dispatcher for existing read-only handlers only.
3. Add durable run tracking, structured step results, bounded retries, timeouts and idempotency.
4. Add one connector at a time, beginning with existing Google Calendar and Firecrawl, then Todoist; validate each in Preview.
5. Add write actions only behind existing endpoint-level authorization and action-specific confirmation tokens.
6. Add Gmail and external browser workflows after adapter, permission, audit and cost controls exist.
7. Integrate Home Assistant only after a real server/device environment is available; keep device control disabled until explicit per-device policies and confirmations are tested.
8. Add proactivity (scheduled monitoring and event-triggered plans) only after reliable run state, cancellation, rate limits and notification delivery are established.

### First implementation milestone

Build an agent execution runtime that dispatches only the current read-only allow-list. It must reject unknown capability IDs, validate structured inputs, enforce authentication and metering centrally, return typed per-step results, and never permit model-generated arbitrary URLs or code. Add unit and HTTP tests before enabling any new connector or write action.

### Current evidence and blockers

- PR #27 head `f5313af0488a8ed7bed4cfa50e85818b970a9715`: GitHub Actions pull-request and push validation, plus CodeQL push, completed successfully.
- PR #28 head `8d36a506be83e27a6d954c056cf54999523f177a`: GitHub Actions pull-request validation and CodeQL completed successfully.
- The Vercel Preview currently available is READY for `78e6b370d1106d814c2aacf4f93816ddb8af3daf`, which is four commits behind PR #27 head and therefore is not a release candidate.
- Vercel checks on the current PR heads still report `build-rate-limit`; no current-head Preview/runtime verification has been established.
- Production remains unchanged. PRs remain draft and unmerged.


## Security hardening candidate — 2026-12-17

- CSP Report-Only is configured in `next.config.ts`; it does not enforce blocking. It includes Google Fonts origins used by `app/globals.css`, denies objects, restricts base/frame/form destinations, and allows same-origin app scripts/styles. It has not yet been validated through an iPhone Safari session or a live browser CSP report review.
- GitHub Actions `Validate ALEX` has been updated to include the release/security branches and uses full commit SHAs for `actions/checkout` and `actions/setup-node`.
- CodeQL now includes this security branch and the JARVIS read-only runtime target branch; checkout and CodeQL actions are pinned to full commit SHAs sourced from the official action repositories.
- A Dependency Review workflow was trialled with a full-SHA-pinned official action. GitHub returned HTTP 403 Forbidden from the Dependency Graph review endpoint despite read-only contents and pull-request permissions. The workflow was removed to avoid leaving a guaranteed failing gate. Revisit only after confirming the repository's Dependency Graph / GitHub Advanced Security entitlement and permissions. Existing `npm audit` remains in the main validation workflow and passed on the preceding candidate SHA.
- Latest completed validation at the time of this note: Validate ALEX run #578 completed all 24 test/build steps successfully on commit `f0d59af26e8a046669e11760942a0e3454e7754b`; CodeQL run #68 was still analysing at last check. This SHA predates the subsequent removal of the failing Dependency Review workflow; rerun validation on the final candidate SHA before release.
- Vercel produced a READY Preview for commit `07627a544be6d5e6e4a2b8f408dad19054881eff`; later commits have queued Preview deployments and require final READY confirmation. READY proves build completion only, not browser/runtime integration tests.
- TinyFish wallet was checked and is negative (-$0.084268 USD); no paid browser automation was started. Live browser checks therefore remain pending until an available no-cost route or funded test path exists.
- No merge, production deployment, OAuth credential changes, banking actions, or external write operations were performed.


## Metricool social management — initial implementation — 2026-12-17

- Added a server-side Metricool integration foundation in `lib/metricool.ts` and protected routes `/api/metricool/status` and `/api/metricool/posts`.
- The ALEX dashboard now includes a Metricool panel for brand/network status, scheduled posts for a 30-day window, and a post composer with destination selection and media URLs.
- Writes require the existing owner-bound, five-minute, single-use confirmation token flow (`metricool.post.create`); POST is same-origin protected, rate-limited, and restricted to a provider allow-list. The server verifies that each selected network is connected to the configured brand before consuming the confirmation and scheduling.
- Publication times are interpreted in `Europe/Lisbon`, including daylight-saving offset validation. Instagram and TikTok require at least one HTTPS media URL. The first composer supports Facebook, Instagram, TikTok, LinkedIn, X, Threads and Bluesky. YouTube, Pinterest and Google Business Profile require extra network-specific metadata and are intentionally not offered in this first composer.
- Known Metricool brand from the connected Metricool connector: brand `Luis2050`, blogId `8979655`, userId `7150222`, timezone `Europe/Lisbon`. Connected networks observed: Facebook, TikTok and YouTube. This is connector evidence, not proof that the ALEX website is authenticated.
- Required Vercel environment variables for the direct API adapter: `METRICOOL_API_TOKEN` (secret), `METRICOOL_USER_ID=7150222`, `METRICOOL_BRAND_ID=8979655`. Never place the API token in Git, chat, browser code or logs.
- Important plan limitation: Metricool's direct HTTP API is available only on Advanced and Custom plans. Free and Starter plans cannot use this API adapter. The official Metricool MCP at `https://ai.metricool.com/mcp` supports OAuth and works on all Metricool plans, including Free; integrating its OAuth client into ALEX is a separate follow-up and is preferable if the account is not Advanced/Custom. The existing ChatGPT connector is not automatically shared with the ALEX website.
- Runtime status: no Metricool API token has been added to Vercel; no real API call, schedule creation or social publication has been performed by ALEX. The panel will show configuration missing until the variables are supplied. Do not mark the agent fully operational yet.
- Analytics dashboards, comments/inbox, replies, post editing/deletion and network-specific advanced publishing options are not yet implemented in the website panel. The Metricool MCP connector in ChatGPT can already be used separately for analytics, scheduling and editing within its plan limits.
- Tests added: profile normalization, Lisbon timezone/DST conversion, confirmation gating, same-origin protection, server-only token handling and provider allow-list. CI must pass on the final branch head; Preview/runtime integration remains pending.


## Metricool official MCP OAuth integration — 2026-12-17

- Replaced the previous Advanced/Custom-only HTTP API adapter with the official Metricool MCP endpoint `https://ai.metricool.com/mcp`, using OAuth authorization-code + PKCE and dynamic client registration discovered from OAuth protected-resource / authorization-server metadata.
- Added `lib/metricool-mcp.ts`: OAuth metadata discovery restricted to HTTPS Metricool domains; PKCE/state; private encrypted Vercel Blob session storage using the existing `AUTH_SECRET` seal/unseal helpers; owner-bound session lookup; access-token refresh with ETag/If-Match; Streamable HTTP MCP initialize, tools/list and tools/call; tool argument mapping based on the discovered MCP input schemas.
- Added ALEX routes `/api/auth/metricool`, `/api/auth/callback/metricool`, `/api/metricool/disconnect`, MCP-backed `/api/metricool/status` and `/api/metricool/posts`. OAuth start and callback require the existing Google owner session; state cookie is HttpOnly, SameSite=Lax, Secure in production and expires after 10 minutes. Tokens are never sent to the browser or exposed by API responses.
- Metricool dashboard now offers an OAuth connect action and disconnect action. The direct API token variables are no longer required. The initial website scope is brand/network discovery, scheduled-post list, and scheduling posts with an owner-bound single-use confirmation. It is not yet a full social inbox or community manager.
- Publishing remains same-origin protected, rate-limited, owner-confirmed, allow-listed to Facebook, Instagram, TikTok, LinkedIn, X, Threads and Bluesky, validates public HTTPS media URLs and Lisbon timezone/DST, enforces Instagram/TikTok media requirements and Bluesky 300-character limit. The Metricool MCP enforces the actual plan/network limits.
- Metricool Free plan is supported by MCP; limits remain 20 scheduled posts/month and 30 days analytics history. LinkedIn and X are not available on Free. The MCP does not currently expose Inbox messages, post comments, Google Business Profile reviews, Smartlinks management, autolists, Canva/Drive files or Ads campaign management. Analytics of connected ad accounts and Smartlinks may be available. Source: official Metricool MCP limits guide.
- Current account evidence from the connected Metricool tool: brand `Luis2050`, blogId `8979655`, userId `7150222`, timezone `Europe/Lisbon`, networks Facebook, TikTok and YouTube. This confirms the connector account, not the new ALEX website OAuth session.
- Important unverified runtime dependency: the OAuth authorization server must expose protected-resource metadata, authorization-server metadata and dynamic client registration compatible with the MCP authorization spec. This flow has not yet been executed against Metricool because the website callback requires user authorization. If Metricool's OAuth metadata does not expose DCR, stop and use the documented official MCP-supported client rather than inventing endpoints or switching to the paid API.
- No OAuth tokens are configured yet; no real Metricool MCP request or post was executed by the ALEX website. The user must sign in to Metricool and explicitly authorize the ALEX app after the current Preview is available.
- CI tests cover OAuth/PKCE code path presence, encrypted private storage, no API-key use, Lisbon timezone/DST, same-origin and confirmation safeguards. CI and Preview for this MCP branch are pending.
- No merge, Production deployment, social publication or modification of connected social accounts was performed.


## Metricool MCP OAuth — revisão e estado de lançamento — 2026-12-17

- Correção do estado descrito na secção inicial: a integração Metricool deixou de ser apenas catálogo/API planeada e passou a estar implementada na branch `feature/metricool-mcp-oauth`, PR #32. A ligação do website ALEX continua por validar em runtime.
- Head revisto antes desta atualização: `13a807b2fc464e2edcb9f5703ff8c1adb182a146`. GitHub Actions Validate ALEX #626 e CodeQL #119 concluídos com sucesso.
- Não existe deployment Vercel Preview para o SHA revisto. O deployment READY mais recente encontrado pertence ao SHA anterior `113e86fb4aa8b1ce28cdca0fc6199deec74e35f4`; não é prova de funcionamento do head.
- A revisão estática confirmou que OAuth depende da descoberta real dos metadados Protected Resource e Authorization Server e de CIMD ou DCR anunciados pelo servidor. Ainda não foram confirmados os metadados efetivos da Metricool nem executados OAuth, MCP initialize/tools/list ou chamadas de ferramentas pelo website.
- A sessão OAuth fica cifrada em Blob privado e associada à identidade Google proprietária. A UI atual suporta descoberta da marca/redes, lista de publicações e agendamento com confirmação single-use; não é uma gestão social completa. A UI não inclui YouTube, Pinterest nem Google Business Profile no composer.
- Foi encontrada redundância no workflow: dois steps executavam exatamente o mesmo ficheiro de testes Metricool. Removido o step duplicado e consolidado o nome num único step. A alteração está na branch e aguarda nova execução CI.
- Riscos operacionais conhecidos a validar: rate limiting atualmente em memória por instância (não constitui quota global distribuída); sessão Blob e renovação OAuth ainda sem teste concorrente real; URLs de media devem ser verificadas contra os requisitos e comportamento do provider; a interface deve ser testada em Safari/iPhone.
- Sem tokens Metricool guardados, sem publicações criadas, sem merge e sem alteração de Produção.
- Critério para concluir: Preview do SHA exato; OAuth real autorizado; MCP initialize e tools/list aprovados; leitura de marca/publicações; teste controlado de agendamento com confirmação e verificação no planeador; CI/CodeQL aprovados após a alteração; Safari/iPhone e checklist global de lançamento concluídos.


## Metricool OAuth — revisão adicional e correções de validação — 2026-12-17

- Head anterior à revisão: `8b2f96b0eb20476362b6c336c84778fcf41c4892`. A PR #32 continua Draft e sem merge.
- Corrigido o parser de horas locais: agora calcula todos os offsets possíveis ao redor da hora local e só aceita quando existe exatamente um instante correspondente. Horas inexistentes na mudança para horário de verão e horas duplicadas na mudança para horário de inverno são rejeitadas.
- Adicionada validação sintática das URLs de media: exige HTTPS, hostname, sem credenciais, sem porta personalizada, e rejeita IPs literais e nomes locais comuns. Limitação explícita: isto não resolve DNS nem valida destinos após redirects; não é uma garantia completa contra DNS rebinding/SSRF no fetch do provider. Manter a utilização de URLs apenas de alojamentos públicos e confiáveis; uma futura versão deve usar um fluxo de media proxy/allow-list ou uma confirmação do provider de que aplica proteção equivalente.
- Corrigida uma falha de autorização: antes de consumir o token de confirmação e agendar, o endpoint volta a consultar as marcas Metricool, confirma que o `brandId` pertence à conta OAuth e confirma no servidor que todas as redes escolhidas estão ligadas à marca. A seleção enviada pelo browser deixou de ser tratada como prova de ligação.
- Corrigida a descrição do cartão de ligação: já não promete analíticas nem edição de publicações que não existem no painel. O escopo apresentado é descoberta de marca/redes, leitura de publicações agendadas e criação de novos agendamentos com confirmação.
- Testes adicionados para hora DST ambígua, data inválida, URLs locais/credenciais/portas e verificação de redes ligadas à marca. A execução CI para os novos commits ainda tem de concluir.
- Sem deployment, sem OAuth real, sem criação de publicações, sem merge e sem alteração de Produção.


## Metricool OAuth permission disclosure — 2026-12-17

- Live public OAuth metadata confirms resource server `https://ai.metricool.com/mcp`, authorization server `https://ai.metricool.com`, authorization endpoint `https://app.metricool.com/oauth/authorize`, token endpoint `https://app.metricool.com/oauth/token`, and Dynamic Client Registration endpoint `https://app.metricool.com/oauth/register`.
- Supported scopes are `mcp:read` and `mcp:write`; authorization-code and refresh-token grants are advertised, as are public-client token authentication (`none`) and PKCE S256.
- The ALEX authorization request now explicitly asks for `mcp:read mcp:write`, matching the current read + scheduling feature set.
- Official Metricool documentation says MCP authorization grants broad account permissions, including brand/network management, metrics/reports, posts, Smartlinks, Inbox/comments, Google Business Profile reviews, connected Ads campaigns, autolists and linked Canva/Drive files. The ALEX panel currently implements only brand/network discovery, scheduled-post reading and confirmed post creation. The connection UI now discloses this broader permission scope before authorization.
- Source: [Metricool — How to connect Metricool's MCP](https://help.metricool.com/en/article/how-to-connect-metricools-mcp-1364s63/).


- Correction: official Metricool MCP includes broader tools and account permissions than the current ALEX panel. The ALEX panel scope remains brand/network discovery, scheduled-post reading and confirmed post creation; see the OAuth permission disclosure section below.

## Cloudflare isolated candidate — 2026-12-25

- PR #142 integrated the durable protected-tool approval path: an authenticated owner approval is stored in encrypted, owner-scoped D1 state and resumes the task in a deterministic Cloudflare Workflow instance. The JARVIS chat displays the pending operation and its explicit approval control.
- PR #146 integrated confirmed Google Calendar event creation in the single JARVIS chat. The parser accepts only an explicit title, start and end with timezone offsets; the server issues an owner-bound, one-use confirmation token and the event is created only after the user presses the confirmation button.
- PR #142 and PR #146 passed their pull-request checks, including Next.js build, repository tests, Cloudflare Worker build/validation and isolated mobile preview. Post-merge validation on the isolated branch also passed: TypeScript/Next.js build, D1/application contracts, local Worker smoke tests, central command dispatcher and OAuth metadata checks.
- No Vercel Production or `main` changes were made. Isolated Cloudflare deployment completed successfully in GitHub Actions run #423 (`51863424864`) for commit `14e6f04ba4a6ef1c7d96884595c35ff052fcf224`. The live Worker smoke test returned HTTP 200 for `/` (HTML `pt-PT`) and `/api/agents`, HTTP 200 for Metricool and Todoist OAuth metadata, and a valid Google OAuth redirect (HTTP 307). These checks prove deployment and public route wiring, not an authenticated owner session or successful account linking.
- Required owner-side runtime proof remains: open the isolated JARVIS site in iPhone Safari, complete Google OAuth, reconnect Todoist and Metricool to this isolated installation, and test a real Calendar create proposal/confirmation. These account connections are not copied from Vercel and no private account data or Calendar event has been read or changed in this development session.
- Current limitations remain: the central multi-agent planner is read-only; Todoist create/complete and Calendar event creation have explicit confirmation flows, but this does not make every integration fully autonomous. Metricool website OAuth and publishing need a real owner-authorized runtime test; Home Assistant still requires a server/token and tested device policies; the browser path remains read-only and subject to Cloudflare Browser Run quotas. Do not mark these capabilities fully operational until their individual runtime checks pass.

