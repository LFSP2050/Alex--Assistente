# ALEX — Executor de autoevolução seguro

Estado: fila cifrada e validador de patches implementados; aplicação e execução de código ainda não ativadas.

## Limites da primeira versão
- O endpoint de execução exige a sessão Google autenticada do proprietário e uma proposta existente, ainda não processada.
- O patch é limitado a 20 ficheiros, 64 KB por ficheiro e 256 KB no total.
- Só permite add/update em `app/`, `lib/`, `tests/` e `docs/`.
- Bloqueia workflows, migrações, dependências, configuração de deploy, autenticação, segurança e os próprios módulos de política/executor.
- Bloqueia operações delete/rename, caminhos absolutos, traversal, duplicados, binários e padrões comuns de credenciais.
- Os pedidos ficam cifrados no D1 e associados ao proprietário. GET não devolve o conteúdo dos patches.
- O pedido fica `queued` e `execution: not_started`. A rota não cria branches, não escreve no GitHub e não executa código.

## Próxima integração do runner
1. Obter credencial GitHub de instalação com permissões mínimas, guardada apenas como Cloudflare secret; nunca aceitar token no pedido.
2. Consumir jobs com lease/claim atómico e idempotência D1.
3. Criar branch a partir de SHA fixo da branch de runtime.
4. Aplicar apenas patches aprovados pelo validador.
5. Executar workflow GitHub Actions isolado, sem secrets de produção, com timeout e limites.
6. Rejeitar o merge/deploy automático; abrir PR Draft para revisão.
7. Guardar logs sanitizados, SHA, resultado de testes e plano de rollback.
8. Testar falhas, replay, concorrência, owner isolation e rollback.

## Invariantes
- Nenhuma execução em main ou branch de produção.
- Nenhum acesso a segredos de produção no runner.
- Nenhum gasto, publicação externa, alteração de permissões ou eliminação de dados.
- Modelo nunca autentica o proprietário nem pode alterar as próprias políticas.
- Ausência de credencial, falha D1 ou validação incompleta bloqueia a execução.
