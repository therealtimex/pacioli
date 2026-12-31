/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 470: books in dollars, and a document's VND rate that is changed after
 * its month's VAT return was recorded as filed. The change is named by itself,
 * and is in no other document's amount. Synthetic (shared rule 9).
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { vndRateMoments } from 'models/regionalModels/vn/vndFigures';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { toStore } from '../vat/filedAnswers';
import { ratesChanged } from '../vat/filedRates';
import { filedReturns } from '../vat/filedReturns';
import { vatFiledPage } from '../vat/setVatFiled';
import { vndRatesView } from '../vndRateOwner';
import {
  closeAll as closeDollars,
  company as dollarCompany,
} from './taxCalendar393Kit';
import { closeAll, TOKEN } from './vatCompany287';
import { file, fileSaid } from './vatFiled403';
import { at } from './vatReturnMoment';

type Any = any;
const M = 1e6;
/** When the return is recorded, a rate changes, something else, and today. */
const [FILED, CHANGED, THEN, TODAY] = [22, 25, 26, 28].map(
  (d) => `2026-09-${d}T03:00:00.000Z`
);
const [OCTOBER, LATER] = ['2026-10-21', '2026-11-02'].map(
  (d) => `${d}T03:00:00.000Z`
);
const nameOf = (x: Any) => String(x?.name ?? x);
const typeOf = (sale: boolean) => (sale ? 'SalesInvoice' : 'PurchaseInvoice');
let n = 0;

/** August: VAT of $100 on a sale, $40 on a bill, at 25,000; then filed. */
async function filed(t: test.Test) {
  const c = (await dollarCompany('USD')) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  for (const [name, role, account] of [
    ['Khách Mỹ', 'Customer', '131'],
    ['NCC Mỹ', 'Supplier', '331'],
  ])
    await c.add('Party', {
      ...{ name, role, currency: 'USD' },
      defaultAccount: c.acc(account),
    });
  const dollars = async (sale: boolean, date: string, vat: number) =>
    nameOf(
      await c.add(
        typeOf(sale),
        {
          party: sale ? 'Khách Mỹ' : 'NCC Mỹ',
          account: c.acc(sale ? '131' : '331'),
          date: dateFromISO(date),
          ...{ currency: 'USD', exchangeRate: 1 },
          items: [
            {
              ...{ item: 'Tư vấn', quantity: 1, rate: c.fyo.pesa(vat * 10) },
              tax: sale ? 'VAT-10-OUT' : 'VAT-10-IN',
              account: c.acc(sale ? '5113' : '6422'),
            },
          ],
        },
        true
      )
    );
  const rate = async (sale: boolean, name: string, value: string) =>
    (
      await invokeAgentTool(c.fyo, 'set_vnd_rates', {
        idempotencyKey: `t470-rate-${++n}`,
        ...{ agentId: 'agent', reason: 'the e-invoice' },
        rates: [
          {
            ...{ referenceType: typeOf(sale), referenceName: name },
            ...{ rate: value, source: 'Sample e-invoice' },
          },
        ],
      })
    ).result as Any;
  const ok = (x: Any) => t.equal(x.status, 200, String(x.payload.error ?? ''));
  const sale = await dollars(true, '2026-08-05', 100);
  const bill = await dollars(false, '2026-08-06', 40);
  await at(FILED, async () => {
    await rate(true, sale, '25000');
    await rate(false, bill, '25000');
    ok(await fileSaid(c, '2026-08', { '40': 1.5, '43': 0 }));
  });
  /** What a month's page says: the changed documents, and the late amount. */
  const says = (period: string, day = TODAY) =>
    at(day, async () => {
      const { issues } = (
        await invokeAgentTool(c.fyo, 'get_vat_return', { period })
      ).result as Any;
      const of = (code: string) => issues.find((i: Any) => i.code === code);
      const x = of('VND_RATE_CHANGED');
      const late = of('FILED_LATER')?.periods[0];
      return {
        changed: (x?.changed ?? []).map((d: Any) => [
          ...[d.referenceName, Number(d.was), Number(d.rate)],
          ...[Number(d.vatOnSales), Number(d.vatToDeduct)],
        ]),
        periods: x?.periods ?? [],
        message: String(x?.message ?? ''),
        late: late && [
          Number(late.against) - Number(late.favour),
          Number(late.other),
        ],
      };
    });
  return { c, sale, bill, dollars, rate, ok, says };
}

test('issue 470: the documents whose rate changed are named, with their VAT', async (t) => {
  const { c, sale, bill, rate, says } = await filed(t);
  const quiet = await says('2026-08');
  t.deepEqual([quiet.changed, quiet.late], [[], undefined], 'nothing yet');
  const answer = await at(CHANGED, () => rate(true, sale, '26000'));
  t.deepEqual(answer.filedReturns?.periods, ['2026-08'], 'the agent is told');
  await at(CHANGED, () => rate(false, bill, '27000'));
  const own = await says('2026-08');
  t.deepEqual(
    [...own.changed].sort(),
    [
      [bill, 25000, 27000, 0, 80000],
      [sale, 25000, 26000, 100000, 0],
    ].sort(),
    'on its own page: each with its rates and what changed'
  );
  t.equal(own.late, undefined, 'and no difference that nothing explains');
  t.ok(own.message.includes('2600000.00 đồng now, 100000.00 more'), 'its VAT');
  const later = await says('2026-09');
  t.deepEqual(later.periods, ['2026-08'], 'a later page says where to look');
  t.deepEqual([later.changed, later.late], [[], undefined], 'and no amount');
  const view = await vndRatesView(c.fyo, '2026-08-01', '2026-08-31');
  t.deepEqual(
    view.recorded.map((x) => [x.filed?.period, Number(x.filed?.rate)]),
    [
      ['2026-08', 25000],
      ['2026-08', 25000],
    ],
    'the page of the rates knows the return and the rate then'
  );
  const calendar = await at(TODAY, () => c.calendar('2026-09-28'));
  t.ok(
    /A VND rate changed after the return for 2026-08/.test(
      JSON.stringify(calendar)
    ),
    'and the agent’s tax calendar says it'
  );
  const back = await at(THEN, () => rate(true, sale, '25000'));
  t.equal(back.filedReturns, undefined, 'changed back: nothing to check');
  await at(THEN, () => rate(false, bill, '25000'));
  t.deepEqual((await says('2026-08')).changed, [], 'and the notice is gone');
  t.deepEqual((await says('2026-09')).periods, [], 'everywhere');
  t.end();
});

for (const [what, isSale, late] of [
  ['a sale in đồng', true, 4 * M],
  ['a bill in đồng', false, -4 * M],
] as const)
  test(`issue 470: ${what} entered late has its own amount, without the changed rate`, async (t) => {
    const { c, sale, rate, says } = await filed(t);
    await at(CHANGED, () => rate(true, sale, '26000'));
    await at(THEN, () => c.invoice(isSale, '2026-08-20', 4 * M));
    for (const page of ['2026-08', '2026-09'])
      t.deepEqual((await says(page)).late, [late, 0], page);
    t.equal((await says('2026-08')).changed.length, 1, 'the rate by itself');
    t.end();
  });

