/**
 * Issue 391: VAT paid before the first period that the tax calendar lists is
 * in the balance it opens with, so it pays none of the periods after. Made-up
 * company, amounts in thousands of đồng.
 */
import test from 'tape';
import { taxCalendar } from '../finance/taxCalendar';
import { dateFromISO } from '../money';
import { Any, closeAll, make } from './vatCompany287';

const T = 1000;
type Row = [code: string, amount: number, party?: string];

const company = async (from: string, months: number) => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Contractor',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    } as Any)
    .sync();
  await fyo.doc
    .getNewDoc('TaxFilingChoice', {
      choice: 'vatFrequency',
      value: JSON.stringify([{ from, months }]),
      approverId: 'Owner',
    } as Any)
    .sync();
  /** An invoice, by its VAT. */
  const invoice = async (sale: boolean, date: string, vat: number) => {
    const doc = fyo.doc.getNewDoc(sale ? 'SalesInvoice' : 'PurchaseInvoice', {
      party: sale ? 'KH' : 'NCC',
      account: c.acc(sale ? '131' : '331'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(vat * 10 * T),
          tax: sale ? 'VAT-10-OUT' : 'VAT-10-IN',
          account: c.acc(sale ? '5111' : '6422'),
        },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
  };
  const sell = (date: string, vat: number) => invoice(true, date, vat);
  const buy = (date: string, vat: number) => invoice(false, date, vat);
  const post = async (
    date: string,
    rows: Row[],
    link?: string
  ): Promise<string> => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, party]) => ({
        account: c.acc(code),
        ...(party ? { party } : {}),
        [amount > 0 ? 'debit' : 'credit']: fyo.pesa(Math.abs(amount) * T),
      })),
      ...(link
        ? { links: [{ linkedType: 'JournalEntry', linkedName: link }] }
        : {}),
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc.name;
  };
  const pay = (date: string, vat: number, credit = '1121', link?: string) =>
    post(
      date,
      [
        ['33311', vat],
        [credit, -vat],
      ],
      link
    );
  const withhold = (date: string, vat: number) =>
    post(date, [
      ['331', vat, 'Contractor'],
      ['33311', -vat],
    ]);
  /** The own VAT: [amount, unpaid] by item; what is over in both queues. */
  const calendar = async (asOf: string) => {
    const cal = JSON.parse(
      JSON.stringify(
        await taxCalendar({ fyo } as Any, { horizon: '13weeks', asOf } as Any)
      )
    );
    const tie = cal.ties.find((x: Any) => x.queue === 'vn-vat');
    return {
      vat: Object.fromEntries(
        cal.obligations
          .filter((o: Any) => o.queue === 'vn-vat')
          .map((o: Any) => [
            o.id.replace('vn-vat-', ''),
            [Number(o.amount) / T, Number(o.unpaid) / T],
          ])
      ),
      /** By the return, where the text names VAT that customs isn't paid for. */
      customs: Object.fromEntries(
        cal.obligations
          .filter((o: Any) => /that customs isn't paid for/.test(o.ask ?? ''))
          .map((o: Any) => [
            o.id.replace('vn-vat-', ''),
            Number(o.importVat.byTheReturn) / T,
          ])
      ),
      contractors: cal.obligations
        .filter((o: Any) => o.queue === 'vn-fct')
        .reduce((n: number, o: Any) => n + Number(o.unpaid) / T, 0),
      overpaid: (cal.overpaid ?? [])
        .filter((o: Any) => /^vn-(vat|fct)$/.test(o.queue))
        .reduce((n: number, o: Any) => n + Number(o.amount) / T, 0),
      ties: tie.ties,
      /** Periods whose [22] isn't the books'. */
      stated: cal.obligations
        .filter((o: Any) => / carriedForwardIn /.test(o.source ?? ''))
        .map((o: Any) => o.id.replace('vn-vat-', '')),
      /** Entries that it asks about. */
      asks: cal.issues
        .filter((x: Any) => x.code === 'FCT_VAT_PAYMENT_UNNAMED')
        .flatMap((x: Any) => x.entries),
      paidBy: cal.obligations
        .filter((o: Any) => o.queue === 'vn-vat')
        .flatMap((o: Any) => [...(o.payments ?? []), ...(o.corrections ?? [])])
        .map((p: Any) => p.name)
        .sort(),
    };
  };
  return { ...c, sell, buy, post, pay, withhold, calendar };
};

