# Changelog


## 0.5.0 - 2026-12-14

- `@tensorust/sdk/otel`: `CostSpanProcessor`, an OpenTelemetry span processor (sdk-trace-base 1.x and 2.x, no
  dependencies) that writes `gen_ai.usage.cost.amount`, `.currency`, `.source`, `.pricing.id` and `.pricing.version`
  on GenAI spans from their token counts (GenAI semantic conventions, OpenLLMetry and OpenInference attributes),
  priced with the free llm-prices table. With an [llm-prices Pro](https://prices.tensorust.com/?channel=otel-js) key
  (`proKey`, or `TENSORUST_PRICES_API_KEY` / `LLM_PRICES_KEY`) it prices from the live table, reloaded hourly.
  Also `CostPricer`, `PriceTable` and `loadPriceTable` for pricing attributes anywhere else.

## 0.4.0 - 2026-12-14

- `FeedClient`: global sanctions screening. `kyb()` (POST /v1/kyb) screens a company, its owners and officers
  against the OFAC SDN and non-SDN, UN Security Council, EU, UK, Canada and Australia sanctions lists and the US
  restricted lists, with the OFAC 50 Percent Rule and the EU and UK ownership-and-control tests. `globalLists()`,
  `globalChanges()` and `globalAsOf()` (Global Pro). Specs refreshed from the live services.

## 0.3.0 - 2026-12-14

- `SpendClient` (`@tensorust/sdk/spend`) for AI Spend (https://spend.tensorust.com). `audit()` runs the free audit
  of an OpenAI or Anthropic usage export, AWS CUR (Bedrock), Google Cloud billing export (Vertex AI), Azure cost
  export (Azure OpenAI) or OpenRouter activity and returns the monthly spend and savings found, no key. With a plan
  key (`TENSORUST_SPEND_API_KEY`): `overview`, `savings`, `anomalies`, `budgets`, `budgetCheck`, `lease` / `settle`
  / `record`, `connect`, `upload`, `sync`, `route`, `reports`. Types generated from
  https://spend.tensorust.com/openapi.json.

## 0.2.0 - 2026-12-14

- `RouterClient` for the Spend Router (router.tensorust.com): `route`, `reportUsage`, `usage`, `decide`,
  `checkGrounding`, `models`, `benchmark`, typed from its OpenAPI 3.1 document. Subpath export `@tensorust/sdk/router`.
- Key from `TENSORUST_ROUTER_API_KEY` only (`trk_...`); without one, routing and grounding run as the keyless demo.

## 0.1.0 - 2026-12-14

- First release. Typed clients generated from the published OpenAPI 3.1 documents:
  `FeedClient` (restricted-party screening), `PricesClient` (LLM prices Pro), `UasClient` (UAS Pro),
  `ProClient` (SBOM Attest Pro and the shared Pro API).
- Subpath exports `@tensorust/sdk/feed`, `/prices`, `/uas`, `/pro`.
- Keys from `TENSORUST_<PRODUCT>_API_KEY`, then `TENSORUST_API_KEY`; sent as `Authorization: Bearer`.
- `TensorustError { status, body, url }` for every non-2xx response.
- Typed low-level `get` / `post` / `put` / `delete` over every path in each spec.
- Zero runtime dependencies; ESM; Node 18+ (or any runtime with `fetch`).
