/**
 * Task st1 (c145 follow-up 2, #145): the cases both country specs run
 * (testTransferDiscounts145Us.spec.ts, testTransferDiscounts145Vn.spec.ts).
 *
 * A shipment or receipt made from an invoice shows the invoice's discounts
 * in its Grand Total. Measured at the base 41e612c4 (dtf
 * dtf-20261214073658-8b3a2d): the first save equalled a reload in every
 * case, so the figure was never stale; it was wrong on every save for an
 * after-tax line %, a per-unit amount (before or after tax) and an
 * invoice-level amount, because StockTransfer read fields the transfer
 * doesn't have. Built in one go (getStockTransfer, runFormulas, sync) and
 * field by field as the form does (set party, then backReference, which
 * fills the rows, then sync).
 *
 * The posted stock ledger and GL rows are pinned (the base's figures):
 * posting reads stock values, not the Grand Total, and nothing may move. A
 * posted transfer is never recomputed (its rows are byte-identical after a
 * load, runFormulas and a save).
 *
 * Synthetic data only (shared rule 9).
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftStockReturnForInvoiceReturn } from 'models/inventory/invoiceReturnStock';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import type { StockTransfer } from '../StockTransfer';

export const DATE = parseCalendarDate('2026-03-10');
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;

export type CaseKey =
  | 'linePctAfter'
  | 'lineAmountAfter'
  | 'lineAmountBefore'
  | 'invoiceAmount'
  | 'linePctBefore'
  | 'invoicePctBefore'
  | 'invoicePctAfter';

export type Country = {
  fyo: Fyo;
  label: string;
  party: string;
  item: string;
  location: string;
  tax: string;
  /** A bill's, where a tax is for one side (Vietnam). */
  billTax?: string;
  /** The invoice's rate per unit (2 units are invoiced). */
  rate: number;
  accounts: { debtors: string; creditors: string };
  /** Each case's Grand Total: the invoice's (2 units carried). */
  grand: Record<CaseKey, number>;
  /** 1 of the 2 units shipped, the line 10% off after tax. */
  partialGrand: number;
  /**
   * Posted rows per direction, account → debit − credit, and the stock
   * ledger's quantity × rate; the same for every case (the base's).
   */
  posted: Record<Kind, { gl: Record<string, number>; sle: string[] }>;
  /**
   * Issue 221: a case's own posted rows where they differ from `posted`
   * (a Vietnamese receipt made from an invoice with a discount before tax
   * comes in at the line's net cost).
   */
  postedByCase?: Partial<
    Record<
      Kind,
      Partial<Record<CaseKey, { gl: Record<string, number>; sle: string[] }>>
    >
  >;
};

type Case = {
  key: CaseKey;
  label: string;
  afterTax: boolean;
  line: (c: Country) => DocValueMap;
  head: (c: Country) => DocValueMap;
};

const none = () => ({});
export const CASES: Case[] = [
  {
    key: 'linePctAfter',
    label: "a line's 10% after tax",
    afterTax: true,
    line: () => ({ itemDiscountPercent: 10 }),
    head: none,
  },
  {
    key: 'lineAmountAfter',
    label: "a line's amount per unit after tax",
    afterTax: true,
    line: (c) => ({
      setItemDiscountAmount: true,
      itemDiscountAmount: c.fyo.pesa(c.rate / 10),
    }),
    head: none,
  },
  {
    key: 'lineAmountBefore',
    label: "a line's amount per unit before tax",
    afterTax: false,
    line: (c) => ({
      setItemDiscountAmount: true,
      itemDiscountAmount: c.fyo.pesa(c.rate / 10),
    }),
    head: none,
  },
  {
    key: 'invoiceAmount',
    label: 'an amount off the whole invoice (before tax)',
    afterTax: false,
    line: none,
    head: (c) => ({
      setDiscountAmount: true,
      discountAmount: c.fyo.pesa((c.rate * 3) / 20),
    }),
  },
  {
    key: 'linePctBefore',
    label: "a line's 10% before tax (right before too)",
    afterTax: false,
    line: () => ({ itemDiscountPercent: 10 }),
    head: none,
  },
  {
    key: 'invoicePctBefore',
    label: "the invoice's 10% before tax (right before too)",
    afterTax: false,
    line: none,
    head: () => ({ discountPercent: 10 }),
  },
  {
    key: 'invoicePctAfter',
    label: "the invoice's 10% after tax (right before too)",
    afterTax: true,
    line: none,
    head: () => ({ discountPercent: 10 }),
  },
];

const cents = (v: unknown) => Math.round(Number(v) * 100) / 100;

