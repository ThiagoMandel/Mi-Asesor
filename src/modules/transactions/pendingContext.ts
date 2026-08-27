import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { PendingTransactionContext } from "./classify";

export type { PendingTransactionContext } from "./classify";

const PENDING_CONTEXT_TTL_MS = 15 * 60 * 1000;

export async function getValidPendingContext(
  userId: string
): Promise<{ context: PendingTransactionContext; token: string } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { pendingContext: true, pendingToken: true, pendingExpiresAt: true },
  });

  if (!user?.pendingContext || !user.pendingToken || !user.pendingExpiresAt) {
    return null;
  }

  if (user.pendingExpiresAt.getTime() < Date.now()) {
    return null;
  }

  return {
    context: user.pendingContext as unknown as PendingTransactionContext,
    token: user.pendingToken,
  };
}

export async function savePendingContext(
  userId: string,
  context: PendingTransactionContext
): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: {
      pendingContext: context as unknown as Prisma.InputJsonValue,
      pendingToken: randomUUID(),
      pendingExpiresAt: new Date(Date.now() + PENDING_CONTEXT_TTL_MS),
    },
  });
}

/**
 * Consume atómicamente el contexto pendiente: mismo patrón que claimMessage()
 * en pipeline.ts. Solo la ejecución que logra este UPDATE (count === 1) gana
 * la carrera; otra ejecución concurrente ve count === 0 y trata el mensaje
 * como uno nuevo/suelto en vez de arriesgarse a duplicar o mezclar datos.
 */
export async function consumePendingContext(userId: string, token: string): Promise<boolean> {
  const result = await prisma.user.updateMany({
    where: { id: userId, pendingToken: token },
    data: { pendingToken: null, pendingContext: Prisma.JsonNull, pendingExpiresAt: null },
  });

  return result.count === 1;
}
