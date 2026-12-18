# Changelog

All notable changes to `@vinworld/vinpay` are recorded here. Versions follow semantic versioning.

## 0.2.0 (unreleased)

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
