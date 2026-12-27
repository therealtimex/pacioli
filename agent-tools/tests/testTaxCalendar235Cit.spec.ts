/**
 * Issue 235 round 1, REVISE r1 (verdict-r1-235.md; LEAD-235-r1-S2.md, spec
 * 02 §5.1.2 "Paying and booking the remainder", K3):
 * - S2-1: the CIT final remainder is paid by the CIT queue after year end,
 *   in due-date order (Q4 by 30 January, the remainder by 31 March, then the
 *   next year's quarters), a linked payment first; a remainder booked in
 *   the next year's Q1 against 821 is read as the remainder, never twice.
 * - S3-1: an employer's insurance share posted on its own is owed unless
 *   its entry debits bank or cash (round 2: 154 too); a reimbursement
 *   received from the insurer is not.
 * - S4-1: the 12-month window's edge.
 * Each case on its own synthetic company (Circular 133, VND), posted
 * directly; rule 9: every name and amount made up.
 *
 * 2026: profit 2,000m (revenue by journal entry), CIT set aside on 3334
 * against 821: Q1 10m, Q2 10m, Q3 15m, Q4 20m (dated 12-30, so no true-up
 * caveat but in case (g)); Q1–Q3 paid. E1 = 20% = 400m, so the remainder
 * is 400 − 55 = 345m, due 2027-03-31.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { closeCore, resolveSetupWizardOptions } from 'server/core';
import { dateFromISO } from '../money';
import { taxCalendar } from '../finance/taxCalendar';
import { readCitQuarters } from '../tools/citQuarters';
import { setCitReturnChoices } from '../citReturnChoices';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];

async function newCompany(o: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Mẫu Quyết Toán (synthetic)',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    ...o,
  } as Any);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}
const acc = async (fyo: Fyo, code: string) =>
  (await getAccountByCode(fyo, code))?.name ?? code;
async function je(
  fyo: Fyo,
  date: string,
  lines: [string, number, number][],
  links: string[] = []
) {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    userRemark: 'synthetic',
    links: links.map((n) => ({ linkedType: 'JournalEntry', linkedName: n })),
    accounts: await Promise.all(
      lines.map(async ([a, debit, credit]) => ({
        account: await acc(fyo, a),
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
      }))
    ),
  });
  await doc.sync();
  await doc.submit();
  return doc.name!;
}
async function bankOf(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return rows[0].name;
}
const cal = (fyo: Fyo, asOf: string, extra: Record<string, unknown> = {}) =>
  taxCalendar(
    { fyo } as Any,
    {
      asOf,
      horizon: '13weeks',
      vatFrequency: 'monthly',
      ...extra,
    } as Any
  ) as Promise<Any>;
const byId = (r: Any) =>
  Object.fromEntries(
    [...r.obligations, ...r.credits, ...r.unknown].map((o: Any) => [o.id, o])
  );
const M = (m: number) => `${m * 1_000_000}.00`;
const REM = 345;

/** The 2026 year above; Q4 dated `q4Date`, paid when `q4Paid`. */
async function year2026(
  q4Date = '2026-12-30',
  q4Paid: string | null = null,
  q3Paid: string | null = '2026-10-25'
) {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-02-10', [
    [bank, 2_000_000_000, 0],
    ['5113', 0, 2_000_000_000],
  ]);
  const q: Record<string, string> = {};
  for (const [quarter, date, amount, paidOn] of [
    ['Q1', '2026-03-31', 10, '2026-04-20'],
    ['Q2', '2026-06-30', 10, '2026-07-25'],
    ['Q3', '2026-09-30', 15, q3Paid],
    ['Q4', q4Date, 20, q4Paid],
  ] as [string, string, number, string | null][]) {
    q[quarter] = await je(fyo, date, [
      ['821', amount * 1e6, 0],
      ['3334', 0, amount * 1e6],
    ]);
    if (paidOn)
      await je(fyo, paidOn, [
        ['3334', amount * 1e6, 0],
        [bank, 0, amount * 1e6],
      ]);
  }
  return { fyo, bank, q };
}
const cit = (r: Any) => r.ties.find((x: Any) => x.queue === 'vn-cit');

