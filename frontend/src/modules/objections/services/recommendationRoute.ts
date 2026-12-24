import { executionLetter, recommendationNumber } from "./recommendationLetters";
import type {
  CaseRecommendation as Rec,
  DemoState,
  ObjectionCase,
} from "../../../types";
import { ROLES } from "../../../data/constants";
import { formatDate } from "../../../utils/dateFormat";
import { recommendationRecipientRole } from "../recommendationPresentation";
import {
  deputies,
  dvgaHead,
  historyPerson,
  person,
  staffLabel,
  staffOf,
  unitById,
} from "./authorityDirectory";
import {
  recipients,
  isLastReviewer,
  roundNumber,
  type Distribution,
} from "./kvga";
import { distributionLabel } from "./kvgaHistory";

export type Execution = {
  text: string;
  result: string;
  files: { name: string; dataUrl: string }[];
  signer: string;
  approvers: string[];
};
export type RecommendationFlow = Distribution & {
  draft?: Execution;
  signedBy?: string;
  lastReturn?: number;
  revisionSource?: "davga" | "manager" | "reviewer" | "recall";
  reviewedBy?: string[];
  returnAssignment?: { owner: string; executor?: string; draft?: Execution };
  events: (Distribution["events"][number] & {
    afterActivityId?: string;
    action?: RouteAction["kind"] | "document" | "redistribution";
  })[];
};
export type RouteAction =
  | { kind: "assign"; targets: string[] }
  | { kind: "redistributeReturn"; targets: string[] }
  | { kind: "accept" | "cancel" | "approve" | "sign" | "restore" }
  | { kind: "reject" | "recall" | "return" | "declineTransfer"; reason: string }
  | { kind: "appoint" | "change" | "transfer"; to: string; reason?: string }
  | { kind: "save" | "submit"; draft: Execution };

export function routedRole(r: Rec) {
  const role = recommendationRecipientRole(r);
  if (r.channel !== "external" && (role === "kvga" || role === "dvga"))
    return role;
}

export const lastDeputyNotice =
  "Отклонение рекомендации недоступно, поскольку остальные заместители председателя КВГА отказались от её рассмотрения.";
