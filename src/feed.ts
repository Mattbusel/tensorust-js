/**
 * Restricted-party and global sanctions screening, KYB check (feed.tensorust.com).
 * Key: TENSORUST_FEED_API_KEY, then TENSORUST_API_KEY.
 * Plans: https://tensorust.com/restricted-parties?channel=sdk
 */
import { BaseClient, type BodyOf, type ClientOptions, type QueryOf, type ResponseOf } from './core.js';
import type { components, operations, paths } from './generated/feed.js';

export type { components as FeedComponents, operations as FeedOperations, paths as FeedPaths };
export { TensorustError } from './core.js';
export type { ClientOptions } from './core.js';

export const FEED_BASE_URL = 'https://feed.tensorust.com';
export const FEED_CHECKOUT_URL = 'https://tensorust.com/restricted-parties?channel=sdk';

export type ScreenResult = ResponseOf<operations['screen']>;
export type ScreenBatchResult = ResponseOf<operations['screenBatch']>;
export type ExposureResult = ResponseOf<operations['exposure']>;
export type BadgeResult = ResponseOf<operations['badgeIssuePost']>;
export type ScreenEntity = components['schemas']['ScreenEntity'];

export class FeedClient extends BaseClient<paths> {
  constructor(opts: ClientOptions = {}) {
    super(FEED_BASE_URL, 'TENSORUST_FEED_API_KEY', opts);
  }

  /** Screen one business by name: decision hit / review / clear with reasons. */
  screen(name: string, opts: Omit<QueryOf<operations['screen']>, 'name'> = {}): Promise<ScreenResult> {
    return this.get('/v1/screen', { query: { ...opts, name } });
  }

  /** Screen up to 25 businesses in one call (POST /v1/screen). */
  screenMany(entities: ScreenEntity[], opts: { preview?: boolean } = {}): Promise<ResponseOf<operations['screenPost']>> {
    return this.post('/v1/screen', { body: { entities, ...(opts.preview ? { preview: true } : {}) } });
  }

  /** Batch screen (POST /v1/screen/batch). `format: 'csv'` returns CSV text. */
  screenBatch(
    entities: BodyOf<operations['screenBatch']>['entities'],
    opts: QueryOf<operations['screenBatch']> = {},
  ): Promise<ScreenBatchResult> {
    return this.post('/v1/screen/batch', { body: { entities }, query: opts });
  }

  /** Ownership exposure (OFAC 50 Percent Rule / BIS Affiliates Rule) by name or entity id. */
  exposure(query: QueryOf<operations['exposure']>): Promise<ExposureResult> {
    return this.get('/v1/exposure', { query });
  }

  /** Issue a verifiable screen badge for a business. */
  badge(name: string, country?: string): Promise<BadgeResult> {
    return this.post('/v1/badge', { body: country ? { name, country } : { name } });
  }

  /** Public key that signs evidence (no key needed). */
  evidenceKey(): Promise<ResponseOf<operations['evidenceKey']>> {
    return this.get('/v1/evidence-key');
  }

  /** Data release the key screens against. */
  asOf(query: QueryOf<operations['asOf']> = {}): Promise<ResponseOf<operations['asOf']>> {
    return this.get('/v1/as-of', { query });
  }

  /** Changes to the lists since a date or release. */
  changes(query: QueryOf<operations['changes']> = {}): Promise<ResponseOf<operations['changes']>> {
    return this.get('/v1/changes', { query });
  }

  /**
   * KYB check (POST /v1/kyb, global plans): a company, its owners and officers against the OFAC SDN and non-SDN,
   * UN Security Council, EU, UK, Canada and Australia sanctions lists and the US restricted lists, with the OFAC
   * 50 Percent Rule and the EU and UK ownership-and-control tests over known and declared ownership.
   */
  kyb(body: BodyOf<operations['kybCheck']>): Promise<ResponseOf<operations['kybCheck']>> {
    return this.post('/v1/kyb', { body });
  }

  /** Global sanctions lists covered, entries per list and refresh times (no key needed). */
  globalLists(): Promise<ResponseOf<operations['globalLists']>> {
    return this.get('/v1/global/lists');
  }

  /** Global change log: additions, removals and amendments on the global lists (Global Pro). */
  globalChanges(query: QueryOf<operations['globalChanges']> = {}): Promise<ResponseOf<operations['globalChanges']>> {
    return this.get('/v1/global/changes', { query });
  }

  /** Was it on a global sanctions list on a date, with sealed evidence (Global Pro). */
  globalAsOf(query: QueryOf<operations['globalAsOf']>): Promise<ResponseOf<operations['globalAsOf']>> {
    return this.get('/v1/global/as-of', { query });
  }

  /** Service status (no key needed). */
  status(): Promise<ResponseOf<operations['status']>> {
    return this.get('/v1/status');
  }
}
