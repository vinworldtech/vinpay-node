import { invalidInput } from './errors.js';
import { assertMoney } from './money.js';
import type { CreateCheckoutInput, Metadata, RawBody } from './types.js';

// Paystack, Flutterwave and Monnify all accept these characters in a merchant reference.
const REFERENCE_PATTERN = /^[A-Za-z0-9._=-]{1,100}$/;
// Lookups also take references the provider generated, such as Monnify's "MNFY|04|...|000170",
// which reserved-account deposits carry as their payment reference.
const LOOKUP_REFERENCE_PATTERN = /^[A-Za-z0-9._=|-]{1,100}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCOUNT_NUMBER_PATTERN = /^\d{10}$/;
const BANK_CODE_PATTERN = /^\d{3,6}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_METADATA_KEYS = 50;

export function assertReference(value: unknown, field = 'reference'): asserts value is string {
  if (typeof value !== 'string' || !REFERENCE_PATTERN.test(value)) {
    throw invalidInput(
      `${field} must be 1 to 100 characters of letters, digits, ".", "_", "=" or "-"`,
    );
  }
}

/** For verify: your own references plus provider-generated ones that contain "|". */
export function assertLookupReference(value: unknown, field = 'reference'): asserts value is string {
  if (typeof value !== 'string' || !LOOKUP_REFERENCE_PATTERN.test(value)) {
    throw invalidInput(
      `${field} must be 1 to 100 characters of letters, digits, ".", "_", "=", "-" or "|"`,
    );
  }
}

export function assertCheckoutInput(input: unknown): asserts input is CreateCheckoutInput {
  const record = asRecord(input, 'checkout input');
  assertReference(record.reference);
  assertMoney(record.amount);
  if (record.amount.minor === 0n) {
    throw invalidInput('amount.minor must be greater than zero');
  }

  const customer = asRecord(record.customer, 'customer');
  if (typeof customer.email !== 'string' || !EMAIL_PATTERN.test(customer.email)) {
    throw invalidInput('customer.email must be a valid email address');
  }
  optionalString(customer.name, 'customer.name', 200);
  optionalString(customer.phone, 'customer.phone', 20);
  optionalString(record.description, 'description', 500);
  assertCallbackUrl(record.callbackUrl);
  if (record.metadata !== undefined) assertMetadata(record.metadata);
}

export function assertAccountLookup(accountNumber: unknown, bankCode: unknown): void {
  if (typeof accountNumber !== 'string' || !ACCOUNT_NUMBER_PATTERN.test(accountNumber)) {
    throw invalidInput('accountNumber must be a 10-digit NUBAN account number');
  }
  if (typeof bankCode !== 'string' || !BANK_CODE_PATTERN.test(bankCode)) {
    throw invalidInput('bankCode must be a CBN bank code of 3 to 6 digits');
  }
}

export function assertRawBody(value: unknown): asserts value is RawBody {
  if (typeof value === 'string' || value instanceof Uint8Array) return;
  throw invalidInput(
    'Pass the raw request body (string or Buffer), not parsed JSON: ' +
      'signatures are computed over the exact bytes the provider sent',
  );
}

/** Your key travels on every request, so the API host must be encrypted too. */
export function assertBaseUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalidInput('baseUrl must be an absolute URL');
  }
  if (!isSecure(url)) {
    throw invalidInput('baseUrl must use https (http is allowed only for localhost)');
  }
}

function isSecure(url: URL): boolean {
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
}

function assertCallbackUrl(value: unknown): void {
  let url: URL;
  try {
    url = new URL(String(value));
  } catch {
    throw invalidInput('callbackUrl must be an absolute URL');
  }
  if (!isSecure(url)) {
    throw invalidInput('callbackUrl must use https (http is allowed only for localhost)');
  }
}

function assertMetadata(value: unknown): asserts value is Metadata {
  const record = asRecord(value, 'metadata');
  const entries = Object.entries(record);
  if (entries.length > MAX_METADATA_KEYS) {
    throw invalidInput(`metadata may hold at most ${MAX_METADATA_KEYS} keys`);
  }
  for (const [key, entry] of entries) {
    const ok =
      typeof entry === 'string' ||
      typeof entry === 'boolean' ||
      (typeof entry === 'number' && Number.isFinite(entry));
    if (!ok) throw invalidInput(`metadata.${key} must be a string, a finite number or a boolean`);
  }
}

function optionalString(value: unknown, field: string, maxLength: number): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || value.length > maxLength) {
    throw invalidInput(`${field} must be a string of at most ${maxLength} characters`);
  }
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidInput(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}
