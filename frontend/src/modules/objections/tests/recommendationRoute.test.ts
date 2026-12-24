import { deputies } from "../services/authorityDirectory";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { initialState } from "../../../api/objectionsRepository";
import { addRecommendationExample } from "../services/kvgaExamples";
import { readTemplate } from "../services/recommendationWord";
import {
  executeRecommendation,
  syncRecommendations,
  recommendationAssignments,
  canSeeRecommendation,
  stage,
  type RouteAction,
} from "../services/recommendationRoute";
import { recommendationStatusLabel } from "../recommendationPresentation";
import { recommendationHistory } from "../services/recommendationHistory";

function example(role: "kvga" | "dvga" = "kvga") {
  let s = addRecommendationExample(initialState(), role);
  const r = () => s.recommendations.at(-1)!;
  const sync = () => syncRecommendations(s);
  sync();
  return {
    r,
    sync,
    flow: () => r().routing!,
    count: () => s.notifications.length,
    notifications: () => s.notifications,
    notified: () =>
      s.notifications
        .filter((n) => n.recommendationId === r().id && !n.authorityInfo)
        .map((n) => n.kvgaActor),
    setDate(date: string) {
      s.date = date;
      sync();
    },
    overdue: () =>
      s.notifications
        .filter(
          (n) =>
            n.recommendationId === r().id &&
            n.text.includes("Срок исполнения рекомендации истёк"),
        )
        .map((n) => n.kvgaActor)
        .sort(),
    tasks: (actor: string) => recommendationAssignments([r()], actor),
    act: (actor: string, cmd: RouteAction) => {
      s = executeRecommendation(s, r().id, actor, cmd);
    },
  };
}
const targets = ["desk", "coordination"];
const draft = {
  text: "Направляем материалы.",
  files: [{ name: "акт.txt", dataUrl: "data:text/plain;base64,YQ==" }],
  signer: "d1",
  approvers: ["desk"],
  result: "Другое",
};

test("Рабочий орган видит статус направления для всех получателей SAQ", () => {
  const { r } = example("dvga");
  for (const recipientRole of ["dvga", "kvga", "subject", "higher"] as const) {
    const recommendation = { ...r(), status: "sent" as const, channel: "saq" as const, recipientRole };
    assert.equal(recommendationStatusLabel(recommendation, "work"), "Направлена");
    assert.equal(recommendationStatusLabel(recommendation, "demo-superuser"), "Направлена");
    assert.equal(recommendationStatusLabel({ ...recommendation, channel: "external" }, "work"), "Направлена через другую систему");
  }
});
test("Возврат в рабочем органе имеет общие статусы согласования и подписания", () => {
  const { r } = example("dvga");
  assert.equal(recommendationStatusLabel({ ...r(), status: "return_approval" }, "work"), "На согласовании");
  assert.equal(recommendationStatusLabel({ ...r(), status: "return_signature" }, "work"), "На подписании");
});

