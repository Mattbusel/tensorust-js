/**
 * OpenTelemetry cost attributes for GenAI spans.
 *
 * `CostSpanProcessor` prices every GenAI inference span from its token counts just before it
 * ends and writes `gen_ai.usage.cost.amount`, `.currency`, `.source`, `.pricing.id` and
 * `.pricing.version`. It works with `@opentelemetry/sdk-trace-base` 2.x (the `onEnding` hook)
 * and has no dependencies of its own.
 *
 * ```ts
 * import { NodeTracerProvider, BatchSpanProcessor } from '@opentelemetry/sdk-trace-node';
 * import { CostSpanProcessor } from '@tensorust/sdk/otel';
 *
 * const cost = await CostSpanProcessor.create();            // free llm-prices table
 * // const cost = await CostSpanProcessor.create({ proKey }); // llm-prices Pro, hourly
 * const provider = new NodeTracerProvider({ spanProcessors: [cost, new BatchSpanProcessor(exporter)] });
 * ```
 *
 * Put it before the exporting processor: processors run in order, so the cost is on the span
 * by the time it is exported. A span that cannot be priced never gets a zero cost: it gets
 * `llm_prices.unpriced` with the reason.
 *
 * @module
 */

/** The prices.json of the latest llm-prices release (the free table). */
export const FREE_PRICES_URL = 'https://github.com/Mattbusel/llm-prices/releases/latest/download/prices.json';
/** The llm-prices Pro live table, refreshed hourly. */
export const PRO_PRICES_URL = 'https://prices.tensorust.com/v1/prices';
/** Where an llm-prices Pro key is issued. */
export const PRO_PRICING_URL = 'https://prices.tensorust.com/?channel=otel-js#pricing';

export const COST_AMOUNT = 'gen_ai.usage.cost.amount';
export const COST_CURRENCY = 'gen_ai.usage.cost.currency';
export const COST_SOURCE = 'gen_ai.usage.cost.source';
export const COST_PRICING_ID = 'gen_ai.usage.cost.pricing.id';
export const COST_PRICING_VERSION = 'gen_ai.usage.cost.pricing.version';
export const UNPRICED = 'llm_prices.unpriced';
export const PRICE_ROW = 'llm_prices.price.row';
export const PRICE_TIER = 'llm_prices.price.tier';
export const PRICE_FALLBACK = 'llm_prices.price.fallback';

/** Reasons written to `llm_prices.unpriced`. */
export type UnpricedReason = 'no_model' | 'unknown_provider' | 'unknown_model' | 'missing_rate' | 'unpriced_tier' | 'invalid_usage';

const INPUT_KEYS = ['gen_ai.usage.input_tokens', 'gen_ai.usage.prompt_tokens', 'llm.token_count.prompt', 'llm.usage.prompt_tokens'];
const OUTPUT_KEYS = ['gen_ai.usage.output_tokens', 'gen_ai.usage.completion_tokens', 'llm.token_count.completion', 'llm.usage.completion_tokens'];
const CACHE_READ_KEYS = ['gen_ai.usage.cache_read.input_tokens', 'gen_ai.usage.cache_read_input_tokens', 'llm.token_count.prompt_details.cache_read'];
const CACHE_WRITE_KEYS = [
  'gen_ai.usage.cache_write.input_tokens',
  'gen_ai.usage.cache_creation.input_tokens',
  'gen_ai.usage.cache_creation_input_tokens',
  'llm.token_count.prompt_details.cache_write',
];
const REASONING_KEYS = [
  'gen_ai.usage.reasoning.output_tokens',
  'gen_ai.usage.reasoning_tokens',
  'llm.token_count.completion_details.reasoning',
  'llm.usage.reasoning_tokens',
];
const MODEL_KEYS = ['gen_ai.response.model', 'gen_ai.request.model', 'llm.model_name', 'llm.response.model', 'llm.request.model'];
const PROVIDER_KEYS = ['gen_ai.provider.name', 'gen_ai.system', 'llm.provider', 'llm.system'];
const TIER_KEYS = ['openai.response.service_tier', 'gen_ai.openai.response.service_tier', 'openai.request.service_tier', 'gen_ai.openai.request.service_tier'];
const SERVER_KEYS = ['server.address', 'net.peer.name'];
const STANDARD_TIERS = new Set(['', 'auto', 'default', 'standard', 'on_demand', 'on-demand']);
const MAX_TOKENS = 1_000_000_000_000;

