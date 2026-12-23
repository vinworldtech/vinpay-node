import { createHash } from 'node:crypto';
import type { MonnifyConfig } from '../../config.js';
import { hmacHex, safeEqual } from '../../crypto.js';
import { assertEnvironment, detectEnvironment } from '../../environment.js';
import { invalidInput, VinPayError } from '../../errors.js';
import type { VinPayEvent } from '../../events.js';
import { getHeader } from '../../headers.js';
import { HttpClient } from '../../http.js';
import { toMajorString } from '../../money.js';
import type {
  Bank,
  Checkout,
  CreateCheckoutInput,
  Environment,
  PaymentProvider,
  RawBody,
  ResolvedAccount,
  Transaction,
  WebhookHeaders,
} from '../../types.js';
import { mapBanks, mapEvent, mapTransaction } from './mapping.js';
import type {
  MonnifyAuthBody,
  MonnifyBank,
  MonnifyInitBody,
  MonnifyResolvedAccount,
  MonnifyResponse,
  MonnifyTransaction,
  MonnifyWebhook,
} from './types.js';

export const MONNIFY_BASE_URLS: Readonly<Record<Environment, string>> = {
  test: 'https://sandbox.monnify.com',
  live: 'https://api.monnify.com',
};
export const MONNIFY_SIGNATURE_HEADER = 'monnify-signature';
// Renew the access token a minute early, so a request never leaves with one about to expire.
const TOKEN_MARGIN_MS = 60_000;

interface CachedToken {
  readonly value: string;
  readonly expiresAt: number;
}

export class MonnifyProvider implements PaymentProvider {
  readonly name = 'monnify' as const;
  readonly environment: Environment;
  // `#` fields, unlike `private` ones, stay out of console.log and JSON.stringify.
  readonly #secretKey: string;
  private readonly contractCode: string;
  private readonly allowUnsignedTestWebhooks: boolean;
  private readonly http: HttpClient;
  private readonly authHttp: HttpClient;
  #token: CachedToken | null = null;
  #pendingLogin: Promise<string> | null = null;

  constructor(config: MonnifyConfig) {
    this.environment = detectEnvironment('monnify', config.apiKey);
    assertEnvironment('monnify', this.environment, config.expectEnvironment);
    if (typeof config.secretKey !== 'string' || config.secretKey.trim() === '') {
      throw new VinPayError('auth_failed', 'The Monnify secret key is missing or empty', {
        provider: 'monnify',
      });
    }
    if (typeof config.contractCode !== 'string' || config.contractCode.trim() === '') {
      throw invalidInput('contractCode is required: copy it from Developers > API Keys & Contracts');
    }
    this.allowUnsignedTestWebhooks = config.allowUnsignedTestWebhooks === true;
    if (this.allowUnsignedTestWebhooks && this.environment === 'live') {
      throw invalidInput('allowUnsignedTestWebhooks only works with a test key (MK_TEST_...)');
    }
    this.#secretKey = config.secretKey.trim();
    this.contractCode = config.contractCode.trim();

    const apiKey = config.apiKey.trim();
    const shared = {
      provider: 'monnify' as const,
      baseUrl: config.baseUrl ?? MONNIFY_BASE_URLS[this.environment],
      ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
      ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
    };
    const basic = Buffer.from(`${apiKey}:${this.#secretKey}`, 'utf8').toString('base64');
    this.authHttp = new HttpClient({ ...shared, authHeaders: () => ({ Authorization: `Basic ${basic}` }) });
    this.http = new HttpClient({
      ...shared,
      authHeaders: async () => ({ Authorization: `Bearer ${await this.accessToken()}` }),
    });
  }

  async createCheckout(input: CreateCheckoutInput): Promise<Checkout> {
    const response = await this.withFreshToken(() =>
      this.http.post<MonnifyResponse<MonnifyInitBody>>('/api/v1/merchant/transactions/init-transaction', {
        amount: nairaNumber(input.amount.minor, input.amount.currency),
        customerName: input.customer.name ?? input.customer.email,
        customerEmail: input.customer.email,
        paymentReference: input.reference,
        paymentDescription: input.description ?? `Payment ${input.reference}`,
        currencyCode: input.amount.currency,
        contractCode: this.contractCode,
        redirectUrl: input.callbackUrl,
        ...(input.metadata === undefined ? {} : { metaData: input.metadata }),
      }),
    ).catch((error: unknown) => {
      throw duplicateIfReused(error);
    });
    const body = expectBody(response, 'initialize');
    // Monnify asks merchants to check the echo: a tampered request could change what is charged.
    if (body.paymentReference !== input.reference) {
      throw new VinPayError(
        'provider_error',
        `Monnify returned reference "${body.paymentReference}" for checkout "${input.reference}"`,
        { provider: 'monnify' },
      );
    }
    return {
      paymentUrl: body.checkoutUrl,
      reference: body.paymentReference,
      providerReference: body.transactionReference,
    };
  }

  async verifyTransaction(reference: string): Promise<Transaction> {
    const response = await this.withFreshToken(() =>
      this.http.get<MonnifyResponse<MonnifyTransaction>>('/api/v2/merchant/transactions/query', {
        paymentReference: reference,
      }),
    ).catch((error: unknown) => {
      throw notFoundIf(error, /not found|could not find|does not exist|invalid (payment )?reference/i);
    });
    return mapTransaction(expectBody(response, 'transaction query'), response);
  }

