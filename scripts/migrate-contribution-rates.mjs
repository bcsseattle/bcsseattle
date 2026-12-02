// One-time: move contribution subscriptions to the new rates.
//
//   USD 10 / month, USD 60 / 6 months, USD 120 / year per person,
//   billed for at most 3 people in a family (USD 30 / month).
//
// Each subscription is kept and updated in place: same billing date, same
// card, no mid-cycle charge. The new amount applies from its next renewal.
//
//   node --env-file=.env.local scripts/migrate-contribution-rates.mjs
//      → dry run: prints what would change, writes nothing
//   node --env-file=.env.local scripts/migrate-contribution-rates.mjs --apply
//      → creates any missing new prices, updates subscriptions, archives old prices
//
// A live key also needs --live. Safe to run again: finished subscriptions are skipped.
import Stripe from 'stripe';

const MAX_BILLED = 3;
// Cents per person for each billing cadence.
const RATES = [
  { interval: 'month', interval_count: 1, unit_amount: 1000 },
  { interval: 'month', interval_count: 6, unit_amount: 6000 },
  { interval: 'year', interval_count: 1, unit_amount: 12000 }
];
const SKIPPED_STATUSES = ['canceled', 'incomplete', 'incomplete_expired'];

const key = process.env.STRIPE_SECRET_KEY_LIVE ?? process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error('No STRIPE_SECRET_KEY_LIVE or STRIPE_SECRET_KEY in the environment.');
  process.exit(1);
}
const apply = process.argv.includes('--apply');
const live = !key.includes('_test_');
if (live && apply && !process.argv.includes('--live')) {
  console.error('This is a live key. Add --live to change real subscriptions.');
  process.exit(1);
}
console.log(`${live ? 'LIVE' : 'Test'} mode, ${apply ? 'APPLYING CHANGES' : 'dry run'}\n`);

const stripe = new Stripe(key);
const usd = (cents) => `$${(cents / 100).toFixed(2)}`;
const cadence = ({ interval, interval_count }) => `${interval_count} ${interval}`;
const perMonth = (cents, rate) =>
  cents / (rate.interval === 'year' ? 12 * rate.interval_count : rate.interval_count);

// The contribution product (metadata.type = contribution), as /contribute finds it.
const products = [];
for await (const product of stripe.products.list({ active: true, limit: 100 })) {
  if (product.metadata?.type === 'contribution') products.push(product);
}
if (products.length !== 1) {
  console.error(
    `Expected one active product with metadata type=contribution, found ${products.length}: ` +
      products.map((p) => `${p.id} (${p.name})`).join(', ')
  );
  process.exit(1);
}
const product = products[0];
console.log(`Product: ${product.name} (${product.id})`);

const prices = [];
for await (const price of stripe.prices.list({ product: product.id, type: 'recurring', limit: 100 })) {
  prices.push(price);
}

// For each cadence: the new price (created if missing) and the old ones it replaces.
const plans = [];
for (const rate of RATES) {
  const same = prices.filter(
    (p) => p.recurring.interval === rate.interval && p.recurring.interval_count === rate.interval_count
  );
  let target = same.find((p) => p.active && p.unit_amount === rate.unit_amount && p.currency === 'usd');
  const old = same.filter((p) => p.id !== target?.id);
  if (!target && !old.length) continue; // this cadence was never offered
  if (target) {
    console.log(`New price ${target.id}: ${usd(rate.unit_amount)} / ${cadence(rate)}`);
  } else if (apply) {
    target = await stripe.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: rate.unit_amount,
      recurring: { interval: rate.interval, interval_count: rate.interval_count },
      // The 18th-of-the-month billing reads this.
      metadata: { type: 'contribution' }
    });
    console.log(`Created ${target.id}: ${usd(rate.unit_amount)} / ${cadence(rate)}`);
  } else {
    console.log(`Would create a price: ${usd(rate.unit_amount)} / ${cadence(rate)}`);
  }
  plans.push({ rate, target, old });
}

let changed = 0;
let unchanged = 0;
let failed = 0;
let monthlyBefore = 0;
let monthlyAfter = 0;

console.log('\nSubscriptions:');
for (const { rate, target, old } of plans) {
  // Also the new price, to cap any family already on it at 3.
  for (const from of [...old, ...(target ? [target] : [])]) {
    for await (const sub of stripe.subscriptions.list({ price: from.id, status: 'all', limit: 100 })) {
      if (SKIPPED_STATUSES.includes(sub.status)) continue;
      const item = sub.items.data.find((i) => i.price.id === from.id);
      const current = item.quantity ?? 1;
      const quantity = Math.min(Math.max(current, 1), MAX_BILLED);
      const before = from.unit_amount * current;
      const after = rate.unit_amount * quantity;
      monthlyBefore += perMonth(before, rate);
      monthlyAfter += perMonth(after, rate);
      if (from.id === target?.id && quantity === current) {
        unchanged++;
        continue;
      }
      const renews = new Date(sub.current_period_end * 1000).toISOString().slice(0, 10);
      const line =
        `${sub.id} ${sub.customer} [${sub.status}] ${usd(from.unit_amount)} x ${current}` +
        ` → ${usd(rate.unit_amount)} x ${quantity} / ${cadence(rate)}` +
        ` (${usd(before)} → ${usd(after)} from ${renews})`;
      if (!apply) {
        console.log(`  would update ${line}`);
        changed++;
        continue;
      }
      try {
        await stripe.subscriptions.update(sub.id, {
          items: [{ id: item.id, price: target.id, quantity }],
          proration_behavior: 'none'
        });
        console.log(`  updated ${line}`);
        changed++;
      } catch (err) {
        console.error(`  FAILED ${line}\n    ${err.message}`);
        failed++;
      }
    }
  }
}

console.log(
  `\n${changed} ${apply ? 'updated' : 'to update'}, ${unchanged} already on the new rates, ${failed} failed.` +
    `\nRecurring contributions: about ${usd(monthlyBefore)} → ${usd(monthlyAfter)} a month.`
);

// Once archived, an old price is no longer offered on /contribute; the webhook syncs it.
if (failed) {
  console.log('\nOld prices left active because some updates failed. Fix those and run again.');
} else {
  for (const { old } of plans) {
    for (const price of old.filter((p) => p.active)) {
      if (apply) await stripe.prices.update(price.id, { active: false });
      console.log(
        `${apply ? 'Archived' : 'Would archive'} ${price.id}: ${usd(price.unit_amount)} / ${cadence(price.recurring)}`
      );
    }
  }
}
