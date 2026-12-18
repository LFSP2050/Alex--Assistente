# ALEX — publicação isolada no Cloudflare

## Âmbito

Esta instância é independente da Vercel Production. Usa o Worker `alex-assistente-metricool`, a base D1 `alex-assistente-metricool` com jurisdição EU e as credenciais próprias `ALEX_CLOUDFLARE_*` guardadas nos GitHub Actions Secrets. Não copiar credenciais da Vercel.

## Pré-requisitos do workflow

- `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN`.
- `ALEX_CLOUDFLARE_AUTH_SECRET` e `ALEX_CLOUDFLARE_CRON_SECRET` (mínimo 32 caracteres cada).
- `ALEX_CLOUDFLARE_GOOGLE_CLIENT_ID`, `ALEX_CLOUDFLARE_GOOGLE_CLIENT_SECRET` e `ALEX_CLOUDFLARE_OWNER_EMAIL`.
- `ALEX_CLOUDFLARE_VAPID_PUBLIC_KEY` e `ALEX_CLOUDFLARE_VAPID_PRIVATE_KEY`.

Os valores nunca devem ser colocados no repositório, issues, pull requests ou conversas.

## Execução e validação

O workflow protegido `Deploy ALEX to Cloudflare Free — Metricool port` valida as credenciais antes de qualquer operação remota, prepara o build, cria ou reutiliza apenas uma base D1 com jurisdição EU, aplica migrações e publica o Worker. No fim verifica homepage, agentes, metadados OAuth Google/Metricool/Todoist, chave Web Push e inferência Workers AI.

A autenticação Google, Metricool e Todoist deve ser autorizada novamente na instância Cloudflare. O callback Google apresentado pelo workflow tem de ser registado na Google Cloud Console. As sessões da Vercel não são copiadas.

## Limites

Não fazer merge deste port para a branch de produção nem alterar a Vercel Production. Não publicar conteúdo social automaticamente. Não ativar planos pagos ou serviços com cobrança. Workers AI deve permanecer no plano gratuito; falhar fechado quando a quota gratuita se esgotar.

## Estado inicial

A CI local/isolada tem de estar verde antes do deploy. A conclusão operacional só pode ser declarada depois dos smoke tests live e da autenticação OAuth real.
