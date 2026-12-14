# Changelog

## 0.1.0 - 2026-12-14

- First release. Typed clients generated from the published OpenAPI 3.1 documents:
  `FeedClient` (restricted-party screening), `PricesClient` (LLM prices Pro), `UasClient` (UAS Pro),
  `ProClient` (SBOM Attest Pro and the shared Pro API).
- Subpath exports `@tensorust/sdk/feed`, `/prices`, `/uas`, `/pro`.
- Keys from `TENSORUST_<PRODUCT>_API_KEY`, then `TENSORUST_API_KEY`; sent as `Authorization: Bearer`.
- `TensorustError { status, body, url }` for every non-2xx response.
- Typed low-level `get` / `post` / `put` / `delete` over every path in each spec.
- Zero runtime dependencies; ESM; Node 18+ (or any runtime with `fetch`).
