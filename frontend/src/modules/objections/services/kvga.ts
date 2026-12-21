import { formatDate } from "../../../utils/dateFormat";
import { requestNumber } from "./requestNumbering";
import { distributionLabel } from "./kvgaHistory";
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
  type KvgaPrintPerson,
  dvgaHead,
  unitById,
  staffOf,
  staffLabel,
  historyPerson,
  letterPerson,
  person,
} from "./authorityDirectory";

export type DistributionEvent = {
  date: string;
  time: string;
  actor: string;
  text: string;
  round?: number;
  rejectionReason?: string;
};
export type Distribution = {
  directoryVersion?: number;
  notifiedTasks?: string[];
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
  signedStaff?: { executor?: KvgaPrintPerson; signer?: KvgaPrintPerson };
  events: DistributionEvent[];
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
export const roundNumber = (flow: Distribution) =>
  (flow.redistributionCount || 0) + 1;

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
  return !f.owner && f.deputies.includes(actor) && !!f.declined[actor];
}
export function authorityView(c: ObjectionCase, actor: string) {
  const role = actor.split("-")[0] === dvgaHead ? "dvga" : "kvga";
  const requests = c.requests
    .filter((r) => isRequestForAuthority(r, role) && maySee(r, actor))
    .map((r) =>
      distribution(r) && distribution(r)?.executor !== actor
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
      actor:
        f.review?.signer || (r.dvga ? dvgaHead : unitById(f.owner)!.deputy),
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
    label: f.revisionReason ? "Доработать ответ" : "Заполнить ответ",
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
  task = false,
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
      kvgaRequestId: r.id,
      recipient: staffLabel(actor),
      date: state.date,
      read: false,
      authorityInfo: !task,
      text:
        "Обращение № " +
        (c.appealNumber || c.id) +
        " · Запрос № " +
        (requestNumber(c, r) || r.id) +
        " · Исполнить до " +
        formatDate(addWorkdays(r.sent!, 2)) +
        ". " +
        text,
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

// Поручения определяются текущим назначением. Прочтение уведомления не изменяет их.
export function requestTasks(r: CaseRequest) {
  const f = distribution(r);
  const tasks: {
    actor: string;
    label: string;
    key: string;
    message: string;
  }[] = [];
  if (
    !f ||
    r.cancelled ||
    !r.sent ||
    r.responseSigned ||
    (r.template === "other" && r.responded)
  )
    return tasks;
  function add(actor: string, label: string, message = label + ".") {
    tasks.push({
      actor,
      label,
      key: JSON.stringify([actor, label, f?.redistributionCount || 0]),
      message,
    });
  }
  if (!f.owner) {
    for (const deputy of f.deputies) {
      if (f.declined[deputy]) continue;
      const heads = f.assignments[deputy];
      // Пустой список после отказа управления не создаёт нового поручения заместителю.
      if (!heads) {
        const repeat = f.redistributionCount;
        const name = f.sourceUnit && unitById(f.sourceUnit)?.short;
        add(
          deputy,
          repeat ? "Повторно распределить запрос" : "Распределить запрос",
          repeat
            ? distributionLabel(repeat + 1) +
                ". Все назначенные руководители отклонили запрос. Просим повторно распределить запрос. Причины указаны в разделе «Вся история»."
            : name
              ? "Распределите запрос по направлению «" + name + "»."
              : "Распределите запрос между управлениями.",
        );
      }
      for (const head of heads || [])
        add(
          head,
          "Рассмотреть запрос",
          "Определите, относится ли запрос к компетенции вашего управления.",
        );
    }
  } else if (f.transfer) {
    add(
      f.transfer.unit,
      "Рассмотреть перенаправление",
      "Подтвердите или отклоните передачу из управления «" +
        unitById(f.owner)?.short +
        "». Основание — " +
        f.transfer.reason,
    );
  } else if (!f.executor) add(f.owner, "Назначить исполнителя");
  else {
    const t = responseTask(r);
    if (t)
      add(
        t.actor,
        t.label === "Заполнить ответ" ? "Подготовить ответ" : t.label,
        f.revisionReason
          ? "Доработайте ответ. " + f.revisionReason
          : t.label + ".",
      );
  }
  return tasks;
}

export function assignmentsFor(cases: ObjectionCase[], actor: string) {
  return cases
    .flatMap((c) =>
      c.requests.flatMap((r) =>
        requestTasks(r)
          .filter((t) => t.actor === actor)
          .map((t) => ({
            caseId: c.id,
            appeal: c.appealNumber || c.id,
            requestId: r.id,
            number: requestNumber(c, r) || r.id,
            due: addWorkdays(r.sent!, 2),
            label: t.label,
            requestType:
              r.template === "other"
                ? "Запрос в кабинет SAQ"
                : "Запрос по оспариваемым пунктам",
            reason: distribution(r)?.transfer
              ? undefined
              : distribution(r)?.revisionReason,
          })),
      ),
    )
    .sort((a, b) => a.due.localeCompare(b.due));
}

function syncTasks(
  state: DemoState,
  c: ObjectionCase,
  r: CaseRequest,
  flow: Distribution,
) {
  const tasks = requestTasks(r);
  for (const task of tasks) {
    if (!flow.notifiedTasks?.includes(task.key))
      inform(state, c, r, [task.actor], task.message, undefined, true);
  }
  flow.notifiedTasks = tasks.map((t) => t.key);
  const due = addWorkdays(r.sent!, 2);
  if (state.date <= due) return;
  if (!r.overdueSince) {
    r.overdueSince = state.date;
    logAuthority(
      r,
      "Система",
      state.date,
      "Срок исполнения истёк. Контрольная дата — " + formatDate(due) + ".",
    );
  }
  // Контроль сохраняют куратор и руководитель, включая период передачи или согласования.
  const responsible = flow.owner
    ? [
        unitById(flow.owner)?.deputy,
        flow.owner,
        flow.executor,
        flow.transfer?.unit,
        responseTask(r)?.actor,
      ]
    : tasks.map((t) => t.actor);
  inform(
    state,
    c,
    r,
    responsible.filter((id): id is string => !!id),
    "Срок предоставления ответа истёк. Ответ не направлен.",
    "overdue",
  );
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
          logAuthority(
            r,
            "Система",
            state.date,
            "Запрос поступил. Получатель — " + historyPerson(dvgaHead) + ".",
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
            logAuthority(
              r,
              "Система",
              state.date,
              "Автоматическое принятие отменено. Руководителю управления доступно принятие или отклонение запроса.",
            );
          }
        }
      }
      syncTasks(state, c, r, distribution(r)!);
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

export function logAuthority(
  r: CaseRequest,
  actor: string,
  date: string,
  text: string,
) {
  const f = distribution(r);
  if (!f) return;
  f.events.push({
    round: roundNumber(f),
    date,
    time: new Date().toLocaleTimeString("ru-RU"),
    actor: historyPerson(actor),
    text,
  });
  f.revision = (f.revision || 0) + 1;
}

export function routeResponse(r: CaseRequest, form: FormData, date: string) {
  const f = distribution(r);
  if (!f?.owner || !f.executor) return;
  const letter = r.template === "other";
  const self = f.owner === f.executor;
  if (letter && !form.get("kvSigner")) throw Error("Выберите подписанта");
  const signer = String(
    form.get("kvSigner") ?? (r.dvga ? dvgaHead : unitById(f.owner)?.deputy),
  );
  const approvers = form.has("kvSigner")
    ? form.getAll("kvApprover").map(String)
    : self && !r.dvga
      ? []
      : [f.owner];
  if (r.dvga ? signer !== dvgaHead : !deputies.includes(signer))
    throw Error("Выберите подписанта");
  if (
    (!letter && !self && !approvers.length) ||
    new Set(approvers).size !== approvers.length ||
    approvers.some((id) =>
      r.dvga
        ? letter
          ? !staffOf(dvgaHead).some((s) => s.id === id) || id === f.executor
          : id !== dvgaHead
        : !unitById(id) || id === f.executor,
    )
  )
    throw Error(
      "Проверьте список согласующих. Повторный выбор сотрудника недоступен.",
    );
  if (letter) {
    const text = String(form.get("responseText") || "");
    if (!text.trim()) throw Error("Введите текст ответа");
    r.responseLetter = {
      text,
      executor: letterPerson(f.executor),
      signer: letterPerson(signer),
    };
  }
  f.review = { approvers, signer, approved: 0 };
  delete f.revisionReason;
  delete r.responseDraft;
  if (!approvers.length) r.responseApproved = date;
  logAuthority(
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
  const f = distribution(r)!;
  delete r.responseLetter;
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
        d.kind === "authority-response-appendix" ||
        d.kind === "saq-response-letter"
      ),
  );
}

