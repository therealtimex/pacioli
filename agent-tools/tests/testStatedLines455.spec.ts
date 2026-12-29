/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 455: the owner states [37] and [38] of a return that isn't filed. The
 * tax calendar says the same as the page, for that month and the one after it.
 */
import test from 'tape';
import { knexOf } from './dbFailures';
import { NamedFor, sinceStated } from '../vat/namedLines';
import { handleViewRequest } from '../viewHttp';
import { closeAll, TOKEN } from './vatCompany287';
import { save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

type Any = any;
const LATE = '2026-12-10T05:00:00.000Z';
const NOW = '2027-01-08T05:00:00.000Z';
const NOV = '2026-11';
const DEC = '2026-12';
const MONTHS: Any = {
  '2026-08': [410, 110, []],
  '2026-09': [100, 100, []],
  '2026-10': [100, 100, []],
  [NOV]: [100, 15, []],
  [DEC]: [100, 600, []],
};

const state = (
  c: Any,
  period: string,
  lines: Any,
  { asNamed, ...more }: Any = {}
) =>
  at<Any>(NOW, () =>
    save(c, undefined, { vatLines: { period, lines, asNamed }, ...more })
  );
const pageOf = async (c: Any, period: string, more: Any = {}) => {
  const page = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period, ...more })
  );
  const of = (id: string) =>
    Number(page.indicators.find((x: Any) => x.id === id)?.value ?? 0);
  return { page, of, toPay: of('40') };
};
/** By period: to pay, or below zero the credit. */
const calendarOf = async (c: Any) => {
  const { obligations, credits, ties } = await at<Any>(NOW, () =>
    c.read('get_tax_calendar', { asOf: '2027-01-08', horizon: '13weeks' })
  );
  const rowOf = (period: string) =>
    [...obligations, ...credits].find((x: Any) => x.label === `VAT ${period}`);
  return Object.assign((period: string) => Number(rowOf(period)?.amount ?? 0), {
    tie: (ties as Any[]).find((x) => x.queue === 'vn-vat'),
    asks: (period: string): string => (rowOf(period)?.ask ?? []).join(' '),
  });
};
const netOf = async (c: Any, period: string) => {
  const { of } = await pageOf(c, period);
  return of('40') - of('43');
};

for (const line of ['37', '38'])
  for (const isRecorded of [true, false]) {
    const w = `[${line}], ${isRecorded ? 'with' : 'without'} records`;
    test(`stated lines: calendar and page, ${w}`, async (t) => {
      const c = (await begin('old', MONTHS)) as Any;
      if (isRecorded)
        for (const p of ['2026-08', '2026-09', '2026-10'])
          await c.record(p, [0, 300]);
      await c.update();
      await at<Any>(LATE, () =>
        line === '37'
          ? c.sale('2026-08-10', 3, 'Chính')
          : c.bill('2026-08-10', 3)
      );
      const first = await calendarOf(c);
      const page = { nov: await netOf(c, NOV), dec: await netOf(c, DEC) };
      t.equal(first(NOV), page.nov, `${w}: November the same at first`);
      const named = (await pageOf(c, NOV)).page.namedFor ?? [];
      t.deepEqual(
        named.map((x: Any) => x.line),
        isRecorded ? [line] : [],
        `${w}: named for it`
      );
      const other = line === '37' ? '38' : '37';
      for (const [own, more] of [
        ['300000', null],
        ['250000', '40000'],
        ['0', '0'],
      ]) {
        const what = `${w}: ${String(own)}, other ${String(more)}`;
        const got = await state(c, NOV, { [line]: own, [other]: more });
        t.ok(
          got.payload.vatLinesRequest?.changed,
          `${what}: saved ${String(got.payload.error ?? '')}`
        );
        const { of } = await pageOf(c, NOV);
        t.equal(of(line), Number(own), `${what}: in its line`);
        const plus = of('37') - of('38');
        t.equal(of('40') - of('43'), page.nov + plus, `${what}: to pay`);
        const calendar = await calendarOf(c);
        t.equal(calendar(NOV), page.nov + plus, `${what}: the calendar too`);
        const names =
          isRecorded && own !== '300000'
            ? ' Pacioli names 300000.00.'
            : isRecorded || own === '0'
            ? ''
            : ' Pacioli names nothing for it.';
        const says = `With ${String(
          own
        )}.00 in [${line}], as stated by the owner on 8 January 2027.${names}`;
        const asks = calendar.asks(NOV);
        t.ok(asks.includes(says), `${what}: ${says}`);
        t.notOk(
          asks.includes(`named for [${line}]`),
          `${what}: not as missing`
        );
        t.ok(calendar.tie.ties, `${what}: ties to the books`);
        // [22] of the page is from the books until November is recorded.
        t.equal(await netOf(c, DEC), page.dec, `${what}: December's page`);
        t.equal(
          calendar(DEC),
          first(DEC) + (isRecorded ? plus : 0),
          `${what}: December in the calendar goes on from it`
        );
        if (isRecorded && own === '300000')
          t.equal(calendar(DEC), page.dec, `${what}: and is the page's`);
      }
      const claimed = await state(
        c,
        NOV,
        { [line]: '300000' },
        { asNamed: true }
      );
      t.equal(
        claimed.status,
        isRecorded ? 200 : 400,
        `${w}: "as named" only where it is named`
      );
      await state(c, NOV, { '37': null, '38': null });
      t.equal(await netOf(c, NOV), page.nov, `${w}: taken back, as before`);
      const { choices } = (await pageOf(c, NOV)).page;
      t.notOk(
        choices.adjustmentDown ?? choices.adjustmentUp,
        `${w}: and no choice is left`
      );
      t.end();
    });
  }

