/**
 * Issue 213: a return's line counts the same whichever sign its quantity was
 * entered with. Synthetic companies.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { allowAllPostingGateForTests, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { overReturnRefusal } from '../overReturn';
import { approvalsPostingGate } from '../postingGate';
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

/** Runs `work` as the code before this did: lines keep the sign they have. */
async function asBefore<T>(work: () => Promise<T>): Promise<T> {
  const model = Invoice.prototype as Any;
  const { negateReturnLines, hasPositiveReturnLine, getReturnTakes } = model;
  model.negateReturnLines = () => undefined;
  model.hasPositiveReturnLine = () => false;
  // Without the lines it takes from, the limit has nothing to compare: some
  // of these were refused by it, and an older version had none.
  model.getReturnTakes = async () => [[]];
  try {
    return await work();
  } finally {
    Object.assign(model, {
      negateReturnLines,
      hasPositiveReturnLine,
      getReturnTakes,
    });
  }
}

/** The issue's three sales and two more, of 4 x 100; what 1 gives back. */
const ROWS: [string, boolean, boolean, Partial<SaleLine>, SaleTerms, number][] =
  [
    ['10% off the line', false, false, { percent: 10 }, {}, 90],
    ['10% off the whole', false, false, {}, { percent: 10 }, 90],
    ['10% off the whole, after 9% tax', true, true, {}, { percent: 10 }, 98.1],
    ['9% tax, no discount', true, false, {}, {}, 109],
    [
      '10% off the whole, before 9% tax',
      true,
      false,
      {},
      { percent: 10 },
      98.1,
    ],
  ];

const TOKEN = 'test-approver-token-return-sign-00001';
const REFUSED =
  /This return of \S+ was saved with a positive quantity, so its discount and tax go the wrong way\. Delete this draft and make the return again\./;
/** Open for the set-up; `gated` on, it posts only what was approved. */
let gated = false;
const gate = {
  ...approvalsPostingGate,
  check: (...a: Any[]) =>
    ((gated ? approvalsPostingGate : allowAllPostingGateForTests) as Any).check(
      ...a
    ),
  confirmed: (...a: Any[]) =>
    gated ? (approvalsPostingGate as Any).confirmed(...a) : Promise.resolve(),
} as typeof approvalsPostingGate;

for (const purchase of [false, true])
  test(`the issue's sales, ${
    purchase ? 'purchases' : 'sales'
  }: a new return gives back what was paid, a draft saved before is refused`, async (t) => {
    const had = process.env.PACIOLI_APPROVER_TOKEN;
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    try {
      const c = await returnsCompany('United States', { postingGate: gate });
      const { fyo, call } = c;
      const schemaName = purchase ? 'PurchaseInvoice' : 'SalesInvoice';
      const read = async (name: string) =>
        (await fyo.doc.getDoc(schemaName, name, {
          skipDocumentCache: true,
        } as Any)) as Invoice;
      const ledger = async (name: string) =>
        (
          await fyo.db.getAllRaw('AccountingLedgerEntry', {
            filters: { referenceName: name },
          })
        ).length;
      const says = async (work: () => Promise<unknown>) => {
        try {
          const out = (await work()) as Any;
          return JSON.stringify(out?.stoppedAt ?? out ?? 'went through');
        } catch (err) {
          return (err as Error).message;
        }
      };
      const approve = {
        decision: 'approve',
        approverId: 'h',
        approverKind: 'human',
        reason: 'ok',
      } as const;
      for (const [name, taxed, afterTax, line, terms, right] of ROWS) {
        const sell = async () =>
          await c.post(
            [
              {
                quantity: 4,
                rate: 100,
                tax: taxed ? c.taxes[1] : null,
                ...line,
              },
            ],
            { ...terms, purchase, afterTax }
          );
        const minus = await sell();
        const negative = await figuresOf(
          c,
          minus,
          await WAYS['added to the return'](c, minus, -1)
        );
        const plus = await sell();
        const positive = await figuresOf(
          c,
          plus,
          await WAYS['added to the return'](c, plus, 1)
        );
        t.equal(positive.total, -right, `${name}: new, entered as 1`);
        t.deepEqual(positive, negative, `${name}: the same as -1, ledger too`);

        const saved = async () => {
          const sale = await sell();
          return await asBefore(async () => {
            const doc = await WAYS['added to the return'](c, sale, 1);
            doc.date = DATE;
            withReturnReason(doc);
            await doc.runFormulas();
            await doc.sync();
            return { schemaName, name: doc.name as string, sale: sale.name! };
          });
        };
        const ask = async ({ name }: { name: string }) =>
          (await call('request_approval', { schemaName, name })).approval
            .id as string;
        const fresh = await saved();
        t.equal(
          (await read(fresh.name)).items![0].quantity,
          1,
          `${name}: a draft saved before keeps its line`
        );
        gated = true;
        t.match(await says(() => ask(fresh)), REFUSED, `${name}: asking`);
        t.match(
          await says(() =>
            call('request_batch_approval', {
              documents: [{ schemaName, name: fresh.name }],
            })
          ),
          REFUSED,
          `${name}: asking in a batch`
        );
        t.match(
          await says(async () => (await read(fresh.name)).submit()),
          REFUSED,
          `${name}: posting, whatever the gate says`
        );
        t.match(
          await says(async () => {
            const doc = await read(fresh.name);
            doc.returnReason = 'changed';
            await doc.sync();
          }),
          REFUSED,
          `${name}: saving it again`
        );

        gated = false;
        const waiting = await saved();
        const given = await saved();
        gated = true;
        const first = await asBefore(async () => {
          const ids = [await ask(waiting), await ask(given)];
          await decideApproval(fyo, ids[1], approve, TOKEN);
          return ids[0];
        });
        t.match(
          await says(() => decideApproval(fyo, first, approve, TOKEN)),
          /can't be approved.*was saved with a positive quantity.*Delete this draft and make the return again.*Nothing was approved; reject it/,
          `${name}: deciding one asked for before`
        );
        t.match(
          await says(() =>
            call('submit_document', {
              schemaName,
              name: given.name,
            })
          ),
          REFUSED,
          `${name}: posting one approved before`
        );
        t.deepEqual(
          [
            (await read(given.name)).submitted,
            await ledger(given.name),
            Number((await read(given.sale)).outstandingAmount!.float),
          ],
          [false, 0, right * 4],
          `${name}: nothing posted, and the sale as it was`
        );
        await call('discard_draft', { schemaName, name: given.name });
        t.notOk(
          await fyo.db.exists(schemaName, given.name),
          `${name}: the approved draft can be deleted`
        );
        gated = false;
        const original = await read(given.sale);
        const again = await figuresOf(
          c,
          original,
          await WAYS['added to the return'](c, original, 1)
        );
        t.deepEqual(again, negative, `${name}: and the return made again`);
      }
    } finally {
      gated = false;
      if (had === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
      else process.env.PACIOLI_APPROVER_TOKEN = had;
    }
  });

test('a return posted before this stays as it posted, and can be cancelled', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 4, rate: 100, tax: c.taxes[1] }]);
  const name = await asBefore(async () => {
    const doc = await WAYS['added to the return'](c, sale, 1);
    doc.date = DATE;
    withReturnReason(doc);
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  });
  const read = async () =>
    (await c.fyo.doc.getDoc('SalesInvoice', name, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
  const rows = async () =>
    await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'reverted'],
      filters: { referenceName: name },
      orderBy: 'name',
    });
  const before = await rows();
  const doc = await read();
  await doc.runFormulas();
  await doc.setAndSync('attachment', null);
  t.deepEqual(
    [doc.items!.map((i) => i.quantity), doc.grandTotal!.float, await rows()],
    [[1], 91, before],
    'read, worked out and saved: as it posted'
  );
  await (await read()).cancel();
  t.ok((await read()).cancelled, 'cancelled');
});

