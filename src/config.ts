import type { FetchLike } from './http.js';
import type { Environment } from './types.js';

export interface CommonConfig {
  /**
   * Optional deployment guard. The environment always comes from the key; this only makes
   * `VinPay.create` refuse to start when the key is for the other environment.
   */
  readonly expectEnvironment?: Environment;
  /** Per-request timeout in milliseconds. Default 12000. */
  readonly timeoutMs?: number;
  /** Custom fetch, for proxies or tests. Defaults to the global fetch. */
  readonly fetch?: FetchLike;
}

export interface PaystackConfig extends CommonConfig {
  readonly provider: 'paystack';
  /** `sk_test_...` for the sandbox or `sk_live_...` for production. */
  readonly secretKey: string;
  /** Override the API host, for example to route through a proxy. */
  readonly baseUrl?: string;
}

export type VinPayConfig = PaystackConfig;
