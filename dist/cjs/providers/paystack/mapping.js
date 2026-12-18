"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapStatus = mapStatus;
exports.mapTransaction = mapTransaction;
exports.mapEvent = mapEvent;
exports.mapBanks = mapBanks;
const errors_js_1 = require("../../errors.js");
const money_js_1 = require("../../money.js");
// Paystack also reports in-flight states (ongoing, pending, processing, queued, send_otp...).
// Anything not listed here is still in flight, so it maps to pending, never to succeeded.
const STATUS_MAP = {
    success: 'succeeded',
    failed: 'failed',
    abandoned: 'abandoned',
    reversed: 'reversed',
};
const EVENT_MAP = {
    'charge.success': 'payment.succeeded',
    'charge.failed': 'payment.failed',
    'transfer.success': 'payout.succeeded',
    'transfer.failed': 'payout.failed',
    'transfer.reversed': 'payout.failed',
    'refund.processed': 'refund.processed',
};
function mapStatus(status) {
    return (status !== undefined && STATUS_MAP[status]) || 'pending';
}
function mapTransaction(data, raw) {
    const currency = readCurrency(data.currency);
    const status = mapStatus(data.status);
    const name = [data.customer?.first_name, data.customer?.last_name]
        .filter((part) => typeof part === 'string' && part.trim() !== '')
        .join(' ');
    return {
        reference: String(data.reference),
        providerReference: data.id === undefined || data.id === null ? null : String(data.id),
        provider: 'paystack',
        status,
        amount: (0, money_js_1.fromMinor)(data.amount, currency),
        fees: data.fees === undefined || data.fees === null ? null : (0, money_js_1.fromMinor)(data.fees, currency),
        channel: data.channel ?? null,
        paidAt: status === 'succeeded' ? readDate(data.paid_at ?? data.paidAt) : null,
        customer: { email: data.customer?.email ?? null, name: name === '' ? null : name },
        metadata: readMetadata(data.metadata),
        failureReason: status === 'failed' ? (data.gateway_response ?? 'failed') : null,
        raw: redact(raw),
    };
}
/**
 * `bodyDigest` names events whose data has no id (such as Paystack's `ping`), so every event
 * still gets a stable id for a webhook_events unique key.
 */
function mapEvent(body, bodyDigest) {
    const data = body.data ?? {};
    if (typeof body.event !== 'string' || body.event === '') {
        throw new errors_js_1.VinPayError('provider_error', 'Paystack webhook has no event name', {
            provider: 'paystack',
        });
    }
    const type = EVENT_MAP[body.event] ?? 'unknown';
    // The body carries no event id; the event name plus the object id identifies a delivery,
    // and stays the same when Paystack retries or resends it.
    const objectId = data.id ?? data.reference ?? data.transfer_code;
    const suffix = objectId === undefined || objectId === null ? bodyDigest : String(objectId);
    return {
        id: `${body.event}:${suffix}`,
        type,
        reference: typeof data.reference === 'string' ? data.reference : null,
        provider: 'paystack',
        occurredAt: readDate(data.paid_at ?? data.paidAt ?? data.updated_at ?? data.created_at),
        raw: redact(body),
    };
}
function mapBanks(banks) {
    return banks
        .filter((bank) => bank.active !== false && bank.is_deleted !== true)
        .map((bank) => ({ code: String(bank.code), name: String(bank.name) }));
}
function readCurrency(value) {
    if ((0, money_js_1.isCurrency)(value))
        return value;
    throw new errors_js_1.VinPayError('provider_error', `Paystack returned an unsupported currency: ${String(value)}`, {
        provider: 'paystack',
    });
}
function readDate(value) {
    if (typeof value !== 'string' || value === '')
        return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
/** Paystack returns metadata as an object, a JSON string or "". Only flat primitive values survive. */
function readMetadata(value) {
    let source = value;
    if (typeof source === 'string') {
        try {
            source = JSON.parse(source);
        }
        catch {
            return {};
        }
    }
    if (typeof source !== 'object' || source === null || Array.isArray(source))
        return {};
    const result = {};
    for (const [key, entry] of Object.entries(source)) {
        if (typeof entry === 'string' || typeof entry === 'boolean')
            result[key] = entry;
        else if (typeof entry === 'number' && Number.isFinite(entry))
            result[key] = entry;
    }
    return result;
}
/**
 * Removes `authorization_code`: together with the secret key it can charge the card again,
 * and `raw` tends to end up in logs.
 */
function redact(value) {
    if (Array.isArray(value))
        return value.map(redact);
    if (typeof value !== 'object' || value === null)
        return value;
    const copy = {};
    for (const [key, entry] of Object.entries(value)) {
        copy[key] = key === 'authorization_code' ? '[redacted]' : redact(entry);
    }
    return copy;
}
//# sourceMappingURL=mapping.js.map