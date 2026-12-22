import { Button } from "../../../components/ui";
import {
  deputies,
  dvgaHead,
  letterPerson,
  staffOf,
  units,
  unitById,
} from "../services/authorityDirectory";
export function AuthorityReviewFields({
  dvga,
  owner,
  executor,
  approvers,
  signer,
  setApprovers,
  setSigner,
  changed,
}: {
  dvga: boolean;
  owner?: string;
  executor?: string;
  approvers: string[];
  signer: string;
  setApprovers: (value: string[]) => void;
  setSigner: (value: string) => void;
  changed: () => void;
}) {
  const signerIds = dvga ? [dvgaHead] : deputies;
  const possible = (
    dvga ? staffOf(dvgaHead).map((p) => p.id) : units.map((u) => u.id)
  )
    .filter((id) => id !== executor)
    .sort((a, b) => Number(b === owner) - Number(a === owner));
  return (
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
                    approvers.map((v, j) => (i === j ? e.target.value : v)),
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
          {dvga ? "Руководитель ДВГА" : "Заместитель председателя КВГА"}
        </small>
      </label>
    </div>
  );
}
