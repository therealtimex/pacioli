/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: the return of all that is left of an invoice that a version up to
 * 0.4.57 changed, after a first return went by the changed lines or not. With
 * the lines put back, every account the invoice posted on comes to 0. Where a
 * return before gave back VAT that was never charged, the rest is refused, and
 * the way that the refusal names is followed to its end. Synthetic.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { approvalsPostingGate } from '../postingGate';
import { Shop, shop } from './linesShop384';
import { Any, closeAll, TOKEN } from './vatCompany287';

const OUT10 = 'VAT-10-OUT';
const typed = 100000;

type Change = (s: Shop, invoice: Invoice) => Promise<unknown>;
const rule =
  (percentage: number): Change =>
  (s) =>
    s.changeRule(percentage);
const price: Change = (s, invoice) =>
  s.set('Item', invoice.items![0].item!, { rate: s.fyo.pesa(55000) });
const tax =
  (name: string): Change =>
  (s, invoice) =>
    s.set('Item', invoice.items![0].item!, { tax: name });

interface Case {
  name: string;
  rows: Any[];
  head?: Any;
  change: Change;
  bill?: true;
  /** The VAT that the wrong return gave back and nobody charged. */
  vat?: string;
}
const CASES: Case[] = [
  {
    name: 'a rule from 10% to 50%',
    rows: [{ percent: 10, tax: OUT10 }],
    change: rule(50),
  },
  {
    name: 'a rule from 50% to 10%',
    rows: [{ percent: 50, tax: OUT10 }],
    change: rule(10),
  },
  {
    name: '10% to 50%, and 5% on the whole',
    rows: [{ percent: 10, tax: OUT10 }],
    head: { discountPercent: 5 },
    change: rule(50),
  },
  {
    name: '10% to 50%, after tax',
    rows: [{ percent: 10, tax: OUT10 }],
    head: { discountAfterTax: true },
    change: rule(50),
  },
  {
    name: '10% to 50%, beside a line at another rate',
    rows: [
      { tax: OUT10, rate: typed },
      { percent: 10, tax: 'OUT8' },
    ],
    change: rule(50),
  },
  {
    name: '50% to 10%, beside a line at another rate, 5% on the whole',
    rows: [
      { tax: OUT10, rate: typed },
      { percent: 50, tax: 'OUT8' },
    ],
    head: { discountPercent: 5 },
    change: rule(10),
  },
  {
    name: 'a price that went down, 5% on the whole',
    rows: [
      { tax: OUT10, rate: typed },
      { tax: 'OUT8', rate: typed },
    ],
    head: { discountPercent: 5 },
    change: price,
  },
  {
    name: '50% to 10%, beside another line, an amount off the whole',
    rows: [
      { tax: OUT10, rate: typed },
      { percent: 50, tax: 'OUT8' },
    ],
    head: { setDiscountAmount: true, discountAmount: '29999' },
    change: rule(10),
  },
  {
    name: 'two prices that went down, odd figures',
    rows: [
      { tax: OUT10, rate: 33333 },
      { tax: OUT10, rate: 77777 },
    ],
    head: { discountPercent: 3.3 },
    change: async (s, invoice) => {
      for (const { item } of invoice.items!)
        await s.set('Item', item!, { rate: s.fyo.pesa(55000) });
    },
  },
  { name: 'a tax given later', rows: [{}], change: tax(OUT10), vat: '10.000' },
  {
    name: 'a tax given later, on a bill',
    rows: [{ rate: typed }],
    change: tax('IN10'),
    bill: true,
    vat: '10.000',
  },
  {
    name: 'a tax given later, on a bill with a line at 8%, 5% on the whole',
    rows: [{ rate: typed }, { tax: 'IN8', rate: typed }],
    head: { discountPercent: 5 },
    change: tax('IN10'),
    bill: true,
    vat: '9.500',
  },
];

