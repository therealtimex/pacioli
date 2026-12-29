/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 450: goods that came while the company was on the direct method, on a
 * bill dated after its change to the deduction method. The return names it
 * and counts it as before. Made-up company and figures (shared rule 9).
 */
import test from 'tape';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const M = 1e6;
const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
/** Direct until 30 September 2026, deducting from 1 October. */
async function changed(more: Any = {}) {
  const c = await make('tt133', {
    vatMethod: { method: 'direct', effectiveFrom: '2026-07-01' },
    ...more,
  });
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-10-01' },
  });
  return c;
}
const line = (c: Company, quantity: number) => ({
  ...{ item: 'Hàng', quantity, rate: String(M), location: c.location },
});
async function came(c: Company, date: string, quantity = 10) {
  const { name } = await c.write('create_draft_purchase_receipt', {
    ...{ party: 'NCC', date, items: [line(c, quantity)] },
  });
  await c.post(PR, name);
  return name as string;
}
/** The bill of a goods receipt, or one on its own. */
async function bill(c: Company, date: string, receipt?: string, quantity = 10) {
  const made = receipt
    ? await c.write('draft_invoice_from_receipt', { receipt, date })
    : await c.write('create_draft_purchase_invoice', {
        ...{ party: 'NCC', date },
        items: [{ item: 'Hàng', quantity, rate: String(M), tax: 'VAT-10-IN' }],
      });
  const name = made.draft?.name ?? made.name;
  const doc = (await c.doc(PI, name)) as Any;
  if (!doc.taxes?.length) {
    await doc.items[0].set('tax', 'VAT-10-IN');
    await doc.sync();
  }
  await c.post(PI, name);
  return name as string;
}
const back = (c: Company, period: string) =>
  c.read('get_vat_return', { period });
const said = async (c: Company, period: string) => {
  const x = (await back(c, period)).boughtBefore;
  if (!x) return null;
  const rows = (l: Any) =>
    l.sales.map((s: Any) => [s.name, s.delivered, +s.net / M, +s.vat / M]);
  return {
    ...(x.here ? { here: rows(x.here) } : {}),
    ...(x.still ? { still: rows(x.still) } : {}),
    ...(x.maybe
      ? { maybe: x.maybe.bills.map((b: Any) => [b.name, +b.vat / M]) }
      : {}),
  };
};

test('450: came on 28 September, billed on 5 October', async (t) => {
  const c = await changed();
  const name = await bill(c, '2026-10-05', await came(c, '2026-09-28'));
  const row = [name, '2026-09-28', 10, 1];
  t.deepEqual(await said(c, '2026-10'), { here: [row] });
  const october = await back(c, '2026-10');
  const at = (id: string) =>
    Number(october.indicators.find((i: Any) => i.id === id).value) / M;
  t.deepEqual([at('24'), at('25')], [1, 1], 'counted as before');
  t.match(october.boughtBefore.message, /account 1331, or a later return/);
  t.match(october.boughtBefore.message, /don't put it in \[37\]/);
  t.deepEqual(await said(c, '2026-11'), { still: [row] }, '[22] can have it');
  t.deepEqual(await said(c, '2026-Q4'), { here: [row] }, 'by the quarter');
  const off = await c.write('create_draft_journal_entry', {
    date: '2026-10-31',
    lines: [
      { account: '6422', debit: String(M) },
      { account: '1331', credit: String(M) },
    ],
  });
  await c.post('JournalEntry', off.name);
  t.equal(await said(c, '2026-11'), null, 'taken off 1331: nothing more');
  await closeAll();
  t.end();
});

test('450: silent where the goods came after the change', async (t) => {
  const c = await changed();
  await bill(c, '2026-10-20', await came(c, '2026-10-05'));
  const first = await bill(c, '2026-10-06');
  t.deepEqual(
    await said(c, '2026-10'),
    { maybe: [[first, 1]] },
    'billed first, and nothing came yet: asked'
  );
  const receipt = await c.write('draft_receipt_from_invoice', {
    ...{ invoice: first, date: '2026-10-12' },
  });
  await c.post(PR, receipt.draft?.name ?? receipt.name);
  t.equal(await said(c, '2026-10'), null, 'both after the change');
  t.equal(await said(c, '2026-11'), null);
  // The other way round: billed before the change, so its VAT is in the cost.
  await bill(c, '2026-09-20');
  t.equal(await said(c, '2026-10'), null);
  await closeAll();
  t.end();
});

test('450: what a debit note took back isn’t named', async (t) => {
  const c = await changed();
  const name = await bill(c, '2026-10-05', await came(c, '2026-09-28'));
  const note = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    ...{ invoice: name, date: '2026-10-08', returnReason: 'trả lại' },
    lines: [{ item: 'Hàng', quantity: 4 }],
  });
  await c.post(PI, note.name);
  t.deepEqual(await said(c, '2026-10'), {
    here: [[name, '2026-09-28', 6, 0.6]],
  });
  await closeAll();
  t.end();
});

