/**
 * Issue 243, piece 2 (the lead, 2026-12-19, from vn10's board pack): cost
 * of sales the verified charts left without the type Cost of Goods Sold
 * (Singapore's Cost of Sales, the UAE's inter-company cost of goods sold,
 * Switzerland's 4000 and 4200, Hungary's 814 and 832), and Nicaragua's loss
 * on selling fixed assets typed so.
 * - New companies get them typed right; Singapore's cost of goods sold
 *   default stays Cost of Goods Sold, Hungary's 811.
 * - A company set up before is told (list_account_type_mismatches
 *   `costOfSalesType`; get_period_close_check with an amount in the
 *   period), with the way out: change_account_type while it has no
 *   entries, else a journal entry to a typed account. Nothing is changed.
 * - Stock days' cost of sales (get_finance_kpis) leaves an untyped one out
 *   and counts a typed one.
 * All names and figures are made up (shared rule 9).
 */
import { readdirSync, readFileSync } from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  COST_OF_SALES_UNTYPED_BEFORE,
  NOT_COST_OF_SALES_TYPED_BEFORE,
} from '../costOfSalesType';
import { je, read } from './companyL241';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const BANK = 'Sample Bank 243c';
const COGS = 'Cost of Goods Sold';

async function company(country: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Cost Co',
    bankName: BANK,
    country,
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

/** The books start in January: the KPI's three months are all in them. */
const capital = (fyo: Fyo) =>
  je(fyo, '2026-01-01', [
    [BANK, '50000', 0],
    ['Share Capital', 0, '50000'],
  ]);

const typeOf = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['accountType'],
      filters: { name },
    })) as { accountType: string | null }[]
  )[0]?.accountType || null;
const listed = async (fyo: Fyo) =>
  (await read(fyo, 'list_account_type_mismatches', {})).costOfSalesType;
const costDefault = async (fyo: Fyo) =>
  (await fyo.doc.getDoc('InventorySettings')).costOfGoodsSold;
/** The KPI's cost of sales for the textbook DPO (accounts of the type). */
async function kpiCostOfSales(fyo: Fyo) {
  const r = await read(fyo, 'get_finance_kpis', {
    asOf: '2026-03-31',
    months: 3,
  });
  const find = (o: Any): Any =>
    !o || typeof o !== 'object'
      ? undefined
      : o.textbook ??
        Object.values(o)
          .map(find)
          .find((x) => x);
  return find(r)?.costOfSales;
}

function fixtureLeaves() {
  const dir = path.join(__dirname, '..', '..', 'fixtures', 'verified');
  const typed = new Map<string, Set<string>>();
  const leaves = new Map<string, string | null>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const pack = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as Any;
    const walk = (node: Any) => {
      for (const [name, child] of Object.entries(node)) {
        if (!child || typeof child !== 'object') continue;
        const kids = Object.values(child as Any).some(
          (v) => v && typeof v === 'object'
        );
        if (!kids) {
          leaves.set(name.trim(), (child as Any).accountType ?? null);
          if ((child as Any).accountType === COGS)
            typed.set(file, (typed.get(file) ?? new Set()).add(name.trim()));
        }
        walk(child);
      }
    };
    walk(pack.tree ?? pack);
    if (!typed.has(file)) typed.set(file, new Set());
  }
  return { typed, leaves };
}

test('the verified charts: every one types cost of sales; the names told about are typed right now', (t) => {
  const { typed, leaves } = fixtureLeaves();
  t.deepEqual(
    [...typed].filter(([, s]) => !s.size).map(([f]) => f),
    [],
    'every chart has a leaf of type Cost of Goods Sold'
  );
  t.deepEqual(
    COST_OF_SALES_UNTYPED_BEFORE.map((n) => leaves.get(n)),
    COST_OF_SALES_UNTYPED_BEFORE.map(() => COGS),
    'the six are typed now'
  );
  t.deepEqual(
    NOT_COST_OF_SALES_TYPED_BEFORE.map((n) => leaves.get(n)),
    [null],
    'the loss on selling fixed assets is not'
  );
  t.end();
});

