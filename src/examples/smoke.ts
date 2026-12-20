import type { FunctionCall, Part } from "@google/genai";
import { ALL_EXCHANGES, cryptoGeminiFunctionDeclarations, cryptoGeminiTools, executeCryptoFunctionCall, handleFunctionCalls } from "../index.js";

let passed = 0;
let failed = 0;
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS " : "FAIL ") + label + (detail ? " | " + detail : ""));
}

function output(part: Part): Record<string, unknown> | undefined {
  const response = part.functionResponse?.response;
  if (response && "error" in response) console.log("  error:", response.error);
  const out = response?.output;
  return out && typeof out === "object" ? Object.fromEntries(Object.entries(out)) : undefined;
}

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
  const fc: FunctionCall = { id: name + "-smoke", name, args };
  return output(await executeCryptoFunctionCall(fc));
}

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
check("Tool bundle", cryptoGeminiTools.length === 1 && cryptoGeminiTools[0]?.functionDeclarations?.length === 6);

const ticker = await call("get_crypto_ticker", { symbol: "BTC" });
const tickers = Array.isArray(ticker?.tickers) ? ticker.tickers : [];
const errors = Array.isArray(ticker?.errors) ? ticker.errors : [];
check("get_crypto_ticker BTC across 10 exchanges", tickers.length === ALL_EXCHANGES.length && errors.length === 0, tickers.length + "/10 ok, " + errors.length + " errors " + JSON.stringify(errors));

const book = await call("get_crypto_orderbook", { exchange: "hyperliquid", symbol: "ETH", depth: 5 });
check("get_crypto_orderbook Hyperliquid ETH", typeof book?.midPrice === "number" && typeof book?.spreadBps === "number", "mid " + book?.midPrice + ", spread " + book?.spreadBps + " bps");

const candles = await call("get_crypto_candles", { exchange: "hyperliquid", symbol: "BTC", interval: "1h", limit: 24 });
const candleCount = Array.isArray(candles?.candles) ? candles.candles.length : 0;
check("get_crypto_candles Hyperliquid BTC 1h", candleCount > 0, candleCount + " candles");

const markets = await call("get_crypto_markets", { base: "BTC" });
const marketCount = Array.isArray(markets?.markets) ? markets.markets.length : 0;
check("get_crypto_markets BTC", marketCount > 0, marketCount + " markets");

const funding = await call("get_hyperliquid_funding", { coins: ["BTC", "ETH", "SOL"] });
const perpCount = Array.isArray(funding?.perps) ? funding.perps.length : 0;
check("get_hyperliquid_funding BTC/ETH/SOL", perpCount === 3, perpCount + " perps");

const mid = typeof book?.midPrice === "number" ? book.midPrice : 0;
const btc = await call("get_crypto_orderbook", { exchange: "hyperliquid", symbol: "BTC", depth: 1 });
const btcMid = typeof btc?.midPrice === "number" ? btc.midPrice : mid;
const price = Math.round(btcMid * 0.95);
const size = Math.max(0.0001, Math.floor((40 / btcMid) * 100_000) / 100_000);
const parts = await handleFunctionCalls([
  { id: "order-smoke", name: "prepare_or_place_limit_order", args: { exchange: "hyperliquid", symbol: "BTC-PERP", side: "buy", size, price } },
]);
const order = parts[0] ? output(parts[0]) : undefined;
const orderText = JSON.stringify(order ?? {});
check("handleFunctionCalls dry-run prepare_or_place_limit_order Hyperliquid BTC-PERP", parts.length === 1 && orderText.includes("dryRun") && !orderText.includes('"submitted":true'), orderText.slice(0, 200));

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exitCode = 1;
