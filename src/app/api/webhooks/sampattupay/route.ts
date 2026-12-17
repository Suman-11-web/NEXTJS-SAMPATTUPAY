import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { verifyWebhookSignature } from '@/lib/hmac';
import {
  appendWebhookLog,
  getOrder,
  hasProcessedEvent,
  markEventProcessed,
  saveOrder,
} from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Next.js 15 App Router Raw-Body HMAC-SHA256 Webhook Route Handler
 * POST /api/webhooks/sampattupay (alias: /api/webhooks/payloom)
 *
 * Uses `await request.text()` to read the exact unparsed UTF-8 body BEFORE JSON.parse(),
 * verifying `X-PayLoom-Signature-V2` (with replay protection) or `X-PayLoom-Signature`.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const sigV1 = request.headers.get('x-payloom-signature') || '';
  const sigV2 = request.headers.get('x-payloom-signature-v2') || '';
  const timestamp = request.headers.get('x-payloom-timestamp') || '';
  const eventHeader = request.headers.get('x-payloom-event') || '';
  const eventIdHeader = request.headers.get('x-payloom-event-id') || '';

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody || '{}') as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON webhook body.' }, { status: 400 });
  }

  const dataObj =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : payload;

  const eventName = eventHeader || String(payload.event || payload.event_name || 'payment.updated');
  const eventId = eventIdHeader || String(payload.event_id || '');
  const orderId = String(payload.order_id || dataObj.order_id || '').trim();

  const secret = (process.env.SAMPATTUPAY_WEBHOOK_SECRET || '').trim();
  const hasSecret = Boolean(secret) && !secret.includes('replace_with_your');
  const toleranceSeconds = Math.max(30, Number(process.env.WEBHOOK_TOLERANCE_SECONDS || 300));
  const isProd = process.env.NODE_ENV === 'production';

  const check = hasSecret
    ? verifyWebhookSignature({
        rawBody,
        signatureV1: sigV1,
        signatureV2: sigV2,
        timestamp,
        secret,
        toleranceSeconds,
      })
    : isProd
    ? { valid: false, version: 'none' as const, reason: 'SAMPATTUPAY_WEBHOOK_SECRET must be set in production.' }
    : { valid: true, version: 'dev_unsigned' as const, reason: 'Accepted in dev mode (set SAMPATTUPAY_WEBHOOK_SECRET to enforce HMAC).' };

  if (!check.valid) {
    appendWebhookLog({
      id: crypto.randomBytes(6).toString('hex'),
      eventId,
      eventName,
      orderId,
      signatureValid: false,
      signatureVersion: check.version,
      httpStatus: 401,
      note: check.reason,
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json(
      { error: 'Webhook signature verification failed.', detail: check.reason },
      { status: 401 }
    );
  }

  // Idempotency guard: ignore duplicate event_id deliveries cleanly
  if (eventId && hasProcessedEvent(eventId)) {
    appendWebhookLog({
      id: crypto.randomBytes(6).toString('hex'),
      eventId,
      eventName,
      orderId,
      signatureValid: true,
      signatureVersion: check.version,
      httpStatus: 200,
      note: 'Duplicate event_id ignored (idempotent ACK)',
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({ received: true, duplicate: true, event_id: eventId });
  }

  let note = check.reason;
  const order = orderId ? getOrder(orderId) : null;
  if (order) {
    const evLow = eventName.toLowerCase();
    const ref = String(dataObj.reference_code || dataObj.reference || payload.reference_code || '').trim();
    const utr = String(dataObj.utr || dataObj.bank_utr || payload.utr || '').trim();
    const payerName = String(dataObj.payer_name || dataObj.customer_name || payload.payer_name || '').trim();
    const upiApp = String(dataObj.upi_app || dataObj.source_app || payload.upi_app || '').trim();
    const receiptUrl = String(dataObj.receipt_url || payload.receipt_url || '').trim();

    if (['payment.approved', 'payment.completed', 'payment.succeeded', 'payment.verified'].includes(evLow)) {
      saveOrder({
        ...order,
        paymentStatus: 'PAID',
        payloomReference: ref || order.payloomReference,
        utr: utr || order.utr,
        payerName: payerName || order.payerName,
        upiApp: upiApp || order.upiApp,
        receiptUrl: receiptUrl || order.receiptUrl,
        updatedAt: new Date().toISOString(),
      });
      note = `Order ${order.orderId} marked PAID (${check.version})`;
    } else if (['payment.utr_submitted', 'payment.under_review'].includes(evLow)) {
      saveOrder({
        ...order,
        paymentStatus: order.paymentStatus === 'PAID' ? 'PAID' : 'UNDER_REVIEW',
        payloomReference: ref || order.payloomReference,
        utr: utr || order.utr,
        updatedAt: new Date().toISOString(),
      });
      note = `Order ${order.orderId} UTR recorded (${utr || 'pending'})`;
    } else if (['payment.rejected', 'payment.failed', 'payment.cancelled'].includes(evLow)) {
      saveOrder({
        ...order,
        paymentStatus: order.paymentStatus === 'PAID' ? 'PAID' : 'FAILED',
        updatedAt: new Date().toISOString(),
      });
      note = `Order ${order.orderId} marked FAILED`;
    }
  }

  if (eventId) markEventProcessed(eventId);

  appendWebhookLog({
    id: crypto.randomBytes(6).toString('hex'),
    eventId,
    eventName,
    orderId,
    signatureValid: true,
    signatureVersion: check.version,
    httpStatus: 200,
    note,
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json({
    received: true,
    event_id: eventId || null,
    event: eventName,
    order_id: orderId || null,
    signature_version: check.version,
  });
}
