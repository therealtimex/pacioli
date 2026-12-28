/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: a company that pays its VAT from the account itself. Once that
 * account has its number, the months before the first known return have no
 * figure. What was paid for them must not make a later month look paid.
 * Beside it a twin whose accounts had the numbers from the start.
 * Synthetic: 300,000 to pay each month of 2026, on the 19th of the next one.
 */
import type { Fyo } from 'fyo';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import {
  BOTH,
  emptyCompany,
  OUT,
  owner,
  post,
  TOKEN,
  why,
} from './vatNumbers419';

type Any = any;
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const mm = (n: number) => `2026-${String(n).padStart(2, '0')}`;
const opened: Fyo[] = [];

async function pay(fyo: Fyo, date: string, amount: number) {
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: [
      { account: OUT, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await entry.sync();
  await entry.submit();
}

interface Books {
  /** The last month that was paid. */
  paidTo: number;
  quarterly?: boolean;
  /** VAT of November 2025, before the listed periods, paid in December. */
  before?: boolean;
  /** A credit of 700,000 from November 2025, refunded on another account. */
  credit?: boolean;
  /** The month the books begin in. */
  from?: number;
  /** Paid besides. */
  more?: [string, number][];
}
async function company(numbered: boolean, books: Books) {
  const fyo = getTestFyo();
  opened.push(fyo);
  await emptyCompany(fyo, { fiscalYearStart: '2025-01-01' });
  const { get, save, preview, give } = owner(fyo);
  if (numbered)
    for (const { number, account } of BOTH)
      await fyo.db.update('Account', { name: account, accountNumber: number });
  await save({
    vatMethod: { method: 'deduction', effectiveFrom: '2025-01-01' },
  });
  if (books.before) {
    await post(fyo, true, '2025-11-10', 700_000);
    await pay(fyo, '2025-12-19', 700_000);
  }
  if (books.credit) await post(fyo, false, '2025-11-10', 700_000);
  for (let m = books.from ?? 1; m <= 11; m++) {
    await post(fyo, true, `${mm(m)}-10`, 500_000);
    await post(fyo, false, `${mm(m)}-12`, 200_000);
  }
  for (let m = 1; m <= books.paidTo; m++)
    if (!books.quarterly) await pay(fyo, `${mm(m + 1)}-19`, 300_000);
    else if (m % 3 === 0) await pay(fyo, `${mm(m + 1)}-28`, 900_000);
  for (const [date, amount] of books.more ?? []) await pay(fyo, date, amount);
  const calendar = async (asOf = '2026-12-15') => {
    const r = (
      await invokeAgentTool(fyo, 'get_tax_calendar', {
        asOf,
        horizon: '13weeks',
        vatFrequency: books.quarterly ? 'quarterly' : 'monthly',
      })
    ).result as Any;
    const own = r.obligations.filter((o: Any) =>
      /^vn-vat-(2026|opening)/.test(o.id)
    );
    return {
      unpaid: Object.fromEntries(
        own
          .filter((o: Any) => Number(o.unpaid) > 0)
          .map((o: Any) => [
            o.id.replace('vn-vat-', ''),
            Number(o.unpaid) / 1000,
          ])
      ),
      overpaid: (r.overpaid ?? [])
        .filter((o: Any) => o.queue === 'vn-vat')
        .map((o: Any) => Number(o.amount) / 1000),
      told: r.issues
        .filter((i: Any) => i.code === 'VAT_PAID_FOR_WHICH_PERIOD')
        .map((i: Any) => [Number(i.amount) / 1000, i.message]) as [
        number,
        string
      ][],
      notes: (r.overpaid ?? []).map((o: Any) => o.note).join(),
    };
  };
  return { fyo, get, save, preview, give, calendar };
}
const shownToo = async (ask: (r: Any) => Promise<Any>, record: Any) => {
  const out = await ask(record);
  return why(out) === 'SHOWN_CHANGED'
    ? ask({ ...record, shown: out.details.own })
    : out;
};

/** The act on one, the same record on its twin: the same is unpaid. */
async function beside(
  t: test.Test,
  what: string,
  books: Books,
  more: Any,
  asOf?: string
) {
  const it = await company(false, books);
  const twin = await company(true, books);
  const choice: Any = { numbers: BOTH, ...more };
  let shown = await it.preview(choice);
  if (shown.own) {
    choice.lastReturn = { ...choice.lastReturn, shown: shown.own };
    shown = await it.preview(choice);
  }
  const done = await it.give({ ...choice, state: shown.state });
  t.equal(done.status, 200, done.error ?? `${what}: given`);
  if (more.lastReturn) {
    const out = await shownToo(
      (vatFiled) => twin.save({ vatFiled }),
      more.lastReturn
    );
    t.equal(out.status, 200, out.error ?? 'the same record');
  }
  return {
    it: await it.calendar(asOf),
    twin: await twin.calendar(asOf),
  };
}
const filed = (period: string, filedOn: string, figures: Any, more = {}) => ({
  lastReturn: { period, kind: 'first', filedOn, figures, ...more },
});
const JUNE = filed('2026-06', '2026-07-19', { '43': '0' });
const months = (from: number) =>
  Object.fromEntries(
    Array.from({ length: 12 - from }, (_, i) => [mm(from + i), 300])
  );

test('paid up to June, and June is the last filed return', async (t) => {
  const { it, twin } = await beside(t, 'June', { paidTo: 6 }, JUNE);
  t.deepEqual(it.unpaid, months(7), 'July to November are to pay');
  t.deepEqual(it.unpaid, twin.unpaid, 'as beside it');
  t.deepEqual([it.overpaid, twin.overpaid], [[], []], 'nothing too much');
  t.deepEqual(it.told, [], 'and nothing to say: the accounts agree');
  t.end();
});

test('the same by quarters, and with VAT of the year before', async (t) => {
  const q = await beside(
    t,
    'Q2',
    { paidTo: 6, quarterly: true },
    filed('2026-Q2', '2026-07-28', { '43': '0' })
  );
  t.deepEqual(q.it.unpaid, { '2026-Q3': 900, '2026-Q4': 600 });
  t.deepEqual(q.it.unpaid, q.twin.unpaid);
  const b = await beside(t, 'before', { paidTo: 10, before: true }, JUNE);
  t.deepEqual(b.it.unpaid, months(11), 'and no old debt that was paid');
  t.deepEqual(b.it.unpaid, b.twin.unpaid);
  t.deepEqual([b.it.overpaid, b.twin.overpaid], [[], []]);
  t.end();
});

test('October is the last filed return, paid or not', async (t) => {
  const october = filed(
    '2026-10',
    '2026-11-19',
    { '40': '300000', '43': '0' },
    { carriedForwardIn: '0' }
  );
  for (const [paidTo, open] of [
    [9, 10],
    [10, 11],
  ]) {
    const { it, twin } = await beside(t, `to ${paidTo}`, { paidTo }, october);
    t.deepEqual(it.unpaid, months(open), `paid up to ${paidTo}`);
    t.deepEqual(it.unpaid, twin.unpaid);
    t.deepEqual(it.overpaid, []);
  }
  // A year later October is the first period that is listed.
  const later = await beside(
    t,
    'later',
    { paidTo: 9, more: [['2026-11-19', 300_000]] },
    october,
    '2027-10-20'
  );
  t.deepEqual(later.it.unpaid, later.twin.unpaid, 'nor then');
  t.equal(later.it.unpaid[mm(11)], 300);
  t.deepEqual(later.it.overpaid, later.twin.overpaid);
  t.end();
});

test('none was filed, the first is September; and nothing is known', async (t) => {
  const { it } = await beside(
    t,
    'first',
    { paidTo: 8 },
    { firstReturn: '2026-09' }
  );
  t.deepEqual(it.unpaid, months(9));
  const none = await beside(t, 'unknown', { paidTo: 9 }, {});
  t.deepEqual(none.it.unpaid, {}, 'no amount that nobody knows');
  t.deepEqual(none.it.overpaid, [], 'so nothing is too much either');
  t.end();
});

test('paid ahead, within the period itself: that is said, not guessed', async (t) => {
  const { it, twin } = await beside(
    t,
    'ahead',
    { paidTo: 6, more: [['2026-07-25', 100_000]] },
    JUNE
  );
  t.equal(twin.unpaid[mm(7)], 200);
  t.equal(it.unpaid[mm(7)], 300, 'more than there is, never less');
  t.deepEqual(
    [it.told[0][0], twin.told],
    [-100, []],
    'and the accounts say less'
  );
  t.match(
    it.told[0][1],
    /^By the VAT accounts, 1400000\.00 is to pay\. By the periods listed here, 1500000\.00 is to pay\. .*before 2026-07,.* was for 2026-07 or later, less is unpaid\./
  );
  t.end();
});

/** [22] and [43] of September; the calendar's word on the first return. */
async function september(fyo: Fyo) {
  const read = async (tool: string, input: Any) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const { indicators } = await read('get_vat_return', { period: mm(9) });
  const { obligations, unknown } = await read('get_tax_calendar', {
    asOf: '2026-12-15',
    horizon: '13weeks',
    vatFrequency: 'monthly',
  });
  return [
    ...['22', '43'].map((id) => indicators.find((i: Any) => i.id === id).value),
    [...obligations, ...unknown].some(
      (o: Any) => o.id === 'vn-vat-before-first'
    ),
  ];
}

test('who pays late: the accounts have more to pay, and that is said', async (t) => {
  // Each month two months later: October and November are open.
  const late = Array.from(
    { length: 9 },
    (_, i) => [`${mm(i + 3)}-19`, 300_000] as [string, number]
  );
  const august = filed(
    '2026-08',
    '2026-09-19',
    { '40': '300000', '43': '0' },
    { carriedForwardIn: '0' }
  );
  const a = await beside(t, 'late', { paidTo: 0, more: late }, august);
  t.deepEqual(a.twin.unpaid, months(10));
  t.deepEqual(a.it.unpaid, months(11), 'which month was paid isn’t known');
  t.equal(a.it.told[0]?.[0], 300);
  t.match(
    a.it.told[0]?.[1] ?? '',
    /^By the VAT accounts, 600000\.00 is to pay\. By the periods listed here, 300000\.00 is to pay\. .*interest runs/
  );
  t.deepEqual(a.twin.told, [], 'nothing where every month is known');

  // Nothing for ten months, then all of it at once.
  const october = filed(
    '2026-10',
    '2026-11-19',
    { '40': '300000', '43': '0' },
    { carriedForwardIn: '0' }
  );
  const once = { paidTo: 0, more: [['2026-12-10', 3_000_000]] } as Books;
  const b = await beside(t, 'at once', once, october);
  t.deepEqual(b.twin.unpaid, months(11));
  t.match(
    b.it.told[0]?.[1] ?? '',
    /^By the VAT accounts, 300000\.00 is to pay\. By the periods listed here, 0\.00 is to pay, and 2400000\.00 was paid beyond them\./
  );
  t.match(b.it.notes, /but no credit/, 'and it isn’t called a credit');

  // Never paid at all: what is older is said, too.
  const c = await beside(t, 'never', { paidTo: 0 }, JUNE);
  t.deepEqual(c.it.unpaid, months(7));
  t.equal(c.it.told[0]?.[0], 1_800, 'January to June');
  t.end();
});

test('an old credit refunded elsewhere: the amounts are right, and none waits', async (t) => {
  const it = await company(false, { paidTo: 9, credit: true });
  const choice: Any = {
    numbers: BOTH,
    ...filed(
      '2026-09',
      '2026-10-19',
      { '40': '300000', '43': '0' },
      { carriedForwardIn: '0' }
    ),
  };
  const { own } = await it.preview(choice);
  if (own) choice.lastReturn = { ...choice.lastReturn, shown: own };
  const { state } = await it.preview(choice);
  const done = await it.give({ ...choice, state });
  t.equal(done.status, 200, done.error ?? 'given');
  const now = await it.calendar();
  t.deepEqual(now.unpaid, months(10), 'October and November are owed');
  t.equal(now.told[0]?.[0], -700);
  const said = now.told[0]?.[1] ?? '';
  t.match(
    said,
    /^By the VAT accounts, there is a credit of 100000\.00\. By the periods listed here, 600000\.00 is to pay\. .*These amounts can be right.*doesn't let an overdue amount wait/
  );
  t.notOk(/before paying/.test(said));
  t.end();
});

test('books that begin in July, a credit nobody booked: the amounts can be right', async (t) => {
  const it = await company(false, { paidTo: 0, from: 7 });
  const choice: Any = {
    numbers: BOTH,
    ...filed('2026-06', '2026-07-19', { '43': '700000' }),
  };
  const { state } = await it.preview(choice);
  const done = await it.give({ ...choice, state });
  t.equal(done.status, 200, done.error ?? 'given');
  const now = await it.calendar();
  t.deepEqual(now.unpaid, { '2026-09': 200, '2026-10': 300, '2026-11': 300 });
  t.equal(now.told[0]?.[0], 700);
  t.match(
    now.told[0]?.[1] ?? '',
    /^By the VAT accounts, 1500000\.00 is to pay\. By the periods listed here, 800000\.00 is to pay\. .*can be right: the credit in \[43\] of an earlier return may never have been booked on 1331.*doesn't let an overdue amount wait/
  );
  t.end();
});

test('"none was filed" is corrected: [22] isn’t 0 any more', async (t) => {
  const it = await company(false, { paidTo: 0 });
  const give = async (choice: Any) => {
    const { state } = await it.preview(choice);
    const out = await it.give({ ...choice, state });
    t.equal(out.status, 200, out.error ?? 'saved');
  };
  const none = { numbers: BOTH, firstReturn: mm(9) };
  await give(none);
  t.deepEqual(await september(it.fyo), ['0.00', '0.00', true], 'the first');

  // An earlier return is recorded, without the numbers taken back.
  const { lastReturn } = JUNE;
  const recorded = await it.save({ vatFiled: lastReturn });
  t.equal(recorded.status, 200, recorded.error ?? 'recorded');
  t.deepEqual((await september(it.fyo)).slice(0, 2), [null, null], 'not known');
  const undone = await it.save({
    vatFiled: {
      period: '2026-06',
      kind: 'undone',
      record: 1,
    },
  });
  t.equal(undone.status, 200, undone.error ?? 'undone');
  t.equal((await september(it.fyo))[0], '0.00', 'as the owner said');

  // Or with the numbers taken back, and given with the last return.
  await give({ numbers: BOTH, takeBack: true });
  await give({ numbers: BOTH, ...JUNE });
  t.deepEqual(
    await september(it.fyo),
    [null, null, false],
    'nor is VAT before the first return still named'
  );

  // Said again against that record.
  await give({ numbers: BOTH, takeBack: true });
  const out = await it.get(none);
  t.deepEqual([why(out), out.details?.period], ['FILED_BEFORE', '2026-06']);
  t.end();
});

test('the first return is for a period that the company files for', async (t) => {
  const it = await company(false, { paidTo: 0 });
  const saved = await it.save({
    taxFilingFrequency: { stretches: [{ from: '2026-01', months: 3 }] },
  });
  t.equal(saved.status, 200, saved.error ?? 'by the quarter');
  const out = await it.get({ numbers: BOTH, firstReturn: mm(8) });
  t.deepEqual([out.status, why(out)], [422, 'NOT_A_PERIOD']);
  t.ok((await it.preview({ numbers: BOTH, firstReturn: '2026-Q3' })).state);
  t.end();
});

test('teardown', async (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  for (const fyo of opened) await fyo.close();
  t.end();
});
