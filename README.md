# VinPay for Node.js

One API for **Paystack**, **Flutterwave** and **Monnify**. Write your payment code once and
switch providers by changing a key.

> **Status: 0.1 (foundation).** The core is done: money handling, errors, events, the HTTP
> layer, input validation and an in-memory `FakeProvider` for tests. The Paystack adapter
> comes in 0.2, and Monnify and Flutterwave in 0.3. 1.0 is the first release for production.

## Install

```bash
npm install @vinworld/vinpay
```

You can also install it straight from a Git tag, which keeps working even if npm is down:

```bash
npm install github:vinworldtech/vinpay-node#v0.1.0
```

Requires Node.js 20 or later. There are no runtime dependencies.

## Test or live is decided by your key

You never set a "mode". VinPay reads the environment from the key you pass:

| Provider    | Test key starts with | Live key starts with |
| ----------- | -------------------- | -------------------- |
| Paystack    | `sk_test_`           | `sk_live_`           |
| Flutterwave | `FLWSECK_TEST-`      | `FLWSECK-`           |
| Monnify     | `MK_TEST_` (API key) | `MK_PROD_` (API key) |

A test key talks to the provider's sandbox and a live key to production. `pay.environment` tells
you which one is in use. From 0.2, `VinPay.create({ provider, secretKey })` builds a client from
just a provider name and key. You can also add `expectEnvironment: 'live'` in production, so a test
key deployed by mistake stops the app at start-up instead of quietly taking sandbox payments.

A missing or empty key is always an error (`auth_failed`). VinPay never falls back to a fake
checkout page.

## Money is always kobo

Amounts are `{ minor: bigint, currency: 'NGN' }`. NGN 12,500.00 is `money(1_250_000n)`. Floats
are refused. VinPay converts to each provider's format internally.

```ts
import { money, toMajorString } from '@vinworld/vinpay';

const price = money(1_250_000n);
toMajorString(price); // "12500.00"
```

## Taking a payment

```ts
const checkout = await pay.checkout.create({
  reference: order.id, // your own unique id, reused on retry
  amount: money(order.totalKobo),
  customer: { email: user.email, name: user.name },
  callbackUrl: 'https://yourapp.com/pay/return',
  metadata: { orderId: order.id },
});
// Redirect the customer to checkout.paymentUrl.

// After the redirect or a webhook, always verify server-side:
const tx = await pay.transactions.verify(order.id, { amount: money(order.totalKobo) });
if (tx.status === 'succeeded') {
  // Fulfil the order. A payment for a different amount comes back as 'failed'
  // with failureReason "amount_mismatch: ...".
}
```

## Webhooks

```ts
// Express: keep the raw body. Signatures are computed over the exact bytes.
app.post('/webhooks/pay', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    event = await pay.webhooks.parse(req.body, req.headers);
  } catch {
    return res.sendStatus(401);
  }
  // 1. Store the event under a unique (provider, event.id) key. A duplicate means it is already handled.
  // 2. Reply 200 now and process in a worker.
  // 3. In the worker, call pay.transactions.verify(event.reference, ...) and act only on that result.
  res.sendStatus(200);
});
```

Events are normalized to `payment.succeeded`, `payment.failed`, `payout.succeeded`,
`payout.failed`, `refund.processed` or `unknown`. Each event keeps the original body in `raw`.

## Errors

Every failure is a `VinPayError` with a stable `code`:

| Code                   | Meaning                                  | `retryable` |
| ---------------------- | ---------------------------------------- | ----------- |
| `invalid_input`        | Validation failed before any network call | no          |
| `auth_failed`          | Missing, wrong or revoked key            | no          |
| `not_found`            | Reference unknown to the provider        | no          |
| `duplicate_reference`  | Reference already used                   | no          |
| `invalid_signature`    | Webhook signature does not match         | no          |
| `provider_unavailable` | Timeout, 5xx or network error            | yes         |
| `rate_limited`         | The provider throttled the request       | yes         |
| `provider_error`       | Any other refusal from the provider      | no          |

Reads are retried automatically on retryable errors. Writes such as `checkout.create` are never
retried automatically: retry them yourself with the **same reference**.

## Testing your app

`FakeProvider` runs fully in memory and never makes a network call:

```ts
import { money, VinPay } from '@vinworld/vinpay';
import { FakeProvider } from '@vinworld/vinpay/testing';

const fake = new FakeProvider({ accounts: { '058:0123456789': 'ADA OBI' } });
const pay = VinPay.fromProvider(fake);

await pay.checkout.create({ reference: 'ord_1', amount: money(500_000n), /* ... */ });
fake.complete('ord_1'); // or 'failed' / 'abandoned', or a short amount
const { body, headers } = fake.webhookFor('ord_1'); // a correctly signed webhook
```

## Development

```bash
npm install
npm test        # builds ESM + CJS, then runs node --test
npm run typecheck
```

## License

MIT © VinTechWorld
