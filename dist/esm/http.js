import { VinPayError } from './errors.js';
import { assertBaseUrl } from './validation.js';
export const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_READ_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 250;
export class HttpClient {
    options;
    constructor(options) {
        this.options = options;
        assertBaseUrl(options.baseUrl);
    }
    async get(path, query) {
        const retries = this.options.readRetries ?? DEFAULT_READ_RETRIES;
        const baseDelay = this.options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
        for (let attempt = 0;; attempt += 1) {
            try {
                return await this.send('GET', path, undefined, query);
            }
            catch (error) {
                const canRetry = error instanceof VinPayError && error.retryable && attempt < retries;
                if (!canRetry)
                    throw error;
                await sleep(baseDelay * 2 ** attempt);
            }
        }
    }
    // Never retried here: a POST that timed out may still have succeeded at the provider.
    // Only the caller can retry safely, by repeating the same reference.
    post(path, body) {
        return this.send('POST', path, body);
    }
    async send(method, path, body, query) {
        const { provider } = this.options;
        const headers = {
            Accept: 'application/json',
            ...(await this.options.authHeaders()),
        };
        if (body !== undefined)
            headers['Content-Type'] = 'application/json';
        let response;
        try {
            response = await (this.options.fetch ?? fetch)(buildUrl(this.options.baseUrl, path, query), {
                method,
                headers,
                body: body === undefined ? null : JSON.stringify(body),
                // Provider APIs do not redirect; following one could hand the request to another host.
                redirect: 'manual',
                signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
            });
        }
        catch (cause) {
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
        return payload;
    }
}
export function buildUrl(baseUrl, path, query) {
    const url = new URL(path.replace(/^\//, ''), baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    for (const [key, value] of Object.entries(query ?? {})) {
        if (value !== undefined)
            url.searchParams.set(key, String(value));
    }
    return url.toString();
}
async function readJson(response, provider) {
    const text = await response.text();
    if (text.trim() === '')
        return undefined;
    try {
        return JSON.parse(text);
    }
    catch (cause) {
        // An error page (HTML from a proxy, say) still deserves the status-based error below.
        if (!response.ok)
            return undefined;
        throw new VinPayError('provider_error', `${provider} returned a response that is not JSON`, {
            provider,
            status: response.status,
            cause,
        });
    }
}
function errorForResponse(status, payload, provider) {
    const message = providerMessage(payload) ?? `HTTP ${status}`;
    return new VinPayError(codeForStatus(status), `${provider}: ${message}`, { provider, status });
}
function codeForStatus(status) {
    if (status === 401 || status === 403)
        return 'auth_failed';
    if (status === 404)
        return 'not_found';
    if (status === 408 || status >= 500)
        return 'provider_unavailable';
    if (status === 429)
        return 'rate_limited';
    return 'provider_error';
}
/** Paystack and Flutterwave use `message`; Monnify uses `responseMessage`. */
function providerMessage(payload) {
    if (typeof payload !== 'object' || payload === null)
        return undefined;
    const record = payload;
    for (const key of ['message', 'responseMessage']) {
        const value = record[key];
        if (typeof value === 'string' && value.trim() !== '')
            return value.trim();
    }
    return undefined;
}
function describe(cause) {
    if (cause instanceof Error && cause.name === 'TimeoutError')
        return 'request timed out';
    return cause instanceof Error ? cause.message : 'network error';
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
//# sourceMappingURL=http.js.map