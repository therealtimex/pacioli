/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 470: the owner answers that a journal entry with a changed VND rate, or
 * a cancelled one, needs nothing more; and what opens the question again.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { nextActionId, recordApproverAction } from '../selfApproval';
import { reviewIn } from '../vat/entryReviews';
import { ratesInCalendar } from '../vat/filedRates';
import { vatFiledPage } from '../vat/setVatFiled';
import { ratesAfterReturn } from '../tools/vatReturn';
import { closeAll as closeDollars } from './taxCalendar393Kit';
import { closeAll, TOKEN } from './vatCompany287';
import { file, fileSaid, save } from './vatFiled403';
import { at } from './vatReturnMoment';
import { DECEMBER, EntryFiled, entryFiled } from './vndRateFiled470Kit';

type Any = any;
const day = (d: string) => `2026-${d}T03:00:00.000Z`;
const WHY = 'Compared with the filed return.';

/** What the page asks of August's entry, and an answer as the page sends it. */
function ownerOf(x: EntryFiled) {
  const { fyo } = x.c;
  const of = `JournalEntry/${x.entry}`;
  const entry = async (when = DECEMBER): Promise<Any> =>
    at(when, async () =>
      ((await vatFiledPage(fyo, '2026-08')) as Any).entries?.find(
        (y: Any) => y.of === of
      )
    );
  const post = async (vatAnswered: Any, more: Any = {}, key = TOKEN) =>
    (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vatAnswered,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: WHY,
          ...more,
        },
        headers: key ? { authorization: `Bearer ${key}` } : {},
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
  const body = async (say: string, more: Any = {}) => ({
    period: '2026-08',
    reviewed: {
      ...{ of, say, nothingToDo: true },
      shown: (await entry())?.shown ?? 'x'.repeat(64),
      ...more,
    },
  });
  const answer = async (say: string, when = day('11-10')) => {
    const its = await body(say);
    x.ok(await at(when, () => post(its)));
  };
  /** Asked on its own page, on a later one, at Month end and in the calendar. */
  const asks = async () =>
    at(DECEMBER, async () => {
      const issue = async (period: string) =>
        (
          (await invokeAgentTool(fyo, 'get_vat_return', { period }))
            .result as Any
        ).issues.some((i: Any) => i.code === 'VND_RATE_CHANGED');
      const its = [
        await issue('2026-08'),
        await issue('2026-11'),
        (await ratesAfterReturn(fyo, '2026-11-30')).length > 0,
      ];
      const page = await entry();
      const isAsked = !!page && !page.answer;
      return its.every((y) => y === isAsked) ? isAsked : its;
    });
  const again = (kind: string, when: string, more: Any = {}, dong = 1.5) =>
    at(day(when), async () => {
      const page = (await vatFiledPage(fyo, '2026-08')) as Any;
      x.ok(
        await fileSaid(
          x.c,
          '2026-08',
          { '24a': 0, '40': dong, '43': 0 },
          { kind, record: page.record.record, ...more }
        )
      );
    });
  const undo = (period: string, when: string) =>
    at(day(when), async () => {
      const page = (await vatFiledPage(fyo, period)) as Any;
      const record = page.record.record;
      x.ok(await save(x.c, { period, kind: 'undone', record }));
    });
  /** Another answer on September's [37], or none. */
  const later = (vat: number | null, when: string) =>
    at(day(when), async () => {
      const page = (await vatFiledPage(fyo, '2026-09')) as Any;
      const all = Number(page.record.figures['37']);
      const part = { period: '', way: 'against' };
      const its = [
        { ...part, of: x.of, period: '2026-08', vat: String(vat) },
        { ...part, of: 'else', vat: String(all - Number(vat)) },
      ].filter((y) => Number(y.vat) > 0);
      x.ok(
        await post({
          ...{ period: '2026-09', record: page.record.record },
          answers: { '37': vat === null ? null : its },
        })
      );
    });
  return { of, entry, post, body, answer, asks, again, undo, later };
}
type Owner = ReturnType<typeof ownerOf>;
const start = async (t: test.Test, lines: Any = 'sale') => {
  const x = await entryFiled(t, lines);
  return { x, o: ownerOf(x) };
};

