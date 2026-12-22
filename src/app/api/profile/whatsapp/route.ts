import { NextResponse } from 'next/server';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { sendWhatsAppOtp } from '@/lib/notifications/whatsapp';

const WHATSAPP_REGEX = /^628[0-9]{7,13}$/;
const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 menit
const MAX_OTP_ATTEMPTS = 5;

function normalizeWhatsApp(raw: string): string {
  let digits = raw.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+62')) {
    digits = '62' + digits.slice(3);
  } else if (digits.startsWith('08')) {
    digits = '62' + digits.slice(1);
  }
  return digits;
}

function hashOtp(userId: string, otp: string): string {
  const secret =
    process.env.SESSION_HMAC_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    'timsync-otp-fallback';
  return createHmac('sha256', secret).update(`${userId}:${otp}`).digest('hex');
}

const postSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('request_otp'),
    whatsapp_number: z.string().trim().min(8, 'Nomor WhatsApp wajib diisi.'),
  }),
  z.object({
    action: z.literal('verify_otp'),
    otp: z
      .string()
      .trim()
      .regex(/^[0-9]{6}$/, 'Kode OTP harus 6 digit angka.'),
  }),
]);

export async function POST(request: Request) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    if (parsed.data.action === 'request_otp') {
      const normalizedWa = normalizeWhatsApp(parsed.data.whatsapp_number);
      if (!WHATSAPP_REGEX.test(normalizedWa)) {
        return NextResponse.json(
          {
            error:
              'Nomor WhatsApp harus berformat 628... (10-16 digit angka, contoh: 6281234567890).',
          },
          { status: 400 }
        );
      }

      const { data: existingOwner } = await admin
        .from('profiles')
        .select('id')
        .eq('whatsapp_number', normalizedWa)
        .neq('id', profile.id)
        .maybeSingle();

      if (existingOwner) {
        return NextResponse.json(
          {
            error:
              'Nomor WhatsApp tersebut sudah terhubung ke akun lain. Gunakan nomor milik Anda sendiri.',
          },
          { status: 409 }
        );
      }

      const otp = String(randomInt(100000, 1000000));
      const otpHash = hashOtp(profile.id, otp);
      const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS).toISOString();

      const { error: upsertErr } = await admin
        .from('whatsapp_otp_verifications')
        .upsert(
          {
            user_id: profile.id,
            pending_number: normalizedWa,
            otp_hash: otpHash,
            attempts: 0,
            expires_at: expiresAt,
          },
          { onConflict: 'user_id' }
        );

      if (upsertErr) {
        return NextResponse.json(
          { error: 'Gagal membuat kode OTP.' },
          { status: 500 }
        );
      }

      const sendResult = await sendWhatsAppOtp({ to: normalizedWa, otp });
      if (!sendResult.ok) {
        return NextResponse.json(
          {
            error:
              'Gagal mengirim kode OTP ke WhatsApp. Periksa nomor Anda atau coba lagi nanti.',
          },
          { status: 502 }
        );
      }

      await recordAuditLog({
        actorId: profile.id,
        actorUsername: profile.username,
        actorRole: profile.role,
        teamId: profile.team_id,
        teamName: profile.team?.name ?? null,
        action: 'MINTA_OTP_WHATSAPP',
        targetType: 'profile',
        targetId: profile.id,
        details: { simulated: Boolean(sendResult.simulated) },
      });

      return NextResponse.json({
        ok: true,
        pendingNumber: normalizedWa,
        expiresInMinutes: 5,
        simulated: Boolean(sendResult.simulated),
      });
    }

    // verify_otp
    const { data: otpRow } = await admin
      .from('whatsapp_otp_verifications')
      .select('*')
      .eq('user_id', profile.id)
      .maybeSingle();

    if (!otpRow) {
      return NextResponse.json(
        { error: 'Tidak ada permintaan OTP aktif. Minta kode OTP baru.' },
        { status: 400 }
      );
    }

    if (new Date(otpRow.expires_at).getTime() < Date.now()) {
      await admin
        .from('whatsapp_otp_verifications')
        .delete()
        .eq('user_id', profile.id);
      return NextResponse.json(
        { error: 'Kode OTP sudah kadaluarsa. Silakan minta kode OTP baru.' },
        { status: 400 }
      );
    }

    if (otpRow.attempts >= MAX_OTP_ATTEMPTS) {
      await admin
        .from('whatsapp_otp_verifications')
        .delete()
        .eq('user_id', profile.id);
      return NextResponse.json(
        {
          error:
            'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.',
        },
        { status: 429 }
      );
    }

    const candidateHash = hashOtp(profile.id, parsed.data.otp);
    const isValid = timingSafeEqual(
      Buffer.from(candidateHash, 'hex'),
      Buffer.from(otpRow.otp_hash, 'hex')
    );

    if (!isValid) {
      const nextAttempts = otpRow.attempts + 1;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await admin
          .from('whatsapp_otp_verifications')
          .delete()
          .eq('user_id', profile.id);
        return NextResponse.json(
          {
            error:
              'Kode OTP salah dan batas 5 percobaan tercapai. Minta kode OTP baru.',
          },
          { status: 429 }
        );
      }

      await admin
        .from('whatsapp_otp_verifications')
        .update({ attempts: nextAttempts })
        .eq('user_id', profile.id);

      return NextResponse.json(
        {
          error: `Kode OTP salah. Sisa ${MAX_OTP_ATTEMPTS - nextAttempts} percobaan.`,
        },
        { status: 400 }
      );
    }

    const { data: conflict } = await admin
      .from('profiles')
      .select('id')
      .eq('whatsapp_number', otpRow.pending_number)
      .neq('id', profile.id)
      .maybeSingle();

    if (conflict) {
      return NextResponse.json(
        { error: 'Nomor WhatsApp sudah dipakai oleh akun lain.' },
        { status: 409 }
      );
    }

    const { data: updatedProfile, error: updateErr } = await admin
      .from('profiles')
      .update({
        whatsapp_number: otpRow.pending_number,
        whatsapp_verified: true,
      })
      .eq('id', profile.id)
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .single();

    if (updateErr || !updatedProfile) {
      return NextResponse.json(
        { error: 'Gagal menyimpan verifikasi WhatsApp.' },
        { status: 500 }
      );
    }

    await admin
      .from('whatsapp_otp_verifications')
      .delete()
      .eq('user_id', profile.id);

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: profile.team_id,
      teamName: profile.team?.name ?? null,
      action: 'VERIFIKASI_WHATSAPP',
      targetType: 'profile',
      targetId: profile.id,
    });

    return NextResponse.json({
      ok: true,
      whatsapp_number: updatedProfile.whatsapp_number,
      whatsapp_verified: updatedProfile.whatsapp_verified,
    });
  } catch (err) {
    console.error('[WHATSAPP_OTP_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const admin = createAdminClient();
    await Promise.all([
      admin
        .from('profiles')
        .update({ whatsapp_number: null, whatsapp_verified: false })
        .eq('id', profile.id),
      admin
        .from('whatsapp_otp_verifications')
        .delete()
        .eq('user_id', profile.id),
    ]);

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: profile.team_id,
      teamName: profile.team?.name ?? null,
      action: 'NONAKTIF_WHATSAPP',
      targetType: 'profile',
      targetId: profile.id,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[WHATSAPP_DISABLE_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
