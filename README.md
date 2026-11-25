# Personal website

Next.js App Router and TypeScript serve the public site and the protected YKS workspace. YKS stores exam results, curriculum, study records, authentication, viewer PINs and throttling state in one SQLite file. Better Auth manages administrator sessions. PDF parsing runs in a bounded Node worker.

## Local development

Use Node.js 24.15 or newer and run `npm ci`. Copy `.env.example` to a private local environment file and populate the variables. For a new installation choose an administrator UUID and independent random values for `BETTER_AUTH_SECRET` and `SESSION_SECRET`. For an existing database, keep its designated administrator UUID and PIN HMAC key.

```sh
node --env-file=.env --import tsx scripts/database.mjs init data/website.sqlite
npm run dev
```

To provision the administrator offline, pipe the password to `node --env-file=.env --import tsx scripts/provision-admin.ts --email=you@example.org`. For a disposable local workspace use `npm run dev:isolated`.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:access
npm run test:instagram
npm run test:pharmacies
```

The access suite runs a production Next server against a disposable SQLite file. PDF tests compare against the original fixture PDFs identified by the hashes in `tests/fixtures/tyt/goldens.json`. Supply them via `YKS_PDF_FIXTURE_DIR` or `~/Documents/ykspdf`. Install the Playwright Chromium browser for the standalone browser suites.

## Deployment and recovery

The Coolify application reads `/var/lib/sqlite/website.sqlite` from persistent storage and applies the versioned SQL in `db/migrations/` when it opens the database. Use `npm run db:backup -- <database> <new-backup>` for an online backup and `npm run db:restore -- <backup> <new-database>` to restore it.

The canonical domain is `aydemir.website`. Next permanently redirects the three historical host aliases and preserves the request path. Pharmacy responses use the shared `CDN-Cache-Control` header alongside browser cache controls.
