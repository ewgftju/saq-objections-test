import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { initialState } from "../../../api/objectionsRepository";
import type { ObjectionCase } from "../../../types";
import CaseWorkspace from "../pages/CaseWorkspace";
import {
  distribute,
  authorityView,
  syncAuthorityRequests,
} from "../services/kvga";
import { addKvgaExamples } from "../services/kvgaExamples";
import { executionDeadline } from "../services/deadlines";

function card(c: ObjectionCase, actor: string) {
  return renderToStaticMarkup(
    createElement(CaseWorkspace, {
      c: authorityView(c, actor),
      role: "kvga",
      tab: "review",
      kvgaTasks: "КВГА",
      onBack() {},
      onTab() {},
      onAction() {},
      onDocument() {},
      onUpload() {},
    }),
  );
}

for (const direct of [false, true]) {
  test(`Сроки КВГА при смене исполнителя и управления — ${direct ? "адресный" : "общий"} запрос`, () => {
    let state = addKvgaExamples(initialState());
    const index = direct ? 0 : 1;
    const c = state.cases[index];
    c.issuer = "ДВГА по г. Алматы";
    const r = c.requests[0];
    r.sent = "2026-12-15";
    state.date = "2026-12-17";
    syncAuthorityRequests(state);
    const check = (actor: string) => {
      const html = card(state.cases[index], actor);
      assert.match(html, /<h3>Сроки<\/h3>/);
      assert.match(html, /Поступило<\/span><strong>15\.12\.2026/);
      assert.match(html, /Исполнить до<\/span><strong>18\.12\.2026/);
      assert.doesNotMatch(
        html,
        /Срок рассмотрения|>Обращение<\/button>|Вручение результата/,
      );
      assert.equal(
        executionDeadline(authorityView(state.cases[index], actor), "kvga"),
        "2026-12-18",
      );
    };
    check("d1");
    state = distribute(state, c.id, r.id, "d1", {
      kind: "assign",
      targets: ["audit"],
    });
    check("audit");
    state = distribute(state, c.id, r.id, "audit", {
      kind: "accept",
      confirmed: true,
    });
    state = distribute(state, c.id, r.id, "audit", {
      kind: "appoint",
      to: "audit-0",
    });
    check("audit-0");
    assert.doesNotMatch(card(state.cases[index], "d2"), /<h3>Сроки<\/h3>/);
    state = distribute(state, c.id, r.id, "audit", {
      kind: "change",
      to: "audit-1",
      reason: "Замещение",
    });
    check("audit-1");
    state = distribute(state, c.id, r.id, "audit", {
      kind: "transfer",
      to: "desk",
      reason: "Камеральный контроль",
    });
    check("desk");
    check("audit");
    state = distribute(state, c.id, r.id, "desk", {
      kind: "accept",
      confirmed: true,
    });
    state = distribute(state, c.id, r.id, "desk", {
      kind: "appoint",
      to: "desk",
    });
    check("d2");
    check("desk");
    assert.doesNotMatch(card(state.cases[index], "audit"), /<h3>Сроки<\/h3>/);
  });
}

test("По дополнительному запросу КВГА видны только сроки своего задания", () => {
  const state = addKvgaExamples(initialState());
  const c = state.cases[1];
  c.issuer = "ДВГА по г. Алматы";
  const r = c.requests[0];
  r.template = "other";
  r.saqRecipient = "kvga";
  r.recipient = "Кабинет КВГА SAQ";
  c.requests.unshift({
    ...r,
    id: "different",
    recipient: "ДВГА по г. Алматы",
    saqRecipient: "dvga",
    sent: "2026-09-01",
  });
  syncAuthorityRequests(state);
  const html = card(c, "d1");
  assert.match(html, /Поступило<\/span><strong>08\.09\.2026/);
  assert.match(html, /Исполнить до<\/span><strong>10\.09\.2026/);
  assert.doesNotMatch(
    html,
    /01\.09\.2026|Срок рассмотрения|Вручение результата/,
  );
});
