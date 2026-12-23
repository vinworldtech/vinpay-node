import { VinPayError } from '../../errors.js';
import type { VinPayEvent, VinPayEventType } from '../../events.js';
import { fromMajor, isCurrency, type Currency, type Money } from '../../money.js';
import { redactKey } from '../../redact.js';
import type { Bank, Metadata, Transaction, TransactionStatus } from '../../types.js';
import type { FlutterwaveBank, FlutterwaveTransaction, FlutterwaveWebhook } from './types.js';

// `data.card.token`, which Flutterwave's tokenized charges accept.
const CARD_TOKEN = 'token';

// Unlisted statuses (pending, "success-pending-validation"...) are still in flight: pending.
const STATUS_MAP: Readonly<Record<string, TransactionStatus>> = {
  successful: 'succeeded',
  failed: 'failed',
  cancelled: 'abandoned',
  reversed: 'reversed',
};

/** Flutterwave names the event after the object; the outcome is in data.status. */
function eventType(event: string, status: string): VinPayEventType {
  switch (event) {
    case 'charge.completed':
      if (status === 'successful') return 'payment.succeeded';
      if (status === 'failed') return 'payment.failed';
      return 'unknown';
    case 'transfer.completed':
      if (status === 'successful') return 'payout.succeeded';
      if (status === 'failed') return 'payout.failed';
      return 'unknown';
    case 'refund.completed':
      return 'refund.processed';
    default:
      return 'unknown';
  }
}

export function mapStatus(status: string | undefined): TransactionStatus {
  return (status !== undefined && STATUS_MAP[status.toLowerCase()]) || 'pending';
}

export function mapTransaction(data: FlutterwaveTransaction, raw: unknown): Transaction {
  const currency = readCurrency(data.currency);
  const status = mapStatus(data.status);
  return {
    reference: String(data.tx_ref),
    providerReference: data.id === undefined || data.id === null ? null : String(data.id),
    provider: 'flutterwave',
    status,
    // `amount` is what the order asked for; charged_amount can include fees passed to the payer.
    amount: fromMajor(data.amount, currency),
    fees: readFee(data.app_fee, currency),
    channel: data.payment_type ?? null,
    paidAt: status === 'succeeded' ? readDate(data.created_at) : null,
    customer: { email: data.customer?.email ?? null, name: data.customer?.name ?? null },
    metadata: readMetadata(data.meta),
    failureReason: status === 'failed' ? (data.processor_response ?? 'failed') : null,
    raw: redactKey(raw, CARD_TOKEN),
  };
}

export function mapEvent(body: FlutterwaveWebhook, bodyDigest: string): VinPayEvent {
  if (typeof body.event !== 'string' || body.event === '') {
    throw new VinPayError('provider_error', 'Flutterwave webhook has no event name', {
      provider: 'flutterwave',
    });
  }
  const data = body.data ?? {};
  const status = typeof data.status === 'string' ? data.status.toLowerCase() : '';
  const reference = data.tx_ref ?? data.reference;
  // Flutterwave's transaction id stays the same when the webhook is retried.
  const objectId = data.id ?? reference;
  return {
    id: `${body.event}:${objectId === undefined || objectId === '' ? bodyDigest : String(objectId)}`,
    type: eventType(body.event, status),
    reference: typeof reference === 'string' && reference !== '' ? reference : null,
    provider: 'flutterwave',
    occurredAt: readDate(data.created_at),
    raw: redactKey(body, CARD_TOKEN),
  };
}

export function mapBanks(banks: readonly FlutterwaveBank[]): Bank[] {
  return banks
    .filter((bank) => typeof bank.code === 'string' && bank.code !== '')
    .map((bank) => ({ code: String(bank.code), name: String(bank.name) }));
}

/** A fee with sub-kobo digits (Flutterwave sometimes computes them) is reported as unknown, not rounded. */
function readFee(value: number | string | null | undefined, currency: Currency): Money | null {
  if (value === undefined || value === null || value === '') return null;
  try {
    return fromMajor(value, currency);
  } catch {
    return null;
  }
}

function readCurrency(value: string | undefined): Currency {
  if (isCurrency(value)) return value;
  throw new VinPayError('provider_error', `Flutterwave returned an unsupported currency: ${String(value)}`, {
    provider: 'flutterwave',
  });
}

function readDate(value: string | null | undefined): Date | null {
  if (typeof value !== 'string' || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function readMetadata(value: unknown): Metadata {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const result: Record<string, string | number | boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string' || typeof entry === 'boolean') result[key] = entry;
    else if (typeof entry === 'number' && Number.isFinite(entry)) result[key] = entry;
  }
  return result;
}
