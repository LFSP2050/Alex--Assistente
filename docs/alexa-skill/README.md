# ALEX para Echo Dot — Cloudflare Workers

Estado: endpoint publicado e verificado no Worker Cloudflare Free. A produção Vercel permanece intacta.

## Arquitetura
- Alexa Custom Skill, locale pt-BR, invocation name `assistente alex`.
- Endpoint: `POST /api/alexa` no Worker Cloudflare `alex-assistente-metricool`.
- Skill ID autorizado: `amzn1.ask.skill.167e0f00-960b-4964-8e62-f8eb0fc48b19`.
- Usa sessões Google/Todoist cifradas e persistidas no D1 EU do ALEX.
- O registo de associação Alexa é cifrado com `AUTH_SECRET` e guardado em D1 com operação create-only.

## Segurança
1. Valida a origem HTTPS e o caminho do certificado Alexa em S3, sem query, credenciais ou redirects.
2. Limita tamanho e tempo de obtenção do certificado; valida validade, SAN `echo-api.amazon.com`, cadeia e raiz Amazon Root CA 1 fixada no código.
3. Verifica `Signature-256` sobre o corpo original antes de interpretar JSON.
4. Rejeita timestamps fora de 150 segundos e Skill ID diferente.
5. Aplica rate limit distribuído em D1 e respostas `no-store`.
6. Exige sessão persistente da conta Google proprietária autorizada.
7. Emparelha o ID Alexa com um código de oito algarismos; binding cifrado em D1 e create-only.
8. Primeira versão apenas de leitura: agenda, próximo compromisso e tarefas.

## Configuração necessária
- `ALEXA_PAIRING_CODE`: segredo de oito algarismos como secret do Worker Cloudflare. No pipeline GitHub Actions, mapear o secret do repositório `ALEX_CLOUDFLARE_PAIRING_CODE` para `ALEXA_PAIRING_CODE`. Não guardar o código no repositório, logs ou Notion.
- Reutiliza `AUTH_SECRET` e `ALEX_ALLOWED_GOOGLE_EMAIL` já existentes no Worker.
- O callback Google e Todoist continuam a usar o domínio público Cloudflare configurado em `ALEX_APP_URL`.

## Intents
- `PairALEXIntent`: associação inicial.
- `GetTodayPlanIntent`: agenda e tarefas Todoist com vencimento hoje.
- `GetNextEventIntent`: próximo compromisso nos 30 dias seguintes.
- `GetTasksIntent`: tarefas ALEX no Calendar e Todoist.
- Help, Stop e Cancel.

## Deployment
Esta implementação é destinada ao Worker Cloudflare Free. Não requer Vercel Blob, Vercel Preview nem alteração à produção Vercel. O teste com o Echo Dot e a alteração do endpoint na consola Amazon continuam a exigir a configuração final do endpoint após o Worker ficar publicado.


## Integração Cloudflare — 2026-12-20

- PR #74 integrado por squash na branch `cloudflare/metricool-port`, commit `ebedae57ed9f58b3859e42eea712a351bfbfcc02`.
- Build Next.js, 220 testes da suite, build OpenNext Worker, migrações D1 locais e smoke test local do endpoint Alexa POST-only passaram em GitHub Actions run [50656961817](https://github.com/LFSP2050/Alex--Assistente/actions/runs/50656961817).
- O endpoint usa D1 privado; o deployment remoto ainda precisa de ser confirmado.
- O secret GitHub Actions `ALEX_CLOUDFLARE_PAIRING_CODE` é opcional no workflow. Sem esse secret, o endpoint publica mas o emparelhamento Alexa permanece bloqueado até ser configurado.
- A consola Amazon não foi alterada e o teste real Echo Dot continua pendente.


## Deployment confirmado — 2026-12-20

- Worker: [https://alex-assistente-metricool.pratas-luis2001.workers.dev](https://alex-assistente-metricool.pratas-luis2001.workers.dev)
- Versão Cloudflare: `258c51eb-e9c0-4db5-af05-d8cc04b698f3`.
- Deployment GitHub Actions [50657230501](https://github.com/LFSP2050/Alex--Assistente/actions/runs/50657230501): build, testes, migrações D1 locais/remotas EU, smoke tests e verificação live dos endpoints públicos concluídos com sucesso.
- Teste live adicional `GET /api/alexa`: HTTP 405 Method Not Allowed, comportamento esperado para endpoint POST-only; confirma que a rota está publicada.
- O log de deployment mostrou `ALEXA_PAIRING_CODE` vazio. O endpoint está publicado, mas o emparelhamento não funciona até criar o secret de repositório `ALEX_CLOUDFLARE_PAIRING_CODE` com exatamente oito algarismos e voltar a executar o deployment.
- A consola Amazon ainda não foi alterada. Endpoint a configurar na Skill: `https://alex-assistente-metricool.pratas-luis2001.workers.dev/api/alexa`.
- Não foi executada inferência live Workers AI para preservar a quota gratuita; o deploy e endpoints públicos foram validados.


## Reexecução após configuração do código de emparelhamento — 2026-12-20

- O utilizador confirmou que criou o secret GitHub Actions `ALEX_CLOUDFLARE_PAIRING_CODE` (valor não partilhado no chat).
- Reexecutar o deployment Cloudflare para sincronizar `ALEXA_PAIRING_CODE` no Worker; confirmar o resultado do workflow antes de declarar o emparelhamento operacional.


## Diagnóstico temporário da integração — 2026-12-20

- Adicionado registo de erros de verificação/execução Alexa sem registar corpo do pedido, assinatura, código de emparelhamento, user ID ou tokens.
- O próximo deployment abre uma janela temporária de observabilidade Cloudflare Workers Tail por 600 segundos para identificar a rejeição real enviada pela Amazon.
- O endpoint, validações de segurança e dados de produção não foram enfraquecidos.


## Diagnóstico Alexa persistente em D1 — 2026-12-20

- O diagnóstico temporário foi reforçado: o endpoint grava apenas o último evento sanitizado em `alex/diagnostics/alexa/latest` na base D1 já existente.
- O registo contém data/hora, ID aleatório, fase da validação e detalhe técnico limitado; nunca guarda corpo JSON, assinatura, Alexa user ID, e-mail, tokens ou código de emparelhamento.
- A janela de observabilidade foi ampliada para 10 minutos para permitir o teste no simulador móvel.
- Após a janela, o workflow consulta a linha de diagnóstico na D1 remota e apresenta o resultado nos logs do GitHub Actions.
- Sem nova tabela ou migração; reutiliza `alex_private_records`. O endpoint mantém todas as validações de assinatura, timestamp, Skill ID, rate limit e emparelhamento.
