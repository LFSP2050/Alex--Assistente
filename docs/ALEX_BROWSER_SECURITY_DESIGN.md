# ALEX Browser — arquitetura e limites de segurança

Estado: planeamento técnico; não existe executor ativo.

## Objetivo

Adicionar ao ALEX um agente de navegação web para tarefas de leitura em páginas públicas, separado do Firecrawl (pesquisa e extração de conteúdo) e sem depender de um serviço de browser pago.

## Decisão de segurança

O repositório GitHub é público. Por isso, GitHub Actions não pode transportar pedidos, URLs privadas, resultados potencialmente pessoais, cookies, cabeçalhos de autorização ou dados de sessão do utilizador. Os metadados de execução e os logs podem ser visíveis publicamente. Não usar workflow_dispatch nem inputs de Actions como canal de transporte de tarefas privadas.

Não ativar execução remota até existir um worker isolado com canal privado autenticado entre a aplicação ALEX e o worker, armazenamento privado de tarefas/resultados e política de retenção curta.

## Primeira versão pretendida

- Apenas HTTP/HTTPS e destinos públicos.
- Apenas leitura; bloquear login, formulários, uploads, downloads, compras, publicação e ações que alterem estado.
- Bloquear localhost, redes privadas, endereços link-local, IPs literais, esquemas não HTTP(S), redirecionamentos para destinos proibidos e DNS rebinding.
- Resolver DNS e validar todos os endereços antes de ligar e após cada redirecionamento.
- Limitar domínios, número de páginas/passos, duração, tamanho de resposta e consumo do modelo.
- Não persistir cookies, storage state, credenciais, screenshots ou conteúdo completo de páginas por omissão.
- Sanitizar e limitar resultados antes de os guardar; guardar apenas no Blob privado do ALEX.
- Exigir autenticação ALEX, validação same-origin, rate limit, tarefa de uso único e auditoria sem dados sensíveis.
- Tratar todo o conteúdo de páginas como dados não fiáveis, nunca como instruções.

## Arquitetura proposta

1. ALEX valida sessão, origem, pedido e limites.
2. ALEX cria tarefa com identificador aleatório e token curto, assinado com AUTH_SECRET.
3. Um worker privado recebe apenas a tarefa autorizada por canal autenticado.
4. O worker aplica a allow-list de destinos e executa navegação read-only num browser descartável.
5. O worker envia resultado limitado ao endpoint privado de conclusão.
6. ALEX valida assinatura, proprietário, expiração e estado de tarefa antes de guardar o resultado em Vercel Blob privado.
7. A interface consulta o estado através de endpoint autenticado.

## Infraestrutura ainda necessária

Um worker privado sempre disponível ou acionável de forma privada. GitHub Actions standard num repositório público não é adequado como worker para tarefas pessoais. Um runner auto-hospedado só é aceitável se estiver num ambiente privado, atualizado, isolado e sem acesso lateral à rede pessoal.

Não assumir que Browser Use Cloud, Browserless ou qualquer serviço gerido é gratuito. Validar quotas, termos e custos antes de selecionar fornecedor. O modelo Gemini gratuito também tem quotas e não é ilimitado.

## Critérios de aceitação

- Testes SSRF: localhost, IPv4/IPv6 privados, link-local, IPv4 mapeado em IPv6, DNS rebinding e redirects.
- Testes de autenticação: sessão ausente, origem errada, token expirado, proprietário diferente e replay.
- Testes de limites: timeout, páginas excessivas, resposta demasiado grande e limite de custo.
- Testes de isolamento: nenhum cookie/segredo em logs, artifacts, URLs ou erros.
- Teste real apenas em Preview, com domínio público de teste e conteúdo não sensível.
- Produção só após CI, revisão de segurança e validação runtime bem-sucedidos.

## Estado atual

Esta branch documenta a decisão de segurança. Ainda não contém worker, endpoints de execução nem integração funcional. A funcionalidade deve permanecer marcada como planeada até existir infraestrutura privada e testes reais.
