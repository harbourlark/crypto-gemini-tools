import type { FunctionCall, Part } from "@google/genai";
import {
  ALL_EXCHANGES,
  clearClientCache,
  createCryptoGeminiTools,
  cryptoGeminiFunctionDeclarations,
  cryptoGeminiTools,
  dedupeExchanges,
  executeCryptoFunctionCall,
  getHtxFuturesClient,
  getPublicClient,
  handleFunctionCalls,
  type CryptoGeminiExecuteOptions,
} from "../index.js";

let passed = 0;
let failed = 0;
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS " : "FAIL ") + label + (detail ? " | " + detail : ""));
}

function getOutput(part: Part): Record<string, unknown> | undefined {
  const response = part.functionResponse?.response;
  if (response && "error" in response) console.log("  error:", response.error);
  const out = response?.output;
  return out && typeof out === "object" ? Object.fromEntries(Object.entries(out)) : undefined;
}

function getError(part: Part): string | undefined {
  const response = part.functionResponse?.response;
  if (response && "error" in response && typeof response.error === "string") return response.error;
  return undefined;
}

async function call(
  name: string,
  args: Record<string, unknown>,
  options: CryptoGeminiExecuteOptions = {},
): Promise<Part> {
  const fc: FunctionCall = { id: name + "-smoke", name, args };
  return executeCryptoFunctionCall(fc, options);
}

// 1. Declarations & tool bundles
const expected = [
  "get_crypto_ticker",
  "get_crypto_orderbook",
  "get_crypto_candles",
  "get_crypto_markets",
  "get_hyperliquid_funding",
  "prepare_or_place_limit_order",
];
const names = cryptoGeminiFunctionDeclarations.map((d) => d.name);
check(
  "6 FunctionDeclarations with JSON schemas",
  expected.every((n) => names.includes(n)) &&
    cryptoGeminiFunctionDeclarations.every((d) => typeof d.parametersJsonSchema === "object" && !!d.description),
  names.join(", "),
);
check("Default tool bundle has 6 tools", cryptoGeminiTools.length === 1 && cryptoGeminiTools[0]?.functionDeclarations?.length === 6);
const readOnlyTools = createCryptoGeminiTools({ includeOrderTool: false });
check("Read-only tool bundle omits order tool", readOnlyTools[0]?.functionDeclarations?.length === 5);

// 2. Lazy Siebly client cache
clearClientCache();
const hl1 = getPublicClient("hyperliquid");
const hl2 = getPublicClient("hyperliquid");
const htxF1 = getHtxFuturesClient();
const htxF2 = getHtxFuturesClient();
clearClientCache();
const hl3 = getPublicClient("hyperliquid");
check("Lazy Siebly REST client cache reuses & clears cleanly", hl1 === hl2 && htxF1 === htxF2 && hl1 !== hl3);

// 3. Validation & exchange deduplication
const deduped = dedupeExchanges(["hyperliquid", "binance", "hyperliquid", "okx"]);
check("dedupeExchanges preserves order & removes duplicates", deduped.join(",") === "hyperliquid,binance,okx", deduped.join(","));

const blankSymErr = getError(await call("get_crypto_ticker", { symbol: "   " }));
check("Rejects blank symbol", typeof blankSymErr === "string" && blankSymErr.length > 0, blankSymErr ?? "");

const badExErr = getError(await call("get_crypto_orderbook", { exchange: "notanexchange", symbol: "BTC" }));
check("Rejects unknown exchange", typeof badExErr === "string" && badExErr.length > 0, badExErr?.slice(0, 80) ?? "");

const disabledOrderErr = getError(
  await call(
    "prepare_or_place_limit_order",
    { exchange: "hyperliquid", symbol: "BTC", side: "buy", size: 0.001, price: 50000 },
    { includeOrderTool: false },
  ),
);
check("Respects includeOrderTool: false", typeof disabledOrderErr === "string" && disabledOrderErr.includes("disabled"), disabledOrderErr ?? "");

