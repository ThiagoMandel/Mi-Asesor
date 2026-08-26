import crypto from "node:crypto";
import { MessageDirection, MessageStatus, MessageType } from "@prisma/client";
import { prisma } from "@/lib/db";

export interface WhatsappInboundMessage {
  id: string;
  from: string;
  timestamp: string;
  type: string;
  text?: { body: string };
}

export interface WhatsappWebhookPayload {
  object?: string;
  entry?: Array<{
    id: string;
    changes: Array<{
      field: string;
      value: {
        messaging_product?: string;
        messages?: WhatsappInboundMessage[];
      };
    }>;
  }>;
}

const INBOUND_MESSAGE_TYPE_MAP: Record<string, MessageType> = {
  text: MessageType.TEXT,
  audio: MessageType.AUDIO,
  image: MessageType.IMAGE,
  interactive: MessageType.INTERACTIVE,
};

export function isValidWhatsappSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (!appSecret || !signatureHeader) return false;

  const [scheme, signature] = signatureHeader.split("=");
  if (scheme !== "sha256" || !signature) return false;

  const expected = crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");

  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(signature, "hex");
  if (expectedBuffer.length !== receivedBuffer.length) return false;

  return crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
}

export function extractInboundMessages(payload: WhatsappWebhookPayload): WhatsappInboundMessage[] {
  return (
    payload.entry?.flatMap((entry) =>
      entry.changes.flatMap((change) => change.value.messages ?? [])
    ) ?? []
  );
}

export async function storeInboundMessages(payload: WhatsappWebhookPayload): Promise<void> {
  const messages = extractInboundMessages(payload);

  for (const message of messages) {
    const user = await prisma.user.findUnique({
      where: { whatsappPhone: message.from },
      select: { id: true },
    });

    await prisma.whatsappMessage.upsert({
      where: { waMessageId: message.id },
      create: {
        userId: user?.id,
        waMessageId: message.id,
        direction: MessageDirection.INBOUND,
        messageType: INBOUND_MESSAGE_TYPE_MAP[message.type] ?? MessageType.OTHER,
        content: message.type === "text" ? message.text?.body ?? null : null,
        status: MessageStatus.RECEIVED,
      },
      update: {},
    });
  }
}
