import { pointDescriptionFieldLabel, applicantArgumentFieldLabel, procurementSubjectFieldLabel, statementFieldLabel, applicantNameFieldLabel, appealLanguage, selectedLanguages, pointText, certificatePointTitle, protocolPointTitle, certificateStatementSource, protocolStatementTranslation, certificateApplicantArgumentTranslation, protocolApplicantArgumentTranslation, LANGUAGE_LABELS, kazakhApplicantName, isAuditReport } from "./services/documentLanguage";
import { preparedActionValues } from "./demoForm";
import type { Action, ObjectionCase, Role } from "../../types";
import { DEMO_USER } from "../../config";
import { OUTCOMES } from "../../data/constants";
import { addWorkdays, filingDeadline } from "./services/deadlines";
import { disputed } from "./services/decisions";
import { certificateBasisForPoint, certificateDavgaDraft, decisionProjectDavga, motivatedResponseDavga, hasDavgaText, protocolDavgaFromReason } from "./services/protocolReason";
import { controlDecisions } from "./services/workflow";
import { hasSubjectSaqCabinet, subjectSaqCabinetLabel } from "./services/saqCabinets";
import { auditProgramResultText, auditReportPointText, sourceViolationText } from "./services/auditProgramResults";

export interface FormField {
  language?: "ru" | "kk";
  name: string;
  label: string;
  type:
    | "text"
    | "date"
    | "datetime-local"
    | "textarea"
    | "select"
    | "checkbox"
    | "number"
    | "heading";
  value?: string;
  required?: boolean;
  options?: readonly (readonly [string, string])[];
  multiple?: boolean;
  min?: string;
  max?: string;
  readOnly?: boolean;
  placeholder?: string;
}
export interface FormDefinition {
  title: string;
  note?: string;
  fields: FormField[];
  submit: string;
}
export type FormValues = Record<string, string>;

const input = (
  name: string,
  label: string,
  value = "",
  type: FormField["type"] = "text",
): FormField => ({ name, label, value, type, required: true });
const area = (name: string, label: string, value = "") =>
  input(name, label, value, "textarea");
const check = (name: string, label: string, value = ""): FormField => ({
  name,
  label,
  type: "checkbox",
  value,
  required: true,
});
const select = (
  name: string,
  label: string,
  options: FormField["options"],
  value = options?.[0]?.[0],
): FormField => ({
  name,
  label,
  type: "select",
  options,
  value,
  required: true,
});
const heading = (name: string, label: string): FormField => ({
  name,
  label,
  type: "heading",
});

const REQUEST_RECIPIENT_OPTIONS = [
  ["", "Выберите адресата"],
  ["КВГА", "КВГА"],
  ["ДВГА по Акмолинской области", "ДВГА по Акмолинской области"],
  ["ДВГА по Актюбинской области", "ДВГА по Актюбинской области"],
  ["ДВГА по Алматинской области", "ДВГА по Алматинской области"],
  ["ДВГА по области Жетісу", "ДВГА по области Жетісу"],
  ["ДВГА по Атырауской области", "ДВГА по Атырауской области"],
  [
    "ДВГА по Восточно-Казахстанской области",
    "ДВГА по Восточно-Казахстанской области",
  ],
  ["ДВГА по Жамбылской области", "ДВГА по Жамбылской области"],
  [
    "ДВГА по Западно-Казахстанской области",
    "ДВГА по Западно-Казахстанской области",
  ],
  ["ДВГА по Карагандинской области", "ДВГА по Карагандинской области"],
  ["ДВГА по Костанайской области", "ДВГА по Костанайской области"],
  ["ДВГА по Кызылординской области", "ДВГА по Кызылординской области"],
  ["ДВГА по Мангыстауской области", "ДВГА по Мангыстауской области"],
  ["ДВГА по Павлодарской области", "ДВГА по Павлодарской области"],
  [
    "ДВГА по Северо-Казахстанской области",
    "ДВГА по Северо-Казахстанской области",
  ],
  ["ДВГА по Туркестанской области", "ДВГА по Туркестанской области"],
  ["ДВГА по г.Шымкент", "ДВГА по г.Шымкент"],
  ["ДВГА по г. Алматы", "ДВГА по г. Алматы"],
  ["ДВГА по г. Астана", "ДВГА по г. Астана"],
  ["ДВГА по области Ұлытау", "ДВГА по области Ұлытау"],
  ["ДВГА по области Абай", "ДВГА по области Абай"],
] as const satisfies FormField["options"];

const EXTERNAL_REQUEST_PATH_OPTIONS = [
  ["", "Выберите путь направления"],
  ["E-Otinish", "E-Otinish"],
  ["СЭД", "СЭД"],
  ["Портал / цифровая система", "Портал / цифровая система"],
  ["Почтовая связь", "Почтовая связь"],
  ["Вручение нарочно", "Вручение нарочно"],
] as const satisfies FormField["options"];

const SAQ_RECIPIENT_OPTIONS = [
  ["", "Выберите получателя SAQ"],
  ["subject", "Кабинет Объекта SAQ"],
  ["dvga", "Кабинет ДВГА"],
  ["kvga", "Кабинет КВГА"],
] as const satisfies FormField["options"];

const RECOMMENDATION_RECIPIENT_OPTIONS = [
  ["dvga", "Кабинет ДВГА"],
  ["kvga", "Кабинет КВГА"],
  ["subject", "Кабинет Объекта"],
  ["higher", "Кабинет вышестоящего органа"],
] as const satisfies FormField["options"];

const WORK_EXECUTOR_OPTIONS = [
  ["", "Выберите исполнителя"],
  ["Исполнитель рабочего органа", "Исполнитель рабочего органа"],
  ["Главный эксперт ДАВГА", "Главный эксперт ДАВГА"],
  ["Эксперт ДАВГА", "Эксперт ДАВГА"],
] as const satisfies FormField["options"];

export function requiresConclusion(c: ObjectionCase) {
  const appealType = (c.appealType || "").trim();
  return (
    appealType === "Возражение на уведомление" ||
    appealType === "Возражение на уведомления" ||
    (!appealType && c.type === "notice")
  );
}

export function requiresMotivatedResponse(c: ObjectionCase) {
  const appealType = (c.appealType || "").trim();
  return (
    appealType.startsWith("Жалоба") ||
    appealType === "Заявление" ||
    appealType === "Возражение на аудиторский отчет" ||
    appealType === "Возражение на аудиторский отчёт"
  );
}

function defaultDecisionProjectChannel(c: ObjectionCase) {
  return hasSubjectSaqCabinet(c) ? "saq" : "external";
}

