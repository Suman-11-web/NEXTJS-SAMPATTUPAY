import crypto from 'node:crypto';

export interface SignatureVerifyResult {
  valid: boolean;
  version: 'v2' | 'v1' | 'dev_unsigned' | 'none';
  reason: string;
}

export function timingSafeHexEqual(expectedHex: string, providedHex: string): boolean {
  if (!expectedHex || !providedHex) return false;
  const cleanA = expectedHex.trim().toLowerCase().replace(/^sha256=/, '');
  const cleanB = providedHex.trim().toLowerCase().replace(/^sha256=/, '');
  if (cleanA.length !== cleanB.length || cleanA.length % 2 !== 0) return false;
  try {
    const bufA = Buffer.from(cleanA, 'hex');
    const bufB = Buffer.from(cleanB, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function signWebhookPayload(
  rawBody: string | Buffer,
  secret: string,
  timestampSec: number = Math.floor(Date.now() / 1000)
): { timestamp: string; signatureV1: string; signatureV2: string } {
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const key = Buffer.from(secret, 'utf8');
  const ts = String(timestampSec);

  const signatureV1 = crypto.createHmac('sha256', key).update(bodyBuf).digest('hex');
  const signatureV2 = crypto
    .createHmac('sha256', key)
    .update(Buffer.concat([Buffer.from(`${ts}.`, 'utf8'), bodyBuf]))
    .digest('hex');

  return { timestamp: ts, signatureV1, signatureV2 };
}

/**
 * Verifies SampattuPay HMAC-SHA256 webhook signatures using timing-safe comparison.
 * - Supports X-PayLoom-Signature-V2 (`HMAC(secret, "<timestamp>.<rawBody>")`) with replay window.
 * - Falls back to X-PayLoom-Signature (`HMAC(secret, "<rawBody>")`).
 */
export function verifyWebhookSignature(params: {
  rawBody: string | Buffer;
  signatureV1?: string;
  signatureV2?: string;
  timestamp?: string;
  secret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): SignatureVerifyResult {
  const {
    rawBody,
    signatureV1 = '',
    signatureV2 = '',
    timestamp = '',
    secret,
    toleranceSeconds = 300,
    nowSeconds = Math.floor(Date.now() / 1000),
  } = params;

  if (!secret || !secret.trim()) {
    return { valid: false, version: 'none', reason: 'SAMPATTUPAY_WEBHOOK_SECRET is not configured.' };
  }

  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const key = Buffer.from(secret.trim(), 'utf8');

  if (signatureV2 && timestamp) {
    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(nowSeconds - tsNum) > toleranceSeconds) {
      return {
        valid: false,
        version: 'v2',
        reason: `Webhook timestamp outside ${toleranceSeconds}s replay window.`,
      };
    }
    const expectedV2 = crypto
      .createHmac('sha256', key)
      .update(Buffer.concat([Buffer.from(`${timestamp.trim()}.`, 'utf8'), bodyBuf]))
      .digest('hex');
    if (timingSafeHexEqual(expectedV2, signatureV2)) {
      return { valid: true, version: 'v2', reason: 'Verified via X-PayLoom-Signature-V2' };
    }
    return { valid: false, version: 'v2', reason: 'X-PayLoom-Signature-V2 mismatch.' };
  }

  if (signatureV1) {
    const expectedV1 = crypto.createHmac('sha256', key).update(bodyBuf).digest('hex');
    if (timingSafeHexEqual(expectedV1, signatureV1)) {
      return { valid: true, version: 'v1', reason: 'Verified via X-PayLoom-Signature' };
    }
    return { valid: false, version: 'v1', reason: 'X-PayLoom-Signature mismatch.' };
  }

  return { valid: false, version: 'none', reason: 'Missing X-PayLoom-Signature header.' };
}
