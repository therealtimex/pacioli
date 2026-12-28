/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): the owner says later what a filed [37] or [38] was for,
 * or which return has a late document. Million đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { dateFromISO } from '../money';
import { laterAnswerIn } from '../vat/filedAnswers';
import { vatFiledPage } from '../vat/setVatFiled';
import { nextActionId, recordApproverAction } from '../selfApproval';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { file } from './vatFiled403';

type Line = '37' | '38';
const wayOf = (line: Line) => (line === '38' ? 'favour' : 'against');
const M = (n: number) => String(n * 1e6);

async function begin(t: test.Test, line: Line) {
  const c = await company(MONTHLY);
  const sign = line === '38' ? 1 : -1;
  await c.buy([[1000, 1, '6422']], '2026-07-02');
  const say = async (vatAnswered: Any, more: Any = {}) =>
    (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vatAnswered,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'test',
          ...more,
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
  /** Files a month with `n` in the line; the credit goes on from there. */
  let credit = 100;
  const month = async (period: string, n: number, more: Any = {}) => {
    credit += n * sign;
    const f = { '40': 0, '43': credit, '37': 0, '38': 0, [line]: n };
    const r = await file(c, period, f, more);
    t.equal(r.status, 200, `${period} recorded ${r.payload?.error ?? ''}`);
  };
  const late = async (n: number, day: string): Promise<Any> =>
    line === '38' ? c.buy([[n * 10, 1, '6422']], day) : c.sell(n, day);
  /** Each late document: [left, what counts it], and what is named. */
  const read = async (period: string) => {
    const r = await c.read(period);
    const x = r.issue('FILED_LATER');
    const sum = (key: string) =>
      ((x?.periods ?? []) as Any[]).reduce(
        (n, p) => n + Number(p[key] ?? 0) / 1e6,
        0
      );
    return {
      docs: (r.ret.lateDocuments ?? []) as Any[],
      on: ((r.ret.lateDocuments ?? []) as Any[]).map((d) => [
        Number(d.left) / 1e6,
        d.on.map((o: Any) => `${o.period} ${o.at ?? o.line}`).join(),
      ]),
      named: sum(wayOf(line)),
      waits: sum('waiting'),
      other: sum(line === '38' ? 'against' : 'favour'),
      text: String(x?.message ?? '').replace(/000000\.00/g, 'm'),
    };
  };
  const part = (d: Any, n: number) => ({
    of: d.of,
    period: d.period,
    way: d.way,
    vat: M(n),
  });
  const place = (d: Any, at: string, by?: string) => ({
    ...(by ? { in: by } : {}),
    of: d.of,
    period: d.period,
    way: d.way,
    at,
  });
  await month('2026-07', 0);
  return { c, say, month, late, read, part, place };
}
const ok = (t: test.Test, r: Any, what: string) =>
  t.equal(r.status, 200, `${what} ${r.payload?.error ?? ''}`);

for (const line of ['38', '37'] as const) {
  const name = `403 later, [${line}]`;
  const bill = line === '38';

  test(`${name}: said after the return was recorded`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    await s.late(5, '2026-07-11');
    await s.month('2026-08', 5);
    const before = await s.read('2026-09');
    t.deepEqual([before.named, before.waits], bill ? [0, 8] : [8, 0]);
    const answers = { [line]: [s.part(before.docs[1], 5)] };
    const body = { period: '2026-08', record: 2, answers };
    t.notEqual((await s.say({ ...body, record: 1 })).status, 200, 'another');
    const agent = await s.say(body, { approverKind: 'delegate' });
    t.equal(agent.payload?.code ?? agent.payload?.error?.code, 'OWNER_ONLY');
    ok(t, await s.say(body), 'answered');
    const after = await s.read('2026-09');
    t.deepEqual([after.named, after.waits], [3, 0], 'the other one is left');
    t.deepEqual(after.on, [
      [3, ''],
      [0, `2026-08 ${line}`],
    ]);
    // Said otherwise: the last word counts.
    const first = {
      [line]: [
        s.part(before.docs[0], 3),
        { of: 'else', period: '', way: wayOf(line), vat: M(2) },
      ],
    };
    ok(t, await s.say({ ...body, answers: first }), 'changed');
    t.deepEqual((await s.read('2026-09')).on, [
      [0, `2026-08 ${line}`],
      [5, ''],
    ]);
  });

  test(`${name}: counted because it was exact, and then for another`, async (t) => {
    // 9097690a's S2-2: one figure can't quiet two documents.
    const s = await begin(t, line);
    await s.late(1, '2026-07-10');
    await s.month('2026-08', 1);
    t.equal((await s.read('2026-09')).named, 0, 'counted');
    await s.late(1, '2026-07-12');
    const [, b] = (await s.read('2026-09')).docs;
    const answers = { [line]: [s.part(b, 1)] };
    ok(t, await s.say({ period: '2026-08', record: 2, answers }), 'answered');
    const { named, on } = await s.read('2026-09');
    t.equal(named, 1, 'the first one is open again');
    t.deepEqual(on, [
      [1, ''],
      [0, `2026-08 ${line}`],
    ]);
  });

  test(`${name}: which return has it`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    const { docs } = await s.read('2026-08');
    const said = (at: string, by?: string) =>
      s.say({ period: '2026-08', places: [s.place(docs[0], at, by)] });
    for (const [at, on, by] of [
      ['own', '2026-07 own'],
      ['unrecorded', '2026-08 unrecorded', '2026-08'],
      ...(bill ? [['cannot', ' cannot']] : []),
    ]) {
      ok(t, await said(at, by), at);
      const r = await s.read('2026-08');
      t.deepEqual([r.named, r.on], [0, [[0, on]]], at);
      ok(t, await said('open'), 'taken back');
      t.equal((await s.read('2026-08')).named, 3, 'named again');
    }
    for (const [by, why] of [
      [undefined, /Give the period/],
      ['2026-07', /is recorded: say what/],
      ['2026-06', /can't have a document of 2026-07/],
    ] as const)
      t.match((await said('unrecorded', by)).payload?.error, why);
    if (!bill)
      t.match((await said('cannot')).payload?.error, /isn't a bill: only/);
    t.match(
      (await said('supplementary')).payload?.error,
      /No supplementary return for 2026-07/
    );
  });

  test(`${name}: none ends with the returns it was said about`, async (t) => {
    // finance-architect's S2 on "none that I filed".
    const s = await begin(t, line);
    await s.late(5, '2026-07-10');
    // Not the 5 that was named.
    await s.month('2026-08', 4);
    const { docs } = await s.read('2026-09');
    const none = () =>
      s.say({ period: '2026-09', places: [s.place(docs[0], 'none')] });
    ok(t, await none(), 'none');
    const one = await s.read('2026-09');
    t.deepEqual([one.named, one.waits], [5, 0], 'offered');
    t.notOk(/haven’t said/.test(one.text), 'and nothing is asked');
    await s.month('2026-09', 9);
    const two = await s.read('2026-10');
    t.deepEqual([two.named, two.waits], bill ? [0, 5] : [5, 0], 'can have it');
    t.match(two.text, new RegExp(`\\[${line}\\] of the return for 2026-09`));
    ok(t, await none(), 'said again');
    t.deepEqual((await s.read('2026-10')).named, 5, 'of both');
    // Sent again with another figure, September can have it once more.
    await s.month('2026-09', 1, { kind: 'resent', record: 3 });
    const three = await s.read('2026-10');
    t.deepEqual([three.named, three.waits], bill ? [0, 5] : [5, 0], 'again');
    t.match(three.text, /haven’t said/);
  });
}

test('403 later: a document that a return counts', async (t) => {
  const s = await begin(t, '38');
  await s.late(3, '2026-07-10');
  const { docs } = await s.read('2026-08');
  await s.month('2026-08', 3);
  const none = await s.say({
    period: '2026-09',
    places: [s.place(docs[0], 'none')],
  });
  t.match(none.payload?.error, /is counted on the return for 2026-08/);
  t.equal((await s.read('2026-09')).named, 0, 'nothing changed');
});

for (const line of ['38', '37'] as const)
  test(`403 later, [${line}]: one document on two returns`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    await s.month('2026-08', 3);
    await s.month('2026-09', 3);
    const [d] = (await s.read('2026-10')).docs;
    const answers = { [line]: [s.part(d, 3)] };
    ok(t, await s.say({ period: '2026-09', record: 3, answers }), 'again');
    const r = await s.read('2026-10');
    t.deepEqual([r.named, r.waits, r.other], [0, 0, 3], 'the other way');
    // And what puts it right: the same amount for the other line.
    t.deepEqual(r.on.sort(), [
      [0, `2026-08 ${line},2026-09 ${line}`],
      [3, ''],
    ]);
    const how = line === '38' ? 'deducted' : 'declared';
    t.match(
      r.text,
      new RegExp(
        `^3m for 2026-07 was ${how} twice: [PS]INV-\\d+ is on the return for 2026-08 and again on the return for 2026-09\\.`
      )
    );
    t.notOk(/don’t have any more/.test(r.text), r.text);
    t.match(r.text, /Look at both returns first: .* change your answer/);
  });

