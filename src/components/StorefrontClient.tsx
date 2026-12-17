'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Printer,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  captureBrowserPaymentAction,
  createCheckoutSessionAction,
  getOrdersAndLogsAction,
  simulateSignedWebhookAction,
} from '@/app/actions/checkout';
import { calculateTotals, formatInr } from '@/lib/catalog';
import type {
  CheckoutSessionRecord,
  OrderBump,
  Product,
  PromoCode,
  SampattuPayModalConfig,
  WebhookLogEntry,
} from '@/lib/types';

declare global {
  interface Window {
    PaymentGateway?: {
      pay: (options: {
        apiKey: string;
        amount: number;
        title: string;
        orderId: string;
        customerName: string;
        onPaid?: (data: Record<string, string>) => void;
        onStay?: () => void;
        onCancel?: () => void;
      }) => void;
    };
  }
}

interface StorefrontClientProps {
  storeName: string;
  isLiveKeyConfigured: boolean;
  products: Product[];
  promoCodes: PromoCode[];
  orderBump: OrderBump;
  initialOrders: CheckoutSessionRecord[];
  initialWebhookLogs: WebhookLogEntry[];
}

interface CartEntry {
  product: Product;
  quantity: number;
}

type ActiveTab = 'store' | 'orders' | 'webhooks';

function loadPaymentSdk(sdkUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Window unavailable'));
      return;
    }
    if (window.PaymentGateway?.pay) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${sdkUrl}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load payment.js')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = sdkUrl;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load payment.js SDK'));
    document.body.appendChild(script);
  });
}

