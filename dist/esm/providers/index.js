import { invalidInput } from '../errors.js';
import { FlutterwaveProvider } from './flutterwave/adapter.js';
import { MonnifyProvider } from './monnify/adapter.js';
import { PaystackProvider } from './paystack/adapter.js';
const AVAILABLE = ['paystack', 'monnify', 'flutterwave'];
export function createProvider(config) {
    if (typeof config !== 'object' || config === null) {
        throw invalidInput('VinPay.create needs a config object');
    }
    switch (config.provider) {
        case 'paystack':
            return new PaystackProvider(config);
        case 'monnify':
            return new MonnifyProvider(config);
        case 'flutterwave':
            return new FlutterwaveProvider(config);
        default:
            throw invalidInput(`Unknown provider "${String(config.provider)}". ` +
                `This version supports: ${AVAILABLE.join(', ')}.`);
    }
}
export { FlutterwaveProvider } from './flutterwave/adapter.js';
export { MonnifyProvider } from './monnify/adapter.js';
export { PaystackProvider } from './paystack/adapter.js';
//# sourceMappingURL=index.js.map