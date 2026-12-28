# Local setup spec (for AI agents)

Follow this to bring a fresh clone to a verified, running local site without help. People should use the [README](../README.md) instead.

## Goal

All of these are true, and you have checked each one:

1. `node -v` is 24.x and `pnpm -v` is 9.x or 10.x.
2. The local Supabase stack is running, with every migration and the seed applied.
3. `.env.local` points at that stack and holds no live Stripe key.
4. The dev server answers 200 on `/about-us`, `/donate` and `/signin/signup`.
5. A local admin account that is also an approved member can sign in.

Stripe payments and `/community-funds` are **out of scope** unless the user gives you test keys. With placeholder keys, `/community-funds` shows "Something went wrong". That is expected, not a setup failure.

## Rules

- **Stay local.** Never run `supabase link`, `supabase db push`, `supabase db pull`, or their `pnpm supabase:*` scripts. Never run `pnpm supabase:generate-seed`; it overwrites the committed seed.
- **Secrets.** Never print `.env*` files or keys. Never use `sk_live_`, `rk_live_` or `pk_live_` keys, and never set a `*_LIVE` variable: the app prefers it over the test key.
- **Don't destroy user data.** Ask before you run `pnpm supabase:reset` or `supabase stop --no-backup`, overwrite `.env.local`, or delete a Docker volume.
- **Don't stop what you didn't start.** If another project holds a port, tell the user and let them choose.
- **Don't change tracked files** to get setup working, including `pnpm-lock.yaml`. If a step fails in a way this spec doesn't cover, report it.
- Run everything from the repository root, in bash or zsh.
- Each step starts with a check. If the check passes, skip the step.

## Facts

| Item | Value |
|---|---|
| Framework | Next.js 15 App Router, React 19, TypeScript |
| Package manager | pnpm 10 (CI uses 9). pnpm 11+ fails with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` |
| Supabase CLI | Project dependency: always `pnpm exec supabase`, not a global one |
| Supabase project ID | `project_id` in `supabase/config.toml`; containers are named `supabase_<service>_<project_id>` |
| Ports | 3000 site, 54321 API, 54322 Postgres, 54323 Studio, 54324 Mailpit web and API, 54325 Mailpit SMTP |
| E2E ports | 573xx and 3100: a separate stack, not used here |
| Email confirmation | Off locally; new accounts can sign in at once |
| Required variables | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `RESEND_API_KEY`, `CRON_SECRET`. The Resend client throws when its key is empty, so keep the placeholders |

## Steps

### 1. Tools

Check:

```bash
node -v; pnpm -v; docker info --format '{{.ServerVersion}}'
```

Fix whatever is missing. Ask before installing software on the user's machine.

- Node: `nvm install 24 && nvm use 24`. A new shell may need `. ~/.nvm/nvm.sh` first.
- pnpm: `npm install -g pnpm@10`
- Docker on macOS: `brew install orbstack`, `open -a OrbStack`, then `docker context use orbstack`. The first launch shows windows that **the user must click through**. Ask them to, then poll `docker info`.
- Docker on Linux or Windows (WSL 2): Docker Engine or Docker Desktop.

### 2. Packages

Check: `pnpm exec supabase --version` prints the version of `supabase` in `pnpm-lock.yaml`. A different version means a global CLI answered and the local one is missing.

```bash
pnpm install --frozen-lockfile
```

Ignored-build and peer-dependency warnings are fine. If `node_modules/.bin/supabase` is missing afterwards, run `pnpm rebuild supabase`.

### 3. Database

Check: `pnpm exec supabase status` exits 0.

First make sure the ports are free. If this prints anything and the stack isn't already this project's, stop and tell the user:

```bash
lsof -nP -iTCP:54320-54329 -sTCP:LISTEN || true
```

Then start it. The first run downloads about 6 GB, so allow at least 10 minutes and run it in the background if your tool limits command time:

```bash
pnpm supabase:start
```

The first start applies all migrations and the seed. No reset is needed. On an existing database, apply new migrations with `pnpm exec supabase migration up`.

Verify. Expect `3|8|1`, unless the user has changed this data:

```bash
DB="supabase_db_$(sed -n 's/^project_id = "\(.*\)"/\1/p' supabase/config.toml)"
docker exec "$DB" psql -U postgres -Atc "select (select count(*) from products), (select count(*) from prices), (select count(*) from organization)"
```

### 4. `.env.local`

If the file exists, don't overwrite it. Go straight to the check below, and tell the user about any problem it reports.

If it doesn't exist:

```bash
if [ ! -e .env.local ]; then
  cp .env.example .env.local
  pnpm exec supabase status -o env \
    --override-name api.url=NEXT_PUBLIC_SUPABASE_URL \
    --override-name auth.anon_key=NEXT_PUBLIC_SUPABASE_ANON_KEY \
    --override-name auth.service_role_key=SUPABASE_SERVICE_ROLE_KEY \
    | grep -E '^(NEXT_PUBLIC_SUPABASE_|SUPABASE_SERVICE_ROLE_KEY)' >> .env.local
