import Anthropic from "@anthropic-ai/sdk";
import type { ExtractedTransactionCandidate } from "@/modules/transactions/types";
import { extractTransactionFromTextMock } from "./mock.ts";
import { calculateAnthropicCost } from "./pricing.ts";
import type { AiExtractionResult, AiUsageMetadata } from "./types.ts";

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

/**
 * Kill switch global. AI_ENABLED=true (o ausente) es el estado normal.
 * AI_ENABLED=false desactiva cualquier llamada real a Anthropic, sin importar
 * MOCK_AI. Solo la literal string "false" desactiva — cualquier otro valor
 * (ausente, "true", typo) mantiene el comportamiento actual por seguridad.
 */
function isAiEnabled(): boolean {
  return process.env.AI_ENABLED !== "false";
}

const AI_DISABLED_CANDIDATE: ExtractedTransactionCandidate = {
  type: null,
  amount: null,
  currency: null,
  currency_explicit: false,
  category_hint: null,
  merchant_or_description: null,
  date_hint: null,
  ambiguous: true,
  clarifying_question_es_ar:
    "Por ahora no puedo procesar mensajes — probá de nuevo un poco más tarde.",
};

const AI_ERROR_CANDIDATE: ExtractedTransactionCandidate = {
  type: null,
  amount: null,
  currency: null,
  currency_explicit: false,
  category_hint: null,
  merchant_or_description: null,
  date_hint: null,
  ambiguous: true,
  clarifying_question_es_ar:
    "Tuve un problema para procesar tu mensaje. ¿Podés intentar de nuevo en un momento?",
};

export async function extractTransactionFromText(text: string): Promise<AiExtractionResult> {
  if (isMockAiEnabled()) {
    console.log("[AI] MOCK MODE — Anthropic API not called");
    const candidate = await extractTransactionFromTextMock(text);
    // Modo mock: no hubo ninguna llamada real, no se contabiliza en AiUsageLog.
    return { candidate, usage: null };
  }

  if (!isAiEnabled()) {
    console.log("[AI] AI DISABLED — Anthropic API not called");
    // Kill switch activo: tampoco hubo llamada real, no se contabiliza.
    return { candidate: AI_DISABLED_CANDIDATE, usage: null };
  }

  console.log("[AI] REAL MODE — calling Anthropic API");

  const startedAt = Date.now();

  try {
    const response = await anthropic.messages.create({
      model: EXTRACTION_MODEL,
      max_tokens: 512,
      system: SYSTEM_PROMPT,
      tools: [TRANSACTION_CANDIDATE_TOOL],
      tool_choice: { type: "tool", name: "record_transaction_candidate" },
      messages: [{ role: "user", content: text }],
    });

    const latencyMs = Date.now() - startedAt;

    const toolUseBlock = response.content.find((block) => block.type === "tool_use");

    if (!toolUseBlock || toolUseBlock.type !== "tool_use") {
      throw new Error("A IA não retornou uma estrutura via tool_use.");
    }

    // La versión instalada del SDK (@anthropic-ai/sdk 0.32.1) tipa Usage solo con
    // input_tokens/output_tokens — los campos de cache ya existen en la API real,
    // pero no están declarados en el tipo de esta versión del SDK. Los leemos con
    // una extensión de tipo local en vez de "any", sin necesitar actualizar el SDK.
    const usageWithCache = response.usage as Anthropic.Usage & {
      cache_creation_input_tokens?: number | null;
      cache_read_input_tokens?: number | null;
    };

    const usage: AiUsageMetadata = {
      model: response.model,
      inputTokens: usageWithCache.input_tokens ?? null,
      outputTokens: usageWithCache.output_tokens ?? null,
      cacheCreationTokens: usageWithCache.cache_creation_input_tokens ?? null,
      cacheReadTokens: usageWithCache.cache_read_input_tokens ?? null,
      stopReason: response.stop_reason,
      latencyMs,
      success: true,
      estimatedCostUsd: null,
    };

    usage.estimatedCostUsd = calculateAnthropicCost({
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheCreationTokens: usage.cacheCreationTokens,
      cacheReadTokens: usage.cacheReadTokens,
    });

    return {
      candidate: toolUseBlock.input as ExtractedTransactionCandidate,
      usage,
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;

    if (error instanceof Anthropic.APIError) {
      console.error(`[AI] Error de la API de Anthropic (status ${error.status}):`, error.message);
    } else {
      console.error("[AI] Error inesperado llamando a Anthropic:", error);
    }

    // La SDK no expone usage parcial en respuestas de error — solo un Message
    // completo lo trae. Se contabiliza igual el intento, con tokens/costo null.
    const usage: AiUsageMetadata = {
      model: EXTRACTION_MODEL,
      inputTokens: null,
      outputTokens: null,
      cacheCreationTokens: null,
      cacheReadTokens: null,
      estimatedCostUsd: null,
      stopReason: null,
      latencyMs,
      success: false,
    };

    return { candidate: AI_ERROR_CANDIDATE, usage };
  }
}