export function assignedHead(f: RecommendationFlow, id: string) {
  const deputy = unitById(id)?.deputy;
  return (
    !!deputy &&
    !f.owner &&
    !f.declined[deputy] &&
    !!f.assignments[deputy]?.includes(id)
  );
}
export function responsible(r: Rec) {
  const f = r.routing;
  return f?.owner ? unitById(f.owner)?.deputy : f?.direct;
}
export function canSeeRecommendation(r: Rec, actor: string) {
  const f = r.routing;
  if (!f) return false;
  return (
    (!f.owner && f.deputies.includes(actor)) ||
    recipients(f).includes(actor) ||
    f.signedBy === actor ||
    !!f.reviewedBy?.includes(actor)
  );
}
export function activeExecution(r: Rec) {
  return r.status === "sent" || r.status === "returned";
}
export function reviewer(f: RecommendationFlow) {
  const v = f.review;
  return v && (v.approvers[v.approved] || v.signer);
}
function revisionSource(r: Rec) {
  const f = r.routing!;
  if (f.revisionSource) return f.revisionSource;
  // Старые карточки не содержат источник возврата: определяем его по журналу.
  const last = [...f.events].reverse().find((event) =>
    event.action === "return" || event.action === "recall" ||
    event.text.startsWith("ДАВГА вернул исполнение на доработку."),
  );
  if (last?.action === "return") return "manager";
  if (last?.action === "recall") return "recall";
  return r.status === "returned" ? "davga" : "manager";
}
export function stage(r: Rec, actor?: string) {
  const f = r.routing;
  if (!f || !activeExecution(r)) return;
  if (!f.owner && actor && f.deputies.includes(actor)) {
    if (f.declined[actor]) return "Отклонено вами";
    if (!f.assignments[actor])
      return f.redistributionCount
        ? "Повторное распределение"
        : "Распределение";
  }
  if (!f.owner)
    return Object.values(f.assignments).some((heads) => heads.length)
      ? "На рассмотрении управления"
      : f.redistributionCount
        ? "Повторное распределение"
        : "Распределение";
  if (f.transfer) return "На перенаправлении";
  if (!f.executor) return "Назначение исполнителя";
  if (f.review)
    return f.review.approved < f.review.approvers.length
      ? "На согласовании"
      : "На подписании";
  if (!f.revisionReason) return "На исполнении";
  switch (revisionSource(r)) {
    case "davga": return "На доработке по замечаниям ДАВГА";
    case "reviewer": return "На доработке по замечаниям согласующего";
    case "recall": return "На исполнении";
    default: return "На доработке по замечаниям руководителя";
  }
}
function jobs(r: Rec): { actor: string; label: string; reason?: string }[] {
  const f = r.routing;
  if (!f || !activeExecution(r)) return [];
  if (!f.owner) {
    const pending: { actor: string; label: string; reason?: string }[] = [];
    for (const deputy of f.deputies) {
      if (f.declined[deputy]) continue;
      const heads = f.assignments[deputy];
      // После отказа своего управления ждём решения остальных назначенных управлений.
      if (heads) {
        for (const actor of heads)
          pending.push({ actor, label: "Рассмотреть рекомендацию" });
      } else {
        pending.push({
          actor: deputy,
          label: f.redistributionCount
            ? "Повторно распределить рекомендацию"
            : "Распределить рекомендацию",
          reason: f.redistributionCount
            ? "Рекомендация не принята в работу. Причины указаны в хронологии исполнения."
            : undefined,
        });
      }
    }
    return pending;
  }
  if (f.transfer)
    return [
      {
        actor: f.transfer.unit,
        label: "Рассмотреть перенаправление",
        reason: f.transfer.reason,
      },
    ];
  if (f.owner && !f.executor)
    return [{ actor: f.owner, label: "Назначить исполнителя" }];
  if (f.review)
    return [
      {
        actor: reviewer(f)!,
        label:
          f.review.approved < f.review.approvers.length
            ? "Согласовать ответ"
            : "Подписать ответ",
      },
    ];
  return f.executor
    ? [
        {
          actor: f.executor,
          label: f.revisionReason ? "Доработать ответ" : "Подготовить ответ",
          reason: f.revisionReason,
        },
      ]
    : [];
}
export const recommendationDue = (r: Rec) =>
  r.revisionDueDate || r.dueDate || "";
export function recommendationAssignments(items: Rec[], actor: string) {
  return items.flatMap((r) =>
    jobs(r)
      .filter((j) => j.actor === actor)
      .map((j) => ({
        caseId: r.caseId,
        appeal: r.caseReference,
        requestId: r.id,
        recommendationId: r.id,
        number: recommendationNumber(r),
        requestType: "Рекомендация",
        due: recommendationDue(r),
        label: j.label,
        reason: j.reason,
      })),
  );
}
function record(
  s: DemoState,
  r: Rec,
  id: string,
  text: string,
  rejectionReason?: string,
  action: RouteAction["kind"] | "document" | "redistribution" = "document",
) {
  const f = r.routing!;
  f.events.push({
    action,
    afterActivityId: r.activity?.at(-1)?.id,
    date: s.date,
    time: new Date().toLocaleTimeString("ru-RU"),
    actor: historyPerson(id),
    round: roundNumber(f),
    text,
    rejectionReason,
  });
  f.revision = (f.revision || 0) + 1;
}
function notice(
  s: DemoState,
  r: Rec,
  ids: (string | undefined)[],
  message: string,
  type: "info" | "task" | "overdue" = "info",
) {
  const due = recommendationDue(r);
  for (const actor of new Set(ids)) {
    if (!actor) continue;
    const id =
      type === "overdue"
        ? JSON.stringify([
            "rec-overdue",
            r.id,
            r.responseVersion || 0,
            due,
            actor,
          ])
        : "rec-" + r.id + "-" + s.notifications.length;
    if (type === "overdue" && s.notifications.some((n) => n.id === id))
      continue;
    s.notifications.push({
      id,
      caseId: r.caseId,
      recommendationId: r.id,
      recipientRole: routedRole(r),
      recipient: staffLabel(actor),
      kvgaActor: actor,
      authorityInfo: type !== "task",
      date: s.date,
      read: false,
      kind: "recommendation",
      text:
        "Обращение № " +
        r.caseReference +
        " · Рекомендация № " +
        recommendationNumber(r) +
        (due ? " · Исполнить до " + formatDate(due) : "") +
        ". " +
        message,
    });
  }
}
function syncJobs(s: DemoState, r: Rec) {
  const f = r.routing!;
  const tasks = jobs(r);
  f.notifiedTasks = tasks.map((j) => {
    const key = JSON.stringify([
      j.actor,
      j.label,
      roundNumber(f),
      r.responseVersion || 0,
    ]);
    if (!f.notifiedTasks?.includes(key))
      notice(s, r, [j.actor], j.label + ". " + (j.reason || ""), "task");
    return key;
  });
  const due = recommendationDue(r);
  if (!due || s.date <= due || !activeExecution(r)) return;
  // При согласовании и передаче контроль сохраняют исполнитель и его руководители.
  const supervising = f.owner
    ? [responsible(r), f.owner, f.executor]
    : f.deputies.filter((id) => !f.declined[id] && f.assignments[id]?.length);
  notice(
    s,
    r,
    [...supervising, ...tasks.map((t) => t.actor)],
    "Срок исполнения рекомендации истёк. Ответ об исполнении не направлен в ДАВГА.",
    "overdue",
  );
}

