import { SaqAttachment } from "./SaqAttachment";
import { LetterPreview } from "./RecommendationPrint";
import { outgoingLetter,type RecommendationLetter } from "../services/recommendationLetters";
import { SaqResponseModal } from "./SaqResponseModal";
import { KvgaReview } from "./KvgaReview";
import { person } from "../services/authorityDirectory";
import { appealLanguage, selectedLanguages, pointText, certificatePointTitle, protocolPointTitle, certificateStatementSource, protocolStatementTranslation, LANGUAGE_LABELS } from "../services/documentLanguage";
import type { DocumentLanguage } from "../../../types";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Action, ObjectionCase, Role } from "../../../types";
import { Button, Modal, Notice } from "../../../components/ui";
import { actionForm, requiresConclusion, requiresMotivatedResponse } from "../formDefinitions";
import type { FormField, FormValues } from "../formDefinitions";
import { disputed, normalizeVoteChoice } from "../services/decisions";
import { certificateBasisForPoint, currentProtocolRows, protocolDavgaFromReason, replaceProtocolDavga, replaceProtocolApplicantArgument, missingAppealDavga, hasDavgaText } from "../services/protocolReason";
import { DocumentContent } from "./DocumentModal";
import { DEMO_USER } from "../../../config";
import { OUTCOMES } from "../../../data/constants";
import { downloadFile } from "../../../utils/download";

