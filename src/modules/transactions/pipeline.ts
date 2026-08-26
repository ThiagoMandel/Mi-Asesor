import { AiUsageKind, MessageStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendWhatsAppText } from "@/lib/whatsapp/client";
import { extractInboundMessages, type WhatsappWebhookPayload } from "@/lib/whatsapp/webhook";
import { extractTransactionFromText } from "@/lib/ai/client";
import { logAiUsage } from "@/lib/ai/usage-log";
import { parseAmountFromText } from "./amount";
import { FALLBACK_QUESTIONS, interpretExtraction } from "./interpret";
import { registerTransaction } from "./register";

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

      // Gate determinístico: si el texto no tiene un único monto reconocible,
      // el resultado siempre termina en ASK — no vale la pena (ni cuesta)
      // llamar a la IA para eso. Esta es la única economía de esta etapa: no
      // se introduce ningún registro automático de Transaction sin pasar por
      // interpretExtraction()/la IA.
      const parsedAmount = parseAmountFromText(text);

      let replyText: string;

      if (parsedAmount.status !== "single") {
        replyText =
          parsedAmount.status === "ambiguous"
            ? FALLBACK_QUESTIONS.multipleAmounts
            : FALLBACK_QUESTIONS.missingAmount;

        await markProcessedWithoutTransaction(message.id);
      } else {
        const aiOutcome = await extractTransactionFromText(text);

        if (aiOutcome.usage) {
          await logAiUsage({
            userId: user.id,
            waMessageId: message.id,
            kind: AiUsageKind.EXTRACTION,
            usage: aiOutcome.usage,
          });
        }

        const result = await interpretExtraction(aiOutcome.candidate, user, text);

        if (result.decision === "REGISTER") {
          // Crea la Transaction y marca PROCESSED en una única transacción de banco.
          await registerTransaction(user.id, message.id, result, text);

          const place = result.description?.trim() || result.categoryName;
          const verb = result.type === "INCOME" ? "un ingreso" : "un gasto";
          const amountText = formatAmount(result.amount, result.currency);

          replyText = place
            ? `✅ ¡Listo! Registré ${verb} de ${amountText} en ${capitalize(place)}.`
            : `✅ ¡Listo! Registré ${verb} de ${amountText}.`;
        } else {
          await markProcessedWithoutTransaction(message.id);
          replyText = result.question;
        }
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
