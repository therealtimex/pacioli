/**
 * Issue 384: how the return of all that is left shares what is still open
 * among the lines, and when it doesn't try. The figures after it are in
 * testRestOfMoved384. Synthetic.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { carryOver, chargedNets } from 'models/baseModels/Invoice/chargedNets';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  assertLinesAsApproved,
  assertPaidLinesBack,
} from 'models/baseModels/Invoice/returnOfMoved';
import { changed, nobodyCan, price, shop, Shop, tax } from './linesShop384';
import { closeAll } from './vatCompany287';

test('what is left goes to the right line, or is said to be left', (t) => {
  const fyo = getTestFyo();
  const original = {
    fyo,
    items: [
      { account: '5111', tax: 'VAT-10-OUT' },
      { account: '5113', tax: 'VAT-10-OUT' },
      { account: '5111', tax: 'VAT-10-OUT' },
      { account: '5111', tax: 'VAT-8-OUT' },
      { account: '5111' },
    ],
  } as unknown as Invoice;
  const share = (net: number, mine: [number, number][], line = 0) => {
    const lines = mine.map(([at, its]) => ({ line: at, net: fyo.pesa(its) }));
    const stranded = carryOver(original, [{ line, net: fyo.pesa(net) }], lines);
    return [stranded.float, ...lines.map((its) => its.net.float)];
  };
  const both: [number, number][] = [
    [1, 100],
    [2, 100],
  ];
  t.deepEqual(share(30, both), [0, 100, 130], 'the same account first');
  t.deepEqual(share(-130, both), [0, 70, 0], 'none below zero: the next one');
  t.deepEqual(share(-230, both), [30, 0, 0], 'what none can take is left');
  t.deepEqual(share(30, [[3, 100]]), [30, 100], 'never at another tax');
  t.deepEqual(share(30, [[4, 100]]), [30, 100], 'nor without one');
  t.deepEqual(share(30, [[0, 100]], 4), [30, 100], 'nor the other way');
  t.end();
});

const RETURN = { name: 'a change', rows: [{}] };

test('what each line charged is told only where the VAT agrees', async (t) => {
  const s = await shop();
  const nets = async (its: Parameters<typeof changed>[1], own = '') => {
    const c = await changed(s, its, false);
    const doc = (await s.doc('SalesInvoice', c.invoice.name!)) as Invoice;
    if (own) doc.discountAccount = own;
    return (await chargedNets(doc))?.map((net) => net.float) ?? null;
  };
  t.deepEqual(await nets({ ...RETURN, change: price }), [300000], 'a price');
  t.equal(
    await nets({ ...RETURN, change: tax('VAT-10-OUT') }),
    null,
    'a tax: the line now says one that nobody charged'
  );
  t.equal(
    await nets({ ...RETURN, change: price }, s.acc('5111')),
    null,
    'discounts posted on an account of their own: not on the lines'
  );
});

test('an entry that two rates could take counts for neither', async (t) => {
  const s = await shop();
  const c = await changed(
    s,
    {
      name: 'two taxes',
      rows: [{}, {}],
      change: async (its, invoice) => {
        await tax('VAT-10-OUT')(its, invoice);
        await its.set('Item', invoice.items![1].item!, { tax: 'OUT8' });
      },
    },
    true
  );
  t.equal(await c.putBack(), null);
  const entry = async (amount: string) => {
    const { name } = await s.write('create_draft_journal_entry', {
      date: '2026-12-08',
      entryType: 'Journal Entry',
      userRemark: 'VAT given back that was never charged',
      lines: [
        { account: s.acc('5111'), debit: amount },
        { account: s.acc('33311'), credit: amount },
      ],
      links: [{ schemaName: 'SalesInvoice', name: c.notes[0] }],
    });
    await s.post('JournalEntry', name);
    return name as string;
  };
  const refused = () => s.refusal(s.note(c.invoice));
  t.match(await refused(), /18[.,]000.* more VAT than was charged/);
  const either = await entry('8000');
  const words = await refused();
  t.match(words, new RegExp(`${either} isn't counted: its VAT`), 'and why');
  t.match(words, /18[.,]000.* more VAT/, 'nothing of it is taken off');
});

test('the till takes back everything while the owner could act', async (t) => {
  const s: Shop = await shop();
  const c = await changed(s, { ...RETURN, change: price }, false);
  const from = (await s.doc('SalesInvoice', c.invoice.name!)) as Invoice;
  const doc = (await from.getReturnDoc()) as Invoice;
  const refusal = () => s.refusal(assertLinesAsApproved(doc));
  t.match(await refusal(), /page Changed invoices/, 'the app waits');
  doc.tillSession = 'POS-1';
  t.equal(await refusal(), 'not refused', 'the customer is not kept waiting');
  t.equal(await s.refusal(assertPaidLinesBack(doc)), 'not refused');
  const part = (await from.getReturnDoc()) as Invoice;
  part.tillSession = 'POS-1';
  await part.items![0].set('quantity', -1);
  t.match(
    await nobodyCan(() => s.refusal(assertLinesAsApproved(part))),
    /Don't hand over any money yet/,
    'a part waits'
  );
});

test('close', closeAll);
