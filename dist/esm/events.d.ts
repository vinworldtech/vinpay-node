import type { ProviderId } from './types.js';
export declare const VINPAY_EVENT_TYPES: readonly ["payment.succeeded", "payment.failed", "payout.succeeded", "payout.failed", "refund.processed", "unknown"];
export type VinPayEventType = (typeof VINPAY_EVENT_TYPES)[number];
export interface VinPayEvent {
    /** The provider's event or transaction id. Store events under a unique key of provider + id. */
    readonly id: string;
    readonly type: VinPayEventType;
    /** Your payment reference, when the event carries one. */
    readonly reference: string | null;
    readonly provider: ProviderId;
    readonly occurredAt: Date | null;
    /** The parsed webhook body, kept so `unknown` events lose nothing. */
    readonly raw: unknown;
}
//# sourceMappingURL=events.d.ts.map