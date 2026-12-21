import {
  sharedAuditObjection,
  sharedStatementApplication,
} from "../../../data/objections";
import type { DemoState } from "../../../types";
import { applyAction } from "./workflow";

export function addKvgaExamples(
  state: DemoState,
  role: "kvga" | "dvga" = "kvga",
  example: "standard" | "withSaq" = "standard",
) {
  const recipient = role === "kvga" ? "КВГА" : "ДВГА по г. Астана";
  let next = structuredClone(state);
  const year = next.date.slice(0, 4);
  for (const linked of role === "kvga" && example === "standard"
    ? [false, true]
    : [true]) {
    const c = linked ? sharedAuditObjection() : sharedStatementApplication();
    const prefix = (linked ? "В" : "З") + "-" + year + "-";
    let n =
      1 +
      Math.max(
        0,
        ...next.cases.map((item) => Number(item.id.split("-").at(-1)) || 0),
      );
    while (
      next.cases.some((item) => item.id === prefix + String(n).padStart(3, "0"))
    )
      n++;
    c.id = prefix + String(n).padStart(3, "0");
    c.appealNumber = c.id;
    c.registered =
      c.appealDate =
      c.filed =
      c.document.date =
      c.document.received =
        next.date;
    c.issuer = recipient;
    c.status = "accepted";
    c.assignee = "Исполнитель рабочего органа";
    c.unread = false;
    c.appealLanguage = "ru";
    c.org = linked ? "ГУ «Учебный центр»" : "ТОО «Учебный проект»";
    c.bin = linked ? "000000000019" : "000000000028";
    if (c.agendaDetails) {
      c.agendaDetails.auditObjectName = c.org;
      c.agendaDetails.auditObjectBin = c.bin;
    }
    c.request = linked
      ? "Пересмотреть выводы аудиторского отчёта по оспариваемым пунктам."
      : "Проверить применение коэффициента при расчёте сметы.";
    if (linked) {
      c.document.number = "АО-" + c.id.split("-").at(-1);
      if (role === "kvga") c.document.kvgaUnitId = "audit";
    }
    c.history = [
      {
        date: next.date,
        actor: "Рабочий орган",
        title: "Зарегистрировано тестовое обращение",
        text: c.request,
      },
    ];
    c.documents = [];
    next.cases.unshift(c);
    const form = new FormData();
    form.set("recipient", recipient);
    form.set(
      "applicantName_kk",
      linked ? "«Оқу орталығы» ММ" : "«Оқу жобасы» ЖШС",
    );
    form.set(
      "documentApplicantName_kk",
      linked ? "«Оқу орталығы» ММ" : "«Оқу жобасы» ЖШС",
    );
    form.set(
      "statementTranslation_kk",
      "Сметаны есептеу кезінде коэффициенттің қолданылуын тексеруді сұраймыз.",
    );
    form.set("approved", "on");
    next = applyAction(next, c.id, "request", "work", form);
    next = applyAction(next, c.id, "send-request-approval", "work", form);
    next = applyAction(next, c.id, "approve-request", "deputy", form);
    next = applyAction(next, c.id, "sign-request", "director", form);
    if (example === "withSaq") {
      const letter = new FormData();
      letter.set("saqRecipient", role);
      letter.set(
        "customRequestText",
        "Просим представить сведения о принятых мерах и направить подтверждающие документы при их наличии.",
      );
      letter.set("approved", "on");
      next = applyAction(next, c.id, "request-saq", "work", letter);
      letter.set("requestId", next.cases[0].requests.at(-1)!.id);
      next = applyAction(next, c.id, "send-request-approval", "work", letter);
      next = applyAction(next, c.id, "approve-request", "deputy", letter);
      next = applyAction(next, c.id, "sign-request", "director", letter);
    }
  }
  return next;
}