for (const say of ['never', 'checked'])
  test(`issue 470: "${say}" ends the question everywhere, and changes no figure`, async (t) => {
    const { x, o } = await start(t);
    const figures = () =>
      at(DECEMBER, async () => {
        const read = async (period: string) => {
          const { result } = await invokeAgentTool(x.c.fyo, 'get_vat_return', {
            period,
          });
          const { indicators, filed, entriesAnswered } = result as Any;
          return [{ indicators, filed }, entriesAnswered] as const;
        };
        return [await read('2026-08'), await read('2026-11')];
      });
    t.equal(await o.asks(), true, 'asked first');
    const asked = await o.entry();
    t.deepEqual([asked.canNever, asked.on], [true, []]);
    t.match(asked.say[0].words.en, /include the VAT from \{entry\}/);
    const before = await figures();
    await o.answer(say);
    t.equal(await o.asks(), false, 'no more');
    const { answer } = await o.entry();
    t.deepEqual([answer.say, answer.by, answer.reason], [say, 'Chủ', WHY]);
    t.equal(answer.at?.slice(0, 10), '2026-11-10', 'and when');
    const after = await figures();
    t.deepEqual(
      after.map((y) => y[0]),
      before.map((y) => y[0]),
      'the returns are as they were'
    );
    t.equal(before[0][1], undefined);
    t.equal(after[0][1]?.[0].answer.say, say, 'an agent can read it');
    const [row] = (await x.c.fyo.db.getAllRaw('ApproverAction', {
      fields: ['detail'],
      filters: { action: 'answer_vat_filed' },
    })) as Any[];
    const { answered } = JSON.parse(row.detail) as Any;
    const { rate, ...rest } = answered.reviewed;
    t.ok(rate > 0, 'the number of its last rate');
    t.deepEqual(
      [answered.period, rest],
      ['2026-08', { of: o.of, period: '2026-08', say, cancelled: false }],
      'and nothing that the page could say otherwise'
    );
    await o.answer('open', day('11-12'));
    t.equal(await o.asks(), true, 'taken back');
    await o.answer(say, day('11-13'));
    t.equal(await o.asks(), false, 'and answered once more');
    t.end();
  });

type Both = { x: EntryFiled; o: Owner };
type Act = (y: Both) => Promise<unknown>;
/**
 * What ends an answer, and that it stays ended when that is undone. A return
 * recorded since then has the new rate: with it there is nothing to ask.
 */
for (const [what, change, asked, undone] of [
  [
    'another rate',
    ({ x }) => x.rateOn('2026-11-15', '28000'),
    true,
    ({ x }) => x.rateOn('2026-11-16', '27000'),
  ],
  [
    'a supplementary return with the same totals',
    ({ o }) => o.again('supplementary', '11-15', { filedOn: '2026-11-15' }),
    false,
    ({ o }) => o.undo('2026-08', '11-16'),
  ],
  [
    'a figure is corrected',
    ({ o }) => o.again('corrected', '11-15', {}, 1.6),
    true,
    ({ o }) => o.again('corrected', '11-16', {}, 1.5),
  ],
] as [string, Act, boolean, Act][])
  test(`issue 470: an answer on an entry ends for good: ${what}`, async (t) => {
    const y = await start(t);
    await y.o.answer('checked');
    t.equal(await y.o.asks(), false);
    await change(y);
    t.equal(await y.o.asks(), asked, 'since then');
    t.notOk((await y.o.entry())?.answer, 'without the old answer');
    await undone(y);
    t.equal(await y.o.asks(), true, 'and also once it is as before');
    await y.o.answer('checked', day('11-20'));
    t.equal(await y.o.asks(), false, 'until the owner answers again');
    t.end();
  });

test('issue 470: a record of the month is taken back: the answer goes with it', async (t) => {
  const y = await start(t);
  await y.x.rateOn('2026-10-01', '25000');
  await y.o.again('supplementary', '10-02', { filedOn: '2026-10-02' });
  await y.x.rateOn('2026-10-03', '28000');
  await y.o.answer('checked');
  t.equal(await y.o.asks(), false);
  await y.o.undo('2026-08', '11-15');
  t.equal(await y.o.asks(), true, 'the return before it is another one');
  t.end();
});

