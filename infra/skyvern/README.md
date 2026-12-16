# Skyvern self-hosted — bootstrap seguro para ALEX

## Estado
Preparação documental apenas. Não existe VPS provisionado, deployment, DNS, conta externa ligada ou credencial configurada. Não colocar segredos neste repositório.

## Arquitetura alvo
- ALEX continua na Vercel e chama apenas a API privada Skyvern.
- Skyvern corre num VPS Linux na UE, via Docker Compose (API + Chromium + UI + PostgreSQL).
- A API e a UI não ficam expostas diretamente à Internet. Acesso administrativo por VPN/SSH tunnel; ALEX acede à API por túnel privado/VPN ou gateway autenticado.
- PostgreSQL e volumes de artefactos ficam em disco persistente, com backups cifrados.
- Inicialmente uma execução/browser de cada vez.

## Dimensionamento inicial
- Mínimo prático para ensaio: 4 vCPU, 8 GB RAM, 160 GB SSD.
- Preferível se houver várias sessões em paralelo: 8 vCPU, 16 GB RAM.
- Referência de fornecedor a avaliar: Hetzner Cloud, região UE. Confirmar preço, disponibilidade, IVA e IPv4 no checkout antes de qualquer compra.
- Não provisionar nem ativar faturação sem aprovação explícita do proprietário.

## Instalação (executar apenas depois de provisionar o VPS)
1. Ubuntu LTS atualizado; criar utilizador administrativo sem login SSH por password.
2. Configurar SSH por chave, firewall default-deny e atualizações de segurança.
3. Instalar Docker Engine e Docker Compose plugin a partir dos repositórios oficiais.
4. Clonar o repositório oficial Skyvern: https://github.com/Skyvern-AI/skyvern
5. Seguir o procedimento oficial Docker Compose: copiar os ficheiros .env.example e skyvern-frontend/.env.example, configurar o provider LLM e iniciar os serviços.
6. Manter PostgreSQL sem porta publicada; manter API/UI privadas; nunca publicar 8000/8080/9090 diretamente.
7. Definir ENABLE_URL_VALIDATION=true e SKYVERN_TELEMETRY=false; validar allowlist de hosts e bloquear redes privadas/metadata.
8. Configurar ENABLE_ENCRYPTION=true e gerar ENCRYPTOR_AES_SECRET_KEY de forma segura; guardar a chave fora do repositório e fazer backup seguro.
9. Usar uma API key exclusiva para ALEX; guardar no secret manager/Vercel Preview apenas depois de testar o endpoint e a rede privada.
10. Fixar versões/imagens por release/tag validada; evitar latest em produção.
11. Testar heartbeat, autenticação, isolamento de rede, persistência de volumes, backups e recuperação.

## Integração ALEX (fase posterior)
- Criar cliente server-side TypeScript com @skyvern/client ou chamadas HTTP à API /v1/.
- Não enviar chaves ao browser/client React.
- Criar endpoint ALEX autenticado para criar e consultar tarefas Skyvern.
- Política inicial read-only; allowlist de domínios; limites de tempo, concorrência e tamanho de resposta.
- Bloquear tarefas de escrita, envio, compra, eliminação ou alteração até existir confirmação explícita por tarefa.
- Registar task_id, utilizador, domínio, objetivo, estado e resultado; não guardar passwords, cookies ou tokens nos logs.
- Adicionar testes para utilizador não autenticado, origem externa, domínio proibido, timeout, replay e falha do Skyvern.

## Critérios de aceitação
- API não acessível publicamente sem autenticação.
- URL validation e restrições de rede verificadas.
- Segredos ausentes do Git, logs e respostas API.
- Um fluxo de navegação read-only num domínio de teste permitido passa.
- Um domínio proibido é bloqueado.
- Reinício do VPS mantém dados e tarefas.
- ALEX continua sem executar ações externas de escrita.

## Fontes
- Skyvern self-hosting: https://github.com/Skyvern-AI/skyvern/blob/main/docs/developers/self-hosted/overview.mdx
- Hetzner Cloud EU: https://www.hetzner.com/european-cloud/

## Limites desta preparação
Esta documentação não instala nem executa o Skyvern. A criação do VPS, custos de infraestrutura, escolha/fornecimento da chave LLM, DNS e qualquer alteração de permissões ficam pendentes. Não publicar em Produção nem fazer merge sem autorização específica.