test('issue 470: a sale in dollars entered late, its rate changed since; one cancelled', async (t) => {
  const { c, sale, dollars, rate, says } = await filed(t);
  await at(CHANGED, () => rate(true, sale, '26000'));
  const late = await dollars(true, '2026-08-20', 10);
  await at(CHANGED, () => rate(true, late, '20000'));
  await at(THEN, () => rate(true, late, '30000'));
  const both = await says('2026-08');
  t.deepEqual(both.late, [300000, 0], 'all of it is late, by today’s rate');
  t.deepEqual(
    both.changed.map((x: Any) => x[0]),
    [sale],
    'the filed one'
  );
  await at(THEN, async () =>
    (await c.fyo.doc.getDoc('SalesInvoice', sale)).cancel()
  );
  const gone = await says('2026-08');
  t.deepEqual(gone.changed, [], 'a cancelled one has no rate to compare');
  t.deepEqual(gone.late, [300000 - 2500000, 0], 'it goes as it was filed');
  t.end();
});

test('issue 470: a supplementary return with the new rate ends it', async (t) => {
  const { c, sale, rate, ok, says } = await filed(t);
  await at(CHANGED, () => rate(true, sale, '26000'));
  await at(THEN, async () => {
    const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    const more = { kind: 'supplementary', record: page.record.record };
    ok(
      await fileSaid(
        c,
        '2026-08',
        { '40': 1.6, '43': 0 },
        { ...more, filedOn: '2026-09-26' }
      )
    );
  });
  t.deepEqual((await says('2026-08')).changed, [], 'on its own page');
  t.deepEqual((await says('2026-09')).periods, [], 'and on later ones');
  t.end();
});

/** The rate goes up, and September's return has the 100,000 in [37]. */
async function answered(t: test.Test) {
  const its = await filed(t);
  const { c, sale, rate, ok } = its;
  await at(CHANGED, () => rate(true, sale, '26000'));
  await at(OCTOBER, async () => {
    const { now } = (await vatFiledPage(c.fyo, '2026-09')) as Any;
    const of = `rate/SalesInvoice/${sale}`;
    const item = now.canBe.find((x: Any) => x.of === of);
    t.deepEqual(
      [item?.period, item?.way, Number(item?.left)],
      ['2026-08', 'against', 100000],
      'it is on the list of what [37] can be for'
    );
    const part = { of, period: '2026-08', way: 'against', vat: '100000' };
    ok(
      await file(
        c,
        '2026-09',
        { '37': 0.1, '40': 0.1, '43': 0 },
        { answers: { '37': [part] } }
      )
    );
  });
  const says = (period = '2026-10', day = LATER) => its.says(period, day);
  return { ...its, says };
}

test('issue 470: once the owner says that [37] has it, nothing is left to name', async (t) => {
  const { c, sale, bill, rate, says } = await answered(t);
  for (const page of ['2026-08', '2026-10']) {
    const { changed, periods, late } = await says(page);
    t.deepEqual([changed, periods, late], [[], [], undefined], page);
  }
  const { countedFor } = (await vatFiledPage(c.fyo, '2026-09')) as Any;
  t.equal(countedFor[0].parts[0].of, `rate/SalesInvoice/${sale}`, 'it says so');
  await at(LATER, () => rate(false, bill, '26000'));
  t.deepEqual((await says()).periods, ['2026-08'], 'another one is named');
  t.end();
});

test('issue 470: the rate changes again: the answer is for its own amount only', async (t) => {
  const { sale, rate, says } = await answered(t);
  await at(LATER, () => rate(true, sale, '27000'));
  const more = await says('2026-08');
  t.ok(more.message.includes('100000.00 đồng is still missing'), more.message);
  t.deepEqual((await says()).periods, ['2026-08'], 'the later page too');
  await at(LATER, () => rate(true, sale, '25000'));
  const back = await says('2026-08');
  t.ok(
    /the return for 2026-09 has 100000.00 đồng in \[37\] because of the change/.test(
      back.message
    ),
    back.message
  );
  t.notOk(back.message.includes('e-invoice'), 'no document to compare');
  t.deepEqual((await says()).periods, ['2026-08'], 'and later pages say it');
  await at(LATER, () => rate(true, sale, '25500'));
  const part = (await says('2026-08')).message;
  t.ok(part.includes('50000.00 đồng too much tax'), 'back in part');
  await at(LATER, () => rate(true, sale, '26000'));
  t.deepEqual((await says('2026-08')).changed, [], 'as answered: silent again');
  t.end();
});

test('issue 470: a bill, in [38] of two returns with something else, and its rate goes back', async (t) => {
  const { c, bill, rate, ok, says } = await filed(t);
  const of = `rate/PurchaseInvoice/${bill}`;
  const say = (vat: number) => ({
    ...{ of, period: '2026-08', way: 'favour', vat: String(vat) },
  });
  const more = { of: 'else', period: '', way: 'favour', vat: '30000' };
  await at(CHANGED, () => rate(false, bill, '27000'));
  await at(OCTOBER, async () =>
    ok(
      await file(
        c,
        '2026-09',
        { '38': 0.08, '40': 0, '43': 0.08 },
        { answers: { '38': [say(50000), more] } }
      )
    )
  );
  const open = await says('2026-08', LATER);
  t.ok(open.message.includes('30000.00 đồng too much tax'), open.message);
  await at('2026-11-23T03:00:00.000Z', async () =>
    ok(
      await file(
        c,
        '2026-10',
        { '38': 0.03, '40': 0, '43': 0.11 },
        { answers: { '38': [say(30000)] } }
      )
    )
  );
  const DECEMBER = '2026-12-02T03:00:00.000Z';
  t.deepEqual((await says('2026-11', DECEMBER)).periods, [], 'all of it');
  await at(DECEMBER, () => rate(false, bill, '25000'));
  const { message } = await says('2026-08', DECEMBER);
  for (const [month, amount] of [
    ['2026-09', '50000.00'],
    ['2026-10', '30000.00'],
  ])
    t.ok(
      message.includes(`return for ${month} has ${amount} đồng in [38]`),
      `${month}: only the rate’s part`
    );
  t.end();
});

