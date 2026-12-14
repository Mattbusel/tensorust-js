/**
 * Spend Router (router.tensorust.com): per-request model choice that holds quality at the lowest cost,
 * plus a grounding check for answers. Your provider keys never leave your process: call the chosen model yourself.
 * Key: TENSORUST_ROUTER_API_KEY (keys start with trk_). Without a key, route/decide/checkGrounding run as a
 * rate-limited demo.
 * Plans: https://router.tensorust.com/api/checkout?plan=pro&channel=sdk
 */
import { BaseClient, type BodyOf, type ClientOptions, type ResponseOf } from './core.js';
import type { components, operations, paths } from './generated/router.js';

export type { components as RouterComponents, operations as RouterOperations, paths as RouterPaths };
export { TensorustError } from './core.js';
export type { ClientOptions } from './core.js';

export const ROUTER_BASE_URL = 'https://router.tensorust.com';
export const ROUTER_CHECKOUT_URL = 'https://router.tensorust.com/api/checkout?plan=pro&channel=sdk';

export type RouteRequest = components['schemas']['RouteRequest'];
export type RouteDecision = ResponseOf<operations['route']>;
export type GroundingRequest = components['schemas']['GroundingRequest'];
export type GroundingResult = ResponseOf<operations['checkGrounding']>;
export type UsageResult = ResponseOf<operations['reportUsage']>;

const env = (name: string): string | undefined => {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const v = p?.env?.[name];
  return v ? v : undefined;
};

export class RouterClient extends BaseClient<paths> {
  constructor(opts: ClientOptions = {}) {
    // Only a router key (trk_...) is sent; another product's TENSORUST_API_KEY would be rejected, so it is not used here.
    super(ROUTER_BASE_URL, 'TENSORUST_ROUTER_API_KEY', { ...opts, apiKey: opts.apiKey ?? env('TENSORUST_ROUTER_API_KEY') ?? '' });
  }

  /** Choose a model for one request: a prompt string or chat messages, plus optional candidates and baseline. */
  route(body: RouteRequest): Promise<RouteDecision> {
    return this.post('/v1/route', { body });
  }

  /** Record the tokens the routed call used; returns measured savings, fee and what you keep. Needs a key. */
  reportUsage(body: BodyOf<operations['reportUsage']>): Promise<UsageResult> {
    return this.post('/v1/usage', { body });
  }

  /** Month-to-date decisions, measured savings, plan and quota for the key. */
  usage(): Promise<ResponseOf<operations['getUsage']>> {
    return this.get('/v1/usage');
  }

  /** Decisions API shape (model tensorust/route-1), as Vercel AI Gateway sends it. */
  decide(body: BodyOf<operations['decide']>): Promise<ResponseOf<operations['decide']>> {
    return this.post('/v1/decisions', { body });
  }

  /** Score whether an answer states numbers or names its source does not contain. */
  checkGrounding(body: GroundingRequest): Promise<GroundingResult> {
    return this.post('/v1/grounding', { body });
  }

  /** Routable model ids with list prices and gateway aliases. */
  models(): Promise<ResponseOf<operations['listModels']>> {
    return this.get('/v1/models');
  }

  /** Held-out benchmark results behind the router's numbers. */
  benchmark(): Promise<ResponseOf<operations['getBenchmark']>> {
    return this.get('/v1/benchmark');
  }
}
