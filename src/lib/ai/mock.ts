import type { ExtractedTransactionCandidate } from "@/modules/transactions/types";
import { parseAmountFromText } from "../../modules/transactions/amount.ts";
import {
  classifyCurrencyHint,
  classifyDateHint,
  classifyTransactionType,
} from "../../modules/transactions/classify.ts";

interface Fixture {
  input: string;
  output: ExtractedTransactionCandidate;
}

/**
 * Fixtures fijas para el modo MOCK_AI. Cada una representa exactamente el mismo
 * tipo de estructura que devuelve extractTransactionFromText() con la Anthropic
 * real (vía tool_use) — el resto del pipeline (interpretExtraction, cross-check
 * de monto, categorías, registro) no distingue entre las dos fuentes.
 */
const FIXTURES: Fixture[] = [
  {
    input: "Gasté 8500 en el súper.",
    output: {
      type: "EXPENSE",
      amount: 8500,
      currency: null,
      currency_explicit: false,
      category_hint: "súper",
      merchant_or_description: "súper",
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Gasté 20 dólares en una cena.",
    output: {
      type: "EXPENSE",
      amount: 20,
      currency: "USD",
      currency_explicit: true,
      category_hint: "cena",
      merchant_or_description: "cena",
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Gasté 5.000.",
    output: {
      type: "EXPENSE",
      amount: 5000,
      currency: null,
      currency_explicit: false,
      category_hint: null,
      merchant_or_description: null,
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Hoy cobré 200.000.",
    output: {
      type: "INCOME",
      amount: 200000,
      currency: null,
      currency_explicit: false,
      category_hint: null,
      merchant_or_description: null,
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Pagué algo ayer.",
    output: {
      type: "EXPENSE",
      amount: null,
      currency: null,
      currency_explicit: false,
      category_hint: null,
      merchant_or_description: null,
      date_hint: "yesterday",
      ambiguous: true,
      clarifying_question_es_ar: "¿Cuánto fue?",
    },
  },
  {
    input: "El súper me salió 12 lucas.",
    output: {
      type: "EXPENSE",
      amount: 12000,
      currency: null,
      currency_explicit: false,
      category_hint: "súper",
      merchant_or_description: "súper",
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Hoy gasté R$ 100.",
    output: {
      type: "EXPENSE",
      amount: 100,
      currency: "BRL",
      currency_explicit: true,
      category_hint: null,
      merchant_or_description: null,
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Compré algo por 30 euros.",
    output: {
      type: "EXPENSE",
      amount: 30,
      currency: "EUR",
      currency_explicit: true,
      category_hint: null,
      merchant_or_description: null,
      date_hint: "today",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
  {
    input: "Gasté 5.000 ayer",
    output: {
      type: "EXPENSE",
      amount: 5000,
      currency: null,
      currency_explicit: false,
      category_hint: null,
      merchant_or_description: null,
      date_hint: "yesterday",
      ambiguous: false,
      clarifying_question_es_ar: null,
    },
  },
];

/**
 * Normaliza para comparar fixtures: minúsculas, sin acentos, sin puntuación
 * final de oración y con espacios colapsados. Un usuario real escribiendo a
 * mano en WhatsApp casi nunca reproduce el punto final o el acento exactos de
 * una fixture — sin esto, cualquier variación mínima caía en el fallback
 * genérico en vez de en la fixture correspondiente.
 */
function normalizeForMatch(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.!?¡¿]+$/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Fallback para cualquier texto que no tenga una fixture explícita: se comporta
 * como el prompt real le pide al modelo hacer ante la duda — nunca inventa nada,
 * marca ambiguous y pide más información.
 */
const DEFAULT_FIXTURE: ExtractedTransactionCandidate = {
  type: null,
  amount: null,
  currency: null,
  currency_explicit: false,
  category_hint: null,
  merchant_or_description: null,
  date_hint: null,
  ambiguous: true,
  clarifying_question_es_ar:
    "No estoy seguro de haber entendido. ¿Podés darme un poco más de información?",
};

/**
 * Fallback determinístico para cuando ningún fixture exacto matchea: reusa los
 * mismos clasificadores que el pipeline usa para el camino sin IA (verbo →
 * type, moneda explícita, monto único). Nunca inventa nada — si el verbo no es
 * reconocible o el monto no es único, devuelve null y el caller cae al
 * DEFAULT_FIXTURE ambiguo de siempre. Existe solo para que MOCK_AI no dependa
 * de tener una fixture exacta para cada frase/monto que se pruebe a mano.
 */
function buildDeterministicFallback(text: string): ExtractedTransactionCandidate | null {
  const type = classifyTransactionType(text);
  if (!type) return null;

  const parsedAmount = parseAmountFromText(text);
  if (parsedAmount.status !== "single") return null;

  const currencyHint = classifyCurrencyHint(text);

  return {
    type,
    amount: parsedAmount.value,
    currency: currencyHint.currency,
    currency_explicit: currencyHint.explicit,
    category_hint: text,
    merchant_or_description: null,
    date_hint: classifyDateHint(text),
    ambiguous: false,
    clarifying_question_es_ar: null,
  };
}

export async function extractTransactionFromTextMock(
  text: string
): Promise<ExtractedTransactionCandidate> {
  const normalizedText = normalizeForMatch(text);
  const fixture = FIXTURES.find((entry) => normalizeForMatch(entry.input) === normalizedText);

  if (fixture) {
    return { ...fixture.output };
  }

  const deterministicCandidate = buildDeterministicFallback(text);
  if (deterministicCandidate) {
    return deterministicCandidate;
  }

  return { ...DEFAULT_FIXTURE };
}
