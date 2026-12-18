import type { ProviderId } from './types.js';

export const VINPAY_ERROR_CODES = [
  'invalid_input',
  'auth_failed',
  'not_found',
  'duplicate_reference',
  'invalid_signature',
  'provider_unavailable',
  'rate_limited',
  'provider_error',
] as const;
export type VinPayErrorCode = (typeof VINPAY_ERROR_CODES)[number];

const RETRYABLE_CODES: ReadonlySet<VinPayErrorCode> = new Set([
  'provider_unavailable',
  'rate_limited',
]);

export interface VinPayErrorOptions {
  readonly provider?: ProviderId;
  readonly status?: number;
  readonly cause?: unknown;
}

export class VinPayError extends Error {
  readonly code: VinPayErrorCode;
  readonly provider: ProviderId | undefined;
  /** HTTP status from the provider, when the error came from a response. */
  readonly status: number | undefined;
  /** True when the same call may succeed if repeated later. */
  readonly retryable: boolean;

  constructor(code: VinPayErrorCode, message: string, options: VinPayErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'VinPayError';
    this.code = code;
    this.provider = options.provider;
    this.status = options.status;
    this.retryable = RETRYABLE_CODES.has(code);
  }
}

export function isVinPayError(value: unknown): value is VinPayError {
  return value instanceof VinPayError;
}

export function invalidInput(message: string): VinPayError {
  return new VinPayError('invalid_input', message);
}
