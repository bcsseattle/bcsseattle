# Agent instructions

- To set up or repair the local environment, follow [docs/local-setup-spec.md](docs/local-setup-spec.md).
- Never run `supabase link`, `supabase db push` or `supabase db pull`: they reach production.
- Never use live Stripe keys, and never print the contents of `.env*` files.
- `pnpm supabase:reset` deletes local data. Ask the user first unless you created that data.
- Use Node 24 and pnpm 10. Pull requests target `develop`.
- Before finishing a code change, run `pnpm test`, `pnpm lint` and `pnpm exec tsc --noEmit`.