test('(a) the remainder paid straight away: paid, never overdue', async (t) => {
  const { fyo, bank } = await year2026('2026-12-30', '2027-01-25');
  const before = byId(await cal(fyo, '2027-03-20'))['vn-cit-final-2026'];
  t.deepEqual(
    [before.amount, before.date.used, before.status],
    [M(REM), '2027-03-31', 'unpaid'],
    '345m due 31 March, unpaid on 20 March'
  );
  const pay = await je(fyo, '2027-03-25', [
    ['3334', REM * 1e6, 0],
    [bank, 0, REM * 1e6],
  ]);
  for (const asOf of ['2027-03-26', '2027-04-15']) {
    const r = await cal(fyo, asOf);
    const f = byId(r)['vn-cit-final-2026'];
    t.deepEqual(
      [f.status, f.paid, f.payments.map((p: Any) => p.name)],
      ['paid', M(REM), [pay]],
      `${asOf}: paid by ${pay}`
    );
    t.deepEqual(
      [cit(r).notBooked, cit(r).difference],
      [M(REM), '0.00'],
      `${asOf}: the tie holds, the remainder not booked on 3334`
    );
  }
  t.end();
});

test('(b) booked on 03-20 then paid: listed once, never overdue', async (t) => {
  const { fyo, bank } = await year2026('2026-12-30', '2027-01-25');
  const booked = await je(fyo, '2027-03-20', [
    ['821', REM * 1e6, 0],
    ['3334', 0, REM * 1e6],
  ]);
  const r = await cal(fyo, '2027-03-21');
  const o = byId(r);
  t.equal(o['vn-cit-2027-Q1'], undefined, 'not 2027-Q1 as well');
  t.deepEqual(
    [o['vn-cit-final-2026'].amount, o['vn-cit-final-2026'].booked],
    [M(REM), M(REM)],
    'the remainder, booked'
  );
  t.ok(
    r.assumptions.some((a: string) =>
      a.startsWith(
        `${M(
          REM
        )} of the 3334 credit on 2027-03-20 (${booked}) is read as 2026's remainder`
      )
    ),
    'the answer says it plainly'
  );
  t.equal(cit(r).difference, '0.00', 'the tie holds');
  await je(fyo, '2027-03-25', [
    ['3334', REM * 1e6, 0],
    [bank, 0, REM * 1e6],
  ]);
  const later = await cal(fyo, '2027-04-15');
  t.equal(byId(later)['vn-cit-final-2026'].status, 'paid', '04-15: paid');
  t.equal(cit(later).difference, '0.00', 'the tie holds');
  t.end();
});

test('(c) one payment for Q4 and part of the remainder', async (t) => {
  const { fyo, bank } = await year2026();
  const pay = await je(fyo, '2027-02-10', [
    ['3334', 50e6, 0],
    [bank, 0, 50e6],
  ]);
  const o = byId(await cal(fyo, '2027-02-11'));
  const q4 = o['vn-cit-2026-Q4'];
  const f = o['vn-cit-final-2026'];
  t.deepEqual(
    [q4.status, q4.payments.map((p: Any) => [p.name, p.amount])],
    ['paid', [[pay, M(20)]]],
    'Q4 first (due 30 January): 20m of it'
  );
  t.deepEqual(
    [
      f.status,
      f.paid,
      f.unpaid,
      f.payments.map((p: Any) => [p.name, p.amount]),
    ],
    ['partlyPaid', M(30), M(REM - 30), [[pay, M(30)]]],
    'the remainder the other 30m'
  );
  t.end();
});

test('(d) a linked payment pays its obligation first', async (t) => {
  const { fyo, bank } = await year2026();
  const booked = await je(fyo, '2027-03-20', [
    ['821', REM * 1e6, 0],
    ['3334', 0, REM * 1e6],
  ]);
  await je(
    fyo,
    '2027-03-25',
    [
      ['3334', REM * 1e6, 0],
      [bank, 0, REM * 1e6],
    ],
    [booked]
  );
  const o = byId(await cal(fyo, '2027-03-26'));
  t.deepEqual(
    [o['vn-cit-final-2026'].status, o['vn-cit-final-2026'].payments[0].linked],
    ['paid', true],
    'the remainder its links name'
  );
  t.equal(o['vn-cit-2026-Q4'].status, 'overdue', 'Q4 stays unpaid');
  // get_cit_quarters: a payment linked to Q4's set-aside pays Q4 before Q3.
  const two = await year2026('2026-12-30', null, null);
  const linkedQ4 = await je(
    two.fyo,
    '2027-01-20',
    [
      ['3334', 20e6, 0],
      [two.bank, 0, 20e6],
    ],
    [two.q.Q4]
  );
  const quarters = (await readCitQuarters(
    { fyo: two.fyo } as Any,
    {
      year: 2026,
    } as never
  )) as Any;
  t.deepEqual(
    [quarters.quarters[2].unpaid, quarters.quarters[3].unpaid],
    [M(15), '0.00'],
    'get_cit_quarters: Q4 paid by the payment linked to it, Q3 (older) not'
  );
  const cq = byId(await cal(two.fyo, '2027-01-21'));
  t.deepEqual(
    [cq['vn-cit-2026-Q3'].unpaid, cq['vn-cit-2026-Q4'].unpaid],
    [M(15), '0.00'],
    'the calendar agrees'
  );
  t.deepEqual(
    quarters.ledger.payments.find((p: Any) => p.name === linkedQ4)?.linkedTo,
    ['Q4'],
    'and says so'
  );
  t.end();
});

