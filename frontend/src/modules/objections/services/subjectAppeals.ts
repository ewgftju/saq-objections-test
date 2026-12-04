import { makeCase } from "../../../data/objections";
import { testAuditReportDetails, testAuditReportPoints } from "../../../data/subjectAuditReportResults";
import type {
  DemoState,
  DocumentLanguage,
  ObjectionCase,
  Role,
  SubjectAppealDraft,
  SubjectAuditReport,
} from "../../../types";
import { nextCaseNumber } from "./caseNumbering";
import { subjectRoleForIdentifier } from "./saqCabinets";
import { auditProgramResultText, auditReportPointText, sourceViolationText } from "./auditProgramResults";
import { addWorkdays, dateObject } from "./deadlines";
import { formatDate } from "../../../utils/dateFormat";
import { subjectPrescriptions } from "./subjectPrescriptions";
import { subjectAppealRequirementDocument } from "./subjectAppealRequirements";
import { actionComplaintReport } from "./subjectActionComplaint";
import { AUDIT_AUTHORITY_OPTIONS } from "../../../utils/auditAuthority";

export const SUBJECT_APPEAL_TYPE = "Возражение на аудиторский отчет";
export const MAX_APPEAL_FILE_SIZE = 2 * 1024 * 1024;

export function subjectAppealFilingWindow(
  report: Pick<SubjectAuditReport, "received" | "signedReportPresentedAt">,
  date: string,
) {
  const presentedAt = report.signedReportPresentedAt ?? report.received;
  let deadline = "";
  try {
    deadline = addWorkdays(presentedAt, 10);
  } catch {
    return { allowed: false, status: "missing-date" as const, presentedAt, deadline };
  }
  dateObject(date);
  const status = date < presentedAt ? "not-started" as const
    : date > deadline ? "expired" as const : "open" as const;
  return { allowed: status === "open", status, presentedAt, deadline };
}

function assertSubjectAppealFilingOpen(report: SubjectAuditReport, date: string) {
  const window = subjectAppealFilingWindow(report, date);
  if (window.status === "missing-date")
    throw new Error("Не указана корректная дата представления подписанного аудиторского отчёта. Подача возражения недоступна.");
  if (window.status === "not-started")
    throw new Error("Подача возражения доступна с даты представления подписанного аудиторского отчёта: " + formatDate(window.presentedAt) + ".");
  if (window.status === "expired")
    throw new Error("Срок подачи возражения истёк. Последний день подачи — " + formatDate(window.deadline) + " включительно (10 рабочих дней с даты представления подписанного аудиторского отчёта).");
}

/**
 * Адаптер исходных отчётов макета. Документ и реквизиты объекта аудита,
 * включая руководителя, поступают из ВГА. Не переносим из дел внутренние
 * материалы, ответы КВГА/ДВГА, результаты рассмотрения и доводы других лиц.
 */
export function subjectAuditReports(
  cases: readonly ObjectionCase[],
  role: Role,
): SubjectAuditReport[] {
  if (role !== "subject2") return [];
  return auditReportsFromSources(cases.filter(c => subjectRoleForIdentifier(c.bin) === role));
}

/** Для регистрации входящего документа поиск охватывает источники ВГА всех объектов. */
export function findWorkAuditReports(cases: readonly ObjectionCase[], number: string): SubjectAuditReport[] {
  const normalize = (value: string) => value.trim().replace(/^№\s*/, "").replace(/\s+/g, "").toUpperCase();
  const query = normalize(number);
  if (!query) return [];
  const sources = cases.flatMap(c => {
    if (c.type !== "audit" || c.subjectAppeal || c.document.sourceReportId || normalize(c.document.number) !== query) return [];
    if (testAuditReportDetails(c)) return [c];
    const issues = c.issues.filter(p => p.auditProgramResult || p.auditReportPoint);
    if (!c.auditReportPoints && !issues.length) return [];
    const object = c.agendaDetails;
    if (object?.auditObjectBin && object.auditObjectBin !== c.bin) {
      return [{ ...c, issues, bin: object.auditObjectBin, org: object.auditObjectName ?? "", orgTranslations: object.auditObjectNameTranslations, address: "", addressTranslations: undefined }];
    }
    return [{ ...c, issues }];
  });
  return auditReportsFromSources(sources);
}

