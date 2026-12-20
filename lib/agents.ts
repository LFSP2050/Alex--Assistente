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
    id: "openai-gpt6",
    name: "OpenAI GPT-6",
    description: "Motor de raciocínio avançado opcional para planeamento, programação e tarefas complexas.",
    category: "orchestration",
    implementation: "partial",
    connection: "server",
    capabilities: ["raciocínio avançado", "planeamento de tarefas", "programação", "análise"],
    permissions: "read",
    endpoint: "/api/orchestrate",
    notes: "Integração Responses API preparada, mas desligada por omissão. Requer OPENAI_API_KEY e OPENAI_ENABLED=true. A API é faturada separadamente da subscrição ChatGPT; não ativar nem gerar pedidos sem autorização explícita de custos."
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
    id: "firecrawl",
    name: "Firecrawl",
    description: "Pesquisa páginas e conteúdos públicos na Web.",
    category: "research",
    implementation: "partial",
    connection: "server",
    capabilities: ["pesquisa Web", "recolha de resultados", "fontes e ligações"],
    permissions: "read",
    endpoint: "/api/research",
    notes: "Código preparado, mas FIRECRAWL_API_KEY não foi disponibilizada ao Worker nesta publicação. O endpoint devolve 503 até configurar uma chave Free válida; não executar pesquisas nem gerar custos antes disso."
  },
  {
    id: "cloudflare-browser-run",
    name: "Cloudflare Browser Run",
    description: "Navegação Web pública e leitura de páginas com Chromium e Playwright geridos pelo Cloudflare.",
    category: "browser",
    implementation: "partial",
    connection: "server",
    capabilities: ["abrir páginas públicas", "ler conteúdo dinâmico", "extrair ligações", "bloquear destinos privados"],
    permissions: "read",
    endpoint: "/api/browser/read",
    notes: "Primeira fase em modo somente leitura. No Workers Free há um limite de 10 minutos de Browser Run por dia; não existe cobrança automática além do incluído, mas a quota pode esgotar-se."
  },
  {
    id: "tinyfish",
    name: "TinyFish",
    description: "Agente de navegação Web e execução de fluxos em sites.",
    category: "browser",
    implementation: "planned",
    connection: "external",
    capabilities: ["navegação Web", "interação com páginas", "fluxos multi-etapa"],
    permissions: "not_enabled",
    notes: "Integração direta na aplicação ALEX por implementar."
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
    description: "Automação e controlo da casa inteligente.",
    category: "home",
    implementation: "planned",
    connection: "none",
    capabilities: ["consultar dispositivos", "controlar dispositivos", "automatizações"],
    permissions: "not_enabled",
    notes: "Sem servidor ou equipamentos configurados no ALEX."
  }
];

export function getAlexAgent(agentId: string) {
  return ALEX_AGENTS.find((agent) => agent.id === agentId) ?? null;
}
