/**
 * Issue 213: a return's line counts the same whichever sign its quantity was
 * entered with. Synthetic companies.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import type { Any, ReturnsCompany, SaleLine, SaleTerms } from './returnsWithin';
import { closingTest as test, returnsCompany } from './returnsWithin';

const DATE = parseCalendarDate('2026-12-20');

/** What was sold, as a line of its return, with `quantity` as entered. */
function lineOf(sale: Invoice, quantity: number): DocValueMap {
  const l = sale.items![0] as Any;
  return {
    item: l.item,
    quantity,
    rate: l.rate,
    tax: l.tax,
    account: l.account,
    itemDiscountPercent: l.itemDiscountPercent,
    setItemDiscountAmount: l.setItemDiscountAmount,
    itemDiscountAmount: l.itemDiscountAmount,
  };
}

/** A return's own values, to make the document from. */
async function valuesOf(sale: Invoice): Promise<DocValueMap> {
  const whole = (await sale.getReturnDoc()) as Invoice;
  const data = whole.getValidDict(false, true);
  return Object.fromEntries(
    Object.entries(data).filter(
      ([k, v]) => v !== null && k !== 'name' && k !== 'items' && k !== 'taxes'
    )
  ) as DocValueMap;
}

/** The ways a line gets onto a return with its quantity already there. */
const WAYS: Record<string, (c: ReturnsCompany, s: Invoice, q: number) => Any> =
  {
    'added to the return': async (_, sale, quantity) => {
      const doc = (await sale.getReturnDoc()) as Invoice;
      doc.items = [];
      await doc.append('items', lineOf(sale, quantity));
      return doc;
    },
    'given with the document': async ({ fyo }, sale, quantity) => {
      return fyo.doc.getNewDoc(sale.schemaName, {
        ...(await valuesOf(sale)),
        items: [lineOf(sale, quantity)],
      } as DocValueMap);
    },
    'made a return afterwards': async ({ fyo }, sale, quantity) => {
      const { returnAgainst: _, ...data } = await valuesOf(sale);
      const doc = fyo.doc.getNewDoc(sale.schemaName, data);
      await doc.append('items', lineOf(sale, Math.abs(quantity)));
      await (doc.items as Any[])[0].set('quantity', 2 * Math.abs(quantity));
      await (doc.items as Any[])[0].set('quantity', Math.abs(quantity));
      await doc.set('returnAgainst', sale.name);
      return doc;
    },
  };

async function figuresOf(c: ReturnsCompany, sale: Invoice, doc: Invoice) {
  doc.date = DATE;
  withReturnReason(doc);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  const kept = (await c.fyo.doc.getDoc(doc.schemaName, doc.name, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  const rows = (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: doc.name! },
  })) as Any[];
  return {
    lines: kept.items!.map((i) => [i.quantity, i.amount!.float]),
    net: kept.netTotal!.float,
    taxes: kept.taxes!.map((t) => t.amount!.float),
    discount: kept.getTotalDiscount().float,
    total: kept.grandTotal!.float,
    owed: (
      (await c.fyo.getValue(
        sale.schemaName,
        sale.name!,
        'outstandingAmount'
      )) as Any
    ).float as number,
    ledger: rows
      .map((r) => `${r.account} ${Number(r.debit)} ${Number(r.credit)}`)
      .sort(),
  };
}

const TERMS: [string, Partial<SaleLine>, SaleTerms][] = [
  ['no discount', {}, {}],
  ['10% off the line', { percent: 10 }, {}],
  ['10 off each unit', { amount: 10 }, {}],
  ['10% off the whole', {}, { percent: 10 }],
  ['40 off the whole', {}, { amount: 40 }],
  ['both', { percent: 10 }, { percent: 5 }],
];

