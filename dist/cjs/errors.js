"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VinPayError = exports.VINPAY_ERROR_CODES = void 0;
exports.isVinPayError = isVinPayError;
exports.invalidInput = invalidInput;
exports.VINPAY_ERROR_CODES = [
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
class VinPayError extends Error {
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
exports.VinPayError = VinPayError;
function isVinPayError(value) {
    return value instanceof VinPayError;
}
function invalidInput(message) {
    return new VinPayError('invalid_input', message);
}
//# sourceMappingURL=errors.js.map