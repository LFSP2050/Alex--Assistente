import type { AlexChatTool } from "./alex-chat-tool-loop.ts";
import { issueActionConfirmation } from "./action-confirmation.ts";
import { createActionProposal } from "./action-proposals.ts";

/**
 * Model-facing tools that may only prepare owner-bound proposals.
 * They never call Todoist, Calendar or any other external write API.
 */
export function createAlexChatProposalTools(todoistOwner: string, calendarOwner?: string): AlexChatTool[] {
  const tools: AlexChatTool[] = [];

  if (todoistOwner) {
    tools.push({
      name: "todoist.prepare_create",
      description: "Prepara uma proposta para criar uma tarefa no Todoist. Usa apenas quando o utilizador pedir claramente para criar/adicionar uma tarefa. Não executa a criação: o utilizador terá de aprovar numa confirmação separada.",
      inputSchema: {
        type: "object", additionalProperties: false,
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
        const token = issueActionConfirmation("todoist.create", payload, todoistOwner);
        const proposal = await createActionProposal({
          owner: todoistOwner, action: "todoist.create", payload, token,
          summary: "Confirmas a criação desta tarefa no Todoist?\n\n" + payload.content +
            (payload.dueString ? "\nPrazo: " + payload.dueString : "") +
            (payload.priority ? "\nPrioridade: " + payload.priority : "")
        });
        return { approvalRequired: true, action: "todoist.create", proposalId: proposal.id, expiresAt: proposal.expiresAt, summary: "Proposta preparada. A tarefa ainda não foi criada; aguarda a aprovação explícita do utilizador." };
      }
    });
  }

  if (calendarOwner) {
    tools.push({
      name: "calendar.prepare_create",
      description: "Prepara uma proposta para criar um evento no Google Calendar. Usa apenas quando o utilizador pedir claramente a criação de um evento e fornecer título, início e fim inequívocos. Não executa a criação; exige confirmação explícita separada.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          summary: { type: "string", minLength: 1, maxLength: 200 },
          start: { type: "string", minLength: 20, maxLength: 40 },
          end: { type: "string", minLength: 20, maxLength: 40 }
        },
        required: ["summary", "start", "end"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Dados do evento inválidos." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).sort().join(",") !== "end,start,summary" ||
            typeof value.summary !== "string" || !value.summary.trim() || value.summary.length > 200 ||
            typeof value.start !== "string" || value.start.length < 20 || value.start.length > 40 ||
            typeof value.end !== "string" || value.end.length < 20 || value.end.length > 40 ||
            !Number.isFinite(Date.parse(value.start)) || !Number.isFinite(Date.parse(value.end)) ||
            Date.parse(value.end) <= Date.parse(value.start)) {
          return { ok: false, reason: "Indica título e início/fim válidos, com fim posterior ao início." };
        }
        return { ok: true, value: { summary: value.summary.trim(), start: value.start, end: value.end } };
      },
      async execute(input) {
        const payload = { summary: String(input.summary), start: String(input.start), end: String(input.end) };
        const token = issueActionConfirmation("calendar.create", payload, calendarOwner);
        const proposal = await createActionProposal({
          owner: calendarOwner, action: "calendar.create", payload, token,
          summary: "Confirmas a criação deste evento no Google Calendar?\n\n" + payload.summary +
            "\nInício: " + payload.start + "\nFim: " + payload.end
        });
        return { approvalRequired: true, action: "calendar.create", proposalId: proposal.id, expiresAt: proposal.expiresAt, summary: "Proposta preparada. O evento ainda não foi criado; aguarda a aprovação explícita do utilizador." };
      }
    });
  }


  if (todoistOwner) {
    tools.push({
      name: "todoist.prepare_complete",
      description: "Prepara uma proposta para concluir uma tarefa Todoist. Usa apenas quando o utilizador pedir claramente para concluir uma tarefa identificada por ID e título. Nunca executa a conclusão; exige confirmação explícita.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { taskId: { type: "string", minLength: 1, maxLength: 128 }, content: { type: "string", minLength: 1, maxLength: 500 } },
        required: ["taskId", "content"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Dados da tarefa inválidos." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).sort().join(",") !== "content,taskId" ||
            typeof value.taskId !== "string" || !value.taskId.trim() || value.taskId.length > 128 ||
            typeof value.content !== "string" || !value.content.trim() || value.content.length > 500) {
          return { ok: false, reason: "Indica o ID e o título exatos da tarefa Todoist." };
        }
        return { ok: true, value: { taskId: value.taskId.trim(), content: value.content.trim() } };
      },
      async execute(input) {
        const payload = { taskId: String(input.taskId), content: String(input.content) };
        const token = issueActionConfirmation("todoist.complete", payload, todoistOwner);
        const proposal = await createActionProposal({
          owner: todoistOwner, action: "todoist.complete", payload, token,
          summary: "Confirmas que pretendes marcar esta tarefa como concluída no Todoist?\\n\\n" + payload.content
        });
        return { approvalRequired: true, action: "todoist.complete", proposalId: proposal.id, expiresAt: proposal.expiresAt, summary: "Proposta preparada. A tarefa ainda não foi concluída; aguarda a confirmação explícita do utilizador." };
      }
    });
    tools.push({
      name: "todoist.prepare_update",
      description: "Prepara uma proposta para alterar o título e a prioridade de uma tarefa Todoist identificada por ID. Usa apenas quando o utilizador pedir claramente essa alteração. Nunca executa a alteração; exige confirmação explícita.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { taskId: { type: "string", minLength: 1, maxLength: 128 }, content: { type: "string", minLength: 1, maxLength: 500 }, priority: { type: "string", enum: ["p1", "p2", "p3", "p4"] } },
        required: ["taskId", "content", "priority"]
      },
      validate(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Dados da tarefa inválidos." };
        const value = input as Record<string, unknown>;
        if (Object.keys(value).sort().join(",") !== "content,priority,taskId" ||
            typeof value.taskId !== "string" || !value.taskId.trim() || value.taskId.length > 128 ||
            typeof value.content !== "string" || !value.content.trim() || value.content.length > 500 ||
            !["p1", "p2", "p3", "p4"].includes(String(value.priority))) {
          return { ok: false, reason: "Indica ID, novo título e prioridade válida para a tarefa Todoist." };
        }
        return { ok: true, value: { taskId: value.taskId.trim(), content: value.content.trim(), priority: value.priority as string } };
      },
      async execute(input) {
        const payload = { taskId: String(input.taskId), content: String(input.content), priority: String(input.priority) };
        const token = issueActionConfirmation("todoist.update", payload, todoistOwner);
        const proposal = await createActionProposal({
          owner: todoistOwner, action: "todoist.update", payload, token,
          summary: "Confirmas a alteração desta tarefa no Todoist?\\n\\nID: " + payload.taskId + "\\nNovo título: " + payload.content + "\\nNova prioridade: " + payload.priority
        });
        return { approvalRequired: true, action: "todoist.update", proposalId: proposal.id, expiresAt: proposal.expiresAt, summary: "Proposta preparada. A tarefa ainda não foi alterada; aguarda a confirmação explícita do utilizador." };
      }
    });
  }

  return tools;
}
