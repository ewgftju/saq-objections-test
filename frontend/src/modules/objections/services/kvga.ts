import type {
  Action,
  CaseRequest,
  DemoState,
  ObjectionCase,
} from "../../../types";
import { addWorkdays } from "./deadlines";
import { isRequestForAuthority } from "./statusPresentation";

import {
  deputies,
  dvgaHead,
  unitById,
  staffOf,
  staffLabel,
  person,
} from "./authorityDirectory";

export type Distribution = {
  directoryVersion?: number;
  direct?: string;
  sourceUnit?: string;
  deputies: string[];
  assignments: Record<string, string[]>;
  declined: Record<string, string>;
  returns: Record<string, string>;
  owner?: string;
  executor?: string;
  transfer?: { unit: string; reason: string };
  revision?: number;
  events: { date: string; time: string; actor: string; text: string }[];
};
export type Command = {
  kind:
    | "appoint"
    | "assign"
    | "reject"
    | "restore"
    | "redirect"
    | "accept"
    | "change"
    | "transfer"
    | "declineTransfer"
    | "cancel";
  targets?: string[];
  to?: string;
  reason?: string;
  confirmed?: boolean;
};

export const distribution = (r: CaseRequest) => r.dvga || r.kvga;
export function recipients(f: Distribution): string[] {
  if (f.owner) {
    const actors = [
      unitById(f.owner)?.deputy,
      f.owner,
      f.executor,
      f.transfer?.unit,
    ];
    return [...new Set(actors.filter((id): id is string => !!id))];
  }
  return f.deputies.flatMap((d) =>
    f.declined[d] ? [] : [d, ...(f.assignments[d] || [])],
  );
}
export const lastDeputyNotice =
  "Отклонение запроса недоступно, поскольку остальные заместители председателя КВГА отказались от его рассмотрения.";

