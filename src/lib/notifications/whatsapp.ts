export interface SendWhatsAppInput {
  to: string; // Format: 628...
  title: string;
  body: string;
  url?: string;
}

export interface SendWhatsAppOtpInput {
  to: string;
  otp: string;
}

function getCloudConfig() {
  const cloudToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const templateName =
    process.env.WHATSAPP_TEMPLATE_NAME?.trim() || 'timsync_notification';
  const otpTemplateName =
    process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || 'timsync_otp';
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG?.trim() || 'id';

  if (cloudToken && phoneNumberId) {
    return {
      cloudToken,
      phoneNumberId,
      templateName,
      otpTemplateName,
      templateLang,
    };
  }
  return null;
}

/**
 * Mengirim notifikasi WhatsApp.
 * - Jika memakai Cloud API Meta, wajib menggunakan Message Template agar terkirim di luar jendela 24 jam.
 * - Jika memakai Gateway HTTP, mengirim pesan teks.
 * - Kegagalan pengiriman hanya dicatat di log dan tidak pernah melempar error ke aksi utama.
 */
export async function sendWhatsAppNotification(
  input: SendWhatsAppInput
): Promise<{ ok: boolean; simulated?: boolean }> {
  const cloud = getCloudConfig();
  if (cloud) {
    try {
      const bodyParam = input.url
        ? `${input.body} (${input.url})`
        : input.body;

      const res = await fetch(
        `https://graph.facebook.com/v21.0/${cloud.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloud.cloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: input.to,
            type: 'template',
            template: {
              name: cloud.templateName,
              language: { code: cloud.templateLang },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: input.title.slice(0, 120) },
                    { type: 'text', text: bodyParam.slice(0, 500) },
                  ],
                },
              ],
            },
          }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        console.error('[WHATSAPP_CLOUD_FAILED]', res.status, errText);
        return { ok: false };
      }
      return { ok: true };
    } catch (err) {
      console.error('[WHATSAPP_CLOUD_ERROR]', err);
      return { ok: false };
    }
  }

  const gatewayUrl = process.env.WHATSAPP_GATEWAY_URL?.trim();
  const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN?.trim();

  if (gatewayUrl && gatewayToken) {
    const messageText = input.url
      ? `*${input.title}*\n${input.body}\n\nBuka: ${input.url}`
      : `*${input.title}*\n${input.body}`;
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
        return { ok: false };
      }
      return { ok: true };
    } catch (err) {
      console.error('[WHATSAPP_GATEWAY_ERROR]', err);
      return { ok: false };
    }
  }

  console.info('[SIMULASI WHATSAPP]', {
    to: input.to,
    title: input.title,
    body: input.body,
    url: input.url ?? null,
  });
  return { ok: true, simulated: true };
}

/**
 * Mengirim kode OTP verifikasi WhatsApp (memakai template OTP di Cloud API).
 */
export async function sendWhatsAppOtp(
  input: SendWhatsAppOtpInput
): Promise<{ ok: boolean; simulated?: boolean }> {
  const cloud = getCloudConfig();
  if (cloud) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${cloud.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloud.cloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: input.to,
            type: 'template',
            template: {
              name: cloud.otpTemplateName,
              language: { code: cloud.templateLang },
              components: [
                {
                  type: 'body',
                  parameters: [{ type: 'text', text: input.otp }],
                },
              ],
            },
          }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        console.error('[WHATSAPP_OTP_CLOUD_FAILED]', res.status, errText);
        return { ok: false };
      }
      return { ok: true };
    } catch (err) {
      console.error('[WHATSAPP_OTP_CLOUD_ERROR]', err);
      return { ok: false };
    }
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
          message: `Kode verifikasi TimSync Anda: ${input.otp}. Berlaku 5 menit. Jangan bagikan kode ini kepada siapa pun.`,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        console.error('[WHATSAPP_OTP_GATEWAY_FAILED]', res.status, errText);
        return { ok: false };
      }
      return { ok: true };
    } catch (err) {
      console.error('[WHATSAPP_OTP_GATEWAY_ERROR]', err);
      return { ok: false };
    }
  }

  console.info('[SIMULASI WHATSAPP OTP]', {
    to: input.to,
    info: 'OTP dikirim dalam mode simulasi (lihat server log untuk pengujian lokal).',
    otp: input.otp,
  });
  return { ok: true, simulated: true };
}
