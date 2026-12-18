import type { CreateCheckoutInput, RawBody } from './types.js';
export declare function assertReference(value: unknown, field?: string): asserts value is string;
export declare function assertCheckoutInput(input: unknown): asserts input is CreateCheckoutInput;
export declare function assertAccountLookup(accountNumber: unknown, bankCode: unknown): void;
export declare function assertRawBody(value: unknown): asserts value is RawBody;
//# sourceMappingURL=validation.d.ts.map