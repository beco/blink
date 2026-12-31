# Edge Shortener

A small Cloudflare-native URL shortener for a trusted team. One Worker, one D1 database, Cloudflare Access, and a framework-free admin page. No external authentication service or application-server credentials.

## Requirements

- Node.js 24+ (the tests use native SQLite), pnpm 11+, a Cloudflare account with a DNS-managed zone and Zero Trust enabled.
- A recent Wrangler 4 release that supports `ctx.access` and local `access.dev` configuration. Install dependencies with `pnpm install` and verify `pnpm wrangler --version`.
- The project does not use Workers Static Assets: HTML, CSS and JS are served by the Worker so authenticated invocations retain `ctx.access`.

## Quick start — local development

```sh
pnpm install
pnpm test
pnpm db:local
pnpm dev
```

Open the URL Wrangler prints (usually http://localhost:8787/admin). The `access.dev` config simulates a signed-in developer; it is for local development only, never a production authentication mechanism. Local D1 is separate from remote D1. Change the simulated identity or remove `access.dev` temporarily to test denied access.

## Deploy

1. Authenticate Wrangler: `pnpm wrangler login`.
2. Create a database: `pnpm wrangler d1 create blink`. If prompted to update the config automatically, decline and copy the returned database ID into `wrangler.jsonc`. Keep the DB binding named `DB`.
3. Replace `go.example.com` in the custom domain route with your actual hostname, e.g. `go.b3co.com`. Ensure the hostname is available and the zone is in your Cloudflare account.
4. In [Zero Trust](https://one.dash.cloudflare.com/), enable Zero Trust and create a **self-hosted Access application** for the admin namespace on that hostname. Cover both the exact `/admin` path and all descendants (`/admin/*`) in the same application/policy. Do not protect the entire hostname or public redirect URLs will require login.
5. Create an **Allow** policy containing only authorized email addresses. Enable One-time PIN as a login method (or your preferred identity provider). Use an appropriate session duration, e.g. 24 hours. No Bypass or public Access rule on admin.
6. Copy the Access application's **AUD tag** (application audience, not the application ID) into both `vars.ACCESS_AUD` and `access.dev.aud` in `wrangler.jsonc`. Optionally change the simulated local email. The Worker rejects admin calls without the expected authenticated audience and verified email.
7. Apply the schema and deploy:

```sh
pnpm db:remote
pnpm deploy
```

8. Confirm `workers.dev` and preview URLs are disabled. Do not enable another unprotected admin hostname. Disable any cache rule that overrides the application's no-store response headers.
9. Run the smoke test below in an incognito browser before sharing the admin URL.

Cloudflare docs:
- https://developers.cloudflare.com/workers/configuration/cloudflare-access/
- https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/
- https://developers.cloudflare.com/d1/get-started/

### Production smoke test

- Public nonexistent slug returns 404; /admin and /admin/api/links require Access authentication (test logged out).
- Allowed email can log in; an unlisted email cannot.
- Create a custom and a random slug. Copy and open them in a separate, logged-out browser.
- Duplicate custom slug returns 409, even if archived.
- Deactivate a link: public GET returns 410. Reactivate: 302.
- Statistics show successful GET redirects; HEAD is not counted. An async write may appear after a short delay.
- Delete (archive) a link: redirect returns 404, statistics remain visible in Archived view.
- Logout; verify admin routes are protected again. Verify preview/alternate routes are not exposed.
- Confirm admin responses are no-store and changes to destination take effect.

## Configuration / customization

| File | What to change |
|---|---|
| wrangler.jsonc | domain, D1 ID, Access AUD, random slug length (4–32) |
| src/dashboard.js | UI markup, styling, and client JS; no frontend build |
| src/links.js | validation, slug alphabet, CRUD rules |
| src/analytics.js | collected fields and reporting |
| src/index.js | routing, security checks, and API |
| migrations/ | future additive schema migrations |

All allowed users are equally privileged in this MVP; they can manage all links. Their verified email is recorded on creation and last modification. Remove access via the policy and revoke sessions when offboarding.

### Admin API (same origin, Access-authenticated browser)

| Method | Route | Behavior |
|---|---|---|
| GET | /admin/api/me | verified identity |
| GET | /admin/api/links?q=&page=1&archived=0 | 50 links per page; set archived=1 to view deleted links |
| POST | /admin/api/links | {url, title?, slug?}; omit/blank slug for random |
| PATCH | /admin/api/links/:id | {url?, title?, active?} |
| DELETE | /admin/api/links/:id | soft-delete and permanently reserve slug |
| GET | /admin/api/links/:id/stats?days=30 | all-time totals, range, daily and top-10 dimensions (7/30/90 days) |

Mutation requests require the same-origin Origin header. POST/PATCH require JSON (16 KiB maximum). Admin API is not exposed as a machine API; external integrations should use a separate authenticated route with scoped policy/service credentials.

### Behavior and design choices

- Public redirects use 302 and Cache-Control: no-store. Only exact case-sensitive slugs with safe characters work. Reserved names cannot be created. Slugs are immutable after creation to preserve printed links and history.
- Destination permits absolute HTTP(S) only; credentials are rejected. No automatic UTM forwarding: query parameters are recorded but the destination is used as stored.
- D1 uses its default primary routing (no read-replication configuration). No KV layer or cache to invalidate.
- Six-character cryptographically random Base62 slugs use unbiased selection and atomic INSERT ... ON CONFLICT; up to five attempts. Archived slugs cannot be reused.
- Stats count successful GET requests, not unique people. No raw IP, full User-Agent, cookies or full referrer URLs are saved; referer hostname, coarse UA categories, country/city and optional UTM values are stored. UTM fields can contain arbitrary user-provided data: avoid personal/secret identifiers in campaigns. UA bot detection is heuristic; it does not filter totals. Access audit is last-modifier only, not a change-history log.
- D1 hit inserts happen via waitUntil and are best-effort. Failures never intentionally block redirects. Reported counts reflect recorded events rather than a perfect delivery ledger.
- Statistics use UTC calendar days and return top ten values per dimension. Raw hit retention is indefinite in this starter; add an explicit retention/aggregation policy before large-scale or privacy-sensitive use.
- Read and write volume scales with traffic. High traffic may require aggregate tables, Analytics Engine, Queues or other changes; no load testing is included.
- Users can copy links but QR generation, service APIs, ownership/roles, link expiration, audit history, and UTM forwarding are intentionally deferred.
- The Worker is designed for one trusted team. It does not provide multi-tenant isolation.

## Backups

```sh
pnpm wrangler d1 export shortener --remote --output backup.sql
```

Treat exports as sensitive and keep them out of source control.

## Verification status

The Node tests exercise the actual Worker handlers with an in-memory SQLite adapter and mocked Access context; they validate routing, CRUD, collisions, auth failures, CSRF, redirect status, analytics and preservation of archived stats. The dashboard's client script was syntax-checked. A real Cloudflare deployment, Access policy/login and live D1 bindings must be verified in your account using the smoke test above. Wrangler 4.177.0 installed successfully; the local D1 migration and deploy --dry-run succeeded. The live local HTTP server could not start in the build environment due to an OS network-interface enumeration error (uv_interface_addresses); end-to-end browser/HTTP testing remains unverified. The included lockfile and pnpm allowBuilds settings cover Wrangler’s native esbuild/workerd dependencies.
