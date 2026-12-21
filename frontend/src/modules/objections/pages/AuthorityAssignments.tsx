import { Button, Notice, PageHeading } from "../../../components/ui";
import { formatDate } from "../../../utils/dateFormat";
import type { assignmentsFor } from "../services/kvga";

export default function AuthorityAssignments({
  rows,
  date,
  open,
}: {
  rows: ReturnType<typeof assignmentsFor>;
  date: string;
  open: (caseId: string, requestId: string) => void;
}) {
  return (
    <>
      <PageHeading
        title="Поручения"
        subtitle="Запросы, по которым требуется ваше действие"
      />
      {!rows.length ? (
        <Notice>Нет поручений, ожидающих исполнения.</Notice>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>№ обращения</th>
                  <th>№ запроса</th>
                  <th>Поручение</th>
                  <th>Исполнить до</th>
                  <th aria-label="Действия" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={JSON.stringify([row.caseId, row.requestId])}>
                    <td>{row.appeal}</td>
                    <td>
                      {row.number}
                      <div className="muted">{row.requestType}</div>
                    </td>
                    <td>
                      <strong>{row.label}</strong>
                      {row.reason && <div className="muted">{row.reason}</div>}
                    </td>
                    <td>
                      {formatDate(row.due)}{" "}
                      {date > row.due && (
                        <span className="badge red">Просрочено</span>
                      )}
                    </td>
                    <td>
                      <Button
                        primary
                        onClick={() => open(row.caseId, row.requestId)}
                      >
                        Открыть
                      </Button>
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
