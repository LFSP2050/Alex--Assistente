import type { AlexChatTool } from "./alex-chat-tool-loop.ts";
import { issueActionConfirmation } from "./action-confirmation.ts";
import { createActionProposal } from "./action-proposals.ts";

/**
 * Model-facing tools that may only prepare owner-bound proposals.
 * They never call Todoist, Calendar or any other external write API.
 *
 * The string form is retained for compatibility with the original Todoist-only
 * caller and its contract tests. New callers should pass explicit owners.
 */
export function createAlexChatProposalTools(
  ownersOrTodoistOwner: { google?: string; todoist?: string } | string
): AlexChatTool[] {
  const owners = typeof ownersOrTodoistOwner === "string"
    ? { todoist: ownersOrTodoistOwner }
    : ownersOrTodoistOwner;
  const tools: AlexChatTool[] = [];
  if (owners.todoist) {
    const owner = owners.todoist;
    const todoistCreate: AlexChatTool = {
      name: "todoist.prepare_create",
      description: "Prepara uma proposta para criar uma tarefa no Todoist. Usa apenas quando o utilizador pedir claramente para criar/adicionar uma tarefa. Não executa a criação: o utilizador terá de aprovar numa confirmação separada.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          content: { type: "string", minLength: 1, maxLength: 500 },
          dueString: { type: "string", maxLength: 200 },
          priority: { type: "string", enum: ["p1", "p2", "p3", "p4"] }
        },
        required: ["content"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Dados da tarefa inválidos." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).some(key => !["content", "dueString", "priority"].includes(key)) ||
            typeof value.content !== "string" || !value.content.trim() || value.content.length > 500 ||
            (value.dueString !== undefined && (typeof value.dueString !== "string" || value.dueString.length > 200)) ||
            (value.priority !== undefined && !["p1", "p2", "p3", "p4"].includes(String(value.priority)))) {
          return { ok: false, reason: "Os dados da tarefa são inválidos." };
        }
        return { ok: true, value: {
          content: value.content.trim(),
          ...(typeof value.dueString === "string" && value.dueString.trim() ? { dueString: value.dueString.trim() } : {}),
          ...(typeof value.priority === "string" ? { priority: value.priority } : {})
        } };
      },
      async execute(input) {
        const payload = {
          content: String(input.content),
          ...(typeof input.dueString === "string" ? { dueString: input.dueString } : {}),
          ...(typeof input.priority === "string" ? { priority: input.priority } : {})
        };
        const token = issueActionConfirmation("todoist.create", payload, owner);
        const proposal = await createActionProposal({
          owner, action: "todoist.create", payload, token,
          summary: "Confirmas a criação desta tarefa no Todoist?\n\n" + payload.content +
            (payload.dueString ? "\nPrazo: " + payload.dueString : "") +
            (payload.priority ? "\nPrioridade: " + payload.priority : "")
        });
        return { approvalRequired: true, action: "todoist.create", proposalId: proposal.id, expiresAt: proposal.expiresAt, summary: "Proposta preparada. A tarefa ainda não foi criada; aguarda a aprovação explícita do utilizador." };
      }
    };
    tools.push(todoistCreate);
  }
  if (owners.google) {
    const owner = owners.google;
    const calendarCreate: AlexChatTool = {
      name: "calendar.prepare_create",
      description: "Prepara uma proposta para criar um evento no Google Calendar. Usa apenas quando o utilizador pedir claramente para marcar/criar um evento e fornecer título, início e fim inequívocos. Não cria o evento; exige confirmação explícita numa etapa separada.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          summary: { type: "string", minLength: 1, maxLength: 200 },
          start: { type: "string", minLength: 1, maxLength: 64 },
          end: { type: "string", minLength: 1, maxLength: 64 }
        },
        required: ["summary", "start", "end"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Dados do evento inválidos." };
        const value = input as Record<string, unknown>;
        const summary = typeof value.summary === "string" ? value.summary.trim() : "";
        const start = typeof value.start === "string" ? value.start : "";
        const end = typeof value.end === "string" ? value.end : "";
        if (Object.keys(value).some(key => !["summary", "start", "end"].includes(key)) ||
            !summary || summary.length > 200 || !Number.isFinite(Date.parse(start)) ||
            !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
          return { ok: false, reason: "Indica um título, início e fim válidos; o fim tem de ser posterior ao início." };
        }
        return { ok: true, value: { summary, start, end } };
      },
      async execute(input) {
        const payload = { summary: String(input.summary), start: String(input.start), end: String(input.end) };
        const token = issueActionConfirmation("calendar.create", payload, owner);
        const proposal = await createActionProposal({
          owner, action: "calendar.create", payload, token,
          summary: "Confirmas a criação deste evento no Google Calendar?\n\n" + payload.summary +
            "\nInício: " + payload.start + "\nFim: " + payload.end
        });
        return { approvalRequired: true, action: "calendar.create", proposalId: proposal.id, expiresAt: proposal.expiresAt, summary: "Proposta preparada. O evento ainda não foi criado; aguarda a aprovação explícita do utilizador." };
      }
    };
    tools.push(calendarCreate);
  }
  return tools;
}
