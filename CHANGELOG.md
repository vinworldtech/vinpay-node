# Changelog

All notable changes to `@vinworld/vinpay` are recorded here. Versions follow semantic versioning.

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
