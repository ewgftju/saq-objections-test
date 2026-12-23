import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { initialState } from "../../../api/objectionsRepository";
import ActionModal from "../components/ActionModal";
import { addRecommendationExample } from "../services/kvgaExamples";
import { applyAction } from "../services/workflow";
import { recommendationHistory } from "../services/recommendationHistory";

for (const channel of ["saq", "external"]) {
  test("Повторное открытие черновика рекомендации — " + channel, () => {
    const state = addRecommendationExample(initialState(), "dvga");
    const c = state.cases[0];
    const values = {
      recommendationChannel: channel,
      recommendationText: "Мәтін проекта",
      recommendationDueDate: "2026-12-01",
      ...(channel === "saq"
        ? { recommendationSaqRecipient: "Кабинет ДВГА" }
        : {
            recommendationExternalRecipient: "Другой орган",
            recommendationDeliveryPath: "СЭД",
            recommendationSentAt: "2026-09-21",
            recommendationRegistrationNumber: "Исх-123",
          }),
    };
    c.recommendationDraft = {
      values,
      savedAt: state.date,
      attachment: {
        name: "Проект.txt",
        dataUrl: "data:text/plain;base64,YQ==",
      },
    };
    const html = renderToStaticMarkup(
      createElement(ActionModal, {
        c,
        role: "work",
        date: state.date,
        action: "send-recommendations",
        onSubmit() {},
        onSaveDraft() {},
        onClose() {},
      }),
    );
    for (const value of [...Object.values(values), "Проект.txt", ">Сохранить<"])
      assert.ok(html.includes(value), value);

    const submit = (data: FormData) =>
      applyAction(state, c.id, "send-recommendations", "work", data);
    assert.throws(() => submit(new FormData()));
    assert.ok(c.recommendationDraft);
    const form = new FormData();
    for (const [key, value] of Object.entries(values)) form.set(key, value);
    const sent = submit(form);
    assert.equal(sent.cases[0].recommendationDraft, undefined);
    assert.equal(sent.recommendations.length, state.recommendations.length + 1);
    const r = sent.recommendations.at(-1)!;
    assert.equal(
      recommendationHistory(r, "work", r.activity!, [], r.letter)[0].text,
      values.recommendationText,
    );
  });
}
