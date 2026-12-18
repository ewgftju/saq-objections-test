import { formatDate } from "../../../utils/dateFormat";
import { roundNumber, type Distribution } from "../services/kvga";
import { distributionLabel, historyRounds } from "../services/kvgaHistory";

export function KvgaHistory({
  flow,
  dvga,
}: {
  flow: Distribution;
  dvga: boolean;
}) {
  return (
    <div className="kv-history">
      {historyRounds(flow.events).map(({ number, items }) => (
        <section key={number}>
          {!dvga && (
            <h4>
              <strong>{distributionLabel(number)}</strong>
              {number === roundNumber(flow) && !flow.owner && (
                <span>Текущее</span>
              )}
            </h4>
          )}
          <ol>
            {items.map((event, i) => (
              <li
                key={i}
                className={event.rejectionReason ? "kv-rejection" : ""}
              >
                <div className="kv-event-heading">
                  <strong>
                    {event.text.replace(/^Назначено · /, "Запрос направлен в ")}
                  </strong>
                  <time>
                    {formatDate(event.date)}
                    {event.time && " · " + event.time}
                  </time>
                </div>
                <div className="kv-event-actor">{event.actor}</div>
                {event.rejectionReason && (
                  <div className="kv-event-reason">
                    <b>Причина отклонения</b>
                    {event.rejectionReason}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