test('403 later: the return for the later month was too low', async (t) => {
  // July has 50 to pay, and its bill of 3 is in August's [38].
  const c = await company(MONTHLY);
  await c.sell(50, '2026-07-02');
  const save = async (period: string, f: Any, more: Any = {}) =>
    ok(t, await file(c, period, f, more), period);
  await save('2026-07', { '40': 50, '43': 0 });
  await c.buy([[30, 1, '6422']], '2026-07-10');
  await save('2026-08', { '40': 0, '43': 3, '38': 3 });
  // Its own return has it as well, and that was recorded after August's.
  await save(
    '2026-07',
    { '40': 47, '43': 0 },
    { kind: 'supplementary', record: 1, filedOn: '2026-09-25' }
  );
  const x = (await c.read('2026-09')).issue('FILED_LATER');
  t.equal(Number(x?.periods[0].against), 3e6, 'too much was deducted');
  t.match(x?.message, /deducted twice.*supplementary return for 2026-08/);
  t.notOk(/supplementary return for 2026-07/.test(x?.message), 'July is right');
});

test('403 later: on a return whose [22] came from the books', async (t) => {
  // July has a record, August has none, so September's [22] is by the books.
  const s = await begin(t, '38');
  await s.month('2026-09', 0);
  await s.late(3, '2026-07-10');
  await s.late(4, '2026-08-10');
  const at = { kind: 'corrected', record: 2, filedOn: '2026-10-20' };
  const { docs, named } = await s.read('2026-10');
  t.equal(named, 7, 'both are named');
  docs.sort((x, y) => (x.period < y.period ? -1 : 1));
  await s.month('2026-09', 7, {
    ...at,
    answers: { '38': [s.part(docs[0], 3), s.part(docs[1], 4)] },
  });
  const r = await s.read('2026-10');
  t.deepEqual([r.named, r.waits, r.other], [0, 0, 0], 'September has them');
  t.deepEqual(r.on, [
    [0, '2026-09 38'],
    [0, '2026-09 38'],
  ]);
  await s.late(2, '2026-07-12');
  t.equal((await s.read('2026-10')).named, 2, 'a further one is named');
});

