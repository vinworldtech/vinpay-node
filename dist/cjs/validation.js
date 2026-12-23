"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertReference = assertReference;
exports.assertLookupReference = assertLookupReference;
exports.assertCheckoutInput = assertCheckoutInput;
exports.assertAccountLookup = assertAccountLookup;
exports.assertRawBody = assertRawBody;
exports.assertBaseUrl = assertBaseUrl;
const errors_js_1 = require("./errors.js");
const money_js_1 = require("./money.js");
// Paystack, Flutterwave and Monnify all accept these characters in a merchant reference.
const REFERENCE_PATTERN = /^[A-Za-z0-9._=-]{1,100}$/;
// Lookups also take references the provider generated, such as Monnify's "MNFY|04|...|000170",
// which reserved-account deposits carry as their payment reference.
const LOOKUP_REFERENCE_PATTERN = /^[A-Za-z0-9._=|-]{1,100}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCOUNT_NUMBER_PATTERN = /^\d{10}$/;
const BANK_CODE_PATTERN = /^\d{3,6}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_METADATA_KEYS = 50;
function assertReference(value, field = 'reference') {
    if (typeof value !== 'string' || !REFERENCE_PATTERN.test(value)) {
        throw (0, errors_js_1.invalidInput)(`${field} must be 1 to 100 characters of letters, digits, ".", "_", "=" or "-"`);
    }
}
/** For verify: your own references plus provider-generated ones that contain "|". */
function assertLookupReference(value, field = 'reference') {
    if (typeof value !== 'string' || !LOOKUP_REFERENCE_PATTERN.test(value)) {
        throw (0, errors_js_1.invalidInput)(`${field} must be 1 to 100 characters of letters, digits, ".", "_", "=", "-" or "|"`);
    }
}
function assertCheckoutInput(input) {
    const record = asRecord(input, 'checkout input');
    assertReference(record.reference);
    (0, money_js_1.assertMoney)(record.amount);
    if (record.amount.minor === 0n) {
        throw (0, errors_js_1.invalidInput)('amount.minor must be greater than zero');
    }
    const customer = asRecord(record.customer, 'customer');
    if (typeof customer.email !== 'string' || !EMAIL_PATTERN.test(customer.email)) {
        throw (0, errors_js_1.invalidInput)('customer.email must be a valid email address');
    }
    optionalString(customer.name, 'customer.name', 200);
    optionalString(customer.phone, 'customer.phone', 20);
    optionalString(record.description, 'description', 500);
    assertCallbackUrl(record.callbackUrl);
    if (record.metadata !== undefined)
        assertMetadata(record.metadata);
}
function assertAccountLookup(accountNumber, bankCode) {
    if (typeof accountNumber !== 'string' || !ACCOUNT_NUMBER_PATTERN.test(accountNumber)) {
        throw (0, errors_js_1.invalidInput)('accountNumber must be a 10-digit NUBAN account number');
    }
    if (typeof bankCode !== 'string' || !BANK_CODE_PATTERN.test(bankCode)) {
        throw (0, errors_js_1.invalidInput)('bankCode must be a CBN bank code of 3 to 6 digits');
    }
}
function assertRawBody(value) {
    if (typeof value === 'string' || value instanceof Uint8Array)
        return;
    throw (0, errors_js_1.invalidInput)('Pass the raw request body (string or Buffer), not parsed JSON: ' +
        'signatures are computed over the exact bytes the provider sent');
}
/** Your key travels on every request, so the API host must be encrypted too. */
function assertBaseUrl(value) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        throw (0, errors_js_1.invalidInput)('baseUrl must be an absolute URL');
    }
    if (!isSecure(url)) {
        throw (0, errors_js_1.invalidInput)('baseUrl must use https (http is allowed only for localhost)');
    }
}
function isSecure(url) {
    return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
}
function assertCallbackUrl(value) {
    let url;
    try {
        url = new URL(String(value));
    }
    catch {
        throw (0, errors_js_1.invalidInput)('callbackUrl must be an absolute URL');
    }
    if (!isSecure(url)) {
        throw (0, errors_js_1.invalidInput)('callbackUrl must use https (http is allowed only for localhost)');
    }
}
function assertMetadata(value) {
    const record = asRecord(value, 'metadata');
    const entries = Object.entries(record);
    if (entries.length > MAX_METADATA_KEYS) {
        throw (0, errors_js_1.invalidInput)(`metadata may hold at most ${MAX_METADATA_KEYS} keys`);
    }
    for (const [key, entry] of entries) {
        const ok = typeof entry === 'string' ||
            typeof entry === 'boolean' ||
            (typeof entry === 'number' && Number.isFinite(entry));
        if (!ok)
            throw (0, errors_js_1.invalidInput)(`metadata.${key} must be a string, a finite number or a boolean`);
    }
}
function optionalString(value, field, maxLength) {
    if (value === undefined)
        return;
    if (typeof value !== 'string' || value.length > maxLength) {
        throw (0, errors_js_1.invalidInput)(`${field} must be a string of at most ${maxLength} characters`);
    }
}
function asRecord(value, field) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw (0, errors_js_1.invalidInput)(`${field} must be an object`);
    }
    return value;
}
//# sourceMappingURL=validation.js.map