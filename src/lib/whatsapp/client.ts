const WHATSAPP_API_BASE_URL = "https://graph.facebook.com/v26.0";

type SendWhatsAppTextParams = {
  to: string;
  body: string;
};

export async function sendWhatsAppText({
  to,
  body,
}: SendWhatsAppTextParams) {
  // .trim() defensivo: espacos/quebras de linha coladas por engano no valor da
  // variável de ambiente (comum ao copiar/colar no painel da Vercel) corrompem
  // o header "Authorization: Bearer <token>" e a Meta responde com o mesmo erro
  // 190 de um token realmente inválido, sem nenhuma pista visual do motivo.
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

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