  async parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent> {
    this.verifyWebhook(rawBody, headers);
    return mapEvent(parseJson(rawBody), createHash('sha256').update(rawBody).digest('hex').slice(0, 24));
  }

  /** `monnify-signature` is the HMAC-SHA512 of the raw body, keyed with the secret key. */
  private verifyWebhook(rawBody: RawBody, headers: WebhookHeaders): void {
    const signature = getHeader(headers, MONNIFY_SIGNATURE_HEADER);
    if (signature === undefined) {
      if (this.allowUnsignedTestWebhooks) return;
      throw new VinPayError(
        'invalid_signature',
        this.environment === 'test'
          ? 'monnify-signature header is missing. Monnify does not sign sandbox webhooks: set ' +
              'allowUnsignedTestWebhooks and confirm each payment with transactions.verify'
          : 'monnify-signature header is missing',
        { provider: 'monnify' },
      );
    }
    const expected = hmacHex('sha512', this.#secretKey, rawBody);
    if (!safeEqual(expected, signature.trim().toLowerCase())) {
      throw new VinPayError('invalid_signature', 'monnify-signature does not match', { provider: 'monnify' });
    }
  }

  async listBanks(): Promise<readonly Bank[]> {
    const response = await this.withFreshToken(() =>
      this.http.get<MonnifyResponse<MonnifyBank[]>>('/api/v1/banks'),
    );
    return mapBanks(expectBody(response, 'bank list'));
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const response = await this.withFreshToken(() =>
      this.http.get<MonnifyResponse<MonnifyResolvedAccount>>('/api/v2/disbursements/account/validate', {
        accountNumber,
        bankCode,
      }),
    ).catch((error: unknown) => {
      throw notFoundIf(error, /invalid|could not|not found|unable to validate/i);
    });
    const body = expectBody(response, 'account validation');
    return { accountNumber: body.accountNumber, accountName: body.accountName, bankCode };
  }

  /** Repeats a call once with a new token when Monnify rejects a cached one (revoked or expired early). */
  private async withFreshToken<T>(call: () => Promise<T>): Promise<T> {
    const hadToken = this.#token !== null;
    try {
      return await call();
    } catch (error) {
      if (!hadToken || !(error instanceof VinPayError) || error.status !== 401) throw error;
      this.#token = null;
      return call();
    }
  }

  private accessToken(): Promise<string> {
    if (this.#token !== null && Date.now() < this.#token.expiresAt) {
      return Promise.resolve(this.#token.value);
    }
    // Requests that arrive while a login is running share it instead of logging in again.
    this.#pendingLogin ??= this.login().finally(() => {
      this.#pendingLogin = null;
    });
    return this.#pendingLogin;
  }

  private async login(): Promise<string> {
    const response = await this.authHttp.post<MonnifyResponse<MonnifyAuthBody>>('/api/v1/auth/login', undefined);
    const body = expectBody(response, 'login');
    if (typeof body.accessToken !== 'string' || body.accessToken === '') {
      throw new VinPayError('auth_failed', 'Monnify login returned no access token', { provider: 'monnify' });
    }
    const lifetimeMs = Math.max(0, Number(body.expiresIn) * 1000 - TOKEN_MARGIN_MS);
    this.#token = { value: body.accessToken, expiresAt: Date.now() + lifetimeMs };
    return body.accessToken;
  }
}

/**
 * Monnify takes naira as a JSON number. Built from the exact decimal string, so the number is
 * the nearest double to a 2-decimal value and serialises back to that same value.
 */
function nairaNumber(minor: bigint, currency: 'NGN'): number {
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw invalidInput('amount is too large to send to Monnify');
  }
  return Number(toMajorString({ minor, currency }));
}

function expectBody<T>(response: MonnifyResponse<T>, operation: string): T {
  if (response.requestSuccessful !== true || response.responseBody === undefined || response.responseBody === null) {
    throw new VinPayError(
      'provider_error',
      `Monnify ${operation} failed: ${response.responseMessage ?? 'no data returned'}`,
      { provider: 'monnify' },
    );
  }
  return response.responseBody;
}

function parseJson(rawBody: RawBody): MonnifyWebhook {
  const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
  try {
    return JSON.parse(text) as MonnifyWebhook;
  } catch (cause) {
    throw new VinPayError('provider_error', 'Monnify webhook body is not JSON', { provider: 'monnify', cause });
  }
}

function duplicateIfReused(error: unknown): unknown {
  if (
    error instanceof VinPayError &&
    error.code === 'provider_error' &&
    /duplicate|already (been )?(used|exists)/i.test(error.message)
  ) {
    return new VinPayError('duplicate_reference', error.message, {
      provider: 'monnify',
      ...(error.status === undefined ? {} : { status: error.status }),
      cause: error,
    });
  }
  return error;
}

/** Monnify reports some lookups that find nothing as a 400 or 422 with a message. */
function notFoundIf(error: unknown, pattern: RegExp): unknown {
  if (
    error instanceof VinPayError &&
    error.code === 'provider_error' &&
    (error.status === 400 || error.status === 422) &&
    pattern.test(error.message)
  ) {
    return new VinPayError('not_found', error.message, { provider: 'monnify', status: error.status, cause: error });
  }
  return error;
}
