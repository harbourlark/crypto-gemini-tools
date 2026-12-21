import {
  createPartFromFunctionResponse,
  GoogleGenAI,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
  type Tool,
} from "@google/genai";
import { z } from "zod";
import { fetchCandles } from "./candles.js";
import { inspectBase, searchMarkets } from "./markets.js";
import { fetchExchangeOrderBook, fetchHyperliquidPerps } from "./orderbook.js";
import { placeLimitOrder, type PlaceLimitOrderOptions } from "./orders.js";
import { bookToTicker, fetchTicker } from "./ticker.js";
import { ALL_EXCHANGES, INTERVALS, type ExchangeId, type ExchangeTicker } from "./types.js";
import { dedupeExchanges, normalizeCoins, validateSymbol } from "./validation.js";

const exchangeSchema = z.enum(ALL_EXCHANGES);
const symbolSchema = z
  .string()
  .trim()
  .min(1)
  .describe("Base asset, for example BTC, ETH or SOL. Quote suffixes such as USDT or -PERP are stripped.");
const exchangesSchema = z
  .array(exchangeSchema)
  .optional()
  .describe("Subset of exchanges. Omit for all 10, led by Hyperliquid.");

export const tickerArgsSchema = z.object({ symbol: symbolSchema, exchanges: exchangesSchema });
export const orderBookArgsSchema = z.object({
  exchange: exchangeSchema.optional().describe("Exchange, defaults to hyperliquid."),
  symbol: symbolSchema,
  depth: z.number().int().min(1).max(50).optional().describe("Levels per side, defaults to 10."),
});
export const candlesArgsSchema = z.object({
  exchange: exchangeSchema.optional().describe("Exchange, defaults to hyperliquid."),
  symbol: symbolSchema,
  interval: z.enum(INTERVALS).optional().describe("Candle interval, defaults to 1h."),
  limit: z.number().int().min(1).max(200).optional().describe("Number of candles, defaults to 24."),
});
export const marketsArgsSchema = z.object({
  base: z.string().trim().optional().describe("Base asset to inspect, for example BTC."),
  query: z.string().trim().optional().describe("Free-text symbol search when base is omitted."),
  exchanges: exchangesSchema,
  limit: z.number().int().min(1).max(100).optional().describe("Maximum markets returned, defaults to 20."),
});
export const fundingArgsSchema = z.object({
  coins: z.array(z.string().trim().min(1)).optional().describe("Coins to include, for example BTC and ETH. Omit for top markets."),
  limit: z.number().int().min(1).max(100).optional().describe("Maximum perps returned, defaults to 15."),
});
export const limitOrderArgsSchema = z.object({
  exchange: exchangeSchema,
  symbol: symbolSchema,
  side: z.enum(["buy", "sell"]),
  size: z.number().finite().positive().describe("Order size in base asset units."),
  price: z.number().finite().positive().describe("Limit price in quote units."),
  dryRun: z.boolean().optional().describe("Omit or true prepares only. False submits when credentials exist."),
});

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema);
  return rest;
}

export type CryptoFunctionName =
  | "get_crypto_ticker"
  | "get_crypto_orderbook"
  | "get_crypto_candles"
  | "get_crypto_markets"
  | "get_hyperliquid_funding"
  | "prepare_or_place_limit_order";

function declaration(name: CryptoFunctionName, description: string, schema: z.ZodType): FunctionDeclaration {
  return { name, description, parametersJsonSchema: jsonSchema(schema) };
}

