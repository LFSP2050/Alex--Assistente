import { readPrivateRecord, writePrivateRecord } from "@/lib/persistent-store";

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

  await writePrivateRecord(BLOB_PATH, JSON.stringify({ alerts: next, updatedAt: now.toISOString() }));
  return next;
}

export async function getNoSlotAlerts(): Promise<RescheduleAlert[]> {
  const raw = await readPrivateRecord(BLOB_PATH);
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data.alerts) ? data.alerts.filter((item: any) =>
      typeof item?.taskId === "string" && typeof item?.title === "string"
    ) : [];
  } catch {
    return [];
  }
}
