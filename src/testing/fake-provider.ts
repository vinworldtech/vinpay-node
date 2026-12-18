import { hmacHex, safeEqual } from '../crypto.js';
import { VinPayError } from '../errors.js';
import type { VinPayEvent, VinPayEventType } from '../events.js';
import { getHeader } from '../headers.js';
import type { Money } from '../money.js';
import type {
  Bank,
  Checkout,
  CreateCheckoutInput,
  Environment,
  PaymentProvider,
  RawBody,
  ResolvedAccount,
  Transaction,
  WebhookHeaders,
} from '../types.js';

export const FAKE_SIGNATURE_HEADER = 'x-vinpay-fake-signature';
const DEFAULT_WEBHOOK_SECRET = 'vinpay-fake-webhook-secret';
const DEFAULT_BANKS: readonly Bank[] = [
  { code: '044', name: 'Access Bank' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '057', name: 'Zenith Bank' },
];

export interface FakeProviderOptions {
  readonly environment?: Environment;
  readonly webhookSecret?: string;
  readonly banks?: readonly Bank[];
  /** Accounts `resolveAccount` knows, keyed `"<bankCode>:<accountNumber>"`, valued by account name. */
  readonly accounts?: Readonly<Record<string, string>>;
}

export type FakeOutcome = 'succeeded' | 'failed' | 'abandoned';

export interface SignedWebhook {
  readonly body: string;
  readonly headers: Record<string, string>;
}

/**
 * An in-memory provider for tests and local development. It never makes a network call and
 * is shipped from a separate entry point so it can never be mistaken for a real provider.
 */
export class FakeProvider implements PaymentProvider {
  readonly name = 'fake' as const;
  readonly environment: Environment;
  private readonly webhookSecret: string;
  private readonly banks: readonly Bank[];
  private readonly accounts: Readonly<Record<string, string>>;
  private readonly transactions = new Map<string, Transaction>();
  private sequence = 0;

  constructor(options: FakeProviderOptions = {}) {
    this.environment = options.environment ?? 'test';
    this.webhookSecret = options.webhookSecret ?? DEFAULT_WEBHOOK_SECRET;
    this.banks = options.banks ?? DEFAULT_BANKS;
    this.accounts = options.accounts ?? {};
  }

  async createCheckout(input: CreateCheckoutInput): Promise<Checkout> {
    if (this.transactions.has(input.reference)) {
      throw new VinPayError('duplicate_reference', `Reference "${input.reference}" was already used`, {
        provider: this.name,
      });
    }
    this.sequence += 1;
    const providerReference = `fake_${this.sequence}`;
    this.transactions.set(input.reference, {
      reference: input.reference,
      providerReference,
      provider: this.name,
      status: 'pending',
      amount: input.amount,
      fees: null,
      channel: null,
      paidAt: null,
      customer: { email: input.customer.email, name: input.customer.name ?? null },
      metadata: input.metadata ?? {},
      failureReason: null,
      raw: { input },
    });
    return {
      paymentUrl: `https://checkout.fake.vinpay.invalid/${encodeURIComponent(input.reference)}`,
      reference: input.reference,
      providerReference,
    };
  }

  async verifyTransaction(reference: string): Promise<Transaction> {
    return this.find(reference);
  }

  /** Settles a pending payment, as the payer finishing checkout would. `paidAmount` simulates a short payment. */
  complete(reference: string, outcome: FakeOutcome = 'succeeded', paidAmount?: Money): Transaction {
    const current = this.find(reference);
    const succeeded = outcome === 'succeeded';
    const updated: Transaction = {
      ...current,
      status: outcome,
      amount: paidAmount ?? current.amount,
      channel: succeeded ? 'card' : null,
      paidAt: succeeded ? new Date() : null,
      failureReason: succeeded ? null : outcome,
    };
    this.transactions.set(reference, updated);
    return updated;
  }

  /** A webhook body and headers signed the way `parseWebhook` expects. */
  webhookFor(reference: string): SignedWebhook {
    const transaction = this.find(reference);
    const type: VinPayEventType =
      transaction.status === 'succeeded' ? 'payment.succeeded' : 'payment.failed';
    const body = JSON.stringify({
      id: `evt_${transaction.providerReference ?? reference}`,
      type,
      reference,
      occurredAt: new Date().toISOString(),
    });
    return { body, headers: { [FAKE_SIGNATURE_HEADER]: hmacHex('sha512', this.webhookSecret, body) } };
  }

  async parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent> {
    const signature = getHeader(headers, FAKE_SIGNATURE_HEADER);
    const expected = hmacHex('sha512', this.webhookSecret, rawBody);
    if (signature === undefined || !safeEqual(signature, expected)) {
      throw new VinPayError('invalid_signature', 'Webhook signature does not match', {
        provider: this.name,
      });
    }
    const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
    const body = JSON.parse(text) as Record<string, unknown>;
    return {
      id: String(body.id),
      type: isKnownType(body.type) ? body.type : 'unknown',
      reference: typeof body.reference === 'string' ? body.reference : null,
      provider: this.name,
      occurredAt: typeof body.occurredAt === 'string' ? new Date(body.occurredAt) : null,
      raw: body,
    };
  }

  async listBanks(): Promise<readonly Bank[]> {
    return this.banks;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const accountName = this.accounts[`${bankCode}:${accountNumber}`];
    if (accountName === undefined) {
      throw new VinPayError('not_found', 'Account not found', { provider: this.name });
    }
    return { accountNumber, accountName, bankCode };
  }

  private find(reference: string): Transaction {
    const transaction = this.transactions.get(reference);
    if (transaction === undefined) {
      throw new VinPayError('not_found', `No transaction with reference "${reference}"`, {
        provider: this.name,
      });
    }
    return transaction;
  }
}

function isKnownType(value: unknown): value is VinPayEventType {
  return value === 'payment.succeeded' || value === 'payment.failed';
}