/** 'Aug 300, Sep 50?': by month, `?` where something isn't decided. */
const named = (by: Record<string, number>, undecided = false): NamedFor[] => [
  {
    line: '38',
    amounts: Object.entries(by).map(([period, x]) => ({
      period,
      amount: String(x),
    })),
    ...(undecided ? { undecided: true as const } : {}),
    stateAs: 'adjustmentUp',
  },
];
const AUG = '2026-08';
const SEP = '2026-09';
for (const [what, then, value, now, since] of [
  ['the same', named({ [AUG]: 300 }), 300, named({ [AUG]: 300 }), null],
  ['less, decided', named({ [AUG]: 300 }), 200, named({ [AUG]: 300 }), null],
  ['more', named({ [AUG]: 300 }), 300, named({ [AUG]: 350 }), 'more 08 50'],
  ['less', named({ [AUG]: 300 }), 300, named({ [AUG]: 250 }), 'less 08 50'],
  [
    'moved',
    named({ [AUG]: 300 }),
    300,
    named({ [SEP]: 300 }),
    'new 09 300, gone 08 300',
  ],
  ['decided since', named({}, true), 300, named({ [AUG]: 300 }), null],
  [
    'decided as other',
    named({}, true),
    200,
    named({ [AUG]: 300 }),
    'new 08 300',
  ],
  ['nothing then, 0', [], 0, named({ [AUG]: 300 }), 'new 08 300'],
  ['known before', named({ [AUG]: 300 }), 350, named({ [AUG]: 350 }), null],
  ['none any more', named({ [AUG]: 300 }), 300, [], 'gone 08 300'],
] as [string, NamedFor[], number, NamedFor[], string | null][])
  test(`stated lines: since then, ${what}`, (t) => {
    const x = sinceStated('38', String(value), then, now);
    const got =
      x &&
      Object.entries(x)
        .flatMap(([kind, its]) =>
          (its as Any[]).map(
            (i) => `${kind} ${i.period.slice(5)} ${Number(i.amount)}`
          )
        )
        .join(', ');
    t.equal(got, since);
    t.equal(sinceStated('37', String(value), then, now), null, 'not of [37]');
    t.end();
  });

