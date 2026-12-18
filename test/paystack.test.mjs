import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { money, VinPay } from '../dist/esm/index.js';

const KEY = 'sk_test_contractkey'; // gitleaks:allow (made-up key, never sent anywhere)
const fixture = (name) => readFileSync(new URL(`./fixtures/paystack/${name}`, import.meta.url), 'utf8');
const code = (expected) => (error) => error.code === expected;

/** Routes requests by "METHOD path" to canned responses and records every call. */
function paystack(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    calls.push({ method: init.method, pathname, searchParams, init });
    const route = routes[`${init.method} ${pathname}`];
    if (route === undefined) return new Response('{"status":false,"message":"no route"}', { status: 404 });
    const next = typeof route === 'function' ? route(searchParams, calls.length) : route;
    return new Response(next.body, { status: next.status ?? 200 });
  };
  const pay = VinPay.create({ provider: 'paystack', apiKey: KEY, fetch });
  return { pay, calls };
}

const checkoutInput = {
  reference: 'ord_001',
  amount: money(1_250_000n),
  customer: { email: 'buyer@example.com', name: 'Ada Obi' },
  callbackUrl: 'https://app.example.com/pay/return',
  description: 'Order 001',
  metadata: { orderId: 'ord_001' },
};

test('create reads the environment from the key', () => {
  const fetch = async () => new Response('{}');
  assert.equal(VinPay.create({ provider: 'paystack', apiKey: 'sk_test_x', fetch }).environment, 'test');
  assert.equal(VinPay.create({ provider: 'paystack', apiKey: 'sk_live_x', fetch }).environment, 'live');
});

test('create fails at start-up on a missing, wrong or unexpected key', () => {
  assert.throws(() => VinPay.create({ provider: 'paystack', apiKey: '' }), code('auth_failed'));
  assert.throws(() => VinPay.create({ provider: 'paystack', apiKey: 'pk_test_public' }), code('invalid_input'));
  assert.throws(
    () => VinPay.create({ provider: 'paystack', apiKey: 'sk_test_x', expectEnvironment: 'live' }),
    code('invalid_input'),
  );
  assert.throws(() => VinPay.create({ provider: 'stripe', apiKey: 'x' }), /supports: paystack/);
});

test('checkout sends kobo as a string with the bearer key', async () => {
  const { pay, calls } = paystack({
    'POST /transaction/initialize': {
      body: '{"status":true,"message":"Authorization URL created","data":{"authorization_url":"https://checkout.paystack.com/abc123","access_code":"abc123","reference":"ord_001"}}',
    },
  });
  const checkout = await pay.checkout.create(checkoutInput);
  assert.deepEqual(checkout, {
    paymentUrl: 'https://checkout.paystack.com/abc123',
    reference: 'ord_001',
    providerReference: 'abc123',
  });

  const sent = JSON.parse(calls[0].init.body);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(sent.amount, '1250000');
  assert.equal(sent.currency, 'NGN');
  assert.equal(sent.email, 'buyer@example.com');
  assert.equal(sent.callback_url, 'https://app.example.com/pay/return');
  assert.deepEqual(sent.metadata, { orderId: 'ord_001', customer_name: 'Ada Obi', description: 'Order 001' });
});

test('a reused reference becomes duplicate_reference', async () => {
  const { pay } = paystack({
    'POST /transaction/initialize': { status: 400, body: '{"status":false,"message":"Duplicate Transaction Reference"}' },
  });
  await assert.rejects(pay.checkout.create(checkoutInput), code('duplicate_reference'));
});

test('verify maps a successful Paystack transaction', async () => {
  const { pay, calls } = paystack({ 'GET /transaction/verify/ord_001': { body: fixture('verify-success.json') } });
  const tx = await pay.transactions.verify('ord_001', { amount: money(1_250_000n) });

  assert.equal(calls[0].pathname, '/transaction/verify/ord_001');
  assert.equal(tx.status, 'succeeded');
  assert.equal(tx.provider, 'paystack');
  assert.equal(tx.providerReference, '4099260516');
  assert.equal(tx.amount.minor, 1_250_000n);
  assert.equal(tx.fees.minor, 28_750n);
  assert.equal(tx.channel, 'card');
  assert.equal(tx.paidAt.toISOString(), '2026-12-18T09:15:42.000Z');
  assert.deepEqual(tx.customer, { email: 'buyer@example.com', name: 'Ada Obi' });
  assert.deepEqual(tx.metadata, { orderId: 'ord_001', customer_name: 'Ada Obi' });
  assert.equal(tx.failureReason, null);
});

