import { applicantArgumentFieldLabel, appealLanguage, documentLanguageLabel, languagesForDocument, pointDescriptionFieldLabel, procurementSubjectFieldLabel, statementFieldLabel } from "../services/documentLanguage";
import { Fragment, useState, type ReactNode } from "react";
import { Button, Modal, Notice, PageHeading } from "../../../components/ui";
import { ProtocolVersions } from "../components/ProtocolVersions";
import { CertificateDocuments, commissionCanViewCertificate } from "../components/CertificateDocuments";
import { CLOSED, OUTCOMES, TYPES } from "../../../data/constants";
import type {
  Action,
  CaseDocument,
  CaseRequest,
  CaseRecommendation,
  CaseTab,
  DocumentLanguage,
  ObjectionCase,
  Role,
  ViolationPoint,
} from "../../../types";
import {
  formatDate,
  formatMoney,
} from "../../../utils/dateFormat";
import {
  addMonths,
  addWorkdays,
  executionDeadline,
  reviewDeadline,
} from "../services/deadlines";
import { applicantIdentifierType } from "../services/appealTemplates";
import {
  hasSubjectSaqCabinet,
  isSubjectRole,
  subjectRoleForCase,
} from "../services/saqCabinets";
import { nextAction } from "../services/workflow";
import { requestNumber, responseNumber, responseDate as signedResponseDate } from "../services/requestNumbering";
import {
  authorityRequestStatusLabel,
  authorityStatusRequest,
  caseStatusLabelForRole,
  isRequestForAuthority,
  isAuditAuthorityForCase,
} from "../services/statusPresentation";
import ConsiderationProcess from "../components/ConsiderationProcess";
import { wordDocumentHtml } from "../components/DocumentModal";
import { downloadFile } from "../../../utils/download";
import { isApplicantCase, isSubjectRequest } from "../services/subjectRegistry";
import { auditProgramResultText, auditReportPointText, sourceViolationText } from "../services/auditProgramResults";
import { casePointReview, type PointReviewText } from "../services/casePointReview";
import { applicantRequirementFiles } from "../services/subjectAppealRequirements";
import { evidenceDocumentsForPoint } from "../services/pointEvidence";

function isSyntheticExternalResponse(document: CaseDocument, request: CaseRequest) {
  return request.template === "other" && !request.saqRecipient && document.kind === "position" && !document.dataUrl && document.name === `Ответ ${request.recipient}`;
}

function isSyntheticAuthorityResponse(document: CaseDocument) {
  return document.kind === "authority-response" && !document.dataUrl && [
    "Мотивированный ответ ДВГА/КВГА",
    "Дополнительный мотивированный ответ ДВГА/КВГА по дополнительному запросу",
  ].includes(document.name);
}

function responseDocumentLabel(c: ObjectionCase) {
  return (c.appealType || "").trim().startsWith("Жалоба") ||
    c.appealType === "Заявление" ||
    c.appealType === "Возражение на аудиторский отчет" ||
    c.appealType === "Возражение на аудиторский отчёт"
    ? "Мотивированный ответ"
    : "Окончательный ответ";
}

function documentNumberLabel(document: CaseDocument) {
  return document.signedDocumentNumber && document.signedDocumentDate ? ` · № ${document.signedDocumentNumber} от ${formatDate(document.signedDocumentDate)}` : "";
}

