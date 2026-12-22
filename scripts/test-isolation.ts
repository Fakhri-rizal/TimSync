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
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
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

async function apiLogin(
  baseUrl: string,
  payload: {
    mode: 'team' | 'management';
    teamCode?: string;
    username: string;
    password: string;
  }
): Promise<string | null> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return null;
  return extractSetCookies(res.headers);
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';

  if (!supabaseUrl || !publishableKey || !secretKey) {
    console.error(
      'GAGAL: Variabel NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, atau SUPABASE_SECRET_KEY belum diisi di .env.local.'
    );
    process.exit(1);
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const runId = randomBytes(4).toString('hex');
  const tempPassword = `Uji!${randomBytes(8).toString('hex')}`;
  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  let storagePathToClean: string | null = null;
  const results: TestResult[] = [];

  const record = (name: string, passed: boolean, detail: string) => {
    results.push({ name, passed, detail });
  };

  async function createTestUser(opts: {
    username: string;
    fullName: string;
    role: 'admin' | 'manpro' | 'ketua' | 'anggota';
    teamId: string | null;
    mustChangePassword?: boolean;
    isActive?: boolean;
  }) {
    const internalEmail = `uji_${runId}_${opts.username}@internal.timsync.local`;
    const { data: authData, error: authErr } =
      await admin.auth.admin.createUser({
        email: internalEmail,
        password: tempPassword,
        email_confirm: true,
      });
    if (authErr || !authData.user) {
      throw new Error(`Gagal membuat user uji ${opts.username}: ${authErr?.message}`);
    }
    createdUserIds.push(authData.user.id);

    const { error: profErr } = await admin.from('profiles').insert({
      id: authData.user.id,
      username: opts.username,
      full_name: opts.fullName,
      role: opts.role,
      team_id: opts.teamId,
      notification_email: `rahasia_${opts.username}@example.com`,
      must_change_password: opts.mustChangePassword ?? false,
      is_active: opts.isActive ?? true,
    });
    if (profErr) {
      throw new Error(`Gagal membuat profil uji ${opts.username}: ${profErr.message}`);
    }

    return { id: authData.user.id, email: internalEmail, username: opts.username };
  }

  try {
    console.log('Menyiapkan data uji sementara untuk Tim A, Tim B, dan Admin...');

    const adminUser = await createTestUser({
      username: `admin_${runId}`,
      fullName: 'Admin Uji',
      role: 'admin',
      teamId: null,
    });

    const manpro = await createTestUser({
      username: `manpro_${runId}`,
      fullName: 'Manpro Uji',
      role: 'manpro',
      teamId: null,
    });

    const { data: teamA, error: teamAErr } = await admin
      .from('teams')
      .insert({
        name: `Tim Uji A ${runId}`,
        code: `TA${runId.toUpperCase()}`,
        created_by: manpro.id,
        is_active: true,
      })
      .select('*')
      .single();
    if (teamAErr || !teamA) throw new Error('Gagal membuat Tim A');
    createdTeamIds.push(teamA.id);

    const { data: teamB, error: teamBErr } = await admin
      .from('teams')
      .insert({
        name: `Tim Uji B ${runId}`,
        code: `TB${runId.toUpperCase()}`,
        created_by: manpro.id,
        is_active: true,
      })
      .select('*')
      .single();
    if (teamBErr || !teamB) throw new Error('Gagal membuat Tim B');
    createdTeamIds.push(teamB.id);

    const ketuaA = await createTestUser({
      username: `ketua_a_${runId}`,
      fullName: 'Ketua Tim A',
      role: 'ketua',
      teamId: teamA.id,
    });
    const anggotaA = await createTestUser({
      username: `anggota_a_${runId}`,
      fullName: 'Anggota Tim A',
      role: 'anggota',
      teamId: teamA.id,
    });
    const anggotaMustChange = await createTestUser({
      username: `anggota_mcp_${runId}`,
      fullName: 'Anggota Wajib Ganti Password',
      role: 'anggota',
      teamId: teamA.id,
      mustChangePassword: true,
    });
    const ketuaB = await createTestUser({
      username: `ketua_b_${runId}`,
      fullName: 'Ketua Tim B',
      role: 'ketua',
      teamId: teamB.id,
    });
    const anggotaB = await createTestUser({
      username: `anggota_b_${runId}`,
      fullName: 'Anggota Tim B',
      role: 'anggota',
      teamId: teamB.id,
    });

    const { data: taskA, error: taskAErr } = await admin
      .from('tasks')
      .insert({
        team_id: teamA.id,
        title: `Tugas Rahasia Tim A ${runId}`,
        description: 'Data uji isolasi tim',
        priority: 'sedang',
        deadline: new Date(Date.now() + 86400000).toISOString(),
        created_by: ketuaA.id,
      })
      .select('*')
      .single();
    if (taskAErr || !taskA) throw new Error('Gagal membuat tugas uji Tim A');

    const dummyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    storagePathToClean = `${teamA.id}/${taskA.id}/${anggotaA.id}/bukti-uji.png`;
    const { error: uploadErr } = await admin.storage
      .from('task-evidence')
      .upload(storagePathToClean, dummyPng, {
        contentType: 'image/png',
        upsert: true,
      });
    if (uploadErr) {
      throw new Error(`Gagal mengunggah bukti uji ke Storage: ${uploadErr.message}`);
    }

    const { error: assignInsertErr } = await admin.from('task_assignees').insert({
      task_id: taskA.id,
      user_id: anggotaA.id,
      status: 'menunggu_review',
      evidence_url: storagePathToClean,
      evidence_type: 'file',
    });
    if (assignInsertErr) {
      throw new Error(`Gagal insert task_assignees uji: ${assignInsertErr.message}`);
    }

    const { data: noteA, error: noteAErr } = await admin
      .from('task_notes')
      .insert({
        task_id: taskA.id,
        team_id: teamA.id,
        author_id: ketuaA.id,
        content: `Note rahasia Tim A ${runId}`,
      })
      .select('id')
      .single();
    if (noteAErr || !noteA) {
      throw new Error(`Gagal insert task_notes uji: ${noteAErr?.message}`);
    }

    const { data: notifA, error: notifAErr } = await admin
      .from('notifications')
      .insert({
        user_id: anggotaA.id,
        team_id: teamA.id,
        task_id: taskA.id,
        type: 'tugas_baru',
        title: `Notif Rahasia Anggota A ${runId}`,
        body: 'Uji isolasi notifikasi',
      })
      .select('id')
      .single();
    if (notifAErr || !notifA) {
      throw new Error(`Gagal insert notifications uji: ${notifAErr?.message}`);
    }

    // =========================================================
    // BAGIAN 0: Kontrol Positif Tim A (Supabase Client RLS & Storage)
    // =========================================================
    const clientAnggotaA = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: signInAErr } = await clientAnggotaA.auth.signInWithPassword({
      email: anggotaA.email,
      password: tempPassword,
    });
    if (signInAErr) {
      throw new Error('Gagal login Supabase client sebagai Anggota Tim A');
    }

    const { data: ownTasksA, error: ownTasksAErr } = await clientAnggotaA
      .from('tasks')
      .select('id')
      .eq('id', taskA.id);
    record(
      '[Kontrol Positif RLS] Anggota Tim A baca tugas Tim A',
      (ownTasksA?.length ?? 0) === 1,
      `Baris terbaca: ${ownTasksA?.length ?? 0}${ownTasksAErr ? ` (err: ${ownTasksAErr.message})` : ''}`
    );

    const { data: ownAssignA, error: ownAssignAErr } = await clientAnggotaA
      .from('task_assignees')
      .select('id')
      .eq('task_id', taskA.id);
    record(
      '[Kontrol Positif RLS] Anggota Tim A baca task_assignees Tim A',
      (ownAssignA?.length ?? 0) === 1,
      `Baris terbaca: ${ownAssignA?.length ?? 0}${ownAssignAErr ? ` (err: ${ownAssignAErr.message})` : ''}`
    );

    const { data: ownDownload, error: ownDownloadErr } =
      await clientAnggotaA.storage
        .from('task-evidence')
        .download(storagePathToClean);
    record(
      '[Kontrol Positif Storage] Anggota Tim A unduh bukti Tim A',
      !ownDownloadErr && Boolean(ownDownload),
      ownDownloadErr ? `Gagal: ${ownDownloadErr.message}` : 'Berhasil diunduh'
    );

    const { data: ownNotesA } = await clientAnggotaA
      .from('task_notes')
      .select('id')
      .eq('task_id', taskA.id);
    record(
      '[Kontrol Positif RLS] Anggota Tim A baca task_notes Tim A',
      (ownNotesA?.length ?? 0) === 1,
      `Baris terbaca: ${ownNotesA?.length ?? 0}`
    );

    const { data: ownNotifA } = await clientAnggotaA
      .from('notifications')
      .select('id')
      .eq('id', notifA.id);
    record(
      '[Kontrol Positif RLS] Anggota Tim A baca notifikasinya sendiri',
      (ownNotifA?.length ?? 0) === 1,
      `Baris terbaca: ${ownNotifA?.length ?? 0}`
    );

    // Uji Kolom Sensitif profiles tidak boleh terbaca pengguna lain
    const { data: sensCols, error: sensColsErr } = await clientAnggotaA
      .from('profiles')
      .select('notification_email, whatsapp_number, whatsapp_verified, failed_login_attempts, locked_until')
      .eq('id', ketuaA.id);
    record(
      '[Keamanan Kolom] Kolom sensitif profiles tidak dapat dibaca pengguna lain via client',
      Boolean(sensColsErr) || !sensCols || sensCols.length === 0,
      sensColsErr
        ? `Ditolak (${sensColsErr.message})`
        : `Baris terbaca: ${sensCols?.length ?? 0}`
    );

    // =========================================================
    // BAGIAN 1: Uji Isolasi Supabase Client (Ketua B & Anggota B)
    // =========================================================
    const attackers = [
      { label: 'Ketua Tim B', user: ketuaB },
      { label: 'Anggota Tim B', user: anggotaB },
    ];

    const clientKetuaB = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    for (const attacker of attackers) {
      const clientAttacker =
        attacker.label === 'Ketua Tim B'
          ? clientKetuaB
          : createClient(supabaseUrl, publishableKey, {
              auth: { autoRefreshToken: false, persistSession: false },
            });
      const { error: signInAttErr } =
        await clientAttacker.auth.signInWithPassword({
          email: attacker.user.email,
          password: tempPassword,
        });
      if (signInAttErr) {
        throw new Error(`Gagal login Supabase client sebagai ${attacker.label}`);
      }

      const { data: readTasksA } = await clientAttacker
        .from('tasks')
        .select('id')
        .eq('id', taskA.id);
      record(
        `[RLS] ${attacker.label} baca tasks Tim A via Supabase client`,
        (readTasksA?.length ?? 0) === 0,
        `Baris terbaca: ${readTasksA?.length ?? 0}`
      );

      const { data: readAssignA } = await clientAttacker
        .from('task_assignees')
        .select('id')
        .eq('task_id', taskA.id);
      record(
        `[RLS] ${attacker.label} baca task_assignees Tim A via Supabase client`,
        (readAssignA?.length ?? 0) === 0,
        `Baris terbaca: ${readAssignA?.length ?? 0}`
      );

      const { data: updatedTasksA } = await clientAttacker
        .from('tasks')
        .update({ title: 'DISUSUP_TIM_B' })
        .eq('id', taskA.id)
        .select('id');
      record(
        `[RLS] ${attacker.label} ubah tasks Tim A via Supabase client`,
        (updatedTasksA?.length ?? 0) === 0,
        `Baris terubah: ${updatedTasksA?.length ?? 0}`
      );

      const { data: downloadedFile, error: downloadErr } =
        await clientAttacker.storage
          .from('task-evidence')
          .download(storagePathToClean);
      record(
        `[Storage RLS] ${attacker.label} unduh bukti Tim A via Supabase client`,
        Boolean(downloadErr) || !downloadedFile,
        downloadErr
          ? `Ditolak (${downloadErr.message})`
          : 'BERHASIL TERUNDUH (BAHAYA)'
      );

      const { data: readAudit } = await clientAttacker
        .from('audit_logs')
        .select('id')
        .limit(5);
      record(
        `[RLS] ${attacker.label} baca audit_logs via Supabase client`,
        (readAudit?.length ?? 0) === 0,
        `Baris terbaca: ${readAudit?.length ?? 0}`
      );

      const { data: readNotesA } = await clientAttacker
        .from('task_notes')
        .select('id')
        .eq('task_id', taskA.id);
      record(
        `[RLS] ${attacker.label} baca task_notes Tim A via Supabase client`,
        (readNotesA?.length ?? 0) === 0,
        `Baris terbaca: ${readNotesA?.length ?? 0}`
      );

      const { data: readNotifA } = await clientAttacker
        .from('notifications')
        .select('id')
        .eq('id', notifA.id);
      record(
        `[RLS] ${attacker.label} baca notifikasi Anggota Tim A via Supabase client`,
        (readNotifA?.length ?? 0) === 0,
        `Baris terbaca: ${readNotifA?.length ?? 0}`
      );

      const { error: insertNoteErr } = await clientAttacker
        .from('task_notes')
        .insert({
          task_id: taskA.id,
          team_id: teamA.id,
          author_id: attacker.user.id,
          content: 'Disusup Tim B',
        });
      record(
        `[RLS] ${attacker.label} tulis task_notes ke Tim A via Supabase client`,
        Boolean(insertNoteErr),
        insertNoteErr
          ? `Ditolak (${insertNoteErr.message})`
          : 'BERHASIL MENULIS (BAHAYA)'
      );
    }

    // Uji Realtime Lintas Tim & Kontrol Positif Realtime Tim A
    const { data: sessA } = await clientAnggotaA.auth.getSession();
    const { data: sessB } = await clientKetuaB.auth.getSession();
    if (sessA.session?.access_token) {
      await clientAnggotaA.realtime.setAuth(sessA.session.access_token);
    }
    if (sessB.session?.access_token) {
      await clientKetuaB.realtime.setAuth(sessB.session.access_token);
    }

    let receivedCrossTeamRealtime = false;
    let receivedOwnTeamRealtime = false;

    const subBPromise = new Promise<void>((resolve) => {
      const ch = clientKetuaB
        .channel(`rt-attack-${runId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'task_notes',
            filter: `task_id=eq.${taskA.id}`,
          },
          () => {
            receivedCrossTeamRealtime = true;
          }
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            resolve();
          }
        });
      void ch;
    });

    const subAPromise = new Promise<void>((resolve) => {
      const ch = clientAnggotaA
        .channel(`rt-own-${runId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'task_notes',
            filter: `task_id=eq.${taskA.id}`,
          },
          () => {
            receivedOwnTeamRealtime = true;
          }
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            resolve();
          }
        });
      void ch;
    });

    await Promise.race([
      Promise.all([subAPromise, subBPromise]),
      new Promise((r) => setTimeout(r, 8000)),
    ]);
    await new Promise((r) => setTimeout(r, 600));

    await admin.from('task_notes').insert({
      task_id: taskA.id,
      team_id: teamA.id,
      author_id: ketuaA.id,
      content: `Uji realtime lintas tim ${runId}`,
    });

    for (let i = 0; i < 32 && !receivedOwnTeamRealtime; i++) {
      await new Promise((r) => setTimeout(r, 250));
    }
    await clientKetuaB.removeAllChannels();
    await clientAnggotaA.removeAllChannels();
    record(
      '[Kontrol Positif Realtime] Anggota Tim A menerima event Realtime task_notes Tim A',
      receivedOwnTeamRealtime,
      receivedOwnTeamRealtime ? 'Event diterima' : 'Tidak menerima event'
    );
    record(
      '[Realtime RLS] Ketua Tim B tidak menerima event Realtime task_notes Tim A',
      !receivedCrossTeamRealtime,
      receivedCrossTeamRealtime ? 'MENERIMA EVENT (BAHAYA)' : 'Tidak ada event lintas tim'
    );

    // =========================================================
    // BAGIAN 2: Uji Append-Only audit_logs & Delete Tim/Profil
    // =========================================================
    const tempTeam = await admin
      .from('teams')
      .insert({
        name: `Tim Hapus ${runId}`,
        code: `TH${runId.toUpperCase()}`,
        created_by: manpro.id,
        is_active: true,
      })
      .select('id')
      .single();

    if (tempTeam.data) {
      const { data: auditRow } = await admin
        .from('audit_logs')
        .insert({
          actor_id: ketuaA.id,
          actor_username: ketuaA.username,
          actor_role: 'ketua',
          team_id: tempTeam.data.id,
          team_name: `Tim Hapus ${runId}`,
          action: 'UJI_APPEND_ONLY',
        })
        .select('id')
        .single();

      if (auditRow) {
        const { error: mutErr } = await admin
          .from('audit_logs')
          .update({ action: 'DIUBAH' })
          .eq('id', auditRow.id);
        record(
          '[Audit Log] Trigger menolak UPDATE pada audit_logs',
          Boolean(mutErr),
          mutErr ? `Ditolak (${mutErr.message})` : 'BERHASIL DIUBAH (BAHAYA)'
        );
      }

      const { error: delTempTeamErr } = await admin
        .from('teams')
        .delete()
        .eq('id', tempTeam.data.id);
      record(
        '[Audit Log FK] Hapus tim yang punya audit_logs tidak terblokir trigger',
        !delTempTeamErr,
        delTempTeamErr
          ? `Gagal: ${delTempTeamErr.message}`
          : 'Berhasil dihapus tanpa error trigger'
      );
    }

    // =========================================================
    // BAGIAN 3: Uji API Route Next.js
    // =========================================================
    let serverReachable = true;
    try {
      await fetch(`${baseUrl}/login`, { method: 'GET' });
    } catch {
      serverReachable = false;
    }

    if (!serverReachable) {
      record(
        '[API Route] Koneksi ke server Next.js',
        false,
        `Server tidak berjalan di ${baseUrl}. Jalankan "npm run dev" lalu ulangi script ini.`
      );
    } else {
      const cookieAdmin = await apiLogin(baseUrl, {
        mode: 'management',
        username: adminUser.username,
        password: tempPassword,
      });
      const cookieKetuaA = await apiLogin(baseUrl, {
        mode: 'team',
        teamCode: teamA.code,
        username: ketuaA.username,
        password: tempPassword,
      });
      const cookieAnggotaA = await apiLogin(baseUrl, {
        mode: 'team',
        teamCode: teamA.code,
        username: anggotaA.username,
        password: tempPassword,
      });
      const cookieMcp = await apiLogin(baseUrl, {
        mode: 'team',
        teamCode: teamA.code,
        username: anggotaMustChange.username,
        password: tempPassword,
      });
      const cookieKetuaB = await apiLogin(baseUrl, {
        mode: 'team',
        teamCode: teamB.code,
        username: ketuaB.username,
        password: tempPassword,
      });
      const cookieAnggotaB = await apiLogin(baseUrl, {
        mode: 'team',
        teamCode: teamB.code,
        username: anggotaB.username,
        password: tempPassword,
      });

      if (
        !cookieAdmin ||
        !cookieKetuaA ||
        !cookieAnggotaA ||
        !cookieMcp ||
        !cookieKetuaB ||
        !cookieAnggotaB
      ) {
        record(
          '[API Route] Login sesi uji via /api/auth/login',
          false,
          'Gagal memperoleh cookie sesi login.'
        );
      } else {
        // Kontrol Positif API Tim A
        const resPosGet = await fetch(`${baseUrl}/api/tasks/${taskA.id}`, {
          headers: { Cookie: cookieKetuaA },
        });
        record(
          '[Kontrol Positif API] Ketua Tim A baca tugas Tim A',
          resPosGet.status === 200,
          `HTTP ${resPosGet.status}`
        );

        const resPosEv = await fetch(
          `${baseUrl}/api/tasks/${taskA.id}/evidence?path=${encodeURIComponent(storagePathToClean)}`,
          { headers: { Cookie: cookieAnggotaA }, redirect: 'manual' }
        );
        record(
          '[Kontrol Positif API] Anggota Tim A unduh bukti Tim A',
          resPosEv.status === 307 || resPosEv.status === 200,
          `HTTP ${resPosEv.status}`
        );

        const resPosNote = await fetch(
          `${baseUrl}/api/tasks/${taskA.id}/notes`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: cookieAnggotaA,
            },
            body: JSON.stringify({ content: 'Balasan note Anggota A' }),
          }
        );
        record(
          '[Kontrol Positif API] Anggota Tim A kirim note pada tugas Tim A',
          resPosNote.status === 201,
          `HTTP ${resPosNote.status}`
        );

        // Uji Penyerang Tim B (Ketua B & Anggota B)
        const apiAttackers = [
          { label: 'Ketua Tim B', cookie: cookieKetuaB },
          { label: 'Anggota Tim B', cookie: cookieAnggotaB },
        ];

        for (const att of apiAttackers) {
          const resGetTask = await fetch(`${baseUrl}/api/tasks/${taskA.id}`, {
            headers: { Cookie: att.cookie },
          });
          record(
            `[API] ${att.label} baca tugas Tim A (GET /api/tasks/[id])`,
            resGetTask.status === 403 || resGetTask.status === 404,
            `HTTP ${resGetTask.status}`
          );

          const resPatchTask = await fetch(`${baseUrl}/api/tasks/${taskA.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: att.cookie,
            },
            body: JSON.stringify({ title: 'Diubah Tim B' }),
          });
          record(
            `[API] ${att.label} ubah tugas Tim A (PATCH /api/tasks/[id])`,
            resPatchTask.status === 403 || resPatchTask.status === 404,
            `HTTP ${resPatchTask.status}`
          );

          const resGetEvidence = await fetch(
            `${baseUrl}/api/tasks/${taskA.id}/evidence?path=${encodeURIComponent(storagePathToClean)}`,
            { headers: { Cookie: att.cookie }, redirect: 'manual' }
          );
          record(
            `[API] ${att.label} unduh bukti Tim A (GET /api/tasks/[id]/evidence)`,
            resGetEvidence.status === 403 || resGetEvidence.status === 404,
            `HTTP ${resGetEvidence.status}`
          );

          const resGetNotes = await fetch(
            `${baseUrl}/api/tasks/${taskA.id}/notes`,
            { headers: { Cookie: att.cookie } }
          );
          record(
            `[API] ${att.label} baca note Tim A (GET /api/tasks/[id]/notes)`,
            resGetNotes.status === 403 || resGetNotes.status === 404,
            `HTTP ${resGetNotes.status}`
          );

          const resPostNotes = await fetch(
            `${baseUrl}/api/tasks/${taskA.id}/notes`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Origin: baseUrl,
                Cookie: att.cookie,
              },
              body: JSON.stringify({ content: 'Spam lintas tim' }),
            }
          );
          record(
            `[API] ${att.label} kirim note ke Tim A (POST /api/tasks/[id]/notes)`,
            resPostNotes.status === 403 || resPostNotes.status === 404,
            `HTTP ${resPostNotes.status}`
          );
        }

        // Anggota A mencoba mengubah status menjadi "selesai" langsung
        const resMemberComplete = await fetch(
          `${baseUrl}/api/tasks/${taskA.id}/assignee`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: cookieAnggotaA,
            },
            body: JSON.stringify({
              action: 'update_status',
              status: 'selesai',
            }),
          }
        );
        record(
          '[API] Anggota A ubah status langsung ke "selesai"',
          resMemberComplete.status === 400 || resMemberComplete.status === 403,
          `HTTP ${resMemberComplete.status}`
        );

        // Anggota A mencoba memanggil action "approve" milik Ketua
        const resMemberApprove = await fetch(
          `${baseUrl}/api/tasks/${taskA.id}/assignee`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: cookieAnggotaA,
            },
            body: JSON.stringify({
              action: 'approve',
              assignee_user_id: anggotaA.id,
            }),
          }
        );
        record(
          '[API] Anggota A panggil action "approve" milik Ketua',
          resMemberApprove.status === 403,
          `HTTP ${resMemberApprove.status}`
        );

        // Riwayat hanya Admin
        const resAuditAdmin = await fetch(`${baseUrl}/api/audit-logs`, {
          headers: { Cookie: cookieAdmin },
        });
        record(
          '[API] Admin baca riwayat aktivitas (GET /api/audit-logs)',
          resAuditAdmin.status === 200,
          `HTTP ${resAuditAdmin.status}`
        );

        const resAuditNonAdmin = await fetch(`${baseUrl}/api/audit-logs`, {
          headers: { Cookie: cookieKetuaA },
        });
        record(
          '[API] Non-Admin ditolak baca riwayat aktivitas (GET /api/audit-logs)',
          resAuditNonAdmin.status === 403,
          `HTTP ${resAuditNonAdmin.status}`
        );

        // Notifikasi hanya terbaca pemiliknya via API
        const resNotifKetuaA = await fetch(`${baseUrl}/api/notifications`, {
          headers: { Cookie: cookieKetuaA },
        });
        const notifKetuaAData = await resNotifKetuaA.json();
        const ketuaASeesAnggotaNotif = (
          notifKetuaAData.notifications ?? []
        ).some((n: { id: string }) => n.id === notifA.id);
        record(
          '[API] Ketua Tim A tidak melihat notifikasi milik Anggota Tim A',
          resNotifKetuaA.status === 200 && !ketuaASeesAnggotaNotif,
          `HTTP ${resNotifKetuaA.status}, bocor: ${ketuaASeesAnggotaNotif}`
        );

        // Jeda Ingatkan 3 jam (dua klik bersamaan + klik ketiga)
        const [rem1, rem2] = await Promise.all([
          fetch(`${baseUrl}/api/tasks/${taskA.id}/remind`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: cookieKetuaA,
            },
            body: JSON.stringify({ recipient_id: anggotaA.id }),
          }),
          fetch(`${baseUrl}/api/tasks/${taskA.id}/remind`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: cookieKetuaA,
            },
            body: JSON.stringify({ recipient_id: anggotaA.id }),
          }),
        ]);
        const statuses = [rem1.status, rem2.status].sort();
        record(
          '[API] Jeda Ingatkan 3 jam: dua klik bersamaan -> 1 sukses (200) & 1 ditolak (429)',
          statuses[0] === 200 && statuses[1] === 429,
          `HTTP [${statuses.join(', ')}]`
        );

        const rem3 = await fetch(`${baseUrl}/api/tasks/${taskA.id}/remind`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            Cookie: cookieKetuaA,
          },
          body: JSON.stringify({ recipient_id: anggotaA.id }),
        });
        record(
          '[API] Jeda Ingatkan 3 jam: klik ketiga ditolak (429)',
          rem3.status === 429,
          `HTTP ${rem3.status}`
        );

        // Ketua Tim B tidak bisa mengingatkan tugas Tim A
        const remCross = await fetch(`${baseUrl}/api/tasks/${taskA.id}/remind`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            Cookie: cookieKetuaB,
          },
          body: JSON.stringify({ recipient_id: anggotaA.id }),
        });
        record(
          '[API] Ketua Tim B ditolak mengingatkan tugas Tim A',
          remCross.status === 403 || remCross.status === 404,
          `HTTP ${remCross.status}`
        );

        // Cron tanpa secret ditolak (401)
        const resCronNoAuth = await fetch(
          `${baseUrl}/api/cron/deadline-reminders`
        );
        record(
          '[API Cron] Cron tanpa secret ditolak (401)',
          resCronNoAuth.status === 401,
          `HTTP ${resCronNoAuth.status}`
        );

        // Cron dua kali tidak mengirim notifikasi dobel
        const cronSecret = process.env.CRON_SECRET?.trim();
        if (!cronSecret) {
          record(
            '[API Cron] Cron dua kali tidak dobel',
            false,
            'CRON_SECRET belum diset di environment.'
          );
        } else {
          const { data: taskH1 } = await admin
            .from('tasks')
            .insert({
              team_id: teamA.id,
              title: `Tugas H-1 Cron ${runId}`,
              description: 'Uji cron anti duplikasi',
              priority: 'tinggi',
              deadline: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
              created_by: ketuaA.id,
            })
            .select('id')
            .single();

          if (taskH1) {
            await admin.from('task_assignees').insert({
              task_id: taskH1.id,
              user_id: anggotaA.id,
              status: 'sedang_dikerjakan',
            });
          }

          const resCron1 = await fetch(
            `${baseUrl}/api/cron/deadline-reminders`,
            { headers: { Authorization: `Bearer ${cronSecret}` } }
          );
          const cron1Json = await resCron1.json();

          const resCron2 = await fetch(
            `${baseUrl}/api/cron/deadline-reminders`,
            { headers: { Authorization: `Bearer ${cronSecret}` } }
          );
          const cron2Json = await resCron2.json();

          record(
            '[API Cron] Cron dua kali berturut-turut tidak mengirim notifikasi dobel',
            resCron1.status === 200 &&
              resCron2.status === 200 &&
              (cron1Json.hMinus1Sent ?? 0) >= 1 &&
              (cron2Json.hMinus1Sent ?? 0) === 0 &&
              (cron2Json.overdueSent ?? 0) === 0,
            `Run 1 hMinus1=${cron1Json.hMinus1Sent}, Run 2 hMinus1=${cron2Json.hMinus1Sent}, overdue=${cron2Json.overdueSent}`
          );
        }

        // Uji Keamanan Sesi: Request mutasi bercookie tanpa Origin ditolak (403)
        const resNoOrigin = await fetch(
          `${baseUrl}/api/tasks/${taskA.id}/notes`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookieKetuaA,
            },
            body: JSON.stringify({ content: 'Tanpa origin' }),
          }
        );
        record(
          '[Keamanan CSRF] Request mutasi bercookie tanpa header Origin ditolak (403)',
          resNoOrigin.status === 403,
          `HTTP ${resNoOrigin.status}`
        );

        // Uji Keamanan Sesi: Cookie timsync_last_active dipalsukan/dihapus ditolak (401)
        const cookieWithoutLastActive = cookieKetuaA
          .split(';')
          .map((c) => c.trim())
          .filter((c) => !c.startsWith('timsync_last_active='))
          .join('; ');
        const resTamperedCookie = await fetch(`${baseUrl}/api/tasks`, {
          headers: {
            Cookie: `${cookieWithoutLastActive}; timsync_last_active=1700000000000.0000000000000000000000000000000000000000000000000000000000000000`,
          },
        });
        record(
          '[Keamanan Sesi] Cookie timsync_last_active palsu/tidak valid mengakhiri sesi (401)',
          resTamperedCookie.status === 401,
          `HTTP ${resTamperedCookie.status}`
        );

        // Uji CSP Nonce di build produksi
        const resCsp = await fetch(`${baseUrl}/dashboard`, {
          headers: { Cookie: cookieKetuaA },
          redirect: 'manual',
        });
        const cspHeader = resCsp.headers.get('content-security-policy') ?? '';
        const hasNonce = cspHeader.includes("'nonce-");
        const noUnsafeEvalInProd = !cspHeader.includes("'unsafe-eval'");
        record(
          '[Keamanan CSP] Header CSP produksi memakai nonce tanpa unsafe-eval',
          hasNonce && noUnsafeEvalInProd,
          `hasNonce=${hasNonce}, noUnsafeEval=${noUnsafeEvalInProd}`
        );

        // Uji WhatsApp OTP, masa berlaku, batas percobaan, nonaktifkan, dan isolasi kegagalan WA
        const testWaNumber = `628199${String(Math.floor(1000000 + Math.random() * 8999999))}`;
        const resReqOtp = await fetch(`${baseUrl}/api/profile/whatsapp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            Cookie: cookieKetuaA,
          },
          body: JSON.stringify({
            action: 'request_otp',
            whatsapp_number: testWaNumber,
          }),
        });
        record(
          '[WhatsApp OTP] Permintaan kode OTP berhasil (200)',
          resReqOtp.status === 200,
          `HTTP ${resReqOtp.status}`
        );

        // Simulasikan 5x salah OTP -> terkunci di percobaan ke-5 (429)
        let fifthStatus = 0;
        for (let attempt = 1; attempt <= 5; attempt++) {
          const resWrongOtp = await fetch(`${baseUrl}/api/profile/whatsapp`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: cookieKetuaA,
            },
            body: JSON.stringify({ action: 'verify_otp', otp: '000000' }),
          });
          if (attempt === 5) fifthStatus = resWrongOtp.status;
        }
        record(
          '[WhatsApp OTP] 5x salah OTP memblokir verifikasi (429)',
          fifthStatus === 429,
          `HTTP percobaan ke-5: ${fifthStatus}`
        );

        // Nonaktifkan WA via DELETE
        const resDisableWa = await fetch(`${baseUrl}/api/profile/whatsapp`, {
          method: 'DELETE',
          headers: {
            Origin: baseUrl,
            Cookie: cookieKetuaA,
          },
        });
        record(
          '[WhatsApp] Nonaktifkan notifikasi WhatsApp berhasil (200)',
          resDisableWa.status === 200,
          `HTTP ${resDisableWa.status}`
        );

        // Kegagalan WA tidak menggagalkan aksi utama (buat tugas dengan penerima punya WA aktif saat gateway gagal)
        const prevGwUrl = process.env.WHATSAPP_GATEWAY_URL;
        const prevGwTok = process.env.WHATSAPP_GATEWAY_TOKEN;
        process.env.WHATSAPP_GATEWAY_URL = 'http://127.0.0.1:59999/unreachable';
        process.env.WHATSAPP_GATEWAY_TOKEN = 'dummy';
        await admin
          .from('profiles')
          .update({ whatsapp_number: testWaNumber, whatsapp_verified: true })
          .eq('id', anggotaA.id);

        const resTaskWithBrokenWa = await fetch(`${baseUrl}/api/tasks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            Cookie: cookieKetuaA,
          },
          body: JSON.stringify({
            title: `Tugas Uji WA Gagal ${runId}`,
            description: 'Uji isolasi kegagalan WA',
            priority: 'sedang',
            deadline: new Date(Date.now() + 86400000).toISOString(),
            assignAll: false,
            assigneeIds: [anggotaA.id],
          }),
        });
        if (prevGwUrl === undefined) delete process.env.WHATSAPP_GATEWAY_URL;
        else process.env.WHATSAPP_GATEWAY_URL = prevGwUrl;
        if (prevGwTok === undefined) delete process.env.WHATSAPP_GATEWAY_TOKEN;
        else process.env.WHATSAPP_GATEWAY_TOKEN = prevGwTok;

        record(
          '[WhatsApp Isolasi] Kegagalan kirim WA tidak menggagalkan aksi utama buat tugas (201)',
          resTaskWithBrokenWa.status === 201,
          `HTTP ${resTaskWithBrokenWa.status}`
        );

        // Akun belum ganti password ditolak API route
        const resMcpTasks = await fetch(`${baseUrl}/api/tasks`, {
          headers: { Cookie: cookieMcp },
        });
        record(
          '[API Auth] Akun belum ganti password ditolak di /api/tasks',
          resMcpTasks.status === 401 || resMcpTasks.status === 403,
          `HTTP ${resMcpTasks.status}`
        );

        // Akun dinonaktifkan di tengah sesi langsung ditolak API route
        await admin
          .from('profiles')
          .update({ is_active: false })
          .eq('id', anggotaA.id);
        const resInactiveApi = await fetch(`${baseUrl}/api/tasks`, {
          headers: { Cookie: cookieAnggotaA },
        });
        record(
          '[API Auth] Akun dinonaktifkan ditolak di /api/tasks',
          resInactiveApi.status === 401 || resInactiveApi.status === 403,
          `HTTP ${resInactiveApi.status}`
        );
      }
    }
  } finally {
    console.log('\nMembersihkan data uji sementara...');
    if (storagePathToClean) {
      await admin.storage.from('task-evidence').remove([storagePathToClean]);
    }
    for (const teamId of createdTeamIds) {
      await admin.from('tasks').delete().eq('team_id', teamId);
      await admin.from('teams').delete().eq('id', teamId);
    }
    for (const userId of createdUserIds) {
      await admin.from('profiles').delete().eq('id', userId);
      await admin.auth.admin.deleteUser(userId);
    }
  }

  console.log('\n=== HASIL UJI ISOLASI TIM & HAK AKSES ===');
  let passedCount = 0;
  for (const r of results) {
    const label = r.passed ? 'LULUS' : 'GAGAL';
    if (r.passed) passedCount++;
    console.log(`[${label}] ${r.name} -> ${r.detail}`);
  }
  console.log(`\nRingkasan: ${passedCount}/${results.length} kasus LULUS.`);

  if (passedCount !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Terjadi kesalahan saat menjalankan uji isolasi:', err.message);
  process.exit(1);
});
