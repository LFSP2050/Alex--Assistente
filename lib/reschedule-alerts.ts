import { seal, unseal } from "@/lib/google-auth";

export type RescheduleAlert = {
  taskId: string;
  title: string;
  previousDue: string;
  firstDetectedAt: string;
  lastDetectedAt: string;
};

const BLOB_PATH = "alex/private/todoist-reschedule-alerts.json";

export async function saveNoSlotAlerts(
  tasks: Array<{ id: string; content?: string; due?: { datetime?: string; date?: string } }>,
  skippedIds: string[],
  now = new Date(),
) {
  if (process.env.VERCEL_ENV !== "production") return [];
  const existing = await getNoSlotAlerts();
  const byId = new Map(existing.map(alert => [alert.taskId, alert]));
  const next: RescheduleAlert[] = [];

  for (const task of tasks) {
    if (!skippedIds.includes(task.id)) continue;
    const previousDue = task.due?.datetime || task.due?.date || "";
    const old = byId.get(task.id);
    next.push({
      taskId: task.id,
      title: task.content || "Tarefa sem título",
      previousDue,
      firstDetectedAt: old?.firstDetectedAt || now.toISOString(),
      lastDetectedAt: now.toISOString(),
    });
  }

  const { put } = await import("@vercel/blob");
  await put(BLOB_PATH, JSON.stringify({ sealed: seal(next), updatedAt: now.toISOString() }), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
  return next;
}

export async function getNoSlotAlerts(): Promise<RescheduleAlert[]> {
  if (process.env.VERCEL_ENV !== "production") return [];
  const { get } = await import("@vercel/blob");
  const result = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return [];
  try {
    const data = JSON.parse(await new Response(result.stream).text());
    const decoded = typeof data.sealed === "string" ? unseal<RescheduleAlert[]>(data.sealed) : data.alerts;
    return Array.isArray(decoded) ? decoded.filter((item: any) =>
      typeof item?.taskId === "string" && typeof item?.title === "string"
    ) : [];
  } catch {
    return [];
  }
}
