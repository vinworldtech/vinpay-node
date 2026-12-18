import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { money, VinPay, VinPayError } from '../dist/esm/index.js';
import { FakeProvider } from '../dist/esm/testing/index.js';

const code = (expected) => (error) => error instanceof VinPayError && error.code === expected;

function setup(options) {
  const fake = new FakeProvider(options);
  return { fake, pay: VinPay.fromProvider(fake) };
}

const input = (overrides = {}) => ({
  reference: 'ord_001',
  amount: money(1_250_000n),
  customer: { email: 'buyer@example.com', name: 'Ada Obi' },
  callbackUrl: 'https://app.example.com/pay/return',
  metadata: { orderId: 'ord_001' },
  ...overrides,
});

test('a full payment: checkout, complete, verify, webhook', async () => {
  const { fake, pay } = setup();
  assert.equal(pay.providerName, 'fake');
  assert.equal(pay.environment, 'test');

  const checkout = await pay.checkout.create(input());
  assert.match(checkout.paymentUrl, /^https:\/\//);
  assert.equal(checkout.reference, 'ord_001');

  assert.equal((await pay.transactions.verify('ord_001')).status, 'pending');
  fake.complete('ord_001');

  const tx = await pay.transactions.verify('ord_001', { amount: money(1_250_000n) });
  assert.equal(tx.status, 'succeeded');
  assert.equal(tx.amount.minor, 1_250_000n);

  const { body, headers } = fake.webhookFor('ord_001');
  const event = await pay.webhooks.parse(body, headers);
  assert.equal(event.type, 'payment.succeeded');
  assert.equal(event.reference, 'ord_001');
  assert.equal(event.provider, 'fake');

  const fromBuffer = await pay.webhooks.parse(Buffer.from(body), new Headers(headers));
  assert.equal(fromBuffer.id, event.id);
});

test('a short payment is reported as failed with the reason', async () => {
  const { fake, pay } = setup();
  await pay.checkout.create(input());
  fake.complete('ord_001', 'succeeded', money(100n));
  const tx = await pay.transactions.verify('ord_001', { amount: money(1_250_000n) });
  assert.equal(tx.status, 'failed');
  assert.match(tx.failureReason, /amount_mismatch: expected 12500.00 NGN, received 1.00 NGN/);
});

test('verify without an expectation returns the provider status as is', async () => {
  const { fake, pay } = setup();
  await pay.checkout.create(input());
  fake.complete('ord_001', 'abandoned');
  assert.equal((await pay.transactions.verify('ord_001')).status, 'abandoned');
});

test('a tampered or unsigned webhook is refused', async () => {
  const { fake, pay } = setup();
  await pay.checkout.create(input());
  fake.complete('ord_001');
  const { body, headers } = fake.webhookFor('ord_001');
  await assert.rejects(pay.webhooks.parse(body.replace('ord_001', 'ord_999'), headers), code('invalid_signature'));
  await assert.rejects(pay.webhooks.parse(body, {}), code('invalid_signature'));
});

test('parsed JSON instead of the raw body is a clear input error', async () => {
  const { pay } = setup();
  await assert.rejects(pay.webhooks.parse({ id: 'x' }, {}), (error) =>
    error.code === 'invalid_input' && /raw request body/.test(error.message),
  );
});

test('checkout input is validated before the provider is called', async () => {
  const { pay } = setup();
  const bad = [
    input({ reference: 'has space' }),
    input({ reference: '' }),
    input({ amount: { minor: 12500.5, currency: 'NGN' } }),
    input({ amount: money(0n) }),
    input({ customer: { email: 'not-an-email' } }),
    input({ callbackUrl: 'http://app.example.com/return' }),
    input({ callbackUrl: 'not a url' }),
    input({ metadata: { nested: { a: 1 } } }),
    input({ description: 'x'.repeat(501) }),
  ];
  for (const candidate of bad) {
    await assert.rejects(pay.checkout.create(candidate), code('invalid_input'), JSON.stringify(candidate, (_k, v) => (typeof v === 'bigint' ? `${v}n` : v)));
  }
  await assert.doesNotReject(pay.checkout.create(input({ callbackUrl: 'http://localhost:3000/return' })));
});

test('a reused reference is a duplicate', async () => {
  const { pay } = setup();
  await pay.checkout.create(input());
  await assert.rejects(pay.checkout.create(input()), code('duplicate_reference'));
});

test('an unknown reference is not_found', async () => {
  const { pay } = setup();
  await assert.rejects(pay.transactions.verify('ord_missing'), code('not_found'));
});

test('banks list and account resolve', async () => {
  const { pay } = setup({ accounts: { '058:0123456789': 'ADA OBI' } });
  assert.ok((await pay.banks.list()).length > 0);
  assert.deepEqual(await pay.banks.resolveAccount('0123456789', '058'), {
    accountNumber: '0123456789',
    accountName: 'ADA OBI',
    bankCode: '058',
  });
  await assert.rejects(pay.banks.resolveAccount('0123456789', '044'), code('not_found'));
  await assert.rejects(pay.banks.resolveAccount('123', '058'), code('invalid_input'));
  await assert.rejects(pay.banks.resolveAccount('0123456789', 'GTB'), code('invalid_input'));
});

test('the escape hatch returns the adapter', () => {
  const { fake, pay } = setup();
  assert.equal(pay.provider(), fake);
});

test('the CommonJS build loads', () => {
  const require = createRequire(import.meta.url);
  const cjs = require('../dist/cjs/index.js');
  const testing = require('../dist/cjs/testing/index.js');
  assert.equal(typeof cjs.VinPay.fromProvider, 'function');
  assert.equal(typeof testing.FakeProvider, 'function');
});