export function syncRecommendations(s: DemoState) {
  for (const r of s.recommendations || []) {
    const role = routedRole(r);
    if (!role || (!activeExecution(r) && !r.answeredAt)) continue;
    const c = s.cases.find((item) => item.id === r.caseId);
    if (!c) continue;
    if (!r.routing) {
      const dvga = role === "dvga";
      r.originalDueDate ??= r.dueDate;
      r.routing = {
        deputies: dvga ? [] : [...deputies],
        owner: dvga ? dvgaHead : undefined,
        assignments: {},
        declined: {},
        returns: {},
        events: [],
      };
      if (activeExecution(r))
        record(
          s,
          r,
          "Система",
          dvga
            ? "Рекомендация поступила на исполнение. Получатель — " +
                staffLabel(dvgaHead) +
                "."
            : "Рекомендация направлена всем заместителям председателя КВГА.",
        );
    }
    const f = r.routing;
    if (r.status === "returned" && f.lastReturn !== (r.responseVersion || 0)) {
      f.lastReturn = r.responseVersion || 0;
      f.revisionSource = "davga";
      f.revisionReason =
        r.returnReason || "Причина возврата указана во вложении.";
      const event = r.activity?.filter((a) => a.type === "response").at(-1);
      if (f.executor)
        f.draft = {
          result: r.executionResult || "",
          text: r.answer,
          approvers: [],
          signer: responsible(r) || dvgaHead,
          files: c.documents
            .filter(
              (d) =>
                d.recommendationId === r.id &&
                d.kind === "recommendation-response-attachment" &&
                d.recommendationActivityId === event?.id &&
                d.dataUrl,
            )
            .map((d) => ({ name: d.filename || d.name, dataUrl: d.dataUrl! })),
        };
      record(
        s,
        r,
        "Система",
        "ДАВГА вернул исполнение на доработку. " + f.revisionReason,
      );
    }
    syncJobs(s, r);
  }
}

function check(
  ok: unknown,
  msg = "Действие недоступно. Проверьте назначение и этап исполнения.",
): asserts ok {
  if (!ok) throw Error(msg);
}

export function notifyDavgaRecommendationResponse(s: DemoState, r: Rec, external = false) {
  const roles = external ? (["director"] as const) : (["work", "director"] as const);
  for (const role of roles) {
    s.notifications.push({
      id: `${r.id}-response-${r.responseVersion || 0}-${role}`,
      caseId: r.caseId,
      recommendationId: r.id,
      recipient: ROLES[role],
      recipientRole: role,
      kind: "recommendation-response",
      date: s.date,
      read: false,
      text: `${external ? "Зафиксирован" : "Поступил"} ответ на рекомендацию по обращению № ${r.caseReference}.`,
    });
  }
}

