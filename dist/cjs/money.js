"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPPORTED_CURRENCIES = void 0;
exports.isCurrency = isCurrency;
exports.money = money;
exports.assertMoney = assertMoney;
exports.toMajorString = toMajorString;
exports.fromMajor = fromMajor;
exports.fromMinor = fromMinor;
const errors_js_1 = require("./errors.js");
exports.SUPPORTED_CURRENCIES = ['NGN'];
// Every supported currency has two minor-unit digits. A currency with a different
// exponent needs a per-currency table here before it is added to SUPPORTED_CURRENCIES.
const MINOR_DIGITS = 2;
const MINOR_PER_MAJOR = 100n;
const MAJOR_PATTERN = /^(\d+)(?:\.(\d+))?$/;
const MINOR_PATTERN = /^\d+$/;
function isCurrency(value) {
    return typeof value === 'string' && exports.SUPPORTED_CURRENCIES.includes(value);
}
function money(minor, currency = 'NGN') {
    const value = { minor, currency };
    assertMoney(value);
    return value;
}
/** Accepts zero (a fee can be zero). Checkout amounts are checked for > 0 separately. */
function assertMoney(value, field = 'amount') {
    if (typeof value !== 'object' || value === null) {
        throw (0, errors_js_1.invalidInput)(`${field} must be an object { minor: bigint, currency }`);
    }
    const { minor, currency } = value;
    if (typeof minor !== 'bigint') {
        throw (0, errors_js_1.invalidInput)(`${field}.minor must be a bigint in minor units (kobo), for example 1250000n`);
    }
    if (minor < 0n) {
        throw (0, errors_js_1.invalidInput)(`${field}.minor must not be negative`);
    }
    if (!isCurrency(currency)) {
        throw (0, errors_js_1.invalidInput)(`${field}.currency must be one of: ${exports.SUPPORTED_CURRENCIES.join(', ')}`);
    }
}
/** 1250050n NGN -> "12500.50", the format Flutterwave and Monnify expect. */
function toMajorString(value) {
    const whole = value.minor / MINOR_PER_MAJOR;
    const fraction = (value.minor % MINOR_PER_MAJOR).toString().padStart(MINOR_DIGITS, '0');
    return `${whole}.${fraction}`;
}
/**
 * Reads a major-unit amount from a provider ("12500.5" or 12500.5) without floating-point
 * arithmetic. Extra decimal places are accepted only when they are zeros.
 */
function fromMajor(value, currency) {
    const text = typeof value === 'number' ? plainNumber(value) : value.trim();
    const match = MAJOR_PATTERN.exec(text);
    if (!match) {
        throw unreadable(text);
    }
    const whole = match[1] ?? '0';
    const fraction = match[2] ?? '';
    if (/[^0]/.test(fraction.slice(MINOR_DIGITS))) {
        throw unreadable(text);
    }
    const minorDigits = fraction.slice(0, MINOR_DIGITS).padEnd(MINOR_DIGITS, '0');
    return { minor: BigInt(whole) * MINOR_PER_MAJOR + BigInt(minorDigits), currency };
}
/** Reads a minor-unit amount from a provider (Paystack sends kobo as an integer). */
function fromMinor(value, currency) {
    if (typeof value === 'bigint') {
        if (value < 0n)
            throw unreadable(value.toString());
        return { minor: value, currency };
    }
    const text = typeof value === 'number' ? plainNumber(value) : value.trim();
    if (!MINOR_PATTERN.test(text)) {
        throw unreadable(text);
    }
    return { minor: BigInt(text), currency };
}
function plainNumber(value) {
    const text = String(value);
    if (!Number.isFinite(value) || value < 0 || /e/i.test(text)) {
        throw unreadable(text);
    }
    return text;
}
function unreadable(text) {
    return new errors_js_1.VinPayError('provider_error', `The provider returned an unreadable amount: "${text}"`);
}
//# sourceMappingURL=money.js.map