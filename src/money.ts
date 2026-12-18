import { invalidInput, VinPayError } from './errors.js';

export const SUPPORTED_CURRENCIES = ['NGN'] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

export interface Money {
  /** Amount in minor units (kobo for NGN). Always a bigint, never a float. */
  readonly minor: bigint;
  readonly currency: Currency;
}

// Every supported currency has two minor-unit digits. A currency with a different
// exponent needs a per-currency table here before it is added to SUPPORTED_CURRENCIES.
const MINOR_DIGITS = 2;
const MINOR_PER_MAJOR = 100n;
const MAJOR_PATTERN = /^(\d+)(?:\.(\d+))?$/;
const MINOR_PATTERN = /^\d+$/;

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

export function money(minor: bigint, currency: Currency = 'NGN'): Money {
  const value = { minor, currency };
  assertMoney(value);
  return value;
}

/** Accepts zero (a fee can be zero). Checkout amounts are checked for > 0 separately. */
export function assertMoney(value: unknown, field = 'amount'): asserts value is Money {
  if (typeof value !== 'object' || value === null) {
    throw invalidInput(`${field} must be an object { minor: bigint, currency }`);
  }
  const { minor, currency } = value as Record<string, unknown>;
  if (typeof minor !== 'bigint') {
    throw invalidInput(`${field}.minor must be a bigint in minor units (kobo), for example 1250000n`);
  }
  if (minor < 0n) {
    throw invalidInput(`${field}.minor must not be negative`);
  }
  if (!isCurrency(currency)) {
    throw invalidInput(`${field}.currency must be one of: ${SUPPORTED_CURRENCIES.join(', ')}`);
  }
}

/** 1250050n NGN -> "12500.50", the format Flutterwave and Monnify expect. */
export function toMajorString(value: Money): string {
  const whole = value.minor / MINOR_PER_MAJOR;
  const fraction = (value.minor % MINOR_PER_MAJOR).toString().padStart(MINOR_DIGITS, '0');
  return `${whole}.${fraction}`;
}

/**
 * Reads a major-unit amount from a provider ("12500.5" or 12500.5) without floating-point
 * arithmetic. Extra decimal places are accepted only when they are zeros.
 */
export function fromMajor(value: string | number, currency: Currency): Money {
  const text = typeof value === 'number' ? plainNumber(value) : value.trim();
  const match = MAJOR_PATTERN.exec(text);
  if (!match) {
    throw unreadable(text);
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (/[^0]/.test(fraction.slice(MINOR_DIGITS))) {
    throw unreadable(text);
  }
  const minorDigits = fraction.slice(0, MINOR_DIGITS).padEnd(MINOR_DIGITS, '0');
  return { minor: BigInt(whole) * MINOR_PER_MAJOR + BigInt(minorDigits), currency };
}

/** Reads a minor-unit amount from a provider (Paystack sends kobo as an integer). */
export function fromMinor(value: string | number | bigint, currency: Currency): Money {
  if (typeof value === 'bigint') {
    if (value < 0n) throw unreadable(value.toString());
    return { minor: value, currency };
  }
  const text = typeof value === 'number' ? plainNumber(value) : value.trim();
  if (!MINOR_PATTERN.test(text)) {
    throw unreadable(text);
  }
  return { minor: BigInt(text), currency };
}

function plainNumber(value: number): string {
  const text = String(value);
  if (!Number.isFinite(value) || value < 0 || /e/i.test(text)) {
    throw unreadable(text);
  }
  return text;
}

function unreadable(text: string): VinPayError {
  return new VinPayError('provider_error', `The provider returned an unreadable amount: "${text}"`);
}
