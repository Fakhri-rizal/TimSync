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

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function timeMs(fn: () => Promise<void>): Promise<number> {
  const start = performance.now();
  await fn();
  return Math.round(performance.now() - start);
}

async function main() {
  loadEnvLocal();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const secretKey = process.env.SUPABASE_SECRET_KEY!;
  const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(supabaseUrl, publishableKey, {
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
    return { id: authData.user.id, email };
  }

  try {
    const manpro = await createUser(`manpro_${runId}`, 'manpro', null);
    const { data: team } = await admin
      .from('teams')
      .insert({
        name: `Tim Perf ${runId}`,
        code: `PF${runId.toUpperCase()}`,
        created_by: manpro.id,
        is_active: true,
      })
      .select('*')
      .single();
    createdTeamId = team!.id;

    const ketuaUsername = `ketua_${runId}`;
    const ketua = await createUser(ketuaUsername, 'ketua', createdTeamId);

    const loginRuns: number[] = [];
    const loginDbLookupRuns: number[] = [];
    const loginAuthRuns: number[] = [];
    const dashRuns: number[] = [];
    const tugasRuns: number[] = [];

    let cookie = '';

    for (let i = 0; i < 5; i++) {
      // Rincian langkah Login: (a) DB lookup team+profile, (b) Auth signInWithPassword
      const dbMs = await timeMs(async () => {
        await admin.from('teams').select('id').eq('code', team!.code).maybeSingle();
        await admin
          .from('profiles')
          .select('id')
          .eq('team_id', createdTeamId)
          .ilike('username', ketuaUsername)
          .maybeSingle();
      });
      loginDbLookupRuns.push(dbMs);

      const authMs = await timeMs(async () => {
        await anonClient.auth.signInWithPassword({
          email: ketua.email,
          password: tempPassword,
        });
      });
      loginAuthRuns.push(authMs);

      const fullLoginMs = await timeMs(async () => {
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
      loginRuns.push(fullLoginMs);
    }

    for (let i = 0; i < 5; i++) {
      const dMs = await timeMs(async () => {
        const res = await fetch(`${baseUrl}/dashboard`, {
          headers: { Cookie: cookie },
        });
        if (!res.ok) throw new Error(`Dashboard gagal: ${res.status}`);
        await res.text();
      });
      dashRuns.push(dMs);

      const tMs = await timeMs(async () => {
        const res = await fetch(`${baseUrl}/tugas`, {
          headers: { Cookie: cookie },
        });
        if (!res.ok) throw new Error(`Tugas gagal: ${res.status}`);
        await res.text();
      });
      tugasRuns.push(tMs);
    }

    // Rincian langkah SSR halaman /tugas (DB query tasks + members)
    const tasksDbMs = await timeMs(async () => {
      await Promise.all([
        admin.from('tasks').select('id').eq('team_id', createdTeamId),
        admin
          .from('profiles')
          .select('id, username, full_name')
          .eq('team_id', createdTeamId)
          .eq('role', 'anggota'),
      ]);
    });

    console.log('=== HASIL BENCHMARK MEDIAN 5X (BUILD PRODUKSI) ===');
    console.log(
      `1. Login (POST /api/auth/login): median ${median(loginRuns)} ms (runs: ${loginRuns.join(', ')})`
    );
    console.log(
      `   - Rincian lookup DB (teams+profiles): median ${median(loginDbLookupRuns)} ms`
    );
    console.log(
      `   - Rincian Supabase Auth signInWithPassword: median ${median(loginAuthRuns)} ms`
    );
    console.log(
      `2. Buka Dasbor (GET /dashboard): median ${median(dashRuns)} ms (runs: ${dashRuns.join(', ')})`
    );
    console.log(
      `3. Pindah Menu Tugas (GET /tugas): median ${median(tugasRuns)} ms (runs: ${tugasRuns.join(', ')})`
    );
    console.log(`   - Rincian query paralel DB /tugas: ${tasksDbMs} ms`);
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
