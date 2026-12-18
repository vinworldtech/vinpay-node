"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapStatus = mapStatus;
exports.mapTransaction = mapTransaction;
exports.mapEvent = mapEvent;
exports.mapBanks = mapBanks;
exports.readMonnifyDate = readMonnifyDate;
const errors_js_1 = require("../../errors.js");
const money_js_1 = require("../../money.js");
// PENDING and anything unlisted stay pending, never succeeded.
// OVERPAID counts as paid: `amount` holds what was actually paid, so `verify` with an expected
// amount still flags the difference. PARTIALLY_PAID is a failure: the order is not covered.
const STATUS_MAP = {
    PAID: 'succeeded',
    OVERPAID: 'succeeded',
    PARTIALLY_PAID: 'failed',
    FAILED: 'failed',
    REVERSED: 'reversed',
    CANCELLED: 'abandoned',
    USER_CANCELLED: 'abandoned',
    EXPIRED: 'abandoned',
};
const EVENT_MAP = {
    SUCCESSFUL_TRANSACTION: 'payment.succeeded',
    REJECTED_PAYMENT: 'payment.failed',
    SUCCESSFUL_DISBURSEMENT: 'payout.succeeded',
    FAILED_DISBURSEMENT: 'payout.failed',
    REVERSED_DISBURSEMENT: 'payout.failed',
    SUCCESSFUL_REFUND: 'refund.processed',
};
// Monnify writes times in Lagos local time with no offset. Nigeria keeps UTC+1 all year.
const LAGOS_OFFSET = '+01:00';
const DMY_TIME = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) ?(AM|PM)$/i;
const ISO_LOCAL = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?$/;
function mapStatus(status) {
    return (status !== undefined && STATUS_MAP[status.toUpperCase()]) || 'pending';
}
function mapTransaction(data, raw) {
    const currency = readCurrency(data.currencyCode ?? data.currency ?? 'NGN');
    const rawStatus = data.paymentStatus?.toUpperCase();
    const status = mapStatus(rawStatus);
    // Before payment Monnify reports amountPaid 0; the amount due is then the useful figure.
    const paid = readAmount(data.amountPaid, currency);
    const amount = paid !== null && paid.minor > 0n
        ? paid
        : (readAmount(data.totalPayable, currency) ?? paid ?? { minor: 0n, currency });
    const settled = readAmount(data.settlementAmount, currency);
    return {
        reference: String(data.paymentReference),
        providerReference: data.transactionReference ?? null,
        provider: 'monnify',
        status,
        amount,
        // Monnify reports what it settles, not the fee; the difference is the fee.
        fees: settled !== null && settled.minor <= amount.minor && amount.minor > 0n
            ? { minor: amount.minor - settled.minor, currency }
            : null,
        channel: typeof data.paymentMethod === 'string' ? data.paymentMethod.toLowerCase() : null,
        paidAt: status === 'succeeded' ? readMonnifyDate(data.paidOn) : null,
        customer: { email: data.customer?.email ?? null, name: data.customer?.name ?? null },
        metadata: readMetadata(data.metaData),
        failureReason: status === 'failed' ? (rawStatus ?? 'FAILED').toLowerCase() : null,
        raw: redact(raw),
    };
}
function mapEvent(body, bodyDigest) {
    if (typeof body.eventType !== 'string' || body.eventType === '') {
        throw new errors_js_1.VinPayError('provider_error', 'Monnify webhook has no eventType', { provider: 'monnify' });
    }
    const data = body.eventData ?? {};
    const type = EVENT_MAP[body.eventType] ?? 'unknown';
    // Collections carry your reference as paymentReference; payouts and refunds as reference.
    const reference = data.paymentReference ?? data.refundReference ?? data.reference;
    // The transaction reference is Monnify's own id for the payment, and stays the same on resends.
    const objectId = data.transactionReference ?? reference;
    return {
        id: `${body.eventType}:${typeof objectId === 'string' && objectId !== '' ? objectId : bodyDigest}`,
        type,
        reference: typeof reference === 'string' && reference !== '' ? reference : null,
        provider: 'monnify',
        occurredAt: readMonnifyDate(data.paidOn ?? data.completedOn ?? data.createdOn),
        raw: redact(body),
    };
}
function mapBanks(banks) {
    return banks
        .filter((bank) => typeof bank.code === 'string' && bank.code !== '')
        .map((bank) => ({ code: String(bank.code), name: String(bank.name) }));
}
/** Reads both Monnify date styles as Lagos time. */
function readMonnifyDate(value) {
    if (typeof value !== 'string' || value.trim() === '')
        return null;
    const text = value.trim();
    let iso = null;
    const dmy = DMY_TIME.exec(text);
    if (dmy) {
        const [, day, month, year, hour, minute, second, meridiem] = dmy;
        let hours = Number(hour) % 12;
        if (meridiem?.toUpperCase() === 'PM')
            hours += 12;
        iso = `${year}-${month}-${day}T${String(hours).padStart(2, '0')}:${minute}:${second}${LAGOS_OFFSET}`;
    }
    const local = ISO_LOCAL.exec(text);
    if (local) {
        const [, year, month, day, hour, minute, second, millis = ''] = local;
        iso = `${year}-${month}-${day}T${hour}:${minute}:${second}${millis}${LAGOS_OFFSET}`;
    }
    // Anything else (an ISO string with its own offset, say) is left to the Date parser.
    const date = new Date(iso ?? text);
    return Number.isNaN(date.getTime()) ? null : date;
}
function readAmount(value, currency) {
    if (value === undefined || value === null || value === '')
        return null;
    return (0, money_js_1.fromMajor)(value, currency);
}
function readCurrency(value) {
    const upper = value.toUpperCase();
    if ((0, money_js_1.isCurrency)(upper))
        return upper;
    throw new errors_js_1.VinPayError('provider_error', `Monnify returned an unsupported currency: ${value}`, {
        provider: 'monnify',
    });
}
function readMetadata(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return {};
    const result = {};
    for (const [key, entry] of Object.entries(value)) {
        if (typeof entry === 'string' || typeof entry === 'boolean')
            result[key] = entry;
        else if (typeof entry === 'number' && Number.isFinite(entry))
            result[key] = entry;
    }
    return result;
}
/** Removes the card token: with your keys it can charge the card again, and `raw` ends up in logs. */
function redact(value) {
    if (Array.isArray(value))
        return value.map(redact);
    if (typeof value !== 'object' || value === null)
        return value;
    const copy = {};
    for (const [key, entry] of Object.entries(value)) {
        copy[key] = key === 'cardToken' && entry !== null ? '[redacted]' : redact(entry);
    }
    return copy;
}
//# sourceMappingURL=mapping.js.map