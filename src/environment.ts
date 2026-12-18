import { invalidInput, VinPayError } from './errors.js';
import type { Environment, ProviderName } from './types.js';

interface KeyPrefixes {
  readonly test: string;
  readonly live: string;
  readonly keyName: string;
}

// The key decides the environment, so no separate "mode" setting can disagree with it.
// Monnify marks the environment on its API key; the other two on the secret key.
const KEY_PREFIXES: Readonly<Record<ProviderName, KeyPrefixes>> = {
  paystack: { test: 'sk_test_', live: 'sk_live_', keyName: 'Paystack secret key' },
  flutterwave: { test: 'FLWSECK_TEST-', live: 'FLWSECK-', keyName: 'Flutterwave secret key' },
  monnify: { test: 'MK_TEST_', live: 'MK_PROD_', keyName: 'Monnify API key' },
};

export function detectEnvironment(provider: ProviderName, key: unknown): Environment {
  const prefixes = KEY_PREFIXES[provider];
  if (typeof key !== 'string' || key.trim() === '') {
    throw new VinPayError('auth_failed', `The ${prefixes.keyName} is missing or empty`, {
      provider,
    });
  }
  const trimmed = key.trim();
  if (trimmed.startsWith(prefixes.test)) return 'test';
  if (trimmed.startsWith(prefixes.live)) return 'live';
  throw invalidInput(
    `This does not look like a ${prefixes.keyName}: it should start with ` +
      `"${prefixes.test}" (test) or "${prefixes.live}" (live)`,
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
