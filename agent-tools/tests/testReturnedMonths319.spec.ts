/**
 * Issue 319: a return of an invoice or a bill whose months are booked already
 * says so on its own approval, before it posts, and Month end says it until
 * it is corrected. The words agree with "Prepaid and deferred". Synthetic.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
type Company = Awaited<ReturnType<typeof returnsCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company) => Promise<void>,
  sale = false
) =>
  test(`319: ${sale ? 'an invoice' : 'a bill'}, ${title}`, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    await run(t, await returnsCompany(fyo, sale));
  });
/** What the return's approval says of its schedules. */
const asked = async (c: Company, name: string) => {
  const { schemaName } = c;
  const r = await c.write('request_approval', { schemaName, name });
  return ((await c.read('get_approval', { id: r.approval.id }))
    .returnedMonths ?? []) as Any[];
};
const monthEnd = async (c: Company, month: string) => {
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0));
  return ((
    await c.read('get_period_close_check', {
      fromDate: `${month}-01`,
      toDate: last.toISOString().slice(0, 10),
    })
  ).returnedMonths ?? []) as Any[];
};
const names = (list: Any[]) => list.map((x) => x.schedule);
/** From the instruction on: the part both places share. */
const way = (w: string) => w.slice(w.search(/[Cc]ancel (all )?its /) + 1);

/** No way back, and no guess that an entry by hand was there. */
const onlyLater = (t: Any, words: Any, why: string) => {
  t.notOk(/cancel|by hand/i.test(words.en), `${why}: ${String(words.en)}`);
  t.ok(
    /After that, “Prepaid and deferred” says what is still to correct, if anything\.$/.test(
      words.en
    )
  );
  t.notOk(/hủy|bút toán riêng/i.test(words.vi), words.vi);
  t.notOk(/anuluj|osobnym/i.test(words.pl), words.pl);
};

for (const sale of [false, true])
  inCompany(
    'returned whole after two months',
    async (t, c) => {
      const a = await c.invoice('2026-03-02', 6);
      const other = await c.invoice('2026-03-03', 6);
      await c.plan('A', a);
      await c.plan('B', other);
      const march = (await c.month('2026-03')).journalEntry.name;
      const april = (await c.month('2026-04')).journalEntry.name;
      t.deepEqual(await monthEnd(c, '2026-04'), [], 'no return, nothing said');

      const back = await c.draftBack(a, '2026-04-20', 6);
      const said = await asked(c, back);
      t.deepEqual(names(said), ['A'], 'only the returned one’s schedule');
      t.deepEqual(said[0].source, { schemaName: c.schemaName, name: a });
      t.ok(
        said[0].words.en.startsWith(
          'Once this return posts, nothing is left for A to spread, but 2,000,000 is already booked. After that, cancel all its allocations, then draft those months again'
        ),
        said[0].words.en
      );
      t.ok(
        /Sau đó, hãy hủy tất cả .*khóa sổ.* 2\.000\.000 /.test(
          said[0].words.vi
        ),
        said[0].words.vi
      );
      t.ok(/ Potem anuluj wszystkie /.test(said[0].words.pl), said[0].words.pl);
      t.deepEqual(
        await monthEnd(c, '2026-04'),
        [],
        'a draft: not at Month end'
      );

      const r = await c.write('request_batch_approval', {
        documents: [{ schemaName: c.schemaName, name: back }],
      });
      const batch = await c.read('get_batch_approval', {
        id: (r.batch ?? r).id,
        checkCurrent: true,
      });
      t.deepEqual(
        (batch.returnedMonths as Any[]).map((x) => [
          x.name,
          x.schedule,
          x.words,
        ]),
        [[back, 'A', said[0].words]],
        'the same in a batch, by the return’s name'
      );

      await c.postInvoice(back);
      const now = (await c.at('2026-04-30')).returned as Any[];
      t.notOk('toCorrect' in now[0], 'the schedules answer has its fields');
      const [end, ...more] = await monthEnd(c, '2026-04');
      t.deepEqual(more, []);
      t.deepEqual(
        [end.schedule, end.source.name, end.returns, end.words],
        ['A', a, [back], now[0].words],
        'Month end says what the schedules answer says'
      );
      t.equal(
        way(said[0].words.en),
        way(end.words.en),
        'and the approval had said to do the same'
      );
      t.deepEqual(
        names(await monthEnd(c, '2026-05')),
        ['A'],
        'every month until it is corrected'
      );
      t.deepEqual(await monthEnd(c, '2026-03'), [], 'not before the return');

      for (const name of [april, march]) await c.cancel(name);
      await c.month('2026-03');
      await c.month('2026-04');
      t.deepEqual(await monthEnd(c, '2026-04'), [], 'done as it says: gone');
      t.equal((await c.at('2026-04-30')).ties, true, 'and it ties');
    },
    sale
  );

inCompany('taken back by an entry in an open month', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.giveBack(a, '2026-04-03', 6);
  t.deepEqual(names(await monthEnd(c, '2026-04')), ['A']);
  await c.byHand('2026-05-31', 1);
  t.deepEqual(await monthEnd(c, '2026-04'), [], 'nothing is left to correct');
});

inCompany('returned in part', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  for (const m of ['2026-03', '2026-04', '2026-05']) await c.month(m);
  t.deepEqual(
    await asked(c, await c.draftBack(a, '2026-05-20', 3)),
    [],
    'exactly what is booked is left: nothing to take back'
  );
});

