import type { RawBody } from '../../types.js';
/** Signed with the webhook signing secret (whsec_). Format: `t=<unix>,v1=<key id>:<hex>[,v1=...]`. */
export declare const PAYSTACK_SIGNATURE_HEADER = "paystack-signature";
/** Older scheme: HMAC of the body with the sk_ secret key, sent only while the account has one. */
export declare const LEGACY_SIGNATURE_HEADER = "x-paystack-signature";
/** Paystack's documented replay window. Retries are re-signed with a fresh `t`. */
export declare const SIGNATURE_TOLERANCE_SECONDS = 300;
/**
 * Verifies a `Paystack-Signature` header and returns the key id that matched, or null.
 * Every v1 entry is checked because a rotation overlap carries one per secret.
 */
export declare function verifySignedWebhook(rawBody: RawBody, header: string, secrets: readonly string[], nowSeconds: number): string | null;
export declare function verifyLegacyWebhook(rawBody: RawBody, header: string, secretKey: string): boolean;
//# sourceMappingURL=signature.d.ts.map