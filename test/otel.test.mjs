import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { CostSpanProcessor, CostPricer, PriceTable, loadPriceTable, PRO_PRICES_URL, FREE_PRICES_URL } from '../dist/otel.js';
import { CostSpanProcessor as Sub } from '@tensorust/sdk/otel';

const FREE = {
  generated: '2026-12-14',
  models: [
    { provider: 'openai', model: 'gpt-4o', aliases: [], input: 2.5, output: 10, cache_read: 1.25, cache_write: {}, batch_input: 1.25, batch_output: 5,
      other_tiers: { priority: { input: 4.25, output: 17 } } },
    { provider: 'anthropic', model: 'claude-sonnet-4-6', aliases: [], input: 3, output: 15, cache_read: 0.3, cache_write: { '5m': 3.75, '1h': 6 },
      long_context: { threshold_tokens: 200000, input: 6, output: 22.5, cache_read: 0.6, cache_write: { '5m': 7.5, '1h': 12 } } },
    { provider: 'bedrock', model: 'us.anthropic.claude-sonnet-4-6-v1:0', aliases: [], input: 3.3, output: 16.5 },
    { provider: 'openai', model: 'text-embedding-3-small', aliases: [], input: 0.02, output: null },
  ],
};
const PRO = { prices_as_of: '2026-12-14T17:00:00.000Z', models: [...FREE.models, { provider: 'openrouter-hosts', model: 'pro-only/model@host', aliases: ['pro-only-model'], input: 1, output: 2 }] };

function fakeFetch(key = 'lpp_live_test') {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, auth: init?.headers?.authorization });
    if (url === PRO_PRICES_URL) {
      if (init?.headers?.authorization !== `Bearer ${key}`) return new Response('{"error":"missing API key"}', { status: 401 });
      return new Response(JSON.stringify(PRO));
    }
    if (url === FREE_PRICES_URL) return new Response(JSON.stringify(FREE));
    return new Response('nope', { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

const chat = (model, extra = {}) => ({ 'gen_ai.operation.name': 'chat', 'gen_ai.request.model': model, 'gen_ai.usage.input_tokens': 1_000_000, 'gen_ai.usage.output_tokens': 1_000_000, ...extra });

test('subpath export resolves', () => assert.equal(Sub, CostSpanProcessor));

test('real SDK: cost lands on the exported span', async () => {
  const cost = await CostSpanProcessor.create({ fetch: fakeFetch(), proKeyFromEnv: false });
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [cost, new SimpleSpanProcessor(exporter)] });
  const tracer = provider.getTracer('t');
  tracer.startActiveSpan('chat gpt-4o', (s) => { s.setAttributes(chat('gpt-4o', { 'gen_ai.provider.name': 'openai' })); s.end(); });
  tracer.startActiveSpan('http', (s) => { s.setAttribute('http.method', 'GET'); s.end(); });
  await provider.forceFlush();
  const spans = Object.fromEntries(exporter.getFinishedSpans().map((s) => [s.name, s]));
  await provider.shutdown();
  const a = spans['chat gpt-4o'].attributes;
  assert.equal(a['gen_ai.usage.cost.amount'], 12.5);
  assert.equal(a['gen_ai.usage.cost.currency'], 'USD');
  assert.equal(a['gen_ai.usage.cost.source'], 'local');
  assert.equal(a['gen_ai.usage.cost.pricing.id'], 'llm-prices');
  assert.match(a['gen_ai.usage.cost.pricing.version'], /^sha256:[0-9a-f]{64}$/);
  assert.equal(spans.http.attributes['gen_ai.usage.cost.amount'], undefined);
});

