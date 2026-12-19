export type AgentImplementation = "active" | "partial" | "planned";
export type AgentConnection = "server" | "oauth" | "external" | "none";
export type AgentPermission = "read" | "write_with_confirmation" | "not_enabled";

export type AlexAgent = {
  id: string;
  name: string;
  description: string;
  category: "orchestration" | "research" | "browser" | "calendar" | "tasks" | "home" | "automation";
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
    notes: "O planeamento e encaminhamento estão ativos na conversa; a execução delegada permanece parcial."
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
    endpoint: "/api/orchestrator/execute",
    notes: "Executor de pesquisa protegido por tarefa assinada; uma pesquisa por tarefa, em modo de leitura."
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
    notes: "A ligação da conta é verificada em tempo de execução; ainda sem executor no novo motor de orquestração."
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
    notes: "A ligação da conta é verificada em tempo de execução; ainda sem executor no novo motor de orquestração."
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
