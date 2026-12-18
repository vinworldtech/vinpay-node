/** Envelope Monnify wraps every API response in. */
export interface MonnifyResponse<T> {
    readonly requestSuccessful: boolean;
    readonly responseMessage?: string;
    readonly responseCode?: string | number;
    readonly responseBody?: T | null;
}
export interface MonnifyAuthBody {
    readonly accessToken: string;
    /** Seconds until the token expires. */
    readonly expiresIn: number;
}
export interface MonnifyInitBody {
    readonly transactionReference: string;
    readonly paymentReference: string;
    readonly checkoutUrl: string;
}
/** Amounts are in naira, sent as a number or a decimal string ("100.00"). */
export type MonnifyAmount = number | string;
export interface MonnifyTransaction {
    readonly transactionReference?: string | null;
    readonly paymentReference: string;
    readonly amountPaid?: MonnifyAmount | null;
    readonly totalPayable?: MonnifyAmount | null;
    readonly settlementAmount?: MonnifyAmount | null;
    /** "25/07/2022 11:20:20 AM" from the API, "2021-11-17 11:28:42.615" in webhooks; Lagos time. */
    readonly paidOn?: string | null;
    readonly paymentStatus?: string;
    readonly paymentDescription?: string | null;
    readonly currency?: string;
    readonly currencyCode?: string;
    readonly paymentMethod?: string | null;
    readonly customer?: {
        readonly email?: string | null;
        readonly name?: string | null;
    } | null;
    readonly metaData?: unknown;
}
export interface MonnifyBank {
    readonly code: string;
    readonly name: string;
}
export interface MonnifyResolvedAccount {
    readonly accountNumber: string;
    readonly accountName: string;
    readonly bankCode: string;
}
export interface MonnifyWebhook {
    readonly eventType?: string;
    readonly eventData?: {
        readonly transactionReference?: string;
        readonly paymentReference?: string;
        /** Disbursements and refunds carry the merchant's reference here. */
        readonly reference?: string;
        readonly refundReference?: string;
        readonly paidOn?: string;
        readonly completedOn?: string;
        readonly createdOn?: string;
        readonly [key: string]: unknown;
    };
}
//# sourceMappingURL=types.d.ts.map