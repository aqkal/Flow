# Flow, frontend only

The same app as `../frontend`, with no server behind it. The Python engine that
used to live in `../backend` has been ported to TypeScript and runs in the page,
so this folder builds to a folder of static files that can be dropped on any
host and demonstrated with nothing running but a browser.

```bash
npm install
npm run dev
```

Then open http://localhost:5174. For a build:

```bash
npm run build
```

`dist/` is the whole site. Asset paths are relative, so it works from a
subdirectory as happily as from the root of a domain. Any static host will do,
and so will opening it over a plain file server; there is no API to point it at
and no environment to configure.

## What is different from `../frontend`

Only one thing: `src/api.ts` calls `src/engine` instead of `fetch("/api/…")`.
The types it exports, the shape of every payload, and the status codes on a
refusal are unchanged, so every component above that file is the same file it
was, byte for byte.

`src/engine` is the server:

| Module              | Was                             |
| ------------------- | ------------------------------- |
| `waterfall.ts`      | `app/domain/waterfall.py`       |
| `ledger.ts`         | `app/domain/ledger.py`          |
| `forecast.ts`       | `app/domain/forecast.py`        |
| `classification.ts` | `app/domain/classification.py`  |
| `models.ts`         | `app/domain/models.py`          |
| `money.ts`          | `app/domain/money.py`           |
| `store.ts`          | `app/store/db.py`               |
| `bootstrap.ts`      | `app/bootstrap.py`              |
| `session.ts`        | `app/state.py`, `app/session.py`|
| `routes.ts`         | `app/api/routes.py`             |
| `fixtures/`         | `backend/fixtures/`             |

The allocation order, the projected-shortfall warnings, the winsorized-mean
forecast, the classification rules, the idempotency guard against a replayed
deposit, and every user-facing sentence the engine writes are carried across
unchanged. The port was checked against the original by running both through the
same scenario across four personas and diffing the output: every plan line,
amount, reason, warning, snapshot figure and refusal code matches.

## The two places it genuinely differs

**Storage is a map, not SQLite.** `store.ts` keeps the same read and write
semantics, ordering included, but in memory. Reloading the page is the same
event as a new visitor arriving on the hosted version: a fresh ledger, seeded
from the persona, with nothing carried over. Nothing is written to disk and
nothing leaves the machine.

**Same-day credits are ordered by arrival.** The server broke ties on a random
UUID, so the order of several credits posted on the same day was arbitrary from
one run to the next. Here the newest is first, which is what the "Recent
credits" list says it shows.

## Decimals

Python had `Decimal`; JavaScript has a float that cannot hold `0.1`. Rates and
shares therefore travel as strings and every multiplication in `money.ts` goes
through `BigInt` at a fixed scale, with the rounding mode named at each call
site. Amounts are integer cents from end to end, as before.

## Hosting

`npm run build` produces `dist/`. That folder is the whole site: no server, no
API, no environment variables, no database. Anything that serves files will do,
and because the asset paths are relative it does not care what directory it is
served from. There is no client-side router either, so none of the usual
single-page-app rewrite rules are needed.

The one outbound request the page makes is for its two webfonts, from
`api.fontshare.com` and `fonts.googleapis.com`. Everything else is in the
bundle.

**Drag and drop.** Build, then drop `dist/` on
[app.netlify.com/drop](https://app.netlify.com/drop). It is live in a few
seconds on a URL you can share. Cloudflare Pages has the same thing under
"Direct Upload".

**From the repository.** On Netlify, Cloudflare Pages or Vercel, point the
project at this directory and use build command `npm run build` with publish
directory `dist`.

**On Render**, alongside the existing service. Render reads the `render.yaml` at
the repository root, so add a second service to that file rather than creating
one here:

```yaml
  - type: web
    name: flow-static
    runtime: static
    rootDir: frontend-only
    buildCommand: npm install && npm run build
    staticPublishPath: ./dist
```

**GitHub Pages.** Push `dist/` to a `gh-pages` branch, or run the build in an
action and upload `dist/` as the Pages artifact. The relative asset paths are
what make this work from a `/repository-name/` subpath without further
configuration.

**Locally, to check the build.** `npm run preview`, or any static file server
pointed at `dist/`.
