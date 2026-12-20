import { sendPushNotification } from "@/lib/push-notifications";
import { isPushReminderRuntimeEnabled, reservePushReminderWithStore } from "@/lib/push-reminder-idempotency";
import { getD1PrivateStore } from "@/lib/d1-runtime.ts";
import { assertEmergencyActive } from "./emergency-state.ts";

// The scheduler runs every 15 minutes; a 20-minute window tolerates jitter without missing a reminder.
const WINDOW_MS = 20 * 60 * 1000;

function eventStart(event: any): number | null {
  const value = event.start?.dateTime;
  if (!value) return null; // all-day events do not have a precise alert time
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function categoryForEvent(event: any): "simple" | "important" | "meeting" | "shift" {
  const explicit = event.extendedProperties?.private?.category;
  if (explicit === "meeting" || explicit === "shift" || explicit === "important" || explicit === "simple") return explicit;
  const title = String(event.summary || "").toLocaleLowerCase("pt-PT");
  if (/turno|trabalho|expediente|abertura|fecho|fechamento/.test(title)) return "shift";
  if (/consulta|reuni[aã]o|m[eé]dico|dentista|entrevista|compromisso/.test(title)) return "meeting";
  return "important";
}

function offsetsFor(category: "simple" | "important" | "meeting" | "shift") {
  if (category === "simple") return [30];
  if (category === "meeting") return [1440, 60];
  if (category === "shift") return [60];
  return [1440, 120];
}

function dueTime(task: any): number | null {
  if (task.checked || task.is_deleted || task.parent_id || task.due?.is_recurring) return null;
  const raw = task.due?.datetime || (typeof task.due?.date === "string" && task.due.date.includes("T") ? task.due.date : null);
  if (!raw) return null;
  const value = Date.parse(raw);
  return Number.isFinite(value) ? value : null;
}

function dueTitle(task: any) {
  return String(task.content || "Tarefa");
}

function reminderCandidates(events: any[], tasks: any[], now: number) {
  const candidates: Array<{ key: string; title: string; body: string }> = [];
  for (const event of events) {
    if (event.status === "cancelled" || event.transparency === "transparent" || event.extendedProperties?.private?.alexTaskStatus === "completed") continue;
    const start = eventStart(event);
    if (start === null || start <= now) continue;
    const category = categoryForEvent(event);
    for (const minutes of offsetsFor(category)) {
      const target = start - minutes * 60_000;
      if (target <= now && target > now - WINDOW_MS) {
        const label = category === "shift" ? "Turno de trabalho" : category === "meeting" ? "Consulta / reunião" : category === "simple" ? "Tarefa" : "Compromisso";
        candidates.push({
          key: `calendar:${event.id}:${start}:${minutes}`,
          title: minutes >= 120 ? "ALEX — Lembrete antecipado" : "ALEX — Lembrete",
          body: `${label}: ${event.summary || "Evento"} começa ${minutes >= 60 ? `daqui a ${minutes / 60} h` : `daqui a ${minutes} min`}.`,
        });
      }
    }
  }
  for (const task of tasks) {
    const due = dueTime(task);
    if (due === null) continue;
    const target = due - 30 * 60_000;
    if (target <= now && target > now - WINDOW_MS) {
      candidates.push({
        key: `todoist:${task.id}:${due}:30`,
        title: "ALEX — Tarefa a aproximar-se",
        body: `${dueTitle(task)} — prazo daqui a 30 minutos.`,
      });
    }
  }
  return candidates;
}

export async function sendDuePushReminders(events: any[], tasks: any[], now = Date.now()) {
  const d1Store = getD1PrivateStore();
  if (!isPushReminderRuntimeEnabled(Boolean(d1Store), process.env.VERCEL_ENV)) return { considered: 0, delivered: 0 };
  const candidates = reminderCandidates(events, tasks, now);
  let delivered = 0;

  for (const item of candidates) {
    await assertEmergencyActive();
    // Claim before sending so concurrent cron invocations cannot deliver the same reminder twice.
    // Claims are permanent (at-most-once attempt); a failed delivery is not automatically retried.
    const claimed = await reservePushReminderWithStore(item.key, async (pathname, body, options) => {
      const { put } = await import("@vercel/blob");
      await put(pathname, body, options);
    }, d1Store);
    if (!claimed) continue;

    await assertEmergencyActive();
    const result = await sendPushNotification({ title: item.title, body: item.body, url: "/" });
    if (result.sent > 0) delivered += 1;
  }

  return { considered: candidates.length, delivered };
}
