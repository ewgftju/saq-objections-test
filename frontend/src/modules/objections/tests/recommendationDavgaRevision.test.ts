import assert from "node:assert/strict";
import test from "node:test";
import { initialState } from "../../../api/objectionsRepository";
import { addRecommendationExample } from "../services/kvgaExamples";
import {
  returnDavgaDraft,
  resubmitDavgaDraft,
  recipientCanSeeRecommendationDocument,
  recallDavgaRecommendation,
} from "../services/recommendationDavgaRevision";
import {
  registerReturn,
  returnLetter,
} from "../services/recommendationLetters";
import { recommendationHistory } from "../services/recommendationHistory";
import {
  recommendationStatusLabel,
  visibleForRole,
} from "../recommendationPresentation";

for (const status of ["approval", "signature"] as const) {
  test(`Рабочий орган отзывает проект на этапе ${status} и повторно направляет его`, () => {
    let state = addRecommendationExample(initialState(), "dvga");
    let r = state.recommendations.at(-1)!;
    r.status = status;
    delete r.sentAt;
    r.activity = r.activity!.filter((e) => e.type === "created");
    const id = r.id;
    const created = r.activity![0];
    const c = state.cases.find((item) => item.id === r.caseId)!;
    c.documents.push({
      name: "акт.txt",
      kind: "recommendation-attachment",
      text: "приложение",
      date: state.date,
      author: "Рабочий орган",
      dataUrl: "data:text/plain;base64,YQ==",
      recommendationId: id,
      recommendationActivityId: created.id,
    });
    const pendingRole = status === "approval" ? "deputy" : "director";
    state.notifications.push({
      id: "pending-davga",
      caseId: r.caseId,
      recommendationId: id,
      recipient: "Согласующий",
      recipientRole: pendingRole,
      date: state.date,
      read: false,
      kind: "recommendation",
      text: "Документ направлен на согласование и подписание",
    });
    assert.throws(() => recallDavgaRecommendation(state, id, "director"));
    state = recallDavgaRecommendation(state, id, "work");
    r = state.recommendations.find((item) => item.id === id)!;
    assert.equal(r.status, "draft");
    assert.equal(recommendationStatusLabel(r, "work"), "Черновик");
    assert.equal(visibleForRole(r, "dvga"), false);
    assert.ok(state.notifications.find((n) => n.id === "pending-davga")?.read);
    assert.ok(
      state.notifications.some(
        (n) =>
          n.recipientRole === pendingRole && n.text.includes("отозвал проект"),
      ),
    );
    assert.ok(
      recommendationHistory(r, "work", r.activity!, c.documents).some((e) =>
        e.title.includes("отозвана рабочим органом"),
      ),
    );
    assert.throws(() => recallDavgaRecommendation(state, id, "work"));
    state = resubmitDavgaDraft(state, id, "work", {
      text: "Исправленный текст",
      dueDate: "2026-10-10",
      recipientRole: "dvga",
      keep: [0],
      files: [],
    });
    r = state.recommendations.find((item) => item.id === id)!;
    assert.equal(r.status, "approval");
    assert.equal(r.letter?.body, "Исправленный текст");
    assert.ok(
      state.cases
        .find((item) => item.id === r.caseId)!
        .documents.some(
          (d) =>
            d.name === "акт.txt" &&
            d.recommendationActivityId === r.activity!.at(-1)!.id,
        ),
    );
  });
}

test("Получателю видны приложения только подписанной редакции", () => {
  const state = addRecommendationExample(initialState(), "dvga");
  const r = state.recommendations.at(-1)!;
  const base = {
    name: "акт.txt",
    kind: "recommendation-return-attachment",
    text: "",
    date: state.date,
    author: "Рабочий орган",
    recommendationId: r.id,
  };
  const old = { ...base, recommendationActivityId: "old-draft" };
  const draft = { ...base, recommendationActivityId: "new-draft" };
  r.activity!.push({
    id: "signed-return",
    sourceId: "old-draft",
    type: "return",
    title: "Возврат подписан",
    text: "",
    date: state.date,
    actor: "Директор",
  });
  r.activity!.push({
    id: "new-draft",
    type: "returnDraft",
    title: "Проект возврата",
    text: "",
    date: state.date,
    actor: "Рабочий орган",
  });
  r.status = "return_revision";
  assert.equal(recipientCanSeeRecommendationDocument(old, r), true);
  assert.equal(recipientCanSeeRecommendationDocument(draft, r), false);
  r.activity!.push({
    id: "new-signed",
    sourceId: "new-draft",
    type: "return",
    title: "Возврат подписан",
    text: "",
    date: state.date,
    actor: "Директор",
  });
  assert.equal(recipientCanSeeRecommendationDocument(draft, r), true);
  const initial = r.activity!.find((e) => e.type === "created")!;
  const first = {
    ...base,
    kind: "recommendation-attachment",
    recommendationActivityId: initial.id,
  };
  r.activity!.push({
    id: "new-recommendation-draft",
    type: "recommendationDraft",
    title: "Проект рекомендации",
    text: "",
    date: state.date,
    actor: "Рабочий орган",
  });
  const latest = {
    ...first,
    recommendationActivityId: "new-recommendation-draft",
  };
  r.status = "recommendation_revision";
  assert.equal(recipientCanSeeRecommendationDocument(latest, r), false);
  r.status = "sent";
  assert.equal(recipientCanSeeRecommendationDocument(first, r), false);
  assert.equal(recipientCanSeeRecommendationDocument(latest, r), true);
});

