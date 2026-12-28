/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): a filed [37] or [38] without an answer, and the bill or
 * sale that it can have been for is gone since: on its own month's return, or
 * cancelled. It is asked about on every return, and it can still be ticked.
 * Million đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { ZERO } from '../decimal';
import { dateFromISO } from '../money';
import { goneSince } from '../vat/filedGone';
import { filedReturns } from '../vat/filedReturns';
import { vatFiledPage } from '../vat/setVatFiled';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { customs, file } from './vatFiled403';

type Line = '37' | '38';
const M = (n: number) => String(n * 1e6);
const short = (s: unknown) => String(s ?? '').replace(/000000\.00/g, 'm');

/** `line` 38: late bills; 37: late sales. July to October, always tax to pay. */
async function begin(t: test.Test, line: Line) {
  const c = await company(MONTHLY);
  for (const m of ['07', '08', '09', '10', '11', '12'])
    await c.sell(100, `2026-${m}-02`);
  const sign = line === '38' ? -1 : 1;
  /** Files a month with `n` in the line, `own` less or more on its own lines. */
  let number = 0;
  const month = async (period: string, n = 0, own = 0, more: Any = {}) => {
    const net = 100 + sign * (n + own);
    const f = { '40': net, '43': 0, '37': 0, '38': 0, [line]: n };
    // After the last day, or it would take the first one's place.
    const filedOn = more.kind ? { filedOn: '2026-11-02' } : {};
    const r = await file(c, period, f, { ...filedOn, ...more });
    t.equal(r.status, 200, `${period} recorded ${r.payload?.error ?? ''}`);
    return ++number;
  };
  const late = async (n: number, day: string): Promise<Any> =>
    line === '38' ? c.buy([[n * 10, 1, '6422']], day) : c.sell(n, day);
  const read = async (period: string) => {
    const r = await c.read(period);
    const all = (r.ret.issues as Any[]).filter(
      (x) => x.code === 'FILED_HIGHER'
    );
    return {
      later: short(r.issue('FILED_LATER')?.message),
      text: all.map((x) => short(x.message)).join(' // '),
      gone: all.flatMap((x) =>
        (x.higher as Any[]).flatMap((h) =>
          (h.gone ?? []).map((g: Any) => [
            g.why,
            g.period ?? '',
            Number(g.amount) / 1e6,
            g.documents.join(),
          ])
        )
      ),
    };
  };
  const send = async (vatAnswered: Any) =>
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
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
  const say = (record: number, parts: Any[] | null) =>
    send({ period: '2026-09', record, answers: { [line]: parts } });
  const list = async () =>
    ((await vatFiledPage(c.fyo, '2026-09')) as Any).then.canBe as Any[];
  return { c, month, late, read, send, say, list };
}
const part = (d: Any, n: number) => ({
  ...{ of: d.of, period: d.period, way: d.way },
  vat: M(n),
});
const other = (line: Line, n: number) => ({
  ...{ of: 'else', period: '', way: line === '38' ? 'favour' : 'against' },
  vat: M(n),
});

