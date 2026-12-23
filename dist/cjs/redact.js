"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactKey = redactKey;
/**
 * A copy with every `secretKey` value hidden. With your keys a card token can charge the card
 * again, and `raw` tends to end up in logs.
 */
function redactKey(value, secretKey) {
    if (Array.isArray(value))
        return value.map((entry) => redactKey(entry, secretKey));
    if (typeof value !== 'object' || value === null)
        return value;
    const copy = {};
    for (const [key, entry] of Object.entries(value)) {
        copy[key] = key === secretKey && entry !== null ? '[redacted]' : redactKey(entry, secretKey);
    }
    return copy;
}
//# sourceMappingURL=redact.js.map