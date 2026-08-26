import type { ExtractedTransactionCandidate } from "@/modules/transactions/types";

export interface AiUsageMetadata {
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheCreationTokens: number | null;
  cacheReadTokens: number | null;
  estimatedCostUsd: number | null;
  stopReason: string | null;
  latencyMs: number;
  success: boolean;
}

export interface AiExtractionResult {
  candidate: ExtractedTransactionCandidate;
  /**
   * null significa que ninguna llamada real a Anthropic fue intentada
   * (MOCK_AI=true o AI_ENABLED=false) — no debe registrarse en AiUsageLog.
   * Un objeto con success:false representa un intento real que falló y sí
   * debe contabilizarse.
   */
  usage: AiUsageMetadata | null;
}
