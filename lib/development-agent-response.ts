export type DevelopmentAgentResponse = {
  taskId?: string;
  status?: "accepted" | "starting" | "running" | "completed" | "needs_approval" | "failed";
  step?: number;
  result?: string | null;
  error?: string;
  branch?: string;
  durable?: boolean;
  reconciliationRequired?: boolean;
  pendingApproval?: { callId: string; tool: string; reason: string } | null;
  messages?: Array<{ role: string; content: string; toolCalls?: Array<{ name: string; input: unknown }> }>;
};

function safePreview(value: string): string {
  return value
    .replace(/Bearer\s+[^\s"'<>]+/gi, "Bearer [REDACTED]")
    .replace(/\b(authorization|cookie|set-cookie|access_token|refresh_token|client_secret|api[_-]?key|token|secret)\b(["']?\s*[:=]\s*["']?)[^\s,"'<>}]+/gi, "$1$2[REDACTED]")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 500);
}

export async function readDevelopmentAgentResponse(response: Response): Promise<DevelopmentAgentResponse> {
  const contentType = response.headers.get("content-type") || "não indicado";
  const raw = await response.text();
  let payload: unknown;

  try {
    payload = raw.trim() ? JSON.parse(raw) : null;
  } catch {
    const preview = safePreview(raw) || "(corpo vazio)";
    throw new Error(
      `O servidor devolveu uma resposta que não é JSON (HTTP ${response.status}; Content-Type: ${contentType}). Excerto: ${preview}`
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(
      `Resposta JSON inválida do servidor (HTTP ${response.status}; Content-Type: ${contentType}).`
    );
  }

  const data = payload as DevelopmentAgentResponse;
  if (!response.ok && !(data.status === "starting" && data.reconciliationRequired === true && typeof data.taskId === "string")) {
    throw new Error(data.error || `O pedido ao agente falhou (HTTP ${response.status}).`);
  }

  return data;
}
