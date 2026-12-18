import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RawBody } from './types.js';

export function hmacHex(algorithm: 'sha256' | 'sha512', key: string, data: RawBody): string {
  return createHmac(algorithm, key).update(data).digest('hex');
}

/** Constant-time string comparison for signatures. Only the length can leak. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}
