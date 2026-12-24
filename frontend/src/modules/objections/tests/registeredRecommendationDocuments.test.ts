import assert from "node:assert/strict";
import test from "node:test";
import { initialState } from "../../../api/objectionsRepository";
import type { RecommendationActivity } from "../../../types";
import { addRecommendationExample } from "../services/kvgaExamples";
import { registeredRecommendationDocumentNumber } from "../services/registeredRecommendationDocuments";
import { recommendationHistory } from "../services/recommendationHistory";
import { returnLetter } from "../services/recommendationLetters";

test("В разделе документов не появляются проекты и их приложения", () => {
  const state = addRecommendationExample(initialState(), "dvga");
  const r = state.recommendations.at(-1)!;
  const c = state.cases.find((item) => item.id === r.caseId)!;
  r.status = "approval";
  delete r.sentAt;
  if (r.letter) delete r.letter.number;
  r.activity = r.activity!.filter((e) => e.type === "created");
  const created = r.activity[0];
  c.documents.push({
    name: "проект.txt",
    kind: "recommendation-attachment",
    text: "",
    date: state.date,
    author: "ДАВГА",
    dataUrl: "data:,x",
    recommendationId: r.id,
    recommendationActivityId: created.id,
  });
  const history = recommendationHistory(
    r,
    "work",
    r.activity,
    c.documents,
    r.letter,
  );
  assert.ok(history.some((e) => e.files?.length));
  assert.equal(
    history.filter((e) => registeredRecommendationDocumentNumber(r, e)).length,
    0,
  );
  r.activity.push({
    id: "draft",
    type: "recommendationDraft",
    title: "Проект",
    text: "",
    date: state.date,
    actor: "ДАВГА",
    letter: { ...r.letter!, number: "ошибочно" },
  });
  assert.equal(
    registeredRecommendationDocumentNumber(r, r.activity.at(-1)!),
    undefined,
  );
});

test("Регистрированные рекомендации, ответы и возвраты выводятся по своим номерам", () => {
  const state = addRecommendationExample(initialState(), "dvga");
  const r = state.recommendations.at(-1)!;
  const c = state.cases.find((item) => item.id === r.caseId)!;
  r.letter = { ...r.letter!, number: "Р-1" };
  const base: RecommendationActivity = {
    id: "event",
    date: state.date,
    actor: "ДАВГА",
    title: "Документ",
    type: "signed",
    text: "",
  };
  assert.equal(registeredRecommendationDocumentNumber(r, base), "Р-1");
  const response = {
    ...base,
    type: "response" as const,
    letter: { ...r.letter, kind: "execution" as const, number: "О-1" },
  };
  const ret = {
    ...base,
    type: "return" as const,
    letter: { ...returnLetter(c, r, "Причина", "2026-10-01"), number: "В-1" },
  };
  assert.equal(registeredRecommendationDocumentNumber(r, response), "О-1");
  assert.equal(registeredRecommendationDocumentNumber(r, ret), "В-1");
  assert.equal(
    registeredRecommendationDocumentNumber(r, {
      ...response,
      letter: { ...response.letter, number: undefined },
    }),
    undefined,
  );
  assert.equal(
    registeredRecommendationDocumentNumber(r, { ...ret, type: "returnDraft" }),
    undefined,
  );
  delete r.letter.number;
  delete r.registrationNumber;
  assert.equal(registeredRecommendationDocumentNumber(r, base), undefined);
});

test("Внешние документы отображаются только с номером конкретной регистрации", () => {
  const state = addRecommendationExample(initialState(), "dvga");
  const r = state.recommendations.at(-1)!;
  r.channel = "external";
  r.registrationNumber = "ИСХ-1";
  const base: RecommendationActivity = {
    id: "event",
    date: state.date,
    actor: "ДАВГА",
    title: "Документ",
    type: "created",
    text: "",
  };
  assert.equal(registeredRecommendationDocumentNumber(r, base), "ИСХ-1");
  assert.equal(
    registeredRecommendationDocumentNumber(r, {
      ...base,
      type: "response",
      text: "Входящий № ВХ-11. Ответ",
    }),
    "ВХ-11",
  );
  assert.equal(
    registeredRecommendationDocumentNumber(r, {
      ...base,
      type: "response",
      text: "Входящий № ВХ-12. Ответ",
    }),
    "ВХ-12",
  );
  assert.equal(
    registeredRecommendationDocumentNumber(r, {
      ...base,
      type: "return",
      text: "Исходящий № ИСХ-2. Возврат",
    }),
    "ИСХ-2",
  );
  assert.equal(
    registeredRecommendationDocumentNumber(r, {
      ...base,
      type: "returnDraft",
      text: "Исходящий № ИСХ-2. Проект",
    }),
    undefined,
  );
  assert.equal(
    registeredRecommendationDocumentNumber(r, {
      ...base,
      type: "response",
      text: "Номер не указан",
    }),
    undefined,
  );
});
