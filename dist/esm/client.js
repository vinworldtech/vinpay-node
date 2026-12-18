import { VinPayError } from './errors.js';
import { createProvider } from './providers/index.js';
import { assertMoney, toMajorString } from './money.js';
import { assertAccountLookup, assertCheckoutInput, assertRawBody, assertLookupReference, } from './validation.js';
/**
 * The public entry point. It validates every input, then delegates to one provider adapter,
 * so apps call the same methods whichever provider is behind it.
 */
export class VinPay {
    adapter;
    checkout;
    transactions;
    webhooks;
    banks;
    constructor(adapter) {
        this.adapter = adapter;
        this.checkout = {
            create: async (input) => {
                assertCheckoutInput(input);
                return adapter.createCheckout(input);
            },
        };
        this.transactions = {
            verify: async (reference, expected) => {
                assertLookupReference(reference);
                if (expected !== undefined)
                    assertMoney(expected.amount, 'expected.amount');
                const transaction = await adapter.verifyTransaction(reference);
                return checkTransaction(transaction, reference, expected, adapter.name);
            },
        };
        this.webhooks = {
            parse: async (rawBody, headers) => {
                assertRawBody(rawBody);
                return adapter.parseWebhook(rawBody, headers);
            },
        };
        this.banks = {
            list: () => adapter.listBanks(),
            resolveAccount: async (accountNumber, bankCode) => {
                assertAccountLookup(accountNumber, bankCode);
                return adapter.resolveAccount(accountNumber, bankCode);
            },
        };
    }
    /**
     * Builds a client from a provider name and key. Test or live is read from the key, and a
     * missing key throws `auth_failed` here, at start-up, rather than on the first payment.
     */
    static create(config) {
        return new VinPay(createProvider(config));
    }
    /** Wraps any adapter, including `FakeProvider` from `@vinworld/vinpay/testing`. */
    static fromProvider(adapter) {
        return new VinPay(adapter);
    }
    get providerName() {
        return this.adapter.name;
    }
    /** Read from the key: `test` talks to the provider's sandbox, `live` to production. */
    get environment() {
        return this.adapter.environment;
    }
    /** Escape hatch for a provider feature VinPay does not cover yet. */
    provider() {
        return this.adapter;
    }
}
function checkTransaction(transaction, reference, expected, provider) {
    if (transaction.reference !== reference) {
        throw new VinPayError('provider_error', `${provider} returned transaction "${transaction.reference}" when asked for "${reference}"`, { provider });
    }
    if (expected === undefined || transaction.status !== 'succeeded')
        return transaction;
    const { amount } = transaction;
    const matches = amount.minor === expected.amount.minor && amount.currency === expected.amount.currency;
    if (matches)
        return transaction;
    return {
        ...transaction,
        status: 'failed',
        failureReason: `amount_mismatch: expected ${toMajorString(expected.amount)} ${expected.amount.currency}, ` +
            `received ${toMajorString(amount)} ${amount.currency}`,
    };
}
//# sourceMappingURL=client.js.map