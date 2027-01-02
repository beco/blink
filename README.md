# Blink

A lightweight, self-hosted URL shortener built for Cloudflare. Create branded links, manage them through a browser or Telegram bot, and understand their traffic without maintaining a traditional server.

**v0.1.1** — portable deployment and runtime configuration.

## Features

- Custom slugs or cryptographically random Base62 slugs.
- HTTP 302 redirects, activation/deactivation, and soft deletion.
- Passwordless admin dashboard protected by Cloudflare Access.
- Per-link analytics: hits by date, country, city, referrer, device, browser, OS, and UTM parameters.
- Optional fallback URLs for the root, missing and inactive links.
- Optional Telegram bot: paste a URL or choose a custom slug.
- D1 persistence, versioned migrations, automated tests and GitHub Actions.
- Plain HTML, CSS and JavaScript; no separate web server or frontend build.

## Requirements

- Node.js 24+, pnpm 11+ (the lockfile was tested with pnpm 11.25.0).
- A Cloudflare account and a domain managed by Cloudflare DNS for production.
- A recent Wrangler 4 release with `ctx.access` and `access.dev` support (4.177.0 tested).
- Cloudflare Zero Trust for the admin dashboard. Telegram is optional.

## Quick start (local)

```sh
git clone https://github.com/beco/blink.git
cd blink
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars
pnpm test
pnpm db:local
pnpm dev
```

Open http://localhost:8787/admin. Local D1 is persistent but separate from production. The checked-in Wrangler configuration contains a simulated Access identity for local development, with the audience `blink-local-dev`. Removing the `access.dev` block lets you test denied access. The production config generator removes this block entirely.

## Configuration

No account IDs, domain names, real Access audiences, Telegram user IDs, or tokens need to be committed.

Blink separates **deployment environment variables** (how Cloudflare provisions the Worker) from **runtime bindings** (what the Worker reads through `env`).

### Deployment variables

Copy `.env.deploy.example` to `.env.deploy` for local CLI deployments, or set these through your CI environment. The file is ignored by Git.

| Variable | Required | Example |
|---|---|---|
| BLINK_WORKER_NAME | Yes | blink |
| BLINK_DOMAIN | Yes | go.example.com |
| BLINK_D1_DATABASE_NAME | Yes | blink |
| BLINK_D1_DATABASE_ID | Yes | UUID of your existing D1 database |
| CLOUDFLARE_ACCOUNT_ID | CI | Account ID |
| CLOUDFLARE_API_TOKEN | CI | Scoped deployment token (secret) |

For interactive local deployment, Wrangler can use `wrangler login` instead of the last two environment variables. Existing shell values take precedence over `.env.deploy`.

The committed `wrangler.jsonc` is a local-only template containing the entry point, compatibility date, simulated Access context and local D1 binding. `pnpm run deploy:config` generates an ignored `wrangler.production.json` with the real Worker name, custom hostname, D1 binding and `keep_vars: true`. It does not include local Access simulation, runtime variable values, or tokens.

Use `pnpm run deploy`, **not a bare `wrangler deploy`**, for production releases. Both `pnpm db:remote` and `pnpm db:export` also regenerate the same production configuration. These commands fail before invoking Wrangler if required deployment values are absent or malformed.

### Runtime variables

In production, go to **Workers & Pages → your Worker → Settings → Variables and Secrets**. Add the following as **Text** variables (except the two secrets). Wrangler's `keep_vars: true` preserves dashboard-managed variables on deployment.

For local development, use the ignored `.dev.vars` file instead. These local values are never automatically deployed.

| Variable | Required | Default / meaning |
|---|---|---|
| ACCESS_AUD | For admin | Audience tag from your Access application; missing/mismatched denies admin |
| SLUG_LENGTH | No | 6; integer 4–32 |
| BASE_URL | No | Request origin; optional canonical HTTP(S) origin, without path/query/fragment |
| ROOT_URL | No | Redirect for /; defaults to NOT_FOUND_URL, then 404 |
| NOT_FOUND_URL | No | Redirect for missing, invalid or archived slugs; otherwise 404 |
| INACTIVE_URL | No | Redirect for deactivated links; otherwise 410 |
| TELEGRAM_ALLOWED_USERS | For Telegram | Comma-separated numeric IDs or a JSON array; empty/malformed denies everyone |
| TELEGRAM_BOT_TOKEN | For Telegram; **secret** | BotFather token |
| TELEGRAM_WEBHOOK_SECRET | For Telegram; **secret** | Random webhook validation token |

Fallback destinations must be absolute HTTP(S) URLs without credentials. Invalid or same-shortener-host fallback destinations are ignored to avoid direct loops; don't configure an external destination that redirects back to Blink. All redirects use 302 and no-store. Fallback requests are not recorded as link hits.

