import { createHash } from 'node:crypto';
import type { PaystackConfig } from '../../config.js';
import { assertEnvironment, detectEnvironment } from '../../environment.js';
import { invalidInput, VinPayError } from '../../errors.js';
import type { VinPayEvent } from '../../events.js';
import { getHeader } from '../../headers.js';
import { HttpClient } from '../../http.js';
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
import {
  LEGACY_SIGNATURE_HEADER,
  PAYSTACK_SIGNATURE_HEADER,
  verifyLegacyWebhook,
  verifySignedWebhook,
} from './signature.js';
import type {
  PaystackBank,
  PaystackInitializeData,
  PaystackResolvedAccount,
  PaystackResponse,
  PaystackTransaction,
  PaystackWebhook,
} from './types.js';

export const PAYSTACK_BASE_URL = 'https://api.paystack.co';
// Paystack caps perPage at 100; a few pages cover every Nigerian bank and MFB.
const BANK_PAGE_SIZE = 100;
const MAX_BANK_PAGES = 20;
const WEBHOOK_SECRET_PREFIX = 'whsec_';

export class PaystackProvider implements PaymentProvider {
  readonly name = 'paystack' as const;
  readonly environment: Environment;
  // `#` fields, unlike `private` ones, stay out of console.log and JSON.stringify.
  readonly #apiKey: string;
  readonly #webhookSecrets: readonly string[];
  private readonly now: () => number;
  private readonly http: HttpClient;

  constructor(config: PaystackConfig) {
    this.environment = detectEnvironment('paystack', config.apiKey);
    assertEnvironment('paystack', this.environment, config.expectEnvironment);
    this.#apiKey = config.apiKey.trim();
    this.#webhookSecrets = readWebhookSecrets(config.webhookSecret);
    this.now = config.now ?? (() => Math.floor(Date.now() / 1000));
    this.http = new HttpClient({
      provider: 'paystack',
      baseUrl: config.baseUrl ?? PAYSTACK_BASE_URL,
      authHeaders: () => ({ Authorization: `Bearer ${this.#apiKey}` }),
      ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
      ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
    });
  }

  async createCheckout(input: CreateCheckoutInput): Promise<Checkout> {
    const metadata = {
      ...input.metadata,
      ...(input.customer.name === undefined ? {} : { customer_name: input.customer.name }),
      ...(input.description === undefined ? {} : { description: input.description }),
    };
    const response = await this.http
      .post<PaystackResponse<PaystackInitializeData>>('/transaction/initialize', {
        email: input.customer.email,
        // Sent as a string of kobo: Paystack accepts it, and a bigint never passes through a float.
        amount: input.amount.minor.toString(),
        currency: input.amount.currency,
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata,
      })
      .catch((error: unknown) => {
        throw duplicateIfReused(error);
      });
    const data = expectData(response, 'initialize');
    return {
      paymentUrl: data.authorization_url,
      reference: data.reference,
      providerReference: data.access_code ?? null,
    };
  }

  async verifyTransaction(reference: string): Promise<Transaction> {
    const response = await this.http
      .get<PaystackResponse<PaystackTransaction>>(`/transaction/verify/${encodeURIComponent(reference)}`)
      .catch((error: unknown) => {
        throw notFoundIf(error, /reference not found|transaction not found/i);
      });
    return mapTransaction(expectData(response, 'verify'), response);
  }

  async parseWebhook(rawBody: RawBody, headers: WebhookHeaders): Promise<VinPayEvent> {
    this.verifyWebhook(rawBody, headers);
    return mapEvent(parseJson(rawBody), createHash('sha256').update(rawBody).digest('hex').slice(0, 24));
  }