for (const line of ['38', '37'] as const)
  test(`403 gone: on its own month’s return since, [${line}]`, async (t) => {
    const x = await begin(t, line);
    await x.month('2026-07');
    await x.month('2026-08');
    const bill = await x.late(5, '2026-08-20');
    const september = await x.month('2026-09', 7);
    const before = await x.read('2026-10');
    t.deepEqual(before.gone, [], 'while no return has it, nothing is gone');
    t.ok(before.later.includes(bill.name), 'and it is asked about as it was');
    await x.month('2026-08', 0, 5, { kind: 'supplementary', record: 2 });
    const twice = line === '38' ? 'deducted twice' : 'given back twice';
    const want = `so Pacioli takes ${String(
      bill.name
    )} (5m) to be on it. If that is right, and it or a part of it was in this [${line}] as well, it was ${twice}.`;
    for (const [period, first] of [
      ['2026-10', true],
      ['2026-11', false],
    ] as const) {
      const r = await x.read(period);
      t.deepEqual(r.gone, [['own', '2026-08', 5, bill.name]], period);
      t.ok(r.text.includes(want), `${period} says it: ${r.text}`);
      t.ok(
        r.text.startsWith(
          `[${line}] of the return for 2026-09 has 7m, and you haven’t said what it was for.`
        ),
        'with the figure'
      );
      t.equal(r.text.includes('isn’t in Pacioli'), first, 'the rest once');
      if (first) await x.month('2026-10');
    }
    const its = await x.list();
    t.deepEqual(
      its.map((d) => [d.of.split('/')[1], d.period, d.most, d.left, d.gone]),
      [[bill.name, '2026-08', '5000000.00', '0.00', true]],
      'the page lists it'
    );
    t.deepEqual(its[0].on[0].period, '2026-08', 'as on its own return');
    t.notOk(its[0].places, 'with nothing to say of where it is');
    // "I don’t know" doesn’t end the question.
    t.equal((await x.say(september, null)).status, 200, 'not known');
    t.equal((await x.read('2026-11')).gone.length, 1, 'still asked');
    const said = [part(its[0], 5), other(line, 2)];
    t.equal((await x.say(september, said)).status, 200, 'the truth, later');
    const after = await x.read('2026-11');
    t.deepEqual(after.text, '', 'nothing is asked any more');
    t.ok(after.later.includes('5m for 2026-08 was'), after.later);
    t.ok(after.later.includes(twice), 'and it is named, as told at once');
    const again = await x.list();
    t.equal(again.length > 0 && again[0].of, its[0].of, 'still on the list');
    t.equal((await x.say(september, said)).status, 200, 'and said once more');
    t.equal(
      (await x.say(september, [other(line, 7)])).status,
      200,
      'or something else'
    );
    const none = await x.read('2026-11');
    t.deepEqual([none.text, none.later], ['', ''], 'then nothing is named');
    t.end();
  });

for (const line of ['38', '37'] as const)
  test(`403 gone: cancelled since, [${line}]`, async (t) => {
    const x = await begin(t, line);
    await x.month('2026-07');
    await x.month('2026-08');
    const bill = await x.late(5, '2026-08-20');
    const september = await x.month('2026-09', 7);
    await bill.cancel();
    await x.month('2026-10');
    const want = `Cancelled since then: ${String(
      bill.name
    )} (5m). If that or a part of it was in this [${line}], the figure was too high by it.`;
    const r = await x.read('2026-11');
    t.deepEqual(r.gone, [['cancelled', '2026-08', 5, bill.name]]);
    t.ok(r.text.includes(want), r.text);
    const [its] = await x.list();
    t.equal(its?.paper?.cancelled, true, 'the page says so too');
    const said = [part(its, 5), other(line, 2)];
    t.equal((await x.say(september, said)).status, 200);
    const after = await x.read('2026-11');
    t.equal(after.text, '');
    t.ok(after.later.includes('that the books don’t have any more'), 'named');
    // Entered again, it is that bill that waits.
    const y = await begin(t, line);
    await y.month('2026-07');
    await y.month('2026-08');
    const old = await y.late(5, '2026-08-20');
    await y.month('2026-09', 7);
    await old.cancel();
    const anew = await y.late(5, '2026-08-20');
    const waits = await y.read('2026-10');
    t.deepEqual(waits.gone, [], 'nothing of it is gone');
    t.ok(waits.later.includes(anew.name), 'the new one is asked about');
    t.end();
  });

test('403 gone: a part, two of them, and what is somewhere else', async (t) => {
  const x = await begin(t, '38');
  await x.month('2026-07');
  await x.month('2026-08');
  const a = await x.late(11, '2026-08-20');
  const b = await x.late(6, '2026-08-21');
  await x.month('2026-09', 7);
  await b.cancel();
  await x.month('2026-08', 0, 11, { kind: 'supplementary', record: 2 });
  await x.month('2026-10');
  const r = await x.read('2026-11');
  t.deepEqual(r.gone, [
    ['own', '2026-08', 11, a.name],
    ['cancelled', '2026-08', 6, b.name],
  ]);
  // A return with the figure put right was told of neither.
  await x.month('2026-09', 2, 0, { kind: 'supplementary', record: 3 });
  t.deepEqual((await x.read('2026-11')).gone, [], 'another figure: none');
  t.end();
});