const unknownFnErr = getError(await call("unknown_crypto_fn", {}));
check("Rejects unknown function name", typeof unknownFnErr === "string" && unknownFnErr.includes("Unknown function"), unknownFnErr ?? "");

// 4. Live mainnet public data across all 10 exchanges (zero API keys)
const ticker = getOutput(await call("get_crypto_ticker", { symbol: "BTC" }));
const tickers = Array.isArray(ticker?.tickers) ? ticker.tickers : [];
const errors = Array.isArray(ticker?.errors) ? ticker.errors : [];
check(
  "get_crypto_ticker BTC across 10 exchanges",
  tickers.length === ALL_EXCHANGES.length && errors.length === 0,
  tickers.length + "/10 ok, " + errors.length + " errors " + JSON.stringify(errors),
);

const scopedTicker = getOutput(
  await call("get_crypto_ticker", { symbol: "ETH", exchanges: ["hyperliquid", "binance", "hyperliquid"] }),
);
const scopedTickers = Array.isArray(scopedTicker?.tickers) ? scopedTicker.tickers : [];
check("get_crypto_ticker deduplicates exchange list", scopedTickers.length === 2, scopedTickers.length + " unique exchanges");

const book = getOutput(await call("get_crypto_orderbook", { exchange: "hyperliquid", symbol: "ETH", depth: 5 }));
check(
  "get_crypto_orderbook Hyperliquid ETH",
  typeof book?.midPrice === "number" && typeof book?.spreadBps === "number",
  "mid " + book?.midPrice + ", spread " + book?.spreadBps + " bps",
);

const candles = getOutput(await call("get_crypto_candles", { exchange: "hyperliquid", symbol: "BTC", interval: "1h", limit: 24 }));
const candleCount = Array.isArray(candles?.candles) ? candles.candles.length : 0;
check("get_crypto_candles Hyperliquid BTC 1h", candleCount > 0, candleCount + " candles");

const markets = getOutput(await call("get_crypto_markets", { base: "BTC" }));
const marketCount = Array.isArray(markets?.markets) ? markets.markets.length : 0;
check("get_crypto_markets BTC across 10 exchanges", marketCount === ALL_EXCHANGES.length, marketCount + " markets");

const funding = getOutput(await call("get_hyperliquid_funding", { coins: ["BTC", "ETH", "SOL", "btc"] }));
const perpCount = Array.isArray(funding?.perps) ? funding.perps.length : 0;
check("get_hyperliquid_funding BTC/ETH/SOL (deduped)", perpCount === 3, perpCount + " perps");

// 5. Dry-run order & notional guardrail
const btc = getOutput(await call("get_crypto_orderbook", { exchange: "hyperliquid", symbol: "BTC", depth: 1 }));
const btcMid = typeof btc?.midPrice === "number" ? btc.midPrice : 0;
const price = Math.round(btcMid * 0.95);
const size = Math.max(0.0001, Math.floor((40 / btcMid) * 100_000) / 100_000);
const parts = await handleFunctionCalls([
  { id: "order-smoke", name: "prepare_or_place_limit_order", args: { exchange: "hyperliquid", symbol: "BTC-PERP", side: "buy", size, price } },
]);
const order = parts[0] ? getOutput(parts[0]) : undefined;
const orderText = JSON.stringify(order ?? {});
check(
  "handleFunctionCalls dry-run prepare_or_place_limit_order Hyperliquid BTC-PERP",
  parts.length === 1 && orderText.includes("dryRun") && !orderText.includes('"submitted":true'),
  orderText.slice(0, 180),
);

const capErr = getError(
  await call(
    "prepare_or_place_limit_order",
    { exchange: "hyperliquid", symbol: "BTC-PERP", side: "buy", size: 1, price },
    { maxNotionalUsd: 100 },
  ),
);
check("Rejects order exceeding maxNotionalUsd guardrail", typeof capErr === "string" && capErr.includes("maxNotionalUsd"), capErr ?? "");

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exitCode = 1;
