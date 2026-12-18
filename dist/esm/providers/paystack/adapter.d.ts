import type { PaystackConfig } from '../../config.js';
import type { VinPayEvent } from '../../events.js';
import type { Bank, Checkout, CreateCheckoutInput, Environment, PaymentProvider, RawBody, ResolvedAccount, Transaction, WebhookHeaders } from '../../types.js';
export declare const PAYSTACK_BASE_URL = "https://api.paystack.co";
export declare class PaystackProvider implements PaymentProvider {
    readonly name: "paystack";
    readonly environment: Environment;
    private readonly apiKey;
    private readonly webhookSecrets;
    private readonly now;
    private readonly http;
    constructor(config: PaystackConfig);
    createCheckout(input: CreateCheckoutInput): Promise<Checkout>;
    verifyTransaction(reference: string): Promise<Transaction>;
    parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent>;
    /**
     * With a signing secret configured, only `Paystack-Signature` is accepted. Without one, the
     * older `x-paystack-signature` check works only for an sk_ secret key: restricted keys
     * cannot verify webhooks.
     */
    private verifyWebhook;
    listBanks(): Promise<readonly Bank[]>;
    resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
}
//# sourceMappingURL=adapter.d.ts.map