/** Typed Gemini FunctionDeclarations for all six crypto tools. */
export const cryptoGeminiFunctionDeclarations: FunctionDeclaration[] = [
  declaration(
    "get_crypto_ticker",
    "Live best bid, best ask, mid price and spread (bps) for a crypto asset across Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken and HTX.",
    tickerArgsSchema,
  ),
  declaration(
    "get_crypto_orderbook",
    "Live L2 order book top levels with mid price and spread in bps for one asset on one of 10 exchanges.",
    orderBookArgsSchema,
  ),
  declaration("get_crypto_candles", "Live OHLCV candlesticks for one asset on one of 10 exchanges.", candlesArgsSchema),
  declaration(
    "get_crypto_markets",
    "Live market and instrument lookup (symbol, status, tick size, step size, minimum size, max leverage) across 10 exchanges. Pass base for one primary market per exchange, or query for a free-text search.",
    marketsArgsSchema,
  ),
  declaration(
    "get_hyperliquid_funding",
    "Live Hyperliquid perpetual funding rates (hourly and annualised), open interest, mark, oracle and mid prices, sorted by 24h notional volume.",
    fundingArgsSchema,
  ),
  declaration(
    "prepare_or_place_limit_order",
    "Validates a limit order against the live mid price and a USD notional cap. With dryRun true or omitted (the default) it returns the typed SDK request without sending it. With dryRun false and credentials configured it submits the order via the Siebly SDK.",
    limitOrderArgsSchema,
  ),
];

/** Tool bundle ready for ai.models.generateContent({ config: { tools: cryptoGeminiTools } }). */
export const cryptoGeminiTools: Tool[] = [{ functionDeclarations: cryptoGeminiFunctionDeclarations }];

/** Builds a Tool bundle, optionally without the order tool. */
export function createCryptoGeminiTools(options: { includeOrderTool?: boolean } = {}): Tool[] {
  const { includeOrderTool = true } = options;
  const declarations = includeOrderTool
    ? cryptoGeminiFunctionDeclarations
    : cryptoGeminiFunctionDeclarations.filter((d) => d.name !== "prepare_or_place_limit_order");
  return [{ functionDeclarations: declarations }];
}

