/**
 * Tensorust Pro (SBOM Attest Pro on sbom.tensorust.com; the same API serves budget, fin and scout
 * products on their own hosts: pass `baseUrl`).
 * Key: TENSORUST_PRO_API_KEY, then TENSORUST_API_KEY.
 * Plans: https://sbom.tensorust.com/api/checkout?product=sbom&plan=pro&channel=sdk
 */
import { BaseClient, type BodyOf, type ClientOptions, type QueryOf, type ResponseOf } from './core.js';
import type { components, operations, paths } from './generated/pro.js';

export type { components as ProComponents, operations as ProOperations, paths as ProPaths };
export { TensorustError } from './core.js';
export type { ClientOptions } from './core.js';

export const PRO_BASE_URL = 'https://sbom.tensorust.com';
export const PRO_CHECKOUT_URL = 'https://sbom.tensorust.com/api/checkout?product=sbom&plan=pro&channel=sdk';

export type Receipt = components['schemas']['Receipt'];
export type VerifyResult = ResponseOf<operations['sbomVerify']>;
export type AttestResult = ResponseOf<operations['sbomAttest']>;

export class ProClient extends BaseClient<paths> {
  constructor(opts: ClientOptions = {}) {
    super(PRO_BASE_URL, 'TENSORUST_PRO_API_KEY', opts);
  }

  /** The calling key's product, plan, status and limits. */
  me(): Promise<ResponseOf<operations['accountGetMe']>> {
    return this.get('/api/me');
  }

  /** Attest a release SBOM (CycloneDX or SPDX JSON). */
  attest(project: string, release: string, sbom: BodyOf<operations['sbomAttest']>): Promise<AttestResult> {
    return this.post('/api/sbom/attest', { query: { project, release }, body: sbom });
  }

  /** Verify a release receipt's hash and signature (no key needed). */
  verify(receipt: BodyOf<operations['sbomVerify']>): Promise<VerifyResult> {
    return this.post('/api/sbom/verify', { body: receipt });
  }

  /** The receipt-signing public key (no key needed). */
  verifyKey(): Promise<ResponseOf<operations['sbomGetVerifyKey']>> {
    return this.get('/api/sbom/verify');
  }

  /** One release's receipt. */
  release(query: QueryOf<operations['sbomGetRelease']>): Promise<ResponseOf<operations['sbomGetRelease']>> {
    return this.get('/api/sbom/release', { query });
  }

  /** Projects on the key. */
  projects(): Promise<ResponseOf<operations['sbomListProjects']>> {
    return this.get('/api/sbom/projects');
  }
}
