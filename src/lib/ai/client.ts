import Anthropic from "@anthropic-ai/sdk";
import type { ExtractedTransactionCandidate } from "@/modules/transactions/types";
import { extractTransactionFromTextMock } from "./mock.ts";

export const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const EXTRACTION_MODEL = "claude-haiku-4-5-20251001";

const TRANSACTION_CANDIDATE_TOOL: Anthropic.Tool = {
  name: "record_transaction_candidate",
  description:
    "Registra la interpretación estructurada de un mensaje financiero, sin inventar datos que el usuario no dijo.",
  input_schema: {
    type: "object",
    properties: {
      type: {
        type: ["string", "null"],
        enum: ["EXPENSE", "INCOME", null],
        description: "Tipo de movimiento financiero, o null si no se puede determinar.",
      },
      amount: {
        type: ["number", "null"],
        description: "Monto numérico exacto mencionado por el usuario, o null si no fue dicho.",
      },
      currency: {
        type: ["string", "null"],
        enum: ["ARS", "USD", "BRL", "EUR", null],
        description: "Moneda mencionada explícitamente por el usuario, o null si no fue dicha.",
      },
      currency_explicit: {
        type: "boolean",
        description: "true solo si el usuario mencionó la moneda explícitamente (símbolo o palabra).",
      },
      category_hint: {
        type: ["string", "null"],
        description: "Pista de categoría en texto libre (ej: 'supermercado'), nunca un ID.",
      },
      merchant_or_description: {
        type: ["string", "null"],
        description: "Comercio o descripción breve mencionada, o null.",
      },
      date_hint: {
        type: ["string", "null"],
        enum: ["today", "yesterday", null],
        description:
          "Solo si el usuario mencionó explícitamente 'hoy' o 'ayer' (u equivalente); null si no dijo nada.",
      },
      ambiguous: {
        type: "boolean",
        description:
          "true si el mensaje no permite determinar con seguridad que se trata de una transacción financiera concreta.",
      },
      clarifying_question_es_ar: {
        type: ["string", "null"],
        description:
          "Pregunta breve y natural en español argentino (informal, con 'vos') para pedir la información que falta, solo si es necesaria.",
      },
    },
    required: [
      "type",
      "amount",
      "currency",
      "currency_explicit",
      "category_hint",
      "merchant_or_description",
      "date_hint",
      "ambiguous",
      "clarifying_question_es_ar",
    ],
  },
};

const SYSTEM_PROMPT = `Sos un extractor de datos financieros a partir de mensajes de WhatsApp en español argentino.
Tu única tarea es completar la herramienta "record_transaction_candidate" con lo que el usuario realmente dijo.

Reglas estrictas:
- Nunca inventes monto, moneda, fecha, categoría o comercio que el usuario no haya mencionado.
- Si el usuario no dice la moneda, dejá "currency" en null y "currency_explicit" en false (el código decide el valor por defecto, no vos).
- Si el usuario no dice fecha, dejá "date_hint" en null (el código asume "hoy").
- Si el mensaje no permite saber con seguridad el monto o si realmente es un gasto/ingreso, marcá "ambiguous": true y proponé una "clarifying_question_es_ar" corta, natural, informal (con "vos"), sin explicaciones.
- Jerga argentina común: "8 lucas" = 8000, "200 mil" = 200000, "diez lucas" = 10000, "un mango" = 1 peso.
- No hagas ningún cálculo de conversión entre monedas.

Reconocimiento de moneda explícita — marcá "currency_explicit": true SOLO cuando el usuario use alguna de estas formas:
- "R$", "reales", "real" → BRL
- "€", "euros", "euro" → EUR
- "USD", "US$", "u$s", "dólares", "dolares", "dólar" → USD
- "ARS", "pesos argentinos", "pesos", "peso", o el símbolo "$" en este contexto argentino → ARS
Si el usuario no usó ninguna de estas palabras o símbolos, "currency_explicit" tiene que ser false, aunque vos creas saber cuál sería la moneda.

Dirección del movimiento (INCOME vs EXPENSE) — prestá mucha atención al sujeto de la oración, no solo a la raíz "cobr-":
- El usuario RECIBE dinero (INCOME): "cobré", "me pagaron", "me depositaron", "gané".
- El usuario ENTREGA dinero (EXPENSE): "pagué", "gasté", "compré", "me cobraron" (aunque contenga "cobrar", significa que a él LE cobraron, o sea que él pagó).
Ejemplos:
- "Hoy cobré 200.000" → INCOME.
- "Me cobraron 8.500 por la luz" → EXPENSE.
- "Me pagaron 50.000" → INCOME.
- "Pagué 8.500" → EXPENSE.
Si no podés determinar con seguridad la dirección del movimiento, marcá "ambiguous": true en vez de adivinar.`;

function isMockAiEnabled(): boolean {
  return process.env.MOCK_AI === "true";
}

export async function extractTransactionFromText(
  text: string
): Promise<ExtractedTransactionCandidate> {
  if (isMockAiEnabled()) {
    console.log("[AI] MOCK MODE — Anthropic API not called");
    return extractTransactionFromTextMock(text);
  }

  console.log("[AI] REAL MODE — calling Anthropic API");

  const response = await anthropic.messages.create({
    model: EXTRACTION_MODEL,
    max_tokens: 512,
    system: SYSTEM_PROMPT,
    tools: [TRANSACTION_CANDIDATE_TOOL],
    tool_choice: { type: "tool", name: "record_transaction_candidate" },
    messages: [{ role: "user", content: text }],
  });

  const toolUseBlock = response.content.find((block) => block.type === "tool_use");

  if (!toolUseBlock || toolUseBlock.type !== "tool_use") {
    throw new Error("A IA não retornou uma estrutura via tool_use.");
  }

  return toolUseBlock.input as ExtractedTransactionCandidate;
}
