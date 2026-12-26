/**
 * Issue 320: a schedule corrected by hand isn't named again when another bill
 * on the account is returned. Every name and figure is made up (rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { writeImportRecord } from '../imports/records';
import { approvalsPostingGate } from '../postingGate';
import { Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
type Company = Awaited<ReturnType<typeof returnsCompany>> & { fyo: Any };
const both = (
  title: string,
  run: (t: test.Test, c: Company, sale: boolean) => Promise<void>
) => {
  for (const sale of [false, true])
    test(`320, ${sale ? 'income' : 'costs'}: ${title}`, async (t) => {
      const fyo = getTestFyo({ postingGate: approvalsPostingGate });
      t.teardown(() => fyo.close());
      await run(t, { ...(await returnsCompany(fyo, sale)), fyo }, sale);
    });
};

/** Bills of 6,000,000 with a schedule each, two months posted for all. */
async function three(c: Company, names = ['A', 'B', 'C']) {
  const bills: Record<string, string> = {};
  for (const n of names) {
    bills[n] = await c.invoice('2026-03-02', 6);
    await c.plan(n, bills[n]);
  }
  await c.month('2026-03');
  await c.month('2026-04');
  return bills;
}
const wordsOf = async (c: Company, lang = 'en') => {
  const v = await c.at('2026-04-30');
  const out: Record<string, string> = {};
  for (const x of [...(v.returned ?? []), ...(v.sourceCancelled ?? [])])
    out[x.schedule] = x.words[lang];
  return { ...out, ties: v.ties } as Any;
};
const SETTLED = 'was already taken back by hand, so there is nothing';
const AGREES = 'nothing to correct';
const CANT = "Pacioli can't tell for which schedule";
const rowsOf = (c: Company, name: string) =>
  c.knex('AccountingLedgerEntry').where({ referenceName: name });

/** As byHand, linked to a record. */
async function linked(c: Company, sale: boolean, to: string, amount: number) {
  const [debit, credit] = sale ? ['5113', '3387'] : ['242', '6422'];
  const d = await c.write('create_draft_journal_entry', {
    date: '2026-04-30',
    links: [
      { schemaName: sale ? 'SalesInvoice' : 'PurchaseInvoice', name: to },
    ],
    lines: [
      { account: debit, debit: String(amount * M) },
      { account: credit, credit: String(amount * M) },
    ],
  });
  await c.post(d.name as string);
  return d.name as string;
}

both('the issue’s case: only the bill returned now', async (t, c, sale) => {
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  await c.byHand('2026-03-31', 1);
  await c.byHand('2026-04-30', 1);
  const first = await wordsOf(c);
  t.ok(first.ties && first.C.includes(AGREES), `C is corrected: ${first.C}`);

  const back = await c.giveBack(B, '2026-04-25', 6);
  // Its rows on other accounts can be written a little earlier.
  const other = (await rowsOf(c, back)) as Any[];
  for (const r of other.filter(
    (x) => x.account !== c.acc(sale ? '3387' : '242')
  ))
    await c
      .knex('AccountingLedgerEntry')
      .where({ name: r.name })
      .update({
        created: new Date(new Date(r.created).getTime() - 5).toISOString(),
      });
  const w = await wordsOf(c);
  t.ok(w.C.includes(SETTLED), `C isn’t asked for again: ${w.C}`);
  const [debit, credit] = sale ? ['5113', '3387'] : ['242', '6422'];
  t.ok(
    w.B.includes('to take 2,000,000 back once') &&
      w.B.includes(`debit ${c.acc(debit)}, credit ${c.acc(credit)}`) &&
      w.B.includes(`linked to ${back}`) &&
      w.B.includes("Don't cancel the allocations: they also hold C, already"),
    `B with its own amount: ${w.B}`
  );
  t.notOk(w.A, 'A was never touched');
  const vi = await wordsOf(c, 'vi');
  t.ok(
    vi.B.includes('ghi giảm lại 2.000.000 một lần') &&
      vi.B.includes('Đừng hủy') &&
      vi.C.includes('không cần điều chỉnh gì'),
    `${vi.B} / ${vi.C}`
  );

  await linked(c, sale, back, 2);
  const after = await wordsOf(c);
  t.ok(
    after.ties && after.B.includes(AGREES) && after.C.includes(AGREES),
    `the advice followed, the books agree: ${after.B}`
  );
});

