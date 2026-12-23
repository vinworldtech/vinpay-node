import { createHash } from 'node:crypto';
import type { FlutterwaveConfig } from '../../config.js';
import { safeEqual } from '../../crypto.js';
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
  FlutterwaveBank,
  FlutterwavePaymentLink,
  FlutterwaveResolvedAccount,
  FlutterwaveResponse,
  FlutterwaveTransaction,
  FlutterwaveWebhook,
} from './types.js';

// The same host serves test and live; the key decides which one a request lands in.
export const FLUTTERWAVE_BASE_URL = 'https://api.flutterwave.com';
export const FLUTTERWAVE_SIGNATURE_HEADER = 'verif-hash';

export class FlutterwaveProvider implements PaymentProvider {
  readonly name = 'flutterwave' as const;
  readonly environment: Environment;
  // A `#` field, unlike a `private` one, stays out of console.log and JSON.stringify.
  readonly #webhookSecretHash: string | null;
  private readonly http: HttpClient;

  constructor(config: FlutterwaveConfig) {
    this.environment = detectEnvironment('flutterwave', config.secretKey);
    assertEnvironment('flutterwave', this.environment, config.expectEnvironment);
    if (config.webhookSecretHash !== undefined && (typeof config.webhookSecretHash !== 'string' || config.webhookSecretHash.trim() === '')) {
      throw invalidInput('webhookSecretHash must be the non-empty secret hash set under Settings > Webhooks');
    }
    this.#webhookSecretHash = config.webhookSecretHash?.trim() ?? null;
    const secretKey = config.secretKey.trim();
    this.http = new HttpClient({
      provider: 'flutterwave',
      baseUrl: config.baseUrl ?? FLUTTERWAVE_BASE_URL,
      authHeaders: () => ({ Authorization: `Bearer ${secretKey}` }),
      ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
      ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
    });
  }

  async createCheckout(input: CreateCheckoutInput): Promise<Checkout> {
    if (input.amount.minor > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw invalidInput('amount is too large to send to Flutterwave');
    }
    const response = await this.http
      .post<FlutterwaveResponse<FlutterwavePaymentLink>>('/v3/payments', {
        tx_ref: input.reference,
        // Naira as a JSON number, built from the exact decimal string.
        amount: Number(toMajorString(input.amount)),
        currency: input.amount.currency,
        redirect_url: input.callbackUrl,
        customer: {
          email: input.customer.email,
          ...(input.customer.name === undefined ? {} : { name: input.customer.name }),
          ...(input.customer.phone === undefined ? {} : { phonenumber: input.customer.phone }),
        },
        ...(input.description === undefined ? {} : { customizations: { description: input.description } }),
        ...(input.metadata === undefined ? {} : { meta: input.metadata }),
      })
      .catch((error: unknown) => {
        throw duplicateIfReused(error);
      });
    const data = expectData(response, 'payment link');
    if (typeof data.link !== 'string' || data.link === '') {
      throw new VinPayError('provider_error', 'Flutterwave returned no payment link', { provider: 'flutterwave' });
    }
    // Flutterwave creates its transaction id only once the payer starts paying.
    return { paymentUrl: data.link, reference: input.reference, providerReference: null };
  }

  async verifyTransaction(reference: string): Promise<Transaction> {
    const response = await this.http
      .get<FlutterwaveResponse<FlutterwaveTransaction>>('/v3/transactions/verify_by_reference', { tx_ref: reference })
      .catch((error: unknown) => {
        throw notFoundIf(error, /no transaction was found|not found/i);
      });
    return mapTransaction(expectData(response, 'verify'), response);
  }

  /** Flutterwave sends your secret hash back unchanged in `verif-hash`; there is no HMAC. */
  async parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent> {
    if (this.#webhookSecretHash === null) {
      throw invalidInput(
        'Set webhookSecretHash to verify Flutterwave webhooks: choose a secret hash under ' +
          'Settings > Webhooks and pass the same value here',
      );
    }
    const signature = getHeader(headers, FLUTTERWAVE_SIGNATURE_HEADER);
    if (signature === undefined || !safeEqual(signature, this.#webhookSecretHash)) {
      throw new VinPayError('invalid_signature', 'verif-hash is missing or does not match', {
        provider: 'flutterwave',
      });
    }
    return mapEvent(parseJson(rawBody), createHash('sha256').update(rawBody).digest('hex').slice(0, 24));
  }

  async listBanks(): Promise<readonly Bank[]> {
    const response = await this.http.get<FlutterwaveResponse<FlutterwaveBank[]>>('/v3/banks/NG');
    return mapBanks(expectData(response, 'bank list'));
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    // A POST, but it only reads: no retry is needed to keep it safe.
    const response = await this.http
      .post<FlutterwaveResponse<FlutterwaveResolvedAccount>>('/v3/accounts/resolve', {
        account_number: accountNumber,
        account_bank: bankCode,
      })
      .catch((error: unknown) => {
        throw notFoundIf(error, /could not be validated|invalid account|not found|unable to resolve/i);
      });
    const data = expectData(response, 'account resolve');
    return { accountNumber: data.account_number, accountName: data.account_name, bankCode };
  }
}

function expectData<T>(response: FlutterwaveResponse<T>, operation: string): T {
  if (response.status !== 'success' || response.data === undefined || response.data === null) {
    throw new VinPayError(
      'provider_error',
      `Flutterwave ${operation} failed: ${response.message ?? 'no data returned'}`,
      { provider: 'flutterwave' },
    );
  }
  return response.data;
}

function parseJson(rawBody: RawBody): FlutterwaveWebhook {
  const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
  try {
    return JSON.parse(text) as FlutterwaveWebhook;
  } catch (cause) {
    throw new VinPayError('provider_error', 'Flutterwave webhook body is not JSON', { provider: 'flutterwave', cause });
  }
}

function duplicateIfReused(error: unknown): unknown {
  if (error instanceof VinPayError && error.code === 'provider_error' && /duplicate|already (been )?used|tx_ref.*(exist|used)/i.test(error.message)) {
    return new VinPayError('duplicate_reference', error.message, {
      provider: 'flutterwave',
      ...(error.status === undefined ? {} : { status: error.status }),
      cause: error,
    });
  }
  return error;
}

/** Flutterwave reports lookups that find nothing as a 400 with a message. */
function notFoundIf(error: unknown, pattern: RegExp): unknown {
  if (
    error instanceof VinPayError &&
    error.code === 'provider_error' &&
    (error.status === 400 || error.status === 422) &&
    pattern.test(error.message)
  ) {
    return new VinPayError('not_found', error.message, { provider: 'flutterwave', status: error.status, cause: error });
  }
  return error;
}
