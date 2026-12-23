# Changelog

All notable changes to `@vinworld/vinpay` are recorded here. Versions follow semantic versioning.

## 0.3.0 (unreleased)

Monnify and Flutterwave adapters. All three providers are now supported.

### Security

- Flutterwave's reusable card `token` is now `[redacted]` in `raw`, as Paystack's and Monnify's
  card tokens already were.
- Keys, webhook secrets and Monnify's access token no longer show when a client is logged or
  turned into JSON.
- `baseUrl` must use https, except for localhost, so a key is never sent unencrypted.
- Redirects from a provider are refused instead of followed.

### Flutterwave

- `VinPay.create({ provider: 'flutterwave', secretKey, webhookSecretHash })`. `FLWSECK_TEST-` or
  `FLWSECK-` decides test or live; a public key or missing key fails at start-up.
- Checkout through `/v3/payments` (hosted payment link), with naira built from the exact kobo
  string. Verify through `/v3/transactions/verify_by_reference`; successful, failed, cancelled
  and reversed map to VinPay statuses, anything else stays pending. `app_fee` becomes `fees`.
- Webhooks: `verif-hash` compared in constant time with `webhookSecretHash`; webhooks are refused
  until it is set. `charge.completed` and `transfer.completed` map by their status, and
  `refund.completed` to `refund.processed`.
- Bank list through `/v3/banks/NG` and account resolve through `/v3/accounts/resolve`.
- Checked against Flutterwave's test mode: checkout (including kobo), unknown references, the
  bank list and account resolve pass. Verify before payment is `not_found`, and a reused
  reference is accepted at checkout; both are documented.

### Monnify

- `VinPay.create({ provider: 'monnify', apiKey, secretKey, contractCode })`. `MK_TEST_` or
  `MK_PROD_` decides test or live and picks the API host. Missing keys or contract code fail at
  start-up.
- Logs in with Basic auth and caches the access token, renewing it a minute early. Parallel
  requests share one login, and a call whose cached token is refused (401) logs in again and
  retries once.
- Checkout through `/api/v1/merchant/transactions/init-transaction`, with naira built from the
  exact kobo string. The returned reference must match the one sent, as Monnify advises.
- Verify through `/api/v2/merchant/transactions/query`. PAID and OVERPAID map to succeeded,
  PARTIALLY_PAID to failed, CANCELLED and EXPIRED to abandoned; unknown statuses stay pending.
  Fees are the amount paid minus the settlement amount. Monnify's Lagos-time dates are read in
  both of their formats.
- Webhooks: `monnify-signature` (HMAC-SHA512 of the raw body with the secret key), compared in
  constant time. Monnify does not sign sandbox webhooks, so `allowUnsignedTestWebhooks` accepts
  them with a test key only. Collection, disbursement and refund events are normalized.
- Bank list through `/api/v1/banks` and account resolve through
  `/api/v2/disbursements/account/validate`.
- The card token is redacted from `raw`.
- Checked against Monnify's sandbox: checkout (including kobo), verify, duplicate and unknown
  references, and the bank list all pass. An unpaid transaction reports amount 0.00.
- `npm run test:sandbox` now runs every provider's sandbox suite.
- `transactions.verify` accepts provider-generated references containing `|`, such as Monnify's
  `MNFY|...` references on reserved-account deposits. Checkout references keep the stricter rule.

## 0.2.0

Paystack adapter.

- `VinPay.create({ provider: 'paystack', apiKey, webhookSecret })`. Accepts Paystack's restricted
  keys (`rk_test_` / `rk_live_`) and older secret keys (`sk_`). Test or live comes from the key,
  with an optional `expectEnvironment` guard. A missing, malformed or public key fails at start-up.
- Webhooks: `Paystack-Signature` verified with the `whsec_` signing secret, which means
  HMAC-SHA512 over `t.<raw body>`, a 300-second replay window, and every `v1` checked so
  rotation works. The older `x-paystack-signature` is accepted only with an `sk_` key and no
  signing secret. A restricted key without `webhookSecret` gets a clear setup error.
- `charge.failed` maps to `payment.failed`. Events with no data id (such as `ping`) get a
  stable id from a hash of the body.
- Checked against Paystack test mode with a restricted key: checkout, verify and the bank list
  all pass. The key needs only **Transactions: Write**.
- Checkout through `/transaction/initialize`, with kobo sent as a string so no float is involved.
- Verify through `/transaction/verify`. Paystack's statuses map to VinPay's, and unknown or
  in-flight statuses map to `pending`. Non-NGN currencies are refused.
- Signatures are compared in constant time. `charge.success`, `transfer.*` and
  `refund.processed` are normalized.
- Bank list across cursor pages, without inactive banks, plus account resolve.
- Paystack's "duplicate reference" and "not found" 400/422 answers map to
  `duplicate_reference` and `not_found`.
- The reusable `authorization_code` is redacted from `raw`.
- Contract tests on fixtures, and an opt-in sandbox suite (`npm run test:sandbox`).

## 0.1.0 (unreleased)

Foundation release. No provider adapters yet.

- `Money` in integer kobo, with `fromMajor` and `fromMinor` readers that never use float arithmetic.
- `VinPayError` with stable codes and a `retryable` flag.
- Normalized `VinPayEvent` types.
- The environment is read from the provider key, with an optional `expectEnvironment` guard.
- HTTP layer: 12-second timeout, automatic retries on retryable reads only, and status-to-error mapping.
- `VinPay` client: validates checkout, reference, account and webhook input, and reports a
  successful payment for the wrong amount as `failed` with `amount_mismatch`.
- `FakeProvider` in `@vinworld/vinpay/testing` for tests and local development.
- Dual ESM and CommonJS build, Node.js 20 or later, no runtime dependencies.
