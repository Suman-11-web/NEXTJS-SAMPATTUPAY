export interface Product {
  id: string;
  slug: string;
  name: string;
  category: string;
  price: number;
  mrp: number;
  rating: number;
  badge: string;
  accent: string;
  icon: string;
  isDigital: boolean;
  description: string;
}

export interface PromoCode {
  code: string;
  type: 'percent' | 'flat' | 'freeship';
  value: number;
  minOrder: number;
  label: string;
}

export interface OrderBump {
  id: string;
  title: string;
  subtitle: string;
  price: number;
  originalPrice: number;
  badge: string;
}

export interface CheckoutItemInput {
  slug: string;
  quantity: number;
}

export interface CheckoutItemResolved {
  slug: string;
  name: string;
  price: number;
  quantity: number;
}

export interface CheckoutTotals {
  itemsSubtotal: number;
  bumpSubtotal: number;
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
}

export type PaymentStatus = 'PENDING' | 'UNDER_REVIEW' | 'PAID' | 'FAILED';

export interface CheckoutSessionRecord {
  orderId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  items: CheckoutItemResolved[];
  includeOrderBump: boolean;
  promoCode: string;
  totals: CheckoutTotals;
  paymentStatus: PaymentStatus;
  payloomReference: string;
  utr: string;
  payerName: string;
  upiApp: string;
  receiptUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookLogEntry {
  id: string;
  eventId: string;
  eventName: string;
  orderId: string;
  signatureValid: boolean;
  signatureVersion: string;
  httpStatus: number;
  note: string;
  createdAt: string;
}

export interface SampattuPayModalConfig {
  apiKey: string;
  sdkUrl: string;
  amount: number;
  title: string;
  orderId: string;
  customerName: string;
}
