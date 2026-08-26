interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
  cacheWritePerMillion: number;
  cacheReadPerMillion: number;
}

/**
 * Precios en USD por millón de tokens.
 *
 * inputPerMillion / outputPerMillion: precio oficial de Anthropic para el
 * modelo usado en este proyecto (claude-haiku-4-5), vigente al momento de esta
 * implementación (2026): USD 1.00 / USD 5.00 por millón de tokens. Alta confianza.
 *
 * cacheWritePerMillion / cacheReadPerMillion: siguen la convención documentada
 * por Anthropic (~1.25x el precio de input para escritura de caché, ~0.1x para
 * lectura de caché) — es la regla general, no un valor específico re-verificado
 * para Haiku 4.5. INCERTIDUMBRE: si Anthropic public a un multiplicador exacto
 * distinto para este modelo, este valor debería actualizarse. En la práctica
 * esto no afecta el costo calculado hoy: el pipeline todavía no usa prompt
 * caching, así que cacheCreationTokens/cacheReadTokens siempre llegan en 0.
 */
const PRICING_TABLE: Record<string, ModelPricing> = {
  "claude-haiku-4-5-20251001": {
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
    cacheWritePerMillion: 1.25,
    cacheReadPerMillion: 0.1,
  },
};

export interface AnthropicCostInput {
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheCreationTokens: number | null;
  cacheReadTokens: number | null;
}

/**
 * Calcula el costo estimado en USD de una llamada a la API de Anthropic.
 * Devuelve null cuando no hay tabla de precios para el modelo, o cuando faltan
 * los tokens básicos (input/output) — p. ej. una llamada que falló antes de
 * completarse, sin usage disponible.
 */
export function calculateAnthropicCost(params: AnthropicCostInput): number | null {
  const pricing = PRICING_TABLE[params.model];

  if (!pricing) {
    console.warn(
      `[ai-pricing] Sin tabla de precios para el modelo "${params.model}" — costo no calculado.`
    );
    return null;
  }

  if (params.inputTokens === null || params.outputTokens === null) {
    return null;
  }

  return (
    (params.inputTokens / 1_000_000) * pricing.inputPerMillion +
    (params.outputTokens / 1_000_000) * pricing.outputPerMillion +
    ((params.cacheCreationTokens ?? 0) / 1_000_000) * pricing.cacheWritePerMillion +
    ((params.cacheReadTokens ?? 0) / 1_000_000) * pricing.cacheReadPerMillion
  );
}
