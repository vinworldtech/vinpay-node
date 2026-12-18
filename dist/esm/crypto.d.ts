import type { RawBody } from './types.js';
export declare function hmacHex(algorithm: 'sha256' | 'sha512', key: string, data: RawBody): string;
/** Constant-time string comparison for signatures. Only the length can leak. */
export declare function safeEqual(a: string, b: string): boolean;
//# sourceMappingURL=crypto.d.ts.map