function auditReportsFromSources(cases: readonly ObjectionCase[]): SubjectAuditReport[] {
  const seen = new Set<string>();
  return cases.flatMap((c) => {
    if (
      c.type !== "audit" ||
      c.subjectAppeal ||
      c.document.sourceReportId ||
      !c.document.number.trim()
    )
      return [];
    const key = JSON.stringify([
      c.bin,
      c.issuer,
      c.document.number,
      c.document.date,
    ]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [
      {
        sourceCaseId: c.id,
        number: c.document.number,
        date: c.document.date,
        received: c.document.received,
        signedReportPresentedAt: c.document.signedReportPresentedAt,
        org: c.org,
        orgTranslations: c.orgTranslations && { ...c.orgTranslations },
        bin: c.bin,
        identifierType: c.applicantIdentifierType || "БИН",
        address: c.address,
        addressTranslations: c.addressTranslations && { ...c.addressTranslations },
        issuer: c.issuer,
        points: c.auditReportPoints ? structuredClone(c.auditReportPoints) : testAuditReportPoints(c) ?? c.issues.map((point) => ({
          id: point.id,
          number: point.auditReportPoint?.number ?? point.auditProgramResult?.number ?? point.number,
          title: point.auditReportPoint?.name ?? point.auditProgramResult?.name ?? point.title,
          titleKk: point.auditReportPoint ? auditReportPointText(point.auditReportPoint, "name", "kk") || undefined : point.auditProgramResult
            ? auditProgramResultText(point.auditProgramResult, "name", "kk") ||
              undefined
            : point.translations?.kk?.title,
          titleRu: point.auditReportPoint ? auditReportPointText(point.auditReportPoint, "name", "ru") || undefined : point.auditProgramResult
            ? auditProgramResultText(point.auditProgramResult, "name", "ru") ||
              undefined
            : point.translations?.ru?.title,
          finding: point.finding,
          auditProgramResult:
            point.auditProgramResult &&
            structuredClone(point.auditProgramResult),
          ...(point.auditReportPoint ? { auditReportPoint: structuredClone(point.auditReportPoint) } : {}),
          amount: point.amount,
        })),
        ...testAuditReportDetails(c),
      },
    ];
  });
}

export function reportFingerprint(report: SubjectAuditReport) {
  return JSON.stringify(report);
}

/** Меняет язык подставленных из ВГА значений, сохраняя ручные правки. */
export function localizeSubjectAppealDraft(draft: SubjectAppealDraft, report: SubjectAuditReport, language: DocumentLanguage = draft.language): SubjectAppealDraft {
  const positions = report.signerPositionTranslations || {};
  const addresses = [report.address, ...Object.values(report.addressTranslations || {})];
  return {
    ...draft,
    language,
    signerPosition: Object.values(positions).includes(draft.signerPosition) ? positions[language] || draft.signerPosition : draft.signerPosition,
    place: addresses.includes(draft.place) ? report.addressTranslations?.[language] || report.address : draft.place,
  };
}

/** Дополняет тестовый источник полным составом пунктов без изменения уже выбранных данных. */
function compatibleReportPoints(prior: SubjectAuditReport, current: SubjectAuditReport) {
  if (!Array.isArray(prior.points) || !Array.isArray(current.points)) return false;
  return prior.points.every(point => {
    const actual = current.points.find(candidate => candidate.id === point.id);
    if (!actual) return false;
    const normalized = { ...point };
    if (point.id.startsWith("vga-test-question-") && actual.number === `11.${point.number}` && actual.auditProgramResult?.number === point.number) normalized.number = actual.number;
    if (!point.titleKk && actual.titleKk) normalized.titleKk = actual.titleKk;
    return JSON.stringify(normalized) === JSON.stringify(actual);
  });
}

/** Обновляет реквизиты и добавленные пункты черновика, сохраняя проверку содержания. */
export function refreshSubjectAppealDraftSource(draft: SubjectAppealDraft, report: SubjectAuditReport): SubjectAppealDraft {
  if (draft.sourceFingerprint === reportFingerprint(report)) return localizeSubjectAppealDraft(structuredClone(draft), report);
  let prior: SubjectAuditReport;
  try { prior = JSON.parse(draft.sourceFingerprint); } catch { return structuredClone(draft); }
  if (!prior || typeof prior !== "object" || Array.isArray(prior)) return structuredClone(draft);
  const priorContent: Record<string, unknown> = { ...prior };
  const currentContent: Record<string, unknown> = { ...report };
  for (const key of ["org", "orgTranslations", "bin", "identifierType", "address", "addressTranslations", "signerName", "signerPositionTranslations"]) {
    delete priorContent[key]; delete currentContent[key];
  }
  if (report.bin === "001002003004" && report.number === "1-АО" && report.date === "2026-09-05" && compatibleReportPoints(prior, report)) {
    delete priorContent.points; delete currentContent.points;
  }
  if (JSON.stringify(priorContent) !== JSON.stringify(currentContent)) return structuredClone(draft);
  const sourcePosition = report.signerPositionTranslations?.[draft.language];
  const priorPositions = ["Руководитель", ...Object.values(prior.signerPositionTranslations || {})];
  const priorAddresses = [prior.address, ...Object.values(prior.addressTranslations || {})];
  return localizeSubjectAppealDraft({
    ...structuredClone(draft),
    sourceFingerprint: reportFingerprint(report),
    signerName: draft.signerName || report.signerName || "",
    signerPosition: sourcePosition && priorPositions.includes(draft.signerPosition) ? sourcePosition : draft.signerPosition,
    place: priorAddresses.includes(draft.place) ? report.addressTranslations?.[draft.language] || report.address : draft.place,
  }, report);
}

export function availableSubjectAuditReports(
  cases: readonly ObjectionCase[],
  role: Role,
  date: string,
): SubjectAuditReport[] {
  return subjectAuditReports(cases, role).filter(
    (report) => subjectAppealFilingWindow(report, date).allowed,
  );
}

export function createSubjectAppealDraft(
  report: SubjectAuditReport,
  id: string,
): SubjectAppealDraft {
  return {
    id,
    ...(report.documentKind ? { documentKind: report.documentKind, postalAddress: "", otherInformation: "" } : {}),
    ownerRole: "subject2",
    sourceCaseId: report.sourceCaseId,
    sourceFingerprint: reportFingerprint(report),
    language: "ru",
    circumstancesMode: "per-point",
    circumstances: "",
    signerName: report.signerName || "",
    signerPosition: report.signerPositionTranslations?.ru || "Руководитель",
    place: report.documentKind ? "" : report.address,
    selectedPointIds: [],
    argumentsByPoint: {},
    attachments: [],
  };
}

function reportForDraft(
  state: DemoState,
  draft: SubjectAppealDraft,
  role: Role,
) {
  if (role !== "subject2" || draft.ownerRole !== role)
    throw new Error("Подача доступна в кабинете объекта №2.");
  if (draft.documentKind === "action-inaction") return actionComplaintReport(draft, state.date);
  const report = (draft.documentKind ? subjectPrescriptions(state, role) : subjectAuditReports(state.cases, role)).find(
    (item) => item.sourceCaseId === draft.sourceCaseId,
  );
  if (!report) throw new Error(draft.documentKind ? "Документ недоступен в этом кабинете." : "Отчёт недоступен в этом кабинете.");
  if (draft.sourceFingerprint !== reportFingerprint(report))
    throw new Error(
      "Реквизиты отчёта изменились. Проверьте отчёт и выберите его заново.",
    );
  return report;
}

export function saveSubjectAppealDraft(
  state: DemoState,
  draft: SubjectAppealDraft,
  role: Role,
): DemoState {
  const report = reportForDraft(state, draft, role);
  draft = localizeSubjectAppealDraft(draft, report);
  if (state.cases.some((c) => c.subjectAppeal?.draft.id === draft.id))
    throw new Error("Это обращение уже направлено.");
  return {
    ...state,
    subjectAppealDrafts: [
      ...(state.subjectAppealDrafts || []).filter(
        (item) => item.id !== draft.id,
      ),
      structuredClone({ ...draft, circumstancesMode: "per-point" as const, savedAt: state.date }),
    ],
  };
}

export function validateSubjectAppeal(
  draft: SubjectAppealDraft,
  report: SubjectAuditReport,
  date: string,
) {
  if (report.documentKind === "action-inaction") {
    if (!draft.initialAppealNumber?.trim())
      throw new Error("Заполните номер первичного обращения в КВГА/ДВГА.");
    if (!draft.initialAppealDate)
      throw new Error("Заполните дату первичного обращения в КВГА/ДВГА.");
    dateObject(draft.initialAppealDate);
    if (!draft.auditAuthority || !AUDIT_AUTHORITY_OPTIONS.includes(draft.auditAuthority))
      throw new Error("Выберите орган аудита (КВГА/ДВГА) из списка.");
    if (!draft.manualPoints?.length)
      throw new Error("Добавьте хотя бы один пункт в блоке «Суть обращения».");
    if (draft.manualPoints.some(point => !point.number.trim()))
      throw new Error("Укажите номер каждого добавленного пункта.");
    if (new Set(draft.manualPoints.map(point => point.number.trim())).size !== draft.manualPoints.length)
      throw new Error("Номера оспариваемых пунктов не должны повторяться.");
    if (draft.manualPoints.length !== draft.selectedPointIds.length ||
      draft.manualPoints.some(point => !draft.selectedPointIds.includes(point.id)))
      throw new Error("Проверьте добавленные пункты.");
  } else if (!report.documentKind) assertSubjectAppealFilingOpen(report, date);
  if (!["ru", "kk"].includes(draft.language))
    throw new Error("Выберите язык обращения.");
  if (!draft.signerName.trim()) throw new Error("Укажите Ф.И.О. подписанта.");
  if (!report.documentKind && !draft.place.trim())
    throw new Error("Укажите место составления.");
  if (!draft.selectedPointIds.length)
    throw new Error(report.documentKind === "preventive-act" ? "Выберите хотя бы один оспариваемый пункт акта." : report.documentKind === "prescription" ? "Выберите хотя бы один оспариваемый пункт предписания." : "Выберите хотя бы один оспариваемый пункт отчёта.");
  if (new Set(draft.selectedPointIds).size !== draft.selectedPointIds.length)
    throw new Error("Оспариваемые пункты не должны повторяться.");
  const selected = new Set(draft.selectedPointIds);
  for (const id of selected) {
    const point = report.points.find((item) => item.id === id);
    if (!point) throw new Error(report.documentKind === "preventive-act" ? "Выбран пункт, которого нет в этом акте." : report.documentKind === "prescription" ? "Выбран пункт, которого нет в этом предписании." : "Выбран пункт, которого нет в этом отчёте.");
    if (!draft.argumentsByPoint[id]?.trim())
      throw new Error(
        "Заполните обстоятельства (довод заявителя) по пункту № " + point.number + ".",
      );
  }
  for (const file of draft.attachments) {
    if (
      file.size > MAX_APPEAL_FILE_SIZE ||
      file.size < 0 ||
      !file.dataUrl.startsWith("data:") ||
      !/\.(pdf|docx?|xlsx?|png|jpe?g|txt)$/i.test(file.name)
    )
      throw new Error(
        "Проверьте вложение «" + file.name + "»: допустимый файл до 2 МБ.",
      );
    if (file.pointId && !selected.has(file.pointId))
      throw new Error("Доказательство привязано к невыбранному пункту.");
  }
  for (const id of selected) {
    if (!draft.attachments.some((file) => file.pointId === id)) {
      const point = report.points.find((item) => item.id === id)!;
      throw new Error("Приложите доказательства по пункту № " + point.number + ".");
    }
  }
}

export function submitSubjectAppeal(
  state: DemoState,
  draft: SubjectAppealDraft,
  role: Role,
): { state: DemoState; caseId: string } {
  if (role !== "subject2" || draft.ownerRole !== role)
    throw new Error("Подача доступна в кабинете объекта №2.");
  const existing = state.cases.find(
    (c) =>
      c.subjectAppeal?.draft.id === draft.id &&
      c.subjectAppeal.draft.ownerRole === role,
  );
  if (existing) return { state, caseId: existing.id };
  const report = reportForDraft(state, draft, role);
  draft = localizeSubjectAppealDraft(draft, report);
  validateSubjectAppeal(draft, report, state.date);
  const selected = new Set(draft.selectedPointIds);
  const prescription = report.documentKind === "prescription";
  const preventiveAct = report.documentKind === "preventive-act";
  const actionComplaint = report.documentKind === "action-inaction";
  const complaint = prescription || preventiveAct || actionComplaint;
  const appealType = actionComplaint ? "Жалоба на действие/бездействие" : complaint ? "Жалоба на решение КВГА/ДВГА" : SUBJECT_APPEAL_TYPE;
  const id = nextCaseNumber(state.cases, appealType, state.date);
  const org = report.orgTranslations?.[draft.language] || report.org;
  const issues = report.points
    .filter((p) => selected.has(p.id))
    .map((p) => ({
      id: p.id,
      number: p.number,
      // Название из ВГА относится к нарушению. Описание заполняет рабочий орган.
      title: "",
      translations: {},
      finding: p.finding,
      ...(p.prescriptionText ? { prescriptionText: structuredClone(p.prescriptionText) } : {}),
      authorityFinding: actionComplaint ? "" : preventiveAct ? p.finding : sourceViolationText(p, draft.language),
      auditProgramResult:
        p.auditProgramResult && structuredClone(p.auditProgramResult),
      ...(p.auditReportPoint ? { auditReportPoint: structuredClone(p.auditReportPoint) } : {}),
      argument: draft.argumentsByPoint[p.id].trim(),
      disputed: true,
      amount: p.amount,
      evidence: draft.attachments
        .filter((file) => file.pointId === p.id)
        .map((file) => file.name)
        .join(", "),
      evidenceAttachmentIds: draft.attachments
        .filter((file) => file.pointId === p.id)
        .map((file) => file.id),
    }));
  const created = makeCase({
    id,
    type: complaint ? "control" : "audit",
    appealType,
    appealLanguage: draft.language,
    appealNumber: id,
    appealDate: state.date,
    org,
    orgTranslations: report.orgTranslations && { ...report.orgTranslations },
    bin: report.bin,
    applicantIdentifierType: report.identifierType,
    address: report.addressTranslations?.[draft.language] || report.address,
    addressTranslations: report.addressTranslations && { ...report.addressTranslations },
    applicant: "",
    registered: state.date,
    filed: state.date,
    channel: "SAQ",
    issuer: report.issuer,
    authority: "Апелляционная комиссия при Министерстве финансов РК",
    document: {
      name: actionComplaint
        ? "Первичное обращение в КВГА/ДВГА"
        : preventiveAct
        ? "Акт о результате профилактического контроля"
        : prescription
          ? report.prescriptionSubtype === "preventive" ? "Предписание по профилактическому контролю" : "Предписание"
          : "Аудиторский отчет",
      number: report.number,
      date: report.date,
      received: report.received,
      signedReportPresentedAt: report.signedReportPresentedAt,
    },
    agendaDetails: {
      auditObjectName: org, auditObjectBin: report.bin,
      auditObjectNameTranslations: report.orgTranslations && { ...report.orgTranslations },
      applicantIsAuditObject: true,
      ...(actionComplaint ? {
        actionComplaintSubtype: "non-procurement" as const,
        actionAppealAuthorities: [{
          issuer: draft.auditAuthority!.trim(),
          documentNumber: draft.initialAppealNumber!.trim(),
          documentDate: draft.initialAppealDate!,
        }],
      } : complaint ? {
        decisionKind: preventiveAct ? "preventive-control-act" as const
          : report.prescriptionSubtype === "preventive" ? "prescription-preventive" as const : "prescription-audit" as const,
        ...(report.relatedAuditReport ? {
          relatedDocumentNumber: report.relatedAuditReport.number,
          relatedDocumentDate: report.relatedAuditReport.date,
        } : {}),
      } : {}),
    },
    amount: issues.reduce((sum, point) => sum + point.amount, 0),
    request:
      (actionComplaint ? "Жалоба на действие/бездействие органа аудита по обращению № " : preventiveAct ? "Жалоба на акт о результате профилактического контроля № " : prescription ? "Жалоба на предписание № " : "Возражение на аудиторский отчёт № ") +
      report.number +
      ". Оспариваемые пункты: " +
      issues.map((point) => point.number).join(", ") +
      ".",
    issues,
  });
  created.subjectAppeal = structuredClone({
    report,
    draft: { ...draft, circumstancesMode: "per-point" },
    number: id,
    submittedAt: state.date,
  });
  if (complaint && draft.postalAddress !== undefined) {
    created.postalAddress = draft.postalAddress.trim();
    created.subjectAppeal.draft.postalAddress = created.postalAddress;
  }
  created.documents = [
    {
      kind: "original",
      name: complaint ? (draft.language === "kk" ? "Шағым" : "Жалоба") : (draft.language === "kk" ? "Қарсылық" : "Возражение"),
      text: issues.map((point) => "№ " + point.number + ". " + point.argument).join("\n\n"),
      date: state.date,
      author: org,
      languages: [draft.language],
    },
    ...draft.attachments.map((file) => ({
      kind: "attachment",
      name: file.name,
      filename: file.name,
      dataUrl: file.dataUrl,
      evidenceAttachmentId: file.pointId ? file.id : undefined,
      evidencePointId: file.pointId,
      text: file.pointId
        ? "Доказательства по пункту № " +
          report.points.find((point) => point.id === file.pointId)?.number
        : "Приложение к обращению",
      date: state.date,
      author: org,
    })),
  ];
  const requirementDocument = subjectAppealRequirementDocument(created);
  if (requirementDocument) created.documents.push(requirementDocument);
  const next = {
    ...state,
    cases: [created, ...state.cases],
    subjectAppealDrafts: (state.subjectAppealDrafts || []).filter(
      (item) => item.id !== draft.id,
    ),
    notifications: [
      ...state.notifications,
      {
        id: "subject-appeal-" + id,
        caseId: id,
        recipient: "Директор ДАВГА",
        recipientRole: "director" as const,
        text:
          "Из кабинета объекта №2 поступило обращение " +
          id +
          (actionComplaint ? " по действию/бездействию (первичное обращение № " : preventiveAct ? " по акту № " : prescription ? " по предписанию № " : " по отчёту № ") +
          report.number +
          (actionComplaint ? ")" : "") +
          ". Назначьте исполнителя рабочего органа.",
        date: state.date,
        read: false,
      },
    ],
  };
  return { state: next, caseId: id };
}
