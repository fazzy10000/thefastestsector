# Staging site

Staging is a full copy of The Fastest Sector on its own Worker, D1 database, and R2 image bucket. It is meant for testing without touching production.

## Addresses and resources

| Piece | Value |
| --- | --- |
| URL | `https://staging.thefastestsector.com` |
| Worker | `thefastestsector-staging` |
| D1 | `thefastestsector-staging` (`58a4bcac-aa15-4c75-a25a-3fc3ad4d33df`) |
| R2 | `tfs-images-staging` |
| `APP_ENV` | `staging` |

Production keeps using `thefastestsector`, live D1, and `tfs-images`. Staging never shares those.

## Auth

Cloudflare Access should protect the whole staging hostname. Inside the Worker, `APP_ENV=staging` makes every request look like the local admin user, so `/admin` does not need the site login screen.

Seeded admin (only needed if you turn the bypass off later):

- Email: `admin@staging.local`
- Password: `StagingAdmin1!` (override with `STAGING_ADMIN_PASSWORD` when seeding)

Staging responses send `X-Robots-Tag: noindex, nofollow`.

## One-time Cloudflare Access setup

1. Open Zero Trust → Access → Applications.
2. Add a self-hosted application for `staging.thefastestsector.com` (include all paths).
3. Add an allow policy for your email(s) or an Access group.
4. Save. Visiting staging should prompt for Access before the site loads.

## Deploy

```bash
npm run deploy:staging
```

That builds with `CLOUDFLARE_ENV=staging` and deploys only the staging Worker. Production stays on:

```bash
npm run deploy
```

Set a staging session secret once (still used by any token-signing code paths):

```bash
npx wrangler secret put SESSION_SECRET --name thefastestsector-staging
```

Do **not** put production `RESEND_API_KEY`, `CACHE_PURGE_TOKEN`, or `GA_SERVICE_ACCOUNT_JSON` on staging unless you intentionally want those side effects.

## Seed / refresh data

Copies the last 30 days of content from production into staging D1, plus related authors, settings, quizzes, and images. Creates the one staging admin. Does not copy production users or newsletter subscribers. Very large article bodies may be truncated so D1 accepts the insert.

```bash
npm run seed:staging
```

If articles are already present and you only need the supporting tables / featured images:

```bash
node scripts/seed-staging-rest.mjs
node scripts/seed-staging-images.mjs
```

Optional custom admin password:

```bash
# PowerShell
$env:STAGING_ADMIN_PASSWORD = 'YourPassword1!'
npm run seed:staging
```

Re-run the seed whenever you want a fresher snapshot. It uses `INSERT OR REPLACE` for the copied rows.

Schema only:

```bash
npm run db:migrate:staging
```

## Safety

- Staging and production use different D1 and R2 bindings.
- Staging has no `CACHE_ZONE_ID`, so it cannot purge the live zone cache.
- Leave Resend unset on staging so newsletters and password-reset mail do not go out.
- Confirm you ran `deploy:staging`, not `deploy`, before testing a change on the staging host.
