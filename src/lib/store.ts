import fs from 'node:fs';
import path from 'node:path';
import type { CheckoutSessionRecord, WebhookLogEntry } from './types';

interface StoreState {
  orders: Record<string, CheckoutSessionRecord>;
  processedEventIds: string[];
  webhookLogs: WebhookLogEntry[];
}

const DATA_FILE = path.join(process.cwd(), 'data', 'store.json');

const globalForStore = globalThis as unknown as { __sampattuNextStore?: StoreState };

function loadState(): StoreState {
  if (globalForStore.__sampattuNextStore) {
    return globalForStore.__sampattuNextStore;
  }
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as StoreState;
      globalForStore.__sampattuNextStore = {
        orders: parsed.orders || {},
        processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
        webhookLogs: Array.isArray(parsed.webhookLogs) ? parsed.webhookLogs : [],
      };
      return globalForStore.__sampattuNextStore;
    }
  } catch {
    // Fallback to clean in-memory state (e.g. read-only serverless filesystem)
  }
  globalForStore.__sampattuNextStore = {
    orders: {},
    processedEventIds: [],
    webhookLogs: [],
  };
  return globalForStore.__sampattuNextStore;
}

function persistState(state: StoreState): void {
  globalForStore.__sampattuNextStore = state;
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Ignore write errors on read-only serverless hosts
  }
}

export function saveOrder(order: CheckoutSessionRecord): CheckoutSessionRecord {
  const state = loadState();
  state.orders[order.orderId] = order;
  persistState(state);
  return order;
}

export function getOrder(orderId: string): CheckoutSessionRecord | null {
  const state = loadState();
  return state.orders[orderId] || null;
}

export function listOrders(): CheckoutSessionRecord[] {
  const state = loadState();
  return Object.values(state.orders).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function hasProcessedEvent(eventId: string): boolean {
  if (!eventId) return false;
  const state = loadState();
  return state.processedEventIds.includes(eventId);
}

export function markEventProcessed(eventId: string): void {
  if (!eventId) return;
  const state = loadState();
  if (!state.processedEventIds.includes(eventId)) {
    state.processedEventIds.unshift(eventId);
    state.processedEventIds = state.processedEventIds.slice(0, 500);
    persistState(state);
  }
}

export function appendWebhookLog(entry: WebhookLogEntry): void {
  const state = loadState();
  state.webhookLogs.unshift(entry);
  state.webhookLogs = state.webhookLogs.slice(0, 100);
  persistState(state);
}

export function listWebhookLogs(): WebhookLogEntry[] {
  return loadState().webhookLogs;
}
