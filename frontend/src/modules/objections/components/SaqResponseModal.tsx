import { useRef, useState } from "react";
import { Button, Modal, Notice } from "../../../components/ui";
import type { CaseRequest } from "../../../types";
import {
  deputies,
  dvgaHead,
  letterPerson,
  staffOf,
  unitById,
  units,
} from "../services/authorityDirectory";
import { distribution } from "../services/kvga";
import { SaqAttachment } from "./SaqAttachment";
import { SaqLetter } from "./SaqLetter";

type Props = {
  request: CaseRequest;
  onSaveDraft?: (data: FormData) => void | Promise<void>;
  onSubmit: (data: FormData) => void | Promise<void>;
  onClose: () => void;
};

export function SaqResponseModal({
  request: r,
  onClose,
  onSubmit,
  onSaveDraft,
}: Props) {
  const f = distribution(r)!;
  const executor = letterPerson(f.executor!);
  const draft = r.responseDraft;
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(draft?.values.responseText || "");
  const [files, setFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<number[]>([]);
  const [print, setPrint] = useState(false);
  const [signer, setSigner] = useState(
    draft?.values.kvSigner ??
      (r.dvga ? dvgaHead : unitById(f.owner)?.deputy || ""),
  );
  const [approvers, setApprovers] = useState<string[]>(
    draft?.values.approvers?.split(",").filter(Boolean) || [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const signerIds = r.dvga ? [dvgaHead] : deputies;
  const possible = (
    r.dvga ? staffOf(dvgaHead).map((p) => p.id) : units.map((u) => u.id)
  )
    .filter((id) => id !== f.executor)
    .sort((a, b) => Number(b === f.owner) - Number(a === f.owner));
  const savedFiles = draft?.files || [];
  const route = approvers.filter(Boolean);
  const changed = () => {
    setSaved(false);
    setError("");
  };
  async function submit(send: boolean) {
    if (busy || (send && f.transfer)) return;
    changed();
    if (send && !text.trim()) {
      setError("Введите текст ответа");
      setPrint(false);
      return;
    }
    if (send && approvers.includes("")) {
      setError("Выберите согласующего или удалите пустую строку");
      setPrint(false);
      return;
    }
    const data = new FormData();
    data.set("responseText", text);
    data.set("kvSigner", signer);
    route.forEach((a) => data.append("kvApprover", a));
    savedFiles.forEach((_, i) => {
      if (!removed.includes(i)) data.append("savedAttachment", String(i));
    });
    files.forEach((file) => data.append("subjectResponseFiles", file));
    setBusy(true);
    try {
      if (send && signer) {
        await onSubmit(data);
        onClose();
        return;
      }
      if (!onSaveDraft) throw Error("Сохранение черновика недоступно");
      await onSaveDraft(data);
      setFiles([]);
      setRemoved([]);
      setSaved(true);
      if (send) {
        setError("Выберите подписанта");
        setPrint(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить ответ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      wide
      title={"Ответ на запрос в SAQ № " + (r.requestNumber || r.id)}
      onClose={() => !busy && onClose()}
    >
      <div
        className="request-modal-tabs"
        role="tablist"
        aria-label="Форма ответа"
      >
        {["Электронная форма", "Печатная форма"].map((name, i) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={print === !!i}
            className={print === !!i ? "active" : ""}
            onClick={() => setPrint(!!i)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="saq-reply">
        {f.revisionReason && <Notice tone="amber">{f.revisionReason}</Notice>}
        {f.transfer && (
          <Notice tone="amber">
            Запрос на перенаправлении. До решения принимающей стороны доступно
            сохранение черновика.
          </Notice>
        )}
        {print ? (
          <div className="request-print-preview">
            <SaqLetter
              text={text}
              signer={signer ? letterPerson(signer) : undefined}
              executor={executor}
            />
          </div>
        ) : (
          <fieldset disabled={busy} onChange={changed}>
            <label className="field">
              <span>
                Текст ответа <span className="required">*</span>
              </span>
              <textarea
                rows={8}
                aria-required="true"
                placeholder="Введите текст ответа"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <div>
              <input
                hidden
                ref={input}
                aria-label="Приложения"
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                onChange={(e) => {
                  const picked = Array.from(e.target.files || []);
                  setFiles((prev) => [...prev, ...picked]);
                  e.target.value = "";
                }}
              />
              <Button onClick={() => input.current?.click()}>
                Прикрепить файлы
              </Button>{" "}
              <span className="muted">Необязательно, до 2 МБ каждый</span>
              {savedFiles.map((file, i) =>
                removed.includes(i) ? null : (
                  <SaqAttachment
                    key={i}
                    name={file.name}
                    source={file.dataUrl}
                    remove={() => {
                      changed();
                      setRemoved([...removed, i]);
                    }}
                  />
                ),
              )}
              {files.map((file, i) => (
                <SaqAttachment
                  key={i}
                  name={file.name}
                  source={file}
                  remove={() => {
                    changed();
                    setFiles(files.filter((_, j) => i !== j));
                  }}
                />
              ))}
            </div>
            <div className="saq-reply-route">
              <div>
                {approvers.map((a, i) => (
                  <div className="kv-review-row" key={i}>
                    <label className="field">
                      <span>
                        Согласующий {approvers.length > 1 ? "№ " + (i + 1) : ""}
                      </span>
                      <select
                        value={a}
                        onChange={(e) =>
                          setApprovers(
                            approvers.map((v, j) =>
                              i === j ? e.target.value : v,
                            ),
                          )
                        }
                      >
                        <option value="">Выберите согласующего</option>
                        {possible
                          .filter((id) => id === a || !approvers.includes(id))
                          .map((id) => {
                            const p = letterPerson(id);
                            return (
                              <option key={id} value={id}>
                                {p.fullName} · {p.position} ·{" "}
                                {unitById(id)?.short || "ДВГА"}
                              </option>
                            );
                          })}
                      </select>
                    </label>
                    <Button
                      onClick={() => {
                        changed();
                        setApprovers(approvers.filter((_, j) => i !== j));
                      }}
                    >
                      Убрать
                    </Button>
                  </div>
                ))}
                {approvers.length < possible.length && (
                  <Button
                    disabled={approvers.includes("")}
                    onClick={() => {
                      changed();
                      setApprovers([...approvers, ""]);
                    }}
                  >
                    + Добавить согласующего
                  </Button>
                )}
                <small className="muted">
                  {approvers.length > 1
                    ? "Согласование в указанном порядке"
                    : "Согласование при необходимости"}
                </small>
              </div>
              <label className="field">
                <span>
                  Подписант <span className="required">*</span>
                </span>
                <select
                  value={signer}
                  aria-required="true"
                  onChange={(e) => setSigner(e.target.value)}
                >
                  <option value="">Выберите подписанта</option>
                  {signerIds.map((id) => (
                    <option key={id} value={id}>
                      {letterPerson(id).fullName}
                    </option>
                  ))}
                </select>
                <small className="muted">
                  {r.dvga
                    ? "Руководитель ДВГА"
                    : "Заместитель председателя КВГА"}
                </small>
              </label>
            </div>
          </fieldset>
        )}
        {saved && <Notice tone="green">Черновик ответа сохранён</Notice>}
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
      </div>
      <div className="dialog-actions">
        <Button disabled={busy} onClick={onClose}>
          Отмена
        </Button>
        <Button disabled={busy} onClick={() => submit(false)}>
          Сохранить черновик
        </Button>
        <Button
          primary
          disabled={busy || !!f.transfer}
          onClick={() => submit(true)}
        >
          {approvers.length
            ? "Направить на согласование"
            : "Направить на подписание"}
        </Button>
      </div>
    </Modal>
  );
}
