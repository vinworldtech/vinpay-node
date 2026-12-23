import { VinPayError } from '../../errors.js';
import type { VinPayEvent, VinPayEventType } from '../../events.js';
import { fromMinor, isCurrency, type Currency } from '../../money.js';
import { redactKey } from '../../redact.js';
import type { Bank, Metadata, Transaction, TransactionStatus } from '../../types.js';
import type { PaystackBank, PaystackTransaction, PaystackWebhook } from './types.js';

const CARD_TOKEN = 'authorization_code';

// Paystack also reports in-flight states (ongoing, pending, processing, queued, send_otp...).
// Anything not listed here is still in flight, so it maps to pending, never to succeeded.
const STATUS_MAP: Readonly<Record<string, TransactionStatus>> = {
  success: 'succeeded',
  failed: 'failed',
  abandoned: 'abandoned',
  reversed: 'reversed',
};

const EVENT_MAP: Readonly<Record<string, VinPayEventType>> = {
  'charge.success': 'payment.succeeded',
  'charge.failed': 'payment.failed',
  'transfer.success': 'payout.succeeded',
  'transfer.failed': 'payout.failed',
  'transfer.reversed': 'payout.failed',
  'refund.processed': 'refund.processed',
};

export function mapStatus(status: string | undefined): TransactionStatus {
  return (status !== undefined && STATUS_MAP[status]) || 'pending';
}

export function mapTransaction(data: PaystackTransaction, raw: unknown): Transaction {
  const currency = readCurrency(data.currency);
  const status = mapStatus(data.status);
  const name = [data.customer?.first_name, data.customer?.last_name]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' ');

  return {
    reference: String(data.reference),
    providerReference: data.id === undefined || data.id === null ? null : String(data.id),
    provider: 'paystack',
    status,
    amount: fromMinor(data.amount, currency),
    fees: data.fees === undefined || data.fees === null ? null : fromMinor(data.fees, currency),
    channel: data.channel ?? null,
    paidAt: status === 'succeeded' ? readDate(data.paid_at ?? data.paidAt) : null,
    customer: { email: data.customer?.email ?? null, name: name === '' ? null : name },
    metadata: readMetadata(data.metadata),
    failureReason: status === 'failed' ? (data.gateway_response ?? 'failed') : null,
    raw: redactKey(raw, CARD_TOKEN),
  };
}

/**
 * `bodyDigest` names events whose data has no id (such as Paystack's `ping`), so every event
 * still gets a stable id for a webhook_events unique key.
 */
export function mapEvent(body: PaystackWebhook, bodyDigest: string): VinPayEvent {
  const data = body.data ?? {};
  if (typeof body.event !== 'string' || body.event === '') {
    throw new VinPayError('provider_error', 'Paystack webhook has no event name', {
      provider: 'paystack',
    });
  }
  const type = EVENT_MAP[body.event] ?? 'unknown';
  // The body carries no event id; the event name plus the object id identifies a delivery,
  // and stays the same when Paystack retries or resends it.
  const objectId = data.id ?? data.reference ?? data.transfer_code;
  const suffix = objectId === undefined || objectId === null ? bodyDigest : String(objectId);
  return {
    id: `${body.event}:${suffix}`,
    type,
    reference: typeof data.reference === 'string' ? data.reference : null,
    provider: 'paystack',
    occurredAt: readDate(data.paid_at ?? data.paidAt ?? data.updated_at ?? data.created_at),
    raw: redactKey(body, CARD_TOKEN),
  };
}

export function mapBanks(banks: readonly PaystackBank[]): Bank[] {
  return banks
    .filter((bank) => bank.active !== false && bank.is_deleted !== true)
    .map((bank) => ({ code: String(bank.code), name: String(bank.name) }));
}

function readCurrency(value: string | undefined): Currency {
  if (isCurrency(value)) return value;
  throw new VinPayError('provider_error', `Paystack returned an unsupported currency: ${String(value)}`, {
    provider: 'paystack',
  });
}

function readDate(value: string | null | undefined): Date | null {
  if (typeof value !== 'string' || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Paystack returns metadata as an object, a JSON string or "". Only flat primitive values survive. */
function readMetadata(value: unknown): Metadata {
  let source = value;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source) as unknown;
    } catch {
      return {};
    }
  }
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return {};
  const result: Record<string, string | number | boolean> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (typeof entry === 'string' || typeof entry === 'boolean') result[key] = entry;
    else if (typeof entry === 'number' && Number.isFinite(entry)) result[key] = entry;
  }
  return result;
}
