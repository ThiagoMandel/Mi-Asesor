import { NextRequest, NextResponse } from "next/server";

import {
  isValidWhatsappSignature,
  storeInboundMessages,
  type WhatsappWebhookPayload,
} from "@/lib/whatsapp/webhook";

import { runFinancialPipeline } from "@/modules/transactions/pipeline";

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

  await storeInboundMessages(payload);
  await runFinancialPipeline(payload);

  return NextResponse.json(
    { received: true },
    { status: 200 },
  );
}
