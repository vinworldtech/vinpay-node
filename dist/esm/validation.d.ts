import type { CreateCheckoutInput, RawBody } from './types.js';
export declare function assertReference(value: unknown, field?: string): asserts value is string;
/** For verify: your own references plus provider-generated ones that contain "|". */
export declare function assertLookupReference(value: unknown, field?: string): asserts value is string;
export declare function assertCheckoutInput(input: unknown): asserts input is CreateCheckoutInput;
export declare function assertAccountLookup(accountNumber: unknown, bankCode: unknown): void;
export declare function assertRawBody(value: unknown): asserts value is RawBody;
/** Your key travels on every request, so the API host must be encrypted too. */
export declare function assertBaseUrl(value: string): void;
//# sourceMappingURL=validation.d.ts.map