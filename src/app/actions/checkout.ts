'use server';

import crypto from 'node:crypto';
import { calculateTotals, PRODUCTS } from '@/lib/catalog';
import { signWebhookPayload, verifyWebhookSignature } from '@/lib/hmac';
import {
  appendWebhookLog,
  getOrder,
  hasProcessedEvent,
  listOrders,
  listWebhookLogs,
  markEventProcessed,
  saveOrder,
} from '@/lib/store';
import type {
  CheckoutItemInput,
  CheckoutSessionRecord,
  SampattuPayModalConfig,
  WebhookLogEntry,
} from '@/lib/types';

export interface CreateCheckoutSessionInput {
  items: CheckoutItemInput[];
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  includeOrderBump?: boolean;
  promoCode?: string;
}

export interface CreateCheckoutSessionResult {
  ok: boolean;
  error?: string;
  session?: CheckoutSessionRecord;
  modalConfig?: SampattuPayModalConfig;
}

function generateOrderId(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${datePart}-${rand}`;
}

/**
 * Next.js 15 Server Action:
 * Validates products & promo codes strictly on the server so clients can NEVER tamper with prices,
 * persists a typed CheckoutSessionRecord, and returns the PaymentGateway.pay() modal config.
 */
export async function createCheckoutSessionAction(
  input: CreateCheckoutSessionInput
): Promise<CreateCheckoutSessionResult> {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, error: 'Cart is empty.' };
  }

  const resolvedItems = [];
  for (const item of input.items) {
    const product = PRODUCTS.find((p) => p.slug === item.slug);
    if (!product) {
      return { ok: false, error: `Unknown product: ${item.slug}` };
    }
    const qty = Math.max(1, Math.min(20, Math.floor(Number(item.quantity || 1))));
    resolvedItems.push({
      slug: product.slug,
      name: product.name,
      price: product.price,
      quantity: qty,
      isDigital: product.isDigital,
    });
  }

  const totals = calculateTotals({
    items: resolvedItems,
    includeOrderBump: Boolean(input.includeOrderBump),
    promoCode: input.promoCode,
  });

  const nowIso = new Date().toISOString();
  const orderId = generateOrderId();
  const storeName = process.env.NEXT_PUBLIC_STORE_NAME || 'SampattuPay Next.js Store';
  const apiKey =
    process.env.NEXT_PUBLIC_SAMPATTUPAY_API_KEY || 'pk_test_replace_with_your_gateway_key';
  const sdkUrl =
    process.env.NEXT_PUBLIC_SAMPATTUPAY_SDK_URL || 'https://payloom.pythonanywhere.com/payment.js';

  const session: CheckoutSessionRecord = {
    orderId,
    customerName: String(input.customerName || 'Guest Customer').trim().slice(0, 120),
    customerEmail: String(input.customerEmail || 'customer@example.com').trim().slice(0, 160),
    customerPhone: String(input.customerPhone || '9876543210').trim().slice(0, 32),
    shippingAddress: String(input.shippingAddress || 'Bengaluru, India').trim().slice(0, 300),
    items: resolvedItems.map(({ slug, name, price, quantity }) => ({ slug, name, price, quantity })),
    includeOrderBump: Boolean(input.includeOrderBump),
    promoCode: String(input.promoCode || '').trim().toUpperCase(),
    totals,
    paymentStatus: 'PENDING',
    payloomReference: '',
    utr: '',
    payerName: '',
    upiApp: '',
    receiptUrl: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  saveOrder(session);

  return {
    ok: true,
    session,
    modalConfig: {
      apiKey,
      sdkUrl,
      amount: totals.total,
      title: `${storeName} · ${orderId}`,
      orderId,
      customerName: session.customerName,
    },
  };
}

/**
 * Next.js 15 Server Action:
 * Captures browser `payment.js` `onPaid(data)` callback metadata cleanly.
 */
export async function captureBrowserPaymentAction(payload: {
  orderId: string;
  referenceCode?: string;
  utr?: string;
  payerName?: string;
  upiApp?: string;
  receiptUrl?: string;
  status?: string;
}): Promise<{ ok: boolean; session?: CheckoutSessionRecord; error?: string }> {
  const existing = getOrder(payload.orderId);
  if (!existing) {
    return { ok: false, error: 'Order not found.' };
  }

  const stLow = String(payload.status || '').toLowerCase();
  const nextStatus =
    existing.paymentStatus === 'PAID' || stLow === 'approved' || stLow === 'paid'
      ? 'PAID'
      : 'UNDER_REVIEW';

  const updated: CheckoutSessionRecord = {
    ...existing,
    paymentStatus: nextStatus,
    payloomReference: payload.referenceCode || existing.payloomReference,
    utr: payload.utr || existing.utr,
    payerName: payload.payerName || existing.payerName,
    upiApp: payload.upiApp || existing.upiApp,
    receiptUrl: payload.receiptUrl || existing.receiptUrl,
    updatedAt: new Date().toISOString(),
  };

  saveOrder(updated);
  return { ok: true, session: updated };
}

/**
 * Dev/Sandbox Server Action:
 * Generates a real V2 HMAC-SHA256 signed webhook payload, verifies it with `verifyWebhookSignature`,
 * and marks the order PAID idempotently so developers can verify the full pipeline locally.
 */
export async function simulateSignedWebhookAction(orderId: string): Promise<{
  ok: boolean;
  session?: CheckoutSessionRecord;
  log?: WebhookLogEntry;
  error?: string;
}> {
  const order = getOrder(orderId);
  if (!order) return { ok: false, error: 'Order not found.' };

  const secret = process.env.SAMPATTUPAY_WEBHOOK_SECRET || 'whsec_local_sandbox_demo_secret';
  const eventId = `evt_sim_${crypto.randomBytes(5).toString('hex')}`;
  const utr = `4352${Math.floor(10000000 + Math.random() * 89999999)}`;
  const rawBody = JSON.stringify({
    event_id: eventId,
    event: 'payment.approved',
    order_id: order.orderId,
    reference_code: `PLM-NEXT-${order.orderId.slice(-6)}`,
    utr,
    payer_name: order.customerName,
    upi_app: 'PhonePe (HMAC-V2 Simulated)',
  });

  const signed = signWebhookPayload(rawBody, secret);
  const check = verifyWebhookSignature({
    rawBody,
    signatureV1: signed.signatureV1,
    signatureV2: signed.signatureV2,
    timestamp: signed.timestamp,
    secret,
  });

  if (!check.valid || hasProcessedEvent(eventId)) {
    return { ok: false, error: check.reason || 'Duplicate event.' };
  }

  const updated: CheckoutSessionRecord = {
    ...order,
    paymentStatus: 'PAID',
    payloomReference: `PLM-NEXT-${order.orderId.slice(-6)}`,
    utr,
    payerName: order.customerName,
    upiApp: 'PhonePe (HMAC-V2 Simulated)',
    updatedAt: new Date().toISOString(),
  };

  saveOrder(updated);
  markEventProcessed(eventId);

  const log: WebhookLogEntry = {
    id: crypto.randomBytes(6).toString('hex'),
    eventId,
    eventName: 'payment.approved',
    orderId: order.orderId,
    signatureValid: true,
    signatureVersion: check.version,
    httpStatus: 200,
    note: `Order ${order.orderId} marked PAID via V2 HMAC simulation`,
    createdAt: new Date().toISOString(),
  };
  appendWebhookLog(log);

  return { ok: true, session: updated, log };
}

export async function getOrdersAndLogsAction(): Promise<{
  orders: CheckoutSessionRecord[];
  webhookLogs: WebhookLogEntry[];
}> {
  return {
    orders: listOrders(),
    webhookLogs: listWebhookLogs(),
  };
}
