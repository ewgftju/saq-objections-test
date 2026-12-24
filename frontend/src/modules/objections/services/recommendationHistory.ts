import type {
  CaseRecommendation as Rec,
  CaseDocument,
  RecommendationActivity as Event,
  Role,
} from "../../../types";
import { distributionLabel } from "./kvgaHistory";
import { letterPerson, person } from "./authorityDirectory";
import { activeExecution, reviewer, routedRole } from "./recommendationRoute";
import type { RecommendationLetter } from "./recommendationLetters";

export const isDavga = (role: Role) =>
  ["deputy", "director", "work", "demo-superuser"].includes(role);

export function executorName(r: Rec) {
  const id = r.routing?.executor;
  return id
    ? letterPerson(id).fullName
    : r.routing && activeExecution(r)
      ? undefined
      : r.activity?.filter((e) => e.type === "response").at(-1)?.letter
          ?.executor;
}

export function currentAction(r: Rec, role: Role, actor?: string) {
  const f = r.routing,
    davga = isDavga(role);
  if (r.status === "executed") return "Исполнение рекомендации принято.";
  if (!activeExecution(r)) {
    if (!davga) return "ДАВГА рассматривает ответ об исполнении.";
    switch (r.status) {
      case "draft":
        return "Рабочий орган может отредактировать черновик рекомендации и направить его на согласование.";
      case "approval":
        return "Заместитель директора ДАВГА должен согласовать рекомендацию.";
      case "signature":
        return "Директор ДАВГА должен подписать рекомендацию.";
      case "recommendation_revision":
        return "Рабочий орган должен доработать проект рекомендации и повторно направить его на согласование.";
      case "return_revision":
        return "Рабочий орган должен доработать проект возврата и повторно направить его на согласование.";
      case "acceptance_approval":
        return "Заместитель директора ДАВГА должен согласовать принятие исполнения.";
      case "acceptance_director_approval":
        return "Директор ДАВГА должен согласовать принятие исполнения.";
      case "acceptance_signature":
        return "Директор ДАВГА должен согласовать принятие исполнения.";
      case "return_approval":
        return "Заместитель директора ДАВГА должен согласовать письмо о возврате на доработку.";
      case "return_signature":
        return "Директор ДАВГА должен подписать письмо о возврате на доработку.";
      case "answered":
        return "Исполнитель ДАВГА должен принять исполнение или вернуть ответ на доработку.";
    }
  }
  const prepare =
    r.status === "returned"
      ? "доработать и направить ответ"
      : "подготовить и направить ответ";
  if (!f) {
    if (routedRole(r) === "kvga" && davga)
      return "Рекомендация ожидает распределения в КВГА.";
    return r.recipient + " — " + prepare + ".";
  }
  if (davga) {
    const agency = routedRole(r) === "dvga" ? "ДВГА" : "КВГА";
    return f.executor
      ? executorName(r) + " — " + prepare + " в ДАВГА."
      : agency + " должен назначить исполнителя.";
  }
  if (!f.owner) {
    if (actor && f.deputies.includes(actor)) {
      if (f.declined[actor])
        return "Вы отклонили рекомендацию. До принятия в работу отклонение можно отозвать.";
      const assigned = f.assignments[actor];
      if (assigned?.length)
        return (
          assigned.map(person).join(", ") +
          " — принять рекомендацию в работу или отклонить её."
        );
      if (assigned)
        return "Выбранные вами управления отклонили рекомендацию. Другие управления продолжают рассмотрение.";
      return f.redistributionCount
        ? "Повторно распределите рекомендацию между курируемыми управлениями. Причины отклонения указаны в хронологии."
        : "Направьте рекомендацию одному или нескольким руководителям курируемых управлений.";
    }
    return "Примите рекомендацию в работу или отклоните её с указанием причины.";
  }
  if (f.transfer)
    return (
      person(f.transfer.unit) +
      " — подтвердить или отклонить передачу рекомендации."
    );
  if (!f.executor) return person(f.owner) + " — назначить исполнителя.";
  if (f.review)
    return (
      person(reviewer(f)) +
      " — " +
      (f.review.approved < f.review.approvers.length
        ? "согласовать ответ."
        : "подписать и направить ответ в ДАВГА.")
    );
  return (
    executorName(r) +
    " — " +
    (f.revisionReason ? "доработать ответ" : "подготовить ответ") +
    " и направить на согласование или подписание."
  );
}

