"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapStatus = mapStatus;
exports.mapTransaction = mapTransaction;
exports.mapEvent = mapEvent;
exports.mapBanks = mapBanks;
const errors_js_1 = require("../../errors.js");
const money_js_1 = require("../../money.js");
const redact_js_1 = require("../../redact.js");
// `data.card.token`, which Flutterwave's tokenized charges accept.
const CARD_TOKEN = 'token';
// Unlisted statuses (pending, "success-pending-validation"...) are still in flight: pending.
const STATUS_MAP = {
    successful: 'succeeded',
    failed: 'failed',
    cancelled: 'abandoned',
    reversed: 'reversed',
};
/** Flutterwave names the event after the object; the outcome is in data.status. */
function eventType(event, status) {
    switch (event) {
        case 'charge.completed':
            if (status === 'successful')
                return 'payment.succeeded';
            if (status === 'failed')
                return 'payment.failed';
            return 'unknown';
        case 'transfer.completed':
            if (status === 'successful')
                return 'payout.succeeded';
            if (status === 'failed')
                return 'payout.failed';
            return 'unknown';
        case 'refund.completed':
            return 'refund.processed';
        default:
            return 'unknown';
    }
}
function mapStatus(status) {
    return (status !== undefined && STATUS_MAP[status.toLowerCase()]) || 'pending';
}
function mapTransaction(data, raw) {
    const currency = readCurrency(data.currency);
    const status = mapStatus(data.status);
    return {
        reference: String(data.tx_ref),
        providerReference: data.id === undefined || data.id === null ? null : String(data.id),
        provider: 'flutterwave',
        status,
        // `amount` is what the order asked for; charged_amount can include fees passed to the payer.
        amount: (0, money_js_1.fromMajor)(data.amount, currency),
        fees: readFee(data.app_fee, currency),
        channel: data.payment_type ?? null,
        paidAt: status === 'succeeded' ? readDate(data.created_at) : null,
        customer: { email: data.customer?.email ?? null, name: data.customer?.name ?? null },
        metadata: readMetadata(data.meta),
        failureReason: status === 'failed' ? (data.processor_response ?? 'failed') : null,
        raw: (0, redact_js_1.redactKey)(raw, CARD_TOKEN),
    };
}
function mapEvent(body, bodyDigest) {
    if (typeof body.event !== 'string' || body.event === '') {
        throw new errors_js_1.VinPayError('provider_error', 'Flutterwave webhook has no event name', {
            provider: 'flutterwave',
        });
    }
    const data = body.data ?? {};
    const status = typeof data.status === 'string' ? data.status.toLowerCase() : '';
    const reference = data.tx_ref ?? data.reference;
    // Flutterwave's transaction id stays the same when the webhook is retried.
    const objectId = data.id ?? reference;
    return {
        id: `${body.event}:${objectId === undefined || objectId === '' ? bodyDigest : String(objectId)}`,
        type: eventType(body.event, status),
        reference: typeof reference === 'string' && reference !== '' ? reference : null,
        provider: 'flutterwave',
        occurredAt: readDate(data.created_at),
        raw: (0, redact_js_1.redactKey)(body, CARD_TOKEN),
    };
}
function mapBanks(banks) {
    return banks
        .filter((bank) => typeof bank.code === 'string' && bank.code !== '')
        .map((bank) => ({ code: String(bank.code), name: String(bank.name) }));
}
/** A fee with sub-kobo digits (Flutterwave sometimes computes them) is reported as unknown, not rounded. */
function readFee(value, currency) {
    if (value === undefined || value === null || value === '')
        return null;
    try {
        return (0, money_js_1.fromMajor)(value, currency);
    }
    catch {
        return null;
    }
}
function readCurrency(value) {
    if ((0, money_js_1.isCurrency)(value))
        return value;
    throw new errors_js_1.VinPayError('provider_error', `Flutterwave returned an unsupported currency: ${String(value)}`, {
        provider: 'flutterwave',
    });
}
function readDate(value) {
    if (typeof value !== 'string' || value === '')
        return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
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
//# sourceMappingURL=mapping.js.map