# Security Policy

## Reporting a vulnerability

Please do not open public GitHub issues for security vulnerabilities. Report them privately through GitHub Security Advisories on `harbourlark/crypto-gemini-tools` or contact `hello@siebly.io`.

## Safe credential handling

- All market data tools (`get_crypto_ticker`, `get_crypto_orderbook`, `get_crypto_candles`, `get_crypto_markets`, `get_hyperliquid_funding`) work with zero API keys.
- `prepare_or_place_limit_order` defaults to `dryRun: true` and enforces both `maxNotionalUsd` and `maxDistanceFromMidBps` checks against the live order book mid price.
- When using live exchange API keys, always enable strict IP whitelists and grant only the minimum required permissions (never enable withdrawals).
- On Hyperliquid, use a dedicated API wallet (agent key) rather than a main wallet private key.
