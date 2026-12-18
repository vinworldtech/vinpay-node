import { createHmac } from 'node:crypto';
import { hmacHex, safeEqual } from '../../crypto.js';
import type { RawBody } from '../../types.js';

/** Signed with the webhook signing secret (whsec_). Format: `t=<unix>,v1=<key id>:<hex>[,v1=...]`. */
export const PAYSTACK_SIGNATURE_HEADER = 'paystack-signature';
/** Older scheme: HMAC of the body with the sk_ secret key, sent only while the account has one. */
export const LEGACY_SIGNATURE_HEADER = 'x-paystack-signature';
/** Paystack's documented replay window. Retries are re-signed with a fresh `t`. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

const HEX_SIGNATURE = /^[0-9a-f]{128}$/;
const DIGITS = /^[0-9]+$/;

interface SignatureEntry {
  readonly keyId: string;
  readonly hex: string;
}

interface ParsedSignature {
  readonly timestamp: number;
  readonly entries: readonly SignatureEntry[];
}

/**
 * Verifies a `Paystack-Signature` header and returns the key id that matched, or null.
 * Every v1 entry is checked because a rotation overlap carries one per secret.
 */
export function verifySignedWebhook(
  rawBody: RawBody,
  header: string,
  secrets: readonly string[],
  nowSeconds: number,
): string | null {
  const parsed = parseSignatureHeader(header);
  if (parsed === null) return null;
  if (Math.abs(nowSeconds - parsed.timestamp) > SIGNATURE_TOLERANCE_SECONDS) return null;

  for (const secret of secrets) {
    const expected = createHmac('sha512', secret)
      .update(`${parsed.timestamp}.`)
      .update(rawBody)
      .digest('hex');
    for (const entry of parsed.entries) {
      if (HEX_SIGNATURE.test(entry.hex) && safeEqual(entry.hex, expected)) return entry.keyId;
    }
  }
  return null;
}

export function verifyLegacyWebhook(rawBody: RawBody, header: string, secretKey: string): boolean {
  const signature = header.trim().toLowerCase();
  return HEX_SIGNATURE.test(signature) && safeEqual(signature, hmacHex('sha512', secretKey, rawBody));
}

function parseSignatureHeader(header: string): ParsedSignature | null {
  let timestamp: number | null = null;
  const entries: SignatureEntry[] = [];
  for (const part of header.split(',')) {
    const equals = part.indexOf('=');
    if (equals === -1) continue;
    const key = part.slice(0, equals).trim();
    const value = part.slice(equals + 1).trim();
    if (key === 't') {
      // A second t is ambiguous, so the whole header is refused rather than guessed at.
      if (timestamp !== null || !DIGITS.test(value)) return null;
      timestamp = Number(value);
    } else if (key === 'v1') {
      const colon = value.indexOf(':');
      if (colon !== -1) entries.push({ keyId: value.slice(0, colon), hex: value.slice(colon + 1) });
    }
  }
  return timestamp === null || entries.length === 0 ? null : { timestamp, entries };
}
