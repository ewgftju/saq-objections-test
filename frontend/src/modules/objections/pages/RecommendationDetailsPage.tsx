import {
  currentAction,
  executorName,
  isDavga,
  recommendationHistory,
} from "../services/recommendationHistory";
import {
  RecommendationPrint,
  LetterPreview,
} from "../components/RecommendationPrint";
import {
  outgoingLetter,
  recommendationNumber,
  returnLetter,
} from "../services/recommendationLetters";
import { useMemo, useState } from "react";
import { Button, Modal, Notice, PageHeading } from "../../../components/ui";
import { ROLES } from "../../../data/constants";
import type {
  CaseDocument,
  CaseRecommendation,
  RecommendationActivity,
  Role,
} from "../../../types";
import { formatDate } from "../../../utils/dateFormat";
import {
  recommendationRecipientRole,
  recommendationStatusTone,
} from "../recommendationPresentation";

import { EXECUTION_RESULT_OPTIONS } from "../recommendationPresentation";
import { letterPerson, person, unitById } from "../services/authorityDirectory";
import {
  routedRole,
  responsible,
  type RouteAction,
} from "../services/recommendationRoute";
import { RecommendationPanel } from "../components/RecommendationPanel";
import { recommendationStatuses } from "../services/recommendationStatuses";
import { revisionDraft } from "../services/recommendationDavgaRevision";

