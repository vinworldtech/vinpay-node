"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hmacHex = hmacHex;
exports.safeEqual = safeEqual;
const node_crypto_1 = require("node:crypto");
function hmacHex(algorithm, key, data) {
    return (0, node_crypto_1.createHmac)(algorithm, key).update(data).digest('hex');
}
/** Constant-time string comparison for signatures. Only the length can leak. */
function safeEqual(a, b) {
    const left = Buffer.from(a, 'utf8');
    const right = Buffer.from(b, 'utf8');
    return left.length === right.length && (0, node_crypto_1.timingSafeEqual)(left, right);
}
//# sourceMappingURL=crypto.js.map