# ALEX para Echo Dot — endpoint seguro

Estado: implementação em branch; não publicada nem ativada em produção.

## Arquitetura
- Skill personalizada Alexa, locale inicial `pt-BR`, invocation name `assistente alex`.
- Endpoint: `POST /api/alexa` no Next.js/Vercel.
- Skill ID autorizado no código: `amzn1.ask.skill.167e0f00-960b-4964-8e62-f8eb0fc48b19`.
- Usa apenas sessões OAuth persistentes, cifradas e privadas do ALEX. Não aceita cookies enviados pela Amazon nem devolve tokens.

## Segurança
1. Valida `SignatureCertChainUrl`: HTTPS, hostname `s3.amazonaws.com`, path `/echo.api/`, porta 443; bloqueia query, fragmentos, credenciais e redirects.
2. Obtém certificado com timeout/limite de bytes; valida validade, SAN `echo-api.amazon.com`, cadeia e raiz confiável do Node.js.
3. Verifica `Signature-256` sobre o corpo original antes de interpretar JSON.
4. Rejeita timestamps fora de 150 segundos e Skill ID diferente.
5. Limita tamanho do corpo e pedidos; respostas `no-store`.
6. Exige sessão persistente da conta Google proprietária autorizada.
7. Emparelha o ID Alexa do utilizador com um código de oito algarismos; binding cifrado em Blob privado, create-only e sem possibilidade de substituição.
8. Primeira versão apenas de leitura: agenda, próximo compromisso e tarefas.

## Variáveis de ambiente
- `ALEXA_PAIRING_CODE`: segredo de oito algarismos, apenas Production, tipo sensitive. Nunca guardar no GitHub ou Notion.
- Reutiliza `AUTH_SECRET`, `ALEX_ALLOWED_GOOGLE_EMAIL` e `BLOB_READ_WRITE_TOKEN`.

O emparelhamento e sessões persistentes só funcionam em `VERCEL_ENV=production`. Preview não lê nem altera esses dados.

## Comandos
- `PairALEXIntent`: associação inicial.
- `GetTodayPlanIntent`: agenda e tarefas Todoist com vencimento hoje.
- `GetNextEventIntent`: próximo compromisso nos 30 dias seguintes.
- `GetTasksIntent`: tarefas ALEX no Calendar e Todoist.
- Help, Stop e Cancel.

## Deployment
A branch `feature/alexa-echo-dot` parte de `security/hardening-api-boundaries`. PR #17 está aberta e pronta para revisão, ainda sem merge. A Preview Vercel do commit anterior está READY, mas protegida por autenticação; o runtime Alexa não foi validado. O commit atual tem build TypeScript/Next.js aprovado; CodeQL ainda está em execução. Não fazer merge nem publicar em produção até concluir a validação de segurança e o teste runtime autorizado.

## Referências Amazon
- https://developer.amazon.com/docs/custom-skills/host-a-custom-skill-as-a-web-service.html
- https://developer.amazon.com/docs/alexa/custom-skills/security-testing-for-an-alexa-skill.html