test('403 gone: with a credit, its supplementary return asks', async (t) => {
  // What that raised in [43] isn't carried on yet: the one question is enough.
  const c = await company(MONTHLY);
  await c.buy([[1000, 1, '6422']], '2026-07-02');
  const month = async (
    period: string,
    credit: number,
    n = 0,
    more: Any = {}
  ) => {
    const f = { '40': 0, '43': credit, '38': n };
    const r = await file(c, period, f, more);
    t.equal(r.status, 200, `${period} ${r.payload?.error ?? ''}`);
  };
  await month('2026-07', 100);
  await month('2026-08', 100);
  const bill = await c.buy([[50, 1, '6422']], '2026-08-20');
  await month('2026-09', 107, 7);
  await month('2026-08', 105, 0, {
    ...{ kind: 'supplementary', record: 2, filedOn: '2026-11-02' },
  });
  await month('2026-10', 107);
  const r = await c.read('2026-11');
  const higher = (r.issue('FILED_HIGHER')?.higher ?? []) as Any[];
  t.notOk(
    higher.some((h) => h.gone),
    'it isn’t asked twice'
  );
  const later = r.issue('FILED_LATER');
  t.equal(Number(later?.periods[0].waiting), 5e6, 'the change waits');
  t.ok(String(later?.message).includes('you haven’t said what it was for'));
  const page = (await vatFiledPage(c.fyo, '2026-09')) as Any;
  const of = `PurchaseInvoice/${String(bill.name)}`;
  t.ok(
    page.then.canBe.some((d: Any) => d.of === of),
    'the bill can be said'
  );
  t.end();
});

test('403 gone: said of a bill that was entered after', async (t) => {
  const x = await begin(t, '38');
  await x.month('2026-07');
  await x.month('2026-08');
  const september = await x.month('2026-09', 7);
  await x.late(5, '2026-08-20');
  const [d] = await x.list();
  const said = [part(d, 5), other('38', 2)];
  t.equal((await x.say(september, said)).status, 200);
  await x.month('2026-08', 0, 5, { kind: 'supplementary', record: 2 });
  t.deepEqual(
    (await x.list()).map((i) => i.of).filter((of) => of === d.of),
    [d.of],
    'its answer is on the list'
  );
  t.equal((await x.say(september, said)).status, 200, 'and can be given again');
  // Cancelled and entered again: the new one is on it, and the old one too.
  const y = await begin(t, '38');
  await y.month('2026-07');
  await y.month('2026-08');
  const old = await y.late(5, '2026-08-20');
  const record = await y.month('2026-09', 7);
  const was = [part((await y.list())[0], 5), other('38', 2)];
  t.equal((await y.say(record, was)).status, 200);
  await old.cancel();
  const anew = await y.late(5, '2026-08-20');
  const names = (await y.list()).map((i) => i.of.split('/')[1]);
  t.deepEqual(names.sort(), [old.name, anew.name].sort(), 'both');
  t.equal(
    (await y.say(record, was)).status,
    200,
    'the old answer still can be'
  );
  t.end();
});

test('403 gone: one line is said and the other isn’t', async (t) => {
  const x = await begin(t, '38');
  await x.month('2026-07');
  await x.month('2026-08');
  const bill = await x.late(5, '2026-08-20');
  const f = { '40': 96, '43': 0, '37': 3, '38': 7 };
  t.equal((await file(x.c, '2026-09', f)).status, 200);
  const said = [part((await x.list())[0], 5), other('38', 2)];
  t.equal((await x.say(3, said)).status, 200);
  await bill.cancel();
  const r = await x.read('2026-10');
  t.ok(r.later.includes('[37] of the return for 2026-09 has 3m'), r.later);
  t.deepEqual(r.gone, [], 'what is said of [38] isn’t asked about');
  // Not for the bill: then only [37] can have it, taken off.
  t.equal((await x.say(3, [other('38', 7)])).status, 200);
  t.deepEqual((await x.read('2026-10')).gone, [
    ['net', '2026-08', 5, bill.name],
  ]);
  t.end();
});

