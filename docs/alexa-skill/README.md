# ALEX para Echo Dot — preparação da Skill

Estado: **modelo de interação inicial preparado; endpoint ainda não implementado nem publicado**.

## Objetivo da primeira versão

Skill personalizada (não Smart Home) para o Echo Dot, com estas ações iniciais, apenas de leitura:

- Consultar os compromissos de hoje no Google Calendar.
- Consultar o próximo compromisso.
- Consultar tarefas pendentes no Todoist e tarefas ALEX no Google Calendar.
- Responder a Help, Stop e Cancel.

A criação de tarefas e eventos fica fora da primeira versão. Será adicionada apenas depois de existir confirmação explícita por voz e proteção contra pedidos repetidos.

## Idioma

A Amazon Skills Kit não oferece locale `pt-PT` para modelos de interação personalizados. O modelo inicial usa `pt-BR` por compatibilidade técnica; as respostas do serviço ALEX devem ser redigidas em português europeu. É necessário testar a compreensão no Echo Dot antes de ativar a Skill no dispositivo.

## Estado técnico atual

- Repositório: `LFSP2050/Alex--Assistente`.
- Base: `security/hardening-api-boundaries` (PR #17 ainda não integrada).
- Branch desta preparação: `feature/alexa-echo-dot`.
- O projeto já possui APIs internas para Google Calendar e Todoist, mas estas usam cookies de sessão do navegador. **Não podem ser chamadas diretamente pela Alexa**, que não envia esses cookies.
- O serviço Alexa terá de ler sessões persistentes apenas no servidor, sem expor tokens Google/Todoist ao dispositivo ou à Amazon.

## Requisitos obrigatórios antes de ligar o Echo Dot

1. Endpoint HTTPS dedicado para a Skill.
2. Verificação da assinatura `Signature-256` e do certificado `SignatureCertChainUrl` da Amazon, incluindo validação rigorosa do URL do certificado e timestamp do pedido.
3. Verificação do `applicationId` da Skill e autorização de um único utilizador proprietário; a Skill deve permanecer em desenvolvimento/privada durante os testes.
4. Leitura de sessões persistentes Google/Todoist exclusivamente no servidor. Nunca devolver access tokens ou refresh tokens.
5. Respostas sem dados pessoais desnecessários; limites de tamanho e rate limiting.
6. Registos sem tokens, cookies, conteúdo sensível ou dados pessoais.
7. Testes com pedidos assinados válidos e inválidos antes de qualquer ativação.

## Configuração manual futura na Amazon

Na Alexa Developer Console, criar uma Skill do tipo **Custom**, escolher o modelo inicial `pt-BR` e importar `interactionModels/custom/pt-BR.json`. Não publicar na loja: manter em desenvolvimento para o Echo Dot associado à conta de teste.

## Próxima etapa de implementação

Criar o endpoint `/api/alexa` com validação criptográfica completa da origem Amazon, autorização do utilizador proprietário e acesso apenas de leitura às integrações já existentes. Depois, testar em Preview antes de qualquer deployment de produção.

## Referências oficiais

- https://developer.amazon.com/docs/custom-skills/host-a-custom-skill-as-a-web-service.html
- https://developer.amazon.com/docs/custom-skills/understanding-custom-skills.html
- https://developer.amazon.com/docs/alexa/custom-skills/interaction-model-schema.html