function deliver(s: DemoState, r: Rec, c: ObjectionCase, actor: string) {
  const f = r.routing!,
    draft = f.draft!;
  const name = historyPerson(actor);
  r.status = "answered";
  r.answer = draft.text;
  r.executionResult = draft.result;
  r.answeredAt = s.date;
  r.responseVersion = (r.responseVersion || 0) + 1;
  const activityId = r.id + "-response-" + r.responseVersion;
  const letter = {
    ...executionLetter(draft.text, f.executor!, actor),
    date: s.date,
    number:
      recommendationNumber(r) +
      "-О" +
      (r.responseVersion > 1 ? "-" + r.responseVersion : ""),
  };
  c.documents.push({
    kind: "recommendation-response",
    name: "Ответ об исполнении № " + letter.number,
    text: draft.text,
    date: s.date,
    author: name,
    recommendationId: r.id,
    recommendationActivityId: activityId,
  });
  (r.activity ??= []).push({
    id: activityId,
    date: s.date,
    type: "response",
    letter,
    actor:
      "Исполнитель — " + historyPerson(f.executor!) + ". Подписант — " + name,
    title:
      r.responseVersion === 1
        ? "Исполнение рекомендации направлено"
        : "Повторное исполнение № " + r.responseVersion,
    text: draft.text,
    executionResult: draft.result,
  });
  for (const file of draft.files)
    c.documents.push({
      name: file.name,
      filename: file.name,
      kind: "recommendation-response-attachment",
      text: "Вложение к ответу на рекомендацию",
      author: name,
      date: s.date,
      dataUrl: file.dataUrl,
      recommendationId: r.id,
      recommendationActivityId: activityId,
    });
  c.history.push({
    date: s.date,
    actor: name,
    title: "Направлен ответ на рекомендацию",
    text: draft.result,
  });
  notifyDavgaRecommendationResponse(s, r);
  f.signedBy = actor;
  record(
    s,
    r,
    actor,
    "Ответ подписан и направлен в ДАВГА. Редакция № " + r.responseVersion + ".",
  );
  notice(
    s,
    r,
    [f.executor, f.owner, responsible(r)].filter((id) => id !== actor),
    "Ответ подписан и направлен в ДАВГА.",
  );
  delete f.review;
  delete f.draft;
}

