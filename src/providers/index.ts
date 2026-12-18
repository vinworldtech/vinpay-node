import type { VinPayConfig } from '../config.js';
import { invalidInput } from '../errors.js';
import type { PaymentProvider } from '../types.js';
import { MonnifyProvider } from './monnify/adapter.js';
import { PaystackProvider } from './paystack/adapter.js';

const AVAILABLE = ['paystack', 'monnify'] as const;

export function createProvider(config: VinPayConfig): PaymentProvider {
  if (typeof config !== 'object' || config === null) {
    throw invalidInput('VinPay.create needs a config object');
  }
  switch (config.provider) {
    case 'paystack':
      return new PaystackProvider(config);
    case 'monnify':
      return new MonnifyProvider(config);
    default:
      throw invalidInput(
        `Unknown provider "${String((config as { provider?: unknown }).provider)}". ` +
          `This version supports: ${AVAILABLE.join(', ')}. Flutterwave arrives in a later release.`,
      );
  }
}

export { MonnifyProvider } from './monnify/adapter.js';
export { PaystackProvider } from './paystack/adapter.js';
