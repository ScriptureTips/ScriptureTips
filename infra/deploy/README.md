# Production deployment

The two deployments of vision.md §7.2, for the extension release (vision.md §10). The server itself (Docker, the Caddy reverse proxy, firewall, backups, secrets) is set up separately from this repository; it runs these Compose files.

| File | Site | Runs |
|---|---|---|
| `compose.data.yaml` | `scripture.tips` | PostgreSQL and the API with `API_ROLE=data`: only `/api/widget/*` (port 8101), and the site's pages and the plugin's script (`apps/site`, port 8103), all on the loopback address. |
| `compose.app.yaml` | `scripturetips.com` (or a satellite) | PostgreSQL, Valkey, Garage, the API, `api-jobs` (prepares full PDF builds for the remote workers, from the API image) and the web app, with accounts open by default (sign-in by emailed code through SMTP; `ACCOUNTS=closed` in `app.env` goes back to the reader only). Port 8102 on the loopback address. |

Each copies its `*.env.example` to a `*.env` file that is never committed (secrets come from your secrets store).

## Releases

Tagging a version builds and pushes the images; the deployment pins that exact tag. The pipelines are in `.woodpecker/` and run on a self-hosted Woodpecker, with a container registry the images are pushed to (`registry.example.com/owner` below stands for its host and the owner's name). The deployment builds each image's name the same way, `<registry>/<owner>/scripturetips-<name>:<tag>`, and pins the tag; it never uses `latest`.

- `check.yaml`: `pnpm verify:full` (lint, boundaries, spelling, types, tests, with a PostgreSQL and a Garage as in `compose.yaml`) for pushes and pull requests to `main`, and for `v*` tags.
- `release.yaml`: for `v*` tags, after `check` passes, builds and pushes the four images below, each tagged with the git tag (`v1.4.0`) and nothing else. Never `latest`.

| Image | Used as |
|---|---|
| `registry.example.com/owner/scripturetips-api:{tag}` | `API_IMAGE` (`compose.data.yaml`, `compose.app.yaml`) |
| `registry.example.com/owner/scripturetips-web:{tag}` | `WEB_IMAGE` (`compose.app.yaml`) |
| `registry.example.com/owner/scripturetips-site:{tag}` | `SITE_IMAGE` (`compose.data.yaml`) |
| `registry.example.com/owner/scripturetips-pdf-worker:{tag}` | `PDF_WORKER_IMAGE` (`compose.app.yaml`) |

The PDF worker (`infra/docker/pdf-worker`, its last stage) takes the API's PDF jobs from Valkey. `PDF_WORKER_CPUS` (default 2) and `PDF_WORKER_MEMORY` (default 1024m) limit it, and Typst uses as many threads as it has CPUs (`TYPST_JOBS`); a Typst run longer than `TYPST_TIMEOUT_SECONDS` (default 1800) fails its job. `PDF_DAILY_BUILDS` (default 10) is how many full builds one person may start in 24 hours. The worker also reads users' uploaded documents and makes their thumbnails (its `pdf-document` queue); `DOCUMENT_MAX_MB` (default 50, at most 95) is the largest file a user may upload and `DOCUMENT_STORAGE_MB` (default 1024) the most each account's files may take, both read by the API. Nothing depends on the worker: while it's down, builds and previews wait in the queue.

Base images are pinned by version and digest (change both together). The workflow needs the secrets `registry_user` and `registry_token`, and the Woodpecker server must allow `woodpeckerci/plugin-docker-buildx` as a privileged plugin (`WOODPECKER_PLUGINS_PRIVILEGED`). Commit the pipeline before tagging: the tag must point at a commit that contains `.woodpecker/`.

## Images

Built from the repository root:

```bash
docker build -f infra/docker/api/Dockerfile -t scripturetips-api:latest .
docker build -f infra/docker/web/Dockerfile -t scripturetips-web:latest .
docker build -f infra/docker/site/Dockerfile -t scripturetips-site:latest \
  --build-arg CONTACT_EMAIL=… .   # also ST_SITE, ST_DATA, CHROME_STORE_URL, FIREFOX_STORE_URL
```

The web image reads `API_URL` when it's built (`http://api:3001/api` by default), so the API's service in `compose.app.yaml` must stay named `api`. `ACCOUNTS` and `CONTACT_EMAIL` are read per request.

## Reverse proxy

- `scripture.tips`: `/api/*` to `127.0.0.1:8101`, everything else to the site's container (`site` in `compose.data.yaml`, `127.0.0.1:8103`): home, help, downloads, credits, privacy, terms, contact and the plugin's script. The proxy must not add cookies, and must pass the site's `Cache-Control`, `ETag` and `Content-Encoding` through (the cache policy is in `apps/site/site.caddy`; the site container sets it).
- `scripturetips.com`: `/api/worker/*`, `/api/documents` and `/api/documents/*` to the API, `127.0.0.1:8104` (`API_PORT`), everything else to `127.0.0.1:8102`. The documents routes carry users' uploads and downloads of their documents (up to `DOCUMENT_MAX_MB`, default 50, at most 95): give them the worker route's body-size limit and timeouts, below. Behind Cloudflare an upload must finish within its 100 s or so: about 4 Mbit/s for 50 MB. The worker route carries remote PDF workers' downloads and uploads (tens of MB each, minutes on a home uplink), too large and slow for the web app's proxy (it gives up after 30 s). Set no body-size limit or short timeout on that route. Workers upload each file in chunks of at most `WORKER_UPLOAD_CHUNK_MB` (default 32), so each request stays under a CDN's body limit and answers quickly (Cloudflare: 100 MB, about 100 s); keep the setting below the CDN's limit. Behind Cloudflare, let `/api/worker/*` through without a bot or JavaScript challenge: workers aren't browsers. Don't log its `Authorization` header. Never point a worker at a hostname that redirects (such as an apex redirected to `www`): the redirect drops its request body or token.

Keep the access logs only as long as they are needed for running and securing the service (the privacy policy promises this without naming a period). Rotate and delete them; don't keep them indefinitely.

## The database

Each stack has its own PostgreSQL. Create the schema with the API image, then load the reference data:

```bash
docker compose -f compose.data.yaml --env-file data.env up -d postgres
docker compose -f compose.data.yaml --env-file data.env run --rm api node /repo/packages/db/src/migrate-cli.ts
```

The scripture text and original-language data are loaded on the owner's machine, where the source files are (`../source-texts/`, outside git), never on the server:

1. On the development stack, create an empty database, migrate it (`DATABASE_URL=… pnpm --filter @scripturetips/db migrate`), and load the translations and the original-language data into it (tools/scripture-import and tools/original-import AGENTS.md).
2. Dump it whole, schema included, so it restores without foreign-key trouble: `pg_dump -Fc -U scripturetips {database} > reference.dump`.
3. Copy the dump to the server and restore it into each stack's empty PostgreSQL with `pg_restore --clean --if-exists -d scripturetips`.

The data server needs only the translations (`translation`, `translation_book`, `verse_text`, and their imports). The app instance's reader also uses the original-language tables for study and search. One dump serves both.

Never copy the development database itself: it holds test accounts and compilations.

## Default pictures

An app instance's users share a library of pictures (`apps/api/src/library`): the Open Bible Images watercolors and the BibleMapper maps, about 5 GB. Copy `openbibleimages/` and `biblemapper/` of `source-texts/` to the server, migrate, and load them from the stack's folder, with the stack up:

```bash
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -v /path/to/source-texts:/source-texts:ro api node dist/library/cli.js /source-texts
```

Running it again adds what's new and updates titles and credits; it never deletes. The PDF worker then makes the thumbnails.

## Test accounts

On an app instance, the API image seeds test accounts, one per address given, each as a persona with compilations and a year of study: hundreds of annotations and links, in collections by theme and by book read, dated through the past year (`apps/api/src/seed`, from v1.4.1 or the first release with migration 0027). An address that already has an account is refused. They sign in with a code emailed to the address, as everyone does. Run from the stack's folder, with the stack up:

```bash
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps api node dist/seed/cli.js seed you+ruth@example.com you+silas@example.com
```

The teardown removes those accounts and everything added to them since (editions, releases, previews and their files in Garage, queued jobs, publications), but only accounts the seeder made: a real account at an address given is reported and left alone. Without `--confirm` it's a dry run that lists what would go:

```bash
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps api node dist/seed/cli.js teardown you+ruth@example.com you+silas@example.com
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps api node dist/seed/cli.js teardown you+ruth@example.com you+silas@example.com --confirm
```

It stops, changing nothing, while the PDF worker is running one of their jobs; run it again when the job is done. The log of code requests and the email blocklist are kept.

## Remote PDF workers

Full Bible builds aren't done on the server: they're processed offsite. Remote workers take them from the app over HTTPS, on any host with Docker (or with Node and Typst), typically an on-demand cloud instance. A worker needs about 8.5 GB of memory for a whole Bible with its notes (more with notes imported from another translation and annotations; give it 10 GB), and takes a few minutes with 4 CPUs. Several workers can share the work, and they can be started on demand: a build waits until a worker asks for it. The server's own `pdf-worker` builds only the previews.

**How it works** (`apps/api/src/workers`, `apps/pdf-worker/src/remote.ts`):

0. *Build PDF* answers at once, with the build queued as *preparing*. The `api-jobs` service (`compose.app.yaml`, the API image, `node dist/prepare/main.js`) writes its book description (`book.json`) one Bible book at a time, apart from the API, in a few seconds and about 60 MB of heap for a whole Bible (`API_JOBS_MEMORY`, default 256m; `API_JOBS_CPUS`, default 1), then makes it *waiting*. A build it can't prepare fails with the reason, and isn't tried again; one whose preparation stops for 5 minutes fails `prepare-lost`.
1. The worker asks for work every minute: `POST /api/worker/v1/jobs/claim`, with its token. The app locks the next waiting build to that worker and answers with the job, the URLs of its assets (`book.json`, with each file's size and SHA-256), and where to report. It answers 204 when there's nothing to do. A worker whose book format differs from the app's (another release) gets no work.
2. The worker downloads the assets, checks them, says it has started, and sends a heartbeat every 30 s while it builds. A build whose heartbeat stops for 3 minutes (the instance was stopped, or lost its connection) goes back to the queue for any worker. The worker that lost it is refused if it comes back, and drops it. A build lost 3 times fails.
3. When it's done, the worker declares its files (name, size, SHA-256) and is told where to upload each, and the chunk size (`WORKER_UPLOAD_CHUNK_MB`, default 32 MiB). It sends each file in chunks of that size, in order (`PUT …/files/{name}/chunks/{i}`), so no request is larger than a CDN in front of the app takes; a chunk whose request fails on the network is sent again. After a file's last chunk, the app joins its chunks and checks the file's size and hash. When all are sent, the worker says they're uploaded, and the app acks the build or names the files to send again.

**Tokens.** A worker's token is a JWT the app signs with `WORKER_TOKEN_SECRET`. It doesn't expire: it's valid until the worker is revoked. The app keeps the list of workers. Set `WORKER_TOKEN_SECRET` in `app.env` first (64 hex characters, `openssl rand -hex 32`). Without it, the worker routes answer 503 and full builds wait. Then, on the server, from the stack's folder:

```bash
# Register a worker: prints its token, alone, on stdout (messages go to stderr).
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -T api node dist/workers/cli.js register --name worker-1
# A new token for a worker of that name, revoking the old one.
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -T api node dist/workers/cli.js register --name worker-1 --rotate
# The workers: name, state, when each last asked for work, and its release and book format.
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -T api node dist/workers/cli.js list
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -T api node dist/workers/cli.js list --json
# Revoke one, by name or ID: its token stops working at once.
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -T api node dist/workers/cli.js revoke worker-1
# Check a token (on stdin): exit 0 if it's valid, 3 if not, anything else for an error.
docker compose -f compose.app.yaml --env-file app.env run --rm --no-deps -T api node dist/workers/cli.js verify < token
```

Where the stack's folder holds it as `compose.yaml` with a `.env` (as a deployment tool may write them), leave out `-f` and `--env-file`: `docker compose run --rm --no-deps -T api node dist/workers/cli.js list`.

`register` refuses a name an active worker has, unless `--rotate` is given. A revoked worker's name can be used again. An automated deployment can keep a valid token and register again only when it isn't: `infra/deploy/worker-token.sh` does that (the development stack uses it, in `compose.yaml`).

**Running a worker.** On the worker's host, copy `compose.worker.yaml` and `worker.env.example` (as `worker.env`, `chmod 600`). In `worker.env`, set the image (the same release as the app's), the app's URL and the token, then:

```bash
docker compose -f compose.worker.yaml --env-file worker.env up -d
docker compose -f compose.worker.yaml --env-file worker.env logs -f
```

It needs no ports, volumes, database, queue or file store: it talks only to the app, over HTTPS (http only to a loopback address, or with `PDF_WORKER_ALLOW_HTTP=true` on a private network). It sends its token only to the app's own origin. Its limits default to 4 CPUs and 10 GB of memory (`PDF_WORKER_CPUS`, `PDF_WORKER_MEMORY`). Stopping it while it builds is safe: the build goes to the next worker.

**Without Docker.** The worker is `apps/pdf-worker` from this repository, at the app's release: Node 24, Typst 0.15.1 and `pdfinfo` (poppler-utils) on the path, and the fonts the image installs (Gentium 7.000 and Ezra SIL 2.51, `infra/docker/pdf-worker/Dockerfile`) in a folder named by `FONT_PATH`. Install with `pnpm install --prod --filter "@scripturetips/pdf-worker..."`, then run `node apps/pdf-worker/src/main.ts` with `PDF_WORKER_APP_URL` and `PDF_WORKER_TOKEN` (or `PDF_WORKER_TOKEN_FILE`) set. Its health is the time of `/tmp/pdf-worker-alive`, touched whenever the app answers.

**Alert when no worker is taking jobs.** Once a minute `api-jobs` looks at the registered workers that aren't revoked. When **none** of them has asked for work in `WORKER_SILENCE_MINUTES` (default 15), it emails a critical alert to `ALERT_EMAIL` (in `app.env`, through the app's `SMTP_URL` and `MAIL_FROM`), once for each silence, and a note when one asks again. A worker that has stopped while another still takes jobs isn't alerted on, and with no workers registered nothing is expected. Without `ALERT_EMAIL` the alert is only in `api-jobs`' log. A worker that's stopped on purpose (an on-demand instance switched off) for longer than that is a silence too: revoke it (`workers/cli.js revoke`), or raise `WORKER_SILENCE_MINUTES`.

**Order of a release.** Deploy the app (its migrations first: 0028 makes the workers' tables) with its `api-jobs` service, then the workers, at the same release. Without `api-jobs`, full builds stay *Queued*. Until a worker of the app's release asks, full builds wait as *Queued*. `PDF_DAILY_BUILDS` still limits how many each person may start.

## Checking it

- `curl 'http://127.0.0.1:8101/api/widget/passage?translation=leb&ref=Ps.23.1'` answers with the verse, `access-control-allow-origin: *` and no cookie; `/api/translations` is a 404.
- `http://127.0.0.1:8102/read/leb/john/3/16` shows the passage; `/sign-in` is a 404.

Measured on the development machine with the translations loaded: the data stack used about 290 MB of memory, the app stack about 350 MB.