test('403 later: a return that is recorded after the answer', async (t) => {
  const s = await begin(t, '38');
  await s.late(3, '2026-07-10');
  const [d] = (await s.read('2026-08')).docs;
  const places = [s.place(d, 'unrecorded', '2026-08')];
  ok(t, await s.say({ period: '2026-08', places }), 'on August’s');
  t.equal((await s.read('2026-09')).named, 0, 'nothing is left');
  // Recorded with nothing in [38]: it doesn't have it.
  await s.month('2026-08', 0);
  t.equal((await s.read('2026-09')).named, 3, 'named again');
});

for (const line of ['38', '37'] as const)
  test(`403 later, [${line}]: the record speaks against the answer`, async (t) => {
    const s = await begin(t, line);
    await s.month('2026-08', 0);
    await s.late(3, '2026-08-10');
    const { docs } = await s.read('2026-09');
    const page = async () => (await vatFiledPage(s.c.fyo, '2026-08')) as Any;
    t.equal((await page()).speaksAgainst, undefined, 'nothing is said yet');
    const places = [s.place(docs[0], 'own')];
    ok(t, await s.say({ period: '2026-09', places }), 'it is saved');
    const [x, ...more] = (await page()).speaksAgainst as Any[];
    t.deepEqual([x.of, x.at, more], [docs[0].of, 'own', []]);
    t.match(
      x.message,
      line === '37'
        ? /return for 2026-08 doesn’t have SINV-.* change your answer and ask your accountant soon/
        : /return for 2026-08 doesn’t have PINV-.* change your answer\.$/
    );
    for (const lang of ['en', 'vi', 'pl'])
      t.notOk(/\{\w+\}/.test(filled(x.say, lang)), `${lang}: all is filled in`);
    const taken = [s.place(docs[0], 'open')];
    ok(t, await s.say({ period: '2026-09', places: taken }), 'taken back');
    t.equal((await page()).speaksAgainst, undefined);
    // Filed with other figures than Pacioli's: then it can be there.
    const n = 100 + (line === '38' ? 3 : -3);
    const corrected = {
      kind: 'corrected',
      record: 2,
      filedOn: '2026-10-20',
      shown: { '40': '0', '43': M(100) },
    };
    ok(t, await file(s.c, '2026-08', { '40': 0, '43': n }, corrected), 'typed');
    ok(t, await s.say({ period: '2026-09', places }), 'said again');
    t.equal((await page()).speaksAgainst, undefined, 'the figures have it');
  });
