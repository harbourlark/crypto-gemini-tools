import assert from "node:assert/strict";
import test from "node:test";
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandles,
  summariseCrossExchangeSpread,
} from "../dist/analytics.js";
import {
  createCryptoGeminiTools,
  cryptoGeminiFunctionDeclarations,
  executeCryptoFunctionCall,
} from "../dist/index.js";

test("computeOrderBookImbalance computes bid/ask imbalance and rejects invalid levels", () => {
  const book = {
    exchange: "hyperliquid",
    market: "BTC",
    symbol: "BTC",
    bids: [
      { price: 100_000, size: 3 },
      { price: 99_990, size: 2 },
    ],
    asks: [
      { price: 100_010, size: 1 },
      { price: 100_020, size: 1 },
    ],
    latencyMs: 12,
    timestampMs: 1_700_000_000_000,
  };
  const res = computeOrderBookImbalance(book, 2);
  assert.equal(res.exchange, "hyperliquid");
  assert.equal(res.levelsAnalysed, 2);
  assert.equal(res.midPrice, 100_005);
  assert.equal(res.bias, "bid-heavy");
  assert.ok(res.notionalImbalance > 0.4);
  assert.ok(res.bidShare > 0.7);
  assert.throws(() => computeOrderBookImbalance(book, 0), /positive integer/);
});

test("summariseCrossExchangeSpread finds lowest ask, highest bid, median mid and dispersion", () => {
  const tickers = [
    { exchange: "hyperliquid", market: "BTC", bestBid: 100_010, bestAsk: 100_020, midPrice: 100_015, spreadBps: 1.0, latencyMs: 10 },
    { exchange: "binance", market: "BTCUSDT", bestBid: 99_990, bestAsk: 100_000, midPrice: 99_995, spreadBps: 1.0, latencyMs: 15 },
    { exchange: "coinbase", market: "BTC-USD", bestBid: 100_000, bestAsk: 100_030, midPrice: 100_015, spreadBps: 3.0, latencyMs: 20 },
  ];
  const summary = summariseCrossExchangeSpread("BTC", tickers);
  assert.equal(summary.venueCount, 3);
  assert.equal(summary.lowestAsk.exchange, "binance");
  assert.equal(summary.highestBid.exchange, "hyperliquid");
  assert.equal(summary.medianMid, 100_015);
  assert.ok(summary.crossedSpreadBps > 0);
  assert.equal(summary.widestVenueSpread.exchange, "coinbase");
  assert.throws(() => summariseCrossExchangeSpread("BTC", []), /No tickers/);
});

test("summariseCandles sorts chronologically and computes return, VWAP and volatility", () => {
  const candles = [
    { exchange: "hyperliquid", symbol: "ETH", interval: "1h", timestamp: 3_600_000, isoTime: "2026-12-22T01:00:00.000Z", open: 3050, high: 3120, low: 3040, close: 3100, volume: 20 },
    { exchange: "hyperliquid", symbol: "ETH", interval: "1h", timestamp: 0, isoTime: "2026-12-22T00:00:00.000Z", open: 3000, high: 3060, low: 2990, close: 3050, volume: 10 },
    { exchange: "hyperliquid", symbol: "ETH", interval: "1h", timestamp: 7_200_000, isoTime: "2026-12-22T02:00:00.000Z", open: 3100, high: 3150, low: 3080, close: 3120, volume: 30 },
  ];
  const summary = summariseCandles(candles);
  assert.equal(summary.count, 3);
  assert.equal(summary.open, 3000);
  assert.equal(summary.close, 3120);
  assert.equal(summary.high, 3150);
  assert.equal(summary.low, 2990);
  assert.equal(summary.change, 120);
  assert.equal(summary.changePct, 4);
  assert.equal(summary.totalVolume, 60);
  assert.ok(summary.vwap > 3000 && summary.vwap < 3150);
  assert.ok(summary.realisedVolatilityBps > 0);
  assert.throws(() => summariseCandles([]), /At least one candle/);
});

test("rankHyperliquidFundingExtremes filters by volume and ranks positive and negative tails", () => {
  const perps = [
    { coin: "BTC", midPrice: 95_000, markPrice: 95_000, oraclePrice: 95_000, fundingRate1h: 0.0001, fundingRateAnnualisedPct: 87.6, openInterest: 1000, dayNotionalVolumeUsd: 500_000_000 },
    { coin: "ETH", midPrice: 3_200, markPrice: 3_200, oraclePrice: 3_200, fundingRate1h: -0.00005, fundingRateAnnualisedPct: -43.8, openInterest: 2000, dayNotionalVolumeUsd: 200_000_000 },
    { coin: "SOL", midPrice: 180, markPrice: 180, oraclePrice: 180, fundingRate1h: 0.00002, fundingRateAnnualisedPct: 17.52, openInterest: 3000, dayNotionalVolumeUsd: 100_000_000 },
    { coin: "THIN", midPrice: 1, markPrice: 1, oraclePrice: 1, fundingRate1h: 0.005, fundingRateAnnualisedPct: 4380, openInterest: 10, dayNotionalVolumeUsd: 50_000 },
  ];
  const res = rankHyperliquidFundingExtremes(perps, { topN: 2, minDayVolumeUsd: 1_000_000 });
  assert.equal(res.universeCount, 3);
  assert.equal(res.positiveCount, 2);
  assert.equal(res.negativeCount, 1);
  assert.equal(res.highestPositive[0].coin, "BTC");
  assert.equal(res.mostNegative[0].coin, "ETH");
  assert.throws(() => rankHyperliquidFundingExtremes(perps, { topN: 0 }), /positive integer/);
});

test("createCryptoGeminiTools filters order and analytics tool declarations cleanly", () => {
  assert.equal(cryptoGeminiFunctionDeclarations.length, 10);
  assert.equal(createCryptoGeminiTools().at(0)?.functionDeclarations?.length, 10);
  assert.equal(createCryptoGeminiTools({ includeOrderTool: false }).at(0)?.functionDeclarations?.length, 9);
  assert.equal(createCryptoGeminiTools({ includeAnalyticsTools: false }).at(0)?.functionDeclarations?.length, 6);
  assert.equal(
    createCryptoGeminiTools({ includeOrderTool: false, includeAnalyticsTools: false }).at(0)?.functionDeclarations?.length,
    5,
  );
});

test("executeCryptoFunctionCall enforces includeOrderTool and includeAnalyticsTools guardrails", async () => {
  const analyticsPart = await executeCryptoFunctionCall(
    { id: "a1", name: "analyse_crypto_orderbook_imbalance", args: { symbol: "BTC" } },
    { includeAnalyticsTools: false },
  );
  assert.match(String(analyticsPart.functionResponse?.response?.error ?? ""), /disabled/);

  const orderPart = await executeCryptoFunctionCall(
    { id: "o1", name: "prepare_or_place_limit_order", args: { exchange: "hyperliquid", symbol: "BTC", side: "buy", size: 0.01, price: 50_000 } },
    { includeOrderTool: false },
  );
  assert.match(String(orderPart.functionResponse?.response?.error ?? ""), /disabled/);
});
