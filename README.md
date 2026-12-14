# @tensorust/sdk

Typed TypeScript client for the Tensorust APIs. Types are generated from each service's published OpenAPI 3.1 document, so every path, query parameter, request body and response is checked at compile time.

| Client | Import | What it answers | Key env var | Plans |
| --- | --- | --- | --- | --- |
| `FeedClient` | `@tensorust/sdk/feed` | Is this business on a US restricted-party list, or owned by one? `hit` / `review` / `clear` with reasons, ownership exposure, verifiable badges | `TENSORUST_FEED_API_KEY` | https://tensorust.com/restricted-parties?channel=sdk |
| `PricesClient` | `@tensorust/sdk/prices` | What does this model cost right now, what changed, and what does my usage cost to the cent | `TENSORUST_PRICES_API_KEY` | https://prices.tensorust.com/checkout?plan=pro&interval=month&channel=sdk |
| `UasClient` | `@tensorust/sdk/uas` | Is this flight path in controlled, restricted or TFR airspace; fused Remote ID tracks with spoofing checks | `TENSORUST_UAS_API_KEY` | https://uas.tensorust.com/api/checkout?plan=pro&channel=sdk |
| `ProClient` | `@tensorust/sdk/pro` | Signed, verifiable SBOM attestations per release | `TENSORUST_PRO_API_KEY` | https://sbom.tensorust.com/api/checkout?product=sbom&plan=pro&channel=sdk |

Every client also reads `TENSORUST_API_KEY` when its product variable is unset.

## Install

From JSR (https://jsr.io/@tensorust/sdk):

```bash
npx jsr add @tensorust/sdk        # npm, pnpm, yarn
deno add jsr:@tensorust/sdk       # Deno
```

From GitHub:

```bash
npm install github:Mattbusel/tensorust-js
```

ESM only, zero runtime dependencies, Node 18+ (any runtime with `fetch` works; pass `{ fetch }` otherwise).

## Use

```ts
import { FeedClient } from '@tensorust/sdk/feed';
import { PricesClient } from '@tensorust/sdk/prices';
import { UasClient } from '@tensorust/sdk/uas';
import { ProClient } from '@tensorust/sdk/pro';

const feed = new FeedClient(); // TENSORUST_FEED_API_KEY
const r = await feed.screen('Huawei Technologies');
r.results[0].decision; // 'hit'
r.results[0].reasons;  // why

await feed.screenMany([{ name: 'Acme Supply LLC', country: 'US' }, { name: 'Hikvision' }]); // up to 25
await feed.exposure({ name: 'Huawei' });
await feed.badge('Acme Supply LLC', 'US'); // badge_url + verify link

const prices = new PricesClient({ apiKey: process.env.MY_PRICES_KEY });
const gpt4o = await prices.getPrice('openai', 'gpt-4o');
gpt4o.model.input; // USD per 1M input tokens
await prices.listChanges({ limit: 50 });
await prices.computeBill({ usage: [{ model: 'gpt-4o', input_tokens: 1_000_000, output_tokens: 100_000 }] });

const uas = new UasClient();
const check = await uas.airspaceCheck([{ lat: 38.8977, lon: -77.0365, alt_m: 60 }]);
check.hits; // prohibited areas, TFRs, facility map ceilings
await uas.ridAnalyze({ records: [/* Remote ID frames */] });

const pro = new ProClient();
await pro.attest('acme/api', '1.4.0', sbomJson); // CycloneDX or SPDX JSON
await pro.verify(receipt);                        // no key needed
```

### Any endpoint, still typed

Each client exposes `get`, `post`, `put` and `delete` over every path in its spec:

```ts
const flights = await uas.get('/api/v1/flights', { query: { uas_id: '1581F5FJD123' } });
const history = await prices.get('/v1/history/{provider}/{model}', { path: { provider: 'openai', model: 'gpt-4o' } });
```

The generated types are exported too (`FeedPaths`, `FeedComponents`, `FeedOperations`, and the same for the other APIs).

### Options

```ts
new FeedClient({
  apiKey: '...',                    // default: env var
  baseUrl: 'https://feed.tensorust.com',
  fetch: myFetch,                   // retries, proxies, tests
  headers: { 'x-request-id': id },  // sent on every call
});
```

### Errors

Every non-2xx response throws `TensorustError` with `status`, the parsed `body`, and `url`:

```ts
import { TensorustError } from '@tensorust/sdk';

try {
  await new PricesClient().getPrice('openai', 'gpt-4o');
} catch (e) {
  if (e instanceof TensorustError && e.status === 401) {
    // no or invalid key: plans at https://prices.tensorust.com/checkout?plan=pro&interval=month&channel=sdk
  }
  throw e;
}
```

## Develop

```bash
npm install
npm run generate        # regenerate src/generated from specs/
npm run generate:fetch  # refresh specs/ from the live services first
npm test                # build + unit tests (live tests skip)
TENSORUST_LIVE=1 npm test   # also runs read-only calls against production with your keys
```

## License

MIT, Tensorust LLC.
