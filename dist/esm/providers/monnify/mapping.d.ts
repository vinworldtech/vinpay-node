import type { VinPayEvent } from '../../events.js';
import type { Bank, Transaction, TransactionStatus } from '../../types.js';
import type { MonnifyBank, MonnifyTransaction, MonnifyWebhook } from './types.js';
export declare function mapStatus(status: string | undefined): TransactionStatus;
export declare function mapTransaction(data: MonnifyTransaction, raw: unknown): Transaction;
export declare function mapEvent(body: MonnifyWebhook, bodyDigest: string): VinPayEvent;
export declare function mapBanks(banks: readonly MonnifyBank[]): Bank[];
/** Reads both Monnify date styles as Lagos time. */
export declare function readMonnifyDate(value: string | null | undefined): Date | null;
//# sourceMappingURL=mapping.d.ts.map