const PROVIDER_ALIASES: Record<string, string> = {
  'gcp.gen_ai': 'vertex', 'gcp.vertex_ai': 'vertex', 'gcp.gemini': 'google', vertex_ai: 'vertex', vertexai: 'vertex',
  google_vertexai: 'vertex', gemini: 'google', google_genai: 'google', 'az.ai.inference': 'azure', 'az.ai.openai': 'azure',
  'azure.ai.inference': 'azure', 'azure.ai.openai': 'azure', azure_openai: 'azure', 'aws.bedrock': 'bedrock',
  bedrock_converse: 'bedrock', x_ai: 'xai', mistral_ai: 'mistral', mistralai: 'mistral', together_ai: 'together',
  fireworks_ai: 'fireworks', cohere_chat: 'cohere',
};
const KNOWN_PROVIDERS = new Set([
  'openai', 'anthropic', 'google', 'vertex', 'azure', 'bedrock', 'deepseek', 'mistral', 'xai', 'groq', 'together',
  'fireworks', 'openrouter', 'perplexity', 'cohere', 'deepinfra', 'openrouter-hosts',
]);
const HOST_PROVIDERS: Array<[string, string]> = [
  ['api.openai.com', 'openai'], ['api.anthropic.com', 'anthropic'], ['generativelanguage.googleapis.com', 'google'],
  ['aiplatform.googleapis.com', 'vertex'], ['openai.azure.com', 'azure'], ['services.ai.azure.com', 'azure'],
  ['api.deepseek.com', 'deepseek'], ['api.mistral.ai', 'mistral'], ['api.x.ai', 'xai'], ['api.groq.com', 'groq'],
  ['api.together.xyz', 'together'], ['api.together.ai', 'together'], ['api.fireworks.ai', 'fireworks'],
  ['openrouter.ai', 'openrouter'], ['api.perplexity.ai', 'perplexity'], ['api.cohere.com', 'cohere'], ['api.cohere.ai', 'cohere'],
];
/** Providers that resell other makers' models: matched by exact id only, unless the span names them. */
const RESELLERS = new Set(['bedrock', 'openrouter', 'openrouter-hosts', 'deepinfra']);
/** Platforms that charge the model maker's list price for models without a row of their own. */
const FALLBACKS: Record<string, string[]> = { vertex: ['google', 'anthropic'], azure: ['openai'] };

type Num = number | null | undefined;
interface Rates {
  input?: Num; output?: Num; cache_read?: Num; cache_write?: Record<string, Num> | null;
  batch_input?: Num; batch_output?: Num;
}
interface LongContext extends Rates { threshold_tokens: number }
/** One row of an llm-prices table (prices.json or the Pro feed). */
export interface PriceRow extends Rates {
  provider: string;
  model: string;
  aliases?: string[];
  status?: string;
  long_context?: LongContext | null;
  other_tiers?: Record<string, Rates & { long_context?: LongContext | null }> | null;
}

/** Token counts of one span after the include-cache and include-reasoning rules. */
export interface Tokens { input: number; cacheRead: number; cacheWrite: number; output: number; reasoning: number }

/** A span's cost in USD. */
export interface Priced { total: number; input: number; output: number; cacheRead: number; cacheWrite: number; row: string; fallback: boolean }

const lower = (s: string) => s.trim().toLowerCase();
const DATE_SUFFIX = /(-\d{4}-\d{2}-\d{2}|-\d{8}|@\d{8}|-latest)$/;

