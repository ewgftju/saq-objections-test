import { ROLES } from "../../data/constants";
import type { CaseRecommendation, Role } from "../../types";

export const RECOMMENDATION_STATUS_LABELS: Record<
  CaseRecommendation["status"],
  string
> = {
  draft: "Черновик",
  approval: "На согласовании",
  signature: "На подписании",
  recommendation_revision: "На доработке у рабочего органа",
  sent: "Направлена",
  answered: "Ответ получен",
  acceptance_approval: "Принятие на согласовании",
  acceptance_director_approval: "Принятие на согласовании",
  acceptance_signature: "Принятие на подписании",
  return_approval: "Возврат на согласовании",
  return_signature: "Возврат на подписании",
  return_revision: "На доработке у рабочего органа",
  executed: "Исполнена",
  returned: "Возвращена на доработку",
};

export function recommendationStatusTone(status: CaseRecommendation["status"]) {
  if (status === "executed") return "green";
  if (["returned", "return_approval", "return_signature", "recommendation_revision", "return_revision"].includes(status))
    return "amber";
  return "blue";
}

export function recommendationRecipientRole(
  recommendation: CaseRecommendation,
): Role | undefined {
  if (recommendation.recipientRole) return recommendation.recipientRole;
  const roles: Record<string, Role> = {
    ДВГА: "dvga",
    "Кабинет ДВГА": "dvga",
    КВГА: "kvga",
    "Кабинет КВГА": "kvga",
    Объект: "subject",
    "Кабинет Объекта": "subject",
    "Вышестоящий орган": "higher",
    "Кабинет вышестоящего органа": "higher",
  };
  return roles[recommendation.recipient];
}

export function recommendationStatusLabel(
  recommendation: CaseRecommendation,
  role: Role,
) {
  if (
    recommendation.status === "returned" &&
    ["work", "demo-superuser", "deputy", "director"].includes(role)
  ) return "На доработке";
  if (["work", "demo-superuser"].includes(role)) {
    if (recommendation.status === "return_approval") return "На согласовании";
    if (recommendation.status === "return_signature") return "На подписании";
  }
  if (recommendation.status === "acceptance_signature" && ["work", "demo-superuser", "director", "deputy"].includes(role)) return "Принятие на согласовании";
  if (role === recommendationRecipientRole(recommendation)) {
    if (/^(acceptance|return)_/.test(recommendation.status))
      return "Ответ направлен";
    if (recommendation.status === "sent") return "На исполнении";
    if (recommendation.status === "answered") return "Ответ направлен";
  }
  if (recommendation.channel === "external" && recommendation.status === "sent")
    return "Направлена через другую систему";
  return RECOMMENDATION_STATUS_LABELS[recommendation.status];
}

export function visibleForRole(recommendation: CaseRecommendation, role: Role) {
  if (role === "demo-superuser" || role === "work") return true;
  if (recommendation.channel === "external") return role === "director" || (role === "deputy" && ["acceptance_approval", "acceptance_director_approval", "acceptance_signature", "executed"].includes(recommendation.status));
  if (role === "deputy") return true;
  if (role === "director") return recommendation.status !== "approval";
  return (
    !["draft", "approval", "signature", "recommendation_revision"].includes(recommendation.status) &&
    (recommendationRecipientRole(recommendation) === role ||
      recommendation.recipient === ROLES[role])
  );
}

export const EXECUTION_RESULT_OPTIONS = [
  "Признано соответствующим замечаниям/не соответствующим стандартам государственного аудита по итогу контроля качества второго уровня.",
  "Осуществляется перепроверка.",
  "Дисциплинарная ответственность и иные меры реагирования.",
  "Техническая учеба.",
  "Изменения в НПА.",
  "Другое",
] as const;
