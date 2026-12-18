"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SIGNATURE_TOLERANCE_SECONDS = exports.LEGACY_SIGNATURE_HEADER = exports.PAYSTACK_SIGNATURE_HEADER = void 0;
exports.verifySignedWebhook = verifySignedWebhook;
exports.verifyLegacyWebhook = verifyLegacyWebhook;
const node_crypto_1 = require("node:crypto");
const crypto_js_1 = require("../../crypto.js");
/** Signed with the webhook signing secret (whsec_). Format: `t=<unix>,v1=<key id>:<hex>[,v1=...]`. */
exports.PAYSTACK_SIGNATURE_HEADER = 'paystack-signature';
/** Older scheme: HMAC of the body with the sk_ secret key, sent only while the account has one. */
exports.LEGACY_SIGNATURE_HEADER = 'x-paystack-signature';
/** Paystack's documented replay window. Retries are re-signed with a fresh `t`. */
exports.SIGNATURE_TOLERANCE_SECONDS = 300;
const HEX_SIGNATURE = /^[0-9a-f]{128}$/;
const DIGITS = /^[0-9]+$/;
/**
 * Verifies a `Paystack-Signature` header and returns the key id that matched, or null.
 * Every v1 entry is checked because a rotation overlap carries one per secret.
 */
function verifySignedWebhook(rawBody, header, secrets, nowSeconds) {
    const parsed = parseSignatureHeader(header);
    if (parsed === null)
        return null;
    if (Math.abs(nowSeconds - parsed.timestamp) > exports.SIGNATURE_TOLERANCE_SECONDS)
        return null;
    for (const secret of secrets) {
        const expected = (0, node_crypto_1.createHmac)('sha512', secret)
            .update(`${parsed.timestamp}.`)
            .update(rawBody)
            .digest('hex');
        for (const entry of parsed.entries) {
            if (HEX_SIGNATURE.test(entry.hex) && (0, crypto_js_1.safeEqual)(entry.hex, expected))
                return entry.keyId;
        }
    }
    return null;
}
function verifyLegacyWebhook(rawBody, header, secretKey) {
    const signature = header.trim().toLowerCase();
    return HEX_SIGNATURE.test(signature) && (0, crypto_js_1.safeEqual)(signature, (0, crypto_js_1.hmacHex)('sha512', secretKey, rawBody));
}
function parseSignatureHeader(header) {
    let timestamp = null;
    const entries = [];
    for (const part of header.split(',')) {
        const equals = part.indexOf('=');
        if (equals === -1)
            continue;
        const key = part.slice(0, equals).trim();
        const value = part.slice(equals + 1).trim();
        if (key === 't') {
            // A second t is ambiguous, so the whole header is refused rather than guessed at.
            if (timestamp !== null || !DIGITS.test(value))
                return null;
            timestamp = Number(value);
        }
        else if (key === 'v1') {
            const colon = value.indexOf(':');
            if (colon !== -1)
                entries.push({ keyId: value.slice(0, colon), hex: value.slice(colon + 1) });
        }
    }
    return timestamp === null || entries.length === 0 ? null : { timestamp, entries };
}
//# sourceMappingURL=signature.js.map