function ResponseDocumentSection({
  c,
  onDocument,
}: {
  c: ObjectionCase;
  onDocument: (kind: string, document?: CaseDocument) => void;
}) {
  const finalResponse = c.documents
    .filter((document) => document.kind === "final-response")
    .at(-1);
  if (!finalResponse) return null;

  return (
    <section className="request-documents-section">
      <h4>{responseDocumentLabel(c)}</h4>
      <div className="request-documents-list">
        <div className="request-document-row">
          <span>{finalResponse.name}{documentNumberLabel(finalResponse)}</span>
          <div className="request-document-actions">
            <Button
              onClick={() => onDocument(finalResponse.kind, finalResponse)}
            >
              Просмотр
            </Button>
            <Button
              onClick={() =>
                downloadFile(
                  `${c.id}-окончательный-ответ.doc`,
                  wordDocumentHtml({
                    c,
                    kind: finalResponse.kind,
                    document: finalResponse,
                  }),
                  "application/msword",
                )
              }
            >
              Скачать Word
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function MotivatedResponseRoutingSection({
  c,
  onDocument,
}: {
  c: ObjectionCase;
  onDocument: (kind: string, document?: CaseDocument) => void;
}) {
  const recipients = (c.motivatedResponseRouting?.recipients || []).filter(
    (recipient) => recipient.status !== "not_tracked",
  );
  const confirmations = c.documents.filter(
    (document) => document.kind === "motivated-response-delivery-attachment",
  );
  if (!recipients.length && !confirmations.length) return null;

  return (
    <section className="request-documents-section">
      <h4>Направление мотивированного ответа</h4>
      {recipients.length > 0 && (
        <div className="request-documents-list">
          {recipients.map((recipient) => (
            <div className="request-document-row" key={recipient.id}>
              <span>
                {recipient.recipient}
                <small>
                  {recipient.status === "sent"
                    ? `Направлен${recipient.sentAt ? ` · ${formatDate(recipient.sentAt)}` : ""}${recipient.deliveryPath ? ` · ${recipient.deliveryPath}` : ""}${recipient.registrationNumber ? ` · №${recipient.registrationNumber}` : ""}`
                    : "Ожидает фиксации направления"}
                </small>
              </span>
            </div>
          ))}
        </div>
      )}
      {confirmations.length > 0 && (
        <div className="request-documents-list">
          {confirmations.map((document) => (
            <div
              className="request-document-row"
              key={`${document.name}-${document.date}`}
            >
              <span>{document.name}</span>
              {document.dataUrl ? (
                <a
                  className="button"
                  href={document.dataUrl}
                  download={document.filename || document.name}
                >
                  Скачать
                </a>
              ) : (
                <Button onClick={() => onDocument(document.kind, document)}>
                  Просмотр
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DecisionProjectRoutingSection({ c, onDocument }: { c: ObjectionCase; onDocument: (kind: string, document?: CaseDocument) => void }) {
  const routing = c.decisionProjectRouting;
  if (routing?.channel !== "external" || !routing.sentAt) return null;
  const recipient = routing.recipients?.find(item => item.id === "subject");
  const confirmations = c.documents.filter(document => document.kind === "decision-project-delivery-attachment");
  return <section className="request-documents-section">
    <h4>Направление проекта решения</h4>
    <div className="request-documents-list">
      <div className="request-document-row"><span>{recipient?.recipient || c.org}<small>{`Направлен · ${formatDate(routing.sentAt)}${routing.deliveryPath ? ` · ${routing.deliveryPath}` : ""}${routing.registrationNumber ? ` · №${routing.registrationNumber}` : ""}`}</small></span></div>
    </div>
    {confirmations.length > 0 && <div className="request-documents-list">{confirmations.map((document, index) => <div className="request-document-row" key={`${document.name}-${document.date}-${index}`}>
      <span>{document.name}</span>
      {document.dataUrl ? <a className="button" href={document.dataUrl} download={document.filename || document.name}>Скачать</a> : <Button onClick={() => onDocument(document.kind, document)}>Просмотр</Button>}
    </div>)}</div>}
  </section>;
}

function CaseInfoSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <details className="case-info-section" aria-labelledby={id} open>
      <summary className="case-info-section-header">
        <h3 id={id}>{title}</h3>
        <span className="case-info-toggle" aria-hidden="true">
          <span className="case-info-collapse">Свернуть</span>
          <span className="case-info-expand">Развернуть</span>
          <svg className="case-info-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      </summary>
      <div className="case-info-section-body">{children}</div>
    </details>
  );
}

function Fact({
  label,
  value,
  wide = false,
}: {
  label: string;
  value?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`fact ${wide ? "full" : ""}`}>
      <span>{label}</span>
      <strong>{value ?? "—"}</strong>
    </div>
  );
}

function LanguageOverview({ c }: { c: ObjectionCase }) {
  const records: Array<{ label: string; value: string }> = [];
  const add = (label: string, language: "ru" | "kk", value?: string, context?: string) => {
    const text = value?.trim();
    if (text && text !== "—") records.push({ label: `${label} — ${language === "ru" ? "Русский" : "Қазақша"}${context ? ` (${context})` : ""}`, value: text });
  };
  const languages = ["ru", "kk"] as const;
  const version = c.meeting?.protocolVersions?.at(-1);
  for (const language of languages) {
    add("О чем заявление", language, c.statementTranslations?.[language], "справка");
    const protocolStatement = version?.statementTranslations?.[language];
    if (protocolStatement && protocolStatement !== c.statementTranslations?.[language]) add("О чем заявление", language, protocolStatement, "протокол");
    add("Предмет государственной закупки", language, c.agendaDetails?.procurementSubjectTranslations?.[language]);
  }
  add("Рекомендации протокола", "ru", c.meeting?.recommendations);
  add("Рекомендации протокола", "kk", c.meeting?.recommendationsKk);
  if (!records.length) return null;
  return <section className="language-overview"><h3 className="form-section">Данные на русском и казахском языках</h3><div className="facts">{records.map((item, index) => <Fact key={`${item.label}-${index}`} label={item.label} value={item.value} wide />)}</div></section>;
}

function CaseObjectInformation({ c }: { c: ObjectionCase }) {
  const language = appealLanguage(c);
  const details = c.agendaDetails;
  const report = c.subjectAppeal?.report;
  const auditObjectBin = details?.auditObjectBin?.trim() || report?.bin?.trim();
  const applicantBin = c.bin.trim();
  const isRepresentative = Boolean(details?.applicantIsAuditObjectRepresentative);
  const isAuditObject = details?.applicantIsAuditObject ??
    (!isRepresentative && Boolean(applicantBin && applicantBin === auditObjectBin));
  const reportMatchesApplicant = Boolean(applicantBin && applicantBin === report?.bin?.trim());
  const reportMatchesObject = Boolean(auditObjectBin && auditObjectBin === report?.bin?.trim());
  const applicantName = (targetLanguage: DocumentLanguage) =>
    c.orgTranslations?.[targetLanguage]?.trim() ||
    (targetLanguage === language ? c.org.trim() : "") ||
    (reportMatchesApplicant ? report?.orgTranslations?.[targetLanguage]?.trim() : "") ||
    undefined;
  const address = (targetLanguage: DocumentLanguage) =>
    c.addressTranslations?.[targetLanguage]?.trim() ||
    (targetLanguage === language ? c.address.trim() : "") ||
    (reportMatchesApplicant ? report?.addressTranslations?.[targetLanguage]?.trim() : "") ||
    undefined;
  const auditObjectName = (targetLanguage: DocumentLanguage) =>
    details?.auditObjectNameTranslations?.[targetLanguage]?.trim() ||
    (targetLanguage === language ? details?.auditObjectName?.trim() : "") ||
    (reportMatchesObject ? report?.orgTranslations?.[targetLanguage]?.trim() : "") ||
    (isAuditObject ? applicantName(targetLanguage) : undefined);

  return (
    <CaseInfoSection id="appeal-objects-heading" title="Информация об объектах">
        <div className="facts case-overview-objects">
          <Fact label="Наименование заявителя — Русский" value={applicantName("ru")} />
          <Fact label="Наименование заявителя — Қазақша" value={applicantName("kk")} />
          {c.applicantIdentifierType && (
            <Fact label="Тип идентификатора заявителя" value={c.applicantIdentifierType} />
          )}
          <Fact label={`${applicantIdentifierType(c, "БИН/ИИН")} заявителя`} value={applicantBin || undefined} wide={!c.applicantIdentifierType} />
          <Fact label="Местонахождение — Русский" value={address("ru")} />
          <Fact label="Местонахождение — Қазақша" value={address("kk")} />
          <Fact label="Представитель" value={c.applicant.trim() || undefined} wide />
          <Fact label="Заявитель является представителем объекта аудита" value={isRepresentative ? "Да" : "Нет"} />
          <Fact label="Заявитель является объектом аудита" value={isAuditObject ? "Да" : "Нет"} />
          <Fact label="Наименование объекта аудита — Русский" value={auditObjectName("ru")} />
          <Fact label="Наименование объекта аудита — Қазақша" value={auditObjectName("kk")} />
          <Fact label="БИН/ИИН объекта аудита" value={auditObjectBin || undefined} wide />
        </div>
    </CaseInfoSection>
  );
}

function ReviewValues({ items }: { items: PointReviewText[] }) {
  if (!items.length) return <>—</>;
  return <>{items.map((item, index) => (
    <span className="case-review-value" key={`${item.source}-${index}`}>
      {items.length > 1 && <small>{item.source}</small>}
      <span>{item.text}</span>
    </span>
  ))}</>;
}

function CaseReviewPoint({ c, point, internal, onSaveDescription }: {
  c: ObjectionCase;
  point: ViolationPoint;
  internal: boolean;
  onSaveDescription?: (pointId: string, description: string) => void;
}) {
  const values = casePointReview(c, point);
  const languages = ["ru", "kk"] as const;
  const language = appealLanguage(c);
  const evidence = evidenceDocumentsForPoint(point, c.documents);
  const comments = values.comments;
  const name = point.title || auditReportPointText(point.auditReportPoint, "name", language) || auditProgramResultText(point.auditProgramResult, "name", language);
  const visibleValues = (field: keyof typeof values.ru, targetLanguage: DocumentLanguage): PointReviewText[] => {
    if (internal) return values[targetLanguage][field];
    const text = field === "findings" ? sourceViolationText(point, targetLanguage)
      : targetLanguage === language && field === "descriptions" ? point.title
      : targetLanguage === language && field === "arguments" ? point.argument : "";
    return text?.trim() ? [{ source: "Обращение заявителя", text: text.trim() }] : [];
  };
  const pair = (label: string, field: "descriptions" | "arguments" | "davga" | "findings" | "motivatedResponses") =>
    languages.map(targetLanguage => <Fact
      key={`${field}-${targetLanguage}`}
      label={`${label} — ${targetLanguage === "ru" ? "Русский" : "Қазақша"}`}
      value={<ReviewValues items={visibleValues(field, targetLanguage)} />}
    />);
  return (
    <details className="case-review-point" data-point-id={point.id} open>
      <summary className="case-review-point-header">
        <span className="case-review-point-title">
          <strong>Оспариваемый вопрос № {point.number}</strong>
          {name && <span>{name}</span>}
        </span>
        <svg className="case-info-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </summary>
      <div className="case-review-point-body">
        <div className="facts case-review-fields">
          {pair("Описание оспариваемого вопроса", "descriptions")}
          {internal && pair("Доводы ДАВГА", "davga")}
          {pair("Нарушение", "findings")}
          {internal && pair("Мотивированный ответ", "motivatedResponses")}
          <Fact label="Доказательства" wide value={evidence.length
            ? <span className="case-review-evidence">{evidence.map((document, index) => <a key={document.evidenceAttachmentId || index} href={document.dataUrl} download={document.filename || document.name}>{document.filename || document.name}</a>)}</span>
            : point.evidenceAttachmentIds?.length ? "Файлы недоступны" : point.evidence?.trim() || undefined} />
          {pair("Довод заявителя", "arguments")}
          {point.finding && <Fact label="Документы подтверждающие нарушение" value={point.finding} wide />}
          {point.amount > 0 && <Fact label="Сумма, тенге" value={formatMoney(point.amount)} />}
        </div>
        {(point.auditProgramResult || point.auditReportPoint) && <details className="case-review-comments">
          <summary>Исходный пункт документа</summary>
          {point.auditProgramResult && <div>
            <p><b>Наименование вопроса программы аудита:</b> {point.auditProgramResult.name}</p>
            <p><b>Ответ на вопрос программы аудита:</b> {point.auditProgramResult.answer}</p>
          </div>}
          {point.auditReportPoint && <div>
            <p><b>Наименование пункта:</b> {point.auditReportPoint.name}</p>
            <p><b>Содержание пункта:</b> {point.auditReportPoint.text}</p>
          </div>}
        </details>}
        {onSaveDescription && <PointDescriptionEditor point={point} language={language} onSaveDescription={onSaveDescription} />}
        {internal && comments.length > 0 && <details className="case-review-comments">
          <summary>Комментарии членов АК</summary>
          <div className="facts">{comments.flatMap(comment => languages.map(targetLanguage => {
            const text = targetLanguage === "ru" ? comment.comment : comment.commentKk;
            return text?.trim() ? <Fact key={`${comment.id}-${targetLanguage}`} label={`${comment.name} — ${targetLanguage === "ru" ? "Русский" : "Қазақша"}`} value={text} /> : null;
          }))}</div>
        </details>}
      </div>
    </details>
  );
}

function CaseReviewInformation({ c, role, onSaveDescription }: {
  c: ObjectionCase;
  role: Role;
  onSaveDescription?: (pointId: string, description: string) => void;
}) {
  const points = c.issues.filter(point => point.disputed);
  const otherPoints = c.issues.filter(point => !point.disputed);
  const internal = ["work", "deputy", "director", "demo-superuser"].includes(role);
  return <CaseInfoSection id="appeal-review-heading" title="Сведения по рассмотрению обращения">
    <div className="case-review-points">
      {points.length > 0 ? <p className="case-review-count">Оспариваемых вопросов: {points.length}</p> : <p className="muted">Оспариваемые вопросы не добавлены.</p>}
      {points.map(point => <CaseReviewPoint key={point.id} c={c} point={point} internal={internal} onSaveDescription={role === "work" ? onSaveDescription : undefined} />)}
      {otherPoints.length > 0 && <details className="case-review-comments">
        <summary>Неоспариваемые пункты ({otherPoints.length})</summary>
        {otherPoints.map(point => <PointCard key={point.id} point={point} documents={c.documents} language={appealLanguage(c)} />)}
      </details>}
    </div>
  </CaseInfoSection>;
}

function PointDescriptionEditor({ point, language, onSaveDescription }: {
  point: ViolationPoint;
  language: DocumentLanguage;
  onSaveDescription: (pointId: string, description: string) => void;
}) {
  const [editingDescription, setEditingDescription] = useState(false);
  const [description, setDescription] = useState(point.title);
  const [descriptionError, setDescriptionError] = useState("");
  return (
    <div className="case-point-description-editor">
      {editingDescription ? <form onSubmit={event => {
        event.preventDefault();
        try {
          onSaveDescription(point.id, description);
          setEditingDescription(false);
          setDescriptionError("");
        } catch (cause) {
          setDescriptionError(cause instanceof Error ? cause.message : "Не удалось сохранить описание.");
        }
      }}>
        <label className="field">
          <span>{pointDescriptionFieldLabel(language)}</span>
          <textarea aria-label={`${pointDescriptionFieldLabel(language)} (пункт № ${point.number})`} required value={description} onChange={event => setDescription(event.target.value)} rows={3} />
        </label>
        {descriptionError && <p className="form-error" role="alert">{descriptionError}</p>}
        <div className="actions">
          <Button primary type="submit">Сохранить описание</Button>
          <Button onClick={() => setEditingDescription(false)}>Отмена</Button>
        </div>
      </form> : <Button onClick={() => { setDescription(point.title); setEditingDescription(true); }}>
        {point.title.trim() ? "Изменить описание" : "Заполнить описание"}
      </Button>}
    </div>
  );
}

function PointCard({
  point,
  documents,
  review = false,
  onSaveDescription,
  language = "ru",
}: {
  point: ViolationPoint;
  documents: CaseDocument[];
  review?: boolean;
  onSaveDescription?: (pointId: string, description: string) => void;
  language?: DocumentLanguage;
}) {
  const [expanded, setExpanded] = useState(true);
  const result = point.final || point.proposal;
  const evidenceDocuments = evidenceDocumentsForPoint(point, documents);
  return (
    <article className="point-card">
      <div className="point-head">
        <strong>
          Пункт {point.number} · {point.title || "—"}
        </strong>
        <div className="point-head-actions">
          <span className={`badge ${point.disputed ? "blue" : "gray"}`}>
            {point.disputed ? "Оспаривается" : "Не оспаривается"}
          </span>
          <button
            type="button"
            className="text-button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
          >
            {expanded ? "Свернуть" : "Развернуть"}
          </button>
        </div>
      </div>
      <div hidden={!expanded}>
        {(point.auditProgramResult || point.auditReportPoint) && <p><b>{pointDescriptionFieldLabel(language)}:</b> {point.title || "—"}</p>}
        {onSaveDescription && <PointDescriptionEditor point={point} language={language} onSaveDescription={onSaveDescription} />}
        {point.prescriptionText && <p><b>{language === "kk" ? "Шағым түскен бұзушылық:" : "Нарушение, по которому поступила жалоба:"}</b> {point.prescriptionText[language] || "—"}</p>}
        {point.auditProgramResult && <section>
          <h4>Нарушение, по которому поступило возражение</h4>
          <p><b>Наименование вопроса программы аудита:</b> {auditProgramResultText(point.auditProgramResult, "name", point.auditProgramResult.language, true) || "—"}</p>
          <p><b>Ответ на вопрос программы аудита:</b> {auditProgramResultText(point.auditProgramResult, "answer", point.auditProgramResult.language, true) || "—"}</p>
        </section>}
        {point.auditReportPoint && <section>
          <h4>Пункт аудиторского отчёта</h4>
          <p><b>Наименование пункта:</b> {auditReportPointText(point.auditReportPoint, "name", point.auditReportPoint.language, true) || "—"}</p>
          <p><b>Содержание пункта:</b> {auditReportPointText(point.auditReportPoint, "text", point.auditReportPoint.language, true) || "—"}</p>
        </section>}
        {point.finding && (
          <p>
            <b>Документы подтверждающие нарушение:</b> {point.finding}
          </p>
        )}
        <p>
          <b>{applicantArgumentFieldLabel(language)}:</b> {point.argument}
        </p>
        {(point.evidence || evidenceDocuments.length > 0) && (
          <p>
            <b>Доказательства:</b>{" "}
            {evidenceDocuments.length
              ? evidenceDocuments.map((document, index) => (
                  <span key={document.evidenceAttachmentId || `${document.filename}-${index}`}>
                    {index > 0 && ", "}
                    <a
                      href={document.dataUrl}
                      download={document.filename || document.name}
                    >
                      {document.filename || document.name}
                    </a>
                  </span>
                ))
              : point.evidenceAttachmentIds?.length
                ? "Файлы недоступны"
                : point.evidence}
          </p>
        )}
        {point.amount > 0 && (
          <p>
            <b>Сумма:</b> {formatMoney(point.amount)}
          </p>
        )}
        {review && (
          <>
            {point.position && (
              <p>
                <b>Позиция ДВГА:</b> {point.position}
              </p>
            )}
            {point.analysis && (
              <p>
                <b>Анализ:</b> {point.analysis}
              </p>
            )}
            {point.legal && (
              <p>
                <b>Основание:</b> {point.legal}
              </p>
            )}
            {result && (
              <p>
                <b>{point.final ? "Принятое решение" : "Проект решения"}:</b>{" "}
                {OUTCOMES[result]}
                {point.remainingAmount != null && point.amount > 0
                  ? `; остаток ${formatMoney(point.remainingAmount)}`
                  : ""}
              </p>
            )}
          </>
        )}
      </div>
    </article>
  );
}

function isAuthorityRole(role: Role) {
  return role === "dvga" || role === "kvga";
}

function AuthorityRequestMaterials({
  c,
  role,
  onDocument,
}: {
  c: ObjectionCase;
  role: Role;
  onDocument: (kind: string, document?: CaseDocument) => void;
}) {
  const requests = c.requests.filter((request) =>
    isRequestForAuthority(request, role),
  );
  const authorityLabel = role === "kvga" ? "КВГА" : "ДВГА";
  const signedFinalResponse = c.documents
    .filter((document) => document.kind === "final-response")
    .at(-1);
  // Карточки, подписанные до появления recipientRoles, уже содержат запрос
  // в соответствующий орган. Показываем им ответ также, чтобы исторические
  // обращения не теряли документ после обновления.
  const finalResponse =
    c.delivery?.recipientRoles?.includes(role) ||
    (c.status === "completed" && requests.length > 0)
      ? signedFinalResponse
      : undefined;

  return (
    <>
      <h3 className="form-section">Материалы и результаты рассмотрения</h3>
      {requests.map((request) => {
        const documents = c.documents.filter(
          (document) =>
            document.requestId === request.id &&
            ["request", "request-appendix", "request-attachment"].includes(document.kind),
        );
        const responseDocuments = c.documents.filter(
          (document) =>
            document.requestId === request.id &&
            [
              "authority-response-appendix",
              "authority-response-attachment",
              "subject-response-attachment",
            ].includes(document.kind),
        );
        return (
          <div key={request.id}>
            <section className="request-documents-section">
              <h4>
                Запрос в {authorityLabel}{" "}
                <span className={`badge ${(request.responseSigned || (request.template === "other" && request.responded)) ? "green" : "blue"}`}>
                  {authorityRequestStatusLabel(request)}
                </span>
              </h4>
              <div className="request-documents-list">
                {documents.map((document) => (
                  <div className="request-document-row" key={document.name}>
                    <span>{document.name}</span>
                    {document.dataUrl ? <a className="button" href={document.dataUrl} download={document.filename || document.name}>Скачать</a> : <Button onClick={() => onDocument(document.kind, document)}>Просмотр</Button>}
                  </div>
                ))}
              </div>
            </section>
            {(request.responded || request.responsePrepared) && (
              <section className="request-documents-section">
                <h4>Ответ {authorityLabel}</h4>
                <div className="request-documents-list">
                  {responseDocuments.map((document) => (
                    <div
                      className="request-document-row"
                      key={`${document.kind}-${document.name}`}
                    >
                      <span>{document.name}</span>
                      {document.dataUrl ? (
                        <a
                          className="button"
                          href={document.dataUrl}
                          download={document.filename || document.name}
                        >
                          Скачать
                        </a>
                      ) : (
                        <Button
                          onClick={() => onDocument(document.kind, document)}
                        >
                          Просмотр
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        );
      })}
      {finalResponse && (
        <section className="request-documents-section">
          <h4>{responseDocumentLabel(c)}</h4>
          <div className="request-documents-list">
            <div className="request-document-row">
              <span>{finalResponse.name}{documentNumberLabel(finalResponse)}</span>
              <Button
                onClick={() => onDocument(finalResponse.kind, finalResponse)}
              >
                Просмотр
              </Button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function SubjectRequestMaterials({
  c,
  role,
  onDocument,
}: {
  c: ObjectionCase;
  role: Role;
  onDocument: (kind: string, document?: CaseDocument) => void;
}) {
  const isApplicantCabinet = isApplicantCase(c, role);
  const requests = c.requests.filter(request => isSubjectRequest(c, request, role));
  const decisionProject =
    isApplicantCabinet && c.decisionProjectRouting?.channel === "saq" && Boolean(c.decisionProjectRouting.sentAt)
      ? c.documents
          .filter((document) => document.kind === "decision-project")
          .at(-1)
      : undefined;
  const comment = isApplicantCabinet
    ? c.documents
        .filter((document) => document.kind === "decision-project-comment")
        .at(-1)
    : undefined;
  const hearingNotice =
    isApplicantCabinet && hasSubjectSaqCabinet(c)
      ? c.documents.filter((document) => document.kind === "hearing").at(-1)
      : undefined;
  const finalResponse = c.delivery?.recipientRoles?.includes(role)
    ? c.documents
        .filter((document) => document.kind === "final-response")
        .at(-1)
    : undefined;

  const documentRow = (document: CaseDocument) => (
    <div
      className="request-document-row"
      key={`${document.kind}-${document.name}`}
    >
      <span>{document.name}{documentNumberLabel(document)}</span>
      {document.dataUrl ? (
        <a
          className="button"
          href={document.dataUrl}
          download={document.filename || document.name}
        >
          Скачать
        </a>
      ) : (
        <Button onClick={() => onDocument(document.kind, document)}>
          Просмотр
        </Button>
      )}
    </div>
  );

  const sortedDocuments = (documents: CaseDocument[]) =>
    documents
      .slice()
      .sort(
        (left, right) =>
          right.date.localeCompare(left.date) ||
          c.documents.indexOf(right) - c.documents.indexOf(left),
      );
  const latestDocumentDate = (documents: CaseDocument[], fallback = "") =>
    documents.reduce(
      (latest, document) => (document.date > latest ? document.date : latest),
      fallback,
    );
  const sections: Array<{
    key: string;
    date: string;
    order: number;
    documentOrder: number;
    content: ReactNode;
  }> = [];
  let sectionOrder = 0;
  const addSection = (
    key: string,
    date: string,
    content: ReactNode,
    documents: CaseDocument[],
  ) => {
    const documentOrder = Math.max(
      -1,
      ...documents.map((document) => c.documents.indexOf(document)),
    );
    sections.push({ key, date, order: sectionOrder++, documentOrder, content });
  };

  requests.forEach((request) => {
    const requestDocuments = c.documents.filter(
      (document) =>
        document.requestId === request.id &&
        ["request", "request-appendix"].includes(document.kind),
    );
    const responseDocuments = c.documents.filter(
      (document) =>
        document.requestId === request.id &&
        ["subject-response-attachment", "response-attachment"].includes(
          document.kind,
        ),
    );
    addSection(
      `request-${request.id}`,
      latestDocumentDate(requestDocuments, request.date),
      <section className="request-documents-section">
        <h4>Запрос № {requestNumber(c, request)}</h4>
        <div className="request-documents-list">
          {sortedDocuments(requestDocuments).map(documentRow)}
        </div>
      </section>,
      requestDocuments,
    );
    if ((request.responded || request.responsePrepared) && responseDocuments.length > 0) {
      addSection(
        `response-${request.id}`,
        latestDocumentDate(responseDocuments, request.responded || request.responsePrepared),
        <section className="request-documents-section">
          <h4>Ответ на запрос</h4>
          <div className="request-documents-list">
            {sortedDocuments(responseDocuments).map(documentRow)}
          </div>
        </section>,
        responseDocuments,
      );
    }
  });

  if (decisionProject) {
    addSection(
      "decision-project",
      decisionProject.date,
      <section className="request-documents-section">
        <h4>Проект решения</h4>
        <div className="request-documents-list">
          {documentRow(decisionProject)}
        </div>
      </section>,
      [decisionProject],
    );
  }
  if (comment) {
    addSection(
      "decision-project-comment",
      comment.date,
      <section className="request-documents-section">
        <h4>Замечание к проекту решения</h4>
        <div className="request-documents-list">{documentRow(comment)}</div>
      </section>,
      [comment],
    );
  }
  if (hearingNotice) {
    addSection(
      "hearing-notice",
      hearingNotice.date,
      <section className="request-documents-section">
        <h4>Извещение о заслушивании</h4>
        <div className="request-documents-list">
          {documentRow(hearingNotice)}
        </div>
      </section>,
      [hearingNotice],
    );
  }
  if (finalResponse) {
    addSection(
      "final-response",
      finalResponse.date,
      <section className="request-documents-section">
        <h4>{responseDocumentLabel(c)}</h4>
        <div className="request-documents-list">
          {documentRow(finalResponse)}
        </div>
      </section>,
      [finalResponse],
    );
  }
  sections.sort(
    (left, right) =>
      right.date.localeCompare(left.date) ||
      right.documentOrder - left.documentOrder ||
      right.order - left.order,
  );

  return (
    <>
      <h3 className="form-section">Материалы и результаты рассмотрения</h3>
      {!sections.length && <p className="muted">Направленные вам материалы появятся здесь по мере рассмотрения обращения.</p>}
      {sections.map((section) => (
        <Fragment key={section.key}>{section.content}</Fragment>
      ))}
    </>
  );
}

export default function CaseWorkspace({
  c,
  date,
  tab,
  role,
  commissionMeetingCompleted = false,
  recommendations = [],
  onBack,
  onTab,
  onAction,
  onDocument,
  onUpload,
  selectedRequestId,
  onSaveIssueDescription,
}: {
  c: ObjectionCase;
  /** Текущая дата демонстрационного календаря SAQ. */
  date?: string;
  tab: CaseTab;
  role: Role;
  commissionMeetingCompleted?: boolean;
  recommendations?: CaseRecommendation[];
  onBack: () => void;
  onTab: (tab: CaseTab) => void;
  onAction: (action: Action, role: Role, requestId?: string) => void;
  onDocument: (kind: string, document?: CaseDocument) => void;
  onUpload: () => void;
  selectedRequestId?: string;
  onSaveIssueDescription?: (pointId: string, description: string) => void;
}) {
  const [protocolHistoryOpen, setProtocolHistoryOpen] = useState(false);
  const agendaDetails = c.agendaDetails;
  const isActionComplaint = c.appealType === "Жалоба на действие/бездействие";
  const actionAppealAuthorities = agendaDetails?.actionAppealAuthorities || [];
  const requirementFiles = applicantRequirementFiles(c);
  const powerOfAttorney = c.documents.find(
    (document) =>
      document.kind === "attachment" &&
      document.text === "Доверенность представителя",
  );
  const decisionKindLabel =
    agendaDetails?.decisionKind === "prescription-audit"
      ? "Предписание на аудиторский отчет"
      : agendaDetails?.decisionKind === "prescription-preventive"
        ? "Предписание по профилактическому контролю"
        : agendaDetails?.decisionKind === "preventive-control-act"
          ? "Акт о результате профилактического контроля"
          : agendaDetails?.decisionKind === "quality-control"
            ? "Контроль качества"
            : agendaDetails?.decisionKind === "administrative-act"
              ? "Административный акт"
              : undefined;
  const hideRequestBlocks =
    role === "commission" ||
    c.status === "documents_review" ||
    c.status === "commission_members" ||
    c.status === "commission_voting";
  const isClosed = CLOSED.includes(c.status);
  const currentExecutionDeadline = executionDeadline(c, role);
  const authorityRequests = c.requests.filter((request) =>
    isRequestForAuthority(request, role),
  );
  const authorityHasPendingRequest = authorityRequests.some(
    (request) => !request.responseSigned,
  );
  const subjectRequest =
    isSubjectRole(role)
      ? c.requests.find(
          (request) =>
            isSubjectRequest(c, request, role) &&
            (!selectedRequestId || request.id === selectedRequestId) &&
            !request.responded,
        )
      : undefined;
  const subjectProjectRouting =
    isSubjectRole(role) &&
    !selectedRequestId &&
    subjectRoleForCase(c) === role &&
    c.status === "decision_project_comments" &&
    c.decisionProjectRouting?.channel === "saq"
      ? c.decisionProjectRouting
      : undefined;
  const subjectProjectReceivedAt =
    subjectProjectRouting?.receivedAt || subjectProjectRouting?.sentAt;
  const subjectProjectCommentsDeadline = subjectProjectReceivedAt
    ? subjectProjectRouting?.commentsDeadline ||
      addWorkdays(subjectProjectReceivedAt, 2)
    : undefined;
  const subjectCanCommentOnDecisionProject =
    Boolean(subjectProjectRouting) &&
    Boolean(
      !date ||
        !subjectProjectCommentsDeadline ||
        date <= subjectProjectCommentsDeadline,
    );
  const recipientLimited = isAuthorityRole(role) || isSubjectRole(role);
  const isCommission = role === "commission";
  const showIntakeChannel =
    role === "work" || role === "deputy" || role === "director";
  const visibleStatus = caseStatusLabelForRole(c, role);
  const authorityAnswerSent =
    isAuthorityRole(role) && visibleStatus === "Ответ направлен";
  const visibleDocuments = c.documents.filter((document) => {
    if (document.kind === "subject-response-attachment" && c.requests.some(request => request.id === document.requestId && request.responsePrepared && !request.responded)) return false;
    return !isCommission || (document.kind !== "conclusion" && commissionCanViewCertificate(document));
  });
  const visibleHistory = isCommission
    ? c.history.filter(
        (event) =>
          !/заключени[ея] по обращению/i.test(`${event.title} ${event.text}`),
      )
    : c.history;
  const canViewOverview = !recipientLimited || isAuditAuthorityForCase(c, role) || isApplicantCase(c, role);
  const activeTab = (tab === "overview" && !canViewOverview) || (isSubjectRole(role) && !["overview", "review"].includes(tab)) ? "review" : tab;
  const commissionNextAction =
    role === "commission" ? nextAction(c, role) : null;
  const commissionCurrentTaskHidden =
    role === "commission" &&
    ((commissionMeetingCompleted && c.status !== "protocol") ||
      Boolean(
        commissionNextAction && commissionNextAction.role !== "commission",
      ));
  return (
    <>
      <div className="back-row">
        <button className="text-button" onClick={onBack}>
          ← К реестру обращений
        </button>
      </div>
      <PageHeading
        title={`${c.appealType || "Обращение"} ${c.id}`}
        subtitle={isAuthorityRole(role) || isCommission ? c.org : `${c.org} · Язык обращения: ${c.appealLanguage === "kk" ? "казахский" : c.appealLanguage === "ru" ? "русский" : "не указан"}`}
        action={
          <>
            {visibleStatus && (
              <span className={`badge ${authorityAnswerSent ? "green" : "blue"}`}>
                {visibleStatus}
              </span>
            )}
            {(!recipientLimited || isApplicantCase(c, role)) && (
              <Button onClick={() => onDocument("original")}>
                {isSubjectRole(role) ? "Поданное обращение" : "Исходное обращение"}
              </Button>
            )}
          </>
        }
      />
      <div className="detail-layout">
        <section className="card">
          <div className="tabs">
            {(
              [
                ["overview", "Обращение"],
                [
                  "review",
                  role === "commission" || isAuthorityRole(role)
                    ? "Материалы и результаты"
                    : "Процесс рассмотрения",
                ],
                ["documents", "Документы"],
                ["history", "История"],
              ] as [CaseTab, string][]
            )
              .filter(
                ([value]) =>
                  (role !== "commission" || value !== "history") && (!recipientLimited ||
                  value === "review" ||
                  (value === "overview" && canViewOverview)),
              )
              .map(([value, label]) => (
                <button
                  key={value}
                  className={activeTab === value ? "active" : ""}
                  onClick={() => onTab(value)}
                >
                  {label}
                  {value === "documents" && (
                    <span className="count">{visibleDocuments.length + 2}</span>
                  )}
                </button>
              ))}
          </div>
          <div className={`card-body${activeTab === "overview" && canViewOverview ? " case-overview" : ""}`}>
            {activeTab === "overview" && canViewOverview && (
              <>
                {(!isAuthorityRole(role) || authorityHasPendingRequest) &&
                  !commissionCurrentTaskHidden && (
                    <div className="consideration-entry">
                      <div>
                        <strong>Рассмотрение обращения</strong>
                        <p>
                          Текущая задача, этапы и действия по делу доступны в
                          процессе рассмотрения.
                        </p>
                      </div>
                      <Button primary onClick={() => onTab("review")}>
                        Открыть процесс рассмотрения
                      </Button>
                    </div>
                  )}
                <CaseInfoSection id="appeal-details-heading" title="Сведения об обращении">
                    <div className="facts case-overview-metadata">
                      <Fact
                        label="Вид обращения"
                        value={c.appealType ?? TYPES[c.type]}
                      />
                      <Fact label="Номер обращения в системе" value={c.id} />
                      {!isAuthorityRole(role) && !isCommission && <Fact label="Язык обращения" value={c.appealLanguage === "kk" ? "Казахский" : c.appealLanguage === "ru" ? "Русский" : "Не указан"} />}
                      <Fact
                        label="Портал/цифровая система, по которой поступило обращение"
                        value={c.channel}
                        wide
                      />
                      <Fact
                        label="Номер возражения, жалобы, заявления"
                        value={c.appealNumber}
                      />
                      <Fact
                        label="Дата возражения, жалобы, заявления"
                        value={formatDate(c.appealDate)}
                      />
                      <Fact
                        label="Дата получения документа"
                        value={formatDate(c.document.received)}
                      />
                    </div>
                </CaseInfoSection>
                <CaseObjectInformation c={c} />
                <CaseInfoSection id="appeal-general-heading" title="Общая информация">
                    <div className="facts case-overview-general">
                      {c.postalAddress && <Fact label="Почтовый адрес" value={c.postalAddress} />}
                      {powerOfAttorney && (
                        <Fact
                          label="Доверенность"
                          value={
                            powerOfAttorney.dataUrl ? (
                              <a
                                href={powerOfAttorney.dataUrl}
                                download={
                                  powerOfAttorney.filename || powerOfAttorney.name
                                }
                              >
                                {powerOfAttorney.filename || powerOfAttorney.name}
                              </a>
                            ) : (
                              powerOfAttorney.filename || powerOfAttorney.name
                            )
                          }
                          wide
                        />
                      )}
                      {!isActionComplaint && (
                        <Fact
                          label="Орган аудита (КВГА/ДВГА)"
                          value={c.issuer}
                          wide
                        />
                      )}
                      {!isActionComplaint && c.document.number && (
                        <Fact
                          label={`Номер: ${c.document.name}`}
                          value={c.document.number}
                        />
                      )}
                      {!isActionComplaint && c.document.number && (
                        <Fact
                          label={`Дата: ${c.document.name}`}
                          value={formatDate(c.document.date)}
                        />
                      )}
                      {actionAppealAuthorities.flatMap((item, index) => [
                        <Fact
                          key={`action-issuer-${index}`}
                          label={`Орган аудита (КВГА/ДВГА) ${index + 1}`}
                          value={item.issuer}
                          wide
                        />,
                        <Fact
                          key={`action-number-${index}`}
                          label={`Номер первичного обращения в ДВГА/КВГА ${index + 1}`}
                          value={item.documentNumber}
                        />,
                        <Fact
                          key={`action-date-${index}`}
                          label={`Дата первичного обращения в ДВГА/КВГА ${index + 1}`}
                          value={formatDate(item.documentDate)}
                        />,
                      ])}
                      {isActionComplaint && (
                        <Fact
                          label="Связано с государственной закупкой"
                          value={agendaDetails?.procurementNumber ? "Да" : "Нет"}
                        />
                      )}
                      {c.type === "notice" && (
                        <Fact label="Сумма, тенге" value={formatMoney(c.amount)} />
                      )}
                      {agendaDetails?.procurementMethod && (
                        <Fact
                          label="Способ закупки"
                          value={agendaDetails.procurementMethod}
                        />
                      )}
                      {agendaDetails?.customerName && (
                        <Fact
                          label="Наименование заказчика"
                          value={agendaDetails.customerName}
                          wide
                        />
                      )}
                      {agendaDetails?.customerBin && (
                        <Fact
                          label="БИН заказчика"
                          value={agendaDetails.customerBin}
                        />
                      )}
                      {agendaDetails?.procurementNumber && (
                        <Fact
                          label="Номер государственной закупки"
                          value={agendaDetails.procurementNumber}
                        />
                      )}
                      {agendaDetails?.lotNumber && (
                        <Fact label="Номер лота" value={agendaDetails.lotNumber} />
                      )}
                      {agendaDetails?.procurementSubject && (
                        <Fact
                          label={procurementSubjectFieldLabel(appealLanguage(c))}
                          value={agendaDetails.procurementSubject}
                          wide
                        />
                      )}
                      {decisionKindLabel && (
                        <Fact
                          label="Вид обжалуемого решения"
                          value={decisionKindLabel}
                        />
                      )}
                      {agendaDetails?.relatedDocumentNumber && (
                        <Fact
                          label={
                            agendaDetails.decisionKind === "prescription-audit"
                              ? "Номер аудиторского отчета"
                              : "Номер профилактического контроля"
                          }
                          value={agendaDetails.relatedDocumentNumber}
                        />
                      )}
                      {agendaDetails?.relatedDocumentDate && (
                        <Fact
                          label={
                            agendaDetails.decisionKind === "prescription-audit"
                              ? "Дата подписания аудиторского отчета"
                              : "Дата подписания профилактического контроля"
                          }
                          value={formatDate(agendaDetails.relatedDocumentDate)}
                        />
                      )}
                      {requirementFiles.length > 0 && (
                        <Fact
                          label="Требования заявителя"
                          value={requirementFiles.map((document, index) => (
                            <span key={`${document.filename}-${index}`}>
                              {index > 0 && ", "}
                              {document.dataUrl ? (
                                <a
                                  href={document.dataUrl}
                                  download={document.filename || document.name}
                                >
                                  {document.filename || document.name}
                                </a>
                              ) : (
                                document.filename || document.name
                              )}
                            </span>
                          ))}
                          wide
                        />
                      )}
                      <Fact
                        label={
                          c.appealType === "Заявление"
                            ? statementFieldLabel(appealLanguage(c))
                            : "Краткое описание"
                        }
                        value={c.request}
                        wide
                      />
                      {c.subjectAppeal?.draft.circumstances && (
                        <Fact label="Обстоятельства" value={c.subjectAppeal.draft.circumstances} wide />
                      )}
                    </div>
                    {isSubjectRole(role) && c.documents.some(document => document.kind === "attachment" && document.dataUrl) && <section className="request-documents-section"><h4>Приложения к обращению</h4><div className="request-documents-list">{c.documents.filter(document => document.kind === "attachment" && document.dataUrl).map((document, index) => <div className="request-document-row" key={index}><span>{document.filename || document.name}</span><a className="button" href={document.dataUrl} download={document.filename || document.name}>Скачать</a></div>)}</div></section>}
                    {["work", "deputy", "director", "demo-superuser"].includes(role) && <LanguageOverview c={c} />}
                    {c.affectedParties && <Notice>{c.affectedParties}</Notice>}
                    {c.type === "notice" && (
                      <Notice>
                        На период рассмотрения возражения срок исполнения
                        уведомления приостанавливается. Неоспоренные пункты
                        учитываются отдельно. Применение меры по п. 28 Правил № 598
                        также приостанавливается на этот период.
                      </Notice>
                    )}
                </CaseInfoSection>
                <CaseReviewInformation c={c} role={role} onSaveDescription={onSaveIssueDescription} />
              </>
            )}
            {activeTab === "review" &&
              (isAuthorityRole(role) ? (
                <>
                  {authorityHasPendingRequest && (
                    <ConsiderationProcess
                      c={c}
                      date={date}
                      role={role}
                      recommendations={recommendations}
                      onAction={onAction}
                      onHistory={() => onTab("history")}
                      hideStages
                    />
                  )}
                  <AuthorityRequestMaterials
                    c={c}
                    role={role}
                    onDocument={onDocument}
                  />
                </>
              ) : (
                <>
                  {isSubjectRole(role) ? (
                    (subjectRequest || subjectCanCommentOnDecisionProject) && (
                      <section className="consideration-process">
                        <div className="consideration-task">
                          <div>
                            <span className="consideration-eyebrow">
                              Текущая задача
                            </span>
                            <h4>
                              {subjectCanCommentOnDecisionProject
                                ? subjectProjectRouting?.commentDraft ? "Подписать замечание к проекту решения" : "Подготовить замечание к проекту решения"
                                : subjectRequest?.responseApproved ? "Подписать ответ на запрос" : subjectRequest?.responsePrepared ? "Согласовать ответ на запрос" : "Подготовить ответ на запрос"}
                            </h4>
                            {!subjectCanCommentOnDecisionProject && subjectRequest && (
                              <p>Запрос № {requestNumber(c, subjectRequest)} от {formatDate(subjectRequest.sent || subjectRequest.date)}</p>
                            )}
                            <p>
                              {subjectCanCommentOnDecisionProject
                                ? subjectProjectRouting?.commentDraft ? "Подпишите замечание, чтобы направить его рабочему органу." : "После подготовки подпишите замечание для направления рабочему органу."
                                : subjectRequest?.responseApproved ? "Подпишите ответ для направления рабочему органу." : subjectRequest?.responsePrepared ? "Проверьте и согласуйте подготовленный ответ." : "Вложите ответ для согласования и подписания."}
                            </p>
                          </div>
                          <div className="consideration-task-action">
                            <Button
                              primary
                              disabled={
                                subjectCanCommentOnDecisionProject
                                  ? false
                                  : !subjectRequest
                              }
                              onClick={() =>
                                onAction(
                                  subjectCanCommentOnDecisionProject
                                    ? subjectProjectRouting?.commentDraft ? "sign-decision-project-comment" : "submit-decision-project-comment"
                                    : subjectRequest?.responseApproved ? "sign-response" : subjectRequest?.responsePrepared ? "approve-response" : "subject-response",
                                  role,
                                  subjectRequest?.id,
                                )
                              }
                            >
                              {subjectCanCommentOnDecisionProject
                                ? subjectProjectRouting?.commentDraft ? "Подписать замечание" : "Подготовить замечание"
                                : subjectRequest
                                  ? subjectRequest.responseApproved ? "Подписать ответ" : subjectRequest.responsePrepared ? "Согласовать ответ" : "Подготовить ответ"
                                  : "Ответ направлен"}
                            </Button>
                          </div>
                        </div>
                      </section>
                    )
                  ) : commissionCurrentTaskHidden ? null : (
                    <ConsiderationProcess
                      c={c}
                      date={date}
                      role={role}
                      recommendations={recommendations}
                      onAction={onAction}
                      onHistory={() => onTab("history")}
                      hideStages={["commission", "dvga", "kvga"].includes(role)}
                    />
                  )}
                  {isSubjectRole(role) && (
                    <SubjectRequestMaterials
                      c={c}
                      role={role}
                      onDocument={onDocument}
                    />
                  )}
                  {!isSubjectRole(role) && (
                    <>
                      <h3 className="form-section">
                        Материалы и результаты рассмотрения
                      </h3>
                      {!isCommission && (() => {
                        const conclusions = c.documents.filter(
                          (document) => document.kind === "conclusion",
                        );
                        return conclusions.length ? (
                          <section className="request-documents-section">
                            <h4>Заключение по обращению</h4>
                            <div className="request-documents-list">
                              {conclusions.map((document) => (
                                <div
                                  className="request-document-row"
                                  key={`${document.name}-${document.date}`}
                                >
                                  <span>
                                    {document.name}
                                    {c.conclusionRegistration && (
                                      <small>
                                        {` №${c.conclusionRegistration.number} от ${formatDate(c.conclusionRegistration.date)}`}
                                      </small>
                                    )}
                                  </span>
                                  {document.dataUrl ? (
                                    <a
                                      className="button"
                                      href={document.dataUrl}
                                      download={
                                        document.filename || document.name
                                      }
                                    >
                                      Скачать
                                    </a>
                                  ) : (
                                    <Button
                                      onClick={() =>
                                        onDocument(document.kind, document)
                                      }
                                    >
                                      Просмотр
                                    </Button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </section>
                        ) : null;
                      })()}
                      {!isCommission && (
                        <MotivatedResponseRoutingSection
                          c={c}
                          onDocument={onDocument}
                        />
                      )}
                      {!isCommission && (
                        <ResponseDocumentSection
                          c={c}
                          onDocument={onDocument}
                        />
                      )}
                      {!isCommission &&
                        (() => {
                          const hearingProtocols = c.documents.filter(
                            (document) =>
                              document.kind === "hearing-protocol-attachment",
                          );
                          return hearingProtocols.length ? (
                            <section className="request-documents-section">
                              <h4>Протокол заслушивания</h4>
                              <div className="request-documents-list">
                                {hearingProtocols.map((document) => (
                                  <div
                                    className="request-document-row"
                                    key={`${document.name}-${document.date}`}
                                  >
                                    <span>{document.name}</span>
                                    {document.dataUrl ? (
                                      <a
                                        className="button"
                                        href={document.dataUrl}
                                        download={
                                          document.filename || document.name
                                        }
                                      >
                                        Скачать
                                      </a>
                                    ) : (
                                      <Button
                                        onClick={() =>
                                          onDocument(document.kind, document)
                                        }
                                      >
                                        Просмотр
                                      </Button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </section>
                          ) : null;
                        })()}
                      {(() => {
                        const hearingArguments = c.documents.filter(
                          (document) =>
                            document.kind === "hearing-additional-arguments",
                        );
                        return hearingArguments.length ? (
                          <section className="request-documents-section">
                            <h4>Дополнительные доводы после заслушивания</h4>
                            <div className="request-documents-list">
                              {hearingArguments.map((document) => (
                                <div
                                  className="request-document-row"
                                  key={`${document.name}-${document.date}`}
                                >
                                  <span>{document.name}</span>
                                  <Button
                                    onClick={() =>
                                      onDocument(document.kind, document)
                                    }
                                  >
                                    Просмотр
                                  </Button>
                                </div>
                              ))}
                            </div>
                          </section>
                        ) : null;
                      })()}
                      {(() => {
                        const recommendations = c.documents.filter((document) =>
                          [
                            "recommendation",
                            "recommendation-attachment",
                            "recommendation-response-attachment",
                          ].includes(document.kind),
                        );
                        return recommendations.length ? (
                          <section className="request-documents-section">
                            <h4>Рекомендации</h4>
                            <div className="request-documents-list">
                              {recommendations.map((document) => (
                                <div
                                  className="request-document-row"
                                  key={`${document.name}-${document.date}`}
                                >
                                  <span>
                                    {document.name}
                                    {document.kind ===
                                      "recommendation-attachment" && (
                                      <small>Вложение к рекомендации</small>
                                    )}
                                    {document.kind ===
                                      "recommendation-response-attachment" && (
                                      <small>
                                        Вложение к ответу на рекомендацию
                                      </small>
                                    )}
                                  </span>
                                  {document.dataUrl ? (
                                    <a
                                      className="button"
                                      href={document.dataUrl}
                                      download={
                                        document.filename || document.name
                                      }
                                    >
                                      Скачать
                                    </a>
                                  ) : (
                                    <Button
                                      onClick={() =>
                                        onDocument(document.kind, document)
                                      }
                                    >
                                      Просмотр
                                    </Button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </section>
                        ) : null;
                      })()}
                      {!isCommission && <DecisionProjectRoutingSection c={c} onDocument={onDocument} />}
                      {(() => {
                        const decisionProject = c.documents
                          .filter(
                            (document) => document.kind === "decision-project",
                          )
                          .at(-1);
                        const projectComments = c.documents.filter((document) =>
                          [
                            "decision-project-comment",
                            "decision-project-comment-attachment",
                          ].includes(document.kind) && !(c.decisionProjectRouting?.commentChannel && c.decisionProjectRouting.commentChannel !== "Кабинет SAQ" && document.kind === "decision-project-comment" && !document.dataUrl),
                        );
                        const externalComment = Boolean(c.decisionProjectRouting?.commentReceivedAt && c.decisionProjectRouting?.commentChannel && c.decisionProjectRouting.commentChannel !== "Кабинет SAQ");
                        return decisionProject || projectComments.length > 0 || externalComment ? (
                          <>
                            {(projectComments.length > 0 || externalComment) && (
                              <section className="request-documents-section">
                                <h4>Замечание к проекту решения</h4>
                                <div className="request-documents-list">
                                  {projectComments.map((document) => (
                                    <div
                                      className="request-document-row"
                                      key={`${document.kind}-${document.name}-${document.date}`}
                                    >
                                      <span>{document.name}{externalComment && document.kind === "decision-project-comment-attachment" && <>{c.decisionProjectRouting?.commentRegistrationNumber && ` · № ${c.decisionProjectRouting.commentRegistrationNumber}`}{c.decisionProjectRouting?.commentReceivedAt && ` от ${formatDate(c.decisionProjectRouting.commentReceivedAt)}`}{c.decisionProjectRouting?.commentChannel && ` · ${c.decisionProjectRouting.commentChannel}`}</>}</span>
                                      {document.dataUrl ? (
                                        <a
                                          className="button"
                                          href={document.dataUrl}
                                          download={
                                            document.filename || document.name
                                          }
                                        >
                                          Скачать
                                        </a>
                                      ) : (
                                        <Button
                                          onClick={() =>
                                            onDocument(document.kind, document)
                                          }
                                        >
                                          Просмотр
                                        </Button>
                                      )}
                                    </div>
                                  ))}
                                  {externalComment && projectComments.length === 0 && c.decisionProjectRouting?.commentText && <div className="request-document-row"><span style={{ whiteSpace: "pre-wrap" }}>{c.decisionProjectRouting.commentText}</span></div>}
                                </div>
                              </section>
                            )}
                            {decisionProject && !isCommission && (
                              <section className="request-documents-section">
                                <h4>Проект решения</h4>
                                <div className="request-documents-list">
                                  <div className="request-document-row">
                                    <span>{decisionProject.name}{documentNumberLabel(decisionProject)}</span>
                                    <div className="request-document-actions">
                                      <Button
                                        onClick={() =>
                                          onDocument(
                                            decisionProject.kind,
                                            decisionProject,
                                          )
                                        }
                                      >
                                        Просмотр
                                      </Button>
                                      <Button
                                        onClick={() =>
                                          downloadFile(
                                            `${c.id}-проект-решения.doc`,
                                            wordDocumentHtml({
                                              c,
                                              kind: decisionProject.kind,
                                              document: decisionProject,
                                            }),
                                            "application/msword",
                                          )
                                        }
                                      >
                                        Скачать Word
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              </section>
                            )}
                          </>
                        ) : null;
                      })()}
                      {(() => {
                        const protocol = c.documents
                          .filter((document) => document.kind === "protocol")
                          .at(-1);
                        const protocolMeeting = protocol?.snapshot?.meeting ?? c.meeting;
                        const protocolRegistrationDate = protocolMeeting?.signed || (protocol?.name === "Подписанный протокол заседания" ? protocol.date : undefined);
                        return protocol ? (
                          <section className="request-documents-section">
                            <h4>Протокол заседания</h4>
                            <div className="request-documents-list">
                              <div className="request-document-row">
                                <span>{protocol.name}{protocolMeeting?.number ? ` · № ${protocolMeeting.number}` : ""}{protocolMeeting?.number && protocolRegistrationDate ? ` от ${formatDate(protocolRegistrationDate)}` : ""}<small style={{ display: "block" }}>{documentLanguageLabel(c, protocol)}</small></span>
                                <div className="request-document-actions">
                                  {languagesForDocument(c, protocol.kind, protocol).map(language => <Button key={language} onClick={() => onDocument(protocol.kind, { ...protocol, viewLanguage: language })}>{protocol.languages?.length === 2 ? `Просмотр ${language === "kk" ? "KZ" : "RU"}` : "Просмотр"}</Button>)}
                                  <Button
                                    onClick={() =>
                                      downloadFile(
                                        `${c.id}-протокол.doc`,
                                        wordDocumentHtml({
                                          c,
                                          kind: protocol.kind,
                                          document: protocol,
                                        }),
                                        "application/msword",
                                      )
                                    }
                                  >
                                    {protocol.languages?.length === 2 ? "Скачать комплект" : "Скачать Word"}
                                  </Button>
                                  {(role === "work" || role === "director" || role === "demo-superuser") && Boolean(c.meeting?.protocolVersions?.length) && (
                                    <Button onClick={() => setProtocolHistoryOpen(true)}>
                                      История изменений
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </div>
                            {protocolHistoryOpen && (role === "work" || role === "director" || role === "demo-superuser") && c.meeting?.protocolVersions?.length ? (
                              <Modal title="История изменений протокола" wide onClose={() => setProtocolHistoryOpen(false)}>
                                <ProtocolVersions versions={c.meeting.protocolVersions} status={c.status} />
                              </Modal>
                            ) : null}
                          </section>
                        ) : null;
                      })()}
                      <CertificateDocuments c={c} role={role} onDocument={onDocument} />
                      {[
                        "demo-superuser",
                        "work",
                        "commission",
                        "dvga",
                        "kvga",
                      ].includes(role) &&
                        [
                          {
                            title: "Ответ ДВГА",
                            requests: c.requests.filter(
                              (request) =>
                                !!request.sent &&
                                request.template !== "other" &&
                                request.recipient
                                  .toUpperCase()
                                  .includes("ДВГА"),
                            ),
                          },
                          {
                            title: "Ответ других органов",
                            requests: c.requests.filter(
                              (request) =>
                                !!request.sent && request.template === "other",
                            ),
                          },
                          {
                            title: "Ответ КВГА",
                            requests: c.requests.filter(
                              (request) =>
                                !!request.sent &&
                                request.template !== "other" &&
                                request.recipient
                                  .toUpperCase()
                                  .includes("КВГА"),
                            ),
                          },
                        ].map((group) => {
                          if (!group.requests.length) return null;
                          const responseMaterials = group.requests.flatMap(
                            (request) => {
                              if (!request.responded) return [];
                              const isAuthorityRequest =
                                request.template !== "other";
                              const hasResponseAppendix = c.documents.some(
                                (document) =>
                                  document.requestId === request.id &&
                                  document.kind ===
                                    "authority-response-appendix",
                              );
                              return c.documents.filter(
                                (document) =>
                                  document.requestId === request.id &&
                                  !isSyntheticExternalResponse(document, request) &&
                                  !isSyntheticAuthorityResponse(document) &&
                                  (isAuthorityRequest
                                    ? [
                                        "authority-response",
                                        "authority-response-appendix",
                                        "authority-response-attachment",
                                        "response-attachment",
                                        ...(hasResponseAppendix
                                          ? []
                                          : ["request-appendix"]),
                                      ]
                                    : [
                                        "response-attachment",
                                        "subject-response-attachment",
                                        "position",
                                      ]
                                  ).includes(document.kind),
                              );
                            },
                          );
                          const awaitingResponse = group.requests.some(
                            (request) => !request.responded,
                          );
                          return (
                            <section
                              className="request-documents-section"
                              key={group.title}
                            >
                              <h4>{group.title}</h4>
                              {responseMaterials.length > 0 && (
                                <div className="request-documents-list">
                                  {responseMaterials.map((document) => (
                                    <div
                                      className="request-document-row"
                                      key={`response-${document.requestId}-${document.name}`}
                                    >
                                      <span>{document.name}{(() => { const request = c.requests.find((item) => item.id === document.requestId); const number = request && responseNumber(c, request); const date = request && signedResponseDate(request); return number && date ? ` · № ${number} от ${formatDate(date)}` : ""; })()}</span>
                                      {document.dataUrl ? (
                                        <a
                                          className="button"
                                          href={document.dataUrl}
                                          download={
                                            document.filename || document.name
                                          }
                                        >
                                          Скачать
                                        </a>
                                      ) : (
                                        <Button
                                          onClick={() =>
                                            onDocument(
                                              document.kind ===
                                                "request-appendix"
                                                ? "authority-response-appendix"
                                                : document.kind,
                                              document,
                                            )
                                          }
                                        >
                                          Просмотр
                                        </Button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                              {awaitingResponse && (
                                <p className="muted">
                                  Ожидается поступление ответа.
                                </p>
                              )}
                            </section>
                          );
                        })}
                      {(!hideRequestBlocks || role === "commission" || role === "work") &&
                        c.requests.length > 0 && (
                          <>
                            {[
                              {
                                title: "Запрос в ДВГА",
                                requests: c.requests.filter(
                                  (request) =>
                                    request.template !== "other" &&
                                    request.recipient
                                      .toUpperCase()
                                      .includes("ДВГА"),
                                ),
                              },
                              {
                                title: "Запрос в КВГА",
                                requests: c.requests.filter(
                                  (request) =>
                                    request.template !== "other" &&
                                    request.recipient
                                      .toUpperCase()
                                      .includes("КВГА"),
                                ),
                              },
                              {
                                title: "Запрос в другие органы",
                                requests: c.requests.filter(
                                  (request) => request.template === "other",
                                ),
                              },
                            ].map(
                              (group) =>
                                group.requests.length > 0 && (
                                  <section
                                    className="request-documents-section"
                                    key={group.title}
                                  >
                                    <h4>{group.title}</h4>
                                    <div className="request-documents-list">
                                      {group.requests.flatMap((request) =>
                                        c.documents
                                          .filter(
                                            (document) =>
                                              document.requestId ===
                                                request.id &&
                                              !isSyntheticExternalResponse(document, request) &&
                                              !isSyntheticAuthorityResponse(document) &&
                                              !(
                                                request.template !== "other" &&
                                                !!request.responded &&
                                                [
                                                  "authority-response-appendix",
                                                  "authority-response-attachment",
                                                  "response-attachment",
                                                ].includes(document.kind)
                                              ),
                                          )
                                          .map((document) => (
                                            <div
                                              className="request-document-row"
                                              key={`${request.id}-${document.name}`}
                                            >
                                              <span>{document.name}{document.kind === "authority-response" ? (responseNumber(c, request) && signedResponseDate(request) ? ` · № ${responseNumber(c, request)} от ${formatDate(signedResponseDate(request)!)}` : "") : (requestNumber(c, request) && request.sent ? ` · № ${requestNumber(c, request)} от ${formatDate(request.sent)}` : "")}</span>
                                              {document.dataUrl ? (
                                                <a
                                                  className="button"
                                                  href={document.dataUrl}
                                                  download={
                                                    document.filename ||
                                                    document.name
                                                  }
                                                >
                                                  Скачать
                                                </a>
                                              ) : (
                                                <Button
                                                  onClick={() =>
                                                    onDocument(
                                                      document.kind,
                                                      document,
                                                    )
                                                  }
                                                >
                                                  Просмотр
                                                </Button>
                                              )}
                                            </div>
                                          )),
                                      )}
                                    </div>
                                  </section>
                                ),
                            )}
                          </>
                        )}
                      {c.issues
                        .filter((point) => point.disputed)
                        .map((point) => (
                          <PointCard
                            key={point.id}
                            point={point}
                            documents={c.documents}
                            review
                            onSaveDescription={role === "work" ? onSaveIssueDescription : undefined}
                            language={c.appealLanguage || "ru"}
                          />
                        ))}
                      {c.memberPosition && !isClosed && (
                        <Notice>
                          <strong>Позиции членов комиссии</strong>
                          <p>{c.memberPosition}</p>
                        </Notice>
                      )}
                      {c.result && !isClosed && (
                        <Notice tone="green">
                          <strong>{c.result.label}</strong>
                          <p>{c.result.reason}</p>
                        </Notice>
                      )}
                      {c.delivery && (
                        <Notice>
                          <strong>Доставка результата</strong>
                          <p>
                            Направлен {formatDate(c.delivery.date)} · Вручён{" "}
                            {formatDate(c.delivery.received)}
                          </p>
                          <p>
                            {c.delivery.appealCourt}.{" "}
                            {c.delivery.appealProcedure}
                          </p>
                        </Notice>
                      )}
                      {c.court && (
                        <Notice tone="amber">
                          <strong>Судебное дело {c.court.number}</strong>
                          <p>{c.court.effect}</p>
                          {c.court.result && <p>{c.court.result}</p>}
                        </Notice>
                      )}
                    </>
                  )}
                </>
              ))}
            {activeTab === "documents" && !recipientLimited && (
              <>
                <div className="section-heading">
                  <h3>Материалы обращения</h3>
                  {!hideRequestBlocks && (
                    <Button onClick={onUpload}>Добавить материал</Button>
                  )}
                </div>
                {[
                  {
                    name: "Исходное обращение",
                    kind: "original",
                    date: c.filed,
                  },
                ].map((document) => (
                  <div className="document-row" key={document.kind}>
                    <div>
                      <strong>{document.name}</strong>
                      <span className="subline">
                        {formatDate(document.date)} · Документ дела
                      </span>
                    </div>
                    <Button onClick={() => onDocument(document.kind)}>
                      Просмотр
                    </Button>
                  </div>
                ))}
                {visibleDocuments
                  .filter(
                    (document) =>
                      role === "commission" ||
                      role === "work" ||
                      !hideRequestBlocks ||
                      !["request", "request-appendix"].includes(document.kind),
                  )
                  .map((document, index) => (
                    <div className="document-row" key={index}>
                      <div>
                        <strong>{document.name}</strong>
                        <span className="subline">
                          {formatDate(document.date)} · {document.author}
                        </span>
                      </div>
                      {document.dataUrl ? (
                        <a
                          className="button"
                          href={document.dataUrl}
                          download={document.filename || document.name}
                        >
                          Скачать
                        </a>
                      ) : (
                        <Button
                          onClick={() => onDocument(document.kind, document)}
                        >
                          Просмотр
                        </Button>
                      )}
                    </div>
                  ))}
              </>
            )}
            {activeTab === "history" && !recipientLimited && role !== "commission" && (
              <div className="event-list">
                {[...visibleHistory].reverse().map((event, index) => (
                  <article className="history-event" key={index}>
                    <div>
                      <span>{formatDate(event.date)}</span>
                      <span>{event.actor}</span>
                    </div>
                    <strong>{event.title}</strong>
                    <p>{event.text}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
        {((!isSubjectRole(role) && (!isAuthorityRole(role) || isAuditAuthorityForCase(c, role)) && (!isCommission || currentExecutionDeadline)) ||
          (subjectProjectReceivedAt && subjectProjectCommentsDeadline)) && (
          <aside className="right-column">
            <section
              className={`card right-card${showIntakeChannel ? " right-card--intake-channel" : ""}`}
            >
              <div className="card-head">
                <h3>Сроки</h3>
              </div>
              <div className="card-body">
                {isSubjectRole(role) ? (
                  <>
                    <div className="support-row">
                      <span>Поступило</span>
                      <strong>{formatDate(subjectProjectReceivedAt!)}</strong>
                    </div>
                    <div className="support-row">
                      <span>Исполнить до</span>
                      <strong>{formatDate(subjectProjectCommentsDeadline!)}</strong>
                    </div>
                  </>
                ) : isCommission ? (
                  <div className="support-row">
                    <span>Исполнить до</span>
                    <strong>{formatDate(currentExecutionDeadline!)}</strong>
                  </div>
                ) : isAuthorityRole(role) ? (
                  (() => {
                    const request = authorityStatusRequest(c, role);
                    return request?.sent ? (
                      <>
                        <div className="support-row">
                          <span>Поступило</span>
                          <strong>{formatDate(request.sent)}</strong>
                        </div>
                        <div className="support-row">
                          <span>Исполнить до</span>
                          <strong>
                            {formatDate(addWorkdays(request.sent, 2))}
                          </strong>
                        </div>
                      </>
                    ) : null;
                  })()
                ) : (
                  <>
                    <div className="support-row">
                      <span>Поступило</span>
                      <strong>{formatDate(c.registered)}</strong>
                    </div>
                    {showIntakeChannel && (
                      <div className="support-row support-row--channel">
                        <span>Поступило через</span>
                        <strong className="intake-channel-badge">
                          {c.channel.trim() || "Не указано"}
                        </strong>
                      </div>
                    )}
                    {currentExecutionDeadline && (
                      <div className="support-row">
                        <span>Исполнить до</span>
                        <strong>{formatDate(currentExecutionDeadline)}</strong>
                      </div>
                    )}
                    <div className="support-row">
                      <span>Срок рассмотрения</span>
                      <strong>
                        {c.status === "paused"
                          ? "Приостановлен"
                          : formatDate(reviewDeadline(c))}
                      </strong>
                    </div>
                  </>
                )}
                {!isSubjectRole(role) && !isAuthorityRole(role) && !isCommission && c.extensionDays > 0 && (
                  <div className="support-row">
                    <span>Продление</span>
                    <strong>+{c.extensionDays} раб. дн.</strong>
                  </div>
                )}
                {!isSubjectRole(role) &&
                  !isAuthorityRole(role) &&
                  !isCommission &&
                  c.appealType !== "Жалоба на уведомление" &&
                  c.pauseDays > 0 && (
                    <div className="support-row">
                      <span>Приостановление</span>
                      <strong>{c.pauseDays} раб. дн.</strong>
                    </div>
                  )}
                {!isSubjectRole(role) && !isCommission && c.delivery?.received && (
                  <>
                    <div className="support-row">
                      <span>Вручение результата</span>
                      <strong>{formatDate(c.delivery.received)}</strong>
                    </div>
                    <div className="support-row">
                      <span>Месяц для иска об оспаривании</span>
                      <strong>
                        {formatDate(addMonths(c.delivery.received, 1))}
                      </strong>
                    </div>
                    <p className="small muted">
                      Ориентир по ст. 136 АППК; вид иска и специальные правила
                      проверяются отдельно.
                    </p>
                  </>
                )}
              </div>
            </section>
          </aside>
        )}
      </div>
    </>
  );
}
