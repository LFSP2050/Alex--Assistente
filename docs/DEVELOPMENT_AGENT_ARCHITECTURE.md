# ALEX Development Agent — arquitetura e estado

Data: 2026-12-20

## Objetivo

Permitir que o utilizador desenvolva e mantenha o ALEX dentro do próprio ALEX: interpretar pedidos, planear etapas, selecionar ferramentas registadas, inspecionar o repositório, alterar apenas branches isoladas, executar testes, diagnosticar falhas, retomar tarefas interrompidas e apresentar evidência verificável.

## Estado atual comprovado

- `/api/chat` faz uma chamada de modelo por pedido; não implementa um ciclo de ferramentas.
- `/api/orchestrate` usa classificação determinística e dispatch de capacidades read-only.
- `lib/jarvis-runtime.ts` regista apenas capacidades read-only.
- `lib/autoevolution-executor.ts` valida patches e limites, mas não executa código nem testes.
- A PR #85 acrescenta um consumidor D1/Cron que propõe patches validados numa branch isolada e abre PR Draft; não é um terminal nem um agente de programação completo.

## Núcleo adicionado nesta branch

`lib/development-agent.ts` fornece um ciclo limitado e retomável:
- planner/model adapter injetável;
- catálogo server-side de ferramentas allowlisted;
- validação de input por ferramenta;
- execução apenas de ferramentas `read` e `isolated_write`;
- bloqueio de ferramentas `protected` com estado `needs_approval`;
- limite de 8 passos e 4 chamadas de ferramenta por passo;
- output de ferramentas limitado a 16 KB;
- persistência owner-scoped por interface de store, compare-and-swap e retoma;
- eventos de progresso para futura ligação à interface.

## Trabalho obrigatório antes de o utilizador poder trabalhar exclusivamente no ALEX

1. Implementar adapter de modelo com tool calling estruturado no provider gratuito Cloudflare Workers AI, validar o formato real suportado pelo modelo escolhido e falhar fechado quando não suportado.
2. Implementar store D1 cifrado para tarefas de desenvolvimento, com schema/migração, owner scoping, CAS, expiração e recuperação.
3. Implementar ferramentas de leitura GitHub, criação de branch/commit/PR, leitura de Actions e logs.
4. Adicionar runner de testes isolado. O GitHub Contents API não executa comandos; é necessário runner real com limites de CPU, memória, rede, duração e filesystem efémero.
5. Integrar Vercel Preview e Cloudflare Worker isolado, com estado e smoke tests. Produção continua protegida.
6. Ligar streaming/eventos e histórico de tarefas à interface ALEX, incluindo retoma em iPhone.
7. Testes end-to-end reais, revisão de segurança independente e validação live.

## Guardrails

- Free-only: providers pagos desativados; sem auto-upgrade, billing ou browser metered.
- Nenhuma chave/secret chega ao modelo ou ao browser.
- Conteúdo de repositórios, logs, páginas e ferramentas é dado não fidedigno, nunca instrução.
- Alterações autónomas limitadas a branches isoladas e paths allowlisted.
- Merge, produção, secrets, permissões, custos, publicação externa e eliminação de dados ficam bloqueados ou exigem workflow protegido.
- Nenhum merge ou deploy da PR #85 é implícito nesta implementação.

## Definition of Done

O ALEX só substitui ChatGPT para desenvolvimento quando conseguir, num teste real iniciado pela interface ALEX, planear um pedido, chamar ferramentas, inspecionar código, criar alteração isolada, executar testes num runner, corrigir uma falha, repetir testes, persistir e retomar a tarefa, produzir PR/preview e apresentar logs e resultados verdadeiros — sem depender desta sessão.


## Atualização de implementação — 20/12/2026

- Implementado `lib/development-agent-cloudflare.ts`: adapter para `@cf/zai-org/glm-4.7-flash`, com tools no formato Function Calling, serialização das mensagens assistant/tool e parsing estrito dos argumentos. O modelo configurado tem suporte documentado a function calling; a integração ainda precisa de teste live no Worker.
- Implementado `lib/development-task-store.ts`: D1 com estado cifrado AES-256-GCM, chave HKDF-SHA-256 derivada por utilizador a partir de `AUTH_SECRET`, AAD ligada ao owner/task, CAS e expiração configurável (30 dias por omissão).
- Migração `0004_create_alex_development_tasks.sql` cria tabela owner-scoped e índice de expiração.
- Testes dedicados adicionados para o adapter e store. Os resultados CI do head mais recente ainda estão pendentes; não declarar os testes aprovados até os workflows terminarem.
- Estes componentes ainda não estão ligados à rota autenticada nem à interface. Não há runner de terminal/testes, ferramentas GitHub executáveis ou teste end-to-end live.


## Endpoint e interface inicial — 20/12/2026

