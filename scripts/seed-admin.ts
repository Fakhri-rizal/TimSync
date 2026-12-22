import fs from 'fs';
import path from 'path';
import readline from 'readline';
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

function askQuestion(query: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) =>
    rl.question(query, (answer) => {
      rl.close();
      resolve(answer.trim());
    })
  );
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !secretKey) {
    console.error(
      'ERROR: NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY harus diisi di .env.local'
    );
    process.exit(1);
  }

  const username =
    process.env.SEED_ADMIN_USERNAME ||
    (await askQuestion('Masukkan username Admin pertama (min 3 karakter): '));
  const fullName =
    process.env.SEED_ADMIN_FULLNAME ||
    (await askQuestion('Masukkan nama lengkap Admin: '));
  const password =
    process.env.SEED_ADMIN_PASSWORD ||
    (await askQuestion('Masukkan password awal Admin (min 8 karakter): '));

  if (username.length < 3 || fullName.length < 2 || password.length < 8) {
    console.error(
      'ERROR: Username min 3 karakter, nama min 2 karakter, password min 8 karakter.'
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const normalizedUsername = username.toLowerCase();
  const internalEmail = `usr_${randomBytes(12).toString('hex')}@internal.timsync.local`;

  const { data: existing } = await supabase
    .from('profiles')
    .select('id, username')
    .is('team_id', null)
    .ilike('username', normalizedUsername)
    .maybeSingle();

  if (existing) {
    console.error(`ERROR: Akun dengan username "${username}" sudah ada.`);
    process.exit(1);
  }

  const { data: authUser, error: authError } =
    await supabase.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
    });

  if (authError || !authUser.user) {
    console.error('ERROR membuat user Auth:', authError?.message);
    process.exit(1);
  }

  const { error: profileError } = await supabase.from('profiles').insert({
    id: authUser.user.id,
    username: normalizedUsername,
    full_name: fullName,
    role: 'admin',
    team_id: null,
    must_change_password: true,
    is_active: true,
  });

  if (profileError) {
    await supabase.auth.admin.deleteUser(authUser.user.id);
    console.error('ERROR membuat profil Admin:', profileError.message);
    process.exit(1);
  }

  await supabase.from('audit_logs').insert({
    actor_id: authUser.user.id,
    actor_username: normalizedUsername,
    actor_role: 'admin',
    action: 'SEED_ADMIN',
    target_type: 'profile',
    target_id: authUser.user.id,
    details: { info: 'Akun Admin pertama dibuat via script seed' },
  });

  console.log('BERHASIL: Akun Admin pertama telah dibuat.');
  console.log(`Username: ${normalizedUsername}`);
  console.log(
    'Catatan: Admin wajib mengganti password saat login pertama kali.'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