for (const [what, change] of [
  ['September is taken back', ({ o }) => o.undo('2026-09', '11-16')],
  ['it is said to be for something else', ({ o }) => o.later(0, '11-16')],
  [
    'it is corrected to have nothing for it',
    ({ x }) => x.record('2026-11-16', '2026-09', null, 'corrected'),
  ],
] as [string, Act][])
  test(`issue 470: a later return gets an amount for the entry, then ${what}: asked again`, async (t) => {
    const y = await start(t);
    await y.o.answer('never');
    await y.x.record('2026-11-15', '2026-09', 20000);
    t.equal(await y.o.entry(), undefined, 'that return is the answer now');
    await change(y);
    t.equal(await y.o.asks(), true, 'the old answer doesn’t come back');
    t.end();
  });

for (const [what, change] of [
  [
    'only the day of the return is corrected',
    ({ o }) => o.again('corrected', '11-15', { filedOn: '2026-09-21' }),
  ],
  [
    'a later return without it is recorded, and taken back',
    async ({ x, o }) => {
      await x.record('2026-11-21', '2026-10', null);
      await o.undo('2026-10', '11-22');
    },
  ],
  [
    'the later return that has it is corrected with the same amount',
    ({ x }) => x.record('2026-11-15', '2026-09', 20000, 'corrected'),
  ],
  [
    'the same is said once more of the later return',
    ({ o }) => o.later(20000, '11-15'),
  ],
] as [string, Act][])
  test(`issue 470: an answer on an entry holds: ${what}`, async (t) => {
    const y = await start(t);
    await y.x.record('2026-10-21', '2026-09', 20000);
    await y.x.rateOn('2026-10-25', '28000');
    t.equal((await y.o.entry()).canNever, false, 'a return names it');
    await y.o.answer('checked');
    await change(y);
    t.equal(await y.o.asks(), false);
    t.end();
  });

for (const vat of [20000, -20000])
  test(`issue 470: cancelled with ${vat} on a later return: its own answer`, async (t) => {
    const { x, o } = await start(t, vat > 0 ? 'sale' : 'cost');
    await x.record('2026-10-21', '2026-09', vat);
    await x.rateOn('2026-10-25', '28000');
    await o.answer('checked', day('10-28'));
    t.equal(await o.asks(), false);
    await x.cancelOn('2026-11-05');
    t.equal(await o.asks(), true, 'the cancel is another question');
    const line = vat > 0 ? '[37]' : '[38]';
    const { on, canNever, cancelled } = await o.entry();
    t.deepEqual(
      [on, canNever, cancelled],
      [[{ period: '2026-09', line, amount: '20000.00' }], false, true]
    );
    const its = await o.body('never');
    t.notEqual((await at(DECEMBER, () => o.post(its))).status, 200);
    await o.answer('checked');
    t.equal(await o.asks(), false, 'answered');
    const said = await o.entry();
    t.match(said.say[0].words.en, /later cancelled/, 'the page still says it');
    t.equal(said.on.length, 1, 'and which return has it');
    await x.record('2026-11-21', '2026-09', vat, 'supplementary');
    t.equal(await o.asks(), false, 'the same amount again changes nothing');
    await x.record('2026-11-22', '2026-09', vat / 2, 'supplementary');
    t.equal(await o.entry(), undefined, 'another one is said after the cancel');
    t.end();
  });

for (const [what, isAnswered] of [
  ['answered, then deleted', true],
  ['deleted, then answered', false],
] as const)
  test(`issue 470: a cancelled entry is ${what}`, async (t) => {
    const { x, o } = await start(t);
    await x.record('2026-10-21', '2026-09', 20000);
    await x.cancelOn('2026-11-05');
    if (isAnswered) await o.answer('checked');
    await deleted(x, '11-11');
    const left = await x.c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      filters: { referenceName: x.entry },
    });
    t.equal(left.length, 0, 'no trace in the ledger');
    if (!isAnswered) {
      t.equal(await o.asks(), true);
      await o.answer('checked', day('11-12'));
    }
    t.equal(await o.asks(), false, 'the answer holds');
    t.end();
  });

const deleted = (x: EntryFiled, on: string) =>
  at(day(on), async () =>
    (await x.c.fyo.doc.getDoc('JournalEntry', x.entry)).delete()
  );
