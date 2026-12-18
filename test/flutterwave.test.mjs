import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { money, VinPay } from '../dist/esm/index.js';

const KEY = 'FLWSECK_TEST-contractkey-X'; // gitleaks:allow (made-up key, never sent anywhere)
const HASH = 'made-up-secret-hash';
const fixture = (name) => readFileSync(new URL(`./fixtures/flutterwave/${name}`, import.meta.url), 'utf8');
const code = (expected) => (error) => error.code === expected;
const ok = (data, message = 'ok') => ({ body: JSON.stringify({ status: 'success', message, data }) });
const fail = (status, message) => ({ status, body: JSON.stringify({ status: 'error', message, data: null }) });

/** Routes requests by "METHOD path" to canned responses and records every call. */
function flutterwave(routes, options = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const { origin, pathname, searchParams } = new URL(url);
    calls.push({ method: init.method, origin, pathname, searchParams, init });
    const route = routes[`${init.method} ${pathname}`];
    if (route === undefined) return new Response('{"status":"error","message":"no route"}', { status: 404 });
    const next = typeof route === 'function' ? route(searchParams, calls) : route;
    return new Response(next.body, { status: next.status ?? 200 });
  };
  const pay = VinPay.create({ provider: 'flutterwave', secretKey: KEY, webhookSecretHash: HASH, fetch, ...options });
  return { pay, calls };
}

const checkoutInput = {
  reference: 'ord_001',
  amount: money(1_250_050n),
  customer: { email: 'buyer@example.com', name: 'Ada Obi', phone: '08012345678' },
  callbackUrl: 'https://app.example.com/pay/return',
  description: 'Order 001',
  metadata: { orderId: 'ord_001' },
};

test('the key decides test or live', () => {
  const fetch = async () => new Response('{}');
  assert.equal(VinPay.create({ provider: 'flutterwave', secretKey: 'FLWSECK_TEST-x', fetch }).environment, 'test');
  assert.equal(VinPay.create({ provider: 'flutterwave', secretKey: 'FLWSECK-x', fetch }).environment, 'live');
});

test('create fails at start-up on missing or wrong settings', () => {
  assert.throws(() => VinPay.create({ provider: 'flutterwave', secretKey: '' }), code('auth_failed'));
  assert.throws(() => VinPay.create({ provider: 'flutterwave', secretKey: 'FLWPUBK_TEST-x' }), code('invalid_input'));
  assert.throws(() => VinPay.create({ provider: 'flutterwave', secretKey: KEY, expectEnvironment: 'live' }), code('invalid_input'));
  assert.throws(() => VinPay.create({ provider: 'flutterwave', secretKey: KEY, webhookSecretHash: ' ' }), code('invalid_input'));
});

test('checkout sends naira as a number with the bearer key', async () => {
  const { pay, calls } = flutterwave({
    'POST /v3/payments': ok({ link: 'https://checkout.flutterwave.com/v3/hosted/pay/abc123' }, 'Hosted Link'),
  });
  const checkout = await pay.checkout.create(checkoutInput);
  assert.deepEqual(checkout, {
    paymentUrl: 'https://checkout.flutterwave.com/v3/hosted/pay/abc123',
    reference: 'ord_001',
    providerReference: null,
  });
  const [call] = calls;
  assert.equal(call.origin, 'https://api.flutterwave.com');
  assert.equal(call.init.headers.Authorization, `Bearer ${KEY}`);
  assert.match(call.init.body, /"amount":12500\.5,/);
  assert.deepEqual(JSON.parse(call.init.body), {
    tx_ref: 'ord_001',
    amount: 12500.5,
    currency: 'NGN',
    redirect_url: 'https://app.example.com/pay/return',
    customer: { email: 'buyer@example.com', name: 'Ada Obi', phonenumber: '08012345678' },
    customizations: { description: 'Order 001' },
    meta: { orderId: 'ord_001' },
  });
});

