import test from "node:test";
import assert from "node:assert/strict";
import { initialState } from "../../../api/objectionsRepository";
import { addRecommendationExample } from "../services/kvgaExamples";
import {
  canSeeRecommendation,
  executeRecommendation,
  recommendationAssignments,
  syncRecommendations,
  type RouteAction,
} from "../services/recommendationRoute";
import { visibleForRole } from "../recommendationPresentation";
import {
  currentAction,
  executorName,
  recommendationHistory,
} from "../services/recommendationHistory";
import {
  returnLetter,
  registerReturn,
} from "../services/recommendationLetters";
import type { Role } from "../../../types";

function setup() {
  let state = addRecommendationExample(initialState(), "dvga");
  syncRecommendations(state);
  const r = () => state.recommendations.at(-1)!;
  const c = () => state.cases[0];
  const act = (actor: string, cmd: RouteAction) => {
    state = executeRecommendation(state, r().id, actor, cmd);
  };
  const view = (role: Role) =>
    recommendationHistory(r(), role, r().activity!, c().documents, r().letter);
  const submit = () =>
    act("dvga-0", {
      kind: "submit",
      draft: {
        signer: "dvga",
        approvers: ["dvga-1"],
        result: "Другое",
        files: [],
        text: "Документы направлены.",
      },
    });
  const approve = () => act("dvga-1", { kind: "approve" });
  const sign = () => act("dvga", { kind: "sign" });
  return {
    r,
    c,
    act,
    view,
    submit,
    approve,
    sign,
    sync: () => syncRecommendations(state),
  };
}

test("Согласующий и подписант ДАВГА сохраняют доступ после действия, получатель видит только направленные документы", () => {
  const { r, view } = setup();
  for (const status of [
    "sent",
    "answered",
    "return_approval",
    "return_signature",
    "returned",
    "acceptance_approval",
    "acceptance_signature",
    "executed",
  ] as const) {
    r().status = status;
    for (const role of ["deputy", "director", "dvga"] as const)
      assert.ok(visibleForRole(r(), role));
  }
  r().status = "approval";
  assert.equal(visibleForRole(r(), "director"), false);
  r().status = "signature";
  assert.equal(visibleForRole(r(), "dvga"), false);
  r().status = "sent";
  assert.deepEqual(
    view("dvga").map((e) => e.type),
    ["signed"],
  );
  assert.deepEqual(
    view("work").map((e) => e.type),
    ["signed", "approved", "created"],
  );
});
test("ДАВГА видит ФИО исполнителя и подписанный ответ без внутреннего согласования", () => {
  const { act, r, view, submit, approve, sign } = setup();
  act("dvga", { kind: "appoint", to: "dvga-0" });
  submit();
  assert.equal(executorName(r()), "Сейтов Арман Канатович");
  assert.match(currentAction(r(), "dvga"), /Иманова.*согласовать/);
  assert.ok(view("dvga").some((e) => e.internal));
  assert.ok(!view("work").some((e) => e.internal || e.type === "response"));
  approve();
  sign();
  assert.equal(view("director")[0].type, "response");
  assert.equal(view("dvga")[0].type, "response");
  assert.ok(canSeeRecommendation(r(), "dvga-1"));
  assert.deepEqual(recommendationAssignments([r()], "dvga-1"), []);
  assert.throws(() => approve());
});
test("Письмо о возврате и приложения доступны получателю только после регистрации. Два возврата за день не смешиваются", () => {
  const { r, c, act, view, submit, approve, sign, sync } = setup();
  act("dvga", { kind: "appoint", to: "dvga-0" });
  const orig = r().dueDate;
  for (const n of [1, 2]) {
    submit();
    approve();
    sign();
    const reason = "Исправить пункт " + n;
    const due = "2026-11-0" + n;
    const id = "draft" + n;
    r().status = "return_approval";
    r().activity!.push({
      id,
      date: "2026-09-09",
      type: "returnDraft",
      title: "Проект",
      text: reason,
      dueDate: due,
      actor: "ДАВГА",
      letter: returnLetter(c(), r(), reason, due),
    });
    c().documents.push({
      recommendationId: r().id,
      recommendationActivityId: id,
      kind: "recommendation-return-attachment",
      dataUrl: "data:,x",
      name: "Файл" + n,
      author: "ДАВГА",
      date: "2026-09-09",
      text: "",
    });
    assert.throws(() => registerReturn(c(), r(), "2026-09-09"));
    assert.equal(view("director")[0].letter?.number, undefined);
    assert.equal(view("dvga")[0].type, "response");
    assert.ok(!JSON.stringify(view("dvga")).includes(reason));
    r().status = "return_signature";
    const number = registerReturn(c(), r(), "2026-09-09");
    sync();
    assert.ok(number.endsWith("-В" + n));
    assert.equal(r().dueDate, due);
    assert.equal(r().originalDueDate, orig);
    assert.equal(view("dvga")[0].letter?.number, number);
    assert.equal(view("dvga")[0].files?.[0].name, "Файл" + n);
    assert.ok(!currentAction(r(), "dvga").includes(reason));
    assert.equal(view("work").filter((e) => e.letter?.isReturn).length, n);
    assert.throws(() => registerReturn(c(), r(), "2026-09-09"));
  }
  assert.deepEqual(
    view("dvga")
      .filter((e) => !e.internal)
      .map((e) => e.type),
    ["return", "response", "return", "response", "signed"],
  );
  assert.ok(
    view("dvga")
      .filter((e) => e.type === "return")[1]
      .letter?.body.includes("пункт 1"),
  );
});
