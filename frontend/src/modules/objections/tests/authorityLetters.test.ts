import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { initialState } from "../../../api/objectionsRepository";
import { SaqLetter } from "../components/SaqLetter";
import { KvgaHistory } from "../components/KvgaHistory";
import { deputies, letterPerson } from "../services/authorityDirectory";
import { addKvgaExamples } from "../services/kvgaExamples";
import {
  assignmentsFor,
  distribute,
  requestTasks,
  syncAuthorityRequests,
  type Command,
} from "../services/kvga";
import { authorityRequestStatusLabel } from "../services/statusPresentation";
import { applyAction } from "../services/workflow";

function scenario(role: "kvga" | "dvga", general = false) {
  let state = addKvgaExamples(initialState(), role);
  const c = () => state.cases[general ? 1 : 0];
  const request = new FormData();
  request.set("saqRecipient", role);
  request.set("customRequestText", "Здесь текст запроса");
  request.set("approved", "on");
  const r = () => c().requests.at(-1)!;
  for (const [action, actor] of [
    ["request-saq", "work"],
    ["send-request-approval", "work"],
    ["approve-request", "deputy"],
    ["sign-request", "director"],
  ] as const) {
    state = applyAction(state, c().id, action, actor, request);
    request.set("requestId", r().id);
  }
  syncAuthorityRequests(state);
  function run(actor: string, cmd: Command) {
    state = distribute(state, c().id, r().id, actor, cmd);
    syncAuthorityRequests(state);
  }
  function act(
    actor: string,
    action: "subject-response" | "approve-response" | "sign-response",
    signer?: string,
    approve: string[] = [],
    text = "Ответ\n\nВторой абзац",
  ) {
    const form = new FormData();
    form.set("requestId", r().id);
    form.set("authorityActor", actor);
    if (signer !== undefined) form.set("kvSigner", signer);
    form.set("responseText", text);
    approve.forEach((id) => form.append("kvApprover", id));
    state = applyAction(state, c().id, action, role, form);
    syncAuthorityRequests(state);
  }
  function date(value: string) {
    state.date = value;
    syncAuthorityRequests(state);
    syncAuthorityRequests(state);
  }
  const messages = () =>
    state.notifications.filter(
      (n) => n.caseId === c().id && n.kvgaRequestId === r().id,
    );
  const overdue = () =>
    messages()
      .filter((n) => n.text.includes("Срок предоставления"))
      .map((n) => n.kvgaActor)
      .sort();
  const tasks = () =>
    requestTasks(r())
      .map((t) => t.actor)
      .sort();
  const status = () => authorityRequestStatusLabel(r());
  const row = (actor: string) =>
    assignmentsFor([c()], actor).find((a) => a.requestId === r().id);
  return { r, c, run, act, date, messages, overdue, tasks, status, row };
}

function assignedKvga() {
  const h = scenario("kvga");
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("audit", { kind: "accept", confirmed: true });
  h.run("audit", { kind: "appoint", to: "audit-0" });
  return h;
}

test("КВГА. Согласующие получают поручение последовательно, подписание закрепляет одну редакцию", () => {
  const h = assignedKvga();
  assert.equal(h.status(), "Подготовка ответа");
  assert.throws(
    () => h.act("audit-0", "subject-response", "d1", [], " \n "),
    /Введите текст ответа/,
  );
  for (const id of ["", "audit", "dvga"])
    assert.throws(
      () => h.act("audit-0", "subject-response", id),
      /Выберите подписанта/,
    );
  h.act("audit-0", "subject-response", "d2", ["audit", "desk"]);
  assert.deepEqual(h.tasks(), ["audit"]);
  assert.equal(h.status(), "Согласование ответа");
  assert.throws(() => h.act("desk", "approve-response"));
  h.act("audit", "approve-response");
  assert.deepEqual(h.tasks(), ["desk"]);
  assert.throws(() => h.act("d2", "sign-response"));
  h.act("desk", "approve-response");
  assert.equal(h.status(), "Подписание ответа");
  assert.deepEqual(h.tasks(), ["d2"]);
  assert.throws(() => h.act("d1", "sign-response"));
  h.act("d2", "sign-response");
  assert.equal(h.status(), "Ответ направлен");
  assert.deepEqual(h.tasks(), []);
  assert.equal(h.r().responseNumber, h.r().requestNumber + "-О");
  assert.equal(
    h.r().responseLetter!.signer.fullName,
    letterPerson("d2").fullName,
  );
  assert.equal(
    h.r().responseLetter!.executor.fullName,
    letterPerson("audit-0").fullName,
  );
  assert.throws(() =>
    h.run("audit-0", { kind: "recall", reason: "Уточнение" }),
  );
  const html = renderToStaticMarkup(
    createElement(SaqLetter, h.r().responseLetter!),
  );
  assert.match(
    html,
    /Қазақстан Республикасының Қаржы министрлігінің Ішкі мемлекеттік аудит жөніндегі апелляция департаменті/,
  );
  assert.match(html, /Ответ\n\nВторой абзац/);
  assert.doesNotMatch(html, /Здесь текст запроса|Тел\.:/);
  assert.equal(h.c().requests[0].responseLetter, undefined);
});

