import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { SiteHeader, SiteFooter } from '@/components/chrome';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Liquidity Replay · Vardek', template: '%s · Vardek Liquidity Replay' },
  description: 'Replay a Solana pool’s price move next to verifiable LP-removal evidence from finalized transactions.',
};
export const viewport: Viewport = { themeColor: '#080808', colorScheme: 'dark', viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
