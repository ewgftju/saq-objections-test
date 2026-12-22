import { executionLetter } from "../services/recommendationLetters";
import { LetterPreview } from "./RecommendationPrint";
import { EXECUTION_RESULT_OPTIONS } from "../recommendationPresentation";
import { useRef, useState } from "react";
import { Button, Modal, Notice } from "../../../components/ui";
import type { CaseRecommendation } from "../../../types";
import {
  dvgaHead,
  person,
  staffOf,
  unitById,
  units,
  staffLabel,
} from "../services/authorityDirectory";
import {
  activeExecution,
  responsible,
  reviewer,
  routedRole,
  type Execution,
  type RouteAction,
} from "../services/recommendationRoute";
import { AuthorityReviewFields } from "./AuthorityReviewFields";
import { KvgaHistory } from "./KvgaHistory";
import { SaqAttachment } from "./SaqAttachment";

type Props = {
  item: CaseRecommendation;
  actor: string;
  act: (cmd: RouteAction) => Promise<void>;
};
type Kind = RouteAction["kind"];
const titles: Record<Kind, string> = {
  assign: "Отписать в управление",
  accept: "Принять в работу",
  reject: "Отклонить",
  appoint: "Назначить исполнителя",
  change: "Изменить исполнителя",
  transfer: "Перенаправить в другое управление",
  declineTransfer: "Отклонить перенаправление",
  cancel: "Отменить перенаправление",
  recall: "Отозвать ответ",
  return: "Вернуть на доработку",
  approve: "Согласовать ответ",
  sign: "Подписать ответ",
  save: "Сохранить черновик",
  submit: "Подготовить ответ",
};