export default function RecommendationDetailsPage({
  recommendation,
  role,
  documents,
  onBack,
  onOpenCase,
  onSubmitResponse,
  onRecordExternalResponse,
  onAcceptResponse,
  onReturnForRevision,
  onReturnExternalForRevision,
  onApprove,
  onSign,
  onReturnDavgaDraft,
  onRecallRecommendation,
  onResubmitDavgaDraft,
  caseItem,
  actor,
  onRoute,
}: {
  recommendation: CaseRecommendation;
  caseItem?: import("../../../types").ObjectionCase;
  role: Role;
  documents: CaseDocument[];
  onBack: () => void;
  onOpenCase: (caseId: string) => void;
  onSubmitResponse: (
    id: string,
    answer: string,
    result: string,
    files: File[],
  ) => void | Promise<void>;
  onRecordExternalResponse: (
    id: string,
    responseDate: string,
    responseNumber: string,
    answer: string,
    result: string,
    files: File[],
  ) => void | Promise<void>;
  onAcceptResponse: (id: string) => void;
  onReturnForRevision: (
    id: string,
    dueDate: string,
    reason: string,
    files: File[],
  ) => void | Promise<void>;
  onReturnExternalForRevision: (
    id: string,
    dueDate: string,
    reason: string,
    sentAt: string,
    registrationNumber: string,
    files: File[],
  ) => void | Promise<void>;
  onApprove: (id: string) => void;
  onSign: (id: string) => void;
  onReturnDavgaDraft: (id: string, reason: string) => void;
  onRecallRecommendation: (id: string) => void;
  onResubmitDavgaDraft: (id: string, data: { text: string; dueDate: string; recipientRole?: Role; keep: number[]; files: File[] }) => Promise<void>;
  actor?: string;
  onRoute?: (cmd: RouteAction) => Promise<void>;
}) {
  const [responseOpen, setResponseOpen] = useState(false);
  const [detailsTab, setDetailsTab] = useState<"history" | "documents">(
    "history",
  );
  const [returnOpen, setReturnOpen] = useState(false);
  const [printReturn, setPrintReturn] = useState(false);
  const [reason, setReason] = useState("");
  const [due, setDue] = useState(recommendation.dueDate || "");
  const [returnError, setReturnError] = useState("");
  const [davgaReturnOpen, setDavgaReturnOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionPreview, setRevisionPreview] = useState(false);
  const [revisionText, setRevisionText] = useState("");
  const [revisionDue, setRevisionDue] = useState("");
  const [revisionRecipient, setRevisionRecipient] = useState<Role>("dvga");
  const [revisionError, setRevisionError] = useState("");
  const external = recommendation.channel === "external";
  const closeReturn = () => {
    setReturnOpen(false);
    setPrintReturn(false);
    setReturnError("");
    setReason("");
    setDue(recommendation.dueDate || "");
  };

  const isWork = role === "work" || role === "demo-superuser";
  const isDemo = role === "demo-superuser";
  const recipientRole = recommendationRecipientRole(recommendation);
  const letter =
    recommendation.letter ||
    (caseItem && recommendation.channel !== "external"
      ? {
          ...outgoingLetter(
            caseItem,
            recipientRole || recommendation.recipient,
            recommendation.text,
            recommendation.executor,
          ),
          date: recommendation.sentAt,
          number: recommendation.sentAt
            ? recommendationNumber(recommendation)
            : undefined,
        }
      : undefined);
  const managed = routedRole(recommendation);
  const routing = recommendation.routing;
  const internal = !!(actor && managed === role && routing && onRoute);
  const canRespond =
    !managed &&
    (isDemo || role === recipientRole) &&
    ["sent", "returned"].includes(recommendation.status) &&
    recommendation.channel !== "external";
  const canRecordExternalResponse =
    isWork &&
    recommendation.channel === "external" &&
    ["sent", "returned"].includes(recommendation.status);
  const canReview = isWork && recommendation.status === "answered";
  const canApprove =
    ((role === "deputy" || isDemo) &&
      ["approval", "acceptance_approval", "return_approval"].includes(
        recommendation.status,
      )) ||
    ((role === "director" || isDemo) &&
      ["acceptance_director_approval", "acceptance_signature"].includes(recommendation.status));
  const canSign =
    (role === "director" || isDemo) &&
    ["signature", "return_signature"].includes(
      recommendation.status,
    );
  const canReturnDavgaDraft =
    ((role === "deputy" || isDemo) && ["approval", "return_approval"].includes(recommendation.status)) ||
    ((role === "director" || isDemo) && ["signature", "return_signature"].includes(recommendation.status));
  const canReviseDavgaDraft = isWork && ["draft", "recommendation_revision", "return_revision"].includes(recommendation.status);
  const revisingRecommendation = ["draft", "recommendation_revision"].includes(recommendation.status);
  const canRecallRecommendation = isWork && recommendation.channel !== "external" && !recommendation.sentAt && ["approval", "signature"].includes(recommendation.status);
  const draft = canReviseDavgaDraft ? revisionDraft(recommendation) : undefined;
  const revisionFiles = draft ? documents.filter(d => d.recommendationId === recommendation.id && d.recommendationActivityId === draft.id && d.dataUrl && d.kind === (revisingRecommendation ? "recommendation-attachment" : "recommendation-return-attachment")) : [];

  const events = useMemo(() => {
    if (recommendation.activity?.length) return recommendation.activity;
    const fallback: RecommendationActivity[] = [
      {
        id: `${recommendation.id}-created`,
        date: recommendation.createdAt,
        actor: recommendation.executor || ROLES.work,
        type: "created",
        title: "Информация по направленной рекомендации",
        text: `Получатель: ${recommendation.recipient}.`,
        dueDate: recommendation.dueDate,
      },
    ];
    if (recommendation.answer)
      fallback.push({
        id: `${recommendation.id}-response`,
        date: recommendation.answeredAt || recommendation.createdAt,
        actor: recommendation.recipient,
        type: "response",
        title: "Исполнение рекомендации",
        text: recommendation.answer,
        executionResult: recommendation.executionResult,
      });
    if (recommendation.returnReason)
      fallback.push({
        id: `${recommendation.id}-return`,
        date: recommendation.returnedAt || recommendation.createdAt,
        actor: ROLES.work,
        type: "return",
        title: "Возвращено на доработку",
        text: recommendation.returnReason,
        dueDate: recommendation.revisionDueDate,
      });
    if (recommendation.status === "executed")
      fallback.push({
        id: `${recommendation.id}-executed`,
        date: recommendation.executedAt || recommendation.createdAt,
        actor: ROLES.director,
        type: "executed",
        title: "Итог: рекомендация исполнена",
        text: "Исполнение принято.",
      });
    return fallback;
  }, [recommendation]);

  const timeline = recommendationHistory(
    recommendation,
    role,
    events,
    documents,
    letter,
  );
  const executor = executorName(recommendation);
  const showPerson = isDavga(role) && managed;
  const assignedExecutor = routing?.executor ? letterPerson(routing.executor) : undefined;
  const executorUnit = routing?.executor
    ? unitById(routing.executor.split("-")[0])?.name || (managed === "dvga" ? "ДВГА" : "КВГА")
    : undefined;
  const recipientTitle = managed === "dvga" ? "ДВГА" : "КВГА";
  const statuses = recommendationStatuses(recommendation, role, actor);
  const docEvents = timeline.filter(
    (event) =>
      event.letter ||
      event.files?.length ||
      (recommendation.channel === "external" &&
        ["created", "response", "return"].includes(event.type)),
  );
  return (
    <>
      <PageHeading
        title={
          recommendation.sentAt
            ? `Рекомендация № ${recommendationNumber(recommendation)}`
            : "Проект рекомендации"
        }
        subtitle={`По обращению № ${recommendation.caseReference}`}
        action={<Button onClick={onBack}>Назад к рекомендациям</Button>}
      />
      <section className="recommendation-page-head">
        <div>
          <div className="recommendation-statuses">
            <div><span>Статус рекомендации</span><strong className={`badge ${recommendationStatusTone(recommendation.status)}`}>{statuses.recommendation}</strong></div>
            <div><span>Внутренний статус</span><strong className={`badge ${recommendationStatusTone(recommendation.status)}`}>{statuses.internal}</strong></div>
          </div>
          {showPerson && (
            <div className="rec-identities">
              <div>
                <span>Исполнитель {recipientTitle}</span>
                {assignedExecutor ? (
                  <>
                    <strong>{assignedExecutor.fullName}</strong>
                    <small>{assignedExecutor.position}{executorUnit ? ` · ${executorUnit}` : ""}</small>
                  </>
                ) : (
                  "Исполнитель не назначен"
                )}
              </div>
              {routing?.owner && managed === "kvga" && (
                <div>
                  <span>Ответственное управление</span>
                  {unitById(routing.owner)?.name}
                </div>
              )}
            </div>
          )}
          {internal && routing?.owner && (
            <div className="rec-identities">
              {responsible(recommendation) && (
                <div>
                  <span>Курирующий заместитель председателя</span>
                  {person(responsible(recommendation))}
                </div>
              )}
              {routing?.owner && (
                <div>
                  <span>
                    {managed === "dvga"
                      ? "Руководитель ДВГА"
                      : "Ответственное управление"}
                  </span>
                  {unitById(routing.owner)?.name || person(routing.owner)}
                </div>
              )}
              {routing?.executor && (
                <div>
                  <span>Исполнитель</span>
                  {executor}
                </div>
              )}
              {routing?.review && (
                <div>
                  <span>Подписант</span>
                  {person(routing.review.signer)}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="recommendation-current-action">
          <span>Текущее действие</span>
          <div className="rec-next-action">
            {currentAction(recommendation, role, actor)}
          </div>
          {canReviseDavgaDraft && recommendation.status !== "draft" && <Notice tone="amber">Причина возврата: {recommendation.activity?.filter(e => e.type === "davgaRevision").at(-1)?.text}</Notice>}
          {internal ? (
            <RecommendationPanel
              item={recommendation}
              actor={actor!}
              act={onRoute!}
            />
          ) : canReview ? (
            <div className="recommendation-action-buttons">
              <Button
                primary
                onClick={() => onAcceptResponse(recommendation.id)}
              >
                Принять исполнение
              </Button>
              <Button onClick={() => setReturnOpen(true)}>
                Вернуть на доработку
              </Button>
            </div>
          ) : canRecordExternalResponse ? (
            <Button primary onClick={() => setResponseOpen(true)}>
              {recommendation.status === "returned"
                ? "Зафиксировать доработанное исполнение"
                : "Зафиксировать ответ"}
            </Button>
          ) : canRespond ? (
            <Button primary onClick={() => setResponseOpen(true)}>
              {recommendation.status === "returned"
                ? "Доработать исполнение"
                : "Направить исполнение"}
            </Button>
          ) : canReviseDavgaDraft ? (
            <Button primary onClick={() => {
              setRevisionText(revisingRecommendation ? recommendation.text : draft?.text === "Причина возврата указана в приложении." ? "" : draft?.text || "");
              setRevisionDue(draft?.dueDate || recommendation.dueDate || "");
              setRevisionRecipient(recipientRole || "dvga");
              setRevisionError(""); setRevisionPreview(false); setRevisionOpen(true);
            }}>{recommendation.status === "draft" ? "Редактировать черновик" : "Доработать документ"}</Button>
          ) : canRecallRecommendation ? (
            <Button onClick={() => onRecallRecommendation(recommendation.id)}>Отозвать рекомендацию</Button>
          ) : canApprove || canSign ? (
            <div className="recommendation-action-buttons">
              {canApprove ? <Button primary onClick={() => onApprove(recommendation.id)}>Согласовать</Button> : <Button primary onClick={() => onSign(recommendation.id)}>Подписать</Button>}
              {canReturnDavgaDraft && <Button onClick={() => { setRevisionError(""); setDavgaReturnOpen(true); }}>Вернуть на доработку</Button>}
            </div>
          ) : null}
        </div>
      </section>
      <section className="recommendation-info-grid">
        {isDavga(role) && (
          <>
            <div>
              <span>Кому направлена</span>
              <strong>{recommendation.recipient}</strong>
            </div>
            <div>
              <span>Способ направления</span>
              <strong>
                {recommendation.channel === "external"
                  ? recommendation.deliveryPath || "Другая система"
                  : "Кабинет SAQ"}
              </strong>
              {recommendation.registrationNumber && (
                <small>№ {recommendation.registrationNumber}</small>
              )}
            </div>
          </>
        )}
        <div>
          <span>Дата направления</span>
          <strong>
            {recommendation.sentAt ? formatDate(recommendation.sentAt) : "—"}
          </strong>
        </div>
        <div>
          <span>Срок исполнения</span>
          <strong>
            {formatDate(
              recommendation.revisionDueDate || recommendation.dueDate,
            )}
          </strong>
          {recommendation.originalDueDate &&
            recommendation.originalDueDate !== recommendation.dueDate && (
              <small>
                Первоначально до {formatDate(recommendation.originalDueDate)}
              </small>
            )}
        </div>
        <div>
          <span>Результат исполнения</span>
          <strong>{recommendation.executionResult || "Не указан"}</strong>
        </div>
        {isDavga(role) && (
          <div>
            <span>Обращение</span>
            <Button onClick={() => onOpenCase(recommendation.caseId)}>
              № {recommendation.caseReference}
            </Button>
          </div>
        )}
      </section>
      <section className="card recommendation-timeline-card">
        <div
          className="request-modal-tabs rec-detail-tabs"
          role="tablist"
          aria-label="Материалы рекомендации"
        >
          <button
            type="button"
            role="tab"
            aria-selected={detailsTab === "history"}
            className={detailsTab === "history" ? "active" : ""}
            onClick={() => setDetailsTab("history")}
          >
            Хронология исполнения
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={detailsTab === "documents"}
            className={detailsTab === "documents" ? "active" : ""}
            onClick={() => setDetailsTab("documents")}
          >
            Документы
          </button>
        </div>
        {detailsTab === "documents" && (
          <div className="rec-documents-list">
            {docEvents.length === 0 && <Notice>Документов пока нет.</Notice>}
            {docEvents.map((event) => (
              <div className="rec-document-card" key={event.id}>
                <div>
                  <strong>{event.title}</strong>
                  <span>
                    {formatDate(event.letter?.date || event.date)} ·{" "}
                    {event.letter?.number
                      ? `№ ${event.letter.number}`
                      : recommendation.channel === "external" &&
                          event.type === "created" &&
                          recommendation.registrationNumber
                        ? `№ ${recommendation.registrationNumber}`
                        : recommendation.channel === "external" &&
                            /^(?:Входящий|Исходящий) № (.+?)\.(?:\s|$)/.test(
                              event.text,
                            )
                          ? `№ ${event.text.match(/^(?:Входящий|Исходящий) № (.+?)\.(?:\s|$)/)?.[1]}`
                          : "Номер не указан"}
                  </span>
                </div>
                {!event.letter && event.text && (
                  <details className="rec-external-text">
                    <summary>Посмотреть текст</summary>
                    <p>{event.text}</p>
                  </details>
                )}
                {(event.letter || !!event.files?.length) && (
                  <div className="rec-doc-group">
                    <div className="rec-doc-heading">Документы</div>
                    {event.letter && (
                      <div className="rec-document-link">
                        <span className="rec-document-icon" aria-hidden="true">▤</span>
                        <div className="rec-document-info">
                          <strong>{event.letter.kind === "execution" ? "Печатная форма ответа" : event.letter.isReturn ? "Печатная форма возврата" : "Печатная форма рекомендации"}</strong>
                          <span>{event.letter.number ? `№ ${event.letter.number} от ${formatDate(event.letter.date || event.date)}` : "Проект документа"}</span>
                        </div>
                        <RecommendationPrint letter={event.letter} label="Открыть печатную форму" />
                      </div>
                    )}
                    {event.files?.map((file, i) => (
                      <div className="rec-document-link rec-attachment" key={i}>
                        <span className="rec-document-icon" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 11.5 12.8 19.7a5 5 0 0 1-7.1-7.1l8.5-8.5a3.5 3.5 0 0 1 4.9 4.9l-8.5 8.5a2 2 0 0 1-2.8-2.8l7.8-7.8" />
                          </svg>
                        </span>
                        <div className="rec-document-info">
                          <strong>{file.filename || file.name}</strong>
                          <span>Приложение{event.files && event.files.length > 1 ? ` ${i + 1}` : ""}</span>
                        </div>
                        <a className="rec-attachment-download" download={file.filename || file.name} href={file.dataUrl} aria-label={`Скачать приложение ${file.filename || file.name}`}>
                          Скачать
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {detailsTab === "history" && (
          <div className="recommendation-timeline">
            {timeline.map((event, index) => {
              const files = event.files || [];
              const printLabel =
                event.letter?.kind === "execution"
                  ? "Печатная форма ответа"
                  : event.letter?.isReturn
                    ? "Печатная форма возврата"
                    : "Печатная форма рекомендации";
              return (
                <article
                  className={`recommendation-event ${event.type}`}
                  key={event.id}
                >
                  <div className="recommendation-event-marker">
                    {timeline.length - index}
                  </div>
                  <div className="recommendation-event-body">
                    <div className="recommendation-event-head">
                      <div>
                        <h4>{event.title}</h4>
                        <span>{event.actor}</span>
                        {event.dueDate && (
                          <span className="rec-event-due">
                            {event.type === "returnDraft"
                              ? "Предлагаемый срок"
                              : event.type === "return"
                                ? "Новый срок"
                                : "Срок исполнения"}{" "}
                            — {formatDate(event.dueDate)}
                          </span>
                        )}
                      </div>
                      <time>
                        {formatDate(event.date)} {event.time}
                      </time>
                    </div>
                    {event.internal && event.text && <p>{event.text}</p>}
                    {event.executionResult && (
                      <div className="rec-result">
                        <span>Результат исполнения</span>
                        <p>{event.executionResult}</p>
                      </div>
                    )}
                    {(event.letter || files.length > 0) && (
                      <div className="rec-doc-group">
                        <div className="rec-doc-heading">Документы</div>
                        {event.letter && (
                          <div className="rec-document-link">
                            <span
                              className="rec-document-icon"
                              aria-hidden="true"
                            >
                              ▤
                            </span>
                            <div className="rec-document-info">
                              <strong>{printLabel}</strong>
                              <span>
                                {event.letter.number
                                  ? `№ ${event.letter.number} от ${formatDate(event.letter.date || event.date)}`
                                  : "Проект документа"}
                              </span>
                            </div>
                            <RecommendationPrint
                              letter={event.letter}
                              label="Открыть печатную форму"
                            />
                          </div>
                        )}
                        {files.map((file, i) => (
                          <div className="rec-document-link rec-attachment" key={i}>
                            <span className="rec-document-icon" aria-hidden="true">
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 11.5 12.8 19.7a5 5 0 0 1-7.1-7.1l8.5-8.5a3.5 3.5 0 0 1 4.9 4.9l-8.5 8.5a2 2 0 0 1-2.8-2.8l7.8-7.8" />
                              </svg>
                            </span>
                            <div className="rec-document-info">
                              <strong>{file.filename || file.name}</strong>
                              <span>Приложение{files.length > 1 ? ` ${i + 1}` : ""}</span>
                            </div>
                            <a
                              className="rec-attachment-download"
                              download={file.filename || file.name}
                              href={file.dataUrl}
                              aria-label={`Скачать приложение ${file.filename || file.name}`}
                            >
                              Скачать
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      {davgaReturnOpen && (
        <Modal title="Возврат на доработку рабочему органу" onClose={() => setDavgaReturnOpen(false)}>
          <form onSubmit={event => {
            event.preventDefault();
            try {
              onReturnDavgaDraft(recommendation.id, String(new FormData(event.currentTarget).get("reason") || ""));
              setDavgaReturnOpen(false);
            } catch (error) { setRevisionError(error instanceof Error ? error.message : "Не удалось вернуть документ."); }
          }}>
            <label className="field"><span>Причина возврата <span className="required">*</span></span><textarea name="reason" rows={4} required /></label>
            {revisionError && <p role="alert" className="required">{revisionError}</p>}
            <div className="actions"><Button onClick={() => setDavgaReturnOpen(false)}>Отмена</Button><Button primary type="submit">Вернуть на доработку</Button></div>
          </form>
        </Modal>
      )}
      {revisionOpen && (
        <Modal title={recommendation.status === "draft" ? "Черновик рекомендации" : revisingRecommendation ? "Доработка рекомендации" : "Доработка возврата"} wide onClose={() => setRevisionOpen(false)}>
          <form onInvalidCapture={() => setRevisionPreview(false)} onSubmit={async event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            try {
              await onResubmitDavgaDraft(recommendation.id, {
                text: revisionText, dueDate: revisionDue, recipientRole: revisingRecommendation ? revisionRecipient : undefined,
                keep: form.getAll("keepAttachment").map(Number),
                files: form.getAll("revisionFiles").filter((f): f is File => f instanceof File && !!f.name),
              });
              setRevisionOpen(false); setRevisionPreview(false);
            } catch (error) { setRevisionError(error instanceof Error ? error.message : "Не удалось направить документ."); setRevisionPreview(false); }
          }}>
            <div className="request-modal-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={!revisionPreview} className={!revisionPreview ? "active" : ""} onClick={() => setRevisionPreview(false)}>Реквизиты</button>
              <button type="button" role="tab" aria-selected={revisionPreview} className={revisionPreview ? "active" : ""} onClick={() => setRevisionPreview(true)}>Печатная форма</button>
            </div>
            {revisionPreview && caseItem && <LetterPreview letter={revisingRecommendation ? outgoingLetter(caseItem, revisionRecipient, revisionText, recommendation.executor) : returnLetter(caseItem, recommendation, revisionText, revisionDue)} />}
            <div hidden={revisionPreview}>
              {revisingRecommendation && <label className="field"><span>Кому направить рекомендацию <span className="required">*</span></span><select value={revisionRecipient} onChange={event => setRevisionRecipient(event.target.value as Role)}><option value="dvga">Кабинет ДВГА</option><option value="kvga">Кабинет КВГА</option><option value="subject">Кабинет объекта</option><option value="higher">Кабинет вышестоящего органа</option></select></label>}
              <label className="field"><span>{revisingRecommendation ? "Срок исполнения рекомендации" : "Новый срок исполнения"} <span className="required">*</span></span><input type="date" value={revisionDue} onChange={event => setRevisionDue(event.target.value)} required /></label>
              <label className="field"><span>{revisingRecommendation ? "Текст рекомендации" : "Причина возврата"}{revisingRecommendation && <span className="required"> *</span>}</span><textarea value={revisionText} onChange={event => setRevisionText(event.target.value)} rows={5} required={revisingRecommendation} /></label>
              {revisionFiles.length > 0 && <div className="field"><span>Сохранить приложения</span>{revisionFiles.map((file, index) => <label key={index} style={{display:"block", marginTop: 6}}><input style={{width:"auto", marginRight:8}} type="checkbox" name="keepAttachment" value={index} defaultChecked />{file.filename || file.name}</label>)}</div>}
              <label className="field"><span>Добавить приложения</span><input type="file" name="revisionFiles" multiple /></label>
              {revisionError && <p role="alert" className="required">{revisionError}</p>}
            </div>
            <div className="actions"><Button onClick={() => setRevisionOpen(false)}>Отмена</Button><Button primary type="submit">{recommendation.status === "draft" ? "Направить на согласование" : "Повторно направить на согласование"}</Button></div>
          </form>
        </Modal>
      )}
      {responseOpen && (
        <Modal
          title={
            recommendation.channel === "external"
              ? "Зафиксировать исполнение из другой системы"
              : "Исполнение рекомендации"
          }
          onClose={() => setResponseOpen(false)}
        >
          <form
            className="form-grid"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const answer = String(form.get("answer") || "").trim();
              const result = String(form.get("executionResult") || "").trim();
              const responseDate = String(form.get("responseDate") || "");
              const responseNumber = String(
                form.get("responseRegistrationNumber") || "",
              ).trim();
              const files = form
                .getAll("responseFiles")
                .filter(
                  (value): value is File =>
                    value instanceof File && value.name.length > 0,
                );
              if (
                !answer ||
                !result ||
                (recommendation.channel === "external" &&
                  (!responseDate || !responseNumber))
              )
                return;
              if (recommendation.channel === "external")
                await onRecordExternalResponse(
                  recommendation.id,
                  responseDate,
                  responseNumber,
                  answer,
                  result,
                  files,
                );
              else
                await onSubmitResponse(
                  recommendation.id,
                  answer,
                  result,
                  files,
                );
              setResponseOpen(false);
            }}
          >
            {recommendation.channel === "external" && (
              <>
                <label className="field">
                  <span>
                    Дата поступления ответа <span className="required">*</span>
                  </span>
                  <input type="date" name="responseDate" required />
                </label>
                <label className="field">
                  <span>
                    Номер входящего документа{" "}
                    <span className="required">*</span>
                  </span>
                  <input name="responseRegistrationNumber" required />
                </label>
              </>
            )}
            <label className="field">
              <span>
                Результат исполнения <span className="required">*</span>
              </span>
              <select name="executionResult" required defaultValue="">
                <option value="" disabled>
                  Выберите результат
                </option>
                {EXECUTION_RESULT_OPTIONS.map((item) => (
                  <option value={item} key={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>
                Ответ <span className="required">*</span>
              </span>
              <textarea name="answer" rows={5} required />
            </label>
            <label className="field">
              <span>Вложить файл</span>
              <input type="file" name="responseFiles" multiple />
            </label>
            <div className="actions">
              <Button onClick={() => setResponseOpen(false)}>Отмена</Button>
              <Button primary type="submit">
                {recommendation.channel === "external"
                  ? "Зафиксировать ответ"
                  : "Направить ответ"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {returnOpen && (
        <Modal
          title={
            external
              ? "Зафиксировать возврат через другую систему"
              : "Вернуть исполнение на доработку"
          }
          wide={!external}
          onClose={closeReturn}
        >
          <form
            onInvalidCapture={() => setPrintReturn(false)}
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const files = form
                .getAll("returnFiles")
                .filter(
                  (value): value is File =>
                    value instanceof File && !!value.name,
                );
              if (!reason.trim() && !files.length) {
                setReturnError("Укажите причину возврата или приложите файл.");
                setPrintReturn(false);
                return;
              }
              try {
                if (external)
                  await onReturnExternalForRevision(
                    recommendation.id,
                    due,
                    reason.trim(),
                    String(form.get("returnSentAt")),
                    String(form.get("returnRegistrationNumber")).trim(),
                    files,
                  );
                else
                  await onReturnForRevision(
                    recommendation.id,
                    due,
                    reason.trim(),
                    files,
                  );
                closeReturn();
              } catch (error) {
                setReturnError(
                  error instanceof Error
                    ? error.message
                    : "Не удалось оформить возврат.",
                );
                setPrintReturn(false);
              }
            }}
          >
            {!external && (
              <div className="request-modal-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!printReturn}
                  className={!printReturn ? "active" : ""}
                  onClick={() => setPrintReturn(false)}
                >
                  Реквизиты
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={printReturn}
                  className={printReturn ? "active" : ""}
                  onClick={() => setPrintReturn(true)}
                >
                  Печатная форма
                </button>
              </div>
            )}
            {printReturn && caseItem && (
              <LetterPreview
                letter={returnLetter(caseItem, recommendation, reason, due)}
              />
            )}
            <div hidden={printReturn}>
              <div className="form-grid">
                <label className="field">
                  <span>
                    Новый срок исполнения <span className="required">*</span>
                  </span>
                  <input
                    type="date"
                    name="revisionDueDate"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    required
                  />
                </label>
                {external && (
                  <>
                    <label className="field">
                      <span>Дата исходящего документа *</span>
                      <input type="date" name="returnSentAt" required />
                    </label>
                    <label className="field">
                      <span>Номер исходящего документа *</span>
                      <input name="returnRegistrationNumber" required />
                    </label>
                  </>
                )}
                <label className="field wide">
                  <span>Причина возврата</span>
                  <textarea
                    name="returnReason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={5}
                  />
                </label>
                <label className="field wide">
                  <span>Вложить файл с причиной возврата</span>
                  <input type="file" name="returnFiles" multiple />
                </label>
              </div>
              {returnError && (
                <p role="alert" className="required">
                  {returnError}
                </p>
              )}
            </div>
            <div className="actions">
              <Button onClick={closeReturn}>Отмена</Button>
              <Button primary type="submit">
                {external
                  ? "Зафиксировать возврат"
                  : "Направить на согласование"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