/** An llm-prices table with the id handling of the llm-prices packages (prefixes, dated snapshots, aliases). */
export class PriceTable {
  readonly rows: readonly PriceRow[];
  /** `sha256:` and the SHA-256 of the table, written as `gen_ai.usage.cost.pricing.version`. */
  readonly version: string;
  /** When the table was generated or read (ISO date or time). */
  readonly generated: string;
  private byProvider = new Map<string, PriceRow>();
  private byId = new Map<string, PriceRow>();
  private byIdResellers = new Map<string, PriceRow>();

  constructor(rows: PriceRow[], version: string, generated = '') {
    this.rows = rows;
    this.version = version;
    this.generated = generated;
    for (const r of rows) {
      for (const id of [r.model, ...(r.aliases ?? [])]) {
        const k = lower(id);
        const pk = `${r.provider}\u0000${k}`;
        if (!this.byProvider.has(pk)) this.byProvider.set(pk, r);
        const m = RESELLERS.has(r.provider) ? this.byIdResellers : this.byId;
        if (!m.has(k)) m.set(k, r);
      }
    }
  }

  /** Builds a table from a prices.json document or a Pro `/v1/prices` response. */
  static async parse(text: string): Promise<PriceTable> {
    const doc = JSON.parse(text) as { models?: PriceRow[]; generated?: string; prices_as_of?: string };
    if (!Array.isArray(doc.models) || doc.models.length === 0) throw new Error('price table has no models');
    for (const r of doc.models) {
      if (typeof r.provider !== 'string' || typeof r.model !== 'string' || !r.provider || !r.model) throw new Error('price table row without provider or model');
    }
    return new PriceTable(doc.models, await sha256(JSON.stringify(doc.models)), doc.generated ?? doc.prices_as_of ?? '');
  }

  private candidates(model: string): string[] {
    const out: string[] = [];
    const add = (s: string) => { if (s && !out.includes(s)) out.push(s); };
    const k = lower(model);
    add(k);
    if (k.startsWith('models/')) add(k.slice(7));
    const slash = k.indexOf('/');
    if (slash > 0) add(k.slice(slash + 1));
    for (const c of [...out]) {
      const undated = c.replace(DATE_SUFFIX, '');
      if (undated !== c) add(undated);
      const at = c.indexOf('@');
      if (at > 0) add(c.slice(0, at));
    }
    return out;
  }

