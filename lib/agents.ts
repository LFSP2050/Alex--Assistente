export type AgentImplementation = "active" | "partial" | "planned";
export type AgentConnection = "server" | "oauth" | "external" | "none";
export type AgentPermission = "read" | "write_with_confirmation" | "not_enabled";

export type AlexAgent = {
  id: string;
  name: string;
  description: string;
  category: "orchestration" | "research" | "browser" | "calendar" | "tasks" | "home";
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
    description: "Coordenador central com encaminhamento automático de pedidos de leitura.",
    category: "orchestration",
    implementation: "active",
    connection: "server",
    capabilities: ["interpretar pedidos", "encaminhar para Google Calendar", "encaminhar para Todoist", "encaminhar pesquisas Web", "sintetizar resultados"],
    permissions: "read",
    endpoint: "/api/chat",
    notes: "Encaminhamento automático de leitura ativo; ações de escrita continuam bloqueadas até existir confirmação explícita."
  },
  {
    id: "gemini",
    name: "Gemini",
    description: "Motor de conversação e síntese utilizado pelo ALEX.",
    category: "orchestration",
    implementation: "active",
    connection: "server",
    capabilities: ["conversação", "síntese de texto", "síntese de contexto de ferramentas"],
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
    notes: "Encaminhado automaticamente apenas quando o pedido indica pesquisa atual na Web; uma pesquisa custa aproximadamente 2 créditos."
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
    permissions: "write_with_confirmation",
    endpoint: "/api/calendar",
    notes: "O chat encaminha consultas de leitura para os próximos 14 dias; escritas ainda não são executadas pelo chat."
  },
  {
    id: "todoist",
    name: "Todoist",
    description: "Gestão de tarefas, prioridades e prazos.",
    category: "tasks",
    implementation: "active",
    connection: "oauth",
    capabilities: ["consultar tarefas", "criar tarefas", "atualizar prazos", "concluir tarefas"],
    permissions: "write_with_confirmation",
    endpoint: "/api/todoist",
    notes: "O chat encaminha consultas de leitura; se a autorização expirar, o utilizador tem de voltar a ligar a conta."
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
