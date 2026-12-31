# Epic: Cloudflare-native URL Shortener

**Goal:** Give a small trusted team a branded URL shortening service that is easy to administer, provides useful link analytics, and requires no access to the owner's Cloudflare account.

## User story

As an authorized team member, I want to create, manage and measure branded short links through a secure dashboard so that I can share memorable URLs and understand how they are used without relying on another URL shortening provider.

## Success criteria

- A logged-out visitor can use a public short link without authentication.
- Only authorized users can enter the admin interface or use its management endpoints; users need no Cloudflare account.
- Managers can create custom or random links, update destinations, activate/deactivate and archive links.
- Slugs are unique, case-sensitive and never automatically reused. Public redirects remain stable.
- Link analytics report recorded redirect hits over time, geography, referrer, device, browser, OS and available UTM information.
- The system is deployable and maintainable with a single Worker, D1 and Cloudflare Access, without a separate server or login system.

## Stories and acceptance criteria

### US-01 — Public redirects (P0)
As a visitor, I want a short link to take me to its destination.
- Active exact slug returns HTTP 302 with Location and no-store.
- Unknown or archived slug returns 404; disabled slug returns 410.
- GET and HEAD are supported; unsupported methods return 405.
- Public links never require Access authentication.

### US-02 — Authentication (P0)
As the owner, I want to allow a handful of people to manage links without giving them account access.
- Access protects /admin and every descendant, including API and assets.
- Policy allows specific verified email addresses via PIN or an approved IdP.
- Worker checks the correct Access audience and verified email; access fails closed.
- Writes require same-origin requests, and unused deployment endpoints are disabled.
- Owner can revoke access and active sessions from Cloudflare.

### US-03 — Link creation (P0)
As a manager, I want to choose a memorable slug or let the service generate one.
- Accept absolute HTTP(S) destination, optional title, optional slug.
- Empty slug generates six-character cryptographically random Base62 ID by default.
- D1 unique constraint enforces atomic collision handling; duplicate custom slugs return 409.
- Reject reserved names, invalid characters and invalid destinations.
- Record creator, creation timestamp, last modifier and update timestamp.

### US-04 — Link management (P0)
As a manager, I want a simple UI to find and maintain links.
- List and search links; paginate, show active/inactive status and hit count.
- Copy a short link; edit title/destination; deactivate and reactivate.
- Deleting archives a record, preserves stats and reserves its slug permanently.
- Published slug remains immutable; archive view exposes archived links and stats.
- All allowlisted team members share management privileges for the MVP.

### US-05 — Redirect analytics (P0)
As a manager, I want to know how often links are used and where traffic comes from.
- Record successful GET redirects as individual D1 events, asynchronously and best-effort.
- Store link ID, UTC time, country/city, referrer hostname, derived device/browser/OS, UTM source/medium/campaign and suspected-bot marker.
- Display all-time and selected-period hits, daily hits, suspected bot counts and top dimensions (7/30/90 days).
- No raw IP, cookies, full UA or full referrer URL in stored hit records.
- Label counts as hits, not unique visitors; report that bot heuristics and failed writes limit precision.

### US-06 — Deployment and maintenance (P0)
As the owner, I want a repeatable local/remote deployment workflow.
- Wrangler config supports local development and custom domain deployment.
- D1 migrations are versioned, and a backup/export command is documented.
- Core logic has automated tests; manual production smoke test covers real Access and D1.
- Secrets and account identifiers are never bundled; production config placeholders are documented.

## Future backlog (not part of MVP)

- QR codes and printable link formats.
- Service-token authenticated API for Kirby/Yii2 integrations.
- UTM forwarding controls, scheduled activation/expiration.
- Owner/editor/viewer roles and per-link ownership if needed.
- Change-history audit log.
- Daily aggregates and raw-event retention policy; high-volume analytics migration if necessary.
- More robust bot detection and geographic/privacy controls.

## Technical architecture

- **Worker:** public redirect router, same-origin admin UI and CRUD API; plain JS/HTML/CSS.
- **D1:** links table (immutable numeric ID and unique slug) and link_hits table (indexed by link ID/time).
- **Cloudflare Access:** path-level authentication, email allowlist, verified user identity.
- **Development:** Wrangler + pnpm, Node 24+, SQL migrations, local tests.

## Definition of done

All P0 acceptance criteria pass; deployment and rollback/backup instructions are available; production smoke test passes with an allowed and denied email, unauthenticated redirect, link lifecycle and analytics verification. No unprotected management routes exist. Review data retention and anticipated traffic before wider release.

Starter status: automated handler tests passed with local SQLite and mocked Access. Real Cloudflare configuration and smoke testing remain deployment tasks.
