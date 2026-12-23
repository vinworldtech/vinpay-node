"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MonnifyProvider = exports.MONNIFY_SIGNATURE_HEADER = exports.MONNIFY_BASE_URLS = void 0;
const node_crypto_1 = require("node:crypto");
const crypto_js_1 = require("../../crypto.js");
const environment_js_1 = require("../../environment.js");
const errors_js_1 = require("../../errors.js");
const headers_js_1 = require("../../headers.js");
const http_js_1 = require("../../http.js");
const money_js_1 = require("../../money.js");
const mapping_js_1 = require("./mapping.js");
exports.MONNIFY_BASE_URLS = {
    test: 'https://sandbox.monnify.com',
    live: 'https://api.monnify.com',
};
exports.MONNIFY_SIGNATURE_HEADER = 'monnify-signature';
// Renew the access token a minute early, so a request never leaves with one about to expire.
const TOKEN_MARGIN_MS = 60_000;
class MonnifyProvider {
    name = 'monnify';
    environment;
    // `#` fields, unlike `private` ones, stay out of console.log and JSON.stringify.
    #secretKey;
    contractCode;
    allowUnsignedTestWebhooks;
    http;
    authHttp;
    #token = null;
    #pendingLogin = null;
    constructor(config) {
        this.environment = (0, environment_js_1.detectEnvironment)('monnify', config.apiKey);
        (0, environment_js_1.assertEnvironment)('monnify', this.environment, config.expectEnvironment);
        if (typeof config.secretKey !== 'string' || config.secretKey.trim() === '') {
            throw new errors_js_1.VinPayError('auth_failed', 'The Monnify secret key is missing or empty', {
                provider: 'monnify',
            });
        }
        if (typeof config.contractCode !== 'string' || config.contractCode.trim() === '') {
            throw (0, errors_js_1.invalidInput)('contractCode is required: copy it from Developers > API Keys & Contracts');
        }
        this.allowUnsignedTestWebhooks = config.allowUnsignedTestWebhooks === true;
        if (this.allowUnsignedTestWebhooks && this.environment === 'live') {
            throw (0, errors_js_1.invalidInput)('allowUnsignedTestWebhooks only works with a test key (MK_TEST_...)');
        }
        this.#secretKey = config.secretKey.trim();
        this.contractCode = config.contractCode.trim();
        const apiKey = config.apiKey.trim();
        const shared = {
            provider: 'monnify',
            baseUrl: config.baseUrl ?? exports.MONNIFY_BASE_URLS[this.environment],
            ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
            ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
        };
        const basic = Buffer.from(`${apiKey}:${this.#secretKey}`, 'utf8').toString('base64');
        this.authHttp = new http_js_1.HttpClient({ ...shared, authHeaders: () => ({ Authorization: `Basic ${basic}` }) });
        this.http = new http_js_1.HttpClient({
            ...shared,
            authHeaders: async () => ({ Authorization: `Bearer ${await this.accessToken()}` }),
        });
    }
    async createCheckout(input) {
        const response = await this.withFreshToken(() => this.http.post('/api/v1/merchant/transactions/init-transaction', {
            amount: nairaNumber(input.amount.minor, input.amount.currency),
            customerName: input.customer.name ?? input.customer.email,
            customerEmail: input.customer.email,
            paymentReference: input.reference,
            paymentDescription: input.description ?? `Payment ${input.reference}`,
            currencyCode: input.amount.currency,
            contractCode: this.contractCode,
            redirectUrl: input.callbackUrl,
            ...(input.metadata === undefined ? {} : { metaData: input.metadata }),
        })).catch((error) => {
            throw duplicateIfReused(error);
        });
        const body = expectBody(response, 'initialize');
        // Monnify asks merchants to check the echo: a tampered request could change what is charged.
        if (body.paymentReference !== input.reference) {
            throw new errors_js_1.VinPayError('provider_error', `Monnify returned reference "${body.paymentReference}" for checkout "${input.reference}"`, { provider: 'monnify' });
        }
        return {
            paymentUrl: body.checkoutUrl,
            reference: body.paymentReference,
            providerReference: body.transactionReference,
        };
    }
    async verifyTransaction(reference) {
        const response = await this.withFreshToken(() => this.http.get('/api/v2/merchant/transactions/query', {
            paymentReference: reference,
        })).catch((error) => {
            throw notFoundIf(error, /not found|could not find|does not exist|invalid (payment )?reference/i);
        });
        return (0, mapping_js_1.mapTransaction)(expectBody(response, 'transaction query'), response);
    }
    async parseWebhook(rawBody, headers) {
        this.verifyWebhook(rawBody, headers);
        return (0, mapping_js_1.mapEvent)(parseJson(rawBody), (0, node_crypto_1.createHash)('sha256').update(rawBody).digest('hex').slice(0, 24));
    }
    /** `monnify-signature` is the HMAC-SHA512 of the raw body, keyed with the secret key. */
    verifyWebhook(rawBody, headers) {
        const signature = (0, headers_js_1.getHeader)(headers, exports.MONNIFY_SIGNATURE_HEADER);
        if (signature === undefined) {
            if (this.allowUnsignedTestWebhooks)
                return;
            throw new errors_js_1.VinPayError('invalid_signature', this.environment === 'test'
                ? 'monnify-signature header is missing. Monnify does not sign sandbox webhooks: set ' +
                    'allowUnsignedTestWebhooks and confirm each payment with transactions.verify'
                : 'monnify-signature header is missing', { provider: 'monnify' });
        }
        const expected = (0, crypto_js_1.hmacHex)('sha512', this.#secretKey, rawBody);
        if (!(0, crypto_js_1.safeEqual)(expected, signature.trim().toLowerCase())) {
            throw new errors_js_1.VinPayError('invalid_signature', 'monnify-signature does not match', { provider: 'monnify' });
        }
    }
    async listBanks() {
        const response = await this.withFreshToken(() => this.http.get('/api/v1/banks'));
        return (0, mapping_js_1.mapBanks)(expectBody(response, 'bank list'));
    }
    async resolveAccount(accountNumber, bankCode) {
        const response = await this.withFreshToken(() => this.http.get('/api/v2/disbursements/account/validate', {
            accountNumber,
            bankCode,
        })).catch((error) => {
            throw notFoundIf(error, /invalid|could not|not found|unable to validate/i);
        });
        const body = expectBody(response, 'account validation');
        return { accountNumber: body.accountNumber, accountName: body.accountName, bankCode };
    }
    /** Repeats a call once with a new token when Monnify rejects a cached one (revoked or expired early). */
    async withFreshToken(call) {
        const hadToken = this.#token !== null;
        try {
            return await call();
        }
        catch (error) {
            if (!hadToken || !(error instanceof errors_js_1.VinPayError) || error.status !== 401)
                throw error;
            this.#token = null;
            return call();
        }
    }
    accessToken() {
        if (this.#token !== null && Date.now() < this.#token.expiresAt) {
            return Promise.resolve(this.#token.value);
        }
        // Requests that arrive while a login is running share it instead of logging in again.
        this.#pendingLogin ??= this.login().finally(() => {
            this.#pendingLogin = null;
        });
        return this.#pendingLogin;
    }
    async login() {
        const response = await this.authHttp.post('/api/v1/auth/login', undefined);
        const body = expectBody(response, 'login');
        if (typeof body.accessToken !== 'string' || body.accessToken === '') {
            throw new errors_js_1.VinPayError('auth_failed', 'Monnify login returned no access token', { provider: 'monnify' });
        }
        const lifetimeMs = Math.max(0, Number(body.expiresIn) * 1000 - TOKEN_MARGIN_MS);
        this.#token = { value: body.accessToken, expiresAt: Date.now() + lifetimeMs };
        return body.accessToken;
    }
}
exports.MonnifyProvider = MonnifyProvider;
/**
 * Monnify takes naira as a JSON number. Built from the exact decimal string, so the number is
 * the nearest double to a 2-decimal value and serialises back to that same value.
 */
