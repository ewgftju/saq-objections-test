import { executorName, isDavga } from "../services/recommendationHistory";
import { useState } from "react";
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
  const [sentFrom, setSentFrom] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const statusOf = (item: CaseRecommendation) =>
    ((role === "kvga" || role === "dvga") && stage(item, actor)) ||
    recommendationStatusLabel(item, role);
  const davgaStatuses = [
    "На согласовании",
    "На подписании",
    "Направлена",
    "Ответ получен",
    "Возврат на согласовании",
    "Возврат на подписании",
    "Принятие на согласовании",
  ];
  const kvgaStatuses = [
    "Распределение",
    "На рассмотрении управления",
    "Повторное распределение",
    "Назначение исполнителя",
    "На исполнении",
    "На перенаправлении",
    "На доработке",
    "На согласовании",
    "На подписании",
    "Ответ направлен",
  ];
  const statuses = isDavga(role)
    ? davgaStatuses
    : role === "kvga"
      ? kvgaStatuses
      : [...new Set(visibleRecommendations.map(statusOf))].sort((a, b) =>
          a.localeCompare(b, "ru"),
        );
  const recipients = [
    ...new Set(
      visibleRecommendations.map((item) => item.recipient).filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b, "ru"));
  const within = (date: string | undefined, from: string, to: string) =>
    (!from && !to) ||
    (!!date && (!from || date >= from) && (!to || date <= to));
  const filtered = visibleRecommendations.filter(
    (item) =>
      (!status || statusOf(item) === status) &&
      (!recipient || item.recipient === recipient) &&
      within(item.sentAt, sentFrom, sentTo) &&
      within(item.revisionDueDate || item.dueDate, dueFrom, dueTo),
  );
  const hasFilters = Boolean(
    status || recipient || sentFrom || sentTo || dueFrom || dueTo,
  );
  const resetFilters = () => {
    setStatus("");
    setRecipient("");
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
            className="card recommendation-filters"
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
              <label className="field">
                <span>Кому направлена</span>
                <select
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                >
                  <option value="">Все получатели</option>
                  {recipients.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset>
              <legend>Дата направления</legend>
              <div className="recommendation-filter-dates">
                <label>
                  <span>С</span>
                  <input
                    type="date"
                    aria-label="Дата направления с"
                    value={sentFrom}
                    onChange={(e) => setSentFrom(e.target.value)}
                  />
                </label>
                <label>
                  <span>По</span>
                  <input
                    type="date"
                    aria-label="Дата направления по"
                    value={sentTo}
                    onChange={(e) => setSentTo(e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Срок исполнения</legend>
              <div className="recommendation-filter-dates">
                <label>
                  <span>С</span>
                  <input
                    type="date"
                    aria-label="Срок исполнения с"
                    value={dueFrom}
                    onChange={(e) => setDueFrom(e.target.value)}
                  />
                </label>
                <label>
                  <span>По</span>
                  <input
                    type="date"
                    aria-label="Срок исполнения по"
                    value={dueTo}
                    onChange={(e) => setDueTo(e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
            <div className="recommendation-filter-footer">
              <span>Найдено: {filtered.length}</span>
              <Button onClick={resetFilters} disabled={!hasFilters}>
                Сбросить фильтры
              </Button>
            </div>
          </section>
          <section className="card">
            <div className="table-wrap">
              <table className="registry-table recommendations-registry-table">
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Регистрационный номер</th>
                    <th>Кому направлена</th>
                    <th>Способ направления</th>
                    <th>Дата направления</th>
                    <th>Срок исполнения</th>
                    <th>№ обращения</th>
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
                      <td>{recommendation.caseReference}</td>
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
            <Notice>{visibleRecommendations.length === 0 ? "Рекомендаций пока нет." : "По выбранным фильтрам рекомендации не найдены."}</Notice>
          )}
        </>
    </>
  );
}
