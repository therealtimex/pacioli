/**
 * Issue 455: an amount named for [37] or [38] is in no figure of the return
 * until it is stated: said beside those lines, and in the tax calendar.
 */
import test, { Test } from 'tape';
import { namedAsks, namedLines } from '../vat/namedLines';
import { parseUnits, ZERO } from '../decimal';
import { handleApprovalsRequest } from '../approverHttp';
import { unclearIssues } from '../vat/filedIssues';
import { restSaid } from '../vat/importVatReturn';
import { company, MONTHLY } from './carCompany381';
import { closeAll, TOKEN } from './vatCompany287';
import { file, save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const LATE = '2026-12-10T05:00:00.000Z';
const JANUARY = '2027-01-08T05:00:00.000Z';
const IN_37 = { '40': '315000', '43': '0', '37': '300000' };
const SHOWN = { '40': '315000', '43': '0' };
type Months = Parameters<typeof begin>[1];
/**
 * August's credit of 300 goes on from month to month; in thousands. November
 * is 85 below zero by itself, and has a sale of 400 more unless it is left out.
 */
const CREDIT: Months = {
  '2026-08': [410, 110, []],
  '2026-09': [100, 100, []],
  '2026-10': [100, 100, []],
  '2026-11': [100, 400, []],
};
/** August has 280 to pay. */
const TAX: Months = { ...CREDIT, '2026-08': [130, 410, []] };
TAX['2026-09'] = [100, 200, []];
TAX['2026-10'] = [100, 200, []];
const CREDITS = {
  '2026-08': [0, 300],
  '2026-09': [0, 300],
  '2026-10': [0, 300],
};
const TAXES = { '2026-08': [280, 0], '2026-09': [100, 0], '2026-10': [100, 0] };

interface Case {
  months: Months;
  filed: Record<string, number[]>;
  /** Without November's sale it ends with a credit. */
  isCredit?: true;
  late: (c: Any) => Promise<unknown>;
  /** By hand: what the notices name for each line, in đồng. */
  named: { [line in Line]?: string };
  /** [40] and [43] as they are, and with the lines stated. */
  now: [string, string];
  stated: [string, string];
}
const BOTH = async (c: Any) => {
  await c.sale('2026-08-10', 3, 'Chính');
  await c.bill('2026-09-10', 0.5, 'Chính');
};
const CASES: Record<string, Case> = {
  'a credit that was too high': {
    ...{ months: CREDIT, filed: CREDITS },
    late: (c) => c.sale('2026-08-10', 3, 'Chính'),
    named: { 37: '300000.00' },
    now: ['15000.00', '0.00'],
    stated: ['315000.00', '0.00'],
  },
  'a credit that was too high, and one now': {
    ...{ months: CREDIT, filed: CREDITS, isCredit: true },
    late: (c) => c.sale('2026-08-10', 3, 'Chính'),
    named: { 37: '300000.00' },
    now: ['0.00', '385000.00'],
    stated: ['0.00', '85000.00'],
  },
  'a bill entered late': {
    ...{ months: TAX, filed: TAXES },
    late: (c) => c.bill('2026-08-10', 0.5, 'Chính'),
    named: { 38: '50000.00' },
    now: ['315000.00', '0.00'],
    stated: ['265000.00', '0.00'],
  },
  'both lines': {
    ...{ months: CREDIT, filed: CREDITS, late: BOTH },
    named: { 37: '300000.00', 38: '50000.00' },
    now: ['15000.00', '0.00'],
    stated: ['265000.00', '0.00'],
  },
  // That goes on a supplementary return, so nothing is for [37].
  'a tax that was too low': {
    ...{ months: TAX, filed: TAXES },
    late: (c) => c.sale('2026-08-10', 3, 'Chính'),
    named: {},
    now: ['315000.00', '0.00'],
    stated: ['315000.00', '0.00'],
  },
};
type Line = '37' | '38';
const FIELD: Record<Line, string> = {
  '37': 'adjustmentDown',
  '38': 'adjustmentUp',
};

const read = (c: Any, more = {}) =>
  at<Any>(LATE, () => c.read('get_vat_return', { period: '2026-11', ...more }));
const lineOf = (r: Any, id: string) =>
  r.indicators.find((x: Any) => x.id === id).value;
const dueIn = async (c: Any) => {
  const { obligations, credits } = await at<Any>(LATE, () =>
    c.read('get_tax_calendar', { asOf: '2026-12-10', horizon: '13weeks' })
  );
  return [...obligations, ...(credits ?? [])].find(
    (x: Any) => x.label === 'VAT 2026-11'
  );
};
const notIn = (r: Any) => r.notFilled.map((x: Any) => x.ids[0]);

async function check(t: Test, x: Case) {
  const c = (await begin('old', x.months)) as Any;
  for (const [period, f] of Object.entries(x.filed)) await c.record(period, f);
  await c.update();
  await at(LATE, () => x.late(c));
  if (!x.isCredit) await at(LATE, () => c.sale('2026-11-10', 4, 'Chính'));
  const r = await read(c);
  const lines = Object.keys(x.named) as Line[];
  t.deepEqual(
    Object.fromEntries(
      (r.namedFor ?? []).map((n: Any) => [
        n.line,
        n.amounts.map((a: Any) => a.amount).join('+'),
      ])
    ),
    x.named,
    'named by line'
  );
  t.deepEqual([lineOf(r, '40'), lineOf(r, '43')], x.now, 'figures as before');
  t.deepEqual([lineOf(r, '37'), lineOf(r, '38')], ['0.00', '0.00'], '37, 38');
  for (const line of ['37', '38'] as const)
    t.equal(notIn(r).includes(line), !(line in x.named), `[${line}] is 0`);

  const due = await dueIn(c);
  const asks = (due?.ask ?? []).join(' ');
  t.equal(/This is without/.test(asks), lines.length > 0, 'the calendar');
  t.notOk(/one return only/.test(asks), 'one open return: once');
  for (const line of lines)
    t.ok(asks.includes(`${x.named[line]} named for [${line}] of the`), line);
  const [v40, v43] = x.now;
  t.equal(due.amount, v43 === '0.00' ? v40 : `-${v43}`, 'its amount stays');

  const given = Object.fromEntries(lines.map((l) => [FIELD[l], x.named[l]]));
  const all = await read(c, given);
  t.deepEqual([lineOf(all, '40'), lineOf(all, '43')], x.stated, 'stated');
  t.notOk(all.namedFor, 'and nothing is said of a line that is stated');
  if (lines.length > 1) {
    const one = await read(c, { adjustmentDown: x.named['37'] });
    t.deepEqual(
      one.namedFor.map((n: Any) => n.line),
      ['38'],
      'one is stated'
    );
  }
  await c.record(
    '2026-11',
    x.stated.map((n) => Number(n) / 1000)
  );
  t.notOk((await read(c)).namedFor, 'nor on a return that is filed');
}

for (const [name, x] of Object.entries(CASES))
  test(`455: ${name}`, async (t) => {
    await check(t, x);
    t.end();
  });

test('455: two open returns name the same amount', async (t) => {
  const { months, filed } = CASES['a credit that was too high'];
  const c = (await begin('old', months)) as Any;
  for (const [period, f] of Object.entries(filed)) await c.record(period, f);
  await c.update();
  await at(LATE, () => c.sale('2026-08-10', 3, 'Chính'));
  await at(LATE, () => c.sale('2026-11-10', 4, 'Chính'));
  await at(JANUARY, () => c.sale('2026-12-10', 1, 'Chính'));
  const rows = await at<Any>(JANUARY, async () => {
    const { obligations } = await c.read('get_tax_calendar', {
      ...{ asOf: '2027-01-08', horizon: '13weeks' },
    });
    return obligations.filter((x: Any) => /^VAT 2026-1[12]$/.test(x.label));
  });
  t.equal(rows.length, 2, 'November and December');
  t.deepEqual(
    rows[0].ask[0],
    'This is without 300000.00 named for [37] of the return. Show it to your accountant before you file and pay.',
    'November gets it'
  );
  // December's own page has it in [22], from the books, and names nothing.
  t.deepEqual(
    rows[1].ask,
    [
      'First file the return for 2026-11 and record it as it was filed: what is named for [37] there goes on that return, not on this one too. Is it filed already, without that? Record it and look here again. This amount can change then.',
    ],
    'December doesn’t'
  );
  const december = await at<Any>(JANUARY, () =>
    c.read('get_vat_return', { period: '2026-12' })
  );
  t.notOk(december.namedFor, 'as its page');
  // With one of them filed with it, nothing is left to name.
  await at(JANUARY, () =>
    c.record('2026-11', [315, 0], { figures: IN_37, shown: SHOWN })
  );
  const left = await at<Any>(JANUARY, () =>
    c.read('get_tax_calendar', { asOf: '2027-01-08', horizon: '13weeks' })
  );
  t.notOk(/named for \[37\]/.test(JSON.stringify(left)), 'then of none');
  t.end();
});

test('455: a filed return between open ones', async (t) => {
  // August and October are filed, September isn't recorded.
  const FIRST =
    'First file the return for 2026-09 and record it as it was filed: what is named for [LINE] there goes on that return, not on this one too. Is it filed already, without that? Record it and look here again. This amount can change then.';
  const without = (amount: string, line: string) =>
    `This is without ${amount}000000.00 named for [${line}] of the return. Show it to your accountant before you file and pay.`;
  for (const line of ['37', '38']) {
    const c = (await company(MONTHLY)) as Any;
    await c.buy([[9000, 1, '6422']], '2026-08-05');
    await file(c, '2026-08', { '40': 0, '43': 900 });
    await file(c, '2026-10', { '40': 0, '43': 900 });
    for (const [vat, month] of [
      [20, '2026-08'],
      [40, '2026-10'],
    ] as const)
      if (line === '37') await c.sell(vat, `${month}-20`);
      else await c.buy([[vat * 10, 1, '6422']], `${month}-20`);
    await c.sell(30, '2026-11-10');
    await c.sell(40, '2026-12-10');
    const { ask } = await c.calendar('2027-01-10');
    const first = FIRST.replace('LINE', line);
    t.deepEqual(ask('2026-09'), [without('20', line)], 'the first one');
    t.deepEqual(ask('2026-11'), [without('40', line), first], 'one more');
    t.deepEqual(ask('2026-12'), [first], 'and neither a second time');
  }
  t.end();
});

test('455: the same VAT in two sentences counts once', async (t) => {
  // An older version filed August without the 11 on 33311-01.
  const c = (await begin('old', {
    '2026-08': [360, 100, [11]],
    '2026-09': [240, 10, []],
    '2026-10': [380, 80, []],
  })) as Any;
  await c.record('2026-08', [0, 260]);
  await c.record('2026-10', [0, 790]);
  await c.update();
  const shown = await at<Any>(LATE, () =>
    c.read('get_vat_return', { period: '2026-11' })
  );
  const value = (id: string) =>
    Number(shown.indicators.find((x: Any) => x.id === id).value) / 1000;
  await at(LATE, () =>
    c.record('2026-11', [value('40'), value('43')], { in22: value('22') })
  );
  const ret = await at<Any>(JANUARY, () =>
    c.read('get_vat_return', { period: '2026-12' })
  );
  const words = ret.issues.find((x: Any) => x.code === 'FILED_LATER').message;
  t.match(words, /is without 11000\.00/, 'said as a sale below 33311');
  t.match(words, /Pacioli named 11000\.00 for \[37\]/, 'and as named before');
  t.deepEqual(
    ret.namedFor.map((x: Any) => [x.line, x.amounts]),
    [['37', [{ period: '2026-08', amount: '11000.00' }]]],
    'but it is one 11'
  );
  t.end();
});

test('455: from the notices to the calendar', (t) => {
  const on = (line: '37' | '38', period?: string, amount?: string) => ({
    code: 'FILED_LATER',
    say: [{ on: { line, period, amount } }, {}],
  });
  const car = (stated37: string | null) => ({
    code: 'CAR_LIMIT_IN_37',
    ...{ amount: '40000000.00', period: '2026-11', stated37 },
  });
  t.deepEqual(
    namedLines([
      on('38', '2026-09', '20.00'),
      on('37', '2026-09', '5.00'),
      on('37', '2026-08', '1.50'),
      on('37', '2026-09', '2.00'),
      on('38'),
      car(null),
      { code: 'NO_SENTENCES' },
    ]),
    [
      {
        line: '37',
        amounts: [
          { period: '2026-08', amount: '1.50' },
          { period: '2026-09', amount: '7.00' },
          { period: '2026-11', amount: '40000000.00' },
        ],
        stateAs: 'adjustmentDown',
      },
      {
        line: '38',
        amounts: [{ period: '2026-09', amount: '20.00' }],
        undecided: true,
        stateAs: 'adjustmentUp',
      },
    ],
    'by line and period, neither less the other'
  );
  t.deepEqual(namedLines([car('40000000.00')]), [], 'a car that is stated');
  t.deepEqual(
    namedAsks(namedLines([on('37', '2026-08', '1.50'), on('38')])),
    [
      'This is without 1.50 named for [37] of the return. Show it to your accountant before you file and pay.',
      'Something for [38] of the return isn’t decided yet: see the notices on the return’s page.',
    ],
    'the calendar’s words'
  );
  t.end();
});

test('455: [22] that was wrong, and an import that a return can have', (t) => {
  const units = (x: number) => parseUnits(x) ?? ZERO;
  for (const [shown, filed, line] of [
    [320, 230, '37'],
    [230, 320, '38'],
  ] as const) {
    const its = (more: Any) =>
      namedLines(
        unclearIssues({
          vat: [],
          in22: [
            {
              ...{ of: 'in22/2026-08', period: '2026-08', isWrong: true },
              ...{ shown: units(shown), filed: units(filed), ...more },
            },
          ],
        } as Any) as Any
      ).map((x) => [x.line, ...x.amounts.map((a) => Number(a.amount))]);
    const one = its({});
    t.equal(one.length, 1);
    t.equal(one[0][0], line, 'all of it on its line');
    t.ok(Number(one[0][1]) > 0);
    const part = its({ toPay: units(70), inLine: units(20) });
    t.equal(part[0][0], line, 'and the rest beside tax to pay');
    t.equal(Number(part[0][1]) * 9, Number(one[0][1]) * 2, '20 of 90');
    t.deepEqual(its({ toPay: units(90) }), [], 'nothing left for the line');
  }
  const rest = { all: units(30), had: units(10), open: units(20) };
  t.deepEqual(
    namedLines([
      { say: restSaid('favour', { period: '2026-08', ...rest }) },
      { say: restSaid('against', { period: '2026-08', ...rest }) },
    ]).map((x) => [x.line, x.amounts, x.undecided]),
    [
      ['37', [], true],
      ['38', [], true],
    ],
    'a filed return can have it: no amount'
  );
  t.end();
});

test('455: one document on two returns, beside a higher figure', async (t) => {
  const M = 1e6;
  for (const line of ['37', '38'] as const) {
    const c = (await company(MONTHLY)) as Any;
    const s = line === '38' ? 1 : -1;
    const other = line === '38' ? '37' : '38';
    await c.buy([[1000, 1, '6422']], '2026-07-02');
    await file(c, '2026-07', { '40': 0, '43': 100 });
    if (s > 0) await c.buy([[30, 1, '6422']], '2026-07-10');
    else await c.sell(3, '2026-07-10');
    const no = { '40': 0, '37': 0, '38': 0 };
    await file(c, '2026-08', { ...no, '43': 100 + 3 * s, [line]: 3 });
    const more = { [line]: 3, [other]: 7 };
    await file(c, '2026-09', { ...no, '43': 100 - s, ...more });
    const d = (await c.read('2026-10')).ret.lateDocuments[0];
    const answer = { of: d.of, period: d.period, way: d.way, vat: `${3 * M}` };
    const { status } = (await handleApprovalsRequest(
      {
        ...{ method: 'POST', action: 'settings', query: {} },
        body: {
          vatAnswered: {
            ...{ period: '2026-09', record: 3 },
            answers: { [line]: [answer] },
          },
          ...{ approverId: 'Chủ', approverKind: 'human', reason: 'test' },
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
    t.equal(status, 200);
    const { ret } = await c.read('2026-10');
    // Deducted twice in [38]: it is put right in [37], and the other way.
    const said = ret.issues.find((x: Any) => x.code === 'FILED_LATER').message;
    t.match(said, /was d(eclared|educted) twice/);
    const named = ret.namedFor.find((x: Any) => x.line === other);
    t.ok(named?.undecided, `and beside [${other}]`);
    // The owner states just that. It is from the books, so nothing is missing.
    for (const [vat, words] of [
      [3, false],
      [0, false],
    ] as const) {
      const lines = { '37': null, '38': null, [other]: `${vat * M}` };
      const saved = (await save(c as Any, undefined, {
        vatLines: { period: '2026-10', lines },
      })) as Any;
      t.equal(saved.status, 200, String(saved.payload?.error ?? 'saved'));
      const after = (await c.read('2026-11')).ret;
      const its = after.issues.find((x: Any) => x.code === 'STATED_NOT_IN_22');
      t.equal(!!its, words, `[${other}] ${vat}, and it isn’t decided`);
    }
  }
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