function nairaNumber(minor, currency) {
    if (minor > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw (0, errors_js_1.invalidInput)('amount is too large to send to Monnify');
    }
    return Number((0, money_js_1.toMajorString)({ minor, currency }));
}
function expectBody(response, operation) {
    if (response.requestSuccessful !== true || response.responseBody === undefined || response.responseBody === null) {
        throw new errors_js_1.VinPayError('provider_error', `Monnify ${operation} failed: ${response.responseMessage ?? 'no data returned'}`, { provider: 'monnify' });
    }
    return response.responseBody;
}
function parseJson(rawBody) {
    const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
    try {
        return JSON.parse(text);
    }
    catch (cause) {
        throw new errors_js_1.VinPayError('provider_error', 'Monnify webhook body is not JSON', { provider: 'monnify', cause });
    }
}
function duplicateIfReused(error) {
    if (error instanceof errors_js_1.VinPayError &&
        error.code === 'provider_error' &&
        /duplicate|already (been )?(used|exists)/i.test(error.message)) {
        return new errors_js_1.VinPayError('duplicate_reference', error.message, {
            provider: 'monnify',
            ...(error.status === undefined ? {} : { status: error.status }),
            cause: error,
        });
    }
    return error;
}
/** Monnify reports some lookups that find nothing as a 400 or 422 with a message. */
function notFoundIf(error, pattern) {
    if (error instanceof errors_js_1.VinPayError &&
        error.code === 'provider_error' &&
        (error.status === 400 || error.status === 422) &&
        pattern.test(error.message)) {
        return new errors_js_1.VinPayError('not_found', error.message, { provider: 'monnify', status: error.status, cause: error });
    }
    return error;
}
//# sourceMappingURL=adapter.js.map