function languageModeField(c: ObjectionCase, values: FormValues): FormField {
  const primary = appealLanguage(c);
  const saved = c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0] || primary;
  return select("documentLanguageMode", "Язык документа", [["ru", LANGUAGE_LABELS.ru], ["kk", LANGUAGE_LABELS.kk], ["both", "Қазақша и русский"]], values.documentLanguageMode || saved);
}
function applicantTranslationFields(c: ObjectionCase, values: FormValues, languages: Array<"ru" | "kk">): FormField[] {
  return languages.filter(language => language !== appealLanguage(c) && !c.orgTranslations?.[language]?.trim()).map(language => ({
    ...input(`applicantName_${language}`, applicantNameFieldLabel(language), values[`applicantName_${language}`] || ""),
    language,
  }));
}
function pointTranslationFields(c: ObjectionCase, values: FormValues, editableSource = false): FormField[] {
  return disputed(c).flatMap(point => selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).flatMap(language => [
    { ...area(`pointTitle_${language}_${point.id}`, `${pointDescriptionFieldLabel(language)} (пункт № ${point.number})`, values[`pointTitle_${language}_${point.id}`] ?? pointText(c, point, "title", language)), language, readOnly: !editableSource && language === appealLanguage(c) },
    ...(editableSource && language !== appealLanguage(c) ? [{ ...area(`certificateArgumentTranslation_${language}_${point.id}`, `${applicantArgumentFieldLabel(language)} (пункт № ${point.number})`, values[`certificateArgumentTranslation_${language}_${point.id}`] ?? point.certificateArgumentTranslations?.[language] ?? ""), language, required: false }] : []),
  ]));
}