test('391: VAT paid before the first listed period', async (t) => {
  const all = await company('2026-08', 1);
  await all.sell('2026-06-10', 100);
  await all.pay('2026-07-20', 100);
  await all.sell('2026-08-05', 300);
  t.deepEqual(
    await all.calendar('2026-09-01'),
    {
      vat: { '2026-08': [300, 300] },
      contractors: 0,
      overpaid: 0,
      ties: true,
      customs: {},
      stated: [],
      asks: [],
      paidBy: [],
    },
    'the issue’s example: all of August is to pay'
  );

  const part = await company('2026-08', 1);
  await part.sell('2026-06-10', 100);
  await part.pay('2026-07-20', 40);
  await part.sell('2026-08-05', 300);
  t.deepEqual(
    (await part.calendar('2026-08-10')).vat,
    { opening: [60, 60], '2026-08': [300, 300] },
    'a part paid: the rest is still owed'
  );
  // On the first listed day: that isn't in the opening.
  const rest = await part.pay('2026-08-01', 60);
  const paid = await part.calendar('2026-08-10');
  t.deepEqual(
    [paid.vat, paid.ties, paid.paidBy],
    [{ opening: [60, 0], '2026-08': [300, 300] }, true, [rest]],
    'the rest paid on the first listed day'
  );

  const over = await company('2026-08', 1);
  await over.sell('2026-06-10', 100);
  await over.pay('2026-07-31', 150);
  await over.sell('2026-08-05', 300);
  const less = await over.calendar('2026-09-01');
  t.deepEqual(
    [less.vat['2026-08'], less.overpaid, less.ties],
    [[250, 250], 0, true],
    'paid too much: [22] of the first return has it, once'
  );

  const entry = await company('2026-08', 1);
  await entry.sell('2026-06-10', 100);
  await entry.pay('2026-07-20', 100, '711');
  await entry.sell('2026-08-05', 300);
  const written = await entry.calendar('2026-09-01');
  t.deepEqual(
    [written.vat['2026-08'], written.overpaid, written.ties],
    [[300, 300], 0, true],
    'the same for an entry that no money pays'
  );

  const none = await company('2026-10', 1);
  await none.sell('2026-06-10', 100);
  await none.pay('2026-07-20', 40);
  const early = await none.calendar('2026-09-01');
  t.deepEqual(
    [early.vat, early.ties],
    [{ opening: [60, 60] }, true],
    'no period listed yet'
  );

  // One payment for both: the contractor's part still counts.
  const both = await company('2026-08', 1);
  await both.sell('2026-06-10', 100);
  await both.withhold('2026-07-05', 320);
  await both.pay('2026-07-20', 420);
  await both.sell('2026-08-05', 300);
  const two = await both.calendar('2026-09-01');
  t.deepEqual(
    [two.vat['2026-08'], two.contractors, two.overpaid, two.ties],
    [[300, 300], 0, 0, true],
    'a contractor’s tax paid with it is paid'
  );
  await closeAll();
  t.end();
});

test('391: a quarter that began before the calendar’s twelve months', async (t) => {
  // On 10 September 2027 it goes back to September 2026, so the first listed
  // quarter is the third of 2026, from July.
  const c = await company('2026-07', 3);
  await c.sell('2026-06-10', 100);
  await c.sell('2026-07-10', 300);
  const first = await c.pay('2026-07-20', 100);
  const second = await c.pay('2026-10-20', 300);
  const r = await c.calendar('2027-09-10');
  t.deepEqual(
    [r.vat.opening, r.vat['2026-Q3'], r.overpaid, r.ties, r.paidBy],
    [[100, 0], [300, 0], 0, true, [first, second]],
    'a payment in July, before those months, is seen'
  );
  // A correction in those months is no part of the quarter's VAT, and a
  // contractor's tax paid with the company's own is counted once.
  const more = await company('2026-07', 3);
  await more.sell('2026-06-10', 100);
  await more.sell('2026-07-10', 300);
  await more.withhold('2026-07-15', 320);
  await more.pay('2026-08-10', 30, '711');
  await more.pay('2026-08-20', 390);
  // Paid and written off by name, and written off without one.
  const named = await more.withhold('2026-08-21', 50);
  await more.pay('2026-08-22', 30, '1121', named);
  await more.pay('2026-08-23', 20, '711', named);
  await more.withhold('2026-08-24', 60);
  await more.pay('2026-08-25', 60, '711');
  const m = await more.calendar('2027-09-10');
  t.deepEqual(
    [m.vat.opening, m.vat['2026-Q3'], m.contractors, m.overpaid, m.ties],
    [[100, 0], [300, 300], 0, 0, true],
    'a correction, and a payment for a contractor too, in those months'
  );
  await more.withhold('2027-09-01', 40);
  const open = await more.calendar('2027-09-10');
  t.deepEqual(
    [open.contractors, open.asks],
    [40, []],
    'it asks about no entry from before its twelve months'
  );
  await closeAll();
  t.end();
});

