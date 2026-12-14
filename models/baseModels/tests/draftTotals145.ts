/**
 * #145 (task c145): the cases both country specs run
 * (testDraftTotals145Us.spec.ts, testDraftTotals145Sg.spec.ts).
 *
 * A draft's stored totals (net, tax rows, grand, outstanding) after its
 * first save must be what it posts with: a percentage discount after tax
 * (a line's or the invoice's) and an invoice-level percentage before tax
 * read line totals that a new row had at 0, or a tax set later left stale.
 * Built in one go (runFormulas, then sync) and field by field as a form
 * does (set, then sync with no runFormulas).
 *
 * The posted ledger lines are pinned: they were right before the change
 * (the figures below are the base 0a66d9e3's), and nothing may move. A
 * posted invoice is never recomputed (its rows are byte-identical after a
 * load and refused saves), and the approval projection of a draft is the
 * same whatever totals the draft was stored with.
 *
 * Synthetic data only (shared rule 9).
 */
import { approvalHash, loadProjected } from 'agent-tools/approvals';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';

const SI = ModelNameEnum.SalesInvoice;
export const DATE = parseCalendarDate('2026-03-10');

export type Country = {
  fyo: Fyo;
  label: string;
  party: string;
  item: string;
  tax: string;
  /** Posted ledger lines per case, account → debit − credit. */
  ledgers: Record<CaseKey, Record<string, number>>;
  /** First-save stored totals per case (net / tax / grand). */
  totals: Record<CaseKey, [number, number, number]>;
};

export type CaseKey =
  | 'linePctAfter'
  | 'lineAmountAfter'
  | 'linePctBefore'
  | 'invoicePctBefore'
  | 'invoicePctAfter';

type Case = {
  key: CaseKey;
  label: string;
  afterTax: boolean;
  line: DocValueMap;
  head: DocValueMap;
};

export const CASES: Case[] = [
  {
    key: 'linePctAfter',
    label: "a line's 10% after tax",
    afterTax: true,
    line: { itemDiscountPercent: 10 },
    head: {},
  },
  {
    key: 'lineAmountAfter',
    label: "a line's 10.00 per unit after tax",
    afterTax: true,
    line: { setItemDiscountAmount: true, itemDiscountAmount: 10 },
    head: {},
  },
  {
    key: 'linePctBefore',
    label: "a line's 10% before tax",
    afterTax: false,
    line: { itemDiscountPercent: 10 },
    head: {},
  },
  {
    key: 'invoicePctBefore',
    label: "the invoice's 10% before tax",
    afterTax: false,
    line: {},
    head: { discountPercent: 10 },
  },
  {
    key: 'invoicePctAfter',
    label: "the invoice's 10% after tax",
    afterTax: true,
    line: {},
    head: { discountPercent: 10 },
  },
];

const cents = (v: unknown) => Math.round(Number(v) * 100) / 100;

/** The invoice's stored figures, read from the database. */
export async function stored(fyo: Fyo, name: string) {
  const [row] = (await fyo.db.getAllRaw(SI, {
    fields: ['netTotal', 'grandTotal', 'outstandingAmount', 'baseGrandTotal'],
    filters: { name },
  })) as Record<string, unknown>[];
  const taxes = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['account', 'amount'],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  return {
    netTotal: cents(row.netTotal),
    grandTotal: cents(row.grandTotal),
    baseGrandTotal: cents(row.baseGrandTotal),
    outstandingAmount: cents(row.outstandingAmount),
    taxes: taxes.map((t) => `${String(t.account)} ${cents(t.amount)}`),
  };
}

export async function ledger(fyo: Fyo, name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(fyo.pesa(r.credit as string));
    out[r.account] = (out[r.account] ?? 0) + net.float;
  }
  for (const k of Object.keys(out)) {
    out[k] = cents(out[k]);
    if (out[k] === 0) delete out[k];
  }
  return out;
}

function lineOf(c: Country, kase: Case): DocValueMap {
  const line: DocValueMap = {
    item: c.item,
    rate: c.fyo.pesa(100),
    quantity: 2,
    tax: c.tax,
    ...kase.line,
  };
  if (typeof line.itemDiscountAmount === 'number') {
    line.itemDiscountAmount = c.fyo.pesa(line.itemDiscountAmount);
  }
  return line;
}