test("Все руководители отклонили — повторное распределение у всех заместителей", () => {
  const { act, r, flow, tasks, count, sync, notified } = example();
  assert.deepEqual(notified().sort(), [...deputies].sort());
  assert.equal(flow().direct, undefined);
  for (const id of deputies) assert.equal(tasks(id).length, 1);
  const original = r().dueDate;
  const before = count();
  sync();
  assert.equal(count(), before);
  assert.throws(() => act("d2", { kind: "assign", targets: ["audit"] }));
  act("d2", { kind: "assign", targets });
  for (const head of targets) {
    assert.equal(tasks(head).length, 1);
    act(head, { kind: "reject", reason: "По компетенции другого управления" });
    assert.equal(canSeeRecommendation(r(), head), false);
  }
  assert.equal(flow().redistributionCount, 1);
  assert.equal(flow().events.filter((e) => e.rejectionReason).length, 2);
  assert.equal(r().dueDate, original);
  for (const id of deputies) assert.equal(tasks(id).length, 1);
});
function assigned() {
  const app = example();
  app.act("d2", { kind: "assign", targets });
  app.act("desk", { kind: "accept" });
  assert.equal(app.tasks("coordination").length, 0);
  assert.throws(() => app.act("coordination", { kind: "accept" }));
  app.act("desk", { kind: "appoint", to: "desk-0" });
  return app;
}
test("При передаче отправка блокируется, черновик обнуляется только при подтверждении", () => {
  const { act, flow, tasks } = assigned();
  act("desk-0", { kind: "save", draft });
  for (const kind of ["declineTransfer", "cancel", "accept"] as const) {
    act("desk", { kind: "transfer", to: "audit", reason: "По компетенции" });
    assert.throws(() => act("desk-0", { kind: "submit", draft }));
    if (kind === "declineTransfer") act("audit", { kind, reason: "Ошибка" });
    else act(kind === "cancel" ? "desk" : "audit", { kind });
    if (kind !== "accept") assert.deepEqual(flow().draft, draft);
  }
  assert.equal(flow().draft, undefined);
  assert.equal(flow().executor, undefined);
  assert.equal(tasks("desk-0").length, 0);
  act("audit", { kind: "appoint", to: "audit" });
  assert.equal(tasks("audit").length, 1);
});
test("Согласование перед подписью и возврат из ДАВГА последнему исполнителю с сохранением первой редакции", () => {
  const { act, flow, r, sync, tasks } = assigned();
  assert.throws(() =>
    act("desk-0", { kind: "submit", draft: { ...draft, signer: "desk" } }),
  );
  act("desk-0", { kind: "submit", draft });
  assert.throws(() => act("d1", { kind: "sign" }));
  act("desk", { kind: "approve" });
  assert.equal(tasks("d1").length, 1);
  assert.throws(() =>
    act("desk", { kind: "change", to: "desk", reason: "Замена" }),
  );
  act("d1", { kind: "sign" });
  assert.equal(r().status, "answered");
  const letter = r().activity!.at(-1)!.letter!;
  assert.equal(letter.body, draft.text);
  r().status = "returned";
  r().returnReason = "Уточнить";
  sync();
  assert.equal(tasks("desk-0").length, 1);
  assert.deepEqual(flow().draft!.files, draft.files);
  act("desk-0", {
    kind: "submit",
    draft: { ...draft, approvers: [], text: "Новая редакция" },
  });
  act("d1", { kind: "sign" });
  const versions = r().activity!.filter((e) => e.letter);
  assert.equal(versions.length, 2);
  assert.deepEqual(versions[0].letter, letter);
  assert.notEqual(versions[1].letter!.number, letter.number);
});
test("В ДВГА руководитель выбирает себя или специалиста. Отзыв и возврат до подписи", () => {
  const { act, flow, tasks, r } = example("dvga");
  assert.equal(tasks("dvga").length, 1);
  act("dvga", { kind: "appoint", to: "dvga" });
  act("dvga", { kind: "change", to: "dvga-0", reason: "Замена" });
  const send = () =>
    act("dvga-0", {
      kind: "submit",
      draft: { ...draft, approvers: [], signer: "dvga" },
    });
  assert.throws(() =>
    act("dvga-0", { kind: "submit", draft: { ...draft, approvers: [] } }),
  );
  send();
  act("dvga-0", { kind: "recall", reason: "Исправление" });
  assert.equal(tasks("dvga").length, 0);
  send();
  assert.throws(() => act("dvga", { kind: "return", reason: " " }));
  act("dvga", { kind: "return", reason: "Нужен акт" });
  assert.equal(flow().revisionReason, "Нужен акт");
  send();
  act("dvga", { kind: "sign" });
  assert.equal(r().status, "answered");
  assert.throws(() => act("dvga-0", { kind: "recall", reason: "Исправление" }));
});
test("Статусы различают возврат ДАВГА и руководителя, а рабочий орган не видит внутренний возврат", () => {
  const { act, flow, r, sync, notifications } = example("dvga");
  const reply = { ...draft, approvers: [], signer: "dvga" };
  act("dvga", { kind: "appoint", to: "dvga-0" });
  assert.equal(recommendationStatusLabel(r(), "work"), "Направлена");
  act("dvga-0", { kind: "submit", draft: reply });
  act("dvga", { kind: "return", reason: "Уточнить материалы" });
  assert.equal(stage(r()), "На доработке по замечаниям руководителя");
  assert.equal(recommendationStatusLabel(r(), "work"), "Направлена");
  assert.ok(flow().events.some(e => e.action === "return" && e.text.includes("Уточнить материалы")));
  assert.ok(recommendationHistory(r(), "dvga", r().activity || [], []).some(e => e.text.includes("Уточнить материалы")));
  assert.ok(!recommendationHistory(r(), "work", r().activity || [], []).some(e => e.text.includes("Уточнить материалы")));
  act("dvga-0", { kind: "submit", draft: reply });
  act("dvga", { kind: "sign" });
  for (const role of ["work", "director"]) {
    const notice = notifications().find(n => n.recommendationId === r().id && n.kind === "recommendation-response" && n.recipientRole === role);
    assert.ok(notice, `Нет уведомления для ${role}`);
  }
  r().status = "returned";
  r().returnReason = "Дополнить ответ";
  sync();
  assert.equal(stage(r()), "На доработке по замечаниям ДАВГА");
  assert.equal(recommendationStatusLabel(r(), "work"), "На доработке");
  act("dvga-0", { kind: "submit", draft: reply });
  act("dvga", { kind: "return", reason: "Исправить ответ" });
  assert.equal(stage(r()), "На доработке по замечаниям руководителя");
  assert.equal(recommendationStatusLabel(r(), "work"), "На доработке");
  delete flow().revisionSource;
  assert.equal(stage(r()), "На доработке по замечаниям руководителя");
});
test("После отзыва ответ снова находится на исполнении", () => {
  const { act, r } = example("dvga");
  const reply = { ...draft, approvers: ["dvga-1"], signer: "dvga" };
  act("dvga", { kind: "appoint", to: "dvga-0" });
  act("dvga-0", { kind: "submit", draft: reply });
  act("dvga-1", { kind: "return", reason: "Уточнить" });
  assert.equal(stage(r()), "На доработке по замечаниям согласующего");
  act("dvga-0", { kind: "submit", draft: reply });
  act("dvga-0", { kind: "recall", reason: "Поправить" });
  assert.equal(stage(r()), "На исполнении");
});
for (const kind of ["recommendation", "execution"] as const) {
  test(
    "Word — " + kind + " с переносами строк, особыми символами и реквизитами",
    () => {
      const data = readFileSync(
        new URL(
          "../../../../public/templates/" + kind + ".docx",
          import.meta.url,
        ),
      );
      const template = readTemplate(Uint8Array.from(data).buffer);
      assert.equal(!!template.header, kind === "recommendation");
      const bytes = template.render({
        kind,
        number: "№7",
        date: "2026-12-22",
        body: "Акт <1>\nСправка & письмо",
        recipient: "Орган",
        signer: "Подписант",
        position: "Должность",
        executor: "Исполнитель",
      });
      assert.equal(readTemplate(bytes).header, template.header);
      const xml = new TextDecoder().decode(bytes);
      for (const text of [
        "Акт &lt;1&gt;",
        "Справка &amp; письмо",
        "22.12.2026",
        "Исполнитель",
        "Подписант",
        "Должность",
        "№7",
      ])
        assert.ok(xml.includes(text), text);
      assert.ok(!xml.includes("{{body}}"));
    },
  );
}

