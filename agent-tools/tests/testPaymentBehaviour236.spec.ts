/**
 * Issue 236 round 1: get_payment_behaviour and get_chase_list, read-only.
 * The spec's §9 checks 1–3 and 7–17 (research/advisory/03-spec-working-
 * capital.md, revision 2; lead's LEAD-OK-236.md).
 *
 * The books are made of the core's own documents, posted as the tools post
 * them (as testCashForecast232 does): a payment split over two invoices
 * with a write-off has no tool. The foreign settlement is drafted by
 * create_draft_payment. All names and figures are made up (rule 9).
 *
 * Company 1 (Vietnam, VND), asOf Monday 2027-01-11, the spec's 6.1–6.2:
 *   A (terms 30): A1 120m due 09-30 paid 10-20 (d 20); A2 80m due 10-31
 *     paid 11-10 (10); A3 200m due 11-30 paid 100m 12-15 (15) and 100m
 *     12-30 (30); open A4 150m due 12-31, A5 90m due 2027-01-31.
 *   B (terms 15): B1 40m d −1, B2 60m d 0, B3 50m d 2; open B4 70m due
 *     12-20.
 *   C: C1 30m d 5; open C2 45m due 2027-01-14.
 *   D: three of 20m paid 35 days late; open D1 25m due 12-01.
 * Company 2: customer E (6.6, the stretch), F (one recent invoice: not
 *   enough history), G (the window's edges, check 12).
 * Company 3: the small fixtures of checks 7–10.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import {
  frac,
  nearestWhole,
  plFigure,
  roundFrac,
  settlementEvents,
} from '../finance/behaviour';
import { ratio } from '../finance/kpis';
import { VIEWER_VIEWS } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest, ViewRoute } from '../viewHttp';
import { invoiceSettlements } from '../invoiceSettlements';
import { formatUnits, parseUnits } from '../decimal';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const AS_OF = '2027-01-11';
const M = 1_000_000;

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const behaviour = (fyo: Fyo, input: Record<string, unknown> = {}) =>
  read(fyo, 'get_payment_behaviour', { asOf: AS_OF, ...input });
const chase = (fyo: Fyo, input: Record<string, unknown> = {}) =>
  read(fyo, 'get_chase_list', { asOf: AS_OF, ...input });

async function refusal(p: Promise<unknown>): Promise<AgentToolError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

/* ------------------------------------------------------------------ */
/* Building the books                                                  */
/* ------------------------------------------------------------------ */

async function newCompany(
  name: string,
  fiscalYearStart: string,
  dbPath = ':memory:'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Ngân hàng Thử',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt133',
    fiscalYearStart,
  } as Any);
  await setupInstance(dbPath, options, fyo);
  // A3 is paid in two parts.
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Thử',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: await account(fyo, '5113'),
      expenseAccount: await account(fyo, '6422'),
    })
    .sync();
  return fyo;
}

/** A leaf account by its number ("131" → "131 - …"). */
async function account(fyo: Fyo, key: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false },
  })) as { name: string }[];
  const hit = rows.find(
    (r) => r.name === key || r.name.startsWith(`${key} - `)
  );
  if (!hit) throw new Error(`no account ${key}`);
  return hit.name;
}

async function customer(fyo: Fyo, name: string, extra: Any = {}) {
  await fyo.doc
    .getNewDoc('Party', {
      name,
      role: 'Customer',
      defaultAccount: await account(fyo, '131'),
      ...extra,
    })
    .sync();
}

async function submitted(fyo: Fyo, schema: string, values: Any, items?: Any[]) {
  const doc = fyo.doc.getNewDoc(schema, values);
  for (const i of items ?? []) await doc.append('items', i);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/** A posted sales invoice of `millions` (no tax), due on `due`. */
const sale = (
  fyo: Fyo,
  party: string,
  date: string,
  due: string | null,
  amount: number,
  extra: Any = {}
) =>
  submitted(
    fyo,
    'SalesInvoice',
    {
      party,
      date: dateFromISO(date),
      ...(due ? { dueDate: dateFromISO(due) } : {}),
      ...extra,
    },
    [{ item: 'Dịch vụ Thử', quantity: 1, rate: fyo.pesa(amount) }]
  );

/** A Receive payment into 1111, its rows naming invoices. */
async function receive(
  fyo: Fyo,
  party: string,
  date: string,
  rows: [string, number][],
  opts: {
    amount?: number;
    writeoff?: number;
    type?: string;
    post?: boolean;
  } = {}
) {
  const total = opts.amount ?? rows.reduce((a, [, x]) => a + x, 0);
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    date: dateFromISO(date),
    paymentType: opts.type ?? 'Receive',
    paymentMethod: 'Cash',
    account: await account(fyo, '131'),
    paymentAccount: await account(fyo, '1111'),
    amount: fyo.pesa(total),
    writeoff: fyo.pesa(opts.writeoff ?? 0),
  });
  for (const [invoice, amount] of rows)
    await doc.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: invoice,
      amount: fyo.pesa(amount),
    });
  await doc.sync();
  if (opts.post !== false) await doc.submit();
  return doc.name!;
}

const je = (
  fyo: Fyo,
  date: string,
  lines: Any[],
  opts: { entryType?: string; post?: boolean } = {}
) => {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: opts.entryType ?? 'Journal Entry',
    date: dateFromISO(date),
    userRemark: 'synthetic',
    accounts: lines,
  });
  return (async () => {
    await doc.sync();
    if (opts.post !== false) await doc.submit();
    return doc.name!;
  })();
};

/** Counts of every table, and the parties as they are (check 14). */
async function snapshot(fyo: Fyo) {
  const out: Record<string, number> = {};
  for (const [name, schema] of Object.entries(fyo.schemaMap)) {
    if (!schema || schema.isSingle || schema.isAbstract) continue;
    try {
      out[name] = (
        (await fyo.db.getAllRaw(name, { fields: ['name'] })) as unknown[]
      ).length;
    } catch {
      continue;
    }
  }
  const parties = JSON.stringify(
    await fyo.db.getAllRaw('Party', { fields: ['*'], orderBy: 'name' })
  );
  return { out, parties };
}

/* ------------------------------------------------------------------ */
/* Company 1: the spec's 6.1–6.2                                       */
/* ------------------------------------------------------------------ */

const names: Record<string, string> = {};
const opened: Fyo[] = [];
let one: Fyo;

async function companyOne(dbPath = ':memory:') {
  const fyo = await newCompany('Công ty Thử Thu Hồi', '2026-01-01', dbPath);
  for (const p of ['Khách A', 'Khách B', 'Khách C', 'Khách D'])
    await customer(fyo, p);
  const n: Record<string, string> = {};
  const s = async (
    key: string,
    party: string,
    date: string,
    due: string,
    m: number
  ) => (n[key] = await sale(fyo, party, date, due, m * M));
  await s('A1', 'Khách A', '2026-08-31', '2026-09-30', 120);
  await s('A2', 'Khách A', '2026-10-01', '2026-10-31', 80);
  await s('A3', 'Khách A', '2026-10-31', '2026-11-30', 200);
  await s('A4', 'Khách A', '2026-12-01', '2026-12-31', 150);
  await s('A5', 'Khách A', '2027-01-01', '2027-01-31', 90);
  await s('B1', 'Khách B', '2026-09-01', '2026-09-15', 40);
  await s('B2', 'Khách B', '2026-10-01', '2026-10-15', 60);
  await s('B3', 'Khách B', '2026-11-01', '2026-11-15', 50);
  await s('B4', 'Khách B', '2026-12-05', '2026-12-20', 70);
  await s('C1', 'Khách C', '2026-10-21', '2026-11-20', 30);
  await s('C2', 'Khách C', '2026-12-15', '2027-01-14', 45);
  await s('Dx1', 'Khách D', '2026-07-01', '2026-07-31', 20);
  await s('Dx2', 'Khách D', '2026-08-01', '2026-08-31', 20);
  await s('Dx3', 'Khách D', '2026-09-01', '2026-09-30', 20);
  await s('D1', 'Khách D', '2026-11-01', '2026-12-01', 25);
  const r = (party: string, date: string, key: string, m: number) =>
    receive(fyo, party, date, [[n[key], m * M]]);
  await r('Khách A', '2026-10-20', 'A1', 120);
  await r('Khách A', '2026-11-10', 'A2', 80);
  await r('Khách A', '2026-12-15', 'A3', 100);
  await r('Khách A', '2026-12-30', 'A3', 100);
  await r('Khách B', '2026-09-14', 'B1', 40);
  await r('Khách B', '2026-10-15', 'B2', 60);
  await r('Khách B', '2026-11-17', 'B3', 50);
  await r('Khách C', '2026-11-25', 'C1', 30);
  await r('Khách D', '2026-09-04', 'Dx1', 20);
  await r('Khách D', '2026-10-05', 'Dx2', 20);
  await r('Khách D', '2026-11-04', 'Dx3', 20);
  return { fyo, n };
}

