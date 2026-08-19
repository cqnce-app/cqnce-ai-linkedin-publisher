# Security Policy

## Reporting a vulnerability

If you find a security issue in this repository, please **do not** open a public GitHub issue.
Instead, email the maintainers at **security@cqnce.app** with:

- A description of the issue and its potential impact.
- Steps to reproduce (a minimal repro is very helpful).
- Any suggested mitigation, if you have one.

We aim to acknowledge reports within 3 business days.

## Scope

This is a reference/demo application. In scope:

- The exact-action-binding / content-hash logic (`src/domain/contentHash.ts`).
- The draft state machine (`src/domain/stateMachine.ts`).
- Webhook signature verification and replay protection (`src/services/authorizationService.ts`).
- Idempotency guarantees around publishing (`src/services/publishService.ts`).
- CSRF/rate-limiting on the demo UI and API (`src/plugins/security.ts`).

Out of scope: vulnerabilities in third-party dependencies (report those upstream), and issues that
only affect a deliberately insecure default explicitly documented as such (e.g. the default
`APP_SECRET` in `.env.example`, which every deployment must override).

## Known, documented limitations

These are called out deliberately in the README ("Threat model" and "Production considerations")
rather than hidden:

- LinkedIn OAuth tokens are stored in plaintext in the local SQLite database. This is acceptable
  for a local demo only — see README "Production considerations" for what a real deployment needs
  (encryption at rest, a secrets manager, etc.).
- The default `APP_SECRET` in `.env.example` is a placeholder and must be replaced before any
  non-local use.
