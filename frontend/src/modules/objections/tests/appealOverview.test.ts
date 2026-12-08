import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { initialState } from "../../../api/objectionsRepository";
import type { Role } from "../../../types";
import CaseWorkspace from "../pages/CaseWorkspace";
import { appealSubjectFields, appealTypeLabel } from "../services/appealOverview";

function fixture() {
  const c = structuredClone(initialState().cases[0]);
  c.appealLanguage = "ru";
  c.documents = [];
  c.requests = [];
  c.meeting = undefined;
  c.certificate = undefined;
  return c;
}

function view(c: ReturnType<typeof fixture>, role: Role = "work") {
  return renderToStaticMarkup(createElement(CaseWorkspace, {
    c, role, tab: "overview", onBack() {}, onTab() {}, onAction() {}, onDocument() {}, onUpload() {},
  }));
}

test("каждый подвид решения показывает свои реквизиты, а оставшиеся данные другого подвида скрыты", () => {
  const c = fixture();
  c.appealType = "Жалоба на решение КВГА/ДВГА";
  const variants = [
    ["prescription-audit", "Предписание на аудиторский отчет", "Предписание", "аудиторского отчета"],
    ["prescription-preventive", "Предписание по профилактическому контролю", "Предписание", "профилактического контроля"],
    ["preventive-control-act", "Акт о результате профилактического контроля", "Акт о результате профилактического контроля"],
    ["quality-control", "Контроль качества", "Результат контроля качества"],
    ["administrative-act", "Административный акт", "Административный акт"],
  ] as const;
  for (const [kind, label, document, related] of variants) {
    c.agendaDetails = { decisionKind: kind, relatedDocumentNumber: "STALE-RELATED", procurementNumber: "STALE-PROCUREMENT", customerName: "STALE-CUSTOMER" };
    assert.equal(appealTypeLabel(c), `Жалоба на решение КВГА/ДВГА (${label})`);
    const fields = appealSubjectFields(c);
    assert.deepEqual(fields.map(item => item.label), [
      "Орган аудита (КВГА/ДВГА)", `Номер: ${document}`, `Дата: ${document}`,
      ...(related ? [`Номер ${related}`, `Дата подписания ${related}`] : []),
    ]);
    assert.ok(!JSON.stringify(fields).includes("STALE-PROCUREMENT"));
    assert.ok(!JSON.stringify(fields).includes("STALE-CUSTOMER"));
    if (!related) assert.ok(!JSON.stringify(fields).includes("STALE-RELATED"));
  }
});

test("применимые пустые реквизиты сохраняются в карточке, а закупочные данные не переходят в отчёт или заявление", () => {
  const c = fixture();
  c.document = { ...c.document, name: "Неверное старое название", number: "", date: "" };
  c.agendaDetails = { procurementMethod: "Закупка", customerName: "Заказчик", customerBin: "123456789012" };
  for (const type of ["Возражение на уведомление", "Жалоба на уведомление"]) {
    c.appealType = type;
    const fields = appealSubjectFields(c);
    assert.ok(fields.some(item => item.label === "Номер: Уведомление об устранении нарушений" && item.value === ""));
    assert.ok(fields.some(item => item.label === "БИН заказчика"));
  }
  c.appealType = "Возражение на аудиторский отчет";
  assert.deepEqual(appealSubjectFields(c).map(item => item.label), ["Орган аудита (КВГА/ДВГА)", "Номер: Аудиторский отчет", "Дата: Аудиторский отчет"]);
  const html = view(c);
  assert.match(html, /<span>Номер: Аудиторский отчет<\/span><strong>—<\/strong>/);
  c.appealType = "Заявление";
  assert.deepEqual(appealSubjectFields(c).map(item => item.label), ["Орган аудита (КВГА/ДВГА)"]);
});

