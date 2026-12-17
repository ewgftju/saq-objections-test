import { useState } from "react";
import type { Action, CaseRequest } from "../../../types";
import { Button, Modal, Notice } from "../../../components/ui";
import { formatDate } from "../../../utils/dateFormat";
import { addWorkdays } from "../services/deadlines";
import {
  deputies,
  dvgaHead,
  person,
  staffOf,
  unitById,
  units,
  unassignedUnits,
  staffLabel,
} from "../services/authorityDirectory";
import {
  distribution,
  isLastReviewer,
  responseTask,
  type Command,
} from "../services/kvga";
import "./KvgaPanel.css";

export function KvgaDirectory() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Структура КВГА</Button>
      {open && (
        <Modal title="Структура КВГА" onClose={() => setOpen(false)}>
          <div className="kv-directory">
            <p>
              Управления сопоставлены с заместителями председателя по
              направлениям работы на{" "}
              <a
                href="https://www.gov.kz/org/kvga/about/structure?lang=ru"
                target="_blank"
                rel="noreferrer"
              >
                gov.kz
              </a>
              . Исполнители тестовые.
            </p>
            {[...deputies, ""].map((id) => (
              <section key={id}>
                <h3>{id ? person(id) : "Курирующий зампред не указан"}</h3>
                {!id && (
                  <p>
                    Эти управления пока не участвуют в распределении запросов.
                  </p>
                )}
                {(id
                  ? units.filter((u) => u.deputy === id)
                  : unassignedUnits
                ).map((u) => (
                  <div key={u.name}>
                    {u.name}
                    <strong>{u.head}</strong>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

export function AuthorityStaff({
  role,
  actor,
  onSelect,
}: {
  role: "kvga" | "dvga";
  actor: string;
  onSelect: (id: string) => void;
}) {
  const option = (id: string) => (
    <option key={id} value={id}>
      {staffLabel(id)}
    </option>
  );
  return (
    <label className="commission-member-control kv-person">
      <span>Сотрудник {role === "dvga" ? "ДВГА" : "КВГА"}</span>
      <select value={actor} onChange={(e) => onSelect(e.target.value)}>
        {role === "dvga" ? (
          <>
            {option(dvgaHead)}
            {staffOf(dvgaHead).map((s) => option(s.id))}
          </>
        ) : (
          <>
            <optgroup label="Заместители председателя">
              {deputies.map(option)}
            </optgroup>
            <optgroup label="Руководители управлений">
              {units.map((u) => option(u.id))}
            </optgroup>
            {units.map((u) => (
              <optgroup key={u.id} label={u.short}>
                {staffOf(u.id).map((s) => option(s.id))}
              </optgroup>
            ))}
          </>
        )}
      </select>
    </label>
  );
}

type Kind = Command["kind"];
type Props = {
  r: CaseRequest;
  actor: string;
  date: string;
  onChange: (id: string, cmd: Command) => void;
  onRespond: (action: Action) => void;
};
export default function AuthorityPanel({
  r,
  actor,
  date,
  onChange,
  onRespond,
}: Props) {
  const f = distribution(r)!;
  const dvga = !!r.dvga;
  const [kind, setKind] = useState<Kind>();
  const [error, setError] = useState("");
  const [targets, setTargets] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const owner = unitById(f.owner);
  const pending = unitById(f.transfer?.unit);
  const deputy = deputies.includes(actor);
  const selected = f.assignments[actor] || [];
  const declined = !!f.declined[actor];
  const last = isLastReviewer(f, actor);
  const rejectionNotice = deputy
    ? "Остальные зампреды отклонили запрос. Вы не можете его отклонить."
    : "Запрос остался только у вашего управления. Отклонить его нельзя.";
  const mine = owner?.id === actor;
  const incoming = pending?.id === actor;
  const due = addWorkdays(r.sent!, 2);
  const task = responseTask(r);
  const labels: Record<Kind, string> = {
    appoint: "Назначить исполнителя",
    assign: selected.length ? "Изменить распределение" : "Отписать",
    reject: "Отклонить",
    restore: "Отозвать отклонение",
    redirect: "Перенаправить зампреду",
    accept: "Принять в работу",
    change: "Изменить исполнителя",
    transfer: "Перенаправить в другое управление",
    declineTransfer: "Отклонить перенаправление",
    cancel: "Отменить перенаправление",
  };
  const open = (next: Kind) => {
    setError("");
    setTargets(selected);
    setReason("");
    setConfirmed(false);
    setTo("");
    setKind(next);
  };
  const button = (k: Kind, primary = false, disabled = false) => (
    <Button primary={primary} disabled={disabled} onClick={() => open(k)}>
      {labels[k]}
    </Button>
  );
  const needsReason =
    kind &&
    ["reject", "redirect", "transfer", "change", "declineTransfer"].includes(
      kind,
    );
  const needsExecutor =
    kind === "appoint" || kind === "accept" || kind === "change";
  const disabled =
    (kind === "reject" && last) ||
    (needsReason && !reason.trim()) ||
    (kind === "assign" &&
      (!targets.length ||
        (targets.length === selected.length &&
          targets.every((id) => selected.includes(id))))) ||
    (kind === "accept" && !confirmed) ||
    (kind === "change" && to === f.executor) ||
    ((needsExecutor || kind === "transfer" || kind === "redirect") && !to);
  const title =
    dvga && !f.executor
      ? "Назначьте исполнителя"
      : incoming
        ? "Вам предлагают принять запрос"
        : pending
          ? "Ожидается подтверждение передачи"
          : owner || dvga
            ? task?.actor === actor
              ? task.label
              : "Запрос в работе"
            : declined
              ? "Вы отклонили запрос"
              : deputy
                ? selected.length
                  ? "Ожидается решение управления"
                  : "Распределите запрос"
                : "Определите компетенцию управления";
  return (
    <section className="kv-flow">
      <div className="kv-head">
        <div>
          <div className="kv-kicker">Запрос № {r.requestNumber || r.id}</div>
          <h3>{title}</h3>
        </div>
        <span className={date > due ? "kv-late" : ""}>
          {date > due ? "Просрочено · " : "Исполнить до "}
          {formatDate(due)}
        </span>
      </div>
      {dvga && f.executor && (
        <div className="kv-line">
          <span>Исполнитель</span>
          <strong>{person(f.executor)}</strong>
        </div>
      )}
      {!dvga && !owner && (
        <p>
          {f.direct
            ? "Адресный запрос · " +
              person(f.direct) +
              (f.sourceUnit ? " · " + unitById(f.sourceUnit)?.name : "")
            : "Общий запрос · Курирующий зампред не определён"}
        </p>
      )}
      {!owner &&
        deputy &&
        selected.map((id) => (
          <div className="kv-line" key={id}>
            <strong>{unitById(id)?.name}</strong>
            <span>{person(id)}</span>
          </div>
        ))}
      {!owner &&
        deputy &&
        Object.entries(f.returns)
          .filter(([id]) => unitById(id)?.deputy === actor)
          .map(([id, msg]) => (
            <p key={id}>
              Возврат от {person(id)} — {msg}
            </p>
          ))}
      {declined && <p>Причина отклонения — {f.declined[actor]}</p>}
      {last && !(deputy && f.direct) && (
        <Notice tone="amber">
          {rejectionNotice}{" "}
          {deputy
            ? selected.length
              ? "Дождитесь решения управления или измените распределение."
              : "Передайте запрос в управление."
            : "Если вопрос вне вашей компетенции, попросите курирующего зампреда изменить распределение."}
        </Notice>
      )}
      {owner && (
        <div className="kv-line">
          <div>
            <small>
              {person(owner.deputy)} · {owner.head}
            </small>
            <strong>{owner.name}</strong>
          </div>
          <div>
            <small>Исполнитель</small>
            <strong>{person(f.executor)}</strong>
          </div>
        </div>
      )}
      {pending && (
        <p>
          Передача в управление «{pending.name}» · {pending.head}
          <br />
          Основание — {f.transfer?.reason}. До подтверждения запрос остаётся у
          прежнего управления.
        </p>
      )}
      {task && task.actor !== actor && !incoming && (
        <p>
          Следующее действие — {task.label.toLowerCase()} · {person(task.actor)}
        </p>
      )}
      <div className="kv-actions">
        {dvga &&
          actor === dvgaHead &&
          (f.executor ? button("change") : button("appoint", true))}
        {!dvga &&
          !owner &&
          (declined ? (
            button("restore")
          ) : deputy ? (
            <>
              {button("assign", true)}
              {f.direct ? button("redirect") : button("reject", false, last)}
            </>
          ) : (
            <>
              {button("accept", true)}
              {button("reject", false, last)}
            </>
          ))}
        {incoming && (
          <>
            {button("accept", true)}
            {button("declineTransfer")}
          </>
        )}
        {task?.actor === actor && (
          <Button
            primary
            disabled={!!pending && task.action === "sign-response"}
            onClick={() => onRespond(task.action)}
          >
            {task.label}
          </Button>
        )}
        {mine &&
          (pending ? (
            button("cancel")
          ) : (
            <>
              {!r.responsePrepared && button("change")}
              {button("transfer")}
            </>
          ))}
      </div>
      {!!f.events.length && (
        <details>
          <summary>История распределения · {f.events.length}</summary>
          {f.events
            .slice()
            .reverse()
            .map((ev, i) => (
              <div key={i}>
                <small>
                  {formatDate(ev.date)} · {ev.time} · {ev.actor}
                </small>
                {ev.text}
              </div>
            ))}
        </details>
      )}
      {kind && (
        <Modal title={labels[kind]} onClose={() => setKind(undefined)}>
          <form
            className="kv-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (disabled) return;
              try {
                onChange(r.id, {
                  kind,
                  targets,
                  to,
                  confirmed,
                  reason,
                });
                setKind(undefined);
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "Не удалось сохранить действие",
                );
              }
            }}
          >
            <div className="kv-kicker">
              Запрос № {r.requestNumber || r.id} · до {formatDate(due)}
            </div>
            {kind === "assign" && (
              <fieldset>
                <legend>Выберите одно или несколько управлений</legend>
                {units
                  .filter((u) => u.deputy === actor)
                  .map((u) => (
                    <label key={u.id} className="kv-check">
                      <input
                        type="checkbox"
                        checked={targets.includes(u.id)}
                        onChange={(e) =>
                          setTargets(
                            e.target.checked
                              ? [...targets, u.id]
                              : targets.filter((id) => id !== u.id),
                          )
                        }
                      />
                      <span>
                        <b>{u.name}</b>
                        <small>{u.head}</small>
                      </span>
                    </label>
                  ))}
              </fieldset>
            )}
            {kind === "accept" && (
              <Notice tone="amber">
                {incoming
                  ? "После подтверждения запрос перейдёт вашему управлению. Задания прежнего управления будут сняты."
                  : "Принимая запрос, вы подтверждаете, что он относится к компетенции вашего управления. Задания остальных зампредов и руководителей будут сняты."}{" "}
                Передать запрос в другое управление можно только с согласия его
                руководителя.
              </Notice>
            )}
            {needsExecutor && (r.responded || r.responsePrepared) && (
              <Notice>
                После смены ответственного заполненный ответ вернётся в
                черновики для проверки. Вложения сохранятся.
              </Notice>
            )}
            {needsExecutor && (
              <>
                {kind === "change" && (
                  <div>Текущий исполнитель — {person(f.executor)}</div>
                )}
                <label>
                  {kind === "change" ? "Новый исполнитель" : "Исполнитель"}
                  <select
                    required
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  >
                    <option value="">Выберите исполнителя</option>
                    {[
                      { id: actor, name: person(actor) + " — Я" },
                      ...staffOf(actor),
                    ].map((employee) => (
                      <option
                        key={employee.id}
                        value={employee.id}
                        disabled={
                          kind === "change" && employee.id === f.executor
                        }
                      >
                        {employee.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {kind === "accept" && (
              <label className="kv-check kv-ack">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Подтверждаю, что рассмотрение запроса относится к компетенции
                моего управления.
              </label>
            )}
            {kind === "transfer" && (
              <>
                <Notice>
                  До подтверждения передачи запрос останется за вашим
                  управлением. Срок ответа не изменится.
                </Notice>
                <label>
                  Принимающее управление
                  <select
                    required
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  >
                    <option value="">Выберите управление</option>
                    {units
                      .filter((u) => u.id !== actor)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.short}
                        </option>
                      ))}
                  </select>
                </label>
                {to && (
                  <div>
                    Руководитель — {person(to)} · {person(unitById(to)?.deputy)}
                  </div>
                )}
              </>
            )}
            {kind === "redirect" && (
              <label>
                Курирующий зампред
                <select
                  required
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                >
                  <option value="">Выберите зампреда</option>
                  {deputies
                    .filter((d) => d !== actor)
                    .map((d) => (
                      <option value={d} key={d}>
                        {person(d)} ·{" "}
                        {units
                          .filter((u) => u.deputy === d)
                          .map((u) => u.short)
                          .join(", ")}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {kind === "restore" && (
              <p>Запрос снова будет доступен вам для распределения.</p>
            )}
            {kind === "cancel" && (
              <p>Отменить передачу в управление «{pending?.name}»?</p>
            )}
            {kind === "reject" &&
              (last ? (
                <Notice tone="amber">{rejectionNotice}</Notice>
              ) : (
                <p>
                  {deputy
                    ? "Запрос останется у других зампредов. Ваши назначения будут сняты."
                    : "Курирующий зампред получит причину отказа. Запрос останется у других назначенных управлений."}
                </p>
              ))}
            {needsReason && (
              <label>
                Причина <span className="text-danger">*</span>
                <textarea
                  required
                  value={reason}
                  rows={3}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Укажите причину"
                />
              </label>
            )}
            {error && <Notice tone="red">{error}</Notice>}
            <div className="kv-actions">
              <Button onClick={() => setKind(undefined)}>Отмена</Button>
              <Button type="submit" primary disabled={!!disabled}>
                {kind === "accept"
                  ? "Подтвердить и принять в работу"
                  : kind === "assign" && selected.length
                    ? "Сохранить изменения"
                    : kind === "transfer"
                      ? "Направить на подтверждение"
                      : labels[kind]}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
