import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildUrl, HttpClient } from '../dist/esm/http.js';
import { safeEqual, hmacHex } from '../dist/esm/crypto.js';

const code = (expected) => (error) => error.code === expected;

function scriptedFetch(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return new Response(next.body ?? '', { status: next.status ?? 200 });
  };
  return { fetch, calls };
}

function client(fetch, extra = {}) {
  return new HttpClient({
    provider: 'paystack',
    baseUrl: 'https://api.example.test',
    authHeaders: () => ({ Authorization: 'Bearer sk_test_x' }),
    fetch,
    retryDelayMs: 1,
    ...extra,
  });
}

test('GET sends auth headers and query, and parses JSON', async () => {
  const { fetch, calls } = scriptedFetch([{ body: '{"status":true}' }]);
  const result = await client(fetch).get('/bank', { country: 'nigeria', page: 2, skip: undefined });
  assert.deepEqual(result, { status: true });
  assert.equal(calls[0].url, 'https://api.example.test/bank?country=nigeria&page=2');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk_test_x');
  assert.equal(calls[0].init.method, 'GET');
});

test('GET retries a retryable failure, then succeeds', async () => {
  const { fetch, calls } = scriptedFetch([{ status: 503 }, { status: 429 }, { body: '{"ok":1}' }]);
  assert.deepEqual(await client(fetch).get('/x'), { ok: 1 });
  assert.equal(calls.length, 3);
});

test('GET gives up after the retry budget', async () => {
  const { fetch, calls } = scriptedFetch([{ status: 502 }, { status: 502 }, { status: 502 }]);
  await assert.rejects(client(fetch).get('/x'), code('provider_unavailable'));
  assert.equal(calls.length, 3);
});

test('POST is never retried, even on a retryable error', async () => {
  const { fetch, calls } = scriptedFetch([{ status: 503 }, { body: '{}' }]);
  await assert.rejects(client(fetch).post('/charge', { a: 1 }), code('provider_unavailable'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.body, '{"a":1}');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
});

test('status codes map to VinPay error codes with the provider message', async () => {
  const cases = [
    [401, 'auth_failed'],
    [403, 'auth_failed'],
    [404, 'not_found'],
    [400, 'provider_error'],
  ];
  for (const [status, expected] of cases) {
    const { fetch } = scriptedFetch([{ status, body: '{"message":"Nope"}' }]);
    await assert.rejects(client(fetch, { readRetries: 0 }).get('/x'), (error) => {
      assert.equal(error.code, expected);
      assert.equal(error.status, status);
      assert.equal(error.provider, 'paystack');
      assert.match(error.message, /Nope/);
      return true;
    });
  }
});

test('Monnify-style responseMessage is used when present', async () => {
  const { fetch } = scriptedFetch([{ status: 400, body: '{"responseMessage":"Bad contract"}' }]);
  await assert.rejects(client(fetch).post('/x', {}), /Bad contract/);
});

test('network failures and timeouts become provider_unavailable', async () => {
  const { fetch } = scriptedFetch([new TypeError('fetch failed')]);
  await assert.rejects(client(fetch, { readRetries: 0 }).get('/x'), code('provider_unavailable'));

  // AbortSignal.timeout's timer is unref'd; a real socket keeps the process alive, so this
  // stand-in holds its own timer until the abort fires.
  const slow = (_url, init) =>
    new Promise((_resolve, reject) => {
      const keepAlive = setTimeout(() => {}, 5_000);
      init.signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(init.signal.reason);
      });
    });
  await assert.rejects(
    client(slow, { readRetries: 0, timeoutMs: 20 }).get('/x'),
    (error) => error.code === 'provider_unavailable' && /timed out/.test(error.message),
  );
});

test('non-JSON success bodies and empty bodies are provider errors', async () => {
  const html = scriptedFetch([{ body: '<html>' }]);
  await assert.rejects(client(html.fetch).get('/x'), code('provider_error'));
  const empty = scriptedFetch([{ body: '' }]);
  await assert.rejects(client(empty.fetch).get('/x'), code('provider_error'));
});

test('an HTML error page still maps by status', async () => {
  const { fetch } = scriptedFetch([{ status: 404, body: '<html>Not found</html>' }]);
  await assert.rejects(client(fetch).get('/x'), code('not_found'));
});

test('buildUrl joins paths with or without slashes', () => {
  assert.equal(buildUrl('https://a.test/v3', '/payments'), 'https://a.test/v3/payments');
  assert.equal(buildUrl('https://a.test/v3/', 'payments'), 'https://a.test/v3/payments');
});

test('safeEqual compares signatures', () => {
  const sig = hmacHex('sha512', 'secret', 'body');
  assert.equal(safeEqual(sig, hmacHex('sha512', 'secret', 'body')), true);
  assert.equal(safeEqual(sig, hmacHex('sha512', 'secret', 'body!')), false);
  assert.equal(safeEqual(sig, 'short'), false);
});