function returnDraft(
  c: ObjectionCase,
  r: CaseRequest,
  date: string,
  reason?: string,
) {
  const files = c.documents
    .filter(
      (d) =>
        d.requestId === r.id && d.dataUrl && responseFiles.includes(d.kind),
    )
    .map((d) => ({ name: d.filename || d.name, dataUrl: d.dataUrl! }));
  reopenAnswer(c, r, date);
  const values = r.responseLetter
    ? { responseText: r.responseLetter.text }
    : r.responseDraft?.values || {};
  clearAnswer(c, r);
  r.responseDraft = { values, files, savedAt: date };
  distribution(r)!.revisionReason = reason;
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
    (r.dvga && !["appoint", "change", "recall", "return"].includes(cmd.kind)) ||
    r.responseSigned ||
    !maySee(r, actor)
  )
    throw Error("Задание уже недоступно. Проверьте распределение запроса.");
  const round = roundNumber(f);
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
        reviewing &&
          !f.transfer &&
          f.executor &&
          (recall ? actor === f.executor : actor === responseTask(r)?.actor),
      );
      const oldTask = responseTask(r);
      text =
        (recall
          ? "Ответ отозван. Причина — "
          : "Ответ возвращён на доработку. Причина — ") + requireReason();
      returnDraft(c, r, next.date, text);
      if (recall && oldTask)
        notify([oldTask.actor], "Поручение закрыто. " + text);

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
        old.filter((id) => !cmd.targets!.includes(id)),
        "Распределение изменено. Поручение снято.",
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
        notify(
          f.assignments[actor] || [],
          "Поручение снято. Заместитель председателя отклонил запрос.",
        );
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
          notify(
            [head.deputy],
            head.name +
              " отклонило запрос. Причина указана в разделе «Вся история».",
          );
        } else {
          // Повторное распределение начинается после отказа всех назначенных управлений.
          f.redistributionCount = (f.redistributionCount || 0) + 1;
          f.deputies = [...deputies];
          f.assignments = {};
          f.declined = {};
          delete f.direct;
          delete f.sourceUnit;
          text +=
            " Запрос возвращён всем заместителям председателя КВГА на повторное распределение.";
        }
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
      notify(
        Object.values(f.assignments).flat(),
        "Поручение снято. Запрос передан другому заместителю председателя.",
      );
      f.returns = {};
      f.direct = cmd.to;
      f.deputies = [cmd.to];
      f.assignments = {};
      delete f.sourceUnit;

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
      } else {
        ensure(f.assignments[head.deputy]?.includes(actor));
        notify(
          recipients(f).filter((id) => id !== actor && id !== head.deputy),
          "Запрос принят в работу. Ответственное управление — " +
            head.short +
            ". Поручение закрыто.",
        );
      }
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
      notify([f.executor], "Поручение снято. " + text);
      if (r.kvga) clearAnswer(c, r);
      else if (reviewing) {
        const reviewer = responseTask(r)?.actor;
        if (reviewer && reviewer !== f.executor)
          notify([reviewer], "Поручение закрыто. Исполнитель изменён.");
        returnDraft(c, r, next.date);
      }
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
          "Запрошено перенаправление. Направление ответа временно заблокировано. Черновик можно сохранить.",
        );
      f.transfer = { unit: dest.id, reason: requireReason() };
      text = "Предложена передача в управление «" + dest.short + "». " + reason;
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
          current.id,
          ...(cancel ? [f.transfer.unit] : []),
          current.deputy,
          unitById(f.transfer.unit)!.deputy,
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
  f.revision = (f.revision || 0) + 1;
  const time = new Date().toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const timestamp = { date: next.date, time };
  f.events.push({
    ...timestamp,
    round,
    actor: historyPerson(actor),
    text: cmd.kind === "reject" ? "Запрос отклонён" : text,
    rejectionReason: cmd.kind === "reject" ? reason : undefined,
  });
  if (roundNumber(f) !== round) {
    f.events.push({
      ...timestamp,
      round: roundNumber(f),
      actor: "Система",
      text: "Запрос возвращён всем заместителям председателя КВГА.",
    });
  }
  c.history.push({
    date: next.date,
    actor: staffLabel(actor),
    title: r.dvga ? "Распределение запроса ДВГА" : "Распределение запроса КВГА",
    text: time + " · " + (r.requestNumber || r.id) + " · " + text,
  });
  syncTasks(next, c, r, f);
  return next;
}
