import { NextRequest, NextResponse } from "next/server";

import {
  isValidWhatsappSignature,
  storeInboundMessages,
  type WhatsappWebhookPayload,
} from "@/lib/whatsapp/webhook";

import { sendWhatsAppText } from "@/lib/whatsapp/client";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }

  return NextResponse.json(
    { error: "verification_failed" },
    { status: 403 },
  );
}

function normalizeBrazilianWhatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");

  if (digits.length === 12 && digits.startsWith("55")) {
    const ddd = digits.slice(2, 4);
    const local = digits.slice(4);

    return `55${ddd}9${local}`;
  }

  return digits;
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();

  if (
    !isValidWhatsappSignature(
      rawBody,
      request.headers.get("x-hub-signature-256"),
    )
  ) {
    return NextResponse.json(
      { error: "invalid_signature" },
      { status: 401 },
    );
  }

  let payload: WhatsappWebhookPayload;

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: "invalid_payload" },
      { status: 400 },
    );
  }

  // Primeiro continuamos salvando a mensagem normalmente.
  await storeInboundMessages(payload);

  // Resposta automÃ¡tica temporÃ¡ria para o primeiro teste.
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const messages = change.value?.messages ?? [];

      for (const message of messages) {
        if (
          message.type !== "text" ||
          !message.from ||
          !message.text?.body
        ) {
          continue;
        }

        console.log("WHATSAPP MESSAGE FROM:", message.from);

        await sendWhatsAppText({
          to: normalizeBrazilianWhatsappNumber(message.from),
          body: "OlÃ¡! ðŸ‘‹ Sou o Mi Asesor. Recebi sua mensagem. Como posso ajudar?",
        });
      }
    }
  }

  return NextResponse.json(
    { received: true },
    { status: 200 },
  );
}

