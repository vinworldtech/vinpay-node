"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FlutterwaveProvider = exports.FLUTTERWAVE_SIGNATURE_HEADER = exports.FLUTTERWAVE_BASE_URL = void 0;
const node_crypto_1 = require("node:crypto");
const crypto_js_1 = require("../../crypto.js");
const environment_js_1 = require("../../environment.js");
const errors_js_1 = require("../../errors.js");
const headers_js_1 = require("../../headers.js");
const http_js_1 = require("../../http.js");
const money_js_1 = require("../../money.js");
const mapping_js_1 = require("./mapping.js");
// The same host serves test and live; the key decides which one a request lands in.
exports.FLUTTERWAVE_BASE_URL = 'https://api.flutterwave.com';
exports.FLUTTERWAVE_SIGNATURE_HEADER = 'verif-hash';
class FlutterwaveProvider {
    name = 'flutterwave';
    environment;
    // A `#` field, unlike a `private` one, stays out of console.log and JSON.stringify.
    #webhookSecretHash;
    http;
    constructor(config) {
        this.environment = (0, environment_js_1.detectEnvironment)('flutterwave', config.secretKey);
        (0, environment_js_1.assertEnvironment)('flutterwave', this.environment, config.expectEnvironment);
        if (config.webhookSecretHash !== undefined && (typeof config.webhookSecretHash !== 'string' || config.webhookSecretHash.trim() === '')) {
            throw (0, errors_js_1.invalidInput)('webhookSecretHash must be the non-empty secret hash set under Settings > Webhooks');
        }
        this.#webhookSecretHash = config.webhookSecretHash?.trim() ?? null;
        const secretKey = config.secretKey.trim();
        this.http = new http_js_1.HttpClient({
            provider: 'flutterwave',
            baseUrl: config.baseUrl ?? exports.FLUTTERWAVE_BASE_URL,
            authHeaders: () => ({ Authorization: `Bearer ${secretKey}` }),
            ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
            ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
        });
    }
    async createCheckout(input) {
        if (input.amount.minor > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw (0, errors_js_1.invalidInput)('amount is too large to send to Flutterwave');
        }
        const response = await this.http
            .post('/v3/payments', {
            tx_ref: input.reference,
            // Naira as a JSON number, built from the exact decimal string.
            amount: Number((0, money_js_1.toMajorString)(input.amount)),
            currency: input.amount.currency,
            redirect_url: input.callbackUrl,
            customer: {
                email: input.customer.email,
                ...(input.customer.name === undefined ? {} : { name: input.customer.name }),
                ...(input.customer.phone === undefined ? {} : { phonenumber: input.customer.phone }),
            },
            ...(input.description === undefined ? {} : { customizations: { description: input.description } }),
            ...(input.metadata === undefined ? {} : { meta: input.metadata }),
        })
            .catch((error) => {
            throw duplicateIfReused(error);
        });
        const data = expectData(response, 'payment link');
        if (typeof data.link !== 'string' || data.link === '') {
            throw new errors_js_1.VinPayError('provider_error', 'Flutterwave returned no payment link', { provider: 'flutterwave' });
        }
        // Flutterwave creates its transaction id only once the payer starts paying.
        return { paymentUrl: data.link, reference: input.reference, providerReference: null };
    }
    async verifyTransaction(reference) {
        const response = await this.http
            .get('/v3/transactions/verify_by_reference', { tx_ref: reference })
            .catch((error) => {
            throw notFoundIf(error, /no transaction was found|not found/i);
        });
        return (0, mapping_js_1.mapTransaction)(expectData(response, 'verify'), response);
    }
    /** Flutterwave sends your secret hash back unchanged in `verif-hash`; there is no HMAC. */
    async parseWebhook(rawBody, headers) {
        if (this.#webhookSecretHash === null) {
            throw (0, errors_js_1.invalidInput)('Set webhookSecretHash to verify Flutterwave webhooks: choose a secret hash under ' +
                'Settings > Webhooks and pass the same value here');
        }
        const signature = (0, headers_js_1.getHeader)(headers, exports.FLUTTERWAVE_SIGNATURE_HEADER);
        if (signature === undefined || !(0, crypto_js_1.safeEqual)(signature, this.#webhookSecretHash)) {
            throw new errors_js_1.VinPayError('invalid_signature', 'verif-hash is missing or does not match', {
                provider: 'flutterwave',
            });
        }
        return (0, mapping_js_1.mapEvent)(parseJson(rawBody), (0, node_crypto_1.createHash)('sha256').update(rawBody).digest('hex').slice(0, 24));
    }
    async listBanks() {
        const response = await this.http.get('/v3/banks/NG');
        return (0, mapping_js_1.mapBanks)(expectData(response, 'bank list'));
    }
    async resolveAccount(accountNumber, bankCode) {
        // A POST, but it only reads: no retry is needed to keep it safe.
        const response = await this.http
            .post('/v3/accounts/resolve', {
            account_number: accountNumber,
            account_bank: bankCode,
        })
            .catch((error) => {
            throw notFoundIf(error, /could not be validated|invalid account|not found|unable to resolve/i);
        });
        const data = expectData(response, 'account resolve');
        return { accountNumber: data.account_number, accountName: data.account_name, bankCode };
    }
}
exports.FlutterwaveProvider = FlutterwaveProvider;
function expectData(response, operation) {
    if (response.status !== 'success' || response.data === undefined || response.data === null) {
        throw new errors_js_1.VinPayError('provider_error', `Flutterwave ${operation} failed: ${response.message ?? 'no data returned'}`, { provider: 'flutterwave' });
    }
    return response.data;
}
function parseJson(rawBody) {
    const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
    try {
        return JSON.parse(text);
    }
    catch (cause) {
        throw new errors_js_1.VinPayError('provider_error', 'Flutterwave webhook body is not JSON', { provider: 'flutterwave', cause });
    }
}
function duplicateIfReused(error) {
    if (error instanceof errors_js_1.VinPayError && error.code === 'provider_error' && /duplicate|already (been )?used|tx_ref.*(exist|used)/i.test(error.message)) {
        return new errors_js_1.VinPayError('duplicate_reference', error.message, {
            provider: 'flutterwave',
            ...(error.status === undefined ? {} : { status: error.status }),
            cause: error,
        });
    }
    return error;
}
/** Flutterwave reports lookups that find nothing as a 400 with a message. */
function notFoundIf(error, pattern) {
    if (error instanceof errors_js_1.VinPayError &&
        error.code === 'provider_error' &&
        (error.status === 400 || error.status === 422) &&
        pattern.test(error.message)) {
        return new errors_js_1.VinPayError('not_found', error.message, { provider: 'flutterwave', status: error.status, cause: error });
    }
    return error;
}
//# sourceMappingURL=adapter.js.map