for (const stage of [
  "approval",
  "signature",
  "return_approval",
  "return_signature",
] as const) {
  test(`Возврат и повторное согласование: ${stage}`, () => {
    let state = addRecommendationExample(initialState(), "dvga");
    let r = state.recommendations.at(-1)!;
    const id = r.id;
    const c = state.cases.find((x) => x.id === r.caseId)!;
    const initial = r.activity!.find((e) => e.type === "created")!;
    r.status = stage;
    const isReturn = stage.startsWith("return_");
    const author = stage.endsWith("approval") ? "deputy" : "director";
    if (isReturn)
      r.activity!.push({
        id: "draft-return",
        date: state.date,
        actor: "Рабочий орган",
        type: "returnDraft",
        title: "Проект возврата",
        text: "Причина первоначальная",
        dueDate: "2026-10-09",
        letter: returnLetter(c, r, "Причина первоначальная", "2026-10-09"),
      });
    const eventId = isReturn ? "draft-return" : initial.id;
    c.documents.push({
      name: "акт.txt",
      kind: isReturn
        ? "recommendation-return-attachment"
        : "recommendation-attachment",
      text: "приложение",
      date: state.date,
      author: "Рабочий орган",
      dataUrl: "data:text/plain;base64,YQ==",
      recommendationId: id,
      recommendationActivityId: eventId,
    });
    assert.throws(() =>
      returnDavgaDraft(
        state,
        id,
        author === "deputy" ? "director" : "deputy",
        "Причина",
      ),
    );
    assert.throws(() => returnDavgaDraft(state, id, author, "  "));
    state = returnDavgaDraft(state, id, author, "Уточните текст");
    r = state.recommendations.find((x) => x.id === id)!;
    assert.equal(
      r.status,
      isReturn ? "return_revision" : "recommendation_revision",
    );
    assert.ok(
      state.notifications.some(
        (n) => n.recipientRole === "work" && n.text.includes("Уточните текст"),
      ),
    );
    if (isReturn) {
      assert.equal(recommendationStatusLabel(r, "dvga"), "Ответ направлен");
      assert.ok(
        !recommendationHistory(r, "dvga", r.activity!, c.documents).some((e) =>
          e.text.includes("Уточните текст"),
        ),
      );
    } else assert.equal(visibleForRole(r, "dvga"), false);
    assert.throws(() =>
      resubmitDavgaDraft(state, id, "director", {
        text: "Исправлено",
        dueDate: "2026-10-10",
        recipientRole: "dvga",
        keep: [0],
        files: [],
      }),
    );
    state = resubmitDavgaDraft(state, id, "work", {
      text: "Исправлено",
      dueDate: "2026-10-10",
      recipientRole: "dvga",
      keep: [0],
      files: [{ name: "новый.txt", dataUrl: "data:text/plain;base64,Yg==" }],
    });
    r = state.recommendations.find((x) => x.id === id)!;
    const latest = r.activity!.at(-1)!;
    assert.equal(r.status, isReturn ? "return_approval" : "approval");
    assert.equal(latest.letter?.body, "Исправлено");
    assert.equal(
      state.cases
        .find((x) => x.id === r.caseId)!
        .documents.filter((d) => d.recommendationActivityId === latest.id)
        .length,
      2,
    );
    assert.ok(
      state.notifications.some(
        (n) =>
          n.recipientRole === "deputy" && n.text.includes("повторно направлен"),
      ),
    );
    if (isReturn) {
      r.status = "return_signature";
      registerReturn(
        state.cases.find((x) => x.id === r.caseId)!,
        r,
        state.date,
      );
      assert.equal(r.returnReason, "Исправлено");
      assert.equal(r.revisionDueDate, "2026-10-10");
      assert.equal(r.activity!.at(-1)!.sourceId, latest.id);
    } else {
      assert.equal(r.text, "Исправлено");
      assert.equal(r.dueDate, "2026-10-10");
      assert.ok(r.activity!.find((e) => e.id === initial.id)?.letter);
    }
  });
}
