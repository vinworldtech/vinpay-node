import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { money, VinPay } from '../dist/esm/index.js';

const API_KEY = 'MK_TEST_CONTRACTKEY'; // gitleaks:allow (made-up key, never sent anywhere)
const SECRET = 'MADEUPSECRETFORCONTRACTTESTS'; // gitleaks:allow (made-up secret)
const CONTRACT = '1234567890';
const fixture = (name) => readFileSync(new URL(`./fixtures/monnify/${name}`, import.meta.url), 'utf8');
const code = (expected) => (error) => error.code === expected;
const ok = (body) => ({ body: JSON.stringify({ requestSuccessful: true, responseMessage: 'success', responseCode: '0', responseBody: body }) });
const LOGIN = { 'POST /api/v1/auth/login': ok({ accessToken: 'token-1', expiresIn: 3600 }) };
const sign = (body) => createHmac('sha512', SECRET).update(body).digest('hex');

/** Routes requests by "METHOD path" to canned responses and records every call. */
function monnify(routes, options = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const { origin, pathname, searchParams } = new URL(url);
    calls.push({ method: init.method, origin, pathname, searchParams, init });
    const route = { ...LOGIN, ...routes }[`${init.method} ${pathname}`];
    if (route === undefined) return new Response('{"requestSuccessful":false,"responseMessage":"no route"}', { status: 404 });
    const next = typeof route === 'function' ? route(searchParams, calls) : route;
    return new Response(next.body, { status: next.status ?? 200 });
  };
  const pay = VinPay.create({
    provider: 'monnify',
    apiKey: API_KEY,
    secretKey: SECRET,
    contractCode: CONTRACT,
    fetch,
    ...options,
  });
  return { pay, calls };
}

const checkoutInput = {
  reference: 'ord_001',
  amount: money(1_250_050n),
  customer: { email: 'buyer@example.com', name: 'Ada Obi' },
  callbackUrl: 'https://app.example.com/pay/return',
  description: 'Order 001',
  metadata: { orderId: 'ord_001' },
};
const initOk = ok({
  transactionReference: 'MNFY|20251201|000090',
  paymentReference: 'ord_001',
  checkoutUrl: 'https://sandbox.sdk.monnify.com/checkout/MNFY|20251201|000090',
});

test('the key picks the environment and the API host', async () => {
  const test1 = monnify({ 'GET /api/v1/banks': ok([]) });
  assert.equal(test1.pay.environment, 'test');
  await test1.pay.banks.list();
  assert.equal(test1.calls[0].origin, 'https://sandbox.monnify.com');

  const live = monnify({ 'GET /api/v1/banks': ok([]) }, { apiKey: 'MK_PROD_CONTRACTKEY' }); // gitleaks:allow
  assert.equal(live.pay.environment, 'live');
  await live.pay.banks.list();
  assert.equal(live.calls[0].origin, 'https://api.monnify.com');
});

test('create fails at start-up on missing or unsafe settings', () => {
  const base = { provider: 'monnify', apiKey: API_KEY, secretKey: SECRET, contractCode: CONTRACT };
  assert.throws(() => VinPay.create({ ...base, apiKey: '' }), code('auth_failed'));
  assert.throws(() => VinPay.create({ ...base, apiKey: 'sk_test_x' }), code('invalid_input'));
  assert.throws(() => VinPay.create({ ...base, secretKey: ' ' }), code('auth_failed'));
  assert.throws(() => VinPay.create({ ...base, contractCode: '' }), code('invalid_input'));
  assert.throws(() => VinPay.create({ ...base, expectEnvironment: 'live' }), code('invalid_input'));
  assert.throws(
    () => VinPay.create({ ...base, apiKey: 'MK_PROD_X', allowUnsignedTestWebhooks: true }), // gitleaks:allow
    /only works with a test key/,
  );
});

