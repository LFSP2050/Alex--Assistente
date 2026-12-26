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

## Verificação operacional — 2026-12-20

- O commit `b2c12aac796dc5c587fd984c23a368e79879bbdd` foi publicado pelo GitHub Actions run `50666338334`; todos os 17 passos do job de deploy terminaram com sucesso, incluindo build, testes, migrações D1 EU, publicação e verificações públicas.
- O PR #78 foi integrado no commit `279b4172156679595c195da7a43d87dd8f307aaa`. A validação de CI desse commit passou, mas o job de deploy foi explicitamente `skipped`, porque a mensagem do commit não continha o marcador `[deploy-isolated-metricool]`.
- A publicação desta revisão deve voltar a executar o workflow completo. O resultado de CI não substitui a confirmação de publicação.
- O diagnóstico Alexa continua inconclusivo: na janela anterior não foi observado um pedido `POST /api/alexa` e não foi criado registo de diagnóstico D1. É necessário um novo pedido real da Skill durante uma janela de captura para identificar a falha.
- O controlo de emergência está publicado, mas ainda não foi validado com sessão autenticada no browser. A autenticação usa a sessão Google allowlisted; não existe ainda MFA independente nem cancelamento comprovado de operações que já estejam em curso.
- A ligação Alexa continua dependente do secret privado de emparelhamento de oito dígitos e da validação de ponta a ponta com a consola Amazon/Echo. Não registar nem expor o secret no repositório.

A conclusão operacional permanece pendente até haver evidência de autenticação OAuth real, integração Alexa testada e verificação do controlo de emergência.


## Preparação de nova publicação isolada — 2026-12-26

- O candidato atual na branch `cloudflare/metricool-port` é o commit `402d390ed95f363c3890c1ab8c07b5db71840735`.
- Para este commit, os workflows `Validate ALEX` (run `51871513496`) e `Validate Cloudflare port` (run `51871513423`) terminaram com sucesso; a validação de D1 privada (run `51871517818`) também terminou com sucesso.
- O workflow `Deploy ALEX to Cloudflare Free — Metricool port` (run `51871513485`) foi `skipped`, porque a mensagem do commit não continha `[deploy-isolated-metricool]`. O workflow exige esse marcador num push para esta branch, ou dispatch manual com `confirm_deploy=true`.
- Esta revisão documental solicita uma nova execução do workflow isolado através do marcador no commit. A execução deve validar novamente as credenciais e o alvo antes de alterar o Worker; se algum pré-requisito falhar, o deployment deve parar sem contornar as verificações.
- Âmbito mantido: apenas Worker Cloudflare Free e D1 EU; sem merge para `main`, sem alteração da Vercel Production, sem upgrade pago e sem publicação social.
- A publicação só será considerada concluída após o workflow terminar com sucesso e os endpoints live serem confirmados. OAuth real, push no iPhone e execução autenticada de tarefas continuam a exigir validação separada.