test("ДВГА. Отзыв и возврат с причиной восстанавливают письмо и приложения, старую версию подписать нельзя", () => {
  const h = scenario("dvga");
  assert.equal(h.status(), "Назначение исполнителя");
  h.run("dvga", { kind: "appoint", to: "dvga-0" });
  assert.throws(() => h.act("dvga-0", "subject-response", "d1"));
  h.act("dvga-0", "subject-response", "dvga", ["dvga-1"]);
  h.c().documents.push({
    kind: "subject-response-attachment",
    name: "Текст.txt",
    requestId: h.r().id,
    dataUrl: "data:text/plain;base64,QQ==",
    date: h.r().sent!,
    text: "",
    author: "Специалист",
  });
  assert.throws(() => h.run("dvga-0", { kind: "recall", reason: "  " }));
  h.run("dvga-0", { kind: "recall", reason: "Исправление" });
  assert.equal(h.r().responseDraft?.files?.[0].name, "Текст.txt");
  assert.equal(
    h.r().responseDraft?.values.responseText,
    "Ответ\n\nВторой абзац",
  );
  assert.ok(
    h
      .messages()
      .some((n) => n.kvgaActor === "dvga-1" && n.text.includes("отозван")),
  );
  assert.throws(() => h.act("dvga-1", "approve-response"));
  h.act("dvga-0", "subject-response", "dvga");
  assert.deepEqual(h.tasks(), ["dvga"]);
  assert.throws(() => h.run("dvga", { kind: "return", reason: "" }));
  h.run("dvga", { kind: "return", reason: "Дополнить обоснование" });
  assert.equal(h.status(), "На доработке");
  assert.match(h.row("dvga-0")!.reason!, /Дополнить обоснование/);
  assert.throws(() => h.act("dvga", "sign-response"));
  h.act("dvga-0", "subject-response", "dvga", [], "Новая редакция");
  h.act("dvga", "sign-response");
  assert.equal(h.r().responseLetter?.text, "Новая редакция");
  assert.equal(
    h.c().documents.filter((d) => d.kind === "saq-response-letter").length,
    1,
  );
  const history = renderToStaticMarkup(
    createElement(KvgaHistory, { flow: h.r().dvga!, dvga: true }),
  );
  assert.match(history, /Система/);
  assert.match(history, /Главный специалист/);
  assert.doesNotMatch(
    history,
    /Первичное распределение|Повторное распределение/,
  );
  assert.ok(
    history.indexOf("Ответ подписан") <
      history.indexOf("Дополнить обоснование"),
  );
});

test("КВГА. Отказ одного управления не порождает новых поручений, после последнего отказа задание получают все заместители", () => {
  const h = scenario("kvga", true);
  assert.equal(h.status(), "Распределение");
  const due = h.row("d1")!.due;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("d2", { kind: "assign", targets: ["desk"] });
  assert.equal(h.status(), "На рассмотрении управления");
  const count = h.messages().length;
  h.run("audit", { kind: "reject", reason: "Не относится к компетенции" });
  assert.equal(h.messages().length, count + 1);
  assert.equal(h.messages().at(-1)?.kvgaActor, "d1");
  assert.deepEqual(h.tasks(), ["d4", "d5", "desk"]);
  h.run("desk", { kind: "reject", reason: "Иное направление" });
  assert.equal(h.status(), "Повторное распределение № 1");
  assert.deepEqual(h.tasks(), [...deputies].sort());
  assert.equal(h.row("d1")!.due, due);
  for (const n of h.messages().slice(-deputies.length)) {
    assert.match(n.text, /Повторное распределение № 1/);
    assert.ok(n.text.includes(h.r().requestNumber!));
  }
});

