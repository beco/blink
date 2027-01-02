# AGENTS.md — Blink

## Project

Blink is a lightweight, self-hosted URL shortener for Cloudflare Workers, maintained by beco (https://github.com/beco/blink). It is intended to be easy for anyone to deploy to their own Cloudflare account and for a small trusted team to use without access to that account.

The baseline for these instructions is v0.1.1: public redirects, a protected admin dashboard, per-link analytics, an optional Telegram bot, and portable deployment configuration. The next feature release is expected to be v0.2.0; do not assume a particular feature is committed to that release.

Read `README.md`, `EPIC.md`, `package.json`, and the relevant source and tests before changing behavior. The actual checkout is authoritative if it has evolved since this document was written. Keep documentation and implementation synchronized.

## Architecture and conventions

- Cloudflare Workers (ES modules), JavaScript, native Web APIs, D1 (SQLite), Cloudflare Access.
- Node.js 24+ and pnpm 11+ for development and deployment; use the committed lockfile. CI currently pins pnpm 11.25.0.
- Wrangler 4 with support for `ctx.access` and local `access.dev`.
- Plain HTML, CSS and JavaScript for the dashboard. Avoid frontend frameworks, separate servers, extra build steps or new infrastructure unless justified by the requested feature.
- Keep the code small, readable and modular. Use English for identifiers, comments, API messages, UI text and documentation. Follow surrounding style (four-space indentation and ES modules).
- Prefer existing helpers over duplicated validation or business logic. Add dependencies only when they materially improve the implementation; explain why.
- Preserve backwards compatibility for deployed instances, existing short URLs, database records and documented configuration. Explain intentional breaking changes before making them.

## Repository map

| Path | Responsibility |
| --- | --- |
| `src/index.js` | Worker entry point, routing, public redirects, Access authorization, admin API |
| `src/config.js` | Runtime configuration, defaults and validation |
| `src/links.js` | Link creation, validation, random slugs, CRUD and archive |
| `src/analytics.js` | Best-effort hit collection and statistics |
| `src/dashboard.js` | Admin HTML, CSS and browser JavaScript |
| `src/telegram.js` | Optional Telegram webhook and bot commands |
| `migrations/` | Ordered D1 SQL migrations |
| `test/` | Native Node tests using SQLite and mocked integrations |
| `scripts/production.mjs` | Validates deploy variables, generates production Wrangler config, invokes Wrangler |
| `wrangler.jsonc` | Generic local-development configuration only |
| `.dev.vars.example` | Local runtime configuration template |
| `.env.deploy.example` | Deployment configuration template |
| `.github/workflows/deploy.yml` | CI test and deployment on push to main |
| `README.md`, `EPIC.md` | Setup, operations, behavior and acceptance criteria |

## Local development and checks

From the repository root:

```sh
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars  # only if absent; never overwrite personal settings
pnpm test
pnpm db:local
pnpm dev
```

The local admin is at `http://localhost:8787/admin`. Local D1 is separate from production. The checked-in Wrangler configuration uses a simulated Access identity with audience `blink-local-dev`; it is strictly for local development.

- Run `pnpm test` before and after relevant changes. Add regression tests for bug fixes and tests for new behavior, including denial and invalid input paths.
- For schema changes, test a fresh local D1 database and an upgrade from the previous schema.
- For dashboard changes, exercise the actual local browser UI when possible, including empty/error states and mobile layout.
- Use mocks for Telegram and other external services; tests must not require production credentials or make real outbound bot requests.
- Never claim live Cloudflare, D1 or Telegram testing when only local tests were run. Report blockers and remaining smoke tests.

## Configuration is a public deployment contract

Keep installation-specific settings out of checked-in code and Wrangler config. An operator should be able to fork Blink and deploy without editing source.

### Deployment variables (CLI or GitHub Actions)

- `BLINK_WORKER_NAME`
- `BLINK_DOMAIN`
- `BLINK_D1_DATABASE_NAME`
- `BLINK_D1_DATABASE_ID`
- `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (CI secrets; alternatively use interactive Wrangler login for local CLI operations)

The production wrapper reads these from the process environment or ignored `.env.deploy`, generates ignored `wrangler.production.json`, and uses D1 binding `DB`. Keep `keep_vars: true` in the generated config so dashboard-managed runtime variables survive redeployments. Preserve `workers_dev: false` and `preview_urls: false` in production. Never carry simulated Access settings into production.

### Runtime variables (Worker settings or local .dev.vars)

| Variable | Purpose |
| --- | --- |
| `ACCESS_AUD` | Required for admin; actual Cloudflare Access application audience tag |
| `SLUG_LENGTH` | Random slug length; default 6, allowed 4–32 |
| `BASE_URL` | Optional canonical HTTP(S) origin; otherwise request origin |
| `ROOT_URL` | Optional root fallback; otherwise NOT_FOUND_URL then 404 |
| `NOT_FOUND_URL` | Optional missing/invalid/archived slug fallback; otherwise 404 |
| `INACTIVE_URL` | Optional inactive link fallback; otherwise 410 |
| `TELEGRAM_ALLOWED_USERS` | Numeric Telegram user ID allowlist; empty or malformed denies everyone |
| `TELEGRAM_BOT_TOKEN` | Optional Telegram integration secret |
| `TELEGRAM_WEBHOOK_SECRET` | Optional Telegram webhook verification secret |

When adding runtime configuration, centralize validation/defaults where appropriate, document optional/required behavior, update `.dev.vars.example` and README, and test missing, invalid and valid values. Update the deployment example/workflow only for actual deployment concerns.

Do not commit real domain/account/database identifiers, tokens, credentials, user allowlists, `.dev.vars`, `.env.deploy`, generated production config, backups or local D1 data. Never log secret values, authorization headers or private connection details.

**Known deployment pitfall:** `{"error":"Access required."}` after deployment can mean `ACCESS_AUD` is missing, `ctx.access` is absent or the audience mismatches. On a fresh Worker, set the real AUD as a dashboard Text variable; `keep_vars` preserves existing values but does not create them. This was the cause of the v0.1.1 deployment issue. Do not weaken authentication to solve a configuration failure.

## Behavior and security invariants

### Public redirects and links

- Public links must work anonymously; keep the Access application scoped to `/admin` and `/admin/*`. The optional Telegram webhook remains outside those paths.
- Preserve 302 redirects with `Cache-Control: no-store` so destination edits and deactivation take effect promptly.
- Only GET and HEAD are supported on public redirect paths. Successful GET redirects are counted; HEAD and fallback traffic are not.
- Require absolute HTTP(S) destinations without credentials. Validate fallback URLs and avoid direct same-host fallback loops.
- Slugs are case-sensitive and immutable; validate reserved names and route conflicts (including new endpoints). Generate random slugs with cryptographic randomness (Base62); use the D1 unique constraint and bounded collision retries, not a check-then-insert race.
- Deletion is soft deletion. Keep archived slugs reserved and preserve historical analytics. Do not recycle existing slugs automatically.
- Reuse the same link creation logic for admin, Telegram and any future intake channels.

### Admin

- Fail closed unless the expected `ACCESS_AUD` exists, the verified Workers Access context matches it, and a verified email is available. Never substitute request-supplied identity headers or trust a decoded but unverified JWT.
- All admin assets and API endpoints require authorization. Access policy controls allowed emails; all authorized users currently share management permissions (no per-user RBAC yet).
- Browser writes require a matching Origin. POST/PATCH require JSON and the existing body limit (16 KiB). Do not introduce permissive CORS or expose a management route without authentication.
- Maintain restrictive CSP and existing no-store, anti-framing and security headers. Render arbitrary titles, destinations, slugs and statistics as text or otherwise safely escape them; never interpolate untrusted data into executable HTML/JS.
- Use parameterized SQL for user input. Preserve meaningful HTTP status codes and avoid exposing internal exceptions or credentials to clients.

### Telegram and future integrations

- Telegram is optional and must fail closed when its credentials or allowlist are missing. Verify the webhook secret and exact numeric sender ID; accept private chats only.
- Preserve the existing `/webhooks/telegram` path, commands and bot reply behavior. Await handler promises in the Worker error boundary.
- Treat incoming webhook bodies and URLs as untrusted. Keep integrations isolated from the admin Access session; authenticate each channel independently.
- Telegram update-ID deduplication is not implemented as of v0.1.1. Retries may create duplicate links; account for retries when extending integrations.
- Email intake was discussed but not implemented. Do not describe it as shipped or add automatic email processing unless requested.

### Analytics and persistence

- Existing tables are `links` and `link_hits`. Use UTC timestamps; preserve existing IDs and audit fields.
- Track hits asynchronously with `ctx.waitUntil`; analytics failures must not break public redirects.
- Stats describe recorded hits, not unique visitors; bots and failed writes affect accuracy. Preserve existing 7/30/90-day reporting semantics.
- Do not persist raw IP addresses, full user agents, cookies or full referrer URLs. UTM values may contain personal data; avoid collecting additional identifiers without explicit justification.
- Raw event retention is currently indefinite. Changes to retention, aggregation or deletion need a documented data-loss/compatibility plan.
- Append new numbered migrations rather than editing applied ones. Prefer additive, backwards-compatible changes; review indexing and D1 query costs.

## Deployment and production safety

```sh
pnpm run deploy:config        # generate production config
pnpm run deploy --dry-run    # validate deployment without publishing
pnpm db:export                # export production database; sensitive backup
pnpm db:remote                # explicitly apply remote D1 migrations
pnpm run deploy               # publish to real Cloudflare Worker
```

- Use the production wrapper; never deploy production with a bare `wrangler deploy` against the local template.
- Do not execute remote migrations, production writes, exports or deployments without explicit operator authorization. Verify the intended Worker, database ID and hostname first. Back up before schema changes and provide a rollback plan.
- CI deploys on push to `main` and supports manual dispatch. It installs locked dependencies and runs tests first; it does **not** automatically apply remote D1 migrations.
- Treat pushing/merging to main as a production deployment. Do not push, merge, publish releases or create tags unless asked. Work on a separate branch when possible; do not overwrite unrelated changes.
- When migrations are required, document deployment order so old and new Worker versions can coexist during the transition.

## Release and completion checklist

- Requested behavior implemented without scope creep; existing contracts preserved.
- Automated tests pass or failures/blockers are explained; necessary regression cases added.
- README, examples, migrations and relevant API documentation updated together.
- No credentials, generated production config, local data or unrelated changes in the diff.
- Production smoke-test instructions cover anonymous redirect, denied/allowed admin, CRUD/archive, analytics, fallback and optional Telegram behavior, as relevant.
- Summarize changed files, verification performed, decisions/tradeoffs and any operator-only steps.
- Version changes and release tags require an explicit release request. Follow semantic versioning; document upgrade steps for changes to config or schema.

## Future work (ideas, not current requirements)

Possible areas: email-to-link intake with authenticated senders and replies; Telegram idempotency; service-authenticated API for other applications; QR codes; scheduled activation/expiration; audit trail; analytics retention/aggregation; role-based permissions. Keep the single-Worker/D1 architecture unless actual requirements justify expansion.
