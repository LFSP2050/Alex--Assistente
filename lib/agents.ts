export type AgentImplementation = "active" | "partial" | "planned";
export type AgentConnection = "server" | "oauth" | "external" | "none";
export type AgentPermission = "read" | "write_with_confirmation" | "write_with_confirmation_and_scheduled" | "not_enabled";

export type AlexAgent = {
  id: string;
  name: string;
  description: string;
  category: "orchestration" | "research" | "browser" | "calendar" | "tasks" | "home" | "social";
  implementation: AgentImplementation;
  connection: AgentConnection;
  capabilities: string[];
  permissions: AgentPermission;
  endpoint?: string;
  notes?: string;
};

/**
 * Central catalogue of agents available to ALEX.
 * This is metadata only: it does not execute tools or expose credentials.
 * Keep implementation state separate from account connection state.
 */
export const ALEX_AGENTS: AlexAgent[] = [
  {
    id: "alex-core",
    name: "ALEX",
    description: "Coordenador central e interface de conversação.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["interpretar pedidos", "coordenar agentes", "responder ao utilizador"],
    permissions: "read",
    endpoint: "/api/chat",
    notes: "Encaminha pedidos de conversa, pesquisa e leitura de agenda. As rotas de escrita exigem confirmação explícita, validada no servidor."
  },
  {
    id: "alex-business-manager",
    name: "ALEX Business Manager",
    description: "Planeamento de micro-negócios digitais, criação de produtos em rascunho e acompanhamento da operação.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["gerar plano de negócio", "guardar produtos digitais em rascunho", "preparar validação de mercado"],
    permissions: "write_with_confirmation",
    endpoint: "/api/business",
    notes: "Fase 1 ativa em instalação Cloudflare: plano gerado com Workers AI e dados cifrados em D1. Não publica, não cobra, não compra e não contacta clientes."
  },
  {
    id: "claude",
    name: "Claude",
    description: "Modelo alternativo para raciocínio complexo, análise e programação.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["raciocínio", "análise", "programação"],
    permissions: "read",
    notes: "A API Claude não tem escalão gratuito; requer créditos/API billing, CLAUDE_API_KEY, CLAUDE_MODEL e CLAUDE_ENABLED=true. Mantido desligado por omissão; não ativar sem autorização explícita de custos."
  },
  {
    id: "muse",
    name: "Muse Spark",
    description: "Modelo alternativo para raciocínio avançado e análise de contexto extenso.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["raciocínio avançado", "análise", "contexto extenso"],
    permissions: "read",
    notes: "A Meta Model API para Muse Spark é pay-as-you-go, não gratuita; requer MODEL_API_KEY e MUSE_ENABLED=true. Mantido desligado por omissão; não ativar sem autorização explícita de custos."
  },
  {
    id: "groq",
    name: "Groq — GPT-OSS",
    description: "Modelo alternativo para programação e raciocínio, com plano gratuito sujeito a limites.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["programação", "raciocínio", "respostas rápidas"],
    permissions: "read",
    notes: "Integração preparada; requer GROQ_API_KEY e GROQ_ENABLED=true. Para evitar custos, usar apenas conta Free e manter o modelo dentro dos limites gratuitos; a conta Developer é paga. Desligado por omissão."
  },
  {
    id: "gemini",
    name: "Gemini",
    description: "Modelo alternativo de conversação, disponível quando existe uma chave Gemini configurada.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["conversação", "síntese de texto"],
    permissions: "read",
    endpoint: "/api/chat",
    notes: "GEMINI_API_KEY não foi transferida para o Worker Cloudflare. Cloudflare Workers AI é o modelo predefinido gratuito nesta instalação."
  },
  {
    id: "cloudflare-ai",
    name: "Cloudflare Workers AI",
    description: "Modelo de conversação de reserva alojado no Cloudflare Workers Free.",
    category: "orchestration",
    implementation: "active",
    connection: "server",
    capabilities: ["conversação", "raciocínio", "respostas em português"],
    permissions: "read",
    endpoint: "/api/chat",
    notes: "Usa @cf/zai-org/glm-4.7-flash com 10.000 Neurons gratuitos por dia. No plano Free, pedidos que excedam o limite falham sem ativar faturação paga."
  },
  {
    id: "web-search",
    name: "ALEX Web Search",
    description: "Pesquisa pública na Web sem chave de API ou serviço pago.",
    category: "research",
    implementation: "active",
    connection: "server",
    capabilities: ["pesquisa Web pública", "resultados e ligações", "limite de pedidos"],
    permissions: "read",
    endpoint: "/api/research",
    notes: "Usa a página HTML pública do DuckDuckGo; sem chave de API, cobrança por pesquisa ou fallback pago. A disponibilidade depende do fornecedor público e dos limites de utilização."
  },
  {
    id: "cloudflare-browser-run",
    name: "ALEX Browser Engine",
    description: "Motor de leitura Web independente de fornecedor, com obtenção HTTP direta e Chromium opcional como fallback.",
    category: "browser",
    implementation: "active",
    connection: "server",
    capabilities: ["ler páginas HTML públicas sem Browser Run", "extrair texto e ligações", "validar redirecionamentos", "usar Chromium opcional para páginas dependentes de JavaScript"],
    permissions: "read",
    endpoint: "/api/browser/read",
    notes: "A leitura HTTP direta é o caminho principal e não consome minutos Browser Run. Cloudflare Browser Run é apenas fallback opcional para páginas que exigem JavaScript. O motor continua read-only; cliques, formulários, sessões autenticadas e tarefas de escrita ainda não estão implementados."
  },
  {
    id: "tinyfish",
    name: "Browser Automation Adapter",
    description: "Adaptador futuro para motores externos de browser autoalojados ou substituíveis.",
    category: "browser",
    implementation: "partial",
    connection: "external",
    capabilities: ["leitura de páginas com Playwright remoto opcional", "adaptador HTTP independente de fornecedor", "limites de resposta e validação de domínio"],
    permissions: "read",
    notes: "Adaptador remoto Playwright implementado e integrado como fallback read-only. Só fica ativo quando BROWSER_AUTOMATION_URL e BROWSER_AUTOMATION_TOKEN forem configurados no Worker. Ainda não existe serviço browser alojado/configurado; cliques, formulários e sessões autenticadas continuam desativados."
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    description: "Consulta e gestão do calendário principal.",
    category: "calendar",
    implementation: "active",
    connection: "oauth",
    capabilities: ["consultar eventos", "criar eventos", "editar eventos", "eliminar eventos"],
    permissions: "write_with_confirmation_and_scheduled",
    endpoint: "/api/calendar",
    notes: "A ligação da conta é verificada em tempo de execução. Escrita manual exige confirmação única no servidor; o reagendamento de tarefas ALEX previamente autorizado continua agendado."
  },
  {
    id: "todoist",
    name: "Todoist",
    description: "Gestão de tarefas, prioridades e prazos.",
    category: "tasks",
    implementation: "active",
    connection: "oauth",
    capabilities: ["consultar tarefas", "criar tarefas", "reagendar tarefas atrasadas automaticamente"],
    permissions: "write_with_confirmation_and_scheduled",
    endpoint: "/api/todoist/tasks",
    notes: "A ligação da conta é verificada em tempo de execução. A criação manual exige confirmação única no servidor; o reagendamento de tarefas atrasadas mantém-se numa automação agendada previamente autorizada."
  },
  {
    id: "metricool",
    name: "Metricool",
    description: "Analítica e gestão de conteúdos das redes sociais.",
    category: "social",
    implementation: "partial",
    connection: "oauth",
    capabilities: ["consultar marcas e redes ligadas", "consultar analíticas", "consultar publicações agendadas", "criar e editar publicações agendadas com confirmação"],
    permissions: "write_with_confirmation_and_scheduled",
    endpoint: "/api/metricool/status",
    notes: "O website ALEX liga-se ao servidor MCP oficial Metricool por OAuth 2.1/PKCE. Tokens são cifrados com AUTH_SECRET e guardados na base D1 privada e isolada do Worker Cloudflare. A ligação requer nova autorização nesta instalação. O plano Free é suportado, sujeito aos limites da conta. O conector Metricool do ChatGPT não é partilhado com o website ALEX."
  },
  {
    id: "home-assistant",
    name: "Home Assistant",
    description: "Consulta de estados e controlo limitado de dispositivos domésticos.",
    category: "home",
    implementation: "partial",
    connection: "server",
    capabilities: ["consultar entidades", "controlar luzes e interruptores", "controlar estores", "ativar cenas e scripts"],
    permissions: "write_with_confirmation",
    endpoint: "/api/home",
    notes: "Integração implementada com token de acesso longo guardado como secret e endpoint HTTPS público (Home Assistant Cloud ou Cloudflare Tunnel). A leitura exige sessão do proprietário; cada ação permitida exige confirmação única. Requer HOME_ASSISTANT_URL e HOME_ASSISTANT_TOKEN no Cloudflare."
  }
];

export function getAlexAgent(agentId: string) {
  return ALEX_AGENTS.find((agent) => agent.id === agentId) ?? null;
}