fi
```

Check, without printing secrets. It loads the settings exactly as Next.js does. Expect `env ok`:

```bash
node -e '
const { createRequire } = require("node:module");
const fromNext = createRequire(require.resolve("next/package.json", { paths: [process.cwd()] }));
fromNext("@next/env").loadEnvConfig(process.cwd(), true, { info() {}, error: console.error });
const e = process.env, bad = [];
for (const k of ["NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "CRON_SECRET"]) if (!e[k]) bad.push(k + " is missing");
for (const k of ["NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL"]) if (e[k] && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(e[k])) bad.push(k + " is not local");
for (const k in e) if (/^(sk|rk|pk)_live_/.test(e[k])) bad.push(k + " holds a live Stripe key");
for (const k of ["STRIPE_SECRET_KEY_LIVE", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_LIVE"]) if (k in e) bad.push(k + " must not be set");
console.log(bad.length ? bad.join("\n") : "env ok");
process.exit(bad.length ? 1 : 0);
'
```

**If it reports a non-local URL or a live key, don't start the site.** Tell the user which variable it is.

### 5. Website

If port 3000 is taken by something else, choose a free port, and set `NEXT_PUBLIC_SITE_URL` in `.env.local` to match it. Then use that port below.

```bash
PORT=3000
```

Start the server as a background process and keep its log:

```bash
pnpm dev -p "$PORT" > "${TMPDIR:-/tmp}/bcsseattle-dev.log" 2>&1 &
```

Verify. Expect three lines starting with `200`. The first request to each page compiles it:

```bash
for path in /about-us /donate /signin/signup; do
  curl -s -o /dev/null --retry 10 --retry-connrefused --retry-delay 2 --max-time 60 -w "%{http_code} $path\n" "http://localhost:$PORT$path"
done
```

### 6. Local admin account

This is safe to repeat. Only ever run it against the local stack:

```bash
DB="supabase_db_$(sed -n 's/^project_id = "\(.*\)"/\1/p' supabase/config.toml)"
API_URL="$(pnpm exec supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\(.*\)"/\1/p')"
SERVICE_KEY="$(pnpm exec supabase status -o env 2>/dev/null | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"/\1/p')"

curl -s -o /dev/null -X POST "$API_URL/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' \
  -d '{"email":"dev@example.com","password":"password123","email_confirm":true}'

docker exec -i "$DB" psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
WITH me AS (SELECT id FROM auth.users WHERE email = 'dev@example.com'),
     admin AS (UPDATE public.users SET is_admin = true WHERE id = (SELECT id FROM me))
INSERT INTO public.members
  (user_id, "fullName", phone, address, city, state, zip,
   "membershipType", "totalMembersInFamily", terms, status, "isApproved")
SELECT id, 'Local Admin', '206-555-0123', '1 Test Street', 'Seattle', 'WA', '98101',
       'Individual', 1, true, 'active', true
FROM me
ON CONFLICT (user_id) DO UPDATE SET status = 'active', "isApproved" = true;
SQL
```

Verify. Expect `t|active|t`:

```bash
docker exec "$DB" psql -U postgres -Atc "select u.is_admin, m.status, m.\"isApproved\" from auth.users a join public.users u on u.id = a.id join public.members m on m.user_id = a.id where a.email = 'dev@example.com'"
```

Verify the sign-in itself. Expect `200`:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$API_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SERVICE_KEY" -H 'Content-Type: application/json' \
  -d '{"email":"dev@example.com","password":"password123"}'
```

If you can drive a browser, also sign in at `/signin/password_signin` and open `/admin/members`.

### 7. Stripe (only if asked)

Follow "Payments with Stripe" in the [README](../README.md). The user must supply the test keys and complete `stripe login`. The seeded price IDs exist only in the BCS Seattle Stripe account's test mode.

## Failures

| Symptom | Cause and fix |
|---|---|
| `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` | pnpm 11+. Use pnpm 10; don't regenerate the lockfile |
| `supabase: command not found` | The CLI's install script didn't run. `pnpm rebuild supabase` |
| `Cannot connect to the Docker daemon` | OrbStack is stopped, or the wrong context is active. `docker context ls` |
| `port is already allocated` | Another stack is running. See step 3 |
| `supabase start` fails while applying a migration or the seed | A bug in the repository, not in the machine. Report the SQL error; don't edit the migrations to get past it |
| `supabaseUrl is required` | The Supabase values are missing from `.env.local`. Step 4 |
| `StripeAuthenticationError` in the server log | Expected with placeholder keys |

## Report to the user

- The site's address, and Studio (http://127.0.0.1:54323) and Mailpit (http://127.0.0.1:54324)
- The local account: `dev@example.com` / `password123`
- What still doesn't work without Stripe test keys
- How to stop: end the dev server you started, then `pnpm supabase:stop`, which keeps the data
- Anything you installed, skipped or couldn't verify