const filled = (say: Any[], lang: string) =>
  say
    .map((x) =>
      String(x.words[lang]).replace(
        /\{(\w+)\}/g,
        (all, key: string) => x.names?.[key] ?? x.amounts?.[key] ?? all
      )
    )
    .join(' ');

for (const line of ['38', '37'] as const)
  test(`403 later, [${line}]: what is named adds up for the reader`, async (t) => {
    const s = await begin(t, line);
    await s.late(2, '2026-07-12');
    const three = await s.late(3, '2026-07-13');
    await s.late(5, '2026-07-15');
    const { docs } = await s.read('2026-08');
    const of = (vat: number) =>
      docs.find((d) => Number(d.vat) === vat * 1e6) as Any;
    await s.month('2026-08', 5, { answers: { [line]: [s.part(of(5), 5)] } });
    const places = [s.place(of(3), 'own')];
    ok(t, await s.say({ period: '2026-09', places }), 'July has the 3');
    const { text } = await s.read('2026-09');
    const end = line === '38' ? ', or can’t be deducted' : '';
    t.ok(
      text.startsWith(
        `Pacioli named 10m for [${line}] of the return for 2026-08, and 5m of it was filed there. By your answers, another 3m is on another return already${end}. Look at the returns you filed before you file the other 2m.`
      ),
      text
    );
    // A bill that is gone is no answer of the owner's.
    ok(
      t,
      await s.say({ period: '2026-09', places: [s.place(of(3), 'open')] }),
      'taken back'
    );
    await three.cancel();
    const gone = await s.read('2026-09');
    t.equal(gone.named, 2, 'the one of 3 is gone');
    t.notOk(/By your answers/.test(gone.text), gone.text);
  });

