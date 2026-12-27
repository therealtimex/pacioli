/**
 * Issue 109 (task vn11): the CIT rate the year before points to (Decree
 * 320/2025 Art. 11): a warning on get_cit_return, by the year before's total
 * revenue, never a figure. Each case is a company of its own on synthetic
 * books (rule 9); amounts in đồng.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Fyo } from 'fyo';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { citRateCheck } from '../tools/citRateCheck';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const BN = 1_000_000_000;
const opened: Fyo[] = [];
let seq = 0;

/** One entry a month in `months`, 1,000 đồng of cost each. */
async function company(
  o: {
    organizationType?: string;
    months?: number[];
    /** [date, account number, amount]: income from the bank. */
    income?: [string, string, number][];
    related?: { since?: string; until?: string };
  } = {}
) {
  const fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: `Rate sample ${++seq}`,
      bankName: 'Sample bank',
      country: 'Vietnam',
      currency: 'VND',
      organizationType: o.organizationType ?? 'tt133',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup'],
  })) as Any[];
  const acc = (n: string) =>
    accounts.find((a) => !a.isGroup && String(a.accountNumber).startsWith(n))
      .name as string;
  const entry = async (
    date: string,
    debit: string,
    credit: string,
    amount: number,
    entryType = 'Journal Entry'
  ) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      date: parseCalendarDate(date),
      entryType,
      accounts: [
        { account: acc(debit), debit: fyo.pesa(amount) },
        { account: acc(credit), credit: fyo.pesa(amount) },
      ],
    } as DocValueMap);
    await doc.sync();
    await doc.submit();
  };
  for (const m of o.months ?? [])
    await entry(`2025-${String(m).padStart(2, '0')}-15`, '642', '1111', 1000);
  for (const [date, n, amount] of o.income ?? [])
    await entry(date, '1111', n, amount);
  if (o.related)
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: 'Parent (sample)',
        role: 'Both',
        relatedParty: 'a',
        ...(o.related.since
          ? { relatedSince: parseCalendarDate(o.related.since) }
          : {}),
        ...(o.related.until
          ? { relatedUntil: parseCalendarDate(o.related.until) }
          : {}),
      } as DocValueMap)
      .sync();
  const read = async (rate?: string) =>
    (
      await invokeAgentTool(fyo, 'get_cit_return', {
        year: 2026,
        ...(rate === undefined ? {} : { rate }),
      })
    ).result as Any;
  return { fyo, read, entry };
}
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const said = (r: Any) => {
  const i = r.issues.find((x: Any) => x.code === 'CIT_RATE_CHECK');
  return i ? [i.why, i.pointsTo, i.stated] : null;
};
const asks = (r: Any) =>
  r.issues.some((x: Any) => x.code === 'CIT_RATE_RELATED_COMPANY');
const rateOf = (r: Any) => {
  const v = (id: string) => r.indicators.find((i: Any) => i.id === id)?.value;
  return Number(v('C8')) > 0 ? v('C8a') : v('C7a');
};

test('by the year before, all three kinds of revenue, and never a figure', async (t) => {
  // 1.5 + 1 + 0.5 billion in 2025: 3 exactly, with none of it enough alone
  // to say so; 2026's own 80 billion doesn't matter.
  const c = await company({
    months: ALL,
    income: [
      ['2025-03-01', '511', 1.5 * BN],
      ['2025-06-01', '515', BN],
      ['2025-09-01', '711', 0.5 * BN],
      ['2026-03-01', '511', 80 * BN],
    ],
  });
  const at3 = await c.read();
  t.deepEqual(said(at3), ['lower', 15, null], 'exactly 3 billion: 15%');
  t.equal(at3.rateCheck.priorYearTotal, '3000000000');
  t.equal(
    rateOf(at3),
    20,
    'the tax stays at 20%: a company that grew past 50 billion this year may still have the lower rate'
  );
  t.deepEqual(said(await c.read('15')), null, 'the one it points to: not said');
  t.deepEqual(
    said(await c.read('17')),
    ['differs', 15, 17],
    '17% given: said, and it points to 15%'
  );
  t.deepEqual(said(await c.read('10')), null, 'another rate (an incentive)');
  t.equal(asks(at3), false, 'no related party: not asked');

  await c.entry('2025-10-01', '1111', '711', 1);
  const over3 = await c.read();
  t.deepEqual(said(over3), ['lower', 17, null], 'one đồng more: 17%');
  const low = await c.read('15');
  t.deepEqual(said(low), ['differs', 17, 15], '15% given is too low');
  t.equal(rateOf(low), 15, 'and the figure is as the owner gave it');

  await c.entry('2025-10-02', '1111', '511', 47 * BN - 1);
  t.deepEqual(said(await c.read()), ['lower', 17, null], 'exactly 50 billion');
  await c.entry('2025-10-03', '1111', '515', 1);
  t.deepEqual(said(await c.read()), null, 'one đồng more: 20%, not said');
  t.deepEqual(said(await c.read('17')), ['differs', 20, 17]);
});

test('a company that shrank: over 50 billion the year before, little this year', async (t) => {
  const c = await company({
    organizationType: 'tt99',
    months: ALL,
    income: [
      ['2025-03-01', '511', 49 * BN],
      ['2025-03-02', '515', 2 * BN],
      ['2026-03-01', '511', BN],
    ],
  });
  const r = await c.read();
  t.deepEqual(said(r), null, 'no lower rate, though this year is under 3');
  t.equal(r.rateCheck.priorYearTotal, '51000000000', 'B02-DN 10 + 22 + 31');
  t.equal(r.rateCheck.pointsTo, 20);
});

