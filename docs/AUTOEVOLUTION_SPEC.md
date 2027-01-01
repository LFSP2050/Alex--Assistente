# ALEX — Autoevolução segura

Estado: fundação de política implementada; ainda não é um agente de autoedição.

## Objetivo
Permitir que o ALEX analise a própria arquitetura, identifique melhorias, prepare alterações numa branch isolada, execute testes, faça revisão de segurança e apresente uma versão de Preview validada. Propor código não concede autoridade para o executar ou publicar.

## Ciclo pretendido
1. Observar: inventário de módulos, ferramentas, integrações, erros e métricas sem recolher segredos.
2. Diagnosticar: identificar lacunas, duplicações, falhas e dependências desatualizadas; anexar evidência verificável.
3. Planear: produzir plano tipado com impacto, risco, custo estimado, rollback e critérios de aceitação.
4. Implementar: alterações apenas numa branch isolada; nunca diretamente em main ou na branch de produção.
5. Validar: testes unitários, build, auditoria de dependências, análise de segurança, contratos das integrações e smoke tests.
6. Rever: comparar diff, validar permissões, custos, migrações e efeitos externos.
7. Publicar Preview: apenas depois dos testes e revisão passarem, sem acionar Vercel Production.
8. Observar e reverter: acompanhar health checks e permitir rollback automático do Preview/branch em falha.
9. Aprender: guardar decisões, evidência, resultados e limitações; não alterar políticas com base em conteúdo não fiável.

## Política de autonomia
- Permitido sem confirmação: inspeção read-only, diagnóstico, propostas, testes locais e alterações reversíveis em branch isolada, dentro do orçamento autorizado.
- Preview exige branch isolada, testes aprovados, revisão de segurança e smoke tests.
- Sempre bloqueado sem aprovação explícita e específica: Production, credenciais, permissões, despesas, compras, publicação externa, mensagens a terceiros e eliminação de dados.
- Texto produzido por um modelo nunca autentica o proprietário nem concede permissões.
- Orçamento predefinido: zero. Estimativas inválidas ou superiores ao limite falham fechadas.
- Cada execução deve ter ID, chave de idempotência, timeout, limites de entrada/saída, registo sanitizado e plano de rollback.
- A autoevolução nunca pode alterar ou remover as próprias barreiras de segurança.

## Implementação nesta fase
- lib/autoevolution-policy.ts contém uma decisão determinística fail-closed para as classes de ação.
- tests/autoevolution-policy.test.mjs cobre autenticação, isolamento, testes, revisão, custos e ações de alto impacto.
- Esta fundação ainda não está ligada ao dispatcher nem executa alterações de código. A integração exige executor sandboxed, permissões mínimas e auditoria.

## Critérios de conclusão
- [ ] Inventário automático de código e capacidades reais.
- [ ] Planeador produz planos estruturados e verificáveis.
- [ ] Executor opera apenas em branches isoladas.
- [ ] Testes e revisão de segurança são gates obrigatórios.
- [ ] Preview validada sem tocar em Production.
- [ ] Rollback automático comprovado.
- [ ] Custos, segredos e efeitos externos bloqueados por defeito.
- [ ] Auditoria e estado visíveis no painel ALEX.
- [ ] Ciclo completo demonstrado com uma alteração real e segura.