/** September's [37] and [38], both with something for the entry. */
const bothBoxes = (
  x: EntryFiled,
  on: string,
  [more, less]: [number, number],
  kind?: string
) =>
  at(day(on), async () => {
    const page = (await vatFiledPage(x.c.fyo, '2026-09')) as Any;
    const part = (way: string, vat: number) => [
      { of: x.of, period: '2026-08', way, vat: String(vat) },
    ];
    const net = more - less;
    x.ok(
      await file(
        x.c,
        '2026-09',
        {
          ...{ '37': more / 1e6, '38': less / 1e6 },
          ...{ '40': Math.max(net, 0) / 1e6, '43': Math.max(-net, 0) / 1e6 },
        },
        {
          answers: { '37': part('against', more), '38': part('favour', less) },
          ...(kind
            ? { kind, record: page.record.record, filedOn: `2026-${on}` }
            : {}),
        }
      )
    );
  });
const boxesOf = (its: Any) =>
  its?.on.map((y: Any) => [y.period, y.line, Number(y.amount)]);

for (const [back, boxes] of [
  [-20000, 2],
  [-7000, 2],
  [null, 1],
] as const)
  test(`issue 470: deleted, and October's [38] has ${back} for 20000 in September`, async (t) => {
    const { x, o } = await start(t);
    await x.record('2026-10-21', '2026-09', 20000);
    await x.cancelOn('2026-11-05');
    await deleted(x, '11-06');
    t.equal(await o.asks(), true, 'asked');
    await x.record('2026-11-20', '2026-10', back);
    t.equal(await o.asks(), true, 'a sum of zero says nothing');
    const its = await o.entry();
    t.deepEqual(
      boxesOf(its),
      [
        ['2026-09', '[37]', 20000],
        ['2026-10', '[38]', Math.abs(back ?? 0)],
      ].slice(0, boxes)
    );
    t.equal(its.say.length, boxes, 'each is named');
    for (const { words } of its.say) {
      t.match(words.en, /can no longer find the entry in the ledger/);
      t.notOk(/cancel/i.test(words.en), 'not when it was cancelled');
    }
    const { issues } = (await at(DECEMBER, async () =>
      invokeAgentTool(x.c.fyo, 'get_vat_return', { period: '2026-08' })
    ).then((r: Any) => r.result)) as Any;
    const [inCalendar] = ratesInCalendar(
      '2026-08',
      issues.find((i: Any) => i.code === 'VND_RATE_CHANGED')
    );
    t.equal(inCalendar.say.length, boxes, 'and in the calendar, no rate');
    await o.answer('checked');
    t.equal(await o.asks(), false, 'the owner’s answer');
    t.end();
  });

test('issue 470: a part taken off in the same box is not the other box', async (t) => {
  const { x, o } = await start(t);
  const part = { of: x.of, period: '2026-08' };
  await at(day('10-21'), async () =>
    x.ok(
      await file(
        x.c,
        '2026-09',
        { '37': 0.02, '38': 0, '40': 0.02, '43': 0 },
        {
          answers: {
            '37': [
              { ...part, way: 'against', vat: '30000' },
              { ...part, way: 'favour', vat: '10000' },
            ],
          },
        }
      )
    )
  );
  await x.cancelOn('2026-11-05');
  t.deepEqual(boxesOf(await o.entry()), [['2026-09', '[37]', 20000]]);
  t.end();
});

test('issue 470: the rate is as it was, and both boxes have as much: still asked', async (t) => {
  const { x, o } = await start(t);
  await bothBoxes(x, '10-21', [20000, 20000]);
  await x.rateOn('2026-10-25', '25000');
  t.equal(await o.asks(), true);
  t.equal((await o.entry()).on.length, 2);
  t.end();
});

test('issue 470: deleted, and a supplementary return no longer has it', async (t) => {
  const { x, o } = await start(t);
  await x.record('2026-10-21', '2026-09', 20000);
  await x.record('2026-11-20', '2026-10', -20000);
  await x.cancelOn('2026-11-25');
  await deleted(x, '11-26');
  await x.record('2026-11-27', '2026-09', null, 'supplementary');
  t.deepEqual(boxesOf(await o.entry()), [['2026-10', '[38]', 20000]]);
  t.equal(await o.asks(), true, 'October still has it');
  await x.record('2026-11-28', '2026-10', null, 'supplementary');
  t.equal(await o.entry(), undefined, 'no return has it any more');
  t.equal(await o.asks(), false);
  t.end();
});