export function RecommendationPanel({ item: r, actor, act }: Props) {
  const f = r.routing!,
    dvga = routedRole(r) === "dvga";
  const [kind, setKind] = useState<Kind | "history">();
  const [targets, setTargets] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(f.revision);
  const live = activeExecution(r);
  const selected = f.assignments[actor] || [];
  const mine = f.owner === actor;
  const incoming = f.transfer?.unit === actor;
  const assigned = f.executor === actor;
  const agreement = f.review && f.review.approved < f.review.approvers.length;
  const task = reviewer(f);
  const reviewAction = agreement ? "approve" : "sign";
  const options: Kind[] = [];
  if (live) {
    if (f.review) {
      if (task === actor) options.push(reviewAction, "return");
      if (assigned) options.push("recall");
    } else if (!f.owner) {
      if (actor === f.direct) options.push("assign");
      else if (f.direct && f.assignments[f.direct]?.includes(actor))
        options.push("accept", "reject");
    } else if (incoming) options.push("accept", "declineTransfer");
    else {
      if (assigned) options.push("submit");
      if (mine) {
        if (f.transfer) options.push("cancel");
        else {
          options.push(f.executor ? "change" : "appoint");
          if (!dvga) options.push("transfer");
        }
      }
    }
  }
  const labels = {
    ...titles,
    assign: selected.length
      ? "Изменить распределение"
      : "Отписать в управление",
    accept: incoming ? "Подтвердить передачу" : "Принять в работу",
    submit: f.revisionReason
      ? "Доработать ответ"
      : f.draft
        ? "Продолжить подготовку ответа"
        : "Подготовить ответ",
  };
  const open = (k: Kind) => {
    setVersion(f.revision);
    setKind(k);
    setReason("");
    setTo("");
    setConfirmed(false);
    setTargets(selected);
    setError("");
  };
  const close = () => setKind(undefined);
  const reasonRequired =
    kind &&
    [
      "return",
      "reject",
      "change",
      "transfer",
      "declineTransfer",
      "recall",
    ].includes(kind);
  const appoint = kind === "appoint" || kind === "change";
  const disabled =
    busy ||
    (!!reasonRequired && !reason.trim()) ||
    ((appoint || kind === "transfer") && !to) ||
    (kind === "accept" && !confirmed) ||
    (kind === "assign" &&
      (!targets.length ||
        (targets.length === selected.length &&
          targets.every((t) => selected.includes(t)))));
  async function perform(command: RouteAction) {
    setError("");
    setBusy(true);
    try {
      if (version !== f.revision)
        throw Error(
          "Назначение или редакция изменились. Откройте действие повторно.",
        );
      await act(command);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Действие недоступно.");
    } finally {
      setBusy(false);
    }
  }
  const confirm = () => {
    if (
      !kind ||
      kind === "history" ||
      kind === "submit" ||
      kind === "save" ||
      disabled
    )
      return;
    switch (kind) {
      case "assign":
        return perform({ kind, targets });
      case "transfer":
      case "appoint":
      case "change":
        return perform({ kind, to, reason });
      case "recall":
      case "reject":
      case "return":
      case "declineTransfer":
        return perform({ kind, reason });
      default:
        return perform({ kind });
    }
  };
  const waiting = task
    ? (agreement ? "Согласующий" : "Подписант") + " — " + person(task)
    : f.transfer
      ? "Ожидается решение управления «" +
        unitById(f.transfer.unit)?.short +
        "»."
      : f.executor
        ? "Исполнитель — " + person(f.executor)
        : f.owner
          ? "Назначение исполнителя — " + person(f.owner)
          : selected.length
            ? "Ожидается решение руководителей управлений."
            : "Определите ответственное управление.";
  return (
    <div className="recommendation-action-buttons rec-routing">
      {live &&
        !f.owner &&
        f.direct === actor &&
        selected.length === 0 &&
        !!f.redistributionCount && (
          <p>
            Все выбранные управления отклонили рекомендацию. Причины указаны в
            истории.
          </p>
        )}
      {incoming && (
        <p>
          Передача из управления «{unitById(f.owner)?.short}».{" "}
          {f.transfer?.reason}
        </p>
      )}
      {live &&
        (task || f.executor || f.transfer || selected.length > 0) &&
        !incoming && <p>{waiting}</p>}
      {live && f.revisionReason && !incoming && (
        <Notice tone="amber">{f.revisionReason}</Notice>
      )}
      {live && assigned && f.transfer && (
        <p>
          До решения о передаче можно сохранить черновик. Направление ответа
          временно недоступно.
        </p>
      )}
      {!live && (
        <strong>
          {r.status === "executed"
            ? "Исполнение завершено"
            : "Ответ направлен в ДАВГА"}
        </strong>
      )}
      {options.map((k, i) => (
        <Button
          key={k}
          primary={i === 0 && k !== "recall" && k !== "cancel"}
          onClick={() => open(k)}
        >
          {labels[k]}
        </Button>
      ))}
      <button
        type="button"
        className="text-button"
        onClick={() => setKind("history")}
      >
        Вся история
      </button>
      {kind === "history" && (
        <Modal title="История исполнения рекомендации" onClose={close}>
          <KvgaHistory flow={f} dvga={dvga} />
          <div className="dialog-actions">
            <Button onClick={close}>Закрыть</Button>
          </div>
        </Modal>
      )}
      {kind === "submit" && options.includes("submit") && (
        <ExecutionForm item={r} act={act} actor={actor} close={close} />
      )}
      {kind &&
        kind !== "history" &&
        kind !== "submit" &&
        options.includes(kind) && (
          <Modal
            title={labels[kind]}
            wide={kind === "approve" || kind === "sign"}
            onClose={close}
          >
            <div className="kv-form">
              {kind === "assign" && (
                <fieldset>
                  <legend>
                    Выберите одно или несколько курируемых управлений
                  </legend>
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
                                : targets.filter((i) => i !== u.id),
                            )
                          }
                        />
                        <span>
                          {u.name}
                          <small>{u.head}</small>
                        </span>
                      </label>
                    ))}
                  <p>
                    Ответственным станет управление, которое первым примет
                    рекомендацию в работу.
                  </p>
                </fieldset>
              )}
              {kind === "accept" && (
                <>
                  <Notice tone="amber">
                    {incoming
                      ? "После подтверждения ответственность перейдёт вашему управлению. Черновик и приложения прежнего исполнителя не передаются."
                      : "Принимая рекомендацию, вы подтверждаете компетенцию своего управления. Поручения остальных руководителей закроются."}
                  </Notice>
                  <label className="kv-check">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    Подтверждаю принятие рекомендации в работу
                  </label>
                </>
              )}
              {appoint && (
                <>
                  <label>
                    Исполнитель
                    <select value={to} onChange={(e) => setTo(e.target.value)}>
                      <option value="">Выберите исполнителя</option>
                      {[actor, ...staffOf(actor).map((p) => p.id)]
                        .filter((id) => id !== f.executor)
                        .map((id) => (
                          <option key={id} value={id}>
                            {person(id)}
                            {id === actor ? " — назначить себя" : ""}
                          </option>
                        ))}
                    </select>
                  </label>
                  {kind === "change" && (
                    <Notice tone="amber">
                      {dvga
                        ? "Новый исполнитель получит сохранённый черновик с приложениями."
                        : "При замене исполнителя черновик ответа и его приложения будут удалены."}{" "}
                      Срок исполнения сохранится.
                    </Notice>
                  )}
                </>
              )}
              {kind === "transfer" && (
                <>
                  <label>
                    Принимающее управление
                    <select value={to} onChange={(e) => setTo(e.target.value)}>
                      <option value="">Выберите управление</option>
                      {units
                        .filter((u) => u.id !== actor)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} · {u.head}
                          </option>
                        ))}
                    </select>
                  </label>
                  <Notice tone="amber">
                    До подтверждения передачи направление ответа будет
                    заблокировано. При подтверждении черновик и его приложения
                    будут удалены. Срок исполнения сохранится.
                  </Notice>
                </>
              )}
              {(kind === "approve" || kind === "sign") && f.draft && (
                <>
                  <strong>Результат исполнения</strong>
                  <p>{f.draft.result}</p>
                  <LetterPreview
                    letter={executionLetter(
                      f.draft.text,
                      f.executor!,
                      f.draft.signer,
                    )}
                  />
                  {f.draft.files.map((file, i) => (
                    <SaqAttachment
                      key={i}
                      name={file.name}
                      source={file.dataUrl}
                    />
                  ))}
                  <p>Исполнитель — {staffLabel(f.executor!)}</p>
                  {!!f.review?.approvers.length && (
                    <p>
                      Согласование —{" "}
                      {f.review.approvers
                        .map(
                          (id, i) =>
                            person(id) + (i < f.review!.approved ? " ✓" : ""),
                        )
                        .join(" → ")}
                    </p>
                  )}
                  <p>Подписант — {staffLabel(f.draft.signer)}</p>
                  {kind === "sign" && (
                    <Notice>
                      Подписание ЭЦП имитируется. Ответ с приложениями поступит
                      в ДАВГА.
                    </Notice>
                  )}
                </>
              )}
              {reasonRequired && (
                <label>
                  Причина <span className="required">*</span>
                  <textarea
                    required
                    rows={4}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              )}
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
              <div className="kv-actions">
                <Button disabled={busy} onClick={close}>
                  Отмена
                </Button>
                {(kind === "approve" || kind === "sign") && (
                  <Button onClick={() => open("return")}>
                    Вернуть на доработку
                  </Button>
                )}
                <Button primary disabled={disabled} onClick={confirm}>
                  {kind === "sign"
                    ? "Подписать и направить"
                    : kind === "approve"
                      ? "Согласовать"
                      : kind === "assign"
                        ? "Направить"
                        : labels[kind]}
                </Button>
              </div>
            </div>
          </Modal>
        )}
    </div>
  );
}

