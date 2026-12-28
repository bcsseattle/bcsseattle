# BCS Seattle website

The website and member portal of Baloch Community Services of Seattle ([bcsseattle.org](https://www.bcsseattle.org)): public pages, membership, contributions and donations, fundraisers, and member elections.

This guide takes you from an empty Mac to the site running on your own computer, with its own local database. You don't need access to any production system, and nothing you do locally can affect the real site.

**Using an AI coding tool?** Ask it to follow [docs/local-setup-spec.md](docs/local-setup-spec.md).

## Contents

- [How it fits together](#how-it-fits-together)
- [Set up the site locally](#set-up-the-site-locally)
- [Everyday use](#everyday-use)
- [Payments with Stripe (optional)](#payments-with-stripe-optional)
- [Changing the database](#changing-the-database)
- [Tests and checks](#tests-and-checks)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)
- [Contributing and deployment](#contributing-and-deployment)

## How it fits together

| Piece | What it does | On your computer |
|---|---|---|
| [Next.js](https://nextjs.org) | The website itself (React and TypeScript) | `pnpm dev`, at http://localhost:3000 |
| [Supabase](https://supabase.com) | Database (Postgres), sign-in, and file storage | A set of Docker containers |
| [OrbStack](https://orbstack.dev) | Runs those Docker containers on a Mac | A Mac app. It replaces Docker Desktop |
| [Stripe](https://stripe.com) | Payments | Optional; test mode only |
| Mailpit | Catches the email the local site sends | http://127.0.0.1:54324 (comes with Supabase) |

## Set up the site locally

Allow about 30 minutes, mostly downloads. You need about 10 GB of free disk space, because the Supabase containers alone take about 6 GB.

Type the commands into the **Terminal** app, one block at a time. Wait for each to finish before you run the next.

### 1. Install the tools

**Homebrew** installs the other tools. If `brew --version` prints a version, you already have it. If not, follow the instructions at [brew.sh](https://brew.sh).

**Git and OrbStack:**

```bash
brew install git
brew install orbstack
```

**Node.js 24.** The project needs version 24. The simplest way to get an exact version is [nvm](https://github.com/nvm-sh/nvm#installing-and-updating). Install it from that page, open a new Terminal window, then run:

```bash
nvm install 24
nvm use 24
```

**pnpm 10**, which installs the project's packages:

```bash
npm install -g pnpm@10
```

> **Use pnpm 10, not the latest version.** pnpm 11 and later ignore settings this project relies on, and `pnpm install` fails.

You don't need to install the Supabase command-line tool. It comes with the project.

### 2. Start OrbStack

```bash
open -a OrbStack
```

The first time, OrbStack asks a few questions. Choose **Docker**, and accept the defaults for the rest. Leave it running whenever you work on the site.

Check that Docker works:

```bash
docker context use orbstack
docker info
```

If `docker info` prints a long list with no error at the end, it's ready.

> **Already have Docker Desktop?** You can keep both. `docker context use orbstack` switches to OrbStack, and `docker context use desktop-linux` switches back.
>
> **On Windows or Linux?** OrbStack is Mac-only. Use [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine and skip the OrbStack commands. On Windows, work inside WSL 2. This guide has only been tested on a Mac.

### 3. Download the code

```bash
git clone https://github.com/bcsseattle/bcsseattle.git
cd bcsseattle
git checkout develop
```

`develop` is the branch where new work goes. Run every command from here on inside this `bcsseattle` folder.

### 4. Install the packages

```bash
pnpm install
```

Warnings about "ignored build scripts" or peer dependencies are fine. To check that the Supabase tool was installed:

```bash
pnpm exec supabase --version
```

### 5. Start the database and create your settings file

Start Supabase:

```bash
pnpm supabase:start
```

The first run downloads the containers, so it can take several minutes. It then creates the tables and adds starter data. It's done when you see `Started supabase local development setup.` and a list of addresses and keys.

Next, create your settings file, `.env.local`:

```bash
cp .env.example .env.local
```

Then add the address and keys of your local database to it. Copy this whole block:

```bash
pnpm exec supabase status -o env \
  --override-name api.url=NEXT_PUBLIC_SUPABASE_URL \
  --override-name auth.anon_key=NEXT_PUBLIC_SUPABASE_ANON_KEY \
  --override-name auth.service_role_key=SUPABASE_SERVICE_ROLE_KEY \
  | grep -E '^(NEXT_PUBLIC_SUPABASE_|SUPABASE_SERVICE_ROLE_KEY)' >> .env.local
```

Check that it worked. This should print `3`:

```bash
grep -cE '^(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' .env.local
```

Git ignores `.env.local`, so it stays on your computer. The other values already work as they are, and comments in the file explain each one.

### 6. Start the website

```bash
pnpm dev
```

Open **http://localhost:3000**. You should see the BCS Seattle home page. The first visit to each page is slow because it's being built.

Leave this running, and use a second Terminal window for other commands. Press `Ctrl+C` to stop the site.

### 7. Create an account and make it an admin

1. Go to http://localhost:3000/signin/signup and sign up with any email address, such as `dev@example.com`, and a password of at least 6 characters. You're signed in immediately, with no confirmation email.
2. Open **Supabase Studio**, the database's admin page, at http://127.0.0.1:54323. Choose **SQL Editor** in the left menu.
3. Paste this, change the email address on the first line if you used a different one, and click **Run**:

```sql
WITH me AS (SELECT id FROM auth.users WHERE email = 'dev@example.com'),
     admin AS (UPDATE public.users SET is_admin = true WHERE id = (SELECT id FROM me))
INSERT INTO public.members
  (user_id, "fullName", phone, address, city, state, zip,
   "membershipType", "totalMembersInFamily", terms, status, "isApproved")
SELECT id, 'Local Admin', '206-555-0123', '1 Test Street', 'Seattle', 'WA', '98101',
       'Individual', 1, true, 'active', true
FROM me
ON CONFLICT (user_id) DO UPDATE SET status = 'active', "isApproved" = true;
```

This makes you both an admin and an approved member. Open http://localhost:3000/admin/members to check: you should see yourself in the list.

**That's it. The site is running.** Everything works except payments and the Community funds page, which need [Stripe test keys](#payments-with-stripe-optional).

## Everyday use

**Start work:** open OrbStack, then run:

```bash
pnpm supabase:start
pnpm dev
```

**Stop work:** press `Ctrl+C` in the `pnpm dev` window, then run `pnpm supabase:stop`. Your local data is kept.

**After pulling new code:**

```bash
pnpm install
pnpm exec supabase migration up   # applies new database changes and keeps your data
```

| Address | What's there |
|---|---|
| http://localhost:3000 | The website |
| http://127.0.0.1:54323 | Supabase Studio: browse and edit the database |
| http://127.0.0.1:54324 | Mailpit: sign-in codes, password resets and contact form messages |
| http://127.0.0.1:54321 | Supabase API (used by the site) |
| `postgresql://postgres:postgres@127.0.0.1:54322/postgres` | The database, for tools such as TablePlus or `psql` |

| Command | What it does |
|---|---|
| `pnpm supabase:status` | Shows the local addresses and keys |
| `pnpm supabase:reset` | **Deletes all local data**, including your account, and rebuilds the database. Repeat step 7 afterwards |
| `pnpm email` | Previews the email templates |

The local site doesn't send real email. Sign-in and contact form email goes to Mailpit, and the welcome email isn't sent at all because `.env.example` uses a dummy key.

## Payments with Stripe (optional)

You need this only to work on contributions, donations, fundraiser payments or the Community funds page.

> **Use test keys only.** They start with `pk_test_` and `sk_test_`. Never put a live key in `.env.local`, and don't set `STRIPE_SECRET_KEY_LIVE` or `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_LIVE`: the site uses them in preference to the test keys.

The starter data contains the prices of the BCS Seattle Stripe account's test mode, so keys from another Stripe account won't work with them. Ask a maintainer for access to that account.

1. Install the Stripe command-line tool and sign in to the **BCS Seattle** account:

   ```bash
   brew install stripe
   pnpm stripe:login
   ```

2. In the Stripe Dashboard, switch to test mode and copy the two API keys into `.env.local`, replacing the placeholders:

   ```bash
   NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
   STRIPE_SECRET_KEY=sk_test_...
   ```

3. Get your webhook secret, and put it in `.env.local` as `STRIPE_WEBHOOK_SECRET`:

   ```bash
   stripe listen --print-secret
   ```

4. Restart `pnpm dev`. In another Terminal window, run this and leave it running. It passes Stripe's events to your local site, which is how the site learns that a payment went through:

   ```bash
   pnpm stripe:listen
   ```

5. Pay with the test card `4242 4242 4242 4242`, any future expiry date and any CVC.

Don't run `pnpm stripe:fixtures`. It creates sample products left over from the template this site started from.

## Changing the database

The database structure lives in [supabase/migrations/](supabase/migrations/). Each file is one change, applied in order. The starter data is in [supabase/seed.sql](supabase/seed.sql).

1. Create a migration, then write your SQL in the file it creates:

   ```bash
   pnpm exec supabase migration new describe_your_change
   ```

2. Apply it with `pnpm exec supabase migration up`.
3. Run `pnpm supabase:reset` to check that the whole database still builds from scratch, starter data included. This deletes your local data.
4. Update the TypeScript types with `pnpm supabase:generate-types`, and commit [types_db.ts](types_db.ts) with your migration.

Don't edit a migration that's already merged; add a new one. Files in `supabase/migrations_archive/` are old history and aren't used.

> **Never run `pnpm supabase:link`, `supabase:push`, `supabase:pull` or `supabase:generate-seed` as part of local setup.** `link`, `push` and `pull` connect to the production project, and `generate-seed` overwrites the starter data. Only maintainers release database changes.

## Tests and checks

Run these before opening a pull request. They don't need the database or Stripe:

```bash
pnpm test                  # unit tests
pnpm lint
pnpm exec tsc --noEmit     # type check
```

The end-to-end tests drive the site in a real browser. They use a separate database on different ports and need Stripe test keys. See [e2e/README.md](e2e/README.md).

## Troubleshooting

| What you see | What to do |
|---|---|
| `Cannot connect to the Docker daemon` | OrbStack isn't running. Run `open -a OrbStack`, wait a few seconds, then `docker context use orbstack` |
| `docker: command not found` | Open OrbStack once so it can install its commands, then open a new Terminal window |
| `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`, or `The "pnpm" field in package.json is no longer read` | Your pnpm is too new. Run `npm install -g pnpm@10`, then `pnpm install`. Don't update the lockfile |
| `supabase: command not found` | Run `pnpm rebuild supabase`. If that doesn't help, delete `node_modules` and run `pnpm install` with pnpm 10 |
| `Unsupported engine` | Run `nvm use 24` |
| `port is already allocated` for a port from 54320 to 54329 | Another Supabase project is running. Run `docker ps` to find it, then stop it from its own folder with `supabase stop` |
| Port 3000 is in use | Run `pnpm dev -p 3001`, and set `NEXT_PUBLIC_SITE_URL=http://localhost:3001` in `.env.local` |
| `supabaseUrl is required` | `.env.local` is missing the Supabase values. Repeat step 5 and restart `pnpm dev` |
| `Invalid API Key provided: sk_test_…`, or "Something went wrong" on Community funds | Expected with the placeholder keys. See [Payments with Stripe](#payments-with-stripe-optional) |
| Changes to `.env.local` have no effect | Restart `pnpm dev` |
| You're signed out, or your account is gone, after `supabase:reset` | The reset deletes accounts. Repeat step 7 |

## Project layout

| Path | Contents |
|---|---|
| [app/(site)/](app/(site)/) | Public pages, sign-in and registration |
| [app/(portal)/](app/(portal)/) | Member and admin pages |
| [app/api/](app/api/) | Server endpoints: Stripe webhook, email, scheduled jobs, mobile app |
| [components/](components/) | Shared interface components |
| [utils/](utils/) | Supabase, Stripe, elections, membership and email code |
| [supabase/](supabase/) | Local database settings, migrations and starter data |
| [apps/mobile/](apps/mobile/) | The iOS and Android app, which has [its own README](apps/mobile/README.md) |
| [__tests__/](__tests__/), [e2e/](e2e/) | Unit tests and end-to-end tests |
| [docs/](docs/) | Start with [PRD.md](docs/PRD.md) (what the site does), [BUGS.md](docs/BUGS.md) and [FEATURE_FLAGS.md](docs/FEATURE_FLAGS.md) |

## Contributing and deployment

Create a branch from `develop` and open your pull request against `develop`. Automated tests run on every pull request.

The site is hosted on [Vercel](https://vercel.com), with its scheduled jobs defined in [vercel.json](vercel.json). Production settings live in Vercel's environment variables, never in this repository.

## License

[MIT](LICENSE)