for (const less of [20000, 7000])
  test(`issue 470: one return has 20000 in [37] and ${less} in [38], then the cancel`, async (t) => {
    const { x, o } = await start(t);
    await bothBoxes(x, '10-21', [20000, less]);
    await x.cancelOn('2026-11-05');
    const both = [
      ['2026-09', '[37]', 20000],
      ['2026-09', '[38]', less],
    ];
    t.equal(await o.asks(), true, 'asked');
    t.deepEqual(boxesOf(await o.entry()), both, 'both boxes');
    await o.answer('checked');
    await deleted(x, '11-12');
    t.equal(await o.asks(), false, 'the answer outlives the entry');
    t.deepEqual(boxesOf(await o.entry()), both);
    await bothBoxes(x, '11-21', [14000, less - 6000], 'supplementary');
    t.equal(await o.asks(), true, 'other amounts, though the same sum');
    t.end();
  });

test('issue 470: an answer from before the cancel says nothing of a deleted entry', async (t) => {
  const { x, o } = await start(t);
  await x.record('2026-10-21', '2026-09', 20000);
  await x.rateOn('2026-10-25', '28000');
  await o.answer('checked', day('10-28'));
  await x.cancelOn('2026-11-05');
  await deleted(x, '11-06');
  t.equal(await o.asks(), true);
  t.end();
});

for (const [kind, canNever] of [
  ['supplementary', false],
  ['corrected', true],
] as const)
  test(`issue 470: its VAT was taken out again (${kind}): may the owner say "never"?`, async (t) => {
    const { x, o } = await start(t);
    await x.rateOn('2026-10-20', '28000');
    await o.answer('checked', day('10-20'));
    await x.record('2026-10-21', '2026-09', 20000);
    await x.rateOn('2026-10-25', '29000');
    t.equal((await o.entry()).canNever, false, 'a return has it');
    await x.record('2026-11-21', '2026-09', null, kind);
    t.equal((await o.entry()).canNever, canNever);
    t.equal(await o.asks(), true, 'the answer of before doesn’t come back');
    t.end();
  });

test('issue 470: what the server refuses', async (t) => {
  const { x, o } = await start(t);
  const good = await o.body('checked');
  const no = async (what: string, body: Any, more: Any = {}, key = TOKEN) => {
    const r = await at(DECEMBER, () => o.post(body, more, key));
    t.ok(r.status >= 400, `${what}: ${r.payload?.error ?? r.status}`);
    return r.payload;
  };
  await no('a Delegate', good, { approverKind: 'delegate' });
  await no('no key', good, {}, '');
  await no('another key', good, {}, 'y'.repeat(40));
  await no('a short reason', good, { reason: 'later' });
  const of = (more: Any) => ({
    ...good,
    reviewed: { ...good.reviewed, ...more },
  });
  await no('not confirmed', of({ say: 'never', nothingToDo: false }));
  await no('an old page', of({ shown: 'z'.repeat(64) }));
  await no('another entry', of({ of: 'JournalEntry/none' }));
  await no('nothing to take back', of({ say: 'open' }));
  await no('its own rate', of({ rate: 1 }));
  await no('another month', { ...good, period: '2026-09' });
  await no('together with places', {
    ...good,
    places: [
      { of: 'x', period: '2026-07', way: 'favour' as const, at: 'none' },
    ],
  });
  t.equal(await o.asks(), true, 'nothing was saved');
  await x.rateOn('2026-11-01', '27500');
  await no('the rate changed since', good);
  await o.answer('checked');
  await no('sent twice', good);
  await no('answered already', await o.body('never'));
  t.equal(await o.asks(), false);
  t.end();
});

test('issue 470: an import with other VAT: only "checked"', async (t) => {
  const { o } = await start(t, [
    ['1331', 100],
    ['33312', -100],
    ['1331', 10],
    ['1121-09', -10, 250000],
  ]);
  t.equal((await o.entry()).canNever, false);
  await o.answer('checked');
  t.equal(await o.asks(), false);
  t.end();
});

