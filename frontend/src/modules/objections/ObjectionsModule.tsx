import { LetterPreview } from "./components/RecommendationPrint";
import { assignOutgoingNumber, registerReturn, returnLetter } from "./services/recommendationLetters";
import { canSeeRecommendation, executeRecommendation, recommendationAssignments, routedRole, responsible, notifyDavgaRecommendationResponse } from "./services/recommendationRoute";
import { staffLabel } from "./services/authorityDirectory";
import { returnDavgaDraft, resubmitDavgaDraft, recallDavgaRecommendation, recipientCanSeeRecommendationDocument } from "./services/recommendationDavgaRevision";
import { visibleForRole, recommendationRecipientRole } from "./recommendationPresentation";
import AuthorityAssignments from "./pages/AuthorityAssignments";
import { draftAttachments } from "./components/KvgaReview";
import AuthorityPanel, { AuthorityStaff, KvgaDirectory } from "./components/KvgaPanel";
import { assignmentsFor, logAuthority, distribute, checkResponse, authorityView, maySee, distribution } from "./services/kvga";
import { addKvgaExamples,addRecommendationExample } from "./services/kvgaExamples";
import { useState } from "react";
import AppShell, { canViewBusinessProcesses } from "../../components/AppShell";
import { Button, Modal, Notice } from "../../components/ui";
import { initialState } from "../../api/objectionsRepository";
import { DEMO_USER } from "../../config";
import { CLOSED, ROLES } from "../../data/constants";
import { COMMISSION_ATTENDANCE_MEMBERS } from "../../data/objections";
import type {
  Action,
  CaseTab,
  CaseRecommendation,
  CaseDocument,
  CommissionAttendancePoll,
  CommissionMeeting,
  DemoState,
  InactiveMeetingCase,
  ObjectionCase,
  RequestDraftKind,
} from "../../types";
import { caseCsv, downloadFile } from "../../utils/download";
import ActionModal, { Field } from "./components/ActionModal";
import AgendaModal, { agendaDocumentHtml } from "./components/AgendaModal";
import AgendaResultsModal from "./components/AgendaResultsModal";
import DocumentModal from "./components/DocumentModal";
import NewCaseModal from "./components/NewCaseModal";
import { SubjectAppealReceipt } from "./components/SubjectAppealForm";
import SubjectAppealStart from "./components/SubjectAppealStart";
import { isApplicantCase, isSubjectRequest, subjectCanOpenCase } from "./services/subjectRegistry";
import { saveSubjectAppealDraft, submitSubjectAppeal } from "./services/subjectAppeals";
import { saveSubjectIssueDescription } from "./services/subjectPrescriptions";
import CasesList, { hasFinalResponseForRecipient } from "./pages/CasesList";
import CaseWorkspace from "./pages/CaseWorkspace";
import NotificationsPage from "./pages/NotificationsPage";
import RecommendationsPage from "./pages/RecommendationsPage";
import RecommendationDetailsPage from "./pages/RecommendationDetailsPage";
import {
  ProcessesPage,
  SessionsPage,
  SourcesPage,
} from "./pages/ReferencePages";
import { dateObject } from "./services/deadlines";
import { awaitsDirectorAssignment, caseVisibleToRole } from "./services/caseVisibility";
import {
  excludeCasesFromMeetingState,
  refreshMeetingAgenda,
} from "./services/meetingAgenda";
import {
  normalizeVoteChoice,
  pointOutcomeFromVotes,
  presidingChairId,
} from "./services/decisions";
import { applyAction } from "./services/workflow";
import {
  casesEligibleForMeeting,
  useObjectionsModel,
} from "./useObjectionsModel";
import { formatDateTime } from "../../utils/dateFormat";
import { isSubjectRole, subjectRoleForCase } from "./services/saqCabinets";

type DialogState =
  | { type: "action"; action: Action; requestId?: string }
  | { type: "document"; kind: string; document?: CaseDocument }
  | { type: "agenda"; cases: ObjectionCase[] }
  | { type: "agenda-results"; agendaId: string }
  | { type: "attendance"; cases: ObjectionCase[] }
  | { type: "attendance-answer"; notificationId: string }
  | { type: "meeting" }
  | { type: "subject-appeal"; draftId?: string }
  | { type: "subject-appeal-receipt"; caseId: string }
  | { type: "new" | "clock" | "reset" | "upload" }
  | null;

async function readActionAttachments(files: File[]) {
  for (const file of files) {
    if (file.size > 2 * 1024 * 1024)
      throw new Error(`Файл «${file.name}» превышает 2 МБ`);
    if (!/\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i.test(file.name))
      throw new Error("Поддерживаются PDF, PNG, JPG, DOC(X), XLS(X), TXT");
  }
  return Promise.all(
    files.map(
      (file) =>
        new Promise<{ file: File; dataUrl: string }>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve({ file, dataUrl: String(reader.result) });
          reader.onerror = () =>
            reject(new Error("Не удалось прочитать файл"));
          reader.readAsDataURL(file);
        }),
    ),
  );
}

function addRecommendationActivity(
  recommendation: CaseRecommendation,
  activity: Omit<NonNullable<CaseRecommendation["activity"]>[number], "id">,
) {
  const id = `${recommendation.id}-activity-${(recommendation.activity?.length || 0) + 1}`;
  (recommendation.activity ??= []).push({ id, ...activity });
  return id;
}

function participantsFromPoll(poll: CommissionAttendancePoll) {
  const chairId = presidingChairId(
    COMMISSION_ATTENDANCE_MEMBERS.filter(
      (member) => poll.responses[member.id] === "yes",
    ).map((member) => ({ id: member.id, present: true })),
  );
  return COMMISSION_ATTENDANCE_MEMBERS.filter(
    (member) => poll.responses[member.id] === "yes",
  ).map((member) => ({
    id: member.id,
    name: member.name,
    present: true,
    isChair: member.id === chairId,
    recused: false,
    reason: "",
  }));
}

function applyDefaultAttendanceChair(poll: CommissionAttendancePoll) {
  const chairId = presidingChairId(
    COMMISSION_ATTENDANCE_MEMBERS.filter(
      (member) => poll.responses[member.id] === "yes",
    ).map((member) => ({ id: member.id, present: true })),
  );
  if (chairId) {
    poll.chairId = chairId;
  } else {
    delete poll.chairId;
  }
}

function rememberInactiveMeetingCase(
  meeting: CommissionMeeting,
  caseId: string,
  reason: InactiveMeetingCase["reason"],
  removedAt: string,
  targetMeetingId?: string,
) {
  meeting.inactiveCases = [
    ...(meeting.inactiveCases || []).filter((item) => item.caseId !== caseId),
    { caseId, reason, removedAt, targetMeetingId },
  ];
}

function forgetInactiveMeetingCase(meeting: CommissionMeeting, caseId: string) {
  meeting.inactiveCases = (meeting.inactiveCases || []).filter(
    (item) => item.caseId !== caseId,
  );
  if (!meeting.inactiveCases.length) delete meeting.inactiveCases;
}

/**
 * Returns the poll of the meeting that currently contains the case.  A case
 * can retain earlier polls after it was rescheduled, so the last item in the
 * poll array is not a reliable source of the actual meeting participants.
 */
function currentPollForCase(
  c: ObjectionCase,
  attendancePolls: CommissionAttendancePoll[],
  meetings: CommissionMeeting[] = [],
) {
  const matchingMeeting = meetings
    .filter(
      (meeting) =>
        meeting.caseIds.includes(c.id) &&
        (!c.attendanceMeetingDate ||
          meeting.dateTime.slice(0, 10) === c.attendanceMeetingDate),
    )
    .sort((left, right) => right.dateTime.localeCompare(left.dateTime))
    .at(0);
  const meetingPoll = matchingMeeting
    ? attendancePolls.find((poll) => poll.id === matchingMeeting.pollId)
    : undefined;

  // Исключённое обращение не должно оставаться доступным членам АК по
  // устаревшему опросу прежнего заседания, пока его не назначат заново.
  if (!matchingMeeting && c.excludedFromMeetingIds?.length) return undefined;

  return (
    meetingPoll ||
    attendancePolls.filter((poll) => poll.caseIds.includes(c.id)).at(-1)
  );
}

/**
 * Сохраняет связь дополнительного запроса или новых доводов с заседанием,
 * из которого они были инициированы. Обращение убирается из текущей повестки
 * и помечается как отложенное, чтобы после обновления справки автоматически
 * попасть в новое заседание.
 */
function postponeMeetingForAdditionalRequest(
  state: DemoState,
  caseId: string,
  reason: string,
  context = "направлением дополнительного запроса",
) {
  const target = state.cases.find((item) => item.id === caseId);
  if (!target || !state.meetings?.length) return;
  const meeting = state.meetings
    .filter(
      (item) =>
        item.caseIds.includes(caseId) &&
        !item.postponedCaseIds?.includes(caseId) &&
        (!target.attendanceMeetingDate ||
          item.dateTime.slice(0, 10) === target.attendanceMeetingDate),
    )
    .sort((left, right) => right.dateTime.localeCompare(left.dateTime))
    .at(0);
  if (!meeting) return;

  meeting.postponedCaseIds = [
    ...new Set([...(meeting.postponedCaseIds || []), caseId]),
  ];
  rememberInactiveMeetingCase(meeting, caseId, "postponed", state.date);
  meeting.caseIds = meeting.caseIds.filter((id) => id !== caseId);
  const poll = state.attendancePolls.find((item) => item.id === meeting.pollId);
  if (poll) poll.caseIds = poll.caseIds.filter((id) => id !== caseId);
  // Подписанная повестка остаётся неизменяемой исторической формой. Для
  // неподписанной повестки обновляем состав и печатную форму сразу.
  if (!meeting.agendaSigned) {
    refreshMeetingAgenda(meeting, state.cases);
  }
  target.repeatHearingPreviousMeetingId = meeting.id;
  target.repeatHearingPreviousMeetingNumber = meeting.number;
  delete target.attendanceMeetingDate;
  target.history.push({
    date: state.date,
    actor: ROLES.work,
    title: "Заседание отложено",
    text:
      `Заседание №${meeting.number} отложено в связи с ${context}. ` +
      `Причина: ${reason}`,
  });
  state.notifications.push({
    id: `postponed-hearing-${caseId}-${state.notifications.length + 1}`,
    caseId,
    recipient: ROLES.work,
    recipientRole: "work",
    date: state.date,
    read: false,
    kind: "repeat-hearing",
    meetingId: meeting.id,
    text: `Заседание №${meeting.number} по обращению №${target.appealNumber || caseId} отложено. После обновления справки обращение будет направлено на повторное заседание.`,
  });
}

function recalculateVotesForChair(c: ObjectionCase) {
  const chairId = presidingChairId(c.members);
  if (!chairId || !c.votes) return;
  c.issues
    .filter((point) => point.disputed)
    .forEach((point) => {
      const result = c.votes?.[point.id];
      if (!result?.votes) return;
      result.chair = chairId;
      const allVoted = c.members.every((member) =>
        Boolean(normalizeVoteChoice(result.votes?.[member.id])),
      );
      const outcome = allVoted
        ? pointOutcomeFromVotes(result.votes, chairId)
        : "";
      result.approved = outcome === "accept";
      if (outcome) {
        point.proposal = outcome;
        point.final = outcome;
      }
    });
}

function syncPollParticipants(
  cases: ObjectionCase[],
  attendancePolls: CommissionAttendancePoll[],
  poll: CommissionAttendancePoll,
  meetings: CommissionMeeting[] = [],
) {
  const participants = participantsFromPoll(poll);
  poll.caseIds.forEach((caseId) => {
    const target = cases.find((item) => item.id === caseId);
    // A late response to an earlier poll must not replace the participants
    // of the meeting in which the case is currently included.
    if (
      !target ||
      currentPollForCase(target, attendancePolls, meetings)?.id !== poll.id
    )
      return;
    if (target) {
      target.members = participants.map((member) => ({ ...member }));
      recalculateVotesForChair(target);
    }
  });
}

function advanceCasesAfterAttendancePoll(
  cases: ObjectionCase[],
  poll: CommissionAttendancePoll,
  date: string,
) {
  const hasParticipants = participantsFromPoll(poll).length > 0;
  poll.caseIds.forEach((caseId) => {
    const target = cases.find((item) => item.id === caseId);
    if (!target) return;
    if (hasParticipants && target.status === "certificate_approved") {
      target.status = "documents_review";
      target.history.push({
        date,
        actor: "Система",
        title: "Открыт доступ к материалам обращения",
        text: "Есть подтверждённый участник заседания. Обращение переведено на этап ознакомления.",
      });
    }
    if (!hasParticipants && target.status === "documents_review") {
      target.status = "certificate_approved";
      target.history.push({
        date,
        actor: "Система",
        title: "Ожидание подтверждения присутствия",
        text: "Подтверждённых участников заседания нет.",
      });
    }
  });
}