test('391: a period’s [22] is the credit of the one before', async (t) => {
  const over = await company('2026-08', 1);
  await over.sell('2026-08-05', 300);
  await over.pay('2026-09-20', 400);
  await over.sell('2026-10-05', 200);
  const paid = await over.calendar('2026-11-10');
  t.deepEqual(
    [paid.vat, paid.overpaid, paid.ties, paid.stated],
    [{ '2026-08': [300, 0], '2026-10': [200, 100] }, 0, true, ['2026-10']],
    'paid too much for August: that pays October, once'
  );

  const late = await company('2026-08', 1);
  await late.sell('2026-08-05', 100);
  await late.buy('2026-09-05', 80);
  await late.sell('2026-10-05', 200);
  const owed = await late.calendar('2026-11-10');
  t.deepEqual(
    [owed.vat, owed.overpaid, owed.ties],
    [{ '2026-08': [100, 100], '2026-10': [120, 120] }, 0, true],
    'August still unpaid: October has September’s credit all the same'
  );

  // finance-architect's: what entries do to 1331 counts from the next period.
  for (const [name, rows, right] of [
    [
      'a refund of the credit',
      [
        ['1121', 80],
        ['1331', -80],
      ],
      200,
    ],
    [
      'the credit taken to cost',
      [
        ['6422', 80],
        ['1331', -80],
      ],
      200,
    ],
    [
      'input VAT by an entry',
      [
        ['1331', 50],
        ['331', -50, 'NCC'],
      ],
      70,
    ],
    [
      'VAT at customs',
      [
        ['1331', 50],
        ['33312', -50],
      ],
      // Customs is never paid, so it can't be deducted yet (issue 403).
      120,
    ],
  ] as [string, Row[], number][])
    for (const day of ['2026-10-10', '2026-11-10']) {
      const c = await company('2026-08', 1);
      await c.buy('2026-08-05', 80);
      await c.post('2026-09-10', rows);
      await c.sell('2026-10-05', 200);
      const r = await c.calendar(day);
      t.deepEqual(
        [r.vat['2026-10'], r.overpaid, r.ties],
        [[right, right], 0, true],
        `${name}, on ${day}`
      );
      // Its 50 is named, and what is to pay if it could be deducted: 70.
      t.equal(
        r.customs['2026-10'],
        name === 'VAT at customs' ? 70 : undefined,
        `${name}, on ${day}: the return's own amount`
      );
    }

  // What is paid counts from its own day, and once: [22] stays 80.
  for (const [name, june, july, pays] of [
    ['on the first day of a period', 0, 100, ['2026-10-01', 100]],
    ['before the first listed period', 100, 0, ['2026-06-20', 100]],
    ['June not paid', 100, 0, null],
  ] as [string, number, number, [string, number] | null][]) {
    const c = await company('2026-07', 1);
    if (june) await c.sell('2026-06-10', june);
    if (july) await c.sell('2026-07-10', july);
    if (pays) await c.pay(...pays);
    await c.buy('2026-08-05', 80);
    await c.sell('2026-10-05', 200);
    for (const day of ['2026-10-10', '2026-11-10']) {
      const r = await c.calendar(day);
      t.deepEqual(
        [r.vat['2026-10'], r.overpaid, r.ties],
        [[120, 120], 0, true],
        `${name}, on ${day}`
      );
    }
  }
  // August on the direct method: the return refuses it, and the books on its
  // last day are where [22] starts again.
  const direct = await company('2026-07', 1);
  await direct.set({
    vatMethod: { method: 'direct', effectiveFrom: '2026-08-01' },
  });
  await direct.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-09-01' },
  });
  await direct.post('2026-08-31', [
    ['5111', 100],
    ['33311', -100],
  ]);
  await direct.buy('2026-09-05', 80);
  await direct.pay('2026-09-20', 100);
  await direct.sell('2026-10-05', 200);
  const after = await direct.calendar('2026-11-10');
  t.deepEqual(
    [after.vat['2026-08'], after.vat['2026-10'][0]],
    [undefined, 120],
    'after a period that the return refuses'
  );

  const used = await company('2026-08', 1);
  await used.buy('2026-08-05', 80);
  await used.sell('2026-09-05', 80);
  const nothing = await used.calendar('2026-10-10');
  t.deepEqual(
    [nothing.vat, nothing.overpaid, nothing.ties],
    [{}, 0, true],
    'a credit that the next period used up to the last'
  );

  const none = await company('2026-10', 1);
  await none.sell('2026-06-10', 100);
  await none.pay('2026-07-20', 150);
  const early = await none.calendar('2026-09-01');
  t.deepEqual(
    [early.vat, early.overpaid, early.ties],
    [{}, 0, true],
    'a credit, and no period listed yet'
  );
  await closeAll();
  t.end();
});
