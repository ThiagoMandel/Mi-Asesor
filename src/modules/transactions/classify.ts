import type { Currency } from "@prisma/client";
import type { ExtractedTransactionCandidate } from "./types";

export type PendingTransactionType = "EXPENSE" | "INCOME";

export interface PendingTransactionContext {
  type: PendingTransactionType;
  dateHint: "today" | "yesterday" | null;
  categoryHint: string | null;
  originalText: string;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

/**
 * Detecta si el mensaje es una pregunta ("¿Cuánto gasté este mes?") en vez de
 * una descripción de transacción. Necesario porque "gasté" también aparece en
 * preguntas — sin esta guarda, "¿Cuánto gasté?" se clasificaría como EXPENSE.
 */
export function looksLikeQuery(text: string): boolean {
  const normalized = normalize(text);
  return normalized.includes("?") || /^¿?\s*cuant[oa]\b/.test(normalized);
}

/**
 * Clasificador 100% determinístico de dirección del movimiento — misma
 * prioridad de reglas que ya está documentada en el SYSTEM_PROMPT de la IA
 * (client.ts), para el caso donde la IA no es invocada (mensaje sin monto).
 * No reemplaza ni modifica esa lógica de la IA; es un mecanismo aparte, usado
 * solo para poder armar un contexto pendiente sin gastar una llamada.
 */
export function classifyTransactionType(text: string): PendingTransactionType | null {
  const normalized = normalize(text);

  if (looksLikeQuery(normalized)) return null;

  if (/\bme\s+cobr(o|aron)\b/.test(normalized)) return "EXPENSE";
  if (/\b(gaste|pague|compre)\b/.test(normalized)) return "EXPENSE";
  if (/\bcobre\b/.test(normalized)) return "INCOME";
  if (/\b(me\s+pagaron|me\s+pago|recibi|gane|deposit(aron|o))\b/.test(normalized)) return "INCOME";

  return null;
}

export function classifyDateHint(text: string): "today" | "yesterday" | null {
  const normalized = normalize(text);
  if (/\bayer\b/.test(normalized)) return "yesterday";
  if (/\bhoy\b/.test(normalized)) return "today";
  return null;
}

/**
 * Misma lista de moneda que ya está en el SYSTEM_PROMPT de client.ts, replicada
 * acá para el camino donde la IA no se llama. Si esa lista cambia, esta también
 * debería actualizarse.
 */
export function classifyCurrencyHint(text: string): { currency: Currency | null; explicit: boolean } {
  const normalized = normalize(text);

  if (normalized.includes("us$") || normalized.includes("u$s") || /\b(dolares|dolar|usd)\b/.test(normalized)) {
    return { currency: "USD", explicit: true };
  }
  if (normalized.includes("€") || /\beuros?\b/.test(normalized)) {
    return { currency: "EUR", explicit: true };
  }
  if (normalized.includes("r$") || /\breales?\b/.test(normalized)) {
    return { currency: "BRL", explicit: true };
  }
  if (normalized.includes("$") || /\b(pesos?|ars)\b/.test(normalized)) {
    return { currency: "ARS", explicit: true };
  }

  return { currency: null, explicit: false };
}

/**
 * Completa un contexto pendiente con el monto ya extraído de la respuesta
 * (por parseAmountFromText, fuera de este módulo) y con la moneda detectada
 * en esa misma respuesta. type/categoryHint/dateHint vienen siempre del
 * pending, nunca de la respuesta — es lo que evita que un fragmento como
 * "70 euros" pierda el "fue un gasto de ayer" que ya se sabía.
 */
export function buildCandidateFromPending(
  pending: PendingTransactionContext,
  amount: number,
  replyText: string
): ExtractedTransactionCandidate {
  const currencyHint = classifyCurrencyHint(replyText);

  return {
    type: pending.type,
    amount,
    currency: currencyHint.currency,
    currency_explicit: currencyHint.explicit,
    category_hint: pending.categoryHint,
    merchant_or_description: null,
    date_hint: pending.dateHint,
    ambiguous: false,
    clarifying_question_es_ar: null,
  };
}
