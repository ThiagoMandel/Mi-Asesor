const WHATSAPP_API_BASE_URL = "https://graph.facebook.com/v26.0";

type SendWhatsAppTextParams = {
  to: string;
  body: string;
};

export async function sendWhatsAppText({
  to,
  body,
}: SendWhatsAppTextParams) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  console.log("WA DEBUG PHONE ID:", phoneNumberId);
console.log(
  "WA DEBUG TOKEN:",
  token ? `${token.slice(0, 8)}...${token.slice(-8)}` : "MISSING"
);

  if (!token) {
    throw new Error("WHATSAPP_TOKEN nÃ£o configurado");
  }

  if (!phoneNumberId) {
    throw new Error("WHATSAPP_PHONE_NUMBER_ID nÃ£o configurado");
  }

  const response = await fetch(
    `${WHATSAPP_API_BASE_URL}/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: {
          body,
        },
      }),
    },
  );

  const data = await response.json();

  if (!response.ok) {
    console.error("WhatsApp API error:", data);
    throw new Error(
      `WhatsApp API error: ${response.status} ${JSON.stringify(data)}`,
    );
  }

  return data;
}
