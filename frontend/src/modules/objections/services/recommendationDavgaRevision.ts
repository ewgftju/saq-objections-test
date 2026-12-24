import type {
  CaseDocument,
  CaseRecommendation,
  DemoState,
  Role,
} from "../../../types";
import { ROLES } from "../../../data/constants";
import { outgoingLetter, returnLetter } from "./recommendationLetters";

type RevisionData = {
  text: string;
  dueDate: string;
  recipientRole?: Role;
  keep: number[];
  files: { name: string; dataUrl: string }[];
};

export function recipientCanSeeRecommendationDocument(
  d: CaseDocument,
  r: CaseRecommendation,
) {
  const events = r.activity || [];
  if (d.kind === "recommendation-attachment") {
    if (
      ["draft", "approval", "signature", "recommendation_revision"].includes(
        r.status,
      )
    )
      return false;
    const source = [...events]
      .reverse()
      .find((e) => e.type === "recommendationDraft" || e.type === "created");
    return (
      !d.recommendationActivityId || d.recommendationActivityId === source?.id
    );
  }
  if (d.kind === "recommendation-return-attachment") {
    const signed = events.filter(
      (e) =>
        e.type === "return" &&
        (!!e.letter?.number || e.title.includes("подписан")),
    );
    return d.recommendationActivityId
      ? signed.some(
          (e) =>
            e.sourceId === d.recommendationActivityId ||
            e.id === d.recommendationActivityId,
        )
      : signed.length > 0;
  }
  if (d.kind === "recommendation-response-attachment") {
    const responses = events.filter((e) => e.type === "response");
    return d.recommendationActivityId
      ? responses.some((e) => e.id === d.recommendationActivityId)
      : responses.length > 0;
  }
  return true;
}

export function revisionDraft(r: CaseRecommendation) {
  const recommendation = ["draft", "recommendation_revision"].includes(
    r.status,
  );
  return [...(r.activity || [])]
    .reverse()
    .find((e) =>
      recommendation
        ? e.type === "recommendationDraft" || e.type === "created"
        : e.type === "returnDraft",
    );
}

export function recallDavgaRecommendation(
  state: DemoState,
  id: string,
  role: Role,
) {
  const s = structuredClone(state);
  const r = s.recommendations.find((item) => item.id === id);
  if (!r || (role !== "work" && role !== "demo-superuser"))
    throw Error("Отозвать рекомендацию может только рабочий орган");
  if (
    r.channel === "external" ||
    r.sentAt ||
    !["approval", "signature"].includes(r.status)
  )
    throw Error("Рекомендацию можно отозвать только до подписания");
  const c = s.cases.find((item) => item.id === r.caseId);
  if (!c) throw Error("Обращение не найдено");
  const recipientRole = r.status === "approval" ? "deputy" : "director";
  const original = r.activity?.find((event) => event.type === "created");
  if (original && !original.letter)
    original.letter =
      r.letter ||
      outgoingLetter(c, r.recipientRole || r.recipient, r.text, r.executor);
  r.status = "draft";
  const eventId = `${r.id}-activity-${(r.activity?.length || 0) + 1}`;
  const title = "Рекомендация отозвана рабочим органом";
  (r.activity ??= []).push({
    id: eventId,
    date: s.date,
    actor: ROLES[role],
    type: "davgaRevision",
    title,
    text: "Проект отозван и сохранён как черновик.",
  });
  c.history.push({
    date: s.date,
    actor: ROLES[role],
    title,
    text: "Проект отозван и сохранён как черновик.",
  });
  for (const notice of s.notifications) {
    if (
      notice.recommendationId === r.id &&
      notice.recipientRole === recipientRole &&
      !notice.read &&
      notice.kind === "recommendation" &&
      /согласован|подписа/i.test(notice.text)
    )
      notice.read = true;
  }
  s.notifications.push({
    id: `${eventId}-recall`,
    recommendationId: r.id,
    caseId: r.caseId,
    recipient: ROLES[recipientRole],
    recipientRole,
    date: s.date,
    read: false,
    kind: "recommendation",
    text: `Рабочий орган отозвал проект рекомендации по обращению № ${r.caseReference}.`,
  });
  return s;
}