test("ДВГА. При совмещении ролей выдать одно уведомление о просрочке и оставить поручение после прочтения", () => {
  const h = scenario("dvga");
  h.run("dvga", { kind: "appoint", to: "dvga" });
  h.messages().forEach((n) => (n.read = true));
  assert.equal(h.row("dvga")?.label, "Подготовить ответ");
  h.date("2026-09-10");
  assert.deepEqual(h.overdue(), []);
  h.date("2026-09-11");
  assert.deepEqual(h.overdue(), ["dvga"]);
  h.act("dvga", "subject-response", "dvga");
  h.act("dvga", "sign-response");
  assert.deepEqual(
    h.r().responseLetter?.signer,
    h.r().responseLetter?.executor,
  );
  h.date("2026-09-12");
  assert.deepEqual(h.tasks(), []);
  assert.deepEqual(h.overdue(), ["dvga"]);
  assert.equal(
    h.r().dvga?.events.filter((e) => e.text.includes("Срок исполнения истёк"))
      .length,
    1,
  );
});

test("КВГА. Во время передачи уведомить исполнителя, инициатора, его куратора и принимающее управление", () => {
  const h = assignedKvga();
  h.run("audit", {
    kind: "transfer",
    to: "desk",
    reason: "Другая компетенция",
  });
  assert.equal(h.status(), "На перенаправлении");
  assert.deepEqual(h.tasks(), ["desk"]);
  assert.throws(() => h.act("audit-0", "subject-response", "d1"));
  h.date("2026-09-11");
  assert.deepEqual(h.overdue(), ["audit", "audit-0", "d1", "desk"]);
  h.run("desk", { kind: "declineTransfer", reason: "Уточнить" });
  assert.deepEqual(h.tasks(), ["audit-0"]);
  assert.equal(h.row("audit-0")!.due, "2026-09-10");
});

test("КВГА. При просрочке не уведомлять предыдущего согласующего или снятого исполнителя", () => {
  const h = assignedKvga();
  h.run("audit", { kind: "change", to: "audit-1", reason: "Замещение" });
  h.act("audit-1", "subject-response", "d2", ["finance", "desk"]);
  h.act("finance", "approve-response");
  h.date("2026-09-11");
  assert.deepEqual(h.overdue(), ["audit", "audit-1", "d1", "desk"]);
  h.act("desk", "approve-response");
  h.date("2026-09-12");
  assert.deepEqual(h.overdue(), ["audit", "audit-1", "d1", "d2", "desk"]);
  assert.deepEqual(h.tasks(), ["d2"]);
  h.act("d2", "sign-response");
  h.date("2026-09-14");
  assert.deepEqual(h.tasks(), []);
  assert.equal(h.overdue().length, 5);
});

test("КВГА. До принятия просрочка адресована только участникам с активным поручением", () => {
  const h = scenario("kvga", true);
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
  h.run("d2", { kind: "assign", targets: ["desk"] });
  h.run("d5", { kind: "reject", reason: "Иная компетенция" });
  h.date("2026-09-11");
  assert.deepEqual(h.tasks(), ["audit", "d4", "desk"]);
  assert.deepEqual(h.overdue(), h.tasks());
  assert.ok(
    h
      .messages()
      .some(
        (n) =>
          n.kvgaActor === "coordination" &&
          n.authorityInfo &&
          n.text.includes("снято"),
      ),
  );
});

test("ДВГА. Просрочка при согласовании адресована руководителю, исполнителю и текущему согласующему", () => {
  const h = scenario("dvga");
  h.run("dvga", { kind: "appoint", to: "dvga-0" });
  h.act("dvga-0", "subject-response", "dvga", ["dvga-1", "dvga-2"]);
  h.date("2026-09-11");
  assert.deepEqual(h.overdue(), ["dvga", "dvga-0", "dvga-1"]);
  assert.deepEqual(h.tasks(), ["dvga-1"]);
  h.act("dvga-1", "approve-response");
  h.date("2026-09-12");
  assert.deepEqual(h.overdue(), ["dvga", "dvga-0", "dvga-1", "dvga-2"]);
  assert.deepEqual(h.tasks(), ["dvga-2"]);
});

test("Два вида запросов в одном обращении учитываются по отдельности в обоих кабинетах", () => {
  for (const role of ["dvga", "kvga"] as const) {
    const state = addKvgaExamples(initialState(), role, "withSaq");
    syncAuthorityRequests(state);
    const rows = assignmentsFor(
      [state.cases[0]],
      role === "kvga" ? "d1" : "dvga",
    );
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].number, rows[1].number);
    assert.deepEqual(
      rows.map((row) => row.requestType),
      ["Запрос по оспариваемым пунктам", "Запрос в кабинет SAQ"],
    );
  }
});
