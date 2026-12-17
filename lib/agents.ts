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
    description: "Motor de conversação atualmente utilizado pelo ALEX.",
    category: "orchestration",
    implementation: "active",
    connection: "server",
    capabilities: ["conversação", "síntese de texto"],
    permissions: "read",
    endpoint: "/api/chat"
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    description: "Pesquisa páginas e conteúdos públicos na Web.",
    category: "research",
    implementation: "active",
    connection: "server",
    capabilities: ["pesquisa Web", "recolha de resultados", "fontes e ligações"],
    permissions: "read",
    endpoint: "/api/research",
    notes: "Encaminhado pelo orquestrador para pedidos explícitos de pesquisa pública; apenas leitura."
  },
  {
    id: "alex-browser",
    name: "ALEX Browser",
    description: "Leitor seguro de páginas HTTPS públicas, sem sessão nem ações.",
    category: "browser",
    implementation: "active",
    connection: "server",
    capabilities: ["abrir páginas HTTPS públicas", "extrair texto de HTML estático", "seguir redirecionamentos públicos validados", "limites de tamanho e tempo", "proteção SSRF com validação DNS e IP fixado"],
    permissions: "read",
    endpoint: "/api/browser",
    notes: "Leitura estática apenas; não executa JavaScript, não inicia sessão, não interage com formulários, não faz downloads e não altera estado. Exige sessão Google ou Todoist ligada ao ALEX. Bloqueia destinos privados e não públicos."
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
    notes: "O website ALEX liga-se ao servidor MCP oficial Metricool por OAuth 2.1/PKCE. Tokens são cifrados com AUTH_SECRET e guardados em Vercel Blob privado, separados entre Preview e Production. O plano Free é suportado, sujeito aos limites da conta. O conector Metricool do ChatGPT não é partilhado com o website ALEX."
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
