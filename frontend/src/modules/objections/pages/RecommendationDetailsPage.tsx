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
import { Button, Modal, PageHeading } from "../../../components/ui";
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
  recommendationStatusLabel,
  recommendationStatusTone,
} from "../recommendationPresentation";

import { EXECUTION_RESULT_OPTIONS } from "../recommendationPresentation";
import { deputies, person, unitById } from "../services/authorityDirectory";
import {
  routedRole,
  responsible,
  stage,
  type RouteAction,
} from "../services/recommendationRoute";
import { RecommendationPanel } from "../components/RecommendationPanel";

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
  caseItem,
  actor,
  onRoute,
  curator,
  onResolve,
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
  onSign: (id: string, curator?: string) => void;
  actor?: string;
  onRoute?: (cmd: RouteAction) => Promise<void>;
  curator?: string;
  onResolve?: (actor: string) => void;
}) {
  const [responseOpen, setResponseOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [printReturn, setPrintReturn] = useState(false);
  const [reason, setReason] = useState("");
  const [due, setDue] = useState(recommendation.dueDate || "");
  const [returnError, setReturnError] = useState("");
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
  const [picked, setPicked] = useState("");
  const managed = routedRole(recommendation);
  const routing = recommendation.routing;
  const selected = curator || picked;
  const chooseDeputy =
    managed === "kvga" &&
    !curator &&
    !routing &&
    ((recommendation.status === "signature" &&
      (role === "director" || isDemo)) ||
      (isWork && ["sent", "returned"].includes(recommendation.status)));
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
    (role === "deputy" || isDemo) &&
    ["approval", "acceptance_approval", "return_approval"].includes(
      recommendation.status,
    );
  const canSign =
    (role === "director" || isDemo) &&
    ["signature", "acceptance_signature", "return_signature"].includes(
      recommendation.status,
    );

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
        text: "Исполнение принято и подписано.",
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
  const showPerson = isDavga(role) && managed && routing;
  const recipientTitle = managed === "dvga" ? "ДВГА" : "КВГА";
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
          <span
            className={`badge ${recommendationStatusTone(recommendation.status)}`}
          >
            {(internal && stage(recommendation)) ||
              recommendationStatusLabel(recommendation, role)}
          </span>
          <p>{recommendation.text}</p>
          {showPerson && (
            <div className="rec-identities">
              <div>
                <span>Исполнитель {recipientTitle}</span>
                {executor || "Не назначен"}
              </div>
              {routing.owner && managed === "kvga" && (
                <div>
                  <span>Ответственное управление</span>
                  {unitById(routing.owner)?.name}
                </div>
              )}
            </div>
          )}
          {internal && (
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
          {managed === "kvga" && curator && !routing && (
            <p>Курирующий заместитель председателя — {person(curator)}</p>
          )}
          {chooseDeputy && (
            <label className="field">
              <span>Курирующий заместитель председателя КВГА</span>
              <select
                value={picked}
                onChange={(e) => setPicked(e.target.value)}
              >
                <option value="">Выберите заместителя</option>
                {deputies.map((id) => (
                  <option key={id} value={id}>
                    {person(id)}
                  </option>
                ))}
              </select>
              <small>
                По материалам обращения не удалось однозначно определить
                куратора.
              </small>
            </label>
          )}
        </div>
        <div className="recommendation-current-action">
          <span>Текущее действие</span>
          <div className="rec-next-action">
            {currentAction(recommendation, role)}
          </div>
          {internal ? (
            <RecommendationPanel
              item={recommendation}
              actor={actor!}
              act={onRoute!}
            />
          ) : chooseDeputy && !canSign ? (
            <Button
              primary
              disabled={!picked}
              onClick={() => onResolve?.(picked)}
            >
              Направить куратору
            </Button>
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
          ) : canApprove ? (
            <Button primary onClick={() => onApprove(recommendation.id)}>
              Согласовать
            </Button>
          ) : canSign ? (
            <Button
              primary
              disabled={!!chooseDeputy && !selected}
              onClick={() => onSign(recommendation.id, selected)}
            >
              Подписать
            </Button>
          ) : null}
        </div>
      </section>
      <section className="recommendation-info-grid">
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
        <div>
          <span>Обращение</span>
          <Button onClick={() => onOpenCase(recommendation.caseId)}>
            № {recommendation.caseReference}
          </Button>
        </div>
      </section>
      <section className="card recommendation-timeline-card">
        <div className="card-head">
          <div>
            <h3>Хронология исполнения</h3>
          </div>
        </div>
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
                    </div>
                    <time>
                      {formatDate(event.date)} {event.time}
                    </time>
                  </div>
                  {event.text && <p>{event.text}</p>}
                  {(event.letter || files.length > 0) && (
                    <div className="rec-doc-group">
                      {event.letter && (
                        <div className="rec-doc-row">
                          <span>
                            {event.letter.number
                              ? "№ " +
                                event.letter.number +
                                " от " +
                                formatDate(event.letter.date || event.date)
                              : "Проект документа"}
                          </span>
                          <RecommendationPrint
                            letter={event.letter}
                            label={printLabel}
                          />
                        </div>
                      )}
                      {files.map((file, i) => (
                        <div className="rec-doc-row" key={i}>
                          <span>
                            Приложение {files.length > 1 ? i + 1 : ""}
                          </span>
                          <a
                            download={file.filename || file.name}
                            href={file.dataUrl}
                          >
                            {file.filename || file.name}
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                  {event.executionResult && (
                    <div className="recommendation-event-fact">
                      <span>Результат исполнения</span>
                      <strong>{event.executionResult}</strong>
                    </div>
                  )}
                  {event.dueDate && (
                    <div className="recommendation-event-fact">
                      <span>
                        {event.type === "returnDraft"
                          ? "Предлагаемый срок исполнения"
                          : event.type === "return"
                            ? "Новый срок исполнения"
                            : "Срок исполнения"}
                      </span>
                      <strong>{formatDate(event.dueDate)}</strong>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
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