for (const line of ['38', '37'] as const)
  test(`403 later, [${line}]: a supplementary return is a line of its own`, async (t) => {
    const s = await begin(t, line);
    const sign = line === '38' ? 1 : -1;
    await s.month('2026-08', 0);
    // July's credit was changed by the 3 that was entered for it.
    await s.late(3, '2026-07-10');
    const r = await file(
      s.c,
      '2026-07',
      { '40': 0, '43': 100 + 3 * sign },
      { kind: 'supplementary', record: 1, filedOn: '2026-09-25' }
    );
    ok(t, r, 'supplementary');
    await s.late(5, '2026-07-12');
    const one = await s.read('2026-09');
    t.equal(one.named, 8, 'what it changed, and the later one');
    const its = one.docs
      .filter((d) => Number(d.left))
      .map((d) => [d.of.split('-')[0], Number(d.left) / 1e6]);
    t.deepEqual(its, [
      [line === '38' ? 'PurchaseInvoice/PINV' : 'SalesInvoice/SINV', 5],
      ['supplementary/2026', 3],
    ]);
    const change = one.docs.find((d) => d.of === 'supplementary/2026-07');
    const own = [s.place(change, 'own')];
    t.match(
      (await s.say({ period: '2026-09', places: own })).payload?.error,
      /isn't a document/
    );
    const answers = { [line]: [s.part(change, 3)] };
    await s.month('2026-09', 3, { answers });
    const two = await s.read('2026-10');
    t.equal(two.named, 5, 'September has the change');
    t.deepEqual(two.on.sort(), [
      [0, `2026-09 ${line}`],
      [5, ''],
    ]);
  });

for (const line of ['38', '37'] as const) {
  test(`403 later, [${line}]: counted for, said once`, async (t) => {
    const s = await begin(t, line);
    const said = async (period: string) =>
      (await s.c.read(period)).issue('FILED_COUNTED_FOR') as Any;
    await s.late(3, '2026-07-10');
    t.notOk(await said('2026-08'), 'nothing is filed for it yet');
    const [d] = (await s.read('2026-08')).docs;
    await s.month('2026-08', 3);
    // The page knows it before anything is typed, and the document by name.
    const form = (await vatFiledPage(s.c.fyo, '2026-08')) as Any;
    t.deepEqual(
      form.now.unasked.map((x: Any) => [x.line, Number(x.amount)]),
      [[line, 3e6]]
    );
    const [doc] = form.now.canBe;
    t.ok(doc.paper.no && doc.paper.party, JSON.stringify(doc.paper));
    t.equal(doc.paper.day, '2026-07-10');
    t.deepEqual(
      doc.places.can,
      ['own', 'unrecorded', 'none', ...(line === '38' ? ['cannot'] : [])],
      'no supplementary return'
    );
    const free = doc.places.unrecorded;
    t.ok(free.includes('2026-09'), 'over, and without a record');
    t.notOk(free.includes('2026-07') || free.includes('2026-08'), free);
    const its = await said('2026-09');
    const no = d.of.split('/')[1];
    t.ok(
      its?.message.includes(`to be for ${no}, and doesn’t name them again.`),
      its?.message
    );
    const page = (await vatFiledPage(s.c.fyo, '2026-08')) as Any;
    const [on] = page.countedFor;
    t.deepEqual([on.said, Number(on.open), on.parts[0].of], [false, 0, d.of]);
    await s.month('2026-09', 0);
    t.notOk(await said('2026-10'), 'once');
    // By the owner's word it needs no such sentence.
    const u = await begin(t, line);
    await u.late(3, '2026-07-10');
    const [e] = (await u.read('2026-08')).docs;
    const answers = { [line]: [u.part(e, 3)] };
    await u.month('2026-08', 3, { answers });
    t.notOk((await u.c.read('2026-09')).issue('FILED_COUNTED_FOR'));
  });

  test(`403 later, [${line}]: "I don't know" is an answer, and takes one back`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    const [d] = (await s.read('2026-08')).docs;
    // Exactly what was named, but the owner isn't sure: it isn't counted.
    await s.month('2026-08', 3, { answers: { [line]: null } });
    const waits = async (what: string) => {
      const x = await s.read('2026-09');
      if (line === '38') t.deepEqual([x.named, x.waits], [0, 3], what);
      else t.deepEqual([x.named, x.waits], [3, 0], what);
      t.notOk((await s.c.read('2026-09')).issue('FILED_COUNTED_FOR'));
    };
    await waits('not known when it was recorded');
    const say = async (part: Any) => {
      const page = (await vatFiledPage(s.c.fyo, '2026-08')) as Any;
      const answers = { [line]: part };
      const { record } = page.record;
      return s.say({ period: '2026-08', record, answers });
    };
    ok(t, await say([s.part(d, 3)]), 'known now');
    t.equal((await s.read('2026-09')).named, 0);
    ok(t, await say(null), 'taken back');
    await waits('not known any more');
  });

  test(`403 later, [${line}]: an answer put right after the next return`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    await s.late(8, '2026-07-11');
    const { docs } = await s.read('2026-08');
    const d = docs.find((x) => Number(x.vat) === 3e6) as Any;
    const other = { of: 'else', period: '', way: wayOf(line), vat: M(3) };
    await s.month('2026-08', 3, { answers: { [line]: [other] } });
    await s.month('2026-09', 0);
    const page = (await vatFiledPage(s.c.fyo, '2026-08')) as Any;
    ok(
      t,
      await s.say({
        period: '2026-08',
        record: page.record.record,
        answers: { [line]: [s.part(d, 3)] },
      }),
      'it was the one of 3'
    );
    const { named, text } = await s.read('2026-10');
    t.equal(named, 8);
    const end = line === '38' ? ', or can’t be deducted' : '';
    t.ok(
      text.startsWith(
        `Pacioli named 11m for [${line}] of the return for 2026-09, and 0.00 of it was filed there. By your answers, another 3m is on another return already${end}. Look at the returns you filed before you file the other 8m.`
      ),
      text
    );
  });

  test(`403 later, [${line}]: something else, and was it that?`, async (t) => {
    const s = await begin(t, line);
    await s.late(4, '2026-07-10');
    const other = { of: 'else', period: '', way: wayOf(line), vat: M(3) };
    // The one of 4 was on the list, and it wasn't that.
    await s.month('2026-08', 3, { answers: { [line]: [other] } });
    const one = await s.read('2026-09');
    t.equal(one.named, 4);
    t.notOk(/Was that for this/.test(one.text), one.text);
    // One that came later can be it.
    await s.late(3, '2026-07-11');
    const two = await s.read('2026-09');
    t.equal(two.named, 7);
    t.equal(two.text.split('Was that for this').length, 2, two.text);
    // Named to September, which had none: of the 7, the 3 still can be it.
    await s.month('2026-09', 0);
    const three = await s.read('2026-10');
    t.equal(three.named, 7);
    t.match(three.text, /Was that for this/);
  });
}