/** Built in one go, as model code and agent tools do. */
export async function atOnce(c: Country, kase: Case): Promise<Invoice> {
  const doc = c.fyo.doc.getNewDoc(SI, {
    party: c.party,
    account: 'Debtors',
    date: DATE,
    discountAfterTax: kase.afterTax,
    ...kase.head,
    items: [lineOf(c, kase)],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

/** Set field by field, as the invoice form does; no runFormulas. */
export async function fieldByField(c: Country, kase: Case): Promise<Invoice> {
  const doc = c.fyo.doc.getNewDoc(SI, { date: DATE }) as Invoice;
  await doc.set('party', c.party);
  await doc.set('account', 'Debtors');
  await doc.set('discountAfterTax', kase.afterTax);
  await doc.append('items', {});
  const row = doc.items![0];
  const line = lineOf(c, kase);
  for (const field of [
    'item',
    'rate',
    'quantity',
    'tax',
    'setItemDiscountAmount',
    'itemDiscountAmount',
    'itemDiscountPercent',
  ]) {
    if (line[field] !== undefined) await row.set(field, line[field]);
  }
  for (const [field, value] of Object.entries(kase.head)) {
    await doc.set(field, value);
  }
  await doc.sync();
  return doc;
}

/**
 * Every row the invoice owns in the database, as text. Its own modified
 * time and user are left out: saving a posted invoice is allowed (upstream)
 * and writes only those two.
 */
async function rowsOf(fyo: Fyo, name: string): Promise<string> {
  const head = (
    (await fyo.db.getAllRaw(SI, {
      fields: ['*'],
      filters: { name },
    })) as Record<string, unknown>[]
  ).map(({ modified, modifiedBy, ...rest }) => rest);
  const children = [];
  for (const schema of [
    ModelNameEnum.SalesInvoiceItem,
    ModelNameEnum.TaxSummary,
  ]) {
    children.push(
      await fyo.db.getAllRaw(schema, {
        fields: ['*'],
        filters: { parent: name },
        orderBy: 'idx',
        order: 'asc',
      })
    );
  }
  const ledgerRows = await fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    { fields: ['*'], filters: { referenceName: name }, orderBy: 'name' }
  );
  return JSON.stringify({ head, children, ledgerRows });
}

export function runCases(c: Country) {
  for (const kase of CASES) {
    for (const [way, build] of [
      ['built in one go', atOnce],
      ['set field by field', fieldByField],
    ] as const) {
      test(`${c.label}, ${kase.label}, ${way}: the first save stores what posts`, async (t) => {
        const doc = await build(c, kase);
        const first = await stored(c.fyo, doc.name!);
        const [net, tax, grand] = c.totals[kase.key];
        t.deepEqual(
          [
            first.netTotal,
            cents(
              first.taxes.reduce((s, x) => s + Number(x.split(' ').pop()), 0)
            ),
            first.grandTotal,
          ],
          [net, tax, grand],
          `stored on the first save: net ${net}, tax ${tax}, grand ${grand}`
        );
        t.equal(
          first.outstandingAmount,
          grand,
          'outstanding is the grand total'
        );

        await doc.submit();
        const posted = await stored(c.fyo, doc.name!);
        t.deepEqual(posted, first, 'posting moves no stored figure');
        t.deepEqual(
          await ledger(c.fyo, doc.name!),
          c.ledgers[kase.key],
          `posted ledger as on the base: ${JSON.stringify(c.ledgers[kase.key])}`
        );
      });
    }
  }

  test(`${c.label}: the line's own taxed figure follows its tax and the after-tax switch`, async (t) => {
    // 2 × 100.00 with 10% off the line: before tax its taxed total is after
    // the discount (180 + tax), after tax it is before it (200 + tax).
    const doc = c.fyo.doc.getNewDoc(SI, { date: DATE }) as Invoice;
    await doc.set('party', c.party);
    await doc.append('items', {});
    const row = doc.items![0];
    await row.set('item', c.item);
    await row.set('rate', c.fyo.pesa(100));
    await row.set('quantity', 2);
    await row.set('itemDiscountPercent', 10);
    t.equal(cents(row.itemTaxedTotal?.float), 180, 'no tax yet: 180.00');
    await row.set('tax', c.tax);
    const rate = await row.getTotalTaxRate();
    t.equal(
      cents(row.itemTaxedTotal?.float),
      cents(180 * (1 + rate / 100)),
      'the tax set: taxed after the discount'
    );
    await doc.set('discountAfterTax', true);
    t.equal(
      cents(row.itemTaxedTotal?.float),
      cents(200 * (1 + rate / 100)),
      'after tax: taxed before the discount'
    );
    t.equal(
      cents(row.itemDiscountedTotal?.float),
      cents(200 * (1 + rate / 100) * 0.9),
      'and the discounted figure is 10% off that'
    );
  });

  test(`${c.label}: a posted invoice is never recomputed`, async (t) => {
    const kase = CASES[0];
    const doc = await atOnce(c, kase);
    await doc.submit();
    // Its stored figures written stale, as a draft saved before the change
    // would have had them: posted documents keep what they hold.
    await c.fyo.db.update(SI, {
      name: doc.name!,
      grandTotal: c.fyo.pesa(c.totals[kase.key][2] + 22),
    });
    const before = await rowsOf(c.fyo, doc.name!);
    const loaded = (await c.fyo.doc.getDoc(SI, doc.name, {
      skipDocumentCache: true,
    })) as Invoice;
    await loaded.runFormulas();
    for (const attempt of ['sync', 'submit'] as const) {
      try {
        await loaded[attempt]();
      } catch {
        // Refused or not: either way nothing may change.
      }
    }
    await loaded.loadTaxBase();
    t.equal(
      await rowsOf(c.fyo, doc.name!),
      before,
      'its totals, lines, tax rows and ledger rows are byte-identical after a load, runFormulas, sync and submit (the stale grand total kept)'
    );
  });

  test(`${c.label}: the approval projection is the same whatever the draft was stored with`, async (t) => {
    for (const kase of CASES) {
      const doc = await atOnce(c, kase);
      const name = doc.name!;
      const right = approvalHash(
        await loadProjected(c.fyo, SI, name),
        'submit'
      );
      const projected = (await loadProjected(c.fyo, SI, name)) as Invoice;
      // A draft saved before the change held the stale totals.
      await c.fyo.db.update(SI, {
        name,
        grandTotal: c.fyo.pesa(999),
        outstandingAmount: c.fyo.pesa(999),
      });
      const stale = approvalHash(
        await loadProjected(c.fyo, SI, name),
        'submit'
      );
      t.equal(stale, right, `${kase.label}: the same content hash`);
      t.equal(
        cents(projected.grandTotal?.float),
        c.totals[kase.key][2],
        `${kase.label}: the projection shows the grand total that posts`
      );
    }
  });
}
