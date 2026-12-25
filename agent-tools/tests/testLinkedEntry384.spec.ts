/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: a return gave back VAT that its invoice never charged, and can't
 * be cancelled any more. The accountant's journal entry, linked to it, puts
 * that right, and the return of all that is left counts it. Only such an entry
 * counts, and the customer never gets back more by it. Synthetic.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { returnNote } from '../returnNote';
import { Case, changed, shop, Shop, tax, typed } from './linesShop384';
import { Any, closeAll } from './vatCompany287';

const CASES: (Case & { entry: number; code: string })[] = [
  {
    name: 'a sale',
    rows: [{}],
    change: tax('VAT-10-OUT'),
    entry: 10000,
    code: '33311',
  },
  {
    name: 'a sale with a line at 8% first',
    rows: [{ tax: 'OUT8', rate: typed }, { rate: typed }],
    // The second one's item: the first has a tax of its own.
    change: (s, invoice) =>
      s.set('Item', invoice.items![1].item!, { tax: 'VAT-10-OUT' }),
    entry: 10000,
    code: '33311',
  },
  {
    name: 'a bill, 5% on the whole',
    rows: [{ rate: typed }],
    head: { discountPercent: 5 },
    change: tax('IN10'),
    bill: true,
    entry: 9500,
    code: '1331',
  },
];

type Changed = Awaited<ReturnType<typeof changed>>;
/** Between the lines' account and `code`'s; null: linked to nothing. */
async function entry(
  s: Shop,
  c: Changed,
  code: string,
  amount: number,
  { link = c.notes[0] as string | null, from = '' } = {}
) {
  const sale = c.invoice.isSales;
  const line = from || c.invoice.items!.at(-1)!.account!;
  const [debit, credit] = sale ? [line, s.acc(code)] : [s.acc(code), line];
  const { name, draft } = await s.write('create_draft_journal_entry', {
    date: '2026-12-08',
    entryType: 'Journal Entry',
    userRemark: 'VAT given back that was never charged',
    lines: [
      { account: debit, debit: String(amount) },
      { account: credit, credit: String(amount) },
    ],
    ...(link
      ? { links: [{ schemaName: c.invoice.schemaName, name: link }] }
      : {}),
  });
  const its = (name ?? draft?.name) as string;
  await s.post('JournalEntry', its);
  return its;
}

for (const its of CASES)
  test(`the accountant's entry: ${its.name}`, async (t) => {
    const s = await shop();
    const c = await changed(s, its, true);
    t.equal(await c.putBack(), null);
    const words = await s.refusal(s.note(c.invoice));
    t.match(
      words,
      /accountant can put that VAT right with a journal entry .* linked to /,
      'the refusal names it'
    );
    const name = await entry(s, c, its.code, its.entry);
    const rest = await s.note(c.invoice);
    t.equal(-rest.grandTotal!.float, c.open, 'what is still open, no more');
    const said = await returnNote(rest as Any);
    for (const l of ['en', 'vi', 'pl'] as const)
      t.ok(
        said!.words[l].includes(name) && said!.words[l].includes(c.notes[0]),
        `the approval names the entry and the return: ${l}`
      );
    await s.post(c.invoice.schemaName, rest.name!);
    c.notes.push(rest.name!, name);
    t.deepEqual(await c.left(), [], 'every account at 0');
  });

test('no other entry counts', async (t) => {
  const s = await shop();
  const [its] = CASES;
  const c = await changed(s, its, true);
  await c.putBack();
  const refused = async (what: string) =>
    t.match(
      await s.refusal(s.note(c.invoice)),
      /gave back ₫ 10\.000,00 more VAT than was charged/,
      `${what}: still refused`
    );
  await entry(s, c, '33311', 10000, { link: null });
  await refused('linked to nothing');
  await entry(s, c, '33311', 10000, { link: c.invoice.name! });
  await refused('linked to the sale itself');
  await entry(s, c, '33311', 10001);
  await refused('more VAT than was given too much');
  await entry(s, c, '33311', 10000, { from: s.acc('131') });
  await refused("on the customer's account");
  await entry(s, c, '33311', 10000, { from: s.acc('711') });
  await refused('on an account that the sale did not post on');

  const name = await entry(s, c, '33311', 10000);
  const rest = await s.note(c.invoice);
  t.equal(-rest.grandTotal!.float, c.open, 'the right one counts');
  await s.post('JournalEntry', name, 'cancel');
  t.match(
    await s.refusal(s.post('SalesInvoice', rest.name!)),
    /more VAT than was charged/,
    'cancelled before the return posts: worked out again, and refused'
  );
  const draft = (await s.doc('SalesInvoice', rest.name!)) as Invoice;
  t.notOk(draft.submitted, 'nothing posted');
});

test('close', closeAll);