test('stated lines: who, when, and what goes before it', async (t) => {
  const c = (await begin('old', MONTHS)) as Any;
  await c.update();
  const no = async (what: string, lines: Any, more: Any = {}, p = NOV) => {
    const { status, payload } = await state(c, p, lines, more);
    t.ok(
      status >= 400,
      `${what}: refused (${status} ${String(payload.error).slice(0, 120)})`
    );
    t.notOk(
      (await pageOf(c, NOV)).page.choices.adjustmentDown,
      `${what}: nothing is saved`
    );
  };
  await no('a Delegate', { '37': '5' }, { approverKind: 'delegate' });
  await no('without a reason', { '37': '5' }, { reason: '' });
  await no('0 without a reason', { '37': '0' }, { reason: '' });
  await no('half a đồng', { '37': '5.5' });
  await no('below zero', { '37': '-5' });
  await no('nothing', {});
  await no('said to be as named', { '37': '5' }, { asNamed: true });
  await no('not over yet', { '37': '5' }, {}, '2027-01');

  await state(c, NOV, { '37': '5000' }, { reason: 'Kế toán' });
  const { page } = await pageOf(c, NOV);
  const { adjustmentDown: x } = page.choices;
  t.equal(x?.from, 'saved', 'the return says that it is saved');
  t.equal(
    x?.says,
    '[37] is 5000.00 đồng, the whole line, as the owner stated it on the VAT return page on 8 January 2027.'
  );
  t.equal(x?.reason, 'Kế toán', 'why');
  t.equal(x?.savedOn, '2027-01-08', 'and when');
  t.notOk(page.choices.adjustmentUp, 'nothing of the other line');
  const given = await pageOf(c, NOV, { adjustmentDown: '7000' });
  t.equal(given.of('37'), 7000, 'a figure in the call goes before it');
  t.equal(
    given.page.choices.adjustmentDown.saved.value,
    '5000.00',
    'and says so'
  );
  t.match(
    given.page.choices.adjustmentDown.says,
    /here is 7000\.00 đồng as given.*page and the tax calendar have 5000\.00/,
    'in words too'
  );
  const again = await state(c, NOV, { '37': '5000' }, { reason: 'Kế toán' });
  t.equal(
    again.payload.vatLinesRequest?.changed,
    false,
    'the same twice: one entry'
  );

  // Signed with another key: named, and not counted.
  await (await knexOf(c.fyo))('ApproverAction')
    .where({ action: 'set_vat_lines' })
    .update({ reason: 'other' });
  const odd = await pageOf(c, NOV);
  t.equal(odd.of('37'), 0, 'an entry that was changed doesn’t count');
  t.ok(odd.page.choices.adjustmentDown?.unchecked, 'but it is named');
  t.ok(
    (await calendarOf(c)).asks(NOV).includes('can’t be checked with today’s'),
    'in the calendar too'
  );
  t.end();
});
/** A record is compared with the books, so its form knows nothing stated. */
test('stated lines: the form for the filed return', async (t) => {
  const c = (await begin('old', MONTHS)) as Any;
  for (const p of ['2026-08', '2026-09', '2026-10'])
    await c.record(p, [0, 300]);
  await c.update();
  await at<Any>(LATE, () => c.sale('2026-08-10', 3, 'Chính'));
  const form = async () => {
    const { payload } = await at<Any>(
      NOW,
      () =>
        handleViewRequest(
          {
            method: 'GET',
            route: 'vat-return',
            query: { period: NOV },
            headers: { authorization: `Bearer ${TOKEN}` },
          } as Any,
          { getFyo: () => c.fyo } as Any
        ) as Any
    );
    const { now, then, difference, record } = payload.vatFiledPage;
    t.ok(now, 'the form has figures');
    return JSON.stringify({ now, then, difference, record });
  };
  const before = await form();
  t.equal(
    (await pageOf(c, NOV)).page.statePage,
    '/#/vat-return?period=2026-11&line37=300000',
    'the way to the page, with what is named and nothing else'
  );
  await state(c, NOV, { '37': '300000', '38': '40000' });
  t.notOk((await pageOf(c, NOV)).page.statePage, 'stated: no link');
  t.equal(await form(), before, 'the same as without it');
  // Half past midnight in Vietnam is still the day before in UTC.
  await at<Any>('2027-01-08T17:30:00.000Z', () =>
    save(c, undefined, {
      ...{ vatLines: { period: NOV, lines: { '37': '300000', '38': '1' } } },
      reason: 'Kế toán',
    })
  );
  const { page: next } = await pageOf(c, NOV);
  t.equal(next.choices.adjustmentUp.savedOn, '2027-01-09', 'the company’s day');
  await at<Any>(LATE, () => c.sale('2026-08-11', 1, 'Chính'));
  const { page: more } = await pageOf(c, NOV);
  t.ok(more.choices.adjustmentDown.since, 'more is named since');
  t.equal(
    more.statePage,
    '/#/vat-return?period=2026-11',
    'the way there again, with no figure filled in'
  );
  await c.record(NOV, [0, 470, 300]);
  const { page, of } = await pageOf(c, NOV);
  t.equal(page.choices.adjustmentDown.from, 'beforeFiled', 'recorded: history');
  t.equal(page.choices.adjustmentDown.value, '300000.00', 'as it was stated');
  t.equal(of('38'), 0, 'and in no figure');
  t.notOk(/as stated/.test((await calendarOf(c)).asks(NOV)), 'nor said there');
  const late = await state(c, NOV, { '37': '1' });
  t.equal(late.status, 400, 'nothing more can be stated');
  t.end();
});
test('close', async (t) => {
  await closeAll();
  t.end();
});
