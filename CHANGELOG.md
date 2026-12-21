# Changelog

## 0.1.1 - 2026-12-21

- Added lazy per-exchange public Siebly REST client caching (`src/clients.ts`: `getPublicClient`, `getHtxFuturesClient`, `clearClientCache`) across `orderbook.ts`, `candles.ts`, and `markets.ts`.
- Added strict input validation and exchange/coin deduplication (`src/validation.ts`: `validateSymbol`, `dedupeExchanges`, `normalizeCoins`).
- Added `exchanges` and `timeoutMs` defaults to `CryptoGeminiExecuteOptions`.
- Fixed stale credentials error message in `src/orders.ts` to reference the Gemini execution helpers.
- Expanded `npm run smoke` to verify declarations, read-only tool bundle, client caching, validation/guardrails, and live mainnet data across all 10 active Siebly SDKs.
- Expanded `README.md` and added `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 - 2026-12-20

- Initial release with 6 typed `@google/genai` function calling tools across all 10 active Siebly exchange SDKs.
