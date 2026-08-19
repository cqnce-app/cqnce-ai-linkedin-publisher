# Contributing

Thanks for considering a contribution to `cqnce-ai-linkedin-publisher`. This is a reference
implementation, so the bar is less "as many features as possible" and more "stays small, clear
and honest about what it does."

## Ground rules

- Keep it a demo. This project deliberately does not try to become a full social media
  management tool. If a change grows the scope significantly, open an issue to discuss first.
- No invented APIs. Every cQnce or LinkedIn API call in this codebase should map to a real,
  documented endpoint. If you find a gap (something the official APIs don't support), document
  it — don't paper over it with a fake implementation.
- Mock mode must keep working with zero credentials. `AI_MODE=mock`, `CQNCE_MODE=mock`,
  `LINKEDIN_MODE=mock` (the defaults) must always be enough to run the full demo end to end.
- Exact action binding is not optional. Any change to what gets published must flow through
  `computeContentHash` — see `src/domain/contentHash.ts` and the README's "Exact action binding"
  section before touching anything in that path.

## Getting set up

```bash
npm install
cp .env.example .env
npm run dev
```

## Before opening a PR

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

All four should pass. Add or update tests for anything touching the state machine, content
hashing, the authorization flow, or idempotency — those are the properties this project exists to
demonstrate correctly.

## Commit style

Small, focused commits with a clear description of _why_, not just _what_. No need for a strict
format, just be legible to the next reader.

## Reporting a security issue

Please see [SECURITY.md](./SECURITY.md) — do not open a public issue for a vulnerability.
