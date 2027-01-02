# ALEX durable development agent — implementation plan

Status: implemented on the isolated PR branch and CI-validated; not yet merged or deployed to the Cloudflare staging Worker. Live owner-authenticated end-to-end verification, including continuation after browser disconnect and recovery after Workflow failure, remains pending.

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


## Estado revisto após a implementação do Workflow durável (2026-12-25)

A secção histórica acima descreve o estado em 2026-12-22 e já não representa o código atual. O estado atual é:

- Existe uma classe Cloudflare Workflow exportada pelo Worker, com D1 cifrada e owner-scoped como fonte de verdade.
- A criação autenticada de tarefas está em `POST /api/development-agent/workflow`; a consulta autenticada está em `GET` na mesma rota.
- Cada chamada ao modelo e cada execução de ferramenta tem um checkpoint `step.do()` individual.
- A lista de ferramentas do agente de desenvolvimento está separada da rota Next.js e usa credenciais GitHub App passadas pelo ambiente do Workflow.
- A aprovação explícita de uma ferramenta protegida está em `POST /api/development-agent/workflow/approval`. O cliente envia apenas os IDs da tarefa e da chamada; os parâmetros são recuperados do estado D1 cifrado.
- A aprovação usa CAS e um ID determinístico de Workflow para permitir reconciliação de pedidos repetidos.
- A aprovação está ligada à conversa JARVIS, com botão explícito no próprio chat.
- A PR #142 foi integrada na branch isolada `cloudflare/metricool-port` em 2026-12-25 (merge commit `c52a72f30810b0b595a21d3bbfa9314eb89125e8`). Os checks da PR passaram: validação Cloudflare, build/testes isolados e preview mobile. O deployment foi explicitamente ignorado.
- Uma correção posterior mantém o botão de aprovação disponível se o arranque do Workflow tiver resposta ambígua, permitindo repetir a chamada de criação com o mesmo ID determinístico sem repetir a operação protegida.

### Limitações ainda por validar

- A CI do merge commit está a decorrer; a aprovação da PR não substitui os checks do commit de integração.
- Ainda não foi feito um teste real num ambiente de staging Cloudflare que prove continuação após fechar o browser, recuperação após falha do Workflow e não duplicação de efeitos externos.
- O agente de desenvolvimento só dispõe de ferramentas GitHub de leitura e criação/atualização de Draft PR isolada. Não pode fazer merge nem deploy.
- O orquestrador do chat continua a classificar a maioria das operações como read-only; existem ações confirmáveis em endpoints específicos, mas nem todas estão ligadas ao mesmo fluxo de conversa.
- A integração Home Assistant depende de URL HTTPS e token configurados no Worker. Sem esses dados não há controlo real da casa.
- A validação local/CI não prova que OAuth, Metricool, Todoist, Google Calendar ou Home Assistant estejam ligados na conta real do proprietário.

### Critério de conclusão

Não considerar o ALEX pronto para substituir o ChatGPT até: (1) todos os checks do commit integrado passarem; (2) staging comprovar a durabilidade e idempotência; (3) as ações suportadas no chat único serem cobertas por testes de ponta a ponta; (4) cada integração real ser verificada com as respetivas credenciais; e (5) existir um caminho seguro de recuperação/monitorização. Produção permanece sem deployment.


## Recuperação limitada de Workflow diário (2027-01-02)

- A ronda diária mantém o ID inicial determinístico por proprietário/dia.
- Se o estado D1 estiver marcado como `failed` e a instância inicial for confirmada como `errored`, o Cron pode criar exatamente uma instância de recuperação com o ID `<taskId>-recovery-1`. O estado da tarefa continua na mesma linha D1 cifrada e owner-scoped.
- Antes de criar a recuperação, consulta esse ID. Se já existir, reconcilia o estado e não cria uma segunda instância. Se o estado da instância original não puder ser consultado, não tenta recuperar às cegas.
- Não usa `WorkflowInstance.restart()`: essa operação reinicia o Workflow e pode apagar checkpoints anteriores.
- A recuperação volta a ler as mensagens e tool calls persistidas em D1. A ferramenta de escrita GitHub usa a identidade determinística da tarefa para reutilizar a mesma branch e PR Draft; os ficheiros com conteúdo igual são ignorados e uma PR já criada é recuperada antes de outra ser criada.
- O retry é limitado a uma única instância adicional. Se essa instância também falhar, requer investigação; não há ciclo automático ilimitado.
- Esta alteração tem testes estáticos de regressão e CI local por executar. Não prova ainda recuperação real no Worker Cloudflare publicado.
