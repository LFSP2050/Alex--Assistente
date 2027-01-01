import test from "node:test";
import assert from "node:assert/strict";
import { parseTodoistChatDraft, parseTodoistUpdateDraft, parseTodoistCompleteDraft, parseCalendarCreateDraft, parseCalendarUpdateDraft, parseCalendarDeleteDraft, parseMetricoolPostDraft } from "../lib/chat-actions.ts";

test("parses an explicit Todoist task request", () => {
  assert.deepEqual(parseTodoistChatDraft("Cria tarefa no Todoist: Pagar a conta; prazo: 2027-01-05; prioridade: p2"), {
    content: "Pagar a conta", dueString: "2027-01-05", priority: "p2",
  });
});

test("supports a task without optional fields", () => {
  assert.deepEqual(parseTodoistChatDraft("Adiciona tarefa: Comprar pão"), { content: "Comprar pão" });
});

test("parses the natural-language Todoist proposal request from the JARVIS chat", () => {
  assert.deepEqual(parseTodoistChatDraft(
    "Cria uma tarefa no Todoist com o título «Validar autonomia do ALEX», sem prazo e com prioridade 4. Apresenta primeiro a proposta e aguarda a minha confirmação antes de criar."
  ), { content: "Validar autonomia do ALEX", priority: "p4" });
});

test("rejects incomplete or ambiguous natural-language Todoist task requests", () => {
  assert.equal(parseTodoistChatDraft("Cria uma tarefa no Todoist com o título «Validar autonomia»"), null);
  assert.equal(parseTodoistChatDraft("Cria uma tarefa no Todoist com o título Validar autonomia, sem prazo e com prioridade 4"), null);
  assert.equal(parseTodoistChatDraft("Cria uma tarefa no Todoist com o título «Validar autonomia», sem prazo e com prioridade 5"), null);
});

