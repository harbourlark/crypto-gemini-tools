# crypto-gemini-tools

[![npm version](https://img.shields.io/npm/v/crypto-gemini-tools.svg)](https://www.npmjs.com/package/crypto-gemini-tools)
[![CI](https://github.com/harbourlark/crypto-gemini-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/crypto-gemini-tools/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Typed Google Gemini (`@google/genai`) function calling tools in TypeScript for live crypto market data, Hyperliquid perpetual funding, L2 order books, OHLCV candlesticks, instrument lookup, and guarded limit orders across 10 exchanges, powered by the [Siebly](https://siebly.io) exchange SDKs ([docs.siebly.com](https://docs.siebly.com/) | [siebly.com](https://siebly.com)).

Hyperliquid is the default exchange. Every exchange call goes through a leading community maintained open-source Siebly SDK with lazy per-exchange client caching, so there are no hand-written REST calls or hardcoded API URLs to maintain.

## Architecture

```text
  User prompt
       |
       v
  GoogleGenAI (@google/genai)  <---  cryptoGeminiTools (10 FunctionDeclarations + JSON Schemas)
       |
       |  response.functionCalls
       v
  handleFunctionCalls() / executeCryptoFunctionCall()
       |  (Zod validation, symbol checks, exchange deduplication, dry-run & notional guardrails)
       v
  Lazy Siebly REST client cache (src/clients.ts)
       |
       +--> @siebly/hyperliquid-api  (default: L2 book, candles, markets, perp funding, orders)
       +--> binance, bybit-api, okx-api, bitget-api, kucoin-api,
            gateio-api, coinbase-api, @siebly/kraken-api, @siebly/htx-api
```

## Quick start (zero API keys for public data)

```bash
git clone https://github.com/harbourlark/crypto-gemini-tools.git
cd crypto-gemini-tools
npm install
npm test
npm run smoke
```

`npm run smoke` runs live mainnet calls across all 10 exchanges (Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, HTX), checks the client cache, validates guardrails, and tests a dry-run Hyperliquid limit order with zero exchange keys and no Gemini key.

To run the full Gemini multi-turn agent example:

```bash
export GEMINI_API_KEY="your-gemini-api-key"
npm run agent -- "Compare BTC spread on Hyperliquid, Binance and OKX, and show Hyperliquid BTC funding"
```

## Usage

### 1. Manual function-calling loop with `@google/genai`

```ts
import { GoogleGenAI, type Content } from "@google/genai";
import { cryptoGeminiTools, handleFunctionCalls } from "crypto-gemini-tools";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const contents: Content[] = [
  { role: "user", parts: [{ text: "What is BTC funding on Hyperliquid right now?" }] },
];

const response = await ai.models.generateContent({
  model: "gemini-2.5-flash",
  contents,
  config: { tools: cryptoGeminiTools },
});

if (response.functionCalls?.length) {
  const modelContent = response.candidates?.[0]?.content;
  if (modelContent) contents.push(modelContent);
  contents.push({
    role: "user",
    parts: await handleFunctionCalls(response.functionCalls),
  });
  // Call ai.models.generateContent again with updated contents
}
```

### 2. Complete multi-turn loop with `runCryptoGeminiAgent`

```ts
import { runCryptoGeminiAgent } from "crypto-gemini-tools";

const { text, turns } = await runCryptoGeminiAgent(
  "Compare ETH bid/ask spreads on Hyperliquid, Binance and Coinbase",
  {
    model: "gemini-2.5-flash",
    includeOrderTool: false, // read-only mode (9 market data + analytics tools)
    exchanges: ["hyperliquid", "binance", "coinbase"],
  },
);
console.log(text, { turns });
```

## Tools

| Function | Description | Default scope |
| --- | --- | --- |
| `get_crypto_ticker` | Live best bid, best ask, mid price and spread in bps | All 10 exchanges (led by Hyperliquid) |
| `get_crypto_orderbook` | Live L2 order book top levels, mid price, spread in bps and latency | `hyperliquid`, depth `10` |
| `get_crypto_candles` | Live OHLCV candlesticks (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`) | `hyperliquid`, `1h`, `24` candles |
| `get_crypto_markets` | Live instrument specs (symbol, status, tick/step/min size, max leverage) | All 10 exchanges, limit `20` |
| `get_hyperliquid_funding` | Live Hyperliquid perpetual funding (hourly & annualised), OI, mark/oracle/mid | Top `15` by 24h notional volume |
| `prepare_or_place_limit_order` | Guarded limit order checked against live mid & USD notional cap | `dryRun: true` (never submits unless explicit) |
| `analyse_crypto_orderbook_imbalance` | Live L2 notional bid/ask imbalance, bid share, spread in bps and directional bias | `hyperliquid`, top `10` levels |
| `analyse_cross_exchange_spread` | Cross-exchange lowest ask, highest bid, median mid, dispersion bps and crossed spread bps | All 10 exchanges |
| `analyse_hyperliquid_funding_extremes` | Scans live Hyperliquid perp funding rates and ranks highest positive / most negative tails | Top `5` each, min `$1M` 24h volume |
| `analyse_crypto_candles` | Live OHLCV return, VWAP, average intrabar range bps and realised log-return volatility bps | `hyperliquid`, `1h`, `24` candles |

### Pure analytics subpath (`crypto-gemini-tools/analytics`)

Import the deterministic analytics helpers directly with zero network calls for testing, backtesting pipelines, or custom Gemini tools:

```ts
import {
  computeOrderBookImbalance,
  summariseCrossExchangeSpread,
  summariseCandles,
  rankHyperliquidFundingExtremes,
} from "crypto-gemini-tools/analytics";
```

## Options (`CryptoGeminiExecuteOptions` / `RunCryptoGeminiAgentOptions`)

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `includeOrderTool` | `boolean` | `true` | Set `false` for read-only market agents (removes `prepare_or_place_limit_order`) |
| `includeAnalyticsTools` | `boolean` | `true` | Set `false` to expose only the 6 core data/order tools (5 if `includeOrderTool` is also `false`) |
| `exchanges` | `ExchangeId[]` | All 10 | Default exchange subset when the model omits `exchanges` |
| `timeoutMs` | `number` | SDK default | Per-exchange timeout for market catalogue queries |
| `credentials` | `ExchangeCredentials` | `undefined` | Required only when submitting orders with `dryRun: false` |
| `maxNotionalUsd` | `number` | `100` | Hard USD notional cap enforced before any order is prepared or sent |
| `maxDistanceFromMidBps` | `number` | `1000` | Rejects limit prices more than 10% away from the live mid price |
| `model` | `string` | `"gemini-2.5-flash"` | Gemini model ID used by `runCryptoGeminiAgent` |
| `maxTurns` | `number` | `8` | Maximum model/tool round trips in `runCryptoGeminiAgent` |

## Supported exchanges (all 10 active Siebly SDKs)

| Exchange | Siebly SDK | Docs | GitHub |
| --- | --- | --- | --- |
| Hyperliquid | [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| Binance | [`binance`](https://www.npmjs.com/package/binance) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/binance](https://github.com/sieblyio/binance) |
| Bybit | [`bybit-api`](https://www.npmjs.com/package/bybit-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) |
| OKX | [`okx-api`](https://www.npmjs.com/package/okx-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) |
| Bitget | [`bitget-api`](https://www.npmjs.com/package/bitget-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) |
| KuCoin | [`kucoin-api`](https://www.npmjs.com/package/kucoin-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) |
| Gate.io | [`gateio-api`](https://www.npmjs.com/package/gateio-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) |
| Coinbase | [`coinbase-api`](https://www.npmjs.com/package/coinbase-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) |
| Kraken | [`@siebly/kraken-api`](https://www.npmjs.com/package/@siebly/kraken-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) |
| HTX | [`@siebly/htx-api`](https://www.npmjs.com/package/@siebly/htx-api) | [docs.siebly.com](https://docs.siebly.com/) | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) |

## API key security and order guardrails

Public market data calls require no credentials. If you enable live order submission (`dryRun: false`) with exchange credentials:

- **Strict IP whitelists**: Always bind centralised exchange API keys to the exact egress IP address(es) running your service.
- **Minimum permissions**: Grant only the minimum permissions required (for example, spot or perp trading without withdrawal rights).
- **Hyperliquid API wallets**: Prefer a dedicated Hyperliquid API wallet (agent key) with trading-only permissions instead of your main wallet private key.
- **Safe defaults**: `prepare_or_place_limit_order` defaults to `dryRun: true`, enforces `maxNotionalUsd` (default `100`), and rejects limit prices further than `maxDistanceFromMidBps` (default `1000` bps) from the live mid price.

See [SECURITY.md](./SECURITY.md) for reporting vulnerabilities.

## Troubleshooting

- **`Set GEMINI_API_KEY or pass options.client`**: Export `GEMINI_API_KEY` in your environment or pass a configured `GoogleGenAI` instance via `options.client`.
- **Single-venue timeout or geo-restriction**: `get_crypto_ticker` and `get_crypto_markets` use `Promise.allSettled` and return partial results alongside an `errors` array, so one unreachable venue does not fail the tool call. Pass `exchanges` to narrow the active venues.
- **Resetting cached SDK clients**: Call `clearClientCache()` in tests or long-running processes if you want fresh public REST client instances.

## Related Siebly starters and MCP tools

- [hyperliquid-api-mcp](https://github.com/harbourlark/hyperliquid-api-mcp) - Model Context Protocol server for Hyperliquid
- [crypto-exchange-mcp-server](https://github.com/harbourlark/crypto-exchange-mcp-server) - Multi-exchange MCP server across all 10 Siebly SDKs
- [crypto-openai-agent-tools](https://github.com/harbourlark/crypto-openai-agent-tools) - OpenAI Agents SDK tools across 10 exchanges
- [crypto-anthropic-tools](https://github.com/harbourlark/crypto-anthropic-tools) - Anthropic Claude SDK tools across 10 exchanges
- [crypto-ai-sdk-tools](https://github.com/harbourlark/crypto-ai-sdk-tools) - Vercel AI SDK tools across 10 exchanges
- [siebly.io](https://siebly.io) | [siebly.com](https://siebly.com) | [docs.siebly.com](https://docs.siebly.com/)

## Licence

MIT. See [LICENSE](./LICENSE).