export function actionForm(
  action: Action,
  c: ObjectionCase,
  date: string,
  values: FormValues,
  role?: Role,
): FormDefinition {
  const day = input("date", "Дата действия", date, "date");
  let fields: FormField[] =
    action === "request" ||
    action === "request-saq" ||
    action === "vote" ||
    action === "analysis" ||
    action === "assign-work-executor" ||
    action === "record-decision-project-delivery" ||
    action === "record-final-response-delivery" ||
    action === "submit-decision-project-comment" ||
    action === "record-external-decision-project-comment" ||
    action === "proceed-to-final-response" ||
    action === "commission-vote" ||
    action === "fill-meeting-certificate" ||
    action === "edit-certificate"
      ? []
      : [day];
  let title = "Действие по обращению";
  let note = "";
  switch (action) {
    case "propose-certificate-change":
      title = c.status === "decision_project" || (c.status === "decided" && requiresMotivatedResponse(c)) ? "Предложить изменение доводов ДАВГА" : "Предложить изменение справки";
      note = c.status === "decision_project" ? "Измените доводы по нужным пунктам и проверьте соответствие языковых версий. Принятые директором доводы войдут в проект решения и новую версию справки." : c.status === "decided" && requiresMotivatedResponse(c) ? "Измените доводы по нужным пунктам и проверьте соответствие языковых версий. Принятые директором доводы войдут в мотивированный ответ и новую версию справки." : "Измените доводы по нужным пунктам. До решения директора действующая справка не изменится.";
      if (c.status === "decision_project" || (c.status === "decided" && requiresMotivatedResponse(c))) {
        const target = appealLanguage(c);
        const source = target === "ru" ? "kk" : "ru";
        for (const point of disputed(c)) {
          const getDavga = c.status === "decision_project" ? decisionProjectDavga : motivatedResponseDavga;
          const original = getDavga(c, point.id, source);
          if (!hasDavgaText(getDavga(c, point.id, target)) && hasDavgaText(original)) fields.push({ ...area(`sourceDavga_${point.id}`, `Исходные доводы ДАВГА № ${point.number} — ${LANGUAGE_LABELS[source]}`, original), readOnly: true, required: false });
        }
      }
      fields.push(...disputed(c).flatMap(point => [...new Set([...(c.certificate?.languages || [appealLanguage(c)]), ...(c.meeting?.languages || []), ...((c.status === "decision_project" || (c.status === "decided" && requiresMotivatedResponse(c))) ? [appealLanguage(c)] : ["ru", "kk"] as const)])].map(language => {
        const isDecisionStage = c.status === "decision_project" || (c.status === "decided" && requiresMotivatedResponse(c));
        const current = c.status === "decision_project" ? decisionProjectDavga(c, point.id, language) : c.status === "decided" && requiresMotivatedResponse(c) ? motivatedResponseDavga(c, point.id, language) : protocolDavgaFromReason(certificateBasisForPoint(c, point, language));
        const draft = isDecisionStage && language === appealLanguage(c) && !hasDavgaText(current) ? certificateDavgaDraft(c, point.id, language) : "";
        return { ...area(`${language === "kk" ? "proposedDavgaKk" : "proposedDavga"}_${point.id}`, `Доводы ДАВГА № ${point.number} — ${LANGUAGE_LABELS[language]}${draft ? " (из справки, проверьте соответствие протоколу)" : ""}`, draft || (hasDavgaText(current) ? current : "")), language, required: false };
      })));
      fields.push({ ...area("changeReason", "Причина изменения"), required: false });
      break;
    case "review-certificate-change": {
      const request = c.certificateChangeRequests?.at(-1);
      title = request?.stage === "decision-project" || request?.stage === "motivated-response" ? "Рассмотреть изменения доводов ДАВГА" : "Рассмотреть изменения справки";
      if (request?.reason) fields.push({ ...area("proposalReason", "Причина предложения", request.reason), readOnly: true, required: false });
      for (const change of request?.changes || []) {
        const changeKey = `${change.pointId}${change.language === "kk" ? "_kk" : ""}`;
        fields.push(heading(`changeHeading_${changeKey}`, `Пункт № ${change.pointNumber} — ${LANGUAGE_LABELS[change.language || "ru"]}`));
        fields.push({ ...area(`before_${changeKey}`, request?.stage === "decision-project" ? "Текущие доводы для проекта решения" : request?.stage === "motivated-response" ? "Текущие доводы для мотивированного ответа" : "Доводы в справке", change.before), readOnly: true, required: false });
        fields.push({ ...area(`proposed_${changeKey}`, "Предлагаемые доводы", change.proposed), readOnly: true, required: false });
        fields.push(select(`decision_${changeKey}`, "Решение директора", [["", "Выберите решение"], ["accepted", "Принять"], ["rejected", "Отклонить"]]));
      }
      fields.push({ ...area("reviewComment", "Комментарий директора"), required: false });
      break;
    }
    case "start-analysis-additional-request":
      title = "Направить дополнительный запрос по результатам анализа";
      fields.push(
        area(
          "reason",
          "Причина необходимости направления дополнительного запроса",
        ),
      );
      note =
        "После сохранения обращение будет переведено на этап «Запрос» с подэтапом «Дополнительный запрос по результатам анализа».";
      break;
    case "start-commission-additional-request":
      title = "Направить дополнительный запрос по решению Апелляционной комиссии";
      fields.push(
        area(
          "reason",
          "Причина необходимости направления дополнительного запроса",
        ),
      );
      note =
        "Заседание будет отложено. После получения ответа будет обновлена справка и назначено дополнительное заседание.";
      break;
    case "assign-work-executor":
      title = "Выбрать исполнителя рабочего органа";
      fields.push(
        select(
          "assignee",
          "Исполнитель рабочего органа",
          WORK_EXECUTOR_OPTIONS,
        ),
      );
      note =
        "После выбора исполнителю будет направлено уведомление, а обращение станет доступно ему в реестре.";
      break;
    case "screen":
      title = "Проверка допустимости и компетенции";
      fields.push(
        input(
          "assignee",
          "Ответственный исполнитель",
          c.assignee === "Не назначен" ? "Исполнитель ДВГА" : c.assignee,
        ),
        input("authority", "Орган рассмотрения", c.authority),
        area("basis", "Основание компетенции и результат проверки"),
        check("identity", "Заявитель и полномочия представителя проверены"),
        check("document", "Документ, даты получения и подачи проверены"),
        check("grounds", "Требования, доводы и доказательства представлены"),
        check(
          "competence",
          "Применимый порядок и компетенция органа подтверждены",
        ),
      );
      if (c.type === "control") {
        fields.push(
          area(
            "actEffect",
            "Исполнение акта: приостановление или применимое исключение по ст. 96 АППК",
          ),
        );
        if (c.filed > filingDeadline(c))
          fields.push(
            area(
              "restoration",
              "Рассмотрение вопроса восстановления пропущенного срока",
            ),
          );
      }
      note =
        c.type === "control"
          ? "Проверяются вид контроля, субъект, орган и специальный порядок. Пропуск срока не препятствует регистрации жалобы; вопрос восстановления рассматривается отдельно."
          : "Статьи 58-2 и 58-3: срок, способ подачи и полномочия. Отказ в рассмотрении оформляется комиссией отдельным действием.";
      break;
    case "request":
      title = "Сформировать запрос в ДВГА/КВГА";
      const deadline = input(
        "deadline",
        "Срок рассмотрения",
        values.deadline || `${addWorkdays(date, 2)}T18:00`,
        "datetime-local",
      );
      deadline.readOnly = true;
      fields.push(
        select(
          "recipient",
          "Кому направить запрос",
          REQUEST_RECIPIENT_OPTIONS,
          values.recipient || "",
        ),
        deadline,
        {
          ...input(
            "executor",
            "Исполнитель",
            values.executor || DEMO_USER.fullName,
          ),
          readOnly: true,
        },
      );
      fields.push(input("applicantName_kk", applicantNameFieldLabel("kk"), values.applicantName_kk ?? kazakhApplicantName(c)));
      if (c.appealType === "Заявление" && appealLanguage(c) === "ru") {
        fields.push({ ...area("statementTranslation_kk", statementFieldLabel("kk"), values.statementTranslation_kk ?? c.statementTranslations?.kk ?? ""), required: false });
      }
      if (c.appealType === "Жалоба на действие/бездействие" && appealLanguage(c) === "ru" && c.agendaDetails?.procurementSubject?.trim()) {
        fields.push({ ...area("procurementSubject_kk", procurementSubjectFieldLabel("kk"), values.procurementSubject_kk ?? c.agendaDetails.procurementSubjectTranslations?.kk ?? ""), required: false });
      }
      break;
    case "request-saq":
      title = "Сформировать запрос в кабинет SAQ";
      fields.push(
        select(
          "saqRecipient",
          "Получатель SAQ",
          SAQ_RECIPIENT_OPTIONS,
          values.saqRecipient || "",
        ),
        area(
          "customRequestText",
          "Текст запроса",
          values.customRequestText || "",
        ),
      );
      break;
    case "request-other":
      title = "Зафиксировать запрос через другую систему";
      fields[0] = input("date", "Дата направления запроса", date, "date");
      fields.push(
        input("recipient", "Кому направлен запрос", values.recipient || ""),
        input(
          "registrationNumber",
          "Номер письма запроса",
          values.registrationNumber || "",
        ),
        select(
          "deliveryPath",
          "Путь направления запроса",
          EXTERNAL_REQUEST_PATH_OPTIONS,
        ),
      );
      note =
        "Укажите реквизиты запроса, направленного во внешней системе в орган без кабинета SAQ.";
      break;
    case "send-request-approval":
      title = "Отправить запрос на согласование";
      note =
        "Запрос и приложение будут направлены заместителю директора ДАВГА для согласования.";
      break;
    case "approve-request":
      title = "Согласование запроса";
      fields.push(
        select(
          "requestId",
          "Запрос",
          c.requests
            .filter((request) => !request.sent && !request.approved)
            .map((request) => [request.id, `Запрос в ${request.recipient}`]),
        ),
        check("approved", "Запрос и приложение согласованы"),
      );
      note =
        "Согласуйте каждый сформированный запрос отдельно. После согласования всех запросов они будут направлены директору ДАВГА для подписания.";
      break;
    case "fill-request-response":
      title = "Ответ ДВГА/КВГА на запрос";
      const authorityRequest = c.requests.find(
        (request) =>
          !request.responded &&
          !request.cancelled &&
          Boolean(request.sent) &&
          request.template !== "other" &&
          (request.recipient.toUpperCase().includes("ДВГА") ||
            request.recipient.toUpperCase().includes("КВГА")) &&
          ((role !== "dvga" && role !== "kvga") ||
            (role === "kvga"
              ? request.recipient.toUpperCase().includes("КВГА")
              : request.recipient.toUpperCase().includes("ДВГА"))),
      );
      for (const point of disputed(c)) {
        const source = point.auditReportPoint || point.auditProgramResult;
        const sourceName = (language: "ru" | "kk") => point.auditReportPoint ? auditReportPointText(point.auditReportPoint, "name", language) : auditProgramResultText(point.auditProgramResult, "name", language);
        const nameLabel = point.auditReportPoint ? "Наименование пункта аудиторского отчёта" : "Наименование вопроса программы аудита";
        const answerLabel = point.auditReportPoint ? "Содержание пункта аудиторского отчёта" : "Ответ на вопрос программы аудита";
        fields.push(
          ...(!source && role==="kvga" ? (["ru","kk"] as const).map(language=>({...heading("kv_"+language+point.id,`Пункт ${point.number}${point.title ? ` — ${point.title}` : ""}`),language})) :
             !source ? [heading(point.id, `Пункт ${point.number}${point.title ? ` — ${point.title}` : ""}`)] : []),
          ...(source ? [
            { ...heading(`auditProgramViolation_${point.id}`, `${point.auditReportPoint ? "Пункт аудиторского отчёта" : "Нарушение по пункту"} № ${point.number}`), language: "ru" as const },
            { ...area(`auditProgramName_${point.id}`, `${nameLabel} № ${point.number} — Русский`, sourceName("ru")), language: "ru" as const, readOnly: true, required: false },
          ] : []),
          { ...area(
            `authorityFinding_${point.id}`,
            `${source ? answerLabel : "Нарушение"} № ${point.number} — Русский`,
            authorityRequest?.authorityResponses?.[point.id]?.finding ??
              sourceViolationText(point, "ru"),
          ), language: "ru" },
          { ...area(
            `authorityResponse_${point.id}`,
            `Мотивированный ответ № ${point.number} — Русский`,
            authorityRequest?.authorityResponses?.[point.id]?.response,
          ), language: "ru" },
          ...(source ? [
            { ...heading(`auditProgramViolationKk_${point.id}`, `${point.auditReportPoint ? "Пункт аудиторского отчёта" : "Нарушение по пункту"} № ${point.number}`), language: "kk" as const },
            { ...area(`auditProgramNameKk_${point.id}`, `${nameLabel} № ${point.number} — Қазақша`, sourceName("kk")), language: "kk" as const, readOnly: true, required: false },
          ] : []),
          { ...area(`authorityFindingKk_${point.id}`, `${source ? answerLabel : "Бұзушылық"} № ${point.number} — Қазақша`, authorityRequest?.authorityResponsesKk?.[point.id]?.finding ?? sourceViolationText(point, "kk")), language: "kk" },
          { ...area(`authorityResponseKk_${point.id}`, `Уәжді жауап № ${point.number} — Қазақша`, authorityRequest?.authorityResponsesKk?.[point.id]?.response), language: "kk" },
        );
      }
      note = c.subjectAppeal?.report.documentKind === "prescription" ? "Поле «Нарушение» заполняется из соответствующего пункта исходного предписания на русском и казахском языках." : c.issues.some(point => point.auditReportPoint) ? "По каждому выбранному пункту подставляются его наименование и содержание из исходного аудиторского отчёта. Текст доступен для уточнения при подготовке ответа." : "Нарушение содержит наименование вопроса программы аудита и ответ аудитора. Русская и казахская версии подставляются при их наличии в исходном отчёте.";
      break;
    case "position":
      title = "Ответ получен";
      fields[0] = input("date", "Дата получения ответа", date, "date");
      note =
        "Вложите все полученные от адресата документы и сохраните подтверждение поступления ответа.";
      break;
    case "record-external-response":
      title = "Вложить ответ другого органа";
      fields[0] = input("date", "Дата получения ответа", date, "date");
      fields.push(
        select(
          "externalRequestId",
          "Запрос другого органа",
          c.requests
            .filter(
              (request) =>
                request.template === "other" &&
                !request.saqRecipient &&
                Boolean(request.sent) &&
                !request.responded,
            )
            .map((request) => [request.id, `Запрос в ${request.recipient}`]),
        ),
        input("responseRegistrationNumber", "Номер письма ответа"),
      );
      note =
        "Вложите полученный ответ. Общий этап обращения не изменится, пока не поступят ответы по остальным запросам.";
      break;
    case "subject-response":
      title = "Подготовить ответ";
      note =
        "Вложите ответ на запрос. После согласования подпишите его для направления рабочему органу.";
      break;
    case "analysis": {
      title = "Сформировать справку";
      fields.push(languageModeField(c, values));
      const langs = selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0]));
      fields.push(...applicantTranslationFields(c, values, langs.filter(language => language !== "kk")), ...(langs.includes("kk") ? [{ ...input("applicantName_kk", applicantNameFieldLabel("kk"), values.applicantName_kk ?? kazakhApplicantName(c)), language: "kk" as const }] : []), ...pointTranslationFields(c, values, true));
      if (appealLanguage(c) === "kk" && !langs.includes("ru")) {
        const agendaFields: FormField[] = [];
        if (!c.orgTranslations?.ru?.trim()) agendaFields.push({ ...input("agendaApplicantRu", applicantNameFieldLabel("ru"), values.agendaApplicantRu || ""), required: false });
        if (c.appealType === "Заявление" && c.request && !c.statementTranslations?.ru?.trim()) agendaFields.push({ ...area("agendaStatementRu", statementFieldLabel("ru"), values.agendaStatementRu || ""), required: false });
        if (c.appealType === "Жалоба на действие/бездействие" && c.agendaDetails?.procurementNumber && c.agendaDetails.procurementSubject && !c.agendaDetails.procurementSubjectTranslations?.ru?.trim()) agendaFields.push({ ...area("agendaProcurementRu", procurementSubjectFieldLabel("ru"), values.agendaProcurementRu || ""), required: false });
        if (agendaFields.length) fields.push(heading("agendaRussianDetails", "Данные для повестки на русском языке"), ...agendaFields);
      }
      if (appealLanguage(c) === "ru" && !langs.includes("kk")) {
        const agendaFields: FormField[] = [];
        if (c.appealType === "Заявление" && c.request?.trim() && !c.statementTranslations?.kk?.trim()) agendaFields.push({ ...area("agendaStatementKk", statementFieldLabel("kk"), values.agendaStatementKk || ""), required: false });
        if (c.appealType === "Жалоба на действие/бездействие" && c.agendaDetails?.procurementSubject?.trim() && !c.agendaDetails.procurementSubjectTranslations?.kk?.trim()) agendaFields.push({ ...area("agendaProcurementKk", procurementSubjectFieldLabel("kk"), values.agendaProcurementKk || ""), required: false });
        if (agendaFields.length) fields.push(heading("agendaKazakhDetails", "Данные для повестки на казахском языке"), ...agendaFields);
      }
      if (c.appealType === "Заявление" && c.request) {
        for (const language of langs.filter(item => item !== appealLanguage(c))) {
          const key = `statementTranslation_${language}`;
          fields.push({ ...area(key, statementFieldLabel(language), values[key] ?? c.statementTranslations?.[language] ?? ""), language, required: false });
        }
      }
      if (c.appealType === "Жалоба на действие/бездействие" && c.agendaDetails?.procurementSubject?.trim()) {
        for (const language of langs) {
          const key = `procurementSubject_${language}`;
          const initial = c.agendaDetails.procurementSubjectTranslations?.[language] ?? (language === appealLanguage(c) ? c.agendaDetails.procurementSubject : "");
          fields.push({ ...area(key, procurementSubjectFieldLabel(language), values[key] ?? initial), language });
        }
      }
      for (const point of disputed(c)) for (const language of langs) {
        const key = language === "ru" ? `davgaArguments_${point.id}` : `davgaArgumentsKk_${point.id}`;
        fields.push({ ...area(key, `Доводы ДАВГА по пункту № ${point.number} — ${LANGUAGE_LABELS[language]}`, values[key] ?? (language === "ru" ? c.certificate?.davgaArgumentsByPoint?.[point.id] : c.certificate?.davgaArgumentsByPointKk?.[point.id]) ?? ""), language });
      }
      break;
    }
    case "edit-certificate":
      title = "Редактировать справку";
      fields.push(...disputed(c).flatMap(point => (c.certificate?.languages || [appealLanguage(c)]).map(language => ({ ...area(`${language === "kk" ? "certificateDavgaKk" : "certificateDavga"}_${point.id}`, `Доводы ДАВГА № ${point.number} — ${LANGUAGE_LABELS[language]}`, values[`${language === "kk" ? "certificateDavgaKk" : "certificateDavga"}_${point.id}`] ?? (language === "kk" ? c.certificate?.davgaArgumentsByPointKk?.[point.id] : c.certificate?.davgaArgumentsByPoint?.[point.id]) ?? ""), language }))));
      note =
        "Изменяются только доводы ДАВГА. После сохранения будет создана новая версия справки, предыдущие версии сохранятся без изменений.";
      break;
    case "control-analysis":
      title = "Изучение административного дела";
      for (const point of disputed(c)) {
        fields.push(
          heading(point.id, `Пункт ${point.number} — ${point.title}`),
          area(
            `analysis_${point.id}`,
            "Анализ довода, позиции и доказательств",
            point.analysis,
          ),
          area(
            `legal_${point.id}`,
            "Применимая норма и её связь с выводом",
            point.legal,
          ),
          select(
            `proposal_${point.id}`,
            "Проект результата",
            [["", "Выберите результат"], ...Object.entries(OUTCOMES)],
            point.proposal || "",
          ),
        );
        if ((values[`proposal_${point.id}`] || point.proposal) === "partial")
          fields.push({
            ...input(
              `amount_${point.id}`,
              "Оставшаяся сумма, тенге (0 — если денежной суммы нет)",
              String(point.remainingAmount ?? point.amount),
              "number",
            ),
            min: "0",
            max: String(point.amount),
          });
      }
      if (c.type === "control")
        fields.push(
          area("scope", "Результат изучения всего административного дела"),
          check("fullCase", "Административное дело изучено в полном объёме"),
          check("noWorsening", "Положение заявителя не ухудшается"),
        );
      note =
        c.type === "control"
          ? "Статья 98 АППК: исследуется всё дело, заслушиваются заявитель и орган; запрещено ухудшение положения заявителя."
          : "Пункт 15 Положения № 302: справка готовится в течение 5 рабочих дней после поступления возражения. Выводы фиксируются отдельно по пунктам.";
      break;
    case "members":
      title = "Позиции членов комиссии";
      fields.push(
        area(
          "position",
          "Полученные позиции; отсутствующие позиции и порядок их представления на заседании",
          c.memberPosition,
        ),
        check("shared", "Материалы направлены членам комиссии"),
      );
      note =
        "Пункт 16: позиции — в течение 3 рабочих дней с получения материалов. Если позиция не представлена своевременно, она может быть изложена на заседании.";
      break;
    case "hearing": {
      title = "Организация заслушивания";
      fields.push(
        select("mode", "Порядок", [
          ["hold", "Провести заслушивание"],
          ["favorable", "Исключение: полностью благоприятный результат"],
          ["request", "Исключение: ходатайство заявителя"],
        ]),
      );
      if ((values.mode || "hold") === "hold") {
        fields.push(
          input(
            "hearingDate",
            "Дата заслушивания",
            addWorkdays(values.date || date, 3),
            "date",
          ),
          area(
            "preliminary",
            "Предварительное решение, направляемое заявителю",
          ),
          check(
            "notified",
            "Извещение и предварительное решение направлены заявителю",
          ),
        );
        if (c.type === "control")
          fields.push(
            check("issuerNotified", "Орган, принявший акт, также извещён"),
          );
      } else
        fields.push(
          area("reason", "Основание исключения и реквизиты подтверждения"),
        );
      note =
        "Извещение — не менее чем за 3 рабочих дня. Заявителю доступно представление возражений в течение 2 рабочих дней с получения предварительного решения. Причина непроведения фиксируется отдельно.";
      break;
    }
    case "hearing-held":
      title = "Результат заслушивания";
      fields[0].value =
        c.hearing?.date && c.hearing.date > date ? c.hearing.date : date;
      fields.push(area("subject", "Позиция заявителя / сведения о неявке"));
      if (c.type === "control")
        fields.push(area("issuer", "Позиция органа, принявшего акт"));
      fields.push(
        area("note", "Результат рассмотрения замечаний"),
        check(
          "recorded",
          "Протокол и возможность ознакомления зарегистрированы",
        ),
      );
      note =
        "Если после заслушивания изменились выводы или проект результата, верните материалы на анализ до принятия решения.";
      break;
    case "vote":
      title = "Сформировать протокол заседания";
      fields.push(languageModeField(c, values));
      fields.push(...applicantTranslationFields(c, values, selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0]))));
      fields.push(
        input("protocolDate", "Дата заседания", values.protocolDate || c.attendanceMeetingDate || c.agendaMeetingDate || date, "date"),
        select("meetingFormat", "Формат проведения заседания", [
          ["онлайн, Qosyl", "онлайн, Qosyl"],
          ["офлайн", "офлайн"],
        ]),
        {
          ...input(
            "secretary",
            "Секретарь АК",
            c.assignee === "Не назначен" ? DEMO_USER.fullName : c.assignee,
          ),
          readOnly: true,
        },
        ...(c.appealType === "Заявление" && certificateStatementSource(c).request ? selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).filter(language => language !== appealLanguage(c) && !certificateStatementSource(c).translations?.[language]?.trim()).map(language => ({ ...area(`statementTranslation_${language}`, statementFieldLabel(language), values[`statementTranslation_${language}`] ?? protocolStatementTranslation(c, language)), language, required: false })) : []),
        ...(c.appealType === "Жалоба на действие/бездействие" && appealLanguage(c) === "ru" && c.agendaDetails?.procurementSubject?.trim() && !c.agendaDetails.procurementSubjectTranslations?.kk?.trim() && selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).includes("kk") ? [{ ...area("procurementSubject_kk", procurementSubjectFieldLabel("kk"), values.procurementSubject_kk ?? ""), language: "kk" as const, required: false }] : []),
        ...disputed(c).flatMap(point => selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).filter(language => !certificatePointTitle(c, point, language)).map(language => ({ ...area(`pointTitle_${language}_${point.id}`, `${pointDescriptionFieldLabel(language)} (пункт № ${point.number})`, values[`pointTitle_${language}_${point.id}`] ?? protocolPointTitle(c, point, language)), language }))),
        ...disputed(c).flatMap(point => selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).filter(language => language !== appealLanguage(c) && Boolean(point.argument.trim()) && !certificateApplicantArgumentTranslation(c, point, language)).map(language => ({ ...area(`protocolArgumentTranslation_${language}_${point.id}`, `${applicantArgumentFieldLabel(language)} (пункт № ${point.number})`, values[`protocolArgumentTranslation_${language}_${point.id}`] ?? protocolApplicantArgumentTranslation(c, point, language)), language }))),
        ...(selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).includes("ru") ? [{ ...area("recommendations", "Рекомендации — Русский", c.meeting?.recommendations || ""), required: false, language: "ru" as const }] : []),
        ...(selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])).includes("kk") ? [{ ...area("recommendationsKk", "Ұсынымдар — Қазақша", c.meeting?.recommendationsKk || ""), required: false, language: "kk" as const }] : []),
      );
      break;
    case "commission-vote":
      fields.push(select("commentLanguage", "Язык комментария", [["ru", "Русский"], ["kk", "Қазақша"]], values.commentLanguage || appealLanguage(c)));
      title = "Проголосовать";
      note = "Выберите результат голосования по каждому оспариваемому пункту.";
      break;
    case "fill-meeting-certificate":
      title = "Заполнить справку";
      note =
        "В форме показаны электронные голоса участников заседания. При необходимости исполнитель рабочего органа может внести результат и комментарий вручную.";
      break;
    case "return-protocol":
      title = "Вернуть протокол на доработку";
      fields.push(area("returnComment", "Замечание"));
      break;
    case "sign":
      title = "Подписание протокола";
      fields.push(
        ...c.members
          .filter((member) => member.present)
          .map((member) =>
            check(
              `signed_${member.id}`,
              `${member.name}: подпись зафиксирована`,
            ),
          ),
        area(
          "reason",
          "Итоговая мотивировка",
          disputed(c)
            .map(
              (point) =>
                `Пункт ${point.number}: ${point.analysis || ""} ${point.legal || ""}`,
            )
            .join("\n"),
        ),
      );
      note =
        "Проект протокола — следующий рабочий день после заседания; подписи — в течение рабочего дня после получения проекта.";
      break;
    case "forward":
      title = "Передача жалобы вышестоящему органу";
      fields.push(
        select("mode", "Действие органа, принявшего акт", [
          ["forward", "Передать жалобу и административное дело"],
          ["satisfy", "Полностью удовлетворить жалобу"],
        ]),
        area("reason", "Основание и мотивировка"),
        check("materials", "Комплект административного дела подготовлен"),
      );
      if ((values.mode || "forward") === "forward")
        fields.push(
          input("authority", "Компетентный вышестоящий орган", c.authority),
        );
      else
        fields.push(
          area("effect", "Резолютивная часть благоприятного акта"),
          check("full", "Требования заявителя удовлетворяются полностью"),
        );
      note =
        "Статья 91 АППК: передача в течение 3 рабочих дней с поступления, кроме полного удовлетворения жалобы органом, принявшим акт.";
      break;
    case "control-decision":
      title = "Решение по жалобе";
      fields.push(
        select("kind", "Вид решения по статье 100 АППК", controlDecisions),
        area("reason", "Мотивировочная часть"),
        area("effect", "Резолютивная часть и последствия по исходному акту"),
        input("number", "Номер решения", "РЖ-" + c.id),
        check("competence", "Компетенция для выбранного решения подтверждена"),
      );
      break;
    case "create-decision-project":
    case "deliver":
      if (requiresConclusion(c)) {
        title = "Вложить заключение";
        fields.push(
          input("conclusionRegistrationDate", "Дата регистрации", date, "date"),
          input("conclusionRegistrationNumber", "Номер регистрации", ""),
        );
        note =
          "Вложите заключение по обращению. После сохранения станет доступно закрытие рассмотрения.";
        break;
      }
      title =
        action === "create-decision-project"
          ? "Сформировать проект решения"
          : requiresMotivatedResponse(c)
            ? "Сформировать мотивированный ответ"
            : "Сформировать окончательный ответ";
      if ((action === "deliver" && isAuditReport(c)) || ((action === "create-decision-project" || requiresMotivatedResponse(c)) && !kazakhApplicantName(c))) {
        fields.push(input("applicantName_kk", applicantNameFieldLabel("kk"), values.applicantName_kk ?? kazakhApplicantName(c)));
      }
      if (action === "create-decision-project") {
        const defaultChannel = defaultDecisionProjectChannel(c);
        const subjectCabinetAvailable = hasSubjectSaqCabinet(c);
        fields.push(
          heading("projectRouting", "Направление после подписания"),
          {
            name: "subjectCabinetStatus",
            label: "Проверка кабинета заявителя",
            type: "text",
            value: subjectSaqCabinetLabel(c),
            required: false,
            readOnly: true,
          },
          select(
            "projectSubjectChannel",
            "Направить заявителю",
            subjectCabinetAvailable
              ? [
                  ["saq", "В кабинет SAQ"],
                  ["external", "Через другую систему"],
                ]
              : [["external", "Через другую систему"]],
            defaultChannel,
          ),
        );
        if (!subjectCabinetAvailable)
          note =
            "Кабинет заявителя в SAQ не найден. После подписания зафиксируйте внешнее направление: дату, способ, регистрационный номер и подтверждающий файл.";
      }
      if (action === "deliver" && requiresMotivatedResponse(c)) {
        const subjectCabinetAvailable = hasSubjectSaqCabinet(c);
        const selectedChannel = c.motivatedResponseRouting?.recipients.find(
          (recipient) => recipient.id === "applicant",
        )?.channel;
        fields.push(
          heading("motivatedResponseRouting", "Направление заявителю после подписания"),
          {
            name: "motivatedResponseApplicantCabinetStatus",
            label: "Проверка кабинета заявителя",
            type: "text",
            value: subjectSaqCabinetLabel(c),
            required: false,
            readOnly: true,
          },
          select(
            "motivatedResponseApplicantChannel",
            "Направить заявителю",
            subjectCabinetAvailable
              ? [
                  ["saq", "В кабинет SAQ"],
                  ["external", "Через другую систему"],
                ]
              : [["external", "Через другую систему"]],
            selectedChannel === "external" || !subjectCabinetAvailable
              ? "external"
              : "saq",
          ),
        );
        if (!subjectCabinetAvailable)
          note =
            "Кабинет заявителя в SAQ не найден. После подписи зафиксируйте внешнее направление: дату, способ или систему, исходящий номер (ID) и файл-подтверждение.";
      }
      if (action === "deliver" && !requiresMotivatedResponse(c))
        fields.push(
          select("channel", "Канал доставки", [
            ["eotinish", "E-Otinish"],
            ["cabinet", "Кабинет SAQ"],
            ["sed", "СЭД"],
            ["post", "Почта"],
          ]),
        );
      note =
        action === "create-decision-project"
          ? note || "Проект решения формируется по той же печатной форме, что и окончательный ответ. После сохранения он будет направлен на согласование и подписание."
          : c.type === "control"
            ? "Статья 100 АППК: письменный результат заявителю и копия органу. Вручение фиксируется отдельно после направления."
            : requiresConclusion(c)
              ? "Оформление — 2 рабочих дня с решения; публикация закупочного решения — 1 рабочий день после направления. Для уведомления формируется заключение по структуре приложения 7. Вручение фиксируется отдельно."
            : "Оформление — 2 рабочих дня с решения; публикация закупочного решения — 1 рабочий день после направления. После формирования мотивированный ответ направляется на согласование и подписание.";
      break;
    case "hearing-after-decision-project":
      title = "Заслушивание проведено";
      if (
        (c.appealType || "").trim().startsWith("Жалоба") ||
        (c.appealType || "").trim() === "Заявление"
      ) {
        fields.push(
          select(
            "hearingArgumentsPresence",
            "Наличие новых доводов заявителя",
            [
              ["", "Выберите вариант"],
              ["yes", "Новые доводы имеются"],
              ["no", "Новые доводы отсутствуют"],
            ],
            values.hearingArgumentsPresence || "",
          ),
          select(
            "hearingOutcome",
            "Дальнейшее действие",
            [
              ["", "Выберите действие"],
              ["additional-request", "Вернуть на этап «Запрос»"],
              ["without-request", "Вернуть на этап «Анализ»"],
              ["proceed", "Перейти на следующий этап"],
            ],
            values.hearingOutcome || "",
          ),
        );
        if (values.hearingArgumentsPresence === "yes") {
          fields.push(
            heading(
              "additionalArgumentsPoints",
              "Пункты, по которым представлены новые доводы",
            ),
          );
          disputed(c).forEach((point) => {
            const pointSelectionName = `additionalArgumentPoint_${point.id}`;
            fields.push({
              name: pointSelectionName,
              label: `Пункт № ${point.number} — ${point.title}`,
              type: "checkbox",
              value: values[pointSelectionName] || "",
              required: false,
            });
          });
          disputed(c)
            .filter(
              (point) =>
                values[`additionalArgumentPoint_${point.id}`] === "on",
            )
            .forEach((point) => {
              const field = area(
                `additionalArgument_${point.id}`,
                `Дополнительные доводы объекта гос. аудита (заявителя) по пункту ${point.number}`,
                values[`additionalArgument_${point.id}`] || "",
              );
              field.required = true;
              fields.push(field);
            });
        }
        if (
          values.hearingOutcome === "additional-request" ||
          values.hearingOutcome === "without-request"
        ) {
          fields.push(
            area(
              values.hearingOutcome === "additional-request"
                ? "additionalRequestReason"
                : "noRequestReason",
              values.hearingOutcome === "additional-request"
                ? "Причина возврата на этап «Запрос»"
                : "Причина возврата на этап «Анализ»",
              values[
                values.hearingOutcome === "additional-request"
                  ? "additionalRequestReason"
                  : "noRequestReason"
              ] || "",
            ),
          );
        }
        note =
          "Вложите протокол проведённого заслушивания. Сначала укажите наличие новых доводов, затем выберите дальнейшее действие. Если доводы имеются, отметьте только те оспариваемые пункты, к которым они относятся, и заполните открывшиеся поля.";
      } else {
        note =
          "Вложите протокол проведённого заслушивания. После сохранения обращение перейдёт к формированию мотивированного ответа.";
      }
      break;
    case "record-decision-project-delivery":
      title = "Зафиксировать направление проекта решения заявителю";
      fields.push(
        input("projectSentDate", "Дата отправки", date, "date"),
        select(
          "projectDeliveryPath",
          "Способ отправки",
          EXTERNAL_REQUEST_PATH_OPTIONS,
        ),
        {
          name: "projectRegistrationNumber",
          label: "Регистрационный номер",
          type: "text",
          required: false,
        },
      );
      note =
        "Укажите реквизиты внешнего направления заявителю. Срок для замечаний рассчитывается от даты направления.";
      break;
    case "submit-decision-project-comment":
      title = "Подготовить замечание к проекту решения";
      fields.push(area("projectComment", "Замечание к проекту решения"));
      note =
        "После подготовки подпишите замечание, чтобы направить его рабочему органу.";
      break;
    case "sign-decision-project-comment":
      title = "Подписать замечание к проекту решения";
      fields.push({ ...area("commentForSigning", "Замечание", c.decisionProjectRouting?.commentDraft?.text || ""), readOnly: true, required: false });
      if (c.decisionProjectRouting?.commentDraft?.attachments.length)
        fields.push({ ...area("commentAttachmentsForSigning", "Вложения", c.decisionProjectRouting.commentDraft.attachments.map((attachment) => attachment.name).join("\n")), readOnly: true, required: false });
      fields.push(check("signedComment", "Подписать замечание и направить рабочему органу"));
      break;
    case "record-external-decision-project-comment":
      title = "Зафиксировать замечание к проекту решения";
      fields.push(
        input(
          "projectCommentReceivedAt",
          "Дата поступления замечания",
          date,
          "date",
        ),
        select(
          "projectCommentChannel",
          "Канал поступления",
          EXTERNAL_REQUEST_PATH_OPTIONS,
        ),
        {
          name: "projectCommentRegistrationNumber",
          label: "Регистрационный номер",
          type: "text",
          required: false,
        },
        area("projectComment", "Замечание к проекту решения"),
      );
      note =
        "Вложение файла необязательно. После фиксации станет доступно назначение заслушивания.";
      break;
    case "proceed-to-final-response":
      title = "Перейти на этап «Мотивированный ответ»";
      fields.push(area("reason", "Причина перехода"));
      note =
        "Переход доступен в любой момент независимо от поступления замечания к проекту решения. Срок ожидания замечаний сохраняется — 2 рабочих дня.";
      break;
    case "close-review":
      title = "Завершить рассмотрение";
      note =
        "Заключение по обращению вложено. Подтвердите завершение рассмотрения.";
      break;
    case "approve-final-response":
      title = "Согласовать ответ";
      note = "Проверьте окончательный ответ и согласуйте его для подписания.";
      break;
    case "sign-final-response":
      title = requiresMotivatedResponse(c)
        ? "Подписать мотивированный ответ"
        : "Подписать ответ";
      note = requiresMotivatedResponse(c)
        ? "После подписи ответ автоматически поступит в доступные кабинеты SAQ заявителя и объекта аудита. При внешнем направлении рабочий орган фиксирует отправку только заявителю."
        : "Подпишите согласованный окончательный ответ.";
      break;
    case "record-final-response-delivery": {
      title = "Зафиксировать направление мотивированного ответа";
      const recipients = (c.motivatedResponseRouting?.recipients || [])
        .filter(
          (recipient) =>
            recipient.id === "applicant" &&
            recipient.channel === "external" &&
            recipient.status === "pending",
        )
        .map(
          (recipient) =>
            [
              recipient.id,
              `${recipient.recipient}${recipient.identifier ? ` (${recipient.identifier})` : ""}`,
            ] as const,
        );
      fields.push(
        select(
          "motivatedResponseRecipient",
          "Кому направлен мотивированный ответ",
          recipients,
        ),
        input(
          "motivatedResponseSentAt",
          "Дата отправки",
          date,
          "date",
        ),
        select(
          "motivatedResponseDeliveryPath",
          "Способ / система направления",
          EXTERNAL_REQUEST_PATH_OPTIONS,
        ),
        {
          name: "motivatedResponseRegistrationNumber",
          label: "Исходящий номер или ID отправки",
          type: "text",
          required: false,
        },
      );
      note =
        "Зафиксируйте направление заявителю через другую систему и приложите файл-подтверждение отправки.";
      break;
    }
    case "send-recommendations": {
      const recommendationText = [
        c.meeting?.recommendationsKk,
        c.meeting?.recommendations,
      ].find((recommendation) => {
        const text = recommendation?.trim();
        return text && text !== "—";
      });
      title = "Направить рекомендации";
      fields.push(
        select(
          "recommendationChannel",
          "Способ направления",
          [
            ["saq", "В кабинет SAQ"],
            ["external", "Через другую систему"],
          ],
          "saq",
        ),
        input(
          "recommendationDueDate",
          "Срок исполнения рекомендации",
          addWorkdays(date, 30),
          "date",
        ),
        area(
          "recommendationText",
          "Текст рекомендации",
          recommendationText ?? "",
        ),
      );
      note =
        "Текст перенесён из протокола и при необходимости может быть изменён. Для каждого адресата создаётся отдельная рекомендация.";
      break;
    }
    case "receipt":
      title = "Подтверждение вручения результата";
      fields.push(
        input(
          "receipt",
          "Реквизиты подтверждения получения",
          "ВРУЧЕНИЕ-" + c.id,
        ),
      );
      note =
        "Дата вручения отделена от даты отправки. Срок судебного обращения рассчитывается с учётом вида иска и правил статьи 136 АППК.";
      break;
    case "supplement":
      title = "Дополнение к возражению";
      fields.push(
        input("number", "Регистрационный номер дополнения"),
        area("text", "Содержание дополнения"),
        check("formal", "Дополнение объекта зарегистрировано"),
        check("notified", "Извещение о продлении зарегистрировано"),
      );
      note =
        "Статья 58-4 п. 4: +15 рабочих дней; извещение — в течение 3 рабочих дней. Обычное приложение файла не продлевает срок.";
      break;
    case "pause":
      title = "Внешний запрос и приостановление";
      fields.push(
        input("recipient", "Адресат"),
        area("text", "Запрашиваемые сведения и основание"),
        check(
          "notified",
          "Приостановление оформлено, извещение зарегистрировано",
        ),
      );
      note =
        "Статья 58-4 п. 4: срок рассмотрения приостанавливается до ответа. Извещение — до 3 рабочих дней. Это отдельное событие от приостановления исполнения документа.";
      break;
    case "resume":
      title = "Ответ на внешний запрос";
      fields.push(area("text", "Ответ и реквизиты входящего документа"));
      break;
    case "withdraw":
    case "refuse":
      title =
        action === "refuse"
          ? "Отказ в рассмотрении"
          : "Оставление без рассмотрения";
      fields.push(
        select(
          "kind",
          "Основание",
          action === "refuse"
            ? [
                ["late", "Нарушение срока подачи"],
                ["form", "Нарушение порядка подачи"],
              ]
            : [
                ["withdraw", "Ходатайство / отзыв заявителя"],
                ["duplicate", "Имеется решение по тому же обращению"],
                ...(c.type === "control"
                  ? ([["court", "Применимое основание статьи 95 АППК"]] as [
                      string,
                      string,
                    ][])
                  : []),
              ],
        ),
        area("reason", "Мотивировка и реквизиты подтверждения"),
        check("notice", "Письменное извещение заявителю зарегистрировано"),
      );
      note =
        action === "refuse"
          ? "Извещение о формальном отказе — не позднее 5 рабочих дней с поступления. Это не решение об отказе в удовлетворении доводов."
          : c.type === "control"
            ? "Статья 95 АППК: отдельные основания оставления без рассмотрения; извещение — в течение 3 рабочих дней."
            : "Пункты 28–29 Положения № 302: повторность и прекращение по ходатайству заявителя.";
      break;
    case "return-analysis":
    case "postpone":
      title = action === "postpone" ? "Перенос заседания" : "Возврат на анализ";
      fields.push(area("reason", "Причина, поручение и дальнейшие действия"));
      break;
    case "court":
      title = "Судебное обжалование";
      fields.push(
        input("number", "Номер судебного дела"),
        area("note", "Обжалуемый документ и подтверждение подачи"),
      );
      if (c.type === "control")
        fields.push(
          area(
            "effect",
            "Последствия для исполнения с учётом вида акта и определения суда",
          ),
        );
      note =
        c.type === "control"
          ? "Последствия для исполнения устанавливаются отдельно по применимым нормам и судебным актам."
          : "Статья 58-4 п. 7: исполнение решения комиссии приостанавливается до вынесения решения суда.";
      break;
    case "court-result":
      title = "Результат судебного обжалования";
      fields.push(
        area(
          "note",
          "Судебный акт, резолютивная часть и последствия для исполнения",
        ),
      );
      break;
    case "upload":
      title = "Добавление материала";
      break;
  }
  if (["request", "analysis", "vote", "create-decision-project"].includes(action) || (action === "deliver" && !requiresConclusion(c) && !isAuditReport(c))) {
    const langs = action === "analysis" || action === "vote" ? selectedLanguages(c, values.documentLanguageMode || (c.certificate?.languages?.length === 2 ? "both" : c.certificate?.languages?.[0])) : ["kk" as const];
    const fieldLanguages = action === "analysis" && !langs.includes("ru") ? [...langs, "ru" as const] : langs;
    for (const language of fieldLanguages) {
      const key = `documentApplicantName_${language}`;
      const original = (action === "vote" ? c.documentApplicantNames?.certificate?.[language]?.trim() : action === "request" || (action === "analysis" && language === "kk") ? c.documentApplicantNames?.request?.[language]?.trim() : undefined) || values[`applicantName_${language}`] || c.orgTranslations?.[language] || (language === appealLanguage(c) ? c.org : "");
      const forAgenda = action === "analysis" && language === "ru";
      const label = forAgenda ? "Наименование заявителя в родительном падеже — Русский" : `${action === "create-decision-project" || action === "deliver" ? "Наименование заявителя в адресате" : "Наименование заявителя в тексте документа"} — ${LANGUAGE_LABELS[language]}`;
      const field = { ...input(key, label, values[key] ?? original), language: action === "analysis" && language === "ru" && !langs.includes("ru") ? undefined : action === "analysis" || action === "vote" ? language : undefined, required: forAgenda || ((action === "vote" || action === "request") && language === "kk") };
      if (action === "analysis" && language === "ru" && langs.includes("ru")) {
        const applicantIndex = fields.findIndex(item => item.name === "applicantName_ru");
        const firstRussianIndex = fields.findIndex(item => item.language === "ru");
        fields.splice(applicantIndex >= 0 ? applicantIndex + 1 : firstRussianIndex >= 0 ? firstRussianIndex : fields.length, 0, field);
      } else if ((action === "vote" || action === "analysis") && language === "kk") {
        const applicantIndex = fields.findIndex(item => item.name === "applicantName_kk");
        const firstKazakhIndex = fields.findIndex(item => item.language === "kk");
        const index = applicantIndex >= 0 ? applicantIndex + 1 : firstKazakhIndex >= 0 ? firstKazakhIndex : fields.length;
        fields.splice(index, 0, field);
      } else fields.push(field);
    }
  }
  const prepared = preparedActionValues(c, action);
  fields = fields.map((field) =>
    !field.value && prepared[field.name]
      ? { ...field, value: prepared[field.name] }
      : field,
  );
  return {
    title,
    fields,
    note,
    submit:
      action === "sign-decision-project-comment"
        ? "Подписать и направить"
        : action === "submit-decision-project-comment"
          ? "Подготовить замечание"
        : action === "propose-certificate-change"
        ? "Направить директору"
        : action === "review-certificate-change"
          ? "Сохранить решение"
        : action === "edit-certificate"
        ? "Сохранить"
        : action === "approve-request"
          ? "Согласовать запрос"
          : action === "analysis"
            ? "Сформировать справку"
            : action === "create-decision-project"
              ? "Сформировать проект решения"
              : action === "deliver"
                ? requiresConclusion(c)
                  ? "Вложить заключение"
                : requiresMotivatedResponse(c)
                  ? "Сформировать мотивированный ответ"
                  : "Сформировать окончательный ответ"
                : action === "close-review"
                  ? "Завершить рассмотрение"
                  : action === "send-recommendations"
                    ? "Направить уведомление"
                    : "Зафиксировать действие",
  };
}
