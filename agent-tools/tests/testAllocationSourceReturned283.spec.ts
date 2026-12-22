/**
 * Task al1 (#283): a schedule whose bill or invoice is returned in all or
 * part spreads what is left, or stops when only the owner can tell which part
 * was returned. The rule: models/allocations/sourceReturns.ts.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany, linesOf } from './allocationCompany';
import { APPROVER_TOKEN, Any } from './fa3Company';

const M = 1000000;
let n = 0;

async function returnsCompany(fyo: Any, sale: boolean) {
  const c = await allocationCompany(fyo, `al1r${++n}`);
  const schemaName = sale ? 'SalesInvoice' : 'PurchaseInvoice';
  const [balance, target] = sale ? ['3387', '5113'] : ['242', '6422'];
  const tax = 'Không thuế';
  await fyo.doc
    .getNewDoc('Tax', {
      name: tax,
      details: [{ account: c.acc(sale ? '33311' : '1331'), rate: 0 }],
    })
    .sync();
  await c.write('create_party', {
    name: 'Bên Thử',
    role: sale ? 'Customer' : 'Supplier',
  });
  await c.write('create_item', {
    name: 'Gói thử',
    for: sale ? 'Sales' : 'Purchases',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax,
  });
  const approve = async (name: string, action?: 'cancel') => {
    const r = await c.write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      r.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'thử',
      },
      APPROVER_TOKEN
    );
  };
  const post = async (name: string) => {
    await approve(name);
    await c.write('submit_document', { schemaName, name });
    return name;
  };
  /** A posted invoice of `quantity` million on the balance account. */
  const invoice = async (date: string, quantity: number) => {
    const d = await c.write(
      sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        party: 'Bên Thử',
        date,
        items: [{ item: 'Gói thử', quantity, rate: String(M), tax }],
      }
    );
    const doc = (await fyo.doc.getDoc(schemaName, d.name)) as Any;
    await doc.items[0].set('account', c.acc(balance));
    await doc.sync();
    return post(d.name as string);
  };
  const giveBack = async (against: string, date: string, quantity: number) => {
    const d = await c.write('create_draft_credit_note', {
      invoiceType: schemaName,
      invoice: against,
      date,
      returnReason: 'trả lại thử',
      lines: [{ item: 'Gói thử', quantity }],
    });
    return post(d.name as string);
  };
  const takeBack = async (name: string) => {
    await approve(name, 'cancel');
    await c.write('cancel_document', { schemaName, name });
  };
  const plan = (code: string, sourceName: string, extra: Any = {}) =>
    c.write('create_allocation_schedule', {
      code,
      kind: sale ? 'Deferred Revenue' : 'Prepaid Expense',
      sourceType: schemaName,
      sourceName,
      balanceAccount: balance,
      targetAccount: target,
      months: 6,
      ...extra,
    });
  /** Drafts the month and posts it, if it holds anything. */
  const month = async (m: string) => {
    const out = await c.allocate(m);
    if (out.journalEntry) await c.post(out.journalEntry.name);
    return out;
  };
  const submit = (name: string) =>
    c.write('submit_document', { schemaName: 'JournalEntry', name });
  const at = (asOf: string) => c.read('get_allocation_schedules', { asOf });
  /** An entry by hand that takes `amount` million back, naming no schedule. */
  const byHand = (date: string, amount: number) => {
    const v = String(amount * M);
    return c.je(date, [
      { account: sale ? target : balance, debit: v },
      { account: sale ? balance : target, credit: v },
    ]);
  };
  return {
    ...c,
    invoice,
    giveBack,
    takeBack,
    plan,
    month,
    submit,
    at,
    byHand,
  };
}

type Company = Awaited<ReturnType<typeof returnsCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company) => Promise<void>,
  sale = false
) =>
  test(title, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    await run(t, await returnsCompany(fyo, sale));
  });