test('(e) a Q1 accrual when the year was fully booked: it stays Q1', async (t) => {
  // Q4 sets aside the rest of 2026's tax on 12-30: 400 − 35 = 365m.
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-02-10', [
    [bank, 2_000_000_000, 0],
    ['5113', 0, 2_000_000_000],
  ]);
  for (const [date, m] of [
    ['2026-03-31', 10],
    ['2026-06-30', 10],
    ['2026-09-30', 15],
    ['2026-12-30', 365],
  ] as [string, number][])
    await je(fyo, date, [
      ['821', m * 1e6, 0],
      ['3334', 0, m * 1e6],
    ]);
  await je(fyo, '2027-03-31', [
    ['821', 30e6, 0],
    ['3334', 0, 30e6],
  ]);
  const r = await cal(fyo, '2027-04-02');
  const o = byId(r);
  t.deepEqual(
    [o['vn-cit-final-2026'].amount, o['vn-cit-2027-Q1']?.amount],
    ['0.00', M(30)],
    'no remainder; 2027-Q1 keeps its 30m'
  );
  t.notOk(
    r.assumptions.some((a: string) => /remainder, not/.test(a)),
    'nothing read as 2026'
  );
  t.end();
});

test('(f) a 3334 credit against cash is never the remainder', async (t) => {
  const { fyo, bank } = await year2026('2026-12-30', '2027-01-25');
  await je(fyo, '2027-03-15', [
    [bank, 5e6, 0],
    ['3334', 0, 5e6],
  ]);
  const r = await cal(fyo, '2027-03-16');
  t.equal(
    byId(r)['vn-cit-final-2026'].booked,
    undefined,
    'not booked by a refund'
  );
  t.end();
});

test('(g) a 31 December set-aside: a caveat on Q4', async (t) => {
  const { fyo, q } = await year2026('2026-12-31');
  const q4 = byId(await cal(fyo, '2027-01-05'))['vn-cit-2026-Q4'];
  t.match(
    String(q4.caveat),
    new RegExp(
      `^${q.Q4} \\(20000000\\.00\\) on 31 December may be the year's true-up`
    ),
    'names the entry'
  );
  t.end();
});

const trueUp = (fyo: Fyo, yearEndTrueUp: string | null) =>
  setCitReturnChoices(fyo, {
    year: '2026',
    yearEndTrueUp,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'the 31 December true-up (synthetic)',
  });

test('(h) round 4: the owner states the 31 December true-up', async (t) => {
  const { fyo } = await year2026('2026-12-31');
  const saved = await trueUp(fyo, '15000000');
  t.ok(saved.changed && /31 December/.test(saved.words), saved.words);
  const r = await cal(fyo, '2027-01-05');
  const o = byId(r);
  t.deepEqual(
    [
      o['vn-cit-2026-Q4'].amount,
      o['vn-cit-2026-Q4'].caveat,
      o['vn-cit-2026-Q4'].trueUpMoved,
    ],
    [M(5), undefined, M(15)],
    'Q4 keeps 5m; no caveat once stated'
  );
  const rem = o['vn-cit-final-2026'];
  t.deepEqual(
    [rem.amount, rem.trueUp, rem.booked, rem.bookedIn, rem.date.used],
    [M(REM + 15), M(15), M(15), '2026-Q4', '2027-03-31'],
    'the remainder takes the 15m, booked in 2026 by the 31 December entry, due with the return'
  );
  t.deepEqual(
    [cit(r).notBooked, cit(r).difference],
    [M(REM), '0.00'],
    'the 3334 tie holds; what is not booked is unchanged'
  );
  t.equal(r.choices.yearEndTrueUp['2026'].value, '15000000', 'in choices');
  t.ok(
    r.assumptions.some((a: string) =>
      /15000000\.00 of 2026-Q4's set-aside is 2026's 31 December true-up/.test(
        a
      )
    ),
    'said'
  );
  t.end();
});

