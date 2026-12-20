import { runCryptoGeminiAgent } from "../index.js";

const prompt = process.argv.slice(2).join(" ") || "Compare the BTC mid price on Hyperliquid, Binance and Coinbase, and show Hyperliquid BTC funding.";
const result = await runCryptoGeminiAgent(prompt);
console.log(result.text);
console.log("turns:", result.turns);
