import { MessageStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { RegisterDecision } from "./types";

export async function registerTransaction(
  userId: string,
  waMessageId: string,
  decision: RegisterDecision,
  rawInput: string
) {
  return prisma.$transaction(async (tx) => {
    const transaction = await tx.transaction.create({
      data: {
        userId,
        categoryId: decision.categoryId,
        type: decision.type,
        amount: decision.amount,
        currency: decision.currency,
        description: decision.description,
        occurredAt: decision.occurredAt,
        source: "WHATSAPP_TEXT",
        rawInput,
        aiCategorized: decision.aiCategorized,
        aiConfidence: decision.aiConfidence,
      },
    });

    // Misma transacción de banco: si esta actualización falla, la creación de la
    // Transaction de arriba también sufre rollback (y viceversa) — no puede quedar
    // una Transaction sin el vínculo, ni un WhatsappMessage marcado PROCESSED sin
    // una Transaction real detrás.
    await tx.whatsappMessage.update({
      where: { waMessageId },
      data: {
        status: MessageStatus.PROCESSED,
        relatedTransactionId: transaction.id,
      },
    });

    return transaction;
  });
}
