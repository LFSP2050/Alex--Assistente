import { get, put } from "@vercel/blob";
import { sendPushNotification } from "@/lib/push-notifications";
import { seal, unseal } from "@/lib/google-auth";

type SentReminder = { key: string; sentAt: string };
const BLOB_PATH = "alex/private/push-reminders-sent.json";
// The scheduler runs every 15 minutes; a 20-minute window tolerates jitter without missing a reminder.
const WINDOW_MS = 20 * 60 * 1000;

async function readSent(): Promise<SentReminder[]> {
  if (process.env.VERCEL_ENV !== "production") return [];
  const result = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return [];
  try {
    const data = JSON.parse(await new Response(result.stream).text());
    const decoded = typeof data.sealed === "string" ? unseal<SentReminder[]>(data.sealed) : data.sent;
    return Array.isArray(decoded) ? decoded.filter((item: any) => typeof item?.key === "string" && typeof item?.sentAt === "string") : [];
  } catch { return []; }
}

async function writeSent(sent: SentReminder[]) {
  if (process.env.VERCEL_ENV !== "production") return;
  await put(BLOB_PATH, JSON.stringify({ sealed: seal(sent), updatedAt: new Date().toISOString() }), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  });
}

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
  const candidates: Array<{ key: string; target: number; title: string; body: string }> = [];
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
          target,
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
        target,
        title: "ALEX — Tarefa a aproximar-se",
        body: `${dueTitle(task)} — prazo daqui a 30 minutos.`,
      });
    }
  }
  return candidates;
}

export async function sendDuePushReminders(events: any[], tasks: any[], now = Date.now()) {
  if (process.env.VERCEL_ENV !== "production") return { considered: 0, delivered: 0 };
  const sent = await readSent();
  const sentKeys = new Set(sent.map(item => item.key));
  const candidates = reminderCandidates(events, tasks, now).filter(item => !sentKeys.has(item.key));
  const delivered: SentReminder[] = [];
  for (const item of candidates) {
    const result = await sendPushNotification({ title: item.title, body: item.body, url: "/" });
    if (result.sent > 0) delivered.push({ key: item.key, sentAt: new Date(now).toISOString() });
  }
  if (delivered.length) {
    const cutoff = now - 60 * 24 * 60 * 60 * 1000;
    const retained = sent.filter(item => Date.parse(item.sentAt) >= cutoff);
    await writeSent([...retained, ...delivered].slice(-5000));
  }
  return { considered: candidates.length, delivered: delivered.length };
}