// Считаем зампредов и руководителей отдельно, по всем назначениям одного запроса.
export function isLastReviewer(f: Distribution, actor: string) {
  if (f.owner) return false;
  const active = f.deputies.filter((id) => !f.declined[id]);
  if (f.deputies.includes(actor))
    return active.length === 1 && active[0] === actor;
  const heads = new Set(active.flatMap((id) => f.assignments[id] || []));
  return heads.size === 1 && heads.has(actor);
}
export function maySee(r: CaseRequest, actor: string) {
  const f = distribution(r);
  if (!f && isRequestForAuthority(r, "dvga")) return actor === dvgaHead;
  return (
    !f || recipients(f).includes(actor) || (!f.owner && !!f.declined[actor])
  );
}
export function authorityView(c: ObjectionCase, actor: string) {
  const role = actor.split("-")[0] === dvgaHead ? "dvga" : "kvga";
  const requests = c.requests.filter(
    (r) => isRequestForAuthority(r, role) && maySee(r, actor),
  );
  return {
    ...c,
    requests,
    documents: c.documents.filter(
      (d) => !d.requestId || requests.some((r) => r.id === d.requestId),
    ),
  };
}
export function responseTask(
  r: CaseRequest,
): { action: Action; actor: string; label: string } | undefined {
  const f = distribution(r);
  if (!f?.owner || !f.executor || r.cancelled || r.responseSigned) return;
  if (r.responseApproved)
    return {
      action: "sign-response",
      actor: r.dvga ? dvgaHead : unitById(f.owner)!.deputy,
      label: "Подписать ответ",
    };
  if (r.responded || r.responsePrepared)
    return {
      action: "approve-response",
      actor: f.owner,
      label: "Согласовать ответ",
    };
  return {
    action:
      r.template === "other" ? "subject-response" : "fill-request-response",
    actor: f.executor,
    label: "Заполнить ответ",
  };
}
export function checkResponse(r: CaseRequest, actor: string, action: Action) {
  const task = responseTask(r);
  if (
    distribution(r) &&
    (!task ||
      task.actor !== actor ||
      task.action !== action ||
      (r.kvga?.transfer && action === "sign-response"))
  )
    throw Error("Проверьте исполнителя и этап обработки запроса.");
}
function inform(
  state: DemoState,
  c: ObjectionCase,
  r: CaseRequest,
  actors: string[],
  text: string,
  key?: string,
) {
  for (const actor of new Set(actors)) {
    const id = key
      ? JSON.stringify([c.id, r.id, key, actor])
      : "kvga-" + state.notifications.length + "-" + actor;
    if (key && state.notifications.some((n) => n.id === id)) continue;
    state.notifications.push({
      id,
      caseId: c.id,
      recipientRole: r.dvga ? "dvga" : "kvga",
      kvgaActor: actor,
      recipient: staffLabel(actor),
      date: state.date,
      read: false,
      text: c.id + " · " + text,
    });
  }
}
// В старом макете АФО и аудит соответствия были у одного зампреда.
// Задания без действующего управления возвращаются на распределение.
function updateDirectory(state: DemoState, c: ObjectionCase, r: CaseRequest) {
  const f = r.kvga!;
  if (f.directoryVersion) return;
  f.directoryVersion = 1;
  if (f.transfer && !unitById(f.transfer.unit)) delete f.transfer;
  if (f.owner && unitById(f.owner)) return;
  if (f.owner) {
    reopenAnswer(c, r, state.date);
    delete r.responsePrepared;
    delete r.responseApproved;
    delete f.owner;
    delete f.executor;
    delete f.transfer;
    f.events.push({
      date: state.date,
      time: "",
      actor: "Система",
      text: "После обновления структуры КВГА требуется повторное распределение.",
    });
  }
  if (f.sourceUnit) f.direct = unitById(f.sourceUnit)?.deputy;
  if (!f.direct || !deputies.includes(f.direct)) {
    delete f.direct;
    delete f.sourceUnit;
  }
  f.deputies = f.direct ? [f.direct] : [...deputies];
  const previous = Object.values(f.assignments).flat();
  f.assignments = {};
  for (const id of previous) {
    const d = unitById(id)?.deputy;
    if (d && f.deputies.includes(d) && !f.declined[d])
      (f.assignments[d] ||= []).push(id);
  }
  if (!f.deputies.some((d) => !f.declined[d])) f.declined = {};
}

export function syncAuthorityRequests(state: DemoState) {
  for (const c of state.cases)
    for (const r of c.requests) {
      const dvga = isRequestForAuthority(r, "dvga");
      if (
        (!dvga && !isRequestForAuthority(r, "kvga")) ||
        r.responseSigned ||
        (r.template === "other" && r.responded)
      )
        continue;
      if (!distribution(r)) {
        const flow: Distribution = {
          directoryVersion: 1,
          deputies: [],
          assignments: {},
          declined: {},
          returns: {},
          events: [],
        };
        if (dvga) {
          r.dvga = flow;
          flow.owner = dvgaHead;
          // Ранее заполненные ответы остаются у руководителя на согласовании.
          if (r.responded || r.responsePrepared) flow.executor = dvgaHead;
          else
            inform(
              state,
              c,
              r,
              [dvgaHead],
              "Поступил запрос. Назначьте исполнителя.",
            );
        } else {
          const sourceId =
            c.document.sourceReportId || c.subjectAppeal?.draft.sourceCaseId;
          const source = state.cases.find((item) => item.id === sourceId);
          const unit = unitById(
            c.document.kvgaUnitId || source?.document.kvgaUnitId,
          );
          r.kvga = flow;
          if (unit) {
            flow.direct = unit.deputy;
            flow.sourceUnit = unit.id;
          }
          flow.deputies = unit ? [unit.deputy] : [...deputies];
          inform(
            state,
            c,
            r,
            flow.deputies,
            unit
              ? "Поступил запрос по направлению «" + unit.short + "»."
              : "Поступил запрос для распределения.",
          );
        }
      } else if (r.kvga) updateDirectory(state, c, r);
      const flow = distribution(r)!;
      const task = responseTask(r);
      if (task)
        inform(
          state,
          c,
          r,
          [task.actor],
          task.label + ".",
          task.action + "-" + (flow.revision || 0),
        );
      if (state.date > addWorkdays(r.sent!, 2)) {
        const active = dvga
          ? [dvgaHead]
          : recipients(flow).filter((id) => deputies.includes(id));
        inform(
          state,
          c,
          r,
          active,
          "Срок предоставления ответа истёк. Ответ не направлен.",
          "overdue",
        );
      }
    }
}
// Смена ответственного до подписи возвращает уже заполненное приложение на проверку.
function reopenAnswer(c: ObjectionCase, r: CaseRequest, date: string) {
  if (!r.responded || r.template === "other") return;
  const values: Record<string, string> = {};
  for (const [suffix, points] of [
    ["", r.authorityResponses],
    ["Kk", r.authorityResponsesKk],
  ] as const) {
    for (const [id, point] of Object.entries(points || {})) {
      values["authorityFinding" + suffix + "_" + id] = point.finding;
      values["authorityResponse" + suffix + "_" + id] = point.response;
    }
  }
  r.responseDraft = { values, savedAt: date };
  delete r.responseApproved;
  delete r.responded;
  c.documents = c.documents.filter(
    (d) => d.requestId !== r.id || d.kind !== "authority-response-appendix",
  );
  if (c.status === "response_approval" || c.status === "response_signed")
    c.status = "request_approved";
}

