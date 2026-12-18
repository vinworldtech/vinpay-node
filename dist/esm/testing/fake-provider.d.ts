import type { VinPayEvent } from '../events.js';
import type { Money } from '../money.js';
import type { Bank, Checkout, CreateCheckoutInput, Environment, PaymentProvider, RawBody, ResolvedAccount, Transaction, WebhookHeaders } from '../types.js';
export declare const FAKE_SIGNATURE_HEADER = "x-vinpay-fake-signature";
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
export declare class FakeProvider implements PaymentProvider {
    readonly name: "fake";
    readonly environment: Environment;
    private readonly webhookSecret;
    private readonly banks;
    private readonly accounts;
    private readonly transactions;
    private sequence;
    constructor(options?: FakeProviderOptions);
    createCheckout(input: CreateCheckoutInput): Promise<Checkout>;
    verifyTransaction(reference: string): Promise<Transaction>;
    /** Settles a pending payment, as the payer finishing checkout would. `paidAmount` simulates a short payment. */
    complete(reference: string, outcome?: FakeOutcome, paidAmount?: Money): Transaction;
    /** A webhook body and headers signed the way `parseWebhook` expects. */
    webhookFor(reference: string): SignedWebhook;
    parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent>;
    listBanks(): Promise<readonly Bank[]>;
    resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
    private find;
}
//# sourceMappingURL=fake-provider.d.ts.map