test('450: bills without a day are asked about for 92 days', async (t) => {
  const c = await changed();
  const near = await bill(c, '2026-12-31', undefined, 2);
  await bill(c, '2027-01-02', undefined, 2);
  t.deepEqual(await said(c, '2026-12'), { maybe: [[near, 0.2]] });
  t.equal(await said(c, '2027-01'), null);
  await closeAll();
  // A company that always deducted.
  const d = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  await bill(d, '2026-10-05', await came(d, '2026-09-28'));
  t.equal(await said(d, '2026-10'), null, 'no change of method');
  await closeAll();
  t.end();
});

test('450: a later return names only what [22] can have', async (t) => {
  // October: 2,000,000 on sales, 1,000,000 on such a bill, 300,000 on others.
  for (const [what, setOff, paid, november] of [
    ['set off and paid', 1.3, 0.7, null],
    ['paid, and not set off', 0, 0.7, null],
    ['filed without it', 0, 1.7, 1],
    ['a part of it is left', 0, 1.1, 0.4],
  ] as [string, number, number, number | null][]) {
    const c = await changed();
    await bill(c, '2026-10-05', await came(c, '2026-09-28'));
    await bill(c, '2026-10-20', await came(c, '2026-10-15', 3), 3);
    const sale = await c.write('create_draft_sales_invoice', {
      ...{ party: 'KH', date: '2026-10-20' },
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: String(20 * M),
          tax: 'VAT-10-OUT',
        },
      ],
    });
    await c.post('SalesInvoice', sale.name);
    const entry = async (date: string, credit: string, millions: number) => {
      const e = await c.write('create_draft_journal_entry', {
        date,
        lines: [
          { account: '33311', debit: String(millions * M) },
          { account: credit, credit: String(millions * M) },
        ],
      });
      await c.post('JournalEntry', e.name);
    };
    if (setOff) await entry('2026-10-31', '1331', setOff);
    await entry('2026-11-20', '1111', paid);
    const x = (await back(c, '2026-12')).boughtBefore?.still;
    t.equal(x ? +x.vat / M : null, november, what);
    await closeAll();
  }
  t.end();
});

test('450: a set-off of the same amount takes nothing off', async (t) => {
  // Also against an account below 33311 (issue 427).
  for (const number of ['33311', '33311-01']) {
    const c = await changed();
    if (number !== '33311')
      await c.fyo.doc
        .getNewDoc('Account', {
          name: 'VAT chi nhánh',
          accountNumber: number,
          parentAccount: await c.fyo.getValue(
            'Account',
            c.acc('33311'),
            'parentAccount'
          ),
          rootType: 'Liability',
          accountType: 'Tax',
        } as Any)
        .sync();
    await bill(c, '2026-10-05', await came(c, '2026-09-28'));
    await bill(c, '2026-10-20', await came(c, '2026-10-15', 3), 3);
    const sale = await c.write('create_draft_sales_invoice', {
      ...{ party: 'KH', date: '2026-10-20' },
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: String(10 * M),
          tax: 'VAT-10-OUT',
        },
      ],
    });
    await c.post('SalesInvoice', sale.name);
    const e = await c.write('create_draft_journal_entry', {
      date: '2026-10-31',
      lines: [
        { account: number, debit: String(M) },
        { account: '1331', credit: String(M) },
      ],
    });
    await c.post('JournalEntry', e.name);
    t.equal(
      +(await back(c, '2026-11')).boughtBefore.still.vat / M,
      0.3,
      `${number}: the 300,000 that [22] has`
    );
    await closeAll();
  }
  t.end();
});

test('450: taken off 1331, with other VAT left in [22]', async (t) => {
  // By its amount, or by a link where the entry has another amount too.
  for (const [off, isLinked, still] of [
    [1, false, null],
    [1.2, true, null],
    [1.2, false, 0.3],
  ] as [number, boolean, number | null][]) {
    const c = await changed();
    const name = await bill(c, '2026-10-05', await came(c, '2026-09-28'));
    await bill(c, '2026-10-20', await came(c, '2026-10-15', 5), 5);
    const e = await c.write('create_draft_journal_entry', {
      date: '2026-10-31',
      lines: [
        { account: '6422', debit: String(off * M) },
        { account: '1331', credit: String(off * M) },
      ],
      ...(isLinked ? { links: [{ schemaName: PI, name }] } : {}),
    });
    await c.post('JournalEntry', e.name);
    const x = (await back(c, '2026-11')).boughtBefore?.still;
    t.equal(
      x ? +x.vat / M : null,
      still,
      `${off} million, ${isLinked ? 'linked' : 'no link'}`
    );
    await closeAll();
  }
  t.end();
});

test('450: more than fifty bills are all in the list', async (t) => {
  const c = await changed();
  for (let i = 0; i < 53; i++) await bill(c, '2026-10-06', undefined, 1);
  const { maybe } = (await back(c, '2026-10')).boughtBefore;
  t.deepEqual([maybe.count, maybe.bills.length, +maybe.vat / M], [53, 53, 5.3]);
  await closeAll();
  t.end();
});

