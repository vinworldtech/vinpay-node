import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertMoney, fromMajor, fromMinor, money, toMajorString } from '../dist/esm/index.js';

const code = (expected) => (error) => error.code === expected;

test('money builds a value in kobo', () => {
  assert.deepEqual(money(1_250_000n), { minor: 1_250_000n, currency: 'NGN' });
});

test('assertMoney rejects floats, negatives and unknown currencies', () => {
  assert.throws(() => assertMoney({ minor: 12500.5, currency: 'NGN' }), code('invalid_input'));
  assert.throws(() => assertMoney({ minor: -1n, currency: 'NGN' }), code('invalid_input'));
  assert.throws(() => assertMoney({ minor: 1n, currency: 'USD' }), code('invalid_input'));
  assert.throws(() => assertMoney(null), code('invalid_input'));
  assert.doesNotThrow(() => assertMoney({ minor: 0n, currency: 'NGN' }));
});

test('toMajorString pads kobo', () => {
  assert.equal(toMajorString(money(1_250_050n)), '12500.50');
  assert.equal(toMajorString(money(5n)), '0.05');
  assert.equal(toMajorString(money(0n)), '0.00');
});

test('fromMajor reads strings and numbers without float arithmetic', () => {
  assert.equal(fromMajor('12500.5', 'NGN').minor, 1_250_050n);
  assert.equal(fromMajor(12500.5, 'NGN').minor, 1_250_050n);
  assert.equal(fromMajor('100', 'NGN').minor, 10_000n);
  assert.equal(fromMajor('0.07', 'NGN').minor, 7n);
  assert.equal(fromMajor('19.990', 'NGN').minor, 1_999n);
  assert.equal(fromMajor(' 42.10 ', 'NGN').minor, 4_210n);
});

test('fromMajor refuses amounts it cannot read exactly', () => {
  for (const bad of ['1.234', '-5', 'abc', '', '1e3', 0.1 + 0.2, -1, Number.NaN, Infinity]) {
    assert.throws(() => fromMajor(bad, 'NGN'), code('provider_error'), String(bad));
  }
});

test('fromMinor reads integers only', () => {
  assert.equal(fromMinor(1_250_000, 'NGN').minor, 1_250_000n);
  assert.equal(fromMinor('500', 'NGN').minor, 500n);
  assert.equal(fromMinor(7n, 'NGN').minor, 7n);
  assert.throws(() => fromMinor(12.5, 'NGN'), code('provider_error'));
  assert.throws(() => fromMinor('-3', 'NGN'), code('provider_error'));
  assert.throws(() => fromMinor(-3n, 'NGN'), code('provider_error'));
});
