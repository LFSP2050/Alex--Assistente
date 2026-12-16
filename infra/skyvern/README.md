# Skyvern self-hosted — bootstrap seguro para ALEX

## Estado
Preparação documental apenas. Não existe VPS provisionado, deployment, DNS, conta externa ligada ou credencial configurada. Não colocar segredos neste repositório.

## Estratégia sem custos adicionais — prioridade atual
O proprietário pretende continuar sem custos adicionais. Por isso, NÃO provisionar VPS, não contratar cloud/browser SaaS, não comprar domínio e não ativar serviços pagos.

- Manter o ALEX na Vercel atual e usar apenas funcionalidades já disponíveis no projeto e quotas gratuitas existentes.
- Usar GitHub Actions para build, testes automatizados e tarefas manuais/efémeras apenas dentro da quota gratuita da conta. Actions não é um servidor permanente nem substitui um browser agent always-on.
- Usar as APIs e integrações já configuradas no ALEX para operações read-only, com autenticação e allowlist.
- Para tarefas que exigem browser interativo, usar o browser do próprio utilizador/manual enquanto não existir uma infraestrutura gratuita segura. Não guardar cookies nem credenciais em workflows.
- Não tentar executar Chromium persistente dentro de funções Vercel serverless: runtime, duração, memória e armazenamento efémero tornam essa solução inadequada para um agente browser contínuo.
- Skyvern self-hosted fica adiado. Só reavaliar se surgir uma máquina própria já disponível ou se o proprietário aprovar um custo futuro.
- Antes de usar qualquer quota, verificar limites e consumo atuais. Se uma ação puder gerar faturação ou ultrapassar quotas gratuitas, parar e pedir autorização.

## Arquitetura alvo futura (apenas se houver infraestrutura sem custo já disponível)
- ALEX continua na Vercel e chama apenas a API privada Skyvern.
- Skyvern corre num host Linux controlado, via Docker Compose (API + Chromium + UI + PostgreSQL).
- A API e a UI não ficam expostas diretamente à Internet. Acesso administrativo por VPN/SSH tunnel; ALEX acede à API por rede privada/gateway autenticado.
- PostgreSQL e volumes de artefactos ficam em disco persistente, com backups cifrados.
- Inicialmente uma execução/browser de cada vez.

## Dimensionamento de referência (não comprar)
- Mínimo prático para ensaio: 4 vCPU, 8 GB RAM, 160 GB SSD.
- Preferível para várias sessões: 8 vCPU, 16 GB RAM.
- Hetzner Cloud é apenas uma referência de fornecedor, não uma recomendação de compra nesta fase.

## Instalação futura (não executar sem host disponível)
1. Ubuntu LTS atualizado; criar utilizador administrativo sem login SSH por password.
2. Configurar SSH por chave, firewall default-deny e atualizações de segurança.
3. Instalar Docker Engine e Docker Compose plugin a partir dos repositórios oficiais.
4. Clonar o repositório oficial Skyvern: https://github.com/Skyvern-AI/skyvern
5. Seguir o procedimento oficial Docker Compose e configurar o provider LLM.
6. Manter PostgreSQL sem porta publicada; manter API/UI privadas; nunca publicar 8000/8080/9090 diretamente.
7. Definir ENABLE_URL_VALIDATION=true e SKYVERN_TELEMETRY=false; validar allowlist de hosts e bloquear redes privadas/metadata.
8. Configurar ENABLE_ENCRYPTION=true e gerar ENCRYPTOR_AES_SECRET_KEY de forma segura; guardar a chave fora do repositório.
9. Usar uma API key exclusiva para ALEX; nunca enviar chaves ao browser/client React.
10. Fixar versões/imagens por release/tag validada; evitar latest em produção.
11. Testar autenticação, isolamento de rede, persistência, backups e recuperação.

## Integração ALEX (fase posterior)
- Criar cliente server-side TypeScript com @skyvern/client ou chamadas HTTP à API /v1/.
- Criar endpoint ALEX autenticado para criar e consultar tarefas Skyvern.
- Política inicial read-only; allowlist de domínios; limites de tempo, concorrência e tamanho de resposta.
- Bloquear tarefas de escrita, envio, compra, eliminação ou alteração até existir confirmação explícita por tarefa.
- Não guardar passwords, cookies ou tokens nos logs.
- Adicionar testes para utilizador não autenticado, origem externa, domínio proibido, timeout, replay e falha do Skyvern.

## Critérios de aceitação
- API não acessível publicamente sem autenticação.
- URL validation e restrições de rede verificadas.
- Segredos ausentes do Git, logs e respostas API.
- Um fluxo de navegação read-only num domínio de teste permitido passa.
- Um domínio proibido é bloqueado.
- ALEX continua sem executar ações externas de escrita.

## Fontes
- Skyvern self-hosting: https://github.com/Skyvern-AI/skyvern/blob/main/docs/developers/self-hosted/overview.mdx
- GitHub Actions: https://docs.github.com/en/actions
- Vercel Functions: https://vercel.com/docs/functions

## Limites
Esta documentação não instala nem executa o Skyvern. A criação de infraestrutura, custos, domínio, DNS e credenciais ficam adiados. Não publicar em Produção nem fazer merge sem autorização específica.