export default function ObjectionsModule() {
  const model = useObjectionsModel();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [kvgaActor,setKvgaActor]=useState("d1");
  const [dvgaActor,setDvgaActor]=useState("dvga");
  const authority = model.role==="kvga" || model.role==="dvga" ? model.role : undefined;
  const actor = authority==="dvga" ? dvgaActor : kvgaActor;
  const setActor = authority==="dvga" ? setDvgaActor : setKvgaActor;
  const allowedRecommendation = (item:CaseRecommendation) => visibleForRole(item,model.role) && (!authority || canSeeRecommendation(item,actor));
  const visibleRecommendations = model.state.recommendations.filter(allowedRecommendation);
  const accessibleIds = new Set(visibleRecommendations.map(item => item.id));
  const isDavgaCabinet = ["work", "deputy", "director", "demo-superuser"].includes(model.role);
  const cabinetCases = isDavgaCabinet ? model.state.cases : model.state.cases.map(item => {
    const view = authority ? authorityView(item, actor) : item;
    return {
      ...view,
      documents: view.documents.filter(d => {
        if (!d.recommendationId) return true;
        const recommendation = visibleRecommendations.find(r => r.id === d.recommendationId);
        return !!recommendation && recipientCanSeeRecommendationDocument(d, recommendation);
      }),
    };
  });
  const c = cabinetCases.find((item) => item.id === model.route.caseId);
  const visibleCases = cabinetCases.filter((item) => caseVisibleToRole(item, model.role) && !(authority==="kvga" && actor.includes("-") && !item.requests.length));
  const openedDoc = dialog?.type==="document" ? dialog.document : undefined;
  const linkedRec = openedDoc?.recommendationId ? visibleRecommendations.find(r=>r.id===openedDoc.recommendationId) : undefined;
  const openedLetter = openedDoc?.kind==="recommendation" ? linkedRec?.letter :
    (openedDoc?.kind==="recommendation-response"||openedDoc?.kind==="recommendation-return") ? linkedRec?.activity?.find(a=>a.id===openedDoc.recommendationActivityId)?.letter : undefined;
  const canOpenRecommendation=(id:string)=>accessibleIds.has(id);
  const openRecommendation=(id:string)=>model.navigate(canOpenRecommendation(id)?{page:"recommendation",caseId:id}:{page:"recommendations"});
  const notified = (n: DemoState["notifications"][number]) => {
    if (authority && n.kind==="recommendation" && !n.kvgaActor) return false;
    if (!n.kvgaActor) return authority ? n.recipientRole === authority && !!n.kind : true;
    if (n.recipientRole !== authority || n.kvgaActor !== actor) return false;
    if(n.recommendationId) return !!n.authorityInfo || canOpenRecommendation(n.recommendationId);
    return !!n.authorityInfo || cabinetCases.find(item => item.id === n.caseId)?.requests.some(
      request => !n.kvgaRequestId || request.id === n.kvgaRequestId,
    ) === true;
  };
  const notifications=model.state.notifications.filter(notified);
  const assignments=authority ? [
    ...assignmentsFor(cabinetCases,actor),
    ...recommendationAssignments(visibleRecommendations,actor),
  ].sort((a,b)=>a.due.localeCompare(b.due)) : [];
  const canOpenRequest=(id:string,requestId?:string)=>!authority||!requestId||!!cabinetCases.find(item=>item.id===id)?.requests.some(r=>r.id===requestId);
  const activeCommissionMember =
    COMMISSION_ATTENDANCE_MEMBERS.find(
      (member) => member.id === model.state.activeCommissionMemberId,
    ) || COMMISSION_ATTENDANCE_MEMBERS[0];
  const commissionCanOpenCase = (caseId: string) =>
    currentPollForCase(
      model.state.cases.find((item) => item.id === caseId)!,
      model.state.attendancePolls,
      model.state.meetings,
    )?.responses[activeCommissionMember.id] === "yes";
  const close = () => {
    setDialog(null);
    setDialogError("");
  };
  const openCase = (c: ObjectionCase, initialTab?: CaseTab, requestId?: string) => {
    if(authority && !authorityView(c,actor).requests.length && !hasFinalResponseForRecipient(c,authority)){
      model.setToast("У этого сотрудника нет активного задания по запросу.");
      return;
    }
    if (!caseVisibleToRole(c, model.role)) {
      model.setToast("Обращение станет доступно после назначения исполнителя директором ДАВГА.");
      return;
    }
    if (model.role === "commission" && !commissionCanOpenCase(c.id)) {
      model.setToast(
        "Карточка станет доступна после подтверждения присутствия на заседании.",
      );
      return;
    }
    if (isSubjectRole(model.role) && !subjectCanOpenCase(c, model.role)) {
      model.setToast(
        "Карточка недоступна этому кабинету объекта.",
      );
      return;
    }
    const shouldMarkRead =
      (model.role === "director" && c.unread) ||
      (model.role === "work" && c.unreadForAssignee);
    if (shouldMarkRead) {
      const next = structuredClone(model.state);
      const target = next.cases.find((item) => item.id === c.id)!;
      if (model.role === "director") target.unread = false;
      if (model.role === "work") target.unreadForAssignee = false;
      model.commit(next, "");
    }
    model.navigate({ page: "detail", caseId: c.id, tab: initialTab || (isSubjectRole(model.role) && isApplicantCase(c, model.role) ? "overview" : "review"), requestId, registryTab: isSubjectRole(model.role) ? (requestId ? "requests" : "appeals") : undefined });
  };
  const openAssignment=(caseId:string,requestId?:string)=>{
    const target=cabinetCases.find(item=>item.id===caseId);
    if(!target || !canOpenRequest(caseId,requestId)) {
      model.setToast("Поручение закрыто. Доступ к запросу прекращён.");
      return;
    }
    openCase(target,authority ? "review" : undefined,requestId);
  };
  const openNotifications = () => {
    if (model.state.notifications.some((notification) => !notification.read)) {
      const next = structuredClone(model.state);
      next.notifications.forEach((notification) => {
        if (notified(notification) && notification.kind !== "attendance-poll" && (!notification.recipientRole || notification.recipientRole===model.role)) notification.read = true;
      });
      model.commit(next, "");
    }
    model.navigate({ page: "notifications" });
  };
  const setActiveCommissionMember = (memberId: string) => {
    model.commit({ ...model.state, activeCommissionMemberId: memberId }, "");
  };
  const sendAttendancePoll = (
    cases: ObjectionCase[],
    dateTime: string,
    formatAndPlace: string,
  ) => {
    if (!cases.length || !dateTime || !formatAndPlace) return;
    const next = structuredClone(model.state);
    // The poll identifier is also used by notifications.  Do not derive it
    // only from the array length: saved demo data from an earlier session can
    // contain duplicate identifiers, causing a repeated poll to update the
    // first card instead of the newly sent one.
    const pollId = `attendance-${Date.now()}-${next.attendancePolls.length + 1}`;
    const responses = Object.fromEntries(
      COMMISSION_ATTENDANCE_MEMBERS.map((member) => [member.id, "pending"]),
    ) as Record<string, "pending" | "yes" | "no">;
    next.attendancePolls.push({
      id: pollId,
      dateTime,
      formatAndPlace,
      caseIds: cases.map((item) => item.id),
      sentAt: next.date,
      responses,
      manualResponseChanges: {},
    });
    const meetingDate = dateTime.slice(0, 10);
    cases.forEach((item) => {
      const target = next.cases.find((caseItem) => caseItem.id === item.id);
      if (target) target.attendanceMeetingDate = meetingDate;
    });
    syncPollParticipants(
      next.cases,
      next.attendancePolls,
      next.attendancePolls.at(-1)!,
      next.meetings,
    );
    COMMISSION_ATTENDANCE_MEMBERS.forEach((member) => {
      next.notifications.push({
        id: `${pollId}-${member.id}`,
        caseId: cases[0].id,
        recipient: member.name,
        text: `Укажите, будете ли присутствовать на заседании ${formatDateTime(dateTime)}. Формат и место проведения: ${formatAndPlace}.`,
        date: next.date,
        read: false,
        kind: "attendance-poll",
        attendancePollId: pollId,
        commissionMemberId: member.id,
      });
    });
    cases.forEach((item) => {
      const target = next.cases.find((caseItem) => caseItem.id === item.id);
      if (target?.status === "certificate_approved")
        target.status = "commission_voting";
      target?.history.push({
        date: next.date,
        actor: ROLES.work,
        title: "Направлен опрос о присутствии на заседании",
        text: `Дата и время заседания: ${formatDateTime(dateTime)}. Формат и место проведения: ${formatAndPlace}. Опрос направлен членам АК и их и.о.`,
      });
    });
    model.commit(next, "Опрос о присутствии направлен членам АК и их и.о.");
    close();
  };
  const answerAttendancePoll = (
    notificationId: string,
    response: "yes" | "no",
  ) => {
    const next = structuredClone(model.state);
    const notification = next.notifications.find(
      (item) => item.id === notificationId && item.kind === "attendance-poll",
    );
    const pollId = notification?.attendancePollId;
    const memberId = notification?.commissionMemberId;
    if (!pollId || !memberId) return;
    const poll = next.attendancePolls.find((item) => item.id === pollId);
    const member = COMMISSION_ATTENDANCE_MEMBERS.find(
      (item) => item.id === memberId,
    );
    if (!poll || !member) return;
    if (notification.read || poll.responses[memberId] !== "pending") {
      close();
      return;
    }
    poll.responses[memberId] = response;
    applyDefaultAttendanceChair(poll);
    syncPollParticipants(next.cases, next.attendancePolls, poll, next.meetings);
    advanceCasesAfterAttendancePoll(next.cases, poll, next.date);
    notification.read = true;
    poll.caseIds.forEach((caseId) => {
      const target = next.cases.find((item) => item.id === caseId);
      target?.history.push({
        date: next.date,
        actor: member.name,
        title:
          response === "yes"
            ? "Подтверждено присутствие"
            : "Отказ от участия в заседании",
        text: `Ответ на опрос о заседании ${formatDateTime(poll.dateTime)}: ${response === "yes" ? "Да" : "Нет"}.`,
      });
    });
    model.commit(
      next,
      response === "yes"
        ? "Присутствие подтверждено. Карточки обращений открыты."
        : "Отказ от участия сохранён. Карточки обращений недоступны.",
    );
    close();
  };
  const respondAttendancePollInMeeting = (
    pollId: string,
    memberId: string,
    response: "yes" | "no",
  ) => {
    const next = structuredClone(model.state);
    const poll = next.attendancePolls.find((item) => item.id === pollId);
    const member = COMMISSION_ATTENDANCE_MEMBERS.find(
      (item) => item.id === memberId,
    );
    if (!poll || !member || poll.responses[memberId] !== "pending") return;

    poll.responses[memberId] = response;
    applyDefaultAttendanceChair(poll);
    syncPollParticipants(next.cases, next.attendancePolls, poll, next.meetings);
    advanceCasesAfterAttendancePoll(next.cases, poll, next.date);
    next.notifications.forEach((notification) => {
      if (
        notification.kind === "attendance-poll" &&
        notification.attendancePollId === pollId &&
        notification.commissionMemberId === memberId
      ) {
        notification.read = true;
      }
    });
    poll.caseIds.forEach((caseId) => {
      const target = next.cases.find((item) => item.id === caseId);
      target?.history.push({
        date: next.date,
        actor: member.name,
        title:
          response === "yes"
            ? "Подтверждено присутствие"
            : "Отказ от участия в заседании",
        text: `Ответ на опрос о заседании ${formatDateTime(poll.dateTime)}: ${response === "yes" ? "Да" : "Нет"}.`,
      });
    });
    model.commit(
      next,
      response === "yes"
        ? "Присутствие подтверждено. Карточки обращений открыты."
        : "Отказ от участия сохранён. Карточки обращений недоступны.",
    );
  };
  const updateAttendanceResponse = (
    pollId: string,
    memberId: string,
    response: "yes" | "no",
  ) => {
    const member = COMMISSION_ATTENDANCE_MEMBERS.find(
      (item) => item.id === memberId,
    );
    const next = structuredClone(model.state);
    const poll = next.attendancePolls.find((item) => item.id === pollId);
    if (!poll || !member) return;
    poll.responses[memberId] = response;
    applyDefaultAttendanceChair(poll);
    poll.manualResponseChanges ??= {};
    poll.manualResponseChanges[memberId] = {
      changedBy: DEMO_USER.fullName,
      changedAt: next.date,
    };
    syncPollParticipants(next.cases, next.attendancePolls, poll, next.meetings);
    advanceCasesAfterAttendancePoll(next.cases, poll, next.date);
    next.notifications.forEach((notification) => {
      if (
        notification.attendancePollId === pollId &&
        notification.commissionMemberId === memberId
      ) {
        notification.read = true;
      }
    });
    poll.caseIds.forEach((caseId) => {
      const target = next.cases.find((item) => item.id === caseId);
      target?.history.push({
        date: next.date,
        actor: ROLES.work,
        title: "Статус присутствия отмечен рабочим органом",
        text: `${member.name}: ${response === "yes" ? "Да" : "Нет"}.`,
      });
    });
    model.commit(next, `Статус участия члена АК «${member.name}» сохранён.`);
  };
  const selectAttendanceChair = (pollId: string, memberId: string) => {
    const next = structuredClone(model.state);
    const poll = next.attendancePolls.find((item) => item.id === pollId);
    const member = COMMISSION_ATTENDANCE_MEMBERS.find(
      (item) => item.id === memberId,
    );
    if (!poll || !member || poll.responses[memberId] !== "yes") return;
    poll.chairId = memberId;
    syncPollParticipants(next.cases, next.attendancePolls, poll, next.meetings);
    model.commit(
      next,
      `${member.name} отмечен как Председатель АК/И.О. Председателя АК.`,
    );
  };
  const meetingNotificationDate = (dateTime: string) => {
    const localDate = new Date(dateTime);
    localDate.setDate(localDate.getDate() - 1);
    return localDate.toISOString().slice(0, 10);
  };

  const createMeeting = (dateTime: string, formatAndPlace: string) => {
    const next = structuredClone(model.state);
    const meetingDate = dateTime.slice(0, 10);
    next.meetings ??= [];
    const number =
      Math.max(0, ...next.meetings.map((meeting) => meeting.number)) + 1;
    const pollId = "attendance-meeting-" + Date.now();
    const responses = Object.fromEntries(
      COMMISSION_ATTENDANCE_MEMBERS.map((member) => [member.id, "pending"]),
    ) as Record<string, "pending" | "yes" | "no">;
    next.attendancePolls.push({
      id: pollId,
      dateTime,
      formatAndPlace,
      caseIds: [],
      sentAt: next.date,
      responses,
      manualResponseChanges: {},
    });
    const meeting: CommissionMeeting = {
      id: "meeting-" + Date.now(),
      number,
      dateTime,
      formatAndPlace,
      caseIds: [],
      pollId,
      agendaHtml: agendaDocumentHtml([], meetingDate),
      created: next.date,
    };
    next.meetings.push(meeting);
    const readyCases = casesEligibleForMeeting(next, dateTime);
    meeting.caseIds = readyCases.map((item) => item.id);
    meeting.agendaHtml = agendaDocumentHtml(readyCases, meetingDate);
    const poll = next.attendancePolls.find((item) => item.id === pollId)!;
    poll.caseIds = readyCases.map((item) => item.id);
    readyCases.forEach((item) => {
      const target = next.cases.find((caseItem) => caseItem.id === item.id);
      if (!target) return;
      target.attendanceMeetingDate = meetingDate;
      if (target.repeatHearingStatus === "ready") {
        target.repeatHearingStatus = "scheduled";
        target.repeatHearingMeetingId = meeting.id;
        target.history.push({
          date: next.date,
          actor: "Система",
          title: "Назначено повторное заседание",
          text:
            `Обращение включено в заседание №${number} после отложенного ` +
            `заседания №${target.repeatHearingPreviousMeetingNumber || "—"}.`,
        });
      }
      target.history.push({
        date: next.date,
        actor: ROLES.work,
        title: "Обращение включено в заседание",
        text:
          "Заседание №" +
          number +
          ": " +
          formatDateTime(dateTime) +
          ". Формат и место проведения: " +
          formatAndPlace +
          ".",
      });
    });
    COMMISSION_ATTENDANCE_MEMBERS.forEach((member) => {
      next.notifications.push({
        id: pollId + "-" + member.id,
        caseId: readyCases[0]?.id || "",
        recipient: member.name,
        recipientRole: "commission",
        text:
          "Укажите, будете ли присутствовать на заседании " +
          formatDateTime(dateTime) +
          ". Формат и место проведения: " +
          formatAndPlace +
          ".",
        date: next.date,
        read: false,
        kind: "attendance-poll",
        attendancePollId: pollId,
        commissionMemberId: member.id,
        meetingId: meeting.id,
      });
    });
    next.notifications.push({
      id: "agenda-sign-" + meeting.id,
      caseId: readyCases[0]?.id || "",
      recipient: ROLES.director,
      recipientRole: "director",
      text:
        "Подпишите повестку дня заседания №" +
        number +
        " на " +
        formatDateTime(dateTime) +
        ".",
      date: meetingNotificationDate(dateTime),
      read: false,
      kind: "agenda-sign",
      meetingId: meeting.id,
    });
    model.commit(
      next,
      "Карточка заседания создана. Опрос направлен членам АК.",
    );
    close();
  };

  const excludeCasesFromMeeting = (meetingId: string, caseIds: string[]) => {
    const next = structuredClone(model.state);
    const count = excludeCasesFromMeetingState(next, meetingId, caseIds);
    if (!count) return;
    const meeting = next.meetings!.find((item) => item.id === meetingId)!;
    const poll = next.attendancePolls.find((item) => item.id === meeting.pollId);
    if (poll) {
      syncPollParticipants(next.cases, next.attendancePolls, poll, next.meetings);
    }
    model.commit(
      next,
      count === 1
        ? "Обращение исключено из заседания, сохранено в повестке и доступно для нового заседания."
        : "Обращения исключены из заседания, сохранены в повестке и доступны для нового заседания.",
    );
  };

  const addCaseToMeeting = (meetingId: string, caseId: string) => {
    const next = structuredClone(model.state);
    const meeting = next.meetings?.find((item) => item.id === meetingId);
    const poll = meeting
      ? next.attendancePolls.find((item) => item.id === meeting.pollId)
      : undefined;
    const target = next.cases.find((item) => item.id === caseId);
    if (
      !meeting ||
      meeting.completed ||
      !poll ||
      !target ||
      !["certificate_approved", "documents_review"].includes(target.status) ||
      meeting.caseIds.includes(caseId)
    ) {
      return;
    }

    // Обращение может состоять только в одном незавершённом заседании. Если
    // оно уже было включено в другую повестку, переносим его и там обновляем
    // печатную форму — это также работает после подписания повестки.
    const previousMeetings = (next.meetings || []).filter(
      (item) =>
        item.id !== meeting.id &&
        !item.completed &&
        item.caseIds.includes(caseId),
    );
    previousMeetings.forEach((previousMeeting) => {
      rememberInactiveMeetingCase(
        previousMeeting,
        caseId,
        "transferred",
        next.date,
        meeting.id,
      );
      previousMeeting.caseIds = previousMeeting.caseIds.filter(
        (id) => id !== caseId,
      );
      const previousPoll = next.attendancePolls.find(
        (item) => item.id === previousMeeting.pollId,
      );
      if (previousPoll) {
        previousPoll.caseIds = previousPoll.caseIds.filter(
          (id) => id !== caseId,
        );
      }
      refreshMeetingAgenda(previousMeeting, next.cases);
    });

    meeting.caseIds.push(caseId);
    forgetInactiveMeetingCase(meeting, caseId);
    poll.caseIds.push(caseId);
    refreshMeetingAgenda(meeting, next.cases);
    target.excludedFromMeetingIds = (
      target.excludedFromMeetingIds || []
    ).filter((id) => id !== meeting.id);
    target.attendanceMeetingDate = meeting.dateTime.slice(0, 10);
    if (meeting.agendaSigned) {
      (meeting.statusBeforeAgenda ??= {})[caseId] = target.status;
      target.status = "commission_voting";
    }
    if (target.repeatHearingStatus === "ready") {
      target.repeatHearingStatus = "scheduled";
      target.repeatHearingMeetingId = meeting.id;
    }
    target.history.push({
      date: next.date,
      actor: ROLES.director,
      title: "Обращение добавлено в заседание",
      text:
        "Заседание №" +
        meeting.number +
        ": " +
        formatDateTime(meeting.dateTime) +
        (previousMeetings.length
          ? ". Исключено из другого заседания: " +
            previousMeetings.map((item) => "№" + item.number).join(", ") +
            "."
          : "."),
    });
    syncPollParticipants(next.cases, next.attendancePolls, poll, next.meetings);
    model.commit(next, "Обращение добавлено в заседание.");
  };

  const transferCasesToMeeting = (
    fromMeetingId: string,
    toMeetingId: string,
    caseIds: string[],
  ) => {
    const next = structuredClone(model.state);
    const fromMeeting = next.meetings?.find(
      (item) => item.id === fromMeetingId,
    );
    const toMeeting = next.meetings?.find((item) => item.id === toMeetingId);
    const fromPoll = fromMeeting
      ? next.attendancePolls.find((item) => item.id === fromMeeting.pollId)
      : undefined;
    const toPoll = toMeeting
      ? next.attendancePolls.find((item) => item.id === toMeeting.pollId)
      : undefined;
    if (
      !fromMeeting ||
      !toMeeting ||
      !fromPoll ||
      !toPoll ||
      fromMeeting.completed ||
      toMeeting.completed
    ) {
      return;
    }
    const ids = caseIds.filter((caseId) =>
      fromMeeting.caseIds.includes(caseId),
    );
    if (!ids.length) return;

    const movedIds = new Set(ids);
    ids.forEach((caseId) =>
      rememberInactiveMeetingCase(
        fromMeeting,
        caseId,
        "transferred",
        next.date,
        toMeeting.id,
      ),
    );
    fromMeeting.caseIds = fromMeeting.caseIds.filter((id) => !movedIds.has(id));
    fromPoll.caseIds = fromPoll.caseIds.filter((id) => !movedIds.has(id));
    ids.forEach((caseId) => {
      if (!toMeeting.caseIds.includes(caseId)) toMeeting.caseIds.push(caseId);
      forgetInactiveMeetingCase(toMeeting, caseId);
      if (!toPoll.caseIds.includes(caseId)) toPoll.caseIds.push(caseId);
      const target = next.cases.find((item) => item.id === caseId);
      if (!target) return;
      target.transferredFromMeetingIds = [
        ...new Set([
          ...(target.transferredFromMeetingIds || []),
          fromMeeting.id,
        ]),
      ];
      target.attendanceMeetingDate = toMeeting.dateTime.slice(0, 10);
      target.history.push({
        date: next.date,
        actor: ROLES.director,
        title: "Обращение перенесено в другое заседание",
        text:
          "Из заседания №" +
          fromMeeting.number +
          " в заседание №" +
          toMeeting.number +
          ": " +
          formatDateTime(toMeeting.dateTime) +
          ".",
      });
    });
    [fromMeeting, toMeeting].forEach((meeting) => {
      refreshMeetingAgenda(meeting, next.cases);
    });
    syncPollParticipants(
      next.cases,
      next.attendancePolls,
      fromPoll,
      next.meetings,
    );
    syncPollParticipants(
      next.cases,
      next.attendancePolls,
      toPoll,
      next.meetings,
    );
    model.commit(
      next,
      ids.length === 1
        ? "Обращение перенесено в выбранное заседание."
        : "Выбранные обращения перенесены в выбранное заседание.",
    );
  };

  const moveMeetingCase = (
    meetingId: string,
    caseId: string,
    direction: "up" | "down",
  ) => {
    const next = structuredClone(model.state);
    const meeting = next.meetings?.find((item) => item.id === meetingId);
    if (!meeting || meeting.agendaSigned) return;
    const index = meeting.caseIds.indexOf(caseId);
    const nextIndex = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || nextIndex < 0 || nextIndex >= meeting.caseIds.length)
      return;
    [meeting.caseIds[index], meeting.caseIds[nextIndex]] = [
      meeting.caseIds[nextIndex],
      meeting.caseIds[index],
    ];
    refreshMeetingAgenda(meeting, next.cases);
    model.commit(next, "Порядок пунктов повестки дня изменён.");
  };

  const signMeetingAgenda = (meetingId: string) => {
    const next = structuredClone(model.state);
    const meeting = next.meetings?.find((item) => item.id === meetingId);
    if (
      !meeting ||
      meeting.agendaSigned ||
      next.date < meetingNotificationDate(meeting.dateTime)
    ) {
      return;
    }
    refreshMeetingAgenda(meeting, next.cases);
    meeting.agendaSigned = true;
    meeting.agendaSignedAt = next.date;
    meeting.agendaCaseIds ??= [...meeting.caseIds];
    const meetingCases = meeting.caseIds
      .map((id) => next.cases.find((item) => item.id === id))
      .filter((item): item is ObjectionCase => Boolean(item));
    const poll = next.attendancePolls.find(
      (item) => item.id === meeting.pollId,
    );
    COMMISSION_ATTENDANCE_MEMBERS.filter(
      (member) => poll?.responses[member.id] === "yes",
    ).forEach((member) => {
      next.notifications.push({
        id: "agenda-signed-" + meeting.id + "-" + member.id,
        caseId: meeting.caseIds[0],
        recipient: member.name,
        recipientRole: "commission",
        text:
          "Подписана повестка дня заседания №" +
          meeting.number +
          " на " +
          formatDateTime(meeting.dateTime) +
          ".",
        date: next.date,
        read: false,
        kind: "agenda-signed",
        commissionMemberId: member.id,
        meetingId: meeting.id,
      });
    });
    meetingCases.forEach((item) => {
      if (["certificate_approved", "documents_review"].includes(item.status)) {
        (meeting.statusBeforeAgenda ??= {})[item.id] = item.status;
        item.status = "commission_voting";
        item.history.push({
          date: next.date,
          actor: "Система",
          title: "Открыто голосование членов АК",
          text: "Повестка дня подписана. Члены АК, подтвердившие присутствие, могут голосовать по обращению.",
        });
      }
      item.history.push({
        date: next.date,
        actor: ROLES.director,
        title: "Повестка дня подписана",
        text:
          "Повестка заседания №" + meeting.number + " направлена членам АК.",
      });
    });
    next.notifications.forEach((notification) => {
      if (
        notification.kind === "agenda-sign" &&
        notification.meetingId === meeting.id
      ) {
        notification.read = true;
      }
    });
    model.commit(
      next,
      "Повестка дня подписана и направлена в кабинеты членов АК.",
    );
  };

  const completeMeeting = (meetingId: string) => {
    const next = structuredClone(model.state);
    const meeting = next.meetings?.find((item) => item.id === meetingId);
    if (
      !meeting ||
      meeting.completed ||
      !meeting.agendaSigned ||
      next.date < meeting.dateTime.slice(0, 10)
    ) {
      return;
    }
    meeting.completed = true;
    meeting.completedAt = next.date;
    model.commit(
      next,
      "Заседание проведено. Нерассмотренные обращения перенесены в следующее заседание.",
    );
  };

  const openAgendaCase = (caseId: string) => {
    const target = model.state.cases.find((item) => item.id === caseId);
    if (target) openCase(target);
  };
  const previewWordDocument = (title: string, html: string) => {
    const popup = window.open("", "_blank");
    if (!popup) return;
    popup.document.title = title;
    popup.document.write(html);
    popup.document.close();
  };
  const downloadWordDocument = (name: string, html: string) =>
    downloadFile(name, html, "application/msword;charset=utf-8");

  async function upload(file?: File) {
    if (!file || !c) return;
    setDialogError("");
    if (file.size > 2 * 1024 * 1024) {
      setDialogError("Максимальный размер файла — 2 МБ");
      return;
    }
    if (!/\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i.test(file.name)) {
      setDialogError("Поддерживаются PDF, PNG, JPG, DOC(X), XLS(X), TXT");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
        reader.readAsDataURL(file);
      });
      const next = structuredClone(model.state);
      const updated = next.cases.find((item) => item.id === c.id)!;
      updated.documents.push({
        name: file.name,
        filename: file.name,
        kind: "attachment",
        text: "Приложенный материал",
        author: ROLES[model.role],
        date: next.date,
        dataUrl,
      });
      updated.history.push({
        date: next.date,
        actor: ROLES[model.role],
        title: "Добавлен материал",
        text: file.name,
      });
      model.commit(next, "Материал добавлен. Срок рассмотрения не изменён.");
      close();
    } catch (cause) {
      setDialogError(
        cause instanceof Error
          ? cause.message
          : "Недостаточно места для сохранения вложения",
      );
    } finally {
      setUploading(false);
    }
  }

  async function submitAction(action: Action, form: FormData) {
    if (!c) return;
    const selectedRequestId = (dialog?.type === "action" ? dialog.requestId : undefined) || model.route.requestId;
    if (authority && selectedRequestId) {
      form.set("requestId",selectedRequestId);
      form.set("authorityActor",actor);
    }
    if (isSubjectRole(model.role) && selectedRequestId && ["subject-response", "approve-response", "sign-response"].includes(action)) form.set("requestId", selectedRequestId);
    // In the Appeals Commission cabinet a member votes only on their own behalf.
    // The selected demo cabinet member is also enforced here, not just in the UI.
    if (action === "commission-vote" && model.role === "commission") {
      form.set("commissionMember", activeCommissionMember.id);
    }
    if (action === "start-commission-additional-request") {
      const next = applyAction(model.state, c.id, action, model.role, form);
      postponeMeetingForAdditionalRequest(
        next,
        c.id,
        String(
          form.get("reason") ||
            "Дополнительный запрос по решению Апелляционной комиссии",
        ),
      );
      model.commit(
        next,
        "Текущее заседание отложено. Обращение направлено на дополнительный запрос.",
      );
      close();
      return;
    }
    if (
      ![
        "position",
        "record-external-response",
        "fill-request-response",
        "request",
        "request-saq",
        "request-other",
        "deliver",
        "subject-response",
        "send-recommendations",
        "record-decision-project-delivery",
        "record-final-response-delivery",
        "submit-decision-project-comment",
        "record-external-decision-project-comment",
        "hearing-after-decision-project",
      ].includes(action)
    ) {
      if (action === "review-commission-documents") {
        const next = applyAction(model.state, c.id, action, model.role, form);
        const updated = next.cases.find((item) => item.id === c.id)!;
        const poll = next.attendancePolls
          .filter((item) => item.caseIds.includes(c.id))
          .at(-1);
        if (!poll || !participantsFromPoll(poll).length)
          throw new Error(
            "Для заседания нужен хотя бы один подтверждённый ответ «Да» в опросе о присутствии",
          );
        updated.members = participantsFromPoll(poll);
        model.commit(
          next,
          "Материалы изучены. Состав участников определён по опросу о присутствии.",
        );
      } else if (action === "analysis") {
        const next = applyAction(model.state, c.id, action, model.role, form);
        const updated = next.cases.find((item) => item.id === c.id)!;
        delete updated.analysisDraft;
        model.commit(next, "Справка сформирована");
      } else {
        model.perform(c.id, action, form);
      }
      return;
    }
    const files = form
      .getAll(
        ["request", "request-saq", "request-other"].includes(action)
          ? "requestAttachments"
          : action === "deliver"
            ? "conclusionFiles"
            : action === "subject-response"
              ? "subjectResponseFiles"
              : action === "send-recommendations"
                ? "recommendationFiles"
                : action === "hearing-after-decision-project"
                  ? "hearingProtocolFiles"
                  : action === "record-final-response-delivery"
                    ? "finalResponseDeliveryFiles"
                    : "responseFiles",
      )
      .filter(
        (item): item is File => item instanceof File && item.name.length > 0,
      );
    if (
      ["position", "record-external-response"].includes(action) &&
      !files.length
    )
      throw new Error("Вложите хотя бы один полученный файл");
    const previousFiles=authority ? draftAttachments(form,c.requests.find(r=>r.id===selectedRequestId)?.responseDraft?.files):[];
    if (action === "subject-response" && !authority && !files.length && !previousFiles.length)
      throw new Error("Вложите хотя бы один файл ответа");
    if (action === "hearing-after-decision-project" && !files.length)
      throw new Error("Вложите протокол заслушивания");
    if (action === "record-final-response-delivery" && !files.length)
      throw new Error("Вложите файл-подтверждение отправки");
    if (
      action === "deliver" &&
      ["Возражение на уведомление", "Возражение на уведомления"].includes(
        (c.appealType || "").trim(),
      ) &&
      !files.length
    )
      throw new Error("Вложите хотя бы один файл заключения");
    if (action === "hearing-after-decision-project")
      form.set("hearingProtocolAttached", "on");
    const attached = await readActionAttachments(files);
    if (action === "send-recommendations" && !files.length && form.has("keepRecommendationFile")) {
      const saved = c.recommendationDraft?.attachment;
      if (!saved) throw Error("Вложение не найдено. Откройте рекомендацию повторно.");
      attached.push({file:new File([],saved.name),dataUrl:saved.dataUrl});
    }
    for(const file of previousFiles) attached.push({file:new File([],file.name),dataUrl:file.dataUrl});
    const responseRequestIdBeforeAction =
      action === "fill-request-response"
        ? (authority && selectedRequestId) || c.requests.find(
            (request) =>
              !request.responded &&
              request.template !== "other" &&
              ((model.role !== "dvga" && model.role !== "kvga") ||
                (model.role === "kvga"
                  ? request.recipient.toUpperCase().includes("КВГА")
                  : request.recipient.toUpperCase().includes("ДВГА"))),
          )?.id
        : action === "subject-response"
          ? String(form.get("requestId") || "") || c.requests.find(
              (request) =>
                request.template === "other" &&
                (isSubjectRole(model.role) ? isSubjectRequest(c, request, model.role) : request.saqRecipient === model.role) &&
                Boolean(request.sent) &&
                !request.responded,
            )?.id
          : action === "record-external-response"
            ? String(form.get("externalRequestId") || "")
            : action === "position"
              ? c.requests.find(
                  (request) =>
                    request.template === "other" && !request.confirmed,
                )?.id ||
                c.requests.find(
                  (request) => request.responded && !request.confirmed,
                )?.id ||
                c.requests.find(
                  (request) =>
                    !request.responded && request.template === "other",
                )?.id
              : undefined;
    const next = applyAction(model.state, c.id, action, model.role, form);
    const updated = next.cases.find((item) => item.id === c.id)!;
    if (
      action === "hearing-after-decision-project" &&
      ((updated.appealType || "").trim().startsWith("Жалоба") ||
        (updated.appealType || "").trim() === "Заявление")
    ) {
      const hearingOutcome = String(form.get("hearingOutcome") || "");
      if (
        hearingOutcome === "additional-request" ||
        hearingOutcome === "without-request"
      ) {
        const hasNewArguments =
          String(form.get("hearingArgumentsPresence") || "") === "yes";
        postponeMeetingForAdditionalRequest(
          next,
          c.id,
          String(
            form.get(
              hearingOutcome === "additional-request"
                ? "additionalRequestReason"
                : "noRequestReason",
            ) || "Новые доводы представлены на заслушивании",
          ),
          hearingOutcome === "additional-request"
            ? "направлением дополнительного запроса после заслушивания"
            : hasNewArguments
              ? "представлением новых доводов после заслушивания"
              : "необходимостью дополнительного анализа после заслушивания",
        );
      }
    }
    if (["request", "request-saq", "request-other"].includes(action))
      delete updated.requestDrafts?.[action as RequestDraftKind];
    const responseRequestId = [
      "request",
      "request-saq",
      "request-other",
    ].includes(action)
      ? updated.requests.at(-1)?.id
      : responseRequestIdBeforeAction;
    const recommendationId =
      action === "send-recommendations"
        ? next.recommendations.at(-1)?.id
        : undefined;
    const recommendationActivityId =
      action === "send-recommendations"
        ? next.recommendations.at(-1)?.activity?.at(-1)?.id
        : undefined;
    if (action === "submit-decision-project-comment" && updated.decisionProjectRouting?.commentDraft) {
      updated.decisionProjectRouting.commentDraft.attachments = attached.map(({ file, dataUrl }) => ({ name: file.name, dataUrl }));
    }
    if (attached.length && action !== "submit-decision-project-comment") {
      updated.documents.push(
        ...attached.map(({ file, dataUrl }) => ({
          name: file.name,
          filename: file.name,
          kind: ["request", "request-saq", "request-other"].includes(action)
            ? "request-attachment"
            : action === "deliver"
              ? "conclusion"
              : action === "fill-request-response"
                ? "authority-response-attachment"
                : action === "subject-response"
                  ? "subject-response-attachment"
                  : action === "send-recommendations"
                    ? "recommendation-attachment"
                    : action === "hearing-after-decision-project"
                      ? "hearing-protocol-attachment"
                      : action === "record-decision-project-delivery"
                        ? "decision-project-delivery-attachment"
                        : action === "record-final-response-delivery"
                          ? "motivated-response-delivery-attachment"
                          : [
                                "submit-decision-project-comment",
                                "record-external-decision-project-comment",
                              ].includes(action)
                            ? "decision-project-comment-attachment"
                            : "response-attachment",
          text: ["request", "request-saq", "request-other"].includes(action)
            ? action === "request-other"
              ? "Документ по запросу, направленному через другую систему"
              : "Приложение исполнителя рабочего органа к запросу"
            : action === "deliver"
              ? "Заключение по обращению"
              : action === "fill-request-response"
                ? "Подтверждающий документ ДВГА/КВГА"
                : action === "subject-response"
                  ? authority ? "Приложение к ответу на запрос в SAQ" : "Ответ Объекта на запрос"
                  : action === "send-recommendations"
                    ? "Вложение к рекомендации"
                    : action === "hearing-after-decision-project"
                      ? "Протокол заслушивания"
                      : action === "record-decision-project-delivery"
                        ? "Подтверждение направления проекта решения"
                        : action === "record-final-response-delivery"
                          ? "Подтверждение направления мотивированного ответа"
                          : [
                                "submit-decision-project-comment",
                                "record-external-decision-project-comment",
                              ].includes(action)
                            ? "Вложение к замечанию на проект решения"
                            : "Полученный ответ на запрос",
          author: ROLES[model.role],
          date: next.date,
          dataUrl,
          requestId: responseRequestId,
          recommendationId,
          recommendationActivityId,
        })),
      );
      updated.history.push({
        date: next.date,
        actor: ROLES[model.role],
        title: ["request", "request-saq", "request-other"].includes(action)
          ? action === "request-other"
            ? "Вложены документы к запросу через другую систему"
            : "Вложены приложения к запросу"
          : action === "deliver"
            ? "Вложено заключение по обращению"
            : action === "fill-request-response"
              ? "Вложены документы ДВГА/КВГА"
              : action === "subject-response"
                ? authority ? "Добавлены приложения к ответу на запрос в SAQ" : "Вложен ответ Объекта"
                : action === "send-recommendations"
                  ? "Вложен файл к рекомендации"
                  : action === "hearing-after-decision-project"
                    ? "Вложен протокол заслушивания"
                    : action === "record-decision-project-delivery"
                      ? "Вложено подтверждение направления проекта решения"
                      : action === "record-final-response-delivery"
                        ? "Вложено подтверждение направления мотивированного ответа"
                        : [
                              "submit-decision-project-comment",
                              "record-external-decision-project-comment",
                            ].includes(action)
                          ? "Вложен файл к замечанию на проект решения"
                          : "Вложены полученные файлы",
        text: attached.map(({ file }) => file.name).join(", "),
      });
    }
    if(authority && selectedRequestId && (action==="subject-response" || action==="fill-request-response")) {
      const prepared=updated.requests.find(r=>r.id===selectedRequestId);
      await model.commitAuthority(next,prepared?.responseApproved?"Ответ направлен на подписание":"Ответ направлен на согласование");
      return;
    }
    model.commit(
      next,
      ["request", "request-saq", "request-other"].includes(action)
        ? attached.length
          ? action === "request-other"
            ? "Запрос через другую систему и документы сохранены"
            : "Запрос и приложения сохранены"
          : action === "request-other"
            ? "Направление запроса через другую систему зафиксировано"
            : "Запрос сохранён"
        : action === "fill-request-response"
          ? "Ответ ДВГА/КВГА и вложения сохранены"
          : action === "subject-response"
            ? "Ответ подготовлен и направлен на согласование"
            : action === "deliver"
              ? "Заключение по обращению вложено"
              : action === "send-recommendations"
                ? attached.length
                  ? "Рекомендация и вложение сохранены"
                  : "Рекомендация сохранена"
                : action === "hearing-after-decision-project"
                  ? updated.status === "accepted"
                    ? "Протокол заслушивания вложен. Обращение возвращено на этап «Запрос»"
                    : updated.status === "materials"
                      ? "Протокол заслушивания вложен. Обращение возвращено на этап «Анализ»"
                      : "Протокол заслушивания вложен. Переход к мотивированному ответу выполнен"
                  : action === "record-external-response"
                    ? "Ответ другого органа и вложения сохранены"
                    : action === "record-decision-project-delivery"
                      ? attached.length
                        ? "Направление проекта решения и подтверждающий файл сохранены"
                        : "Направление проекта решения зафиксировано"
                      : action === "record-final-response-delivery"
                        ? "Направление мотивированного ответа и подтверждающий файл сохранены"
                        : [
                              "submit-decision-project-comment",
                              "record-external-decision-project-comment",
                            ].includes(action)
                          ? attached.length
                            ? "Замечание к проекту решения и вложения сохранены"
                            : "Замечание к проекту решения сохранено"
                          : "Полученный ответ и вложения сохранены",
    );
  }

  async function submitRecommendationResponse(
    recommendationId: string,
    answer: string,
    executionResult: string,
    files: File[],
  ) {
    const allowedFile = /\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i;
    for (const file of files) {
      if (file.size > 2 * 1024 * 1024)
        throw new Error(`Файл «${file.name}» превышает 2 МБ`);
      if (!allowedFile.test(file.name))
        throw new Error("Поддерживаются PDF, PNG, JPG, DOC(X), XLS(X), TXT");
    }
    const attached = await Promise.all(
      files.map(
        (file) =>
          new Promise<{ file: File; dataUrl: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({ file, dataUrl: String(reader.result) });
            reader.onerror = () =>
              reject(new Error("Не удалось прочитать файл"));
            reader.readAsDataURL(file);
          }),
      ),
    );
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    if (!recommendation) throw new Error("Рекомендация не найдена");
    if (routedRole(recommendation)) throw Error("Ответ направляется после подписания в кабинете получателя.");
    if (
      model.role !== "demo-superuser" &&
      recommendationRecipientRole(recommendation) !== model.role
    )
      throw new Error("Ответ может направить только адресат рекомендации");
    if (recommendation.channel === "external")
      throw new Error(
        "Ответ по внешней рекомендации фиксируется вне кабинета SAQ",
      );
    if (!["sent", "returned"].includes(recommendation.status))
      throw new Error("Ответ по этой рекомендации уже направлен");
    recommendation.answer = answer;
    recommendation.executionResult = executionResult;
    recommendation.status = "answered";
    recommendation.answeredAt = next.date;
    recommendation.revisionDueDate = undefined;
    recommendation.responseVersion = (recommendation.responseVersion || 0) + 1;
    const responseActivityId = addRecommendationActivity(recommendation, {
      date: next.date,
      actor: ROLES[model.role],
      type: "response",
      title:
        recommendation.responseVersion > 1
          ? `Повторное исполнение № ${recommendation.responseVersion}`
          : "Исполнение рекомендации направлено",
      text: answer,
      executionResult,
    });
    const caseItem = next.cases.find(
      (item) => item.id === recommendation.caseId,
    );
    if (!caseItem) throw new Error("Обращение не найдено");
    if (attached.length) {
      caseItem.documents.push(
        ...attached.map(({ file, dataUrl }) => ({
          name: file.name,
          filename: file.name,
          kind: "recommendation-response-attachment",
          text: "Вложение к ответу на рекомендацию",
          author: ROLES[model.role],
          date: next.date,
          dataUrl,
          recommendationId,
          recommendationActivityId: responseActivityId,
        })),
      );
    }
    caseItem.history.push({
      date: next.date,
      actor: ROLES[model.role],
      title: "Направлен ответ на рекомендацию",
      text: executionResult,
    });
    notifyDavgaRecommendationResponse(next, recommendation);
    model.commit(
      next,
      attached.length
        ? "Ответ на рекомендацию и вложения направлены рабочему органу"
        : "Ответ на рекомендацию направлен рабочему органу",
    );
  }

  async function recordExternalRecommendationResponse(
    recommendationId: string,
    responseDate: string,
    responseRegistrationNumber: string,
    answer: string,
    executionResult: string,
    files: File[],
  ) {
    if (!["demo-superuser", "work"].includes(model.role))
      throw new Error("Ответ по внешней рекомендации фиксирует рабочий орган");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(responseDate))
      throw new Error("Укажите дату поступления ответа");
    if (!responseRegistrationNumber.trim())
      throw new Error("Укажите номер входящего документа");
    if (!answer.trim() || !executionResult.trim())
      throw new Error("Заполните результат и текст исполнения");
    const allowedFile = /\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i;
    for (const file of files) {
      if (file.size > 2 * 1024 * 1024)
        throw new Error(`Файл «${file.name}» превышает 2 МБ`);
      if (!allowedFile.test(file.name))
        throw new Error("Поддерживаются PDF, PNG, JPG, DOC(X), XLS(X), TXT");
    }
    const attached = await Promise.all(
      files.map(
        (file) =>
          new Promise<{ file: File; dataUrl: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({ file, dataUrl: String(reader.result) });
            reader.onerror = () =>
              reject(new Error("Не удалось прочитать файл"));
            reader.readAsDataURL(file);
          }),
      ),
    );
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    if (!recommendation || recommendation.channel !== "external")
      throw new Error("Внешняя рекомендация не найдена");
    if (!["sent", "returned"].includes(recommendation.status))
      throw new Error("Ответ по этой рекомендации уже зафиксирован");
    recommendation.answer = answer.trim();
    recommendation.executionResult = executionResult;
    recommendation.status = "answered";
    recommendation.answeredAt = responseDate;
    recommendation.responseReceivedAt = responseDate;
    recommendation.responseRegistrationNumber =
      responseRegistrationNumber.trim();
    recommendation.revisionDueDate = undefined;
    recommendation.responseVersion = (recommendation.responseVersion || 0) + 1;
    const responseActivityId = addRecommendationActivity(recommendation, {
      date: responseDate,
      actor: ROLES[model.role],
      type: "response",
      title:
        recommendation.responseVersion > 1
          ? `Повторное исполнение № ${recommendation.responseVersion} зафиксировано`
          : "Исполнение рекомендации зафиксировано",
      text: `Входящий № ${recommendation.responseRegistrationNumber}. ${recommendation.answer}`,
      executionResult,
    });
    const caseItem = next.cases.find(
      (item) => item.id === recommendation.caseId,
    );
    if (!caseItem) throw new Error("Обращение не найдено");
    if (attached.length) {
      caseItem.documents.push(
        ...attached.map(({ file, dataUrl }) => ({
          name: file.name,
          filename: file.name,
          kind: "recommendation-response-attachment",
          text: "Вложение к ответу на рекомендацию, полученному через другую систему",
          author: ROLES[model.role],
          date: responseDate,
          dataUrl,
          recommendationId,
          recommendationActivityId: responseActivityId,
        })),
      );
    }
    caseItem.history.push({
      date: responseDate,
      actor: ROLES[model.role],
      title: "Ответ на рекомендацию зафиксирован через другую систему",
      text: `Входящий № ${recommendation.responseRegistrationNumber}. ${executionResult}`,
    });
    notifyDavgaRecommendationResponse(next, recommendation, true);
    model.commit(
      next,
      attached.length
        ? "Ответ по внешней рекомендации и вложения зафиксированы"
        : "Ответ по внешней рекомендации зафиксирован",
    );
  }

  async function returnExternalRecommendationForRevision(
    recommendationId: string,
    revisionDueDate: string,
    reason: string,
    sentAt: string,
    registrationNumber: string,
    files: File[],
  ) {
    if (!["demo-superuser", "work"].includes(model.role))
      throw new Error("Вернуть ответ на доработку может только рабочий орган");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(revisionDueDate))
      throw new Error("Укажите срок исполнения доработки");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sentAt))
      throw new Error("Укажите дату исходящего документа");
    if (!registrationNumber.trim())
      throw new Error("Укажите номер исходящего документа");
    if (revisionDueDate < sentAt)
      throw new Error(
        "Новый срок исполнения не может быть раньше даты направления",
      );
    if (!reason.trim() && !files.length)
      throw new Error("Укажите причину возврата или вложите файл");
    const allowedFile = /\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i;
    for (const file of files) {
      if (file.size > 2 * 1024 * 1024)
        throw new Error(`Файл «${file.name}» превышает 2 МБ`);
      if (!allowedFile.test(file.name))
        throw new Error("Поддерживаются PDF, PNG, JPG, DOC(X), XLS(X), TXT");
    }
    const attached = await Promise.all(
      files.map(
        (file) =>
          new Promise<{ file: File; dataUrl: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({ file, dataUrl: String(reader.result) });
            reader.onerror = () =>
              reject(new Error("Не удалось прочитать файл"));
            reader.readAsDataURL(file);
          }),
      ),
    );
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    if (
      !recommendation ||
      recommendation.channel !== "external" ||
      recommendation.status !== "answered"
    )
      throw new Error("Нет ответа на внешнюю рекомендацию для возврата");
    recommendation.status = "returned";
    recommendation.reviewDecision = "return";
    recommendation.returnReason = reason.trim();
    recommendation.revisionDueDate = revisionDueDate;
    recommendation.dueDate = revisionDueDate;
    recommendation.returnedAt = sentAt;
    recommendation.returnSentAt = sentAt;
    recommendation.returnRegistrationNumber = registrationNumber.trim();
    const returnActivityId = addRecommendationActivity(recommendation, {
      date: sentAt,
      actor: ROLES[model.role],
      type: "return",
      title: "Исполнение возвращено на доработку через другую систему",
      text: `Исходящий № ${recommendation.returnRegistrationNumber}. ${reason.trim() || "Причина указана во вложении."}`,
      dueDate: revisionDueDate,
    });
    const caseItem = next.cases.find(
      (item) => item.id === recommendation.caseId,
    );
    if (!caseItem) throw new Error("Обращение не найдено");
    if (attached.length) {
      caseItem.documents.push(
        ...attached.map(({ file, dataUrl }) => ({
          name: file.name,
          filename: file.name,
          kind: "recommendation-return-attachment",
          text: "Вложение к возврату рекомендации на доработку через другую систему",
          author: ROLES[model.role],
          date: sentAt,
          dataUrl,
          recommendationId,
          recommendationActivityId: returnActivityId,
        })),
      );
    }
    caseItem.history.push({
      date: sentAt,
      actor: ROLES[model.role],
      title:
        "Исполнение рекомендации возвращено на доработку через другую систему",
      text: `Исходящий № ${recommendation.returnRegistrationNumber}. Новый срок: ${revisionDueDate}.`,
    });
    model.commit(next, "Возврат по внешней рекомендации зафиксирован");
  }

  function acceptRecommendationResponse(recommendationId: string) {
    if (!["demo-superuser", "work"].includes(model.role))
      throw new Error("Принять ответ может только рабочий орган");
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    if (!recommendation || recommendation.status !== "answered")
      throw new Error("Нет ответа на рекомендацию для принятия");
    const caseItem = next.cases.find(
      (item) => item.id === recommendation.caseId,
    );
    if (!caseItem) throw new Error("Обращение не найдено");
    recommendation.status = "acceptance_approval";
    recommendation.reviewDecision = "accept";
    addRecommendationActivity(recommendation, {
      date: next.date,
      actor: ROLES[model.role],
      type: "acceptance",
      title: "Принятие исполнения направлено на согласование",
      text: `Рабочий орган предлагает принять исполнение: ${recommendation.executionResult || "—"}`,
    });
    caseItem.history.push({
      date: next.date,
      actor: ROLES[model.role],
      title: "Исполнение рекомендации направлено на согласование",
      text: `Рабочий орган предлагает принять исполнение: ${recommendation.executionResult || "—"}`,
    });
    next.notifications.push({
      id: `recommendation-acceptance-${recommendation.caseId}-${next.notifications.length + 1}`,
      recommendationId,
      caseId: recommendation.caseId,
      recipient: ROLES.deputy,
      recipientRole: "deputy",
      date: next.date,
      read: false,
      kind: "recommendation-response",
      text: `Согласуйте принятие исполнения рекомендации по обращению №${recommendation.caseReference}.`,
    });
    model.commit(next, "Принятие исполнения направлено на согласование");
  }

  async function returnRecommendationForRevision(
    recommendationId: string,
    revisionDueDate: string,
    reason: string,
    files: File[],
  ) {
    if (!["demo-superuser", "work"].includes(model.role))
      throw new Error("Вернуть ответ на доработку может только рабочий орган");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(revisionDueDate))
      throw new Error("Укажите срок исполнения доработки");
    if (revisionDueDate < model.state.date)
      throw new Error("Срок исполнения доработки не может быть в прошлом");
    if (!reason.trim() && !files.length)
      throw new Error("Укажите причину возврата или вложите файл");
    const allowedFile = /\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i;
    for (const file of files) {
      if (file.size > 2 * 1024 * 1024)
        throw new Error(`Файл «${file.name}» превышает 2 МБ`);
      if (!allowedFile.test(file.name))
        throw new Error("Поддерживаются PDF, PNG, JPG, DOC(X), XLS(X), TXT");
    }
    const attached = await Promise.all(
      files.map(
        (file) =>
          new Promise<{ file: File; dataUrl: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({ file, dataUrl: String(reader.result) });
            reader.onerror = () =>
              reject(new Error("Не удалось прочитать файл"));
            reader.readAsDataURL(file);
          }),
      ),
    );
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    if (!recommendation || recommendation.status !== "answered")
      throw new Error("Нет ответа на рекомендацию для возврата");
    if (recommendation.channel === "external")
      throw new Error(
        "Возврат по внешней рекомендации фиксируется отдельным действием",
      );
    const caseItem = next.cases.find(item=>item.id===recommendation.caseId);
    if(!caseItem)throw Error("Обращение не найдено");
    recommendation.status = "return_approval";
    recommendation.reviewDecision = "return";
    const returnActivityId = addRecommendationActivity(recommendation, {
      date: next.date, actor:ROLES[model.role], type:"returnDraft",
      title:"Проект возврата направлен на согласование",
      text:reason.trim() || "Причина возврата указана в приложении.",
      dueDate:revisionDueDate,
      letter:returnLetter(caseItem,recommendation,reason,revisionDueDate)
    });
    if (attached.length) {
      caseItem.documents.push(
        ...attached.map(({ file, dataUrl }) => ({
          name: file.name,
          filename: file.name,
          kind: "recommendation-return-attachment",
          text: "Вложение к возврату рекомендации на доработку",
          author: ROLES[model.role],
          date: next.date,
          dataUrl,
          recommendationId,
          recommendationActivityId: returnActivityId,
        })),
      );
    }
    caseItem.history.push({
      date: next.date,
      actor: ROLES[model.role],
      title: "Возврат исполнения рекомендации направлен на согласование",
      text: `${reason.trim() || "Причина указана во вложении."} Срок исполнения доработки: ${revisionDueDate}.`,
    });
    next.notifications.push({
      id: `recommendation-return-${caseItem.id}-${next.notifications.length + 1}`,
      recommendationId,
      caseId: caseItem.id,
      recipient: ROLES.deputy,
      recipientRole: "deputy",
      date: next.date,
      read: false,
      kind: "recommendation-response",
      text: `Согласуйте возврат исполнения рекомендации по обращению №${recommendation.caseReference}.`,
    });
    model.commit(next, "Возврат исполнения направлен на согласование");
  }

  function completeRecommendationAcceptance(next: DemoState, recommendation: CaseRecommendation, caseItem: ObjectionCase) {
    const recipientRole = recommendationRecipientRole(recommendation);
    recommendation.status = "executed";
    recommendation.executedAt = next.date;
    addRecommendationActivity(recommendation, {
      date: next.date,
      actor: ROLES[model.role],
      type: "executed",
      title: "Исполнение рекомендации принято",
      text: `Исполнение подтверждено: ${recommendation.executionResult || "—"}`,
    });
    caseItem.history.push({
      date: next.date,
      actor: ROLES[model.role],
      title: "Исполнение рекомендации принято",
      text: `Исполнение подтверждено: ${recommendation.executionResult || "—"}`,
    });
    const routing=recommendation.routing;
    if(routing){
      for(const id of new Set([routing.executor, routing.owner, responsible(recommendation),routing.signedBy])){
        if(id)next.notifications.push({
          id:"rec-done-"+recommendation.id+"-"+id,caseId:caseItem.id,recommendationId:recommendation.id,
          recipientRole,recipient:staffLabel(id),kvgaActor:id,authorityInfo:true,date:next.date,read:false,kind:"recommendation",
          text:"ДАВГА принял исполнение рекомендации по обращению № "+recommendation.caseReference+"."
        });
      }
    }else if (recipientRole)
      next.notifications.push({
        id: `recommendation-executed-${caseItem.id}-${next.notifications.length + 1}`,
        caseId: caseItem.id,
        recipient: recommendation.recipient,
        recipientRole,
        date: next.date,
        read: false,
        kind: "recommendation",
        text: `Исполнение рекомендации по обращению №${recommendation.caseReference} принято.`,
      });
    model.commit(next, "Принятие исполнения согласовано");
  }

  function returnDavgaRecommendationDraft(id: string, reason: string) {
    const next = returnDavgaDraft(model.state, id, model.role, reason);
    model.commit(next, "Документ возвращён рабочему органу на доработку");
  }

  function recallRecommendationDraft(id: string) {
    const next = recallDavgaRecommendation(model.state, id, model.role);
    model.commit(next, "Рекомендация отозвана и сохранена как черновик");
  }

  async function resubmitDavgaRecommendationDraft(id: string, data: { text: string; dueDate: string; recipientRole?: import("../../types").Role; keep: number[]; files: File[] }) {
    const files = await readActionAttachments(data.files);
    const next = resubmitDavgaDraft(model.state, id, model.role, { ...data, files: files.map(({file, dataUrl}) => ({name:file.name, dataUrl})) });
    model.commit(next, "Доработанный документ направлен на согласование");
  }

  function approveRecommendation(recommendationId: string) {
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    const directorApproval = recommendation?.status === "acceptance_director_approval" || recommendation?.status === "acceptance_signature";
    if (model.role !== "demo-superuser" && model.role !== (directorApproval ? "director" : "deputy"))
      throw new Error("Согласование недоступно для вашей роли.");
    if (directorApproval && recommendation) {
      const caseItem = next.cases.find((item) => item.id === recommendation.caseId);
      if (!caseItem) throw new Error("Обращение не найдено");
      completeRecommendationAcceptance(next, recommendation, caseItem);
      return;
    }
    const nextStatus =
      recommendation?.status === "approval"
        ? "signature"
        : recommendation?.status === "acceptance_approval"
          ? "acceptance_director_approval"
          : recommendation?.status === "return_approval"
            ? "return_signature"
            : undefined;
    if (!recommendation || !nextStatus)
      throw new Error("Нет рекомендации для согласования");
    const approvedTitle=nextStatus==="return_signature" ? "Возврат на доработку согласован" :
      nextStatus==="acceptance_director_approval" ? "Принятие исполнения согласовано" : "Рекомендация согласована";
    recommendation.status = nextStatus;
    addRecommendationActivity(recommendation, {
      date: next.date,
      actor: ROLES[model.role],
      type: "approved",
      title: approvedTitle,
      text: nextStatus === "acceptance_director_approval" ? "Направлено директору ДАВГА на согласование." : "Направлено директору ДАВГА для подписания.",
    });
    const caseItem = next.cases.find(
      (item) => item.id === recommendation.caseId,
    );
    caseItem?.history.push({
      date: next.date,
      actor: ROLES[model.role],
      title: approvedTitle,
      text: nextStatus === "acceptance_director_approval" ? "Документ направлен директору ДАВГА на согласование." : "Документ направлен директору ДАВГА для подписания.",
    });
    next.notifications.push({
      id: `recommendation-sign-${recommendation.caseId}-${next.notifications.length + 1}`,
      recommendationId,
      caseId: recommendation.caseId,
      recipient: ROLES.director,
      recipientRole: "director",
      date: next.date,
      read: false,
      kind: "recommendation",
      text: nextStatus === "acceptance_director_approval" ? `Согласуйте принятие исполнения рекомендации по обращению №${recommendation.caseReference}.` : `Подпишите рекомендацию или решение по её исполнению для обращения №${recommendation.caseReference}.`,
    });
    model.commit(next, approvedTitle + (nextStatus === "acceptance_director_approval" ? ". Направлено директору на согласование." : ". Документ направлен на подписание."));

  }

  function signRecommendation(recommendationId: string) {
    if (!["demo-superuser", "director"].includes(model.role))
      throw new Error("Подписать рекомендацию может только директор ДАВГА");
    const next = structuredClone(model.state);
    const recommendation = next.recommendations.find(
      (item) => item.id === recommendationId,
    );
    if (
      !recommendation ||
      !["signature", "return_signature"].includes(
        recommendation.status,
      )
    )
      throw new Error("Нет рекомендации для подписания");
    const caseItem = next.cases.find(
      (item) => item.id === recommendation.caseId,
    );
    if (!caseItem) throw new Error("Обращение не найдено");
    const recipientRole = recommendationRecipientRole(recommendation);
    const routed=routedRole(recommendation);

    if (recommendation.status === "signature") {
      recommendation.status = "sent";
      recommendation.sentAt = next.date;
      assignOutgoingNumber(caseItem,recommendation,next.date,next.recommendations.filter(r=>r.caseId===recommendation.caseId).indexOf(recommendation)+1);
      addRecommendationActivity(recommendation, {
        date: next.date,
        actor: ROLES[model.role],
        type: "signed",
        title: "Рекомендация подписана и направлена",
        text: `Направлена в ${recommendation.recipient}.`,
      });
      caseItem.history.push({
        date: next.date,
        actor: ROLES[model.role],
        title: "Рекомендация подписана и направлена",
        text: `Направлена в ${recommendation.recipient}.`,
      });
      if (recipientRole && !routed)
        next.notifications.push({
          id: `recommendation-delivery-${caseItem.id}-${next.notifications.length + 1}`,
          recommendationId,
          caseId: caseItem.id,
          recipient: recommendation.recipient,
          recipientRole,
          date: next.date,
          read: false,
          kind: "recommendation",
          text: `В ваш кабинет направлена рекомендация по обращению №${recommendation.caseReference}. Срок исполнения — ${recommendation.dueDate}.`,
        });
      model.commit(next, "Рекомендация подписана и направлена получателю");
      return;
    }
    if (recommendation.status === "return_signature") {
      const number = registerReturn(caseItem, recommendation, next.date);
      caseItem.history.push({
        date: next.date,
        actor: ROLES[model.role],
        title: "Исполнение рекомендации возвращено на доработку",
        text: `${recommendation.returnReason || "Причина указана во вложении."} Срок: ${recommendation.revisionDueDate}.`,
      });
      if (recipientRole && !routed)
        next.notifications.push({
          id: `recommendation-revision-${caseItem.id}-${next.notifications.length + 1}`,
          recommendationId,
          caseId: caseItem.id,
          recipient: recommendation.recipient,
          recipientRole,
          date: next.date,
          read: false,
          kind: "recommendation",
          text: `Исполнение рекомендации возвращено на доработку. Причина: ${recommendation.returnReason || "указана во вложении"}. Новый срок — ${recommendation.revisionDueDate}.`,
        });
      model.commit(
        next,
        "Письмо о возврате зарегистрировано под № " + number + " и направлено получателю",
      );
      return;
    }

  }

  async function saveRecommendationDraft(caseId: string, form: FormData) {
    if (model.role !== "work" && model.role !== "demo-superuser")
      throw Error("Сохранить проект рекомендации может только исполнитель рабочего органа.");
    const values: Record<string,string> = {};
    for (const [key, value] of form) {
      if (key.startsWith("recommendation") && typeof value === "string") values[key]=value;
    }
    const file = form.get("recommendationFiles");
    const [upload] = await readActionAttachments(file instanceof File && file.name ? [file] : []);
    const next = structuredClone(model.state);
    const item = next.cases.find(entry=>entry.id===caseId);
    if (!item) throw Error("Обращение не найдено");
    const attachment = upload ? {name:upload.file.name, dataUrl:upload.dataUrl}
      : form.has("keepRecommendationFile") ? item.recommendationDraft?.attachment : undefined;
    item.recommendationDraft = {values, attachment, savedAt:next.date};
    try {
      model.commit(next, "");
    } catch (error) {
      if (error instanceof DOMException && error.name === "QuotaExceededError")
        throw Error("Недостаточно места для сохранения черновика. Уменьшите размер вложения.");
      throw error;
    }
  }

  function saveRequestDraft(
    caseId: string,
    action: RequestDraftKind,
    form: FormData,
  ) {
    const values: Record<string, string> = {};
    form.forEach((value, name) => {
      if (typeof value === "string") values[name] = value;
    });
    const next = structuredClone(model.state);
    const updated = next.cases.find((item) => item.id === caseId);
    if (!updated) throw new Error("Обращение не найдено");
    updated.requestDrafts ??= {};
    updated.requestDrafts[action] = { values, savedAt: next.date };
    model.commit(next, "Проект запроса сохранён");
  }

  async function saveResponseDraft(caseId: string, form: FormData) {
    const next = structuredClone(model.state);
    const target = next.cases.find(item => item.id === caseId);
    if (!target) throw new Error("Обращение не найдено");
    const selected=dialog?.type==="action"?dialog.requestId:undefined;
    const request = target.requests.find(item => (!authority || item.id===selected) && !item.cancelled && (authority||item.template!=="other") && !item.responded && item.sent && /ДВГА|КВГА/.test(item.recipient) && (model.role === "demo-superuser" || (model.role === "dvga" || model.role === "kvga") && item.recipient.includes(model.role === "kvga" ? "КВГА" : "ДВГА")));
    if (!request) throw new Error("Нет доступного запроса для сохранения черновика");
    if(authority) checkResponse(request,actor,request.template==="other"?"subject-response":"fill-request-response",true);
    const files=draftAttachments(form,request.responseDraft?.files);
    if(distribution(request)) for(const file of form.getAll(request.template==="other"?"subjectResponseFiles":"responseFiles")){
      if(!(file instanceof File)||!file.name) continue;
      if(file.size>2*1024*1024 || !/\.(pdf|png|jpe?g|docx?|xlsx?|txt)$/i.test(file.name)) throw Error("Проверьте формат и размер файла «"+file.name+"». Допускается до 2 МБ.");
      const dataUrl=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result));
        reader.onerror=()=>reject(Error("Не удалось прочитать файл."));
        reader.readAsDataURL(file);
      });
      files.push({name:file.name,dataUrl});
    }
    request.responseDraft = { files,values: Object.fromEntries([...form.entries()].filter(([name, value]) => typeof value === "string" && /^authority(Finding|Response)/u.test(name)).map(([name,value]) => [name,String(value)])), savedAt: next.date };
    if(request.template==="other") {
      const values=request.responseDraft.values;
      values.responseText=String(form.get("responseText")||"");
      values.kvSigner=String(form.get("kvSigner")||"");
      values.approvers=form.getAll("kvApprover").join(",");
    }
    if(request.dvga) logAuthority(request,actor,next.date,"Сохранён черновик ответа. Приложений — "+files.length+".");
    await model.commitAuthority(next, "Черновик ответа сохранён");
  }

  function saveAnalysisDraft(caseId: string, form: FormData) {
    const values: Record<string, string> = {};
    form.forEach((value, name) => {
      if (typeof value === "string") values[name] = value;
    });
    const next = structuredClone(model.state);
    const updated = next.cases.find((item) => item.id === caseId);
    if (!updated) throw new Error("Обращение не найдено");
    updated.analysisDraft = { values, savedAt: next.date };
    model.commit(next, "Черновик справки сохранён");
  }

  return (
    <AppShell
      route={model.route}
      date={model.state.date}
      role={model.role}
      assignmentCount={assignments.length}
      unreadNotifications={
        notifications.filter(
          (notification) =>
            !notification.read &&
            (model.role === "commission"
              ? notification.commissionMemberId === activeCommissionMember.id
              : notification.recipientRole
                ? notification.recipientRole === model.role
                : notification.kind !== "attendance-poll" &&
                  notification.kind !== "agenda-signed"),
        ).length
      }
      staffControl={authority && <AuthorityStaff role={authority} actor={actor} onSelect={id=>{
        model.setToast("");
        setActor(id);
        if(model.route.page==="recommendation") {
          const item=model.state.recommendations.find(r=>r.id===model.route.caseId);
          if(!item || !canSeeRecommendation(item,id))model.navigate({page:"recommendations"});
        }
        if(model.route.page==="detail" && c && !authorityView(model.state.cases.find(item=>item.id===c.id)!,id).requests.length) model.navigate({page:"registry"});
      }}/>}
      onRoleChange={role=>{model.setRole(role);if(model.route.page==="recommendation"||model.route.page==="recommendations") model.navigate({page:"recommendations"}); else if(role==="kvga" || role==="dvga" || model.route.page==="assignments")model.navigate({page:"registry"})}}
      onNavigate={(next) =>
        next.page === "notifications"
          ? openNotifications()
          : model.navigate(next)
      }
      onClock={() => setDialog({ type: "clock" })}
      onReset={() => setDialog({ type: "reset" })}
      activeCommissionMember={activeCommissionMember}
      commissionMembers={COMMISSION_ATTENDANCE_MEMBERS}
      onCommissionMemberChange={setActiveCommissionMember}
    >
      {model.error && <Notice tone="amber">{model.error}</Notice>}
      {authority && model.route.page === "registry" && (
        <div className="kv-demo">
          {authority === "kvga" ? <KvgaDirectory/> : <span>Новый запрос поступит руководителю ДВГА.</span>}
          <div className="kv-actions">
            <Button onClick={() => {
              model.commit(addKvgaExamples(model.state, authority), authority === "kvga" ? "Добавлены два запроса для проверки распределения" : "Добавлен запрос для руководителя ДВГА");
              setActor(authority === "kvga" ? "d1" : "dvga");
            }}>{authority === "kvga" ? "Добавить два демозапроса" : "Добавить демозапрос"}</Button>
            <Button onClick={() => {
              model.commit(addKvgaExamples(model.state, authority, "withSaq"), "В поручения добавлены запрос по оспариваемым пунктам и запрос в кабинет SAQ");
              setActor(authority === "kvga" ? "d1" : "dvga");
              model.navigate({ page: "assignments" });
            }}>Добавить пример с двумя видами запросов</Button>
          </div>
        </div>
      )}
      {model.route.page === "registry" && (
        <CasesList key={authority?actor:model.role}
          cases={
            model.role === "commission"
              ? visibleCases.filter((item) =>
                  commissionCanOpenCase(item.id),
                )
              : visibleCases
          }
          date={model.state.date}
          role={model.role}
          onOpen={openCase}
          onCreate={() => setDialog({ type: "new" })}
          onCreateSubjectAppeal={() => setDialog({ type: "subject-appeal" })}
          subjectDrafts={model.state.subjectAppealDrafts}
          onContinueSubjectAppeal={(draftId) => setDialog({ type: "subject-appeal", draftId })}
          subjectRegistryTab={model.route.registryTab || "appeals"}
          onSubjectRegistryTabChange={(registryTab) => model.navigate({ page: "registry", registryTab })}
          onOpenSubjectRequest={(item, requestId) => openCase(item, "review", requestId)}
          onExport={(cases) =>
            downloadFile(
              "saq-objections.csv",
              caseCsv(cases, model.role),
              "text/csv;charset=utf-8",
            )
          }
        />
      )}
      {model.route.page === "detail" &&
        (c ? (
          authority && !c.requests.length && (actor.includes("-") || !hasFinalResponseForRecipient(c,authority)) ? (
            <Notice>У сотрудника нет заданий по этому запросу. <Button onClick={()=>model.navigate({page:"registry"})}>Открыть реестр</Button></Notice>
          ) : !caseVisibleToRole(c, model.role) ? (
            <Notice tone="amber">
              Обращение станет доступно после назначения исполнителя директором ДАВГА.
            </Notice>
          ) : model.role === "commission" && !commissionCanOpenCase(c.id) ? (
            <Notice tone="amber">
              Карточка обращения доступна члену АК только после ответа «Да» в
              опросе о присутствии на заседании.
            </Notice>
          ) : isSubjectRole(model.role) && !subjectCanOpenCase(c, model.role) ? (
            <Notice tone="amber">
              Карточка обращения недоступна этому кабинету объекта.
            </Notice>
          ) : (
            <CaseWorkspace
              c={c}
              date={model.state.date}
              tab={model.route.tab || "review"}
              role={model.role}
              kvgaTasks={authority ? c.requests.filter(r=>distribution(r)).sort((a,b)=>Number(b.id===model.route.requestId)-Number(a.id===model.route.requestId) || Number(!!a.responseSigned)-Number(!!b.responseSigned)).map(r=>
                <AuthorityPanel key={JSON.stringify([c.id,r.id,actor,distribution(r)?.revision])} r={r} documents={c.documents} actor={actor} date={model.state.date}
                  onChange={async(id,cmd)=>{
                    const next=distribute(model.state,c.id,id,actor,cmd);
                    const updatedRequest = next.cases.find(item=>item.id===c.id)!.requests.find(item=>item.id===id)!;
                    await model.commitAuthority(next, cmd.kind === "reject"
                      ? "Запрос отклонён"
                      : cmd.kind==="return"?"Ответ возвращён на доработку":cmd.kind==="recall"?"Ответ отозван":"Распределение запроса обновлено");
                    if(!maySee(updatedRequest,actor))model.navigate({page:"registry"});
                  }}
                  onRespond={async action=>{
                    if(action==="approve-response" || action==="sign-response"){
                      const form=new FormData();
                      form.set("requestId",r.id);
                      form.set("authorityActor",actor);
                      try{await model.commitAuthority(applyAction(model.state,c.id,action,authority,form),action==="approve-response"?"Ответ согласован":"Ответ подписан и направлен")}
                      catch(e){model.setToast(e instanceof Error?e.message:"Не удалось обработать ответ")}
                    }else setDialog({type:"action",action,requestId:r.id});
                  }}
                />) : undefined}
              commissionMeetingCompleted={Boolean(
                model.state.meetings?.some(
                  (meeting) =>
                    meeting.completed && meeting.caseIds.includes(c.id),
                ),
              )}
              recommendations={authority ? visibleRecommendations : model.state.recommendations}
              onBack={() => model.navigate({ page: "registry", registryTab: model.route.registryTab })}
              selectedRequestId={model.route.requestId}
              onTab={(tab) => model.navigate({ ...model.route, tab })}
              onAction={(action, role, requestId) => {
                if (
                  action === "record-external-response" ||
                  action === "propose-certificate-change" ||
                  action === "review-certificate-change" ||
                  action === "record-decision-project-delivery" ||
                  action === "record-final-response-delivery" ||
                  action === "submit-decision-project-comment" ||
                  action === "sign-decision-project-comment" ||
                  action === "record-external-decision-project-comment" ||
                  action === "proceed-to-final-response" ||
                  action === "hearing-after-decision-project"
                ) {
                  setDialog({ type: "action", action, requestId });
                  return;
                }
                if (
                  action === "assign-work-executor" ||
                  action === "commission-vote" ||
                  action === "vote" ||
                  action === "fill-meeting-certificate"
                ) {
                  if (model.role !== "demo-superuser") model.setRole(role);
                  setDialog({ type: "action", action });
                  return;
                }
                if (action === "approve-request") {
                  const form = new FormData();
                  form.set("approved", "on");
                  form.set("requestId", requestId || "");
                  const next = applyAction(
                    model.state,
                    c.id,
                    action,
                    role,
                    form,
                  );
                  model.commit(next, "Запрос согласован");
                  return;
                }
                if (
                  action === "screen" ||
                  action === "send-request-approval" ||
                  action === "sign-request" ||
                  action === "approve-response" ||
                  action === "sign-response" ||
                  action === "approve-final-response" ||
                  action === "sign-final-response" ||
                  action === "approve-decision-project" ||
                  action === "sign-decision-project" ||
                  action === "approve-certificate" ||
                  action === "sign-certificate" ||
                  action === "review-commission-documents" ||
                  action === "members" ||
                  action === "sign"
                ) {
                  const form = new FormData();
                  if (requestId) form.set("requestId", requestId);
                  if (action === "screen") {
                    form.set("identity", "on");
                    form.set("document", "on");
                    form.set("grounds", "on");
                    form.set("competence", "on");
                    form.set(
                      "assignee",
                      c.assignee === "Не назначен"
                        ? "Исполнитель ДАВГА"
                        : c.assignee,
                    );
                    form.set("authority", c.authority);
                    form.set(
                      "basis",
                      "Реквизиты обращения проверены, обращение принято к рассмотрению.",
                    );
                    if (c.type === "control")
                      form.set(
                        "actEffect",
                        "Обращение принято к рассмотрению в общем порядке.",
                      );
                  }
                  if (action === "members") {
                    form.set("meetingConducted", "on");
                  }
                  if (action === "sign") {
                    form.set("secretary", "on");
                    c.members
                      .filter((member) => member.present)
                      .forEach((member) =>
                        form.set(`signed_${member.id}`, "on"),
                      );
                    form.set(
                      "reason",
                      "Результаты голосования членов АК зафиксированы в протоколе.",
                    );
                  }
                  if (action === "sign-request") {
                    form.set("requestId", requestId || "");
                  }
                  const next = applyAction(
                    model.state,
                    c.id,
                    action,
                    model.role === "demo-superuser" ? model.role : role,
                    form,
                  );
                  model.commit(
                    next,
                    action === "screen"
                      ? "Обращение принято к рассмотрению"
                      : action === "sign-request"
                        ? "Запрос подписан"
                        : action === "approve-response"
                          ? "Ответ ДВГА/КВГА согласован"
                          : action === "sign-response"
                            ? "Ответ ДВГА/КВГА подписан"
                            : action === "approve-final-response"
                              ? "Окончательный ответ согласован"
                              : action === "sign-final-response"
                                ? "Окончательный ответ подписан"
                                : action === "approve-decision-project"
                                  ? "Проект решения согласован"
                                  : action === "sign-decision-project"
                                    ? "Проект решения подписан"
                                    : action === "approve-certificate"
                                      ? "Справка согласована"
                                      : action === "sign-certificate"
                                        ? "Справка подписана"
                                        : action ===
                                            "review-commission-documents"
                                          ? "Члены АК ознакомились с документами"
                                          : action === "members"
                                            ? "Заседание по данному делу проведено"
                                            : action === "sign"
                                              ? "Протокол подписан"
                                              : "Запрос направлен на согласование",
                  );
                  return;
                }
                if (model.role !== "demo-superuser") model.setRole(role);
                setDialog({ type: "action", action, requestId });
              }}
              onDocument={(kind, document) =>
                setDialog({ type: "document", kind, document })
              }
              onUpload={() => setDialog({ type: "upload" })}
              onSaveIssueDescription={model.role === "work" && c.subjectAppeal && !c.certificate && !CLOSED.includes(c.status) && c.status !== "received" && c.status !== "forwarded" ? (pointId, description) => {
                model.commit(saveSubjectIssueDescription(model.state, c.id, pointId, description, model.role), "Описание оспариваемого вопроса сохранено");
              } : undefined}
            />
          )
        ) : (
          <Notice>
            Обращение не найдено в этом браузере.{" "}
            <button
              className="text-button"
              onClick={() => model.navigate({ page: "registry" })}
            >
              Открыть реестр
            </button>
          </Notice>
        ))}
      {model.route.page === "sessions" &&
        !["dvga", "kvga", "subject", "subject2"].includes(model.role) && (
          <SessionsPage
            cases={visibleCases}
            meetings={model.state.meetings ?? []}
            attendancePolls={model.state.attendancePolls}
            commissionMembers={COMMISSION_ATTENDANCE_MEMBERS}
            activeCommissionMemberId={activeCommissionMember.id}
            role={model.role}
            date={model.state.date}
            onOpen={openCase}
            onCreateMeeting={() => setDialog({ type: "meeting" })}
            onUpdateAttendanceResponse={updateAttendanceResponse}
            onRespondAttendancePoll={respondAttendancePollInMeeting}
            onAddCase={addCaseToMeeting}
            onExcludeCases={excludeCasesFromMeeting}
            onTransferCases={transferCasesToMeeting}
            onMoveCase={moveMeetingCase}
            onPreviewAgenda={(meeting) => {
              const preview = structuredClone(meeting);
              if (!preview.agendaSigned) refreshMeetingAgenda(preview, model.state.cases);
              previewWordDocument("Повестка дня №" + meeting.number, preview.agendaHtml);
            }}
            onSignAgenda={signMeetingAgenda}
            onCompleteMeeting={completeMeeting}
            initialMeetingId={model.route.meetingId}
          />
        )}
      {model.route.page === "assignments" && authority && (
        <AuthorityAssignments rows={assignments} date={model.state.date} open={openAssignment} openRecommendation={openRecommendation}/>
      )}
      {model.route.page === "notifications" && (
        <NotificationsPage
          notifications={notifications}
          role={model.role}
          activeCommissionMemberId={activeCommissionMember.id}
          date={model.state.date}
          onAnswerAttendancePoll={(notificationId) =>
            setDialog({ type: "attendance-answer", notificationId })
          }
          onOpenSessions={(meetingId) =>
            model.navigate({ page: "sessions", meetingId })
          }
          canOpenRecommendation={canOpenRecommendation}
          onOpenRecommendations={id => id ? openRecommendation(id) : model.navigate({page:"recommendations"})}
          onOpenCase={openAssignment}
          canOpenRequest={canOpenRequest}
        />
      )}
      {model.route.page === "recommendations" && (
        <RecommendationsPage
          actor={authority ? actor : undefined}
          onDemo={authority ? ()=>{
            const next=addRecommendationExample(model.state,authority);
            model.commit(next,"Деморекомендация направлена на исполнение");
            setActor(authority==="kvga"?"d2":"dvga");
            model.navigate({page:"recommendation",caseId:next.recommendations.at(-1)!.id});
          }:undefined}
          recommendations={visibleRecommendations}
          role={model.role}
          onOpenRecommendation={(recommendationId) =>
            model.navigate({ page: "recommendation", caseId: recommendationId })
          }
        />
      )}
      {model.route.page === "recommendation" &&
        (() => {
          const recommendation = visibleRecommendations.find(
            (item) => item.id === model.route.caseId,
          );
          return recommendation ? (
            <RecommendationDetailsPage
              key={JSON.stringify([recommendation.id,model.role,actor])}
              actor={authority ? actor : undefined}
              onRoute={async cmd=>{
                if(!authority) throw Error("Выберите кабинет получателя.");
                const next=executeRecommendation(model.state,recommendation.id,actor,cmd);
                const updated=next.recommendations.find(item=>item.id===recommendation.id)!;
                const msg=cmd.kind==="sign"?"Ответ подписан и направлен в ДАВГА":cmd.kind==="save"?"Черновик сохранён":
                  cmd.kind==="recall"?"Ответ отозван":cmd.kind==="return"?"Ответ возвращён на доработку":
                  cmd.kind==="approve"?"Ответ согласован":cmd.kind==="submit"?(updated.routing?.review?.approvers.length?"Ответ направлен на согласование":"Ответ направлен на подписание"):"Распределение рекомендации обновлено";
                await model.commitAuthority(next,msg);
                if(!canSeeRecommendation(updated,actor))model.navigate({page:"recommendations"});
              }}
              recommendation={recommendation}
              caseItem={model.state.cases.find(item=>item.id===recommendation.caseId)}
              role={model.role}
              documents={model.state.cases.flatMap((item) => item.documents)}
              onBack={() => model.navigate({ page: "recommendations" })}
              onOpenCase={(caseId) => {
                const target = model.state.cases.find(
                  (item) => item.id === caseId,
                );
                if (target) openCase(target);
              }}
              onSubmitResponse={submitRecommendationResponse}
              onRecordExternalResponse={recordExternalRecommendationResponse}
              onAcceptResponse={acceptRecommendationResponse}
              onReturnForRevision={returnRecommendationForRevision}
              onReturnExternalForRevision={
                returnExternalRecommendationForRevision
              }
              onApprove={approveRecommendation}
              onSign={signRecommendation}
              onReturnDavgaDraft={returnDavgaRecommendationDraft}
              onRecallRecommendation={recallRecommendationDraft}
              onResubmitDavgaDraft={resubmitDavgaRecommendationDraft}
            />
          ) : (
            <><Notice tone="amber">Рекомендация недоступна для выбранного сотрудника или этапа.</Notice>
            <Button onClick={()=>model.navigate({page:"recommendations"})}>К рекомендациям</Button></>
          );
        })()}
      {model.route.page === "processes" &&
        (canViewBusinessProcesses(model.role) ? (
          <ProcessesPage />
        ) : (
          <Notice tone="amber">
            Раздел «Бизнес-процессы» недоступен для этого кабинета.
          </Notice>
        ))}
      {model.route.page === "sources" && <SourcesPage />}
      {dialog?.type === "action" && c && (!authority || c.requests.some(r=>r.id===dialog.requestId && distribution(r)?.executor===actor && !r.responded && !r.responsePrepared)) && (
        <ActionModal
          key={`${c.id}-${dialog.action}-${dialog.requestId || ""}`}
          action={dialog.action}
          c={authority && dialog.requestId ? {...c,requests:c.requests.filter(r=>r.id===dialog.requestId)}:c}
          date={model.state.date}
          role={model.role}
          requestId={dialog.requestId}
          commissionMemberId={
            dialog.action === "commission-vote" && model.role === "commission"
              ? activeCommissionMember.id
              : undefined
          }
          onClose={close}
          onSubmit={(form) => submitAction(dialog.action, form)}
          onSaveDraft={
            dialog.action === "request" || dialog.action === "request-saq"
              ? (form) =>
                  saveRequestDraft(
                    c.id,
                    dialog.action as RequestDraftKind,
                    form,
                  )
              : dialog.action === "send-recommendations"
                ? (form) => saveRecommendationDraft(c.id, form)
              : dialog.action === "analysis"
                ? (form) => saveAnalysisDraft(c.id, form)
                : dialog.action === "fill-request-response" || (authority && dialog.action==="subject-response") ? (form) => saveResponseDraft(c.id, form) : undefined
          }
        />
      )}
      {dialog?.type === "document" && c && openedLetter && (
        <Modal wide title={openedDoc?.name || "Печатная форма"} onClose={close}>
          <LetterPreview letter={openedLetter} close={close} />
        </Modal>
      )}
      {dialog?.type === "document" && c && !openedLetter && (
        <DocumentModal
          c={c}
          kind={dialog.kind}
          document={dialog.document}
          onClose={close}
        />
      )}
      {dialog?.type === "meeting" && (
        <Modal title="Создать заседание" onClose={close}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const dateTime = String(
                new FormData(event.currentTarget).get("dateTime") || "",
              );
              if (!dateTime) {
                setDialogError("Укажите дату и время заседания");
                return;
              }
              const formatAndPlace = String(
                new FormData(event.currentTarget).get("formatAndPlace") || "",
              ).trim();
              if (!formatAndPlace) {
                setDialogError("Укажите формат и место проведения заседания");
                return;
              }
              createMeeting(dateTime, formatAndPlace);
            }}
          >
            <Notice>
              Будут включены обращения со статусом «Готово к рассмотрению АК»,
              кроме обращений, перешедших в этот статус в день заседания.
            </Notice>
            <label className="field">
              <span>
                Дата и время заседания <b className="required">*</b>
              </span>
              <input
                name="dateTime"
                type="datetime-local"
                required
                defaultValue={model.state.date + "T10:00"}
              />
            </label>
            <label className="field">
              <span>
                Формат и место проведения заседания{" "}
                <b className="required">*</b>
              </span>
              <input
                name="formatAndPlace"
                required
                placeholder="Например: офлайн, г. Астана, ул. Победы, 33"
              />
            </label>
            {dialogError && <p className="form-error">{dialogError}</p>}
            <div className="dialog-actions">
              <Button onClick={close}>Отмена</Button>
              <Button primary type="submit">
                Создать заседание
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {dialog?.type === "agenda" && (
        <AgendaModal
          cases={dialog.cases}
          date={model.state.date}
          onSend={(meetingDate, applicantNames) => {
            const selectedIds = new Set(dialog.cases.map((item) => item.id));
            const next = structuredClone(model.state);
            next.cases
              .filter((item) => selectedIds.has(item.id))
              .forEach((item) => {
                item.agendaMeetingDate = meetingDate;
                item.history.push({
                  date: next.date,
                  actor: ROLES[model.role],
                  title: "Повестка дня направлена членам АК",
                  text: `Дата заседания: ${meetingDate}`,
                });
              });
            const number =
              Math.max(0, ...next.agendas.map((agenda) => agenda.number)) + 1;
            next.agendas.push({
              id: `agenda-${number}`,
              number,
              meetingDate,
              caseIds: dialog.cases.map((item) => item.id),
              documentHtml: agendaDocumentHtml(dialog.cases, meetingDate, applicantNames),
              created: next.date,
            });
            model.commit(next, "Повестка дня направлена членам АК");
            close();
          }}
          onClose={close}
        />
      )}
      {dialog?.type === "attendance" && (
        <Modal title="Опрос о присутствии на заседании" onClose={close}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const dateTime = String(
                new FormData(event.currentTarget).get("dateTime") || "",
              );
              if (!dateTime) {
                setDialogError("Укажите дату и время проведения заседания");
                return;
              }
              const formatAndPlace = String(
                new FormData(event.currentTarget).get("formatAndPlace") || "",
              ).trim();
              if (!formatAndPlace) {
                setDialogError("Укажите формат и место проведения заседания");
                return;
              }
              sendAttendancePoll(dialog.cases, dateTime, formatAndPlace);
            }}
          >
            <p>
              Опрос будет направлен всем членам Апелляционной комиссии и лицам,
              исполняющим их обязанности, по выбранным обращениям.
            </p>
            <label className="field">
              <span>
                Дата и время проведения заседания <b className="required">*</b>
              </span>
              <input
                name="dateTime"
                type="datetime-local"
                required
                defaultValue={`${model.state.date}T10:00`}
              />
            </label>
            <label className="field">
              <span>
                Формат и место проведения заседания{" "}
                <b className="required">*</b>
              </span>
              <input
                name="formatAndPlace"
                required
                placeholder="Например: офлайн, г. Астана, ул. Победы, 33"
              />
            </label>
            {dialogError && <p className="form-error">{dialogError}</p>}
            <div className="dialog-actions">
              <Button onClick={close}>Отмена</Button>
              <Button primary type="submit">
                Направить опрос
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {dialog?.type === "attendance-answer" &&
        (() => {
          const notification = model.state.notifications.find(
            (item) =>
              item.id === dialog.notificationId &&
              item.kind === "attendance-poll",
          );
          if (
            !notification?.attendancePollId ||
            !notification.commissionMemberId
          )
            return null;
          const poll = model.state.attendancePolls.find(
            (item) => item.id === notification.attendancePollId,
          );
          if (!poll) return null;
          const member = COMMISSION_ATTENDANCE_MEMBERS.find(
            (item) => item.id === notification.commissionMemberId,
          );
          if (!member) return null;
          const answer = poll.responses[member.id];
          return (
            <Modal title="Подтвердите присутствие" onClose={close}>
              <p>
                {`Укажите, будете ли присутствовать на заседании ${formatDateTime(poll.dateTime)}.`}
              </p>
              <p className="muted">Член АК: {member.name}</p>
              <div className="dialog-actions">
                <Button onClick={close}>Отмена</Button>
                <Button
                  className={answer === "no" ? "attendance-choice-active" : ""}
                  onClick={() => answerAttendancePoll(notification.id, "no")}
                >
                  Нет
                </Button>
                <Button
                  primary
                  className={answer === "yes" ? "attendance-choice-active" : ""}
                  onClick={() => answerAttendancePoll(notification.id, "yes")}
                >
                  Да
                </Button>
              </div>
            </Modal>
          );
        })()}
      {dialog?.type === "agenda-results" &&
        (() => {
          const agenda = model.state.agendas.find(
            (item) => item.id === dialog.agendaId,
          );
          if (!agenda) return null;
          const agendaCases = agenda.caseIds
            .map((caseId) =>
              model.state.cases.find((item) => item.id === caseId),
            )
            .filter((item): item is ObjectionCase => Boolean(item));
          return (
            <AgendaResultsModal
              cases={agendaCases}
              meetingDate={agenda.meetingDate}
              onGenerate={(html) => {
                const next = structuredClone(model.state);
                const target = next.agendas.find(
                  (item) => item.id === agenda.id,
                );
                if (!target) return;
                target.resultsHtml = html;
                model.commit(next, "Итоги по повестке дня сформированы");
                close();
              }}
              onClose={close}
            />
          );
        })()}
      {dialog?.type === "subject-appeal" && model.role === "subject2" && (
        <SubjectAppealStart
          state={model.state}
          role={model.role}
          draftId={dialog.draftId}
          onClose={close}
          onSave={(draft) => model.commit(saveSubjectAppealDraft(model.state, draft, model.role), "Черновик обращения сохранён")}
          onSubmit={(draft) => {
            const submitted = submitSubjectAppeal(model.state, draft, model.role);
            model.commit(submitted.state, "Обращение направлено директору ДАВГА");
            setDialog({ type: "subject-appeal-receipt", caseId: submitted.caseId });
          }}
        />
      )}
      {dialog?.type === "subject-appeal-receipt" && model.role === "subject2" && (() => {
        const submitted = model.state.cases.find((item) => item.id === dialog.caseId && item.subjectAppeal?.draft.ownerRole === "subject2" && subjectRoleForCase(item) === model.role);
        return submitted ? <SubjectAppealReceipt c={submitted} onClose={close} /> : null;
      })()}
      {dialog?.type === "new" && (
        <NewCaseModal
          state={model.state}
          onClose={close}
          onSave={(next, caseId) => {
            model.commit(next, "Тестовое обращение зарегистрировано");
            const createdCase = next.cases.find((item) => item.id === caseId);
            model.navigate(
              createdCase && awaitsDirectorAssignment(createdCase) &&
                !caseVisibleToRole(createdCase, model.role)
                ? { page: "registry" }
                : { page: "detail", caseId },
            );
          }}
        />
      )}
      {dialog?.type === "clock" && (
        <Modal title="Дата демонстрации" onClose={close}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              try {
                const date = String(
                  new FormData(event.currentTarget).get("date"),
                );
                dateObject(date);
                model.commit({ ...model.state, date }, "Дата демо изменена");
                close();
              } catch (cause) {
                setDialogError(
                  cause instanceof Error ? cause.message : "Проверьте дату",
                );
              }
            }}
          >
            <Notice>
              Изменение даты помогает показать этапы с обязательными
              интервалами. Даты уже зарегистрированных событий сохраняются.
            </Notice>
            <Field
              field={{
                name: "date",
                label: "Рабочая дата",
                type: "date",
                value: model.state.date,
                required: true,
              }}
            />
            {dialogError && (
              <p className="form-error" role="alert">
                {dialogError}
              </p>
            )}
            <div className="dialog-actions">
              <Button onClick={close}>Отмена</Button>
              <Button primary type="submit">
                Изменить дату
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {dialog?.type === "reset" && (
        <Modal title="Перезапустить демонстрацию" onClose={close}>
          <p>
            Исходное обращение будет восстановлено. Действия и вложения,
            добавленные в этом браузере, будут удалены.
          </p>
          {dialogError && <p className="form-error">{dialogError}</p>}
          <div className="dialog-actions">
            <Button onClick={close}>Отмена</Button>
            <Button
              primary
              onClick={() => {
                try {
                  model.commit(
                    initialState(),
                    "Исходное обращение восстановлено",
                  );
                  model.navigate({ page: "registry" });
                  close();
                } catch {
                  setDialogError("Браузер не разрешает сохранение данных");
                }
              }}
            >
              Сбросить демо
            </Button>
          </div>
        </Modal>
      )}
      {dialog?.type === "upload" && (
        <Modal title="Добавить материал дела" onClose={close}>
          <Notice>
            Обычное вложение не продлевает срок рассмотрения. Формальное
            дополнение регистрируется отдельным действием.
          </Notice>
          <label className="field">
            <span>Файл — до 2 МБ</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt"
              disabled={uploading}
              onChange={(event) => void upload(event.target.files?.[0])}
            />
          </label>
          {uploading && <p>Сохранение файла…</p>}
          {dialogError && (
            <p className="form-error" role="alert">
              {dialogError}
            </p>
          )}
        </Modal>
      )}
      {model.toast && (
        <div className="react-toast" role="status">
          {model.toast}
        </div>
      )}
    </AppShell>
  );
}
