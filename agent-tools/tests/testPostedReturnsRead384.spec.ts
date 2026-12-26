/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: a posted return of all that is left, after one that went by
 * changed lines, reads as it posted. One that a version up to 0.4.62 posted
 * stays in the VAT list as that version showed it; one posted since is there
 * with its own lines, also one above zero. Synthetic.
 */
import test from 'tape';
import type { Test } from 'tape';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { changed, nobodyCan, shop, typed } from './linesShop384';
import type { Case, Shop } from './linesShop384';
import { closeAll } from './vatCompany287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OUT10 = 'VAT-10-OUT';

/** Runs `run` with the last return worked out as versions up to 0.4.62 did. */
async function until0462<T>(run: () => Promise<T>): Promise<T> {
  const model = Invoice.prototype as Any;
  const { getReturnCompletion, validateReturnLimit } = model;
  model.getReturnCompletion = function (this: Invoice, before?: Invoice[]) {
    return getReturnCompletion.call(this, before, true);
  };
  model.validateReturnLimit = () => Promise.resolve();
  // Those checked less before a return posts. The module object that the code
  // calls through.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const moved = require('models/baseModels/Invoice/returnOfMoved');
  const { assertLinesAsApproved, movedLinesRefusal } = moved;
  moved.assertLinesAsApproved = () => Promise.resolve();
  moved.movedLinesRefusal = () => Promise.resolve(null);
  try {
    return await run();
  } finally {
    Object.assign(model, { getReturnCompletion, validateReturnLimit });
    Object.assign(moved, { assertLinesAsApproved, movedLinesRefusal });
  }
}

type Row = { account: string; debit: string | number; credit: string | number };
function perAccount(rows: Row[]) {
  const sums: Record<string, number> = {};
  for (const { account, debit, credit } of rows)
    sums[account] = (sums[account] ?? 0) + Number(debit) - Number(credit);
  return Object.entries(sums).sort();
}

/** What the app reads of it once started again: its rows of the VAT list, its
 * lines' bases and its posting. */
async function reads(s: Shop, name: string) {
  // What the app keeps in memory goes by this.
  s.fyo.store.instanceId = `${s.fyo.store.instanceId}+`;
  s.fyo.doc.removeFromCache('SalesInvoice', name);
  // The returns are dated today, which a run a year ahead puts in 2027 or
  // later; the rows are this one's only, so the period can be as long.
  const { rows } = (await s.read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-12-01',
    toDate: '2099-12-31',
  })) as { rows: Any[] };
  const doc = (await s.doc('SalesInvoice', name)) as Invoice;
  const { entries } = (await doc.getPosting())!;
  return {
    posting: perAccount(
      entries.map(({ account, debit, credit }) => ({
        account: account!,
        debit: debit!.float,
        credit: credit!.float,
      }))
    ),
    list: rows
      .filter((row) => row.invoice === name)
      .map((row) => [String(row.rate), Number(row.net), Number(row.vat)])
      .sort(),
    bases: (await doc.postedBases()).map((base) => base.float),
  };
}

/** `most`: what rounding in the invoice's own currency can come to. */
function vatIsOfNet(
  t: Test,
  list: (string | number)[][],
  label: string,
  most = 1
) {
  for (const [rate, net, vat] of list)
    t.ok(
      Math.abs((Number(net) * (Number(rate) || 0)) / 100 - Number(vat)) <= most,
      `${label}: at ${rate}, the VAT ${vat} is that of ${net}`
    );
}

const twoRates = (head?: Any, percent?: number): Case => ({
  name: 'a price',
  rows: [
    { quantity: 5 },
    { tax: OUT10, ...(percent ? { percent } : { rate: String(typed) }) },
  ],
  head,
  change: (s, invoice) =>
    s.set('Item', invoice.items![0].item!, { rate: s.fyo.pesa(145000) }),
});

