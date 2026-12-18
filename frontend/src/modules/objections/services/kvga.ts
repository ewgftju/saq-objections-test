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
  redistributionCount?: number;
  autoAccepted?: boolean; // Маркер автоматического назначения в предыдущей версии макета.
  owner?: string;
  executor?: string;
  transfer?: { unit: string; reason: string };
  revision?: number;
  review?: { approvers: string[]; approved: number; signer: string };
  revisionReason?: string;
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
    | "return"
    | "recall"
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
      ...(f.review?.approvers.slice(0, f.review.approved + 1) || []),
      f.review && f.review.approved === f.review.approvers.length
        ? f.review.signer
        : undefined,
    ];
    return [...new Set(actors.filter((id): id is string => !!id))];
  }
  return f.deputies.flatMap((d) =>
    f.declined[d] ? [] : [d, ...(f.assignments[d] || [])],
  );
}
const redistributionNotice =
  "Все назначенные руководители управлений отклонили запрос. Ответственное управление не определено. Просим повторно распределить запрос с учётом причин отклонения.";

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
  if (!f) return deputies.includes(actor);
  if (recipients(f).includes(actor)) return true;
  if (f.owner) return false;
  if (f.declined[actor]) return f.deputies.includes(actor);
  const curator = unitById(actor)?.deputy;
  return !!(
    curator &&
    f.returns[actor] &&
    f.deputies.includes(curator) &&
    !f.declined[curator]
  );
}
export function authorityView(c: ObjectionCase, actor: string) {
  const role = actor.split("-")[0] === dvgaHead ? "dvga" : "kvga";
  const requests = c.requests
    .filter((r) => isRequestForAuthority(r, role) && maySee(r, actor))
    .map((r) =>
      r.kvga && r.kvga.executor !== actor
        ? { ...r, responseDraft: undefined }
        : r,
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
      actor: r.dvga ? dvgaHead : f.review?.signer || unitById(f.owner)!.deputy,
      label: "Подписать ответ",
    };
  if (r.responded || r.responsePrepared)
    return {
      action: "approve-response",
      actor: f.review?.approvers[f.review.approved] || f.owner,
      label: "Согласовать ответ",
    };
  return {
    action:
      r.template === "other" ? "subject-response" : "fill-request-response",
    actor: f.executor,
    label: "Заполнить ответ",
  };
}
export function checkResponse(
  r: CaseRequest,
  actor: string,
  action: Action,
  draft = false,
) {
  if (r.kvga?.transfer && !draft)
    throw Error(
      "Дождитесь решения о перенаправлении. Можно сохранить черновик.",
    );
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
    delete f.review;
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
      } else if (r.kvga) {
        updateDirectory(state, c, r);
        const f = r.kvga;
        // До назначения исполнителя последний получатель снова может принять или отклонить запрос.
        if (
          f.autoAccepted &&
          f.owner &&
          !f.executor &&
          !f.transfer &&
          !r.responsePrepared &&
          !r.responded
        ) {
          const unit = unitById(f.owner);
          if (unit) {
            f.assignments = { [unit.deputy]: [unit.id] };
            delete f.owner;
            delete f.autoAccepted;
            logKvga(
              r,
              "Система",
              state.date,
              "Автоматическое принятие отменено. Руководителю управления доступно принятие или отклонение запроса.",
            );
          }
        }
      }
      const flow = distribution(r)!;
      const task = responseTask(r);
      if (task && !flow.transfer)
        inform(
          state,
          c,
          r,
          [task.actor],
          task.label + ".",
          task.action +
            "-" +
            (flow.revision || 0) +
            "-" +
            (flow.review?.approved || 0),
        );
      if (state.date > addWorkdays(r.sent!, 2)) {
        const active = dvga
          ? [dvgaHead]
          : flow.owner
            ? [
                unitById(flow.owner)!.deputy,
                flow.owner,
                ...(flow.transfer
                  ? [flow.transfer.unit]
                  : task
                    ? [task.actor]
                    : []),
              ]
            : recipients(flow);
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

export function logKvga(
  r: CaseRequest,
  actor: string,
  date: string,
  text: string,
) {
  if (!r.kvga) return;
  r.kvga.events.push({
    date,
    time: new Date().toLocaleTimeString("ru-RU"),
    actor: actor === "Система" ? actor : staffLabel(actor),
    text,
  });
  r.kvga.revision = (r.kvga.revision || 0) + 1;
}

export function routeResponse(r: CaseRequest, form: FormData, date: string) {
  const f = r.kvga;
  if (!f?.owner || !f.executor) return;
  const signer = String(form.get("kvSigner") ?? unitById(f.owner)?.deputy);
  const self = f.owner === f.executor;
  const approvers = form.has("kvSigner")
    ? form.getAll("kvApprover").map(String)
    : self
      ? []
      : [f.owner];
  if (!deputies.includes(signer))
    throw Error("Выберите заместителя председателя КВГА для подписания.");
  if (
    (!self && !approvers.length) ||
    new Set(approvers).size !== approvers.length ||
    approvers.some((id) => !unitById(id) || id === f.executor)
  )
    throw Error(
      "Проверьте список согласующих. Выберите руководителей управлений без повторов.",
    );
  f.review = { approvers, signer, approved: 0 };
  delete f.revisionReason;
  delete r.responseDraft;
  if (!approvers.length) r.responseApproved = date;
  logKvga(
    r,
    f.executor,
    date,
    (approvers.length
      ? "Направлено на согласование — " +
        approvers.map(person).join(", ") +
        ". "
      : "Направлено на подписание. ") +
      "Подписант — " +
      person(signer) +
      ".",
  );
}

const responseFiles = [
  "authority-response-attachment",
  "subject-response-attachment",
];
function clearAnswer(c: ObjectionCase, r: CaseRequest) {
  const f = r.kvga!;
  delete f.review;
  delete f.revisionReason;
  delete r.responseDraft;
  delete r.authorityResponses;
  delete r.authorityResponsesKk;
  delete r.responded;
  delete r.responseApproved;
  delete r.responsePrepared;
  c.documents = c.documents.filter(
    (d) =>
      d.requestId !== r.id ||
      !(
        responseFiles.includes(d.kind) ||
        d.kind === "authority-response-appendix"
      ),
  );
}

function returnDraft(
  c: ObjectionCase,
  r: CaseRequest,
  date: string,
  reason: string,
) {
  const files = c.documents
    .filter(
      (d) =>
        d.requestId === r.id && d.dataUrl && responseFiles.includes(d.kind),
    )
    .map((d) => ({ name: d.filename || d.name, dataUrl: d.dataUrl! }));
  reopenAnswer(c, r, date);
  const values = r.responseDraft?.values || {};
  clearAnswer(c, r);
  r.responseDraft = { values, files, savedAt: date };
  r.kvga!.revisionReason = reason;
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
  const reviewing = !!(r.responded || r.responsePrepared || r.responseApproved);
  if (r.kvga && reviewing && !["return", "recall"].includes(cmd.kind))
    throw Error("Сначала верните ответ на доработку или отзовите его.");
  switch (cmd.kind) {
    case "recall":
    case "return": {
      const recall = cmd.kind === "recall";
      ensure(
        r.kvga &&
          reviewing &&
          !f.transfer &&
          f.executor &&
          (recall ? actor === f.executor : actor === responseTask(r)?.actor),
      );
      const oldTask = responseTask(r);
      text =
        (recall ? "Ответ отозван. " : "Ответ возвращён на доработку. ") +
        requireReason();
      returnDraft(c, r, next.date, text);
      if (recall && oldTask) notify([oldTask.actor], text);
      notify([f.executor], text);
      break;
    }
    case "appoint":
      ensure(
        actor === f.owner &&
          !f.transfer &&
          !f.executor &&
          validExecutor &&
          cmd.to,
      );
      f.executor = cmd.to;
      if (r.dvga) f.revision = 1;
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
      ensure(
        old.length !== cmd.targets.length ||
          cmd.targets.some((id) => !old.includes(id)),
      );
      f.assignments[actor] = [...new Set(cmd.targets)];
      for (const id of cmd.targets) delete f.returns[id];
      notify(
        cmd.targets.filter((id) => !old.includes(id)),
        "Определите, относится ли запрос к компетенции вашего управления.",
      );
      text =
        "Назначено · " + cmd.targets.map((id) => unitById(id)!.name).join(", ");
      break;
    }
    case "reject": {
      ensure(!current && !f.declined[actor] && !f.returns[actor]);
      if (deputy) {
        if (isLastReviewer(f, actor)) throw Error(lastDeputyNotice);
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
        text = head.name + " отклонило запрос. Причина — " + reason;
        if (Object.values(f.assignments).some((ids) => ids.length)) {
          notify([head.deputy], text);
        } else {
          // Новый круг открывается только по последнему отказу руководителя.
          // Отказы управлений остаются доступны для просмотра и отзыва.
          f.redistributionCount = (f.redistributionCount || 0) + 1;
          f.deputies = [...deputies];
          f.assignments = {};
          f.declined = {};
          delete f.direct;
          delete f.sourceUnit;
          const reasons = Object.entries(f.returns)
            .map(
              ([id, reason]) =>
                (unitById(id)?.name || person(id)) + " — " + reason,
            )
            .join("\n• ");
          notify(
            f.deputies,
            "Повторное распределение запроса № " +
              (r.requestNumber || r.id) +
              ". " +
              redistributionNotice +
              "\n• " +
              reasons,
          );
          text +=
            " Запрос возвращён всем заместителям председателя КВГА на повторное распределение.";
        }
      }
      break;
    }
    case "restore":
      ensure(!current);
      if (deputy) {
        ensure(f.declined[actor]);
        delete f.declined[actor];
      } else {
        ensure(
          head &&
            f.returns[actor] &&
            f.deputies.includes(head.deputy) &&
            !f.declined[head.deputy],
        );
        delete f.returns[actor];
        (f.assignments[head.deputy] ||= []).push(actor);
        notify(
          [head.deputy],
          person(actor) + " отозвал(а) отклонение запроса.",
        );
      }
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
      f.returns = {};
      f.direct = cmd.to;
      f.deputies = [cmd.to];
      f.assignments = {};
      delete f.sourceUnit;
      notify([cmd.to], text);
      break;
    case "accept": {
      ensure(head && cmd.confirmed && !cmd.to);
      if (current) {
        ensure(f.transfer?.unit === actor);
        notify(
          [
            current.id,
            current.deputy,
            head.deputy,
            ...(f.executor ? [f.executor] : []),
          ],
          "Передача подтверждена. Ответственное управление — " +
            head.short +
            ".",
        );
        delete f.transfer;
        clearAnswer(c, r);
      } else ensure(f.assignments[head.deputy]?.includes(actor));
      f.owner = actor;
      delete f.autoAccepted;
      delete f.executor;
      f.assignments = {};
      text = "Запрос принят в работу. " + head.name + ".";
      if (!current) notify([head.deputy], text);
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
      if (r.kvga) clearAnswer(c, r);
      else reopenAnswer(c, r, next.date);
      if (r.dvga) f.revision = (f.revision || 0) + 1;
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
      if (f.executor)
        notify(
          [f.executor],
          "Запрошено перенаправление. До принятия решения доступно сохранение черновика.",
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
      notify(
        [
          cancel ? f.transfer.unit : current.id,
          ...(f.executor ? [f.executor] : []),
        ],
        text,
      );
      delete f.transfer;
      break;
    }
    default:
      throw Error("Неизвестное действие");
  }
  if (r.kvga) f.revision = (f.revision || 0) + 1;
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