test('checkout is never retried, and errors keep Flutterwave\'s message', async () => {
  let posts = 0;
  const { pay } = flutterwave({
    'POST /v3/payments': () => {
      posts += 1;
      return fail(503, 'Service unavailable');
    },
  });
  await assert.rejects(pay.checkout.create(checkoutInput), code('provider_unavailable'));
  assert.equal(posts, 1);

  const auth = flutterwave({ 'POST /v3/payments': fail(401, 'Invalid authorization key') });
  await assert.rejects(auth.pay.checkout.create(checkoutInput), (error) => error.code === 'auth_failed' && /Invalid authorization key/.test(error.message));
});

test('a reused reference becomes duplicate_reference', async () => {
  const { pay } = flutterwave({ 'POST /v3/payments': fail(400, 'Duplicate tx_ref') });
  await assert.rejects(pay.checkout.create(checkoutInput), code('duplicate_reference'));
});

test('verify maps a successful transaction exactly', async () => {
  const { pay, calls } = flutterwave({ 'GET /v3/transactions/verify_by_reference': { body: fixture('verify-successful.json') } });
  const tx = await pay.transactions.verify('ord_001', { amount: money(1_250_000n) });
  assert.equal(calls[0].searchParams.get('tx_ref'), 'ord_001');
  assert.equal(tx.status, 'succeeded');
  assert.equal(tx.provider, 'flutterwave');
  assert.equal(tx.providerReference, '4975363');
  assert.deepEqual(tx.amount, { minor: 1_250_000n, currency: 'NGN' });
  assert.deepEqual(tx.fees, { minor: 17_500n, currency: 'NGN' });
  assert.equal(tx.channel, 'bank_transfer');
  assert.equal(tx.paidAt.toISOString(), '2025-12-01T09:34:27.000Z');
  assert.deepEqual(tx.customer, { email: 'buyer@example.com', name: 'Ada Obi' });
  assert.deepEqual(tx.metadata, { orderId: 'ord_001', originatorname: 'ADA OBI' });
  assert.equal(tx.failureReason, null);
});

test('verify flags an amount that does not match', async () => {
  const { pay } = flutterwave({ 'GET /v3/transactions/verify_by_reference': { body: fixture('verify-successful.json') } });
  const tx = await pay.transactions.verify('ord_001', { amount: money(9_999_900n) });
  assert.equal(tx.status, 'failed');
  assert.match(tx.failureReason, /amount_mismatch/);
});

test('verify maps Flutterwave statuses safely, and an odd fee is not fatal', async () => {
  const cases = { successful: 'succeeded', failed: 'failed', cancelled: 'abandoned', pending: 'pending', 'success-pending-validation': 'pending' };
  for (const [status, expected] of Object.entries(cases)) {
    const { pay } = flutterwave({
      'GET /v3/transactions/verify_by_reference': ok({
        id: 1,
        tx_ref: 'ord_001',
        amount: 12500,
        app_fee: 175.025,
        currency: 'NGN',
        status,
        processor_response: status === 'failed' ? 'Insufficient funds' : 'ok',
        created_at: '2025-12-01T09:34:27.000Z',
      }),
    });
    const tx = await pay.transactions.verify('ord_001');
    assert.equal(tx.status, expected, status);
    assert.equal(tx.fees, null, status);
    if (expected === 'failed') assert.equal(tx.failureReason, 'Insufficient funds');
    if (expected !== 'succeeded') assert.equal(tx.paidAt, null, status);
  }
});

test('verify turns an unknown reference into not_found', async () => {
  const { pay } = flutterwave({ 'GET /v3/transactions/verify_by_reference': fail(400, 'No transaction was found for this id') });
  await assert.rejects(pay.transactions.verify('ord_missing'), code('not_found'));
});

