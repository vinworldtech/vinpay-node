import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertEnvironment, detectEnvironment } from '../dist/esm/index.js';

const code = (expected) => (error) => error.code === expected;

test('the key decides the environment for every provider', () => {
  assert.equal(detectEnvironment('paystack', 'sk_test_abc'), 'test');
  assert.equal(detectEnvironment('paystack', 'sk_live_abc'), 'live');
  assert.equal(detectEnvironment('flutterwave', 'FLWSECK_TEST-abc-X'), 'test');
  assert.equal(detectEnvironment('flutterwave', 'FLWSECK-abc-X'), 'live');
  assert.equal(detectEnvironment('monnify', 'MK_TEST_ABC'), 'test');
  assert.equal(detectEnvironment('monnify', 'MK_PROD_ABC'), 'live');
});

test('surrounding whitespace from an env file is ignored', () => {
  assert.equal(detectEnvironment('paystack', '  sk_live_abc\n'), 'live');
});

test('a missing key is an auth error, never a silent fallback', () => {
  for (const key of [undefined, null, '', '   ']) {
    assert.throws(() => detectEnvironment('paystack', key), code('auth_failed'));
  }
});

test('a key for the wrong provider is refused', () => {
  assert.throws(() => detectEnvironment('paystack', 'FLWSECK-abc'), code('invalid_input'));
  assert.throws(() => detectEnvironment('monnify', 'sk_live_abc'), code('invalid_input'));
});

test('the error message never contains the key', () => {
  try {
    detectEnvironment('paystack', 'pk_live_secretvalue');
    assert.fail('expected an error');
  } catch (error) {
    assert.ok(!error.message.includes('secretvalue'));
  }
});

test('expectEnvironment guards against a test key in production', () => {
  assert.doesNotThrow(() => assertEnvironment('paystack', 'live', 'live'));
  assert.doesNotThrow(() => assertEnvironment('paystack', 'test', undefined));
  assert.throws(() => assertEnvironment('paystack', 'test', 'live'), code('invalid_input'));
});
