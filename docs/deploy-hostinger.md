# Hosting on Hostinger web hosting (Node.js web app)

Hostinger's web and cloud plans run a Node.js app as one long-running
process, with no background workers and no PostgreSQL or Redis on the plan.
OpenReply can still run there:

- **Worker in the web process.** With `EMBEDDED_WORKER=true`, the server starts
  the DM worker, the comment polling sweep and the daily jobs (token refresh,
  follower snapshot) inside itself at startup (`instrumentation.ts`,
  `lib/worker/embedded.ts`). There is no separate `npm run worker` and no cron
  container.
- **Database and Redis from outside.** PostgreSQL from Supabase (free plan),
  Redis from Redis Cloud (free plan) or any Redis reachable over TCP.

This is not a setup Hostinger documents for background work, so watch the
first days: the dashboard's worker health and the DM logs show whether
messages go out. A VPS (see `docker-compose.app.yml`) remains the more robust
option.

## 1. Database: Supabase

1. Create a free project, in a region near you (Frankfurt for Europe).
2. **Connect → Session pooler**: copy the connection string (port 5432, host
   `aws-…pooler.supabase.com`). The direct host is IPv6 only on free projects;
   the session pooler works over IPv4 and supports the migrations.
3. Put the database password into the string. This is `DATABASE_URL`. Or
   leave the password out (`postgresql://postgres.REF@HOST:5432/postgres`) and
   set it as `DATABASE_PASSWORD`; it is encoded for you.

## 2. Redis: Redis Cloud

1. Create a free database.
2. Copy its public endpoint and default user password into
   `redis://default:PASSWORD@HOST:PORT`. This is `REDIS_URL`. Or use
   `redis://default@HOST:PORT` and set the password as `REDIS_PASSWORD`.
3. If the database settings allow it, set the eviction policy to `noeviction`;
   BullMQ logs a warning otherwise.

## 3. The web app

In hPanel: **Websites → Create site → Web App (Node.js)**, pick the domain,
then **Import Git Repository** (or upload a ZIP of the repository).

- Framework: Next.js. Node.js version: 22.x or 24.x.
- Build command: `npm run build:hostinger` (generates the Prisma client,
  checks the database connection, runs the migrations, builds). It builds in
  low-memory mode (`LOW_MEMORY_BUILD=true`, see `next.config.ts`): no React
  Compiler, no type checking, one worker. The default build peaks near 2 GB,
  more than these plans allow. Run `npm run typecheck` before deploying.
- Start command: `npm run start`.

Environment variables (see `.env.example` for the full list):

| Variable | Value |
| --- | --- |
| `EMBEDDED_WORKER` | `true` |
| `DB_POOL_MAX` | `8` (web and worker share one pool; Supabase's free session pooler allows 15) |
| `DATABASE_URL` | the Supabase session pooler string |
| `REDIS_URL` | the Redis Cloud string |
| `DATABASE_PASSWORD`, `REDIS_PASSWORD` | optional: the passwords on their own, if the URLs above leave them out |
| `NEXTAUTH_URL` | `https://` + your domain |
| `NEXTAUTH_SECRET`, `CRON_SECRET` | long random strings |
| `ENCRYPTION_KEY` | 64 hex characters (`openssl rand -hex 32`) |
| `EMAIL_SERVER`, `EMAIL_FROM` | your mailbox's SMTP (Hostinger: `smtps://you%40domain@smtp.hostinger.com:465`, password in `EMAIL_PASSWORD`), or `RESEND_API_KEY` instead |
| `ALLOWED_EMAILS` | the addresses allowed to sign in |
| Meta variables | from your Meta app, as in `docs/setup.md` |

Deploy. The webhook URL for Meta is `https://YOUR-DOMAIN/api/webhook`.

## Checks after deploying

- Runtime logs show `[Embedded worker] Started`.
- A comment with a campaign keyword produces a DM log within seconds.
- If the app restarts, queued messages wait in Redis and go out once it is up
  again; nothing is lost, only delayed.
