import type {
  CaseRecommendation,
  RecommendationActivity,
} from "../../../types";

/** Номер должен относиться к конкретному зарегистрированному документу. */
export function registeredRecommendationDocumentNumber(
  recommendation: CaseRecommendation,
  event: RecommendationActivity,
): string | undefined {
  const value = (number?: string) => number?.trim() || undefined;
  if (recommendation.channel === "external") {
    if (event.type === "created")
      return value(recommendation.registrationNumber);
    if (event.type !== "response" && event.type !== "return") return;
    const match = event.text.match(/^(?:Входящий|Исходящий) № (.+?)\.(?:\s|$)/);
    return value(match?.[1]);
  }
  if (event.type === "signed")
    return (
      value(recommendation.letter?.number) ||
      value(recommendation.registrationNumber)
    );
  if (event.type === "response" || event.type === "return")
    return value(event.letter?.number);
}
