import test from "node:test";
import assert from "node:assert/strict";
import { formatUpcomingCalendarEvents } from "../lib/calendar-chat-format.ts";

test("keeps an all-day event that starts today in Lisbon after midnight UTC", () => {
  const reply = formatUpcomingCalendarEvents([
    { title: "Feriado", start: "2026-12-20", end: "2026-12-21" },
  ], new Date("2026-12-20T12:00:00.000Z"));
  assert.match(reply, /Feriado/);
  assert.match(reply, /dia inteiro/);
});

test("keeps a multi-day all-day event that began yesterday and ends tomorrow", () => {
  const reply = formatUpcomingCalendarEvents([
    { title: "Evento de dois dias", start: "2026-12-19", end: "2026-12-21" },
  ], new Date("2026-12-20T12:00:00.000Z"));
  assert.match(reply, /Evento de dois dias/);
});

test("excludes expired all-day events, past timed events and cancelled events", () => {
  const reply = formatUpcomingCalendarEvents([
    { title: "Ontem", start: "2026-12-19", end: "2026-12-20" },
    { title: "Passado", start: "2026-12-20T10:00:00+00:00" },
    { title: "Cancelado", start: "2026-12-21", status: "cancelled" },
  ], new Date("2026-12-20T12:00:00.000Z"));
  assert.doesNotMatch(reply, /Ontem|Passado|Cancelado/);
  assert.match(reply, /não encontrei eventos futuros/);
});

test("sorts upcoming timed and all-day events by Lisbon local time", () => {
  const reply = formatUpcomingCalendarEvents([
    { title: "Mais tarde", start: "2026-12-21T18:00:00+00:00" },
    { title: "Dia inteiro", start: "2026-12-21", end: "2026-12-22" },
    { title: "Primeiro", start: "2026-12-20T13:00:00+00:00" },
  ], new Date("2026-12-20T12:00:00.000Z"));
  assert.ok(reply.indexOf("Primeiro") < reply.indexOf("Dia inteiro"));
  assert.ok(reply.indexOf("Dia inteiro") < reply.indexOf("Mais tarde"));
});

test("uses real line breaks and Lisbon display time", () => {
  const reply = formatUpcomingCalendarEvents([
    { title: "Consulta", start: "2026-12-20T14:30:00+00:00", end: "2026-12-20T15:00:00+00:00" },
  ], new Date("2026-12-20T12:00:00.000Z"));
  assert.match(reply, /\n\n• Consulta/);
  assert.match(reply, /às 14:30–15:00/);
});
