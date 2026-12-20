# crypto-gemini-tools

Google Gemini (`@google/genai`) function calling tools in TypeScript for live crypto market data, Hyperliquid funding, and guarded limit orders across 10 exchanges, powered by the [Siebly](https://siebly.io) exchange SDKs.

Hyperliquid is the default exchange. Every exchange call goes through an official Siebly SDK, so there are no hand-written REST calls or hardcoded API URLs to maintain.

## Tools

| Function | What it does |
| --- | --- |
| `get_crypto_ticker` | Live best bid, best ask, mid and spread for one asset across all 10 exchanges |
| `get_crypto_orderbook` | Live L2 order book top levels, mid price and spread in bps |
| `get_crypto_candles` | Live OHLCV candlesticks |
| `get_crypto_markets` | Symbol and instrument search across exchanges |
| `get_hyperliquid_funding` | Live Hyperliquid perpetual funding rates, mark price and open interest |
| `prepare_or_place_limit_order` | Guarded limit order, dry run by default |

## Install

```bash
git clone https://github.com/harbourlark/crypto-gemini-tools.git
cd crypto-gemini-tools
npm install
npm run smoke   # live mainnet public data, no API keys needed
```

## Usage

```ts
import { GoogleGenAI, type Content } from "@google/genai";
import { cryptoGeminiTools, handleFunctionCalls } from "crypto-gemini-tools";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const contents: Content[] = [{ role: "user", parts: [{ text: "What is BTC funding on Hyperliquid right now?" }] }];

const response = await ai.models.generateContent({
  model: "gemini-2.5-flash",
  contents,
  config: { tools: cryptoGeminiTools },
});

if (response.functionCalls) {
  const modelContent = response.candidates?.[0]?.content;
  if (modelContent) contents.push(modelContent);
  contents.push({ role: "user", parts: await handleFunctionCalls(response.functionCalls) });
  // call generateContent again with the updated contents
}
```

Or run the complete multi-turn loop:

```ts
import { runCryptoGeminiAgent } from "crypto-gemini-tools";

const { text } = await runCryptoGeminiAgent("Compare the ETH spread on Hyperliquid, Binance and OKX");
console.log(text);
```

`runCryptoGeminiAgent` reads `GEMINI_API_KEY` or accepts an injected `client`. Also exported: `cryptoGeminiFunctionDeclarations`, `executeCryptoFunctionCall`, the Zod argument schemas, and the exchange helpers (`fetchTicker`, `fetchExchangeOrderBook`, `fetchCandles`, `searchMarkets`, `fetchHyperliquidPerps`, `prepareLimitOrder`).

## Orders and API key security

`prepare_or_place_limit_order` prepares the typed SDK request and checks it against the live mid price and a USD notional cap. It only submits when `dryRun: false` is passed explicitly and credentials are configured.

- Use strict IP whitelists on every exchange API key.
- Grant API keys only the minimum permissions needed for the capabilities you use (read only for market data agents).
- On Hyperliquid, use a dedicated API (agent) wallet rather than your main wallet key.
- Keep keys in environment variables or a secrets manager, never in prompts or source control.

## Siebly SDKs used

| Exchange | SDK |
| --- | --- |
| Hyperliquid | [@siebly/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| Binance | [binance](https://github.com/sieblyio/binance) |
| Bybit | [bybit-api](https://github.com/sieblyio/bybit-api) |
| OKX | [okx-api](https://github.com/sieblyio/okx-api) |
| Bitget | [bitget-api](https://github.com/sieblyio/bitget-api) |
| KuCoin | [kucoin-api](https://github.com/sieblyio/kucoin-api) |
| Gate.io | [gateio-api](https://github.com/sieblyio/gateio-api) |
| Coinbase | [coinbase-api](https://github.com/sieblyio/coinbase-api) |
| Kraken | [@siebly/kraken-api](https://github.com/sieblyio/kraken-api) |
| HTX | [@siebly/htx-api](https://github.com/sieblyio/htx-api) |

## Links

- Siebly: [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com)
- Docs: [docs.siebly.com](https://docs.siebly.com/)
- Hyperliquid SDK docs: [docs.siebly.com/hyperliquid](https://docs.siebly.com/hyperliquid/)

This project provides data and tooling only and is not financial advice.

## Licence

MIT