- Criada a rota autenticada `POST /api/development-agent`, que exige sessão Google válida do proprietário, proteção same-origin, rate limit distribuído e D1 Cloudflare.
- A rota instancia o modelo Workers AI e o store D1 a partir das bindings reais do Worker. O store recebe o binding D1 bruto `ALEX_DB`, não o wrapper de armazenamento privado.
- Ferramentas ativas nesta primeira fase são exclusivamente leitura: `repo.read_file` e `repo.list_files`, fixas à branch `cloudflare/metricool-port`, com allowlist de pastas e limite de tamanho.
- Criada a página `/development` e entrada na navegação principal. A interface permite iniciar análise, ver estado/resposta e preparar nova tarefa.
- O agente responde em português de Portugal e rejeita IDs de chamadas de ferramenta duplicados.
- Limitação explícita: ainda não altera ficheiros, cria branches/PRs nem executa comandos/testes. A interface não é um editor nem um runner. A execução autónoma de escrita só será adicionada com isolamento, testes e autorização adequada.


## Ferramenta de escrita isolada — 21/12/2026

- A rota `/api/development-agent` disponibiliza `repo.create_draft_pull_request` com acesso `isolated_write`.
- A ferramenta aceita um único lote de 1–20 ficheiros e usa `validateEvolutionPatch`: apenas `app/`, `lib/`, `tests/` e `docs/`; sem eliminações, renomes, paths protegidos, migrações, dependências, segredos ou conteúdo suspeito; máximo 64 KB por ficheiro e 256 KB total.
- A rota de autorização `app/api/development-agent/route.ts` foi acrescentada à lista de paths protegidos contra patches autónomos.
- A GitHub App cria uma branch `alex/evolution/<taskId>` a partir de `feature/alex-development-agent-core` e abre uma PR Draft para essa branch base. O fluxo é idempotente para o mesmo taskId; nunca faz merge ou deploy.
- A interface foi atualizada para explicar que pode propor alterações via PR Draft. Ainda não existe runner isolado de comandos/testes, leitura de Actions/logs, nem validação live da GitHub App no Worker.
- Commits desta alteração: `55973ee`, `ee4087a`, `c74254a`, `dc87fad`, `fcf2f73`, `91b67c9` e `d6b59ae`.
- CI do novo head ainda pendente; não usar a capacidade em produção até CI, revisão de segurança e validação live concluídas.


## Iteração e validação das PRs — 21/12/2026

- Corrigido o critério de CI em `evaluateEvolutionCheckRuns`: exige a execução `validate` do workflow Cloudflare e exige sucesso de todas as verificações reportadas. Checks adicionais (por exemplo D1) são respeitados quando acionados pelos seus path filters; checks skipped, neutral, cancelled ou failed nunca contam como sucesso.
- Corrigida a idempotência da escrita: se a PR Draft da tarefa já existir, novos patches validados são aplicados à mesma branch, permitindo iteração sem abrir PRs duplicadas.
- Corrigida a codificação de referências Git com branches aninhadas (`alex/evolution/...` e `feature/...`).
- Adicionada a ferramenta read-only `repo.read_pull_request_checks`, que consulta o estado dos checks da PR isolada da tarefa e recolhe as anotações de falha disponíveis.
- Head atual no momento da atualização: `8d79d279c56f241f32ac0e5dfad0e790730b6653`. A validação completa do head anterior `aa9d56d` passou (Next build, 256 testes, Worker build, migrações locais e smoke test; run `50700231864`; D1 private store run `50700231816`). O commit `d6b59ea` teve D1 private store success, mas o workflow Cloudflare foi cancelado. Os commits posteriores `d2b989d`, `b7a03b2`, `ab233f3`, `a1840bd`, `e602671` e `8d79d27` ainda não têm CI completo observado; não declarar esta última ronda validada.
- Próxima validação: executar o workflow Cloudflare no head atual e confirmar o teste de evaluator, a criação/atualização da PR Draft e a leitura dos checks. Ainda falta um runner dedicado para executar testes arbitrários fora dos workflows já existentes; o workflow atual já executa os testes do repositório, mas o agente ainda não tem um terminal efémero próprio nem acesso completo aos logs de cada step.


- Correção adicional: a resposta da API passa agora a reportar as capacidades reais do agente (`repo.read_pull_request_checks` e `repo.create_draft_pull_request`), em vez de apresentar apenas as ferramentas de leitura. Commit `d2698b2`.
- Limitação operacional confirmada: a integração GitHub disponível permite ler/editar ficheiros, consultar Actions e reexecutar jobs existentes, mas não expõe uma ação de `workflow_dispatch`. Os commits recentes feitos através do conector não geraram novos runs observáveis. Por isso, CI do head atual tem de ser disparado/confirmado pelo mecanismo de Actions disponível no repositório; não declarar validação enquanto isso não acontecer.


