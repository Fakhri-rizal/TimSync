import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';

function csvEscape(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (safe.includes('"') || safe.includes(',') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function GET(request: Request) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }
    if (profile.role !== 'admin') {
      return NextResponse.json(
        { error: 'Hanya Admin yang dapat mengakses riwayat aktivitas.' },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const action = url.searchParams.get('action')?.trim() || '';
    const teamId = url.searchParams.get('teamId')?.trim() || '';
    const actor = url.searchParams.get('actor')?.trim() || '';
    const dateFrom = url.searchParams.get('from')?.trim() || '';
    const dateTo = url.searchParams.get('to')?.trim() || '';
    const format = url.searchParams.get('format')?.trim() || 'json';

    const admin = createAdminClient();
    let query = admin
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(format === 'csv' ? 2000 : 200);

    if (action) query = query.eq('action', action);
    if (teamId) query = query.eq('team_id', teamId);
    if (actor) query = query.ilike('actor_username', `%${actor}%`);
    if (dateFrom) {
      query = query.gte('created_at', new Date(`${dateFrom}T00:00:00+07:00`).toISOString());
    }
    if (dateTo) {
      query = query.lte('created_at', new Date(`${dateTo}T23:59:59+07:00`).toISOString());
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { error: 'Gagal memuat riwayat aktivitas.' },
        { status: 500 }
      );
    }

    const logs = data ?? [];

    if (format === 'csv') {
      const header = [
        'Waktu (WIB)',
        'Pelaku',
        'Peran',
        'Tim',
        'Aksi',
        'Tipe Target',
        'ID Target',
        'Detail',
      ].join(',');

      const rows = logs.map((row) => {
        const wibTime = new Intl.DateTimeFormat('id-ID', {
          dateStyle: 'short',
          timeStyle: 'medium',
          timeZone: 'Asia/Jakarta',
        }).format(new Date(row.created_at));

        return [
          csvEscape(wibTime),
          csvEscape(row.actor_username),
          csvEscape(row.actor_role),
          csvEscape(row.team_name ?? '-'),
          csvEscape(row.action),
          csvEscape(row.target_type ?? '-'),
          csvEscape(row.target_id ?? '-'),
          csvEscape(JSON.stringify(row.details ?? {})),
        ].join(',');
      });

      const csvContent = '\uFEFF' + [header, ...rows].join('\n');
      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="riwayat-timsync-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return NextResponse.json({ logs });
  } catch (err) {
    console.error('[AUDIT_LOGS_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