const refusal = async (f: () => Promise<unknown>): Promise<string> => {
  try {
    await f();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
/** [schedule, state, left] of each one the answer names. */
const told = (out: Any) =>
  ((out.returned ?? []) as Any[]).map((x) => [
    x.schedule,
    x.state,
    Number(x.left),
  ]);
const remaining = (v: Any) =>
  Object.fromEntries(
    (v.schedules as Any[]).map((s) => [s.schedule, Number(s.remaining)])
  );

for (const sale of [false, true])
  inCompany(
    `${sale ? 'income' : 'costs'}: part returned, then the rest`,
    async (t, c) => {
      const a = await c.invoice('2026-03-02', 6);
      await c.plan('A', a);
      t.deepEqual(linesOf(await c.month('2026-03')), [['A', M]], 'March');
      const r1 = await c.giveBack(a, '2026-04-03', 2);
      const before = await c.at('2026-03-31');
      t.deepEqual(
        [remaining(before), before.ties, told(before)],
        [{ A: 5 * M }, true, []],
        'as at 31 March nothing was returned yet'
      );
      const april = await c.month('2026-04');
      t.deepEqual(linesOf(april), [['A', 600000]], '3,000,000 over 5 months');
      t.deepEqual(told(april), [['A', 'reduced', 4 * M]], 'and it is named');
      const { en, vi } = april.returned[0].words;
      t.ok(
        [en, vi].every((w: string) => w.includes(r1) && w.includes(a)) &&
          en.includes('from 2026-04') &&
          vi.includes('từ tháng 04/2026'),
        `with the return and the source: ${en} / ${vi}`
      );
      const v = await c.at('2026-04-30');
      t.deepEqual([remaining(v), v.ties], [{ A: 2400000 }, true], 'it ties');

      const r2 = await c.giveBack(a, '2026-05-04', 4);
      const may = await c.allocate('2026-05');
      t.equal(may.journalEntry, null, 'nothing is drafted');
      t.deepEqual(told(may), [['A', 'too-much-booked', 0]], 'nothing is left');
      t.ok(may.returned[0].words.en.includes(r2), 'both returns are named');
      const w = await c.at('2026-05-31');
      t.deepEqual(
        [remaining(w), w.ties],
        [{ A: 0 }, false],
        'nothing more is expected, and the account is not right yet'
      );
      await c.byHand('2026-05-31', 1.6);
      const x = await c.at('2026-05-31');
      t.equal(x.ties, true, 'taken back by hand: it ties');
      t.ok(
        /already put this right, leave it/.test(x.returned[0].words.en) &&
          x.returned[0].words.vi.includes('hãy để nguyên'),
        'and the words say to leave it'
      );
      await c.takeBack(r2);
      t.deepEqual(
        told(await c.allocate('2026-05')),
        [['A', 'reduced', 4 * M]],
        'that return cancelled: only the first one counts'
      );
    },
    sale
  );

inCompany('to the last month: exactly what is left', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.giveBack(a, '2026-04-03', 1);
  const got: number[] = [];
  for (const m of ['04', '05', '06', '07', '08', '09'])
    got.push(...linesOf(await c.month(`2026-${m}`)).map(([, x]) => x));
  t.deepEqual(got, [800000, 800000, 800000, 800000, 800000], 'five months');
  const v = await c.at('2026-09-30');
  t.deepEqual([remaining(v), v.ties], [{ A: 0 }, true], 'nothing remains');
  const late = await c.giveBack(a, '2026-10-05', 1);
  const oct = await c.allocate('2026-10');
  t.deepEqual(
    told(oct),
    [['A', 'too-much-booked', 4 * M]],
    'a return after its last month is named in its own month'
  );
  t.ok(oct.returned[0].words.en.includes(late), 'with its name');
  t.deepEqual(told(await c.allocate('2026-11')), [], 'and not ever after');
});

inCompany('returned in its first month, before any month', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.giveBack(a, '2026-03-20', 2);
  t.deepEqual(
    linesOf(await c.month('2026-03')),
    [['A', 666667]],
    '4,000,000 over all six months'
  );
});