const byParty = (out: Any, party: string) =>
  (out.customers as Any[]).find((c) => c.party === party);

test('company 1: the spec 6.1 books', async (t) => {
  const made = await companyOne();
  one = made.fyo;
  opened.push(one);
  Object.assign(names, made.n);
  t.ok(Object.keys(names).length === 15, 'fifteen invoices posted');
});

test('check 1: behaviour per customer and for the company', async (t) => {
  const out = await behaviour(one);
  const a = byParty(out, 'Khách A');
  t.deepEqual(
    [a.paidLateDays, a.exact, a.delayUsed, a.n, a.onTimeShare.percent],
    ['19.3', '19.250000', { days: 19, basis: 'customer', n: 3 }, 3, '0.0'],
    'A: PL 19.3 (exact 19.25), D 19, n 3, on time 0.0%'
  );
  t.equal(a.weight, '400000000.00', "A's weight W: 400m");
  const b = byParty(out, 'Khách B');
  t.deepEqual(
    [b.paidLateDays, b.delayUsed.days, b.n, b.onTimeShare.percent],
    ['0.4', 0, 3, '66.7'],
    'B: PL 0.4, D 0, on time 66.7%'
  );
  const c = byParty(out, 'Khách C');
  t.deepEqual(
    [c.paidLateDays, c.n, c.delayUsed],
    ['5.0', 1, { days: 16, basis: 'company', n: 10 }],
    "C: n 1 < 3, so the company's delay: 16"
  );
  const d = byParty(out, 'Khách D');
  t.deepEqual(
    [d.paidLateDays, d.delayUsed.days, d.n],
    ['35.0', 35, 3],
    'D: PL 35.0'
  );
  t.deepEqual(
    [
      out.company.paidLateDays,
      out.company.exact,
      out.company.n,
      out.company.delayUsed,
    ],
    ['15.6', '15.640625', 10, { days: 16, basis: 'company', n: 10 }],
    'the company: PL 15.6 (exact 15.640625), n 10'
  );
  t.deepEqual(
    [out.window, out.recentWindow, out.priorWindow],
    [
      { fromDate: '2026-01-12', toDate: '2027-01-11' },
      { fromDate: '2026-10-14', toDate: '2027-01-11' },
      { fromDate: '2026-01-12', toDate: '2026-10-13' },
    ],
    'the windows, as the spec gives them'
  );
  t.deepEqual(
    out.defaults,
    {
      lookbackDays: 365,
      minimumSample: 3,
      recentDays: 90,
      stretchRecentMinimum: 2,
      stretchPriorMinimum: 3,
      stretchDays: 15,
      dueSoonDelay: 7,
      payEarlyDays: -5,
      limit: 3,
      horizonDays: 7,
    },
    'the named constants are echoed (4.11)'
  );

  const one_ = await behaviour(one, { party: 'Khách A' });
  t.deepEqual(
    (one_.events as Any[]).map((e) => [e.invoice, e.days, e.weight]),
    [
      [names.A1, 20, '120000000.00'],
      [names.A2, 10, '80000000.00'],
      [names.A3, 15, '100000000.00'],
      [names.A3, 30, '100000000.00'],
    ],
    "A's own read: four events, d 20, 10, 15, 30, weights 120, 80, 100, 100 (m)"
  );
  t.deepEqual(
    (one_.customers as Any[]).map((x) => x.party),
    ['Khách A'],
    'with party: that customer only'
  );
  t.equal(
    one_.events[0].document.startsWith('') && one_.events[0].schemaName,
    'Payment',
    'each event names its settling document'
  );
});

test('check 2: expected dates', async (t) => {
  const out = await behaviour(one);
  const open = new Map<string, Any>();
  for (const c of out.customers as Any[])
    for (const i of c.open.invoices) open.set(i.invoice, i);
  const at = (k: string) => {
    const i = open.get(names[k]);
    return [i.expected, i.laterThanUsual, i.daysOverdue];
  };
  t.deepEqual(at('A4'), ['2027-01-19', false, 11], 'A4: 2027-01-19');
  t.deepEqual(at('A5'), ['2027-02-19', false, 0], 'A5: 2027-02-19');
  t.deepEqual(at('C2'), ['2027-01-30', false, 0], 'C2: 2027-01-30');
  t.deepEqual(at('B4'), [null, true, 22], 'B4: later than usual, no date');
  t.deepEqual(at('D1'), [null, true, 41], 'D1: later than usual, no date');
  t.deepEqual(
    [byParty(out, 'Khách A').open.total, byParty(out, 'Khách A').open.overdue],
    ['240000000.00', '150000000.00'],
    "A's open and overdue totals"
  );
});

test('check 3: the chase list', async (t) => {
  const out = await chase(one);
  t.deepEqual(
    (out.list as Any[]).map((i) => [i.invoice, i.group]),
    [
      [names.B4, 'A'],
      [names.D1, 'A'],
      [names.A4, 'B'],
    ],
    'limit 3: B4, D1, A4; groups A, A, B'
  );
  t.equal(out.more, 1, 'more: 1 (C2)');
  t.deepEqual(
    Object.fromEntries(
      Object.entries(out.groups as Any).map(([g, v]: Any) => [
        g,
        [v.count, v.outstanding],
      ])
    ),
    {
      A: [2, '95000000.00'],
      B: [1, '150000000.00'],
      C: [1, '45000000.00'],
    },
    'group totals: A 2 / 95m, B 1 / 150m, C 1 / 45m'
  );
  const first = out.list[0];
  t.deepEqual(
    [
      first.party,
      first.dueDate,
      first.daysOverdue,
      first.outstanding,
      first.delay,
      first.expected,
      first.laterThanUsual,
    ],
    [
      'Khách B',
      '2026-12-20',
      22,
      '70000000.00',
      { days: 0, basis: 'customer', n: 3 },
      null,
      true,
    ],
    'each item carries its reason as data'
  );
  const four = await chase(one, { limit: 4 });
  t.deepEqual(
    [four.list[3].invoice, four.list[3].group, four.more],
    [names.C2, 'C', 0],
    'limit 4: C2 is fourth, group C'
  );
  t.deepEqual(
    [out.apart.beingRecorded.count, out.apart.useCreditFirst.count],
    [0, 0],
    'nothing set apart here'
  );
  t.deepEqual(
    out.horizon,
    { days: 7, fromDate: '2027-01-11', toDate: '2027-01-17' },
    'the due-soon span: asOf..asOf + 6'
  );
  const narrow = await chase(one, { limit: 4, horizonDays: 3 });
  t.equal(
    (narrow.list as Any[]).some((i) => i.invoice === names.C2),
    false,
    'horizonDays 3: C2 (due 01-14) is not due soon'
  );
  const edge = await chase(one, { limit: 4, horizonDays: 4 });
  t.equal(
    (edge.list as Any[]).some((i) => i.invoice === names.C2),
    true,
    'horizonDays 4: C2 due on the last day of the span is in'
  );
});

test('check 15: the same call twice gives the same bytes', async (t) => {
  for (const [tool, input] of [
    ['get_payment_behaviour', { asOf: AS_OF }],
    ['get_payment_behaviour', { asOf: AS_OF, party: 'Khách A' }],
    ['get_chase_list', { asOf: AS_OF, limit: 20 }],
  ] as const) {
    const a = JSON.stringify(await read(one, tool, input));
    const b = JSON.stringify(await read(one, tool, input));
    t.equal(a, b, `${tool} ${JSON.stringify(input)}: the same bytes`);
  }
});

test('check 16: refusals', async (t) => {
  const unknown = await refusal(behaviour(one, { party: 'Không Có' }));
  t.equal(unknown.code, 'NOT_FOUND', 'an unknown party: NOT_FOUND');
  for (const limit of [0, 21]) {
    const e = await refusal(chase(one, { limit }));
    t.equal(e.code, 'VALIDATION_ERROR', `limit ${limit}: a validation error`);
  }
  for (const horizonDays of [0, 91]) {
    const e = await refusal(chase(one, { horizonDays }));
    t.equal(
      e.code,
      'VALIDATION_ERROR',
      `horizonDays ${horizonDays}: a validation error`
    );
  }
  for (const lookbackDays of [29, 1096]) {
    const e = await refusal(behaviour(one, { lookbackDays }));
    t.equal(
      e.code,
      'VALIDATION_ERROR',
      `lookbackDays ${lookbackDays}: a validation error`
    );
  }
  await one.doc
    .getNewDoc('Party', {
      name: 'Nhà Cung Cấp',
      role: 'Supplier',
      defaultAccount: await account(one, '331'),
    })
    .sync();
  const supplier = await refusal(behaviour(one, { party: 'Nhà Cung Cấp' }));
  t.deepEqual(
    [supplier.code, (supplier.details as Any)?.field],
    ['VALIDATION_ERROR', 'party'],
    'a supplier: not this side (round 2 reads ours)'
  );
});

