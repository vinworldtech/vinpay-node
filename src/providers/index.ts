import type { VinPayConfig } from '../config.js';
import { invalidInput } from '../errors.js';
import type { PaymentProvider } from '../types.js';
import { PaystackProvider } from './paystack/adapter.js';

const AVAILABLE = ['paystack'] as const;

export function createProvider(config: VinPayConfig): PaymentProvider {
  if (typeof config !== 'object' || config === null) {
    throw invalidInput('VinPay.create needs a config object');
  }
  switch (config.provider) {
    case 'paystack':
      return new PaystackProvider(config);
    default:
      throw invalidInput(
        `Unknown provider "${String((config as { provider?: unknown }).provider)}". ` +
          `This version supports: ${AVAILABLE.join(', ')}. Flutterwave and Monnify arrive in 0.3.`,
      );
  }
}

export { PaystackProvider } from './paystack/adapter.js';
