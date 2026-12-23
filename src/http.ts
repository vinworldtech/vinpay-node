import { VinPayError, type VinPayErrorCode } from './errors.js';
import type { ProviderId } from './types.js';
import { assertBaseUrl } from './validation.js';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
export type Query = Readonly<Record<string, string | number | undefined>>;

export interface HttpClientOptions {
  readonly provider: ProviderId;
  readonly baseUrl: string;
  /** Called before every request, so adapters can refresh short-lived tokens (Monnify). */
  readonly authHeaders: () => Promise<Record<string, string>> | Record<string, string>;
  readonly fetch?: FetchLike;
  readonly timeoutMs?: number;
  /** How many times a failed GET is repeated when the error is retryable. Default 2. */
  readonly readRetries?: number;
  readonly retryDelayMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_READ_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 250;

export class HttpClient {
  constructor(private readonly options: HttpClientOptions) {
    assertBaseUrl(options.baseUrl);
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    const retries = this.options.readRetries ?? DEFAULT_READ_RETRIES;
    const baseDelay = this.options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.send<T>('GET', path, undefined, query);
      } catch (error) {
        const canRetry = error instanceof VinPayError && error.retryable && attempt < retries;
        if (!canRetry) throw error;
        await sleep(baseDelay * 2 ** attempt);
      }
    }
  }

  // Never retried here: a POST that timed out may still have succeeded at the provider.
  // Only the caller can retry safely, by repeating the same reference.
  post<T>(path: string, body: unknown): Promise<T> {
    return this.send<T>('POST', path, body);
  }

  private async send<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
    const { provider } = this.options;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(await this.options.authHeaders()),
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response: Response;
    try {
      response = await (this.options.fetch ?? fetch)(buildUrl(this.options.baseUrl, path, query), {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        // Provider APIs do not redirect; following one could hand the request to another host.
        redirect: 'manual',
        signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch (cause) {
      throw new VinPayError('provider_unavailable', `${provider} did not respond: ${describe(cause)}`, {
        provider,
        cause,
      });
    }

    const payload = await readJson(response, provider);
    if (!response.ok) {
      throw errorForResponse(response.status, payload, provider);
    }
    if (payload === undefined) {
      throw new VinPayError('provider_error', `${provider} returned an empty response`, {
        provider,
        status: response.status,
      });
    }
    return payload as T;
  }
}

export function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const url = new URL(path.replace(/^\//, ''), baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function readJson(response: Response, provider: ProviderId): Promise<unknown> {
  const text = await response.text();
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    // An error page (HTML from a proxy, say) still deserves the status-based error below.
    if (!response.ok) return undefined;
    throw new VinPayError('provider_error', `${provider} returned a response that is not JSON`, {
      provider,
      status: response.status,
      cause,
    });
  }
}

function errorForResponse(status: number, payload: unknown, provider: ProviderId): VinPayError {
  const message = providerMessage(payload) ?? `HTTP ${status}`;
  return new VinPayError(codeForStatus(status), `${provider}: ${message}`, { provider, status });
}

function codeForStatus(status: number): VinPayErrorCode {
  if (status === 401 || status === 403) return 'auth_failed';
  if (status === 404) return 'not_found';
  if (status === 408 || status >= 500) return 'provider_unavailable';
  if (status === 429) return 'rate_limited';
  return 'provider_error';
}

/** Paystack and Flutterwave use `message`; Monnify uses `responseMessage`. */
function providerMessage(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const record = payload as Record<string, unknown>;
  for (const key of ['message', 'responseMessage']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
}

function describe(cause: unknown): string {
  if (cause instanceof Error && cause.name === 'TimeoutError') return 'request timed out';
  return cause instanceof Error ? cause.message : 'network error';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
