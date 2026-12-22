import { Button, Notice, PageHeading } from "../../../components/ui";
import type {
  CaseNotification,
  Role,
} from "../../../types";
import { formatDate } from "../../../utils/dateFormat";

export default function NotificationsPage({
  notifications,
  onOpenCase,
  canOpenRequest,
  role,
  activeCommissionMemberId,
  date,
  onAnswerAttendancePoll,
  onOpenSessions,
  onOpenRecommendations, canOpenRecommendation,
}: {
  notifications: CaseNotification[];
  onOpenCase: (caseId: string, requestId?:string) => void;
  canOpenRequest?: (caseId:string, requestId?:string)=>boolean;
  role: Role;
  activeCommissionMemberId: string;
  date: string;
  onAnswerAttendancePoll: (notificationId: string) => void;
  onOpenSessions: (meetingId?: string) => void;
  onOpenRecommendations: (id?:string) => void;
  canOpenRecommendation?:(id:string)=>boolean;
}) {
  const availableNotifications = notifications.filter(
    (notification) => notification.date <= date,
  );
  const visibleNotifications =
    role === "commission"
      ? availableNotifications.filter(
          (notification) =>
            (notification.kind === "attendance-poll" ||
              notification.kind === "agenda-signed") &&
            notification.commissionMemberId === activeCommissionMemberId,
        )
      : availableNotifications.filter((notification) =>
          notification.recipientRole
            ? notification.recipientRole === role
            : notification.kind !== "attendance-poll" &&
              notification.kind !== "agenda-signed",
        );
  const orderedNotifications = [...visibleNotifications].sort((left, right) => {
    if (left.read !== right.read) return Number(left.read) - Number(right.read);
    return right.date.localeCompare(left.date) || right.id.localeCompare(left.id);
  });
  return (
    <>
      <PageHeading
        title="Уведомления"
        subtitle={
          role === "kvga" || role==="dvga" ? "Запросы, рекомендации и сроки исполнения в " + (role==="kvga"?"КВГА":"ДВГА") : role === "commission"
            ? "Опросы о присутствии и доступ к материалам заседаний"
            : "Автоматические сообщения объектам аудита и заявителям"
        }
      />
      {orderedNotifications.length === 0 ? (
        <Notice>Уведомлений пока нет.</Notice>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Получатель</th>
                  <th>Текст уведомления</th>
                  <th>Обращение</th>
                </tr>
              </thead>
              <tbody>
                {orderedNotifications.map((notification) => (
                  <tr key={notification.id}>
                    <td>{formatDate(notification.date)}</td>
                    <td>{notification.recipient}</td>
                    <td>
                      {notification.kvgaActor ? <span style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{notification.text}</span> : notification.text}
                      {notification.kind === "attendance-poll" && !notification.read && (
                        <span className="badge blue notification-new-badge">Новое</span>
                      )}
                    </td>
                    <td>
                      {notification.kind === "attendance-poll" ? (
                        <div className="notification-actions">
                          {notification.meetingId && (
                            <Button
                              onClick={() => onOpenSessions(notification.meetingId)}
                            >
                              Открыть заседание
                            </Button>
                          )}
                          <Button
                            primary
                            disabled={notification.read}
                            onClick={() =>
                              notification.attendancePollId &&
                              notification.commissionMemberId &&
                              onAnswerAttendancePoll(notification.id)
                            }
                          >
                            {notification.read ? "Ответ направлен" : "Ответить"}
                          </Button>
                        </div>
                      ) : notification.kind === "recommendation" ||
                        notification.kind === "recommendation-response" ? (
                        <Button primary disabled={!!notification.recommendationId&&canOpenRecommendation?.(notification.recommendationId)===false} onClick={()=>onOpenRecommendations(notification.recommendationId)}>
                          {notification.recommendationId&&canOpenRecommendation?.(notification.recommendationId)===false?"Доступ закрыт":notification.kind === "recommendation-response"
                            ? "Проверить ответ"
                            : notification.recommendationId ? "Открыть рекомендацию" : "Открыть рекомендации"}
                        </Button>
                      ) : notification.kind === "agenda-sign" ? (
                        <Button
                          primary
                          onClick={() => onOpenSessions(notification.meetingId)}
                        >
                          Открыть заседание
                        </Button>
                      ) : notification.kind === "agenda-signed" ? (
                        <Button onClick={() => onOpenSessions(notification.meetingId)}>
                          К заседанию
                        </Button>
                      ) : (
                        <Button
                          primary={
                            notification.kind === "request-response" ||
                            notification.kind === "final-response"
                          }
                          disabled={canOpenRequest?.(notification.caseId,notification.kvgaRequestId)===false}
                          onClick={() => onOpenCase(notification.caseId,notification.kvgaRequestId)}
                        >
                          {canOpenRequest?.(notification.caseId,notification.kvgaRequestId)===false ? "Доступ закрыт" : notification.kind === "final-response"
                            ? "Перейти к обращению"
                            : notification.kind === "request-response"
                              ? "Открыть обращение"
                              : "Открыть"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