export function executeRecommendation(
  state: DemoState,
  id: string,
  actor: string,
  cmd: RouteAction,
) {
  const s = structuredClone(state);
  const r = s.recommendations.find((x) => x.id === id);
  check(
    r &&
      routedRole(r) &&
      activeExecution(r) &&
      r.routing &&
      canSeeRecommendation(r, actor),
  );
  const f = r.routing,
    dvga = routedRole(r) === "dvga",
    c = s.cases.find((item) => item.id === r.caseId);
  check(c);
  const reason = "reason" in cmd ? cmd.reason?.trim() || "" : "";
  if (
    [
      "recall",
      "return",
      "reject",
      "change",
      "transfer",
      "declineTransfer",
    ].includes(cmd.kind)
  )
    check(reason, "Укажите причину.");
  const owner = f.owner,
    executor = f.executor,
    curator = responsible(r);
  const deputy = f.deputies.includes(actor);
  const heads = f.assignments[actor] || [];
  const redistribute = () => {
    f.redistributionCount = (f.redistributionCount || 0) + 1;
    f.deputies = [...deputies];
    f.assignments = {};
    f.declined = {};
    f.returns = {};
    delete f.direct;
    record(
      s,
      r,
      "Система",
      "Рекомендация не принята в работу и возвращена всем заместителям председателя КВГА на повторное распределение.",
      undefined,
      "redistribution",
    );
  };
  const rememberReview = () => {
    if (!f.review) return;
    const processed = f.review.approvers.slice(0, f.review.approved);
    f.reviewedBy = [...new Set([...(f.reviewedBy || []), ...processed, actor])];
  };
  const log = (text: string, why?: string) =>
    record(s, r, actor, text, why, cmd.kind);
  const info = (ids: (string | undefined)[], msg: string) =>
    notice(
      s,
      r,
      ids.filter((i) => i !== actor),
      msg,
    );
  if (f.review)
    check(
      ["approve", "sign", "recall", "return"].includes(cmd.kind),
      "Ответ уже направлен. Сначала требуется отзыв или возврат на доработку.",
    );
  if (f.transfer)
    check(
      ["accept", "declineTransfer", "cancel", "save"].includes(cmd.kind),
      "Дождитесь решения принимающего управления.",
    );
  switch (cmd.kind) {
    case "redistributeReturn": {
      check(
        !dvga &&
          r.status === "returned" &&
          !!owner &&
          actor === curator &&
          !f.transfer &&
          !f.review,
      );
      check(
        cmd.targets.length &&
          cmd.targets.every((id) => unitById(id)?.deputy === actor),
      );
      f.returnAssignment = { owner, executor, draft: f.draft };
      info(
        [owner, executor],
        "Рекомендация направлена заместителем председателя на распределение. Поручение снято.",
      );
      delete f.owner;
      delete f.executor;
      delete f.draft;
      f.deputies = [actor];
      f.direct = actor;
      f.declined = {};
      f.returns = {};
      f.assignments = { [actor]: [...new Set(cmd.targets)] };
      f.redistributionCount = (f.redistributionCount || 0) + 1;
      log(
        "Возвращённая рекомендация направлена в " +
          cmd.targets.map((id) => unitById(id)!.name).join(", ") +
          ".",
      );
      break;
    }
    case "assign": {
      check(
        !owner &&
          deputy &&
          !f.declined[actor] &&
          cmd.targets.length &&
          cmd.targets.every((t) => unitById(t)?.deputy === actor),
      );
      const selected = [...new Set(cmd.targets)];
      check(
        selected.length !== heads.length ||
          selected.some((id) => !heads.includes(id)),
        "Распределение не изменилось.",
      );
      for (const id of selected) delete f.returns[id];
      info(
        heads.filter((a) => !selected.includes(a)),
        "Распределение изменено. Поручение снято.",
      );
      f.assignments[actor] = selected;
      log(
        "Рекомендация направлена в " +
          selected.map((id) => unitById(id)!.name).join(", ") +
          ".",
      );
      break;
    }
    case "reject": {
      check(!owner && !dvga && !f.declined[actor]);
      if (deputy) {
        check(!isLastReviewer(f, actor), lastDeputyNotice);
        f.declined[actor] = reason;
        delete f.assignments[actor];
        info(
          heads,
          "Поручение снято. Заместитель председателя отклонил рекомендацию.",
        );
        log("Заместитель председателя отклонил рекомендацию", reason);
        // Последнее открытое поручение могло быть снято самим заместителем.
        if (!jobs(r).length) redistribute();
      } else {
        check(assignedHead(f, actor));
        const parent = unitById(actor)!.deputy;
        f.assignments[parent] = f.assignments[parent].filter(
          (id) => id !== actor,
        );
        f.returns[actor] = reason;
        log("Руководитель управления отклонил рекомендацию", reason);
        if (!Object.values(f.assignments).some((ids) => ids.length))
          redistribute();
        else
          info(
            [parent],
            "Руководитель управления отклонил рекомендацию. Причина указана в хронологии исполнения.",
          );
      }
      break;
    }
    case "restore":
      check(!owner && deputy && f.declined[actor]);
      delete f.declined[actor];
      log("Отклонение рекомендации отозвано.");
      break;
    case "accept": {
      const unit = unitById(actor);
      check(
        unit &&
          (f.transfer ? f.transfer.unit === actor : assignedHead(f, actor)),
      );
      const transferred = !!f.transfer;
      info(
        transferred ? [owner, curator, unit.deputy, executor] : recipients(f),
        (transferred
          ? "Передача подтверждена. "
          : "Рекомендация принята в работу. ") +
          "Ответственное управление — " +
          unit.short +
          ".",
      );
      f.owner = actor;
      f.assignments = {};
      delete f.transfer;
      delete f.draft;
      delete f.executor;
      if (f.returnAssignment?.owner === actor) {
        f.draft = f.returnAssignment.draft;
        f.executor = f.returnAssignment.executor;
      }
      delete f.returnAssignment;
      delete f.signedBy;
      log(
        (transferred
          ? "Подтверждена передача из управления «" +
            unitById(owner)?.short +
            "». "
          : "") +
          "Рекомендация принята в работу. " +
          unit.name +
          ".",
      );
      break;
    }
    case "appoint":
    case "change": {
      check(
        actor === owner &&
          !!executor === (cmd.kind === "change") &&
          cmd.to !== executor &&
          (cmd.to === owner || staffOf(actor).some((x) => x.id === cmd.to)),
      );
      if (executor) {
        info([executor], "Исполнитель изменён. Поручение снято.");
        delete f.draft;
      }
      f.executor = cmd.to;
      log(
        executor
          ? "Исполнитель изменён. " +
              person(executor) +
              " → " +
              person(cmd.to) +
              ". Причина — " +
              reason
          : "Назначен исполнитель — " + person(cmd.to) + ".",
      );
      break;
    }
    case "transfer": {
      check(!dvga && owner === actor && unitById(cmd.to) && cmd.to !== owner);
      f.transfer = { unit: cmd.to, reason };
      log(
        "Предложена передача в управление «" +
          unitById(cmd.to)?.short +
          "». " +
          reason,
      );
      info(
        [executor],
        "До решения принимающего управления направление ответа заблокировано. Черновик можно сохранить.",
      );
      break;
    }
    case "cancel":
    case "declineTransfer": {
      check(
        f.transfer &&
          (cmd.kind === "cancel" ? actor === owner : actor === f.transfer.unit),
      );
      const msg =
        cmd.kind === "cancel"
          ? "Перенаправление отменено."
          : "Перенаправление отклонено. " + reason;
      info(
        [
          owner,
          executor,
          curator,
          f.transfer.unit,
          unitById(f.transfer.unit)?.deputy,
        ],
        msg,
      );
      log(msg);
      delete f.transfer;
      break;
    }
    case "save":
    case "submit": {
      check(actor === executor && owner);
      const d = structuredClone(cmd.draft);
      f.draft = d;
      if (cmd.kind === "save") {
        log("Сохранён черновик ответа. Приложений — " + d.files.length + ".");
        break;
      }
      check(
        d.text.trim() && d.result.trim(),
        "Укажите результат исполнения и заполните ответ.",
      );
      check(
        dvga ? d.signer === dvgaHead : deputies.includes(d.signer),
        "Выберите подписанта.",
      );
      check(
        new Set(d.approvers).size === d.approvers.length &&
          d.approvers.every(
            (a) =>
              a !== actor &&
              (dvga
                ? staffOf(dvgaHead).some((x) => x.id === a)
                : !!unitById(a)),
          ),
        "Проверьте список согласующих.",
      );
      f.review = { approvers: d.approvers, signer: d.signer, approved: 0 };
      delete f.revisionReason;
      delete f.revisionSource;
      log(
        (d.approvers.length
          ? "Направлено на согласование — " +
            d.approvers.map(person).join(", ") +
            ". "
          : "Направлено на подписание. ") +
          "Подписант — " +
          person(d.signer) +
          ".",
      );
      break;
    }
    case "recall":
    case "return": {
      const old = reviewer(f);
      check(
        f.review &&
          (cmd.kind === "recall" ? actor === executor : actor === old),
      );
      if (cmd.kind === "return") rememberReview();
      f.revisionSource = cmd.kind === "recall"
        ? "recall"
        : actor === f.owner || actor === f.review!.signer || !!unitById(actor)
          ? "manager"
          : "reviewer";
      f.revisionReason = reason;
      const msg =
        (cmd.kind === "recall"
          ? "Ответ отозван. "
          : "Ответ возвращён на доработку. ") +
        "Причина — " +
        reason;
      if (cmd.kind === "recall") info([old], "Поручение закрыто. " + msg);
      delete f.review;
      log(msg);
      break;
    }
    case "approve": {
      check(f.review && f.review.approvers[f.review.approved] === actor);
      f.review.approved++;
      rememberReview();
      log(
        "Ответ согласован. Следующий получатель — " +
          staffLabel(reviewer(f)!) +
          ".",
      );
      break;
    }
    case "sign": {
      check(
        f.draft &&
          f.review &&
          f.review.approved === f.review.approvers.length &&
          actor === f.review.signer,
      );
      rememberReview();
      deliver(s, r, c, actor);
      break;
    }
  }
  syncJobs(s, r);
  return s;
}
