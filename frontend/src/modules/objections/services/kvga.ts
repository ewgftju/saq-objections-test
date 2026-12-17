import type {
  Action,
  CaseRequest,
  DemoState,
  ObjectionCase,
} from "../../../types";
import { addWorkdays } from "./deadlines";
import { isRequestForAuthority } from "./statusPresentation";

export type Distribution = {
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

// Учебный справочник. Связь с подразделением задаётся на исходном документе.
export const deputies = ["d1", "d2", "d3", "d4", "d5"];
export const units = [
  {
    id: "audit",
    deputy: "d1",
    name: "Аудит соответствия",
    head: "Серикова А. К.",
    staff: ["Жумаев М. Б.", "Омарова А. С."],
  },
  {
    id: "finance",
    deputy: "d1",
    name: "Аудит финансовой отчётности",
    head: "Ибраев С. Т.",
    staff: ["Кабдолова К. А.", "Ким В. П."],
  },
  {
    id: "desk",
    deputy: "d2",
    name: "Камеральный контроль",
    head: "Садыков Н. Р.",
    staff: ["Мусина Д. К.", "Жакупов Е. С."],
  },
  {
    id: "procurement",
    deputy: "d2",
    name: "Государственные закупки",
    head: "Иванова Л. В.",
    staff: ["Кенесов Р. Б.", "Смагулова М. Н."],
  },
  {
    id: "quality",
    deputy: "d3",
    name: "Контроль качества",
    head: "Ахметова К. Е.",
    staff: ["Есенов Н. А.", "Тулегенова Л. С."],
  },
  {
    id: "risk",
    deputy: "d4",
    name: "Цифровизация и анализ рисков",
    head: "Муратов Д. К.",
    staff: ["Юсупов М. К.", "Исина Г. А."],
  },
  {
    id: "legal",
    deputy: "d5",
    name: "Юридическое управление",
    head: "Касымова А. Ж.",
    staff: ["Абдрахманов Т. А.", "Каримова А. Н."],
  },
];
export const unitById = (id?: string) => units.find((u) => u.id === id);
export const staffOf = (id: string) =>
  (unitById(id)?.staff || []).map((name, i) => ({ id: id + "-" + i, name }));
export function person(id?: string) {
  if (!id) return "Не назначен";
  if (deputies.includes(id)) return "Зампред № " + id.slice(1);
  return (
    unitById(id)?.head ||
    staffOf(id.split("-")[0]).find((s) => s.id === id)?.name ||
    "—"
  );
}
export function staffLabel(id: string) {
  const unit = unitById(id.split("-")[0]);
  return unit
    ? (unit.id === id ? "Руководитель" : "Исполнитель") +
        " · " +
        person(id) +
        " · " +
        unit.name
    : person(id);
}
export function recipients(f: Distribution): string[] {
  if (f.owner)
    return [
      ...new Set([
        unitById(f.owner)!.deputy,
        f.owner,
        f.executor!,
        ...(f.transfer ? [f.transfer.unit] : []),
      ]),
    ];
  return f.deputies.flatMap((d) =>
    f.declined[d] ? [] : [d, ...(f.assignments[d] || [])],
  );
}
export function maySee(r: CaseRequest, actor: string) {
  const f = r.kvga;
  return (
    !f || recipients(f).includes(actor) || (!f.owner && !!f.declined[actor])
  );
}
export function kvgaView(c: ObjectionCase, actor: string) {
  const requests = c.requests.filter(
    (r) => isRequestForAuthority(r, "kvga") && maySee(r, actor),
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
  const f = r.kvga;
  if (!f?.owner || !f.executor || r.cancelled || r.responseSigned) return;
  if (r.responseApproved)
    return {
      action: "sign-response",
      actor: unitById(f.owner)!.deputy,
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
    r.kvga &&
    (!task ||
      task.actor !== actor ||
      task.action !== action ||
      (r.kvga.transfer && action === "sign-response"))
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
      recipientRole: "kvga",
      kvgaActor: actor,
      recipient: staffLabel(actor),
      date: state.date,
      read: false,
      text: c.id + " · " + text,
    });
  }
}
// Работает на копии состояния при загрузке старых дел, подписании и переводе демо-часов.
export function syncKvga(state: DemoState) {
  for (const c of state.cases)
    for (const r of c.requests) {
      if (
        !isRequestForAuthority(r, "kvga") ||
        r.responseSigned ||
        (r.template === "other" && r.responded)
      )
        continue;
      if (!r.kvga) {
        const sourceId =
          c.document.sourceReportId || c.subjectAppeal?.draft.sourceCaseId;
        const source = state.cases.find((item) => item.id === sourceId);
        const unit = unitById(
          c.document.kvgaUnitId || source?.document.kvgaUnitId,
        );
        r.kvga = {
          ...(unit ? { direct: unit.deputy, sourceUnit: unit.id } : {}),
          deputies: unit ? [unit.deputy] : [...deputies],
          assignments: {},
          declined: {},
          returns: {},
          events: [],
        };
        inform(
          state,
          c,
          r,
          r.kvga.deputies,
          unit
            ? "Поступил запрос по направлению «" + unit.name + "»."
            : "Поступил запрос для распределения.",
        );
      }
      const task = responseTask(r);
      if (task)
        inform(
          state,
          c,
          r,
          [task.actor],
          task.label + ".",
          task.action + "-" + (r.kvga.revision || 0),
        );
      if (state.date > addWorkdays(r.sent!, 2)) {
        const active = recipients(r.kvga).filter((id) => deputies.includes(id));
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
  const f = r?.kvga;
  if (
    !c ||
    !r ||
    !f ||
    !isRequestForAuthority(r, "kvga") ||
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
      if (deputy) {
        ensure(
          !f.direct && f.deputies.some((id) => id !== actor && !f.declined[id]),
        );
        f.declined[actor] = requireReason();
        delete f.assignments[actor];
        text = "Запрос отклонён. " + reason;
      } else {
        ensure(head && f.assignments[head.deputy]?.includes(actor));
        f.assignments[head.deputy] = f.assignments[head.deputy].filter(
          (id) => id !== actor,
        );
        f.returns[actor] = requireReason();
        text = "Возврат из управления «" + head.name + "». " + reason;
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
            head.name +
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
        head.name +
        "». Исполнитель — " +
        person(cmd.to) +
        ".";
      notify([head.deputy], text);
      break;
    }
    case "change":
      ensure(
        current &&
          actor === current.id &&
          !f.transfer &&
          !r.responsePrepared &&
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
      notify([f.executor!, cmd.to], text);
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
      text = "Предложена передача в управление «" + dest.name + "». " + reason;
      notify(
        [dest.id],
        "Запрос на передачу из управления «" + current.name + "». " + reason,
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
    title: "Распределение запроса КВГА",
    text: time + " · " + (r.requestNumber || r.id) + " · " + text,
  });
  return next;
}
