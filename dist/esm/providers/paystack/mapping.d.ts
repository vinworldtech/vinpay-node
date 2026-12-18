import type { VinPayEvent } from '../../events.js';
import type { Bank, Transaction, TransactionStatus } from '../../types.js';
import type { PaystackBank, PaystackTransaction, PaystackWebhook } from './types.js';
export declare function mapStatus(status: string | undefined): TransactionStatus;
export declare function mapTransaction(data: PaystackTransaction, raw: unknown): Transaction;
/**
 * `bodyDigest` names events whose data has no id (such as Paystack's `ping`), so every event
 * still gets a stable id for a webhook_events unique key.
 */
export declare function mapEvent(body: PaystackWebhook, bodyDigest: string): VinPayEvent;
export declare function mapBanks(banks: readonly PaystackBank[]): Bank[];
//# sourceMappingURL=mapping.d.ts.map