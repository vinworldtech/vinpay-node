export declare const SUPPORTED_CURRENCIES: readonly ["NGN"];
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];
export interface Money {
    /** Amount in minor units (kobo for NGN). Always a bigint, never a float. */
    readonly minor: bigint;
    readonly currency: Currency;
}
export declare function isCurrency(value: unknown): value is Currency;
export declare function money(minor: bigint, currency?: Currency): Money;
/** Accepts zero (a fee can be zero). Checkout amounts are checked for > 0 separately. */
export declare function assertMoney(value: unknown, field?: string): asserts value is Money;
/** 1250050n NGN -> "12500.50", the format Flutterwave and Monnify expect. */
export declare function toMajorString(value: Money): string;
/**
 * Reads a major-unit amount from a provider ("12500.5" or 12500.5) without floating-point
 * arithmetic. Extra decimal places are accepted only when they are zeros.
 */
export declare function fromMajor(value: string | number, currency: Currency): Money;
/** Reads a minor-unit amount from a provider (Paystack sends kobo as an integer). */
export declare function fromMinor(value: string | number | bigint, currency: Currency): Money;
//# sourceMappingURL=money.d.ts.map