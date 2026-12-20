export type CalendarChatEvent = {
  title: string;
  start: string | null;
  end?: string | null;
  status?: string;
};

const TIME_ZONE = "Europe/Lisbon";
const DATE_ONLY = /^\\d{4}-\\d{2}-\\d{2}$/;

function lisbonDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

function localSortKey(value: string): string {
  if (DATE_ONLY.test(value)) return value + "T00:00:00";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "9999-99-99T99:99:99";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).format(date).replace(" ", "T");
}

/** Formats upcoming Calendar events in Lisbon time, preserving today's all-day events. */
export function formatUpcomingCalendarEvents(events: CalendarChatEvent[], now = new Date()): string {
  const today = lisbonDateKey(now);
  const upcoming = events
    .filter(event => {
      if (event.status === "cancelled" || !event.start) return false;
      if (DATE_ONLY.test(event.start)) {
        // Google Calendar all-day end dates are exclusive; include events spanning today.
        const end = event.end && DATE_ONLY.test(event.end) ? event.end : null;
        return event.start >= today || Boolean(end && end > today);
      }
      const start = Date.parse(event.start);
      return Number.isFinite(start) && start >= now.getTime();
    })
    .sort((a, b) => localSortKey(a.start!).localeCompare(localSortKey(b.start!)))
    .slice(0, 10);

  const dateFormatter = new Intl.DateTimeFormat("pt-PT", { timeZone: TIME_ZONE, dateStyle: "full" });
  const timeFormatter = new Intl.DateTimeFormat("pt-PT", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  const lines = upcoming.map(event => {
    if (DATE_ONLY.test(event.start!)) {
      const [year, month, day] = event.start!.split("-").map(Number);
      return "• " + event.title + " — " + dateFormatter.format(new Date(Date.UTC(year, month - 1, day, 12))) + " (dia inteiro)";
    }
    const start = new Date(event.start!);
    const end = event.end ? new Date(event.end) : null;
    const validEnd = end && Number.isFinite(end.getTime()) ? end : null;
    return "• " + event.title + " — " + dateFormatter.format(start) + " às " + timeFormatter.format(start) + (validEnd ? "–" + timeFormatter.format(validEnd) : "");
  });

  return lines.length
    ? "Encontrei " + upcoming.length + " próximo(s) compromisso(s) no Google Calendar:\n\n" + lines.join("\n")
    : "A consulta ao Google Calendar foi concluída, mas não encontrei eventos futuros no intervalo consultado.";
}