test('403 later: each contractor by name, with its own voucher', async (t) => {
  const s = await begin(t, '38');
  const add = async (schemaName: string, values: Any) => {
    const doc = s.c.fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  for (const name of ['Alpha', 'Beta'])
    await add('Party', {
      name,
      role: 'Supplier',
      defaultAccount: s.c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    });
  await add('FctReturnChoice', {
    choice: 'fctContractors',
    year: '2026',
    value: JSON.stringify(['Alpha', 'Beta']),
    approverId: 'Owner',
    reason: 'test',
    actionId: 'z',
  });
  /** 5% of what is paid is the VAT withheld. */
  const paid = async (party: string, vat: number, day: string) => {
    const amount = s.c.fyo.pesa(vat * 20e6);
    const doc = await add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(day),
      accounts: [
        { account: s.c.acc('331'), party, debit: amount },
        { account: s.c.acc('1121'), credit: amount },
      ],
    });
    await doc.submit();
  };
  // One before the return is recorded, so that it is on it.
  await paid('Alpha', 1, '2026-08-05');
  await file(s.c, '2026-08', { '40': 0, '43': 101 });
  await paid('Alpha', 3, '2026-08-10');
  await paid('Beta', 4, '2026-08-11');
  await s.late(5, '2026-08-12');
  const one = await s.read('2026-09');
  t.equal(one.named, 12);
  t.deepEqual(
    one.docs.map((d) => [d.of, Number(d.left) / 1e6]).slice(1),
    [
      ['contractor/Alpha', 3],
      ['contractor/Beta', 4],
    ],
    'after the bill'
  );
  t.match(one.text, /7m of it is VAT withheld for a foreign contractor/);
  const beta = { answers: { '38': [s.part(one.docs[2], 4)] } };
  const r = await file(
    s.c,
    '2026-09',
    { '37': 0, '38': 4, '40': 0, '43': 105 },
    beta
  );
  ok(t, r, 'September has Beta’s');
  const two = await s.read('2026-10');
  t.equal(two.named, 8);
  t.deepEqual(
    two.on,
    [
      [5, ''],
      [3, ''],
      [0, '2026-09 38'],
    ],
    'Alpha’s is left'
  );
  t.match(two.text, /3m of it is VAT withheld .* the voucher/, 'and its part');
});