for (const country of ['United States', 'Vietnam'] as const)
  test(`${country}: a return's line, entered as 1 or as -1`, async (t) => {
    const c = await returnsCompany(country);
    const k = country === 'Vietnam' ? 1000 : 1;
    const totals: Record<string, number> = {};
    let seen = 0;
    for (const purchase of [false, true])
      for (const tax of country === 'Vietnam'
        ? [c.taxes[1]]
        : [null, c.taxes[1]])
        for (const afterTax of tax ? [false, true] : [false])
          for (const [name, line, terms] of TERMS) {
            const lines = [
              {
                quantity: 4,
                rate: 100 * k,
                tax,
                ...line,
                ...(line.amount ? { amount: line.amount * k } : {}),
              },
            ];
            const on = {
              ...terms,
              ...(terms.amount ? { amount: terms.amount * k } : {}),
              purchase,
              afterTax,
            };
            const what = [
              purchase ? 'purchase' : 'sale',
              name,
              tax ?? 'no tax',
              afterTax ? 'after tax' : 'before tax',
            ].join(', ');
            const of = async (way: string, quantity: number) => {
              const sale = await c.post(lines, on);
              if (sale.items![0].quantity !== 4) t.fail(`${what}: the sale`);
              const doc = (await WAYS[way](c, sale, quantity)) as Invoice;
              return await figuresOf(c, sale, doc);
            };
            const right = await of('added to the return', -1);
            // Every way for the first terms, then one each, in turn.
            const ways = Object.keys(WAYS);
            for (const way of name === 'no discount'
              ? ways
              : [ways[seen++ % ways.length]])
              t.deepEqual(await of(way, 1), right, `${what}: ${way}`);
            totals[what] = right.total / k;
          }
    if (country === 'United States')
      t.deepEqual(
        [
          totals['sale, 10% off the line, no tax, before tax'],
          totals['sale, 10% off the whole, no tax, before tax'],
          totals['sale, 10% off the whole, Test 9, after tax'],
        ],
        [-90, -90, -98.1],
        'the figures of the issue'
      );
  });

test('stored before this: a draft and a posted return keep their sign', async (t) => {
  const c = await returnsCompany('United States');
  const read = async (name: string) =>
    (await c.fyo.doc.getDoc('SalesInvoice', name, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
  // As an earlier version stored it.
  const { negateReturnLines } = Invoice.prototype;
  Invoice.prototype.negateReturnLines = () => undefined;
  let name: string;
  try {
    const sale = await c.post([{ quantity: 4, rate: 100 }]);
    const draft = await WAYS['added to the return'](c, sale, 1);
    draft.date = DATE;
    withReturnReason(draft);
    await draft.runFormulas();
    await draft.sync();
    name = draft.name;
  } finally {
    Invoice.prototype.negateReturnLines = negateReturnLines;
  }
  const says = (doc: Invoice) => [
    doc.items!.map((i) => i.quantity),
    doc.grandTotal!.float,
  ];
  const old = await read(name);
  await old.runFormulas();
  t.deepEqual(says(old), [[1], 100], 'read and worked out: as stored');
  await old.set('returnReason', 'changed');
  await old.sync();
  await old.runFormulas();
  t.deepEqual(says(old), [[1], 100], 'saved again: as stored');
  await old.append('items', { item: 'Two', quantity: 1, rate: c.fyo.pesa(5) });
  t.deepEqual(says(old)[0], [1, -1], 'a line added to it now is negative');
  await old.remove('items', 1);
  await old.submit();
  const posted = await read(name);
  await posted.runFormulas();
  t.deepEqual(says(posted), [[1], 100], 'posted: as stored');
});

test('a unit of its own: both quantities turn', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 4, rate: 100 }]);
  const doc = (await sale.getReturnDoc()) as Invoice;
  doc.items = [];
  await doc.append('items', {
    ...lineOf(sale, 2),
    transferUnit: 'Box',
    unitConversionFactor: 2,
    transferQuantity: 1,
    qty: 1,
  });
  const [row] = doc.items as Any[];
  t.deepEqual(
    [row.quantity, row.transferQuantity, row.qty],
    [-2, -1, -1],
    '1 box of 2 is −1 box and −2'
  );
});
