import type { FlutterwaveConfig } from '../../config.js';
import type { VinPayEvent } from '../../events.js';
import type { Bank, Checkout, CreateCheckoutInput, Environment, PaymentProvider, RawBody, ResolvedAccount, Transaction, WebhookHeaders } from '../../types.js';
export declare const FLUTTERWAVE_BASE_URL = "https://api.flutterwave.com";
export declare const FLUTTERWAVE_SIGNATURE_HEADER = "verif-hash";
export declare class FlutterwaveProvider implements PaymentProvider {
    readonly name: "flutterwave";
    readonly environment: Environment;
    private readonly webhookSecretHash;
    private readonly http;
    constructor(config: FlutterwaveConfig);
    createCheckout(input: CreateCheckoutInput): Promise<Checkout>;
    verifyTransaction(reference: string): Promise<Transaction>;
    /** Flutterwave sends your secret hash back unchanged in `verif-hash`; there is no HMAC. */
    parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent>;
    listBanks(): Promise<readonly Bank[]>;
    resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
}
//# sourceMappingURL=adapter.d.ts.map