export function distribute(
  state: DemoState,
  caseId: string,
  requestId: string,
  actor: string,
  cmd: Command,
) {
  const next = structuredClone(state);
  const c = next.cases.find((item) => item.id === caseId);
  const r = c?.requests.find((item) => item.id === requestId);
  const f = r && distribution(r);
  if (
    !c ||
    !r ||
    !f ||
    !isRequestForAuthority(r, r.dvga ? "dvga" : "kvga") ||
    (r.dvga && cmd.kind !== "appoint" && cmd.kind !== "change") ||
    r.responseSigned ||
    !maySee(r, actor)
  )
    throw Error("Задание уже недоступно. Проверьте распределение запроса.");
  const deputy = f.deputies.includes(actor);
  const head = unitById(actor);
  const reason = cmd.reason?.trim();
  const dest = unitById(cmd.to);
  const current = unitById(f.owner);
  const requireReason = () => {
    if (!reason) throw Error("Укажите причину.");
    return reason;
  };
  function ensure(value: unknown): asserts value {
    if (!value)
      throw Error(
        "Действие недоступно. Проверьте назначение и выбранного сотрудника.",
      );
  }
  const notify = (ids: string[], msg: string) => inform(next, c, r, ids, msg);
  const validExecutor =
    cmd.to === actor || staffOf(actor).some((s) => s.id === cmd.to);
  let text: string;
  switch (cmd.kind) {
    case "appoint":
      ensure(
        r.dvga && actor === dvgaHead && !f.executor && validExecutor && cmd.to,
      );
      f.executor = cmd.to;
      f.revision = 1;
      text = "Назначен исполнитель — " + person(cmd.to) + ".";
      break;
    case "assign": {
      ensure(
        !current &&
          deputy &&
          !f.declined[actor] &&
          cmd.targets?.length &&
          cmd.targets.every((id) => unitById(id)?.deputy === actor),
      );
      const old = f.assignments[actor] || [];
      f.assignments[actor] = [...new Set(cmd.targets)];
      for (const id of cmd.targets) delete f.returns[id];
      notify(
        cmd.targets.filter((id) => !old.includes(id)),
        "Определите, относится ли запрос к компетенции вашего управления.",
      );
      text =
        "Запрос направлен в управления: " +
        cmd.targets.map((id) => unitById(id)!.name).join(", ");
      break;
    }
    case "reject": {
      ensure(!current && !f.declined[actor]);
      if (isLastReviewer(f, actor))
        throw Error(
          deputy
            ? lastDeputyNotice
            : "Запрос остался только у вашего управления. Отклонить его нельзя.",
        );
      if (deputy) {
        ensure(!f.direct);
        f.declined[actor] = requireReason();
        delete f.assignments[actor];
        text = "Запрос отклонён. " + reason;
      } else {
        ensure(head && f.assignments[head.deputy]?.includes(actor));
        f.assignments[head.deputy] = f.assignments[head.deputy].filter(
          (id) => id !== actor,
        );
        f.returns[actor] = requireReason();
        text = "Возврат из управления «" + head.short + "». " + reason;
        notify([head.deputy], text);
      }
      break;
    }
    case "restore":
      ensure(!current && deputy && f.declined[actor]);
      delete f.declined[actor];
      text = "Отклонение отозвано";
      break;
    case "redirect":
      ensure(
        !current &&
          f.direct === actor &&
          cmd.to &&
          deputies.includes(cmd.to) &&
          cmd.to !== actor,
      );
      text = "Запрос перенаправлен. " + person(cmd.to) + ". " + requireReason();
      f.direct = cmd.to;
      f.deputies = [cmd.to];
      f.assignments = {};
      delete f.sourceUnit;
      notify([cmd.to], text);
      break;
    case "accept": {
      ensure(head && cmd.confirmed && validExecutor && cmd.to);
      if (current) {
        ensure(f.transfer?.unit === actor);
        notify(
          [current.id, current.deputy, head.deputy, f.executor!],
          "Передача подтверждена. Ответственное управление — " +
            head.short +
            ".",
        );
        delete f.transfer;
        delete r.responseApproved;
        reopenAnswer(c, r, next.date);
      } else ensure(f.assignments[head.deputy]?.includes(actor));
      f.owner = actor;
      f.revision = (f.revision || 0) + 1;
      f.executor = cmd.to;
      f.assignments = {};
      text =
        "Подтверждена компетенция управления «" +
        head.short +
        "». Исполнитель — " +
        person(cmd.to) +
        ".";
      notify([head.deputy], text);
      break;
    }
    case "change":
      ensure(
        (r.dvga ? actor === dvgaHead : current && actor === current.id) &&
          !f.transfer &&
          (r.dvga || !r.responsePrepared) &&
          f.executor &&
          validExecutor &&
          cmd.to &&
          cmd.to !== f.executor,
      );
      text =
        "Исполнитель изменён. " +
        person(f.executor) +
        " → " +
        person(cmd.to) +
        ". " +
        requireReason();
      notify([f.executor], text);
      if (r.dvga && r.responsePrepared) {
        delete r.responsePrepared;
        delete r.responseApproved;
      }
      reopenAnswer(c, r, next.date);
      f.revision = (f.revision || 0) + 1;
      f.executor = cmd.to;
      break;
    case "transfer":
      ensure(
        current &&
          actor === current.id &&
          !f.transfer &&
          dest &&
          dest.id !== actor,
      );
      f.transfer = { unit: dest.id, reason: requireReason() };
      text = "Предложена передача в управление «" + dest.short + "». " + reason;
      notify(
        [dest.id],
        "Запрос на передачу из управления «" + current.short + "». " + reason,
      );
      break;
    case "declineTransfer":
    case "cancel": {
      ensure(current && f.transfer);
      const cancel = cmd.kind === "cancel";
      ensure(cancel ? actor === current.id : actor === f.transfer.unit);
      text = cancel
        ? "Перенаправление отменено"
        : "Перенаправление отклонено. " + requireReason();
      notify([cancel ? f.transfer.unit : current.id], text);
      delete f.transfer;
      break;
    }
    default:
      throw Error("Неизвестное действие");
  }
  const time = new Date().toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  f.events.push({ date: next.date, time, actor: staffLabel(actor), text });
  c.history.push({
    date: next.date,
    actor: staffLabel(actor),
    title: r.dvga ? "Распределение запроса ДВГА" : "Распределение запроса КВГА",
    text: time + " · " + (r.requestNumber || r.id) + " · " + text,
  });
  return next;
}
