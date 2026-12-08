import type { DocumentLanguage, ObjectionCase, ViolationPoint } from "../../../types";
import { sourceViolationText } from "./auditProgramResults";
import { protocolDavgaFromReason } from "./protocolReason";
import { responseNumber } from "./requestNumbering";

export interface PointReviewText {
  source: string;
  text: string;
}

export function casePointReview(c: ObjectionCase, point: ViolationPoint) {
  const primary = c.appealLanguage || "ru";
  const protocol = c.meeting?.protocolVersions?.at(-1);
  const certificate = [...c.documents].reverse().find(document =>
    document.kind === "certificate" && document.snapshot?.certificate,
  )?.snapshot?.certificate || c.certificate;
  const responses = c.requests.filter(request => request.responseSigned && !request.cancelled);
  const hasDraftResponse = c.requests.some(request => !request.responseSigned && (
    request.authorityResponses?.[point.id] || request.authorityResponsesKk?.[point.id]
  ));

  const localized = (language: DocumentLanguage) => {
    const descriptions: PointReviewText[] = [];
    const argumentsList: PointReviewText[] = [];
    const davga: PointReviewText[] = [];
    const add = (items: PointReviewText[], source: string, text?: string) => {
      if (text?.trim() && !/^[\s—–-]+$/u.test(text)) items.push({ source, text: text.trim() });
    };
    const description = point.translations?.[language]?.title || (language === primary ? point.title : "");
    add(descriptions, "Карточка обращения", description);
    const protocolDescription = protocol?.pointTitles?.[point.id]?.[language];
    if (protocolDescription !== description) add(descriptions, "Протокол", protocolDescription);
    const originalArgument = point.translations?.[language]?.argument || (language === primary ? point.argument : "");
    add(argumentsList, "Обращение заявителя", originalArgument);
    const certificateArgument = point.certificateArgumentTranslations?.[language];
    if (certificateArgument !== originalArgument) add(argumentsList, "Справка", certificateArgument);
    const protocolArgument = point.protocolArgumentTranslations?.[language];
    if (protocolArgument !== originalArgument && protocolArgument !== certificateArgument) add(argumentsList, "Протокол", protocolArgument);
    add(davga, "Справка", (language === "ru" ? certificate?.davgaArgumentsByPoint : certificate?.davgaArgumentsByPointKk)?.[point.id]);
    for (const row of protocol?.rows.filter(row => row.pointId === point.id) || []) {
      if (protocol?.languages && !protocol.languages.includes(language)) continue;
      add(davga, `Протокол · ${row.memberName}`, protocolDavgaFromReason((language === "ru" ? row.edited : row.editedKk) || ""));
    }
    const findings: PointReviewText[] = [];
    const motivatedResponses: PointReviewText[] = [];
    const relevant = responses.flatMap(request => {
      const response = (language === "ru" ? request.authorityResponses : request.authorityResponsesKk)?.[point.id];
      return response ? [{ request, response }] : [];
    });
    for (const { request, response } of relevant) {
      const number = responseNumber(c, request);
      const source = `${request.recipient}${number ? ` · ответ № ${number}` : ""}`;
      add(findings, source, response.finding);
      add(motivatedResponses, source, response.response);
    }
    if (!relevant.length) {
      const sourceText = sourceViolationText(point, language);
      add(findings, "Исходный документ", sourceText || (!hasDraftResponse && language === primary ? point.authorityFinding : ""));
    }
    return { descriptions, arguments: argumentsList, davga, findings, motivatedResponses };
  };

  return {
    ru: localized("ru"),
    kk: localized("kk"),
    comments: certificate?.memberPositions.filter(item => item.pointId === point.id) || [],
  };
}
