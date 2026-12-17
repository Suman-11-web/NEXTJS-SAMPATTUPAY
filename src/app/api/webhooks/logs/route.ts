import { NextResponse } from 'next/server';
import { listWebhookLogs } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    { logs: listWebhookLogs() },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
