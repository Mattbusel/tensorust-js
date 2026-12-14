import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FeedClient, PricesClient, UasClient, ProClient, RouterClient, TensorustError } from '../dist/index.js';
import { FeedClient as FeedSub } from '@tensorust/sdk/feed';
import { PricesClient as PricesSub } from '@tensorust/sdk/prices';
import { UasClient as UasSub } from '@tensorust/sdk/uas';
import { ProClient as ProSub } from '@tensorust/sdk/pro';
import { RouterClient as RouterSub } from '@tensorust/sdk/router';

function mockFetch(responder = () => ({ status: 200, body: { ok: true } })) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = responder(url, init);
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return new Response(text, { status: r.status, headers: { 'content-type': r.type ?? 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

const ENV = ['TENSORUST_API_KEY', 'TENSORUST_FEED_API_KEY', 'TENSORUST_PRICES_API_KEY', 'TENSORUST_UAS_API_KEY', 'TENSORUST_PRO_API_KEY', 'TENSORUST_ROUTER_API_KEY'];
function withEnv(vars, fn) {
  const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    return fn();
  } finally {
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test('subpath exports resolve to the same classes', () => {
  assert.equal(FeedSub, FeedClient);
  assert.equal(PricesSub, PricesClient);
  assert.equal(UasSub, UasClient);
  assert.equal(ProSub, ProClient);
});

test('explicit apiKey is sent as Bearer', async () => {
  const f = mockFetch();
  await new FeedClient({ apiKey: 'k_explicit', fetch: f }).screen('Huawei Technologies', { country: 'CN' });
  const { url, init } = f.calls[0];
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://feed.tensorust.com/v1/screen');
  assert.equal(u.searchParams.get('name'), 'Huawei Technologies');
  assert.equal(u.searchParams.get('country'), 'CN');
  assert.equal(init.method, 'GET');
  assert.equal(init.headers.authorization, 'Bearer k_explicit');
});

test('product env var wins over TENSORUST_API_KEY; fallback works', () => {
  withEnv({ TENSORUST_PRICES_API_KEY: 'k_prices', TENSORUST_API_KEY: 'k_all' }, () => {
    assert.equal(new PricesClient({ fetch: mockFetch() }).apiKey, 'k_prices');
    assert.equal(new UasClient({ fetch: mockFetch() }).apiKey, 'k_all');
    assert.equal(new ProClient({ fetch: mockFetch() }).apiKey, 'k_all');
    assert.equal(new FeedClient({ fetch: mockFetch(), apiKey: 'k_x' }).apiKey, 'k_x');
  });
  withEnv({}, () => {
    const c = new FeedClient({ fetch: mockFetch() });
    assert.equal(c.hasKey, false);
  });
});

test('no key means no Authorization header', async () => {
  await withEnv({}, async () => {
    const f = mockFetch();
    await new ProClient({ fetch: f }).verifyKey();
    assert.equal(f.calls[0].init.headers.authorization, undefined);
    assert.equal(f.calls[0].url, 'https://sbom.tensorust.com/api/sbom/verify');
  });
});

test('path params are encoded', async () => {
  const f = mockFetch();
  await new PricesClient({ apiKey: 'k', fetch: f }).getPrice('openai', 'gpt-4o/mini x');
  assert.equal(f.calls[0].url, 'https://prices.tensorust.com/v1/prices/openai/gpt-4o%2Fmini%20x');
});

test('JSON body and content-type on POST', async () => {
  const f = mockFetch();
  await new UasClient({ apiKey: 'k', fetch: f }).airspaceCheck([{ lat: 38.8977, lon: -77.0365, alt_m: 60 }]);
  const { url, init } = f.calls[0];
  assert.equal(url, 'https://uas.tensorust.com/api/v1/airspace/check');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { points: [{ lat: 38.8977, lon: -77.0365, alt_m: 60 }] });
});

test('query + body together (attest, bill)', async () => {
  const f = mockFetch(() => ({ status: 201, body: { receipt: {} } }));
  await new ProClient({ apiKey: 'k', fetch: f }).attest('acme/api', '1.2.3', { bomFormat: 'CycloneDX', specVersion: '1.5' });
  const u = new URL(f.calls[0].url);
  assert.equal(u.pathname, '/api/sbom/attest');
  assert.equal(u.searchParams.get('project'), 'acme/api');
  assert.equal(u.searchParams.get('release'), '1.2.3');
  const g = mockFetch();
  await new PricesClient({ apiKey: 'k', fetch: g }).computeBill({ usage: [{ model: 'gpt-4o', input_tokens: 10 }] }, { period_days: 30 });
  assert.match(g.calls[0].url, /\/v1\/bill\?period_days=30$/);
});

test('baseUrl override strips trailing slash; extra headers sent', async () => {
  const f = mockFetch();
  await new FeedClient({ apiKey: 'k', fetch: f, baseUrl: 'http://localhost:9999/', headers: { 'x-trace': '1' } }).evidenceKey();
  assert.equal(f.calls[0].url, 'http://localhost:9999/v1/evidence-key');
  assert.equal(f.calls[0].init.headers['x-trace'], '1');
});

test('non-2xx throws TensorustError with status and parsed body', async () => {
  const f = mockFetch(() => ({ status: 401, body: { error: 'invalid API key' } }));
  await assert.rejects(new ProClient({ apiKey: 'bad', fetch: f }).me(), (e) => {
    assert.ok(e instanceof TensorustError);
    assert.equal(e.status, 401);
    assert.deepEqual(e.body, { error: 'invalid API key' });
    assert.match(e.message, /401: invalid API key/);
    assert.equal(e.url, 'https://sbom.tensorust.com/api/me');
    return true;
  });
});

test('non-JSON responses come back as text', async () => {
  const f = mockFetch(() => ({ status: 200, body: 'name,decision\nAcme,clear\n', type: 'text/csv' }));
  const out = await new FeedClient({ apiKey: 'k', fetch: f }).screenBatch([{ name: 'Acme' }], { format: 'csv' });
  assert.equal(typeof out, 'string');
  const errF = mockFetch(() => ({ status: 503, body: 'upstream down', type: 'text/plain' }));
  await assert.rejects(new FeedClient({ apiKey: 'k', fetch: errF }).status(), (e) => e.status === 503 && e.body === 'upstream down');
});

test('missing path parameter is a clear error', async () => {
  const c = new PricesClient({ apiKey: 'k', fetch: mockFetch() });
  await assert.rejects(c.get('/v1/prices/{provider}/{model}', { path: { provider: 'openai' } }), /missing path parameter "model"/);
});

test('RouterClient: only a router key is sent; route posts JSON', async () => {
  withEnv({ TENSORUST_API_KEY: 'k_all' }, () => {
    assert.equal(new RouterClient({ fetch: mockFetch() }).hasKey, false);
  });
  withEnv({ TENSORUST_ROUTER_API_KEY: 'trk_x' }, () => {
    assert.equal(new RouterClient({ fetch: mockFetch() }).hasKey, true);
  });
  await withEnv({}, async () => {
    const f = mockFetch();
    await new RouterClient({ fetch: f }).route({ prompt: 'What is 2+2?', models: ['openai/gpt-4o-mini'] });
    assert.equal(f.calls[0].url, 'https://router.tensorust.com/v1/route');
    assert.equal(f.calls[0].init.method, 'POST');
    assert.equal(f.calls[0].init.headers.authorization, undefined);
    assert.deepEqual(JSON.parse(f.calls[0].init.body), { prompt: 'What is 2+2?', models: ['openai/gpt-4o-mini'] });
  });
  assert.equal(RouterSub, RouterClient);
});

test('SpendClient: free audit posts CSV without a key; plan routes send the asp key', async () => {
  const { SpendClient: SpendSub } = await import('@tensorust/sdk/spend');
  const { SpendClient } = await import('../dist/index.js');
  assert.equal(SpendSub, SpendClient);
  await withEnv({ TENSORUST_API_KEY: 'k_all' }, async () => {
    const f = mockFetch();
    await new SpendClient({ fetch: f }).audit('date,model,input_tokens,output_tokens\n2026-11-01,gpt-4o,1000,10\n');
    assert.equal(f.calls[0].url, 'https://spend.tensorust.com/audit?channel=sdk-js');
    assert.equal(f.calls[0].init.method, 'POST');
    assert.equal(f.calls[0].init.headers.authorization, undefined);
    assert.equal(f.calls[0].init.headers['content-type'], 'text/csv');
  });
  const f = mockFetch();
  const c = new SpendClient({ apiKey: 'asp_live_x', fetch: f });
  await c.budgetCheck('teams/Search');
  await c.audit({ data: [] });
  assert.equal(f.calls[0].url, 'https://spend.tensorust.com/v1/budget/check?scope=teams%2FSearch');
  assert.equal(f.calls[0].init.headers.authorization, 'Bearer asp_live_x');
  assert.equal(f.calls[1].init.headers['content-type'], 'application/json');
});

test('feed: kyb and global routes', async () => {
  const f = mockFetch(() => ({ status: 200, body: { decision: 'review' } }));
  const c = new FeedClient({ apiKey: 'urp_test', fetch: f });
  const r = await c.kyb({ company: { name: 'Acme Trading Ltd', country: 'GB' }, owners: [{ name: 'Jane Doe', type: 'person', pct: 60 }] });
  assert.equal(r.decision, 'review');
  assert.equal(String(f.calls[0].url), 'https://feed.tensorust.com/v1/kyb');
  assert.equal(f.calls[0].init.method, 'POST');
  assert.equal(JSON.parse(f.calls[0].init.body).owners[0].pct, 60);
  await c.globalChanges({ since: '2026-12-14', list: 'eu_fsf' });
  assert.match(String(f.calls[1].url), /\/v1\/global\/changes\?.*list=eu_fsf/);
  await c.globalAsOf({ name: 'Sovcomflot', date: '2026-12-20' });
  assert.match(String(f.calls[2].url), /\/v1\/global\/as-of\?.*date=2026-12-20/);
  await c.globalLists();
  assert.equal(String(f.calls[3].url), 'https://feed.tensorust.com/v1/global/lists');
});
