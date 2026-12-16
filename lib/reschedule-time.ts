const TIME_ZONE = "Europe/Lisbon";

function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return {
    hour: Number(parts.find(part => part.type === "hour")?.value || 0),
    minute: Number(parts.find(part => part.type === "minute")?.value || 0),
  };
}

function localDateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

/** A slot must start at/after 08:00 and finish by 21:00 on the same Lisbon date. */
export function isWithinRescheduleWindow(start: Date, end: Date) {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return false;
  if (localDateKey(start) !== localDateKey(end)) return false;
  const startLocal = localParts(start);
  const endLocal = localParts(end);
  const startsAfterOpening = startLocal.hour >= 8;
  const finishesBeforeClosing = endLocal.hour < 21 || (endLocal.hour === 21 && endLocal.minute === 0);
  return startsAfterOpening && finishesBeforeClosing;
}
