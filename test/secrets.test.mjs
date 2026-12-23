import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { VinPay } from '../dist/esm/index.js';

// Made-up values, never sent anywhere.
const configs = {
  paystack: { apiKey: 'sk_test_HIDDENkey', webhookSecret: 'whsec_HIDDENhook' }, // gitleaks:allow
  flutterwave: { secretKey: 'FLWSECK_TEST-HIDDENkey', webhookSecretHash: 'HIDDENhash' }, // gitleaks:allow
  monnify: { apiKey: 'MK_TEST_x', secretKey: 'HIDDENkey', contractCode: '1' }, // gitleaks:allow
};
const monnifyReply = async () =>
  new Response(
    JSON.stringify({ requestSuccessful: true, responseBody: { accessToken: 'HIDDENtoken', expiresIn: 3600 } }),
  );

for (const [provider, config] of Object.entries(configs)) {
  test(`${provider}: logging or serialising a client never shows its secrets`, async () => {
    const pay = VinPay.create({ provider, ...config, fetch: monnifyReply });
    // Monnify logs in here, so its access token is cached and must stay hidden too.
    await pay.banks.list().catch(() => undefined);
    for (const value of [pay, pay.provider()]) {
      assert.doesNotMatch(inspect(value, { depth: null, showHidden: true }), /HIDDEN/);
      assert.doesNotMatch(JSON.stringify(value), /HIDDEN/);
    }
  });

  test(`${provider}: a key is only sent over https, or http to localhost`, () => {
    const create = (baseUrl) => () => VinPay.create({ provider, ...config, baseUrl });
    assert.throws(create('http://proxy.example.com'), (error) => error.code === 'invalid_input');
    assert.throws(create('not a url'), (error) => error.code === 'invalid_input');
    assert.doesNotThrow(create('https://proxy.example.com'));
    assert.doesNotThrow(create('http://localhost:8080'));
  });
}

test('a redirect is refused, not followed', async () => {
  const modes = [];
  const fetch = async (_url, init) => {
    modes.push(init.redirect);
    return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.com' } });
  };
  const pay = VinPay.create({ provider: 'flutterwave', ...configs.flutterwave, fetch });
  await assert.rejects(pay.banks.list(), (error) => error.code === 'provider_error' && error.status === 302);
  assert.deepEqual(modes, ['manual']);
});

test('flutterwave: raw never carries the reusable card token', async () => {
  const card = { last_4digits: '1111', token: 'flw-t1nf-HIDDENcard' };
  const data = { id: 1, tx_ref: 'ord_1', amount: 100, currency: 'NGN', status: 'successful', card };
  const pay = VinPay.create({
    provider: 'flutterwave',
    ...configs.flutterwave,
    fetch: async () => new Response(JSON.stringify({ status: 'success', data })),
  });
  const transaction = await pay.transactions.verify('ord_1');
  assert.equal(transaction.raw.data.card.token, '[redacted]');
  assert.equal(transaction.raw.data.card.last_4digits, '1111');

  const event = await pay.webhooks.parse(JSON.stringify({ event: 'charge.completed', data }), {
    'verif-hash': configs.flutterwave.webhookSecretHash,
  });
  assert.equal(event.raw.data.card.token, '[redacted]');
});
