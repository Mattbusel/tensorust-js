/**
 * AI Spend (spend.tensorust.com): AI/LLM spend management.
 *
 * `audit()` is free and needs no key: it audits an OpenAI or Anthropic usage export, AWS Cost and Usage Report
 * (Bedrock), Google Cloud billing export (Vertex AI), Azure cost export (Azure OpenAI), OpenRouter activity, or a
 * CSV with date, model, input_tokens, output_tokens, and returns the monthly spend and how much can be saved.
 *
 * Every other method needs an account key (asp_live_...) from a Team or Business plan, passed as `apiKey` or
 * TENSORUST_SPEND_API_KEY: spend by team, project and key, the line-item savings plan, anomalies, budgets and routing.
 * Plans: https://spend.tensorust.com/checkout?plan=team&channel=sdk-js
 */
import { BaseClient, type ClientOptions } from './core.js';
import type { components, operations, paths } from './generated/spend.js';

export type { components as SpendComponents, operations as SpendOperations, paths as SpendPaths };
export { TensorustError } from './core.js';
export type { ClientOptions } from './core.js';

export const SPEND_BASE_URL = 'https://spend.tensorust.com';
export const SPEND_CHECKOUT_URL = 'https://spend.tensorust.com/checkout?plan=team&channel=sdk-js';

/** Free audit answer: totals and the size of the savings found. */
export interface AuditResult {
  sources: string[];
  period: { first_day: string; last_day: string; days: number };
  total_usd: number;
  monthly_usd: number;
  models: number;
  savings_found_monthly_usd: number;
  savings_found_yearly_usd: number;
  savings_pct: number;
  recommendations: number;
  prices_as_of: string;
  /** Plan that lists each recommendation with its monthly dollars. */
  unlock: string;
  included_with_plan: string[];
}

export type Json = Record<string, unknown>;
/** Export file contents (CSV or JSON text) or already-parsed JSON. */
export type ExportInput = string | Json | unknown[];

const env = (name: string): string | undefined => {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const v = p?.env?.[name];
  return v ? v : undefined;
};

function exportBody(input: ExportInput): { body: string; type: string } {
  if (typeof input !== 'string') return { body: JSON.stringify(input), type: 'application/json' };
  return { body: input, type: /^\s*[[{]/.test(input) ? 'application/json' : 'text/csv' };
}

export class SpendClient extends BaseClient<paths> {
  constructor(opts: ClientOptions = {}) {
    // Only an AI Spend key (asp_...) is sent; another product's TENSORUST_API_KEY would be rejected.
    super(SPEND_BASE_URL, 'TENSORUST_SPEND_API_KEY', { ...opts, apiKey: opts.apiKey ?? env('TENSORUST_SPEND_API_KEY') ?? '' });
  }

  /** Free audit of a usage or billing export (up to 4 MB). No key needed. */
  async audit(input: ExportInput, opts: { channel?: string } = {}): Promise<AuditResult> {
    const { body, type } = exportBody(input);
    return (await this.post('/audit', { query: { channel: opts.channel ?? 'sdk-js' }, body, headers: { 'content-type': type } })) as unknown as AuditResult;
  }

  /** Plan, status, limits and routing quota used. */
  me(): Promise<Json> {
    return this.get('/v1/me') as Promise<Json>;
  }
  /** Provider connections. */
  connections(): Promise<Json> {
    return this.get('/v1/connections') as Promise<Json>;
  }
  /** Connect a provider: openai/anthropic/openrouter (admin_key), bedrock, vertex or azure credentials. */
  connect(body: { provider: string; label?: string; [k: string]: unknown }): Promise<Json> {
    return this.post('/v1/connections', { body }) as Promise<Json>;
  }
  removeConnection(id: string): Promise<Json> {
    return this.delete('/v1/connections/{id}', { path: { id } }) as Promise<Json>;
  }
  /** Upload a usage or billing export to the account. */
  upload(input: ExportInput, opts: { label?: string } = {}): Promise<Json> {
    const { body, type } = exportBody(input);
    return this.post('/v1/uploads', { query: { label: opts.label ?? 'upload' }, body, headers: { 'content-type': type } }) as Promise<Json>;
  }
  /** Pull usage now and recompute (runs every 6 hours on its own). */
  sync(): Promise<Json> {
    return this.post('/v1/sync') as Promise<Json>;
  }
  settings(): Promise<Json> {
    return this.get('/v1/settings') as Promise<Json>;
  }
  putSettings(body: Json): Promise<Json> {
    return this.put('/v1/settings', { body }) as Promise<Json>;
  }
  /** Month to date, forecast, and spend by team, project, key, model and provider. */
  overview(): Promise<Json> {
    return this.get('/v1/overview') as Promise<Json>;
  }
  /** Spikes and new spenders over the last 3 days. */
  anomalies(): Promise<Json> {
    return this.get('/v1/anomalies') as Promise<Json>;
  }
  /** Each workload's recommended model and levers with current, recommended and saved monthly dollars. */
  savings(): Promise<Json> {
    return this.get('/v1/savings') as Promise<Json>;
  }
  budgets(month?: string): Promise<Json> {
    return this.get('/v1/budgets', { query: { month } }) as Promise<Json>;
  }
  setBudgets(body: { caps: Record<string, unknown>; webhooks?: string[] }): Promise<Json> {
    return this.put('/v1/budgets', { body }) as Promise<Json>;
  }
  budgetCheck(scope = '*'): Promise<Json> {
    return this.get('/v1/budget/check', { query: { scope } }) as Promise<Json>;
  }
  /** Reserve spend before a call; throws TensorustError 402 when a cap would be passed. */
  lease(body: { scope: string; usd: number; ttl_seconds?: number }): Promise<Json> {
    return this.post('/v1/budget/lease', { body }) as Promise<Json>;
  }
  settle(body: { lease: string; spent_usd: number; model?: string }): Promise<Json> {
    return this.post('/v1/budget/settle', { body }) as Promise<Json>;
  }
  record(body: { scope: string; usd: number }): Promise<Json> {
    return this.post('/v1/budget/record', { body }) as Promise<Json>;
  }
  /** Cheapest model that holds quality for this request. */
  route(body: { messages?: unknown[]; prompt?: string; baseline?: string; models?: string[] }): Promise<Json> {
    return this.post('/v1/route', { body }) as Promise<Json>;
  }
  reports(): Promise<Json> {
    return this.get('/v1/reports') as Promise<Json>;
  }
  report(month: string): Promise<Json> {
    return this.get('/v1/reports/{month}', { path: { month } }) as Promise<Json>;
  }
  billingPortal(): Promise<Json> {
    return this.post('/v1/billing') as Promise<Json>;
  }
}
