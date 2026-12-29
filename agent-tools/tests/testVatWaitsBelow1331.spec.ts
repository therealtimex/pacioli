/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * VAT of a bill that waits for its payment on an account below 1331, such as
 * 1331-01 for 1331. The return and the calendar read both, and up to v0.4.77
 * they added what waits as well: twice in [22] of the next return.
 * Each company has a twin whose VAT waits on 1388, which was right all along.
 * Synthetic companies (shared rule 9).
 */
import test from 'tape';
import type { Payment } from 'models/baseModels/Payment/Payment';
import { parseCalendarDate } from 'utils/dates';
import { inputVatChange } from '../purchaseVatCheck';
import { MONTHLY } from './carCompany381';
import { Any, closeAll, Company, make } from './vatCompany287';
import { file } from './vatFiled403';
import { at, on1331At, waitsAt } from './vatReturnMoment';

const WAITS = '1331-01 - VAT chờ thanh toán';

async function company(
  below: boolean,
  accountNumber: string | null = '1331-01'
): Promise<Company> {
  const c = await make('tt133', MONTHLY, false);
  const { fyo } = c;
  await fyo.doc
    .getNewDoc('Account', {
      name: WAITS,
      accountNumber,
      parentAccount: await fyo.getValue(
        'Account',
        c.acc('1331'),
        'parentAccount'
      ),
      rootType: 'Asset',
      accountType: 'Tax',
    })
    .sync();
  for (const [name, account, payment_account] of [
    ['Mua chờ 10', below ? WAITS : c.acc('1388'), c.acc('1331')],
    ['Bán 10', c.acc('33311'), undefined],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account, payment_account, rate: 10 }],
      } as Any)
      .sync();
  return c;
}

/** Of `millions`, with 10% VAT. */
async function invoice(c: Company, date: string, millions: number, out = true) {
  const doc = c.fyo.doc.getNewDoc(out ? 'SalesInvoice' : 'PurchaseInvoice', {
    party: out ? 'KH' : 'NCC',
    account: c.acc(out ? '131' : '331'),
    date: parseCalendarDate(date),
    items: [
      {
        item: 'Dịch vụ',
        account: c.acc(out ? '5113' : '6422'),
        quantity: 1,
        rate: c.fyo.pesa(millions * 1e6),
        tax: out ? 'Bán 10' : 'Mua chờ 10',
      },
    ],
  }) as Any;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}
async function pay(c: Company, bill: Any, date: string) {
  const p = bill.getPayment() as Payment;
  await p.set('date', parseCalendarDate(date));
  await p.set('paymentMethod', 'Cash');
  // A credit note's payment comes in.
  const side = p.paymentType === 'Receive' ? 'paymentAccount' : 'account';
  await p.set(side, c.acc('1111'));
  await p.sync();
  await p.submit();
}

/** VAT that the tax office paid back, in thousands. */
async function refunded(c: Company, date: string, amount: number) {
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: [
      { account: c.acc('1121'), debit: c.fyo.pesa(amount * 1000) },
      { account: c.acc('1331'), credit: c.fyo.pesa(amount * 1000) },
    ],
  });
  await doc.sync();
  await doc.submit();
}

const thousands = (v: unknown) => Number(v ?? 0) / 1000;
async function returnOf(c: Company, period: string) {
  const r = await c.read('get_vat_return', { period });
  return {
    lines: Object.fromEntries(
      ['22', '24', '40', '43'].map((id) => [
        id,
        thousands(r.indicators.find((i: Any) => i.id === id)?.value),
      ])
    ),
    ties: r.ledger.ties as boolean,
    differences: r.ledger.differences.length as number,
    codes: r.issues.map((i: Any) => i.code) as string[],
    was: r.issues.filter((i: Any) => /WAS_IN_22/.test(i.code)) as Any[],
  };
}
async function calendarOf(c: Company, asOf: string) {
  const r = await c.read('get_tax_calendar', { asOf, horizon: '13weeks' });
  return {
    unpaid: Object.fromEntries(
      r.obligations
        .filter((o: Any) => /^vn-vat-2026/.test(o.id))
        .map((o: Any) => [o.id.slice(-2), thousands(o.unpaid)])
    ),
    balance: thousands(r.ties.find((x: Any) => x.queue === 'vn-vat')?.balance),
    held: r.held.map((h: Any) => [
      thousands(h.held),
      h.documents.length,
      h.inReturn,
    ]),
  };
}
const SEEN = ['2026-10', '2026-11', '2026-12'];
const all = async (c: Company) => ({
  returns: await Promise.all(
    SEEN.map(async (period) => {
      const { lines, ties, differences } = await returnOf(c, period);
      return { period, lines, ties, differences };
    })
  ),
  calendar: await calendarOf(c, '2026-12-15'),
});

