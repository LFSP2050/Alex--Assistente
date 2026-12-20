const CALENDAR_TERMS = /\b(agenda|calendario|calendário|compromissos|eventos|reunioes|reuniões|consulta|consultas|turno|turnos)\b/i;
const TODOIST_TERMS = /\b(tarefas|todoist|pendentes|por fazer|prazo|prazos|prioridade|prioridades)\b/i;
const TEMPORAL_LOOKUP = /\b(o que tenho|que tenho|o que está marcado|o que esta marcado|o que está agendado|o que esta agendado)\b/i;
const TIME_WORDS = /\b(hoje|amanha|amanhã|ontem|semana|mes|mês|proximos|próximos)\b/i;

/** Detects narrowly scoped requests for connected data; never authorizes writes. */
export function detectConnectedDataIntent(message) {
  const value = typeof message === "string" ? message.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
  const wantsCalendar = CALENDAR_TERMS.test(value) || (TEMPORAL_LOOKUP.test(value) && TIME_WORDS.test(value));
  const wantsTodoist = TODOIST_TERMS.test(value);
  const wantsMetricool = /\\b(metricool|redes sociais|publicacoes|publicações|analiticas|analíticas)\\b/i.test(value);
  return { calendar: wantsCalendar, todoist: wantsTodoist, metricool: wantsMetricool };
}
