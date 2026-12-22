export interface SendWhatsAppInput {
  to: string; // Format: 628...
  title: string;
  body: string;
  url?: string;
}

/**
 * Mengirim notifikasi WhatsApp melalui:
 * 1) WhatsApp Cloud API Meta (WHATSAPP_CLOUD_TOKEN + WHATSAPP_PHONE_NUMBER_ID), atau
 * 2) Gateway HTTP (WHATSAPP_GATEWAY_URL + WHATSAPP_GATEWAY_TOKEN).
 * Jika kunci belum diisi di .env.local, menulis simulasi pengiriman ke log server.
 */
export async function sendWhatsAppNotification(
  input: SendWhatsAppInput
): Promise<void> {
  const messageText = input.url
    ? `*${input.title}*\n${input.body}\n\nBuka: ${input.url}`
    : `*${input.title}*\n${input.body}`;

  const cloudToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

  if (cloudToken && phoneNumberId) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: input.to,
            type: 'text',
            text: { body: messageText },
          }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        console.error('[WHATSAPP_CLOUD_FAILED]', res.status, errText);
      }
    } catch (err) {
      console.error('[WHATSAPP_CLOUD_ERROR]', err);
    }
    return;
  }

  const gatewayUrl = process.env.WHATSAPP_GATEWAY_URL?.trim();
  const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN?.trim();

  if (gatewayUrl && gatewayToken) {
    try {
      const res = await fetch(gatewayUrl, {
        method: 'POST',
        headers: {
          Authorization: gatewayToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target: input.to,
          message: messageText,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        console.error('[WHATSAPP_GATEWAY_FAILED]', res.status, errText);
      }
    } catch (err) {
      console.error('[WHATSAPP_GATEWAY_ERROR]', err);
    }
    return;
  }

  console.info('[SIMULASI WHATSAPP]', {
    to: input.to,
    title: input.title,
    body: input.body,
    url: input.url ?? null,
  });
}
