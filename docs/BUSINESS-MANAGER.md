# ALEX Business Manager — Fase 1

## Objetivo
Adicionar ao ALEX um espaço privado para preparar e gerir um micro-negócio digital, começando com ferramentas gratuitas e sem stock ou logística física.

## Estado desta fase
- Painel isolado em `/business`.
- API autenticada pela sessão Google ou Todoist do proprietário.
- Estado guardado em Cloudflare D1 através do registo privado existente.
- Conteúdo do negócio cifrado com a chave de aplicação antes de ser guardado.
- Geração do plano exclusivamente com Cloudflare Workers AI; não encaminhar para fornecedores pagos.
- Rascunhos de produtos guardados em privado; sem publicação, checkout, pagamentos ou contacto com clientes.

## Hipótese inicial
Guia digital prático para organização doméstica em 30 minutos, com checklists e planos simples. É uma hipótese a validar, não uma afirmação de procura comprovada.

## Regras
1. Não ativar serviços pagos, subscrições ou publicidade.
2. Não publicar, enviar mensagens a clientes ou assumir compromissos externos.
3. Não movimentar dinheiro nem alterar dados bancários.
4. Não inventar vendas, procura, preços ou métricas.
5. Marcar claramente estimativas e hipóteses.
6. Manter a produção Vercel inalterada; validar primeiro na branch isolada Cloudflare.

## Próximas fases
- Fase 2: pesquisa de mercado gratuita com fontes e registo das evidências.
- Fase 3: criação do produto digital completo e página de venda em rascunho.
- Fase 4: integração de loja/plataforma com checkout e entrega digital, sem publicar sem aprovação.
- Fase 5: painel de vendas, custos, margem e desempenho.
- Fase 6: rotinas autónomas de análise e otimização dentro dos limites aprovados.
