import type { MonnifyConfig } from '../../config.js';
import type { VinPayEvent } from '../../events.js';
import type { Bank, Checkout, CreateCheckoutInput, Environment, PaymentProvider, RawBody, ResolvedAccount, Transaction, WebhookHeaders } from '../../types.js';
export declare const MONNIFY_BASE_URLS: Readonly<Record<Environment, string>>;
export declare const MONNIFY_SIGNATURE_HEADER = "monnify-signature";
export declare class MonnifyProvider implements PaymentProvider {
    readonly name: "monnify";
    readonly environment: Environment;
    private readonly secretKey;
    private readonly contractCode;
    private readonly allowUnsignedTestWebhooks;
    private readonly http;
    private readonly authHttp;
    private token;
    private pendingLogin;
    constructor(config: MonnifyConfig);
    createCheckout(input: CreateCheckoutInput): Promise<Checkout>;
    verifyTransaction(reference: string): Promise<Transaction>;
    parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent>;
    /** `monnify-signature` is the HMAC-SHA512 of the raw body, keyed with the secret key. */
    private verifyWebhook;
    listBanks(): Promise<readonly Bank[]>;
    resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
    /** Repeats a call once with a new token when Monnify rejects a cached one (revoked or expired early). */
    private withFreshToken;
    private accessToken;
    private login;
}
//# sourceMappingURL=adapter.d.ts.map