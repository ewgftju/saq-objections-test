import { executorName, isDavga } from "../services/recommendationHistory";
import { useEffect, useState } from "react";
import { stage } from "../services/recommendationRoute";
import { Button, Notice, PageHeading } from "../../../components/ui";
import type { CaseRecommendation, Role } from "../../../types";
import { formatDate } from "../../../utils/dateFormat";
import {
  recommendationStatusLabel,
  recommendationStatusTone,
  visibleForRole,
} from "../recommendationPresentation";

export default function RecommendationsPage({
  recommendations,
  role,
  onOpenRecommendation,
  onDemo,
  actor,
}: {
  recommendations: CaseRecommendation[];
  onDemo?: () => void;
  actor?: string;
  role: Role;
  onOpenRecommendation: (recommendationId: string) => void;
}) {
  const isWork = role === "demo-superuser" || role === "work";
  const visibleRecommendations = recommendations.filter((recommendation) =>
    visibleForRole(recommendation, role),
  );
  const [status, setStatus] = useState("");
  const [recipient, setRecipient] = useState("");
  const [executor, setExecutor] = useState("");
  const authority = role === "kvga" || role === "dvga";
  const [sentFrom, setSentFrom] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  useEffect(() => {
    setStatus("");
    setRecipient("");
    setExecutor("");
    setSentFrom("");
    setSentTo("");
    setDueFrom("");
    setDueTo("");
  }, [role]);
  const statusOf = (item: CaseRecommendation) =>
    ((role === "kvga" || role === "dvga") && stage(item, actor)) ||
    recommendationStatusLabel(item, role);
  const davgaStatuses = [
    "Черновик",
    "На согласовании",
    "На подписании",
    "Направлена",
    "Направлена через другую систему",
    "Ответ получен",
    "На доработке",
    "На доработке у рабочего органа",
    ...(!isWork ? ["Возврат на согласовании", "Возврат на подписании"] : []),
    "Принятие на согласовании",
    "Исполнена",
  ];
  const kvgaStatuses = [
    "Распределение",
    "На рассмотрении управления",
    "Повторное распределение",
    "Назначение исполнителя",
    "На исполнении",
    "На перенаправлении",
    "На доработке по замечаниям ДАВГА",
    "На доработке по замечаниям руководителя",
    "На доработке по замечаниям согласующего",
    "На согласовании",
    "На подписании",
    "Ответ направлен",
    "Отклонено вами",
    "Исполнена",
  ];
  const executors = [...new Set(visibleRecommendations.map(item => item.letter?.executor || item.executor).filter((name): name is string => Boolean(name)))].sort((a,b) => a.localeCompare(b,"ru"));
  const statuses = isDavga(role)
    ? davgaStatuses
    : role === "kvga"
      ? kvgaStatuses
      : [...new Set(visibleRecommendations.map(statusOf))].sort((a, b) =>
          a.localeCompare(b, "ru"),
        );
  const within = (date: string | undefined, from: string, to: string) =>
    (!from && !to) ||
    (!!date && (!from || date >= from) && (!to || date <= to));
  const filtered = visibleRecommendations.filter(
    (item) =>
      (!status || statusOf(item) === status) &&
      (!recipient.trim() ||
        item.recipient
          .toLocaleLowerCase("ru")
          .includes(recipient.trim().toLocaleLowerCase("ru"))) &&
      (!executor || (item.letter?.executor || item.executor || "") === executor) &&
      within(item.sentAt, sentFrom, sentTo) &&
      within(item.revisionDueDate || item.dueDate, dueFrom, dueTo),
  );
  const hasFilters = Boolean(
    status || recipient || executor || sentFrom || sentTo || dueFrom || dueTo,
  );
  const resetFilters = () => {
    setStatus("");
    setRecipient("");
    setExecutor("");
    setSentFrom("");
    setSentTo("");
    setDueFrom("");
    setDueTo("");
  };

  return (
    <>
      <PageHeading
        title="Рекомендации"
        action={
          onDemo && <Button onClick={onDemo}>Добавить деморекомендацию</Button>
        }
        subtitle={
          isWork
            ? "Направленные рекомендации и контроль их исполнения"
            : role === "deputy"
              ? "Рекомендации, поступившие на согласование"
              : role === "director"
                ? "Рекомендации и контроль их исполнения"
                : "Рекомендации, направленные в ваш кабинет для исполнения"
        }
      />
      <>
        <section
          className={`card recommendation-filters${authority ? " recommendation-filters--authority" : ""}`}
          aria-label="Фильтры рекомендаций"
        >
          <div className="recommendation-filter-selects">
            <label className="field">
              <span>Статус</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">Все статусы</option>
                {statuses.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            {!authority && (
              <label className="field">
                <span>Кому направлена</span>
                <input
                  type="search"
                  placeholder="Наименование получателя"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                />
              </label>
            )}
            {role === "director" && (
              <label className="field">
                <span>Исполнитель рабочего органа</span>
                <select value={executor} onChange={(e) => setExecutor(e.target.value)}>
                  <option value="">Все исполнители</option>
                  {executors.map(name => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            )}
          </div>
          <DateRange
            label="Дата направления"
            from={sentFrom}
            to={sentTo}
            setFrom={setSentFrom}
            setTo={setSentTo}
          />
          <DateRange
            label="Срок исполнения"
            from={dueFrom}
            to={dueTo}
            setFrom={setDueFrom}
            setTo={setDueTo}
          />
          <div className="recommendation-filter-footer">
            <span>Найдено: {filtered.length}</span>
            <Button onClick={resetFilters} disabled={!hasFilters}>
              Сбросить фильтры
            </Button>
          </div>
        </section>
        <section className="card">
          <div className="table-wrap">
            <table
              className={`registry-table recommendations-registry-table ${authority ? "rec-table-authority" : role === "director" ? "rec-table-director" : ""}`}
            >
              <thead>
                <tr>
                  <th>№</th>
                  <th>Регистрационный номер</th>
                  {!authority && (
                    <>
                      <th>Кому направлена</th>
                      <th>Способ направления</th>
                    </>
                  )}
                  {role === "director" && <th>Исполнитель рабочего органа</th>}
                  <th>Дата направления</th>
                  <th>Срок исполнения</th>
                  {!authority && <th>№ обращения</th>}
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((recommendation, index) => (
                  <tr
                    key={recommendation.id}
                    className="recommendation-row"
                    tabIndex={0}
                    role="link"
                    aria-label={`Открыть рекомендацию ${recommendation.letter?.number || recommendation.registrationNumber || index + 1}`}
                    onClick={() => onOpenRecommendation(recommendation.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onOpenRecommendation(recommendation.id);
                      }
                    }}
                  >
                    <td>
                      <strong>{index + 1}</strong>
                    </td>
                    <td>
                      {recommendation.letter?.number ||
                        recommendation.registrationNumber ||
                        "—"}
                    </td>
                    {!authority && (
                      <>
                        <td>
                          {recommendation.recipient}
                          {isDavga(role) && recommendation.routing && (
                            <small className="subline">
                              Исполнитель —{" "}
                              {executorName(recommendation) || "не назначен"}
                            </small>
                          )}
                        </td>
                        <td>
                          {recommendation.channel === "external"
                            ? recommendation.deliveryPath || "Другая система"
                            : "Кабинет SAQ"}
                        </td>
                      </>
                    )}
                    {role === "director" && (
                      <td>
                        {recommendation.letter?.executor ||
                          recommendation.executor ||
                          "—"}
                      </td>
                    )}
                    <td>
                      {recommendation.sentAt
                        ? formatDate(recommendation.sentAt)
                        : "—"}
                    </td>
                    <td>
                      {formatDate(
                        recommendation.revisionDueDate ||
                          recommendation.dueDate,
                      )}
                    </td>
                    {!authority && <td>{recommendation.caseReference}</td>}
                    <td>
                      <span
                        className={`badge ${recommendationStatusTone(recommendation.status)}`}
                      >
                        {statusOf(recommendation)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        {filtered.length === 0 && (
          <Notice>
            {visibleRecommendations.length === 0
              ? "Рекомендаций пока нет."
              : "По выбранным фильтрам рекомендации не найдены."}
          </Notice>
        )}
      </>
    </>
  );
}

function DateRange({
  label,
  from,
  to,
  setFrom,
  setTo,
}: {
  label: string;
  from: string;
  to: string;
  setFrom: (s: string) => void;
  setTo: (s: string) => void;
}) {
  return (
    <fieldset className="recommendation-range">
      <legend>{label}</legend>
      <div className="recommendation-filter-dates">
        <label>
          <span>С</span>
          <input
            type="date"
            aria-label={`${label} с`}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          <span>По</span>
          <input
            type="date"
            aria-label={`${label} по`}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
    </fieldset>
  );
}
