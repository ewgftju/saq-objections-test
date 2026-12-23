import { formatDate } from "../../../utils/dateFormat";
import type { CaseRecommendation, ObjectionCase } from "../../../types";
import { DEMO_USER } from "../../../config";
import { auditAuthorityKazakhName } from "../../../utils/auditAuthority";
import { dvgaHead, kvgaPrintPerson, letterPerson } from "./authorityDirectory";

export type RecommendationLetter = {
  kind: "recommendation" | "execution";
  isReturn?: boolean;
  number?: string;
  date?: string;
  recipient: string;
  body: string;
  position: string;
  signer: string;
  executor: string;
  phone?: string;
};
export function recommendationAddressee(c: ObjectionCase, recipient: string) {
  switch (recipient) {
    case "КВГА":
    case "Кабинет КВГА":
    case "kvga":
      return auditAuthorityKazakhName("КВГА");
    case "ДВГА":
    case "Кабинет ДВГА":
    case "dvga": {
      const local = c.requests.find(
        (q) =>
          !q.cancelled &&
          q.responseSigned &&
          q.dvga &&
          q.template !== "other" &&
          q.recipient.startsWith("ДВГА по "),
      )?.recipient;
      const name =
        local || (c.issuer?.startsWith("ДВГА по ") ? c.issuer : undefined);
      return name
        ? auditAuthorityKazakhName(name)
        : "Ішкі мемлекеттік аудит департаменті";
    }
    case "subject":
    case "Кабинет Объекта":
    case "Объект":
      return c.agendaDetails?.auditObjectName || c.org;
    case "higher":
    case "Кабинет вышестоящего органа":
    case "Вышестоящий орган":
      return "Жоғары тұрған орган";
    default:
      return recipient;
  }
}

export function outgoingLetter(
  c: ObjectionCase,
  recipient: string,
  text: string,
  executor?: string,
): RecommendationLetter {
  const author = executor || c.assignee;
  return {
    kind: "recommendation",
    body: text,
    recipient: recommendationAddressee(c, recipient),
    position:
      "Ішкі мемлекеттік аудит бойынша апелляция департаментінің директоры",
    signer: "Ш. Күреңбек тегі",
    executor:
      author && author !== "Исполнитель рабочего органа"
        ? author
        : DEMO_USER.fullName,
  };
}
export function executionLetter(
  text: string,
  executor: string,
  signer: string,
): RecommendationLetter {
  const staff = letterPerson(executor);
  return {
    kind: "execution",
    body: text,
    recipient:
      "Қазақстан Республикасының Қаржы министрлігінің Ішкі мемлекеттік аудит жөніндегі апелляция департаменті",
    position:
      signer === dvgaHead
        ? "Ішкі мемлекеттік аудит департаментінің басшысы"
        : kvgaPrintPerson(signer)?.position.kk || "",
    signer: signer ? letterPerson(signer).fullName : "",
    executor: staff.fullName,
    phone: staff.phone,
  };
}
export function assignOutgoingNumber(
  c: ObjectionCase,
  r: CaseRecommendation,
  date: string,
  sequence: number,
) {
  const draft =
    r.letter ||
    outgoingLetter(c, r.recipientRole || r.recipient, r.text, r.executor);
  r.letter = {
    ...draft,
    number: r.registrationNumber || r.caseReference + "-Р" + sequence,
    date,
  };
}

export function recommendationNumber(r: CaseRecommendation) {
  return (
    r.letter?.number ||
    r.registrationNumber ||
    r.id.replace(/^recommendation-(.+)-(\d+)$/, "$1-Р$2")
  );
}

export function returnLetter(
  c: ObjectionCase,
  r: CaseRecommendation,
  reason: string,
  due: string,
) {
  const body = [
    "Ответ об исполнении рекомендации № " +
      recommendationNumber(r) +
      " возвращается на доработку.",
    reason.trim() || "Причина возврата указана в приложении.",
    due
      ? "Просим направить доработанный ответ в срок до " + formatDate(due) + "."
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    ...outgoingLetter(c, r.recipientRole || r.recipient, body, r.executor),
    isReturn: true,
  };
}

export function registerReturn(
  c: ObjectionCase,
  r: CaseRecommendation,
  date: string,
) {
  if (r.status !== "return_signature")
    throw Error("Письмо не направлено на подписание.");
  const draft = r.activity
    ?.slice()
    .reverse()
    .find((a) => a.type === "returnDraft" || a.type === "return");
  const due = draft?.dueDate || r.revisionDueDate;
  if (!due) throw Error("Не указан новый срок исполнения.");
  const reason =
    draft?.text || r.returnReason || "Причина указана во вложении.";
  const seq =
    1 +
    (r.activity || []).filter(
      (a) =>
        a.type === "return" &&
        (a.letter?.number || a.title.includes("подписан")),
    ).length;
  const number = recommendationNumber(r) + "-В" + seq;
  const letter = {
    ...(draft?.letter || returnLetter(c, r, reason, due)),
    number,
    date,
  };
  r.originalDueDate ??= r.dueDate;
  r.revisionDueDate = r.dueDate = due;
  r.returnSentAt = r.returnedAt = date;
  r.returnReason = reason;
  r.returnRegistrationNumber = number;
  r.status = "returned";
  const id = r.id + "-return-" + seq;
  (r.activity ??= []).push({
    id,
    sourceId: draft?.id,
    date,
    actor: "Директор ДАВГА",
    type: "return",
    title: "Возврат на доработку подписан и направлен",
    letter,
    text: reason,
    dueDate: due,
  });
  c.documents.push({
    kind: "recommendation-return",
    recommendationId: r.id,
    recommendationActivityId: id,
    name: "Возврат на доработку № " + number,
    author: letter.signer,
    text: letter.body,
    date,
    signedDocumentDate: date,
    signedDocumentNumber: number,
  });
  return number;
}
