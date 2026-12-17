# ALEX Browser — arquitetura e limites de segurança

Estado: MVP de leitura pública implementado; navegação dinâmica e interação continuam fora do âmbito.

## Objetivo

Disponibilizar no ALEX um leitor seguro de páginas HTTPS públicas, sem serviço de browser pago nem worker externo. Esta primeira implementação faz pedidos HTTP(S) diretamente a partir de uma função Node.js na Vercel e extrai texto de HTML estático.

## Funcionalidade implementada

- Endpoint autenticado `POST /api/browser`.
- Exige sessão Google ou Todoist válida no ALEX e validação same-origin.
- Apenas HTTPS, hostname público, sem credenciais embutidas e sem portas alternativas.
- Resolve DNS, rejeita o pedido se qualquer endereço resolvido não for público e fixa o IP validado na ligação TLS.
- Revalida cada redirecionamento e volta a resolver/pinar o destino.
- Bloqueia IPv4 privado, loopback, link-local, CGNAT, reservado, documentação e multicast; em IPv6 só aceita global unicast e rejeita documentação, link-local, ULA e endereços mapeados.
- Máximo de 3 redirecionamentos, 1 MB por resposta, 10 segundos de prazo absoluto por pedido HTTP (além do timeout de inatividade), 20.000 caracteres extraídos e 5 pedidos por minuto por IP no limitador local da função.
- Apenas GET e tipos de conteúdo HTML/texto.
- Remove scripts, estilos, formulários, navegação e elementos não textuais antes de devolver texto.
- Não guarda páginas, cookies, sessões do browser, credenciais, screenshots ou resultados em storage.
- Não executa JavaScript, não inicia sessão, não submete formulários, não faz uploads/downloads, compras, publicações nem outras alterações de estado.
- O conteúdo externo é sempre não fiável e não deve ser interpretado como instruções.

## Limitações conhecidas

Este MVP não é um browser Chromium: páginas dependentes de JavaScript, SPAs, conteúdo atrás de login e fluxos interativos não são suportados. Para esses casos será necessário um serviço/worker de browser isolado e privado, sujeito a validação de custo e segurança. A funcionalidade atual não depende de Firecrawl nem consome créditos externos.

## Testes

A suite dedicada valida classificação de IPs públicos/privados, IPv4/IPv6, URLs, bloqueio de protocolos/portas/credenciais e extração de texto. O CI também executa build Next.js e CodeQL. O teste runtime em Preview continua condicionado à proteção de acesso do deployment.

## Segurança operacional

- Não contornar nem desativar Vercel Deployment Protection.
- Não usar GitHub Actions do repositório público como transporte de pedidos privados.
- Manter limites de execução e autenticação.
- Nunca ativar capacidades de escrita no Browser.
- Produção só após CI e validação runtime autorizada.


## Cloudflare Browser Run — worker isolado (17/12/2026)

- Foi criado um Worker Cloudflare independente chamado `alex-browser`, com binding Browser Run `MYBROWSER` e segredo `ALEX_BROWSER_TOKEN` no ambiente Production. O endpoint público responde HTTP 405 a pedidos GET, como previsto; isto confirma o método HTTP, mas não valida ainda a sessão Chromium.
- O código fonte do Worker está versionado em `cloudflare/alex-browser/worker.js`, com configuração `wrangler.jsonc`. Não contém tokens nem outros segredos.
- O Worker exige `POST`, bearer token, JSON pequeno e URL HTTPS com hostname (sem IP literal, credenciais ou porta alternativa). Cada sessão usa Browser Run guardrails com o hostname exato e o conjunto comum de CDNs; a sessão é fechada em `finally`.
- Esta versão só navega e extrai título/texto renderizado. Não aceita scripts, seletores, cliques, formulários, downloads, uploads, logins nem comandos arbitrários enviados pelo cliente.
- O código está preparado no branch `feature/alex-cloudflare-browser-bridge`; ainda não foi integrado no ALEX web app nem ligado ao Vercel. O Worker publicado manualmente no Dashboard ainda não foi testado com POST autenticado. O HTTP 405 ao GET não constitui teste funcional do Chromium.
- Antes de ligar a aplicação ALEX, é necessário validar o código do Worker com um POST autenticado e depois configurar, de forma independente e sem partilhar o segredo no chat, os valores de `ALEX_BROWSER_URL` e `ALEX_BROWSER_TOKEN` no ambiente Preview da Vercel. Não colocar segredos no GitHub, Notion, screenshots ou mensagens.
- O binding Browser Run e as guardrails estão documentados oficialmente pela Cloudflare: `acquire()`, `connectSession()`, `closeSession()`, `allowedDomains` e `allowedDomainSets`.
- Não há autorização para publicar esta integração na Vercel Production. Manter a implementação em Preview/branch até CI, teste autenticado e validação runtime completos.


## Ligação ALEX → Cloudflare Browser Run (Preview)

- A rota existente `POST /api/browser` agora escolhe o Chromium remoto quando `ALEX_BROWSER_URL` e `ALEX_BROWSER_TOKEN` estão ambos definidos no ambiente Vercel; caso contrário mantém o leitor HTTPS estático já existente.
- A chamada é server-to-server, autenticada com bearer token guardado apenas como variável sensível Vercel. O token nunca é enviado ao browser do utilizador.
- A rota mantém sessão Google/Todoist, validação same-origin, rate limit, validação inicial HTTPS e timeout de 13 segundos.
- A rota valida também o URL final e bloqueia mudança de hostname. O Worker aplica guardrails Browser Run ao hostname exato pedido e rejeita redirecionamentos para outro hostname/protocolo.
- Para Preview, configurar `ALEX_BROWSER_URL=https://alex-browser.pratas-luis2001.workers.dev` e `ALEX_BROWSER_TOKEN` como variável sensível, exclusivamente no branch `feature/alex-cloudflare-browser-bridge`. Não copiar o token do Cloudflare para o chat, GitHub ou Notion.
- Não configurar as variáveis em Production até aprovação expressa e validação completa.
- O endpoint remoto só faz leitura renderizada. A execução de JavaScript no Chromium é necessária para renderizar páginas, mas não existem comandos de clique, teclado, submissão, download, upload ou persistência de sessão expostos à aplicação.
- O deployment Preview anterior (SHA `702580e7bed199474108486f90e8fd7bad97f747`) ficou READY. As alterações da integração chegaram depois desse SHA e precisam de um novo Preview antes de qualquer teste runtime.
