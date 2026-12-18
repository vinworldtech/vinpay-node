import type { VinPayConfig } from './config.js';
import type { VinPayEvent } from './events.js';
import { type Money } from './money.js';
import type { Bank, Checkout, CreateCheckoutInput, Environment, PaymentProvider, ProviderId, RawBody, ResolvedAccount, Transaction, WebhookHeaders } from './types.js';
export interface VerifyExpectation {
    /** The amount the app charged. A successful payment for any other amount is reported as failed. */
    readonly amount: Money;
}
/**
 * The public entry point. It validates every input, then delegates to one provider adapter,
 * so apps call the same methods whichever provider is behind it.
 */
export declare class VinPay {
    private readonly adapter;
    readonly checkout: {
        create(input: CreateCheckoutInput): Promise<Checkout>;
    };
    readonly transactions: {
        verify(reference: string, expected?: VerifyExpectation): Promise<Transaction>;
    };
    readonly webhooks: {
        parse(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent>;
    };
    readonly banks: {
        list(): Promise<readonly Bank[]>;
        resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
    };
    private constructor();
    /**
     * Builds a client from a provider name and key. Test or live is read from the key, and a
     * missing key throws `auth_failed` here, at start-up, rather than on the first payment.
     */
    static create(config: VinPayConfig): VinPay;
    /** Wraps any adapter, including `FakeProvider` from `@vinworld/vinpay/testing`. */
    static fromProvider(adapter: PaymentProvider): VinPay;
    get providerName(): ProviderId;
    /** Read from the key: `test` talks to the provider's sandbox, `live` to production. */
    get environment(): Environment;
    /** Escape hatch for a provider feature VinPay does not cover yet. */
    provider(): PaymentProvider;
}
//# sourceMappingURL=client.d.ts.map