test('lookbackDays: a shorter window', async (t) => {
  const out = await behaviour(one, { lookbackDays: 60 });
  t.deepEqual(
    [out.window.fromDate, byParty(out, 'Khách A').n, out.company.n],
    ['2026-11-13', 1, 3],
    "60 days (2026-11-13..): A's A3 only; the company's A3, B3 and C1"
  );
  t.equal(out.defaults.lookbackDays, 60, 'defaults echo the lookback used');
  t.deepEqual(
    [out.recentWindow, out.priorWindow],
    [{ fromDate: '2026-11-13', toDate: '2027-01-11' }, null],
    'a lookback of 90 days or less: the recent window is the lookback, and there is no prior one (verifier v41 S4-2)'
  );
  t.equal(
    byParty(out, 'Khách A').stretch.status,
    'notEnoughHistory',
    'so no stretch can be measured'
  );
  const ninety = await behaviour(one, { lookbackDays: 91 });
  t.deepEqual(
    [ninety.recentWindow.fromDate, ninety.priorWindow],
    ['2026-10-14', { fromDate: '2026-10-13', toDate: '2026-10-13' }],
    '91 days: the prior window is the one day before the last 90'
  );
});

test("a replay before a customer's first entry does not list it (verifier v41 S4-4)", async (t) => {
  const out = await behaviour(one, { asOf: '2026-08-15' });
  t.deepEqual(
    (out.customers as Any[]).map((c) => c.party),
    ['Khách D'],
    "as at 2026-08-15 only D has entries (its first invoice is 07-01; A's is 08-31, B's 09-01, C's 10-21)"
  );
});

/* ------------------------------------------------------------------ */
/* Check 13: rounding                                                  */
/* ------------------------------------------------------------------ */