  /**
   * With a signing secret configured, only `Paystack-Signature` is accepted. Without one, the
   * older `x-paystack-signature` check works only for an sk_ secret key: restricted keys
   * cannot verify webhooks.
   */
  private verifyWebhook(rawBody: RawBody, headers: WebhookHeaders): void {
    if (this.#webhookSecrets.length > 0) {
      const header = getHeader(headers, PAYSTACK_SIGNATURE_HEADER);
      if (header === undefined) {
        throw signatureError(
          'Paystack-Signature header is missing. If your events do not carry it yet, the signing ' +
            'secret for this mode is not active on the dashboard',
        );
      }
      if (verifySignedWebhook(rawBody, header, this.#webhookSecrets, this.now()) === null) {
        throw signatureError('Paystack-Signature does not match, or is outside the 300-second window');
      }
      return;
    }
    if (!this.#apiKey.startsWith('sk_')) {
      throw invalidInput(
        'Set webhookSecret (whsec_...) to verify Paystack webhooks: restricted keys cannot ' +
          'check webhook signatures. Find it under Developers > API configuration',
      );
    }
    const legacy = getHeader(headers, LEGACY_SIGNATURE_HEADER);
    if (legacy === undefined || !verifyLegacyWebhook(rawBody, legacy, this.#apiKey)) {
      throw signatureError('x-paystack-signature does not match');
    }
  }

  async listBanks(): Promise<readonly Bank[]> {
    const banks: PaystackBank[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_BANK_PAGES; page += 1) {
      const response = await this.http.get<PaystackResponse<PaystackBank[]>>('/bank', {
        country: 'nigeria',
        currency: 'NGN',
        perPage: BANK_PAGE_SIZE,
        use_cursor: 'true',
        next: cursor,
      });
      banks.push(...expectData(response, 'bank list'));
      const next = response.meta?.next;
      if (typeof next !== 'string' || next === '') return mapBanks(banks);
      cursor = next;
    }
    throw new VinPayError('provider_error', 'Paystack bank list did not end after 20 pages', {
      provider: 'paystack',
    });
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const response = await this.http
      .get<PaystackResponse<PaystackResolvedAccount>>('/bank/resolve', {
        account_number: accountNumber,
        bank_code: bankCode,
      })
      .catch((error: unknown) => {
        throw notFoundIf(error, /could not resolve|invalid account|unknown bank/i, 422);
      });
    const data = expectData(response, 'account resolve');
    return { accountNumber: data.account_number, accountName: data.account_name, bankCode };
  }
}

function readWebhookSecrets(value: string | readonly string[] | undefined): readonly string[] {
  if (value === undefined) return [];
  const secrets = (typeof value === 'string' ? [value] : [...value]).map((secret) =>
    typeof secret === 'string' ? secret.trim() : '',
  );
  if (secrets.length === 0 || secrets.some((secret) => !secret.startsWith(WEBHOOK_SECRET_PREFIX))) {
    throw invalidInput(`webhookSecret must be a Paystack signing secret starting with "${WEBHOOK_SECRET_PREFIX}"`);
  }
  return secrets;
}

function signatureError(message: string): VinPayError {
  return new VinPayError('invalid_signature', message, { provider: 'paystack' });
}

function expectData<T>(response: PaystackResponse<T>, operation: string): T {
  if (response.status !== true || response.data === undefined || response.data === null) {
    throw new VinPayError(
      'provider_error',
      `Paystack ${operation} failed: ${response.message ?? 'no data returned'}`,
      { provider: 'paystack' },
    );
  }
  return response.data;
}

function parseJson(rawBody: RawBody): PaystackWebhook {
  const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
  try {
    return JSON.parse(text) as PaystackWebhook;
  } catch (cause) {
    throw new VinPayError('provider_error', 'Paystack webhook body is not JSON', {
      provider: 'paystack',
      cause,
    });
  }
}

/** Paystack answers a reused reference with a 400 "Duplicate Transaction Reference". */
function duplicateIfReused(error: unknown): unknown {
  if (error instanceof VinPayError && error.status === 400 && /duplicate/i.test(error.message)) {
    return new VinPayError('duplicate_reference', error.message, {
      provider: 'paystack',
      status: error.status,
      cause: error,
    });
  }
  return error;
}

/** Paystack reports "not found" as a 400 or 422 with a message, not always as a 404. */
function notFoundIf(error: unknown, pattern: RegExp, status = 400): unknown {
  const matches =
    error instanceof VinPayError &&
    error.code === 'provider_error' &&
    (error.status === status || error.status === 400) &&
    pattern.test(error.message);
  if (!matches) return error;
  return new VinPayError('not_found', error.message, {
    provider: 'paystack',
    status: error.status,
    cause: error,
  });
}
