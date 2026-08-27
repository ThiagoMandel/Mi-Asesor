import { AiUsageKind, MessageStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendWhatsAppText } from "@/lib/whatsapp/client";
import { extractInboundMessages, type WhatsappWebhookPayload } from "@/lib/whatsapp/webhook";
import { extractTransactionFromText } from "@/lib/ai/client";
import { logAiUsage } from "@/lib/ai/usage-log";
import { parseAmountFromText } from "./amount";
import {
  buildCandidateFromPending,
  classifyDateHint,
  classifyTransactionType,
  looksLikeQuery,
} from "./classify";
import { FALLBACK_QUESTIONS, interpretExtraction } from "./interpret";
import { consumePendingContext, getValidPendingContext, savePendingContext } from "./pendingContext";
import { registerTransaction } from "./register";
import type { ExtractedTransactionCandidate } from "./types";

function normalizeBrazilianWhatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");

  if (digits.length === 12 && digits.startsWith("55")) {
    const ddd = digits.slice(2, 4);
    const local = digits.slice(4);

    return `55${ddd}9${local}`;
  }

  return digits;
}

const CURRENCY_PREFIX: Record<string, string> = {
  ARS: "$",
  USD: "US$",
  BRL: "R$",
  EUR: "€",
};

function formatAmount(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);

  return `${CURRENCY_PREFIX[currency] ?? `${currency} `}${formatted}`;
}