test('nothing booked the year before: it can’t tell; a balance carried in isn’t a year', async (t) => {
  const c = await company({ income: [['2026-03-01', '511', BN]] });
  await c.entry('2025-12-31', '1111', '4111', BN, 'Opening Entry');
  const r = await c.read();
  t.deepEqual(said(r), ['nothingBooked', null, null]);
  t.equal(r.rateCheck.pointsTo, null);
  t.equal(rateOf(r), 20);
  t.deepEqual(said(await c.read('15')), ['nothingBooked', null, 15]);
  t.deepEqual(said(await c.read('20')), null, '20% given: nothing to warn of');
});

test('only some months of it: it can’t tell, unless what is there is already over', async (t) => {
  const c = await company({
    months: ALL.slice(0, 11),
    income: [['2025-03-01', '511', BN]],
  });
  const r = await c.read();
  t.deepEqual(said(r), ['someMonths', null, null], '11 of 12 months');
  t.equal(r.rateCheck.monthsBooked.length, 11);
  t.ok(
    r.issues
      .find((x: Any) => x.code === 'CIT_RATE_CHECK')
      .message.includes('counts as a whole month (Art. 11(4)(a))'),
    'the month founded, merged or split is a whole month'
  );
  t.deepEqual(said(await c.read('15')), ['someMonths', null, 15]);
  await c.entry('2025-03-02', '1111', '511', 4 * BN);
  t.deepEqual(
    said(await c.read('15')),
    ['differs', 17, 15],
    '5 billion in 11 months: 15% is too low whatever December was'
  );
  t.deepEqual(said(await c.read('17')), ['someMonths', null, 17]);
  await c.entry('2025-03-03', '1111', '511', 46 * BN);
  t.deepEqual(said(await c.read()), null, '51 billion: 20% already');
  t.deepEqual(said(await c.read('17')), ['differs', 20, 17]);
});

test('a closing entry isn’t a month of business', async (t) => {
  const c = await company({ months: ALL.slice(0, 11) });
  await c.entry('2025-12-31', '911', '642', 11_000, CLOSING_ENTRY_TYPE);
  const r = await c.read();
  t.deepEqual(said(r), ['someMonths', null, null]);
  t.equal(r.rateCheck.monthsBooked.length, 11, 'December only closes');
});

test('a related party in the year: the owner is asked, whatever the rate; no figure moves', async (t) => {
  const c = await company({
    months: ALL,
    income: [
      ['2025-03-01', '511', BN],
      ['2026-03-01', '511', BN],
    ],
    related: { since: '2026-12-31' },
  });
  for (const rate of [undefined, '15', '20']) {
    const r = await c.read(rate);
    t.ok(asks(r), `asked at ${rate ?? 'none'}`);
    t.equal(rateOf(r), Number(rate ?? 20));
  }
  const before = await company({
    months: ALL,
    income: [['2025-03-01', '511', BN]],
    related: { until: '2025-12-31' },
  });
  t.notOk(asks(await before.read()), 'related only until the year before');
});

test('a cooperative: the same two rates, and its own rules if it farms; no figure moves', async (t) => {
  const own = (r: Any) =>
    r.issues.some((x: Any) => x.code === 'CIT_RATE_COOPERATIVE');
  const o = {
    months: ALL,
    income: [
      ['2025-03-01', '511', 2 * BN],
      ['2026-03-01', '511', BN],
    ] as [string, string, number][],
  };
  const c = await company({ ...o, organizationType: 'cooperative' });
  for (const rate of [undefined, '15', '20']) {
    const r = await c.read(rate);
    t.ok(own(r), `said at ${rate ?? 'none'}`);
    t.equal(rateOf(r), Number(rate ?? 20));
  }
  t.deepEqual(said(await c.read()), ['lower', 15, null], 'Art. 2(1)(d)');
  t.notOk(own(await c.read('10')), 'at 10% it is already answered');
  const firm = await company(o);
  t.notOk(own(await firm.read()), 'not to a company');
  // Issue 270: C2, beside the line, with no figure.
  const c2 = (r: Any) => r.notFilled.find((n: Any) => n.id === 'C2');
  const whole = await c.read();
  const said270 = c2(whole);
  t.equal(
    said270.note,
    'Income put into the indivisible fund is exempt (Decree 320/2025, Art. 4(12)). Pacioli doesn’t fill it in. Ask your accountant.',
    'a cooperative: its fund’s income is exempt'
  );
  t.equal(said270.value, null, 'no figure');
  t.deepEqual(
    whole.notFilled.filter((n: Any) => n.note).map((n: Any) => n.id),
    ['C2'],
    'on that line only'
  );
  t.notOk('note' in c2(await firm.read()), 'nothing to a company');
});

test('exchange differences left out of the year before: it can’t tell', async (t) => {
  const c = await company({ months: ALL });
  const check = async (stated: number | null) =>
    said(
      await citRateCheck(c.fyo, 2026, {
        stated,
        related: false,
        cooperative: false,
        prior: {
          priorYear: 2025,
          priorYearRevenue: { total: String(60 * BN) },
          sourceIncomplete: true,
        },
      })
    );
  t.deepEqual(await check(null), ['leftOut', null, null]);
  t.deepEqual(await check(17), ['leftOut', null, 17]);
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
