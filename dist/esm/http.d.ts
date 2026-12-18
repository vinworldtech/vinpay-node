import type { ProviderId } from './types.js';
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
export declare const DEFAULT_TIMEOUT_MS = 12000;
export declare class HttpClient {
    private readonly options;
    constructor(options: HttpClientOptions);
    get<T>(path: string, query?: Query): Promise<T>;
    post<T>(path: string, body: unknown): Promise<T>;
    private send;
}
export declare function buildUrl(baseUrl: string, path: string, query?: Query): string;
//# sourceMappingURL=http.d.ts.map