function capitalize(text: string): string {
  const trimmed = text.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

async function getOrCreateUser(phone: string) {
  const existing = await prisma.user.findUnique({ where: { whatsappPhone: phone } });
  if (existing) return existing;

  try {
    return await prisma.user.create({
      data: {
        whatsappPhone: phone,
        defaultCurrency: "ARS",
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Otra ejecución concurrente ganó la carrera de creación para el mismo teléfono.
      const user = await prisma.user.findUnique({ where: { whatsappPhone: phone } });
      if (user) return user;
    }
    throw error;
  }
}

/**
 * Reclama atómicamente el procesamiento de un WhatsappMessage: RECEIVED -> PROCESSING.
 * Solo la ejecución que logra este UPDATE (count === 1) continúa; cualquier otra
 * ejecución concurrente para el mismo waMessageId ve count === 0 y desiste. El
 * propio WHERE de la base de datos actúa como lock, así que esto funciona entre
 * múltiples instancias/serverless sin necesidad de un lock en memoria.
 */
async function claimMessage(waMessageId: string): Promise<boolean> {
  const claim = await prisma.whatsappMessage.updateMany({
    where: { waMessageId, status: MessageStatus.RECEIVED },
    data: { status: MessageStatus.PROCESSING },
  });

  return claim.count === 1;
}

/**
 * Marca un mensaje como PROCESSED sin haber creado una Transaction (caso ASK:
 * se le pidió más información al usuario, no hubo nada que registrar).
 */
async function markProcessedWithoutTransaction(waMessageId: string): Promise<void> {
  await prisma.whatsappMessage.updateMany({
    where: { waMessageId, status: MessageStatus.PROCESSING },
    data: { status: MessageStatus.PROCESSED },
  });
}

/**
 * Si algo falla después del claim pero antes de que la Transaction quede creada,
 * devolvemos el mensaje a RECEIVED (solo si sigue en PROCESSING) para que una
 * futura ejecución pueda volver a intentarlo. No hay reintento automático todavía
 * — esto solo deja la puerta abierta para uno.
 */
async function releaseMessageBackToReceived(waMessageId: string): Promise<void> {
  await prisma.whatsappMessage.updateMany({
    where: { waMessageId, status: MessageStatus.PROCESSING },
    data: { status: MessageStatus.RECEIVED },
  });
}

async function askAndFinish(waMessageId: string, phone: string, replyText: string): Promise<void> {
  await markProcessedWithoutTransaction(waMessageId);

  try {
    await sendWhatsAppText({
      to: normalizeBrazilianWhatsappNumber(phone),
      body: replyText,
    });
  } catch (sendError) {
    console.error(
      `[pipeline] Falló el envío de la respuesta de WhatsApp para el mensaje ${waMessageId}:`,
      sendError
    );
  }
}

export async function runFinancialPipeline(payload: WhatsappWebhookPayload): Promise<void> {
  const messages = extractInboundMessages(payload);

  for (const message of messages) {
    let claimed = false;

    try {
      if (message.type !== "text" || !message.text?.body) {
        continue;
      }

      const text = message.text.body;

      claimed = await claimMessage(message.id);
      if (!claimed) {
        // Ya fue reclamado o ya está en un estado terminal por otra ejecución.
        continue;
      }

      const user = await getOrCreateUser(message.from);

      let candidate: ExtractedTransactionCandidate | null = null;

      const pending = await getValidPendingContext(user.id);

      if (pending && classifyTransactionType(text) === null) {
        // El mensaje no tiene verbo propio — es un fragmento, intenta completar
        // el contexto pendiente (100% determinístico, sin IA).
        const parsedAmount = parseAmountFromText(text);

        if (parsedAmount.status === "single") {
          const consumed = await consumePendingContext(user.id, pending.token);

          if (consumed) {
            candidate = buildCandidateFromPending(pending.context, parsedAmount.value, text);
          }
          // Si no se pudo consumir (perdió la carrera contra otro mensaje),
          // sigue como mensaje suelto por el flujo estándar de abajo.
        } else {
          // Todavía no hay un monto claro — repetimos la pregunta, el pending sigue vivo.
          const replyText =
            parsedAmount.status === "ambiguous"
              ? FALLBACK_QUESTIONS.multipleAmounts
              : FALLBACK_QUESTIONS.missingAmount;

          await askAndFinish(message.id, message.from, replyText);
          continue;
        }
      } else if (pending) {
        // El mensaje tiene su propio verbo — es una frase nueva y completa,
        // no una respuesta al pending. Se descarta el contexto viejo.
        await consumePendingContext(user.id, pending.token);
      }

      if (!candidate) {
        // Flujo estándar: sin contexto pendiente activo (o recién descartado).
        const parsedAmount = parseAmountFromText(text);

        if (parsedAmount.status !== "single") {
          let replyText: string;

          if (parsedAmount.status === "ambiguous") {
            replyText = FALLBACK_QUESTIONS.multipleAmounts;
          } else if (looksLikeQuery(text)) {
            // Pregunta ("¿Cuánto gasté este mes?"): comportamiento sin cambios,
            // no implementamos intents de consulta todavía.
            replyText = FALLBACK_QUESTIONS.missingAmount;
          } else {
            const type = classifyTransactionType(text);

            if (type) {
              // Se reconoce el verbo (gasto/ingreso) pero falta el monto —
              // guardamos el mínimo necesario para completar en el próximo mensaje.
              await savePendingContext(user.id, {
                type,
                dateHint: classifyDateHint(text),
                categoryHint: text,
                originalText: text,
              });
            }

            replyText = FALLBACK_QUESTIONS.missingAmount;
          }

          await askAndFinish(message.id, message.from, replyText);
          continue;
        }

        const aiOutcome = await extractTransactionFromText(text);

        if (aiOutcome.usage) {
          await logAiUsage({
            userId: user.id,
            waMessageId: message.id,
            kind: AiUsageKind.EXTRACTION,
            usage: aiOutcome.usage,
          });
        }

        candidate = aiOutcome.candidate;
      }

      const result = await interpretExtraction(candidate, user, text);

      let replyText: string;

      if (result.decision === "REGISTER") {
        // Crea la Transaction y marca PROCESSED en una única transacción de banco.
        await registerTransaction(user.id, message.id, result, text);

        const place = result.description?.trim() || result.categoryName;
        const verb = result.type === "INCOME" ? "un ingreso" : "un gasto";
        const amountText = formatAmount(result.amount, result.currency);
        const dateSuffix = result.dateHint === "yesterday" ? " de ayer" : "";

        replyText = place
          ? `✅ ¡Listo! Registré ${verb} de ${amountText} en ${capitalize(place)}${dateSuffix}.`
          : `✅ ¡Listo! Registré ${verb} de ${amountText}${dateSuffix}.`;
      } else {
        await markProcessedWithoutTransaction(message.id);
        replyText = result.question;
      }

      try {
        await sendWhatsAppText({
          to: normalizeBrazilianWhatsappNumber(message.from),
          body: replyText,
        });
      } catch (sendError) {
        // El mensaje ya quedó PROCESSED (con o sin Transaction) — no se revierte
        // por un fallo de envío. Todavía no hay reintento automático de la respuesta.
        console.error(
          `[pipeline] Falló el envío de la respuesta de WhatsApp para el mensaje ${message.id}:`,
          sendError
        );
      }
    } catch (error) {
      console.error(`[pipeline] Error procesando el mensaje ${message.id}:`, error);

      if (claimed) {
        try {
          await releaseMessageBackToReceived(message.id);
        } catch (releaseError) {
          console.error(
            `[pipeline] No se pudo devolver el mensaje ${message.id} a RECEIVED:`,
            releaseError
          );
        }
      }
    }
  }
}