Example production text variables:

```dotenv
ACCESS_AUD=<your-access-application-aud>
SLUG_LENGTH=6
BASE_URL=https://go.example.com
ROOT_URL=https://example.com
NOT_FOUND_URL=https://example.com/not-found
INACTIVE_URL=https://example.com/inactive
TELEGRAM_ALLOWED_USERS=123456789,987654321
```

Don't set optional variables until you need them. Empty Telegram credentials disable the webhook. Never commit secret values or actual database information to the public repo.

## Deploy to Cloudflare

### 1. Provision the Worker and database

```sh
pnpm wrangler login
pnpm wrangler d1 create blink
cp .env.deploy.example .env.deploy
```

If Wrangler offers to update the project automatically, decline; put the returned database ID in `.env.deploy`. Set the other deployment variables to your chosen Worker name, database name, and custom domain (without https://).

For an existing deployment, use the **existing** Worker name, D1 name, D1 ID and hostname. Do not create a new database.

### 2. Configure Cloudflare Access

Open [Cloudflare Zero Trust](https://one.dash.cloudflare.com/). Set up a Self-hosted Access application covering both:

- `go.example.com/admin`
- `go.example.com/admin/*`

Use the same application and an Allow policy listing the permitted emails. Enable a login method, such as One-time PIN (add it first under Integrations → Identity providers if necessary).

Don't protect the whole hostname: public redirects and the optional Telegram webhook must remain accessible. Don't add bypass policies to admin. In the application edit screen → Additional settings, copy the **Application Audience (AUD) Tag**, not the policy or application ID.

### 3. Apply schema and deploy

```sh
pnpm db:remote
pnpm run deploy
```

The custom hostname must be available in your Cloudflare zone. Production workers.dev and preview URLs are disabled by configuration. After first deployment, open the Worker settings and set the runtime variable `ACCESS_AUD` to the copied audience tag. Add optional settings as desired. Before this value is set, the Worker denies admin requests even if Access authenticates them.

Set other runtime variables only in Worker settings, not in the generated or local Wrangler configuration. For direct CLI operations requiring the real Worker configuration, regenerate first:

```sh
pnpm run deploy:config
pnpm wrangler secret put TELEGRAM_BOT_TOKEN --config wrangler.production.json
```

Secrets can also be set directly in the dashboard. Do not put bot credentials in GitHub repository variables, the generated Wrangler file or the README.

### 4. Smoke test

- Public link returns 302 without requiring a login.
- Unknown and archived slugs return 404 or their configured fallback; inactive links return 410 or their configured fallback.
- Logged-out requests to /admin and /admin/api/links require authentication; unauthorized emails cannot enter.
- Create custom and random links; duplicate custom slug returns 409.
- Deactivate, reactivate, edit the destination, archive, and view historical statistics.
- Confirm cache-control is no-store, and preview/alternate deployment URLs are disabled.
- Check that the current Access AUD and runtime settings remain after another deploy.

## Optional: Telegram

1. Create a bot with [BotFather](https://t.me/BotFather), then obtain numeric user IDs by messaging the bot and using the Bot API's getUpdates before registering a webhook.
2. Add `TELEGRAM_ALLOWED_USERS` in the Worker settings as comma-separated IDs (not usernames).
3. Generate a separate webhook secret with `openssl rand -hex 32`. Store both secrets in Cloudflare:

```sh
pnpm run deploy:config
pnpm wrangler secret put TELEGRAM_BOT_TOKEN --config wrangler.production.json
pnpm wrangler secret put TELEGRAM_WEBHOOK_SECRET --config wrangler.production.json
```

4. In a private terminal session, set the two matching shell environment variables to register the webhook. Do not paste tokens into logged/shared commands or commit them.

```sh
curl --fail-with-body -sS -X POST \
  "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  -H "Content-Type: application/json" \
  -d "{
    \"url\": \"https://go.example.com/webhooks/telegram\",
    \"secret_token\": \"${TELEGRAM_WEBHOOK_SECRET}\",
    \"allowed_updates\": [\"message\"]
  }"
```

Send a URL to the bot in a private chat. Blink replies with a generated short URL. To choose a slug:

```text
/shorten example https://example.com/article
```

The bot accepts /start and /help, validates the webhook secret and requires an exact numeric user ID match. Group chats and unauthorized users are ignored. Link previews are disabled in replies. The admin UI records creators as `telegram:<id>`. Webhook retries may create duplicate links; update-ID deduplication is not yet implemented. Email intake is not implemented.

## Continuous deployment (GitHub Actions)

The included `.github/workflows/deploy.yml` installs locked dependencies, runs tests and deploys on push to main (also supports a manual dispatch). It doesn't automatically apply production database migrations.

In GitHub **Settings → Secrets and variables → Actions**, add:

- **Secrets:** CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
- **Variables:** BLINK_WORKER_NAME, BLINK_DOMAIN, BLINK_D1_DATABASE_NAME, BLINK_D1_DATABASE_ID.

Use Cloudflare's Edit Cloudflare Workers API token template scoped to your account/zone, with the permissions needed for the custom domain and D1 binding. If applying migrations via CI, the token needs D1 write permission; manual migrations are recommended for now. Protect main and limit who can change the workflow. If your fork uses an existing deployment workflow, update or replace it rather than running two deployment workflows.

Runtime settings and Telegram secrets remain on the Worker and don't need to be passed to Actions. Before the first CI deployment, set the four deployment variables to the real existing infrastructure.

## Upgrading from v0.1.0 / existing deployment

1. Record the current non-secret values from your old Wrangler config and confirm the D1 ID, Worker name and hostname. Back up D1 before any migration.
2. Transfer the deployment-specific values to `.env.deploy` or the four GitHub Actions variables. Transfer any runtime values (including the Access AUD and Telegram allowlist) to Worker settings. Ensure bot secrets still exist; don't rotate unnecessarily.
3. Copy the new code and generic Wrangler config, preserving any unrelated local modifications. Update the existing CI workflow and ensure there are no competing deployment jobs.
4. Run `pnpm test` and `pnpm run deploy --dry-run`. Confirm the generated name, hostname and D1 binding match the existing deployment.
5. Deploy with the new wrapper. v0.1.1 does not change the database schema; no new D1 migration is required.
6. Smoke-test the existing short URLs, Access dashboard and Telegram bot (no webhook re-registration if URL and secret remain unchanged).

Existing runtime values previously declared in Wrangler should be preserved by keep_vars; verify them in the dashboard after the first deployment. If the repository previously contained actual identifiers or tokens, removing them from current files does not erase Git history. Revoke/rotate any exposed credentials. Access AUD and D1 UUID are identifiers rather than secrets.

## Admin API

Browser calls are same-origin and authenticated through Access. All authorized dashboard users can manage all links in this single-team MVP.

| Method | Route | Action |
|---|---|---|
| GET | /admin/api/me | Verified identity |
| GET | /admin/api/links?q=&page=1&archived=0 | List/search; archived=1 shows deleted links |
| POST | /admin/api/links | Create {url, title?, slug?} |
| PATCH | /admin/api/links/:id | Update {url?, title?, active?} |
| DELETE | /admin/api/links/:id | Soft-delete |
| GET | /admin/api/links/:id/stats?days=30 | Stats over 7, 30 or 90 UTC calendar days |

Write requests require the same-origin Origin header; POST/PATCH require JSON (16 KiB maximum). The API is not a machine-facing API; service-token authentication is future work.

## Behavior and data

- Case-sensitive, immutable unique slugs; archived names stay reserved.
- Destination URLs are absolute HTTP(S) URLs without credentials. Incoming UTM parameters are tracked but not automatically forwarded.
- D1 counts successful GET redirects, not unique visitors. HEAD, inactive/missing fallback traffic, and bot replies are not intentionally counted. Automated requests and previews can still contribute.
- Hit logging is asynchronous and best-effort. No raw IP, full user agent, cookies, or full referrer URL is persisted; UTM values are user supplied and can contain personal data. Avoid personal or confidential identifiers in campaigns.
- Raw hit retention is indefinite; consider a retention policy, aggregate tables or Analytics Engine for larger deployments.
- Role-based access, QR codes, webhook deduplication, email intake and service APIs are future work.

## Backups

```sh
pnpm db:export
```

This writes an ignored `backup.sql`; treat exports as sensitive.

## Development

```text
src/config.js       Runtime configuration and validation
src/index.js        Worker routing, security and API
src/links.js        Link CRUD and slug generation
src/analytics.js    Hit tracking and reports
src/dashboard.js    Admin HTML, CSS and JavaScript
src/telegram.js     Optional bot webhook
scripts/            Production configuration generator and CLI wrapper
migrations/         D1 schema migrations
test/               Node tests using native SQLite and mocked integrations
```

Use `pnpm test` for automated verification. The mock Access context and Telegram HTTP mocks do not replace a real production smoke test.

## References

- [Cloudflare Workers configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [D1](https://developers.cloudflare.com/d1/)
- [Telegram Bot API](https://core.telegram.org/bots/api)

## License

See the repository for its licensing terms. If no license is present, contact the owner for permission to redistribute or modify it.