for (const role of ["kvga", "dvga"] as const) {
  test(
    role +
      ": замена исполнителя очищает черновик, сохраняет срок и уведомляет нового сотрудника о просрочке",
    () => {
      const app = role === "dvga" ? example("dvga") : assigned();
      const { act, flow, tasks, setDate, overdue, r } = app;
      const head = role === "dvga" ? "dvga" : "desk";
      const first = head + "-0",
        second = head + "-1";
      if (role === "dvga") act(head, { kind: "appoint", to: first });
      const due = r().dueDate!;
      act(first, { kind: "save", draft });
      setDate(due);
      assert.deepEqual(overdue(), []);
      setDate("2026-10-01");
      const managers = role === "kvga" ? ["d2", head] : [head];
      assert.deepEqual(overdue(), [...managers, first].sort());
      act(head, { kind: "change", to: second, reason: "Замена" });
      assert.equal(flow().draft, undefined);
      assert.equal(r().dueDate, due);
      assert.equal(tasks(first).length, 0);
      assert.equal(tasks(second).length, 1);
      setDate("2026-10-02");
      assert.deepEqual(overdue(), [...managers, first, second].sort());
    },
  );
}
test("Просрочка распределения КВГА — только действующие получатели и куратор", () => {
  const { act, setDate, overdue, sync } = example();
  act("d2", { kind: "assign", targets });
  act("coordination", { kind: "reject", reason: "По компетенции" });
  setDate("2026-10-01");
  sync();
  assert.deepEqual(overdue(), [...deputies, "desk"].sort());
  act("desk", { kind: "accept" });
  act("desk", { kind: "appoint", to: "desk" });
  act("desk", { kind: "transfer", to: "audit", reason: "По компетенции" });
  assert.deepEqual(overdue(), ["audit", ...deputies, "desk"].sort());
});
test("Уведомления при согласовании, подписании и повторном сроке доработки", () => {
  const { act, setDate, overdue, r, sync } = assigned();
  act("desk-0", { kind: "submit", draft: { ...draft, approvers: ["audit"] } });
  setDate("2026-10-01");
  assert.deepEqual(overdue(), ["audit", "d2", "desk", "desk-0"]);
  act("audit", { kind: "approve" });
  assert.deepEqual(overdue(), ["audit", "d1", "d2", "desk", "desk-0"]);
  act("d1", { kind: "sign" });
  setDate("2026-10-02");
  r().status = "returned";
  r().revisionDueDate = "2026-10-05";
  sync();
  setDate("2026-10-05");
  assert.equal(overdue().length, 5);
  setDate("2026-10-06");
  sync();
  assert.deepEqual(overdue().slice().sort(), [
    "audit",
    "d1",
    "d2",
    "d2",
    "desk",
    "desk",
    "desk-0",
    "desk-0",
  ]);
});
test("После направления ответа в ДАВГА просрочка по исполнению не начисляется", () => {
  const { act, setDate, overdue } = assigned();
  act("desk-0", { kind: "submit", draft: { ...draft, approvers: [] } });
  act("d1", { kind: "sign" });
  setDate("2026-10-01");
  assert.deepEqual(overdue(), []);
});

