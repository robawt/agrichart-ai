import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'AgriChart AI — Mandi prices in your language',
  description:
    'Voice-first mandi price intelligence and sell/hold advice for smallholder farmers, in Hindi, Telugu, Tamil and English.',
  manifest: '/manifest.json',
  applicationName: 'AgriChart',
  appleWebApp: {
    capable: true,
    title: 'AgriChart',
    statusBarStyle: 'black-translucent',
  },
  // Next 16 emits only the standard `mobile-web-app-capable`; legacy iOS
  // Safari still requires the Apple-prefixed name for standalone mode.
  other: { 'apple-mobile-web-app-capable': 'yes' },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Native-app feel: no pinch-to-zoom, no accidental double-tap zoom.
  maximumScale: 1,
  userScalable: false,
  themeColor: '#166534',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="hi">
      <body>{children}</body>
    </html>
  );
}
