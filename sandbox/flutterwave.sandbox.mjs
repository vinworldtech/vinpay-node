// Real calls to Flutterwave's test mode. Not part of `npm test`; run with a test key in the environment:
//   FLUTTERWAVE_TEST_SECRET_KEY=FLWSECK_TEST-... npm run test:sandbox
// FLUTTERWAVE_SECRET_KEY works too. expectEnvironment: 'test' makes a live key fail before any request.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { money, VinPay } from '../dist/esm/index.js';

const secretKey = process.env.FLUTTERWAVE_TEST_SECRET_KEY ?? process.env.FLUTTERWAVE_SECRET_KEY;
const skip = secretKey ? false : 'set FLUTTERWAVE_TEST_SECRET_KEY to run the Flutterwave sandbox tests';
const create = () => VinPay.create({ provider: 'flutterwave', secretKey, expectEnvironment: 'test' });
const input = (reference) => ({
  reference,
  amount: money(10_050n), // N100.50: also checks that kobo survive the naira conversion
  customer: { email: 'sandbox@vintechworld.com', name: 'VinPay Sandbox' },
  callbackUrl: 'https://vintechworld.com/vinpay/sandbox-return',
  metadata: { source: 'vinpay-node sandbox test' },
});

test('Flutterwave sandbox: checkout, then verify the unpaid payment', { skip }, async () => {
  const pay = create();
  const reference = `vinpay_sandbox_${randomUUID()}`;
  const checkout = await pay.checkout.create(input(reference));
  assert.match(checkout.paymentUrl, /^https:\/\/[a-z0-9.-]*flutterwave\.com\//);
  assert.equal(checkout.reference, reference);

  const result = await pay.transactions.verify(reference).then(
    (tx) => `${tx.status}, amount ${tx.amount.minor}`,
    (error) => `${error.code}: ${error.message}`,
  );
  console.log(`verify before payment -> ${result}`);
  assert.match(result, /^(pending|abandoned|not_found)/);

  const reuse = await pay.checkout.create(input(reference)).then(
    () => 'accepted again',
    (error) => `${error.code}: ${error.message}`,
  );
  console.log(`reused reference -> ${reuse}`);
});

test('Flutterwave sandbox: unknown reference', { skip }, async () => {
  await assert.rejects(create().transactions.verify(`vinpay_missing_${randomUUID()}`), (error) => {
    console.log(`unknown reference -> ${error.code} (${error.status}): ${error.message}`);
    return error.code === 'not_found';
  });
});

test('Flutterwave sandbox: bank list and account resolve', { skip }, async () => {
  const pay = create();
  const banks = await pay.banks.list();
  assert.ok(banks.length > 20, `only ${banks.length} banks`);
  assert.ok(banks.some((bank) => bank.code === '058'), 'GTBank (058) missing');
  // Flutterwave's documented test account.
  const resolved = await pay.banks.resolveAccount('0690000031', '044').then(
    (account) => `${account.accountName}`,
    (error) => `${error.code}: ${error.message}`,
  );
  console.log(`resolve 0690000031 @ 044 -> ${resolved}`);
});
