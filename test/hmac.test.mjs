import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function signWebhookPayload(rawBody, secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const timestamp = String(timestampSec);
  const signatureV1 = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const signatureV2 = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
  return { timestamp, signatureV1, signatureV2 };
}

function verifyWebhookSignature({
  rawBody,
  signatureV1,
  signatureV2,
  timestamp,
  secret,
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!secret) return { valid: false, version: 'none', reason: 'Missing secret' };

  if (signatureV2 && timestamp) {
    const ts = Number.parseInt(timestamp, 10);
    if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) {
      return { valid: false, version: 'v2', reason: 'Timestamp outside replay window' };
    }
    const expectedV2 = crypto
      .createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody}`, 'utf8')
      .digest('hex');
    if (timingSafeHexEqual(signatureV2.trim().toLowerCase(), expectedV2)) {
      return { valid: true, version: 'v2', reason: 'Verified via X-PayLoom-Signature-V2' };
    }
    return { valid: false, version: 'v2', reason: 'V2 signature mismatch' };
  }

  if (signatureV1) {
    const expectedV1 = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
    if (timingSafeHexEqual(signatureV1.trim().toLowerCase(), expectedV1)) {
      return { valid: true, version: 'v1', reason: 'Verified via X-PayLoom-Signature' };
    }
    return { valid: false, version: 'v1', reason: 'V1 signature mismatch' };
  }

  return { valid: false, version: 'none', reason: 'No signature headers provided' };
}

test('verifies valid V2 HMAC-SHA256 webhook signature within replay window', () => {
  const secret = 'whsec_test_nextjs_secret';
  const rawBody = JSON.stringify({
    event_id: 'evt_123',
    event: 'payment.approved',
    order_id: 'ORD-20261217-ABC123',
    utr: '435212345678',
  });
  const now = 1766000000;
  const signed = signWebhookPayload(rawBody, secret, now);

  const res = verifyWebhookSignature({
    rawBody,
    signatureV1: signed.signatureV1,
    signatureV2: signed.signatureV2,
    timestamp: signed.timestamp,
    secret,
    nowSeconds: now + 15,
  });

  assert.equal(res.valid, true);
  assert.equal(res.version, 'v2');
});

test('rejects tampered webhook payload and stale replay timestamps', () => {
  const secret = 'whsec_test_nextjs_secret';
  const rawBody = JSON.stringify({ order_id: 'ORD-1', amount: 1 });
  const now = 1766000000;
  const signed = signWebhookPayload(rawBody, secret, now);

  const tampered = verifyWebhookSignature({
    rawBody: JSON.stringify({ order_id: 'ORD-1', amount: 9999 }),
    signatureV2: signed.signatureV2,
    timestamp: signed.timestamp,
    secret,
    nowSeconds: now + 5,
  });
  assert.equal(tampered.valid, false);

  const replayed = verifyWebhookSignature({
    rawBody,
    signatureV2: signed.signatureV2,
    timestamp: signed.timestamp,
    secret,
    toleranceSeconds: 300,
    nowSeconds: now + 900,
  });
  assert.equal(replayed.valid, false);
  assert.match(replayed.reason, /replay window/i);
});

test('supports legacy V1 HMAC-SHA256 signature fallback', () => {
  const secret = 'whsec_test_nextjs_secret';
  const rawBody = JSON.stringify({ event: 'payment.approved', order_id: 'ORD-LEGACY' });
  const signed = signWebhookPayload(rawBody, secret);

  const res = verifyWebhookSignature({
    rawBody,
    signatureV1: signed.signatureV1,
    secret,
  });

  assert.equal(res.valid, true);
  assert.equal(res.version, 'v1');
});
