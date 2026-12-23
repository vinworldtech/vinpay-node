# VinPay for Node.js

One API for **Paystack**, **Flutterwave** and **Monnify**. Write your payment code once and
switch providers by changing a key.

> **Status: 0.3.** Paystack, Monnify and Flutterwave are supported: checkout, verify, webhooks,
> the bank list and account resolve. 1.0 is the first release recommended for production.

## Quick start

```ts
import { money, VinPay } from '@vinworld/vinpay';

const pay = VinPay.create({
  provider: 'paystack',
  apiKey: process.env.PAYSTACK_API_KEY!,          // rk_test_... or rk_live_...
  webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET, // whsec_..., needed for webhooks
});

pay.environment; // 'test' or 'live', read from the key
```

Monnify takes three values from Developers > API Keys & Contracts:

```ts
const pay = VinPay.create({
  provider: 'monnify',
  apiKey: process.env.MONNIFY_API_KEY!,            // MK_TEST_... or MK_PROD_...
  secretKey: process.env.MONNIFY_SECRET_KEY!,      // also verifies webhooks
  contractCode: process.env.MONNIFY_CONTRACT_CODE!,
});
```

The key also picks Monnify's host (`sandbox.monnify.com` or `api.monnify.com`). VinPay logs in,
caches the access token, renews it before it expires and once more if Monnify rejects it.

Flutterwave uses its v3 secret key, plus the secret hash you choose for webhooks:

```ts
const pay = VinPay.create({
  provider: 'flutterwave',
  secretKey: process.env.FLUTTERWAVE_SECRET_KEY!,             // FLWSECK_TEST-... or FLWSECK-...
  webhookSecretHash: process.env.FLUTTERWAVE_WEBHOOK_HASH,    // Settings > Webhooks > secret hash
});
```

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
| Paystack    | `rk_test_` (restricted) or `sk_test_` | `rk_live_` or `sk_live_` |
| Flutterwave | `FLWSECK_TEST-`      | `FLWSECK-`           |
| Monnify     | `MK_TEST_` (API key) | `MK_PROD_` (API key) |

A test key talks to the provider's sandbox and a live key to production. `pay.environment` tells
you which one is in use. You can also add `expectEnvironment: 'live'` in production, so a test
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

| Provider | Signature header        | Check                                        | Event id                         |
| -------- | ----------------------- | -------------------------------------------- | -------------------------------- |
| Paystack | `Paystack-Signature`    | HMAC-SHA512 of `t.<raw body>` with your `whsec_` signing secret; `t` must be within 300 s; every `v1` is checked | `<event>:<data.id>`, e.g. `charge.success:4099260516` |
| Paystack (older accounts) | `x-paystack-signature` | HMAC-SHA512 of the raw body with an `sk_` secret key. Used only when no `webhookSecret` is set | same |
| Monnify  | `monnify-signature`     | HMAC-SHA512 of the raw body with your secret key | `<eventType>:<transactionReference>`, e.g. `SUCCESSFUL_TRANSACTION:MNFY\|04\|...` |
| Flutterwave | `verif-hash`         | Equal (constant-time) to the `webhookSecretHash` you set on the dashboard. Flutterwave has no HMAC, so step 3 below matters most | `<event>:<data.id>`, e.g. `charge.completed:285959875` |

Paystack's restricted keys (`rk_`) cannot verify webhooks, so set `webhookSecret` (Developers > API configuration > webhook signing secret). During a secret rotation, pass both: `webhookSecret: [oldSecret, newSecret]`.

**Monnify does not sign sandbox webhooks**, only live ones. With a test key, set
`allowUnsignedTestWebhooks: true` to accept them, and confirm every payment with
`transactions.verify` before giving value (step 3 above). VinPay refuses that setting with a live
key, and a signature that is present is always checked.

In `raw`, Paystack's reusable card `authorization_code`, Monnify's `cardToken` and Flutterwave's card `token` are replaced by
`[redacted]`, because with your keys they can charge the card again and `raw` often ends up in logs. Use
`pay.provider()` if you need card tokens for recurring charges.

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
npm test        # builds ESM + CJS, then runs node --test (no network)
npm run typecheck
```

`npm test` never calls a real provider. Contract tests replay fixtures in `test/fixtures`.
To call Paystack's test mode for real, put a **test** key in `.env` (git-ignored; a live key is refused). A restricted key needs the **Transactions: Write** permission:

```powershell
# .env contains: PAYSTACK_TEST_API_KEY=rk_test_...
npm run build; node --env-file=.env --test sandbox/paystack.sandbox.mjs
```

For Monnify, add `MONNIFY_TEST_API_KEY=MK_TEST_...`, `MONNIFY_TEST_SECRET_KEY=...` and
`MONNIFY_TEST_CONTRACT_CODE=...`, then run `sandbox/monnify.sandbox.mjs` the same way. For
Flutterwave, add `FLUTTERWAVE_TEST_SECRET_KEY=FLWSECK_TEST-...` and run
`sandbox/flutterwave.sandbox.mjs`.

### Provider differences worth knowing

- **Monnify, unpaid transactions:** until the customer pays, Monnify reports the amount as 0.00,
  so `verify` on a pending Monnify payment returns `amount.minor === 0n`. Paid ones carry the
  real amount, and an expected amount is only judged on succeeded payments.
- **Monnify, fees:** Monnify reports what it settles, so `fees` is the amount paid minus the
  settlement amount.
- **Monnify, statuses:** `OVERPAID` counts as succeeded (and `verify` with an expected amount
  flags the difference); `PARTIALLY_PAID` counts as failed.
- **Flutterwave, before payment:** Flutterwave creates the transaction only when the customer
  starts paying, so `verify` right after checkout throws `not_found`. Treat it as "not paid yet".
- **Flutterwave, reused references:** Flutterwave accepts a reused `tx_ref` when it creates the
  payment link, so `duplicate_reference` cannot be detected at checkout. Keep references unique.
- **Flutterwave, amounts:** `amount` is what the order asked for; a fee passed on to the payer is
  in `charged_amount` inside `raw`. A fee with sub-kobo digits is reported as `fees: null`.

## License

MIT Â© VinTechWorld