function appendixDocumentHtml(c: ObjectionCase, document: NonNullable<ObjectionCase["documents"][number]>) {
  const safeTitle = document.name.replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
  const content = renderToStaticMarkup(
    <DocumentContent
      c={c}
      kind="authority-response-appendix"
      document={document}
    />,
  );
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>${safeTitle}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px; font-family: "Times New Roman", serif; color: #111; background: #f0f5f7; }
  .print-document { max-width: 900px; min-height: 1120px; margin: 0 auto; padding: 70px 55px; background: #fff; }
  .appendix-template-number { margin: 0 0 24px; text-align: right; font-size: 16px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid #111; padding: 8px; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
  th { text-align: center; font-weight: 700; }
  th:first-child, td:first-child { width: 7%; text-align: center; }
  @media print { body { padding: 0; background: #fff; } .print-document { min-height: 0; padding: 20mm 15mm; } }
</style></head><body>${content}</body></html>`;
}

function finalResponsePrintHtml(
  c: ObjectionCase,
  finalResponseMajorityByPoint: Record<string, boolean>,
) {
  const content = renderToStaticMarkup(
    <DocumentContent
      c={c}
      kind="final-response"
      finalResponseMajorityByPoint={finalResponseMajorityByPoint}
    />,
  );
  return `<!doctype html>
<html lang="kk"><head><meta charset="utf-8"><title>Окончательный ответ</title>
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #111; font-family: "Times New Roman", Times, serif; font-size: 12pt; line-height: 1.35; }
  .print-document { min-height: 260mm; padding: 0; }
  .final-response-recipient { width: 54%; margin: 0 0 46px auto; }
  .final-response-recipient p { margin: 0 0 8px; }
  .final-response-body p { margin: 0 0 10px; text-align: justify; text-indent: 12mm; }
  .final-response-attachment-note { margin-top: 30px !important; text-indent: 0 !important; }
  .final-response-signature { display: grid; grid-template-columns: 1fr auto; gap: 26px; align-items: end; margin: 60px 0 35px; }
  .final-response-signature span { max-width: 320px; }
  .final-response-executor { font-size: 10pt; line-height: 1.25; }
  .final-response-appendix { break-before: page; page-break-before: always; }
  .final-response-appendix h2 { text-align: right; font-size: 14pt; font-style: italic; font-weight: 700; }
  .final-response-appendix-point { margin: 26px 0; }
  .final-response-point-title { font-weight: 700; }
  .final-response-point-reason, .final-response-point-decision { text-align: justify; text-indent: 12mm; }
  .final-response-point-decision { margin-top: 12px; }
</style></head><body>${content}</body></html>`;
}

export function Field({
  field,
  disabled = false,
  required = field.required,
}: {
  field: FormField;
  disabled?: boolean;
  required?: boolean;
}) {
  if (field.type === "heading")
    return <h3 className="form-section">{field.label}</h3>;
  if (field.type === "checkbox")
    return (
      <label className="checkbox-row">
        <input
          type="checkbox"
          name={field.name}
          defaultChecked={field.value === "on"}
          required={required}
          disabled={disabled}
        />
        <span>{field.label}</span>
      </label>
    );
  return (
    <label className="field">
      <span>
        {field.label}
        {required && <span className="required"> *</span>}
      </span>
      {field.type === "textarea" ? (
        <textarea
          name={field.name}
          defaultValue={field.value}
          placeholder={field.placeholder}
          required={required}
          disabled={disabled}
          readOnly={field.readOnly}
          rows={3}
        />
      ) : field.type === "select" ? (
        <select
          name={field.name}
          defaultValue={field.multiple ? [] : field.value}
          multiple={field.multiple}
          required={required}
          disabled={disabled}
        >
          {field.options?.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={field.type}
          name={field.name}
          defaultValue={field.value}
          placeholder={field.placeholder}
          min={field.min}
          max={field.max}
          required={required}
          disabled={disabled}
          readOnly={field.readOnly}
          step={field.type === "number" ? "any" : undefined}
        />
      )}
    </label>
  );
}

function ReviewArgument({ title, text }: { title: string; text: string }) {
  const [expanded, setExpanded] = useState(false);
  const limit = 500;
  const isLong = text.length > limit || text.split("\n").length > 8;
  const preview = text.split("\n").slice(0, 8).join("\n").slice(0, limit);
  return <div className="review-argument"><h4>{title}</h4><div className="review-argument-text">{text ? (isLong && !expanded ? `${preview}…` : text) : "—"}</div>{isLong && <button className="review-argument-expand" type="button" aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>{expanded ? "Свернуть" : "Показать полностью"}</button>}</div>;
}

function CertificateChangeReview({ c, fields }: { c: ObjectionCase; fields: FormField[] }) {
  const request = c.certificateChangeRequests?.at(-1);
  const date = fields.find(field => field.name === "date");
  const comment = fields.find(field => field.name === "reviewComment");
  return <div className="certificate-change-review">
    {date && <Field field={date} />}
    {request?.reason && <div className="certificate-change-reason"><b>Причина предложения</b><div>{request.reason}</div></div>}
    {request?.changes.map((change) => {
      const key = `${change.pointId}${change.language === "kk" ? "_kk" : ""}`;
      const before = fields.find(field => field.name === `before_${key}`);
      const decision = fields.find(field => field.name === `decision_${key}`);
      return <section className="certificate-change-card" key={key}>
        <h3>Пункт № {change.pointNumber} · {LANGUAGE_LABELS[change.language || "ru"]}</h3>
        <ReviewArgument title={before?.label || "Доводы в справке"} text={change.before} />
        <ReviewArgument title="Предлагаемые доводы" text={change.proposed} />
        {decision && <Field field={decision} />}
      </section>;
    })}
    {comment && <Field field={comment} />}
  </div>;
}

function RecommendationRecipientSelect({initialValue = ""}: {initialValue?:string}) {
  const options = ["Кабинет ДВГА", "Кабинет КВГА", "Кабинет Объекта", "Кабинет вышестоящего органа"];
  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = options.filter(option => option.toLocaleLowerCase("ru-RU").includes(value.toLocaleLowerCase("ru-RU").trim()));
  const choose = (option: string) => { setValue(option); setActive(0); inputRef.current?.focus(); setOpen(false); };
  return <div className="field">
    <span><label htmlFor="recommendation-saq-recipient">Кому направить рекомендацию <span className="required">*</span></label></span>
    <div className="recommendation-recipient-select" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <input id="recommendation-saq-recipient" ref={inputRef} name="recommendationSaqRecipient" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls="recommendation-saq-recipient-list" aria-activedescendant={open && matches[active] ? `recommendation-saq-option-${options.indexOf(matches[active])}` : undefined} value={value} placeholder="Начните вводить название кабинета" required
        onFocus={() => setOpen(true)} onChange={event => { setValue(event.currentTarget.value); setActive(0); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive(index => Math.min(index + (open ? 1 : 0), Math.max(matches.length - 1, 0))); }
          else if (event.key === "ArrowUp") { event.preventDefault(); setActive(index => Math.max(index - 1, 0)); }
          else if (event.key === "Enter" && open && matches[active]) { event.preventDefault(); choose(matches[active]); }
          else if (event.key === "Escape") setOpen(false);
        }} />
      <button className="recommendation-recipient-toggle" type="button" tabIndex={-1} aria-label="Показать список кабинетов" onMouseDown={event => event.preventDefault()} onClick={() => { inputRef.current?.focus(); setOpen(!open); }}>▾</button>
      {open && matches.length > 0 && <div className="recommendation-recipient-options" id="recommendation-saq-recipient-list" role="listbox">{matches.map((option, index) => <button type="button" role="option" id={`recommendation-saq-option-${options.indexOf(option)}`} aria-selected={index === active} key={option} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(option)}>{option}</button>)}</div>}
    </div>
    <small>Найдите получателя по названию кабинета SAQ.</small>
  </div>;
}

export function LanguageFields({ fields, primary, values, certificatePoints }: { fields: FormField[]; primary: DocumentLanguage; values: FormValues; certificatePoints?: ObjectionCase["issues"] }) {
  const languages = [...new Set(fields.flatMap(field => field.language ? [field.language] : []))];
  const [selected, setSelected] = useState<DocumentLanguage>(primary);
  const active = languages.includes(selected) ? selected : languages[0];
  const isFilled = (language: DocumentLanguage) => {
    const editable = fields.filter(field => field.language === language && !field.readOnly && field.type !== "heading");
    const required = editable.filter(field => field.required);
    const checked = required.length ? required : editable;
    return checked.length > 0 && checked.every(field => {
      const value = (values[field.name] ?? field.value ?? "").trim();
      return Boolean(value) && !/^[\s—–-]+$/u.test(value);
    });
  };
  return <>
    {fields.filter(field => !field.language).map(field => <Field key={field.name} field={{ ...field, value: field.readOnly ? field.value : values[field.name] ?? field.value }} />)}
    {languages.length > 0 && <div className="request-modal-tabs" role="tablist" aria-label="Язык заполнения">{languages.map(language => <button key={language} type="button" role="tab" aria-selected={active === language} className={active === language ? "active" : ""} onClick={() => setSelected(language)}>{LANGUAGE_LABELS[language]} · {isFilled(language) ? "Заполнено" : "Не заполнено"}</button>)}</div>}
    {languages.map(language => {
      const languageFields = fields.filter(field => field.language === language);
      const pointFields = (point: ObjectionCase["issues"][number]) => languageFields.filter(field => [
        `pointTitle_${language}_${point.id}`, `certificateArgumentTranslation_${language}_${point.id}`,
        `${language === "kk" ? "davgaArgumentsKk" : "davgaArguments"}_${point.id}`,
      ].includes(field.name));
      const groupedNames = new Set((certificatePoints || []).flatMap(point => pointFields(point).map(field => field.name)));
      const renderField = (field: FormField) => <Field key={field.name} field={{ ...field, value: field.readOnly ? field.value : values[field.name] ?? field.value }} />;
      return <div key={language} hidden={active !== language}>
        {languageFields.filter(field => !groupedNames.has(field.name)).map(renderField)}
        {certificatePoints?.map(point => {
          const group = pointFields(point);
          return group.length ? <section className="certificate-form-point" key={point.id} aria-label={`Пункт № ${point.number}`}><h4>Пункт № {point.number}</h4>{group.map(renderField)}</section> : null;
        })}
      </div>;
    })}
  </>;
}

function HearingSection({
  step,
  title,
  required = false,
  children,
  className = "",
}: {
  step: number;
  title: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`hearing-form-section ${className}`.trim()}>
      <div className="hearing-form-section-head">
        <span className="hearing-form-step" aria-hidden="true">
          {step}
        </span>
        <h3>
          {title}
          {required && <span className="required"> *</span>}
        </h3>
      </div>
      {children}
    </section>
  );
}

function HearingChoiceCards({
  field,
  value,
}: {
  field: FormField;
  value: string;
}) {
  const options = (field.options || []).filter(([optionValue]) => optionValue);
  return (
    <fieldset className="hearing-choice-field">
      <legend>
        {field.label}
        {field.required && <span className="required"> *</span>}
      </legend>
      <div className="hearing-choice-grid">
        {options.map(([optionValue, label]) => (
          <label
            key={optionValue}
            className={`hearing-choice-card${
              value === optionValue ? " selected" : ""
            }`}
          >
            <input
              type="radio"
              name={field.name}
              value={optionValue}
              checked={value === optionValue}
              onChange={() => undefined}
              required={field.required}
            />
            <span className="hearing-radio-mark" aria-hidden="true" />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function editableProtocolDavga(reason: string) {
  const value = protocolDavgaFromReason(reason);
  return hasDavgaText(value) ? value : "";
}

function ProtocolVotesFields({
  c,
  members,
  values,
  onReasonChange,
}: {
  c: ObjectionCase;
  members: Array<{ id: string; name: string }>;
  values: FormValues;
  onReasonChange: (name: string, value: string) => void;
}) {
  if (!members.length)
    return (
      <Notice>
        В последнем опросе о присутствии нет участников с ответом «Да».
      </Notice>
    );

  return (
    <>
      <h3 className="form-section">Участники заседания и результаты голосования</h3>
      <div className="table-scroll protocol-vote-entry-scroll">
        <table className="data-table protocol-vote-entry-table">
          <thead>
            <tr>
              <th>№</th>
              <th>Описание оспариваемого пункта</th>
              <th>Член АК</th>
              <th>Голос</th>
              <th>Доводы ДАВГА</th>
            </tr>
          </thead>
          <tbody>
            {disputed(c).flatMap((point) =>
              members.map((member, index) => {
                const voteName = `protocolVote_${point.id}_${member.id}`;
                const reasonName = `protocolDavga_${point.id}_${member.id}`;
                const vote = normalizeVoteChoice(values[voteName]);
                const certificateBasis = certificateBasisForPoint(c, point);
                const existing = currentProtocolRows(c)?.find((row) => row.pointId === point.id && row.memberId === member.id)?.edited ?? certificateBasis;
                const reason = values[reasonName] ?? editableProtocolDavga(existing);
                const fullReason = replaceProtocolDavga(existing, reason);
                return (
                  <tr key={`${point.id}-${member.id}`}>
                    <td>{index === 0 ? point.number : ""}</td>
                    <td>{index === 0 ? point.title : ""}</td>
                    <td>{member.name}</td>
                    <td>
                      <input type="hidden" name={voteName} value={values[voteName] || ""} />
                      {vote
                        ? OUTCOMES[vote]
                        : <span className="muted">Нет голоса</span>}
                    </td>
                    <td>
                      {selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).map(language => {
                        const name = `${language === "kk" ? "protocolDavgaKk" : "protocolDavga"}_${point.id}_${member.id}`;
                        const basis = language === "kk" ? certificateBasisForPoint(c, point, "kk") : certificateBasis;
                        const old = currentProtocolRows(c)?.find(row => row.pointId === point.id && row.memberId === member.id);
                        const prior = language === "kk" ? old?.editedKk ?? basis : old?.edited ?? basis;
                        const value = values[name] ?? editableProtocolDavga(prior);
                        return <label className="field" key={language}><span>{LANGUAGE_LABELS[language]}</span><input type="hidden" name={`${language === "kk" ? "protocolReasonKk" : "protocolReason"}_${point.id}_${member.id}`} value={replaceProtocolDavga(prior,value)} /><textarea name={name} value={value} rows={6} required aria-label={`Доводы ДАВГА: ${member.name}, пункт ${point.number} — ${LANGUAGE_LABELS[language]}`} onChange={event => onReasonChange(name,event.currentTarget.value)} /></label>;
                      })}
                      {fullReason !== certificateBasis && <small>Изменено</small>}
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function MeetingCertificateFields({
  c,
  values,
}: {
  c: ObjectionCase;
  values: FormValues;
}) {
  const savedPositions = new Map(
    (c.certificate?.memberPositions || []).map((position) => [
      `${position.pointId || "legacy"}_${position.id}`,
      position,
    ]),
  );
  if (!c.members.length)
    return (
      <Notice tone="amber">
        В последнем опросе о присутствии нет участников с ответом «Да».
      </Notice>
    );

  return (
    <>
      <h3 className="form-section">Результаты голосования участников заседания</h3>
      <p className="small muted">
        По каждому оспариваемому пункту отображаются электронные голоса. В
        колонке «Внести вручную» укажите результат только если член АК не
        может проголосовать самостоятельно в системе.
      </p>
      <div className="table-scroll">
        <table className="data-table meeting-certificate-table">
          <thead>
            <tr>
              <th>№</th>
              <th>Оспариваемый пункт</th>
              <th>Член АК</th>
              <th>Электронный результат</th>
              <th>Внести вручную</th>
              <th>Комментарий</th>
            </tr>
          </thead>
          <tbody>
            {disputed(c).flatMap((point) => c.members.map((member, index) => {
              const electronic = normalizeVoteChoice(c.votes?.[point.id]?.votes?.[member.id]);
              const saved = savedPositions.get(`${point.id}_${member.id}`) || savedPositions.get(`legacy_${member.id}`);
              const resultName = `meetingCertificateResult_${point.id}_${member.id}`;
              const commentName = `meetingCertificateComment_${point.id}_${member.id}`;
              const votedComment = c.votes?.[point.id]?.voteReasons?.[member.id] || "";
              const originalLanguage = c.votes?.[point.id]?.voteReasonLanguages?.[member.id] || appealLanguage(c);
              return (
                <tr key={`${point.id}-${member.id}`}>
                  <td>{index === 0 ? point.number : ""}</td>
                  <td>{index === 0 ? point.title : ""}</td>
                  <td>{member.name}</td>
                  <td>{electronic ? OUTCOMES[electronic] : <span className="muted">Нет голоса</span>}</td>
                  <td><select name={resultName} defaultValue={values[resultName] || ""}><option value="">Не изменять</option>{Object.entries(OUTCOMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
                  <td>{(c.certificate?.languages || [appealLanguage(c)]).map(language => { const name = language === "ru" ? commentName : `meetingCertificateCommentKk_${point.id}_${member.id}`; const existing = language === "ru" ? saved?.comment : saved?.commentKk; return <label className="field" key={language}><span>{LANGUAGE_LABELS[language]}</span><textarea name={name} defaultValue={values[name] ?? existing ?? (language === originalLanguage ? votedComment : "")} rows={3} aria-label={`Комментарий ${member.name} по пункту ${point.number} — ${LANGUAGE_LABELS[language]}`} /></label>; })}</td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function ActionModal(props: Parameters<typeof StandardActionModal>[0]) {
  if (props.action==="subject-response" && (props.role==="kvga" || props.role==="dvga")) {
    const request=props.c.requests.find(r=>r.id===props.requestId);
    if (!request || request.template!=="other" || !request[props.role]?.executor) return null;
    return <SaqResponseModal request={request} onSubmit={props.onSubmit} onSaveDraft={props.onSaveDraft} onClose={props.onClose}/>;
  }
  return <StandardActionModal {...props}/>;
}
function StandardActionModal({
  action,
  c,
  date,
  role,
  requestId,
  commissionMemberId,
  onSubmit,
  onSaveDraft,
  onClose,
}: {
  action: Action;
  c: ObjectionCase;
  date: string;
  role: Role;
  /** Предварительно выбранный запрос, для которого фиксируется ответ. */
  requestId?: string;
  /** The AK member currently using the Appeals Commission cabinet. */
  commissionMemberId?: string;
  onSubmit: (form: FormData) => void | Promise<void>;
  onSaveDraft?: (form: FormData) => void | Promise<void>;
  onClose: () => void;
}) {
  const kvRequest=(role==="kvga"||role==="dvga") && action==="fill-request-response" ? c.requests.find(r=>r.id===requestId) : undefined;
  const kv=kvRequest?.kvga;
  const [reviewForm,setReviewForm]=useState<FormData>();
  const [removedFiles,setRemovedFiles]=useState<number[]>([]);
  const [certificateRevisionAtOpen] = useState(c.certificateRevision ?? 0);
  const [pendingCertificateRequestAtOpen] = useState(() => {
    const request = c.certificateChangeRequests?.at(-1);
    return request?.status === "pending" ? request.proposedAt : undefined;
  });
  const missingRequiredDavga = action === "create-decision-project" ? missingAppealDavga(c, "decision-project") : action === "deliver" && requiresMotivatedResponse(c) ? missingAppealDavga(c, "motivated-response") : [];
  const [values, setValues] = useState<FormValues>(() => {
    if (action === "request" || action === "request-saq")
      return { ...(c.requestDrafts?.[action]?.values || {}) };
    if (action === "fill-request-response") return { ...(c.requests.find(request => !request.responded && !request.cancelled && request.sent && request.template !== "other" && /ДВГА|КВГА/.test(request.recipient) && (role !== "dvga" && role !== "kvga" || request.recipient.includes(role === "kvga" ? "КВГА" : "ДВГА")))?.responseDraft?.values || {}) };
    if (action === "analysis") return { ...(c.analysisDraft?.values || {}) };
    if (action === "fill-meeting-certificate") return {};
    if (action === "edit-certificate")
      return Object.fromEntries(
        disputed(c).map((point) => [
          `certificateDavga_${point.id}`,
          c.certificate?.davgaArgumentsByPoint?.[point.id] ||
            c.certificate?.davgaArguments ||
            "",
        ]),
      );
    if (action !== "vote") return {};
    return Object.fromEntries([
      ...c.members.map((member, index) => [
        `protocolMember_${member.id.replace("protocol-member-", "") || index + 1}`,
        member.name,
      ]),
      ...disputed(c).flatMap((point) =>
        c.members.flatMap((member) => [
          [
            `protocolVote_${point.id}_${member.id}`,
            normalizeVoteChoice(c.votes?.[point.id]?.votes?.[member.id]),
          ],
          [`protocolDavgaKk_${point.id}_${member.id}`, editableProtocolDavga(currentProtocolRows(c)?.find(row => row.pointId === point.id && row.memberId === member.id)?.editedKk ?? certificateBasisForPoint(c, point, "kk"))],
          [
            `protocolDavga_${point.id}_${member.id}`,
            editableProtocolDavga(currentProtocolRows(c)?.find((row) => row.pointId === point.id && row.memberId === member.id)?.edited ?? certificateBasisForPoint(c, point)),
          ],
        ]),
      ),
    ]);
  });
  const documentLanguages = action === "fill-request-response" ? ["ru", "kk"] as DocumentLanguage[] : ["analysis", "vote", "fill-meeting-certificate", "edit-certificate"].includes(action) ? selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])) : [appealLanguage(c)];
  const [previewLanguage, setPreviewLanguage] = useState<DocumentLanguage>(appealLanguage(c));
  const activePreviewLanguage = documentLanguages.includes(previewLanguage) ? previewLanguage : documentLanguages[0];
  const previewLanguageTabs = <div className="request-modal-tabs" role="tablist" aria-label="Язык печатной формы">{documentLanguages.map(language => <button key={language} type="button" role="tab" aria-selected={activePreviewLanguage === language} className={activePreviewLanguage === language ? "active" : ""} onClick={() => setPreviewLanguage(language)}>{LANGUAGE_LABELS[language]}</button>)}</div>;
  const previewCase = { ...c, statementTranslations: ["analysis", "vote"].includes(action) && c.appealType === "Заявление" ? { ...(action === "vote" ? certificateStatementSource(c).translations : c.statementTranslations), ...Object.fromEntries(documentLanguages.filter(language => language !== appealLanguage(c)).map(language => [language, action === "vote" ? certificateStatementSource(c).translations?.[language] || values[`statementTranslation_${language}`] || protocolStatementTranslation(c, language) : values[`statementTranslation_${language}`] ?? c.statementTranslations?.[language] ?? ""])) } : c.statementTranslations, request: action === "vote" && c.appealType === "Заявление" ? certificateStatementSource(c).request : c.request, agendaDetails: c.agendaDetails && action === "analysis" ? { ...c.agendaDetails, procurementSubjectTranslations: { ...c.agendaDetails.procurementSubjectTranslations, ...Object.fromEntries(documentLanguages.filter(language => values[`procurementSubject_${language}`] !== undefined).map(language => [language, values[`procurementSubject_${language}`]])) } } : c.agendaDetails, issues: c.issues.map(point => ({ ...point, certificateArgumentTranslations: action === "analysis" ? { ...point.certificateArgumentTranslations, ...Object.fromEntries(documentLanguages.filter(language => language !== appealLanguage(c) && values[`certificateArgumentTranslation_${language}_${point.id}`] !== undefined).map(language => [language, values[`certificateArgumentTranslation_${language}_${point.id}`]])) } : point.certificateArgumentTranslations, translations: { ...point.translations, ...Object.fromEntries(documentLanguages.map(language => [language, { ...point.translations?.[language], title: action === "vote" ? (certificatePointTitle(c, point, language) || values[`pointTitle_${language}_${point.id}`] || protocolPointTitle(c, point, language) || "") : values[`pointTitle_${language}_${point.id}`] ?? pointText(c, point, "title", language) }])) } })) };
  if (action === "vote") previewCase.issues = previewCase.issues.map(point => ({ ...point, protocolArgumentTranslations: { ...point.protocolArgumentTranslations, ...Object.fromEntries(documentLanguages.filter(language => values[`protocolArgumentTranslation_${language}_${point.id}`] !== undefined).map(language => [language, values[`protocolArgumentTranslation_${language}_${point.id}`]])) } }));
  if (action === "request" && c.appealType === "Заявление" && values.statementTranslation_kk !== undefined) previewCase.statementTranslations = { ...c.statementTranslations, kk: values.statementTranslation_kk };
  if (["request", "vote"].includes(action) && c.appealType === "Жалоба на действие/бездействие" && c.agendaDetails && values.procurementSubject_kk !== undefined) previewCase.agendaDetails = { ...c.agendaDetails, procurementSubjectTranslations: { ...c.agendaDetails.procurementSubjectTranslations, kk: values.procurementSubject_kk } };
  const applicantNameDocumentKind = action === "request" ? "request" : action === "analysis" ? "certificate" : action === "vote" ? "protocol" : action === "create-decision-project" ? "decision-project" : action === "deliver" ? "final-response" : undefined;
  if (applicantNameDocumentKind) previewCase.documentApplicantNames = { ...c.documentApplicantNames, [applicantNameDocumentKind]: Object.fromEntries((["ru", "kk"] as const).filter(lang => values[`documentApplicantName_${lang}`] !== undefined).map(lang => [lang, values[`documentApplicantName_${lang}`]])) };
  previewCase.orgTranslations = { ...c.orgTranslations, ...Object.fromEntries((["ru", "kk"] as const).filter(language => values[`applicantName_${language}`] !== undefined).map(language => [language, values[`applicantName_${language}`]])) };
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const isRecommendation = action === "send-recommendations";
  const savedRecommendation = isRecommendation ? c.recommendationDraft : undefined;
  const savedFields = savedRecommendation?.values;
  const [removedRecommendationFile,setRemovedRecommendationFile] = useState(false);
  const [recommendationPreview,setRecommendationPreview]=useState<RecommendationLetter>();
  const [requestAttachments, setRequestAttachments] = useState<File[]>([]);
  const [conclusionFiles, setConclusionFiles] = useState<File[]>([]);
  const [recommendationChannel, setRecommendationChannel] = useState<
    "saq" | "external"
  >(savedFields?.recommendationChannel==="external"?"external":"saq");
  const [requestTab, setRequestTab] = useState<"form" | "print">("form");
  const definition = actionForm(action, c, date, values, role);
  const activeCommissionVoter = commissionMemberId
    ? c.members.find((member) => member.id === commissionMemberId)
    : undefined;
  const isRequest = action === "request" || action === "request-saq";
  const isAnalysis = action === "analysis";
  const isOtherRequest = action === "request-saq";
  const requestDeadline =
    values.deadline ||
    definition.fields.find((field) => field.name === "deadline")?.value ||
    `${date}T18:00`;
  const requestRecipient =
    values.recipient?.trim() ||
    definition.fields
      .find((field) => field.name === "saqRecipient")
      ?.options?.find(([value]) => value === values.saqRecipient)?.[1] ||
    "";
  const requestExecutor =
    values.executor ||
    definition.fields.find((field) => field.name === "executor")?.value ||
    DEMO_USER.fullName;
  const customRequestText =
    isOtherRequest ? values.customRequestText ?? "" : undefined;
  const protocolMembers = c.members;
  const recommendationTextField = definition.fields.find(
    (field) => field.name === "recommendationText",
  );
  const recommendationDueDateField = definition.fields.find(
    (field) => field.name === "recommendationDueDate",
  );
  const authorityRequestForResponse = c.requests.find(
    (request) =>
      !request.responded &&
      !request.cancelled &&
      Boolean(request.sent) &&
      request.template !== "other" &&
      (request.template === "dvga" ||
        request.recipient.toUpperCase().includes("ДВГА") ||
        request.recipient.toUpperCase().includes("КВГА")) &&
      (role !== "dvga" && role !== "kvga" ||
        (role === "kvga"
          ? request.recipient.toUpperCase().includes("КВГА")
          : request.recipient.toUpperCase().includes("ДВГА"))),
  );
  const isAuthorityRequest = (request: ObjectionCase["requests"][number]) =>
    request.template === "dvga" ||
    request.recipient.toUpperCase().includes("ДВГА") ||
    request.recipient.toUpperCase().includes("КВГА");
  const saqResponsesForConfirmation = c.requests.filter(
    (request) =>
      (isAuthorityRequest(request) && Boolean(request.responseSigned)) ||
      (request.saqRecipient === "subject" && Boolean(request.responded)),
  );
  const responseAppendix = (request: ObjectionCase["requests"][number]) =>
    c.documents.find(
      (document) =>
        document.kind === "authority-response-appendix" && document.requestId === request.id,
    ) ||
    c.documents.find(
      (document) => document.kind === "request-appendix" && document.requestId === request.id,
    );
  const responseFiles = (request: ObjectionCase["requests"][number]) =>
    c.documents.filter(
      (document) =>
        document.requestId === request.id &&
        (document.kind === "authority-response-attachment" ||
          document.kind === "subject-response-attachment"),
    );
  const hasPendingExternalResponse = c.requests.some(
    (request) =>
      !isAuthorityRequest(request) &&
      request.saqRecipient !== "subject" &&
      !request.responded,
  );
  const responseStatus = (request: ObjectionCase["requests"][number]) => {
    if (request.confirmed) return "Получен и зафиксирован";
    if (request.saqRecipient === "subject" && request.responded)
      return "Поступил — ждёт фиксации";
    if (isAuthorityRequest(request) && request.responseSigned)
      return "Поступил — ждёт фиксации";
    if (isAuthorityRequest(request) && request.responded)
      return "Ответ готовится в ДВГА/КВГА";
    return "Ожидается ответ";
  };
  const openAppendix = (appendix: NonNullable<ObjectionCase["documents"][number]>) => {
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Не удалось открыть приложение. Разрешите всплывающие окна в браузере.");
      return;
    }
    popup.document.write(appendixDocumentHtml(c, appendix));
    popup.document.close();
  };
  const downloadAppendix = (appendix: NonNullable<ObjectionCase["documents"][number]>) => {
    downloadFile(
      `${c.id}-${appendix.name}.html`,
      appendixDocumentHtml(c, appendix),
      "text/html;charset=utf-8",
    );
  };
  const printFinalResponse = () => {
    const finalResponseMajorityByPoint = Object.fromEntries(
      disputed(c).map((point) => [
        point.id,
        Object.hasOwn(values, `finalResponseMajority_${point.id}`)
          ? values[`finalResponseMajority_${point.id}`] === "on"
          : Boolean(point.finalDecisionByMajority),
      ]),
    );
    const popup = window.open("", "_blank");
    if (!popup) {
      setError(
        "Браузер заблокировал окно печати. Разрешите всплывающие окна и повторите попытку.",
      );
      return;
    }
    popup.document.write(finalResponsePrintHtml(c, finalResponseMajorityByPoint));
    popup.document.close();
    popup.focus();
    popup.print();
  };
  const isComplaintOrStatementHearingAction =
    action === "hearing-after-decision-project" &&
    ((c.appealType || "").trim().startsWith("Жалоба") ||
      (c.appealType || "").trim() === "Заявление");
  const hearingDateField = definition.fields.find(
    (field) => field.name === "date",
  );
  const hearingArgumentsPresenceField = definition.fields.find(
    (field) => field.name === "hearingArgumentsPresence",
  );
  const hearingOutcomeField = definition.fields.find(
    (field) => field.name === "hearingOutcome",
  );
  const hearingPointFields = definition.fields.filter((field) =>
    field.name.startsWith("additionalArgumentPoint_"),
  );
  const hearingArgumentFields = new Map(
    definition.fields
      .filter(
        (field) =>
          field.name.startsWith("additionalArgument_") &&
          !field.name.startsWith("additionalArgumentPoint_"),
      )
      .map((field) => [field.name.replace("additionalArgument_", ""), field]),
  );
  const hearingReasonField = definition.fields.find(
    (field) =>
      field.name === "additionalRequestReason" || field.name === "noRequestReason",
  );
  return (
    <Modal
      title={kv ? "Ответ КВГА на запрос № "+(kvRequest?.requestNumber||kvRequest?.id) : definition.title}
      onClose={onClose}
      wide={
        action === "send-recommendations" ||
        action === "vote" ||
        isRequest ||
        action === "fill-request-response" ||
        action === "analysis" ||
        action === "edit-certificate" ||
        action === "fill-meeting-certificate" ||
        action === "position" ||
        action === "subject-response" ||
        action === "request-other" ||
        action === "deliver" ||
        action === "create-decision-project" ||
        action === "record-decision-project-delivery" ||
        action === "record-final-response-delivery" ||
        action === "submit-decision-project-comment" ||
        action === "record-external-decision-project-comment" ||
        action === "hearing-after-decision-project"
      }
    >
      <form
        ref={formRef}
        onInvalidCapture={()=>{if(action==="send-recommendations")setRequestTab("form")}}
        noValidate={definition.fields.some(field => field.language) || action === "vote"}
        onChange={(event) => {
          const form = event.currentTarget;
          if(isRecommendation)setSavedMessage("");
          const next = Object.fromEntries(
            [...new FormData(form).entries()].map(([key, value]) => [
              key,
              String(value),
            ]),
          );
          form
            .querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
            .forEach((input) => {
              next[input.name] = input.checked ? "on" : "";
            });
          setValues(current => ({ ...current, ...next }));
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            setSaving(true);
            const form = new FormData(event.currentTarget);
            requestAttachments.forEach((file) =>
              form.append("requestAttachments", file),
            );
            conclusionFiles.forEach((file) => form.append("conclusionFiles", file));
            if(kv){
              if(kv.transfer) throw Error("Дождитесь решения о перенаправлении запроса.");
              if(action==="fill-request-response") for(const [key,label] of form.entries()){
                if(/^authority(Finding|Response)(Kk)?_/.test(key) && !String(label).trim()){
                  const name=definition.fields.find(f=>f.name===key)?.label;
                  throw Error("Заполните поле «"+name+"».");
                }
              }
              setError("");setReviewForm(form);return;
            }
            await onSubmit(form);
            onClose();
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Не удалось сохранить действие",
            );
          } finally {
            setSaving(false);
          }
        }}
      >
        {isRequest ? (
          <>
            <div className="request-modal-details">
              <div>
                <span>Исполнитель</span>
                <b>{requestExecutor}</b>
              </div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div
              className="request-modal-tabs"
              role="tablist"
              aria-label="Режим формирования запроса"
            >
              <button
                type="button"
                className={requestTab === "form" ? "active" : ""}
                onClick={() => setRequestTab("form")}
              >
                Электронная форма
              </button>
              <button
                type="button"
                className={requestTab === "print" ? "active" : ""}
                onClick={() => setRequestTab("print")}
              >
                Печатная форма
              </button>
            </div>
            <div hidden={requestTab !== "form"} className="form-grid">
              {definition.fields.map((field) => {
                const isOtherRecipient = isOtherRequest && field.name === "recipient";
                const isSaqRecipient = isOtherRequest && field.name === "saqRecipient";
                const disabled =
                  (isOtherRecipient && Boolean(values.saqRecipient)) ||
                  (isSaqRecipient && Boolean(values.recipient?.trim()));
                return (
                  <Field
                    key={field.name}
                    field={field}
                    disabled={disabled}
                    required={disabled ? false : field.required}
                  />
                );
              })}
              <label className="field request-attachments-field">
                <span>Вложить приложения</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                  multiple
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files || []);
                    if (files.length)
                      setRequestAttachments((current) => [...current, ...files]);
                    event.currentTarget.value = "";
                  }}
                />
                <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
                {requestAttachments.length > 0 && (
                  <div className="request-attachments-list">
                    {requestAttachments.map((file, index) => (
                      <div key={`${file.name}-${index}`}>
                        <span>{file.name}</span>
                        <Button
                          type="button"
                          onClick={() =>
                            setRequestAttachments((current) =>
                              current.filter((_, itemIndex) => itemIndex !== index),
                            )
                          }
                        >
                          Удалить
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </label>
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind="request"
                requestPreview={{
                  recipient: requestRecipient,
                  deadline: requestDeadline,
                  customText: customRequestText,
                  template: isOtherRequest ? "other" : "dvga",
                  author: requestExecutor,
                }}
              />
            </div>
          </>
        ) : action === "request-other" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="form-grid">
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
            </div>
            <label className="field request-attachments-field">
              <span>Вложить документ</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files || []);
                  if (files.length)
                    setRequestAttachments((current) => [...current, ...files]);
                  event.currentTarget.value = "";
                }}
              />
              <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
              {requestAttachments.length > 0 && (
                <div className="request-attachments-list">
                  {requestAttachments.map((file, index) => (
                    <div key={`${file.name}-${index}`}>
                      <span>{file.name}</span>
                      <Button
                        type="button"
                        onClick={() =>
                          setRequestAttachments((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index),
                          )
                        }
                      >
                        Удалить
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </label>
          </>
        ) : action === "deliver" && requiresConclusion(c) ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="form-grid">
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
            </div>
            <label className="field request-attachments-field">
              <span>Документ заключения <span className="required">*</span></span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                multiple
                required={!conclusionFiles.length}
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files || []);
                  if (files.length) setConclusionFiles((current) => [...current, ...files]);
                  event.currentTarget.value = "";
                }}
              />
              {conclusionFiles.length > 0 && (
                <div className="request-attachments-list">
                  {conclusionFiles.map((file, index) => (
                    <div key={`${file.name}-${index}`}>
                      <span>{file.name}</span>
                      <Button type="button" onClick={() => setConclusionFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
                        Удалить
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </label>
          </>
        ) : action === "send-recommendations" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            {recommendationChannel==="saq" && <div className="request-modal-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={requestTab==="form"} className={requestTab==="form"?"active":""} onClick={()=>setRequestTab("form")}>Реквизиты</button>
              <button type="button" role="tab" aria-selected={requestTab==="print"} className={requestTab==="print"?"active":""} onClick={()=>{
                if(!formRef.current)return;
                const form=new FormData(formRef.current);
                setRecommendationPreview(outgoingLetter(c,String(form.get("recommendationSaqRecipient")||""),String(form.get("recommendationText")||"")));
                setRequestTab("print");
              }}>Печатная форма</button>
            </div>}
            {requestTab==="print" && recommendationPreview && <LetterPreview letter={recommendationPreview}/>}
            <div hidden={requestTab==="print"}>
            <div className="form-grid">
              <label className="field">
                <span>
                  Способ направления <span className="required">*</span>
                </span>
                <select
                  name="recommendationChannel"
                  value={recommendationChannel}
                  onChange={(event) =>
                    setRecommendationChannel(
                      event.currentTarget.value === "external" ? "external" : "saq",
                    )
                  }
                >
                  <option value="saq">В кабинет SAQ</option>
                  <option value="external">Через другую систему</option>
                </select>
              </label>
              {recommendationChannel === "saq" ? (
                <RecommendationRecipientSelect initialValue={savedFields?.recommendationSaqRecipient} />
              ) : (
                <>
                  <label className="field">
                    <span>
                      Кому направлена рекомендация <span className="required">*</span>
                    </span>
                    <input name="recommendationExternalRecipient" defaultValue={savedFields?.recommendationExternalRecipient} required />
                  </label>
                  <label className="field">
                    <span>
                      Способ отправки <span className="required">*</span>
                    </span>
                    <select name="recommendationDeliveryPath" required defaultValue={savedFields?.recommendationDeliveryPath ?? ""}>
                      <option value="" disabled>Выберите способ</option>
                      <option value="E-Otinish">E-Otinish</option>
                      <option value="СЭД">СЭД</option>
                      <option value="Портал / цифровая система">Портал / цифровая система</option>
                      <option value="Почтовая связь">Почтовая связь</option>
                      <option value="Вручение нарочно">Вручение нарочно</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>
                      Номер направления <span className="required">*</span>
                    </span>
                    <input name="recommendationRegistrationNumber" defaultValue={savedFields?.recommendationRegistrationNumber} required />
                  </label>
                  <label className="field">
                    <span>
                      Дата направления рекомендации <span className="required">*</span>
                    </span>
                    <input name="recommendationSentAt" type="date" defaultValue={savedFields?.recommendationSentAt ?? date} required />
                  </label>
                </>
              )}
              <label className="field">
                <span>
                  Срок исполнения рекомендации <span className="required">*</span>
                </span>
                <input
                  name="recommendationDueDate"
                  type="date"
                  defaultValue={savedFields?.recommendationDueDate ?? recommendationDueDateField?.value ?? ""}
                  required
                />
              </label>
            </div>
            {recommendationTextField && <Field field={{...recommendationTextField,value:savedFields?.recommendationText ?? recommendationTextField.value}} />}
            {savedRecommendation?.attachment && !removedRecommendationFile ? (
              <div className="field">
                <span>Приложение к рекомендации</span>
                <input type="hidden" name="keepRecommendationFile" value="1" />
                <SaqAttachment name={savedRecommendation.attachment.name} source={savedRecommendation.attachment.dataUrl}
                  remove={()=>{setRemovedRecommendationFile(true);setSavedMessage("")}} />
              </div>
            ) : <label className="field">
              <span>Вложить файл</span>
              <input
                type="file"
                name="recommendationFiles"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
              />
              <small>Необязательное вложение до 2 МБ.</small>
            </label>}
            </div>
          </>
        ) : action === "record-final-response-delivery" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="form-grid">
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
            </div>
            <label className="field request-attachments-field">
              <span>
                Файл-подтверждение отправки <span className="required">*</span>
              </span>
              <input
                type="file"
                name="finalResponseDeliveryFiles"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                multiple
                required
              />
              <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
            </label>
          </>
        ) : action === "deliver" || action === "create-decision-project" ? (
          <>
            {(action === "create-decision-project" || (action === "deliver" && requiresMotivatedResponse(c))) && <input type="hidden" name="certificateRevisionAtOpen" value={certificateRevisionAtOpen} />}
            {missingRequiredDavga.length > 0 && <Notice tone="amber">Нет согласованных доводов ДАВГА на языке обращения ({LANGUAGE_LABELS[appealLanguage(c)]}) по пунктам: {missingRequiredDavga.map(point => point.number).join(", ")}. {pendingCertificateRequestAtOpen ? "Предложение ожидает решения директора ДАВГА." : "Предложите перевод директору ДАВГА и дождитесь принятия."}</Notice>}
            {(action === "create-decision-project" || (action === "deliver" && requiresMotivatedResponse(c))) && pendingCertificateRequestAtOpen && missingRequiredDavga.length === 0 && <>
              <input type="hidden" name="withdrawCertificateProposal" value={pendingCertificateRequestAtOpen} />
              <Notice>Предложение ещё не рассмотрено директором ДАВГА. При формировании {action === "deliver" ? "мотивированного ответа" : "проекта решения"} предложение будет отозвано, а в приложение подтянутся текущие доводы для документа.</Notice>
            </>}
            <p>Язык документа: <b>{LANGUAGE_LABELS[appealLanguage(c)]}</b></p>
            <div className="request-modal-details">
              <div><span>Автор</span><b>{c.assignee === "Не назначен" ? DEMO_USER.fullName : c.assignee}</b></div>
              <div><span>Печатная форма</span><b>{action === "create-decision-project" ? "Проект решения и приложение" : (c.appealType || "").trim().startsWith("Жалоба") || c.appealType === "Заявление" || c.appealType === "Возражение на аудиторский отчет" || c.appealType === "Возражение на аудиторский отчёт" ? "Мотивированный ответ и приложение" : "Окончательный ответ и приложение"}</b></div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="request-modal-tabs" role="tablist">
              <button type="button" className={requestTab === "form" ? "active" : ""} onClick={() => setRequestTab("form")}>Реквизиты</button>
              <button type="button" className={requestTab === "print" ? "active" : ""} onClick={() => setRequestTab("print")}>Печатная форма</button>
            </div>
            <div hidden={requestTab !== "form"} className="form-grid">
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
              {action === "deliver" && !requiresMotivatedResponse(c) && disputed(c).length > 0 && (
                <div className="field wide">
                  <span>
                    Итоговый результат по оспариваемым пунктам
                  </span>
                  {disputed(c).map((point) => {
                    const checked = Object.hasOwn(
                      values,
                      `finalResponseMajority_${point.id}`,
                    )
                      ? values[`finalResponseMajority_${point.id}`] === "on"
                      : Boolean(point.finalDecisionByMajority);
                    return (
                      <label className="checkbox-row" key={point.id}>
                        <input
                          type="checkbox"
                          name={`finalResponseMajority_${point.id}`}
                          defaultChecked={checked}
                        />
                        <span>По п. {point.number} — с большинством голосов</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {action === "deliver" && (
                <div className="actions request-print-actions">
                  <Button type="button" primary onClick={printFinalResponse}>
                    Печать / PDF
                  </Button>
                </div>
              )}
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind={
                  action === "create-decision-project"
                    ? "decision-project"
                    : "final-response"
                }
                finalResponseMajorityByPoint={Object.fromEntries(
                  disputed(c).map((point) => [
                    point.id,
                    Object.hasOwn(values, `finalResponseMajority_${point.id}`)
                      ? values[`finalResponseMajority_${point.id}`] === "on"
                      : Boolean(point.finalDecisionByMajority),
                  ]),
                )}
              />
            </div>
          </>
        ) : action === "fill-request-response" ? (
          <>
            <div className="request-modal-details">
              <div>
                <span>{kv?"Исполнитель":"Автор"}</span>
                <b>{kv?person(kv.executor):"ДВГА/КВГА"}</b>
              </div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="request-modal-tabs" role="tablist">
              <button
                type="button"
                className={requestTab === "form" ? "active" : ""}
                onClick={() => setRequestTab("form")}
              >
                Электронная форма
              </button>
              <button
                type="button"
                className={requestTab === "print" ? "active" : ""}
                onClick={() => setRequestTab("print")}
              >
                Печатная форма
              </button>
            </div>
            <div hidden={requestTab !== "form"}>
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
              <label className="field">
                <span>Подтверждающие документы</span>
                <input
                  type="file"
                  name="responseFiles"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                  multiple
                />
                <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
              </label>
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind="authority-response-appendix"
                requestPreview={kvRequest}
                appendixRecipient={kvRequest?.recipient || authorityRequestForResponse?.recipient}
                appendixFindingPreview={Object.fromEntries(
                  disputed(c).map((point) => [
                    point.id,
                    values[`${activePreviewLanguage === "kk" ? "authorityFindingKk" : "authorityFinding"}_${point.id}`] ??
                      definition.fields.find((field) => field.name === `${activePreviewLanguage === "kk" ? "authorityFindingKk" : "authorityFinding"}_${point.id}`)?.value ??
                      "",
                  ]),
                )}
                appendixPreview={Object.fromEntries(
                  disputed(c).map((point) => [
                    point.id,
                    values[`${activePreviewLanguage === "kk" ? "authorityResponseKk" : "authorityResponse"}_${point.id}`] ||
                      (activePreviewLanguage === "kk" ? authorityRequestForResponse?.authorityResponsesKk : authorityRequestForResponse?.authorityResponses)?.[point.id]?.response ||
                      "",
                  ]),
                )}
              />
            </div>
          </>
        ) : action === "analysis" ? (
          <>
            <div className="request-modal-details">
              <div>
                <span>Автор</span>
                <b>Исполнитель ДАВГА</b>
              </div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="request-modal-tabs" role="tablist">
              <button
                type="button"
                className={requestTab === "form" ? "active" : ""}
                onClick={() => setRequestTab("form")}
              >
                Электронная форма
              </button>
              <button
                type="button"
                className={requestTab === "print" ? "active" : ""}
                onClick={() => setRequestTab("print")}
              >
                Печатная форма
              </button>
            </div>
            <div hidden={requestTab !== "form"}>
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} certificatePoints={disputed(c)} />
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind="certificate"
                certificatePreview={{
                  davgaArguments: "",
                  davgaArgumentsByPoint: Object.fromEntries(
                    disputed(c).map((point) => [
                      point.id,
                      values[`davgaArguments_${point.id}`] ?? c.certificate?.davgaArgumentsByPoint?.[point.id] ?? "",
                    ]),
                  ),
                  davgaArgumentsByPointKk: Object.fromEntries(disputed(c).map(point => [point.id, values[`davgaArgumentsKk_${point.id}`] ?? c.certificate?.davgaArgumentsByPointKk?.[point.id] ?? ""])),
                  languages: documentLanguages,
                  memberPositions: [],
                }}
              />
            </div>
          </>
        ) : action === "edit-certificate" ? (
          <>
            <div className="request-modal-details">
              <div>
                <span>Автор</span>
                <b>{c.assignee === "Не назначен" ? DEMO_USER.fullName : c.assignee}</b>
              </div>
              <div>
                <span>Печатная форма</span>
                <b>Новая версия справки</b>
              </div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="request-modal-tabs" role="tablist">
              <button
                type="button"
                className={requestTab === "form" ? "active" : ""}
                onClick={() => setRequestTab("form")}
              >
                Электронная форма
              </button>
              <button
                type="button"
                className={requestTab === "print" ? "active" : ""}
                onClick={() => setRequestTab("print")}
              >
                Печатная форма
              </button>
            </div>
            <div hidden={requestTab !== "form"}>
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind="certificate"
                certificatePreview={{
                  davgaArguments:
                    disputed(c)
                      .map((point) => values[`certificateDavga_${point.id}`])
                      .find(Boolean) ||
                    c.certificate?.davgaArguments ||
                    "",
                  davgaArgumentsByPoint: Object.fromEntries(
                    disputed(c).map((point) => [
                      point.id,
                      values[`certificateDavga_${point.id}`] || "",
                    ]),
                  ),
                  davgaArgumentsByPointKk: Object.fromEntries(disputed(c).map(point => [point.id, values[`certificateDavgaKk_${point.id}`] ?? c.certificate?.davgaArgumentsByPointKk?.[point.id] ?? ""])),
                  memberPositions: c.certificate?.memberPositions || [],
                }}
              />
            </div>
          </>
        ) : action === "fill-meeting-certificate" ? (
          <>
            <div className="request-modal-details">
              <div>
                <span>Автор</span>
                <b>{c.assignee === "Не назначен" ? DEMO_USER.fullName : c.assignee}</b>
              </div>
              <div>
                <span>Печатная форма</span>
                <b>Справка с результатами голосования АК</b>
              </div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="request-modal-tabs" role="tablist">
              <button
                type="button"
                className={requestTab === "form" ? "active" : ""}
                onClick={() => setRequestTab("form")}
              >
                Электронная форма
              </button>
              <button
                type="button"
                className={requestTab === "print" ? "active" : ""}
                onClick={() => setRequestTab("print")}
              >
                Печатная форма
              </button>
            </div>
            <div hidden={requestTab !== "form"}>
              <MeetingCertificateFields c={c} values={values} />
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind="certificate"
                certificatePreview={{
                  davgaArguments: c.certificate?.davgaArguments || "",
                  davgaArgumentsByPoint: c.certificate?.davgaArgumentsByPoint,
                  memberPositions: c.members.map((member) => {
                    return disputed(c).map((point) => {
                      const manualResult = normalizeVoteChoice(values[`meetingCertificateResult_${point.id}_${member.id}`]);
                      return {
                        id: member.id,
                        name: member.name,
                        pointId: point.id,
                        pointNumber: point.number,
                        result: manualResult || normalizeVoteChoice(c.votes?.[point.id]?.votes?.[member.id]),
                        comment: values[`meetingCertificateComment_${point.id}_${member.id}`] ?? c.certificate?.memberPositions.find(v => v.pointId === point.id && v.id === member.id)?.comment ?? ((c.votes?.[point.id]?.voteReasonLanguages?.[member.id] || appealLanguage(c)) === "ru" ? c.votes?.[point.id]?.voteReasons?.[member.id] || "" : ""),
                        commentKk: values[`meetingCertificateCommentKk_${point.id}_${member.id}`] ?? c.certificate?.memberPositions.find(v => v.pointId === point.id && v.id === member.id)?.commentKk ?? ((c.votes?.[point.id]?.voteReasonLanguages?.[member.id] || appealLanguage(c)) === "kk" ? c.votes?.[point.id]?.voteReasons?.[member.id] || "" : ""),
                      };
                    });
                  }).flat(),
                }}
              />
            </div>
          </>
        ) : action === "vote" ? (
          <>
            <input type="hidden" name="certificateRevisionAtOpen" value={certificateRevisionAtOpen} />
            {pendingCertificateRequestAtOpen && <>
              <input type="hidden" name="withdrawCertificateProposal" value={pendingCertificateRequestAtOpen} />
              <Notice>Изменения справки ещё не рассмотрены директором ДАВГА. При формировании протокола предложение будет отозвано, а в протокол подтянутся доводы из действующей справки.</Notice>
            </>}
            <div className="request-modal-details">
              <div>
                <span>Автор</span>
                <b>{c.assignee === "Не назначен" ? DEMO_USER.fullName : c.assignee}</b>
              </div>
            </div>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="request-modal-tabs" role="tablist">
              <button
                type="button"
                className={requestTab === "form" ? "active" : ""}
                onClick={() => setRequestTab("form")}
              >
                Электронная форма
              </button>
              <button
                type="button"
                className={requestTab === "print" ? "active" : ""}
                onClick={() => setRequestTab("print")}
              >
                Печатная форма
              </button>
            </div>
            <div hidden={requestTab !== "form"}>
              <LanguageFields fields={definition.fields.filter(field => !field.name.startsWith("pointTitle_") && !field.name.startsWith("statementTranslation_") && !field.name.startsWith("protocolArgumentTranslation_"))} primary={appealLanguage(c)} values={values} />
              <ProtocolVotesFields
                c={c}
                members={protocolMembers}
                values={values}
                onReasonChange={(name, value) =>
                  setValues((current) => ({ ...current, [name]: value }))
                }
              />
              {definition.fields.some(field => field.name.startsWith("pointTitle_") || field.name.startsWith("statementTranslation_") || field.name.startsWith("protocolArgumentTranslation_")) && <LanguageFields fields={definition.fields.filter(field => field.name.startsWith("pointTitle_") || field.name.startsWith("statementTranslation_") || field.name.startsWith("protocolArgumentTranslation_"))} primary={appealLanguage(c)} values={values} />}
            </div>
            <div hidden={requestTab !== "print"} className="request-print-preview">
              {previewLanguageTabs}
              <DocumentContent
                c={previewCase}
                languages={documentLanguages}
                language={activePreviewLanguage}
                kind="protocol"
                protocolPreview={{
                  date: values.protocolDate || c.attendanceMeetingDate || c.agendaMeetingDate || date,
                  // Номер появляется только после подписания протокола.
                  number: "",
                  audio: "",
                  format:
                    values.meetingFormat === "офлайн"
                      ? "офлайн"
                      : "онлайн, Qosyl",
                  recommendations: values.recommendations || undefined,
                  recommendationsKk: values.recommendationsKk || undefined,
                  members: protocolMembers,
                  votes: Object.fromEntries(
                    disputed(c).map((point) => [
                      point.id,
                      Object.fromEntries(
                        protocolMembers.map((member) => [
                          member.id,
                          values[`protocolVote_${point.id}_${member.id}`] || "",
                        ]),
                      ),
                    ]),
                  ),
                  voteReasonsKk: Object.fromEntries(disputed(previewCase).map(point => [point.id, Object.fromEntries(protocolMembers.map(member => [member.id, replaceProtocolDavga(replaceProtocolApplicantArgument(currentProtocolRows(c)?.find(row => row.pointId === point.id && row.memberId === member.id)?.editedKk ?? certificateBasisForPoint(previewCase, point, "kk"), previewCase, point, "kk", c.issues.find(item => item.id === point.id)?.protocolArgumentTranslations?.kk), values[`protocolDavgaKk_${point.id}_${member.id}`] ?? "")]))])),
                  voteReasons: Object.fromEntries(
                    disputed(previewCase).map((point) => [
                      point.id,
                      Object.fromEntries(
                        protocolMembers.map((member) => [
                          member.id,
                          replaceProtocolDavga(replaceProtocolApplicantArgument(currentProtocolRows(c)?.find((row) => row.pointId === point.id && row.memberId === member.id)?.edited ?? certificateBasisForPoint(previewCase, point), previewCase, point, "ru", c.issues.find(item => item.id === point.id)?.protocolArgumentTranslations?.ru), values[`protocolDavga_${point.id}_${member.id}`] ?? ""),
                        ]),
                      ),
                    ]),
                  ),
                }}
              />
            </div>
          </>
        ) : action === "commission-vote" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            {activeCommissionVoter ? (
              <div className="field">
                <span>Голосующий член АК</span>
                <strong>{activeCommissionVoter.name}</strong>
                <input
                  type="hidden"
                  name="commissionMember"
                  value={activeCommissionVoter.id}
                />
              </div>
            ) : (
              <label className="field">
                <span>Голосующий член АК <span className="required">*</span></span>
                <select name="commissionMember" required defaultValue="">
                  <option value="">Выберите ФИО</option>
                  {c.members
                    .filter((member) =>
                      disputed(c).some(
                        (point) => !c.votes?.[point.id]?.votes?.[member.id],
                      ),
                    )
                    .map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <h3 className="form-section">Оспариваемые пункты</h3>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Описание оспариваемого пункта</th>
                    <th>Голос</th>
                    <th>Комментарий</th>
                  </tr>
                </thead>
                <tbody>
                  {disputed(c).map((point) => (
                    <tr key={point.id}>
                      <td>{point.number}</td>
                      <td>{point.title}</td>
                      <td>
                        <select
                          name={`commissionVote_${point.id}`}
                          defaultValue={values[`commissionVote_${point.id}`] || ""}
                          required
                          aria-label={`Голос по пункту ${point.number}`}
                        >
                          <option value="">Выберите голос</option>
                          {Object.entries(OUTCOMES).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <textarea
                          name={`commissionReason_${point.id}`}
                          rows={2}
                          aria-label={`Комментарий по пункту ${point.number}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : action === "subject-response" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            <label className="field request-attachments-field">
              <span>
                Файл ответа <span className="required">*</span>
              </span>
              <input
                type="file"
                name="subjectResponseFiles"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                multiple
                required={!kv}
              />
              <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
            </label>
          </>
        ) : action === "record-external-response" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            {requestId && (
              <input type="hidden" name="externalRequestId" value={requestId} />
            )}
            {definition.fields
              .filter((field) => !requestId || field.name !== "externalRequestId")
              .map((field) => (
              <Field key={field.name} field={field} />
              ))}
            <label className="field request-attachments-field">
              <span>
                Полученный файл <span className="required">*</span>
              </span>
              <input
                type="file"
                name="responseFiles"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                multiple
                required
              />
              <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
            </label>
          </>
        ) : action === "hearing-after-decision-project" ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            {isComplaintOrStatementHearingAction ? (
              <div className="hearing-action-form">
                <HearingSection step={1} title="Основные сведения">
                  <div className="hearing-form-grid">
                    {hearingDateField && <Field field={hearingDateField} />}
                    {hearingArgumentsPresenceField && (
                      <Field field={hearingArgumentsPresenceField} />
                    )}
                  </div>
                </HearingSection>

                <HearingSection
                  step={2}
                  title="Выберите дальнейшее действие"
                  required
                >
                  {hearingOutcomeField && (
                    <HearingChoiceCards
                      field={hearingOutcomeField}
                      value={values.hearingOutcome || ""}
                    />
                  )}
                  {hearingReasonField && (
                    <div className="hearing-return-reason">
                      <Field field={hearingReasonField} />
                    </div>
                  )}
                </HearingSection>

                {values.hearingArgumentsPresence === "yes" && (
                  <HearingSection
                    step={3}
                    title="Выберите пункты с новыми доводами"
                    className="hearing-points-section"
                  >
                    <p className="hearing-points-hint">
                      Отметьте только те оспариваемые пункты, к которым относятся
                      новые доводы, и заполните открывшиеся поля.
                    </p>
                    <div className="hearing-points-list">
                      {hearingPointFields.map((field) => {
                        const pointId = field.name.replace(
                          "additionalArgumentPoint_",
                          "",
                        );
                        const argumentField = hearingArgumentFields.get(pointId);
                        const selected = values[field.name] === "on";
                        return (
                          <div
                            key={field.name}
                            className={`hearing-point-card${
                              selected ? " selected" : ""
                            }`}
                          >
                            <Field field={field} />
                            {selected && argumentField && (
                              <div className="hearing-point-argument">
                                <Field field={argumentField} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </HearingSection>
                )}

                <HearingSection
                  step={4}
                  title="Протокол заслушивания"
                  required
                  className="hearing-upload-section"
                >
                  <label className="field request-attachments-field hearing-upload-field">
                    <input
                      type="file"
                      name="hearingProtocolFiles"
                      accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                      multiple
                      required
                    />
                    <span className="hearing-upload-label">
                      Выбрать файл(ы) <small>или перетащите их сюда</small>
                    </span>
                    <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
                  </label>
                </HearingSection>
              </div>
            ) : (
              <>
                {definition.fields.length > 0 && (
                  <div className="form-grid">
                    <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
                  </div>
                )}
                <label className="field request-attachments-field">
                  <span>
                    Протокол заслушивания <span className="required">*</span>
                  </span>
                  <input
                    type="file"
                    name="hearingProtocolFiles"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                    multiple
                    required
                  />
                  <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
                </label>
              </>
            )}
          </>
        ) : action === "review-certificate-change" ? (
          <CertificateChangeReview c={c} fields={definition.fields} />
        ) : [
          "record-decision-project-delivery",
          "submit-decision-project-comment",
          "record-external-decision-project-comment",
        ].includes(action) ? (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            <div className="form-grid">
              <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
            </div>
            <label className="field request-attachments-field">
              <span>
                {action === "record-decision-project-delivery"
                  ? "Подтверждающий файл"
                  : "Файл замечания"}
              </span>
              <input
                type="file"
                name="responseFiles"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                multiple
              />
              <small>Необязательное вложение до 2 МБ.</small>
            </label>
          </>
        ) : action === "position" ? (
          <>
            <Notice tone="amber">
              {hasPendingExternalResponse
                ? "Ответы из кабинетов SAQ поступили. Зафиксируйте дату их получения и приложите ответ внешнего адресата."
                : "Все ожидаемые ответы поступили. Одним действием зафиксируйте дату их получения и вложите все полученные файлы."}
            </Notice>
            <section className="response-receipt-statuses" aria-label="Статусы ответов по запросам">
              <b>Статус ответов по запросам</b>
              <ul>
                {c.requests.map((request) => (
                  <li key={request.id}>
                    <span>{request.recipient}</span>
                    <em
                      className={
                        request.confirmed
                          ? "received"
                          : (isAuthorityRequest(request) && request.responseSigned) ||
                              (request.saqRecipient === "subject" && request.responded)
                            ? "ready"
                            : "waiting"
                      }
                    >
                      {responseStatus(request)}
                    </em>
                  </li>
                ))}
              </ul>
            </section>
            <div className="response-receipt-grid">
              <section className="response-receipt-card response-receipt-system">
                <div className="response-receipt-heading">
                  <span aria-hidden="true">↓</span>
                  <div>
                    <b>
                      Ответы по направленным запросам
                    </b>
                    <small>
                      {saqResponsesForConfirmation.length
                        ? "Электронные ответы и приложенные документы"
                        : "Ответы, полученные вне SAQ"}
                    </small>
                  </div>
                  <em>ПОСТУПИЛИ</em>
                </div>
                {saqResponsesForConfirmation.length ? (
                  <div className="response-receipt-materials">
                    {saqResponsesForConfirmation.map((request) => {
                      const appendix = responseAppendix(request);
                      const files = responseFiles(request);
                      return (
                        <section key={request.id} className="response-receipt-response">
                          <b>{request.recipient}</b>
                          {isAuthorityRequest(request) && (
                            <>
                              <span className="response-receipt-label">Заполненное приложение</span>
                              {appendix ? (
                                <div className="response-appendix-actions">
                                  <span>{appendix.name}</span>
                                  <div>
                                    <Button type="button" onClick={() => openAppendix(appendix)}>
                                      Открыть
                                    </Button>
                                    <Button type="button" onClick={() => downloadAppendix(appendix)}>
                                      Скачать
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <span className="muted">Приложение не найдено</span>
                              )}
                            </>
                          )}
                          <span className="response-receipt-label">
                            {isAuthorityRequest(request) ? "Подтверждающие документы" : "Файлы ответа"}
                          </span>
                          {files.length ? (
                            <ul>
                              {files.map((document) =>
                                document.dataUrl ? (
                                  <li key={`${request.id}-${document.name}`}>
                                    <a href={document.dataUrl} download={document.filename || document.name}>
                                      {document.name}
                                    </a>
                                  </li>
                                ) : (
                                  <li key={`${request.id}-${document.name}`}>{document.name}</li>
                                ),
                              )}
                            </ul>
                          ) : (
                            <span className="muted">Файлы не приложены</span>
                          )}
                        </section>
                      );
                    })}
                  </div>
                ) : (
                  <div className="response-receipt-empty">
                    <b>Ответ не поступил</b>
                  </div>
                )}
              </section>
              <section className="response-receipt-card response-receipt-manual">
                <div className="response-receipt-heading">
                  <span aria-hidden="true">↑</span>
                  <div>
                    <b>Внесено исполнителем</b>
                  </div>
                  <em>ТРЕБУЕТСЯ</em>
                </div>
                <div className="response-receipt-fields">
                  {definition.fields
                    .filter((field) => field.name === "date")
                    .map((field) => (
                      <Field key={field.name} field={field} />
                    ))}
                  <label className="field">
                    <span>
                      Полученные файлы <span className="required">*</span>
                    </span>
                    <input
                      type="file"
                      name="responseFiles"
                      accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
                      multiple
                      required
                    />
                    <small>Можно вложить несколько файлов до 2 МБ каждый.</small>
                  </label>
                </div>
              </section>
            </div>
          </>
        ) : (
          <>
            {definition.note && <Notice>{definition.note}</Notice>}
            <LanguageFields fields={definition.fields} primary={appealLanguage(c)} values={values} />
          </>
        )}
        {kvRequest?.responseDraft?.files?.map((file,i)=>removedFiles.includes(i)?null:<div className="kv-upload" key={i}>
          <input type="hidden" name="savedAttachment" value={i}/>
          <a href={file.dataUrl} download={file.name}>{file.name}</a>
          <Button onClick={()=>setRemovedFiles([...removedFiles,i])}>Убрать</Button>
        </div>)}
        {kv?.transfer && <Notice tone="amber">Запрос на перенаправлении. До решения принимающей стороны можно сохранить черновик.</Notice>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {savedMessage && <Notice tone="green">{savedMessage}</Notice>}
        <div className="dialog-actions">
          <Button onClick={onClose} disabled={saving}>
            {isRequest || isAnalysis ? "Свернуть" : "Отмена"}
          </Button>
          {(isRecommendation || isRequest || isAnalysis || action === "fill-request-response" || kv) && onSaveDraft && (
            <Button
              type="button"
              disabled={saving}
              onClick={async () => {
                const form = formRef.current;
                if (!form) return;
                try {
                  setSaving(true);
                  setError("");
                  setSavedMessage("");
                  await onSaveDraft(new FormData(form));
                  if (isRecommendation) setRemovedRecommendationFile(false);
                  if(kvRequest) {
                    setRemovedFiles([]);
                    form.querySelectorAll<HTMLInputElement>('input[type="file"]').forEach(el=>el.value="");
                  }
                  setSavedMessage(
                    isRecommendation ? "Черновик рекомендации сохранён."
                    : kv || action === "fill-request-response" ? "Черновик ответа сохранён."
                    : isAnalysis
                      ? "Черновик справки сохранён."
                      : "Проект запроса сохранён.",
                  );
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : isRecommendation ? "Не удалось сохранить черновик рекомендации"
                      : isAnalysis
                        ? "Не удалось сохранить черновик справки"
                        : "Не удалось сохранить проект запроса",
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              {kv || action === "fill-request-response" ? "Сохранить черновик" : isAnalysis || isRecommendation ? "Сохранить" : "Сохранить проект"}
            </Button>
          )}
          <Button type="submit" primary disabled={saving || !!kv?.transfer || missingRequiredDavga.length > 0}>
            {saving
              ? "Сохранение..."
              : action==="send-recommendations" ? (recommendationChannel==="saq"?"Направить на согласование":"Зафиксировать направление")
              : kv ? "Направить на согласование и подписание"
              : action === "position"
                ? "Сохранить полученный ответ"
                : action === "record-external-response"
                  ? "Сохранить ответ"
                : action === "subject-response"
                  ? "Направить ответ"
                : action === "vote" && pendingCertificateRequestAtOpen
                  ? "Сформировать протокол и отозвать предложение"
                : action === "create-decision-project" && pendingCertificateRequestAtOpen && missingRequiredDavga.length === 0
                  ? "Сформировать проект решения и отозвать предложение"
                : action === "deliver" && requiresMotivatedResponse(c) && pendingCertificateRequestAtOpen && missingRequiredDavga.length === 0
                  ? "Сформировать мотивированный ответ и отозвать предложение"
                : definition.submit}
          </Button>
        </div>
      </form>
      {reviewForm && kv && !kv.transfer && <KvgaReview flow={kv} close={()=>setReviewForm(undefined)} confirm={async(approvers,signer)=>{
        reviewForm.set("kvSigner",signer);
        reviewForm.delete("kvApprover");
        approvers.forEach(a=>reviewForm.append("kvApprover",a));
        await onSubmit(reviewForm);
        onClose();
      }}/>}
    </Modal>
  );
}
