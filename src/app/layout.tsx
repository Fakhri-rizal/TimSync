import type { Metadata, Viewport } from 'next';
import { ToastProvider } from '@/components/ToastProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'TimSync — Manajemen Tugas Tim',
  description: 'Aplikasi manajemen tugas tim yang ringkas, aman, dan terstruktur.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1E3A5F',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-[#FAFAF8] text-[#1F2933] antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
