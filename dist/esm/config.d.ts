import type { FetchLike } from './http.js';
import type { Environment } from './types.js';
export interface CommonConfig {
    /**
     * Optional deployment guard. The environment always comes from the key; this only makes
     * `VinPay.create` refuse to start when the key is for the other environment.
     */
    readonly expectEnvironment?: Environment;
    /** Per-request timeout in milliseconds. Default 12000. */
    readonly timeoutMs?: number;
    /** Custom fetch, for proxies or tests. Defaults to the global fetch. */
    readonly fetch?: FetchLike;
}
export interface PaystackConfig extends CommonConfig {
    readonly provider: 'paystack';
    /**
     * A restricted key (`rk_test_...` / `rk_live_...`) from Developers > API configuration, or an
     * older all-access secret key (`sk_test_...` / `sk_live_...`).
     */
    readonly apiKey: string;
    /**
     * The webhook signing secret (`whsec_...`) that verifies the `Paystack-Signature` header.
     * Needed to receive webhooks with a restricted key. Pass two during a rotation overlap.
     */
    readonly webhookSecret?: string | readonly string[];
    /** Override the API host, for example to route through a proxy. */
    readonly baseUrl?: string;
    /** Current Unix time in seconds, for the webhook replay window. Only tests need this. */
    readonly now?: () => number;
}
export interface MonnifyConfig extends CommonConfig {
    readonly provider: 'monnify';
    /** The API key from Developers > API Keys & Contracts: `MK_TEST_...` or `MK_PROD_...`. */
    readonly apiKey: string;
    /** The secret key shown next to the API key. It also verifies the `monnify-signature` header. */
    readonly secretKey: string;
    /** The contract code shown next to the keys. Every checkout is created under it. */
    readonly contractCode: string;
    /**
     * Monnify does not sign sandbox webhooks. With a test key, set this to accept them unsigned;
     * then confirm each payment with `transactions.verify` before giving value. Refused with a
     * live key, where every webhook must carry a valid signature.
     */
    readonly allowUnsignedTestWebhooks?: boolean;
    /** Override the API host. By default the key picks sandbox.monnify.com or api.monnify.com. */
    readonly baseUrl?: string;
}
export interface FlutterwaveConfig extends CommonConfig {
    readonly provider: 'flutterwave';
    /** The v3 secret key from Settings > API Keys: `FLWSECK_TEST-...` or `FLWSECK-...`. */
    readonly secretKey: string;
    /**
     * The secret hash you chose under Settings > Webhooks. Flutterwave sends it back in the
     * `verif-hash` header; webhooks are refused until it is set.
     */
    readonly webhookSecretHash?: string;
    /** Override the API host, for example to route through a proxy. */
    readonly baseUrl?: string;
}
export type VinPayConfig = PaystackConfig | MonnifyConfig | FlutterwaveConfig;
//# sourceMappingURL=config.d.ts.map