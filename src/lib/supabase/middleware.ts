import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login'];
const PUBLIC_API_PREFIXES = ['/api/auth/login', '/api/auth/logout', '/api/cron/'];
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const LAST_ACTIVE_COOKIE = 'timsync_last_active';
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit

function applyNoStoreHeaders(response: NextResponse) {
  response.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private'
  );
  response.headers.set('Pragma', 'no-cache');
  response.headers.set('Expires', '0');
  return response;
}

function isSameOriginMutation(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const host = request.headers.get('host');

  if (!origin && !referer) {
    // Non-browser client (mis. curl/script uji) tanpa Origin/Referer tetap diizinkan
    // selama tidak membawa browser cross-site origin.
    return true;
  }

  const expectedHost = host?.toLowerCase();
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Perlindungan CSRF untuk seluruh API mutasi (kecuali cron yang memakai Bearer secret)
  if (
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/cron/') &&
    MUTATING_METHODS.has(request.method.toUpperCase())
  ) {
    if (!isSameOriginMutation(request)) {
      return NextResponse.json(
        { error: 'Permintaan lintas origin ditolak (CSRF protection).' },
        { status: 403 }
      );
    }
  }

  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    return supabaseResponse;
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  if (
    PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/icons') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js' ||
    pathname === '/favicon.ico'
  ) {
    return supabaseResponse;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublicPage = PUBLIC_PATHS.includes(pathname);

  if (!user) {
    if (isPublicPage) return supabaseResponse;
    if (pathname.startsWith('/api/')) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: 'Sesi tidak valid. Silakan login kembali.' },
          { status: 401 }
        )
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    return applyNoStoreHeaders(NextResponse.redirect(loginUrl));
  }

  // Cek batas waktu tidak aktif 30 menit
  const lastActiveRaw = request.cookies.get(LAST_ACTIVE_COOKIE)?.value;
  const now = Date.now();
  if (lastActiveRaw) {
    const lastActiveMs = Number(lastActiveRaw);
    if (!Number.isNaN(lastActiveMs) && now - lastActiveMs > IDLE_TIMEOUT_MS) {
      await supabase.auth.signOut();
      if (pathname.startsWith('/api/')) {
        const res = NextResponse.json(
          { error: 'Sesi berakhir otomatis karena tidak aktif selama 30 menit.' },
          { status: 401 }
        );
        res.cookies.delete(LAST_ACTIVE_COOKIE);
        return applyNoStoreHeaders(res);
      }
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.searchParams.set('error', 'sesi_habis');
      const res = NextResponse.redirect(loginUrl);
      res.cookies.delete(LAST_ACTIVE_COOKIE);
      return applyNoStoreHeaders(res);
    }
  }

  // Perbarui cookie aktivitas terakhir jika belum ada atau sudah lewat 60 detik
  if (!lastActiveRaw || now - Number(lastActiveRaw) > 60_000) {
    supabaseResponse.cookies.set(LAST_ACTIVE_COOKIE, String(now), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24,
    });
  }

  // Untuk API route, validasi profil lengkap dilakukan oleh getCurrentUserProfile()
  if (pathname.startsWith('/api/')) {
    return applyNoStoreHeaders(supabaseResponse);
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select(
      'id, is_active, must_change_password, team_id, team:teams!profiles_team_id_fkey(is_active)'
    )
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) {
    return applyNoStoreHeaders(supabaseResponse);
  }

  const teamData = Array.isArray(profile?.team)
    ? profile?.team[0]
    : profile?.team;

  const isAccountValid =
    Boolean(profile) &&
    profile?.is_active === true &&
    (!profile?.team_id || teamData?.is_active !== false);

  if (!isAccountValid) {
    await supabase.auth.signOut();
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('error', 'akun_nonaktif');
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete(LAST_ACTIVE_COOKIE);
    return applyNoStoreHeaders(res);
  }

  if (profile?.must_change_password) {
    const allowedWhenMustChange =
      pathname === '/ganti-password' ||
      pathname === '/api/auth/change-password' ||
      pathname === '/api/auth/logout';

    if (!allowedWhenMustChange) {
      const changeUrl = request.nextUrl.clone();
      changeUrl.pathname = '/ganti-password';
      return applyNoStoreHeaders(NextResponse.redirect(changeUrl));
    }
    return applyNoStoreHeaders(supabaseResponse);
  }

  if (pathname === '/login' || pathname === '/ganti-password' || pathname === '/') {
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = '/dashboard';
    return applyNoStoreHeaders(NextResponse.redirect(dashUrl));
  }

  return applyNoStoreHeaders(supabaseResponse);
}