async function postedInvoice(
  c: Country,
  kind: Kind,
  kase: Case,
  quantity = 2
): Promise<Invoice> {
  const doc = c.fyo.doc.getNewDoc(kind, {
    party: c.party,
    account: kind === SI ? c.accounts.debtors : c.accounts.creditors,
    date: DATE,
    discountAfterTax: kase.afterTax,
    ...kase.head(c),
    items: [
      {
        item: c.item,
        rate: c.fyo.pesa(c.rate),
        quantity,
        tax: kind === SI ? c.tax : c.billTax ?? c.tax,
        ...kase.line(c),
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function atOnce(c: Country, invoice: Invoice): Promise<StockTransfer> {
  const doc = (await invoice.getStockTransfer()) as StockTransfer;
  doc.date = DATE;
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

async function fieldByField(
  c: Country,
  invoice: Invoice
): Promise<StockTransfer> {
  const doc = c.fyo.doc.getNewDoc(invoice.stockTransferSchemaName, {
    date: DATE,
  }) as StockTransfer;
  await doc.set('party', c.party);
  await doc.set('backReference', invoice.name);
  if (!doc.items?.length) {
    await doc.append('items', {});
    const row = doc.items![0];
    await row.set('item', c.item);
    await row.set('location', c.location);
    await row.set('quantity', 2);
    await row.set('rate', c.fyo.pesa(c.rate));
  }
  await doc.sync();
  return doc;
}

/** The transfer's Grand Total as stored. */
async function storedGrand(fyo: Fyo, doc: StockTransfer): Promise<number> {
  const [row] = (await fyo.db.getAllRaw(doc.schemaName, {
    fields: ['grandTotal'],
    filters: { name: doc.name! },
  })) as { grandTotal: unknown }[];
  return cents(fyo.pesa(row.grandTotal as string).float);
}

export async function ledger(fyo: Fyo, name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(fyo.pesa(r.credit as string));
    out[r.account] = cents((out[r.account] ?? 0) + net.float);
  }
  for (const k of Object.keys(out)) if (out[k] === 0) delete out[k];
  return out;
}

async function stockLedger(fyo: Fyo, name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'quantity', 'rate'],
    filters: { referenceName: name },
    orderBy: 'name',
  })) as Record<string, unknown>[];
  return rows.map(
    (r) =>
      `${String(r.item)} ${String(r.location)} ${Number(r.quantity)} × ${cents(
        fyo.pesa(r.rate as string).float
      )}`
  );
}

/** Every row the transfer owns, as text, less its own modified stamps. */
async function rowsOf(fyo: Fyo, doc: StockTransfer): Promise<string> {
  const head = (
    (await fyo.db.getAllRaw(doc.schemaName, {
      fields: ['*'],
      filters: { name: doc.name! },
    })) as Record<string, unknown>[]
  ).map(({ modified, modifiedBy, ...rest }) => rest);
  const lines = await fyo.db.getAllRaw(`${doc.schemaName}Item`, {
    fields: ['*'],
    filters: { parent: doc.name! },
    orderBy: 'idx',
    order: 'asc',
  });
  const gl = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['*'],
    filters: { referenceName: doc.name! },
    orderBy: 'name',
  });
  const sle = await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['*'],
    filters: { referenceName: doc.name! },
    orderBy: 'name',
  });
  return JSON.stringify({ head, lines, gl, sle });
}

