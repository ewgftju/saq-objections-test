import type { CaseRecommendation, Role } from "../../../types";
import { stage } from "./recommendationRoute";
import { recommendationStatusTone } from "../recommendationPresentation";

const davgaRoles: Role[] = ["work", "deputy", "director", "demo-superuser"];
const preparation = [
  "draft",
  "approval",
  "signature",
  "recommendation_revision",
];
const received = [
  "answered",
  "acceptance_approval",
  "acceptance_director_approval",
  "acceptance_signature",
  "return_approval",
  "return_signature",
  "return_revision",
];

export function recommendationStatuses(
  r: CaseRecommendation,
  role: Role,
  actor?: string,
) {
  const davga = davgaRoles.includes(role);
  if (r.status === "executed")
    return { recommendation: "Исполнена", internal: "Исполнена" };
  if (preparation.includes(r.status)) {
    const internal =
      r.status === "approval"
        ? "На согласовании"
        : r.status === "signature"
          ? "На подписании"
          : "Черновик";
    return { recommendation: "Подготовка", internal };
  }
  if (received.includes(r.status)) {
    if (!davga)
      return { recommendation: "Ответ направлен", internal: "Ответ направлен" };
    const internal =
      r.status === "answered"
        ? "На рассмотрении"
        : r.status === "return_signature"
          ? "На подписании"
          : r.status === "return_revision"
            ? "Черновик"
            : "На согласовании";
    return { recommendation: "Ответ получен", internal };
  }
  if (davga)
    return r.status === "returned"
      ? { recommendation: "На доработке", internal: "Направлена" }
      : { recommendation: "Направлена", internal: "Направлена" };
  const routingStage = stage(r, actor);
  const internal =
    routingStage === "Отклонено вами"
      ? "Отклонено"
      : routingStage?.startsWith("На доработке")
        ? "На исполнении"
        : routingStage || "На исполнении";
  return {
    recommendation: r.status === "returned" ? "На доработке" : "На исполнении",
    internal,
  };
}

export function recommendationStatusOptions(role: Role) {
  const davga = davgaRoles.includes(role);
  const recommendation = davga
    ? ["Подготовка", "Направлена", "Ответ получен", "На доработке", "Исполнена"]
    : ["На исполнении", "Ответ направлен", "На доработке", "Исполнена"];
  const internal = davga
    ? [
        "Черновик",
        "На согласовании",
        "На подписании",
        "Направлена",
        "На рассмотрении",
        "Исполнена",
      ]
    : [
        ...(role === "kvga"
          ? [
              "Распределение",
              "На рассмотрении управления",
              "Отклонено",
              "Повторное распределение",
              "На перенаправлении",
            ]
          : []),
        "Назначение исполнителя",
        "На исполнении",
        "На согласовании",
        "На подписании",
        "Ответ направлен",
        "Исполнена",
      ];
  return { recommendation, internal };
}

export function recommendationInternalTone(
  label: string,
  status: CaseRecommendation["status"],
) {
  if (
    [
      "Направлена",
      "Ответ направлен",
      "Возврат направлен",
      "Исполнена",
    ].includes(label)
  )
    return "green";
  const tone = recommendationStatusTone(status);
  return tone === "green" ? "blue" : tone;
}

export function recommendationStatusTones(
  r: CaseRecommendation,
  role: Role,
  actor?: string,
) {
  const statuses = recommendationStatuses(r, role, actor);
  const tone = recommendationStatusTone(r.status);
  return {
    recommendation:
      statuses.recommendation === "Исполнена"
        ? "green"
        : tone === "green"
          ? "blue"
          : tone,
    internal: recommendationInternalTone(statuses.internal, r.status),
  };
}
