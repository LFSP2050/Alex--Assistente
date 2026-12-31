import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

const contracts = [
  {
    path: "../app/api/actions/execute/route.ts",
    handler: "export async function POST",
    action: "calendar.create",
    owner: "google.sub",
    write: 'googleCalendarRequest(google, "/calendars/primary/events"',
  },
  {
    path: "../app/api/calendar/route.ts",
    handler: "export async function POST",
    action: "calendar.create",
    owner: "session.sub",
    write: "googleCalendarRequest(session, \"/calendars/primary/events\"",
  },
  {
    path: "../app/api/calendar/[eventId]/route.ts",
    handler: "export async function PATCH",
    action: "calendar.update",
    owner: "session.sub",
    write: 'googleCalendarRequest(session, "/calendars/" + encodeURIComponent(calendarId)',
  },
  {
    path: "../app/api/calendar/[eventId]/route.ts",
    handler: "export async function DELETE",
    action: "calendar.delete",
    owner: "session.sub",
    write: 'googleCalendarRequest(session, "/calendars/" + encodeURIComponent(calendarId)',
  },
  {
    path: "../app/api/tasks/route.ts",
    handler: "export async function POST",
    action: "task.create",
    owner: "session.sub",
    write: "googleCalendarRequest(session, \"/calendars/primary/events\"",
  },
  {
    path: "../app/api/tasks/[taskId]/route.ts",
    handler: "export async function PATCH",
    action: "task.complete",
    owner: "session.sub",
    write: 'method: "PATCH"',
  },
  {
    path: "../app/api/todoist/tasks/route.ts",
    handler: "export async function POST",
    action: "todoist.create",
    owner: "session.owner_email.toLowerCase()",
    write: 'todoistRequest(session, "/tasks", { method: "POST"',
  },
  {
    path: "../app/api/todoist/tasks/complete/route.ts",
    handler: "export async function POST",
    action: "todoist.complete",
    owner: "session.owner_email.toLowerCase()",
    write: "await todoistRequest(",
  },
  {
    path: "../app/api/actions/execute/route.ts",
    handler: "export async function POST",
    action: "todoist.update",
    owner: "session.owner_email.toLowerCase()",
    write: 'todoistRequest(session, "/tasks/" + encodeURIComponent(taskId)',
  },
  {
    path: "../app/api/metricool/posts/route.ts",
    handler: "export async function POST",
    action: "metricool.post.create",
    owner: "google.sub",
    write: '["create_scheduled_post", "schedule_post"',
  },
];