test('(h) round 4: a true-up above Q4 moves only Q4; not read: not moved', async (t) => {
  const { fyo } = await year2026('2026-12-31');
  await trueUp(fyo, '30000000');
  const o = byId(await cal(fyo, '2027-01-05'));
  t.deepEqual(
    [o['vn-cit-2026-Q4']?.amount, o['vn-cit-final-2026'].amount],
    [M(0), M(REM + 20)],
    'up to Q4’s 20m'
  );
  const before = await cal(fyo, '2026-12-31');
  t.equal(
    byId(before)['vn-cit-2026-Q4'].amount,
    M(20),
    'at 31 December the remainder is not read: Q4 keeps it'
  );
  t.ok(
    before.assumptions.some((a: string) => /is not moved out of Q4/.test(a)),
    'and says so'
  );
  t.equal(cit(before).difference, '0.00', 'the tie holds');
  await trueUp(fyo, null);
  t.match(
    String(byId(await cal(fyo, '2027-01-05'))['vn-cit-2026-Q4'].caveat),
    /31 December true-up on the CIT return page/,
    'cleared: the caveat again, naming where to state it'
  );
  t.end();
});

test('(h) round 4 (verifier r4 X1): the true-up on the estimate path, before the return', async (t) => {
  // At 31 December the year's return is not read: the remainder is the
  // stated estimate, 60m, less the set-asides left after the move,
  // 55 − 15 = 40m.
  const { fyo } = await year2026('2026-12-31');
  await trueUp(fyo, '15000000');
  const r = await cal(fyo, '2026-12-31', { annualEstimate: '60000000' });
  const o = byId(r);
  t.deepEqual(
    [
      o['vn-cit-2026-Q4'].amount,
      o['vn-cit-final-2026'].amount,
      o['vn-cit-final-2026'].method,
      o['vn-cit-final-2026'].booked,
    ],
    [M(5), M(20), 'stated', M(15)],
    'Q4 keeps 5m; the remainder is 60 − 40 = 20m, 15m of it booked in 2026'
  );
  t.deepEqual(
    [cit(r).notBooked, cit(r).difference],
    [M(5), '0.00'],
    'the tie holds; 5m not booked'
  );
  t.end();
});

test('(h) round 4 (verifier r4 X2): the true-up is booked: 2027-Q1 is read against the rest only', async (t) => {
  // 2026's remainder is 345 + 15 = 360m, of which the true-up's 15m is
  // booked in 2026: 345m is not. A 400m set-aside in 2027-Q1 is read as
  // 2026's tax up to 345m; 55m stays 2027's.
  const { fyo } = await year2026('2026-12-31');
  await trueUp(fyo, '15000000');
  await je(fyo, '2027-03-31', [
    ['821', 400e6, 0],
    ['3334', 0, 400e6],
  ]);
  const r = await cal(fyo, '2027-04-02');
  const o = byId(r);
  t.deepEqual(
    [o['vn-cit-final-2026'].amount, o['vn-cit-2027-Q1']?.amount],
    [M(REM + 15), M(55)],
    'the remainder 360m; 2027-Q1 keeps 400 − 345 = 55m'
  );
  t.ok(
    r.assumptions.some((a: string) =>
      /^345000000\.00 of the 3334 credit on 2027-03-31 .* is read as 2026's remainder/.test(
        a
      )
    ),
    'and says 345m of it is 2026’s'
  );
  t.deepEqual(
    [o['vn-cit-final-2026'].booked, o['vn-cit-final-2026'].bookedIn],
    [M(REM + 15), '2026-Q4, 2027-Q1'],
    'booked: the true-up in 2026-Q4 and the rest in 2027-Q1'
  );
  t.equal(cit(r).difference, '0.00', 'the tie holds');
  t.end();
});