test('VAT that waits below 1331 counts once, paid or not', async (t) => {
  const seen: Any[] = [];
  for (const [below, number] of [
    [true, '1331-01'],
    [true, null],
    [false, '1331-01'],
  ] as [boolean, string | null][]) {
    const c = await company(below, number);
    const bill = await invoice(c, '2026-10-04', 1, false);
    await invoice(c, '2026-11-05', 3);
    const open = await all(c);
    await pay(c, bill, '2026-11-20');
    seen.push({ open, paid: await all(c) });
  }
  const [it, noNumber, twin] = seen;
  const [october, november, december] = it.open.returns;
  t.deepEqual(october.lines, { 22: 0, 24: 100, 40: 0, 43: 100 });
  t.ok(october.ties, 'the month of the bill is as the ledger');
  t.deepEqual(november.lines, { 22: 100, 24: 0, 40: 200, 43: 0 }, 'once');
  t.equal(december.lines[22], 0);
  t.equal(it.open.calendar.unpaid['11'], 200, 'and so has the calendar');
  t.deepEqual(it.open.calendar.held, [[100, 1, true]], 'what waits is listed');
  t.deepEqual(it.open, twin.open, 'all as beside it, while it waits');
  t.deepEqual(it.paid, twin.paid, 'and once it is paid');
  t.deepEqual(noNumber, it, 'an account below 133 without a number too');
  t.end();
});

test('what earlier versions had in [22] is said where they showed it', async (t) => {
  const c = await company(true);
  await invoice(c, '2026-10-04', 1, false);
  await invoice(c, '2026-11-05', 3);
  t.deepEqual((await returnOf(c, '2026-11')).was, [], 'none in a new file');
  await waitsAt(c.fyo);
  const [now, ...more] = (await returnOf(c, '2026-11')).was;
  t.deepEqual(
    [now.code, thousands(now.before), thousands(now.now), now.higher, more],
    ['VAT_ON_1331_WAS_IN_22', 200, 100, true, []]
  );
  t.deepEqual(
    now.reasons.map((r: Any) => [r.why, thousands(r.amount)]),
    [['twice', 100]]
  );
  t.match(now.message, /^Versions 0\.4\.77 and earlier .*100000\.00 .*twice/);
  t.deepEqual((await returnOf(c, '2026-10')).was, [], 'nothing before it');
  // From before 0.4.63: one notice, with what those versions had.
  await on1331At(c.fyo);
  const old = (await returnOf(c, '2026-11')).was;
  t.deepEqual(
    old.map((i) => [thousands(i.before), thousands(i.now)]),
    [[200, 100]]
  );
  t.match(old[0].message, /^Versions 0\.4\.62 and earlier .*twice/);
  t.end();
});

test('a refund of then came off the [22] of then', async (t) => {
  for (const [refund, was, now] of [
    [100, 200, 100],
    // Then 250 came off 300; now 200 is all there is.
    [250, 50, 0],
    [300, 0, 0],
  ]) {
    const c = await company(true);
    await invoice(c, '2026-10-04', 1, false);
    await pay(c, await invoice(c, '2026-10-05', 1, false), '2026-10-20');
    await refunded(c, '2026-11-10', refund);
    await waitsAt(c.fyo);
    const november = await returnOf(c, '2026-11');
    t.equal(november.lines[22], now, `${refund} refunded: [22]`);
    t.deepEqual(
      november.was.map((i) => [thousands(i.before), thousands(i.now)]),
      was === now ? [] : [[was, now]],
      'and what it was, if it was another'
    );
  }
  t.end();
});