test('raw keeps the response but never the reusable authorization code', async () => {
  const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: fixture('verify-success.json') } });
  const tx = await pay.transactions.verify('ord_001');
  assert.equal(tx.raw.data.authorization.last4, '4081');
  assert.equal(tx.raw.data.authorization.authorization_code, '[redacted]');
  assert.ok(!JSON.stringify(tx.raw).includes('AUTH_secretreusablecode'));
});

test('a short payment is failed with amount_mismatch', async () => {
  const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: fixture('verify-success.json') } });
  const tx = await pay.transactions.verify('ord_001', { amount: money(2_000_000n) });
  assert.equal(tx.status, 'failed');
  assert.match(tx.failureReason, /amount_mismatch/);
});

test('Paystack statuses map to VinPay statuses; unknown ones stay pending', async () => {
  const cases = { success: 'succeeded', failed: 'failed', abandoned: 'abandoned', reversed: 'reversed', ongoing: 'pending', queued: 'pending', something_new: 'pending' };
  for (const [paystackStatus, expected] of Object.entries(cases)) {
    const body = JSON.parse(fixture('verify-success.json'));
    body.data.status = paystackStatus;
    body.data.gateway_response = 'Declined';
    const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: JSON.stringify(body) } });
    const tx = await pay.transactions.verify('ord_001');
    assert.equal(tx.status, expected, paystackStatus);
    assert.equal(tx.paidAt === null, expected !== 'succeeded', paystackStatus);
    if (expected === 'failed') assert.equal(tx.failureReason, 'Declined');
  }
});

test('metadata sent back as a JSON string or "" is handled', async () => {
  for (const [metadata, expected] of [['{"orderId":"ord_001","nested":{"a":1}}', { orderId: 'ord_001' }], ['', {}], [null, {}]]) {
    const body = JSON.parse(fixture('verify-success.json'));
    body.data.metadata = metadata;
    const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: JSON.stringify(body) } });
    assert.deepEqual((await pay.transactions.verify('ord_001')).metadata, expected);
  }
});

test('an unknown reference is not_found', async () => {
  const { pay } = paystack({
    'GET /transaction/verify/ord_404': { status: 400, body: '{"status":false,"message":"Transaction reference not found"}' },
  });
  await assert.rejects(pay.transactions.verify('ord_404'), code('not_found'));
});

test('a different reference in the response is refused', async () => {
  const body = JSON.parse(fixture('verify-success.json'));
  body.data.reference = 'ord_other';
  const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: JSON.stringify(body) } });
  await assert.rejects(pay.transactions.verify('ord_001'), code('provider_error'));
});

test('an unsupported currency is refused, never treated as NGN', async () => {
  const body = JSON.parse(fixture('verify-success.json'));
  body.data.currency = 'USD';
  const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: JSON.stringify(body) } });
  await assert.rejects(pay.transactions.verify('ord_001'), code('provider_error'));
});

test('webhooks verify the HMAC-SHA512 signature over the raw body', async () => {
  const { pay } = paystack({});
  const body = fixture('webhook-charge-success.json');
  const signature = createHmac('sha512', KEY).update(body).digest('hex');

  const event = await pay.webhooks.parse(body, { 'x-paystack-signature': signature });
  assert.equal(event.type, 'payment.succeeded');
  assert.equal(event.id, 'charge.success:4099260516');
  assert.equal(event.reference, 'ord_001');
  assert.equal(event.occurredAt.toISOString(), '2026-12-18T09:15:42.000Z');
  assert.ok(!JSON.stringify(event.raw).includes('AUTH_secretreusablecode'));

  const viaBuffer = await pay.webhooks.parse(Buffer.from(body), new Headers({ 'X-Paystack-Signature': signature }));
  assert.equal(viaBuffer.id, event.id);
});

