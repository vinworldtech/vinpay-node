// Real calls to Paystack's test mode. Not part of `npm test`; run with:
//   PAYSTACK_TEST_API_KEY=rk_test_... npm run test:sandbox
// expectEnvironment: 'test' makes a live key fail before any request is sent.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { money, VinPay } from '../dist/esm/index.js';

// A restricted key (rk_test_) needs Transactions: Write for these calls (confirmed 2026-12-18).
const secretKey = process.env.PAYSTACK_TEST_API_KEY ?? process.env.PAYSTACK_TEST_SECRET_KEY;
const skip = secretKey ? false : 'set PAYSTACK_TEST_API_KEY to run the Paystack sandbox tests';

test('Paystack sandbox: checkout, then verify the unpaid transaction', { skip }, async () => {
  const pay = VinPay.create({ provider: 'paystack', apiKey: secretKey, expectEnvironment: 'test' });
  const reference = `vinpay_sandbox_${randomUUID()}`;

  const checkout = await pay.checkout.create({
    reference,
    amount: money(10_000n),
    customer: { email: 'sandbox@vintechworld.com', name: 'VinPay Sandbox' },
    callbackUrl: 'https://vintechworld.com/vinpay/sandbox-return',
    metadata: { source: 'vinpay-node sandbox test' },
  });
  assert.match(checkout.paymentUrl, /^https:\/\/checkout\.paystack\.com\//);
  assert.equal(checkout.reference, reference);

  const tx = await pay.transactions.verify(reference, { amount: money(10_000n) });
  assert.equal(tx.reference, reference);
  assert.ok(['pending', 'abandoned'].includes(tx.status), `unexpected status ${tx.status}`);
  assert.equal(tx.amount.minor, 10_000n);
});

test('Paystack sandbox: bank list', { skip }, async () => {
  const pay = VinPay.create({ provider: 'paystack', apiKey: secretKey, expectEnvironment: 'test' });
  const banks = await pay.banks.list();
  assert.ok(banks.length > 20, `only ${banks.length} banks`);
  assert.ok(banks.some((bank) => bank.code === '058'), 'GTBank (058) missing');
});