test('a credit note for a bill that was paid was taken off twice', async (t) => {
  const c = await company(true);
  await pay(c, await invoice(c, '2026-10-04', 3, false), '2026-10-10');
  const bill = await invoice(c, '2026-10-05', 1, false);
  await pay(c, bill, '2026-10-12');
  const note = (await bill.getReturnDoc()) as Any;
  await note.set('date', parseCalendarDate('2026-10-20'));
  await note.set('returnReason', 'Hàng trả lại (mẫu)');
  await note.sync();
  await note.submit();
  await waitsAt(c.fyo);
  const [it, ...more] = (await returnOf(c, '2026-11')).was;
  t.deepEqual(
    [thousands(it.before), thousands(it.now), it.higher, more],
    [200, 300, undefined, []],
    '[22] was too low'
  );
  t.deepEqual(
    it.reasons.map((r: Any) => [r.why, thousands(r.amount)]),
    [['twiceOff', 100]]
  );
  t.match(it.message, /took off 100000\.00 of VAT on suppliers' credit notes/);

  // Beside an unpaid bill, each has its own amount.
  await invoice(c, '2026-10-21', 4, false);
  const [both] = (await returnOf(c, '2026-11')).was;
  t.deepEqual(
    [
      thousands(both.before),
      thousands(both.now),
      both.reasons.map((r: Any) => [r.why, thousands(r.amount)]),
    ],
    [
      1000,
      700,
      [
        ['twice', 400],
        ['twiceOff', 100],
      ],
    ]
  );
  // The supplier paid the note back: nothing of it waits any more.
  await pay(c, note, '2026-11-10');
  t.deepEqual(
    (await returnOf(c, '2026-12')).was.map((i) =>
      i.reasons.map((r: Any) => [r.why, thousands(r.amount)])
    ),
    [[['twice', 400]]]
  );
  t.end();
});

test('a credit note of a credit note goes by the first bill', async (t) => {
  const c = await company(true);
  const back = async (doc: Any, date: string) => {
    const note = (await doc.getReturnDoc()) as Any;
    await note.set('date', parseCalendarDate(date));
    await note.set('returnReason', 'Hàng trả lại (mẫu)');
    await note.sync();
    await note.submit();
    return note;
  };
  const bill = await invoice(c, '2026-10-05', 1, false);
  await back(await back(bill, '2026-10-10'), '2026-10-12');
  await waitsAt(c.fyo);
  const [it] = (await returnOf(c, '2026-11')).was;
  t.deepEqual(
    it.reasons.map((r: Any) => [r.why, thousands(r.amount)]),
    [['twice', 100]]
  );
  t.end();
});

test('only for a month that an earlier version can have shown', async (t) => {
  const c = await company(true);
  // Its file had the rules of issue 391 before the bill.
  await on1331At(c.fyo, '2026-09-01T05:00:00.000Z');
  await at('2026-10-04T05:00:00.000Z', () =>
    invoice(c, '2026-10-04', 1, false)
  );
  await waitsAt(c.fyo, '2026-11-10T05:00:00.000Z');
  t.equal((await returnOf(c, '2026-11')).was.length, 1, 'begun before it');
  await waitsAt(c.fyo, '2026-10-15T05:00:00.000Z');
  t.deepEqual((await returnOf(c, '2026-11')).was, [], 'begun after it');
  t.end();
});

test('a return recorded with the figure of before is not taken for the books', async (t) => {
  const c = await company(true);
  await invoice(c, '2026-10-04', 1, false);
  await waitsAt(c.fyo);
  // Filed as it was shown: [22] 200,000 and nothing else in November.
  const out = await file(c as Any, '2026-11', { '40': 0, '43': 0.2 });
  t.equal(out.status, 200, JSON.stringify(out.payload).slice(0, 200));
  const december = await returnOf(c, '2026-12');
  t.equal(december.lines[22], 200, '[22] is the [43] that was filed');
  t.ok(
    december.codes.includes('FILED_22_NOT_BOOKS'),
    'and it is said that the books have less'
  );
  t.end();
});

test('who stops deducting: what is left counts once', async (t) => {
  const left = [];
  for (const below of [true, false]) {
    const c = await company(below);
    await invoice(c, '2026-10-04', 1, false);
    await c.set({
      vatMethod: { method: 'direct', effectiveFrom: '2026-12-01' },
    });
    left.push((await inputVatChange(c.fyo, '2026-12-31')).left);
  }
  t.equal(thousands(left[0]?.amount), 100);
  t.deepEqual(left[0], left[1], 'as beside it');
  t.end();
});

test('435: beside VAT that is unpaid, by the rules since', async (t) => {
  // August has 500 to pay, unpaid; September ends with 900.
  const c = await company(true);
  await invoice(c, '2026-08-05', 5);
  await invoice(c, '2026-09-07', 9, false);
  const october = await returnOf(c, '2026-10');
  t.equal(october.lines['22'], 900);
  t.ok(october.codes.includes('UNPAID_VAT_NOT_IN_22'));
  // Shown by the rules before too: its notice says what they gave, and the
  // unpaid VAT is named beside it.
  await waitsAt(c.fyo);
  const before = await returnOf(c, '2026-10');
  t.equal(before.lines['22'], 400);
  t.ok(before.codes.includes('UNPAID_VAT_IN_22'));
  t.end();
});

test('teardown', async (t) => {
  await closeAll();
  t.end();
});
