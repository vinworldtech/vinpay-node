import type { VinPayEvent } from './events.js';
import type { Money } from './money.js';
export declare const PROVIDER_NAMES: readonly ["paystack", "flutterwave", "monnify"];
export type ProviderName = (typeof PROVIDER_NAMES)[number];
/** A real provider, or the in-memory one from `@vinworld/vinpay/testing`. */
export type ProviderId = ProviderName | 'fake';
export type Environment = 'test' | 'live';
export type Metadata = Readonly<Record<string, string | number | boolean>>;
export interface Customer {
    readonly email: string;
    readonly name?: string;
    readonly phone?: string;
}
export interface CreateCheckoutInput {
    /** The app's own unique id for this payment. It doubles as the idempotency key. */
    readonly reference: string;
    readonly amount: Money;
    readonly customer: Customer;
    /** Where the provider sends the payer after checkout. */
    readonly callbackUrl: string;
    readonly description?: string;
    readonly metadata?: Metadata;
}
export interface Checkout {
    readonly paymentUrl: string;
    readonly reference: string;
    readonly providerReference: string | null;
}
export declare const TRANSACTION_STATUSES: readonly ["pending", "succeeded", "failed", "abandoned", "reversed"];
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];
export interface Transaction {
    readonly reference: string;
    readonly providerReference: string | null;
    readonly provider: ProviderId;
    readonly status: TransactionStatus;
    readonly amount: Money;
    readonly fees: Money | null;
    readonly channel: string | null;
    readonly paidAt: Date | null;
    readonly customer: {
        readonly email: string | null;
        readonly name: string | null;
    };
    readonly metadata: Metadata;
    /** Set when the payment failed, or when VinPay marked it failed (for example on an amount mismatch). */
    readonly failureReason: string | null;
    /** The provider's untouched response, for debugging and audits. Never contains your keys. */
    readonly raw: unknown;
}
export interface Bank {
    /** CBN bank code. */
    readonly code: string;
    readonly name: string;
}
export interface ResolvedAccount {
    readonly accountNumber: string;
    readonly accountName: string;
    readonly bankCode: string;
}
export type WebhookHeaders = Headers | Readonly<Record<string, string | readonly string[] | undefined>>;
/** The request body exactly as received, before any JSON parser touched it. */
export type RawBody = string | Uint8Array;
/**
 * What every provider adapter implements. Adapters translate between this shape and one
 * provider's HTTP API; validation and expectation checks live in `VinPay`, not here.
 */
export interface PaymentProvider {
    readonly name: ProviderId;
    readonly environment: Environment;
    createCheckout(input: CreateCheckoutInput): Promise<Checkout>;
    verifyTransaction(reference: string): Promise<Transaction>;
    /** Must verify the signature before reading the body, and throw `invalid_signature` on a mismatch. */
    parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent>;
    listBanks(): Promise<readonly Bank[]>;
    resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
}
//# sourceMappingURL=types.d.ts.map