"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaystackProvider = exports.PAYSTACK_BASE_URL = void 0;
const node_crypto_1 = require("node:crypto");
const environment_js_1 = require("../../environment.js");
const errors_js_1 = require("../../errors.js");
const headers_js_1 = require("../../headers.js");
const http_js_1 = require("../../http.js");
const mapping_js_1 = require("./mapping.js");
const signature_js_1 = require("./signature.js");
exports.PAYSTACK_BASE_URL = 'https://api.paystack.co';
// Paystack caps perPage at 100; a few pages cover every Nigerian bank and MFB.
const BANK_PAGE_SIZE = 100;
const MAX_BANK_PAGES = 20;
const WEBHOOK_SECRET_PREFIX = 'whsec_';
class PaystackProvider {
    name = 'paystack';
    environment;
    // `#` fields, unlike `private` ones, stay out of console.log and JSON.stringify.
    #apiKey;
    #webhookSecrets;
    now;
    http;
    constructor(config) {
        this.environment = (0, environment_js_1.detectEnvironment)('paystack', config.apiKey);
        (0, environment_js_1.assertEnvironment)('paystack', this.environment, config.expectEnvironment);
        this.#apiKey = config.apiKey.trim();
        this.#webhookSecrets = readWebhookSecrets(config.webhookSecret);
        this.now = config.now ?? (() => Math.floor(Date.now() / 1000));
        this.http = new http_js_1.HttpClient({
            provider: 'paystack',
            baseUrl: config.baseUrl ?? exports.PAYSTACK_BASE_URL,
            authHeaders: () => ({ Authorization: `Bearer ${this.#apiKey}` }),
            ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
            ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
        });
    }
    async createCheckout(input) {
        const metadata = {
            ...input.metadata,
            ...(input.customer.name === undefined ? {} : { customer_name: input.customer.name }),
            ...(input.description === undefined ? {} : { description: input.description }),
        };
        const response = await this.http
            .post('/transaction/initialize', {
            email: input.customer.email,
            // Sent as a string of kobo: Paystack accepts it, and a bigint never passes through a float.
            amount: input.amount.minor.toString(),
            currency: input.amount.currency,
            reference: input.reference,
            callback_url: input.callbackUrl,
            metadata,
        })
            .catch((error) => {
            throw duplicateIfReused(error);
        });
        const data = expectData(response, 'initialize');
        return {
            paymentUrl: data.authorization_url,
            reference: data.reference,
            providerReference: data.access_code ?? null,
        };
    }
    async verifyTransaction(reference) {
        const response = await this.http
            .get(`/transaction/verify/${encodeURIComponent(reference)}`)
            .catch((error) => {
            throw notFoundIf(error, /reference not found|transaction not found/i);
        });
        return (0, mapping_js_1.mapTransaction)(expectData(response, 'verify'), response);
    }
    async parseWebhook(rawBody, headers) {
        this.verifyWebhook(rawBody, headers);
        return (0, mapping_js_1.mapEvent)(parseJson(rawBody), (0, node_crypto_1.createHash)('sha256').update(rawBody).digest('hex').slice(0, 24));
    }
    /**
     * With a signing secret configured, only `Paystack-Signature` is accepted. Without one, the
     * older `x-paystack-signature` check works only for an sk_ secret key: restricted keys
     * cannot verify webhooks.
     */
    verifyWebhook(rawBody, headers) {
        if (this.#webhookSecrets.length > 0) {
            const header = (0, headers_js_1.getHeader)(headers, signature_js_1.PAYSTACK_SIGNATURE_HEADER);
            if (header === undefined) {
                throw signatureError('Paystack-Signature header is missing. If your events do not carry it yet, the signing ' +
                    'secret for this mode is not active on the dashboard');
            }
            if ((0, signature_js_1.verifySignedWebhook)(rawBody, header, this.#webhookSecrets, this.now()) === null) {
                throw signatureError('Paystack-Signature does not match, or is outside the 300-second window');
            }
            return;
        }
        if (!this.#apiKey.startsWith('sk_')) {
            throw (0, errors_js_1.invalidInput)('Set webhookSecret (whsec_...) to verify Paystack webhooks: restricted keys cannot ' +
                'check webhook signatures. Find it under Developers > API configuration');
        }
        const legacy = (0, headers_js_1.getHeader)(headers, signature_js_1.LEGACY_SIGNATURE_HEADER);
        if (legacy === undefined || !(0, signature_js_1.verifyLegacyWebhook)(rawBody, legacy, this.#apiKey)) {
            throw signatureError('x-paystack-signature does not match');
        }
    }
    async listBanks() {
        const banks = [];
        let cursor;
        for (let page = 0; page < MAX_BANK_PAGES; page += 1) {
            const response = await this.http.get('/bank', {
                country: 'nigeria',
                currency: 'NGN',
                perPage: BANK_PAGE_SIZE,
                use_cursor: 'true',
                next: cursor,
            });
            banks.push(...expectData(response, 'bank list'));
            const next = response.meta?.next;
            if (typeof next !== 'string' || next === '')
                return (0, mapping_js_1.mapBanks)(banks);
            cursor = next;
        }
        throw new errors_js_1.VinPayError('provider_error', 'Paystack bank list did not end after 20 pages', {
            provider: 'paystack',
        });
    }
    async resolveAccount(accountNumber, bankCode) {
        const response = await this.http
            .get('/bank/resolve', {
            account_number: accountNumber,
            bank_code: bankCode,
        })
            .catch((error) => {
            throw notFoundIf(error, /could not resolve|invalid account|unknown bank/i, 422);
        });
        const data = expectData(response, 'account resolve');
        return { accountNumber: data.account_number, accountName: data.account_name, bankCode };
    }
}
exports.PaystackProvider = PaystackProvider;
function readWebhookSecrets(value) {
    if (value === undefined)
        return [];
    const secrets = (typeof value === 'string' ? [value] : [...value]).map((secret) => typeof secret === 'string' ? secret.trim() : '');
    if (secrets.length === 0 || secrets.some((secret) => !secret.startsWith(WEBHOOK_SECRET_PREFIX))) {
        throw (0, errors_js_1.invalidInput)(`webhookSecret must be a Paystack signing secret starting with "${WEBHOOK_SECRET_PREFIX}"`);
    }
    return secrets;
}
function signatureError(message) {
    return new errors_js_1.VinPayError('invalid_signature', message, { provider: 'paystack' });
}
function expectData(response, operation) {
    if (response.status !== true || response.data === undefined || response.data === null) {
        throw new errors_js_1.VinPayError('provider_error', `Paystack ${operation} failed: ${response.message ?? 'no data returned'}`, { provider: 'paystack' });
    }
    return response.data;
}
function parseJson(rawBody) {
    const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
    try {
        return JSON.parse(text);
    }
    catch (cause) {
        throw new errors_js_1.VinPayError('provider_error', 'Paystack webhook body is not JSON', {
            provider: 'paystack',
            cause,
        });
    }
}
/** Paystack answers a reused reference with a 400 "Duplicate Transaction Reference". */
function duplicateIfReused(error) {
    if (error instanceof errors_js_1.VinPayError && error.status === 400 && /duplicate/i.test(error.message)) {
        return new errors_js_1.VinPayError('duplicate_reference', error.message, {
            provider: 'paystack',
            status: error.status,
            cause: error,
        });
    }
    return error;
}
/** Paystack reports "not found" as a 400 or 422 with a message, not always as a 404. */
function notFoundIf(error, pattern, status = 400) {
    const matches = error instanceof errors_js_1.VinPayError &&
        error.code === 'provider_error' &&
        (error.status === status || error.status === 400) &&
        pattern.test(error.message);
    if (!matches)
        return error;
    return new errors_js_1.VinPayError('not_found', error.message, {
        provider: 'paystack',
        status: error.status,
        cause: error,
    });
}
//# sourceMappingURL=adapter.js.map