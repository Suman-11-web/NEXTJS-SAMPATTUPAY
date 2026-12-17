import type { CheckoutTotals, OrderBump, Product, PromoCode } from './types';

export const PRODUCTS: Product[] = [
  {
    id: 'prod-live-test',
    slug: 'sampattupay-live-test-pass',
    name: 'SampattuPay ₹1 Live UPI Test Pass',
    category: 'Developer',
    price: 1,
    mrp: 10,
    rating: 5.0,
    badge: '₹1 Live Test',
    accent: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
    icon: '⚡',
    isDigital: true,
    description:
      'Test Next.js 15 Server Actions, payment.js modal checkout, and raw-body HMAC-SHA256 webhooks live for ₹1.',
  },
  {
    id: 'prod-keyboard',
    slug: 'aero-75-keyboard',
    name: 'Aero 75% Aluminum Mechanical Keyboard',
    category: 'Workspace',
    price: 3499,
    mrp: 4999,
    rating: 4.9,
    badge: 'Bestseller',
    accent: 'linear-gradient(135deg, #0f172a 0%, #334155 100%)',
    icon: '⌨️',
    isDigital: false,
    description:
      'Tri-mode wireless gasket-mount keyboard with hot-swappable tactile switches and 4000mAh battery.',
  },
  {
    id: 'prod-anc',
    slug: 'pulse-anc-headphones',
    name: 'Pulse Studio Adaptive ANC Headphones',
    category: 'Audio',
    price: 2799,
    mrp: 3999,
    rating: 4.8,
    badge: '30% OFF',
    accent: 'linear-gradient(135deg, #1e1b4b 0%, #4338ca 100%)',
    icon: '🎧',
    isDigital: false,
    description:
      '45dB hybrid active noise cancellation, 40mm titanium drivers, and 48-hour USB-C battery life.',
  },
  {
    id: 'prod-watch',
    slug: 'chrono-amoled-watch',
    name: 'Chrono Ultra AMOLED Smart Watch',
    category: 'Wearables',
    price: 2499,
    mrp: 3699,
    rating: 4.7,
    badge: 'New',
    accent: 'linear-gradient(135deg, #064e3b 0%, #059669 100%)',
    icon: '⌚',
    isDigital: false,
    description:
      '1.43-inch 60Hz always-on AMOLED sapphire display with dual-band GPS and 5 ATM water resistance.',
  },
  {
    id: 'prod-gan',
    slug: 'nova-65w-gan-charger',
    name: 'Nova 65W 3-Port GaN Fast Charger',
    category: 'Power',
    price: 1499,
    mrp: 2199,
    rating: 4.9,
    badge: 'Top Rated',
    accent: 'linear-gradient(135deg, #7c2d12 0%, #ea580c 100%)',
    icon: '🔌',
    isDigital: false,
    description:
      'Pocket-sized 65W Gallium Nitride PD 3.0 charger for laptops, tablets, and smartphones.',
  },
  {
    id: 'prod-lamp',
    slug: 'lumina-desk-lamp',
    name: 'Lumina CRI 95+ Architect Desk Lamp',
    category: 'Workspace',
    price: 1699,
    mrp: 2499,
    rating: 4.8,
    badge: 'Studio Pick',
    accent: 'linear-gradient(135deg, #3b0764 0%, #9333ea 100%)',
    icon: '💡',
    isDigital: false,
    description:
      'Flicker-free asymmetric studio desk bar with 5 color temperatures and integrated USB-C output.',
  },
];

export const CHECKOUT_ORDER_BUMP: OrderBump = {
  id: 'priority-shield',
  title: 'Priority Express Dispatch + 1-Year Accidental Shield',
  subtitle: 'Same-day insured shipping with instant 1-tap replacement protection',
  price: 99,
  originalPrice: 249,
  badge: '60% OFF',
};

export const PROMO_CODES: PromoCode[] = [
  { code: 'PAYLOOM10', type: 'percent', value: 10, minOrder: 500, label: '10% off orders ₹500+' },
  { code: 'WELCOME200', type: 'flat', value: 200, minOrder: 1000, label: '₹200 off orders ₹1,000+' },
  { code: 'FREESHIP', type: 'freeship', value: 0, minOrder: 1, label: 'Free express shipping' },
];

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatInr(amount: number): string {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function calculateTotals(params: {
  items: Array<{ slug: string; price: number; quantity: number; isDigital?: boolean }>;
  includeOrderBump?: boolean;
  promoCode?: string;
  freeShippingThreshold?: number;
  standardShippingFee?: number;
}): CheckoutTotals {
  const freeThreshold = params.freeShippingThreshold ?? 999;
  const shippingFee = params.standardShippingFee ?? 49;

  const itemsSubtotal = round2(
    params.items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  );
  const bumpSubtotal = params.includeOrderBump && params.items.length > 0 ? CHECKOUT_ORDER_BUMP.price : 0;
  const subtotal = round2(itemsSubtotal + bumpSubtotal);

  const isDigitalOnly =
    params.items.length > 0 &&
    params.items.every((i) => i.isDigital || i.slug === 'sampattupay-live-test-pass') &&
    !params.includeOrderBump;

  const cleanPromo = String(params.promoCode || '').trim().toUpperCase();
  const promo = PROMO_CODES.find((p) => p.code === cleanPromo) || null;

  let discount = 0;
  let freeShipByPromo = false;

  if (promo && subtotal >= promo.minOrder) {
    if (promo.type === 'percent') {
      discount = round2((subtotal * promo.value) / 100);
    } else if (promo.type === 'flat') {
      discount = round2(Math.min(subtotal, promo.value));
    } else if (promo.type === 'freeship') {
      freeShipByPromo = true;
    }
  }

  const afterDiscount = Math.max(0, round2(subtotal - discount));
  const shipping =
    params.items.length === 0 || isDigitalOnly || freeShipByPromo || afterDiscount >= freeThreshold
      ? 0
      : shippingFee;

  const total = params.items.length === 0 ? 0 : round2(Math.max(1, afterDiscount + shipping));

  return {
    itemsSubtotal,
    bumpSubtotal,
    subtotal,
    discount,
    shipping,
    total,
  };
}
