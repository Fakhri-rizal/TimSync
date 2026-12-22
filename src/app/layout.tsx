import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { ToastProvider } from '@/components/ToastProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'TimSync — Manajemen Tugas Tim',
  description: 'Aplikasi manajemen tugas tim yang ringkas, aman, dan terstruktur.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'TimSync',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1E3A5F',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const headersList = await headers();
  const nonce = headersList.get('x-nonce') ?? undefined;

  return (
    <html lang="id" data-csp-nonce={nonce}>
      <body className="min-h-screen bg-[#FAFAF8] text-[#1F2933] antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
