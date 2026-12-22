# Changelog

## 0.2.0 - 2026-12-22

- Added pure zero-network `crypto-gemini-tools/analytics` subpath (`src/analytics.ts`, also re-exported from root): `computeOrderBookImbalance`, `summariseCrossExchangeSpread`, `summariseCandles`, and `rankHyperliquidFundingExtremes`.
- Added 4 new typed `@google/genai` function calling tools (`analyse_crypto_orderbook_imbalance`, `analyse_cross_exchange_spread`, `analyse_hyperliquid_funding_extremes`, `analyse_crypto_candles`; 10 tools total by default, toggleable via `includeAnalyticsTools`).
- Added deterministic `node:test` unit test suite (`test/analytics.test.mjs`) wired into `npm test`, `prepublishOnly`, and Node 20/22 CI.
- Extended `npm run smoke` to verify all 10 declarations, bundle option combinations, `includeAnalyticsTools: false` guardrails, and live mainnet analytics tool execution across all 10 active Siebly SDKs.
- Updated `README.md` and `package.json` exports map (`.`, `./analytics`, `./package.json`).

## 0.1.1 - 2026-12-21

- Added lazy per-exchange public Siebly REST client caching (`src/clients.ts`: `getPublicClient`, `getHtxFuturesClient`, `clearClientCache`) across `orderbook.ts`, `candles.ts`, and `markets.ts`.
- Added strict input validation and exchange/coin deduplication (`src/validation.ts`: `validateSymbol`, `dedupeExchanges`, `normalizeCoins`).
- Added `exchanges` and `timeoutMs` defaults to `CryptoGeminiExecuteOptions`.
- Fixed stale credentials error message in `src/orders.ts` to reference the Gemini execution helpers.
- Expanded `npm run smoke` to verify declarations, read-only tool bundle, client caching, validation/guardrails, and live mainnet data across all 10 active Siebly SDKs.
- Expanded `README.md` and added `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 - 2026-12-20

- Initial release with 6 typed `@google/genai` function calling tools across all 10 active Siebly exchange SDKs.