  /** The row that prices `model` when served by `provider` (`undefined`: the span does not say). */
  find(provider: string | undefined, model: string): { row: PriceRow; fallback: boolean } | undefined {
    const ids = this.candidates(model);
    if (provider) {
      for (const p of [provider, ...(FALLBACKS[provider] ?? [])]) {
        for (const id of ids) {
          const r = this.byProvider.get(`${p}\u0000${id}`);
          if (r) return { row: r, fallback: p !== provider };
        }
      }
      return undefined;
    }
    const first = lower(model);
    const exactReseller = this.byIdResellers.get(first);
    if (exactReseller && exactReseller.provider === 'bedrock') return { row: exactReseller, fallback: false };
    for (const id of ids) {
      const r = this.byId.get(id);
      if (r) return { row: r, fallback: false };
    }
    return exactReseller ? { row: exactReseller, fallback: false } : undefined;
  }
}

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return 'sha256:' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function str(attrs: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = attrs[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

/** The llm-prices name of the provider that served a span and whether the table can know it. */
export function spanProvider(attrs: Record<string, unknown>): [string | undefined, boolean] {
  const host = str(attrs, SERVER_KEYS);
  if (host) {
    const h = host.toLowerCase().replace(/\.$/, '');
    if (h.startsWith('bedrock-runtime.') && h.endsWith('.amazonaws.com')) return ['bedrock', true];
    for (const [suffix, p] of HOST_PROVIDERS) if (h === suffix || h.endsWith('.' + suffix)) return [p, true];
  }
  const raw = str(attrs, PROVIDER_KEYS);
  if (!raw) return [undefined, true];
  const l = raw.toLowerCase();
  const p = PROVIDER_ALIASES[l] ?? (KNOWN_PROVIDERS.has(l) ? l : undefined);
  return [p, p !== undefined];
}

function count(attrs: Record<string, unknown>, keys: string[]): [number, boolean, boolean] {
  for (const k of keys) {
    if (!(k in attrs)) continue;
    const v = attrs[k];
    let n: number;
    if (typeof v === 'number') n = v;
    else if (typeof v === 'string' && /^\+?\d{1,19}$/.test(v.trim())) n = Number(v.trim());
    else return [0, true, false];
    if (!Number.isInteger(n) || n < 0 || n > MAX_TOKENS) return [0, true, false];
    return [n, true, true];
  }
  return [0, false, true];
}

/** Token counts of a span; `undefined` when it has none, `null` when they are invalid. */
export function readTokens(attrs: Record<string, unknown>, includeCache: Mode = 'auto', includeReasoning: Mode = 'auto'): Tokens | undefined | null {
  const [inp, inOk, inValid] = count(attrs, INPUT_KEYS);
  const [out, outOk, outValid] = count(attrs, OUTPUT_KEYS);
  const [read, , readValid] = count(attrs, CACHE_READ_KEYS);
  const [write, , writeValid] = count(attrs, CACHE_WRITE_KEYS);
  const [reasoning, , reasoningValid] = count(attrs, REASONING_KEYS);
  if (!inOk && !outOk) return undefined;
  if (!(inValid && outValid && readValid && writeValid && reasoningValid)) return null;
  let uncached = inp;
  const cached = read + write;
  if (includeCache === 'true') {
    if (cached > inp) return null;
    uncached = inp - cached;
  } else if (includeCache === 'auto' && cached <= inp) uncached = inp - cached;
  let output = out;
  if (includeReasoning === 'true') {
    if (reasoning > out) return null;
  } else if (includeReasoning === 'false' || reasoning > out) output = out + reasoning;
  return { input: uncached, cacheRead: read, cacheWrite: write, output, reasoning: Math.min(reasoning, output) };
}

const n = (v: Num): number | undefined => (v === null || v === undefined ? undefined : Number(v));

/** Cost of token counts at one row (or tier), the rules of the llm-prices packages. */
export function costOf(row: Rates & { long_context?: LongContext | null }, t: Tokens, batch: boolean): Omit<Priced, 'row' | 'fallback'> | undefined {
  let r: Rates = row;
  const lc = row.long_context;
  if (lc && t.input + t.cacheRead + t.cacheWrite > lc.threshold_tokens) r = lc;
  const std = n(r.input);
  if (std === undefined) return undefined;
  let out = n(r.output);
  let bout = n(r.batch_output);
  if (t.output === 0) { out ??= 0; if (n(r.batch_input) !== undefined) bout ??= 0; }
  let inRate: number, outRate: number, discount = 1;
  if (batch) {
    const bin = n(r.batch_input);
    if (bin === undefined || bout === undefined) return undefined;
    inRate = bin; outRate = bout; discount = std > 0 ? bin / std : 1;
  } else {
    if (out === undefined) return undefined;
    inRate = std; outRate = out;
  }
  const cr = n(r.cache_read);
  const readRate = cr === undefined ? inRate : cr * discount;
  const cw = r.cache_write ?? {};
  let pInput = t.input * inRate;
  let pWrite = 0;
  if (t.cacheWrite > 0) {
    const w5 = n(cw['5m']);
    if (w5 !== undefined) pWrite = t.cacheWrite * w5 * discount;
    else if (Object.keys(cw).length === 0) pInput += t.cacheWrite * inRate;
    else return undefined;
  }
  const pRead = t.cacheRead * readRate;
  const pOutput = t.output * outRate;
  return { input: pInput / 1e6, output: pOutput / 1e6, cacheRead: pRead / 1e6, cacheWrite: pWrite / 1e6, total: (pInput + pRead + pWrite + pOutput) / 1e6 };
}

export type Mode = 'auto' | 'true' | 'false';

/** Options of {@link CostPricer} and {@link CostSpanProcessor}. */
export interface CostOptions {
  /** `flag` (default) writes `llm_prices.unpriced`; `error_attribute` also sets `error.type`. */
  onUnpriced?: 'flag' | 'error_attribute';
  inputTokensIncludeCache?: Mode;
  outputTokensIncludeReasoning?: Mode;
  /** Boolean attribute marking a Batch API request (default `llm_prices.batch`); `null` turns batch pricing off. */
  batchAttribute?: string | null;
  /** Also write `llm_prices.cost.{input,output,cache_read,cache_write}` and the matched row. */
  breakdown?: boolean;
}

/** Prices span attributes against a {@link PriceTable}. */
export class CostPricer {
  constructor(public table: PriceTable, public pricingId = 'llm-prices', private opts: CostOptions = {}) {}

  /** The attributes to add to a span (empty for spans that are not GenAI inference spans). */
  attributes(attrs: Record<string, unknown>): Record<string, string | number | boolean> {
    const tokens = readTokens(attrs, this.opts.inputTokensIncludeCache ?? 'auto', this.opts.outputTokensIncludeReasoning ?? 'auto');
    if (tokens === undefined) return {};
    if (tokens === null) return this.flag(attrs, 'invalid_usage');
    const models: string[] = [];
    for (const k of MODEL_KEYS) {
      const v = attrs[k];
      if (typeof v === 'string' && v.trim() && !models.includes(v.trim())) models.push(v.trim());
    }
    if (models.length === 0) return this.flag(attrs, 'no_model');
    const [provider, known] = spanProvider(attrs);
    if (!known) return this.flag(attrs, 'unknown_provider');
    let found: { row: PriceRow; fallback: boolean } | undefined;
    for (const m of models) if ((found = this.table.find(provider, m))) break;
    if (!found) return this.flag(attrs, 'unknown_model');
    const tierAttr = str(attrs, TIER_KEYS)?.toLowerCase();
    const tier = tierAttr && !STANDARD_TIERS.has(tierAttr) ? tierAttr : undefined;
    let rates: Rates & { long_context?: LongContext | null } = found.row;
    if (tier) {
      const t = found.row.other_tiers?.[tier];
      if (!t) return this.flag(attrs, 'unpriced_tier');
      rates = t;
    }
    const batchKey = this.opts.batchAttribute === undefined ? 'llm_prices.batch' : this.opts.batchAttribute;
    const batch = batchKey ? attrs[batchKey] === true : false;
    const c = costOf(rates, tokens, batch && !tier);
    if (!c) return this.flag(attrs, 'missing_rate');
    const out: Record<string, string | number | boolean> = {
      [COST_AMOUNT]: c.total,
      [COST_CURRENCY]: 'USD',
      [COST_SOURCE]: 'local',
      [COST_PRICING_ID]: this.pricingId,
      [COST_PRICING_VERSION]: this.table.version,
    };
    const rowName = `${found.row.provider}/${found.row.model}`;
    if (tier) out[PRICE_TIER] = tier;
    if (found.fallback) { out[PRICE_FALLBACK] = true; out[PRICE_ROW] = rowName; }
    if (this.opts.breakdown) {
      out[PRICE_ROW] = rowName;
      out['llm_prices.cost.input'] = c.input;
      out['llm_prices.cost.output'] = c.output;
      out['llm_prices.cost.cache_read'] = c.cacheRead;
      out['llm_prices.cost.cache_write'] = c.cacheWrite;
    }
    return out;
  }

  private flag(attrs: Record<string, unknown>, reason: UnpricedReason): Record<string, string> {
    const out: Record<string, string> = { [UNPRICED]: reason };
    if (this.opts.onUnpriced === 'error_attribute' && attrs['error.type'] === undefined) out['error.type'] = 'llm_prices.unpriced';
    return out;
  }
}

/** The parts of an SDK span this processor uses (sdk-trace-base 1.x and 2.x spans have them). */
interface WritableSpan { attributes: Record<string, unknown>; setAttributes(a: Record<string, unknown>): unknown }

/** Options of {@link CostSpanProcessor.create}. */
export interface CreateOptions extends CostOptions {
  /** An llm-prices Pro key: price from the hourly live table. Defaults to `TENSORUST_PRICES_API_KEY`, `LLM_PRICES_KEY` or `TENSORUST_API_KEY`. */
  proKey?: string;
  /** Use the Pro key from the environment (default true). */
  proKeyFromEnv?: boolean;
  /** Reload the table this often, in ms (default: 1 hour with a Pro key, never without). `0` turns it off. */
  refreshMs?: number;
  /** Where the free table is loaded from (default {@link FREE_PRICES_URL}). */
  pricesUrl?: string;
  /** A table to use instead of loading one. */
  table?: PriceTable;
  fetch?: typeof globalThis.fetch;
  /** Called when a load fails; the table in use keeps pricing spans. */
  onError?: (e: unknown) => void;
}

function envKey(): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  for (const k of ['TENSORUST_PRICES_API_KEY', 'LLM_PRICES_KEY', 'TENSORUST_API_KEY']) {
    const v = env[k]?.trim();
    if (v) return v;
  }
  return undefined;
}

/** Loads a price table: the Pro live table with a key, the free llm-prices release table without. */
export async function loadPriceTable(opts: { proKey?: string; pricesUrl?: string; fetch?: typeof globalThis.fetch } = {}): Promise<PriceTable> {
  const f = opts.fetch ?? globalThis.fetch;
  if (opts.proKey) {
    const res = await f(PRO_PRICES_URL, { headers: { authorization: `Bearer ${opts.proKey}`, accept: 'application/json', 'user-agent': 'tensorust-otel-js' } });
    if (res.status === 401 || res.status === 402 || res.status === 403) throw new Error(`HTTP ${res.status}: the llm-prices Pro key was not accepted (keys: ${PRO_PRICING_URL})`);
    if (!res.ok) throw new Error(`GET ${PRO_PRICES_URL}: HTTP ${res.status}`);
    return PriceTable.parse(await res.text());
  }
  const url = opts.pricesUrl ?? FREE_PRICES_URL;
  const res = await f(url, { headers: { 'user-agent': 'tensorust-otel-js' } });
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  return PriceTable.parse(await res.text());
}

/**
 * A span processor that writes the cost attributes on GenAI spans as they end. Register it
 * before the processor that exports. Create it with {@link CostSpanProcessor.create}.
 */
export class CostSpanProcessor {
  pricer: CostPricer;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(table: PriceTable, opts: CostOptions = {}) {
    this.pricer = new CostPricer(table, 'llm-prices', opts);
  }

  /** Loads the table (Pro with a key, the free table without) and returns a processor. */
  static async create(opts: CreateOptions = {}): Promise<CostSpanProcessor> {
    const proKey = opts.proKey ?? (opts.proKeyFromEnv === false ? undefined : envKey());
    const load = () => loadPriceTable({ proKey, pricesUrl: opts.pricesUrl, fetch: opts.fetch });
    const table = opts.table ?? (await load());
    const p = new CostSpanProcessor(table, opts);
    const every = opts.refreshMs ?? (proKey ? 3_600_000 : 0);
    if (every > 0 && !opts.table) {
      p.timer = setInterval(() => {
        load().then((t) => { p.pricer.table = t; }, (e) => opts.onError?.(e));
      }, every);
      (p.timer as { unref?: () => void }).unref?.();
    }
    return p;
  }

  /** The table in use. */
  get table(): PriceTable { return this.pricer.table; }

  onStart(): void {}

  /** sdk-trace-base 2.x: called while the span can still be written. */
  onEnding(span: WritableSpan): void {
    const add = this.pricer.attributes(span.attributes ?? {});
    if (Object.keys(add).length) span.setAttributes(add);
  }

  /** sdk-trace-base 1.x has no onEnding: the attributes object of the ended span is updated in place. */
  onEnd(span: { attributes: Record<string, unknown> }): void {
    if (span.attributes && span.attributes[COST_AMOUNT] === undefined && span.attributes[UNPRICED] === undefined) {
      const add = this.pricer.attributes(span.attributes);
      if (Object.keys(add).length) Object.assign(span.attributes, add);
    }
  }

  async forceFlush(): Promise<void> {}

  async shutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
