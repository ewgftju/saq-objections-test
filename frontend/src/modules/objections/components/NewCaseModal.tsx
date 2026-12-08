import { useRef, useState } from "react";
import { Button, Modal, Notice } from "../../../components/ui";
import { makeCase } from "../../../data/objections";
import type {
  ApplicantIdentifierType,
  CaseType,
  DemoState,
  DocumentLanguage,
  SubjectAuditReport,
} from "../../../types";
import { auditAuthorityKazakhName } from "../../../utils/auditAuthority";
import { reportPointTitle, sourceViolationText, workAuditPointSource } from "../services/auditProgramResults";
import { applicantArgumentFieldLabel, applicantNameFieldLabel, auditObjectNameFieldLabel, locationFieldLabel, pointDescriptionFieldLabel, procurementSubjectFieldLabel, statementFieldLabel } from "../services/documentLanguage";
import { dateObject } from "../services/deadlines";
import { required } from "../services/workflow";
import { nextCaseNumber } from "../services/caseNumbering";
import { Field } from "./ActionModal";
import WorkAuditReportLookup from "./WorkAuditReportLookup";

interface WorkAuditRow {
  sourceId: string;
  titles: Partial<Record<DocumentLanguage, string>>;
  arguments: Partial<Record<DocumentLanguage, string>>;
}

const AUDIT_ORGAN_OPTIONS = [
  "КВГА",
  "ДВГА по Акмолинской области",
  "ДВГА по Актюбинской области",
  "ДВГА по Алматинской области",
  "ДВГА по области Жетісу",
  "ДВГА по Атырауской области",
  "ДВГА по Восточно-Казахстанской области",
  "ДВГА по Жамбылской области",
  "ДВГА по Западно-Казахстанской области",
  "ДВГА по Карагандинской области",
  "ДВГА по Костанайской области",
  "ДВГА по Кызылординской области",
  "ДВГА по Мангыстауской области",
  "ДВГА по Павлодарской области",
  "ДВГА по Северо-Казахстанской области",
  "ДВГА по Туркестанской области",
  "ДВГА по г.Шымкент",
  "ДВГА по г. Алматы",
  "ДВГА по г. Астана",
  "ДВГА по области Ұлытау",
  "ДВГА по области Абай",
] as const;

const CHANNEL_OPTIONS = [
  "E-Otinish",
  "Веб-портал государственных закупок",
  "ОДО",
  "SAQ",
  "другое",
] as const;

function fileDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} МБ`;
}

const APPEAL_TYPES = [
  {
    value: "audit-objection",
    label: "Возражение на аудиторский отчет",
    caseType: "audit",
  },
  {
    value: "notice-objection",
    label: "Возражение на уведомление",
    caseType: "notice",
  },
  {
    value: "notice-complaint",
    label: "Жалоба на уведомление",
    caseType: "notice",
  },
  {
    value: "kvga-dvga-decision-complaint",
    label: "Жалоба на решение КВГА/ДВГА",
    caseType: "control",
  },
  {
    value: "action-inaction-complaint",
    label: "Жалоба на действие/бездействие",
    caseType: "control",
  },
  { value: "statement", label: "Заявление", caseType: "control" },
] as const satisfies ReadonlyArray<{
  value: string;
  label: string;
  caseType: CaseType;
}>;

export default function NewCaseModal({
  state,
  onSave,
  onClose,
}: {
  state: DemoState;
  onSave: (state: DemoState, caseId: string) => void;
  onClose: () => void;
}) {
  const [appealType, setAppealType] = useState<string>(APPEAL_TYPES[0].value);
  const [applicantIdentifierType, setApplicantIdentifierType] =
    useState<ApplicantIdentifierType>("БИН");
  const [pointIds, setPointIds] = useState(["point1"]);
  const nextPointId = useRef(2);
  const [actionAppealIds, setActionAppealIds] = useState(["actionAppeal1"]);
  const nextActionAppealId = useRef(2);
  const [collapsedPoints, setCollapsedPoints] = useState<Set<string>>(
    () => new Set(),
  );
  const [pointEvidenceFilesByPoint, setPointEvidenceFiles] = useState<
    Record<string, File[]>
  >({});
  const [requirementFiles, setRequirementFiles] = useState<File[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const [isApplicantRepresentative, setIsApplicantRepresentative] =
    useState(false);
  const [isApplicantAuditObject, setIsApplicantAuditObject] = useState(false);
  const [applicantNames, setApplicantNames] = useState<Partial<Record<DocumentLanguage, string>>>({});
  const [appealLanguage, setAppealLanguage] = useState<DocumentLanguage | "">("");
  const language = appealLanguage || "ru";
  const [auditReport, setAuditReport] = useState<SubjectAuditReport>();
  const [auditRows, setAuditRows] = useState<Record<string, WorkAuditRow>>({});
  const [manualAddresses, setManualAddresses] = useState<Partial<Record<DocumentLanguage, string>>>({});
  const [statementTexts, setStatementTexts] = useState<Partial<Record<DocumentLanguage, string>>>({});
  const [procurementSubjects, setProcurementSubjects] = useState<Partial<Record<DocumentLanguage, string>>>({});
  const [requestSummary, setRequestSummary] = useState("");
  const [applicantIdentifier, setApplicantIdentifier] = useState("");
  const [auditObjectNames, setAuditObjectNames] = useState<Partial<Record<DocumentLanguage, string>>>({});
  const applicantName = applicantNames[language] || "";
  const manualAddress = manualAddresses[language] || "";
  const auditObjectName = auditObjectNames[language] || "";
  const [auditObjectIdentifier, setAuditObjectIdentifier] = useState("");
  const [powerOfAttorneyFile, setPowerOfAttorneyFile] = useState<File | null>(
    null,
  );
  const evidenceInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const requirementsInput = useRef<HTMLInputElement | null>(null);
  const powerOfAttorneyInput = useRef<HTMLInputElement | null>(null);
  const [hasProcurement, setHasProcurement] = useState(true);
  const [decisionKind, setDecisionKind] = useState<
    | "prescription-audit"
    | "prescription-preventive"
    | "preventive-control-act"
    | "quality-control"
    | "administrative-act"
  >("prescription-audit");
  const [error, setError] = useState("");
  const selectedAppealType =
    APPEAL_TYPES.find((item) => item.value === appealType) ?? APPEAL_TYPES[0];
  const type = selectedAppealType.caseType;
  const isNoticeComplaint = appealType === "notice-complaint";
  const isNotice = appealType === "notice-objection" || isNoticeComplaint;
  const isAudit = appealType === "audit-objection";
  const reportObjectName = isAudit && auditReport
    ? auditReport.orgTranslations?.[language] || (language === "ru" ? auditReport.org : "")
    : "";
  const applicantNameValue = isApplicantAuditObject && reportObjectName ? reportObjectName : applicantName;
  const reportObjectIdentifier = isAudit ? auditReport?.bin || "" : "";
  const applicantIdentifierValue = isApplicantAuditObject && reportObjectIdentifier
    ? reportObjectIdentifier : applicantIdentifier;
  const applicantIdentifierTypeValue = isApplicantAuditObject && isAudit && auditReport
    ? auditReport.identifierType : applicantIdentifierType;
  const reportAddress = isAudit && isApplicantAuditObject && auditReport
    ? auditReport.addressTranslations?.[language] || (language === "ru" ? auditReport.address : "")
    : "";
  const isActionComplaint = appealType === "action-inaction-complaint";
  const isDecisionComplaint = appealType === "kvga-dvga-decision-complaint";
  const hasSeparateAuditObject =
    isNoticeComplaint ||
    isAudit ||
    isActionComplaint ||
    isDecisionComplaint ||
    appealType === "statement";
  const supportsRepresentativeConfirmation =
    isNotice ||
    isAudit ||
    isDecisionComplaint ||
    isActionComplaint ||
    appealType === "statement";
  const needsAgendaTemplateFields =
    isNotice || isAudit || isActionComplaint || isDecisionComplaint;
  const sourceDocumentLabel = isNotice
    ? "Уведомление об устранении нарушений"
    : isAudit
      ? "Аудиторский отчет"
      : isActionComplaint
        ? hasProcurement
          ? "Обращение, по которому обжалуется действие/бездействие"
          : "Аудиторский отчет"
        : isDecisionComplaint
          ? decisionKind === "quality-control"
            ? "Результат контроля качества"
            : decisionKind === "preventive-control-act"
              ? "Акт о результате профилактического контроля"
              : decisionKind === "administrative-act"
                ? "Административный акт"
                : "Предписание"
          : "Оспариваемый документ";
  const sourceDocumentNumberLabel = isActionComplaint
    ? "Номер первичного обращения в ДВГА/КВГА"
    : `Номер: ${sourceDocumentLabel}`;
  const sourceDocumentDateLabel = isActionComplaint
    ? "Дата первичного обращения в ДВГА/КВГА"
    : `Дата: ${sourceDocumentLabel}`;
  const applicantNameLabel = applicantNameFieldLabel(appealLanguage || "ru");
  const auditObjectNameLabel = auditObjectNameFieldLabel(language);
  const addressLabel = locationFieldLabel(language);
  const applicantIdentifierLabel = `${applicantIdentifierTypeValue} заявителя`;
  const updateRequirementFiles = (files: File[]) => {
    if (!files.length) return;
    setRequirementFiles((current) => {
      const next = [...current, ...files];
      const input = requirementsInput.current;
      if (input) {
        const dataTransfer = new DataTransfer();
        next.forEach((file) => dataTransfer.items.add(file));
        input.files = dataTransfer.files;
      }
      return next;
    });
  };
  const updatePointEvidenceFiles = (pointId: string, files: File[], append = true) => {
    if (append && !files.length) return;
    setPointEvidenceFiles((current) => {
      const nextFiles = append ? [...(current[pointId] || []), ...files] : files;
      const input = evidenceInputs.current[pointId];
      if (input) {
        const dataTransfer = new DataTransfer();
        nextFiles.forEach((file) => dataTransfer.items.add(file));
        input.files = dataTransfer.files;
      }
      return { ...current, [pointId]: nextFiles };
    });
  };
  const removePoint = (pointId: string) => {
    setAuditRows(current => {
      const { [pointId]: removed, ...rest } = current;
      return rest;
    });
    setPointIds((current) => current.filter((id) => id !== pointId));
    setCollapsedPoints((current) => {
      const next = new Set(current);
      next.delete(pointId);
      return next;
    });
    setPointEvidenceFiles((current) => {
      const { [pointId]: _, ...rest } = current;
      return rest;
    });
    delete evidenceInputs.current[pointId];
  };
  const clearAuditReport = () => {
    const manualPointFields = formRef.current?.querySelectorAll<HTMLTextAreaElement>('textarea[name^="pointTitle_"], textarea[name^="argument_"]');
    const hasManualText = !isAudit && Array.from(manualPointFields ?? []).some(field => field.value.trim());
    const hasInput = hasManualText || Object.values(auditRows).some(row =>
      Object.keys(row.titles).length || Object.values(row.arguments).some(Boolean)
    ) || Object.values(pointEvidenceFilesByPoint).some(files => files.length);
    if (hasInput && !window.confirm("Очистить пункты, их описания, доводы и доказательства? Остальные поля обращения сохранятся.")) return false;
    setAuditReport(undefined);
    setAuditRows({});
    setPointIds([`point${nextPointId.current++}`]);
    setCollapsedPoints(new Set());
    setPointEvidenceFiles({});
    setError("");
    return true;
  };
  const chooseAuditPoint = (rowId: string, sourceId: string) => {
    const previous = auditRows[rowId];
    if (previous?.sourceId === sourceId) return;
    if (previous && (Object.keys(previous.titles).length || Object.values(previous.arguments).some(Boolean) || pointEvidenceFilesByPoint[rowId]?.length)) {
      if (!window.confirm("При смене пункта его описание, довод и доказательства будут очищены. Сменить пункт?")) return;
    }
    setAuditRows(current => ({ ...current, [rowId]: { sourceId, titles: {}, arguments: {} } }));
    setPointEvidenceFiles(current => ({ ...current, [rowId]: [] }));
  };
  const editAuditText = (rowId: string, field: "titles" | "arguments", value: string) => {
    setAuditRows(current => {
      const row = current[rowId] || { sourceId: "", titles: {}, arguments: {} };
      return { ...current, [rowId]: { ...row, [field]: { ...row[field], [language]: value } } };
    });
  };
  return (
    <Modal title="Новое тестовое обращение" onClose={onClose}>
      <form
        ref={formRef}
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            const data = new FormData(event.currentTarget);
            if (isAudit && !auditReport) throw new Error("Найдите аудиторский отчёт по номеру.");
            if (isAudit && !auditReport?.points.length) throw new Error("В выбранном отчёте отсутствуют пункты для выбора.");
            const pointEvidenceFiles = pointIds.map((pointId, index) => {
              const files = pointEvidenceFilesByPoint[pointId] || [];
              if (!files.length) {
                const number = auditReport?.points.find(p => p.id === auditRows[pointId]?.sourceId)?.number;
                throw new Error(`Вложите доказательства по пункту ${number ?? index + 1}`);
              }
              return files;
            });
            if (isApplicantRepresentative && !powerOfAttorneyFile)
              throw new Error("Вложите доверенность представителя");
            const get = (name: string, label: string) =>
              required(data, name, label);
            const optional = (name: string) =>
              String(data.get(name) ?? "").trim();
            const bin = get("bin", applicantIdentifierLabel);
            if (!/^\d{12}$/.test(bin))
              throw new Error(
                `${applicantIdentifierLabel} должен содержать 12 цифр`,
              );
            const appealDate = get(
              "appealDate",
              "Дата возражения, жалобы, заявления",
            );
            const received = get("received", "Дата получения документа");
            const filed = state.date;
            const actionAppealAuthorities = isActionComplaint
              ? actionAppealIds.map((appealId, index) => ({
                  issuer: get(
                    `actionIssuer_${appealId}`,
                    `Орган аудита (КВГА/ДВГА) ${index + 1}`,
                  ),
                  documentNumber: get(
                    `actionDocumentNumber_${appealId}`,
                    `Номер первичного обращения в ДВГА/КВГА ${index + 1}`,
                  ),
                  documentDate: get(
                    `actionDocumentDate_${appealId}`,
                    `Дата первичного обращения в ДВГА/КВГА ${index + 1}`,
                  ),
                }))
              : [];
            const primaryActionAppeal = actionAppealAuthorities[0];
            const documentDate = isActionComplaint
              ? (primaryActionAppeal?.documentDate ?? appealDate)
              : needsAgendaTemplateFields
                ? get("documentDate", sourceDocumentDateLabel)
                : appealDate;
            [
              appealDate,
              received,
              filed,
              documentDate,
              ...actionAppealAuthorities.map((item) => item.documentDate),
            ].forEach(dateObject);
            const amount = isNotice ? Number(get("amount", "Сумма, тенге")) : 0;
            if (!Number.isFinite(amount) || amount < 0)
              throw new Error("Сумма должна быть неотрицательным числом");
            const customerBin = isNotice
              ? get("customerBin", "БИН заказчика")
              : "";
            if (isNotice && !/^\d{12}$/.test(customerBin))
              throw new Error("БИН заказчика должен содержать 12 цифр");
            const auditObjectBin = hasSeparateAuditObject
              ? get("auditObjectBin", "БИН/ИИН объекта аудита")
              : "";
            if (hasSeparateAuditObject && !/^\d{12}$/.test(auditObjectBin))
              throw new Error(
                "БИН/ИИН объекта аудита должен содержать 12 цифр",
              );
            if (isAudit && auditReport && auditObjectBin !== auditReport.bin)
              throw new Error(
                "БИН/ИИН объекта аудита должен совпадать с объектом выбранного отчёта: " + auditReport.bin,
              );
            const id = nextCaseNumber(
              state.cases,
              selectedAppealType.label,
              filed,
            );
            const c = makeCase({
              id,
              type,
              appealType: selectedAppealType.label,
              appealLanguage: get("appealLanguage", "Язык обращения") as "ru" | "kk",
              appealNumber: get(
                "appealNumber",
                "Номер возражения, жалобы, заявления",
              ),
              appealDate,
              org: get("org", applicantNameLabel),
              orgTranslations: {
                ...applicantNames,
                ...(isAudit && isApplicantAuditObject ? auditReport?.orgTranslations : {}),
                [language]: get("org", applicantNameLabel),
              },
              bin,
              applicantIdentifierType: applicantIdentifierTypeValue,
              address: get("address", addressLabel),
              addressTranslations: {
                ...manualAddresses,
                ...(isAudit && isApplicantAuditObject ? auditReport?.addressTranslations : {}),
                [language]: get("address", addressLabel),
              },
              applicant: String(data.get("applicant") || "").trim(),
              registered: state.date,
              filed,
              channel: get("channel", "Портал / цифровая система"),
              issuer: auditReport?.issuer ?? (isActionComplaint
                ? (primaryActionAppeal?.issuer ?? "")
                : get("issuer", "Орган")),
              authority:
                type === "control"
                  ? "Вышестоящий орган — определить компетенцию"
                  : "Апелляционная комиссия при Министерстве финансов РК",
              document: {
                ...(isAudit && auditReport && { sourceReportId: auditReport.sourceCaseId, signedReportPresentedAt: auditReport.signedReportPresentedAt }),
                number: isActionComplaint
                  ? (primaryActionAppeal?.documentNumber ?? "")
                  : needsAgendaTemplateFields
                    ? get("documentNumber", sourceDocumentNumberLabel)
                    : "",
                date: documentDate,
                received,
                name: needsAgendaTemplateFields
                  ? sourceDocumentLabel
                  : "Акт о результатах профилактического контроля",
                appealExplained: data.get("appealExplained") !== "no",
              },
              agendaDetails: {
                ...(isNotice
                  ? {
                      procurementMethod: get(
                        "procurementMethod",
                        "Способ закупки",
                      ),
                      customerName: get(
                        "customerName",
                        "Наименование заказчика",
                      ),
                      customerBin,
                    }
                  : {}),
                ...(hasSeparateAuditObject
                  ? {
                      auditObjectName: get(
                        "auditObjectName",
                        auditObjectNameLabel,
                      ),
                      auditObjectNameTranslations: {
                        ...(isApplicantAuditObject ? applicantNames : auditObjectNames),
                        ...(isAudit ? auditReport?.orgTranslations : {}),
                        [language]: get("auditObjectName", auditObjectNameLabel),
                      },
                      auditObjectBin,
                      applicantIsAuditObject: isApplicantAuditObject,
                      ...(supportsRepresentativeConfirmation
                        ? {
                            applicantIsAuditObjectRepresentative:
                              isApplicantRepresentative,
                          }
                        : {}),
                    }
                  : {}),
                ...(isActionComplaint ? { actionAppealAuthorities, ...(!hasProcurement && { actionComplaintSubtype: "non-procurement" as const }) } : {}),
                ...(isActionComplaint && hasProcurement
                  ? {
                      procurementNumber: get(
                        "procurementNumber",
                        "Номер закупки",
                      ),
                      lotNumber: optional("lotNumber"),
                      procurementSubject: get(
                        "procurementSubject",
                        procurementSubjectFieldLabel(appealLanguage || "ru"),
                      ),
                      procurementSubjectTranslations: {
                        ...procurementSubjects,
                        [language]: get("procurementSubject", procurementSubjectFieldLabel(language)),
                      },
                    }
                  : {}),
                ...(isDecisionComplaint
                  ? {
                      decisionKind,
                      ...((decisionKind === "prescription-audit" ||
                        decisionKind === "prescription-preventive") && {
                        relatedDocumentNumber: optional(
                          "relatedDocumentNumber",
                        ),
                        relatedDocumentDate: optional("relatedDocumentDate"),
                      }),
                    }
                  : {}),
              },
              request: get("request", appealType === "statement" ? statementFieldLabel(appealLanguage || "ru") : "Краткое описание"),
              ...(appealType === "statement" && {
                statementTranslations: { ...statementTexts, [language]: get("request", statementFieldLabel(language)) },
              }),
              amount,
              issues: pointIds.map((pointId, index) => {
                const defaultPointNumber = index + 1;
                const selectedId = get(`pointNumber_${pointId}`, `Номер пункта ${defaultPointNumber}`);
                const source = isAudit ? auditReport?.points.find(p => p.id === selectedId) : undefined;
                if (isAudit && !source) throw new Error("Выберите пункт найденного аудиторского отчёта.");
                const pointNumber = source?.number ?? selectedId;
                const id = source?.id ?? pointId;
                const snapshot = source && workAuditPointSource(source);
                const otherLanguage = language === "ru" ? "kk" : "ru";
                const otherTitle = auditRows[pointId]?.titles[otherLanguage] ?? (source ? reportPointTitle(source, otherLanguage) : undefined);
                const otherArgument = auditRows[pointId]?.arguments[otherLanguage];
                return {
                  id,
                  number: pointNumber,
                  title: get(
                    `pointTitle_${pointId}`,
                    `${pointDescriptionFieldLabel(appealLanguage || "ru")} (пункт № ${pointNumber})`,
                  ),
                  finding: source?.finding ?? "",
                  ...(snapshot && {
                    ...snapshot,
                    authorityFinding: sourceViolationText(snapshot, language),
                  }),
                  evidenceAttachmentIds: pointEvidenceFiles[index].map((_, i) => `${id}-file-${i + 1}`),
                  ...((otherTitle !== undefined || otherArgument !== undefined) && {
                    translations: { [otherLanguage]: { title: otherTitle, argument: otherArgument } },
                  }),
                  argument: get(
                    `argument_${pointId}`,
                    `${applicantArgumentFieldLabel(appealLanguage || "ru")} (пункт № ${pointNumber})`,
                  ),
                  evidence: pointEvidenceFiles[index]
                    .map((file) => file.name)
                    .join(", "),
                  disputed: true,
                  amount: 0,
                };
              }),
            });
            c.documents = await Promise.all(
              [
                ...requirementFiles.map((file) => ({
                  file,
                  text: "Требования заявителя",
                  author: "Заявитель",
                })),
                ...pointEvidenceFiles.flatMap((files, index) =>
                  files.map((file, fileIndex) => ({
                    file,
                    text: isAudit ? `Доказательства по пункту № ${c.issues[index].number}` : `Доказательства по оспариваемому пункту ${index + 1}`,
                    author: "Заявитель",
                    evidencePointId: c.issues[index].id,
                    evidenceAttachmentId: c.issues[index].evidenceAttachmentIds![fileIndex],
                  })),
                ),
                ...(isApplicantRepresentative && powerOfAttorneyFile
                  ? [
                      {
                        file: powerOfAttorneyFile,
                        text: "Доверенность представителя",
                        author: "Заявитель",
                      },
                    ]
                  : []),
              ].map(async ({ file, ...metadata }) => ({
                name: file.name,
                filename: file.name,
                kind: "attachment",
                ...metadata,
                date: state.date,
                dataUrl: await fileDataUrl(file),
              })),
            );
            if (requirementFiles.length) {
              c.history.push({
                date: state.date,
                actor: "Заявитель",
                title: "Добавлены требования заявителя",
                text: requirementFiles.map((file) => file.name).join(", "),
              });
            }
            if (isApplicantRepresentative && powerOfAttorneyFile) {
              c.history.push({
                date: state.date,
                actor: "Заявитель",
                title: "Добавлена доверенность представителя",
                text: powerOfAttorneyFile.name,
              });
            }
            const next = { ...state, cases: [...state.cases, c] };
            if (c.status === "received") {
              next.notifications = [
                ...state.notifications,
                {
                  id: `notification-${c.id}-${state.notifications.length + 1}`,
                  caseId: c.id,
                  recipient: "Директор ДАВГА",
                  recipientRole: "director",
                  date: state.date,
                  read: false,
                  text: `Поступило обращение №${c.appealNumber || c.id} от ${appealDate}. Выберите исполнителя рабочего органа.`,
                },
              ];
            }
            onSave(next, id);
            onClose();
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Не удалось создать обращение",
            );
          }
        }}
      >
        <Notice>
          Укажите реквизиты обращения и оспариваемого документа. Дата
          регистрации определяется датой учёта.
        </Notice>
        <label className="field">
          <span>Вид обращения</span>
          <select
            value={appealType}
            onChange={event => {
              const next = event.target.value;
              if (isAudit && auditReport && !clearAuditReport()) return;
              if (next === "audit-objection" && !clearAuditReport()) return;
              setAppealType(next);
            }}
          >
            {APPEAL_TYPES.map(({ value, label }) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field"><span>Язык обращения <span className="required">*</span></span><select name="appealLanguage" required value={appealLanguage} onChange={event => setAppealLanguage(event.target.value as DocumentLanguage)}><option value="" disabled>Выберите язык</option><option value="ru">Русский</option><option value="kk">Қазақша</option></select></label>
        <div className="form-grid">
          <label className="field">
            <span>{applicantNameLabel}<span className="required"> *</span></span>
            <input name="org" type="text" required readOnly={isApplicantAuditObject && !!reportObjectName}
              value={applicantNameValue} onChange={(event) => setApplicantNames(current => ({ ...current, [language]: event.target.value }))} />
          </label>
          <label className="field">
            <span>
              Тип идентификатора заявителя
              <span className="required"> *</span>
            </span>
            <select
              name="applicantIdentifierType"
              value={applicantIdentifierTypeValue}
              disabled={isApplicantAuditObject && !!reportObjectIdentifier}
              onChange={(event) =>
                setApplicantIdentifierType(
                  event.target.value as ApplicantIdentifierType,
                )
              }
            >
              <option value="БИН">БИН</option>
              <option value="ИИН">ИИН</option>
            </select>
          </label>
          <label className="field">
            <span>{applicantIdentifierLabel}<span className="required"> *</span></span>
            <input name="bin" type="text" required readOnly={isApplicantAuditObject && !!reportObjectIdentifier}
              value={applicantIdentifierValue} onChange={(event) => setApplicantIdentifier(event.target.value)} />
          </label>
        </div>
        {supportsRepresentativeConfirmation && (
          <section className="representative-confirmation">
            <div className="applicant-status-options">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isApplicantRepresentative}
                onChange={(event) => {
                  setIsApplicantRepresentative(event.target.checked);
                  if (event.target.checked && isApplicantAuditObject) {
                    setAuditObjectNames({ ...applicantNames, ...(isAudit ? auditReport?.orgTranslations : {}), [language]: applicantNameValue });
                    setAuditObjectIdentifier(applicantIdentifier);
                    setIsApplicantAuditObject(false);
                  }
                  if (!event.target.checked) {
                    setPowerOfAttorneyFile(null);
                    if (powerOfAttorneyInput.current)
                      powerOfAttorneyInput.current.value = "";
                  }
                }}
              />
              Заявитель является представителем объекта аудита
            </label>
            {hasSeparateAuditObject && (
              <label className="checkbox-row">
                <input type="checkbox" checked={isApplicantAuditObject} onChange={(event) => {
                  const checked = event.target.checked;
                  if (!checked) {
                    setAuditObjectNames({ ...applicantNames, ...(isAudit ? auditReport?.orgTranslations : {}), [language]: applicantNameValue });
                    setAuditObjectIdentifier(applicantIdentifier);
                  } else {
                    setIsApplicantRepresentative(false);
                    setPowerOfAttorneyFile(null);
                    if (powerOfAttorneyInput.current) powerOfAttorneyInput.current.value = "";
                  }
                  setIsApplicantAuditObject(checked);
                }} />
                Заявитель является объектом аудита
              </label>
            )}
            </div>
            {isApplicantRepresentative && (
              <div className="point-evidence-field representative-power-of-attorney">
                <span>Вложить доверенность</span>
                <label
                  className="point-evidence-dropzone"
                  htmlFor="powerOfAttorneyFile"
                >
                  <span className="point-evidence-icon" aria-hidden="true">
                    📎
                  </span>
                  <span className="point-evidence-copy">
                    Выберите доверенность на компьютере
                  </span>
                  <span className="point-evidence-button">Выбрать файл</span>
                </label>
                <input
                  ref={powerOfAttorneyInput}
                  id="powerOfAttorneyFile"
                  className="point-evidence-input"
                  type="file"
                  name="powerOfAttorneyFile"
                  required
                  aria-label="Вложить доверенность"
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) =>
                    setPowerOfAttorneyFile(event.target.files?.[0] ?? null)
                  }
                />
                {powerOfAttorneyFile && (
                  <span className="point-evidence-files">
                    <span className="point-evidence-file">
                      <span className="point-evidence-file-info">
                        <strong>{powerOfAttorneyFile.name}</strong>
                        <small>
                          {formatFileSize(powerOfAttorneyFile.size)}
                        </small>
                      </span>
                      <Button
                        className="point-evidence-remove"
                        type="button"
                        aria-label="Удалить доверенность"
                        onClick={() => {
                          setPowerOfAttorneyFile(null);
                          if (powerOfAttorneyInput.current)
                            powerOfAttorneyInput.current.value = "";
                        }}
                      >
                        ×
                      </Button>
                    </span>
                  </span>
                )}
              </div>
            )}
          </section>
        )}
        <div className="form-grid">
          {hasSeparateAuditObject && (
            <>
              <label className="field">
                <span>{auditObjectNameLabel}<span className="required"> *</span></span>
                <input name="auditObjectName" type="text" required readOnly={isApplicantAuditObject || !!reportObjectName}
                  value={reportObjectName || (isApplicantAuditObject ? applicantName : auditObjectName)}
                  onChange={(event) => setAuditObjectNames(current => ({ ...current, [language]: event.target.value }))} />
              </label>
              <label className="field">
                <span>БИН/ИИН<span className="required"> *</span></span>
                <input name="auditObjectBin" type="text" required readOnly={isApplicantAuditObject || !!reportObjectIdentifier}
                  value={reportObjectIdentifier || (isApplicantAuditObject ? applicantIdentifier : auditObjectIdentifier)}
                  onChange={(event) => setAuditObjectIdentifier(event.target.value)} />
              </label>
            </>
          )}
          {[
            {
              name: "appealNumber",
              label: "Номер возражения, жалобы, заявления",
              type: "text" as const,
            },
            {
              name: "appealDate",
              label: "Дата возражения, жалобы, заявления",
              type: "date" as const,
              value: state.date,
            },
            {
              name: "address",
              label: addressLabel,
              type: "text" as const,
            },
            {
              name: "applicant",
              label: "Представитель",
              type: "text" as const,
            },
          ].map((field) => field.name === "address" ? (
            <label className="field" key={field.name}>
              <span>{addressLabel} <span className="required">*</span></span>
              <input name="address" required readOnly={!!reportAddress} value={reportAddress || manualAddress}
                onChange={event => setManualAddresses(current => ({ ...current, [language]: event.target.value }))} />
            </label>
          ) : (
            <Field
              field={{ ...field, required: field.name !== "applicant" }}
              key={field.name}
            />
          ))}
          {isAudit ? (
            <label className="field">
              <span>Орган аудита (КВГА/ДВГА) <span className="required">*</span></span>
              <textarea name="issuer" rows={language === "kk" && auditReport ? 2 : 1} readOnly
                value={auditReport ? (language === "kk" ? auditAuthorityKazakhName(auditReport.issuer) : auditReport.issuer) : ""} />
            </label>
          ) : !isActionComplaint && (
            <Field
              field={{
                name: "issuer",
                label: "Орган аудита (КВГА/ДВГА)",
                type: "select",
                value: "ДВГА по Атырауской области",
                options: AUDIT_ORGAN_OPTIONS.map((option) => [option, option]),
                required: true,
              }}
            />
          )}
          {[{ name: "received", label: "Дата получения документа" }].map(
            (field) => (
              <Field
                key={field.name}
                field={{
                  ...field,
                  type: "date",
                  value: state.date,
                  required: true,
                }}
              />
            ),
          )}
        </div>
        {needsAgendaTemplateFields && !isActionComplaint && (
          <>
            <div className="form-grid">
              {isAudit ? (
                <WorkAuditReportLookup cases={state.cases} language={language} report={auditReport}
                  onSelect={report => { setAuditReport(report); setError(""); }} onClear={clearAuditReport} />
              ) : (
                <>
                  <Field field={{ name: "documentNumber", label: sourceDocumentNumberLabel, type: "text", required: true }} />
                  <Field field={{ name: "documentDate", label: sourceDocumentDateLabel, type: "date", value: state.date, required: true }} />
                </>
              )}
              {isNotice && (
                <>
                  <Field
                    field={{
                      name: "amount",
                      label: "Сумма, тенге",
                      type: "number",
                      min: "0",
                      required: true,
                    }}
                  />
                  <Field
                    field={{
                      name: "procurementMethod",
                      label: "Способ закупки",
                      type: "select",
                      options: [
                        ["конкурс", "конкурс"],
                        ["аукцион", "аукцион"],
                        [
                          "запрос ценовых предложений",
                          "запрос ценовых предложений",
                        ],
                        [
                          "рейтингово-балльная система",
                          "рейтингово-балльная система",
                        ],
                        ["из одного источника", "из одного источника"],
                        ["товарная биржа", "товарная биржа"],
                      ],
                      required: true,
                    }}
                  />
                  <Field
                    field={{
                      name: "customerName",
                      label: "Наименование заказчика",
                      type: "text",
                      required: true,
                    }}
                  />
                  <Field
                    field={{
                      name: "customerBin",
                      label: "БИН заказчика",
                      type: "text",
                      required: true,
                    }}
                  />
                </>
              )}
            </div>
          </>
        )}
        {isActionComplaint && (
          <section>
            {actionAppealIds.map((appealId, index) => (
              <section className="disputed-point-form-card" key={appealId}>
                <div className="disputed-point-form-head">
                  <h3>Обжалуемое действие/бездействие {index + 1}</h3>
                  {actionAppealIds.length > 1 && (
                    <div className="point-card-actions">
                      <Button
                        className="point-card-icon-button point-delete-button"
                        type="button"
                        aria-label={`Удалить блок ${index + 1}`}
                        onClick={() =>
                          setActionAppealIds((current) =>
                            current.filter((item) => item !== appealId),
                          )
                        }
                      >
                        <span aria-hidden="true">×</span>
                      </Button>
                    </div>
                  )}
                </div>
                <div className="form-grid">
                  <Field
                    field={{
                      name: `actionIssuer_${appealId}`,
                      label: "Орган аудита (КВГА/ДВГА)",
                      type: "select",
                      value: "ДВГА по Атырауской области",
                      options: AUDIT_ORGAN_OPTIONS.map((option) => [
                        option,
                        option,
                      ]),
                      required: true,
                    }}
                  />
                  <Field
                    field={{
                      name: `actionDocumentNumber_${appealId}`,
                      label: "Номер первичного обращения в ДВГА/КВГА",
                      type: "text",
                      required: true,
                    }}
                  />
                  <Field
                    field={{
                      name: `actionDocumentDate_${appealId}`,
                      label: "Дата первичного обращения в ДВГА/КВГА",
                      type: "date",
                      value: state.date,
                      required: true,
                    }}
                  />
                </div>
              </section>
            ))}
            <Button
              className="add-disputed-point-button"
              type="button"
              onClick={() =>
                setActionAppealIds((current) => [
                  ...current,
                  `actionAppeal${nextActionAppealId.current++}`,
                ])
              }
            >
              <span aria-hidden="true">＋</span>
              Добавить орган аудита и обращение
            </Button>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={hasProcurement}
                onChange={(event) => setHasProcurement(event.target.checked)}
              />
              Связано с государственной закупкой
            </label>
            {hasProcurement && (
              <div className="form-grid">
                <Field
                  field={{
                    name: "procurementNumber",
                    label: "Номер государственной закупки",
                    type: "text",
                    required: true,
                  }}
                />
                <Field
                  field={{
                    name: "lotNumber",
                    label: "Номер лота",
                    type: "text",
                    required: false,
                  }}
                />
                <label className="field">
                  <span>{procurementSubjectFieldLabel(language)} <span className="required">*</span></span>
                  <input name="procurementSubject" required value={procurementSubjects[language] || ""}
                    onChange={event => setProcurementSubjects(current => ({ ...current, [language]: event.target.value }))} />
                </label>
              </div>
            )}
          </section>
        )}
        {isDecisionComplaint && (
          <>
            <label className="field">
              <span>Вид обжалуемого решения</span>
              <select
                value={decisionKind}
                onChange={(event) =>
                  setDecisionKind(
                    event.target.value as
                      | "prescription-audit"
                      | "prescription-preventive"
                      | "preventive-control-act"
                      | "quality-control"
                      | "administrative-act",
                  )
                }
              >
                <option value="prescription-audit">
                  Предписание на аудиторский отчет
                </option>
                <option value="prescription-preventive">
                  Предписание по профилактическому контролю
                </option>
                <option value="preventive-control-act">
                  Акт о результате профилактического контроля
                </option>
                <option value="quality-control">Контроль качества</option>
                <option value="administrative-act">Административный акт</option>
              </select>
            </label>
            {(decisionKind === "prescription-audit" ||
              decisionKind === "prescription-preventive") && (
              <div className="form-grid">
                <Field
                  field={{
                    name: "relatedDocumentNumber",
                    label:
                      decisionKind === "prescription-audit"
                        ? "Номер аудиторского отчета"
                        : "Номер профилактического контроля",
                    type: "text",
                    required: false,
                  }}
                />
                <Field
                  field={{
                    name: "relatedDocumentDate",
                    label:
                      decisionKind === "prescription-audit"
                        ? "Дата подписания аудиторского отчета"
                        : "Дата подписания профилактического контроля",
                    type: "date",
                    required: false,
                  }}
                />
              </div>
            )}
          </>
        )}
        <Field
          field={{
            name: "channel",
            label:
              "Портал/цифровая система, по которой поступило обращение",
            type: "select",
            value: "Веб-портал государственных закупок",
            options: CHANNEL_OPTIONS.map((option) => [option, option]),
            required: true,
          }}
        />
        <small className="muted">
          При выборе «SAQ» обращение сначала поступает директору ДАВГА для
          назначения исполнителя рабочего органа.
        </small>
        <label className="field">
          <span>{appealType === "statement" ? statementFieldLabel(language) : "Краткое описание"} <span className="required">*</span></span>
          <textarea name="request" rows={3} required value={appealType === "statement" ? statementTexts[language] || "" : requestSummary}
            onChange={event => appealType === "statement"
              ? setStatementTexts(current => ({ ...current, [language]: event.target.value }))
              : setRequestSummary(event.target.value)} />
        </label>
        <div className="point-evidence-field">
          <span>Требования заявителя</span>
          <label
            className="point-evidence-dropzone"
            htmlFor="requirementsFiles"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              updateRequirementFiles(Array.from(event.dataTransfer.files));
            }}
          >
            <span className="point-evidence-icon" aria-hidden="true">
              📎
            </span>
            <span className="point-evidence-copy">
              Перетащите файлы сюда или выберите на компьютере
            </span>
            <span className="point-evidence-button">Выбрать файлы</span>
          </label>
          <input
            ref={requirementsInput}
            id="requirementsFiles"
            className="point-evidence-input"
            type="file"
            name="requirementsFiles"
            multiple
            aria-label="Вложить файлы"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) =>
              updateRequirementFiles(Array.from(event.target.files ?? []))
            }
          />
          {requirementFiles.length ? (
            <span className="point-evidence-files">
              {requirementFiles.map((file, fileIndex) => (
                <span
                  className="point-evidence-file"
                  key={`${file.name}-${file.lastModified}-${fileIndex}`}
                >
                  <span className="point-evidence-file-info">
                    <strong>{file.name}</strong>
                    <small>{formatFileSize(file.size)}</small>
                  </span>
                  <Button
                    className="point-evidence-remove"
                    type="button"
                    aria-label={`Удалить файл ${file.name}`}
                    onClick={() =>
                      setRequirementFiles((current) => {
                        const next = current.filter(
                          (_, index) => index !== fileIndex,
                        );
                        const input = requirementsInput.current;
                        if (input) {
                          const dataTransfer = new DataTransfer();
                          next.forEach((item) => dataTransfer.items.add(item));
                          input.files = dataTransfer.files;
                        }
                        return next;
                      })
                    }
                  >
                    ×
                  </Button>
                </span>
              ))}
            </span>
          ) : null}
        </div>
        <p className="disputed-points-hint">
          Добавьте все пункты, с которыми заявитель не согласен. Поля со *
          обязательны.
        </p>
        {pointIds.map((pointId, index) => {
          const pointNumber = index + 1;
          const isCollapsed = collapsedPoints.has(pointId);
          const row = auditRows[pointId];
          const sourcePoint = isAudit ? auditReport?.points.find(p => p.id === row?.sourceId) : undefined;
          const sourceTitle = sourcePoint ? reportPointTitle(sourcePoint, language) : "";
          const displayedNumber = sourcePoint?.number ?? pointNumber;
          return (
            <section className="disputed-point-form-card" key={pointId}>
              <div className="disputed-point-form-head">
                <h3>Оспариваемый пункт</h3>
                <label className="point-number-field">
                  <span>№ пункта</span>
                  {isAudit ? <select
                    name={`pointNumber_${pointId}`} aria-label={`Номер пункта ${pointNumber}`} required
                    disabled={!auditReport?.points.length} value={row?.sourceId ?? ""}
                    onChange={event => chooseAuditPoint(pointId, event.target.value)}>
                    <option value="" disabled>Выбрать</option>
                    {auditReport?.points.filter(p => p.id === row?.sourceId || !Object.values(auditRows).some(other => other.sourceId === p.id))
                      .map(p => <option key={p.id} value={p.id}>{p.number}</option>)}
                  </select> : <input
                    name={`pointNumber_${pointId}`}
                    type="text"
                    defaultValue={String(pointNumber)}
                    required
                    aria-label={`Номер пункта ${pointNumber}`}
                  />}
                </label>
                <div className="point-card-actions">
                  <Button
                    className="point-card-icon-button"
                    type="button"
                    aria-expanded={!isCollapsed}
                    aria-label={
                      isCollapsed
                        ? `Развернуть пункт ${displayedNumber}`
                        : `Свернуть пункт ${displayedNumber}`
                    }
                    onClick={() =>
                      setCollapsedPoints((current) => {
                        const next = new Set(current);
                        if (next.has(pointId)) next.delete(pointId);
                        else next.add(pointId);
                        return next;
                      })
                    }
                  >
                    <span aria-hidden="true">{isCollapsed ? "⌄" : "⌃"}</span>
                  </Button>
                  {pointIds.length > 1 && (
                    <Button
                      className="point-card-icon-button point-delete-button"
                      type="button"
                      aria-label={`Удалить пункт ${displayedNumber}`}
                      onClick={() => removePoint(pointId)}
                    >
                      <span aria-hidden="true">×</span>
                    </Button>
                  )}
                </div>
              </div>
              <fieldset
                className="disputed-point-form-body"
                key={isAudit ? sourcePoint?.id ?? "select" : "manual"}
                disabled={isAudit && !sourcePoint}
                hidden={isCollapsed}
                aria-hidden={isCollapsed}
              >
                <label className="field">
                  <span>{pointDescriptionFieldLabel(language)} <span className="required">*</span></span>
                  <textarea name={`pointTitle_${pointId}`} rows={3} required
                    placeholder={sourcePoint && !sourceTitle ? "В ВГА нет наименования на этом языке. Введите описание." : undefined}
                    value={row?.titles[language] ?? sourceTitle}
                    onChange={event => editAuditText(pointId, "titles", event.target.value)} />
                </label>
                <label className="field">
                  <span>{applicantArgumentFieldLabel(language)} <span className="required">*</span></span>
                  <textarea name={`argument_${pointId}`} rows={3} required
                    placeholder="Укажите, с чем заявитель не согласен и почему"
                    value={row?.arguments[language] ?? ""}
                    onChange={event => editAuditText(pointId, "arguments", event.target.value)} />
                </label>
                <div className="point-evidence-field">
                  <span>Доказательства</span>
                  <label
                    className="point-evidence-dropzone"
                    htmlFor={`evidenceFiles_${pointId}`}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (isAudit && !sourcePoint) return;
                      updatePointEvidenceFiles(
                        pointId,
                        Array.from(event.dataTransfer.files),
                      );
                    }}
                  >
                    <span className="point-evidence-icon" aria-hidden="true">
                      📎
                    </span>
                    <span className="point-evidence-copy">
                      Перетащите файлы сюда или выберите на компьютере
                    </span>
                    <span className="point-evidence-button">Выбрать файлы</span>
                  </label>
                  <input
                    ref={(element) => {
                      evidenceInputs.current[pointId] = element;
                    }}
                    id={`evidenceFiles_${pointId}`}
                    className="point-evidence-input"
                    type="file"
                    name={`evidenceFiles_${pointId}`}
                    multiple
                    required
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) =>
                      updatePointEvidenceFiles(
                        pointId,
                        Array.from(event.target.files ?? []),
                      )
                    }
                  />
                  {pointEvidenceFilesByPoint[pointId]?.length ? (
                    <span className="point-evidence-files">
                      {pointEvidenceFilesByPoint[pointId].map(
                        (file, fileIndex) => (
                          <span
                            className="point-evidence-file"
                            key={`${file.name}-${file.lastModified}-${fileIndex}`}
                          >
                            <span className="point-evidence-file-info">
                              <strong>{file.name}</strong>
                              <small>{formatFileSize(file.size)}</small>
                            </span>
                            <Button
                              className="point-evidence-remove"
                              type="button"
                              aria-label={`Удалить файл ${file.name}`}
                              onClick={() =>
                                updatePointEvidenceFiles(
                                  pointId,
                                  pointEvidenceFilesByPoint[pointId].filter(
                                    (_, index) => index !== fileIndex,
                                  ),
                                  false,
                                )
                              }
                            >
                              ×
                            </Button>
                          </span>
                        ),
                      )}
                    </span>
                  ) : null}
                </div>
              </fieldset>
            </section>
          );
        })}
        <Button
          className="add-disputed-point-button"
          type="button"
          disabled={isAudit && (!auditReport || pointIds.length >= auditReport.points.length || pointIds.some(id => !auditRows[id]?.sourceId))}
          onClick={() =>
            setPointIds((current) => [
              ...current,
              `point${nextPointId.current++}`,
            ])
          }
        >
          <span aria-hidden="true">＋</span>
          Добавить пункт
        </Button>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions new-case-actions">
          <Button onClick={onClose}>Отмена</Button>
          <Button primary type="submit">
            Зарегистрировать
          </Button>
        </div>
      </form>
    </Modal>
  );
}
