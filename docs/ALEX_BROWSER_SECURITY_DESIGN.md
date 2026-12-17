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
