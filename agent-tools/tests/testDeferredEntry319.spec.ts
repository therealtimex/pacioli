/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 319, Vietnam: a journal entry that puts income on 3387 while tax goes
 * by revenue. An invoice's line there is refused; nothing refuses the entry,
 * so whoever approves it reads why to ask the accountant. Synthetic.
 */
import test from 'tape';
import { deferredLinesNote } from '../deferredLine';
import { Any, closeAll, Company, JE, make, status } from './vatCompany287';

const method = (value: string) => ({
  vatMethod: { method: value, effectiveFrom: '2026-01-01' },
});
const draft = async (c: Company, lines: Any[], more: Any = {}) =>
  (
    await c.write('create_draft_journal_entry', {
      date: '2026-08-05',
      lines,
      ...more,
    })
  ).name as string;
const asked = async (c: Company, name: string) => {
  const r = await c.write('request_approval', { schemaName: JE, name });
  return (await c.read('get_approval', { id: r.approval.id })).deferredLines as
    | Any[]
    | undefined;
};
const MOVE = [
  { account: '5113', debit: '12000000' },
  { account: '3387', credit: '12000000' },
];

test('319: income moved to 3387 by an entry, tax by revenue', async (t) => {
  for (const [title, c] of [
    ['VAT by the direct method', await make('tt133', method('direct'))],
    ['a household business', await make('household', status('revenuePercent'))],
  ] as const) {
    const said = await asked(c, await draft(c, MOVE));
    t.equal(said?.length, 1, title);
    const [x] = said!;
    t.deepEqual(
      [x.account, x.lines, Number(x.amount), x.currency],
      [c.acc('3387'), [2], 12000000, 'VND']
    );
    t.ok(/percentage of revenue.*Ask your accountant/.test(x.taxOnRevenue.en));
    t.ok(/tỷ lệ % trên doanh thu/.test(x.taxOnRevenue.vi));
    t.equal(
      (
        await asked(
          c,
          await draft(c, [
            { account: '1111', debit: '5000000' },
            { account: '3387', credit: '5000000' },
          ])
        )
      )?.length,
      1,
      'money received and put there, too'
    );
    t.equal(
      await asked(c, await draft(c, MOVE.map(turned))),
      undefined,
      'back to the income: nothing to say'
    );
  }
});
const turned = ({ account, debit, credit }: Any) =>
  debit ? { account, credit: debit } : { account, debit: credit };

test('319: the same entry where tax goes by profit', async (t) => {
  const c = await make('tt133', method('deduction'));
  t.equal(await asked(c, await draft(c, MOVE)), undefined, 'nothing is said');
});

test('319: the same entry where nobody has said how tax is paid', async (t) => {
  const c = await make('tt133');
  const said = await asked(c, await draft(c, MOVE));
  t.equal(said?.length, 1);
  t.ok(
    /^Pacioli doesn't know yet how .* have the owner say it in Settings\.$/.test(
      said![0].taxOnRevenue.en
    ),
    said![0].taxOnRevenue.en
  );
  t.ok(/^Pacioli chưa biết /.test(said![0].taxOnRevenue.vi));
});

test('319: income in advance brought in with an opening', async (t) => {
  const c = await make('tt133', method('direct'));
  const entry = c.fyo.doc.getNewDoc(JE, {
    entryType: 'Opening Entry',
    date: new Date('2026-08-05'),
    accounts: [
      { account: c.acc('1111'), debit: 5000000 },
      { account: c.acc('3387'), credit: 5000000 },
    ],
  });
  await entry.sync();
  t.equal(await deferredLinesNote(entry), null, 'it isn’t of its day');
  await entry.setAndSync('entryType', 'Journal Entry');
  t.equal((await deferredLinesNote(entry))?.length, 1, 'any other entry is');
});

test('319: such an entry in a batch', async (t) => {
  const c = await make('tt133', method('direct'));
  const names = [await draft(c, MOVE), await draft(c, MOVE.map(turned))];
  const r = await c.write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: JE, name })),
  });
  const batch = await c.read('get_batch_approval', {
    id: (r.batch ?? r).id,
    checkCurrent: true,
  });
  t.deepEqual(
    (batch.invoicesWithDeferredLines as Any[]).map((x) => [
      x.schemaName,
      x.name,
      Boolean(x.taxOnRevenue),
    ]),
    [[JE, names[0], true]],
    'by its name, as an invoice'
  );
});

test('teardown', async (t) => {
  await closeAll();
  t.end();
});
