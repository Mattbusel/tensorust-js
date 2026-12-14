// Read-only calls against production. Run with TENSORUST_LIVE=1 and keys in
// TENSORUST_FEED_API_KEY / TENSORUST_PRICES_API_KEY / TENSORUST_UAS_API_KEY.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FeedClient, PricesClient, UasClient, ProClient, RouterClient, TensorustError } from '../dist/index.js';

const live = process.env.TENSORUST_LIVE === '1';
const opt = (envVar) => ({ skip: !live ? 'set TENSORUST_LIVE=1' : !process.env[envVar] ? `${envVar} not set` : false });

test('feed: screen Huawei Technologies is a hit', opt('TENSORUST_FEED_API_KEY'), async () => {
  const r = await new FeedClient().screen('Huawei Technologies');
  assert.equal(r.count, 1);
  assert.equal(r.results[0].decision, 'hit');
  assert.ok(r.results[0].reasons.length > 0);
});

test('feed: evidence key (public)', { skip: !live && 'set TENSORUST_LIVE=1' }, async () => {
  const r = await new FeedClient({ apiKey: '' }).evidenceKey();
  assert.equal(r.algorithm, 'Ed25519');
  assert.match(r.pem, /BEGIN PUBLIC KEY/);
});

test('prices: openai/gpt-4o', opt('TENSORUST_PRICES_API_KEY'), async () => {
  const r = await new PricesClient().getPrice('openai', 'gpt-4o');
  assert.equal(r.model.provider, 'openai');
  assert.equal(r.model.model, 'gpt-4o');
  assert.equal(typeof r.model.input, 'number');
});

test('prices: changes limit=2', opt('TENSORUST_PRICES_API_KEY'), async () => {
  const r = await new PricesClient().listChanges({ limit: 2 });
  assert.ok(Array.isArray(r.events));
  assert.ok(r.events.length <= 2);
  assert.equal(typeof r.next_cursor, 'number');
});

test('uas: me', opt('TENSORUST_UAS_API_KEY'), async () => {
  const r = await new UasClient().me();
  assert.equal(r.status, 'active');
  assert.ok(r.plan);
});

test('uas: airspace check over the White House is flagged', opt('TENSORUST_UAS_API_KEY'), async () => {
  const r = await new UasClient().airspaceCheck([{ lat: 38.8977, lon: -77.0365, alt_m: 60 }]);
  assert.ok(Array.isArray(r.hits));
  assert.ok(r.hits.some((h) => h.severity === 'critical'));
});

test('pro: verify key is public', { skip: !live && 'set TENSORUST_LIVE=1' }, async () => {
  const r = await new ProClient({ apiKey: '' }).verifyKey();
  assert.equal(r.alg, 'Ed25519');
  assert.equal(typeof r.public_key, 'string');
});

test('pro: /api/me without a key is a 401 TensorustError', { skip: !live && 'set TENSORUST_LIVE=1' }, async () => {
  await assert.rejects(new ProClient({ apiKey: '' }).me(), (e) => {
    assert.ok(e instanceof TensorustError);
    assert.equal(e.status, 401);
    assert.equal(typeof e.body.error, 'string');
    return true;
  });
});

test('router: keyless demo route and grounding', { skip: !live && 'set TENSORUST_LIVE=1' }, async () => {
  const c = new RouterClient({ apiKey: '' });
  const r = await c.route({ prompt: 'What is 2+2?', models: ['openai/gpt-4o', 'openai/gpt-4o-mini'] });
  assert.equal(r.demo, true);
  assert.ok(['openai/gpt-4o', 'openai/gpt-4o-mini'].includes(r.model));
  const g = await c.checkGrounding({ source: 'Revenue was $5M in 2024.', answer: 'Revenue was $7M.' });
  assert.equal(g.flagged, true);
});
