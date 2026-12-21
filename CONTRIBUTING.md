# Contributing

Contributions that improve TypeScript ergonomics, Gemini `@google/genai` compatibility, or coverage across the 10 active Siebly SDKs are welcome.

## Local checks

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

## Guidelines

- Keep all exchange calls routed through the official Siebly SDKs (no hardcoded exchange REST URLs or raw `fetch` calls).
- Reuse exported Siebly SDK types and avoid `any` casts.
- Ensure `npm run typecheck && npm run build && npm run smoke` pass with zero API keys before opening a pull request.
