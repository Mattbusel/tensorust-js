/**
 * UAS Pro (uas.tensorust.com): live FAA airspace checks, Remote ID fusion and spoofing analysis.
 * Key: TENSORUST_UAS_API_KEY, then TENSORUST_API_KEY.
 * Plans: https://uas.tensorust.com/api/checkout?plan=pro&channel=sdk
 */
import { BaseClient, type BodyOf, type ClientOptions, type QueryOf, type ResponseOf } from './core.js';
import type { components, operations, paths } from './generated/uas.js';

export type { components as UasComponents, operations as UasOperations, paths as UasPaths };
export { TensorustError } from './core.js';
export type { ClientOptions } from './core.js';

export const UAS_BASE_URL = 'https://uas.tensorust.com';
export const UAS_CHECKOUT_URL = 'https://uas.tensorust.com/api/checkout?plan=pro&channel=sdk';

export type AirspacePoint = components['schemas']['AirspacePoint'];
export type RidRecord = components['schemas']['RidRecord'];
export type AirspaceCheckResult = ResponseOf<operations['airspaceCheck']>;
export type RidAnalysis = ResponseOf<operations['ridAnalyze']>;

export class UasClient extends BaseClient<paths> {
  constructor(opts: ClientOptions = {}) {
    super(UAS_BASE_URL, 'TENSORUST_UAS_API_KEY', opts);
  }

  /** Plan, status, this month's usage and limits. */
  me(): Promise<ResponseOf<operations['getAccount']>> {
    return this.get('/api/v1/me');
  }

  /** Check points against live FAA airspace, restrictions, facility maps and TFRs. */
  airspaceCheck(points: AirspacePoint[], query: QueryOf<operations['airspaceCheck']> = {}): Promise<AirspaceCheckResult> {
    return this.post('/api/v1/airspace/check', { body: { points }, query });
  }

  /** Fuse Remote ID records from many receivers: tracks, spoofing, airspace, Part 89, incidents. */
  ridAnalyze(body: BodyOf<operations['ridAnalyze']>, query: QueryOf<operations['ridAnalyze']> = {}): Promise<RidAnalysis> {
    return this.post('/api/v1/rid/analyze', { body, query });
  }

  /** Stored flights. */
  flights(query: QueryOf<operations['listFlights']> = {}): Promise<ResponseOf<operations['listFlights']>> {
    return this.get('/api/v1/flights', { query });
  }

  /** Stored incidents. */
  incidents(query: QueryOf<operations['listIncidents']> = {}): Promise<ResponseOf<operations['listIncidents']>> {
    return this.get('/api/v1/incidents', { query });
  }
}
