import type { DistributionEvent } from "./kvga";

export function distributionLabel(number: number) {
  return number === 1
    ? "Первичное распределение"
    : "Повторное распределение № " + (number - 1);
}

const legacyReturn =
  " Запрос возвращён всем заместителям председателя КВГА на повторное распределение.";

// Сохранённые ранее запросы содержат отказ и возврат одним текстовым событием.
export function historyRounds(events: DistributionEvent[]) {
  const groups = new Map<number, DistributionEvent[]>();
  let round = 1;
  function append(event: DistributionEvent) {
    if (!groups.has(round)) groups.set(round, []);
    groups.get(round)!.push(event);
  }
  for (const event of events) {
    if (event.round !== undefined) {
      round = event.round;
      append(event);
      continue;
    }
    const returned = event.text.endsWith(legacyReturn);
    const text = returned
      ? event.text.slice(0, -legacyReturn.length)
      : event.text;
    const rejectionReason = text.match(
      /^(?:.+? отклонило запрос\. Причина — |Запрос отклонён\. )([\s\S]+)$/,
    )?.[1];
    append(
      rejectionReason
        ? { ...event, text: "Запрос отклонён", rejectionReason }
        : { ...event, text },
    );
    if (returned) {
      round++;
      append({
        date: event.date,
        time: event.time,
        actor: "Система",
        text: "Запрос возвращён всем заместителям председателя КВГА.",
      });
    }
  }
  return Array.from(groups, ([number, items]) => ({
    number,
    items: items.reverse(),
  })).reverse();
}