test("реквизиты нескольких первичных обращений не смешиваются, а признак без закупки исключает оставшиеся закупочные поля", () => {
  const c = fixture();
  c.appealType = "Жалоба на действие/бездействие";
  c.appealLanguage = "kk";
  c.agendaDetails = {
    actionAppealAuthorities: [
      { issuer: "ДВГА", documentNumber: "FIRST", documentDate: "2026-10-01" },
      { issuer: "КВГА", documentNumber: "SECOND", documentDate: "2026-11-02" },
    ],
    procurementNumber: "PURCHASE", procurementSubject: "Сатып алу мәні",
  };
  const fields = appealSubjectFields(c);
  assert.deepEqual(fields.slice(0, 6).map(item => item.value), ["ДВГА", "FIRST", "01.10.2026", "КВГА", "SECOND", "02.11.2026"]);
  assert.equal(fields.find(item => item.label === "Предмет государственной закупки — Русский")?.value, undefined);
  assert.equal(fields.find(item => item.label === "Предмет государственной закупки — Қазақша")?.value, "Сатып алу мәні");
  assert.ok(fields.some(item => item.label === "Номер лота"));
  c.agendaDetails.actionComplaintSubtype = "non-procurement";
  const withoutProcurement = appealSubjectFields(c);
  assert.equal(withoutProcurement.at(-1)?.value, "Нет");
  assert.ok(!JSON.stringify(withoutProcurement).includes("PURCHASE"));
});

test("карточка объединяет реквизиты и объекты, каждый вопрос показывает поля в нужном порядке без повтора описания в заголовке", () => {
  const c = fixture();
  c.applicantIdentifierType = "ИИН";
  c.issues = [{ id: "question", number: "5", title: "Описание отдельного вопроса", argument: "Довод по вопросу", disputed: true, finding: "", amount: 0 }];
  const html = view(c);
  assert.equal([...html.matchAll(/<details class="case-info-section"/g)].length, 3);
  const card = html.slice(html.indexOf('aria-labelledby="appeal-details-heading"'), html.indexOf('aria-labelledby="appeal-subject-heading"'));
  assert.match(card, /Карточка обращения/);
  const orderedLabels = ["Вид обращения", "Номер обращения в системе", "Язык обращения", "Портал/цифровая система", "Номер возражения, жалобы, заявления", "Дата возражения, жалобы, заявления", "Дата получения документа", "Наименование заявителя — Русский", "Наименование заявителя — Қазақша", "Тип идентификатора заявителя", "ИИН заявителя", "Местонахождение — Русский", "Местонахождение — Қазақша", "Представитель", "Заявитель является представителем объекта аудита", "Заявитель является объектом аудита", "Наименование объекта аудита — Русский", "Наименование объекта аудита — Қазақша", "БИН/ИИН объекта аудита"];
  let previous = -1;
  for (const label of orderedLabels) {
    const index = card.indexOf(label);
    assert.ok(index > previous, label);
    previous = index;
  }
  const point = html.slice(html.indexOf('data-point-id="question"'));
  assert.match(point, /<summary[^>]*>.*Оспариваемый вопрос № 5.*<\/summary>/);
  assert.doesNotMatch(point.slice(0, point.indexOf("</summary>")), /Описание отдельного вопроса/);
  const labels = ["Описание оспариваемого вопроса — Русский", "Довод заявителя — Русский", "Доказательства", "Нарушение, по которому поступило возражение — Русский", "Мотивированный ответ — Русский", "Доводы ДАВГА — Русский"];
  previous = -1;
  for (const label of labels) {
    const index = point.indexOf(label);
    assert.ok(index > previous, label);
    previous = index;
  }
});

test("заявление показывает обе версии без подмены отсутствующего перевода и без раскрытия внутренних переводов внешним ролям", () => {
  const c = fixture();
  c.appealType = "Заявление";
  c.appealLanguage = "kk";
  c.request = "Өтініштің бастапқы мәтіні";
  let html = view(c);
  assert.match(html, /<span>О чем заявление — Русский<\/span><strong>—<\/strong>/);
  assert.ok(html.includes(c.request));
  c.statementTranslations = { ru: "ВНУТРЕННИЙ-ПЕРЕВОД" };
  html = view(c);
  assert.match(html, /ВНУТРЕННИЙ-ПЕРЕВОД/);
  assert.doesNotMatch(view(c, "commission"), /ВНУТРЕННИЙ-ПЕРЕВОД/);
});
