# AI can write the post. It can't publish it without you.

_A reference implementation showing how to put a verified human authorization step between
AI-generated content and a real-world action using [cQnce](https://cqnce.app)._

[![CI](https://github.com/cqnce-app/cqnce-ai-linkedin-publisher/actions/workflows/ci.yml/badge.svg)](https://github.com/cqnce-app/cqnce-ai-linkedin-publisher/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

```
┌──────────────┐
│ AI Generator │
└──────┬───────┘
       │ proposes
       ▼
┌──────────────┐
│ Frozen Draft │
└──────┬───────┘
       │ authorization request
       ▼
┌──────────────┐
│    cQnce     │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│    Human     │
│ biometric    │
│ approval     │
└──────┬───────┘
       │ signed decision
       ▼
┌──────────────┐
│  Publisher   │
└──────┬───────┘
       │
       ▼
   LinkedIn
```

**AI is allowed to propose. AI is NOT allowed to authorize. AI is NOT allowed to publish.**
Only the publisher can publish, and the publisher accepts nothing without a valid cQnce
authorization for the _exact_ content it's about to send.

This is not a social media management tool. It's a small, readable demonstration of one pattern:
**AI proposes → human authorizes → software executes** — applied to the concrete, checkable case of
publishing a LinkedIn post.

---

## Why this exists

AI agents are increasingly given the ability to take real-world actions. Most of the time that's
fine. Sometimes it really isn't — publishing under someone's name, moving money, deploying to
production. The fix isn't "don't let AI act," it's putting a real authorization boundary between
proposal and execution: one a compromised or simply overconfident agent cannot talk its way past,
because it lives outside the model's context entirely.

This repo is that boundary, built around the smallest real example that still has teeth: an AI
drafts a LinkedIn post, and nothing gets published until a human approves the _exact_ content
through [cQnce](https://cqnce.app).

## Architecture

```
src/
  ai/            PostGenerator interface + mock/OpenAI implementations
  cqnce/         CqnceGateway interface + real (@cqnce/sdk) / mock implementations
  linkedin/      LinkedInPublisher interface + mock/real implementations + OAuth
  domain/        content hash, state machine, shared types — no I/O
  services/      draftService, authorizationService, publishService, auditService
  routes/        Fastify HTTP routes (JSON API, webhook, OAuth, server-rendered UI)
  web/           tiny server-rendered HTML pages
  db/            Drizzle schema + SQLite client
```

Every external system sits behind an interface with exactly two implementations: a mock (no
credentials, deterministic, safe to run anywhere) and a real one (the actual API). Nothing in
`services/` or `routes/` knows or cares which one is wired up — see `src/container.ts`.

## Security model

- **Exact action binding.** Every field that will actually be sent to LinkedIn (text, first
  comment, link, media, target account) is hashed with SHA-256 over a canonical JSON
  representation. That hash travels with the authorization request and is **recomputed and
  compared** before publishing. A mismatch blocks publication and invalidates the authorization —
  see [Exact action binding](#exact-action-binding).
- **An explicit state machine.** A draft can only move through documented transitions
  (`src/domain/stateMachine.ts`). There is no code path that skips from `DRAFT` to `PUBLISHED`.
- **Signed, replay-protected webhooks.** The `/webhooks/cqnce` endpoint verifies the
  `X-cQnce-Signature` HMAC (via `@cqnce/sdk`'s `CallbackVerifier`), rejects payloads it can't
  parse, and deduplicates identical deliveries so a retried webhook is a no-op, not a second post.
- **Exactly-once publishing.** A compare-and-swap `APPROVED → PUBLISHING` transition plus a
  DB-level `UNIQUE` constraint on the publish idempotency key mean two triggers racing to publish
  the same approval (e.g. the webhook's auto-publish and a manual retry) produce one LinkedIn post,
  not two. See [`src/services/publishService.ts`](./src/services/publishService.ts) and the tests
  in [`test/idempotency.test.ts`](./test/idempotency.test.ts).
- **CSRF + rate limiting** on the demo UI/API, secrets only from environment variables, and a
  logger `redact` list so tokens never end up in logs. See
  [`src/plugins/security.ts`](./src/plugins/security.ts).

## Exact action binding

> "The human approves the exact action that will be executed."

When a draft is frozen for approval, this app computes:

```ts
SHA256(
  canonicalJson({
    action: 'linkedin.publish',
    linkedinAccount,
    text,
    firstComment,
    media: { type, url },
    externalUrl,
  }),
);
```

`canonicalJson` sorts object keys recursively so the hash is independent of field ordering. This
hash is:

1. Stored on the `Draft` row at freeze time.
2. Included in the structured cQnce authorization payload (`contentHash` and a short
   `contentHashPreview`), so the human reviewer's decision is cryptographically tied to this exact
   content, not a paraphrase of it.
3. **Recomputed from the live draft row** when an `APPROVED` decision comes back, and compared to
   the hash captured at request time.
4. If they differ — the only way that can happen is a bug or a direct DB write, since the state
   machine already blocks edits once a draft is frozen — the authorization is marked
   `INVALIDATED`, the draft goes back to `DRAFT`, and publishing is refused. A fresh authorization
   is required. See `CONTENT_HASH_MISMATCH` in the audit trail and
   `test/authorization.test.ts` → _"a content hash mismatch invalidates the authorization instead
   of approving."_

## Quick start (full mock)

No accounts, no API keys, no LinkedIn app. This is the default.

```bash
npm install
cp .env.example .env
npm run dev
```

Open <http://localhost:3000>, generate a draft, click **Request human authorization**, then use
the **Approve on cQnce mobile app (simulated)** buttons on the draft page — those exist only when
`CQNCE_MODE=mock` and stand in for the real cQnce app. Approving triggers the same webhook,
signature-verification, and publish code paths that production uses; only the "human with a
phone" part is simulated.

## Real cQnce setup

1. Create a free project at [cqnce.app](https://cqnce.app) and grab its **project API key**.
2. Set in `.env`:
   ```
   CQNCE_MODE=real
   CQNCE_API_KEY=...
   CQNCE_BASE_URL=https://api.cqnce.app
   ```
3. In the cQnce dashboard, create a webhook callback pointing at
   `${BASE_URL}/webhooks/cqnce` (e.g. `https://your-tunnel.example.com/webhooks/cqnce` if running
   locally behind a tunnel) for the `request.approved` / `request.rejected` events, and copy the
   returned **signing secret** into `CQNCE_WEBHOOK_SECRET`.
4. Keep `LINKEDIN_MODE=mock` for a safe first test — you'll see a real authorization request land
   on the real cQnce app, and a real signed decision come back, without touching LinkedIn at all.
   This is the recommended mode for public demos.

## LinkedIn setup

1. Create an app at the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps) and
   add the **"Sign In with LinkedIn using OpenID Connect"** and **"Share on LinkedIn"** products.
2. Set in `.env`:
   ```
   LINKEDIN_MODE=real
   LINKEDIN_CLIENT_ID=...
   LINKEDIN_CLIENT_SECRET=...
   LINKEDIN_REDIRECT_URI=http://localhost:3000/auth/linkedin/callback
   ```
3. Visit `GET /auth/linkedin` to run the OAuth flow and store a token for `LINKEDIN_ACCOUNT_ID`.
4. Publish. See [Limitations](#limitations) for what's realistically achievable with a standard
   (non-partner) LinkedIn app.

## API flow

```
POST /api/drafts/generate         AI proposes a draft (creates it in DRAFT status)
POST /api/drafts                  Create a draft directly (no AI)
GET  /api/drafts/:id              Read a draft + its authorization/publication/audit trail
PUT  /api/drafts/:id               Edit (only while DRAFT/READY_FOR_APPROVAL)
POST /api/drafts/:id/reopen        Go back to DRAFT; invalidates any pending/approved authorization
POST /api/drafts/:id/request-approval   Freeze the draft, submit to cQnce
POST /api/drafts/:id/publish       Publish an APPROVED draft (idempotent)
POST /webhooks/cqnce               cQnce decision callback (signature-verified)
GET  /auth/linkedin                Start LinkedIn OAuth
GET  /auth/linkedin/callback       LinkedIn OAuth callback
POST /api/mock/cqnce/:id/decide    Mock-only: simulate a human decision
```

`publish` refuses anything not in `APPROVED` status — see `publishDraft` in
[`src/services/publishService.ts`](./src/services/publishService.ts).

## cQnce API surface used

Identified by reading the official `@cqnce/sdk` TypeScript client and `@cqnce/mcp-server` source
(both public on npm/GitHub) before writing any integration code, per the "use the official SDK,
don't reinvent it" rule. This app depends on `@cqnce/sdk` directly (`src/cqnce/realGateway.ts`)
rather than hand-rolling HTTP calls.

| Capability                      | Endpoint                             | Notes                                                                                               |
| ------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Submit an authorization request | `POST /v1/requests`                  | `{ payload, metadata?, callbackUrl?, routingMode?, routingRuleId? }` → `{ requestId, status }`      |
| Poll status                     | `GET /v1/requests/:id/status`        | `{ status, decision? }`                                                                             |
| Full details                    | `GET /v1/requests/:id`               | Includes agent responses                                                                            |
| Cancel                          | `POST /v1/requests/:id/cancel`       |                                                                                                     |
| List/audit                      | `GET /v1/requests`                   | Filter by status/date/tags                                                                          |
| Auth                            | `x-api-key` header (project API key) | or `x-client-id`/`x-client-secret`, or `Authorization: Bearer <oauthToken>`                         |
| Webhook signature               | `X-cQnce-Signature: sha256=<hmac>`   | Verified via `@cqnce/sdk`'s `CallbackVerifier` (HMAC-SHA256 over the raw body, timing-safe compare) |

### Gaps in the cQnce API found during integration

- **No client-settable request expiration.** `POST /v1/requests` has no `expiresAt`/TTL field —
  timeout behavior is configured server-side on a project's routing rule (`timeoutMs`, admin-only).
  Since this app needs a predictable, per-draft expiration regardless of admin configuration, it
  enforces its **own** `expiresAt` on the `Authorization` row (`CQNCE_APPROVAL_TIMEOUT_MS`) and
  treats a decision arriving after that deadline as void, independent of what cQnce itself reports.
  See `CqnceAuthorizationService.syncExpiry` — this is the documented, isolated adapter behavior
  called for when a needed feature doesn't exist upstream yet, not a core-product change.
- **Undocumented webhook body shape.** The public SDK/MCP source names the webhook _events_
  (`request.approved`, `request.rejected`, `request.expired`, `request.cancelled`, …) and the
  signature header, but not the JSON body schema delivered to the callback URL. This app assumes a
  reasonable, minimal shape (`{ event, requestId, status, decision, timestamp }`) and validates it
  defensively — unknown/missing fields are rejected rather than guessed at. If the real payload
  differs, only `CqnceAuthorizationService.handleWebhook`'s parsing needs to change.
- **`CANCELLED` has no direct draft-state equivalent.** This app's state machine (matching the spec
  this repo was built against) only has `REJECTED` and `EXPIRED` as terminal non-approval states.
  A cQnce `CANCELLED` request is mapped to draft `EXPIRED` — "no longer valid, needs a fresh
  request" is the accurate framing for both.

## LinkedIn API surface used

Verified against LinkedIn's current public API documentation before implementing (no scraping, no
undocumented endpoints).

| Capability            | Endpoint                                                                               | Notes                                                                             |
| --------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Create a post         | `POST /rest/posts`                                                                     | `author`, `commentary`, `visibility`, `distribution`, `lifecycleState: PUBLISHED` |
| Post ID               | `x-restli-id` response header                                                          | e.g. `urn:li:share:...` — not in the response body                                |
| Link post             | `content.article.source`                                                               |                                                                                   |
| Image upload (2-step) | `POST /rest/images?action=initializeUpload` then `PUT` to the returned `uploadUrl`     | Resulting image URN goes in `content.media.id`                                    |
| First comment         | `POST /rest/socialActions/{shareUrn}/comments`                                         | Gated behind additional product access — see [Limitations](#limitations)          |
| Identity (author URN) | `GET /v2/userinfo` (OpenID Connect)                                                    | `sub` claim → `urn:li:person:{sub}`                                               |
| Auth                  | OAuth 2.0 Authorization Code flow, `/oauth/v2/authorization` + `/oauth/v2/accessToken` |                                                                                   |
| Required headers      | `LinkedIn-Version: <YYYYMM>`, `X-Restli-Protocol-Version: 2.0.0`                       | On every `/rest/*` call                                                           |

## Project structure

```
src/
  ai/                PostGenerator interface, mock + OpenAI implementations
  cqnce/              CqnceGateway interface, real (@cqnce/sdk) + mock implementations
  linkedin/           LinkedInPublisher interface, mock + real implementations, OAuth, token store
  domain/             contentHash.ts, stateMachine.ts, types.ts, errors.ts — pure, no I/O
  services/           draftService, authorizationService (CqnceAuthorizationService),
                      publishService, auditService — orchestration
  routes/             drafts.ts, webhooks.ts, auth.ts, mock.ts, web.ts
  web/                server-rendered HTML pages (layout, home, draft detail)
  db/                 Drizzle schema + SQLite client + schema bootstrap
  config/env.ts       zod-validated environment config
  container.ts        wires mock/real adapters based on *_MODE env vars
test/                 vitest: content hash, state machine, authorization, idempotency
examples/meta-post.json  the "this post was written by AI" launch post
```

## Threat model

| Risk                                        | Mitigation                                                                                                                                                                                                                                    |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI generates undesirable content            | Generation is fully separated from publishing (`PostGenerator` never touches `LinkedInPublisher`); a human reviews the exact text before any authorization is even requested.                                                                 |
| AI attempts to bypass approval              | There is no code path from `DRAFT`/`READY_FOR_APPROVAL` to `PUBLISHED` that skips `APPROVAL_PENDING` → `APPROVED` — enforced by the explicit state machine, not convention.                                                                   |
| Content modified after approval             | Content hash recomputed and compared before publish; mismatch invalidates the authorization and blocks publishing (see [Exact action binding](#exact-action-binding)).                                                                        |
| Webhook replay                              | Each `(requestId, raw body hash)` delivery is recorded once; a repeat delivery is a no-op (`duplicate_ignored`), not reprocessed.                                                                                                             |
| Forged webhook                              | HMAC-SHA256 signature over the raw body, timing-safe comparison, via `@cqnce/sdk`'s `CallbackVerifier`. Invalid signatures are rejected before any JSON parsing of untrusted content.                                                         |
| Duplicate publish                           | Compare-and-swap `APPROVED → PUBLISHING` transition + `UNIQUE(idempotency_key)` DB constraint — see `test/idempotency.test.ts`.                                                                                                               |
| Compromised/expired LinkedIn token          | Real publisher checks token expiry before calling LinkedIn and fails clearly rather than silently retrying with a stale token; see [Production considerations](#production-considerations) for what a real deployment needs beyond this demo. |
| Approval arrives after expiration           | Application-level `expiresAt` on the `Authorization` row is authoritative regardless of what cQnce itself reports — see the cQnce gaps section above.                                                                                         |
| Approval of a different draft than intended | The `cqnceRequestId` ↔ `draftId` binding is 1:1 and stored server-side; a webhook can only ever resolve the authorization it was issued for, and the content hash check catches any drift in what that authorization actually covers.         |

## Limitations

- **First-comment publishing** uses LinkedIn's Social Actions Comments API, which LinkedIn gates
  behind additional product access beyond the base "Share on LinkedIn" product. This app attempts
  it and degrades gracefully: on failure, the comment stays saved on the draft, is shown in the UI,
  and `Publication.firstCommentError` records why — the main post is still considered published.
- **Company page posting** (`w_organization_social`) requires the authenticated member to be an
  administrator of that page, and LinkedIn may require Marketing Developer Platform access
  depending on use case. Not exercised by this demo's default (personal-profile) configuration.
- **LinkedIn refresh tokens** are only issued to apps with LinkedIn's "Programmatic Refresh Tokens"
  product. Without it, a token expiring means reconnecting via `GET /auth/linkedin` — there is no
  silent refresh.
- **cQnce request expiration** is enforced at the application level, not guaranteed by the cQnce
  API itself for a given request — see the cQnce gaps section above.
- This is a demo, not a scheduler, analytics tool, or multi-tenant SaaS. It intentionally does not
  do more than the pattern requires.

## Production considerations

- **Encrypt LinkedIn tokens at rest.** This demo stores them in plaintext in SQLite
  (`src/linkedin/tokenStore.ts`) for readability. A real deployment must encrypt them (e.g. via a
  KMS-backed envelope key) or use a secrets manager instead of a local table.
- **Replace `APP_SECRET`.** The `.env.example` default is a placeholder; generate a real one
  (`openssl rand -hex 32`) per environment.
- **Move off SQLite** for anything beyond a single-instance demo — Postgres via the same Drizzle
  schema is a small change (`drizzle-orm/node-postgres` instead of `drizzle-orm/better-sqlite3`).
- **Persist audit events externally** (e.g. shipped to a log pipeline) in addition to the local
  `audit_events` table, so the record survives even if the local DB doesn't.
- **Alert on `PUBLISH_FAILED` and `CONTENT_HASH_MISMATCH`** — the latter should never happen in
  normal operation, so it's a strong signal something is wrong upstream.

## How to adapt this pattern to other actions

Nothing about `CqnceAuthorizationService`, the state machine, or the content-hash approach is
LinkedIn-specific. To reuse the pattern for a different AI-agent → irreversible-action boundary
(sending a payment, running a deploy, sending an email on someone's behalf):

1. Replace `ActionContent` in `src/domain/types.ts` with the fields that define _your_ exact
   action, and update `computeContentHash` accordingly — hash everything that will actually
   execute, nothing more.
2. Replace `LinkedInPublisher` with an interface for your target system (mock + real
   implementations, same shape).
3. Reuse `CqnceAuthorizationService` almost as-is — it only knows about payloads, content hashes,
   and draft IDs, not LinkedIn.
4. Reuse the state machine (`src/domain/stateMachine.ts`) — the DRAFT → READY_FOR_APPROVAL →
   APPROVAL_PENDING → APPROVED → PUBLISHING → PUBLISHED shape (rename "PUBLISHING/PUBLISHED" to
   fit) generalizes to almost any propose-then-execute workflow.

---

Questions or found a gap? Open an issue — see [CONTRIBUTING.md](./CONTRIBUTING.md).