test('pricing rules: cache, long context, tiers, batch, embeddings, dated ids, Bedrock ids', async () => {
  const p = new CostPricer(await PriceTable.parse(JSON.stringify(FREE)));
  const amt = (a) => p.attributes(a)['gen_ai.usage.cost.amount'];
  // input includes cache reads (semconv): 50k input of which 45k cached, 3.5k cache writes
  const c = amt({ 'gen_ai.provider.name': 'anthropic', 'gen_ai.request.model': 'claude-sonnet-4-6', 'gen_ai.usage.input_tokens': 50548,
    'gen_ai.usage.cache_read.input_tokens': 45000, 'gen_ai.usage.cache_write.input_tokens': 3500, 'gen_ai.usage.output_tokens': 1024 });
  assert.ok(Math.abs(c - 0.048129) < 1e-9, String(c));
  assert.equal(amt(chat('claude-sonnet-4-6', { 'gen_ai.usage.input_tokens': 300_000, 'gen_ai.usage.output_tokens': 0 })), 1.8);
  assert.equal(amt(chat('gpt-4o', { 'openai.response.service_tier': 'priority' })), 21.25);
  assert.equal(amt(chat('gpt-4o', { 'llm_prices.batch': true })), 6.25);
  assert.equal(amt(chat('gpt-4o-2024-08-06')), 12.5);
  assert.equal(amt(chat('text-embedding-3-small', { 'gen_ai.usage.output_tokens': 0 })), 0.02);
  assert.equal(amt(chat('us.anthropic.claude-sonnet-4-6-v1:0')), 19.8);
  assert.equal(amt(chat('claude-sonnet-4-6', { 'gen_ai.provider.name': 'aws.bedrock' })), undefined);
  assert.equal(amt(chat('gpt-4o', { 'gen_ai.provider.name': 'openai', 'server.address': 'openrouter.ai' })), undefined);
});

test('unpriced spans are flagged, never zero', async () => {
  const p = new CostPricer(await PriceTable.parse(JSON.stringify(FREE)), 'llm-prices', { onUnpriced: 'error_attribute' });
  assert.deepEqual(p.attributes(chat('no-such-model')), { 'llm_prices.unpriced': 'unknown_model', 'error.type': 'llm_prices.unpriced' });
  assert.equal(p.attributes(chat('gpt-4o', { 'gen_ai.provider.name': 'ollama' }))['llm_prices.unpriced'], 'unknown_provider');
  assert.equal(p.attributes(chat('gpt-4o', { 'gen_ai.usage.input_tokens': -1 }))['llm_prices.unpriced'], 'invalid_usage');
  assert.equal(p.attributes(chat('gpt-4o', { 'openai.response.service_tier': 'flex' }))['llm_prices.unpriced'], 'unpriced_tier');
  assert.deepEqual(p.attributes({ 'gen_ai.request.model': 'gpt-4o' }), {});
});

test('Pro key: live table, key sent only to the Pro feed', async () => {
  const f = fakeFetch();
  const cost = await CostSpanProcessor.create({ proKey: 'lpp_live_test', fetch: f, refreshMs: 0 });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, PRO_PRICES_URL);
  assert.equal(f.calls[0].auth, 'Bearer lpp_live_test');
  assert.equal(cost.table.generated, '2026-12-14T17:00:00.000Z');
  assert.equal(cost.pricer.attributes(chat('pro-only-model'))['gen_ai.usage.cost.amount'], 3);
  await cost.shutdown();
  const free = fakeFetch();
  await CostSpanProcessor.create({ fetch: free, proKeyFromEnv: false });
  assert.equal(free.calls[0].url, FREE_PRICES_URL);
  assert.equal(free.calls[0].auth, undefined);
});

test('rejected Pro key says where keys are issued', async () => {
  await assert.rejects(loadPriceTable({ proKey: 'wrong', fetch: fakeFetch() }), /not accepted.*prices\.tensorust\.com/);
});

test('live: free release table and (with LLM_PRICES_KEY) the Pro feed', { skip: !process.env.TENSORUST_LIVE }, async () => {
  const free = await loadPriceTable();
  assert.ok(free.rows.length > 300);
  assert.ok(new CostPricer(free).attributes(chat('gpt-4o', { 'gen_ai.provider.name': 'openai' }))['gen_ai.usage.cost.amount'] > 0);
  if (process.env.LLM_PRICES_KEY) {
    const pro = await loadPriceTable({ proKey: process.env.LLM_PRICES_KEY });
    assert.ok(pro.rows.length > free.rows.length);
  }
});