test('checkout logs in with Basic auth, then sends naira as a number with the bearer token', async () => {
  const { pay, calls } = monnify({ 'POST /api/v1/merchant/transactions/init-transaction': initOk });
  const checkout = await pay.checkout.create(checkoutInput);
  assert.deepEqual(checkout, {
    paymentUrl: 'https://sandbox.sdk.monnify.com/checkout/MNFY|20251201|000090',
    reference: 'ord_001',
    providerReference: 'MNFY|20251201|000090',
  });

  const [login, init] = calls;
  const basic = Buffer.from(`${API_KEY}:${SECRET}`).toString('base64');
  assert.equal(login.init.headers.Authorization, `Basic ${basic}`);
  assert.equal(init.init.headers.Authorization, 'Bearer token-1');
  const body = JSON.parse(init.init.body);
  assert.equal(body.amount, 12500.5);
  assert.match(init.init.body, /"amount":12500\.5,/);
  assert.deepEqual(
    { ...body, amount: undefined },
    {
      amount: undefined,
      customerName: 'Ada Obi',
      customerEmail: 'buyer@example.com',
      paymentReference: 'ord_001',
      paymentDescription: 'Order 001',
      currencyCode: 'NGN',
      contractCode: CONTRACT,
      redirectUrl: 'https://app.example.com/pay/return',
      metaData: { orderId: 'ord_001' },
    },
  );
});

test('the access token is reused, and parallel calls share one login', async () => {
  const { pay, calls } = monnify({ 'GET /api/v1/banks': ok([{ code: '058', name: 'GTBank' }]) });
  await Promise.all([pay.banks.list(), pay.banks.list(), pay.banks.list()]);
  await pay.banks.list();
  assert.equal(calls.filter((call) => call.pathname === '/api/v1/auth/login').length, 1);
});

test('a rejected cached token triggers one new login and one retry', async () => {
  let logins = 0;
  const { pay, calls } = monnify({
    'POST /api/v1/auth/login': () => ok({ accessToken: `token-${++logins}`, expiresIn: 3600 }),
    'GET /api/v1/banks': (_query, seen) =>
      seen.at(-1).init.headers.Authorization === 'Bearer token-1'
        ? { status: 401, body: '{"requestSuccessful":false,"responseMessage":"Token expired"}' }
        : ok([{ code: '058', name: 'GTBank' }]),
  });
  await pay.banks.list().catch(() => {}); // first login gets token-1, which is then refused...
  const banks = await pay.banks.list(); // ...and the cached token-1 is refused, renewed, retried
  assert.deepEqual(banks, [{ code: '058', name: 'GTBank' }]);
  assert.equal(logins, 2);
  assert.ok(calls.length <= 6);
});

test('wrong keys fail with auth_failed and Monnify\'s message', async () => {
  const { pay } = monnify({
    'POST /api/v1/auth/login': { status: 401, body: '{"requestSuccessful":false,"responseMessage":"Invalid client credentials"}' },
  });
  await assert.rejects(pay.banks.list(), (error) => error.code === 'auth_failed' && /Invalid client credentials/.test(error.message));
});

test('checkout refuses a response for a different reference', async () => {
  const { pay } = monnify({
    'POST /api/v1/merchant/transactions/init-transaction': ok({
      transactionReference: 'MNFY|x',
      paymentReference: 'someone_else',
      checkoutUrl: 'https://sandbox.sdk.monnify.com/checkout/x',
    }),
  });
  await assert.rejects(pay.checkout.create(checkoutInput), code('provider_error'));
});

test('a reused reference becomes duplicate_reference', async () => {
  const { pay } = monnify({
    'POST /api/v1/merchant/transactions/init-transaction': {
      status: 422,
      body: '{"requestSuccessful":false,"responseMessage":"Duplicate payment reference"}',
    },
  });
  await assert.rejects(pay.checkout.create(checkoutInput), code('duplicate_reference'));
});

test('checkout is never retried, even on a timeout-like failure', async () => {
  let posts = 0;
  const { pay } = monnify({
    'POST /api/v1/merchant/transactions/init-transaction': () => {
      posts += 1;
      return { status: 503, body: '{"requestSuccessful":false,"responseMessage":"busy"}' };
    },
  });
  await assert.rejects(pay.checkout.create(checkoutInput), code('provider_unavailable'));
  assert.equal(posts, 1);
});

