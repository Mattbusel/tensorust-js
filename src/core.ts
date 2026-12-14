/** Shared plumbing for every Tensorust API client: key lookup, request building, typed errors. */

export type HttpMethod = 'get' | 'post' | 'put' | 'delete';

/** Options every client constructor accepts. */
export interface ClientOptions {
  /** API key. Defaults to the product env var, then TENSORUST_API_KEY. */
  apiKey?: string;
  /** Override the API origin, e.g. for a proxy. No trailing slash needed. */
  baseUrl?: string;
  /** Custom fetch implementation (tests, proxies, retries). Defaults to globalThis.fetch. */
  fetch?: typeof fetch;
  /** Extra headers sent with every request. */
  headers?: Record<string, string>;
}

/** Thrown for every non-2xx response. `body` is the parsed JSON error body (or the raw text). */
export class TensorustError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly url: string;
  constructor(status: number, body: unknown, url: string) {
    const detail =
      body && typeof body === 'object' && 'error' in body && typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : typeof body === 'string' && body
          ? body.slice(0, 200)
          : `HTTP ${status}`;
    super(`Tensorust API ${status}: ${detail}`);
    this.name = 'TensorustError';
    this.status = status;
    this.body = body;
    this.url = url;
  }
}

// ---------- type helpers over openapi-typescript `paths` ----------

/** Paths of `P` that define method `M`. */
export type PathsWithMethod<P, M extends HttpMethod> = {
  [K in keyof P]: P[K] extends { [X in M]: infer O } ? ([O] extends [never] ? never : O extends undefined ? never : K) : never;
}[keyof P];

export type OperationOf<P, K extends keyof P, M extends HttpMethod> = P[K] extends { [X in M]: infer O } ? O : never;

type Params<O> = O extends { parameters: infer X } ? X : never;
export type QueryOf<O> = Params<O> extends { query?: infer Q } ? Q : never;
export type PathParamsOf<O> = Params<O> extends { path?: infer Q } ? Q : never;
export type BodyOf<O> = O extends { requestBody?: infer RB }
  ? RB extends { content: infer C }
    ? C extends { 'application/json': infer B }
      ? B
      : C[keyof C]
    : never
  : never;

type JsonContent<R> = R extends { content: infer C } ? (C extends { 'application/json': infer T } ? T : C[keyof C]) : unknown;
/** The 200 (or 201) JSON body of an operation. */
export type ResponseOf<O> = O extends { responses: infer R }
  ? R extends { 200: infer S }
    ? JsonContent<S>
    : R extends { 201: infer S }
      ? JsonContent<S>
      : unknown
  : unknown;

/** Per-request options; `query`, `path` and `body` are typed from the OpenAPI operation. */
export interface RequestOptions<O = unknown> {
  query?: QueryOf<O> | Record<string, unknown>;
  path?: PathParamsOf<O> | Record<string, unknown>;
  body?: BodyOf<O> | unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function readEnv(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const v = proc?.env?.[name];
  return v && v.trim() ? v.trim() : undefined;
}

/** Base class: resolves the key, builds URLs, sends `Authorization: Bearer`, parses JSON, throws TensorustError. */
export class BaseClient<P> {
  readonly baseUrl: string;
  protected readonly apiKey: string | undefined;
  protected readonly fetchImpl: typeof fetch;
  protected readonly extraHeaders: Record<string, string>;

  constructor(defaultBaseUrl: string, envVar: string, opts: ClientOptions = {}) {
    this.apiKey = opts.apiKey ?? readEnv(envVar) ?? readEnv('TENSORUST_API_KEY');
    this.baseUrl = (opts.baseUrl ?? defaultBaseUrl).replace(/\/+$/, '');
    const f = opts.fetch ?? globalThis.fetch;
    if (typeof f !== 'function') throw new Error('No fetch implementation: use Node 18+ or pass { fetch }');
    this.fetchImpl = f;
    this.extraHeaders = opts.headers ?? {};
  }

  /** True when a key was given or found in the environment. */
  get hasKey(): boolean {
    return Boolean(this.apiKey);
  }

  /** Low-level typed call against any path in this API's OpenAPI document. */
  async request<M extends HttpMethod, K extends PathsWithMethod<P, M>>(
    method: M,
    path: K,
    opts: RequestOptions<OperationOf<P, K, M>> = {},
  ): Promise<ResponseOf<OperationOf<P, K, M>>> {
    let p = String(path);
    const pathParams = (opts.path ?? {}) as Record<string, unknown>;
    p = p.replace(/\{([^}]+)\}/g, (_, name: string) => {
      const v = pathParams[name];
      if (v === undefined || v === null) throw new Error(`missing path parameter "${name}" for ${String(path)}`);
      return encodeURIComponent(String(v));
    });
    const url = new URL(this.baseUrl + p);
    for (const [k, v] of Object.entries((opts.query ?? {}) as Record<string, unknown>)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) for (const item of v) url.searchParams.append(k, String(item));
      else url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = { accept: 'application/json', ...this.extraHeaders, ...(opts.headers ?? {}) };
    if (this.apiKey && !Object.keys(headers).some((h) => h.toLowerCase() === 'authorization')) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    let body: string | undefined;
    if (opts.body !== undefined) {
      if (typeof opts.body === 'string') {
        body = opts.body;
      } else {
        body = JSON.stringify(opts.body);
        if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
      }
    }
    const res = await this.fetchImpl(url.toString(), {
      method: method.toUpperCase(),
      headers,
      body,
      signal: opts.signal,
    });
    const text = await res.text();
    const ct = res.headers.get('content-type') ?? '';
    let parsed: unknown = text;
    if (text && (ct.includes('json') || /^[\s]*[[{]/.test(text))) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!res.ok) throw new TensorustError(res.status, parsed, url.toString());
    return parsed as ResponseOf<OperationOf<P, K, M>>;
  }

  /** Typed GET. */
  get<K extends PathsWithMethod<P, 'get'>>(path: K, opts?: RequestOptions<OperationOf<P, K, 'get'>>): Promise<ResponseOf<OperationOf<P, K, 'get'>>> {
    return this.request('get', path, opts);
  }
  /** Typed POST. */
  post<K extends PathsWithMethod<P, 'post'>>(path: K, opts?: RequestOptions<OperationOf<P, K, 'post'>>): Promise<ResponseOf<OperationOf<P, K, 'post'>>> {
    return this.request('post', path, opts);
  }
  /** Typed PUT. */
  put<K extends PathsWithMethod<P, 'put'>>(path: K, opts?: RequestOptions<OperationOf<P, K, 'put'>>): Promise<ResponseOf<OperationOf<P, K, 'put'>>> {
    return this.request('put', path, opts);
  }
  /** Typed DELETE. */
  delete<K extends PathsWithMethod<P, 'delete'>>(path: K, opts?: RequestOptions<OperationOf<P, K, 'delete'>>): Promise<ResponseOf<OperationOf<P, K, 'delete'>>> {
    return this.request('delete', path, opts);
  }
}
