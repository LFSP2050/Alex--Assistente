import test from "node:test";
import assert from "node:assert/strict";
import { parseTodoistChatDraft, parseTodoistCompleteDraft, parseCalendarCreateDraft, parseMetricoolPostDraft } from "../lib/chat-actions.ts";

test("parses an explicit Todoist task request", () => {
  assert.deepEqual(parseTodoistChatDraft("Cria tarefa no Todoist: Pagar a conta; prazo: 2027-01-05; prioridade: p2"), {
    content: "Pagar a conta", dueString: "2027-01-05", priority: "p2",
  });
});

test("supports a task without optional fields", () => {
  assert.deepEqual(parseTodoistChatDraft("Adiciona tarefa: Comprar pão"), { content: "Comprar pão" });
});

test("does not convert ambiguous prose into a write", () => {
  assert.equal(parseTodoistChatDraft("Tenho de comprar pão amanhã"), null);
  assert.equal(parseTodoistChatDraft("Cria tarefa: Comprar pão; apagar tudo"), null);
  assert.equal(parseTodoistChatDraft("Cria tarefa: " + "x".repeat(501)), null);
});


test("parses an explicit Todoist completion request", () => {
  assert.deepEqual(parseTodoistCompleteDraft("Conclui tarefa no Todoist: Pagar a conta"), { content: "Pagar a conta" });
});

test("does not infer Todoist completion from ambiguous prose", () => {
  assert.equal(parseTodoistCompleteDraft("Já paguei a conta"), null);
  assert.equal(parseTodoistCompleteDraft("Conclui tarefa: " + "x".repeat(501)), null);
});


test("parses an explicit Google Calendar event with timezone offsets", () => {
  assert.deepEqual(parseCalendarCreateDraft(
    "Cria evento no Google Calendar: Consulta; início: 2027-01-05T10:00+00:00; fim: 2027-01-05T10:45+00:00"
  ), {
    summary: "Consulta",
    start: "2027-01-05T10:00+00:00",
    end: "2027-01-05T10:45+00:00",
  });
});

test("rejects ambiguous or invalid Google Calendar writes", () => {
  assert.equal(parseCalendarCreateDraft("Tenho uma consulta amanhã às 10"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T10:00; fim: 2027-01-05T11:00"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T11:00Z; fim: 2027-01-05T10:00Z"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T10:00Z; fim: 2027-01-05T11:00Z; extra"), null);
});


test("parses a fully labelled Metricool schedule for Lisbon time", () => {
  assert.deepEqual(parseMetricoolPostDraft(
    "Agenda publicação Metricool: Campanha de janeiro; data/hora: 2030-01-05T10:30; redes: facebook,instagram; media: https://cdn.example.org/post.jpg; marca: 8979655",
    Date.parse("2029-12-01T00:00:00Z")
  ), {
    text: "Campanha de janeiro",
    dateTime: "2030-01-05T10:30",
    providers: ["facebook", "instagram"],
    media: ["https://cdn.example.org/post.jpg"],
    brandId: "8979655"
  });
});

test("rejects ambiguous, expired, duplicated or unsafe Metricool commands", () => {
  const valid = "Agenda publicação Metricool: Campanha; data: 2030-01-05T10:30; redes: facebook; marca: 8979655";
  assert.equal(parseMetricoolPostDraft("Publica isto amanhã no Instagram"), null);
  assert.equal(parseMetricoolPostDraft(valid, Date.parse("2030-01-05T12:00:00Z")), null);
  assert.equal(parseMetricoolPostDraft(valid + "; redes: instagram", Date.parse("2029-12-01T00:00:00Z")), null);
  assert.equal(parseMetricoolPostDraft(valid.replace("facebook", "unknown"), Date.parse("2029-12-01T00:00:00Z")), null);
  assert.equal(parseMetricoolPostDraft(valid.replace("marca: 8979655", "marca: 8979655; media: http://127.0.0.1/post.jpg"), Date.parse("2029-12-01T00:00:00Z")), null);
  assert.equal(parseMetricoolPostDraft(valid.replace("; marca: 8979655", ""), Date.parse("2029-12-01T00:00:00Z")), null);
  assert.equal(parseMetricoolPostDraft(valid.replace("redes: facebook", "redes: instagram"), Date.parse("2029-12-01T00:00:00Z")), null);
});

test("requires explicit YouTube audience, title and compatible video media", () => {
  const base = "Agenda publicação Metricool: Vídeo; data: 2030-01-05T10:30; redes: youtube; media: https://cdn.example.org/video.mp4; marca: 8979655";
  assert.equal(parseMetricoolPostDraft(base, Date.parse("2029-12-01T00:00:00Z")), null);
  assert.deepEqual(parseMetricoolPostDraft(base + "; título youtube: Apresentação; público infantil: não", Date.parse("2029-12-01T00:00:00Z")), {
    text: "Vídeo", dateTime: "2030-01-05T10:30", providers: ["youtube"],
    media: ["https://cdn.example.org/video.mp4"], brandId: "8979655",
    youtubeTitle: "Apresentação", youtubeType: "video", youtubeMadeForKids: false
  });
});
