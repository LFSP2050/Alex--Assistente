# ALEX durable development agent — implementation plan

Status: design checkpoint; not deployed and not connected to the live JARVIS route.

## Why this change is needed

The current `POST /api/development-agent` runs the bounded model/tool loop inside the HTTP request. It persists encrypted task state in D1, but it is still tied to the request lifecycle (120-second timeout and request abort signal). D1 persistence alone does not make execution continue after the browser disconnects.

## Target architecture

- Keep the existing Google owner-session check at task creation. Derive a stable opaque owner reference server-side; never put the Google subject, cookies, access tokens, or secrets in a Workflow event payload.
- Create one Workflow instance per task, with a caller-supplied opaque task ID as the idempotency key. Event payload contains only the opaque owner reference, task ID, and bounded user prompt.
- Keep encrypted, owner-scoped business state in D1. Workflow step state is orchestration/checkpoint state, not the long-term source of truth.
- Split execution into individually checkpointed operations:
  1. Load/initialize task state.
  2. One Workers AI model invocation.
  3. Persist the model response and planned tool calls.
  4. Each allowlisted repository read or isolated-write tool call in its own step.
  5. Persist each tool result before the next model invocation.
  6. Repeat within the existing maximum step/tool-call budgets.
  7. Mark completion/failure in D1.
- Reuse the existing Cloudflare Workers AI binding and `@cf/zai-org/glm-4.7-flash`; do not add Anthropic, paid APIs, or another provider.
- Preserve the existing allowlist: repository reads and isolated Draft PR creation only. Never merge, deploy, edit secrets, or change permissions autonomously.
- Make tool side effects idempotent. In particular, a retry of Draft PR creation must recover the existing task PR instead of creating duplicates.
- Expose authenticated status polling by task ID. A disconnected browser must not cancel the Workflow.
- Retain the current cron handler and both existing cron expressions unchanged.

## Integration findings verified against this repository (2026-12-22)

- The Worker entrypoint is `cloudflare-worker.ts`, which currently exports the OpenNext-backed default `fetch` handler and `scheduled` handler. A Workflow class must be a named export from this same entrypoint (or from a module re-exported by it); do not replace the default handler.
- `wrangler.jsonc` already uses the legacy `workflows` binding configuration shape. Keep that shape for this first integration rather than adopting the newer `exports` declaration, which requires Wrangler 4.139.0+ and changes how local `ctx.exports` bindings are generated.
- The Cloudflare validation workflow installs Wrangler 4.176.0 in CI, so the current toolchain is above the documented minimum for Workflow bindings.
- Existing cron triggers `*/15 * * * *` and `*/30 * * * *` belong to the default Worker's `scheduled` handler. The new Workflow must not add schedules or replace those triggers.
- The JARVIS route currently calls `runDevelopmentAgent()` synchronously and passes the HTTP request's abort signal. The durable implementation must not pass that signal into Workflow execution.
- The repository tool registry currently lives inside `app/api/development-agent/route.ts`; it must be moved to a server-only module before the Workflow can reuse it without importing a Next.js route module.
- The GitHub App adapter reads credentials from `process.env`. Workflow execution may resume in a different isolate, so runtime secrets must be made available to the adapter from the Workflow's own `env`; relying on values previously mirrored by a request handler is not safe.

## Free-plan constraints

Design each `step.do()` callback as a small unit that stays below the Free plan's per-step CPU limit. Network wait time is not CPU time, but the Workflow still consumes the account's shared Workers request/step quotas. Do not rely on paid-plan limits or enable a paid service.

## Security requirements

- Authenticate the owner before creating the Workflow.
- Use an opaque owner reference derived server-side; never serialize raw identity or session credentials into Workflow payloads.
- Validate task IDs and prompt size before creating an instance.
- Re-check owner scope when reading or updating D1 state.
- Keep D1 state encrypted with the existing AES-256-GCM/HKDF store and compare-and-swap semantics.
- Do not trust Workflow event payloads as authorization by themselves; the API status endpoint must authenticate and verify owner scope.
- Do not expose prompt text, model output, repository contents, or credentials in logs.

## Delivery sequence

1. Confirm this architecture against the current Worker/Next.js adapter and Cloudflare Workflow API.
2. Add a minimal Workflow class and binding on an isolated branch; preserve the current default `fetch` and `scheduled` handlers.
3. Add deterministic tests for payload validation, step boundaries, retries, idempotency, owner isolation, and disconnected-client continuation.
4. Refactor the current agent loop so model calls and individual tool calls are separate Workflow steps (never wrap the whole loop in one step).
5. Add authenticated Workflow creation and status endpoints; keep the old HTTP runner behind a temporary safe fallback until parity tests pass.
6. Run CI, local Worker/Workflow tests, and a live staging test only if a free staging route is available. Do not deploy production or merge without explicit approval.

## CI evidence (2026-12-22)

- Commit `523a8ef8878de8638aefed486a517c1326179d94` passed GitHub Actions run `51040724514` (workflow `Validate Cloudflare port`, job `validate`).
- Passed: Next.js build; application/D1 contract tests; OpenNext Cloudflare Worker build; local D1 migrations; local Worker/D1 smoke tests.
- Live dispatcher and OAuth checks were skipped because this run was a branch push, not a pull request targeting the production Cloudflare branch.
- This is baseline CI evidence only. No Workflow class/binding or durable task dispatch has been implemented or exercised yet.

## Current blockers / not yet proven

- The existing D1 task store is suitable for encrypted owner-scoped state, but the Workflow runner is not implemented.
- The current repository tool registry is defined inside the Next.js route and must be extracted into a server-only shared module before Workflow reuse.
- The current model adapter is request-signal aware; it needs a Workflow-compatible call path that does not inherit the browser request signal.
- The deployed Worker does not yet expose a Workflow binding or class.
- A live test must prove that a task continues after the initiating HTTP request ends and that a retry does not duplicate GitHub side effects.

## Acceptance criteria

- A task starts after owner authentication and returns a task ID promptly.
- Closing Safari or losing the HTTP connection does not stop the task.
- Every model/tool operation is independently checkpointed and retryable.
- Task state remains encrypted and owner-scoped in D1.
- Retries do not duplicate branch commits or Draft PRs.
- Status can be retrieved only by the authenticated owner.
- Existing cron schedules, emergency suspension, and production deployment controls remain unchanged.
- All relevant tests pass; no paid service or billing upgrade is introduced.

## Tool registry extraction and second CI pass (2026-12-22)

- Extracted the four existing repository tools from `app/api/development-agent/route.ts` into `lib/development-agent-tools.ts` and updated the HTTP route to import `createDevelopmentRepoTools()`. This keeps the allowlist shared and avoids importing a Next.js route from the Workflow runtime.
- The extracted registry preserves the current permissions: three read-only tools and one isolated Draft PR writer. It still calls the existing GitHub App adapter, which currently reads credentials from `process.env`; Workflow-safe environment injection remains outstanding.
- GitHub Actions run `51041442478` for commit `1dbee150c5462c2ab0800994f317fc51ff4f521c` completed successfully. Next.js build, application/D1 contract tests, Worker build, local D1 migrations and local Worker/D1 smoke tests passed. Live dispatcher/OAuth checks were skipped for this push event.
- No Workflow class, binding, durable task endpoint or owner-key change has been implemented. The current HTTP runner remains the only execution path.