test('403 later: only the owner’s own word counts', async (t) => {
  const s = await begin(t, '38');
  await s.late(3, '2026-07-10');
  await s.late(5, '2026-07-11');
  await s.month('2026-08', 5);
  const { docs } = await s.read('2026-09');
  const answers = { '38': [s.part(docs[1], 5)] };
  const at = { period: '2026-08', record: 2 };
  const write = async (approverKind: Any, token: string) =>
    recordApproverAction(
      s.c.fyo,
      {
        action: 'answer_vat_filed',
        approverId: 'Chủ',
        approverKind,
        reason: 'test',
        detail: { answered: { ...at, answers } },
      },
      {
        id: await nextActionId(s.c.fyo),
        token,
        rulesVersion: null,
        rulesHash: null,
      }
    );
  const waits = async () => (await s.read('2026-09')).waits;
  await write('delegate', TOKEN);
  t.equal(await waits(), 8, 'a Delegate’s, with a good signature');
  await write('human', 'x'.repeat(40));
  t.equal(await waits(), 8, 'another key');
  await write('human', TOKEN);
  t.equal(await waits(), 0, 'the same, by the owner');
});

for (const line of ['38', '37'] as const)
  test(`403 later, [${line}]: cancelled since, by name`, async (t) => {
    const s = await begin(t, line);
    // Taking a sale back is for [38], a bill for [37].
    const [type, name] =
      line === '38'
        ? ['SalesInvoice', (await s.c.sell(5, '2026-08-10')).name]
        : [
            'PurchaseInvoice',
            (await s.c.buy([[50, 1, '6422']], '2026-08-10')).name,
          ];
    await s.month('2026-08', 0);
    const paper = async () =>
      (
        ((await vatFiledPage(s.c.fyo, '2026-09')) as Any).now.canBe as Any[]
      ).find((x) => x.of === `${type}/${name}`)?.paper;
    t.notOk(await paper(), 'nothing to say of it');
    await (await s.c.doc(type, name)).cancel();
    t.equal((await paper())?.cancelled, true);
  });

for (const line of ['38', '37'] as const)
  test(`403 later, [${line}]: recorded again, and what that ends is said`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    const named = async () => (await s.read('2026-08')).named;
    t.equal(await named(), 3);
    const leftOut = async () => {
      const x = (await s.c.read('2026-08')).issue('FILED_RECORD_LEFT_OUT');
      return (x?.say ?? []).flatMap((y: Any) => Object.values(y.words));
    };
    t.deepEqual(await leftOut(), []);
    const was = process.env.PACIOLI_APPROVER_TOKEN;
    process.env.PACIOLI_APPROVER_TOKEN =
      'synthetic-approver-key-made-anew-403-0123';
    const texts = await leftOut();
    t.equal(texts.length, 3, 'in each language');
    t.match(texts[0], /earlier approver key/);
    for (const text of texts) t.match(text, /\[37\].*\[38\].*Pacioli/);
    process.env.PACIOLI_APPROVER_TOKEN = was;
    t.equal(await named(), 3, 'with the key of then all is as it was');
    // Taken back and recorded again: so it is, whatever it was left out for.
    const undone = { kind: 'undone', record: 1, figures: undefined };
    const more = { ...undone, shown: undefined, filedOn: undefined };
    t.equal((await file(s.c, '2026-07', {}, more)).status, 200);
    await s.month('2026-07', 0);
    t.equal(await named(), 0, 'the late one is taken as filed');
  });