test("maps every natural-language Todoist priority to the corresponding API level", () => {
  for (const level of [1, 2, 3, 4]) {
    const draft = parseTodoistChatDraft(
      `Cria uma tarefa no Todoist com o título «Teste prioridade ${level}», sem prazo e com prioridade ${level}.`
    );
    assert.deepEqual(draft, { content: `Teste prioridade ${level}`, priority: `p${level}` });
  }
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

test("parses explicit Google Calendar event rename and deletion requests", () => {
  assert.deepEqual(parseCalendarUpdateDraft("Edita o evento «Consulta» no Google Calendar. Altera o título para «Consulta dentista». Apresenta primeiro a proposta e aguarda a minha confirmação antes de executar a alteração."), {
    originalSummary: "Consulta", summary: "Consulta dentista",
  });
  assert.deepEqual(parseCalendarDeleteDraft("Elimina o evento «Consulta dentista» do Google Calendar. Apresenta primeiro a proposta e aguarda a minha confirmação antes de eliminar."), {
    summary: "Consulta dentista",
  });
});

test("rejects ambiguous Google Calendar update and deletion requests", () => {
  assert.equal(parseCalendarUpdateDraft("Muda a minha consulta para amanhã"), null);
  assert.equal(parseCalendarUpdateDraft("Edita o evento Consulta no Google Calendar. Altera o título para «Novo título»."), null);
  assert.equal(parseCalendarDeleteDraft("Elimina a minha consulta"), null);
});

test("rejects ambiguous or invalid Google Calendar writes", () => {
  assert.equal(parseCalendarCreateDraft("Tenho uma consulta amanhã às 10"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T10:00; fim: 2027-01-05T11:00"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T11:00Z; fim: 2027-01-05T10:00Z"), null);
  assert.equal(parseCalendarCreateDraft("Cria evento: Consulta; início: 2027-01-05T10:00Z; fim: 2027-01-05T11:00Z; extra"), null);
});


test("parses an explicit Metricool scheduling request with Lisbon local time", () => {
  assert.deepEqual(parseMetricoolPostDraft(
    "Agenda Metricool: Campanha de janeiro; data: 2027-01-05T10:00; redes: instagram,facebook; media: https://cdn.example.com/campanha.jpg; marca: 8979655"
  ), {
    text: "Campanha de janeiro",
    dateTime: "2027-01-05T10:00",
    providers: ["instagram", "facebook"],
    media: ["https://cdn.example.com/campanha.jpg"],
    brandId: "8979655",
  });
});

test("supports text-only Metricool networks when the brand is explicitly selected", () => {
  assert.deepEqual(parseMetricoolPostDraft(
    "Agenda publicação Metricool: Novidades da semana; data: 2027-01-05T10:00; redes: facebook,linkedin; marca: 8979655"
  ), {
    text: "Novidades da semana",
    dateTime: "2027-01-05T10:00",
    providers: ["facebook", "linkedin"],
    media: [],
    brandId: "8979655",
  });
});

test("does not turn ambiguous or unsafe Metricool prose into a scheduled post", () => {
  assert.equal(parseMetricoolPostDraft("Publica isto no Instagram amanhã"), null);
  assert.equal(parseMetricoolPostDraft("Agenda Metricool: Post; data: 2027-01-05T10:00; redes: instagram"), null);
  assert.equal(parseMetricoolPostDraft("Agenda Metricool: Post; data: 2027-01-05T10:00; redes: youtube"), null);
  assert.equal(parseMetricoolPostDraft("Agenda Metricool: Post; data: 2027-01-05T10:00; redes: facebook,facebook"), null);
  assert.equal(parseMetricoolPostDraft("Agenda Metricool: Post; data: 2027-01-05T10:00; redes: facebook; marca: abc"), null);
  assert.equal(parseMetricoolPostDraft("Agenda Metricool: Post; data: 2027-01-05T10:00; redes: facebook; media: http://example.com/post.jpg"), null);
});


test("requires an explicit Metricool brand and rejects stale schedules", () => {
  const command = "Agenda Metricool: Novidades; data: 2027-01-05T10:00; redes: facebook";
  assert.equal(parseMetricoolPostDraft(command), null);
  assert.equal(parseMetricoolPostDraft(command + "; marca: 8979655", Date.parse("2027-01-05T12:00:00Z")), null);
});

test("supports YouTube only with explicit title, audience and compatible video", () => {
  const command = "Agenda publicação Metricool: Vídeo de apresentação; data/hora: 2027-01-05T10:00; redes: youtube; media: https://cdn.example.com/video.mp4; marca: 8979655";
  assert.equal(parseMetricoolPostDraft(command), null);
  assert.deepEqual(parseMetricoolPostDraft(command + "; título youtube: Apresentação ALEX; público infantil: não"), {
    text: "Vídeo de apresentação",
    dateTime: "2027-01-05T10:00",
    providers: ["youtube"],
    media: ["https://cdn.example.com/video.mp4"],
    brandId: "8979655",
    youtubeTitle: "Apresentação ALEX",
    youtubeType: "video",
    youtubeMadeForKids: false
  });
  assert.equal(parseMetricoolPostDraft(command + "; título youtube: Apresentação; público infantil: não; tipo youtube: livestream"), null);
  assert.equal(parseMetricoolPostDraft(command + "; título youtube: Apresentação ALEX; público infantil: nao")?.youtubeMadeForKids, false);
});


test("parses the natural-language Lisbon Google Calendar proposal used in JARVIS", () => {
  assert.deepEqual(parseCalendarCreateDraft(
    "Cria um evento no Google Calendar com o título «TESTE ALEX — APAGAR», início em 2 de janeiro de 2027 às 12:00 e fim às 12:30, hora de Portugal. Apresenta primeiro a proposta e aguarda a minha confirmação antes de criar."
  ), {
    summary: "TESTE ALEX — APAGAR",
    start: "2027-01-02T12:00:00+00:00",
    end: "2027-01-02T12:30:00+00:00",
  });
});

test("natural-language Calendar parser applies Lisbon summer time and rejects invalid dates", () => {
  assert.deepEqual(parseCalendarCreateDraft(
    "Cria um evento no Google Calendar com o título «Teste verão», início em 2 de julho de 2027 às 12:00 e fim às 12:30, hora de Portugal."
  ), {
    summary: "Teste verão",
    start: "2027-07-02T12:00:00+01:00",
    end: "2027-07-02T12:30:00+01:00",
  });
  assert.equal(parseCalendarCreateDraft(
    "Cria um evento no Google Calendar com o título «Data inválida», início em 32 de janeiro de 2027 às 12:00 e fim às 12:30, hora de Portugal."
  ), null);
});


test("parses explicit Todoist task update requests", async () => {
  const draft = parseTodoistUpdateDraft("Edita a tarefa existente «Teste ALEX — confirmação de escrita 31/12/2026». Altera o título para «Teste ALEX — edição validada» e a prioridade para P3. Apresenta a proposta e aguarda a minha confirmação.");
  assert.deepEqual(draft, { originalContent: "Teste ALEX — confirmação de escrita 31/12/2026", content: "Teste ALEX — edição validada", priority: "p3" });
  assert.deepEqual(parseTodoistUpdateDraft("Edita a tarefa existente «Teste ALEX — confirmação de escrita 31/12/2026». Altera o título para «Teste ALEX — edição validada» e a prioridade para P3. Apresenta primeiro a proposta e aguarda a minha confirmação antes de executar a alteração."), { originalContent: "Teste ALEX — confirmação de escrita 31/12/2026", content: "Teste ALEX — edição validada", priority: "p3" });
  assert.equal(parseTodoistUpdateDraft("Talvez devêssemos editar uma tarefa."), null);
});