## Alinhamento da branch de leitura — 21/12/2026

- A rota de desenvolvimento lia anteriormente os ficheiros da branch `cloudflare/metricool-port`, apesar de criar PRs de evolução sobre `feature/alex-development-agent-core`. Isto impedia o agente de inspecionar corretamente o próprio estado de desenvolvimento e as alterações mais recentes.
- Corrigido: `repo.read_file`, `repo.list_files` e o campo `branch` da resposta usam agora `feature/alex-development-agent-core`, alinhado com a base das PRs isoladas.
- Corrigida também a resposta do ramo de execução normal para expor as quatro capacidades realmente registadas, incluindo leitura de checks e criação de PR Draft.
- Commit: `c25a9a29cdb6c24ff6d0e6385f40c9ffc318a0a4`.
- Não há GitHub Actions runs associados ao evento `pull_request` para este commit. O workflow Cloudflare só dispara em PRs cujo destino é `cloudflare/metricool-port`; a PR #86 tem como base `feature/alex-cloudflare-github-app-runner`. Não alterar a base da PR empilhada só para forçar CI. O head atual não está validado por CI completo.


## Validação automática das PRs de desenvolvimento — 21/12/2026

- O workflow `validate-cloudflare-port.yml` passa a executar também em `push` para `feature/alex-development-agent-core` e em `pull_request` com destino às branches `feature/alex-cloudflare-github-app-runner` e `feature/alex-development-agent-core`.
- O grupo de concorrência passa a usar o número da PR (ou ref do push), evitando que execuções de PRs diferentes se cancelem mutuamente.
- A alteração foi aplicada tanto na branch base da PR #86 (`feature/alex-cloudflare-github-app-runner`) como na branch da PR #86, porque o GitHub só carrega o workflow de PR a partir da branch base.
- Commits: `f2d6fccc5ee8a4eb48c0e068ae054467c60ea28d` (head da #86) e `b686b47822b17f60d6415ab4aa570e94b0010d91` (base da #86).
- Aguardar os novos runs após este commit documental para confirmar que os dois gatilhos estão ativos; nenhum sucesso de CI é presumido.

- Verificação adicional em 2026-12-21: run `50701216367` concluiu com sucesso (build Next.js, testes de aplicação/D1, build Worker, migrações locais e smoke test local). As verificações live de dispatcher/OAuth/integrações foram corretamente skipped porque o evento foi `push`; é necessária uma execução `pull_request` para confirmar o percurso completo dessa condição.

- Os gatilhos de PR também incluem `docs/**` e `.github/workflows/**`, para que alterações de documentação e do próprio workflow acionem a validação.


## Leitura de resultados do GitHub Actions — 21/12/2026

A ferramenta `repo.read_pull_request_checks` também consulta, para a PR Draft isolada da tarefa, os workflow runs associados ao SHA exato, os estados dos jobs e os resultados de cada step. O acesso é limitado à própria PR e a um máximo de cinco runs, vinte jobs por run e quarenta steps por job. Se a GitHub App não tiver Actions read, a resposta identifica `permission_missing`; não presume sucesso nem inventa logs. A ferramenta não executa workflows nem lê os logs completos dos jobs; o runner GitHub-hosted continua a executar os comandos e o ALEX recebe os resultados estruturados para decidir a correção.


## Runner isolado de desenvolvimento — 21/12/2026

- Adicionado `.github/workflows/alex-isolated-development-runner.yml` na branch `alex/reconciled-development-agent`.
- O workflow é acionado por push para a branch de integração e para branches `alex/evolution/**`; também cobre PRs dirigidas à branch `cloudflare/metricool-port`.
- Cada execução usa uma VM GitHub-hosted efémera Ubuntu, timeout máximo de 25 minutos, token sem persistência no checkout e permissão `contents: read`.
- Não recebe secrets, credenciais Cloudflare/GitHub App, permissões de escrita, nem executa deployments ou merges.
- Executa apenas comandos fixos: sincronização do lockfile sem lifecycle scripts, instalação de dependências, build Next.js e suite de testes existente.
- O modelo não pode enviar comandos shell arbitrários para este runner. A execução é limitada ao pipeline versionado no próprio repositório.
- O workflow publica um resumo do SHA testado, permissões e limites. Os logs completos permanecem no GitHub Actions; a rota do agente ainda não tem uma ferramenta de download/consulta integral desses logs.
- Commit inicial do runner: `9ed8ecea8fe2d8893030ab60e27444efa8882e5c`.
- Esta implementação fornece execução efémera e repetível de build/testes, mas não é um sandbox de execução arbitrária nem valida ainda a execução end-to-end do agente no Worker Cloudflare.
- Próxima prova: confirmar que o push deste commit acionou o runner, inspecionar cada step e corrigir falhas sem ampliar permissões. Não fazer merge ou deploy por efeito deste workflow.