for (const line of ['38', '37'] as const)
  test(`403 later: a word holds as long as its record, [${line}]`, async (t) => {
    for (const at of ['own', 'supplementary'] as const) {
      const s = await begin(t, line);
      const undo = async (record: number) =>
        ok(
          t,
          await file(s.c, '2026-08', {}, {
            ...{ kind: 'undone', record, filedOn: null },
            ...{ figures: null, shown: null },
          } as Any),
          `record ${record} taken back`
        );
      const named = async () => {
        const r = await s.read('2026-10');
        return r.named + r.waits;
      };
      await s.month('2026-08', 0);
      await s.month('2026-09', 0);
      await s.month('2026-08', 0, {
        ...{ kind: 'supplementary', record: 2, filedOn: '2026-11-02' },
      });
      await s.late(5, '2026-08-20');
      t.equal(await named(), 5);
      const [d] = (await s.read('2026-10')).docs;
      const places = [s.place(d, at)];
      ok(t, await s.say({ period: '2026-09', places }), at);
      t.equal(await named(), 0, 'nothing is left of it');
      await undo(4);
      // "As first filed" goes by the first record, "supplementary" by the last.
      t.equal(await named(), at === 'own' ? 0 : 5, `${at}: one taken back`);
      await undo(2);
      t.equal(await named(), 5, 'until its record is taken back');
    }
  });

test('403 later: a kind of answer that this version doesn’t know', (t) => {
  // Of a newer Pacioli: it says nothing here, and what is beside it counts.
  const d = { period: '2026-07', way: 'favour', vat: M(5) };
  const known = { ...d, of: 'PurchaseInvoice/PINV-1', at: 'own', root: 1 };
  const answered = {
    period: '2026-08',
    newer: { months: ['2026-07'], said: 'all' },
    places: [{ ...d, of: 'PurchaseInvoice/PINV-2', at: 'newer' }, known],
  };
  const read = laterAnswerIn({ answered });
  t.deepEqual(read?.places, [{ ...known, seen: [] }]);
  t.equal(read?.answers, undefined);
  const alone = laterAnswerIn({ answered: { newer: answered.newer } });
  t.deepEqual([alone?.places, alone?.answers], [[], undefined], 'and alone');
  t.end();
});

test('403 later: an answer is for the record it was given for', async (t) => {
  const s = await begin(t, '38');
  await s.late(3, '2026-07-10');
  await s.late(5, '2026-07-11');
  await s.month('2026-08', 5);
  const { docs } = await s.read('2026-09');
  const answers = { '38': [s.part(docs[1], 5)] };
  ok(t, await s.say({ period: '2026-08', record: 2, answers }), 'answered');
  t.equal((await s.read('2026-09')).waits, 0);
  const back = await file(s.c, '2026-08', {}, {
    ...{ kind: 'undone', record: 2, filedOn: null },
    ...{ figures: null, shown: null },
  } as Any);
  ok(t, back, 'taken back');
  const f = { '40': 0, '43': 105, '37': 0, '38': 5 };
  ok(t, await file(s.c, '2026-08', f), 'recorded anew');
  t.equal((await s.read('2026-09')).waits, 8, 'nothing is said of that one');
  // One for the supplementary return isn't for the first one.
  const more = {
    ...{ kind: 'supplementary', record: 4, filedOn: '2026-11-02' },
  };
  ok(t, await file(s.c, '2026-08', f, more), 'supplementary');
  ok(t, await s.say({ period: '2026-08', record: 5, answers }), 'answered');
  t.equal((await s.read('2026-09')).waits, 0, 'that one counts');
});

test.onFinish(() => void closeAll());