test('403 gone: a bill that was taken off a net [37]', async (t) => {
  const x = await begin(t, '37');
  await x.month('2026-07');
  await x.month('2026-08');
  const sale = await x.late(9, '2026-08-20');
  const bill = await x.c.buy([[20, 1, '6422']], '2026-08-21');
  const september = await x.month('2026-09', 7);
  await bill.cancel();
  const r = await x.read('2026-10');
  t.deepEqual(r.gone, [['net', '2026-08', 2, bill.name]]);
  t.ok(
    r.text.includes(
      `If ${String(
        bill.name
      )} (2m) or a part of it was taken off this [37], the figure was too low by it`
    ),
    r.text
  );
  t.ok(r.text.includes('that return may have been too low'), 'what then');
  t.ok(r.later.includes(sale.name), 'and the sale is asked about');
  // The sale as well: then it can have been too high, or too low.
  const y = await begin(t, '37');
  await y.month('2026-07');
  await y.month('2026-08');
  const both = [
    await y.late(9, '2026-08-20'),
    await y.c.buy([[20, 1, '6422']], '2026-08-21'),
  ];
  await y.month('2026-09', 7);
  for (const d of both) await d.cancel();
  const two = await y.read('2026-10');
  t.deepEqual(two.gone, [
    ['cancelled', '2026-08', 9, both[0].name],
    ['net', '2026-08', 2, both[1].name],
  ]);
  t.ok(two.text.includes('may have been too high or too low'), two.text);
  const list = await x.list();
  const of = (d: Any) => list.find((i) => i.of.endsWith(d.name));
  const said = [part(of(sale), 9), part(of(bill), 2)];
  t.equal((await x.say(september, said)).status, 200, 'as it was');
  await x.month('2026-10');
  const after = await x.c.read('2026-11');
  const p = after.issue('FILED_LATER')?.periods[0];
  t.deepEqual(
    [Number(p?.favour ?? 0), Number(p?.against ?? 0)],
    [0, 2e6],
    'it ends in 2m more to pay'
  );
  t.end();
});

test('403 gone: where a return before isn’t recorded', async (t) => {
  // [22] is from the books then: they say nothing of an earlier [38].
  for (const which of ['own', 'cancelled'] as const) {
    const x = await begin(t, '38');
    await x.month('2026-07');
    await x.month('2026-08');
    const bill = await x.late(5, '2026-08-20');
    await x.month('2026-09', 7);
    t.deepEqual((await x.read('2026-11')).gone, [], 'still on none');
    if (which === 'cancelled') await bill.cancel();
    else await x.month('2026-08', 0, 5, { kind: 'supplementary', record: 2 });
    const want = [[which, '2026-08', 5, bill.name]];
    t.deepEqual((await x.read('2026-10')).gone, want, 'right after');
    t.deepEqual((await x.read('2026-11')).gone, want, 'October has no record');
    t.deepEqual((await x.read('2026-12')).gone, want, 'nor November');
  }
  t.end();
});

test('403 gone: a record of before the documents were kept', async (t) => {
  for (const taken of [false, true]) {
    const x = await begin(t, '38');
    await x.month('2026-07');
    await x.month('2026-08');
    const bill = await x.late(5, '2026-08-20');
    await x.month('2026-09', 7);
    if (taken) {
      const r = await file(x.c, '2026-08', {}, {
        ...{ kind: 'undone', record: 2, filedOn: null },
        ...{ figures: null, shown: null },
      } as Any);
      t.equal(r.status, 200, 'taken back');
      await x.month('2026-08', 0, 5);
    } else await x.month('2026-08', 0, 5, { kind: 'supplementary', record: 2 });
    const filed = await filedReturns(x.c.fyo);
    const one = filed.all.find((r) => r.period === '2026-09');
    if (!one) throw new Error('no record');
    for (const n of one.last.snapshot?.named ?? []) delete n.items;
    const accounts = (await x.c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
    })) as { name: string }[];
    const of = (no: string) =>
      accounts.map((r) => r.name).filter((n) => n.startsWith(no));
    const gone = await goneSince(
      x.c.fyo,
      filed,
      one,
      {
        ...{ output: of('3331'), inputs: of('133'), foreign: false },
        ...{ billVatLeftOut: [], late: [] },
        periodStart: (day) => `${day.slice(0, 7)}-01`,
      },
      [],
      () => ({ left: ZERO, over: ZERO })
    );
    t.deepEqual(
      gone.parts.map((p) => [p.why, p.period, Number(p.amount) > 0, p.of]),
      taken
        ? [['other', '2026-08', true, []]]
        : [['own', '2026-08', true, [`PurchaseInvoice/${String(bill.name)}`]]],
      taken ? 'by its month alone' : 'by the bills that were entered then'
    );
    t.equal(gone.items.length, 1, 'and it can be ticked');
  }
  t.end();
});