test('a line added to a draft saved before this is negative; it is refused all the same', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 4, rate: 100 }]);
  const doc = await asBefore(async () => {
    const draft = await WAYS['added to the return'](c, sale, 1);
    draft.date = DATE;
    withReturnReason(draft);
    await draft.runFormulas();
    await draft.sync();
    return (await c.fyo.doc.getDoc('SalesInvoice', draft.name, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
  });
  await doc.append('items', { item: 'Two', quantity: 1, rate: c.fyo.pesa(5) });
  t.deepEqual(
    doc.items!.map((i) => i.quantity),
    [1, -1],
    'the old one as stored, the new one negative'
  );
  const said = await doc.submit().then(
    () => 'posted',
    (err: Error) => err.message
  );
  t.match(said, REFUSED, 'refused');
});

test('in a currency Pacioli knows no smallest unit of: refused too', async (t) => {
  const c = await returnsCompany('United States');
  // As a file brought over can have: nothing is rounded, and the return limit
  // compares nothing.
  await c.fyo.doc
    .getNewDoc('Currency', { name: 'QQQ', symbol: 'Q', fractionUnits: 100 })
    .sync();
  const settings = c.fyo.singles.SystemSettings as Any;
  settings.currency = 'QQQ';
  await (
    await c.fyo.doc.getDoc('Party', 'Buyer')
  ).setAndSync('currency', 'QQQ');
  const sale = await c.post([{ quantity: 4, rate: 100, tax: c.taxes[1] }]);
  const draft = await asBefore(async () => {
    const doc = await WAYS['added to the return'](c, sale, 1);
    doc.date = DATE;
    withReturnReason(doc);
    await doc.runFormulas();
    await doc.sync();
    return doc.name as string;
  });
  const old = (await c.fyo.doc.getDoc('SalesInvoice', draft, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  t.equal(old.minorUnitDecimals, undefined, 'no smallest unit');
  const said = await old.submit().then(
    () => 'posted',
    (err: Error) => err.message
  );
  t.match(said, REFUSED);
  t.match((await overReturnRefusal(old)) ?? 'none', REFUSED, 'asking too');
});

test('saved before with the second line above zero: refused too', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 4, rate: 100, tax: c.taxes[1] }]);
  const name = await asBefore(async () => {
    const doc = (await sale.getReturnDoc()) as Invoice;
    doc.items = [];
    await doc.append('items', lineOf(sale, -1));
    await doc.append('items', lineOf(sale, 1));
    doc.date = DATE;
    withReturnReason(doc);
    await doc.runFormulas();
    await doc.sync();
    return doc.name as string;
  });
  const old = (await c.fyo.doc.getDoc('SalesInvoice', name, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  t.deepEqual(
    old.items!.map((i) => i.quantity),
    [-1, 1],
    'the right one first'
  );
  t.match((await overReturnRefusal(old)) ?? 'none', REFUSED, 'asking');
  const said = await old.submit().then(
    () => 'posted',
    (err: Error) => err.message
  );
  t.match(said, REFUSED, 'posting');
});

test('a line pushed on with no figures worked out: refused, not posted as it is', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 4, rate: 100, tax: c.taxes[1] }]);
  const doc = (await sale.getReturnDoc()) as Invoice;
  await doc.items![0].set('quantity', -1);
  doc.date = DATE;
  withReturnReason(doc);
  await doc.runFormulas();
  await doc.sync();
  (doc.items![0] as Any).quantity = 1;
  const said = await doc.submit().then(
    () => 'posted',
    (err: Error) => err.message
  );
  t.match(said, REFUSED);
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