for (const [label, terms] of [
  ['in dong', undefined],
  ['5% off the whole', { discountPercent: 5 }],
  [
    '5% off, discounts on the sales account',
    { discountPercent: 5, on: '5111' },
  ],
  ['in euros', { currency: 'EUR', exchangeRate: 27123.45 }],
] as [string, Any][])
  test(`posted by an earlier version, ${label}`, async (t) => {
    const { on, ...head } = (terms ?? {}) as Any;
    const s = await shop('tt133', on ?? '711');
    const abroad = !!head.currency;
    if (abroad)
      await s.fyo.doc
        .getNewDoc('Party', { name: 'EU', role: 'Customer', currency: 'EUR' })
        .sync();
    const c = await changed(
      s,
      twoRates(abroad ? { ...head, party: 'EU' } : head),
      true
    );
    // As it was: the lines still changed, and the return's own lines counted.
    const { name, before } = await until0462(() =>
      nobodyCan(async () => {
        const last = await s.note(c.invoice);
        await s.post('SalesInvoice', last.name!);
        return { name: last.name!, before: await reads(s, last.name!) };
      })
    );
    t.equal(before.list.length, 2, 'two rates');
    // With 5% off, that version's own reading was up to 17 dong of VAT apart.
    vatIsOfNet(t, before.list, 'as it posted', abroad ? 300 : 20);
    t.deepEqual(await reads(s, name), before, 'this version reads the same');
    await c.putBack();
    // Putting them back can change how an earlier version read it; this one
    // follows that too.
    const then = await until0462(() => reads(s, name));
    t.deepEqual(await reads(s, name), then, 'and with the lines put back');
  });

/** The last return after `units` of the first line went at another price. */
async function lastAfter(
  units: number,
  by: <T>(f: () => Promise<T>) => T,
  discounts = '711',
  percent?: number
) {
  const s = await shop('tt133', discounts);
  const c = await changed(s, twoRates(undefined, percent), false);
  const [{ item }] = c.invoice.items!;
  await nobodyCan(async () => {
    const note = await s.write('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: c.invoice.name,
      date: '2026-12-08',
      returnReason: 'Khách trả',
      lines: [{ item, quantity: units }],
    });
    await s.post('SalesInvoice', note.name);
    c.notes.push(note.name);
  });
  await c.putBack();
  const last = await by(async () => {
    const note = await s.note(c.invoice);
    await s.post('SalesInvoice', note.name!);
    return note;
  });
  c.notes.push(last.name!);
  return { s, c, last };
}

async function inLedger(s: Shop, name: string) {
  const rows = (await s.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name },
  })) as Row[];
  return perAccount(rows);
}

for (const units of [4, 1])
  test(`posted by this version, after ${units} at another price`, async (t) => {
    const { s, c, last } = await lastAfter(units, (f) => f() as Any);
    t.deepEqual(await c.left(), [], 'every account at 0');
    const { list, bases, posting } = await reads(s, last.name!);
    t.deepEqual(
      bases,
      last.items!.map((row) => row.amount!.float),
      'each line as it posted'
    );
    t.equal(bases[0] > 0, units === 4, 'the first line is above zero, or not');
    t.deepEqual(
      list.map(([, net]) => net).sort(),
      [...bases].sort(),
      'and so in the VAT list'
    );
    vatIsOfNet(t, list, 'in the list');
    t.deepEqual(posting, await inLedger(s, last.name!), 'its ledger, again');
  });

// With the discounts on the sales account, beside a line with a discount of its
// own, it went to the round-off one.
for (const [discounts, beside, percent] of [
  ['711', '711', 0],
  ['5111', '811', 10],
] as const)
  test(`an earlier version posted a line above zero on ${beside} too`, async (t) => {
    const { s, last } = await lastAfter(
      4,
      until0462 as Any,
      discounts,
      percent
    );
    const { list, bases, posting } = await reads(s, last.name!);
    const ledger = await inLedger(s, last.name!);
    t.ok(
      ledger.some(([account]) => account.startsWith(beside)),
      `a row on ${beside}`
    );
    t.deepEqual(posting, ledger, 'read as its ledger');
    t.deepEqual(bases, [80000, percent ? -270000 : -300000], 'its lines');
    vatIsOfNet(t, list, 'in the list');
  });

test('close', closeAll);