test('verify maps a paid transaction exactly', async () => {
  const { pay, calls } = monnify({ 'GET /api/v2/merchant/transactions/query': { body: fixture('query-paid.json') } });
  const tx = await pay.transactions.verify('ord_001', { amount: money(1_250_000n) });
  assert.equal(calls.at(-1).searchParams.get('paymentReference'), 'ord_001');
  assert.equal(tx.status, 'succeeded');
  assert.equal(tx.provider, 'monnify');
  assert.equal(tx.providerReference, 'MNFY|67|20251201111957|000283');
  assert.deepEqual(tx.amount, { minor: 1_250_000n, currency: 'NGN' });
  assert.deepEqual(tx.fees, { minor: 18_750n, currency: 'NGN' });
  assert.equal(tx.channel, 'card');
  // 2:20:20 PM in Lagos (UTC+1) is 13:20:20 UTC.
  assert.equal(tx.paidAt.toISOString(), '2025-12-01T13:20:20.000Z');
  assert.deepEqual(tx.customer, { email: 'buyer@example.com', name: 'Ada Obi' });
  assert.deepEqual(tx.metadata, { orderId: 'ord_001' });
  assert.equal(tx.failureReason, null);
  assert.equal(tx.raw.responseBody.cardDetails.cardToken, '[redacted]');
});

test('verify flags an amount that does not match', async () => {
  const { pay } = monnify({ 'GET /api/v2/merchant/transactions/query': { body: fixture('query-paid.json') } });
  const tx = await pay.transactions.verify('ord_001', { amount: money(2_000_000n) });
  assert.equal(tx.status, 'failed');
  assert.match(tx.failureReason, /amount_mismatch/);
});

test('verify maps every Monnify status safely', async () => {
  const cases = {
    PAID: 'succeeded',
    OVERPAID: 'succeeded',
    PARTIALLY_PAID: 'failed',
    FAILED: 'failed',
    REVERSED: 'reversed',
    CANCELLED: 'abandoned',
    EXPIRED: 'abandoned',
    PENDING: 'pending',
    SOMETHING_NEW: 'pending',
  };
  for (const [paymentStatus, expected] of Object.entries(cases)) {
    const { pay } = monnify({
      'GET /api/v2/merchant/transactions/query': ok({
        transactionReference: 'MNFY|1',
        paymentReference: 'ord_001',
        amountPaid: paymentStatus === 'PENDING' ? '0.00' : 12500,
        totalPayable: '12500.00',
        paymentStatus,
        currency: 'NGN',
        paidOn: null,
      }),
    });
    const tx = await pay.transactions.verify('ord_001');
    assert.equal(tx.status, expected, paymentStatus);
    if (expected !== 'succeeded') assert.equal(tx.paidAt, null, paymentStatus);
    assert.equal(tx.amount.minor, 1_250_000n, paymentStatus);
  }
});

test('verify turns an unknown reference into not_found', async () => {
  const { pay } = monnify({
    'GET /api/v2/merchant/transactions/query': {
      status: 404,
      body: '{"requestSuccessful":false,"responseMessage":"Could not find transaction with the specified payment reference"}',
    },
  });
  await assert.rejects(pay.transactions.verify('ord_missing'), code('not_found'));
});

test('a signed webhook is accepted and mapped', async () => {
  const { pay } = monnify({});
  const body = fixture('webhook-successful-transaction.json').trim();
  const event = await pay.webhooks.parse(body, { 'Monnify-Signature': sign(body) });
  assert.equal(event.type, 'payment.succeeded');
  assert.equal(event.id, 'SUCCESSFUL_TRANSACTION:MNFY|04|20251201112842|000170');
  assert.equal(event.reference, 'ord_001');
  assert.equal(event.provider, 'monnify');
  assert.equal(event.occurredAt.toISOString(), '2025-12-01T10:28:42.615Z');

  const bytes = new TextEncoder().encode(body);
  const fromBytes = await pay.webhooks.parse(bytes, new Headers({ 'monnify-signature': sign(body).toUpperCase() }));
  assert.equal(fromBytes.id, event.id);
});

test('a tampered or wrongly signed webhook is refused', async () => {
  const { pay } = monnify({});
  const body = fixture('webhook-successful-transaction.json').trim();
  const tampered = body.replace('"amountPaid":12500', '"amountPaid":1');
  await assert.rejects(pay.webhooks.parse(tampered, { 'monnify-signature': sign(body) }), code('invalid_signature'));
  await assert.rejects(pay.webhooks.parse(body, { 'monnify-signature': 'abc' }), code('invalid_signature'));
});

