/** Envelope Flutterwave wraps every v3 response in. */
export interface FlutterwaveResponse<T> {
    readonly status: 'success' | 'error' | string;
    readonly message?: string;
    readonly data?: T | null;
}
export interface FlutterwavePaymentLink {
    readonly link: string;
}
/** Amounts are in naira (major units), as JSON numbers. */
export interface FlutterwaveTransaction {
    readonly id?: number | null;
    readonly tx_ref: string;
    readonly flw_ref?: string | null;
    readonly amount: number | string;
    readonly charged_amount?: number | string | null;
    readonly app_fee?: number | string | null;
    readonly amount_settled?: number | string | null;
    readonly currency?: string;
    readonly status?: string;
    readonly payment_type?: string | null;
    readonly processor_response?: string | null;
    readonly created_at?: string | null;
    readonly meta?: unknown;
    readonly customer?: {
        readonly email?: string | null;
        readonly name?: string | null;
    } | null;
}
export interface FlutterwaveBank {
    readonly id?: number;
    readonly code: string;
    readonly name: string;
}
export interface FlutterwaveResolvedAccount {
    readonly account_number: string;
    readonly account_name: string;
}
export interface FlutterwaveWebhook {
    readonly event?: string;
    readonly data?: {
        readonly id?: number | string;
        readonly tx_ref?: string;
        /** Transfers carry your reference here. */
        readonly reference?: string;
        readonly status?: string;
        readonly created_at?: string;
        readonly [key: string]: unknown;
    };
}
//# sourceMappingURL=types.d.ts.map