inCompany('more booked than a part leaves', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  for (const m of ['2026-03', '2026-04', '2026-05']) await c.month(m);
  const back = await c.draftBack(a, '2026-05-20', 4);
  const [x] = await asked(c, back);
  t.ok(
    /A has 3,000,000 booked, 1,000,000 more than the 2,000,000 left\. After that, cancel its latest allocations until no more than 2,000,000 /.test(
      x.words.en
    ),
    x.words.en
  );
  await c.postInvoice(back);
  const [end] = await monthEnd(c, '2026-05');
  t.equal(way(x.words.en), way(end.words.en), 'the same at Month end');
});

inCompany('an earlier return corrected by hand', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  for (const m of ['2026-03', '2026-04', '2026-05']) await c.month(m);
  await c.giveBack(a, '2026-05-20', 4);
  const second = () => c.draftBack(a, '2026-05-25', 2);
  const [before] = await asked(c, await second());
  t.ok(/After that, cancel all its /.test(before.words.en), before.words.en);
  await c.byHand('2026-05-31', 1);
  const list = await c.read('list_approvals', { status: 'pending' });
  const [x] = (
    await c.read('get_approval', { id: (list.approvals as Any[])[0].id })
  ).returnedMonths;
  onlyLater(t, x.words, 'cancelling would correct it twice');
});

/** 339177b3's cases: something else has moved the account before the return. */
const moved: [string, (c: Company, a: string) => Promise<string>][] = [
  [
    'all months taken back by hand, then all returned',
    async (c, a) => {
      for (const m of ['2026-03', '2026-04']) await c.month(m);
      await c.byHand('2026-04-10', 2);
      return c.draftBack(a, '2026-04-20', 6);
    },
  ],
  [
    'one month taken back by hand, then a part returned',
    async (c, a) => {
      for (const m of ['2026-03', '2026-04', '2026-05']) await c.month(m);
      await c.byHand('2026-05-10', 1);
      return c.draftBack(a, '2026-05-20', 4);
    },
  ],
  [
    'another invoice there without a schedule',
    async (c, a) => {
      for (const m of ['2026-03', '2026-04']) await c.month(m);
      await c.invoice('2026-04-05', 3);
      return c.draftBack(a, '2026-04-20', 6);
    },
  ],
  [
    'another invoice in the same months, returned and corrected by hand',
    async (c, a) => {
      const b = await c.invoice('2026-03-02', 6);
      await c.plan('B', b);
      for (const m of ['2026-03', '2026-04']) await c.month(m);
      await c.giveBack(b, '2026-04-10', 6);
      await c.byHand('2026-04-12', 2);
      return c.draftBack(a, '2026-04-20', 6);
    },
  ],
  [
    'another invoice corrected by hand before its return, then a part of this',
    async (c, a) => {
      const b = await c.invoice('2026-03-02', 6);
      await c.plan('B', b);
      for (const m of ['2026-03', '2026-04']) await c.month(m);
      await c.byHand('2026-04-10', 2);
      await c.giveBack(b, '2026-04-12', 6);
      return c.draftBack(a, '2026-04-20', 5);
    },
  ],
];
for (const sale of [false, true])
  for (const [title, go] of moved)
    inCompany(
      title,
      async (t, c) => {
        const a = await c.invoice('2026-03-02', 6);
        await c.plan('A', a);
        const back = await go(c, a);
        const said = await asked(c, back);
        t.deepEqual(names(said), ['A'], 'the approval still says what is left');
        onlyLater(t, said[0].words, title);
      },
      sale
    );

// Months given back first, months taken back by hand. After 5 and 1 the account
// fits again, but cancelling every allocation would take that month back twice.
for (const [first, hand] of [
  [2, 0],
  [2, 2],
  [5, 1],
])
  inCompany(
    `an earlier return of ${first} stopped two schedules, ${hand} by hand`,
    async (t, c) => {
      const a = await c.invoice('2026-03-02', 6);
      const half = { total: String(3 * M), months: 3 };
      await c.plan('A1', a, half);
      await c.plan('A2', a, half);
      await c.month('2026-03');
      await c.giveBack(a, '2026-03-20', first);
      if (hand) await c.byHand('2026-03-31', hand);
      const said = await asked(
        c,
        await c.draftBack(a, '2026-04-20', 6 - first)
      );
      t.deepEqual(names(said).sort(), ['A1', 'A2']);
      for (const x of said) onlyLater(t, x.words, x.schedule);
    }
  );

inCompany('an earlier return that left nothing too much', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.giveBack(a, '2026-04-03', 2);
  const [x] = await asked(c, await c.draftBack(a, '2026-04-20', 4));
  t.ok(
    /but 1,000,000 is already booked\. After that, cancel all /.test(
      x.words.en
    ),
    x.words.en
  );
});

inCompany('two schedules on it, and one with no month yet', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A1', a, { total: String(3 * M), months: 3 });
  await c.plan('A2', a, {
    total: String(3 * M),
    months: 3,
    startMonth: '2026-05',
  });
  await c.month('2026-03');
  t.deepEqual(
    names(await asked(c, await c.draftBack(a, '2026-04-02', 6))),
    ['A1'],
    'the one with a month booked'
  );
});

inCompany('returned before any month', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  t.deepEqual(await asked(c, await c.draftBack(a, '2026-03-20', 6)), []);
});

test('teardown', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
