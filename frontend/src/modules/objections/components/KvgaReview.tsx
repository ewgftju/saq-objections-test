import { useState } from "react";
import { Button, Modal, Notice } from "../../../components/ui";
import type { Distribution } from "../services/kvga";
import {
  units,
  unitById,
  person,
  deputies,
} from "../services/authorityDirectory";

export function KvgaReview({
  flow,
  confirm,
  close,
}: {
  flow: Distribution;
  confirm: (approvers: string[], signer: string) => Promise<void>;
  close: () => void;
}) {
  const self = flow.owner === flow.executor;
  const [approvers, setApprovers] = useState<string[]>(
    self ? [] : [flow.owner!],
  );
  const [signer, setSigner] = useState(unitById(flow.owner)?.deputy || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const options = units.filter((u) => u.id !== flow.executor);
  return (
    <Modal
      title="Согласование и подписание ответа"
      onClose={() => !saving && close()}
    >
      <div className="kv-form">
        {self && (
          <Notice>
            Вы подготовили ответ как руководитель управления. Можно сразу
            направить его на подписание или выбрать другого руководителя для
            согласования.
          </Notice>
        )}
        {approvers.map((value, i) => (
          <div className="kv-review-row" key={i}>
            <label>
              Согласующий{approvers.length > 1 ? " № " + (i + 1) : ""}{" "}
              <span className="required">*</span>
              <select
                value={value}
                onChange={(e) =>
                  setApprovers(
                    approvers.map((id, j) => (i === j ? e.target.value : id)),
                  )
                }
              >
                <option value="">Выберите руководителя управления</option>
                {options
                  .filter((u) => u.id === value || !approvers.includes(u.id))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.head} · {u.short}
                    </option>
                  ))}
              </select>
            </label>
            {(self || approvers.length > 1) && (
              <Button
                onClick={() =>
                  setApprovers(approvers.filter((_, j) => j !== i))
                }
              >
                Убрать
              </Button>
            )}
          </div>
        ))}
        {approvers.length < options.length && (
          <button
            className="text-button"
            type="button"
            disabled={approvers.includes("")}
            onClick={() => setApprovers([...approvers, ""])}
          >
            + Добавить согласующего
          </button>
        )}
        {approvers.length > 1 && (
          <small>
            Ответ поступит руководителям по очереди в указанном порядке.
          </small>
        )}
        <label>
          Подписант <span className="required">*</span>
          <select value={signer} onChange={(e) => setSigner(e.target.value)}>
            {deputies.map((id) => (
              <option key={id} value={id}>
                {person(id)}
              </option>
            ))}
          </select>
          <small>Заместитель председателя КВГА</small>
        </label>
        {error && <Notice tone="red">{error}</Notice>}
        <div className="kv-actions">
          <Button disabled={saving} onClick={close}>
            Назад к ответу
          </Button>
          <Button
            primary
            disabled={saving || !signer || approvers.includes("")}
            onClick={async () => {
              try {
                setSaving(true);
                await confirm(approvers, signer);
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "Не удалось направить ответ",
                );
                setSaving(false);
              }
            }}
          >
            {approvers.length
              ? "Направить на согласование"
              : "Направить на подписание"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function draftAttachments(
  form: FormData,
  files: { name: string; dataUrl: string }[] = [],
) {
  return form
    .getAll("savedAttachment")
    .map((index) => files[Number(index)])
    .filter(Boolean);
}