test('403 gone: where the owner has said it is', async (t) => {
  for (const at of ['own', 'none'] as const) {
    const x = await begin(t, '38');
    await x.month('2026-07');
    await x.month('2026-08');
    const bill = await x.late(5, '2026-08-20');
    await x.month('2026-09', 7);
    const of = `PurchaseInvoice/${String(bill.name)}`;
    const places = [{ of, period: '2026-08', way: 'favour', at }];
    const r = await x.send({ period: '2026-09', places });
    t.equal(r.status, 200, String(r.payload?.error ?? ''));
    await bill.cancel();
    t.deepEqual((await x.read('2026-10')).gone, [], `${at}: not in this one`);
    // Nor can it be said of again: it is on no list of late documents.
    t.equal((await x.send({ period: '2026-09', places })).status, 409);
  }
  t.end();
});

test('403 gone: taken back by the supplier’s credit note', async (t) => {
  // The two come to nothing, so August's return reads as it was filed.
  const x = await begin(t, '38');
  await x.month('2026-07');
  await x.month('2026-08');
  const bill = await x.late(5, '2026-08-20');
  const september = await x.month('2026-09', 7);
  await x.c.giveBack(bill, 1, '2026-08-25');
  await x.month('2026-10');
  const r = await x.read('2026-11');
  t.deepEqual(r.gone, [['other', '2026-08', 5, '']]);
  t.ok(r.text.includes('it was taken back in the books'), r.text);
  const [its] = await x.list();
  t.equal(its?.of, `PurchaseInvoice/${String(bill.name)}`);
  const said = [part(its, 5), other('38', 2)];
  t.equal((await x.say(september, said)).status, 200);
  const after = await x.read('2026-11');
  t.equal(after.text, '');
  t.ok(after.later.includes('that the books don’t have any more'), 'named');
  t.end();
});