export function runCases(c: Country) {
  for (const kind of [SI, PI] as const) {
    const what = kind === SI ? 'shipment' : 'receipt';
    for (const kase of CASES) {
      for (const [way, build] of [
        ['built in one go', atOnce],
        ['set field by field', fieldByField],
      ] as const) {
        test(`${c.label}, a ${what}, ${kase.label}, ${way}: Grand Total is the invoice's`, async (t) => {
          const invoice = await postedInvoice(c, kind, kase);
          const want = c.grand[kase.key];
          t.equal(
            cents(invoice.grandTotal?.float),
            want,
            `the invoice's grand total is ${want}`
          );
          const doc = await build(c, invoice);
          t.equal(
            await storedGrand(c.fyo, doc),
            want,
            `stored on the first save: ${want}`
          );
          const again = (await c.fyo.doc.getDoc(doc.schemaName, doc.name, {
            skipDocumentCache: true,
          })) as StockTransfer;
          t.equal(
            cents(Number(String(await again.getGrandTotal()))),
            want,
            'the same after a reload'
          );

          await doc.submit();
          t.equal(await storedGrand(c.fyo, doc), want, 'posting keeps it');
          const posted = c.postedByCase?.[kind]?.[kase.key] ?? c.posted[kind];
          t.deepEqual(
            await ledger(c.fyo, doc.name!),
            posted.gl,
            `posted ledger: ${JSON.stringify(posted.gl)}`
          );
          t.deepEqual(
            await stockLedger(c.fyo, doc.name!),
            posted.sle,
            'posted stock ledger'
          );

          // Issue 405: with its tax and discount, not less what they are.
          const back = withReturnReason(
            (await doc.getReturnDoc()) as StockTransfer
          )!;
          await back.sync();
          t.equal(await storedGrand(c.fyo, back), -want, 'all of it back');
        });
      }
    }
  }

  test(`${c.label}: a partial shipment (1 of 2), the line's 10% after tax`, async (t) => {
    const invoice = await postedInvoice(c, SI, CASES[0]);
    const doc = (await invoice.getStockTransfer()) as StockTransfer;
    doc.date = DATE;
    await doc.items![0].set('quantity', 1);
    await doc.runFormulas();
    await doc.sync();
    t.equal(
      await storedGrand(c.fyo, doc),
      c.partialGrand,
      `its line's half of the discount: ${c.partialGrand}`
    );
  });

  test(`${c.label}: a credit note's return shipment shows the note's grand total`, async (t) => {
    const invoice = await postedInvoice(c, SI, CASES[0]);
    const shipment = await atOnce(c, invoice);
    await shipment.submit();
    const loaded = (await c.fyo.doc.getDoc(SI, invoice.name, {
      skipDocumentCache: true,
    })) as Invoice;
    const note = withReturnReason(await loaded.getReturnDoc())!;
    note.date = DATE;
    await note.runFormulas();
    await note.sync();
    await note.submit();
    const out = await draftStockReturnForInvoiceReturn(c.fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: note.name!,
    });
    t.equal(out.drafts.length, 1, 'one return drafted');
    const ret = (await c.fyo.doc.getDoc(
      ModelNameEnum.Shipment,
      out.drafts[0].name,
      { skipDocumentCache: true }
    )) as StockTransfer;
    t.equal(ret.backReference, note.name, 'made from the note');
    t.equal(
      await storedGrand(c.fyo, ret),
      cents(note.grandTotal?.float),
      `the note's grand total: ${cents(note.grandTotal?.float)}`
    );
  });

  test(`${c.label}: after discounting is switched off, a transfer from a posted invoice shows its total as posted`, async (t) => {
    // Task w1215 (fx2 follow-up 1): the invoice's discounting as posted,
    // not today's setting. A draft invoice follows the setting, as before.
    const settings = await c.fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    for (const kind of [SI, PI] as const) {
      for (const kase of CASES) {
        const invoice = await postedInvoice(c, kind, kase);
        const want = c.grand[kase.key];
        await settings.setAndSync('enableDiscounting', false);
        try {
          const loaded = (await c.fyo.doc.getDoc(kind, invoice.name, {
            skipDocumentCache: true,
          })) as Invoice;
          const doc = await atOnce(c, loaded);
          t.equal(
            await storedGrand(c.fyo, doc),
            want,
            `${kind}, ${kase.label}: ${want}, the invoice's`
          );
          // #167 piece 2 (task tb1): a posted invoice loads as it posted (on),
          // and the transfer's read leaves that as it was.
          t.equal(
            loaded.enableDiscounting,
            true,
            `${kind}, ${kase.label}: the invoice's own reading is left as it was`
          );
        } finally {
          await settings.setAndSync('enableDiscounting', true);
        }
      }
    }
  });

  test(`${c.label}: a posted shipment or receipt is never recomputed`, async (t) => {
    for (const kind of [SI, PI] as const) {
      const invoice = await postedInvoice(c, kind, CASES[0]);
      const doc = await atOnce(c, invoice);
      await doc.submit();
      // Stored as upstream left it before this change.
      await c.fyo.db.update(doc.schemaName, {
        name: doc.name!,
        // A figure no formula gives (upstream's own was +20 here).
        grandTotal: c.fyo.pesa(c.grand.linePctAfter + 7),
      });
      const before = await rowsOf(c.fyo, doc);
      const loaded = (await c.fyo.doc.getDoc(doc.schemaName, doc.name, {
        skipDocumentCache: true,
      })) as StockTransfer;
      await loaded.runFormulas();
      try {
        await loaded.sync();
      } catch {
        // Refused or not: either way nothing may change.
      }
      t.equal(
        await rowsOf(c.fyo, doc),
        before,
        `${kind}: its row, lines, ledger and stock ledger are byte-identical after a load, runFormulas and sync (the stored Grand Total kept)`
      );
    }
  });
}

/** Stock to ship: a receipt of 1,000 units, not from an invoice. */
export async function stockUp(c: Country) {
  const pr = c.fyo.doc.getNewDoc(ModelNameEnum.PurchaseReceipt, {
    party: c.party,
    date: parseCalendarDate('2026-01-05'),
  });
  await pr.append('items', {
    item: c.item,
    location: c.location,
    quantity: 1000,
    rate: c.fyo.pesa(c.rate / 2),
  });
  await pr.sync();
  await pr.submit();
}
