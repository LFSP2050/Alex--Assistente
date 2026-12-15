# Enable Banking — configuração ALEX

## Redirect URL a registar no painel Enable Banking

`https://alex-assistente.vercel.app/api/banking/enable/callback`

Esta URL é também o valor predefinido de `ENABLE_BANKING_REDIRECT_URI`. Se a aplicação estiver a usar outro domínio de produção, definir a variável com o URL exato e registá-lo no painel.

## Páginas informativas preparadas

- Política de Privacidade: `https://alex-assistente.vercel.app/politica-de-privacidade`
- Termos de Utilização: `https://alex-assistente.vercel.app/termos`

Estas páginas estão nesta branch para revisão. Só ficarão disponíveis no domínio de produção depois de aprovação, merge e deployment. Os textos incluem campos de identificação legal e morada por confirmar e não devem ser considerados documentos finais até serem revistos e aprovados pelo responsável.

## Variáveis de ambiente Vercel (server-only)

- `ENABLE_BANKING_APP_ID`: identificador da aplicação emitido pelo Enable Banking.
- `ENABLE_BANKING_PRIVATE_KEY`: chave RSA privada PEM, guardada como segredo. Na Vercel pode ser colada com quebras de linha reais ou como texto com `\n`.
- `ENABLE_BANKING_REDIRECT_URI` (opcional): URL pública exata de callback.

Não usar prefixo `NEXT_PUBLIC_` nestas variáveis. Nunca colocar a chave privada no browser, GitHub, commits, issues ou mensagens.

## Rotas implementadas

- `GET /api/banking/enable/start?country=PT`: lista ASPSPs disponibilizados pelo fornecedor para Portugal.
- `POST /api/banking/enable/start` com JSON `{ "aspsp_name": "nome exato devolvido pelo fornecedor" }`: inicia consentimento AIS e devolve o URL de autorização.
- `GET /api/banking/enable/callback`: valida state, troca o código por sessão e guarda os dados iniciais num Vercel Blob privado, cifrados com `AUTH_SECRET`.

## Limites atuais

- Apenas leitura de informação bancária (AIS); não existem operações de pagamento.
- O utilizador continua a autenticar-se diretamente no banco e a conceder consentimento.
- A sessão inicial é guardada, mas ainda não existe interface de escolha do ABANCA, consulta de saldos/transações, renovação de consentimento ou desligar a ligação.
- Antes de produção, validar o nome exato do conector ABANCA no catálogo de Portugal e executar testes de ponta a ponta em ambiente aprovado pelo fornecedor.