export function returnDavgaDraft(
  state: DemoState,
  id: string,
  role: Role,
  reason: string,
) {
  const s = structuredClone(state);
  const r = s.recommendations.find((item) => item.id === id);
  if (!r) throw Error("Рекомендация не найдена");
  const deputy =
    role === "deputy" && ["approval", "return_approval"].includes(r.status);
  const director =
    role === "director" && ["signature", "return_signature"].includes(r.status);
  const demo =
    role === "demo-superuser" &&
    ["approval", "signature", "return_approval", "return_signature"].includes(
      r.status,
    );
  if (!deputy && !director && !demo)
    throw Error("Возврат на доработку недоступен на этом этапе");
  if (!reason.trim()) throw Error("Укажите причину возврата");
  const recommendation = ["approval", "signature"].includes(r.status);
  const caseItem = s.cases.find((item) => item.id === r.caseId);
  if (!caseItem) throw Error("Обращение не найдено");
  if (recommendation) {
    const original = r.activity?.find((e) => e.type === "created");
    if (original && !original.letter)
      original.letter =
        r.letter ||
        outgoingLetter(
          caseItem,
          r.recipientRole || r.recipient,
          r.text,
          r.executor,
        );
  }
  r.status = recommendation ? "recommendation_revision" : "return_revision";
  const title = recommendation
    ? "Проект рекомендации возвращён на доработку"
    : "Проект возврата возвращён на доработку";
  const event = {
    id: `${r.id}-activity-${(r.activity?.length || 0) + 1}`,
    date: s.date,
    actor: ROLES[role],
    type: "davgaRevision" as const,
    title,
    text: reason.trim(),
  };
  (r.activity ??= []).push(event);
  caseItem.history.push({
    date: s.date,
    actor: ROLES[role],
    title,
    text: reason.trim(),
  });
  s.notifications.push({
    id: `${event.id}-work`,
    recommendationId: r.id,
    caseId: r.caseId,
    recipient: ROLES.work,
    recipientRole: "work",
    date: s.date,
    read: false,
    kind: "recommendation",
    text: `${title} по обращению № ${r.caseReference}. Причина: ${reason.trim()}`,
  });
  return s;
}

export function resubmitDavgaDraft(
  state: DemoState,
  id: string,
  role: Role,
  data: RevisionData,
) {
  const s = structuredClone(state);
  const r = s.recommendations.find((item) => item.id === id);
  if (
    !r ||
    !["draft", "recommendation_revision", "return_revision"].includes(r.status)
  )
    throw Error("Проект больше не находится на доработке");
  if (role !== "work" && role !== "demo-superuser")
    throw Error("Доработать проект может только рабочий орган");
  const wasDraft = r.status === "draft";
  const recommendation = wasDraft || r.status === "recommendation_revision";
  const c = s.cases.find((item) => item.id === r.caseId);
  if (!c) throw Error("Обращение не найдено");
  const previous = revisionDraft(r);
  if (!previous) throw Error("Проект документа не найден");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate) || data.dueDate < s.date)
    throw Error("Укажите срок исполнения не ранее текущей даты");
  const kind = recommendation
    ? "recommendation-attachment"
    : "recommendation-return-attachment";
  const oldFiles = c.documents.filter(
    (d) =>
      d.recommendationId === r.id &&
      d.kind === kind &&
      d.dataUrl &&
      d.recommendationActivityId === previous.id,
  );
  if (
    new Set(data.keep).size !== data.keep.length ||
    data.keep.some((i) => !Number.isInteger(i) || !oldFiles[i])
  )
    throw Error("Приложения изменились. Откройте форму повторно");
  if (recommendation && !data.text.trim())
    throw Error("Заполните текст рекомендации");
  if (
    !recommendation &&
    !data.text.trim() &&
    !data.keep.length &&
    !data.files.length
  )
    throw Error("Укажите причину возврата или приложите файл");
  if (
    recommendation &&
    (!data.recipientRole ||
      !["dvga", "kvga", "subject", "higher"].includes(data.recipientRole))
  )
    throw Error("Выберите получателя рекомендации");
  const eventId = `${r.id}-activity-${(r.activity?.length || 0) + 1}`;
  if (recommendation) {
    r.recipientRole = data.recipientRole;
    r.recipient = ROLES[data.recipientRole!];
    r.text = data.text.trim();
    r.dueDate = data.dueDate;
    r.letter = outgoingLetter(c, data.recipientRole!, r.text, r.executor);
    r.status = "approval";
  } else r.status = "return_approval";
  const title = recommendation
    ? wasDraft
      ? "Черновик рекомендации направлен на согласование"
      : "Проект рекомендации повторно направлен на согласование"
    : "Проект возврата повторно направлен на согласование";
  (r.activity ??= []).push({
    id: eventId,
    date: s.date,
    actor: ROLES[role],
    type: recommendation ? "recommendationDraft" : "returnDraft",
    title,
    text: recommendation
      ? r.text
      : data.text.trim() || "Причина возврата указана в приложении.",
    dueDate: data.dueDate,
    letter: recommendation
      ? r.letter
      : returnLetter(c, r, data.text, data.dueDate),
  });
  for (const i of data.keep)
    c.documents.push({ ...oldFiles[i], recommendationActivityId: eventId });
  for (const file of data.files)
    c.documents.push({
      name: file.name,
      filename: file.name,
      kind,
      text: recommendation
        ? "Вложение к рекомендации"
        : "Вложение к возврату рекомендации",
      author: ROLES[role],
      date: s.date,
      dataUrl: file.dataUrl,
      recommendationId: r.id,
      recommendationActivityId: eventId,
    });
  c.history.push({
    date: s.date,
    actor: ROLES[role],
    title,
    text: "Документ повторно направлен заместителю директора ДАВГА.",
  });
  s.notifications.push({
    id: `${eventId}-deputy`,
    recommendationId: r.id,
    caseId: r.caseId,
    recipient: ROLES.deputy,
    recipientRole: "deputy",
    date: s.date,
    read: false,
    kind: "recommendation",
    text: `${title} по обращению № ${r.caseReference}.`,
  });
  return s;
}