test('a webhook with the right verif-hash is accepted and mapped', async () => {
  const { pay } = flutterwave({});
  const body = fixture('webhook-charge-completed.json').trim();
  const event = await pay.webhooks.parse(body, { 'Verif-Hash': HASH });
  assert.equal(event.type, 'payment.succeeded');
  assert.equal(event.id, 'charge.completed:285959875');
  assert.equal(event.reference, 'ord_001');
  assert.equal(event.provider, 'flutterwave');
  assert.equal(event.occurredAt.toISOString(), '2025-12-01T19:17:04.000Z');

  const bytes = new TextEncoder().encode(body);
  const fromBytes = await pay.webhooks.parse(bytes, new Headers({ 'verif-hash': HASH }));
  assert.equal(fromBytes.id, event.id);
});

test('a webhook with a missing or wrong verif-hash is refused', async () => {
  const { pay } = flutterwave({});
  const body = fixture('webhook-charge-completed.json').trim();
  await assert.rejects(pay.webhooks.parse(body, {}), code('invalid_signature'));
  await assert.rejects(pay.webhooks.parse(body, { 'verif-hash': `${HASH}x` }), code('invalid_signature'));
});

test('webhooks need webhookSecretHash', async () => {
  const { pay } = flutterwave({}, { webhookSecretHash: undefined });
  await assert.rejects(
    pay.webhooks.parse('{}', { 'verif-hash': HASH }),
    (error) => error.code === 'invalid_input' && /webhookSecretHash/.test(error.message),
  );
});

test('charge, transfer and refund webhooks map by their status', async () => {
  const { pay } = flutterwave({});
  const parse = (payload) => pay.webhooks.parse(JSON.stringify(payload), { 'verif-hash': HASH });
  assert.equal((await parse({ event: 'charge.completed', data: { id: 1, tx_ref: 'a', status: 'failed' } })).type, 'payment.failed');
  assert.equal((await parse({ event: 'charge.completed', data: { id: 2, tx_ref: 'a', status: 'pending' } })).type, 'unknown');
  const payout = await parse({ event: 'transfer.completed', data: { id: 3, reference: 'payout_001', status: 'SUCCESSFUL' } });
  assert.equal(payout.type, 'payout.succeeded');
  assert.equal(payout.reference, 'payout_001');
  assert.equal((await parse({ event: 'transfer.completed', data: { id: 4, reference: 'p', status: 'FAILED' } })).type, 'payout.failed');
  assert.equal((await parse({ event: 'refund.completed', data: { id: 5, tx_ref: 'a', status: 'completed' } })).type, 'refund.processed');
  const other = await parse({ event: 'subscription.cancelled', data: {} });
  assert.equal(other.type, 'unknown');
  assert.match(other.id, /^subscription\.cancelled:[0-9a-f]{24}$/);
  await assert.rejects(parse({ data: {} }), code('provider_error'));
});

test('banks are listed and accounts resolved', async () => {
  const { pay, calls } = flutterwave({
    'GET /v3/banks/NG': ok([{ id: 1, code: '058', name: 'GTBank Plc' }, { id: 2, code: '', name: 'Broken' }]),
    'POST /v3/accounts/resolve': ok({ account_number: '0690000031', account_name: 'Forrest Green' }),
  });
  assert.deepEqual(await pay.banks.list(), [{ code: '058', name: 'GTBank Plc' }]);
  assert.deepEqual(await pay.banks.resolveAccount('0690000031', '044'), {
    accountNumber: '0690000031',
    accountName: 'Forrest Green',
    bankCode: '044',
  });
  assert.deepEqual(JSON.parse(calls.at(-1).init.body), { account_number: '0690000031', account_bank: '044' });
});

test('an account Flutterwave cannot validate becomes not_found', async () => {
  const { pay } = flutterwave({ 'POST /v3/accounts/resolve': fail(400, 'Sorry, recipient account could not be validated. Please try again') });
  await assert.rejects(pay.banks.resolveAccount('0690000031', '044'), code('not_found'));
});
