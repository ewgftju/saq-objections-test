import type { ObjectionCase } from "../../../types";
import { TYPES } from "../../../data/constants";
import { formatDate, formatMoney } from "../../../utils/dateFormat";
import { appealLanguage, procurementSubjectFieldLabel } from "./documentLanguage";

const DECISION_KINDS: Record<string, { label: string; document: string }> = {
  "prescription-audit": { label: "Предписание на аудиторский отчет", document: "Предписание" },
  "prescription-preventive": { label: "Предписание по профилактическому контролю", document: "Предписание" },
  "preventive-control-act": { label: "Акт о результате профилактического контроля", document: "Акт о результате профилактического контроля" },
  "quality-control": { label: "Контроль качества", document: "Результат контроля качества" },
  "administrative-act": { label: "Административный акт", document: "Административный акт" },
};

export function appealTypeLabel(c: ObjectionCase): string {
  const type = c.appealType || TYPES[c.type];
  const subtype = type === "Жалоба на решение КВГА/ДВГА"
    ? DECISION_KINDS[c.agendaDetails?.decisionKind || ""]?.label
    : undefined;
  return subtype ? `${type} (${subtype})` : type;
}

export interface AppealOverviewField {
  label: string;
  value?: string;
  wide?: boolean;
}

/** Применимые реквизиты документа, включая ещё не заполненные поля. */
export function appealSubjectFields(c: ObjectionCase): AppealOverviewField[] {
  const fields: AppealOverviewField[] = [];
  const details = c.agendaDetails;
  const type = c.appealType || TYPES[c.type];
  const add = (label: string, value?: string, wide = false) => fields.push({ label, value, wide });
  const document = (name: string) => {
    add(`Номер: ${name}`, c.document.number);
    add(`Дата: ${name}`, formatDate(c.document.date));
  };

  if (type === "Жалоба на действие/бездействие") {
    const authorities = details?.actionAppealAuthorities?.length
      ? details.actionAppealAuthorities
      : [{ issuer: c.issuer, documentNumber: c.document.number, documentDate: c.document.date }];
    authorities.forEach((item, index) => {
      const suffix = authorities.length > 1 ? ` ${index + 1}` : "";
      add(`Орган аудита (КВГА/ДВГА)${suffix}`, item.issuer, true);
      add(`Номер первичного обращения в ДВГА/КВГА${suffix}`, item.documentNumber);
      add(`Дата первичного обращения в ДВГА/КВГА${suffix}`, formatDate(item.documentDate));
    });
    const procurement = details?.actionComplaintSubtype !== "non-procurement" && Boolean(details?.procurementNumber?.trim());
    add("Связано с государственной закупкой", procurement ? "Да" : "Нет", true);
    if (procurement) {
      add("Номер государственной закупки", details?.procurementNumber);
      add("Номер лота", details?.lotNumber);
      for (const language of ["ru", "kk"] as const) {
        add(procurementSubjectFieldLabel(language), details?.procurementSubjectTranslations?.[language]?.trim()
          || (language === appealLanguage(c) ? details?.procurementSubject : undefined));
      }
    }
    return fields;
  }

  add("Орган аудита (КВГА/ДВГА)", c.issuer, true);
  if (type === "Возражение на аудиторский отчет" || type === "Возражение на аудиторский отчёт" || (!c.appealType && c.type === "audit")) {
    document("Аудиторский отчет");
  } else if (type === "Возражение на уведомление" || type === "Жалоба на уведомление" || (!c.appealType && c.type === "notice")) {
    document("Уведомление об устранении нарушений");
    add("Сумма, тенге", formatMoney(c.amount));
    add("Способ закупки", details?.procurementMethod);
    add("Наименование заказчика", details?.customerName);
    add("БИН заказчика", details?.customerBin);
  } else if (type === "Жалоба на решение КВГА/ДВГА") {
    const kind = details?.decisionKind;
    document(DECISION_KINDS[kind || ""]?.document || c.document.name || "Обжалуемый документ");
    if (kind === "prescription-audit" || kind === "prescription-preventive") {
      const name = kind === "prescription-audit" ? "аудиторского отчета" : "профилактического контроля";
      add(`Номер ${name}`, details?.relatedDocumentNumber);
      add(`Дата подписания ${name}`, formatDate(details?.relatedDocumentDate));
    }
  }
  return fields;
}