test('check 13: rounding and the delay used', (t) => {
  const f = (s: string) => {
    const [i, d = ''] = s.replace('-', '').split('.');
    const n = BigInt(i + d) * (s.startsWith('-') ? -1n : 1n);
    return frac(n, 10n ** BigInt(d.length));
  };
  t.deepEqual(
    [nearestWhole(f('14.5')), nearestWhole(f('-14.5'))],
    [15, -15],
    '14.5 gives D 15; −14.5 gives D −15 (half away from zero)'
  );
  t.deepEqual(
    [roundFrac(f('14.46'), 1), nearestWhole(f('14.46'))],
    ['14.5', 14],
    '14.46 shows 14.5 but gives D 14 (from the unrounded figure)'
  );
  t.deepEqual(
    [nearestWhole(f('-0.4')), roundFrac(f('-0.04'), 1), nearestWhole(f('0'))],
    [0, '0.0', 0],
    'small figures: 0, never "-0.0"'
  );
  const pl = plFigure({ N: f('14.46'), W: frac(1n) } as Any);
  t.deepEqual(
    [pl?.days, pl?.D],
    ['14.5', 14],
    'plFigure: shown 14.5, D 14 from the unrounded 14.46'
  );
  // The display is ratio()'s (get_finance_kpis): pinned on figures both
  // can hold.
  const fyo = one;
  for (const [a, b] of [
    [7700, 400],
    [10010, 640],
    [60, 150],
    [-1447, 100],
    [2, 3],
    [-2, 3],
    [1, 8],
  ]) {
    const r = ratio(fyo.pesa(a), fyo.pesa(b), 1);
    const x = frac(BigInt(a), BigInt(b));
    t.deepEqual(
      [roundFrac(x, 1), roundFrac(x, 6)],
      [r.rounded, r.exact],
      `${a} ÷ ${b}: as ratio() shows it (${r.rounded}, ${r.exact})`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* Company 2: the stretch (6.6, check 11) and the windows (check 12)   */
/* ------------------------------------------------------------------ */

let two: Fyo;

test('company 2: the stretch and the windows', async (t) => {
  two = await newCompany('Công ty Thử Giãn', '2025-01-01');
  opened.push(two);
  for (const p of ['Khách E', 'Khách F', 'Khách G', 'Khách H'])
    await customer(two, p);
  const paid = async (
    party: string,
    due: string,
    days: number,
    m: number,
    date?: string
  ) => {
    const inv = await sale(two, party, date ?? addDaysTo(due, -30), due, m * M);
    await receive(two, party, addDaysTo(due, days), [[inv, m * M]]);
    return inv;
  };
  // E: before, five of 10m paid 4 days late; in the last 90 days, 20m 24
  // days late and two of 10m 25 days late: 24.5.
  for (const due of [
    '2026-02-15',
    '2026-03-15',
    '2026-04-15',
    '2026-05-15',
    '2026-06-15',
  ])
    await paid('Khách E', due, 4, 10);
  await paid('Khách E', '2026-10-01', 24, 20);
  await paid('Khách E', '2026-10-20', 25, 10);
  await paid('Khách E', '2026-11-10', 25, 10);
  await sale(two, 'Khách E', '2026-11-15', '2026-12-15', 35 * M);
  await sale(two, 'Khách E', '2027-01-02', '2027-02-01', 25 * M);
  // F: three before, one in the last 90 days.
  for (const due of ['2026-03-01', '2026-04-01', '2026-05-01'])
    await paid('Khách F', due, 2, 10);
  await paid('Khách F', '2026-11-01', 40, 10);
  // H: on time before, exactly 15 days late in the last 90 days.
  for (const due of ['2026-03-01', '2026-04-01', '2026-05-01'])
    await paid('Khách H', due, 0, 10);
  for (const due of ['2026-11-01', '2026-12-01'])
    await paid('Khách H', due, 15, 10);
  // G: paid on asOf − 365 (out), on asOf − 364 (in), on asOf − 90 (prior).
  const g1 = await sale(two, 'Khách G', '2025-12-01', '2026-01-01', 10 * M);
  await receive(two, 'Khách G', '2026-01-11', [[g1, 10 * M]]);
  const g2 = await sale(two, 'Khách G', '2025-12-01', '2026-01-01', 11 * M);
  await receive(two, 'Khách G', '2026-01-12', [[g2, 11 * M]]);
  const g3 = await sale(two, 'Khách G', '2026-09-01', '2026-10-01', 12 * M);
  await receive(two, 'Khách G', '2026-10-13', [[g3, 12 * M]]);
  t.pass('posted');
});

function addDaysTo(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

test('check 11: E warns, F has not enough history', async (t) => {
  const out = await behaviour(two);
  const e = byParty(out, 'Khách E');
  t.deepEqual(
    e.stretch,
    {
      status: 'warn',
      recent: { paidLateDays: '24.5', n: 3 },
      prior: { paidLateDays: '4.0', n: 5 },
      difference: '20.5',
    },
    'E: prior 4.0 (n 5), recent 24.5 (n 3), 20.5 later: a warning'
  );
  t.deepEqual(
    byParty(out, 'Khách H').stretch,
    {
      status: 'warn',
      recent: { paidLateDays: '15.0', n: 2 },
      prior: { paidLateDays: '0.0', n: 3 },
      difference: '15.0',
    },
    'H: exactly 15 days later, with n 2 and 3: a warning (the thresholds are inclusive)'
  );
  const f = byParty(out, 'Khách F');
  t.equal(f.stretch.status, 'notEnoughHistory', 'F: one recent invoice');
  const list = await chase(two);
  t.deepEqual(
    list.stretch.warnings,
    [
      {
        party: 'Khách E',
        status: 'warn',
        recent: { paidLateDays: '24.5', n: 3 },
        prior: { paidLateDays: '4.0', n: 5 },
        difference: '20.5',
        open: '60000000.00',
        overdue: '35000000.00',
      },
      {
        party: 'Khách H',
        status: 'warn',
        recent: { paidLateDays: '15.0', n: 2 },
        prior: { paidLateDays: '0.0', n: 3 },
        difference: '15.0',
        open: '0.00',
        overdue: '0.00',
      },
    ],
    "the chase list carries E's warning, with its open 60m and overdue 35m (and H's)"
  );
  t.ok(
    (list.stretch.notEnoughHistory as string[]).includes('Khách F'),
    'and lists F under not enough history'
  );
});

test('check 12: the window edges', async (t) => {
  const out = await behaviour(two, { party: 'Khách G' });
  t.deepEqual(
    (out.events as Any[]).map((e) => e.date),
    ['2026-01-12', '2026-10-13'],
    'asOf − 365 (2026-01-11) is outside; asOf − 364 (2026-01-12) inside'
  );
  const g = byParty(out, 'Khách G');
  t.deepEqual(
    [g.n, g.stretch.recent.n, g.stretch.prior.n],
    [2, 0, 2],
    'asOf − 90 (2026-10-13) is in the prior window, not the recent one'
  );
});

/* ------------------------------------------------------------------ */
/* Company 3: checks 7–10                                              */
/* ------------------------------------------------------------------ */

let three: Fyo;
const n3: Record<string, string> = {};

test('company 3: write-offs, journal entries, a foreign invoice, the apart lists', async (t) => {
  three = await newCompany('Công ty Thử Nhỏ', '2026-01-01');
  opened.push(three);
  const fyo = three;
  for (const p of [
    'Khách Xóa',
    'Khách Xóa Hết',
    'Khách Ứng',
    'Khách Nợ Xấu',
    'Khách Trả Nhầm',
    'Khách Nháp',
    'Khách Trả Lại',
    'Khách Có Dư',
    'Khách Trả Trước',
    'Khách Sớm',
    'Khách Bảy',
    'Khách Đủ',
  ])
    await customer(fyo, p);
  const a131 = await account(fyo, '131');
  const cash = await account(fyo, '1111');

  // Check 7: 100m with 10m written off, 60m to F1 and 40m to F2.
  n3.F1 = await sale(fyo, 'Khách Xóa', '2026-11-01', '2026-11-30', 60 * M);
  n3.F2 = await sale(fyo, 'Khách Xóa', '2026-11-01', '2026-11-30', 40 * M);
  await receive(
    fyo,
    'Khách Xóa',
    '2026-12-05',
    [
      [n3.F1, 60 * M],
      [n3.F2, 40 * M],
    ],
    { writeoff: 10 * M }
  );
  // A payment wholly written off.
  n3.W1 = await sale(fyo, 'Khách Xóa Hết', '2026-11-01', '2026-11-30', 5 * M);
  await receive(fyo, 'Khách Xóa Hết', '2026-12-05', [[n3.W1, 5 * M]], {
    writeoff: 5 * M,
  });

  // Check 8a: an advance of 50m, then allocated to G1 by a journal entry.
  n3.G1 = await sale(fyo, 'Khách Ứng', '2026-11-01', '2026-11-30', 50 * M);
  await receive(fyo, 'Khách Ứng', '2026-10-15', [], { amount: 50 * M });
  await je(fyo, '2026-12-01', [
    { account: a131, party: 'Khách Ứng', debit: fyo.pesa(50 * M) },
    {
      account: a131,
      party: 'Khách Ứng',
      credit: fyo.pesa(50 * M),
      referenceType: 'SalesInvoice',
      referenceName: n3.G1,
    },
  ]);
  // Check 8b: Dr cash 30m, Dr bad debt 10m, Cr H1 40m.
  n3.H1 = await sale(fyo, 'Khách Nợ Xấu', '2026-11-01', '2026-11-30', 40 * M);
  await je(fyo, '2026-12-10', [
    { account: cash, debit: fyo.pesa(30 * M) },
    { account: await account(fyo, '6422'), debit: fyo.pesa(10 * M) },
    {
      account: a131,
      party: 'Khách Nợ Xấu',
      credit: fyo.pesa(40 * M),
      referenceType: 'SalesInvoice',
      referenceName: n3.H1,
    },
  ]);

  // Check 10: a draft payment naming P1; a draft credit note against Q1;
  // 100m on account against 70m and 60m overdue.
  n3.P1 = await sale(fyo, 'Khách Nháp', '2026-11-01', '2026-12-01', 8 * M);
  await receive(fyo, 'Khách Nháp', '2027-01-05', [[n3.P1, 8 * M]], {
    post: false,
  });
  n3.Q1 = await sale(fyo, 'Khách Trả Lại', '2026-11-01', '2026-12-01', 9 * M);
  const q1 = (await fyo.doc.getDoc('SalesInvoice', n3.Q1)) as Any;
  const note = await q1.getReturnDoc();
  await note.set('returnReason', 'Hàng lỗi');
  // A fixed date, not today's (REVISE v46 S1-1): the forecast golden lists
  // this draft, so its date must not move with the clock.
  await note.set('date', dateFromISO('2026-12-20'));
  await note.sync();
  n3.Q1note = note.name;
  await receive(fyo, 'Khách Có Dư', '2026-11-20', [], { amount: 100 * M });
  n3.R1 = await sale(fyo, 'Khách Có Dư', '2026-11-01', '2026-12-01', 70 * M);
  n3.R2 = await sale(fyo, 'Khách Có Dư', '2026-11-02', '2026-12-02', 60 * M);
  // Spec 03 4.6 M3 (the lead's example): 100m on account, 150m then 60m in
  // chase order (same due date, larger first), then 120m.
  await customer(fyo, 'Khách Dư Một Lần');
  await receive(fyo, 'Khách Dư Một Lần', '2026-11-20', [], { amount: 100 * M });
  n3.CR1 = await sale(
    fyo,
    'Khách Dư Một Lần',
    '2026-11-03',
    '2026-12-03',
    150 * M
  );
  n3.CR2 = await sale(
    fyo,
    'Khách Dư Một Lần',
    '2026-11-03',
    '2026-12-03',
    60 * M
  );
  n3.CR3 = await sale(
    fyo,
    'Khách Dư Một Lần',
    '2026-11-03',
    '2026-12-03',
    120 * M
  );

  // Verifier v42 S4: the walk uses the credit up exactly after a partly
  // covered invoice (100m against 150m, 60m, 40m): no note.
  await customer(fyo, 'Khách Dư Vừa Hết');
  await receive(fyo, 'Khách Dư Vừa Hết', '2026-11-20', [], { amount: 100 * M });
  for (const [key, amount] of [
    ['EX1', 150],
    ['EX2', 60],
    ['EX3', 40],
  ] as const)
    n3[key] = await sale(
      fyo,
      'Khách Dư Vừa Hết',
      '2026-11-04',
      '2026-12-04',
      amount * M
    );

  // A Pay payment naming a sales invoice is no evidence (check 8).
  n3.T1 = await sale(fyo, 'Khách Trả Nhầm', '2026-11-01', '2026-11-30', 7 * M);
  try {
    n3.T1pay = await receive(
      fyo,
      'Khách Trả Nhầm',
      '2026-12-03',
      [[n3.T1, 7 * M]],
      {
        type: 'Pay',
      }
    );
  } catch (e) {
    n3.T1pay = `refused: ${(e as Error).message}`;
  }

  // Check 9: USD 10,000 at 25,400, settled by journal entry 20 days after
  // due at 25,500.
  await fyo.singles.AccountingSettings!.setAndSync({
    exchangeGainAccount: await account(fyo, '515'),
    exchangeLossAccount: await account(fyo, '635'),
  });
  await customer(fyo, 'Khách USD', { currency: 'USD' });
  n3.U1 = await sale(fyo, 'Khách USD', '2026-11-01', '2026-11-30', 10_000, {
    currency: 'USD',
    exchangeRate: 25_400,
  });
  const settled = await read(fyo, 'create_draft_payment', {
    idempotencyKey: 'behaviour-236-usd-1',
    agentId: 'behaviour-236',
    reason: 'issue 236 test',
    invoiceType: 'SalesInvoice',
    invoice: n3.U1,
    amount: '10000',
    exchangeRate: '25500',
    date: '2026-12-20',
    cashAccount: cash,
    paymentMethod: 'Cash',
  });
  const entry = (await fyo.doc.getDoc(
    'JournalEntry',
    settled.journalEntry.name
  )) as Any;
  await entry.submit();
  n3.U1entry = entry.name;

  // Check 10: a foreign invoice of a customer with credit on account.
  await customer(fyo, 'Khách USD Dư', { currency: 'USD' });
  n3.V1 = await sale(fyo, 'Khách USD Dư', '2026-11-01', '2026-12-01', 100, {
    currency: 'USD',
    exchangeRate: 25_400,
  });
  await je(fyo, '2026-12-05', [
    { account: cash, debit: fyo.pesa(5 * M) },
    {
      account: a131,
      party: 'Khách USD Dư',
      credit: fyo.pesa(5 * M),
    },
  ]);
  // Year end: V1 revalued at 25,600 (a revaluation is never an event).
  await fyo.singles.AccountingSettings!.setAndSync(
    'exchangeRevaluationAccount',
    await account(fyo, '4131')
  );
  const reval = await read(fyo, 'create_draft_revaluation', {
    idempotencyKey: 'behaviour-236-reval-1',
    agentId: 'behaviour-236',
    reason: 'issue 236 test',
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', receivable: '25600', payable: '25600' }],
  });
  const revalEntry = (await fyo.doc.getDoc(
    'JournalEntry',
    reval.journalEntry.name
  )) as Any;
  await revalEntry.submit();
  n3.reval = revalEntry.name;

  // 7.4: paid before the invoice's date: the event is on the invoice's date.
  n3.K1 = await sale(fyo, 'Khách Trả Trước', '2026-12-10', '2026-12-20', 6 * M);
  try {
    await receive(fyo, 'Khách Trả Trước', '2026-12-01', [[n3.K1, 6 * M]]);
    n3.K1paid = 'yes';
  } catch (e) {
    n3.K1paid = `refused: ${(e as Error).message}`;
  }

  // An early payer: three invoices paid 10 days early (D −10); one open,
  // due 2027-01-15: due + D is before asOf, so it is expected on asOf.
  for (const due of ['2026-09-30', '2026-10-31', '2026-11-30']) {
    const inv = await sale(fyo, 'Khách Sớm', addDaysTo(due, -30), due, 3 * M);
    await receive(fyo, 'Khách Sớm', addDaysTo(due, -10), [[inv, 3 * M]]);
  }
  n3.S1 = await sale(fyo, 'Khách Sớm', '2026-12-16', '2027-01-15', 4 * M);
  n3.S2 = await sale(fyo, 'Khách Sớm', '2026-12-12', '2027-01-11', 2 * M);
  // Exactly 7 days late (D 7): due soon is group C.
  for (const due of ['2026-09-30', '2026-10-31', '2026-11-30']) {
    const inv = await sale(fyo, 'Khách Bảy', addDaysTo(due, -30), due, 1 * M);
    await receive(fyo, 'Khách Bảy', addDaysTo(due, 7), [[inv, 1 * M]]);
  }
  n3.B7 = await sale(fyo, 'Khách Bảy', '2026-12-13', '2027-01-12', 1 * M);
  // A till sale is never a subject (7.8).
  await customer(fyo, 'Khách Lẻ');
  try {
    n3.POS1 = await sale(fyo, 'Khách Lẻ', '2026-11-01', '2026-11-01', 2 * M, {
      isPOS: true,
    });
    await receive(fyo, 'Khách Lẻ', '2026-11-20', [[n3.POS1, 2 * M]]);
    const open = await sale(
      fyo,
      'Khách Lẻ',
      '2026-11-02',
      '2026-11-02',
      1 * M,
      {
        isPOS: true,
      }
    );
    n3.POS2 = open;
  } catch (e) {
    n3.POS1 = `refused: ${(e as Error).message}`;
  }
  // Verifier v41 S3: a payment and a settling journal entry, posted and
  // then cancelled: their events are gone and the invoices open again.
  await customer(fyo, 'Khách Hủy');
  n3.X1 = await sale(fyo, 'Khách Hủy', '2026-11-01', '2026-11-30', 20 * M);
  const xPay = await receive(fyo, 'Khách Hủy', '2026-12-05', [[n3.X1, 20 * M]]);
  await ((await fyo.doc.getDoc('Payment', xPay)) as Any).cancel();
  n3.X2 = await sale(fyo, 'Khách Hủy', '2026-11-01', '2026-11-30', 9 * M);
  const xEntry = await je(fyo, '2026-12-06', [
    { account: cash, debit: fyo.pesa(9 * M) },
    {
      account: a131,
      party: 'Khách Hủy',
      credit: fyo.pesa(9 * M),
      referenceType: 'SalesInvoice',
      referenceName: n3.X2,
    },
  ]);
  await ((await fyo.doc.getDoc('JournalEntry', xEntry)) as Any).cancel();
  // A draft journal entry line naming an overdue invoice.
  await customer(fyo, 'Khách Nháp Bút Toán');
  n3.Y1 = await sale(
    fyo,
    'Khách Nháp Bút Toán',
    '2026-11-01',
    '2026-12-01',
    3 * M
  );
  n3.Y1entry = await je(
    fyo,
    '2027-01-08',
    [
      { account: cash, debit: fyo.pesa(3 * M) },
      {
        account: a131,
        party: 'Khách Nháp Bút Toán',
        credit: fyo.pesa(3 * M),
        referenceType: 'SalesInvoice',
        referenceName: n3.Y1,
      },
    ],
    { post: false }
  );
  // No due date (7.7): due on its date.
  await customer(fyo, 'Khách Không Hạn');
  n3.Z1 = await sale(fyo, 'Khách Không Hạn', '2026-12-20', null, 4 * M);
  // Credit on account exactly equal to an overdue invoice.
  await receive(fyo, 'Khách Đủ', '2026-11-20', [], { amount: 20 * M });
  n3.E1 = await sale(fyo, 'Khách Đủ', '2026-11-01', '2026-12-01', 20 * M);
  t.pass('posted');
});

test('check 7: a payment with a write-off, split over two invoices', async (t) => {
  const out = await behaviour(three, { party: 'Khách Xóa' });
  t.deepEqual(
    (out.events as Any[]).map((e) => [e.invoice, e.amount, e.weight]),
    [
      [n3.F1, '60000000.00', '54000000.00'],
      [n3.F2, '40000000.00', '36000000.00'],
    ],
    'weights 60 × 90 ÷ 100 = 54m and 40 × 90 ÷ 100 = 36m'
  );
  const all = await behaviour(three, { party: 'Khách Xóa Hết' });
  t.deepEqual(
    [
      all.events.map((e: Any) => [e.weight, e.noCash]),
      byParty(all, 'Khách Xóa Hết').n,
      byParty(all, 'Khách Xóa Hết').paidLateDays,
    ],
    [[['0.00', 'WRITTEN_OFF']], 0, null],
    'a payment wholly written off: weight 0, nothing in n, no PL'
  );
});

test('check 8: journal entries count only up to the cash they move', async (t) => {
  const g = await behaviour(three, { party: 'Khách Ứng' });
  const gc = byParty(g, 'Khách Ứng');
  t.deepEqual(
    [gc.settledWithoutCash, gc.n, g.events.map((e: Any) => e.noCash)],
    [{ invoices: 1, amount: '50000000.00' }, 0, ['NO_CASH_MOVED']],
    '(a) an allocation of an advance: settled without cash, 1 invoice / 50m, G1 not in n'
  );
  const h = await behaviour(three, { party: 'Khách Nợ Xấu' });
  const hc = byParty(h, 'Khách Nợ Xấu');
  t.deepEqual(
    [h.events.map((e: Any) => [e.amount, e.weight]), hc.n],
    [[['40000000.00', '30000000.00']], 1],
    '(b) H1: L 40m, C 30m: weight 30m'
  );
  t.deepEqual(
    hc.settledWithoutCash,
    { invoices: 0, amount: '10000000.00' },
    '(b) the 10m remainder is settled without cash, H1 not counted there'
  );
});

test('check 8: a Pay payment naming a sales invoice is no event', async (t) => {
  const stored = async () =>
    (
      (await three.db.getAllRaw('Payment', {
        fields: ['paymentType'],
        filters: { name: n3.T1pay },
      })) as Any[]
    )[0]?.paymentType;
  t.equal(
    await stored(),
    'Receive',
    'the core files a payment naming a sales invoice as Receive, whatever it was given'
  );
  // So a Pay one can only come from outside (an import, an older book):
  // written so here, the reader leaves it out.
  await three.db.update('Payment', { name: n3.T1pay, paymentType: 'Pay' });
  t.equal(await stored(), 'Pay', 'stored as Pay');
  const out = await behaviour(three, { party: 'Khách Trả Nhầm' });
  t.deepEqual(
    [
      out.events.map((e: Any) => [e.weight, e.noCash]),
      byParty(out, 'Khách Trả Nhầm').n,
    ],
    [[['0.00', 'WRONG_PAYMENT_TYPE']], 0],
    'weight 0, not in n'
  );
});

test('check 9: a foreign invoice settled by journal entry', async (t) => {
  const out = await behaviour(three, { party: 'Khách USD' });
  t.deepEqual(
    (out.events as Any[]).map((e) => [
      e.invoice,
      e.document,
      e.days,
      e.amount,
      e.weight,
    ]),
    [[n3.U1, n3.U1entry, 20, '254000000.00', '254000000.00']],
    'C ≥ L: weight 254,000,000, d 20'
  );
});

test('check 10: the apart lists', async (t) => {
  const out = await chase(three, { limit: 20 });
  const rec = out.apart.beingRecorded;
  t.deepEqual(
    (rec.items as Any[])
      .filter((i) => [n3.P1, n3.Q1].includes(i.invoice))
      .map((i) => [i.invoice, i.by.map((b: Any) => b.schemaName)]),
    [
      [n3.Q1, ['SalesInvoice']],
      [n3.P1, ['Payment']],
    ],
    'a draft credit note and a draft payment: payment being recorded (in chase order)'
  );
  const credit = out.apart.useCreditFirst;
  t.deepEqual(
    (credit.items as Any[])
      .filter((i) => i.party === 'Khách Có Dư')
      .map((i) => [i.invoice, i.creditUsed]),
    [[n3.R1, '70000000.00']],
    '100m on account: R1 (70m, first in chase order) is set apart'
  );
  const r2 = (out.list as Any[]).find((i) => i.invoice === n3.R2);
  t.deepEqual(
    [r2?.creditLeft, r2?.outstanding],
    ['30000000.00', '60000000.00'],
    'R2 (60m) stays, with the 30m credit left noted'
  );
  const k = (name: string) =>
    (out.list as Any[]).find((i) => i.invoice === name);
  t.deepEqual(
    [
      (credit.items as Any[])
        .filter((i) => i.party === 'Khách Dư Một Lần')
        .map((i) => [i.invoice, i.creditUsed]),
      [k(n3.CR1)?.creditLeft, k(n3.CR3)?.creditLeft, !!k(n3.CR3)],
    ],
    [[[n3.CR2, '60000000.00']], ['40000000.00', undefined, true]],
    'M3: 100m against 150m, 60m and 120m: 60m apart; the 150m (first partly covered) notes the 40m left, never 100m; the 120m stays with no note'
  );
  const ex = (credit.items as Any[]).filter(
    (i) => i.party === 'Khách Dư Vừa Hết'
  );
  t.deepEqual(
    [
      ex.map((i) => [i.invoice, i.creditUsed]),
      k(n3.EX1)?.outstanding,
      k(n3.EX1) && 'creditLeft' in k(n3.EX1),
    ],
    [
      [
        [n3.EX2, '60000000.00'],
        [n3.EX3, '40000000.00'],
      ],
      '150000000.00',
      false,
    ],
    'M3, credit used up exactly (100m against 150m, 60m, 40m): 60m and 40m apart, and the 150m carries no note, not even 0.00 (verifier v42 S4)'
  );
  const all = await chase(three, { limit: 20, horizonDays: 90 });
  const custs = (await behaviour(three)).customers as Any[];
  const units = (x: string) => BigInt(x.replace('.', ''));
  let pinned = 0;
  for (const c of custs) {
    const notes = (all.list as Any[]).filter(
      (i) => i.party === c.party && i.creditLeft !== undefined
    );
    if (!notes.length) continue;
    pinned++;
    const apart = (all.apart.useCreditFirst.items as Any[])
      .filter((i) => i.party === c.party)
      .reduce((a, i) => a + units(i.creditUsed), 0n);
    t.deepEqual(
      [notes.length, apart + units(notes[0].creditLeft)],
      [1, units(c.creditOnAccount)],
      `M3 invariant, ${c.party}: one note, and set apart + the note = the credit`
    );
  }
  t.deepEqual(
    [pinned, all.more],
    [2, 0],
    'the invariant pinned on both customers with a note, over the whole list'
  );
  const v1 = (out.list as Any[]).find((i) => i.invoice === n3.V1);
  const usd = byParty(await behaviour(three), 'Khách USD Dư');
  t.equal(
    usd.creditOnAccount,
    '5000000.00',
    'its customer holds 5m on account, more than the invoice (2.56m)'
  );
  t.deepEqual(
    [v1?.foreign, v1?.outstanding, v1?.creditLeft],
    [{ currency: 'USD', amount: '100.00' }, '2560000.00', undefined],
    'a foreign invoice of a customer with credit (5m on account) stays chaseable, its USD amount with it (book value after the year-end revaluation at 25,600)'
  );
  t.notOk(
    (out.list as Any[]).some((i) => [n3.P1, n3.Q1, n3.R1].includes(i.invoice)),
    'none of those set apart is in the list'
  );
  t.deepEqual(
    [credit.count, credit.total, rec.count],
    [5, '250000000.00', 3],
    'each apart list has its count and total'
  );
});

test('a revaluation is never an event; a payment before its invoice is dated on the invoice', async (t) => {
  const v = await behaviour(three, { party: 'Khách USD Dư' });
  t.deepEqual(
    [v.events, byParty(v, 'Khách USD Dư').n],
    [[], 0],
    "V1's revaluation (dated 12-31, naming it) is no event"
  );
  if (n3.K1paid !== 'yes') {
    t.pass(
      `the core refuses a payment dated before its invoice (${n3.K1paid})`
    );
    return;
  }
  const k = await behaviour(three, { party: 'Khách Trả Trước' });
  t.deepEqual(
    (k.events as Any[]).map((e) => [e.date, e.days]),
    [['2026-12-10', -10]],
    'paid 12-01 for an invoice of 12-10 due 12-20: the event is on 12-10, 10 days early'
  );
});

test('verifier v41 S3: a cancelled payment or journal entry leaves no event', async (t) => {
  const out = await behaviour(three, { party: 'Khách Hủy' });
  const c = byParty(out, 'Khách Hủy');
  t.deepEqual(
    [out.events, c.n],
    [[], 0],
    'the cancelled payment and the cancelled journal entry: no events, n 0'
  );
  t.deepEqual(
    (c.open.invoices as Any[]).map((i) => [i.invoice, i.outstanding]),
    [
      [n3.X1, '20000000.00'],
      [n3.X2, '9000000.00'],
    ],
    'both invoices are open again in full'
  );
});

test('verifier v41 S3: a draft journal entry line sets its invoice apart', async (t) => {
  const out = await chase(three, { limit: 20 });
  const y1 = (out.apart.beingRecorded.items as Any[]).find(
    (i) => i.invoice === n3.Y1
  );
  t.deepEqual(
    y1?.by,
    [{ schemaName: 'JournalEntry', name: n3.Y1entry }],
    'payment being recorded, by the draft journal entry'
  );
  t.notOk(
    (out.list as Any[]).some((i) => i.invoice === n3.Y1),
    'and not in the list'
  );
});

test('7.7: an invoice with no due date is due on its date, counted and flagged (verifier v41 S4-1)', async (t) => {
  const out = await behaviour(three, { party: 'Khách Không Hạn' });
  const c = byParty(out, 'Khách Không Hạn');
  t.deepEqual(
    [c.noDueDate, c.open.invoices[0].dueDate, c.open.invoices[0].noDueDate],
    [1, '2026-12-20', true],
    'noDueDate 1 on the customer; the item is due on its date and flagged'
  );
  const other = byParty(await behaviour(three), 'Khách Xóa');
  t.deepEqual(
    [other.noDueDate, (other.open.invoices as Any[]).length],
    [0, 0],
    'a customer whose invoices all have due dates: 0'
  );
  const a = byParty(await behaviour(one, { party: 'Khách A' }), 'Khách A');
  t.ok(
    (a.open.invoices as Any[]).every((i) => !('noDueDate' in i)),
    'an item with a due date carries no flag'
  );
});

test('7.8: a till sale is neither evidence nor chased', async (t) => {
  if (n3.POS1.startsWith('refused:')) {
    t.fail(`a till sale could not be made here: ${n3.POS1}`);
    return;
  }
  const out = await behaviour(three, { party: 'Khách Lẻ' });
  const c = byParty(out, 'Khách Lẻ');
  t.deepEqual(
    [out.events, c.n, c.open.invoices],
    [[], 0, []],
    'its payment is no event, and its open till sale is not listed'
  );
  const list = await chase(three, { limit: 20 });
  t.notOk(
    (list.list as Any[]).some((i) => i.invoice === n3.POS2),
    'nor chased'
  );
});

test('an early payer, and group C at a delay of exactly 7', async (t) => {
  const out = await behaviour(three, { party: 'Khách Sớm' });
  const c = byParty(out, 'Khách Sớm');
  const s1 = (c.open.invoices as Any[]).find((i) => i.invoice === n3.S1);
  const s2 = (c.open.invoices as Any[]).find((i) => i.invoice === n3.S2);
  t.deepEqual(
    [c.paidLateDays, c.delayUsed.days, s1.expected, s1.laterThanUsual],
    ['-10.0', -10, AS_OF, false],
    'D −10: due 2027-01-15 − 10 is before asOf, so expected on asOf'
  );
  t.deepEqual(
    [s2.daysOverdue, s2.expected, s2.laterThanUsual],
    [0, AS_OF, false],
    'due on asOf: not overdue, not later than usual (max(D, 0) is 0)'
  );
  const list = await chase(three, { limit: 20 });
  const b7 = (list.list as Any[]).find((i) => i.invoice === n3.B7);
  t.deepEqual(
    [b7?.group, b7?.delay.days],
    ['C', 7],
    'a customer whose delay used is exactly 7: due soon is group C'
  );
  const e1 = (list.apart.useCreditFirst.items as Any[]).find(
    (i) => i.invoice === n3.E1
  );
  t.equal(
    e1?.creditUsed,
    '20000000.00',
    'credit exactly equal to the invoice: set apart'
  );
});

test('7.11: events after asOf are left out; the figures replay at an earlier date', async (t) => {
  const out = await behaviour(one, { asOf: '2026-12-20', party: 'Khách A' });
  t.deepEqual(
    (out.events as Any[]).map((e) => e.date),
    ['2026-10-20', '2026-11-10', '2026-12-15'],
    "as at 12-20, A3's 12-30 payment is not yet an event"
  );
  t.deepEqual(
    [byParty(out, 'Khách A').paidLateDays, byParty(out, 'Khách A').n],
    ['15.7', 3],
    'A as at 12-20: (120 × 20 + 80 × 10 + 100 × 15) ÷ 300 = 15.67, shown 15.7'
  );
});

/* ------------------------------------------------------------------ */
/* Check 17: the batched reader agrees with invoiceSettlements         */
/* ------------------------------------------------------------------ */

test("check 17: the reader's rows are invoiceSettlements' rows", async (t) => {
  let compared = 0;
  for (const fyo of [one, two, three]) {
    const r = await settlementEvents(fyo, {
      side: 'receivable',
      asOf: '2099-12-31',
    });
    for (const name of r.invoices.keys()) {
      const view = await invoiceSettlements(fyo, 'SalesInvoice', name);
      const theirs = view.settlements
        .filter((s) => ['payment', 'journal', 'revaluation'].includes(s.kind))
        .map((s) => [s.kind, s.date, s.schemaName, s.name, s.amount].join(' '))
        .sort();
      const ours = r.rows
        .filter((x) => x.invoice === name)
        .map((x) =>
          [x.kind, x.date, x.schemaName, x.name, formatUnits(x.amount)].join(
            ' '
          )
        )
        .sort();
      if (JSON.stringify(ours) !== JSON.stringify(theirs))
        t.fail(`${name}: ${JSON.stringify(ours)} ≠ ${JSON.stringify(theirs)}`);
      compared++;
    }
  }
  t.ok(compared >= 30, `every live invoice compared (${compared})`);
  const asAt = await settlementEvents(one, {
    side: 'receivable',
    asOf: '2026-12-20',
  });
  t.deepEqual(
    asAt.rows.filter((x) => x.invoice === names.A3).map((x) => x.date),
    ['2026-12-15'],
    "as at 12-20 the reader holds no row dated after it (A3's 12-30 payment)"
  );
});

/* ------------------------------------------------------------------ */
/* Check 14: read-only, by the tools and by HTTP                       */
/* ------------------------------------------------------------------ */

test('check 14: nothing is written by any call above', async (t) => {
  for (const fyo of [one, two, three]) {
    const before = await snapshot(fyo);
    await behaviour(fyo);
    await behaviour(fyo, { lookbackDays: 90 });
    await chase(fyo, { limit: 20, horizonDays: 30 });
    const after = await snapshot(fyo);
    t.deepEqual(after.out, before.out, 'every table: the same rows');
    t.equal(after.parties, before.parties, 'the parties: the same fields');
  }
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-236-'));
const dbPath = path.join(tmp, 'behaviour.books.db');
const TOKEN = 'test-agent-token-236-behaviour-0123';
let server: RunningServer | null = null;
const sha = () =>
  ['', '-wal']
    .map((x) => dbPath + x)
    .filter((f) => fs.existsSync(f))
    .map(
      (f) =>
        `${path.basename(f)}:${createHash('sha256')
          .update(fs.readFileSync(f))
          .digest('hex')}`
    )
    .join(' ');

test('the routes: /finance/payment-behaviour and /finance/chase-list are the tools, and write nothing', async (t) => {
  const made = await companyOne(dbPath);
  await made.fyo.close();
  process.env.PACIOLI_AGENT_TOOL_TOKEN = TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Công ty Thử Thu Hồi',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
    } as Any,
  });
  const live = getFyo();
  const call = async (route: string, body: unknown) => {
    const res = await fetch(`http://127.0.0.1:${server!.port}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Any };
  };
  const before = { rows: (await snapshot(live)).out, files: sha() };
  for (const [tool, alias, input] of [
    ['get_payment_behaviour', 'payment-behaviour', { asOf: AS_OF }],
    [
      'get_payment_behaviour',
      'payment-behaviour',
      { asOf: AS_OF, party: 'Khách A' },
    ],
    ['get_chase_list', 'chase-list', { asOf: AS_OF, limit: 4 }],
  ] as const) {
    const named = await call(`/api/agent-tools/${tool}`, input);
    const via = await call(`/api/agent-tools/finance/${alias}`, input);
    t.deepEqual(
      [named.status, via.status],
      [200, 200],
      `${alias} answers (${JSON.stringify(input)})`
    );
    t.deepEqual(via.body, named.body, `the alias is the same tool`);
  }
  const listed = await call('/api/agent-tools/finance/chase-list', {
    asOf: AS_OF,
  });
  t.deepEqual(
    (listed.body.result?.list ?? []).map((i: Any) => i.invoice),
    [made.n.B4, made.n.D1, made.n.A4],
    'over HTTP: the same list'
  );
  const bad = await call('/api/agent-tools/finance/chase-list', {
    asOf: AS_OF,
    limit: 21,
  });
  t.deepEqual(
    [bad.status, bad.body.code],
    [400, 'VALIDATION_ERROR'],
    'a refusal comes through as HTTP 400'
  );
  const nobody = await call('/api/agent-tools/finance/payment-behaviour', {
    asOf: AS_OF,
    party: 'Không Có',
  });
  t.deepEqual(
    [nobody.status, nobody.body.code],
    [404, 'NOT_FOUND'],
    'an unknown party: 404'
  );
  t.deepEqual(
    (await snapshot(live)).out,
    before.rows,
    'no rows added by any call'
  );
  t.equal(
    sha(),
    before.files,
    'the database and its WAL are byte for byte the same'
  );
});

test('round 3 (REVISE v46 S2-1): a real viewer sign-in reads Collections without phone or email; a named approver reads them', async (t) => {
  const KEY = 'approver-key-236-viewer-0123456789abcdef';
  const saved = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  const http = async (
    method: string,
    route: string,
    token: string,
    body?: unknown
  ) => {
    const res = await fetch(`http://127.0.0.1:${server!.port}${route}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as Any };
  };
  try {
    const live = getFyo();
    const a = await live.doc.getDoc('Party', 'Khách A');
    await a.setAndSync({
      phone: '0903 111 222',
      email: 'ketoan@khach-a.example',
    });
    const make = async (kind: string, fullName: string) => {
      const r = await http('POST', '/api/approvals/credentials', KEY, {
        approverId: 'Chủ Doanh Nghiệp',
        approverKind: 'human',
        reason: 'issue 236 round 3 viewer test',
        kind,
        fullName,
      });
      t.equal(r.status, 201, `${kind} made`);
      return r.body.token as string;
    };
    const viewer = await make('viewer', 'Thành Viên Ban');
    const approver = await make('approver', 'Kế Toán Trưởng');
    const contact = { phone: '0903 111 222', email: 'ketoan@khach-a.example' };
    const listQ = `/api/view/collections?asOf=${AS_OF}`;
    const partyQ = `/api/view/collections-party?asOf=${AS_OF}&party=${encodeURIComponent(
      'Khách A'
    )}`;
    const seen: unknown[] = [];
    for (const [who, token] of [
      ['owner', KEY],
      ['approver', approver],
      ['viewer', viewer],
    ] as const) {
      const list = await http('GET', listQ, token);
      const one = await http('GET', partyQ, token);
      seen.push([
        who,
        list.status,
        list.body.contacts?.['Khách A'] ?? null,
        Object.keys(list.body.contacts ?? {}).length > 0,
        one.status,
        one.body.contact,
        one.body.behaviour?.customers?.[0]?.party,
      ]);
    }
    t.deepEqual(
      seen,
      [
        ['owner', 200, contact, true, 200, contact, 'Khách A'],
        ['approver', 200, contact, true, 200, contact, 'Khách A'],
        ['viewer', 200, null, false, 200, null, 'Khách A'],
      ],
      'the owner and a named approver: phone and email; a viewer: the list and the figures, no contact details'
    );
    const statement = await http(
      'GET',
      `/api/view/party-statement?party=${encodeURIComponent(
        'Khách A'
      )}&from=2026-12-01&to=${AS_OF}`,
      viewer
    );
    t.equal(statement.status, 403, 'as a viewer is refused the statement');
    await a.setAndSync({ phone: null, email: null });
  } finally {
    if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = saved;
  }
});

test('round 3: the Collections views are the tools, with each customer’s phone and email', async (t) => {
  const APPROVER = 'approver-token-236-collections-0123456789';
  const saved = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  const view = async (route: string, query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: route as ViewRoute,
        params: {},
        query,
        headers: { authorization: `Bearer ${APPROVER}` },
      },
      { getFyo: () => one }
    )) as { status: number; payload: Any };
  try {
    const a = await one.doc.getDoc('Party', 'Khách A');
    await a.setAndSync({
      phone: '0903 111 222',
      email: 'ketoan@khach-a.example',
    });
    const list = await view('collections', { asOf: AS_OF, horizonDays: '7' });
    t.equal(list.status, 200, 'the list answers');
    t.deepEqual(
      list.payload.collections,
      await read(one, 'get_chase_list', { asOf: AS_OF, horizonDays: 7 }),
      'collections: get_chase_list as it is'
    );
    t.deepEqual(
      [list.payload.contacts['Khách A'], list.payload.contacts['Khách B']],
      [
        { phone: '0903 111 222', email: 'ketoan@khach-a.example' },
        { phone: null, email: null },
      ],
      'how to reach each customer on the list, or null'
    );
    const party = await view('collections-party', {
      asOf: AS_OF,
      party: 'Khách A',
    });
    t.deepEqual(
      [party.status, party.payload.behaviour, party.payload.contact],
      [
        200,
        await read(one, 'get_payment_behaviour', {
          asOf: AS_OF,
          party: 'Khách A',
        }),
        { phone: '0903 111 222', email: 'ketoan@khach-a.example' },
      ],
      'collections-party: get_payment_behaviour with party, and the contact'
    );
    const refused = await view('collections', {
      asOf: AS_OF,
      horizonDays: '91',
    });
    t.deepEqual(
      [refused.status, refused.payload.code],
      [400, 'VALIDATION_ERROR'],
      'Due within past 90: refused by the view'
    );
    t.deepEqual(
      [VIEWER_VIEWS.has('collections'), VIEWER_VIEWS.has('collections-party')],
      [true, true],
      'a viewer reads them, as Overdue (Product/UX S4)'
    );
    await a.setAndSync({ phone: null, email: null });
  } finally {
    if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = saved;
  }
});

/* ------------------------------------------------------------------ */
/* Check 4: forecast timing (4.10, round 3)                            */
/* ------------------------------------------------------------------ */

const FORECAST_GOLDEN = path.join(
  __dirname,
  'fixtures',
  'forecast236-golden.json'
);
const forecast = (fyo: Fyo, input: Record<string, unknown> = {}) =>
  read(fyo, 'get_cash_forecast', {
    asOf: AS_OF,
    horizon: '13weeks',
    ...input,
  });
const U = (x: string) => parseUnits(x) ?? 0n;

/** 4.10's invariant: rows' openItems + overdue receipts + beyond's. */
function invariant(out: Any) {
  const rows = (out.rows as Any[]).reduce(
    (a, r) => a + U(r.receipts.bySource.openItems),
    0n
  );
  const beyond = (out.beyondHorizon.items as Any[])
    .filter(
      (i) => i.source === 'openItems' && i.referenceType === 'SalesInvoice'
    )
    .reduce((a, i) => a + U(i.amount), 0n);
  const tie = (out.ties as Any[]).find((x) => x.side === 'receivable');
  return {
    sum: formatUnits(rows + U(out.overdue.receipts) + beyond, 2),
    ties: tie.openItems,
  };
}

test('check 4: due-date timing is byte for byte as on the merge base', async (t) => {
  const calls: [string, Fyo, Record<string, unknown>][] = [
    ['1 weeks separate', one, {}],
    ['1 weeks firstPeriod', one, { overdue: 'firstPeriod' }],
    ['1 months separate', one, { horizon: '12months' }],
    ['3 weeks separate', three, {}],
  ];
  const now: Record<string, string> = {};
  for (const [key, fyo, input] of calls)
    now[key] = JSON.stringify(await forecast(fyo, input));
  if (process.env.FORECAST236_GOLDEN === 'write') {
    fs.writeFileSync(FORECAST_GOLDEN, `${JSON.stringify(now, null, 2)}\n`);
    t.pass(`golden written: ${FORECAST_GOLDEN}`);
    return;
  }
  if (!fs.existsSync(FORECAST_GOLDEN)) {
    t.fail(`no golden at ${FORECAST_GOLDEN}: make it on the merge base`);
    return;
  }
  const golden = JSON.parse(fs.readFileSync(FORECAST_GOLDEN, 'utf8'));
  for (const [key, fyo, input] of calls) {
    t.equal(now[key], golden[key], `${key}: the same bytes as the merge base`);
    t.equal(
      JSON.stringify(await forecast(fyo, { ...input, timing: 'dueDate' })),
      golden[key],
      `${key}, timing "dueDate" given: the same bytes`
    );
  }
});

test('check 4: behaviour timing places receipts on the expected dates (6.3)', async (t) => {
  const out = await forecast(one, { timing: 'behaviour' });
  t.equal(out.timing, 'behaviour', 'the answer says its timing');
  const week = (k: number) =>
    (out.rows[k - 1].receipts.items as Any[])
      .filter((i) => i.source === 'openItems')
      .map((i) => [i.referenceName, i.expected, i.amount]);
  t.deepEqual(
    [week(1), week(2), week(3), week(6)],
    [
      [],
      [[names.A4, '2027-01-19', '150000000.00']],
      [[names.C2, '2027-01-30', '45000000.00']],
      [[names.A5, '2027-02-19', '90000000.00']],
    ],
    'week 1 none; week 2 A4 150m; week 3 C2 45m; week 6 A5 90m'
  );
  t.deepEqual(
    [
      out.overdue.receipts,
      (out.overdue.items as Any[])
        .filter((i) => i.referenceType === 'SalesInvoice')
        .map((i) => i.referenceName)
        .sort(),
    ],
    ['95000000.00', [names.B4, names.D1].sort()],
    'overdue: B4 + D1 = 95m (later than usual)'
  );
  const a4 = (out.rows[1].receipts.items as Any[])[0];
  t.deepEqual(
    [a4.dueDate, a4.delay],
    ['2026-12-31', { days: 19, basis: 'customer', n: 3 }],
    'each item carries its due date and the delay used (D, basis, n)'
  );
  const c2 = (out.rows[2].receipts.items as Any[])[0];
  t.deepEqual(c2.delay.basis, 'company', "C2 on the company's delay");
  t.ok(
    (out.assumptions as string[]).some((a) =>
      a.startsWith('an open sales invoice is received on its expected date')
    ) &&
      !(out.assumptions as string[]).some((a) =>
        a.startsWith('an open invoice is paid on its due date')
      ),
    'the due-date assumption is replaced by the behaviour rule'
  );
  const due = await forecast(one);
  t.deepEqual(
    [due.overdue.receipts, 'timing' in due],
    ['245000000.00', false],
    'due-date timing: overdue A4 + B4 + D1 = 245m, and no timing key'
  );
});

test('check 4: the invariant holds in both timings and both overdue modes', async (t) => {
  for (const timing of ['dueDate', 'behaviour'])
    for (const overdue of ['separate', 'firstPeriod']) {
      const out = await forecast(one, { timing, overdue });
      t.deepEqual(
        invariant(out),
        { sum: '380000000.00', ties: '380000000.00' },
        `${timing}, ${overdue}: 380m = the receivable ties' openItems`
      );
    }
  for (const timing of ['dueDate', 'behaviour']) {
    const out = await forecast(three, { timing });
    const inv = invariant(out);
    t.equal(inv.sum, inv.ties, `company 3, ${timing}: ${inv.sum}`);
  }
});

test('check 4: payables, credit notes and till sales keep their due dates', async (t) => {
  const due = await forecast(three);
  const beh = await forecast(three, { timing: 'behaviour' });
  const placed = (out: Any, pred: (i: Any) => boolean) =>
    [
      ...(out.rows as Any[]).flatMap((r, k) =>
        [...r.receipts.items, ...r.payments.items].map((i: Any) => ({
          ...i,
          k,
        }))
      ),
      ...(out.overdue.items as Any[]).map((i) => ({ ...i, k: 'overdue' })),
      ...(out.beyondHorizon.items as Any[]).map((i) => ({ ...i, k: 'beyond' })),
    ]
      .filter(pred)
      .map((i) => [i.referenceName, i.k, i.expected, i.amount])
      .sort();
  const kept = (i: Any) =>
    i.referenceType !== 'SalesInvoice' ||
    i.referenceName === n3.POS2 ||
    U(i.amount) < 0n;
  const keptDue = placed(due, kept);
  t.ok(keptDue.length > 0, `${keptDue.length} such items`);
  t.deepEqual(
    placed(beh, kept),
    keptDue,
    'every payable, credit note and till sale is where due-date timing puts it'
  );
});

test('teardown', async (t) => {
  if (server) await server.close();
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const fyo of opened) await fyo.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  t.pass('closed');
});