inCompany('drafts made before the return', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a, { months: 3 });
  const [march, april, may] = [
    (await c.allocate('2026-03')).journalEntry.name,
    (await c.allocate('2026-04')).journalEntry.name,
    (await c.allocate('2026-05')).journalEntry.name,
  ];
  for (const name of [march, april, may]) await c.approve(name);
  await c.giveBack(a, '2026-04-10', 1);
  const v = await c.at('2026-05-31');
  t.deepEqual(
    v.returned[0].draftEntries,
    [march, april, may].sort(),
    'together they book more than is left: all are named'
  );
  await c.submit(march);
  await c.submit(april);
  const said = await refusal(() => c.submit(may));
  t.ok(
    said.includes('A') && /[Dd]iscard/.test(said),
    `the one that would go past what is left is refused: ${said}`
  );
  await c.discard(may);
  t.deepEqual(
    linesOf(await c.month('2026-05')),
    [['A', M]],
    'drafted again: what is left'
  );
  const w = await c.at('2026-05-31');
  t.deepEqual([remaining(w), w.ties], [{ A: 0 }, true], 'and it ties');
});

inCompany('everything returned while a month is in a draft', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  const old = (await c.allocate('2026-03')).journalEntry.name;
  await c.giveBack(a, '2026-04-02', 6);
  const asked = await refusal(() => c.requestFull(old));
  t.ok(asked.includes('A'), `no approval is asked for it: ${asked}`);
  const v = await c.at('2026-04-30');
  t.deepEqual(
    [told(v), v.returned[0].draftEntries, v.ties],
    [[['A', 'nothing-left', 0]], [old], true],
    'nothing is left, and the draft is named'
  );
  await c.discard(old);
  t.equal((await c.allocate('2026-03')).journalEntry, null, 'nothing again');
});

inCompany('a schedule made after the return', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.giveBack(a, '2026-03-10', 2);
  const much = await refusal(() => c.plan('X', a, { total: '5000000' }));
  t.ok(much.includes('4000000'), `not more than is left: ${much}`);
  await c.plan('A', a, { total: '4000000' });
  const march = await c.month('2026-03');
  t.deepEqual(
    [linesOf(march), told(march)],
    [[['A', 666667]], []],
    'the return is not taken off twice'
  );
  const v = await c.at('2026-03-31');
  t.deepEqual([remaining(v), v.ties], [{ A: 3333333 }, true], 'it ties');
  t.ok(
    /nothing left/.test(await refusal(() => c.plan('Y', a, { total: '1' }))),
    'a second schedule has nothing to spread'
  );
  await c.giveBack(a, '2026-04-10', 1);
  t.deepEqual(
    told(await c.allocate('2026-04')),
    [['A', 'reduced', 3 * M]],
    'a later return comes off it'
  );
  const b = await c.invoice('2026-05-02', 6);
  await c.giveBack(b, '2026-05-03', 2);
  await c.plan('B', b);
  t.equal(remaining(await c.at('2026-05-31')).B, 4 * M, 'by itself: 4,000,000');
});

