import StorefrontClient from '@/components/StorefrontClient';
import { CHECKOUT_ORDER_BUMP, PRODUCTS, PROMO_CODES } from '@/lib/catalog';
import { listOrders, listWebhookLogs } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const storeName = process.env.NEXT_PUBLIC_STORE_NAME || 'SampattuPay Next.js Store';
  const apiKey = process.env.NEXT_PUBLIC_SAMPATTUPAY_API_KEY || '';
  const isLiveKeyConfigured =
    Boolean(apiKey) && !apiKey.includes('replace_with_your_gateway_key');

  const initialOrders = listOrders();
  const initialWebhookLogs = listWebhookLogs();

  return (
    <StorefrontClient
      storeName={storeName}
      isLiveKeyConfigured={isLiveKeyConfigured}
      products={PRODUCTS}
      promoCodes={PROMO_CODES}
      orderBump={CHECKOUT_ORDER_BUMP}
      initialOrders={initialOrders}
      initialWebhookLogs={initialWebhookLogs}
    />
  );
}
