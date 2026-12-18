import { invalidInput, VinPayError } from './errors.js';
import type { Environment, ProviderName } from './types.js';

interface KeyPrefixes {
  readonly test: readonly string[];
  readonly live: readonly string[];
  readonly keyName: string;
}

// The key decides the environment, so no separate "mode" setting can disagree with it.
// Paystack issues restricted keys (rk_) to new accounts; older accounts may still hold an
// all-access secret key (sk_). Monnify marks the environment on its API key.
const KEY_PREFIXES: Readonly<Record<ProviderName, KeyPrefixes>> = {
  paystack: {
    test: ['rk_test_', 'sk_test_'],
    live: ['rk_live_', 'sk_live_'],
    keyName: 'Paystack API key',
  },
  flutterwave: { test: ['FLWSECK_TEST-'], live: ['FLWSECK-'], keyName: 'Flutterwave secret key' },
  monnify: { test: ['MK_TEST_'], live: ['MK_PROD_'], keyName: 'Monnify API key' },
};

export function detectEnvironment(provider: ProviderName, key: unknown): Environment {
  const prefixes = KEY_PREFIXES[provider];
  if (typeof key !== 'string' || key.trim() === '') {
    throw new VinPayError('auth_failed', `The ${prefixes.keyName} is missing or empty`, {
      provider,
    });
  }
  const trimmed = key.trim();
  if (prefixes.test.some((prefix) => trimmed.startsWith(prefix))) return 'test';
  if (prefixes.live.some((prefix) => trimmed.startsWith(prefix))) return 'live';
  throw invalidInput(
    `This does not look like a ${prefixes.keyName}: it should start with ` +
      `${quoteAll(prefixes.test)} (test) or ${quoteAll(prefixes.live)} (live)`,
  );
}

/**
 * Optional guard for deployments: with `expected: 'live'`, a test key that reached
 * production stops the app at start-up instead of quietly taking sandbox payments.
 */
export function assertEnvironment(
  provider: ProviderName,
  actual: Environment,
  expected: Environment | undefined,
): void {
  if (expected === undefined || expected === actual) return;
  throw invalidInput(
    `${KEY_PREFIXES[provider].keyName} is a ${actual} key, but expectEnvironment is "${expected}"`,
  );
}

function quoteAll(prefixes: readonly string[]): string {
  return prefixes.map((prefix) => `"${prefix}"`).join(' or ');
}
