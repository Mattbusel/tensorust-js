/**
 * LLM prices Pro (prices.tensorust.com): live model prices, change log, exact bills.
 * Key: TENSORUST_PRICES_API_KEY, then TENSORUST_API_KEY.
 * Plans: https://prices.tensorust.com/checkout?plan=pro&interval=month&channel=sdk
 */
import { BaseClient, type BodyOf, type ClientOptions, type QueryOf, type ResponseOf } from './core.js';
import type { components, operations, paths } from './generated/prices.js';

export type { components as PricesComponents, operations as PricesOperations, paths as PricesPaths };
export { TensorustError } from './core.js';
export type { ClientOptions } from './core.js';

export const PRICES_BASE_URL = 'https://prices.tensorust.com';
export const PRICES_CHECKOUT_URL = 'https://prices.tensorust.com/checkout?plan=pro&interval=month&channel=sdk';

export type ModelPrice = ResponseOf<operations['getPrice']>;
export type PriceChanges = ResponseOf<operations['listChanges']>;
export type Bill = ResponseOf<operations['computeBill']>;
export type UsageRow = components['schemas']['UsageRow'];

export class PricesClient extends BaseClient<paths> {
  constructor(opts: ClientOptions = {}) {
    super(PRICES_BASE_URL, 'TENSORUST_PRICES_API_KEY', opts);
  }

  /** Plan, status and limits for the key. */
  me(): Promise<ResponseOf<operations['getAccount']>> {
    return this.get('/v1/me');
  }

  /** One model's current price and capabilities, e.g. getPrice('openai', 'gpt-4o'). */
  getPrice(provider: string, model: string): Promise<ModelPrice> {
    return this.get('/v1/prices/{provider}/{model}', { path: { provider, model } });
  }

  /** The full price table. */
  listPrices(query: QueryOf<operations['listPrices']> = {}): Promise<ResponseOf<operations['listPrices']>> {
    return this.get('/v1/prices', { query });
  }

  /** Price change log after a cursor. */
  listChanges(query: QueryOf<operations['listChanges']> = {}): Promise<PriceChanges> {
    return this.get('/v1/changes', { query });
  }

  /** Price history for one model. */
  history(provider: string, model: string): Promise<ResponseOf<operations['getPriceHistory']>> {
    return this.get('/v1/history/{provider}/{model}', { path: { provider, model } });
  }

  /** Price usage exactly against the live table (rows, CSV, or a provider usage export). */
  computeBill(body: BodyOf<operations['computeBill']>, query: QueryOf<operations['computeBill']> = {}): Promise<Bill> {
    return this.post('/v1/bill', { body, query });
  }

  /** Cheaper model mix for the same usage. */
  optimize(body: BodyOf<operations['optimizeCost']>): Promise<ResponseOf<operations['optimizeCost']>> {
    return this.post('/v1/optimize', { body });
  }
}
