import type { Currency, FlowType } from "@prisma/client";

export interface ExtractedTransactionCandidate {
  type: FlowType | null;
  amount: number | null;
  currency: Currency | null;
  currency_explicit: boolean;
  category_hint: string | null;
  merchant_or_description: string | null;
  date_hint: "today" | "yesterday" | null;
  ambiguous: boolean;
  clarifying_question_es_ar: string | null;
}

export interface RegisterDecision {
  decision: "REGISTER";
  type: FlowType;
  amount: number;
  currency: Currency;
  currencyInferred: boolean;
  categoryId: string | null;
  categoryName: string | null;
  description: string | null;
  occurredAt: Date;
  aiCategorized: boolean;
  aiConfidence: number;
  dateHint: "today" | "yesterday" | null;
}

export interface AskDecision {
  decision: "ASK";
  question: string;
}

export type InterpretationResult = RegisterDecision | AskDecision;
