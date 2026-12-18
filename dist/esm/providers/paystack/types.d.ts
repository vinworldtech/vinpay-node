/** Envelope Paystack wraps every API response in. */
export interface PaystackResponse<T> {
    readonly status: boolean;
    readonly message?: string;
    readonly data: T;
    readonly meta?: {
        readonly next?: string | null;
    };
}
export interface PaystackInitializeData {
    readonly authorization_url: string;
    readonly access_code?: string;
    readonly reference: string;
}
export interface PaystackTransaction {
    readonly id?: number | string | null;
    readonly status?: string;
    readonly reference: string;
    /** Kobo. */
    readonly amount: number | string;
    readonly fees?: number | string | null;
    readonly currency?: string;
    readonly channel?: string | null;
    readonly paid_at?: string | null;
    readonly paidAt?: string | null;
    readonly gateway_response?: string | null;
    readonly metadata?: unknown;
    readonly customer?: {
        readonly email?: string | null;
        readonly first_name?: string | null;
        readonly last_name?: string | null;
    } | null;
}
export interface PaystackBank {
    readonly name: string;
    readonly code: string;
    readonly active?: boolean;
    readonly is_deleted?: boolean | null;
}
export interface PaystackResolvedAccount {
    readonly account_number: string;
    readonly account_name: string;
}
export interface PaystackWebhook {
    readonly event?: string;
    readonly data?: {
        readonly id?: number | string | null;
        readonly reference?: string;
        readonly transfer_code?: string;
        readonly paid_at?: string | null;
        readonly paidAt?: string | null;
        readonly updated_at?: string | null;
        readonly created_at?: string | null;
    };
}
//# sourceMappingURL=types.d.ts.map