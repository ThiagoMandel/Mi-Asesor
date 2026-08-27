import type { User } from "@prisma/client";
import type { ExtractedTransactionCandidate, InterpretationResult } from "./types";
import { findBestCategory } from "./categories";
import { parseAmountFromText } from "./amount";

export const FALLBACK_QUESTIONS = {
  missingType: "¿Fue un gasto o un ingreso?",
  missingAmount: "¿Cuánto fue?",
  multipleAmounts: "Encontré más de un monto en tu mensaje. ¿Cuál es el que querés registrar?",
  ambiguous: "No estoy seguro de haber entendido. ¿Podés darme un poco más de información?",
} as const;

const AMOUNT_TOLERANCE = 0.01;
const DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires";

function getLocalDateParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function resolveOccurredAt(dateHint: "today" | "yesterday" | null, timeZone: string): Date {
  const now = new Date();
  const { year, month, day } = getLocalDateParts(now, timeZone || DEFAULT_TIMEZONE);

  // Anclamos al mediodía local del día calendario correspondiente: como Argentina
  // tiene un offset fijo (UTC-3), esto garantiza que el día de calendario no cambie
  // al convertirse a UTC. La IA nunca calcula fechas — solo indica "today"/"yesterday"/null,
  // toda la aritmética de fecha pasa acá, en código determinístico.
  const anchor = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));

  if (dateHint === "yesterday") {
    anchor.setUTCDate(anchor.getUTCDate() - 1);
  }

  return anchor;
}

function pickQuestion(
  candidate: ExtractedTransactionCandidate,
  reason: keyof typeof FALLBACK_QUESTIONS
): string {
  return candidate.clarifying_question_es_ar ?? FALLBACK_QUESTIONS[reason];
}

export async function interpretExtraction(
  candidate: ExtractedTransactionCandidate,
  user: User,
  rawText: string
): Promise<InterpretationResult> {
  if (!candidate.type) {
    return { decision: "ASK", question: pickQuestion(candidate, "missingType") };
  }

  if (candidate.amount === null || candidate.amount <= 0) {
    return { decision: "ASK", question: pickQuestion(candidate, "missingAmount") };
  }

  const parsedAmount = parseAmountFromText(rawText);

  if (parsedAmount.status === "ambiguous") {
    return { decision: "ASK", question: pickQuestion(candidate, "multipleAmounts") };
  }

  if (parsedAmount.status === "none") {
    // El parser determinístico no encontró ningún monto reconocible en el texto,
    // pero la IA afirma un valor. No confiamos ciegamente en el LLM.
    return { decision: "ASK", question: pickQuestion(candidate, "missingAmount") };
  }

  let amount = candidate.amount;

  if (Math.abs(parsedAmount.value - candidate.amount) > AMOUNT_TOLERANCE) {
    console.warn(
      `[amount-cross-check] Divergencia entre IA (${candidate.amount}) y parser determinístico (${parsedAmount.value}) para el texto: "${rawText}". Se usa el valor determinístico.`
    );
    amount = parsedAmount.value;
  }

  if (candidate.ambiguous) {
    return { decision: "ASK", question: pickQuestion(candidate, "ambiguous") };
  }

  const currencyInferred = !candidate.currency_explicit;
  const currency =
    candidate.currency_explicit && candidate.currency ? candidate.currency : user.defaultCurrency;

  const category = await findBestCategory(user.id, candidate.type, candidate.category_hint);

  return {
    decision: "REGISTER",
    type: candidate.type,
    amount,
    currency,
    currencyInferred,
    categoryId: category?.id ?? null,
    categoryName: category?.name ?? null,
    description: candidate.merchant_or_description,
    occurredAt: resolveOccurredAt(candidate.date_hint, user.timezone),
    aiCategorized: category !== null,
    aiConfidence: currencyInferred ? 0.7 : 1.0,
    dateHint: candidate.date_hint,
  };
}
