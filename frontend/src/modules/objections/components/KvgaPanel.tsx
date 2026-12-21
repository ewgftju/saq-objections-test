import { distributionLabel } from "../services/kvgaHistory";
import { authorityRequestStatusLabel } from "../services/statusPresentation";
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
  lastDeputyNotice,
  responseTask,
  roundNumber,
  type Command,
} from "../services/kvga";
import { SaqAttachment } from "./SaqAttachment";
import { SaqLetter } from "./SaqLetter";
import { KvgaHistory } from "./KvgaHistory";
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
  documents?: import("../../../types").CaseDocument[];
  actor: string;
  date: string;
  onChange: (id: string, cmd: Command) => void | Promise<void>;
  onRespond: (action: Action) => void;
};
export default function AuthorityPanel({
  r,
  documents = [],
  actor,
  date,
  onChange,
  onRespond,
}: Props) {
  const f = distribution(r)!;
  const dvga = !!r.dvga;
  const [signing, setSigning] = useState(false);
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
  const declined = !owner && deputy && !!f.declined[actor];
  const lastDeputy = deputy && isLastReviewer(f, actor);
  const repeat = !owner && !!f.redistributionCount;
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
    return: "Вернуть на доработку",
    recall: "Отозвать ответ",
  };
  const open = (next: Kind) => {
    setVersion(f.revision || 0);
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
    [
      "reject",
      "redirect",
      "transfer",
      "change",
      "declineTransfer",
      "return",
      "recall",
    ].includes(kind);
  const needsExecutor = kind === "appoint" || kind === "change";
  const disabled =
    (kind === "reject" && lastDeputy) ||
    (needsReason && !reason.trim()) ||
    (kind === "assign" &&
      (!targets.length ||
        (targets.length === selected.length &&
          targets.every((id) => selected.includes(id))))) ||
    (kind === "accept" && !confirmed) ||
    (kind === "change" && to === f.executor) ||
    ((needsExecutor || kind === "transfer" || kind === "redirect") && !to);
  const signed = !!r.responseSigned;
  const reviewing = !!(r.responded || r.responsePrepared) && !signed;
  const taskMine = task?.actor === actor;
  const letter = r.responseLetter;
  const signingStep = task?.action === "sign-response";
  const respondButton = task && taskMine && (
    <Button
      primary
      onClick={() =>
        signingStep || (letter && reviewing)
          ? setSigning(true)
          : onRespond(task.action)
      }
    >
      {task.label}
    </Button>
  );
  const reviewActions = (
    <>
      {respondButton}
      {reviewing && taskMine && button("return")}
      {reviewing && f.executor === actor && button("recall")}
    </>
  );
  const stage = signed
    ? 5
    : r.responseApproved
      ? 4
      : reviewing
        ? 3
        : owner
          ? 2
          : Object.values(f.assignments).some((a) => a.length)
            ? 1
            : 0;
  const stages = [
    "Распределение",
    "Принятие",
    "Подготовка",
    "Согласование",
    "Подписание",
    "Ответ направлен",
  ];
  const title = signed
    ? "Ответ направлен в ДАВГА"
    : incoming
      ? "Рассмотрите перенаправление"
      : pending
        ? "Ожидается подтверждение передачи"
        : declined
          ? "Вы отклонили запрос"
          : dvga && !f.executor
            ? "Назначьте исполнителя"
            : !f.owner
              ? deputy
                ? selected.length
                  ? "Ожидается решение управления"
                  : repeat
                    ? "Повторно распределите запрос"
                    : "Распределите запрос"
                : "Рассмотрите запрос"
              : !f.executor
                ? mine
                  ? "Назначьте исполнителя"
                  : "Ожидается назначение исполнителя"
                : reviewing
                  ? r.responseApproved
                    ? "Подписание ответа"
                    : "Согласование ответа"
                  : f.revisionReason
                    ? "Доработка ответа"
                    : "Подготовка ответа";
  const actions = signed ? null : dvga ? (
    <>
      {actor === dvgaHead &&
        (f.executor ? button("change") : button("appoint", true))}
      {reviewActions}
    </>
  ) : !owner ? (
    declined ? (
      button("restore", true)
    ) : deputy ? (
      <>
        {button("assign", true)}
        {f.direct ? button("redirect") : button("reject", false, lastDeputy)}
      </>
    ) : (
      <>
        {button("accept", true)}
        {button("reject")}
      </>
    )
  ) : incoming ? (
    <>
      {button("accept", true)}
      {button("declineTransfer")}
    </>
  ) : (
    <>
      {reviewActions}
      {mine &&
        !reviewing &&
        (pending ? (
          button("cancel")
        ) : (
          <>
            {f.executor ? button("change") : button("appoint", true)}
            {button("transfer")}
          </>
        ))}
    </>
  );
  const review = f.review;
  const latest = f.events.at(-1);
  const [history, setHistory] = useState(false);
  const [version, setVersion] = useState(0);
  const showRoles = !!owner && !incoming;
  const status = authorityRequestStatusLabel(r);
  const skipped = review && review.approvers.length === 0;
  return (
    <section className="consideration-process kv-process">
      <div className="section-heading">
        <h3>
          {r.template === "other" ? "Запрос в кабинет SAQ" : "Запрос"} №{" "}
          {r.requestNumber || r.id}
        </h3>
        <div className="kv-actions">
          {!signed && r.overdueSince && (
            <span className="badge red">Просрочено</span>
          )}
          <span className={signed ? "badge green" : "badge blue"}>
            {status}
          </span>
        </div>
      </div>
      {!dvga && (
        <ol
          className="consideration-stages kv-stages"
          aria-label="Этапы обработки запроса"
        >
          {stages.map((name, i) => (
            <li
              key={name}
              aria-current={stage === i ? "step" : undefined}
              className={
                i < stage && !(skipped && i === 3) ? "kv-complete" : ""
              }
            >
              <span className="consideration-stage-number">
                {skipped && i === 3 ? "–" : i < stage ? "✓" : i + 1}
              </span>
              <strong>{name}</strong>
            </li>
          ))}
        </ol>
      )}
      <div className="consideration-task">
        <div>
          <span className="consideration-eyebrow">
            {signed ? "Результат" : declined ? "Решение" : "Текущая задача"}
          </span>
          <h4>{title}</h4>
          {!f.owner &&
            !declined &&
            (deputy ? (
              <p>
                {repeat
                  ? stage === 0
                    ? "Все назначенные руководители отклонили запрос. Причины указаны в разделе «Вся история»."
                    : "Запрос направлен на повторное рассмотрение."
                  : f.direct
                    ? "Адресный запрос" +
                      (f.sourceUnit ? " · " + unitById(f.sourceUnit)?.name : "")
                    : "Общий запрос · Курирующий заместитель председателя не определён"}
              </p>
            ) : (
              <p>
                Определите, относится ли вопрос к компетенции вашего управления.
              </p>
            ))}
          {!f.owner &&
            deputy &&
            selected.map((id) => (
              <p key={id}>
                {unitById(id)?.name} · {person(id)}
              </p>
            ))}
          {pending && (
            <>
              <p>
                {incoming
                  ? "Отправитель — " + owner?.name
                  : "Получатель — " + pending.name}
              </p>
              <p>Основание — {f.transfer?.reason}</p>
            </>
          )}
          {pending && actor === f.executor && (
            <p>
              До решения принимающей стороны можно сохранить черновик.
              Направление ответа временно недоступно.
            </p>
          )}
          {!pending && !signed && !f.executor && owner && (
            <p>
              {mine
                ? "Выберите сотрудника, назначьте себя или передайте запрос в другое управление."
                : "Ответственный — " + owner.head}
            </p>
          )}
          {!pending && task && (
            <p>
              {taskMine
                ? reviewing
                  ? "Проверьте ответ и приложения в материалах запроса."
                  : r.template === "other"
                    ? "Введите текст ответа. При необходимости прикрепите файлы."
                    : dvga
                      ? "Подготовьте ответ для руководителя ДВГА."
                      : "Заполните ответ на двух языках и выберите подписанта."
                : task.label + " — " + person(task.actor)}
            </p>
          )}
          {signed && (
            <p>
              Ответ № {r.responseNumber || r.id} от{" "}
              {formatDate(r.responseSigned!)}
            </p>
          )}
          {!pending && f.revisionReason && (
            <p className="kv-reason">{f.revisionReason}</p>
          )}
          {!signed && date > due && (
            <p className="text-danger">Срок исполнения истёк</p>
          )}
          {lastDeputy && !f.direct && (
            <p className="kv-reason">
              {lastDeputyNotice}{" "}
              {selected.length
                ? "При необходимости измените распределение."
                : "Направьте запрос в профильное управление."}
            </p>
          )}
        </div>
        <div className="consideration-task-action kv-task-actions">
          {actions}
        </div>
      </div>
      {showRoles && (
        <dl className="kv-responsible">
          <div>
            <dt>Управление</dt>
            <dd>{owner.name}</dd>
          </div>
          <div>
            <dt>Курирующий заместитель председателя</dt>
            <dd>{person(owner.deputy)}</dd>
          </div>
          <div>
            <dt>Руководитель управления</dt>
            <dd>{owner.head}</dd>
          </div>
          <div>
            <dt>Исполнитель</dt>
            <dd>{person(f.executor)}</dd>
          </div>
          {review && (
            <>
              <div>
                <dt>Согласование</dt>
                <dd>
                  {review.approvers.length
                    ? review.approvers.map((id, i) => (
                        <div key={id}>
                          {person(id)}
                          {i < review.approved ? " · Согласовано" : ""}
                        </div>
                      ))
                    : "Без согласования"}
                </dd>
              </div>
              <div>
                <dt>Подписант</dt>
                <dd>{person(review.signer)}</dd>
              </div>
            </>
          )}
        </dl>
      )}
      {dvga && f.executor && (
        <dl className="kv-responsible">
          <div>
            <dt>Исполнитель</dt>
            <dd>{person(f.executor)}</dd>
          </div>
          {review && (
            <>
              <div>
                <dt>Согласование</dt>
                <dd>
                  {review.approvers.map(person).join(", ") ||
                    "Без согласования"}
                </dd>
              </div>
              <div>
                <dt>Подписант</dt>
                <dd>{person(review.signer)}</dd>
              </div>
            </>
          )}
        </dl>
      )}
      {latest && (
        <div className="consideration-last-event">
          {dvga ? (
            <div>
              <span className="muted">Последнее событие · </span>
              {latest?.text}
            </div>
          ) : status !== distributionLabel(roundNumber(f)) ? (
            <div className="kv-round-summary">
              <strong>{distributionLabel(roundNumber(f))}</strong>
            </div>
          ) : null}
          <button
            type="button"
            className="text-button"
            onClick={() => setHistory(true)}
          >
            Вся история
          </button>
        </div>
      )}
      {history && (
        <Modal
          title={"История запроса № " + (r.requestNumber || r.id)}
          onClose={() => setHistory(false)}
        >
          <KvgaHistory flow={f} dvga={dvga} />
          <div className="dialog-actions">
            <Button onClick={() => setHistory(false)}>Закрыть</Button>
          </div>
        </Modal>
      )}
      {signing && taskMine && task && reviewing && (
        <Modal
          title={
            (signingStep ? "Подписание" : "Согласование") +
            " ответа " +
            (dvga ? "ДВГА" : "КВГА")
          }
          wide={!!letter}
          onClose={() => setSigning(false)}
        >
          <div className="kv-form">
            {letter ? (
              <>
                <div className="request-print-preview">
                  <SaqLetter {...letter} />
                </div>
                {documents
                  .filter(
                    (d) =>
                      d.requestId === r.id &&
                      d.kind === "subject-response-attachment" &&
                      d.dataUrl,
                  )
                  .map((d, i) => (
                    <SaqAttachment
                      key={i}
                      name={d.filename || d.name}
                      source={d.dataUrl!}
                    />
                  ))}
              </>
            ) : (
              <p>Ответ на запрос № {r.requestNumber || r.id}</p>
            )}
            {signingStep && (
              <Notice>
                Подписание ЭЦП имитируется. После подписания ответ поступит в
                ДАВГА. Изменить его будет нельзя.
              </Notice>
            )}
            <div className="kv-actions">
              <Button onClick={() => setSigning(false)}>Отмена</Button>
              <Button
                onClick={() => {
                  setSigning(false);
                  open("return");
                }}
              >
                Вернуть на доработку
              </Button>
              <Button
                primary
                onClick={() => {
                  setSigning(false);
                  onRespond(task.action);
                }}
              >
                {signingStep ? "Подписать и направить" : "Согласовать"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {kind && (
        <Modal title={labels[kind]} onClose={() => setKind(undefined)}>
          <form
            className="kv-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (disabled) return;
              try {
                if (version !== (f.revision || 0))
                  throw Error(
                    "Статус запроса изменён. Закройте окно и проверьте текущее назначение.",
                  );
                await onChange(r.id, {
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
                  ? "После подтверждения запрос перейдёт вашему управлению. Черновик ответа и вложения предыдущего исполнителя будут удалены."
                  : "При принятии запроса в работу ваше управление становится ответственным за его исполнение. Задания остальных заместителей председателя и руководителей управлений будут закрыты. При необходимости вы сможете перенаправить запрос в другое управление."}
              </Notice>
            )}
            {kind === "change" && !dvga && (
              <Notice tone="amber">
                При изменении исполнителя ранее заполненные данные ответа и
                приложенные к нему файлы будут удалены. Новый исполнитель должен
                будет сформировать ответ повторно. Продолжить?
              </Notice>
            )}
            {kind === "return" && (
              <p>
                Ответ вернётся исполнителю. Полученные согласования будут
                отменены. Текст и приложения сохранятся.
              </p>
            )}
            {kind === "recall" && (
              <p>
                Задания на согласование и подписание будут закрыты. Ответ с
                приложениями вернётся в черновики.
              </p>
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
                Подтверждаю принятие запроса в работу.
              </label>
            )}
            {kind === "transfer" && (
              <>
                <Notice>
                  До подтверждения передачи запрос останется за вашим
                  управлением. После подтверждения черновик и вложения
                  исполнителя будут удалены. Срок ответа не изменится.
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
              <p>Запрос снова будет доступен вам для рассмотрения.</p>
            )}
            {kind === "cancel" && (
              <p>Отменить передачу в управление «{pending?.name}»?</p>
            )}
            {kind === "reject" && (
              <p>
                {deputy
                  ? "Запрос останется у других заместителей председателя. Ваши назначения будут сняты."
                  : "После отклонения запрос будет недоступен вам до повторного назначения."}
              </p>
            )}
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