test('Singapore, a new company: Cost of Sales is typed and counted; the default stays Cost of Goods Sold', async (t) => {
  const fyo = await company('Singapore');
  try {
    t.equal(await typeOf(fyo, 'Cost of Sales'), COGS);
    t.equal(await costDefault(fyo), 'Cost of Goods Sold');
    t.equal((await listed(fyo)).count, 0, 'nothing to tell');
    await capital(fyo);
    await je(fyo, '2026-02-10', [
      ['Cost of Sales', '1000', 0],
      [BANK, 0, '1000'],
    ]);
    t.equal(
      await kpiCostOfSales(fyo),
      '1000.00',
      'in stock days’ cost of sales'
    );
  } finally {
    await fyo.close();
  }
});

test('Singapore set up before: told, first with no entries, then with them; the close check reminds for the period', async (t) => {
  const fyo = await company('Singapore');
  try {
    await capital(fyo);
    await fyo.db.update('Account', {
      name: 'Cost of Sales',
      accountType: null,
    });
    let m = await listed(fyo);
    t.deepEqual(
      m.accounts.map((a: Any) => [a.account, a.kind, a.hasEntries, a.sentence]),
      [
        [
          'Cost of Sales',
          'untyped',
          false,
          'Cost of Sales is cost of sales in its chart but has no account type Cost of Goods Sold, so stock days and gross margin leave it out. It has no entries yet: change_account_type can give it Cost of Goods Sold.',
        ],
      ]
    );
    await je(fyo, '2026-02-10', [
      ['Cost of Sales', '1000', 0],
      [BANK, 0, '1000'],
    ]);
    m = await listed(fyo);
    t.deepEqual(
      m.accounts.map((a: Any) => [a.hasEntries, a.amount, a.sentence]),
      [
        [
          true,
          '1000.00',
          "Cost of Sales is cost of sales in its chart but has no account type Cost of Goods Sold, so stock days and gross margin leave it out. With entries its type can't change: post cost of sales to a Cost of Goods Sold account from now on; a journal entry moves this year's amount there, then this one can be disabled.",
        ],
      ]
    );
    t.equal(await kpiCostOfSales(fyo), '0.00', 'left out of stock days');
    const q1 = await read(fyo, 'get_period_close_check', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
    });
    t.deepEqual(
      [q1.costOfSalesType?.count, q1.costOfSalesType?.accounts[0].amount],
      [1, '1000.00'],
      'Q1: reminded, with the period’s amount'
    );
    t.notOk(
      (
        await read(fyo, 'get_period_close_check', {
          fromDate: '2026-04-01',
          toDate: '2026-04-30',
        })
      ).costOfSalesType,
      'April: no amount, no reminder'
    );
    t.equal(await typeOf(fyo, 'Cost of Sales'), null, 'nothing changed');
  } finally {
    await fyo.close();
  }
});

test('Nicaragua: a new company’s fixed-asset loss is not cost of sales; set up before, it is told', async (t) => {
  const fyo = await company('Nicaragua');
  const loss = 'Pérdida en Venta de Activo Fijo';
  try {
    t.equal(await typeOf(fyo, loss), null);
    t.equal(await costDefault(fyo), 'Costo de Bienes');
    t.equal((await listed(fyo)).count, 0);
    await fyo.db.update('Account', { name: loss, accountType: COGS });
    const m = await listed(fyo);
    t.deepEqual(
      m.accounts.map((a: Any) => [a.account, a.kind, a.sentence]),
      [
        [
          loss,
          'notCostOfSales',
          `${loss} is a loss on selling fixed assets but typed Cost of Goods Sold, so stock days and gross margin count it as cost of sales. It has no entries yet: change_account_type can clear its type.`,
        ],
      ]
    );
  } finally {
    await fyo.close();
  }
});

for (const [country, account, cogsDefault] of [
  [
    'United Arab Emirates',
    'Cost Of Goods Sold I/C Sales',
    'Cost of Goods Sold in Trading',
  ],
  ['Hungary', '814. Eladott áruk beszerzési értéke', null],
] as [string, string, string | null][])
  test(`${country}, a new company: ${account} is typed; the default as before`, async (t) => {
    const fyo = await company(country);
    try {
      t.equal(await typeOf(fyo, account), COGS);
      const d = await costDefault(fyo);
      if (cogsDefault) t.equal(d, cogsDefault);
      else
        t.equal(
          d,
          '811. Belföldi értékesítés elszámolt közvetlen önköltsége',
          'Hungary: 811, as before'
        );
      t.equal((await listed(fyo)).count, 0);
    } finally {
      await fyo.close();
    }
  });