type Row = Event & {
  time?: string;
  files?: CaseDocument[];
  internal?: boolean;
};
export function recommendationHistory(
  r: Rec,
  role: Role,
  events: Event[],
  documents: CaseDocument[],
  outgoing?: RecommendationLetter,
) {
  const davga = isDavga(role);
  const rows: Row[] = [];
  const linked = documents.filter(
    (d) => d.recommendationId === r.id && d.dataUrl,
  );
  const files = (kind: string, id?: string) =>
    linked.filter(
      (d) =>
        d.kind === "recommendation-" + kind &&
        (!d.recommendationActivityId || d.recommendationActivityId === id),
    );
  const created = events.find((a) => a.type === "created");
  const sent = events.find((a) => a.type === "signed");
  const pending = ["draft", "approval", "signature", "recommendation_revision"].includes(r.status);
  const external = r.channel === "external";
  const route = davga ? [] : r.routing?.events || [];
  const internal = (index: number) => {
    const e = route[index];
    // Системные записи о доставке уже представлены документами обеих сторон.
    if (
      e.action === "document" ||
      (!e.action &&
        /^(Рекомендация поступила на исполнение|Ответ подписан и направлен в ДАВГА|ДАВГА вернул исполнение)/.test(
          e.text,
        ))
    )
      return;
    rows.push({
      id: r.id + "-route-" + index,
      type: "created",
      internal: true,
      actor: e.actor,
      date: e.date,
      time: e.time,
      title:
        e.action &&
        ["assign", "accept", "reject", "redistribution"].includes(e.action)
          ? distributionLabel(e.round || 1)
          : e.action === "save"
            ? "Подготовка ответа"
            : e.action === "approve"
              ? "Согласование ответа"
              : e.action === "submit"
                ? "Направление ответа"
                : e.action === "return"
                  ? "Возврат исполнителю"
                  : e.action === "recall"
                    ? "Отзыв ответа"
                    : e.action === "change" || e.action === "appoint"
                      ? "Назначение исполнителя"
                      : e.action === "transfer" ||
                          e.action === "declineTransfer" ||
                          e.action === "cancel"
                        ? "Перенаправление рекомендации"
                        : routedRole(r) === "dvga"
                          ? "Исполнение в ДВГА"
                          : "Исполнение в КВГА",
      text:
        e.text + (e.rejectionReason ? ". Причина — " + e.rejectionReason : ""),
    });
  };
  // В старых карточках нет связи между записями журналов. Границы редакций определяются по факту подписания.
  let cursor = 0;
  const legacy = () => {
    while (cursor < route.length && !route[cursor].afterActivityId) {
      const next = route[cursor++];
      internal(cursor - 1);
      if (next.text.startsWith("Ответ подписан и направлен в ДАВГА")) break;
    }
  };
  let draft: Event | undefined;
  for (const event of events) {
    const row: Row = { ...event };
    if (event.type === "response") legacy();
    if (event.type === "created" && !sent && !pending && !external) {
      row.type = "signed";
      row.date = r.sentAt || event.date;
      row.title = "Рекомендация направлена";
      row.actor = "ДАВГА";
    }
    switch (row.type) {
      case "created":
        if (!davga) break;
        if (pending || external) {
          row.text = event.letter?.body || r.text;
          row.letter = event.letter || outgoing;
          row.files = files("attachment", event.id);
        }
        rows.push(row);
        break;
      case "recommendationDraft":
        if (davga) {
          row.files = files("attachment", event.id);
          rows.push(row);
        }
        break;
      case "davgaRevision":
        if (davga) {
          row.internal = true;
          rows.push(row);
        }
        break;
      case "signed":
        row.text = r.text;
        if (!davga) {
          row.title = "Получена рекомендация ДАВГА";
          row.actor = "ДАВГА";
        }
        row.letter = outgoing;
        row.files = files("attachment", events.filter(e => e.type === "recommendationDraft").at(-1)?.id || created?.id);
        row.dueDate = created?.dueDate || r.originalDueDate || r.dueDate;
        rows.push(row);
        break;
      case "response":
        row.files = files("response-attachment", event.id);
        if (davga && !external) row.title = "Получен ответ об исполнении";
        rows.push(row);
        break;
      case "returnDraft":
      case "return": {
        const signed =
          external ||
          !!event.letter?.number ||
          event.title.includes("подписан") ||
          (!r.activity?.length && !!r.returnedAt);
        if (!signed) {
          draft = event;
          if (davga) {
            row.title = "Проект возврата направлен на согласование";
            if (
              ["return_approval", "return_signature", "return_revision"].includes(r.status) &&
              event ===
                events
                  .filter(
                    (e) => e.type === "return" || e.type === "returnDraft",
                  )
                  .at(-1)
            ) {
              row.files = files("return-attachment", event.id);
            } else {
              delete row.letter;
              delete row.dueDate;
              row.text = "Письмо передано заместителю директора ДАВГА.";
            }
            rows.push(row);
          }
        } else {
          row.files = files(
            "return-attachment",
            event.sourceId || draft?.id || event.id,
          );
          if (!davga) {
            row.title = "Ответ возвращён на доработку";
            row.actor = "ДАВГА";
          }
          rows.push(row);
          draft = undefined;
        }
        break;
      }
      case "executed":
        rows.push(row);
        break;
      default:
        if (davga) rows.push(row);
    }
    while (cursor < route.length && route[cursor].afterActivityId === event.id)
      internal(cursor++);
  }
  while (cursor < route.length) internal(cursor++);
  return rows.reverse();
}
