import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

function extractSetCookies(headers: Headers): string {
  const raw = headers.getSetCookie ? headers.getSetCookie() : [];
  if (raw.length > 0) {
    return raw.map((c) => c.split(';')[0]).join('; ');
  }
  const single = headers.get('set-cookie');
  if (!single) return '';
  return single
    .split(/,(?=[^;]+=[^;]+)/)
    .map((c) => c.split(';')[0].trim())
    .join('; ');
}

async function timeMs(fn: () => Promise<void>): Promise<number> {
  const start = performance.now();
  await fn();
  return Math.round(performance.now() - start);
}

async function main() {
  loadEnvLocal();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const secretKey = process.env.SUPABASE_SECRET_KEY!;
  const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const runId = randomBytes(4).toString('hex');
  const tempPassword = `Perf!${randomBytes(8).toString('hex')}`;
  const createdUserIds: string[] = [];
  let createdTeamId: string | null = null;

  async function createUser(
    username: string,
    role: 'manpro' | 'ketua' | 'anggota',
    teamId: string | null
  ) {
    const email = `perf_${runId}_${username}@internal.timsync.local`;
    const { data: authData, error } = await admin.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
    });
    if (error || !authData.user) throw new Error(error?.message);
    createdUserIds.push(authData.user.id);
    await admin.from('profiles').insert({
      id: authData.user.id,
      username,
      full_name: `Perf ${username}`,
      role,
      team_id: teamId,
      must_change_password: false,
      is_active: true,
    });
    return authData.user.id;
  }

  try {
    const manproId = await createUser(`manpro_${runId}`, 'manpro', null);
    const { data: team } = await admin
      .from('teams')
      .insert({
        name: `Tim Perf ${runId}`,
        code: `PF${runId.toUpperCase()}`,
        created_by: manproId,
        is_active: true,
      })
      .select('*')
      .single();
    createdTeamId = team!.id;

    const ketuaUsername = `ketua_${runId}`;
    await createUser(ketuaUsername, 'ketua', createdTeamId);
    const anggotaId = await createUser(
      `anggota_${runId}`,
      'anggota',
      createdTeamId
    );

    let cookie = '';
    const loginMs = await timeMs(async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'team',
          teamCode: team!.code,
          username: ketuaUsername,
          password: tempPassword,
        }),
      });
      if (!res.ok) throw new Error(`Login gagal: ${res.status}`);
      cookie = extractSetCookies(res.headers);
    });

    const dashMs = await timeMs(async () => {
      const res = await fetch(`${baseUrl}/dashboard`, {
        headers: { Cookie: cookie },
      });
      if (!res.ok) throw new Error(`Dashboard gagal: ${res.status}`);
      await res.text();
    });

    const menuTugasMs = await timeMs(async () => {
      const res = await fetch(`${baseUrl}/tugas`, {
        headers: { Cookie: cookie },
      });
      if (!res.ok) throw new Error(`Menu tugas gagal: ${res.status}`);
      await res.text();
    });

    const menuAnggotaMs = await timeMs(async () => {
      const res = await fetch(`${baseUrl}/anggota`, {
        headers: { Cookie: cookie },
      });
      if (!res.ok) throw new Error(`Menu anggota gagal: ${res.status}`);
      await res.text();
    });

    const saveTaskMs = await timeMs(async () => {
      const res = await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
        },
        body: JSON.stringify({
          title: `Tugas Benchmark ${runId}`,
          description: 'Uji kecepatan simpan tugas',
          priority: 'sedang',
          deadline: new Date(Date.now() + 86400000).toISOString(),
          assignAll: false,
          assigneeIds: [anggotaId],
        }),
      });
      if (!res.ok) throw new Error(`Simpan tugas gagal: ${res.status}`);
      await res.json();
    });

    console.log('=== HASIL BENCHMARK PERFORMA (BUILD PRODUKSI) ===');
    console.log(`1. Login (POST /api/auth/login): ${loginMs} ms`);
    console.log(`2. Buka Dasbor (GET /dashboard): ${dashMs} ms`);
    console.log(`3. Pindah Menu Tugas (GET /tugas): ${menuTugasMs} ms`);
    console.log(`4. Pindah Menu Anggota (GET /anggota): ${menuAnggotaMs} ms`);
    console.log(`5. Simpan Tugas (POST /api/tasks): ${saveTaskMs} ms`);
  } finally {
    if (createdTeamId) {
      await admin.from('tasks').delete().eq('team_id', createdTeamId);
      await admin.from('teams').delete().eq('id', createdTeamId);
    }
    for (const uid of createdUserIds) {
      await admin.from('profiles').delete().eq('id', uid);
      await admin.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((err) => {
  console.error('Benchmark gagal:', err.message);
  process.exit(1);
});