test('issue 470: returns by quarter', async (t) => {
  const c = (await dollarCompany('USD')) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const set = (await handleApprovalsRequest(
    {
      ...{ method: 'POST', action: 'settings', query: {} },
      body: {
        taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
        ...{ approverId: 'Chủ', approverKind: 'human', reason: 'test' },
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;
  t.equal(set.status, 200, String(set.payload.error ?? ''));
  // VAT paid on an import, $100 of it, as a journal entry.
  const entry = await c.entry('2026-08-10', [
    ['1331', 100],
    ['1121-01', -100],
    ['33312', -100],
    ['33312', 100],
  ]);
  const [FIRST, THEN_, LAST] = ['10-22', '10-25', '10-28'].map(
    (d) => `2026-${d}T03:00:00.000Z`
  );
  await at(FIRST, async () => {
    await c.rate(entry, '25000');
    const r = await fileSaid(
      c,
      '2026-Q3',
      { '24a': 2.5, '40': 0, '43': 2.5 },
      { filedOn: '2026-10-22' }
    );
    t.equal(r.status, 200, String(r.payload.error ?? ''));
  });
  await at(THEN_, () => c.rate(entry, '26000'));
  const read = (period: string) =>
    at(LAST, async () => {
      const { issues } = (
        await invokeAgentTool(c.fyo, 'get_vat_return', { period })
      ).result as Any;
      return issues.find((i: Any) => i.code === 'VND_RATE_CHANGED');
    });
  const own = await read('2026-Q3');
  t.deepEqual(
    own?.changed.map((x: Any) => [x.referenceName, Number(x.vatToDeduct)]),
    [[entry, 100000]],
    'the import’s entry, on the quarter’s own page'
  );
  t.ok(own?.message.includes('customs payment slip'), 'and what to look at');
  t.deepEqual((await read('2026-Q4'))?.periods, ['2026-Q3'], 'the next one');
  t.end();
});

test('issue 470: a supplementary return without the amount ends it', async (t) => {
  const { c, sale, rate, ok, says } = await answered(t);
  await at(LATER, () => rate(true, sale, '25000'));
  t.deepEqual((await says()).periods, ['2026-08'], 'too much is on it');
  await at(LATER, async () => {
    const page = (await vatFiledPage(c.fyo, '2026-09')) as Any;
    ok(
      await file(
        c,
        '2026-09',
        { '37': 0, '40': 0, '43': 0 },
        {
          ...{ kind: 'supplementary', record: page.record.record },
          filedOn: '2026-11-02',
        }
      )
    );
  });
  t.deepEqual((await says()).periods, [], 'later pages');
  t.deepEqual((await says('2026-08')).changed, [], 'and its own');
  t.end();
});

test('issue 470: the page of the return with the answer lists the rate once, also once it is as it was', async (t) => {
  const { c, sale, rate, ok } = await answered(t);
  const listed = () =>
    at(LATER, async () => {
      const page = (await vatFiledPage(c.fyo, '2026-09')) as Any;
      const its = [...(page.then?.canBe ?? []), ...(page.now?.canBe ?? [])];
      const of = (x: Any) => String(x?.of).startsWith('rate/');
      return {
        page,
        now: (page.now?.canBe ?? [])
          .filter(of)
          .map((x: Any) => [x.way, Number(x.most), x.gone ?? null]),
        all: its.filter(of).length,
      };
    });
  t.deepEqual((await listed()).now, [['against', 100000, null]], 'it stays');
  await at(LATER, () => rate(true, sale, '25000'));
  const { page, now } = await listed();
  // It is this return that has too much now: later ones name that.
  t.deepEqual(now, [['against', 100000, true]], 'so the answer can be kept');
  await at(LATER, async () =>
    ok(
      await file(
        c,
        '2026-09',
        { '37': 0.1, '40': 0.1, '43': 0 },
        {
          ...{ kind: 'corrected', record: page.record.record },
          answers: page.answers,
        }
      )
    )
  );
  t.equal(
    (await listed()).page.answers['37'][0].of,
    `rate/SalesInvoice/${sale}`
  );
  t.end();
});

test('issue 470: the document is cancelled after the answer: all of its VAT goes, on both returns', async (t) => {
  const { c, sale, says } = await answered(t);
  await at(LATER, async () =>
    (await c.fyo.doc.getDoc('SalesInvoice', sale)).cancel()
  );
  t.deepEqual((await says()).late, [-2600000, 0], '2,500,000 and 100,000');
  t.end();
});

/** What a return's own page says of Pacioli's figures beside the filed ones. */
const differsOn = (c: Any, period: string) =>
  at(LATER, async () => {
    const { issues } = (
      await invokeAgentTool(c.fyo, 'get_vat_return', { period })
    ).result as Any;
    const its = issues.find((i: Any) => i.code === 'FILED_DIFFERS');
    return String(its?.message ?? '');
  });

/** September has the 100,000 in [37]; then August is filed again. */
async function onBoth(t: test.Test, figures: Record<string, number>) {
  const its = await answered(t);
  await at(LATER, async () => {
    const page = (await vatFiledPage(its.c.fyo, '2026-08')) as Any;
    its.ok(
      await fileSaid(its.c, '2026-08', figures, {
        ...{ kind: 'supplementary', record: page.record.record },
        filedOn: '2026-11-02',
      })
    );
  });
  return its;
}

test('issue 470: in [37] of a later return, and then in a supplementary one as well', async (t) => {
  const { c, sale, ok, says } = await onBoth(t, { '40': 1.6, '43': 0 });
  t.deepEqual((await says()).periods, ['2026-08'], 'a later page says it');
  const own = await says('2026-08');
  t.deepEqual(own.changed, [[sale, 26000, 26000, 0, 0]], 'the document');
  t.ok(
    own.message.includes(
      `${sale} — The exchange rate adjustment of 100000.00 VND appears twice, in box [37] for 2026-09 and in the return for 2026-08 recorded afterwards. Show both returns`
    ),
    own.message
  );
  t.equal(own.late, undefined, 'and no other notice has the amount');
  // October takes it back in [38]: then it is declared once.
  await at('2026-11-21T03:00:00.000Z', async () => {
    const { now } = (await vatFiledPage(c.fyo, '2026-10')) as Any;
    const of = `rate/SalesInvoice/${sale}`;
    const item = now.canBe.find((x: Any) => x.of === of);
    t.deepEqual(
      [item?.way, Number(item?.left)],
      ['favour', 100000],
      'for [38]'
    );
    const part = { of, period: '2026-08', way: 'favour', vat: '100000' };
    ok(
      await file(
        c,
        '2026-10',
        { '38': 0.1, '40': 0, '43': 0.1 },
        { answers: { '38': [part] } }
      )
    );
  });
  for (const [page, name] of [
    ['2026-08', 'its own page'],
    ['2026-11', 'later pages'],
  ]) {
    const { changed, periods } = await says(page);
    t.deepEqual([changed, periods], [[], []], `settled: ${name}`);
  }
  t.end();
});

test('issue 470: a supplementary return filed without what [37] has: nothing to say', async (t) => {
  const { c, ok, says } = await onBoth(t, { '40': 1.5, '43': 0 });
  for (const page of ['2026-08', '2026-10']) {
    const { changed, periods, late } = await says(page);
    // Before: "the return was too low ... a supplementary return ... with
    // interest", for what [37] of September had already.
    t.deepEqual([changed, periods, late], [[], [], undefined], page);
  }
  const differs = () => differsOn(c, '2026-08');
  const said = await differs();
  t.match(said, /100000\.00 of it is in \[37\] of the return for 2026-09\./);
  t.match(said, /Nothing of it is left to correct\./);
  // September's record is corrected: it had nothing in [37].
  await at(LATER, async () => {
    const page = (await vatFiledPage(c.fyo, '2026-09')) as Any;
    ok(
      await file(
        c,
        '2026-09',
        { '37': 0, '40': 0, '43': 0 },
        { kind: 'corrected', record: page.record.record }
      )
    );
  });
  t.deepEqual((await says('2026-08')).late, [100000, 0], 'now it is missing');
  t.match(await differs(), /nothing recorded here says why/, 'and nowhere');
  t.end();
});

test('issue 470: filed without what [37] has, then the sale is cancelled: all that both have', async (t) => {
  const { c, sale, says } = await onBoth(t, { '40': 1.5, '43': 0 });
  await at(LATER, async () =>
    (await c.fyo.doc.getDoc('SalesInvoice', sale)).cancel()
  );
  t.deepEqual((await says()).late, [-2600000, 0], '2,500,000 and 100,000');
  t.end();
});

test('issue 470: filed without more than [37] has: the rest is named', async (t) => {
  const { c, says } = await onBoth(t, { '40': 1.45, '43': 0 });
  t.deepEqual((await says('2026-08')).late, [50000, 0], '150,000 less 100,000');
  t.match(await differsOn(c, '2026-08'), /100000\.00 of it is in \[37\]/);
  t.end();
});

test('issue 470: filed with what [37] has, and too low for another reason: both are named', async (t) => {
  const { c, says } = await onBoth(t, { '40': 1.57, '43': 0 });
  const own = await says('2026-08');
  t.match(own.message, /of 100000\.00 VND appears twice/);
  t.deepEqual(own.late, [30000, 0], 'on its own page');
  t.deepEqual((await says()).late, [30000, 0], 'and on later ones');
  t.match(await differsOn(c, '2026-08'), /nothing recorded here says why/);
  t.end();
});

/**
 * September has the change in [37] or [38], August gets a supplementary return,
 * and then September one as well, with the same [37]. By the new rate, whether
 * August's has the change, and what September's has in [37] then.
 */
for (const [what, dong, isOnBoth, inSeptember, offered, periods] of [
  ['up, not in August', 26000, false, 100000, 0, []],
  ['down, not in August', 24000, false, -100000, 0, []],
  ['up, in August too', 26000, true, 100000, 100000, ['2026-08']],
  ['down, in August too', 24000, true, -100000, -100000, ['2026-08']],
  // It takes the adjustment out again: then August's is too low by it.
  ['up, not in August, and taken out', 26000, false, 0, -100000, []],
  ['up, in August, and taken out', 26000, true, 0, 0, []],
  ['up, not in August, and part taken out', 26000, false, 60000, -40000, []],
] as const)
  test(`issue 470: a supplementary return for September after August's: the rate went ${what}`, async (t) => {
    const { c, sale, rate, ok, says } = await filed(t);
    const of = `rate/SalesInvoice/${sale}`;
    const lines = (vat: number) => {
      const line = vat > 0 ? '37' : '38';
      const way = vat > 0 ? 'against' : 'favour';
      const part = { of, period: '2026-08', way, vat: String(Math.abs(vat)) };
      const figures: Record<string, number> = {
        ...(vat ? { [line]: Math.abs(vat) / M } : { '37': 0 }),
        ...{ '40': Math.max(vat, 0) / M, '43': Math.max(-vat, 0) / M },
      };
      return { figures, answers: vat ? { [line]: [part] } : {} };
    };
    const change = (dong - 25000) * 100;
    const again = async (period: string, figures: Any, more: Any) => {
      const { record } = (await vatFiledPage(c.fyo, period)) as Any;
      ok(
        await file(c, period, figures, {
          ...{ kind: 'supplementary', record: record.record, ...more },
        })
      );
    };
    await at(CHANGED, () => rate(true, sale, String(dong)));
    await at(OCTOBER, async () => {
      const { figures, answers } = lines(change);
      ok(await file(c, '2026-09', figures, { answers }));
    });
    await at(LATER, () =>
      again(
        '2026-08',
        { '40': (1500000 + (isOnBoth ? change : 0)) / M, '43': 0 },
        { filedOn: '2026-11-02' }
      )
    );
    await at('2026-11-05T03:00:00.000Z', () => {
      const { figures, answers } = lines(inSeptember);
      return again('2026-09', figures, { answers, filedOn: '2026-11-05' });
    });
    const { now } = (await at('2026-11-21T03:00:00.000Z', () =>
      vatFiledPage(c.fyo, '2026-10')
    )) as Any;
    const left = now.canBe
      .filter((x: Any) => x.period === '2026-08')
      .reduce(
        (n: number, x: Any) =>
          n + (x.way === 'favour' ? Number(x.left) : -Number(x.left)),
        0
      );
    t.equal(left, offered, 'what October can put right');
    const own = await says('2026-08', '2026-11-21T03:00:00.000Z');
    t.equal(/appears twice/.test(own.message), periods.length > 0, 'its page');
    const later = await says('2026-10', '2026-11-21T03:00:00.000Z');
    t.deepEqual(later.periods, periods, 'later pages');
    t.end();
  });

test('issue 470: only the return that takes it back is left: the tax is missing', async (t) => {
  const { c, sale, ok, says } = await onBoth(t, { '40': 1.6, '43': 0 });
  const of = `rate/SalesInvoice/${sale}`;
  const part = { of, period: '2026-08', way: 'favour', vat: '100000' };
  const end = '2026-12-21T03:00:00.000Z';
  const left = () =>
    at(end, async () => {
      const { now } = (await vatFiledPage(c.fyo, '2026-11')) as Any;
      return now.canBe
        .filter((x: Any) => x.of === of && Number(x.left))
        .map((x: Any) => [x.way, Number(x.left)]);
    });
  await at('2026-11-20T03:00:00.000Z', async () =>
    ok(
      await file(
        c,
        '2026-10',
        { '38': 0.1, '40': 0, '43': 0.1 },
        { answers: { '38': [part] } }
      )
    )
  );
  t.deepEqual(await left(), [], 'declared once: nothing to put right');
  t.deepEqual((await says('2026-11', end)).periods, [], 'and nothing to say');
  // September is filed again, without it. Then August has it, and October
  // takes it back: it is declared nowhere.
  await at('2026-12-02T03:00:00.000Z', async () => {
    const { record } = (await vatFiledPage(c.fyo, '2026-09')) as Any;
    const more = { kind: 'supplementary', record: record.record };
    ok(
      await file(
        c,
        '2026-09',
        { '37': 0, '40': 0, '43': 0 },
        { ...more, filedOn: '2026-12-02' }
      )
    );
  });
  t.deepEqual(await left(), [['against', 100000]], 'for [37] of November');
  t.deepEqual((await says('2026-11', end)).periods, ['2026-08'], 'it is said');
  const { message, late } = await says('2026-08', end);
  t.ok(message.includes(sale), message);
  t.match(message, /100000\.00 .*in \[38\]/, 'which return has it');
  t.equal(late, undefined, 'and no other notice has the amount');
  t.end();
});

test('issue 470: twice, also after a further return for each of the two months', async (t) => {
  const { c, sale, ok, says } = await onBoth(t, { '40': 1.6, '43': 0 });
  const of = `rate/SalesInvoice/${sale}`;
  const part = { of, period: '2026-08', way: 'against', vat: '100000' };
  for (const [period, filedOn, figures, answers] of [
    ['2026-09', '2026-11-05', { '37': 0.1, '40': 0.1, '43': 0 }, [part]],
    ['2026-08', '2026-11-06', { '40': 1.6, '43': 0 }, null],
  ] as const)
    await at(`${filedOn}T03:00:00.000Z`, async () => {
      const { record } = (await vatFiledPage(c.fyo, period)) as Any;
      ok(
        await file(c, period, figures, {
          ...{ kind: 'supplementary', record: record.record, filedOn },
          ...(answers ? { answers: { '37': answers } } : {}),
        })
      );
    });
  const { message } = await says('2026-08');
  t.match(message, /of 100000\.00 VND appears twice/, message);
  t.end();
});

test('issue 470: filed too low before the rate changed: [37] of later is no reason for that', async (t) => {
  const { c, sale, rate, ok } = await filed(t);
  await at(THEN, async () => {
    const { record } = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    ok(
      await fileSaid(
        c,
        '2026-08',
        { '40': 1.4, '43': 0 },
        { kind: 'corrected', record: record.record }
      )
    );
  });
  await at(TODAY, () => rate(true, sale, '26000'));
  await at(OCTOBER, async () => {
    const of = `rate/SalesInvoice/${sale}`;
    const part = { of, period: '2026-08', way: 'against', vat: '100000' };
    const figures = { '37': 0.1, '40': 0.1, '43': 0 };
    ok(await file(c, '2026-09', figures, { answers: { '37': [part] } }));
  });
  t.match(await differsOn(c, '2026-08'), /nothing recorded here says why/);
  t.end();
});

/** A sale and another one: what [37] has of each, and what August is without. */
for (const [what, sales, without, twice, late] of [
  // By dollars of VAT and the new rate: 100,000 and 120,000 đồng.
  ['the first', [60, 27000], 100000, [1], undefined],
  ['the second', [60, 27000], 120000, [0], undefined],
  ['both', [60, 27000], 220000, [], undefined],
  ['neither', [60, 27000], 0, [0, 1], undefined],
  // Of two that are the same, nobody can tell which: both are named as twice,
  // and what the return is too low by as well, so that the total is right.
  ['one of two alike', [100, 26000], 100000, [0, 1], [100000, 0]],
] as const)
  test(`issue 470: two rates in [37], the supplementary return is without ${what}`, async (t) => {
    const its = await filed(t);
    const { c, dollars, rate, ok } = its;
    const [vat, now] = sales;
    const second = await at(CHANGED, async () => {
      const name = await dollars(true, '2026-08-07', vat);
      await rate(true, name, '25000');
      return name;
    });
    const names = [its.sale, second];
    const again = async (net: number, day: string) => {
      const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
      const more = { kind: 'supplementary', record: page.record.record };
      const figures = { '40': net / M, '43': 0 };
      ok(await fileSaid(c, '2026-08', figures, { ...more, filedOn: day }));
    };
    const all = 1500000 + vat * 25000;
    await at(CHANGED, () => again(all, '2026-09-25'));
    await at(THEN, async () => {
      await rate(true, its.sale, '26000');
      await rate(true, second, String(now));
    });
    const more = [100000, vat * (now - 25000)];
    const both = more[0] + more[1];
    await at(OCTOBER, async () => {
      const parts = names.map((name, i) => ({
        ...{ of: `rate/SalesInvoice/${name}`, period: '2026-08' },
        ...{ way: 'against', vat: String(more[i]) },
      }));
      const figures = { '37': both / M, '40': both / M, '43': 0 };
      ok(await file(c, '2026-09', figures, { answers: { '37': parts } }));
    });
    await at(LATER, () => again(all + both - without, '2026-11-02'));
    const own = await its.says('2026-08', LATER);
    t.deepEqual(
      own.changed.map((x: Any) => x[0]).sort(),
      twice.map((i) => names[i]).sort(),
      'named as twice'
    );
    const after = await its.says('2026-10', LATER);
    t.deepEqual([own.late, after.late], [late, late], 'what is too low');
    t.deepEqual(after.periods, twice.length ? ['2026-08'] : [], 'later pages');
    // What October's page offers comes to what was declared too much.
    const { now: page } = (await at('2026-11-21T03:00:00.000Z', () =>
      vatFiledPage(c.fyo, '2026-10')
    )) as Any;
    const offered = page.canBe
      .filter((x: Any) => x.period === '2026-08')
      .reduce(
        (n: number, x: Any) =>
          n + (x.way === 'favour' ? Number(x.left) : -Number(x.left)),
        0
      );
    t.equal(offered, both - without, 'the two lines together');
    t.end();
  });

for (const [what, net, isTwice] of [
  ['with it as well: deducted twice', 1.46, true],
  ['filed without it', 1.5, false],
] as const)
  test(`issue 470: a bill in [38], then a supplementary return ${what}`, async (t) => {
    const { c, bill, rate, ok, says } = await filed(t);
    await at(CHANGED, () => rate(false, bill, '26000'));
    const of = `rate/PurchaseInvoice/${bill}`;
    const part = { of, period: '2026-08', way: 'favour', vat: '40000' };
    await at(OCTOBER, async () =>
      ok(
        await file(
          c,
          '2026-09',
          { '38': 0.04, '40': 0, '43': 0.04 },
          { answers: { '38': [part] } }
        )
      )
    );
    await at(LATER, async () => {
      const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
      const more = { kind: 'supplementary', record: page.record.record };
      ok(
        await fileSaid(
          c,
          '2026-08',
          { '40': net, '43': 0 },
          { ...more, filedOn: '2026-11-02' }
        )
      );
    });
    const own = await says('2026-08', LATER);
    t.deepEqual(own.changed.length, isTwice ? 1 : 0, 'its own page');
    t.equal(
      /of 40000\.00 VND appears twice, in box \[38\]/.test(own.message),
      isTwice
    );
    const { periods } = await says('2026-10', LATER);
    t.deepEqual(periods, isTwice ? ['2026-08'] : [], 'later pages');
    t.end();
  });

test('issue 470: the rate went back before the supplementary return: not called twice', async (t) => {
  const { c, sale, rate, ok, says } = await answered(t);
  await at(LATER, async () => {
    await rate(true, sale, '25000');
    const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    const more = { kind: 'supplementary', record: page.record.record };
    ok(
      await fileSaid(
        c,
        '2026-08',
        { '40': 1.5, '43': 0 },
        { ...more, filedOn: '2026-11-02' }
      )
    );
  });
  const { message } = await says('2026-08');
  t.ok(/has the same rate again/.test(message), message);
  t.notOk(/appears twice/.test(message), 'the August return has none of it');
  t.end();
});

test('issue 470: Month end says which return to open, or what two returns have', async (t) => {
  const close = async (c: Any, toDate: string) => {
    const { result } = await invokeAgentTool(c.fyo, 'get_period_close_check', {
      fromDate: `${toDate.slice(0, 8)}01`,
      toDate,
    });
    const { ratesAfterReturn, ready } = result as Any;
    return {
      ready,
      said: (ratesAfterReturn ?? []).map((x: Any) => [x.period, x.message]),
    };
  };
  const one = await filed(t);
  const before = await close(one.c, '2026-09-30');
  t.deepEqual(before.said, [], 'nothing changed');
  await at(CHANGED, () => one.rate(true, one.sale, '26000'));
  for (const day of ['2026-08-31', '2026-09-30']) {
    const { said, ready } = await close(one.c, day);
    t.deepEqual(
      said,
      [
        [
          '2026-08',
          'A VND exchange rate changed after the return for 2026-08 was recorded. Open that return and check any later adjustments before filing.',
        ],
      ],
      day
    );
    if (day === '2026-09-30') t.equal(ready, before.ready, 'a reminder only');
  }
  t.deepEqual((await close(one.c, '2026-07-31')).said, [], 'not earlier');
  const both = await onBoth(t, { '40': 1.6, '43': 0 });
  const { said } = await close(both.c, '2026-10-31');
  t.equal(said.length, 1);
  t.ok(/appears twice, in box \[37\] for 2026-09/.test(said[0][1]), said[0][1]);
  t.notOk(/Open that return/.test(said[0][1]), 'not both sentences');
  const done = await answered(t);
  t.deepEqual((await close(done.c, '2026-10-31')).said, [], 'answered: none');
  t.end();
});

/** $10 of VAT on a sale and on a cost, each entry at 25,000 by its own line. */
const entriesOf = async (c: Any, month: string) => [
  nameOf(
    await c.entry(`${month}-15`, [
      ['1121-09', 110, 2750000],
      ['5113', -100],
      ['33311', -10],
    ])
  ),
  nameOf(
    await c.entry(`${month}-16`, [
      ['6422', 100],
      ['1331', 10],
      ['1121-09', -110, 2750000],
    ])
  ),
];
const entryRate = (c: Any, name: string, value: string) =>
  invokeAgentTool(c.fyo, 'set_vnd_rates', {
    idempotencyKey: `t470-rate-${++n}`,
    ...{ agentId: 'agent', reason: 'the e-invoice' },
    rates: [
      {
        ...{ referenceType: 'JournalEntry', referenceName: name },
        ...{ rate: value, source: 'Sample e-invoice' },
      },
    ],
  });

/**
 * By what September's return has for it: nothing, more, less, another amount
 * than the rate's own; and whether the rate changes once more after that.
 */
for (const [what, k, said, isAgain, asked] of [
  ['a sale, nothing said', 0, 0, false, true],
  ['a cost, nothing said', 1, 0, false, true],
  ['a sale, in [37]', 0, 20000, false, false],
  ['a cost, in [38]', 1, -20000, false, false],
  ['a sale, all its VAT in [37]', 0, 270000, false, false],
  ['a sale, a part of it in [38]', 0, -7000, false, false],
  ['a sale, in [37], and another rate since', 0, 20000, true, true],
  ['a sale, in [37], and the old rate again', 0, 20000, 'back', true],
] as const)
  test(`issue 470: a journal entry's changed rate asks, and names no amount: ${what}`, async (t) => {
    const { c, ok, says } = await filed(t);
    // In August's books when its return is recorded once more.
    const names = await at(CHANGED, () => entriesOf(c, '2026-08'));
    await at(CHANGED, async () => {
      const { record } = (await vatFiledPage(c.fyo, '2026-08')) as Any;
      ok(
        await fileSaid(
          c,
          '2026-08',
          { '40': 1.5, '43': 0 },
          { kind: 'resent', record: record.record }
        )
      );
    });
    const entry = names[k];
    const of = `rate/JournalEntry/${entry}`;
    await at(TODAY, () => entryRate(c, entry, '27000'));
    const { now } = (await at(OCTOBER, () =>
      vatFiledPage(c.fyo, '2026-09')
    )) as Any;
    const its = now.canBe.filter((x: Any) => x.of === of);
    t.deepEqual(
      its.map((x: Any) => [x.way, Number(x.most), Number(x.left), x.asks]),
      [
        ['against', 0, 0, true],
        ['favour', 0, 0, true],
      ],
      'on the list, and no amount'
    );
    await at(OCTOBER, async () => {
      const [line, way] = said > 0 ? ['37', 'against'] : ['38', 'favour'];
      const vat = String(Math.abs(said));
      const part = { of, period: '2026-08', way, vat };
      ok(
        await file(
          c,
          '2026-09',
          {
            ...(said ? { [line]: Math.abs(said) / M } : { '37': 0 }),
            '40': Math.max(said, 0) / M,
            '43': Math.max(-said, 0) / M,
          },
          { answers: said ? { [line]: [part] } : {} }
        )
      );
    });
    if (isAgain)
      await at('2026-10-25T03:00:00.000Z', () =>
        entryRate(c, entry, isAgain === 'back' ? '25000' : '28000')
      );
    const own = await says('2026-08', LATER);
    t.equal(own.message.includes(`the VAT from ${entry}?`), asked, 'its page');
    t.notOk(/\d,?000(\.00)?/.test(own.message), 'no amount in the message');
    t.deepEqual(own.changed, [], 'nor in the list of documents');
    t.equal(own.late, undefined, 'nor in another notice');
    const later = await says('2026-10', LATER);
    t.deepEqual(later.periods, asked ? ['2026-08'] : [], 'later pages');
    t.equal(later.late, undefined, 'without an amount');
    t.end();
  });

/** August is filed with an entry in its books, whose rate changes after that. */
async function entryFiled(
  t: test.Test,
  lines: [string, number, number?][] | 'sale' | 'cost'
) {
  const its = await filed(t);
  const { c, ok, says } = its;
  const entry = await at(CHANGED, async () => {
    if (lines === 'sale' || lines === 'cost')
      return (await entriesOf(c, '2026-08'))[lines === 'sale' ? 0 : 1];
    const name = nameOf(await c.entry('2026-08-17', lines));
    await entryRate(c, name, '25000');
    return name;
  });
  const of = `rate/JournalEntry/${entry}`;
  const record = async (
    day: string,
    period: string,
    said: number | null,
    kind?: string,
    more: Any = {}
  ) =>
    at(`${day}T03:00:00.000Z`, async () => {
      const page = (await vatFiledPage(c.fyo, period)) as Any;
      const vat = said ?? 0;
      const [line, way] = vat > 0 ? ['37', 'against'] : ['38', 'favour'];
      const part = {
        ...{ of, period: '2026-08', way },
        vat: String(Math.abs(vat)),
      };
      const figures = {
        ...(vat ? { [line]: Math.abs(vat) / M } : { '37': 0 }),
        ...{ '40': Math.max(vat, 0) / M, '43': Math.max(-vat, 0) / M },
        // Asked for where the books have VAT paid at customs.
        ...(typeof lines === 'string' ? {} : { '24a': 0 }),
      };
      ok(
        await file(c, period, figures, {
          answers: vat ? { [line]: [part] } : {},
          ...(kind ? { kind, record: page.record.record } : {}),
          ...(kind === 'supplementary' ? { filedOn: day } : {}),
          ...more,
        })
      );
    });
  await at(CHANGED, async () => {
    const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    const more = { kind: 'resent', record: page.record.record };
    ok(await fileSaid(c, '2026-08', { '24a': 0, '40': 1.5, '43': 0 }, more));
  });
  const rateOn = (day: string, value: string) =>
    at(`${day}T03:00:00.000Z`, () => entryRate(c, entry, value));
  await rateOn('2026-09-28', '27000');
  const cancelOn = (day: string) =>
    at(`${day}T03:00:00.000Z`, async () => {
      const doc = await c.fyo.doc.getDoc('JournalEntry', entry);
      await doc.cancel();
    });
  const listed = (day: string, period: string) =>
    at(day, async () => {
      const { now } = (await vatFiledPage(c.fyo, period)) as Any;
      return now.canBe
        .filter((x: Any) => x.of === of)
        .map((x: Any) => [x.way, Number(x.most), Number(x.left), !!x.asks]);
    });
  return { ...its, says, entry, of, record, rateOn, cancelOn, listed };
}
type EntryFiled = Awaited<ReturnType<typeof entryFiled>>;
const BOTH_WAYS = [
  ['against', 0, 0, true],
  ['favour', 0, 0, true],
];
const DECEMBER = '2026-12-10T03:00:00.000Z';

/**
 * The rate goes from 25,000 to 27,000, September has the entry in [37], and
 * then: only an answer given after the last change settles that change.
 */
for (const [what, then, asked] of [
  [
    'corrected, and no other rate',
    async (x: EntryFiled) =>
      x.record('2026-10-23', '2026-09', 20000, 'corrected'),
    false,
  ],
  [
    'corrected, then another rate',
    async (x: EntryFiled) => {
      await x.record('2026-10-23', '2026-09', 20000, 'corrected');
      await x.rateOn('2026-10-25', '28000');
    },
    true,
  ],
  [
    'another rate, then corrected with the same amount',
    async (x: EntryFiled) => {
      await x.rateOn('2026-10-25', '28000');
      await x.record('2026-10-26', '2026-09', 20000, 'corrected');
    },
    true,
  ],
  [
    'another rate, then a supplementary return with the same amount',
    async (x: EntryFiled) => {
      await x.rateOn('2026-10-25', '28000');
      await x.record('2026-11-05', '2026-09', 20000, 'supplementary');
    },
    true,
  ],
  [
    'another rate, then a supplementary return with another amount',
    async (x: EntryFiled) => {
      await x.rateOn('2026-10-25', '28000');
      await x.record('2026-11-05', '2026-09', 30000, 'supplementary');
    },
    false,
  ],
  [
    'another rate, then October has the rest',
    async (x: EntryFiled) => {
      await x.rateOn('2026-10-25', '28000');
      await x.record('2026-11-20', '2026-10', 10000);
    },
    false,
  ],
] as [string, (x: EntryFiled) => Promise<unknown>, boolean][])
  test(`issue 470: an answer on a journal entry is for the rate of then: ${what}`, async (t) => {
    const x = await entryFiled(t, 'sale');
    await x.record('2026-10-21', '2026-09', 20000);
    await then(x);
    const { message } = await x.says('2026-08', DECEMBER);
    t.equal(message.includes(`the VAT from ${x.entry}?`), asked, message);
    const { periods } = await x.says('2026-11', DECEMBER);
    t.deepEqual(periods, asked ? ['2026-08'] : [], 'later pages');
    t.end();
  });

/** By what September has for the entry, and what comes after the cancel. */
for (const [what, kind, said, after, asked] of [
  ['in [37]', 'sale', 20000, null, true],
  ['in [38]', 'cost', -20000, null, true],
  ['in [38] of a sale', 'sale', -7000, null, true],
  ['on no return', 'sale', 0, null, false],
  [
    'September filed again without it',
    'sale',
    20000,
    (x: EntryFiled) => x.record('2026-11-05', '2026-09', 0, 'supplementary'),
    false,
  ],
  [
    'September filed again with it',
    'sale',
    20000,
    (x: EntryFiled) =>
      x.record('2026-11-05', '2026-09', 20000, 'supplementary'),
    true,
  ],
  [
    'October has it the other way',
    'sale',
    20000,
    (x: EntryFiled) => x.record('2026-11-20', '2026-10', -20000),
    false,
  ],
  [
    'October filed, and nothing said of it',
    'sale',
    20000,
    (x: EntryFiled) => x.record('2026-11-20', '2026-10', 0),
    true,
  ],
] as [
  string,
  'sale' | 'cost',
  number,
  ((x: EntryFiled) => Promise<unknown>) | null,
  boolean
][])
  test(`issue 470: a journal entry declared and then cancelled: ${what}`, async (t) => {
    const x = await entryFiled(t, kind);
    await x.record('2026-10-21', '2026-09', said);
    await x.cancelOn('2026-10-25');
    if (after) await after(x);
    const words = `You recorded an adjustment for ${x.entry} in [${
      said > 0 ? 37 : 38
    }] on the return for 2026-09. The entry was later cancelled in Pacioli.`;
    for (const page of ['2026-08', '2026-11']) {
      const { message, late } = await x.says(page, DECEMBER);
      t.equal(message.includes(words), asked, `${page}: ${message}`);
      t.notOk(/\d,?000(\.00)?/.test(message), 'no amount');
      t.notOk(/VND rates? changed/.test(message), 'and nothing about a rate');
      t.deepEqual(late?.slice(0, 2) ?? [0, 0], [0, 0], 'nor in another notice');
    }
    const end = (await at(DECEMBER, async () => {
      const args = { fromDate: '2026-11-01', toDate: '2026-11-30' };
      return (await invokeAgentTool(x.c.fyo, 'get_period_close_check', args))
        .result;
    })) as Any;
    t.equal(
      (end.ratesAfterReturn ?? []).some((i: Any) => i.message.includes(words)),
      asked,
      'Month end'
    );
    t.deepEqual(
      await x.listed(DECEMBER, '2026-11'),
      asked ? BOTH_WAYS : [],
      'on the list only to answer, with no amount'
    );
    t.end();
  });

/** VAT on an import has an amount only where all of the entry's VAT is that. */
for (const [what, lines, amount] of [
  [
    'an import alone',
    [
      ['1331', 100],
      ['33312', -100],
    ],
    200000,
  ],
  [
    'an import, and other VAT',
    [
      ['1331', 150],
      ['33312', -100],
      ['1121-01', -50],
    ],
    null,
  ],
  [
    'an import, and VAT on a sale',
    [
      ['1331', 100],
      ['33312', -100],
      ['1121-01', 110],
      ['5113', -100],
      ['33311', -10],
    ],
    null,
  ],
  [
    'customs is paid, and other VAT',
    [
      ['33312', 100],
      ['1331', 50],
      ['1121-01', -150],
    ],
    null,
  ],
] as [string, [string, number][], number | null][])
  test(`issue 470: a journal entry with the VAT of an import: ${what}`, async (t) => {
    const x = await entryFiled(t, lines);
    const { message, changed } = await x.says('2026-08');
    t.equal(message.includes(`the VAT from ${x.entry}?`), !amount, message);
    t.deepEqual(
      changed.map((y: Any) => y[4]),
      amount ? [amount] : [],
      'an amount, or none'
    );
    t.notOk(!amount && /\d,?000(\.00)?/.test(message), 'nor in words');
    t.deepEqual(
      await x.listed(OCTOBER, '2026-09'),
      amount ? [['favour', amount, amount, false]] : BOTH_WAYS,
      'for [37] and [38]'
    );
    t.end();
  });

for (const [what, dong, isTwice] of [
  ['without it', 1700000, false],
  ['with it', 1500000, true],
] as const)
  test(`issue 470: an import in [38] of September, then August again ${what}`, async (t) => {
    const x = await entryFiled(t, [
      ['1331', 100],
      ['33312', -100],
    ]);
    await x.record('2026-10-21', '2026-09', -200000);
    await at(LATER, async () => {
      const page = (await vatFiledPage(x.c.fyo, '2026-08')) as Any;
      const more = { kind: 'supplementary', record: page.record.record };
      const figures = { '24a': 0, '40': dong / M, '43': 0 };
      x.ok(
        await fileSaid(x.c, '2026-08', figures, {
          ...{ ...more, filedOn: '2026-11-02' },
        })
      );
    });
    const { message } = await x.says('2026-08', DECEMBER);
    t.equal(/appears twice/.test(message), isTwice, message || 'nothing');
    t.deepEqual(
      (await x.listed(DECEMBER, '2026-11')).filter((y: Any) => y[2]),
      isTwice ? [['against', 200000, 200000, false]] : [],
      'what is left to put right'
    );
    if (!isTwice)
      t.match(
        await at(DECEMBER, () => differsOn(x.c, '2026-08')),
        /200000\.00 of it is in \[38\] of the return for 2026-09\./,
        'and where it is'
      );
    t.end();
  });

test('issue 470: an entry in [37] is no reason for what August was filed without', async (t) => {
  const x = await entryFiled(t, 'sale');
  await x.record('2026-10-21', '2026-09', 20000);
  await at(LATER, async () => {
    const page = (await vatFiledPage(x.c.fyo, '2026-08')) as Any;
    const more = { kind: 'supplementary', record: page.record.record };
    x.ok(
      await fileSaid(
        x.c,
        '2026-08',
        { '40': 1.48, '43': 0 },
        { ...more, filedOn: '2026-11-02' }
      )
    );
  });
  // Pacioli's own never had the entry: 20,000 less is another matter.
  const said = await at(DECEMBER, () => differsOn(x.c, '2026-08'));
  t.match(said, /nothing recorded here says why/);
  t.notOk(/is in \[37\]/.test(said), said);
  t.end();
});

test('issue 470: the changed rate of a journal entry is named once, by its rate', async (t) => {
  const { c, bill, dollars, rate, ok, says } = await filed(t);
  const own = (name: string, value: string) => entryRate(c, name, value);
  const [sold, spent] = await at(THEN, () => entriesOf(c, '2026-09'));
  await at(OCTOBER, async () =>
    ok(await file(c, '2026-09', { '37': 0, '40': 0, '43': 0 }))
  );
  t.deepEqual((await says('2026-09', LATER)).changed, [], 'nothing yet');
  await at(OCTOBER, () => own(sold, '27000'));
  const sale = await says('2026-09', LATER);
  t.match(sale.message, new RegExp(`the VAT from ${sold}\\?`), 'the sale');
  t.deepEqual(sale.changed, [], 'with no amount');
  t.equal(sale.late, undefined, 'and not as a difference as well');
  await at(OCTOBER, () => own(spent, '27000'));
  const both = await says('2026-09', LATER);
  t.match(both.message, new RegExp(`the VAT from ${spent}\\?`), 'the cost too');
  t.equal(both.late, undefined, 'and no line that reads otherwise');
  // A bill entered late has its own amount, whatever else changed.
  await at(LATER, async () => {
    const late = await dollars(false, '2026-09-20', 10);
    await rate(false, late, '25000');
  });
  t.deepEqual((await says('2026-10', LATER)).late, [-250000, 0], 'a late bill');
  await at(LATER, () => rate(false, bill, '26000'));
  t.equal((await says('2026-08', LATER)).late, undefined, 'one on the return');
  t.end();
});

test('issue 470: without a changed rate, no ledger is read for one', async (t) => {
  const { c, sale, dollars, rate } = await filed(t);
  const { fyo } = c;
  await at(CHANGED, async () => {
    // A document of the next month gets its first rate, as each one does.
    await rate(true, await dollars(true, '2026-09-10', 10), '26000');
  });
  const books = { output: [], inputs: [], foreign: true };
  const filedAll = (await filedReturns(fyo)).all;
  const readsOf = async () => {
    const real = fyo.db.getAllRaw;
    let reads = 0;
    fyo.db.getAllRaw = function (this: Any, table: string, ...rest: Any[]) {
      if (table === 'AccountingLedgerEntry') reads++;
      return real.call(this, table, ...rest);
    };
    try {
      const moments = await vndRateMoments(fyo);
      for (const one of filedAll)
        await ratesChanged(fyo, one, books, new Map(), moments);
    } finally {
      fyo.db.getAllRaw = real;
    }
    return reads;
  };
  t.equal(filedAll.length, 1, 'one return is recorded');
  t.equal(await readsOf(), 0, 'nothing to look for');
  await at(THEN, () => rate(true, sale, '26000'));
  t.ok((await readsOf()) > 0, 'once one changed, it looks');
  t.end();
});

test('issue 470: an older version reads the stored answer as something that isn’t in Pacioli', (t) => {
  const part = { way: 'against', vat: '100000' } as const;
  const rate = { of: 'rate/SalesInvoice/S-1', period: '2026-08', ...part };
  const bill = { of: 'PurchaseInvoice/P-1', period: '2026-08', ...part };
  t.deepEqual(toStore({ '37': [rate, bill] }), {
    '37': [
      {
        ...{ of: 'else', period: '', ...part },
        rate: { of: 'SalesInvoice/S-1', period: '2026-08' },
      },
      bill,
    ],
  });
  t.end();
});

for (const [what, isSale] of [
  ['a sale', true],
  ['a bill', false],
] as const)
  test(`issue 470: the rate of ${what} goes up, is on a later return, and then goes below the first one`, async (t) => {
    const its = await filed(t);
    const { c, rate, ok } = its;
    const name = isSale ? its.sale : its.bill;
    const dollars = isSale ? 100 : 40;
    const of = `rate/${typeOf(isSale)}/${name}`;
    const page = () => vatFiledPage(c.fyo, '2026-10') as Any;
    const parts = (line: '37' | '38', vat: number) => ({
      [line]: [
        {
          ...{ of, period: '2026-08', vat: String(vat) },
          way: line === '37' ? 'against' : 'favour',
        },
      ],
    });
    /** A return with only that on it. */
    const save = (period: string, line: '37' | '38', vat: number, more = {}) =>
      file(
        c,
        period,
        {
          ...{ [line]: vat / M },
          ...{ '40': line === '37' ? vat / M : 0 },
          '43': line === '38' ? vat / M : 0,
        },
        { answers: parts(line, vat), ...more }
      );
    const [first, second] = isSale
      ? (['37', '38'] as const)
      : (['38', '37'] as const);
    await at(CHANGED, () => rate(isSale, name, '26000'));
    await at(OCTOBER, async () =>
      ok(await save('2026-09', first, dollars * 1000))
    );
    await at(LATER, () => rate(isSale, name, '24500'));
    // 1,000 đồng for each dollar back, and 500 more.
    const whole = dollars * 1500;
    await at('2026-11-21T03:00:00.000Z', async () => {
      const item = (await page()).now.canBe.find((x: Any) => x.of === of);
      t.deepEqual(
        [item.way, Number(item.left), Number(item.most)],
        [second === '37' ? 'against' : 'favour', whole, whole],
        'what is left can be put in'
      );
      const over = await save('2026-10', second, whole + 1);
      t.equal(over.status, 400, 'but no more');
      t.match(String(over.payload.error), /counts \d+\.00 on a return, not/);
      // [22] is September's credit, where that has one.
      const net = second === '37' && first === '38' ? 1000 * dollars : 0;
      ok(
        await file(
          c,
          '2026-10',
          second === '37'
            ? { '37': whole / M, '40': (whole - net) / M, '43': 0 }
            : { '38': whole / M, '40': 0, '43': whole / M },
          { answers: parts(second, whole) }
        )
      );
    });
    for (const period of ['2026-08', '2026-11']) {
      const { changed, periods, late } = await its.says(
        period,
        '2026-11-22T03:00:00.000Z'
      );
      t.deepEqual([changed, periods, late], [[], [], undefined], period);
    }
    // The same record again, with another day: its answer still counts.
    await at('2026-11-23T03:00:00.000Z', async () => {
      const { record } = await page();
      const figures: Record<string, number> =
        second === '37'
          ? { '37': whole / M, '40': (whole - 1000 * dollars) / M, '43': 0 }
          : { '38': whole / M, '40': 0, '43': whole / M };
      ok(
        await file(c, '2026-10', figures, {
          ...{ kind: 'corrected', record: record.record },
          answers: parts(second, whole),
        })
      );
    });
    t.end();
  });

test('close', async (t) => {
  await closeDollars();
  await closeAll();
  t.end();
});