both('returned together, a link tells which', async (t, c, sale) => {
  const { B, C } = await three(c);
  await c.giveBack(B, '2026-04-20', 6);
  const back = await c.giveBack(C, '2026-04-20', 6);
  const none = await wordsOf(c);
  for (const s of ['B', 'C'])
    t.ok(
      none[s].includes('Cancel all its allocations') &&
        !none[s].includes('4,000,000'),
      `nothing by hand: the plain way, ${s}: ${none[s]}`
    );
  await linked(c, sale, back, 2);
  const w = await wordsOf(c);
  t.ok(w.C.includes(SETTLED), `linked to its return: ${w.C}`);
  t.ok(w.B.includes('to take 2,000,000 back once'), w.B);
  await linked(c, sale, B, 0.5);
  const part = await wordsOf(c);
  t.ok(
    part.B.includes('to take 1,500,000 back once'),
    `a part, linked to the source: ${part.B}`
  );
});

both('returned together, no link: it asks', async (t, c) => {
  const { B, C } = await three(c);
  await c.giveBack(B, '2026-04-20', 6);
  await c.giveBack(C, '2026-04-20', 6);
  await c.byHand('2026-04-30', 2);
  const w = await wordsOf(c);
  const vi = await wordsOf(c, 'vi');
  for (const s of ['B', 'C'])
    t.ok(
      w[s].includes(CANT) &&
        w[s].includes('B (2,000,000), C (2,000,000)') &&
        w[s].includes('only 2,000,000 in all is still to be taken back') &&
        w[s].includes("don't cancel the allocations") &&
        vi[s].includes('không biết phần đó thuộc lịch nào'),
      `${s}: ${w[s]} / ${vi[s]}`
    );
});

both('no clear order: it asks', async (t, c) => {
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  const hand = await c.byHand('2026-04-30', 2);
  await c.giveBack(B, '2026-04-25', 6);
  t.ok((await wordsOf(c)).C.includes(SETTLED), 'in order: told');
  // A clock set back between the two: the times contradict the numbers.
  const [row] = (await rowsOf(c, hand)) as Any[];
  await rowsOf(c, hand).update({ created: '2099-01-01T00:00:00.000Z' });
  const w = await wordsOf(c);
  t.ok(w.B.includes(CANT) && w.C.includes(CANT), `then not: ${w.B}`);
  await rowsOf(c, hand).update({ created: row.created });
  t.ok((await wordsOf(c)).C.includes(SETTLED), 'and again in order');
});

both('an entry made later, with an earlier time: it asks', async (t, c) => {
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  const back = await c.giveBack(B, '2026-04-25', 6);
  const hand = await c.byHand('2026-04-30', 2);
  const [row] = (await rowsOf(c, back)) as Any[];
  // By the times alone, C was corrected before B came back.
  await rowsOf(c, hand).update({
    created: new Date(new Date(row.created).getTime() - 1).toISOString(),
  });
  const w = await wordsOf(c);
  t.ok(w.B.includes(CANT) && w.C.includes(CANT), `the clock: ${w.C}`);
});

both('an entry by hand cancelled after the return', async (t, c) => {
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  const hands = [
    await c.byHand('2026-03-31', 1),
    await c.byHand('2026-04-30', 1),
  ];
  await c.giveBack(B, '2026-04-25', 6);
  await c.cancel(hands[1]);
  const w = await wordsOf(c);
  t.ok(
    w.C.includes('to take 1,000,000 back once') &&
      w.B.includes('to take 2,000,000 back once'),
    `half of C is open again: ${w.C} / ${w.B}`
  );
  t.ok(
    w.C.includes('An entry that had corrected this was cancelled since.') &&
      !w.B.includes('cancelled since'),
    'and why'
  );
  await c.cancel(hands[0]);
  const none = await wordsOf(c);
  t.ok(
    none.C.includes('Cancel all its allocations') &&
      none.B.includes('Cancel all its allocations'),
    `nothing by hand is left: the plain way for both: ${none.C}`
  );
});

for (const link of [false, true])
  both(
    `the first one’s entry cancelled after both, link ${String(link)}`,
    async (t, c, sale) => {
      const { B, C } = await three(c);
      await c.giveBack(C, '2026-04-20', 6);
      const hand = await c.byHand('2026-04-30', 2);
      const back = await c.giveBack(B, '2026-04-25', 6);
      if (link) await linked(c, sale, back, 2);
      else await c.byHand('2026-04-30', 2);
      t.ok((await wordsOf(c)).ties, 'both corrected');
      await c.cancel(hand);
      const w = await wordsOf(c);
      if (link)
        t.ok(
          w.B.includes(SETTLED) &&
            w.C.includes('to take 2,000,000 back once') &&
            w.C.includes('cancelled since'),
          `the link says which is left: ${w.C} / ${w.B}`
        );
      else
        t.ok(w.C.includes(CANT) && w.B.includes(CANT), `either can be: ${w.C}`);
    }
  );

