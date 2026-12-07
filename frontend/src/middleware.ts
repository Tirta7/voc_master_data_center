import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Route yang SELALU boleh diakses (bypass license check)
const PUBLIC_PATHS = ['/activate', '/play', '/self-service', '/_next', '/favicon', '/manifest', '/api', '/icons', '/promos', '/sounds'];

// Route yang diizinkan untuk mode customer (QR meja)
const CUSTOMER_ALLOWED_PATHS = ['/play', '/self-service', '/_next', '/favicon', '/manifest', '/api', '/icons', '/promos', '/sounds'];

// Subdomain khusus customer (misal play.domain.com, meja.domain.com, order.domain.com, qr.domain.com)
const CUSTOMER_SUBDOMAIN_PREFIXES = ['play.', 'meja.', 'order.', 'qr.'];

// Ekstensi file statis yang TIDAK boleh diintersep (gambar, font, audio)
const STATIC_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.mp3', '.mp4', '.woff', '.woff2', '.ttf'];

export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const host = (request.headers.get('host') || '').toLowerCase();

  // Lewati file statis & API internal
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/favicon') ||
    pathname.startsWith('/manifest') ||
    pathname.startsWith('/icons') ||
    pathname.startsWith('/promos') ||
    pathname.startsWith('/sounds') ||
    STATIC_EXTENSIONS.some(ext => pathname.endsWith(ext))
  ) {
    return NextResponse.next();
  }

  const configuredCustomerHost = (process.env.NEXT_PUBLIC_CUSTOMER_HOST || '').toLowerCase().trim();
  const isCustomerSubdomain =
    CUSTOMER_SUBDOMAIN_PREFIXES.some(prefix => host.startsWith(prefix)) ||
    (configuredCustomerHost.length > 0 && host === configuredCustomerHost);

  const isCustomerPath = CUSTOMER_ALLOWED_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`));
  const hasStaffSession = request.cookies.get('voc_staff_session')?.value === '1';
  const isCustomerMode = request.cookies.get('voc_customer_mode')?.value === '1';

  // 🛡️ OPSI 1: Jika diakses dari subdomain khusus customer (play.*, meja.*, order.*, qr.*)
  // KUNCI TOTAL: customer tidak bisa membuka /, /login, /admin, /billing (termasuk di Incognito)
  if (isCustomerSubdomain && !isCustomerPath) {
    const url = request.nextUrl.clone();
    url.pathname = '/play';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // 🛡️ Pembuka darurat khusus staf pada domain utama: /login?staff=1
  if (!isCustomerSubdomain && pathname === '/login' && searchParams.get('staff') === '1') {
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.searchParams.delete('staff');
    const res = NextResponse.redirect(cleanUrl);
    res.cookies.delete('voc_customer_mode');
    return res;
  }

  // 🛡️ OPSI 3: Jika browser pengunjung (bukan staf yang login) membuka halaman QR meja (/play/tb_... atau /self-service/tb_...),
  // tandai browser sebagai Customer Mode agar jika mereka menghapus path di address bar tidak bisa masuk ke halaman login/admin
  if ((pathname.startsWith('/play/') || pathname.startsWith('/self-service/')) && !hasStaffSession) {
    const res = NextResponse.next();
    res.cookies.set('voc_customer_mode', '1', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24, // 24 jam
    });
    return res;
  }

  // Jika pengunjung berstatus Customer Mode mencoba menghapus /play/... untuk membuka /, /login, /admin, dll -> arahkan ke /play
  if (isCustomerMode && !hasStaffSession && !isCustomerPath) {
    const url = request.nextUrl.clone();
    url.pathname = '/play';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // Bypass license check untuk public paths
  if (PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  try {
    // ✅ ARSITEKTUR DUAL-MODE (Server PC + Docker Client):
    //
    // NEXT_INTERNAL_API_URL = variabel server-side saja (tanpa NEXT_PUBLIC_),
    // dipakai oleh middleware/SSR untuk menghubungi backend dari DALAM server/container.
    //
    // - PC Server (PM2)     : tidak di-set → fallback localhost:4000 ✅
    // - Docker Client       : di-set ke http://backend:4000 (Docker service name) ✅
    //
    // Dengan ini:
    //   • Ganti WiFi/IP → tidak lemot (localhost/backend tidak bergantung IP)
    //   • Tanpa internet  → localhost:3000 tetap jalan (backend ada di Docker lokal)
    //   • Dengan internet → https://pekalongan.vocbilliard.online juga jalan
    const API_BASE = process.env.NEXT_INTERNAL_API_URL || 'http://localhost:4000';
    const res = await fetch(`${API_BASE}/api/license/status`, {
      signal: AbortSignal.timeout(3000),
    });

    if (!res.ok) return NextResponse.next();

    const data = await res.json();
    const lockedStatuses = ['EXPIRED', 'BLOCKED', 'NOT_REGISTERED'];

    if (lockedStatuses.includes(data.status)) {
      const url = request.nextUrl.clone();
      url.pathname = '/activate';
      return NextResponse.redirect(url);
    }
  } catch {
    // Jika backend tidak bisa dihubungi (offline/restart), biarkan lewat
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  // Kecualikan: file static Next.js, gambar, font, audio, favicon
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.json|.*\.png|.*\.jpg|.*\.jpeg|.*\.gif|.*\.svg|.*\.ico|.*\.webp|.*\.mp3|.*\.mp4|.*\.woff|.*\.woff2|.*\.ttf).*)'],
};
