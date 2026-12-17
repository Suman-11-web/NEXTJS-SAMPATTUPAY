# SampattuPay Next.js 15 Starter Kit

Official **Next.js 15 + App Router + TypeScript** full-stack e-commerce starter kit for **SampattuPay** (Zero-Fee UPI Payment Gateway).

## Features Included

- **Next.js 15 Server Actions (`src/app/actions/checkout.ts`)**: Server-authoritative pricing, promo code validation, Order Bump totals, and typed `CheckoutSession` creation so clients can never tamper with amounts.
- **App Router Raw-Body HMAC-SHA256 Webhook Route (`POST /api/webhooks/sampattupay` & `/api/webhooks/payloom`)**: Reads the exact raw payload via `await request.text()`, verifies `X-PayLoom-Signature-V2` + `X-PayLoom-Timestamp` replay window (with `X-PayLoom-Signature` v1 fallback) using `crypto.timingSafeEqual`, and deduplicates deliveries by `event_id`.
- **Dynamic Order Status Polling (`GET /api/orders/[orderId]/status`)**: `force-dynamic`, `Cache-Control: no-store` polling route for instant UPI confirmation updates.
- **Full TypeScript Storefront UI (`src/components/StorefrontClient.tsx`)**:
  - ₹1 Live UPI Test Pass for instant end-to-end testing
  - One-click Order Bump & Promo Codes (`PAYLOOM10`, `WELCOME200`, `FREESHIP`)
  - Dynamic `payment.js` modal integration (`window.PaymentGateway.pay`)
  - Built-in **Simulate Signed V2 Webhook** button for zero-setup local testing
  - Printable Verified Receipts & **Live Webhook Inspector** tab

## Quick Start

```bash
cp .env.example .env.local
npm install
npm run dev
```

Then open port `3000` in your browser.

## Environment Variables

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_SAMPATTUPAY_API_KEY` | Your SampattuPay Merchant Public Gateway Key (`pk_live_...` or `pk_test_...`) |
| `NEXT_PUBLIC_SAMPATTUPAY_SDK_URL` | Drop-in SDK URL (defaults to `https://payloom.pythonanywhere.com/payment.js`) |
| `SAMPATTUPAY_WEBHOOK_SECRET` | Server-side webhook signing secret from Merchant Dashboard → Webhooks |
| `WEBHOOK_TOLERANCE_SECONDS` | Replay-window tolerance in seconds (default `300`) |
| `NEXT_PUBLIC_STORE_NAME` | Storefront display name |

## Verification Commands

```bash
npm run typecheck
npm test
npm run build
```

## Webhook Configuration

In your SampattuPay Merchant Dashboard → **Webhooks**, append the webhook route path to your deployed app origin:

```text
/api/webhooks/sampattupay
```

Compatibility alias:

```text
/api/webhooks/payloom
```

Events handled out of the box:
- `payment.approved` / `payment.paid` → marks order `PAID` and records UTR + gateway reference
- `payment.failed` / `payment.expired` → marks order `FAILED`