both(
  'a wrong entry cancelled and made again before the next return',
  async (t, c) => {
    const { B, C } = await three(c);
    await c.giveBack(C, '2026-04-20', 6);
    await c.cancel(await c.byHand('2026-04-30', 2));
    await c.byHand('2026-04-30', 2);
    await c.giveBack(B, '2026-04-25', 6);
    const w = await wordsOf(c);
    t.ok(
      w.C.includes(SETTLED) && w.B.includes('to take 2,000,000 back once'),
      `C stays corrected: ${w.C} / ${w.B}`
    );
  }
);

both('another schedule’s month cancelled after it', async (t, c) => {
  const { A, B, C } = await three(c);
  await c.plan('D', await c.invoice('2026-03-02', 6));
  const own = await c.month('2026-03');
  await c.giveBack(C, '2026-04-20', 6);
  await c.giveBack(B, '2026-04-20', 6);
  await c.byHand('2026-04-30', 4);
  await c.giveBack(A, '2026-04-25', 6);
  await c.cancel(own.journalEntry.name);
  const w = await wordsOf(c);
  t.ok(
    w.B.includes(SETTLED) &&
      w.C.includes(SETTLED) &&
      w.A.includes('to take 2,000,000 back once'),
    `that was no correction: ${w.A} / ${w.B}`
  );
});