/** Acts that weren't saved by the page: none of them may silence anything. */
test('issue 470: in doubt, it asks', async (t) => {
  const { x, o } = await start(t);
  const { fyo } = x.c;
  await o.answer('checked');
  const [row] = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'answer_vat_filed' },
  })) as Any[];
  const { answered } = JSON.parse(row.detail) as Any;
  const write = async (detail: Any, approverKind = 'human', token = TOKEN) =>
    at(day('11-15'), async () =>
      recordApproverAction(
        fyo,
        {
          ...{ action: 'answer_vat_filed', approverId: 'Chủ' },
          ...{ approverKind: approverKind as Any, reason: WHY, detail },
        },
        {
          ...{ id: await nextActionId(fyo), token },
          ...{ rulesVersion: null, rulesHash: null },
        }
      )
    );
  const reviewed = (more: Any) => ({
    answered: { ...answered, reviewed: { ...answered.reviewed, ...more } },
  });
  for (const [what, ...act] of [
    ['a Delegate’s', { answered }, 'delegate'],
    ['another key’s', { answered }, 'human', 'y'.repeat(40)],
    ['a word of a later version', reviewed({ say: 'perhaps' })],
    ['no rate', reviewed({ rate: undefined })],
    ['a rate as text', reviewed({ rate: String(answered.reviewed.rate) })],
    ['another rate', reviewed({ rate: answered.reviewed.rate + 1 })],
    ['cancelled as text', reviewed({ cancelled: 'false' })],
    ['said to be cancelled', reviewed({ cancelled: true })],
    ['no entry', reviewed({ of: 7 })],
    ['nothing in it', { answered: { period: '2026-08', reviewed: null } }],
    ['with places', { answered: { ...answered, places: [] } }],
    ['nothing at all', {}],
    [
      'an answer on [37] that can’t be read',
      { answered: { period: '2026-08', record: 1, answers: { '37': [{}] } } },
    ],
  ] as [string, Any, string?, string?][]) {
    await write(act[0], act[1], act[2]);
    t.equal(await o.asks(), true, what);
    await o.answer('checked', day('11-16'));
    t.equal(await o.asks(), false, `${what}: answered again`);
  }
  await write({ answered });
  t.equal(await o.asks(), false, 'the same by the owner holds');
  await write(reviewed({ of: 'JournalEntry/another', say: 'perhaps' }));
  t.equal(await o.asks(), false, 'one on another entry changes nothing');
  const kept = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = 'n'.repeat(40);
  const page = (await at(DECEMBER, () => vatFiledPage(fyo, '2026-08'))) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = kept;
  t.deepEqual(
    [page.record, page.leftOut, page.entries],
    [null, 'earlierKey', undefined],
    'after another key, neither the return nor the answer counts'
  );
  t.end();
});

test('issue 470: an act says of which entry it is, also if no more can be read', (t) => {
  const its = { of: 'JournalEntry/J', period: '2026-08', say: 'x' };
  t.equal(reviewIn({ answered: { period: '2026-08' } }), undefined);
  t.equal(reviewIn({ answered: { reviewed: {} } }), null);
  const good = { ...its, say: 'checked', rate: 3, cancelled: false };
  const read = (more: Any, beside: Any = {}) =>
    reviewIn({
      answered: {
        period: '2026-08',
        reviewed: { ...good, ...more },
        ...beside,
      },
    });
  t.deepEqual(read({})?.part, good, 'all of it can be read');
  for (const [more, beside] of [
    [{ say: 'x' }],
    [{ rate: '3' }],
    [{ rate: undefined }],
    [{ rate: 1.5 }],
    [{ cancelled: 'false' }],
    [{ cancelled: undefined }],
    [{ of: 'SalesInvoice/J' }],
    [{}, { period: '2026-09' }],
    [{}, { places: [] }],
    [{}, { answers: {} }],
  ] as [Any, Any?][]) {
    const bad = read(more, beside);
    t.equal(bad?.part, null, JSON.stringify([more, beside]));
    t.ok(bad?.key.startsWith('["2026-08",'), 'and whose it is');
  }
  t.end();
});

test('close', async (t) => {
  await closeDollars();
  await closeAll();
  t.end();
});