test('450: a quarter with the change in it', async (t) => {
  // October's VAT went to 1331, as the direct method was saved only later.
  const c = await make('tt133', { timeZone: 'Asia/Ho_Chi_Minh' });
  await bill(c, '2026-10-05', await came(c, '2026-09-28'));
  await c.set({ vatMethod: { method: 'direct', effectiveFrom: '2026-07-01' } });
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-11-01' },
  });
  const name = await bill(c, '2026-11-05', await came(c, '2026-10-28', 5), 5);
  t.deepEqual(
    await said(c, '2026-Q4'),
    { here: [[name, '2026-10-28', 5, 0.5]] },
    'only the bill after the change'
  );
  await closeAll();
  t.end();
});

test('450: entries count alike in any order', async (t) => {
  // Bills of these amounts of VAT, then entries: amount, and linked to which.
  type Entry = [millions: number, links: number[]];
  const cases: [string, number[], Entry[]][] = [
    [
      'two bills, then a part',
      [0.5, 2],
      [
        [2.3, [0, 1]],
        [0.2, [0]],
      ],
    ],
    [
      'a part, then two bills',
      [0.5, 2],
      [
        [0.2, [0]],
        [2.3, [0, 1]],
      ],
    ],
    [
      'the sum of the rest first',
      [2, 2, 0.5, 2],
      [
        [6, []],
        [0.5, []],
      ],
    ],
    [
      'the sum of the rest last',
      [2, 2, 0.5, 2],
      [
        [0.5, []],
        [6, []],
      ],
    ],
  ];
  for (const [what, bills, entries] of cases) {
    const c = await changed();
    const names: string[] = [];
    for (const vat of bills) {
      const units = vat * 10;
      const receipt = await came(c, '2026-09-28', units);
      names.push(await bill(c, '2026-10-05', receipt, units));
    }
    await bill(c, '2026-10-21', await came(c, '2026-10-16', 90), 90);
    for (const [i, [millions, links]] of entries.entries()) {
      const amount = String(Math.round(millions * M));
      const e = await c.write('create_draft_journal_entry', {
        date: `2026-10-2${5 + i}`,
        lines: [
          { account: '6422', debit: amount },
          { account: '1331', credit: amount },
        ],
        ...(links.length
          ? { links: links.map((n) => ({ schemaName: PI, name: names[n] })) }
          : {}),
      });
      await c.post('JournalEntry', e.name);
    }
    t.equal((await back(c, '2026-11')).boughtBefore?.still, undefined, what);
    await closeAll();
  }
  t.end();
});

test('450: an entry comes off the bill that it is for, and no other', async (t) => {
  // What it takes off 1331, what it is linked to: a bill by its place, or
  // another document. Then what is named, and what is off for one of them.
  type Entry = [millions: number, link: 0 | 1 | 'other' | null, from?: string];
  const cases: [string, number, Entry[], number[], number, number?][] = [
    ['nothing booked', 2, [], [1, 1], 2],
    ['one of two, no link', 2, [[1, null]], [1, 1], 1, 1],
    [
      'both, one by one',
      2,
      [
        [1, null],
        [1, null],
      ],
      [],
      0,
    ],
    ['both in one entry', 2, [[2, null]], [], 0],
    ['linked to the first', 2, [[1, 0]], [1], 1],
    ['a part, linked', 1, [[0.1, 0]], [0.9], 0.9],
    ['more than its VAT, linked', 2, [[1.2, 0]], [1], 1],
    ['linked to another bill', 1, [[1, 'other']], [1], 1],
    ['a refund at the bank', 1, [[1, null, '1121']], [1], 1],
  ];
  for (const [what, count, entries, vat, total, off] of cases) {
    const c = await changed();
    const names: string[] = [];
    for (let i = 0; i < count; i++)
      names.push(await bill(c, '2026-10-05', await came(c, '2026-09-28')));
    // Other VAT, so that [22] has enough.
    const other = await bill(c, '2026-10-20', await came(c, '2026-10-15'));
    await bill(c, '2026-10-21', await came(c, '2026-10-16', 20), 20);
    for (const [millions, link, from] of entries) {
      const e = await c.write('create_draft_journal_entry', {
        date: '2026-10-31',
        lines: [
          { account: from ?? '6422', debit: String(millions * M) },
          { account: '1331', credit: String(millions * M) },
        ],
        ...(link === null
          ? {}
          : {
              links: [
                {
                  schemaName: PI,
                  name: link === 'other' ? other : names[link],
                },
              ],
            }),
      });
      await c.post('JournalEntry', e.name);
    }
    const x = (await back(c, '2026-11')).boughtBefore;
    const still = x?.still;
    t.deepEqual(
      [
        still?.sales.map((s: Any) => +s.vat / M) ?? [],
        +(still?.vat ?? 0) / M,
        still?.offForSome && +still.offForSome / M,
      ],
      [vat, total, off],
      what
    );
    if (off) t.match(x.message, /1000000\.00 VND was taken off 1331 for some/);
    await closeAll();
  }
  t.end();
});
