import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { initialState } from "../../../api/objectionsRepository";
import type { Role, ViolationPoint } from "../../../types";
import CaseWorkspace from "../pages/CaseWorkspace";
import { casePointReview } from "../services/casePointReview";
import { evidenceDocumentsForPoint } from "../services/pointEvidence";

function fixture() {
  const c = structuredClone(initialState().cases[0]);
  c.appealLanguage = "ru";
  c.documents = [];
  c.meeting = undefined;
  c.issues = ["first", "second"].map(id => ({
    id, number: "1", title: `Описание ${id}`, finding: "", argument: `Довод ${id}`,
    amount: 0, disputed: true,
    auditProgramResult: { number: "1", name: `Программа ${id}`, answer: `Исходное нарушение ${id}`, language: "ru" },
  } satisfies ViolationPoint));
  c.certificate = { davgaArguments: "Общие доводы", memberPositions: [], davgaArgumentsByPoint: { first: "ДАВГА first", second: "ДАВГА second" } };
  c.requests = [{
    id: "signed", recipient: "ДВГА", date: "2026-09-09", sent: "2026-09-09",
    deadline: "2026-09-11", text: "", responseSigned: "2026-09-10",
    authorityResponses: {
      first: { finding: "Нарушение first", response: "Ответ first" },
      second: { finding: "Нарушение second", response: "Ответ second" },
    },
  }];
  return c;
}

test("сведения и одноимённые файлы связываются по идентификатору вопроса, даже при одинаковых номерах", () => {
  const c = fixture();
  c.issues[0].translations = { kk: { title: "Бірінші сұрақ" } };
  c.certificate!.davgaArgumentsByPointKk = { first: "Бірінші дәлел" };
  c.requests[0].authorityResponsesKk = { first: { finding: "Бірінші бұзушылық", response: "Бірінші жауап" } };
  for (const point of c.issues) {
    point.evidenceAttachmentIds = [point.id];
    c.documents.push({ kind: "attachment", name: "Доказательство.pdf", filename: "Доказательство.pdf", dataUrl: `data:text/plain,${point.id}`, date: "2026-09-09", text: "", author: "", evidencePointId: point.id, evidenceAttachmentId: point.id });
  }
  const first = casePointReview(c, c.issues[0]);
  const second = casePointReview(c, c.issues[1]);
  assert.deepEqual(first.ru.davga.map(item => item.text), ["ДАВГА first"]);
  assert.deepEqual(second.ru.findings.map(item => item.text), ["Нарушение second"]);
  assert.deepEqual(second.ru.motivatedResponses.map(item => item.text), ["Ответ second"]);
  assert.ok(!JSON.stringify(first).includes("second"));
  assert.deepEqual(first.kk.descriptions.map(item => item.text), ["Бірінші сұрақ"]);
  assert.deepEqual(first.kk.davga.map(item => item.text), ["Бірінші дәлел"]);
  assert.deepEqual(first.kk.motivatedResponses.map(item => item.text), ["Бірінші жауап"]);
  assert.deepEqual(evidenceDocumentsForPoint(c.issues[0], c.documents).map(document => document.dataUrl), ["data:text/plain,first"]);
});

test("отсутствующий казахский перевод не подменяется русским текстом", () => {
  const c = fixture();
  const data = casePointReview(c, c.issues[0]);
  for (const field of ["descriptions", "arguments", "davga", "findings", "motivatedResponses"] as const) {
    assert.deepEqual(data.kk[field], []);
  }
});

test("черновые и отменённые ответы не попадают в сведения; до подписанного ответа доступен исходный текст", () => {
  const c = fixture();
  c.requests[0].cancelled = "2026-09-11";
  c.requests.push({ ...c.requests[0], id: "draft", cancelled: undefined, responseSigned: undefined });
  c.issues[0].authorityFinding = "Несогласованное нарушение";
  const data = casePointReview(c, c.issues[0]);
  assert.deepEqual(data.ru.findings.map(item => item.text), ["Исходное нарушение first"]);
  assert.deepEqual(data.ru.motivatedResponses, []);
});

test("несколько подписанных ответов сохраняют источник, пустое подтверждённое поле не заменяется исходным нарушением", () => {
  const c = fixture();
  c.requests.push({ ...c.requests[0], id: "additional", recipient: "КВГА", authorityResponses: { first: { finding: "", response: "Дополнительный ответ" } } });
  const data = casePointReview(c, c.issues[0]);
  assert.equal(data.ru.motivatedResponses.length, 2);
  assert.match(data.ru.motivatedResponses[0].source, /^ДВГА/);
  assert.match(data.ru.motivatedResponses[1].source, /^КВГА/);
  c.requests[0].authorityResponses!.first.finding = "";
  assert.deepEqual(casePointReview(c, c.issues[0]).ru.findings, []);
});

test("внешние кабинеты и члены АК не получают внутренние версии полей в общей карточке", () => {
  const c = fixture();
  c.issuer = "ДВГА по Атырауской области";
  c.issues[0].translations = { ru: { title: "INTERNAL-DESCRIPTION", argument: "INTERNAL-ARGUMENT" } };
  c.issues[0].certificateArgumentTranslations = { ru: "INTERNAL-CERTIFICATE" };
  c.issues[0].protocolArgumentTranslations = { ru: "INTERNAL-PROTOCOL" };
  c.certificate!.davgaArgumentsByPoint!.first = "INTERNAL-DAVGA";
  c.requests[0].authorityResponses!.first.response = "INTERNAL-RESPONSE";
  const view = (role: Role) => renderToStaticMarkup(createElement(CaseWorkspace, {
    c, role, tab: "overview", onBack() {}, onTab() {}, onAction() {}, onDocument() {}, onUpload() {},
  }));
  for (const role of ["dvga", "commission"] as const) {
    const html = view(role);
    assert.doesNotMatch(html, /INTERNAL-/);
    assert.ok(html.includes("Описание first"));
    assert.ok(html.includes("Довод first"));
  }
  const internal = view("work");
  assert.match(internal, /INTERNAL-DESCRIPTION/);
  assert.match(internal, /INTERNAL-CERTIFICATE/);
  assert.match(internal, /INTERNAL-RESPONSE/);
});
