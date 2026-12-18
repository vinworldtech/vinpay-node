import type { Environment, ProviderName } from './types.js';
export declare function detectEnvironment(provider: ProviderName, key: unknown): Environment;
/**
 * Optional guard for deployments: with `expected: 'live'`, a test key that reached
 * production stops the app at start-up instead of quietly taking sandbox payments.
 */
export declare function assertEnvironment(provider: ProviderName, actual: Environment, expected: Environment | undefined): void;
//# sourceMappingURL=environment.d.ts.map