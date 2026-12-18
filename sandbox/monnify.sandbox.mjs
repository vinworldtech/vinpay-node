// Real calls to Monnify's sandbox. Not part of `npm test`; run with test keys in the environment:
//   MONNIFY_TEST_API_KEY=MK_TEST_... MONNIFY_TEST_SECRET_KEY=... MONNIFY_TEST_CONTRACT_CODE=... npm run test:sandbox
// The un-prefixed MONNIFY_API_KEY / MONNIFY_SECRET_KEY / MONNIFY_CONTRACT_CODE names work too.
// expectEnvironment: 'test' makes a live key fail before any request is sent.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { money, VinPay } from '../dist/esm/index.js';

const env = process.env;
const apiKey = env.MONNIFY_TEST_API_KEY ?? env.MONNIFY_API_KEY;
const secretKey = env.MONNIFY_TEST_SECRET_KEY ?? env.MONNIFY_SECRET_KEY;
const contractCode = env.MONNIFY_TEST_CONTRACT_CODE ?? env.MONNIFY_CONTRACT_CODE;
const skip = apiKey && secretKey && contractCode ? false : 'set the Monnify test keys to run the Monnify sandbox tests';
const create = () => VinPay.create({ provider: 'monnify', apiKey, secretKey, contractCode, expectEnvironment: 'test' });

test('Monnify sandbox: checkout, then verify the unpaid transaction', { skip }, async () => {
  const pay = create();
  const reference = `vinpay_sandbox_${randomUUID()}`;

  const checkout = await pay.checkout.create({
    reference,
    amount: money(10_050n), // N100.50: also checks that kobo survive the naira conversion
    customer: { email: 'sandbox@vintechworld.com', name: 'VinPay Sandbox' },
    callbackUrl: 'https://vintechworld.com/vinpay/sandbox-return',
    metadata: { source: 'vinpay-node sandbox test' },
  });
  assert.match(checkout.paymentUrl, /^https:\/\/sandbox\.sdk\.monnify\.com\//);
  assert.equal(checkout.reference, reference);
  assert.ok(checkout.providerReference, 'no Monnify transaction reference');

  const tx = await pay.transactions.verify(reference, { amount: money(10_050n) });
  assert.equal(tx.reference, reference);
  assert.ok(['pending', 'abandoned'].includes(tx.status), `unexpected status ${tx.status}`);
  // Monnify reports amountPaid and totalPayable as 0.00 until the customer pays (seen 2026-12-18).
  assert.equal(tx.amount.minor, 0n);
  assert.deepEqual(tx.metadata, { source: 'vinpay-node sandbox test' });
  assert.equal(tx.providerReference, checkout.providerReference);

  await assert.rejects(pay.checkout.create({ ...baseInput(reference) }), (error) => {
    console.log(`reused reference -> ${error.code}: ${error.message}`);
    return error.code === 'duplicate_reference';
  });
});

test('Monnify sandbox: unknown reference', { skip }, async () => {
  await assert.rejects(create().transactions.verify(`vinpay_missing_${randomUUID()}`), (error) => {
    console.log(`unknown reference -> ${error.code} (${error.status}): ${error.message}`);
    return error.code === 'not_found';
  });
});

test('Monnify sandbox: bank list', { skip }, async () => {
  const banks = await create().banks.list();
  assert.ok(banks.length > 20, `only ${banks.length} banks`);
  assert.ok(banks.some((bank) => bank.code === '058'), 'GTBank (058) missing');
});

function baseInput(reference) {
  return {
    reference,
    amount: money(10_050n),
    customer: { email: 'sandbox@vintechworld.com' },
    callbackUrl: 'https://vintechworld.com/vinpay/sandbox-return',
  };
}