inCompany('part of a bill, made before the return: it asks', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('PB-1', a, { total: '3000000' });
  await c.month('2026-03');
  const old = (await c.allocate('2026-04')).journalEntry.name;
  await c.approve(old);
  const r = await c.giveBack(a, '2026-04-10', 2);
  const april = await c.allocate('2026-04');
  t.equal(april.journalEntry, null, 'nothing is drafted');
  t.equal(told(april)[0]?.[1], 'stopped', 'it has stopped');
  const { en, vi } = april.returned[0].words;
  t.ok(
    en.includes(r) &&
      /set up a new schedule/.test(en) &&
      vi.includes('lập lịch phân bổ mới'),
    `and the words ask: ${en} / ${vi}`
  );
  t.ok(
    /stopped/.test(await refusal(() => c.submit(old))),
    'a draft made before the return is refused'
  );
  await c.discard(old);
  t.ok(
    /ask the owner/.test(await refusal(() => c.plan('PB-2', a))),
    'the new one needs its total'
  );
  t.ok(
    (await refusal(() => c.plan('PB-2', a, { total: '3600000' }))).includes(
      '3500000'
    ),
    'at most what is left, less what the stopped one booked'
  );
  await c.plan('PB-2', a, {
    total: '1500000',
    months: 5,
    startMonth: '2026-04',
  });
  const again = await c.month('2026-04');
  t.deepEqual(linesOf(again), [['PB-2', 300000]], 'the new one goes on');
  t.ok(
    again.returned[0].words.en.includes('PB-2') &&
      !/Decide/.test(again.returned[0].words.en),
    `the old one points to it: ${again.returned[0].words.en}`
  );
  t.deepEqual(
    [remaining(await c.at('2026-03-31')), remaining(await c.at('2026-04-30'))],
    [{ 'PB-1': 2500000 }, { 'PB-1': 0, 'PB-2': 1200000 }],
    'each counts in its own time'
  );
  await c.takeBack(r);
  t.deepEqual(
    linesOf(await c.allocate('2026-05')),
    [['PB-2', 300000]],
    'the return cancelled: the old one stays stopped'
  );
});

inCompany('the return cancelled before a new schedule', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('PB-1', a, { total: '3000000' });
  const r = await c.giveBack(a, '2026-03-10', 2);
  t.equal((await c.allocate('2026-03')).journalEntry, null, 'stopped');
  await c.takeBack(r);
  const out = await c.allocate('2026-03');
  t.deepEqual(
    [linesOf(out), told(out)],
    [[['PB-1', 500000]], []],
    'it goes on as before'
  );
});

inCompany('two schedules on one bill', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('P', a, { total: '3600000' });
  await c.plan('S', a, { total: '2400000' });
  const r = await c.giveBack(a, '2026-03-10', 2);
  t.deepEqual(
    told(await c.allocate('2026-03')).map(([s, x]) => [s, x]),
    [
      ['P', 'stopped'],
      ['S', 'stopped'],
    ],
    'part returned: both ask, never in proportion'
  );
  await c.takeBack(r);
  await c.giveBack(a, '2026-03-12', 6);
  const out = await c.allocate('2026-03');
  t.deepEqual(
    [out.journalEntry, told(out)],
    [
      null,
      [
        ['P', 'nothing-left', 0],
        ['S', 'nothing-left', 0],
      ],
    ],
    'everything returned: 0 for both'
  );
  t.equal((await c.at('2026-03-31')).ties, true, 'and it ties');
});

inCompany('an opening', async (t, c) => {
  const a = await c.invoice('2026-01-05', 12);
  await c.giveBack(a, '2026-01-20', 1);
  await c.je('2026-02-28', [
    { account: '6422', debit: String(M) },
    { account: '242', credit: String(M) },
  ]);
  await c.plan('O', a, {
    openingDate: '2026-02-28',
    total: '10000000',
    startMonth: '2026-03',
    months: 10,
  });
  const march = await c.month('2026-03');
  t.deepEqual(
    [linesOf(march), told(march)],
    [[['O', M]], []],
    'a return it already had is not taken off again'
  );
  await c.giveBack(a, '2026-04-10', 4);
  const april = await c.month('2026-04');
  t.deepEqual(told(april), [['O', 'reduced', 6 * M]], 'a later one is');
  t.deepEqual(linesOf(april), [['O', 555556]], '5,000,000 over 9 months');
  t.equal((await c.at('2026-04-30')).ties, true, 'and it ties');
  await c.giveBack(a, '2026-02-10', 1);
  t.deepEqual(
    told(await c.allocate('2026-05')),
    [['O', 'reduced', 5 * M]],
    'and so is one dated before it but entered after'
  );
});
