import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login'];
const PUBLIC_API_PREFIXES = ['/api/auth/login', '/api/auth/logout', '/api/cron/'];

export async function updateSession(request: NextRequest) {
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

  const pathname = request.nextUrl.pathname;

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
      return NextResponse.json(
        { error: 'Sesi tidak valid. Silakan login kembali.' },
        { status: 401 }
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    return NextResponse.redirect(loginUrl);
  }

  // Untuk API route, validasi profil lengkap (is_active, role, team_id) dilakukan oleh getCurrentUserProfile()
  // di dalam masing-masing route handler agar tidak terjadi query ganda.
  if (pathname.startsWith('/api/')) {
    return supabaseResponse;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select(
      'id, is_active, must_change_password, team_id, team:teams!profiles_team_id_fkey(is_active)'
    )
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Gagal memverifikasi profil pengguna.' },
        { status: 500 }
      );
    }
    return supabaseResponse;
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
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Akun atau tim Anda tidak aktif.' },
        { status: 403 }
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('error', 'akun_nonaktif');
    return NextResponse.redirect(loginUrl);
  }

  if (profile?.must_change_password) {
    const allowedWhenMustChange =
      pathname === '/ganti-password' ||
      pathname === '/api/auth/change-password' ||
      pathname === '/api/auth/logout';

    if (!allowedWhenMustChange) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Anda wajib mengganti password awal terlebih dahulu.' },
          { status: 403 }
        );
      }
      const changeUrl = request.nextUrl.clone();
      changeUrl.pathname = '/ganti-password';
      return NextResponse.redirect(changeUrl);
    }
    return supabaseResponse;
  }

  if (pathname === '/login' || pathname === '/ganti-password' || pathname === '/') {
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = '/dashboard';
    return NextResponse.redirect(dashUrl);
  }

  return supabaseResponse;
}
