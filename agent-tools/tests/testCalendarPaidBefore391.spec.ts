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
  /** A sale, by its VAT. */
  const sell = async (date: string, vat: number) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'KH',
      account: c.acc('131'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(vat * 10 * T),
          tax: 'VAT-10-OUT',
          account: c.acc('5111'),
        },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
  };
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
      contractors: cal.obligations
        .filter((o: Any) => o.queue === 'vn-fct')
        .reduce((n: number, o: Any) => n + Number(o.unpaid) / T, 0),
      overpaid: (cal.overpaid ?? [])
        .filter((o: Any) => /^vn-(vat|fct)$/.test(o.queue))
        .reduce((n: number, o: Any) => n + Number(o.amount) / T, 0),
      ties: tie.ties,
      paidBy: cal.obligations
        .filter((o: Any) => o.queue === 'vn-vat')
        .flatMap((o: Any) => [...(o.payments ?? []), ...(o.corrections ?? [])])
        .map((p: Any) => p.name)
        .sort(),
    };
  };
  return { ...c, sell, pay, withhold, calendar };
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
  await closeAll();
  t.end();
});