/** Its goods gone, its lines changed, and 1 of 3 returned by them if `wrong`. */
async function changed(s: Shop, its: Case, wrong: boolean) {
  const rows = its.rows.map((row) =>
    row.rate ? { ...row, rate: s.fyo.pesa(row.rate) } : row
  );
  const head = { ...its.head };
  if (head.discountAmount)
    head.discountAmount = s.fyo.pesa(head.discountAmount);
  const invoice = await s.sell(rows, 3, head, its.bill);
  await its.change(s, invoice);
  await s.send(invoice);
  const { schemaName } = invoice;
  const notes: string[] = [];
  if (wrong) {
    // As the old version let it post: nobody asks for the owner.
    const note = await nobodyCan(() => s.note(invoice, 1));
    await nobodyCan(() => s.post(schemaName, note.name!));
    notes.push(note.name!);
  }
  const given = async () => {
    let sum = 0;
    for (const name of notes)
      sum -= ((await s.doc(schemaName, name)) as Invoice).grandTotal!.float;
    return sum;
  };
  const open = invoice.grandTotal!.float - (await given());
  /** What is left on each account, over the invoice and all its returns. */
  const left = async () => {
    const sums = new Map<string, number>();
    for (const referenceName of [invoice.name!, ...notes]) {
      const posted = (await s.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName },
      })) as { account: string; debit: string; credit: string }[];
      for (const { account, debit, credit } of posted)
        sums.set(
          account,
          (sums.get(account) ?? 0) + Number(debit) - Number(credit)
        );
    }
    return [...sums].filter(([, sum]) => Math.abs(sum) > 0.001);
  };
  const giveBack = async (units?: number) => {
    const note = await s.note(invoice, units);
    await s.post(schemaName, note.name!);
    notes.push(note.name!);
    return -note.grandTotal!.float;
  };
  const putBack = async () =>
    (await s.putBack([invoice.name!], {}, TOKEN, schemaName)).payload
      .invoices[0].why as string | null;
  return { invoice, notes, open, left, giveBack, putBack };
}

for (const its of CASES)
  test(`all that is left: ${its.name}`, async (t) => {
    const s = await shop();
    for (const wrong of [false, true]) {
      const c = await changed(s, its, wrong);
      const when = wrong ? 'after a wrong return' : 'all at once';
      t.match(
        await s.refusal(s.note(c.invoice)),
        /after it had posted.*puts it back on the page Changed invoices/,
        `${when}: refused while the owner can put the lines back`
      );
      t.equal(await c.putBack(), null, `${when}: put back`);
      if (!wrong || !its.vat) {
        t.equal(await c.giveBack(), c.open, `${when}: what is still open`);
        t.deepEqual(await c.left(), [], `${when}: every account at 0`);
        continue;
      }
      const words = await s.refusal(s.note(c.invoice));
      const [note] = c.notes;
      const open = new Intl.NumberFormat('de-DE').format(c.open);
      t.ok(
        words.includes(
          `${note} gave back ₫ ${its.vat},00 more VAT than was charged. ₫ ${open},00 is still to be given back.`
        ),
        `${when}: names the return, its VAT and what is open`
      );
      t.match(
        words,
        /earlier month, or its VAT return is filed.*ask your accountant first.*Otherwise cancel it, then return all/,
        'what to ask before it is cancelled, and the way on'
      );
      await s.post(c.invoice.schemaName, note, 'cancel');
      await c.giveBack();
      t.deepEqual(await c.left(), [], 'cancelled, all in one: every account 0');
      const again = await changed(s, its, true);
      await again.putBack();
      await s.post(again.invoice.schemaName, again.notes[0], 'cancel');
      await again.giveBack(1);
      await again.giveBack();
      t.deepEqual(await again.left(), [], 'cancelled, made again, the rest: 0');
    }
  });

/** While `run` runs, the owner can't put any lines back. */
async function nobodyCan<T>(run: () => Promise<T>): Promise<T> {
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  try {
    return await run();
  } finally {
    approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  }
}

for (const its of CASES)
  test(`nobody can put them back: ${its.name}`, async (t) => {
    const s = await shop();
    for (const wrong of [false, true]) {
      const c = await changed(s, its, wrong);
      const when = wrong ? 'after a wrong return' : 'all at once';
      if (wrong && its.vat) {
        t.match(
          await nobodyCan(() => s.refusal(s.note(c.invoice))),
          /more VAT than was charged/,
          `${when}: refused`
        );
        continue;
      }
      const gave = await nobodyCan(() => c.giveBack());
      t.equal(gave, c.open, `${when}: what is still open`);
      t.deepEqual(await c.left(), [], `${when}: every account at 0`);
    }
  });

test('two returns of everything wait: the second is refused', async (t) => {
  const s = await shop();
  const c = await changed(s, CASES[0], true);
  await c.putBack();
  const [one, two] = [await s.note(c.invoice), await s.note(c.invoice)];
  t.deepEqual(
    [one, two].map((doc) => -doc.grandTotal!.float),
    [c.open, c.open],
    'both drafts take what is open'
  );
  await s.post('SalesInvoice', one.name!);
  t.match(
    await s.refusal(s.post('SalesInvoice', two.name!)),
    /returns more than is still unreturned on SINV-/,
    'worked out again with the first one posted'
  );
  c.notes.push(one.name!);
  t.deepEqual(await c.left(), [], 'given back once');
});

test('close', closeAll);
