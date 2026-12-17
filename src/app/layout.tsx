import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SampattuPay Next.js 15 Starter Kit · App Router + Server Actions + UPI Webhooks',
  description:
    'Production-ready Next.js 15 App Router e-commerce starter kit featuring Server Actions for CheckoutSession, raw-body HMAC-SHA256 webhook verification, live status polling, and TypeScript UI.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