test("КВГА — независимое распределение и единое принятие по разным заместителям", () => {
  const { act, r, flow, tasks } = example();
  act("d1", { kind: "assign", targets: ["audit"] });
  act("d2", { kind: "assign", targets });
  act("d2", { kind: "assign", targets: ["desk"] });
  assert.equal(tasks("coordination").length, 0);
  assert.equal(tasks("audit").length, 1);
  assert.equal(tasks("desk").length, 1);
  assert.equal(tasks("d2").length, 0);
  act("audit", { kind: "accept" });
  assert.equal(flow().owner, "audit");
  for (const id of [...deputies, "desk", "coordination"])
    assert.equal(tasks(id).length, 0);
  assert.equal(canSeeRecommendation(r(), "d2"), false);
  assert.equal(canSeeRecommendation(r(), "d1"), true);
  assert.throws(() => act("desk", { kind: "accept" }));
  assert.throws(() => act("d2", { kind: "assign", targets }));
  assert.equal(tasks("audit").length, 1);
});
test("КВГА — отклонение, отзыв и запрет отказа последнего заместителя", () => {
  const { act, r, tasks } = example();
  act("d2", { kind: "assign", targets });
  assert.throws(() => act("d2", { kind: "reject", reason: " " }));
  for (const id of deputies.filter((id) => id !== "d1"))
    act(id, { kind: "reject", reason: "Вне компетенции" });
  assert.equal(tasks("desk").length, 0);
  assert.equal(tasks("d2").length, 0);
  assert.equal(canSeeRecommendation(r(), "d2"), true);
  assert.throws(
    () => act("d1", { kind: "reject", reason: "Отказ" }),
    /недоступно/,
  );
  assert.throws(() => act("d2", { kind: "assign", targets }));
  act("d2", { kind: "restore" });
  assert.equal(tasks("d2").length, 1);
  act("d2", { kind: "reject", reason: "Отказ" });
  act("d1", { kind: "assign", targets: ["audit"] });
  act("audit", { kind: "accept" });
  assert.throws(() => act("d2", { kind: "restore" }));
});
test("КВГА — отказ одного управления не снимает поручения другого заместителя", () => {
  const { act, flow, tasks } = example();
  act("d1", { kind: "assign", targets: ["audit"] });
  act("d2", { kind: "assign", targets: ["desk"] });
  act("d5", { kind: "reject", reason: "Вне компетенции" });
  act("desk", { kind: "reject", reason: "Вне компетенции" });
  assert.equal(flow().redistributionCount || 0, 0);
  assert.equal(tasks("audit").length, 1);
  assert.equal(tasks("d2").length, 0);
  act("audit", { kind: "reject", reason: "Отказ" });
  assert.equal(flow().redistributionCount, 1);
  for (const id of deputies) assert.equal(tasks(id).length, 1);
});

test("КВГА: зампред может распределить возвращённую рекомендацию и сохранить черновик прежнему управлению", () => {
  for (const head of ["desk", "coordination"]) {
    const { act, r, flow, sync, tasks } = assigned();
    const due = r().dueDate;
    act("desk-0", { kind: "submit", draft: { ...draft, approvers: [] } });
    act("d1", { kind: "sign" });
    const original = structuredClone(r().activity!.at(-1));
    r().status = "returned";
    r().returnReason = "Доработать";
    sync();
    const draftBefore = structuredClone(flow().draft);
    assert.equal(tasks("desk-0").length, 1);
    assert.throws(() =>
      act("d1", { kind: "redistributeReturn", targets: ["audit"] }),
    );
    assert.throws(() =>
      act("d2", { kind: "redistributeReturn", targets: ["audit"] }),
    );
    act("d2", {
      kind: "redistributeReturn",
      targets: ["desk", "coordination"],
    });
    assert.equal(tasks("desk-0").length, 0);
    assert.equal(tasks("desk").length, 1);
    assert.equal(tasks("coordination").length, 1);
    act(head, { kind: "accept" });
    assert.deepEqual(flow().draft, head === "desk" ? draftBefore : undefined);
    assert.equal(flow().executor, head === "desk" ? "desk-0" : undefined);
    assert.equal(tasks(head === "desk" ? "coordination" : "desk").length, 0);
    assert.equal(r().dueDate, due);
    assert.deepEqual(
      r().activity!.find((e) => e.type === "response"),
      original,
    );
  }
});