test('an unsigned sandbox webhook needs allowUnsignedTestWebhooks', async () => {
  const body = fixture('webhook-successful-transaction.json').trim();
  const strict = monnify({});
  await assert.rejects(
    strict.pay.webhooks.parse(body, {}),
    (error) => error.code === 'invalid_signature' && /allowUnsignedTestWebhooks/.test(error.message),
  );

  const relaxed = monnify({}, { allowUnsignedTestWebhooks: true });
  const event = await relaxed.pay.webhooks.parse(body, {});
  assert.equal(event.type, 'payment.succeeded');
  // A signature that is present is still checked.
  await assert.rejects(relaxed.pay.webhooks.parse(body, { 'monnify-signature': 'abc' }), code('invalid_signature'));
});

test('payout, refund and unknown webhooks map to VinPay events', async () => {
  const { pay } = monnify({});
  const parse = (payload) => {
    const body = JSON.stringify(payload);
    return pay.webhooks.parse(body, { 'monnify-signature': sign(body) });
  };
  const payout = await parse({
    eventType: 'SUCCESSFUL_DISBURSEMENT',
    eventData: {
      amount: 10,
      transactionReference: 'MFDS|20251201032332|002431',
      reference: 'payout_001',
      completedOn: '01/12/2025 3:23:38 AM',
      status: 'SUCCESS',
    },
  });
  assert.equal(payout.type, 'payout.succeeded');
  assert.equal(payout.reference, 'payout_001');
  assert.equal(payout.occurredAt.toISOString(), '2025-12-01T02:23:38.000Z');

  const failed = await parse({ eventType: 'FAILED_DISBURSEMENT', eventData: { reference: 'payout_002' } });
  assert.equal(failed.type, 'payout.failed');
  assert.equal(failed.id, 'FAILED_DISBURSEMENT:payout_002');

  const refund = await parse({ eventType: 'SUCCESSFUL_REFUND', eventData: { refundReference: 'ref_1', transactionReference: 'MNFY|9' } });
  assert.equal(refund.type, 'refund.processed');
  assert.equal(refund.reference, 'ref_1');

  const settlement = await parse({ eventType: 'SETTLEMENT', eventData: {} });
  assert.equal(settlement.type, 'unknown');
  assert.match(settlement.id, /^SETTLEMENT:[0-9a-f]{24}$/);

  await assert.rejects(parse({ eventData: {} }), code('provider_error'));
});

test('banks are listed and accounts resolved', async () => {
  const { pay, calls } = monnify({
    'GET /api/v1/banks': ok([
      { name: 'GTBank', code: '058', ussdTemplate: '*737*Amount*AccountNumber#' },
      { name: 'Broken', code: '' },
    ]),
    'GET /api/v2/disbursements/account/validate': ok({ accountNumber: '0123456789', accountName: 'ADA OBI', bankCode: '058' }),
  });
  assert.deepEqual(await pay.banks.list(), [{ code: '058', name: 'GTBank' }]);
  assert.deepEqual(await pay.banks.resolveAccount('0123456789', '058'), {
    accountNumber: '0123456789',
    accountName: 'ADA OBI',
    bankCode: '058',
  });
  const lookup = calls.at(-1).searchParams;
  assert.equal(lookup.get('accountNumber'), '0123456789');
  assert.equal(lookup.get('bankCode'), '058');
});

test('an account Monnify cannot validate becomes not_found', async () => {
  const { pay } = monnify({
    'GET /api/v2/disbursements/account/validate': {
      status: 400,
      body: '{"requestSuccessful":false,"responseMessage":"Invalid account number"}',
    },
  });
  await assert.rejects(pay.banks.resolveAccount('0123456789', '058'), code('not_found'));
});

test('verify accepts Monnify-generated MNFY| references; checkout still refuses "|"', async () => {
  const ref = 'MNFY|08|20261118142510|000035';
  const { pay, calls } = monnify({
    'GET /api/v2/merchant/transactions/query': ok({
      transactionReference: ref,
      paymentReference: ref,
      amountPaid: '5000.00',
      paymentStatus: 'PAID',
      currency: 'NGN',
      paidOn: '18/11/2026 2:25:10 PM',
    }),
  });
  const tx = await pay.transactions.verify(ref);
  assert.equal(tx.reference, ref);
  assert.equal(tx.status, 'succeeded');
  assert.equal(calls.at(-1).searchParams.get('paymentReference'), ref);
  await assert.rejects(pay.checkout.create({ ...checkoutInput, reference: ref }), code('invalid_input'));
});
