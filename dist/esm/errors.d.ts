import type { ProviderId } from './types.js';
export declare const VINPAY_ERROR_CODES: readonly ["invalid_input", "auth_failed", "not_found", "duplicate_reference", "invalid_signature", "provider_unavailable", "rate_limited", "provider_error"];
export type VinPayErrorCode = (typeof VINPAY_ERROR_CODES)[number];
export interface VinPayErrorOptions {
    readonly provider?: ProviderId;
    readonly status?: number;
    readonly cause?: unknown;
}
export declare class VinPayError extends Error {
    readonly code: VinPayErrorCode;
    readonly provider: ProviderId | undefined;
    /** HTTP status from the provider, when the error came from a response. */
    readonly status: number | undefined;
    /** True when the same call may succeed if repeated later. */
    readonly retryable: boolean;
    constructor(code: VinPayErrorCode, message: string, options?: VinPayErrorOptions);
}
export declare function isVinPayError(value: unknown): value is VinPayError;
export declare function invalidInput(message: string): VinPayError;
//# sourceMappingURL=errors.d.ts.map