export default function StorefrontClient({
  storeName,
  isLiveKeyConfigured,
  products,
  promoCodes,
  orderBump,
  initialOrders,
  initialWebhookLogs,
}: StorefrontClientProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('store');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [includeBump, setIncludeBump] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState('');

  const [customerName, setCustomerName] = useState('Aarav Sharma');
  const [customerEmail, setCustomerEmail] = useState('aarav@example.com');
  const [customerPhone, setCustomerPhone] = useState('9876543210');
  const [shippingAddress, setShippingAddress] = useState('Indiranagar, Bengaluru, Karnataka 560038');

  const [activeSession, setActiveSession] = useState<CheckoutSessionRecord | null>(null);
  const [activeModalConfig, setActiveModalConfig] = useState<SampattuPayModalConfig | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [receiptOrder, setReceiptOrder] = useState<CheckoutSessionRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>('');

  const [orders, setOrders] = useState<CheckoutSessionRecord[]>(initialOrders);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>(initialWebhookLogs);
  const [isPending, startTransition] = useTransition();
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );

  const filteredProducts = useMemo(
    () =>
      selectedCategory === 'All'
        ? products
        : products.filter((p) => p.category === selectedCategory),
    [products, selectedCategory]
  );

  const cartCount = useMemo(() => cart.reduce((acc, item) => acc + item.quantity, 0), [cart]);

  const totals = useMemo(
    () =>
      calculateTotals({
        items: cart.map((c) => ({
          slug: c.product.slug,
          price: c.product.price,
          quantity: c.quantity,
          isDigital: c.product.isDigital,
        })),
        includeOrderBump: includeBump,
        promoCode: appliedPromo,
      }),
    [cart, includeBump, appliedPromo]
  );

  const refreshServerState = () => {
    startTransition(async () => {
      const data = await getOrdersAndLogsAction();
      setOrders(data.orders);
      setWebhookLogs(data.webhookLogs);
    });
  };

  // Live status polling via Next.js App Router GET /api/orders/[orderId]/status
  useEffect(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    if (!activeSession || activeSession.paymentStatus === 'PAID') {
      return;
    }

    const orderId = activeSession.orderId;
    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.paymentStatus === 'PAID') {
          setActiveSession((prev) =>
            prev
              ? {
                  ...prev,
                  paymentStatus: 'PAID',
                  utr: data.utr || prev.utr,
                  payloomReference: data.payloomReference || prev.payloomReference,
                  upiApp: data.upiApp || prev.upiApp,
                }
              : prev
          );
          setStatusMessage('Payment confirmed via live status polling!');
          refreshServerState();
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
        }
      } catch {
        // Silent retry on transient network error
      }
    }, 2500);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, [activeSession]);

  const addToCart = (product: Product, openCart = false) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.slug === product.slug);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: Math.min(20, copy[idx].quantity + 1) };
        return copy;
      }
      return [...prev, { product, quantity: 1 }];
    });
    setActiveSession(null);
    setActiveModalConfig(null);
    setErrorMessage('');
    if (openCart) setDrawerOpen(true);
  };

  const updateQty = (slug: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.slug === slug ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const launchPaymentModal = async (config: SampattuPayModalConfig) => {
    try {
      setStatusMessage('Loading SampattuPay payment.js SDK...');
      await loadPaymentSdk(config.sdkUrl);
      if (!window.PaymentGateway?.pay) {
        throw new Error('PaymentGateway.pay not available');
      }
      setStatusMessage('UPI modal opened — waiting for payment confirmation...');
      window.PaymentGateway.pay({
        apiKey: config.apiKey,
        amount: config.amount,
        title: config.title,
        orderId: config.orderId,
        customerName: config.customerName,
        onPaid: async (data) => {
          const capture = await captureBrowserPaymentAction({
            orderId: config.orderId,
            referenceCode: data?.reference_code || data?.referenceCode,
            utr: data?.utr,
            payerName: data?.payer_name || data?.payerName,
            upiApp: data?.upi_app || data?.upiApp,
            receiptUrl: data?.receipt_url || data?.receiptUrl,
            status: data?.status || 'approved',
          });
          if (capture.ok && capture.session) {
            setActiveSession(capture.session);
            setStatusMessage('Payment captured! Verified receipt ready.');
            setCart([]);
            refreshServerState();
          }
        },
        onStay: () => {
          setStatusMessage('Waiting for UPI confirmation — polling status endpoint...');
        },
        onCancel: () => {
          setStatusMessage('Checkout modal closed. You can reopen or simulate a webhook below.');
        },
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `${err.message}. You can still test with "Simulate Signed V2 Webhook" below.`
          : 'Could not open payment.js modal.'
      );
    }
  };

  const handleCheckout = () => {
    if (cart.length === 0) return;
    setErrorMessage('');
    setStatusMessage('Creating server-validated CheckoutSession via Next.js Server Action...');

    startTransition(async () => {
      const result = await createCheckoutSessionAction({
        items: cart.map((c) => ({ slug: c.product.slug, quantity: c.quantity })),
        customerName,
        customerEmail,
        customerPhone,
        shippingAddress,
        includeOrderBump: includeBump,
        promoCode: appliedPromo,
      });

      if (!result.ok || !result.session || !result.modalConfig) {
        setErrorMessage(result.error || 'Failed to create checkout session.');
        setStatusMessage('');
        return;
      }

      setActiveSession(result.session);
      setActiveModalConfig(result.modalConfig);
      refreshServerState();

      if (isLiveKeyConfigured) {
        await launchPaymentModal(result.modalConfig);
      } else {
        setStatusMessage(
          'CheckoutSession created on server! Add NEXT_PUBLIC_SAMPATTUPAY_API_KEY for live UPI or click Simulate Signed V2 Webhook.'
        );
      }
    });
  };

  const handleSimulateWebhook = (orderId: string) => {
    setErrorMessage('');
    startTransition(async () => {
      const res = await simulateSignedWebhookAction(orderId);
      if (!res.ok || !res.session) {
        setErrorMessage(res.error || 'Webhook simulation failed.');
        return;
      }
      if (activeSession?.orderId === orderId) {
        setActiveSession(res.session);
        setCart([]);
      }
      setStatusMessage(
        `Signed V2 HMAC-SHA256 webhook verified! Order ${orderId} marked PAID (UTR ${res.session.utr}).`
      );
      refreshServerState();
    });
  };

  const copyText = (key: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    }
  };

  return (
    <div className="app-shell">
      {/* Top Navigation */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Zap size={20} />
            </div>
            <div>
              <div className="brand-title">{storeName}</div>
              <div className="brand-sub">
                <ShieldCheck size={13} color="#059669" />
                Next.js 15 App Router · Server Actions + Raw-Body HMAC
              </div>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Primary navigation">
            <button
              className={`nav-tab ${activeTab === 'store' ? 'active' : ''}`}
              onClick={() => setActiveTab('store')}
            >
              <ShoppingBag size={15} /> Storefront
            </button>
            <button
              className={`nav-tab ${activeTab === 'orders' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('orders');
                refreshServerState();
              }}
            >
              <CreditCard size={15} /> Orders ({orders.length})
            </button>
            <button
              className={`nav-tab ${activeTab === 'webhooks' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('webhooks');
                refreshServerState();
              }}
            >
              <Terminal size={15} /> Webhooks ({webhookLogs.length})
            </button>
          </nav>

          <div className="topbar-actions">
            <span className={`mode-pill ${isLiveKeyConfigured ? 'live' : 'sandbox'}`}>
              <Activity size={13} />
              {isLiveKeyConfigured ? 'Live UPI Key' : 'Sandbox Demo'}
            </span>
            <button className="cart-btn" onClick={() => setDrawerOpen(true)}>
              <ShoppingBag size={16} />
              Cart
              <span className="cart-badge">{cartCount}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {activeTab === 'store' && (
          <>
            {/* Hero Banner */}
            <section className="hero-card">
              <div>
                <div className="hero-eyebrow">
                  <Sparkles size={13} /> Official Next.js 15 + TypeScript Starter Kit
                </div>
                <h1 className="hero-title">Zero-Fee UPI Checkout with Next.js 15 Server Actions</h1>
                <p className="hero-desc">
                  Server-authoritative pricing, typed CheckoutSession Server Actions, raw-body{' '}
                  <code>X-PayLoom-Signature-V2</code> webhook verification, and live order status
                  polling built for instant deployment.
                </p>
                <div className="hero-cta-row">
                  <button
                    className="btn-primary"
                    onClick={() => addToCart(products[0], true)}
                  >
                    <Zap size={16} /> Try ₹1 Live UPI Test Pass
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() => setActiveTab('webhooks')}
                  >
                    <Terminal size={15} /> Inspect Webhook Route
                  </button>
                </div>
              </div>

              <div className="hero-specs">
                <div className="spec-row">
                  <CheckCircle2 size={17} color="#34d399" />
                  <div>
                    <strong>Server Actions</strong>
                    <br />
                    <code>src/app/actions/checkout.ts</code>
                  </div>
                </div>
                <div className="spec-row">
                  <CheckCircle2 size={17} color="#34d399" />
                  <div>
                    <strong>Raw-Body HMAC-SHA256 Route</strong>
                    <br />
                    <code>POST /api/webhooks/sampattupay</code>
                  </div>
                </div>
                <div className="spec-row">
                  <CheckCircle2 size={17} color="#34d399" />
                  <div>
                    <strong>Dynamic Status Polling</strong>
                    <br />
                    <code>GET /api/orders/[orderId]/status</code>
                  </div>
                </div>
              </div>
            </section>

            {/* Category Bar */}
            <div className="section-bar">
              <h2 className="section-title">Featured Catalog</h2>
              <div className="category-pills">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    className={`cat-pill ${selectedCategory === cat ? 'active' : ''}`}
                    onClick={() => setSelectedCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Product Grid */}
            <div className="product-grid">
              {filteredProducts.map((product) => (
                <article key={product.id} className="product-card">
                  <div className="product-visual" style={{ background: product.accent }}>
                    <span className="product-badge">{product.badge}</span>
                    <div className="product-emoji">{product.icon}</div>
                  </div>
                  <div className="product-body">
                    <div className="product-meta">
                      <span>{product.category}</span>
                      <span>★ {product.rating.toFixed(1)}</span>
                    </div>
                    <h3 className="product-name">{product.name}</h3>
                    <p className="product-desc">{product.description}</p>
                    <div className="product-footer">
                      <div className="price-wrap">
                        <span className="price-now">{formatInr(product.price)}</span>
                        <span className="price-mrp">{formatInr(product.mrp)}</span>
                      </div>
                      <button
                        className="btn-primary"
                        style={{ padding: '8px 14px', fontSize: '0.82rem' }}
                        onClick={() => addToCart(product, product.isDigital)}
                      >
                        {product.isDigital ? 'Instant ₹1 Pay' : 'Add to Cart'}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        {activeTab === 'orders' && (
          <section className="panel-card">
            <div className="section-bar">
              <div>
                <h2 className="section-title">Orders & Verified Receipts</h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                  Created via Next.js Server Actions and updated automatically by HMAC-verified
                  webhooks.
                </p>
              </div>
              <button className="btn-outline" onClick={refreshServerState} disabled={isPending}>
                <RefreshCw size={14} /> Refresh
              </button>
            </div>

            {orders.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', padding: '24px 0' }}>
                No orders yet. Add the ₹1 Live UPI Test Pass from the storefront to create your
                first CheckoutSession.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Order ID</th>
                      <th>Customer</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>UTR / Reference</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((order) => (
                      <tr key={order.orderId}>
                        <td>
                          <strong>{order.orderId}</strong>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {new Date(order.createdAt).toLocaleString('en-IN')}
                          </div>
                        </td>
                        <td>
                          {order.customerName}
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {order.customerEmail}
                          </div>
                        </td>
                        <td>
                          <strong>{formatInr(order.totals.total)}</strong>
                        </td>
                        <td>
                          <span className={`status-pill ${order.paymentStatus}`}>
                            {order.paymentStatus === 'PAID' ? (
                              <CheckCircle2 size={13} />
                            ) : (
                              <Clock size={13} />
                            )}
                            {order.paymentStatus}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>
                            {order.utr || '—'}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                            {order.payloomReference || 'Awaiting webhook'}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {order.paymentStatus !== 'PAID' && (
                              <button
                                className="btn-outline"
                                onClick={() => handleSimulateWebhook(order.orderId)}
                                disabled={isPending}
                              >
                                <Zap size={13} /> Simulate Webhook
                              </button>
                            )}
                            <button
                              className="btn-outline"
                              onClick={() => setReceiptOrder(order)}
                            >
                              <Printer size={13} /> Receipt
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'webhooks' && (
          <>
            <section className="panel-card">
              <div className="section-bar">
                <div>
                  <h2 className="section-title">App Router Raw-Body Webhook Endpoints</h2>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                    Configure either route in your SampattuPay Merchant Dashboard. Both verify{' '}
                    <code>X-PayLoom-Signature-V2</code> with replay-window protection and timing-safe
                    HMAC-SHA256 comparison.
                  </p>
                </div>
                <button className="btn-outline" onClick={refreshServerState} disabled={isPending}>
                  <RefreshCw size={14} /> Refresh Logs
                </button>
              </div>

              <div className="endpoint-box">
                <span>POST /api/webhooks/sampattupay</span>
                <button
                  className="btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                  onClick={() => copyText('primary', '/api/webhooks/sampattupay')}
                >
                  <Copy size={13} /> {copiedKey === 'primary' ? 'Copied' : 'Copy Path'}
                </button>
              </div>

              <div className="endpoint-box">
                <span>POST /api/webhooks/payloom (Compatibility Alias)</span>
                <button
                  className="btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                  onClick={() => copyText('alias', '/api/webhooks/payloom')}
                >
                  <Copy size={13} /> {copiedKey === 'alias' ? 'Copied' : 'Copy Path'}
                </button>
              </div>
            </section>

            <section className="panel-card">
              <h3 className="section-title" style={{ fontSize: '1.05rem' }}>
                Recent Webhook Deliveries
              </h3>
              {webhookLogs.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', padding: '18px 0' }}>
                  No webhook deliveries logged yet. Create an order and trigger a real or simulated
                  signed webhook to inspect deliveries here.
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Event</th>
                        <th>Order ID</th>
                        <th>Signature</th>
                        <th>HTTP</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {webhookLogs.map((log) => (
                        <tr key={log.id}>
                          <td style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                            {new Date(log.createdAt).toLocaleTimeString('en-IN')}
                          </td>
                          <td>
                            <strong>{log.eventName}</strong>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                              {log.eventId}
                            </div>
                          </td>
                          <td style={{ fontFamily: 'monospace' }}>{log.orderId}</td>
                          <td>
                            <span
                              className={`status-pill ${log.signatureValid ? 'PAID' : 'FAILED'}`}
                            >
                              {log.signatureValid ? `VALID (${log.signatureVersion})` : 'INVALID'}
                            </span>
                          </td>
                          <td>{log.httpStatus}</td>
                          <td style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                            {log.note}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="trust-footer">
        <ShieldCheck
          size={15}
          color="#059669"
          style={{ verticalAlign: 'middle', marginRight: 6 }}
        />
        Secured by <strong>SampattuPay</strong> · Zero-Fee Direct UPI · Next.js 15 App Router
        Starter Kit
      </footer>

      {/* Cart & Checkout Slide-Over Drawer */}
      {drawerOpen && (
        <div className="backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <strong style={{ fontSize: '1.05rem' }}>Checkout & UPI Session</strong>
              <button className="btn-outline" onClick={() => setDrawerOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="drawer-body">
              {statusMessage && (
                <div
                  style={{
                    background: 'var(--primary-soft)',
                    color: 'var(--primary)',
                    padding: '10px 12px',
                    borderRadius: 10,
                    fontSize: '0.84rem',
                    fontWeight: 600,
                  }}
                >
                  {statusMessage}
                </div>
              )}

              {errorMessage && (
                <div
                  style={{
                    background: 'var(--danger-soft)',
                    color: 'var(--danger)',
                    padding: '10px 12px',
                    borderRadius: 10,
                    fontSize: '0.84rem',
                    fontWeight: 600,
                  }}
                >
                  {errorMessage}
                </div>
              )}

              {/* Active Server CheckoutSession Card */}
              {activeSession && (
                <div className="session-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{activeSession.orderId}</strong>
                    <span className={`status-pill ${activeSession.paymentStatus}`}>
                      {activeSession.paymentStatus}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    Server-verified total: <strong>{formatInr(activeSession.totals.total)}</strong>
                    {activeSession.utr ? ` · UTR: ${activeSession.utr}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {activeSession.paymentStatus !== 'PAID' && activeModalConfig && (
                      <button
                        className="btn-primary"
                        style={{ flex: 1, fontSize: '0.82rem' }}
                        onClick={() => launchPaymentModal(activeModalConfig)}
                      >
                        <Zap size={14} /> Open UPI Modal
                      </button>
                    )}
                    {activeSession.paymentStatus !== 'PAID' && (
                      <button
                        className="btn-outline"
                        style={{ flex: 1, fontSize: '0.82rem' }}
                        onClick={() => handleSimulateWebhook(activeSession.orderId)}
                        disabled={isPending}
                      >
                        Simulate Signed V2 Webhook
                      </button>
                    )}
                    {activeSession.paymentStatus === 'PAID' && (
                      <button
                        className="btn-primary"
                        style={{ width: '100%' }}
                        onClick={() => setReceiptOrder(activeSession)}
                      >
                        <Printer size={15} /> View Verified Receipt
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Cart Items */}
              {cart.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  Your cart is empty. Add any product or the ₹1 Live UPI Test Pass to begin.
                </p>
              ) : (
                <>
                  {cart.map(({ product, quantity }) => (
                    <div key={product.slug} className="cart-item">
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{product.name}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {formatInr(product.price)} each
                        </div>
                      </div>
                      <div className="qty-controls">
                        <button
                          className="qty-btn"
                          onClick={() => updateQty(product.slug, -1)}
                          aria-label="Decrease quantity"
                        >
                          -
                        </button>
                        <strong>{quantity}</strong>
                        <button
                          className="qty-btn"
                          onClick={() => updateQty(product.slug, 1)}
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                        <button
                          className="qty-btn"
                          onClick={() => updateQty(product.slug, -quantity)}
                          aria-label="Remove item"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Order Bump */}
                  <label className="order-bump">
                    <input
                      type="checkbox"
                      checked={includeBump}
                      onChange={(e) => setIncludeBump(e.target.checked)}
                      style={{ marginTop: 4 }}
                    />
                    <div style={{ fontSize: '0.82rem' }}>
                      <div style={{ fontWeight: 800, color: 'var(--primary)' }}>
                        {orderBump.badge} · {orderBump.title} (+{formatInr(orderBump.price)})
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>{orderBump.subtitle}</div>
                    </div>
                  </label>

                  {/* Promo Code */}
                  <div>
                    <div className="promo-row">
                      <input
                        className="input-field"
                        placeholder="Promo code (e.g. PAYLOOM10)"
                        value={promoInput}
                        onChange={(e) => setPromoInput(e.target.value)}
                      />
                      <button
                        className="btn-outline"
                        onClick={() => setAppliedPromo(promoInput.trim().toUpperCase())}
                      >
                        Apply
                      </button>
                    </div>
                    <div className="promo-chips">
                      {promoCodes.map((p) => (
                        <button
                          key={p.code}
                          className="promo-chip"
                          onClick={() => {
                            setPromoInput(p.code);
                            setAppliedPromo(p.code);
                          }}
                        >
                          {p.code} · {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Customer Details */}
                  <div className="form-grid">
                    <input
                      className="input-field"
                      placeholder="Full Name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                    <input
                      className="input-field"
                      placeholder="Phone"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                    />
                    <input
                      className="input-field"
                      style={{ gridColumn: '1 / -1' }}
                      placeholder="Email Address"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                    />
                    <input
                      className="input-field"
                      style={{ gridColumn: '1 / -1' }}
                      placeholder="Shipping Address"
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                    />
                  </div>

                  {/* Summary */}
                  <div className="summary-box">
                    <div className="summary-line">
                      <span>Subtotal</span>
                      <span>{formatInr(totals.subtotal)}</span>
                    </div>
                    {totals.discount > 0 && (
                      <div className="summary-line" style={{ color: 'var(--success)' }}>
                        <span>Promo Discount ({appliedPromo})</span>
                        <span>-{formatInr(totals.discount)}</span>
                      </div>
                    )}
                    <div className="summary-line">
                      <span>Shipping</span>
                      <span>{totals.shipping === 0 ? 'FREE' : formatInr(totals.shipping)}</span>
                    </div>
                    <div className="summary-line summary-total">
                      <span>Total Payable</span>
                      <span>{formatInr(totals.total)}</span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {cart.length > 0 && (
              <div className="drawer-footer">
                <button
                  className="btn-primary"
                  style={{ width: '100%', padding: '13px 18px' }}
                  onClick={handleCheckout}
                  disabled={isPending}
                >
                  <Zap size={16} />
                  {isPending
                    ? 'Creating Server Session...'
                    : `Pay ${formatInr(totals.total)} via SampattuPay UPI`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Printable Verified Receipt Modal */}
      {receiptOrder && (
        <div className="modal-backdrop" onClick={() => setReceiptOrder(null)}>
          <div className="receipt-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={22} color="#059669" />
                <strong>SampattuPay Verified Receipt</strong>
              </div>
              <button className="btn-outline" onClick={() => setReceiptOrder(null)}>
                <X size={15} />
              </button>
            </div>
            <div className="summary-box" style={{ marginBottom: 14 }}>
              <div className="summary-line">
                <span>Order ID</span>
                <strong>{receiptOrder.orderId}</strong>
              </div>
              <div className="summary-line">
                <span>Status</span>
                <strong>{receiptOrder.paymentStatus}</strong>
              </div>
              <div className="summary-line">
                <span>Customer</span>
                <span>{receiptOrder.customerName}</span>
              </div>
              <div className="summary-line">
                <span>UTR</span>
                <span style={{ fontFamily: 'monospace' }}>{receiptOrder.utr || 'Pending'}</span>
              </div>
              <div className="summary-line">
                <span>Gateway Reference</span>
                <span style={{ fontFamily: 'monospace' }}>
                  {receiptOrder.payloomReference || 'Pending'}
                </span>
              </div>
              <div className="summary-line summary-total">
                <span>Total Paid</span>
                <span>{formatInr(receiptOrder.totals.total)}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => window.print()}
              >
                <Printer size={15} /> Print / Save PDF
              </button>
              <button
                className="btn-outline"
                onClick={() => setReceiptOrder(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