test('webhooks with a wrong, missing or other-key signature are refused', async () => {
  const { pay } = paystack({});
  const body = fixture('webhook-charge-success.json');
  const otherKey = createHmac('sha512', 'sk_test_other').update(body).digest('hex');
  const good = createHmac('sha512', KEY).update(body).digest('hex');
  await assert.rejects(pay.webhooks.parse(body, { 'x-paystack-signature': otherKey }), code('invalid_signature'));
  await assert.rejects(pay.webhooks.parse(body, {}), code('invalid_signature'));
  await assert.rejects(pay.webhooks.parse(body.replace('1250000', '1'), { 'x-paystack-signature': good }), code('invalid_signature'));
});

test('webhook event names map to VinPay events', async () => {
  const { pay } = paystack({});
  const cases = { 'transfer.success': 'payout.succeeded', 'transfer.failed': 'payout.failed', 'transfer.reversed': 'payout.failed', 'refund.processed': 'refund.processed', 'subscription.create': 'unknown' };
  for (const [name, expected] of Object.entries(cases)) {
    const body = JSON.stringify({ event: name, data: { id: 7, reference: 'trf_1', updated_at: '2026-12-18T10:00:00.000Z' } });
    const signature = createHmac('sha512', KEY).update(body).digest('hex');
    const event = await pay.webhooks.parse(body, { 'x-paystack-signature': signature });
    assert.equal(event.type, expected, name);
    assert.equal(event.id, `${name}:7`);
  }
});

test('banks are read across cursor pages, without inactive banks', async () => {
  const { pay, calls } = paystack({
    'GET /bank': (params) =>
      params.get('next') === null
        ? { body: '{"status":true,"data":[{"name":"Access Bank","code":"044","active":true},{"name":"Old Bank","code":"999","active":false}],"meta":{"next":"cursor2"}}' }
        : { body: '{"status":true,"data":[{"name":"Zenith Bank","code":"057","active":true,"is_deleted":false}],"meta":{"next":null}}' },
  });
  assert.deepEqual(await pay.banks.list(), [
    { code: '044', name: 'Access Bank' },
    { code: '057', name: 'Zenith Bank' },
  ]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].searchParams.get('country'), 'nigeria');
  assert.equal(calls[1].searchParams.get('next'), 'cursor2');
});

test('account resolve, and an unknown account is not_found', async () => {
  const ok = paystack({
    'GET /bank/resolve': { body: '{"status":true,"message":"Account number resolved","data":{"account_number":"0123456789","account_name":"ADA OBI","bank_id":9}}' },
  });
  assert.deepEqual(await ok.pay.banks.resolveAccount('0123456789', '058'), {
    accountNumber: '0123456789',
    accountName: 'ADA OBI',
    bankCode: '058',
  });
  assert.equal(ok.calls[0].searchParams.get('bank_code'), '058');

  const missing = paystack({
    'GET /bank/resolve': { status: 422, body: '{"status":false,"message":"Could not resolve account name. Check parameters or try again."}' },
  });
  await assert.rejects(missing.pay.banks.resolveAccount('0123456789', '058'), code('not_found'));
});

test('a status:false envelope with HTTP 200 is a provider error', async () => {
  const { pay } = paystack({ 'GET /transaction/verify/ord_001': { body: '{"status":false,"message":"Something odd"}' } });
  await assert.rejects(pay.transactions.verify('ord_001'), (error) => error.code === 'provider_error' && /Something odd/.test(error.message));
});

// Restricted keys and the Paystack-Signature scheme (signing secret, whsec_).
const RK = 'rk_test_restrictedkey'; // gitleaks:allow (made-up key)
const WHSEC = 'whsec_signingsecretone'; // gitleaks:allow (made-up secret)
const WHSEC_NEXT = 'whsec_signingsecrettwo'; // gitleaks:allow (made-up secret)
const NOW = 1_760_270_400;

function signedPay(webhookSecret, apiKey = RK) {
  return VinPay.create({ provider: 'paystack', apiKey, webhookSecret, now: () => NOW, fetch: async () => new Response('{}') });
}

function signHeader(body, entries, t = NOW) {
  const parts = entries.map(([kid, secret]) => `v1=${kid}:${createHmac('sha512', secret).update(`${t}.`).update(body).digest('hex')}`);
  return [`t=${t}`, ...parts].join(',');
}

