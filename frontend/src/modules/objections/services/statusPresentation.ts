import { distributionLabel } from "./kvgaHistory";
import { STATUS } from "../../../data/constants";
import type { CaseRequest, CaseStatus, ObjectionCase, Role } from "../../../types";
import { isSubjectRole } from "./saqCabinets";
import { subjectCaseStatus } from "./subjectRegistry";

/** Членам АК показываем только статусы, относящиеся к их работе с делом. */
const COMMISSION_STATUS: Partial<Record<CaseStatus, string>> = {
  documents_review: "Ознакомление с документами",
  commission_voting: "Голосование",
  circulated: "Голосование",
  meeting_certificate_approval: "Голосование",
  meeting_certificate_signed: "Голосование",
  meeting_certificate_approved: "Голосование",
  meeting: "Формирование протокола",
  protocol: "Подписание протокола",
};

export function statusLabelForRole(status: CaseStatus, role: Role) {
  if (role === "commission") return COMMISSION_STATUS[status];
  // Статус обращения относится к рабочему органу. Адресат запроса получает
  // статус своей работы из конкретного запроса, а не из статуса обращения.
  if (role === "dvga" || role === "kvga") return undefined;
  return STATUS[status];
}

export function isRequestForAuthority(request: CaseRequest, role: Role) {
  if (
    (role !== "dvga" && role !== "kvga") ||
    (request.template === "other" && request.saqRecipient !== role) ||
    request.cancelled ||
    !request.sent
  )
    return false;
  const recipient = request.recipient.toUpperCase();
  return role === "kvga"
    ? recipient.includes("КВГА")
    : recipient.includes("ДВГА") && !recipient.includes("КВГА");
}

/** Кабинеты ДВГА и КВГА в демонстрации соответствуют типу органа аудита. */
export function isAuditAuthorityForCase(c: ObjectionCase, role: Role) {
  const issuer = (c.issuer || "").trim();
  if (role === "dvga") return /^(?:ДВГА|Департамент внутреннего государственного аудита)/iu.test(issuer);
  if (role === "kvga") return /^(?:КВГА|Комитет внутреннего государственного аудита)/iu.test(issuer);
  return false;
}

export function authorityRequestStatusLabel(request: CaseRequest) {
  if (request.dvga && !request.dvga.executor && !request.responseSigned) return "Назначение исполнителя";
  if (request.kvga && !request.responseSigned) {
    if(request.kvga.transfer) return "На перенаправлении";
    if(request.kvga.owner && !request.kvga.executor) return "Назначение исполнителя";
    if(request.kvga.revisionReason) return "На доработке";
    if (!request.kvga.owner) {
      if (Object.values(request.kvga.assignments).some(ids => ids.length)) return "На рассмотрении управления";
      return distributionLabel((request.kvga.redistributionCount || 0) + 1);
    }
  }
  if (request.template === "other") return request.responded ? "Ответ направлен" : request.responseApproved ? "Подписание ответа" : request.responsePrepared ? "Согласование ответа" : "Подготовка ответа на запрос";
  if (request.responseSigned) return "Ответ направлен";
  if (request.responseApproved) return "Подписание ответа";
  if (request.responded) return "Согласование ответа";
  return "Подготовка ответа на запрос";
}

/** Сначала показываем следующую задачу адресата, затем последний ответ. */
export function authorityStatusRequest(c: ObjectionCase, role: Role) {
  const requests = c.requests.filter((request) =>
    isRequestForAuthority(request, role),
  );
  return (
    requests.find((request) => !request.responded) ||
    requests.find((request) => request.template !== "other" && !request.responseApproved) ||
    requests.find((request) => request.template !== "other" && !request.responseSigned) ||
    requests.at(-1)
  );
}

export function hasBeenConsideredAtMeeting(c: ObjectionCase): boolean {
  return c.history.some(
    (event) => event.title === "Заседание по данному делу проведено",
  );
}

export function caseStatusLabelForRole(c: ObjectionCase, role: Role) {
  if (isSubjectRole(role)) return subjectCaseStatus(c);
  if (role === "dvga" || role === "kvga") {
    const request = authorityStatusRequest(c, role);
    return request ? authorityRequestStatusLabel(request) : undefined;
  }
  if (role === "commission" && hasBeenConsideredAtMeeting(c)) {
    return "Рассмотрено на заседании";
  }
  return statusLabelForRole(c.status, role);
}
