import type { VinPayEvent } from '../../events.js';
import type { Bank, Transaction, TransactionStatus } from '../../types.js';
import type { FlutterwaveBank, FlutterwaveTransaction, FlutterwaveWebhook } from './types.js';
export declare function mapStatus(status: string | undefined): TransactionStatus;
export declare function mapTransaction(data: FlutterwaveTransaction, raw: unknown): Transaction;
export declare function mapEvent(body: FlutterwaveWebhook, bodyDigest: string): VinPayEvent;
export declare function mapBanks(banks: readonly FlutterwaveBank[]): Bank[];
//# sourceMappingURL=mapping.d.ts.map