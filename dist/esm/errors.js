export const VINPAY_ERROR_CODES = [
    'invalid_input',
    'auth_failed',
    'not_found',
    'duplicate_reference',
    'invalid_signature',
    'provider_unavailable',
    'rate_limited',
    'provider_error',
];
const RETRYABLE_CODES = new Set([
    'provider_unavailable',
    'rate_limited',
]);
export class VinPayError extends Error {
    code;
    provider;
    /** HTTP status from the provider, when the error came from a response. */
    status;
    /** True when the same call may succeed if repeated later. */
    retryable;
    constructor(code, message, options = {}) {
        super(message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'VinPayError';
        this.code = code;
        this.provider = options.provider;
        this.status = options.status;
        this.retryable = RETRYABLE_CODES.has(code);
    }
}
export function isVinPayError(value) {
    return value instanceof VinPayError;
}
export function invalidInput(message) {
    return new VinPayError('invalid_input', message);
}
//# sourceMappingURL=errors.js.map