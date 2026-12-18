"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VinPay = void 0;
const errors_js_1 = require("./errors.js");
const index_js_1 = require("./providers/index.js");
const money_js_1 = require("./money.js");
const validation_js_1 = require("./validation.js");
/**
 * The public entry point. It validates every input, then delegates to one provider adapter,
 * so apps call the same methods whichever provider is behind it.
 */
class VinPay {
    adapter;
    checkout;
    transactions;
    webhooks;
    banks;
    constructor(adapter) {
        this.adapter = adapter;
        this.checkout = {
            create: async (input) => {
                (0, validation_js_1.assertCheckoutInput)(input);
                return adapter.createCheckout(input);
            },
        };
        this.transactions = {
            verify: async (reference, expected) => {
                (0, validation_js_1.assertLookupReference)(reference);
                if (expected !== undefined)
                    (0, money_js_1.assertMoney)(expected.amount, 'expected.amount');
                const transaction = await adapter.verifyTransaction(reference);
                return checkTransaction(transaction, reference, expected, adapter.name);
            },
        };
        this.webhooks = {
            parse: async (rawBody, headers) => {
                (0, validation_js_1.assertRawBody)(rawBody);
                return adapter.parseWebhook(rawBody, headers);
            },
        };
        this.banks = {
            list: () => adapter.listBanks(),
            resolveAccount: async (accountNumber, bankCode) => {
                (0, validation_js_1.assertAccountLookup)(accountNumber, bankCode);
                return adapter.resolveAccount(accountNumber, bankCode);
            },
        };
    }
    /**
     * Builds a client from a provider name and key. Test or live is read from the key, and a
     * missing key throws `auth_failed` here, at start-up, rather than on the first payment.
     */
    static create(config) {
        return new VinPay((0, index_js_1.createProvider)(config));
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
exports.VinPay = VinPay;
function checkTransaction(transaction, reference, expected, provider) {
    if (transaction.reference !== reference) {
        throw new errors_js_1.VinPayError('provider_error', `${provider} returned transaction "${transaction.reference}" when asked for "${reference}"`, { provider });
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
        failureReason: `amount_mismatch: expected ${(0, money_js_1.toMajorString)(expected.amount)} ${expected.amount.currency}, ` +
            `received ${(0, money_js_1.toMajorString)(amount)} ${amount.currency}`,
    };
}
//# sourceMappingURL=client.js.map