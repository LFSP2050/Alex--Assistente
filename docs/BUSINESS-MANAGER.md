# ALEX Business Manager — Fase 1

## Objetivo
Integrar no ALEX um espaço privado para preparar e gerir negócios digitais, começando com ferramentas gratuitas e sem stock ou logística física.

## Estado desta fase
- Painel isolado em `/business`.
- API autenticada pela sessão Google ou Todoist do proprietário.
- Estado guardado em Cloudflare D1 através do registo privado existente.
- Conteúdo do negócio cifrado com a chave de aplicação antes de ser guardado.
- Geração do plano exclusivamente com Cloudflare Workers AI; não encaminhar para fornecedores pagos.
- Rascunhos de produtos guardados em privado; sem publicação, checkout, pagamentos ou contacto com clientes.
- Política persistente do proprietário: autonomia `FULL`, capital `REVENUE`, capital inicial `0` cêntimos.
- Política financeira: apenas dinheiro efetivamente recebido, depois de custos pagos, reembolsos e reservas fiscal/operacional, pode ser considerado para reinvestimento.
- Aprovação continua obrigatória para despesas externas, subscrições, publicidade paga, publicações públicas, movimentações financeiras e compromissos legais/fiscais.
- Os registos de estado v1 são lidos e convertidos em memória para v2, preservando ideia, plano e produtos; são gravados no novo formato na próxima operação de escrita.
- Não é necessária migração D1: os dados do módulo usam o registo privado cifrado existente.

## Hipótese inicial
Guia digital prático para organização doméstica em 30 minutos, com checklists e planos simples. É uma hipótese a validar, não uma afirmação de procura comprovada.

## Regras
1. Não ativar serviços pagos, subscrições ou publicidade.
2. Não publicar, enviar mensagens a clientes ou assumir compromissos externos.
3. Não movimentar dinheiro nem alterar dados bancários.
4. Não inventar vendas, procura, preços ou métricas.
5. Marcar claramente estimativas e hipóteses.
6. Manter a produção Vercel inalterada; validar primeiro na branch isolada Cloudflare.
7. Nunca calcular capital disponível com encomendas não pagas ou vendas apenas estimadas.
8. Não executar reinvestimentos automaticamente enquanto o mecanismo de pagamentos e os limites de despesa não forem explicitamente autorizados e testados.

## Próximas fases
- Fase 2: pesquisa de mercado gratuita com fontes e registo das evidências.
- Fase 3: criação do produto digital completo e página de venda em rascunho.
- Fase 4: integração de loja/plataforma com checkout e entrega digital, sem publicar sem aprovação.
- Fase 5: painel de vendas, custos, margem e desempenho.
- Fase 6: rotinas autónomas de análise e otimização dentro dos limites aprovados.

## Staging deployment — 19/12/2026
- Deployed to the isolated Cloudflare Worker: `https://alex-assistente-metricool.pratas-luis2001.workers.dev`.
- Dashboard path: `/business`.
- Deployment workflow passed local Worker/D1 smoke tests, `/business` page check, unauthenticated `/api/business` rejection, remote EU D1 migrations, Worker deployment and live checks.
- The Business Manager API requires an authenticated Google or Todoist owner session. Vercel sessions are not copied to the isolated Worker.
- Firecrawl remains unavailable because its API key is not configured in the Worker; do not use paid research tools.
- Store integration, automated delivery, payment processing, customer support and recurring business optimization are not implemented yet.

## FULL + REVENUE foundation — 20/12/2026
- Implemented in branch `feature/business-manager-full-revenue`.
- Extended encrypted business state to version 2 with fixed validated autonomy/capital policy.
- Preserved backwards compatibility with existing version 1 records.
- Added a pure integer-cents calculation for reinvestment availability, excluding unpaid revenue and subtracting paid costs, refunds, tax reserve and operating reserve.
- Added tests for defaults, policy tampering, invalid financial values and reinvestment arithmetic.
- No D1 schema migration, paid service, external publication or production deployment is part of this change.
- Pending: run validation workflow, review results, then merge into the Cloudflare development branch and deploy to isolated Worker only after successful checks.
