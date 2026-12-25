/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: a return gave back VAT that its invoice never charged, and can't
 * be cancelled any more. The accountant's journal entry, linked to it, puts
 * that right, and the return of all that is left counts it. Only such an entry
 * counts, and the customer never gets back more by it. Synthetic.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withReturnReason } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { returnNote } from '../returnNote';
import {
  Case,
  changed,
  nobodyCan,
  price,
  shop,
  Shop,
  tax,
  typed,
} from './linesShop384';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { day } from './vatGoods287';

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
  {
    link = c.notes[0] as string | null,
    from = '',
    also = '',
    date = '2026-12-08',
  } = {}
) {
  const sale = c.invoice.isSales;
  const line = from || c.invoice.items!.at(-1)!.account!;
  // Below 0: the other way round.
  const [debit, credit] =
    sale === amount > 0 ? [line, s.acc(code)] : [s.acc(code), line];
  const { name, draft } = await s.write('create_draft_journal_entry', {
    date,
    entryType: 'Journal Entry',
    userRemark: 'VAT given back that was never charged',
    lines: [
      { account: debit, debit: String(Math.abs(amount)) },
      { account: credit, credit: String(Math.abs(amount)) },
    ],
    ...(link
      ? {
          links: [link, also].flatMap((of) =>
            of ? [{ schemaName: c.invoice.schemaName, name: of }] : []
          ),
        }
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
      /accountant can put that VAT right with a journal entry .* linked to .*If none of that is so, cancel [SP]INV-\d+, then/,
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

test('the entry is named only where the last return then comes out', async (t) => {
  const s = await shop();
  for (const its of [
    {
      name: 'nothing with that tax is left',
      rows: [
        { quantity: 4, tax: 'IN8', rate: '33333' },
        { quantity: 1, rate: typed },
      ],
      row: 1,
      tax: 'IN10',
      bill: true,
      wrong: [3, 1],
    },
    {
      name: 'some of it is left, and a right return came after',
      rows: [
        { quantity: 2, rate: typed },
        { quantity: 1, tax: 'VAT-10-OUT', rate: typed },
      ],
      row: 0,
      tax: 'VAT-10-OUT',
      wrong: [1, 0],
      part: [0, 1],
      helps: true,
    },
  ] as Any[]) {
    const c = await changed(
      s,
      {
        ...its,
        change: (shop: Shop, invoice: Invoice) =>
          shop.set('Item', invoice.items![its.row].item!, { tax: its.tax }),
      },
      false
    );
    const { schemaName, items } = c.invoice;
    const post = async (units: number[]) => {
      const { name } = await s.write('create_draft_credit_note', {
        invoiceType: schemaName,
        invoice: c.invoice.name,
        date: '2026-12-08',
        returnReason: 'Trả hàng',
        lines: items!.flatMap(({ item }, i) =>
          units[i] ? [{ item, quantity: units[i] }] : []
        ),
      });
      await s.post(schemaName, name);
      return name as string;
    };
    const wrong = await nobodyCan(() => post(its.wrong));
    c.notes.push(wrong);
    t.equal(await c.putBack(), null);
    const right = its.part ? await post(its.part) : null;
    const words = await s.refusal(s.note(c.invoice));
    t.ok(words.includes(wrong), `${its.name}: the wrong one is named`);
    if (right) t.notOk(words.includes(right), 'the right one is not');
    if (its.helps)
      t.match(
        words,
        /journal entry of .*10[.,]000.* between .*5111.* and .*33311.*: this return then counts it/
      );
    else {
      t.match(words, /journal entry for that VAT alone doesn't help here/);
      t.doesNotMatch(words, /then counts it/);
    }
    await entry(s, c, its.bill ? '1331' : '33311', 10000, {
      from: items![its.row].account!,
    });
    const after = await s.refusal(s.note(c.invoice));
    if (its.helps) t.equal(after, 'not refused', 'with it the rest comes out');
    else t.notEqual(after, 'not refused', 'tried: it is refused all the same');
  }
});

test('an entry cancelled or posted after the approval', async (t) => {
  const s = await shop();
  const approve = async (name: string) => {
    const { approval } = await s.write('request_approval', {
      schemaName: 'SalesInvoice',
      name,
    });
    await decideApproval(
      s.fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
  };
  const submit = (name: string) =>
    s.write('submit_document', { schemaName: 'SalesInvoice', name });
  const stands = async (name: string) =>
    !(await s.doc('SalesInvoice', name)).submitted;

  const gone = await changed(s, CASES[0], true);
  await gone.putBack();
  const first = await entry(s, gone, '33311', 10000);
  const rest = await s.note(gone.invoice);
  await approve(rest.name!);
  await s.post('JournalEntry', first, 'cancel');
  t.match(
    await s.refusal(submit(rest.name!)),
    /more VAT than was charged/,
    'cancelled after the approval: the return is refused'
  );
  t.ok(await stands(rest.name!), 'and nothing posted');

  // The wrong return gave back too little VAT here, not too much.
  const its = { name: 'a price', rows: [{ tax: 'VAT-10-OUT' }], change: price };
  const later = await changed(s, its, true);
  await later.putBack();
  const second = await s.note(later.invoice);
  await approve(second.name!);
  const its4500 = await entry(s, later, '33311', -4500);
  t.match(
    await s.refusal(submit(second.name!)),
    /would not post what approval .* covers/,
    'one that changes its VAT, posted after the approval: not on that one'
  );
  t.ok(await stands(second.name!), 'and nothing posted');
  const asked = (await s.doc('SalesInvoice', second.name!)) as Invoice;
  t.ok((await returnNote(asked))?.words.en.includes(its4500), 'it is named');
  await approve(second.name!);
  await submit(second.name!);
  later.notes.push(second.name!, its4500);
  t.deepEqual(await later.left(), [], 'approved again: every account at 0');

  const twice = await changed(s, CASES[0], true);
  await twice.putBack();
  const one = await entry(s, twice, '33311', 10000);
  const last = await s.note(twice.invoice);
  await approve(last.name!);
  await entry(s, twice, '33311', 10000);
  await submit(last.name!);
  const done = (await s.doc('SalesInvoice', last.name!)) as Invoice;
  t.equal(-done.grandTotal!.float, twice.open, 'a second for the same VAT');
  twice.notes.push(last.name!, one);
  t.deepEqual(await twice.left(), [], 'counts for nothing: as approved');
});

test('no other entry counts', async (t) => {
  const s = await shop();
  const [its] = CASES;
  const c = await changed(s, its, true);
  await c.putBack();
  const refused = async (what: string, name?: string, why = /./) => {
    const words = await s.refusal(s.note(c.invoice));
    t.match(
      words,
      /gave back ₫ 10\.000,00 more VAT than was charged/,
      `${what}: still refused`
    );
    const its = words.split(`${name ?? 'nothing'} isn't counted: `)[1] ?? '';
    if (name) t.match(its, why, `${what}: the refusal names it`);
  };
  await entry(s, c, '33311', 10000, { link: null });
  await refused('linked to nothing');
  await entry(s, c, '33311', 10000, { link: c.invoice.name! });
  await refused('linked to the sale itself');
  const much = await entry(s, c, '33311', 10001);
  await refused('more VAT than was given too much', much, /^its VAT isn't/);
  const owed = await entry(s, c, '33311', 10000, { from: s.acc('131') });
  await refused("on the customer's account", owed, /^it uses an account/);
  const third = await entry(s, c, '33311', 10000, { from: s.acc('711') });
  await refused('on an account of nobody', third, /^it uses an account/);

  const other = await changed(s, its, true);
  const both = await entry(s, c, '33311', 10000, { also: other.notes[0] });
  await refused('linked to two sales', both, /^it is linked to another/);
  await other.putBack();
  t.match(
    await s.refusal(s.note(other.invoice)),
    /more VAT than was charged/,
    'nor does it count for the other sale'
  );

  const name = await entry(s, c, '33311', 10000);
  const from = (await s.doc('SalesInvoice', c.invoice.name!)) as Invoice;
  const early = withReturnReason((await from.getReturnDoc()) as Invoice);
  await early.set('date', day('2026-12-07'));
  t.ok(
    (await s.refusal(early.sync())).includes(
      `${name} isn't counted: its date is after`
    ),
    'not in a return dated before it'
  );
  const rest = await s.note(c.invoice);
  t.equal(-rest.grandTotal!.float, c.open, 'the right one counts');
  const said = (await returnNote(rest as Any))!.words;
  for (const l of ['en', 'vi', 'pl'] as const)
    t.ok(
      [name, much, owed, third, both].every((its) => said[l].includes(its)),
      `the approval names it, and those not counted: ${l}`
    );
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