both('two settled together, then one or both cancelled', async (t, c) => {
  const { A, B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  await c.giveBack(B, '2026-04-20', 6);
  const hands = [
    await c.byHand('2026-04-30', 2),
    await c.byHand('2026-04-30', 2),
  ];
  await c.giveBack(A, '2026-04-25', 6);
  t.ok((await wordsOf(c)).A.includes('to take 2,000,000 back once'));
  await c.cancel(hands[0]);
  const one = await wordsOf(c);
  t.ok(
    ['A', 'B', 'C'].every((s) => one[s].includes(CANT)) &&
      one.A.includes('only 4,000,000 in all'),
    `one of the two, not known which: ${one.A}`
  );
  await c.cancel(hands[1]);
  const none = await wordsOf(c);
  t.ok(
    ['A', 'B', 'C'].every((s) => none[s].includes('Cancel all its')),
    `nothing by hand is left: ${none.A}`
  );
});

both(
  'something else goes off the account after a correction',
  async (t, c, sale) => {
    const { B, C } = await three(c);
    await c.giveBack(C, '2026-04-20', 6);
    await c.byHand('2026-04-30', 2);
    await c.giveBack(B, '2026-04-25', 6);
    const [debit, credit] = sale ? ['3387', '5113'] : ['6422', '242'];
    await c.je('2026-04-30', [
      { account: debit, debit: '1000000' },
      { account: credit, credit: '1000000' },
    ]);
    const w = await wordsOf(c);
    t.ok(
      w.B.includes(CANT) && !/cancelled since/.test(w.B + w.C),
      `no entry was cancelled: ${w.C}`
    );
  }
);

both('one bill only, its link read beside another cost', async (t, c, sale) => {
  const { C } = await three(c);
  const back = await c.giveBack(C, '2026-04-20', 6);
  await linked(c, sale, back, 2);
  t.ok((await wordsOf(c)).C.includes(AGREES));
  const [debit, credit] = sale ? ['5113', '3387'] : ['242', '6422'];
  await c.je('2026-04-30', [
    { account: debit, debit: '1000000' },
    { account: credit, credit: '1000000' },
  ]);
  const w = await wordsOf(c);
  t.ok(
    w.C.includes('already taken back at least that much') &&
      w.C.includes('1,000,000 above'),
    `nothing more to take back: ${w.C}`
  );
});

both('a linked entry that takes nothing back', async (t, c, sale) => {
  const { B, C } = await three(c);
  await c.giveBack(B, '2026-04-20', 6);
  await c.giveBack(C, '2026-04-20', 6);
  // Moves a part elsewhere, linked to the bill it is about.
  const [debit, credit] = sale ? ['3387', '5113'] : ['6422', '242'];
  await c.je(
    '2026-04-30',
    [
      { account: debit, debit: '500000' },
      { account: credit, credit: '500000' },
    ],
    {
      links: [
        { schemaName: sale ? 'SalesInvoice' : 'PurchaseInvoice', name: C },
      ],
    }
  );
  const w = await wordsOf(c);
  for (const s of ['B', 'C'])
    t.ok(
      w[s].includes('has 2,000,000 booked, 2,000,000 more') &&
        w[s].includes('Cancel all its allocations') &&
        !w[s].includes('500,000'),
      `${s} keeps its own amount: ${w[s]}`
    );
});

both('months drafted apart: cancelling them is no harm', async (t, c, sale) => {
  const B = await c.invoice('2026-03-02', 6);
  await c.plan('B', B);
  await c.month('2026-03');
  await c.month('2026-04');
  const C = await c.invoice('2026-03-02', 6);
  await c.plan('C', C);
  await c.month('2026-04');
  await c.giveBack(C, '2026-04-20', 6);
  await c.byHand('2026-04-30', 2);
  const back = await c.giveBack(B, '2026-04-25', 6);
  let w = await wordsOf(c);
  t.ok(
    w.B.includes('to take 2,000,000 back once') && !w.B.includes("Don't"),
    `B's entries hold B only: ${w.B}`
  );
  await linked(c, sale, back, 1);
  w = await wordsOf(c);
  t.ok(
    w.B.includes('to take 1,000,000 back once') &&
      w.B.includes('part of that was already taken back by hand'),
    `half of B is corrected: ${w.B}`
  );
});

both('an entry imported after the return: it asks', async (t, c) => {
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  await c.byHand('2026-04-30', 2);
  await c.giveBack(B, '2026-04-25', 6);
  const late = await c.byHand('2026-04-10', 1);
  await c.byHand('2026-04-10', -1);
  t.ok((await wordsOf(c)).C.includes(SETTLED), 'made here: its time is known');
  await writeImportRecord(c.fyo, {
    source: 'test',
    sourceKey: 'k1',
    schemaName: 'JournalEntry',
    name: late,
    agentId: 'a',
    key: 'k1-key',
  });
  const w = await wordsOf(c);
  t.ok(w.C.includes(CANT) && w.B.includes(CANT), `its own isn’t: ${w.C}`);
});

both('a schedule with a later time than its month', async (t, c) => {
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  await c.byHand('2026-04-30', 2);
  await c.giveBack(B, '2026-04-25', 6);
  await c
    .knex('AllocationSchedule')
    .where({ name: 'A' })
    .update({ created: '2099-01-01T00:00:00.000Z' });
  const w = await wordsOf(c);
  t.ok(w.C.includes(CANT) && w.B.includes(CANT), `no order: ${w.C}`);
});

both('beside a bill that no schedule spreads', async (t, c) => {
  await c.invoice('2026-03-01', 12);
  const { B, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  const one = await wordsOf(c);
  t.ok(
    one.C.includes('Cancel all its allocations'),
    `one returned: its 12,000,000 don’t hide it: ${one.C}`
  );
  await c.byHand('2026-04-30', 2);
  const done = await wordsOf(c);
  t.ok(done.C.includes(AGREES), `corrected: ${done.C}`);
  await c.giveBack(B, '2026-04-25', 6);
  const w = await wordsOf(c);
  t.ok(
    w.C.includes(SETTLED) && w.B.includes('to take 2,000,000 back once'),
    `and the second is told: ${w.C} / ${w.B}`
  );
});

both('then a part of a bill returned', async (t, c) => {
  const { A, C } = await three(c);
  await c.giveBack(C, '2026-04-20', 6);
  await c.byHand('2026-04-30', 2);
  await c.giveBack(A, '2026-04-03', 1);
  const w = await wordsOf(c);
  t.ok(w.C.includes(AGREES), `C stays right: ${w.C}`);
  t.ok(
    w.A.includes("Don't take it back with a journal entry"),
    `A makes it up in its later months: ${w.A}`
  );
  t.notOk(w.A.includes('corrected twice:'), 'C’s entry isn’t taken for A’s');
});

both('a source cancelled, corrected, then a return', async (t, c, sale) => {
  const { B, C } = await three(c);
  const table = sale ? 'SalesInvoice' : 'PurchaseInvoice';
  // As before #282, when it could be cancelled with months posted.
  const own = (await rowsOf(c, C)) as Any[];
  const now = new Date().toISOString();
  await c.knex(table).where({ name: C }).update({ cancelled: 1 });
  await rowsOf(c, C).update({ reverted: 1 });
  const { max } = (await c
    .knex('AccountingLedgerEntry')
    .max('name as max')
    .first()) as Any;
  await c.knex('AccountingLedgerEntry').insert(
    own.map((r, i) => ({
      ...r,
      name: Number(max) + 1 + i,
      debit: r.credit,
      credit: r.debit,
      reverted: 1,
      reverts: r.name,
      created: now,
    }))
  );
  const plain = await wordsOf(c);
  t.ok(
    plain.C.includes('ask your accountant to cancel them'),
    `nothing by hand: ${plain.C}`
  );
  await c.byHand('2026-04-30', 2);
  await c.giveBack(B, '2026-04-25', 6);
  const w = await wordsOf(c);
  t.ok(
    w.C.includes(SETTLED) && w.B.includes('to take 2,000,000 back once'),
    `${w.C} / ${w.B}`
  );
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