test("every supported write action is offered by the preparation endpoint", async () => {
  const source = await read("../app/api/actions/prepare/route.ts");
  for (const action of contracts.map(item => item.action)) {
    assert.ok(source.includes('"'+action+'"'), "missing preparation action: " + action);
  }
  assert.match(source, /requireSameOrigin\(request\)/);
  assert.match(source, /enforceRateLimit\(request, "action-prepare"/);
});

test("every mutation route consumes the matching owner-bound confirmation before provider writes", async () => {
  for (const contract of contracts) {
    const source = await read(contract.path);
    const handlerStart = source.indexOf(contract.handler);
    assert.ok(handlerStart >= 0, contract.path + " missing " + contract.handler);
    const handler = source.slice(handlerStart);
    const confirmation = handler.indexOf(contract.path === "../app/api/actions/execute/route.ts" ? "consumeProposalAndToken(" : "consumeActionConfirmation(");
    const write = handler.indexOf(contract.write);
    assert.ok(confirmation >= 0, contract.path + " missing confirmation consumption for " + contract.action);
    assert.ok(write > confirmation, contract.path + " provider write occurs before confirmation for " + contract.action);
    assert.ok(handler.indexOf("if (!confirmed)", confirmation) > confirmation,
      contract.path + " missing fail-closed confirmation check for " + contract.action);
    assert.ok(handler.slice(confirmation, write).includes('"'+contract.action+'"'),
      contract.path + " consumes the wrong confirmation action");
    if (contract.path === "../app/api/actions/execute/route.ts") {
      assert.ok(source.includes("consumeStoredActionProposal("), "chat gateway must claim durable proposal before token consumption");
      assert.ok(handler.slice(confirmation, write).includes("body.proposalId"), "confirmed chat write must claim durable proposal");
    } else {
      const proposalClaim = handler.indexOf("consumeStoredActionProposal(");
      assert.ok(proposalClaim >= 0 && proposalClaim < confirmation, contract.path + " must claim the durable proposal before consuming its token");
    }
    assert.ok(handler.slice(confirmation, write).includes(contract.owner),
      contract.path + " does not bind confirmation to the authenticated owner");
  }
});

test("confirmation preparation and mutation routes fail closed when confirmation is unavailable or invalid", async () => {
  const paths = [
    "../app/api/actions/execute/route.ts",
    "../app/api/calendar/route.ts",
    "../app/api/calendar/[eventId]/route.ts",
    "../app/api/tasks/route.ts",
    "../app/api/tasks/[taskId]/route.ts",
    "../app/api/todoist/tasks/route.ts",
    "../app/api/todoist/tasks/complete/route.ts",
    "../app/api/metricool/posts/route.ts",
  ];
  for (const path of paths) {
    const source = await read(path);
    assert.match(source, /O serviço de confirmação está indisponível/ , path);
    assert.match(source, /Confirmação inválida, expirada ou já utilizada/ , path);
  }
});

test("JARVIS single chat prepares and confirms Calendar writes through the one-use token", async () => {
  const page = await read("../app/jarvis/page.tsx");
  assert.match(page, /parseTodoistUpdateDraft\(text\)/);
  assert.match(page, /action: "todoist\.update", payload/);
  assert.match(page, /Confirmar alteração no Todoist/);
  assert.match(page, /parseCalendarCreateDraft\(text\)/);
  assert.match(page, /parseCalendarUpdateDraft\(text\)/);
  assert.match(page, /parseCalendarDeleteDraft\(text\)/);
  assert.match(page, /action, payload/);
  assert.match(page, /Confirmar alteração no Google Calendar/);
  assert.match(page, /Confirmar eliminação no Google Calendar/);
  assert.match(page, /action: "calendar\.create", payload: calendarDraft/);
  assert.match(page, /pendingCalendar: \{ proposalId: String\(data\.proposalId\), token: String\(data\.confirmationToken\)/);
  assert.match(page, /const url = isCreate \? "\/api\/calendar"/);
  assert.match(page, /proposalId: pending\.proposalId, confirmationToken: pending\.token/);
  assert.match(page, /body: JSON\.stringify\(\{ \.\.\.pending\.payload, proposalId: pending\.proposalId, confirmationToken: pending\.token \}\)/);
  assert.match(page, /response\.status === 403 && String\(data\.error \|\| ""\)\.includes\("Confirmação inválida"\)/);
  assert.match(page, /const action = pending\.action \|\| "calendar\.create"/);\n  assert.match(page, /body: JSON\.stringify\(\{ action, payload: pending\.payload/);
  assert.match(page, /A confirmação anterior expirou\. Foi preparada uma nova proposta/);
  assert.match(page, /confirmCalendarEvent\(index\)/);
});


test("JARVIS single chat prepares and confirms Metricool posts through the one-use token", async () => {
  const page = await read("../app/jarvis/page.tsx");
  assert.match(page, /parseMetricoolPostDraft\(text\)/);
  assert.match(page, /action: "metricool\.post\.create", payload: metricoolDraft/);
  assert.match(page, /pendingMetricool: \{ proposalId: String\(data\.proposalId\), token: String\(data\.confirmationToken\)/);
  assert.match(page, /fetch\("\/api\/metricool\/posts"/);
  assert.match(page, /confirmationToken: pending\.token/);
  assert.match(page, /confirmMetricoolPost\(index\)/);
});


test("Metricool preparation and execution require an explicit brand and valid YouTube audience", async () => {
  const prepare = await read("../app/api/actions/prepare/route.ts");
  const execute = await read("../app/api/metricool/posts/route.ts");
  assert.match(prepare, /!brandId/);
  assert.match(prepare, /input\.youtubeType !== undefined/);
  assert.match(execute, /!body\.brandId/);
  assert.match(execute, /body\.youtubeType !== undefined/);
  assert.match(execute, /A marca selecionada não pertence à conta Metricool ligada/);
});

test("JARVIS restores owner-bound pending proposals after chat history loads", async () => {
  const page = await read("../app/jarvis/page.tsx");
  const pending = await read("../app/api/actions/pending/route.ts");
  const store = await read("../lib/action-proposals.ts");
  assert.match(page, /fetch\("\/api\/actions\/pending"/);
  assert.match(page, /proposalId: item\.id/);
  assert.match(page, /recovered\.filter\(message => !existing\.has/);
  assert.match(pending, /getGoogleSessionOrPersistent/);
  assert.match(pending, /requireSameOrigin/);
  assert.match(pending, /Cache-Control.*no-store/);
  assert.match(store, /createCipheriv\("aes-256-gcm"/);
  assert.match(store, /compareAndSwap\(key, record\.version/);
});