test('403 gone: VAT withheld for a contractor', async (t) => {
  const x = await begin(t, '38');
  const add = async (schemaName: string, values: Any) => {
    const doc = x.c.fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  await add('Party', {
    ...{ name: 'Alpha', role: 'Supplier', defaultAccount: x.c.acc('331') },
    ...{ foreignContractor: true, fctVatGroup: 'services' },
    ...{ fctCitLine: 'services', fctPriceIncludesTax: 'includes' },
  });
  await add('FctReturnChoice', {
    ...{ choice: 'fctContractors', year: '2026', value: '["Alpha"]' },
    ...{ approverId: 'Owner', reason: 'test', actionId: 'z' },
  });
  await x.month('2026-07');
  await x.month('2026-08');
  const amount = x.c.fyo.pesa(100e6);
  const paid = await add('JournalEntry', {
    ...{ entryType: 'Journal Entry', date: dateFromISO('2026-08-10') },
    accounts: [
      { account: x.c.acc('331'), party: 'Alpha', debit: amount },
      { account: x.c.acc('1121'), credit: amount },
    ],
  });
  await paid.submit();
  const september = await x.month('2026-09', 7);
  t.deepEqual((await x.read('2026-10')).gone, []);
  await x.month('2026-08', 0, 5, { kind: 'supplementary', record: 2 });
  await x.month('2026-10');
  const r = await x.read('2026-11');
  t.deepEqual(r.gone, [['other', '2026-08', 5, '']], 'by its month');
  t.ok(r.text.includes('Of what Pacioli named for 2026-08 then, 5m'), r.text);
  const [its] = await x.list();
  t.equal(its?.of, 'contractor/Alpha');
  const said = [part(its, 5), other('38', 2)];
  t.equal((await x.say(september, said)).status, 200);
  const after = await x.read('2026-11');
  t.equal(after.text, '');
  t.ok(after.later.includes('5m for 2026-08 was deducted twice'), after.later);
  t.end();
});

test('403 gone: VAT on imports', async (t) => {
  for (const cancelled of [false, true]) {
    const x = await begin(t, '38');
    await x.month('2026-07');
    await x.month('2026-08');
    const entry: Any = await customs(x.c, '2026-08-20', 5);
    const file3 = { '24a': 0, '40': 93, '43': 0, '38': 7 };
    t.equal((await file(x.c, '2026-09', file3)).status, 200);
    t.deepEqual((await x.read('2026-10')).gone, [], 'on no return: not gone');
    if (cancelled) await entry.cancel();
    else {
      const f = { '24a': 5, '40': 95, '43': 0 };
      const r = await file(x.c, '2026-08', f, {
        ...{ kind: 'supplementary', record: 2, filedOn: '2026-11-02' },
      });
      t.equal(r.status, 200, String(r.payload?.error ?? ''));
    }
    const f = { '24a': 0, '40': 100, '43': 0 };
    t.equal((await file(x.c, '2026-10', f)).status, 200);
    const r = await x.read('2026-11');
    t.deepEqual(r.gone, [['imports', '', 5, '']], cancelled ? 'cancelled' : '');
    t.ok(
      r.text.includes('Of the VAT on imports that Pacioli named then, 5m'),
      r.text
    );
    t.ok(
      (await x.list()).some((d) => d.of === 'imports'),
      'it can be ticked'
    );
  }
  t.end();
});

test('403 gone: VAT on imports that was given back', async (t) => {
  const x = await begin(t, '37');
  await x.month('2026-07');
  const entry: Any = await customs(x.c, '2026-08-20', 5);
  const send = async (period: string, f: Any, more: Any = {}) => {
    const r = await file(x.c, period, { '43': 0, ...f }, more);
    t.equal(r.status, 200, `${period} ${r.payload?.error ?? ''}`);
  };
  await send('2026-08', { '24a': 5, '40': 95 });
  await entry.cancel();
  await send('2026-09', { '24a': 0, '40': 107, '37': 7 });
  t.deepEqual((await x.read('2026-10')).gone, [], 'August still has it');
  await send(...(['2026-08', { '24a': 0, '40': 100 }] as const), {
    kind: 'supplementary',
    record: 2,
    filedOn: '2026-11-02',
  });
  t.deepEqual((await x.read('2026-10')).gone, [['imports', '', 5, '']]);
  t.end();
});

test('403 gone: VAT on imports, with a credit', async (t) => {
  // The supplementary return's change of [43] is asked about, and no more.
  for (const [line, how] of [
    ['38', 'supplementary'],
    ['37', 'supplementary'],
    ['38', 'cancelled'],
  ] as const) {
    const name = `[${line}] ${how}`;
    const c = await company(MONTHLY);
    await c.buy([[1000, 1, '6422']], '2026-07-02');
    const month = async (period: string, f: Any, more: Any = {}) => {
      const r = await file(c, period, { '40': 0, ...f }, more);
      t.equal(r.status, 200, `${name} ${period} ${r.payload?.error ?? ''}`);
    };
    const later = {
      ...{ kind: 'supplementary', record: 2, filedOn: '2026-11-02' },
    };
    await month('2026-07', { '43': 100 });
    if (line === '38') await month('2026-08', { '43': 100 });
    const entry: Any = await customs(c, '2026-08-20', 5);
    if (line === '38') {
      await month('2026-09', { '24a': 0, '43': 107, '38': 7 });
      if (how === 'cancelled') await entry.cancel();
      else await month('2026-08', { '24a': 5, '43': 105 }, later);
    } else {
      await month('2026-08', { '24a': 5, '43': 105 });
      await entry.cancel();
      await month('2026-09', { '24a': 0, '43': 98, '37': 7 });
      await month('2026-08', { '24a': 0, '43': 100 }, later);
    }
    const r = await c.read('2026-10');
    const higher = (r.issue('FILED_HIGHER')?.higher ?? []) as Any[];
    t.deepEqual(
      higher.flatMap((h) => (h.gone ?? []).map((g: Any) => g.why)),
      how === 'cancelled' ? ['imports'] : [],
      `${name}: asked about it`
    );
    if (how === 'cancelled') continue;
    const text = short(r.issue('FILED_LATER')?.message);
    t.ok(text.includes('supplementary return for 2026-08'), text);
    t.ok(text.includes('you haven’t said what it was for'), text);
  }
  t.end();
});

test('403 gone: cancelled, and another one entered for its month', async (t) => {
  // It can be the same bill under another number: only the rest is gone.
  const x = await begin(t, '38');
  await x.month('2026-07');
  await x.month('2026-08');
  const bill = await x.late(5, '2026-08-20');
  await x.month('2026-09', 7);
  await bill.cancel();
  const anew = await x.late(3, '2026-08-21');
  const r = await x.read('2026-10');
  t.deepEqual(r.gone, [['cancelled', '2026-08', 2, bill.name]]);
  t.ok(r.later.includes(anew.name), 'and the new one is asked about');
  await x.late(2, '2026-08-22');
  t.deepEqual((await x.read('2026-10')).gone, [], 'nothing is left of it');
  t.end();
});

test.onFinish(() => void closeAll());