test('restricted keys set the environment like secret keys', () => {
  assert.equal(signedPay(undefined, 'rk_test_x').environment, 'test');
  assert.equal(signedPay(undefined, 'rk_live_x').environment, 'live');
});

test('a restricted key without a signing secret explains what to configure', async () => {
  const pay = signedPay(undefined);
  await assert.rejects(pay.webhooks.parse(fixture('webhook-charge-success.json'), {}), (error) =>
    error.code === 'invalid_input' && /webhookSecret \(whsec_/.test(error.message),
  );
});

test('webhookSecret must be a whsec_ secret', () => {
  assert.throws(() => signedPay('not-a-secret'), code('invalid_input'));
  assert.throws(() => signedPay([]), code('invalid_input'));
  assert.throws(() => signedPay([WHSEC, 'sk_test_x']), code('invalid_input'));
});

test('Paystack-Signature: a valid header is accepted', async () => {
  const pay = signedPay(WHSEC);
  const body = fixture('webhook-charge-success.json');
  const event = await pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['whk_1', WHSEC]]) });
  assert.equal(event.type, 'payment.succeeded');
  assert.equal(event.id, 'charge.success:4099260516');

  const viaBuffer = await pay.webhooks.parse(Buffer.from(body), new Headers({ 'Paystack-Signature': signHeader(body, [['whk_1', WHSEC]]) }));
  assert.equal(viaBuffer.id, event.id);
});

test('Paystack-Signature: any v1 entry may match during a rotation', async () => {
  const body = fixture('webhook-charge-success.json');
  const header = signHeader(body, [['whk_old', WHSEC], ['whk_new', WHSEC_NEXT]]);
  await assert.doesNotReject(signedPay(WHSEC_NEXT).webhooks.parse(body, { 'paystack-signature': header }));
  await assert.doesNotReject(signedPay([WHSEC, WHSEC_NEXT]).webhooks.parse(body, { 'paystack-signature': header }));
});

test('Paystack-Signature: replay window is 300 seconds either side', async () => {
  const pay = signedPay(WHSEC);
  const body = fixture('webhook-charge-success.json');
  await assert.doesNotReject(pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]], NOW - 300) }));
  await assert.doesNotReject(pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]], NOW + 300) }));
  await assert.rejects(pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]], NOW - 301) }), code('invalid_signature'));
  await assert.rejects(pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]], NOW + 301) }), code('invalid_signature'));
});

test('Paystack-Signature: wrong secret, tampering, bad headers and the old header are refused', async () => {
  const pay = signedPay(WHSEC);
  const body = fixture('webhook-charge-success.json');
  const good = signHeader(body, [['k', WHSEC]]);
  const legacy = createHmac('sha512', 'sk_test_x').update(body).digest('hex');
  const refused = [
    [body, { 'paystack-signature': signHeader(body, [['k', WHSEC_NEXT]]) }],
    [body.replace('1250000', '1'), { 'paystack-signature': good }],
    [body, { 'paystack-signature': good.replace(`t=${NOW}`, `t=${NOW + 1}`) }],
    [body, { 'paystack-signature': `${good},t=${NOW}` }],
    [body, { 'paystack-signature': `t=${NOW}` }],
    [body, { 'paystack-signature': good.toUpperCase() }],
    [body, {}],
    [body, { 'x-paystack-signature': legacy }],
  ];
  for (const [candidate, headers] of refused) {
    await assert.rejects(pay.webhooks.parse(candidate, headers), code('invalid_signature'), JSON.stringify(headers));
  }
});

test('a ping or any event without a data id still gets a stable id', async () => {
  const pay = signedPay(WHSEC);
  const body = '{"event":"ping","data":{}}';
  const first = await pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]]) });
  const again = await pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]]) });
  assert.equal(first.type, 'unknown');
  assert.match(first.id, /^ping:[0-9a-f]{24}$/);
  assert.equal(first.id, again.id);
});

test('charge.failed maps to payment.failed', async () => {
  const pay = signedPay(WHSEC);
  const body = '{"event":"charge.failed","data":{"id":9,"reference":"ord_009"}}';
  const event = await pay.webhooks.parse(body, { 'paystack-signature': signHeader(body, [['k', WHSEC]]) });
  assert.equal(event.type, 'payment.failed');
  assert.equal(event.reference, 'ord_009');
});
