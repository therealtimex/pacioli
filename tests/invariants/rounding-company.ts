/**
 * Invariant 6 support (verifier): builds a company file full of seeded random
 * invoices that stress rounding, through the models the way the desktop form
 * fills them (doc.set / append / row.set), then submits them. The checks in
 * check-invariants.mjs (item 6) then read the file and recompute every line,
 * tax row, discount and total on their own.
 *
 * Covers: fractional rates and quantities, .5-of-a-minor-unit cases, one and
 * two tax rows per template, item discounts (percent), invoice
 * discounts (percent and amount), sales and purchase invoices, and returns
 * (credit notes) of some of them.
 *
 * Run from the root of the worktree under review (needs its node_modules):
 *   TS_NODE_TRANSPILE_ONLY=true scripts/runner.sh <path>/rounding-company.ts \
 *     --db /abs/out.books.db --country Japan --currency JPY [--seed 7] [--count 40]
 */
import { Fyo } from 'fyo';
import { DatabaseManager } from 'backend/database/manager';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'src/setup/setupInstance';
import { getTestSetupWizardOptions } from 'tests/helpers';

const argv = process.argv.slice(2);
const arg = (k: string, d?: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const dbPath = arg('db');
const country = arg('country', 'United States')!;
const currency = arg('currency', 'USD')!;
const count = Number(arg('count', '40'));
let seed = Number(arg('seed', '7'));
if (!dbPath) {
  console.error('--db is required');
  process.exit(2);
}

// mulberry32: deterministic
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const chance = (p: number) => rand() < p;
function money(maxInt: number, maxDp: number) {
  const dp = Math.floor(rand() * (maxDp + 1));
  const int = Math.floor(rand() * maxInt);
  const frac = dp ? '.' + String(Math.floor(rand() * 10 ** dp)).padStart(dp, '0') : '';
  return `${int + 1}${frac}`;
}

async function main() {
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  await setupInstance(
    dbPath!,
    {
      ...getTestSetupWizardOptions(),
      companyName: `Rounding ${currency}`,
      country,
      currency,
      chartOfAccounts: 'Standard Chart of Accounts',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    fyo
  );

  for (const name of ['VTax A', 'VTax B']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        rootType: 'Liability',
        parentAccount: 'Duties and Taxes',
        accountType: 'Tax',
        isGroup: false,
      })
      .sync();
  }
  const templates: Record<string, [string, number][]> = {
    'V 10': [['VTax A', 10]],
    'V 5': [['VTax A', 5]],
    'V 7.5+2.25': [
      ['VTax A', 7.5],
      ['VTax B', 2.25],
    ],
    'V 9+9': [
      ['VTax A', 9],
      ['VTax B', 9],
    ],
    'V 0.5': [['VTax B', 0.5]],
  };
  for (const [name, details] of Object.entries(templates)) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, { name, details: details.map(([account, rate]) => ({ account, rate })) })
      .sync();
  }
  const items = ['VI-1', 'VI-2', 'VI-3'];
  for (const name of items) {
    await fyo.doc.getNewDoc(ModelNameEnum.Item, { name, rate: fyo.pesa(1), unit: 'Unit', for: 'Both' }).sync();
  }
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'V Party', role: 'Both' }).sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);

  const dp = currency === 'JPY' ? 1 : currency === 'KWD' ? 4 : 3; // rate decimals: always finer than the unit
  const made: { schema: string; name: string }[] = [];
  let returns = 0;
  for (let n = 0; n < count; n++) {
    const schema = chance(0.65) ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice;
    const doc = fyo.doc.getNewDoc(schema);
    await doc.set('party', 'V Party');
    await doc.set('account', schema === ModelNameEnum.SalesInvoice ? 'Debtors' : 'Creditors');
    const date = `2026-10-${String(1 + (n % 28)).padStart(2, '0')}`;
    await doc.set('date', date);
    const lines = 1 + Math.floor(rand() * 3);
    for (let l = 0; l < lines; l++) {
      await doc.append('items', {});
      const row = (doc.items as any[])[l];
      await row.set('item', items[l]);
      const rate = money(currency === 'JPY' ? 20000 : 900, dp);
      await row.set('rate', fyo.pesa(rate));
      await row.set('quantity', pick([1, 1, 2, 3, 7, 0.5, 1.25, 12]));
      if (chance(0.8)) await row.set('tax', pick(Object.keys(templates)));
      // Item discount by percent only: setting setItemDiscountAmount through
      // the form formulas resets the row rate (upstream UI behaviour).
      if (chance(0.3)) await row.set('itemDiscountPercent', pick([2.5, 5, 12.5, 3.3, 33.333]));
    }
    if (chance(0.2)) await doc.set('discountPercent', pick([1.5, 3.3, 7.25]));
    else if (chance(0.15)) {
      await doc.set('setDiscountAmount', true);
      await doc.set('discountAmount', fyo.pesa((0.37 + rand() * 0.5).toFixed(dp)));
    }
    await doc.sync();
    await doc.submit();
    made.push({ schema, name: doc.name! });

    if (chance(0.2)) {
      const ret = await (doc as any).getReturnDoc();
      await ret.set('date', date); // getReturnDoc stamps "now"; pin it for TZ comparisons
      await ret.runFormulas();
      await ret.sync();
      await ret.submit();
      returns++;
    }
  }
  console.log(JSON.stringify({ db: dbPath, currency, invoices: made.length, returns }));
  await fyo.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