async function readAttachment(file: File) {
  if (
    file.size > 2 * 1024 * 1024 ||
    !/\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i.test(file.name)
  )
    throw Error(
      "Проверьте формат и размер файла «" +
        file.name +
        "». Допускается до 2 МБ.",
    );
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Не удалось прочитать файл."));
    reader.readAsDataURL(file);
  });
  return { name: file.name, dataUrl };
}

function ExecutionForm({
  item: r,
  act,
  actor,
  close,
}: Props & { close: () => void }) {
  const f = r.routing!;
  const [draft, setDraft] = useState<Execution>(
    () =>
      f.draft || {
        text: "",
        result: "",
        signer: responsible(r) || dvgaHead,
        approvers: [],
        files: [],
      },
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [print, setPrint] = useState(false);
  const patch = (change: Partial<Execution>) => {
    setError("");
    setDraft((prev) => ({ ...prev, ...change }));
  };
  async function send(submit: boolean) {
    if (busy || (submit && f.transfer)) return;
    setBusy(true);
    setError("");
    try {
      await act({ kind: submit ? "submit" : "save", draft });
      close();
    } catch (e) {
      setPrint(false);
      setError(e instanceof Error ? e.message : "Не удалось сохранить ответ.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      wide
      title="Исполнение рекомендации"
      onClose={() => !busy && close()}
    >
      <div className="request-modal-tabs" role="tablist">
        {["Электронная форма", "Печатная форма"].map((label, i) => (
          <button
            role="tab"
            type="button"
            key={label}
            aria-selected={print === !!i}
            className={print === !!i ? "active" : ""}
            onClick={() => setPrint(!!i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="saq-reply">
        {f.revisionReason && <Notice tone="amber">{f.revisionReason}</Notice>}
        {f.transfer && (
          <Notice tone="amber">
            До решения о перенаправлении доступно только сохранение черновика.
          </Notice>
        )}
        {print ? (
          <LetterPreview
            letter={executionLetter(draft.text, actor, draft.signer)}
          />
        ) : (
          <fieldset disabled={busy}>
            <label className="field">
              <span>
                Результат исполнения <span className="required">*</span>
              </span>
              <select
                value={draft.result}
                onChange={(e) => patch({ result: e.target.value })}
              >
                <option value="">Выберите результат</option>
                {EXECUTION_RESULT_OPTIONS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>
                Ответ <span className="required">*</span>
              </span>
              <textarea
                rows={6}
                value={draft.text}
                onChange={(e) => patch({ text: e.target.value })}
              />
            </label>
            <div>
              <input
                type="file"
                multiple
                hidden
                ref={input}
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                onChange={async (e) => {
                  const files = Array.from(e.currentTarget.files || []);
                  e.currentTarget.value = "";
                  setBusy(true);
                  try {
                    patch({
                      files: [
                        ...draft.files,
                        ...(await Promise.all(files.map(readAttachment))),
                      ],
                    });
                  } catch (e) {
                    setError(
                      e instanceof Error
                        ? e.message
                        : "Не удалось добавить файл.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              />
              <Button onClick={() => input.current?.click()}>
                Прикрепить файлы
              </Button>{" "}
              <small className="muted">До 2 МБ каждый</small>
              {draft.files.map((file, i) => (
                <SaqAttachment
                  key={i}
                  name={file.name}
                  source={file.dataUrl}
                  remove={() =>
                    patch({ files: draft.files.filter((_, j) => i !== j) })
                  }
                />
              ))}
            </div>
            <AuthorityReviewFields
              dvga={routedRole(r) === "dvga"}
              owner={f.owner}
              executor={actor}
              approvers={draft.approvers}
              signer={draft.signer}
              setApprovers={(approvers) => patch({ approvers })}
              setSigner={(signer) => patch({ signer })}
              changed={() => setError("")}
            />
          </fieldset>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <Button disabled={busy} onClick={close}>
          Отмена
        </Button>
        <Button disabled={busy} onClick={() => send(false)}>
          Сохранить черновик
        </Button>
        <Button
          primary
          disabled={busy || !!f.transfer}
          onClick={() => send(true)}
        >
          {draft.approvers.length
            ? "Направить на согласование"
            : "Направить на подписание"}
        </Button>
      </div>
    </Modal>
  );
}