test('correction (round 1 code, verifier r4): VAT paid beyond what was owed is not also [22]', async (t) => {
  // Both quarters before the 2026-07 form: the ledger. Q1 nets to nothing
  // (output 50m, input 50m), yet 20m is paid on 03-18; Q2, still running:
  // output 60m, input 13m, 5m paid on 05-10. [22] is Q1's credit, none:
  // Q2 is 47m, and the 03-18 payment pays it as a payment, once.
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  const sale = (d: string, m: number) =>
    je(fyo, d, [
      [bank, m * 11e6, 0],
      ['5113', 0, m * 10e6],
      ['33311', 0, m * 1e6],
    ]);
  const buy = (d: string, m: number) =>
    je(fyo, d, [
      ['6422', m * 10e6, 0],
      ['1331', m * 1e6, 0],
      [bank, 0, m * 11e6],
    ]);
  await sale('2026-02-10', 30);
  await sale('2026-03-10', 20);
  await buy('2026-02-12', 10);
  await buy('2026-03-12', 40);
  await je(fyo, '2026-03-18', [
    ['33311', 20e6, 0],
    [bank, 0, 20e6],
  ]);
  await sale('2026-04-10', 50);
  await sale('2026-05-05', 10);
  await buy('2026-04-12', 10);
  await buy('2026-05-06', 3);
  await je(fyo, '2026-05-10', [
    ['33311', 5e6, 0],
    [bank, 0, 5e6],
  ]);
  const r = await cal(fyo, '2026-05-17', { vatFrequency: 'quarterly' });
  const o = byId(r);
  t.deepEqual(
    [
      o['vn-vat-2026-Q1'],
      o['vn-vat-2026-Q2']?.amount,
      o['vn-vat-2026-Q2']?.paid,
      o['vn-vat-2026-Q2']?.source,
    ],
    [
      undefined,
      M(47),
      M(25),
      '33311 less 1331, 2026-04-01 to 2026-05-17, by get_vat_return’s ledger classification (offsets, payments and FCT withholdings out), less [22] (0)',
    ],
    'Q1 owes nothing; Q2 is 47m, no [22], paid 20m + 5m'
  );
  const vat = r.ties.find((x: Any) => x.queue === 'vn-vat');
  t.deepEqual(
    [vat.balance, vat.unpaid, vat.difference],
    [M(22), M(22), '0.00'],
    'the VAT tie holds: 22m in the ledger, 22m unpaid'
  );
  t.end();
});

test('S3-1: insurance posted in three entries; a reimbursement', async (t) => {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-10-31', [
    ['6421', 100e6, 0],
    ['3341', 0, 100e6],
  ]);
  await je(fyo, '2026-10-31', [
    ['3341', 12.5e6, 0],
    ['3383', 0, 8e6],
    ['3384', 0, 1.5e6],
    ['3385', 0, 1e6],
    ['3335', 0, 2e6],
  ]);
  await je(fyo, '2026-10-31', [
    ['6421', 21.5e6, 0],
    ['3383', 0, 17.5e6],
    ['3384', 0, 3e6],
    ['3385', 0, 1e6],
  ]);
  const r = await cal(fyo, '2026-11-17');
  t.equal(
    byId(r)['vn-insurance-2026-10'].amount,
    M(32),
    'October: 21.5m employer + 10.5m employee'
  );
  const tie = r.ties.find((x: Any) => x.queue === 'vn-insurance');
  t.equal(tie.difference, '0.00', 'the insurance tie holds');
  await je(fyo, '2026-11-10', [
    [bank, 4e6, 0],
    ['3383', 0, 4e6],
  ]);
  const after = await cal(fyo, '2026-11-17');
  t.deepEqual(
    [
      byId(after)['vn-insurance-2026-11'],
      byId(after)['vn-insurance-2026-10'].amount,
      byId(after)['vn-insurance-received'].amount,
    ],
    [undefined, M(32), M(4)],
    'a credit against the bank is not owed to the insurer'
  );
  // Lead, round 2: owed unless the entry debits bank or cash, so a share
  // charged to work in progress (154, Circular 133) is owed.
  await je(fyo, '2026-11-30', [
    ['154', 2e6, 0],
    ['3383', 0, 2e6],
  ]);
  const wip = await cal(fyo, '2026-12-02');
  t.equal(
    byId(wip)['vn-insurance-2026-11']?.amount,
    M(2),
    'November: 2m against 154 is owed'
  );
  t.equal(
    wip.ties.find((x: Any) => x.queue === 'vn-insurance').difference,
    '0.00',
    'the tie holds: the 4m reimbursement is listed, as money for the staff'
  );
  t.end();
});

test('S4-1: the window’s edge', async (t) => {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-05-15', [
    [bank, 110e6, 0],
    ['5113', 0, 100e6],
    ['33311', 0, 10e6],
  ]);
  await je(fyo, '2026-06-15', [
    [bank, 55e6, 0],
    ['5113', 0, 50e6],
    ['33311', 0, 5e6],
  ]);
  // Periods before 2026-07 are read from the ledger. asOf 2027-06-05: the
  // window starts on 2026-06-01.
  const o = byId(await cal(fyo, '2027-06-05'));
  t.equal(o['vn-vat-2026-06']?.amount, M(5), 'June 2026: listed');
  t.equal(o['vn-vat-2026-05'], undefined, 'May 2026: not listed');
  t.equal(o['vn-vat-opening']?.amount, M(10), 'it is the opening item');
  t.end();
});

test('teardown', async (t) => {
  await closeCore();
  for (const fyo of opened) await fyo.close();
  t.end();
});
