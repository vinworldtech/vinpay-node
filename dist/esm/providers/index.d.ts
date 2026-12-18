import type { VinPayConfig } from '../config.js';
import type { PaymentProvider } from '../types.js';
export declare function createProvider(config: VinPayConfig): PaymentProvider;
export { FlutterwaveProvider } from './flutterwave/adapter.js';
export { MonnifyProvider } from './monnify/adapter.js';
export { PaystackProvider } from './paystack/adapter.js';
//# sourceMappingURL=index.d.ts.map