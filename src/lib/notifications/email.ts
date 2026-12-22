export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  url?: string;
}

/**
 * Mengirim email notifikasi melalui Resend API.
 * Jika RESEND_API_KEY belum diisi, menulis simulasi pengiriman ke log server.
 */
export async function sendEmailNotification(
  input: SendEmailInput
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || 'TimSync <noreply@timsync.local>';

  if (!apiKey) {
    console.info('[SIMULASI EMAIL]', {
      to: input.to,
      from,
      subject: input.subject,
      text: input.text,
      url: input.url ?? null,
    });
    return;
  }

  try {
    const bodyText = input.url
      ? `${input.text}\n\nBuka di TimSync: ${input.url}`
      : input.text;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        text: bodyText,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('[EMAIL_SEND_FAILED]', res.status, errText);
    }
  } catch (err) {
    console.error('[EMAIL_SEND_ERROR]', err);
  }
}
