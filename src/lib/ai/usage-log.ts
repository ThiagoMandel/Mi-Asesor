import { AiProvider, type AiUsageKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AiUsageMetadata } from "./types.ts";

interface LogAiUsageParams {
  userId: string | null;
  waMessageId: string | null;
  kind: AiUsageKind;
  usage: AiUsageMetadata;
}

/**
 * Registra el uso de IA en AiUsageLog. El ledger de costo es observabilidad,
 * no parte de la transacción financiera: si esta escritura falla, el error se
 * loguea y se descarta — nunca debe impedir el registro de una Transaction real.
 */
export async function logAiUsage(params: LogAiUsageParams): Promise<void> {
  try {
    await prisma.aiUsageLog.create({
      data: {
        userId: params.userId,
        waMessageId: params.waMessageId,
        kind: params.kind,
        provider: AiProvider.ANTHROPIC,
        model: params.usage.model,
        inputTokens: params.usage.inputTokens,
        outputTokens: params.usage.outputTokens,
        cacheCreationTokens: params.usage.cacheCreationTokens,
        cacheReadTokens: params.usage.cacheReadTokens,
        estimatedCostUsd: params.usage.estimatedCostUsd,
        latencyMs: params.usage.latencyMs,
        success: params.usage.success,
      },
    });
  } catch (error) {
    console.error("[ai-usage-log] No se pudo registrar el uso de IA:", error);
  }
}
