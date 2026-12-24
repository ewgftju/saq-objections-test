import assert from "node:assert/strict";
import test from "node:test";
import { initialState } from "../../../api/objectionsRepository";
import type { CaseRecommendation } from "../../../types";
import { addRecommendationExample } from "../services/kvgaExamples";
import { syncRecommendations } from "../services/recommendationRoute";
import {
  recommendationStatuses,
  recommendationStatusOptions,
} from "../services/recommendationStatuses";

test("Два статуса ДАВГА соответствуют этапу рекомендации и текущему документу", () => {
  const s = addRecommendationExample(initialState(), "dvga");
  const r = s.recommendations.at(-1)!;
  const cases: [CaseRecommendation["status"], string, string][] = [
    ["draft", "Подготовка", "Черновик"],
    ["recommendation_revision", "Подготовка", "Черновик"],
    ["approval", "Подготовка", "На согласовании"],
    ["signature", "Подготовка", "На подписании"],
    ["sent", "Направлена", "Направлена"],
    ["answered", "Ответ получен", "На рассмотрении"],
    ["acceptance_approval", "Ответ получен", "На согласовании"],
    ["acceptance_director_approval", "Ответ получен", "На согласовании"],
    ["acceptance_signature", "Ответ получен", "На согласовании"],
    ["return_approval", "Ответ получен", "На согласовании"],
    ["return_signature", "Ответ получен", "На подписании"],
    ["return_revision", "Ответ получен", "Черновик"],
    ["returned", "На доработке", "Направлена"],
    ["executed", "Исполнена", "Исполнена"],
  ];
  for (const [status, recommendation, internal] of cases) {
    r.status = status;
    for (const role of ["work", "director", "deputy"] as const) {
      assert.deepEqual(recommendationStatuses(r, role), {
        recommendation,
        internal,
      });
      const options = recommendationStatusOptions(role);
      assert.ok(
        options.recommendation.includes(recommendation),
        `${status}: нет общего фильтра`,
      );
      assert.ok(
        options.internal.includes(internal),
        `${status}: нет внутреннего фильтра`,
      );
    }
  }
  r.channel = "external";
  r.status = "sent";
  assert.deepEqual(recommendationStatuses(r, "work"), {
    recommendation: "Направлена",
    internal: "Направлена",
  });
});

test("ДВГА видит исполнение и этапы ответа, не видит внутреннюю работу ДАВГА", () => {
  const s = addRecommendationExample(initialState(), "dvga");
  syncRecommendations(s);
  const r = s.recommendations.at(-1)!;
  const f = r.routing!;
  f.owner = "dvga";
  f.executor = undefined;
  assert.deepEqual(recommendationStatuses(r, "dvga"), {
    recommendation: "На исполнении",
    internal: "Назначение исполнителя",
  });
  f.executor = "dvga-0";
  for (const reason of [undefined, "Возврат руководителя"] as const) {
    f.revisionReason = reason;
    assert.deepEqual(recommendationStatuses(r, "dvga"), {
      recommendation: "На исполнении",
      internal: "На исполнении",
    });
  }
  r.status = "returned";
  f.revisionReason = "Замечания ДАВГА";
  f.revisionSource = "davga";
  assert.deepEqual(recommendationStatuses(r, "dvga"), {
    recommendation: "На доработке",
    internal: "На исполнении",
  });
  f.review = { approvers: ["dvga-1"], approved: 0, signer: "dvga" };
  assert.deepEqual(recommendationStatuses(r, "dvga"), {
    recommendation: "На доработке",
    internal: "На согласовании",
  });
  f.review.approved = 1;
  assert.deepEqual(recommendationStatuses(r, "dvga"), {
    recommendation: "На доработке",
    internal: "На подписании",
  });
  for (const status of [
    "answered",
    "acceptance_approval",
    "return_approval",
    "return_signature",
    "return_revision",
  ] as const) {
    r.status = status;
    assert.deepEqual(recommendationStatuses(r, "dvga"), {
      recommendation: "Ответ направлен",
      internal: "Ответ направлен",
    });
  }
  r.status = "executed";
  assert.deepEqual(recommendationStatuses(r, "dvga"), {
    recommendation: "Исполнена",
    internal: "Исполнена",
  });
});

test("КВГА отображает распределение, отклонение и перенаправление", () => {
  const s = addRecommendationExample(initialState(), "kvga");
  syncRecommendations(s);
  const r = s.recommendations.at(-1)!;
  const f = r.routing!;
  assert.equal(
    recommendationStatuses(r, "kvga", "d2").internal,
    "Распределение",
  );
  f.declined.d2 = "Причина";
  assert.equal(recommendationStatuses(r, "kvga", "d2").internal, "Отклонено");
  delete f.declined.d2;
  f.redistributionCount = 1;
  assert.equal(
    recommendationStatuses(r, "kvga", "d2").internal,
    "Повторное распределение",
  );
  f.assignments.d2 = ["desk"];
  assert.equal(
    recommendationStatuses(r, "kvga", "desk").internal,
    "На рассмотрении управления",
  );
  f.owner = "desk";
  f.executor = "desk-0";
  f.transfer = { unit: "audit", reason: "Ошибка" };
  assert.equal(
    recommendationStatuses(r, "kvga", "desk").internal,
    "На перенаправлении",
  );
  for (const status of [
    "Распределение",
    "Отклонено",
    "Повторное распределение",
    "На рассмотрении управления",
    "На перенаправлении",
  ])
    assert.ok(recommendationStatusOptions("kvga").internal.includes(status));
});
