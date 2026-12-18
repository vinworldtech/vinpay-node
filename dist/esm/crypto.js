import { createHmac, timingSafeEqual } from 'node:crypto';
export function hmacHex(algorithm, key, data) {
    return createHmac(algorithm, key).update(data).digest('hex');
}
/** Constant-time string comparison for signatures. Only the length can leak. */
export function safeEqual(a, b) {
    const left = Buffer.from(a, 'utf8');
    const right = Buffer.from(b, 'utf8');
    return left.length === right.length && timingSafeEqual(left, right);
}
//# sourceMappingURL=crypto.js.map