export interface CryptoGeminiExecuteOptions extends PlaceLimitOrderOptions {
  /** Allow prepare_or_place_limit_order. Defaults to true; the tool itself still defaults to dry run. */
  includeOrderTool?: boolean;
  /** Default exchanges queried when the model omits exchanges. Defaults to all 10 exchanges. */
  exchanges?: readonly ExchangeId[];
  /** Per-exchange timeout in milliseconds for market lookups. */
  timeoutMs?: number;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function runTool(name: string, args: unknown, options: CryptoGeminiExecuteOptions): Promise<Record<string, unknown>> {
  const defaultScope = dedupeExchanges(options.exchanges, ALL_EXCHANGES);

  switch (name) {
    case "get_crypto_ticker": {
      const parsed = tickerArgsSchema.parse(args);
      const symbol = validateSymbol(parsed.symbol, "symbol");
      const targets = dedupeExchanges(parsed.exchanges, defaultScope);
      const settled = await Promise.allSettled(targets.map((ex) => fetchTicker(ex, symbol)));
      const tickers: ExchangeTicker[] = [];
      const errors: { exchange: ExchangeId; message: string }[] = [];
      settled.forEach((s, i) => {
        const exchange = targets[i];
        if (!exchange) return;
        if (s.status === "fulfilled") tickers.push(s.value);
        else errors.push({ exchange, message: errorMessage(s.reason) });
      });
      return { symbol, tickers, errors };
    }
    case "get_crypto_orderbook": {
      const parsed = orderBookArgsSchema.parse(args);
      const exchange = parsed.exchange ?? "hyperliquid";
      const symbol = validateSymbol(parsed.symbol, "symbol");
      const depth = parsed.depth ?? 10;
      const book = await fetchExchangeOrderBook(exchange, symbol, depth);
      const ticker = bookToTicker(book);
      return {
        exchange,
        market: book.market,
        midPrice: ticker.midPrice,
        spreadBps: ticker.spreadBps,
        bids: book.bids.slice(0, depth),
        asks: book.asks.slice(0, depth),
        latencyMs: book.latencyMs,
      };
    }
    case "get_crypto_candles": {
      const parsed = candlesArgsSchema.parse(args);
      const exchange = parsed.exchange ?? "hyperliquid";
      const symbol = validateSymbol(parsed.symbol, "symbol");
      const interval = parsed.interval ?? "1h";
      const limit = parsed.limit ?? 24;
      const candles = await fetchCandles({ exchange, symbol, interval, limit });
      return { exchange, symbol, interval, candles };
    }
    case "get_crypto_markets": {
      const parsed = marketsArgsSchema.parse(args);
      const limit = parsed.limit ?? 20;
      const targets = dedupeExchanges(parsed.exchanges, defaultScope);
      const scope = { exchanges: targets, timeoutMs: options.timeoutMs };
      const base = parsed.base ? validateSymbol(parsed.base, "base") : undefined;
      const result = base ? await inspectBase(base, scope) : await searchMarkets(parsed.query ?? "", { ...scope, limit });
      return { ...result, markets: result.markets.slice(0, limit) };
    }
    case "get_hyperliquid_funding": {
      const parsed = fundingArgsSchema.parse(args);
      const coins = normalizeCoins(parsed.coins);
      const limit = parsed.limit ?? 15;
      return { perps: await fetchHyperliquidPerps(coins, limit) };
    }
    case "prepare_or_place_limit_order": {
      if (options.includeOrderTool === false) throw new Error("prepare_or_place_limit_order is disabled");
      const parsed = limitOrderArgsSchema.parse(args);
      const symbol = validateSymbol(parsed.symbol, "symbol");
      const dryRun = parsed.dryRun ?? true;
      return {
        result: await placeLimitOrder(
          {
            exchange: parsed.exchange,
            symbol,
            side: parsed.side,
            size: parsed.size,
            price: parsed.price,
            dryRun,
          },
          options,
        ),
      };
    }
    default:
      throw new Error("Unknown function: " + name);
  }
}

/** Validates one Gemini FunctionCall with Zod, executes it and returns a functionResponse Part. */
export async function executeCryptoFunctionCall(
  call: FunctionCall,
  options: CryptoGeminiExecuteOptions = {},
): Promise<Part> {
  const name = call.name ?? "";
  const id = call.id ?? "";
  try {
    const output = await runTool(name, call.args ?? {}, options);
    return createPartFromFunctionResponse(id, name, { output });
  } catch (err) {
    return createPartFromFunctionResponse(id, name, { error: errorMessage(err) });
  }
}

/** Executes every call from response.functionCalls and returns the response parts for the next turn. */
export async function handleFunctionCalls(
  calls: readonly FunctionCall[] | undefined,
  options: CryptoGeminiExecuteOptions = {},
): Promise<Part[]> {
  return Promise.all((calls ?? []).map((call) => executeCryptoFunctionCall(call, options)));
}

export const DEFAULT_SYSTEM_INSTRUCTION =
  "You answer questions about live crypto market data on Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken and HTX. Always call a function for prices, books, candles, markets or funding instead of guessing. Orders are prepared as dry runs unless the user explicitly asks to submit and credentials are configured. Do not give investment advice.";

export interface RunCryptoGeminiAgentOptions extends CryptoGeminiExecuteOptions {
  /** Injected client. Defaults to new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }). */
  client?: GoogleGenAI;
  model?: string;
  systemInstruction?: string;
  /** Maximum model turns before stopping. Defaults to 8. */
  maxTurns?: number;
}

export interface RunCryptoGeminiAgentResult {
  text: string;
  contents: Content[];
  turns: number;
  lastResponse: GenerateContentResponse;
}

/** Complete multi-turn Gemini function calling loop with all crypto tools attached. */
export async function runCryptoGeminiAgent(
  prompt: string,
  options: RunCryptoGeminiAgentOptions = {},
): Promise<RunCryptoGeminiAgentResult> {
  const {
    client,
    model = "gemini-2.5-flash",
    systemInstruction = DEFAULT_SYSTEM_INSTRUCTION,
    maxTurns = 8,
    ...execOptions
  } = options;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!client && !apiKey) throw new Error("Set GEMINI_API_KEY or pass options.client");
  const ai = client ?? new GoogleGenAI({ apiKey });
  const tools = createCryptoGeminiTools({ includeOrderTool: execOptions.includeOrderTool });
  const contents: Content[] = [{ role: "user", parts: [{ text: prompt }] }];

  for (let turn = 1; ; turn++) {
    const response = await ai.models.generateContent({ model, contents, config: { tools, systemInstruction } });
    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) contents.push(modelContent);
    const calls = response.functionCalls;
    if (!calls || calls.length === 0 || turn >= maxTurns) {
      return { text: response.text ?? "", contents, turns: turn, lastResponse: response };
    }
    contents.push({ role: "user", parts: await handleFunctionCalls(calls, execOptions) });
  }
}
