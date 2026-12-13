/**
 * #120, InvoiceNow slice 4 steps 4a and 4b: the classifier
 * (agent-tools/sgInvoiceNow/route.ts), the daily aggregator (aggregate.ts)
 * and their loader (aggregateData.ts).
 *
 * - 4a, one test per rule and reason: the default customer paid in full;
 *   a named customer; a foreign currency; an SRCA-S line; an amount
 *   outstanding; uncoded; out of scope; both choices off; POS only; STI
 *   only; a sale made outside the till at S$500; the S$1,000 limit itself;
 *   credit notes following their originals.
 * - 4b: two tills on one date; a session across midnight; a return of an
 *   earlier day's sale; a day whose returns exceed its sales; waiting and
 *   blocked; numbers and UUIDs; lines per code and rate; the tie-out; the
 *   session cross-check.
 * - One integration test: a Singapore company with two tills, sales made
 *   through the till's own write path (recordSale, recordReturn), one sale
 *   made outside the till, a session left open; the aggregates, their
 *   statuses and the tie-out against the F5's own byCode.
 *
 * All names, numbers and figures are made up.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { companyToday } from 'models/companyTimeZone';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { invokeAgentTool } from '../invoke';
import {
  invoiceNowAggregate,
  InvoiceNowAggregateDocument,
  InvoiceNowAggregateSession,
  InvoiceNowAggregation,
  invoiceNowAggregateNumber,
  invoiceNowAggregateUuid,
  InvoiceNowPart,
  uuidV5,
} from '../sgInvoiceNow/aggregate';
import {
  aggregateInputs,
  aggregatePeriod,
} from '../sgInvoiceNow/aggregateData';
import {
  INVOICENOW_ROUTE_REASONS,
  invoiceNowRoute,
  invoiceNowRouteIfCoded,
  InvoiceNowRouteInput,
  InvoiceNowRouteOptions,
} from '../sgInvoiceNow/route';
import { recordReturn, recordSale } from '../till/tillWrites';
import {
  decideBatch,
  getBatch,
  requestTillSessionBatch,
  tillSectionOfBatch,
} from '../batches';
import { postUiBatch } from '../approverPost';
import { approvalsPostingGate } from '../postingGate';
import { recordClosingCount } from 'models/inventory/Point of Sale/tillSessionCore';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const U = (s: string): Units => parseUnits(s) as Units;
const m = (u: Units) => formatUnits(u, 2);

const WALK_IN = 'Sample Walk-in (synthetic)';
const NAMED = 'Sample Named Buyer (synthetic)';
const D1 = '2027-04-01';
const D2 = '2027-04-02';

const ALL: InvoiceNowRouteOptions = { pos: true, sti: true };
const POS: InvoiceNowRouteOptions = { pos: true, sti: false };
const STI: InvoiceNowRouteOptions = { pos: false, sti: true };
const NONE: InvoiceNowRouteOptions = { pos: false, sti: false };

let seq = 0;
/** A till sale to the default customer, S$109.00, paid, SR. */
function doc(over: Partial<InvoiceNowRouteInput> = {}): InvoiceNowRouteInput {
  return {
    name: `SINV-${++seq}`,
    schemaName: 'SalesInvoice',
    date: D1,
    isReturn: false,
    returnAgainst: null,
    tillSession: 'TS-1',
    till: 'Front Till',
    tillCustomer: WALK_IN,
    party: WALK_IN,
    currency: 'SGD',
    baseGrandTotal: U('109.00'),
    outstandingAmount: ZERO,
    codes: ['SR'],
    original: null,
    ...over,
  };
}
/** Made outside the till. */
const notTill = (over: Partial<InvoiceNowRouteInput> = {}) =>
  doc({ tillSession: null, till: null, tillCustomer: null, ...over });
/** A credit note of `original`, with its own data. */
const note = (
  original: InvoiceNowRouteInput | null,
  over: Partial<InvoiceNowRouteInput> = {}
) =>
  doc({
    isReturn: true,
    returnAgainst: original?.name ?? null,
    original,
    baseGrandTotal: U('-109.00'),
    outstandingAmount: ZERO,
    ...over,
  });

const r = (d: InvoiceNowRouteInput, o: InvoiceNowRouteOptions) => {
  const x = invoiceNowRoute(d, o);
  return `${x.route}/${x.reason}`;
};

/* ------------------------------------------------------------------ */
/* 4a: the classifier                                                  */
/* ------------------------------------------------------------------ */

test('4a: the reasons are a closed list, each in words', (t) => {
  t.deepEqual(Object.keys(INVOICENOW_ROUTE_REASONS).sort(), [
    'FOREIGN_CURRENCY',
    'NAMED_CUSTOMER',
    'NOT_TILL',
    'NO_ORIGINAL',
    'ORIGINAL_PER_DOCUMENT',
    'ORIGINAL_POS',
    'ORIGINAL_STI',
    'OUTSTANDING',
    'OUT_OF_SCOPE',
    'OVER_STI_LIMIT',
    'POS_OFF',
    'POS_TOTAL',
    'SRCA_S',
    'STI_OFF',
    'STI_TOTAL',
    'UNCODED',
  ]);
  t.end();
});

test('4a: the default customer, paid in full, in SGD: pos (any amount), kind sales', (t) => {
  const x = invoiceNowRoute(doc(), ALL);
  t.deepEqual([x.route, x.reason, x.kind], ['pos', 'POS_TOTAL', 'sales']);
  t.equal(r(doc(), POS), 'pos/POS_TOTAL', 'POS only');
  t.equal(
    r(doc({ baseGrandTotal: U('25000.00') }), ALL),
    'pos/POS_TOTAL',
    'POS has no amount limit'
  );
  t.equal(
    r(doc({ codes: ['SR', 'ZR', 'ES33'] }), POS),
    'pos/POS_TOTAL',
    'mixed codes'
  );
  t.end();
});

test('4a: a named customer: sti at S$1,000 or less with sti on; else document', (t) => {
  const named = (total: string) =>
    doc({ party: NAMED, baseGrandTotal: U(total) });
  t.equal(r(named('500.00'), ALL), 'sti/STI_TOTAL', 'S$500, both on: sti');
  t.equal(
    r(named('1000.00'), ALL),
    'sti/STI_TOTAL',
    'exactly S$1,000.00: sti (the limit is inclusive)'
  );
  t.equal(
    r(named('1000.01'), ALL),
    'document/OVER_STI_LIMIT',
    'S$1,000.01: over the limit'
  );
  t.equal(r(named('1500.00'), ALL), 'document/OVER_STI_LIMIT', 'S$1,500');
  t.equal(
    r(named('500.00'), POS),
    'document/NAMED_CUSTOMER',
    'POS only: never in the POS total'
  );
  t.equal(
    r(doc({ tillCustomer: null }), POS),
    'document/NAMED_CUSTOMER',
    'a till with no default customer: every sale names one'
  );
  t.end();
});

test('4a: a foreign currency, an SRCA-S line, an amount outstanding: document, whatever is chosen', (t) => {
  for (const o of [ALL, POS, STI]) {
    t.equal(
      r(doc({ currency: 'USD' }), o),
      'document/FOREIGN_CURRENCY',
      `USD (${JSON.stringify(o)})`
    );
    t.equal(
      r(doc({ codes: ['SR', 'SRCA-S'] }), o),
      'document/SRCA_S',
      `SRCA-S (${JSON.stringify(o)})`
    );
    t.equal(
      r(doc({ outstandingAmount: U('10.00') }), o),
      'document/OUTSTANDING',
      `outstanding (${JSON.stringify(o)})`
    );
  }
  t.equal(
    r(doc({ party: NAMED, currency: 'USD' }), POS),
    'document/FOREIGN_CURRENCY',
    'the shared conditions come before NAMED_CUSTOMER'
  );
  t.equal(
    r(notTill({ currency: 'USD', baseGrandTotal: U('5000') }), STI),
    'document/FOREIGN_CURRENCY',
    'and before OVER_STI_LIMIT'
  );
  t.end();
});

test('4a: uncoded: document/UNCODED; out of scope by its codes: out', (t) => {
  t.equal(r(doc({ codes: ['SR', null] }), ALL), 'document/UNCODED');
  t.equal(r(doc({ codes: [null] }), ALL), 'document/UNCODED', 'no code');
  t.equal(r(doc({ codes: [] }), ALL), 'document/UNCODED', 'no line');
  t.equal(
    r(doc({ codes: ['TX'] }), ALL),
    'document/UNCODED',
    'a purchase code on a sale'
  );
  const os = invoiceNowRoute(doc({ codes: ['OS'] }), ALL);
  t.deepEqual(
    [os.route, os.reason, os.outReasons],
    ['out', 'OUT_OF_SCOPE', ['OUT_OF_SCOPE_SUPPLY']],
    'OS only: out, with slice 1’s reason'
  );
  t.deepEqual(
    invoiceNowRoute(doc({ codes: ['OS', 'SRRC'] }), NONE).outReasons,
    ['OUT_OF_SCOPE_SUPPLY', 'REVERSE_CHARGE'],
    'both reasons, in slice 1’s order; out whatever is chosen'
  );
  t.equal(
    r(doc({ codes: ['SR', 'OS'] }), ALL),
    'pos/POS_TOTAL',
    'one in-scope line: in scope whole [7.4]'
  );
  t.equal(
    r(doc({ codes: ['OS', null] }), ALL),
    'document/UNCODED',
    'out and uncoded: scope unknown'
  );
  t.end();
});

test('4a: both off: every in-scope document is document; POS only; STI only', (t) => {
  t.equal(r(doc(), NONE), 'document/POS_OFF', 'both off: a till sale');
  t.equal(r(notTill(), NONE), 'document/STI_OFF', 'both off: outside the till');
  t.equal(
    r(note(doc()), NONE),
    'document/ORIGINAL_PER_DOCUMENT',
    'both off: a credit note'
  );
  t.equal(r(doc(), POS), 'pos/POS_TOTAL', 'POS only: the default customer');
  t.equal(r(notTill(), POS), 'document/NOT_TILL', 'POS only: outside the till');
  t.equal(r(doc(), STI), 'sti/STI_TOTAL', 'STI only: a till sale of S$109');
  t.equal(
    r(doc({ baseGrandTotal: U('1090.00') }), STI),
    'document/OVER_STI_LIMIT',
    'STI only: a till sale over S$1,000'
  );
  t.equal(
    r(doc({ baseGrandTotal: U('1090.00') }), ALL),
    'pos/POS_TOTAL',
    'both: the same sale is POS'
  );
  t.end();
});

test('4a: a sale outside the till of S$500: sti with sti on, document with it off', (t) => {
  const s500 = notTill({ party: NAMED, baseGrandTotal: U('500.00') });
  t.equal(r(s500, STI), 'sti/STI_TOTAL', 'sti on');
  t.equal(r(s500, ALL), 'sti/STI_TOTAL', 'both on');
  t.equal(r(s500, NONE), 'document/STI_OFF', 'sti off');
  t.equal(
    r(notTill({ codes: ['ZR'], baseGrandTotal: U('300') }), STI),
    'sti/STI_TOTAL',
    'no code test: a ZR sale of S$300'
  );
  t.end();
});

test('4a: credit notes follow their originals', (t) => {
  const pos = doc();
  const x = invoiceNowRoute(note(pos), ALL);
  t.deepEqual(
    [x.route, x.reason, x.kind, x.original],
    ['pos', 'ORIGINAL_POS', 'returns', { route: 'pos', reason: 'POS_TOTAL' }],
    'of a POS sale: POS returns'
  );
  const sti = doc({ party: NAMED, baseGrandTotal: U('327.00') });
  t.equal(r(note(sti), ALL), 'sti/ORIGINAL_STI', 'of an STI sale');
  t.equal(
    r(note(sti), POS),
    'document/ORIGINAL_PER_DOCUMENT',
    'the same original with POS only: per document'
  );
  const big = doc({ party: NAMED, baseGrandTotal: U('2180.00') });
  const y = invoiceNowRoute(note(big), ALL);
  t.deepEqual(
    [y.route, y.reason, y.original],
    [
      'document',
      'ORIGINAL_PER_DOCUMENT',
      { route: 'document', reason: 'OVER_STI_LIMIT' },
    ],
    'of a sale per document'
  );
  t.equal(
    r(note(pos, { party: NAMED, outstandingAmount: U('-50.00') }), ALL),
    'pos/ORIGINAL_POS',
    'its own party and outstanding don’t count: the original’s do'
  );
  t.equal(
    r(note(big, { party: WALK_IN, baseGrandTotal: U('-10.90') }), ALL),
    'document/ORIGINAL_PER_DOCUMENT',
    'a small note to the default customer of a large named sale: per document'
  );
  t.equal(
    r(note(null), ALL),
    'document/NO_ORIGINAL',
    'no original (returnAgainst empty)'
  );
  t.equal(
    r(note(pos, { codes: ['SR', null] }), ALL),
    'document/UNCODED',
    'its own uncoded line'
  );
  t.equal(
    r(note(pos, { codes: ['SRCA-S'] }), ALL),
    'document/SRCA_S',
    'its own SRCA-S line'
  );
  t.equal(
    r(note(pos, { codes: ['OS'] }), ALL),
    'out/OUT_OF_SCOPE',
    'its own OS'
  );
  t.equal(
    r(note(doc({ codes: ['SR', null] })), ALL),
    'document/ORIGINAL_PER_DOCUMENT',
    'of an uncoded original'
  );
  t.end();
});

test('4a: where an uncoded document would have gone (invoiceNowRouteIfCoded)', (t) => {
  t.equal(invoiceNowRouteIfCoded(doc({ codes: ['SR', null] }), ALL), 'pos');
  t.equal(
    invoiceNowRouteIfCoded(
      doc({ codes: [null], party: NAMED, baseGrandTotal: U('2000') }),
      ALL
    ),
    'document',
    'a named sale over the limit: per document anyway'
  );
  t.equal(
    invoiceNowRouteIfCoded(note(doc(), { codes: [null] }), ALL),
    'pos',
    'a note of a POS sale'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4b: the aggregator                                                  */
/* ------------------------------------------------------------------ */

const COMPANY = { uen: '202799999Z', name: 'Sample Totals Pte. Ltd.' };
const part = (
  code: string | null,
  base: string,
  gst: string
): InvoiceNowPart => ({
  code,
  base: U(base),
  gst: U(gst),
});
/** SR at 9%: base and GST. */
const sr = (base: string, sign = 1) =>
  part(
    'SR',
    m(U(base) * BigInt(sign)),
    m((U(base) * 9n * BigInt(sign)) / 100n)
  );
const cls = (
  input: InvoiceNowRouteInput,
  parts: InvoiceNowPart[],
  options = ALL
): InvoiceNowAggregateDocument => ({
  input,
  route: invoiceNowRoute(input, options),
  parts,
});
const session = (
  name: string,
  dates: string[],
  status = 'posted',
  totals: InvoiceNowAggregateSession['totals'] = null,
  allDates = dates
): InvoiceNowAggregateSession => ({
  name,
  till: null,
  status,
  dates,
  allDates,
  totals,
});
const agg = (
  documents: InvoiceNowAggregateDocument[],
  sessions: InvoiceNowAggregateSession[] = [],
  options = ALL,
  company = COMPANY
) => invoiceNowAggregate({ company, options, documents, sessions });
/** The aggregates as short strings: number status [docs] lines. */
const brief = (a: InvoiceNowAggregation) =>
  a.aggregates.map(
    (x) =>
      `${x.number} ${x.status} [${x.documents.join(',')}] ${x.lines
        .map((l) => `${l.code}@${l.rate} ${m(l.base)}/${m(l.gst)}`)
        .join('; ')}`
  );

test('4b: two tills on one date: one POS total', (t) => {
  const a = doc({ name: 'A1', tillSession: 'TS-1', till: 'Front Till' });
  const b = doc({ name: 'B1', tillSession: 'TS-2', till: 'Back Till' });
  const out = agg(
    [cls(a, [sr('100.00')]), cls(b, [sr('50.00')])],
    [session('TS-1', [D1]), session('TS-2', [D1])]
  );
  t.deepEqual(brief(out), ['POS-20270401 ready [A1,B1] SR@9 150.00/13.50']);
  t.end();
});

test('4b: a session across midnight: its sales land on two dates', (t) => {
  const a = doc({ name: 'N1', tillSession: 'TS-3', date: D1 });
  const b = doc({ name: 'N2', tillSession: 'TS-3', date: D2 });
  const out = agg(
    [cls(a, [sr('10.00')]), cls(b, [sr('20.00')])],
    [
      session('TS-3', [D1, D2], 'posted', {
        sales: U('32.70'),
        returns: ZERO,
        loyaltyRedeemed: ZERO,
      }),
    ]
  );
  t.deepEqual(brief(out), [
    'POS-20270401 ready [N1] SR@9 10.00/0.90',
    'POS-20270402 ready [N2] SR@9 20.00/1.80',
  ]);
  t.deepEqual(
    out.sessions,
    [{ session: 'TS-3', checked: false, why: 'ACROSS_DATES' }],
    'not cross-checked: its sales fall on two dates'
  );
  t.end();
});

test('4b: a return of an earlier day’s sale goes in its own date’s returns, positive', (t) => {
  const sale = doc({ name: 'S1', date: D1 });
  const ret = note(sale, { name: 'R1', date: D2 });
  const out = agg([cls(sale, [sr('100.00')]), cls(ret, [sr('40.00', -1)])]);
  t.deepEqual(brief(out), [
    'POS-20270401 ready [S1] SR@9 100.00/9.00',
    'POS-R-20270402 ready [R1] SR@9 40.00/3.60',
  ]);
  t.deepEqual(out.aggregates[1]?.key, {
    date: D2,
    route: 'pos',
    kind: 'returns',
  });
  t.end();
});

test('4b: a day whose returns exceed its sales: a non-negative sales total and its returns apart', (t) => {
  const old = doc({ name: 'S0', date: '2027-03-31' });
  const sale = doc({ name: 'S2', date: D2 });
  const ret = note(old, { name: 'R2', date: D2 });
  const out = agg([cls(sale, [sr('50.00')]), cls(ret, [sr('100.00', -1)])]);
  t.deepEqual(brief(out), [
    'POS-20270402 ready [S2] SR@9 50.00/4.50',
    'POS-R-20270402 ready [R2] SR@9 100.00/9.00',
  ]);
  t.deepEqual(out.issues, [], 'no negative line, no tie-out difference');
  t.end();
});

test('4b: waiting (an unposted session) and blocked (an uncoded till sale)', (t) => {
  const a = doc({ name: 'W1', tillSession: 'TS-1' });
  const waiting = agg(
    [cls(a, [sr('10.00')])],
    [session('TS-1', [D1]), session('TS-9', [D1], 'open')]
  );
  t.deepEqual(
    [
      waiting.aggregates[0]?.status,
      waiting.aggregates[0]?.waitingOn,
      waiting.waiting,
    ],
    ['waiting', ['TS-9'], [{ date: D1, sessions: ['TS-9'] }]],
    'TS-9 is open with a sale dated that day: waiting, named'
  );
  const approved = agg(
    [cls(a, [sr('10.00')])],
    [session('TS-9', [D1], 'approved')]
  );
  t.equal(approved.aggregates[0]?.status, 'waiting', 'approved isn’t posted');
  const other = agg([cls(a, [sr('10.00')])], [session('TS-9', [D2], 'open')]);
  t.equal(
    other.aggregates[0]?.status,
    'ready',
    'an open session of another date'
  );

  const uncoded = doc({ name: 'U1', codes: ['SR', null] });
  const blocked = agg([
    cls(a, [sr('10.00')]),
    cls(uncoded, [sr('5.00'), part(null, '2.00', '0.00')]),
  ]);
  t.deepEqual(
    [blocked.aggregates[0]?.status, blocked.aggregates[0]?.blockedBy],
    ['blocked', ['U1']],
    'an uncoded till sale to the default customer blocks its date’s POS total'
  );
  t.deepEqual(
    blocked.perDocument.map((d) => `${d.name} ${d.reason}`),
    ['U1 UNCODED'],
    'and is listed per document'
  );
  const bigNamed = doc({
    name: 'U2',
    codes: [null],
    party: NAMED,
    baseGrandTotal: U('2000.00'),
  });
  t.equal(
    agg([cls(a, [sr('10.00')]), cls(bigNamed, [part(null, '2000.00', '0')])])
      .aggregates[0]?.status,
    'ready',
    'an uncoded sale that would go per document anyway blocks nothing'
  );
  const alone = agg([cls(uncoded, [sr('5.00'), part(null, '2.00', '0.00')])]);
  t.deepEqual(
    brief(alone),
    ['POS-20270401 blocked [] '],
    'a total held back with no other document is still listed'
  );
  const both = agg(
    [cls(a, [sr('10.00')]), cls(uncoded, [sr('5.00'), part(null, '2', '0')])],
    [session('TS-9', [D1], 'open')]
  );
  t.deepEqual(
    [
      both.aggregates[0]?.status,
      both.aggregates[0]?.waitingOn,
      both.aggregates[0]?.blockedBy,
    ],
    ['blocked', ['TS-9'], ['U1']],
    'blocked wins over waiting; both named'
  );
  t.end();
});

test('4b (verifier S2-1): an uncoded credit note blocks its own date’s returns total, not the sales total', (t) => {
  const sale = doc({ name: 'S', date: D1 });
  const ru = note(sale, { name: 'RU', date: D2, codes: ['SR', null] });
  const out = agg([
    cls(sale, [sr('100.00')]),
    cls(ru, [sr('5.00', -1), part(null, '-2.00', '0.00')]),
  ]);
  t.deepEqual(brief(out), [
    'POS-20270401 ready [S] SR@9 100.00/9.00',
    'POS-R-20270402 blocked [] ',
  ]);
  t.deepEqual(out.aggregates[1]?.blockedBy, ['RU'], 'RU named');
  t.deepEqual(
    out.perDocument.map((d) => `${d.name} ${d.kind} ${d.reason}`),
    ['RU returns UNCODED'],
    'RU per document, UNCODED'
  );
  t.end();
});

test('4b (verifier S3-1a): a credit note of an uncoded original blocks the returns total it would join', (t) => {
  const uncoded = doc({ name: 'UO', date: D1, codes: ['SR', null] });
  const rn = note(uncoded, { name: 'RN', date: D2 });
  const x = invoiceNowRoute(rn, ALL);
  t.deepEqual(
    [x.route, x.reason, x.original],
    [
      'document',
      'ORIGINAL_PER_DOCUMENT',
      { route: 'document', reason: 'UNCODED' },
    ],
    'its route: per document, its original UNCODED'
  );
  t.equal(
    invoiceNowRouteIfCoded(rn, ALL),
    'pos',
    'if coded: the original is classified with its uncoded rule skipped too'
  );
  const kept = doc({ name: 'K1', date: D2 });
  const out = agg([
    cls(uncoded, [sr('100.00'), part(null, '2.00', '0.00')]),
    cls(rn, [sr('10.00', -1)]),
    cls(note(doc({ name: 'K0', date: D1 }), { name: 'K2', date: D2 }), [
      sr('1.00', -1),
    ]),
    cls(kept, [sr('20.00')]),
  ]);
  t.deepEqual(
    out.aggregates.map((a) => `${a.number} ${a.status} [${a.blockedBy}]`),
    [
      'POS-20270401 blocked [UO]',
      'POS-20270402 ready []',
      'POS-R-20270402 blocked [RN]',
    ],
    'D2’s POS returns blocked by RN; D2’s sales total ready'
  );
  const named = doc({
    name: 'UN',
    codes: [null],
    party: NAMED,
    baseGrandTotal: U('3000.00'),
  });
  t.equal(
    agg([cls(note(named, { name: 'RX', date: D2 }), [sr('1.00', -1)])])
      .aggregates.length,
    0,
    'a note of an uncoded original that would go per document anyway: nothing blocked'
  );
  t.end();
});

test('4b (verifier S3-1b): the STI limit under "if coded" is the grand total less the uncoded lines’ GST', (t) => {
  // A S$1,050.00 sale outside the till whose one line is on a 9% template
  // that isn't an IRAS code; coded ZR it would be S$963.30, within STI.
  const mis = notTill({
    name: 'MZ',
    party: NAMED,
    codes: [null],
    baseGrandTotal: U('1050.00'),
    uncodedTax: U('86.70'),
  });
  t.equal(r(mis, ALL), 'document/UNCODED', 'its route: UNCODED');
  t.equal(invoiceNowRouteIfCoded(mis, ALL), 'sti', 'if coded: within STI');
  t.equal(
    invoiceNowRouteIfCoded({ ...mis, uncodedTax: ZERO }, ALL),
    'document',
    'without its uncoded GST the grand total is over the limit'
  );
  t.equal(
    invoiceNowRouteIfCoded({ ...mis, baseGrandTotal: U('1200.00') }, ALL),
    'document',
    'S$1,200.00 less 86.70 is still over: nothing to hold back'
  );
  t.equal(
    invoiceNowRouteIfCoded(mis, POS),
    'document',
    'with STI off: per document'
  );
  const s1 = notTill({ name: 'T1', party: NAMED, baseGrandTotal: U('436') });
  const out = agg([
    cls(s1, [sr('400.00')]),
    cls(mis, [part(null, '963.30', '86.70')]),
  ]);
  t.deepEqual(
    out.aggregates.map((a) => `${a.number} ${a.status} [${a.blockedBy}]`),
    ['STI-20270401 blocked [MZ]'],
    'the day’s STI total is held back'
  );
  t.equal(
    r(notTill({ baseGrandTotal: U('1050.00'), uncodedTax: U('86.70') }), ALL),
    'document/OVER_STI_LIMIT',
    'a coded sale: the limit stays on its grand total'
  );
  t.end();
});

test('4b (sweep 2 C1, slice-4 verifier S3): under "if coded" an amount outstanding no larger than the uncoded lines’ GST may be cleared by a coding, so it holds back the total', (t) => {
  // The S$1,050.00 sale outside the till, its one line on a 9% template
  // that should be ZR: the customer paid the S$963.30 base and refused the
  // wrong GST, so S$86.70 is outstanding. Coded ZR, it is S$963.30 and
  // paid in full, so it would join the day's STI total.
  const mis = notTill({
    name: 'MO',
    party: NAMED,
    codes: [null],
    baseGrandTotal: U('1050.00'),
    uncodedTax: U('86.70'),
    outstandingAmount: U('86.70'),
  });
  t.equal(r(mis, ALL), 'document/UNCODED', 'its route: UNCODED, as before');
  t.equal(
    invoiceNowRouteIfCoded(mis, ALL),
    'sti',
    'if coded: the 86.70 outstanding may be the GST a coding clears, so within STI'
  );
  const s1 = notTill({ name: 'T2', party: NAMED, baseGrandTotal: U('436') });
  t.deepEqual(
    agg([
      cls(s1, [sr('400.00')]),
      cls(mis, [part(null, '963.30', '86.70')]),
    ]).aggregates.map((a) => `${a.number} ${a.status} [${a.blockedBy}]`),
    ['STI-20270401 blocked [MO]'],
    'the day’s STI total is held back'
  );

  const more = { ...mis, outstandingAmount: U('86.71') };
  t.equal(
    invoiceNowRouteIfCoded(more, ALL),
    'document',
    '86.71 outstanding, a cent over the uncoded GST: still outstanding once coded, per document'
  );
  t.deepEqual(
    agg([
      cls(s1, [sr('400.00')]),
      cls(more, [part(null, '963.30', '86.70')]),
    ]).aggregates.map((a) => `${a.number} ${a.status} [${a.blockedBy}]`),
    ['STI-20270401 ready []'],
    'so it holds nothing back'
  );

  const coded = notTill({
    name: 'MC',
    party: NAMED,
    baseGrandTotal: U('963.30'),
    uncodedTax: U('86.70'),
    outstandingAmount: U('86.70'),
  });
  t.deepEqual(
    [r(coded, ALL), invoiceNowRouteIfCoded(coded, ALL)],
    ['document/OUTSTANDING', 'document'],
    'a coded sale with the same outstanding amount: OUTSTANDING, as before, in both passes'
  );

  // A till sale to the default customer, its POS test in the same pass.
  const till = doc({
    name: 'MP',
    codes: [null],
    baseGrandTotal: U('109.00'),
    uncodedTax: U('9.00'),
    outstandingAmount: U('9.00'),
  });
  t.deepEqual(
    [
      r(till, POS),
      invoiceNowRouteIfCoded(till, POS),
      invoiceNowRouteIfCoded({ ...till, outstandingAmount: U('9.01') }, POS),
    ],
    ['document/UNCODED', 'pos', 'document'],
    'POS alike: 9.00 outstanding of 9.00 uncoded GST holds back POS, 9.01 doesn’t'
  );
  t.end();
});

/**
 * Sweep 2 C4 (the lead's S3-2(a)), as a test only: a day blocked by an
 * uncoded sale should clear when credit notes return the whole of it, and
 * stay blocked after a partial note. Only the partial half holds today:
 * a whole return doesn't clear the day (the aggregator doesn't net a note
 * against its sale), which is 4c's change, so that half isn't pinned here.
 */
test('4b (sweep 2 C4, the lead’s S3-2(a), its partial half): a day blocked by an uncoded sale stays blocked after a credit note returning part of it', (t) => {
  const a = doc({ name: 'A4', date: D1 });
  const uncoded = doc({ name: 'UC', date: D1, codes: ['SR', null] });
  // A credit note returning part of it: the day stays blocked.
  const part1 = note(uncoded, {
    name: 'RP',
    date: D2,
    codes: ['SR'],
    baseGrandTotal: U('-54.50'),
  });
  const still = agg([
    cls(a, [sr('10.00')]),
    cls(uncoded, [sr('95.00'), part(null, '5.00', '0.00')]),
    cls(part1, [sr('50.00', -1)]),
  ]);
  t.deepEqual(
    still.aggregates
      .filter((x) => x.key.date === D1)
      .map((x) => `${x.number} ${x.status} [${x.blockedBy}]`),
    ['POS-20270401 blocked [UC]'],
    'returned in part: the day’s POS total stays blocked by the uncoded sale'
  );
  t.end();
});

test('4b: numbers and UUIDs: deterministic, different per company', (t) => {
  t.equal(
    uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8'),
    '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    'RFC 4122 version 5: the published DNS example'
  );
  t.deepEqual(
    (['pos', 'sti'] as const).flatMap((route) =>
      (['sales', 'returns'] as const).map((kind) =>
        invoiceNowAggregateNumber({ date: D1, route, kind })
      )
    ),
    ['POS-20270401', 'POS-R-20270401', 'STI-20270401', 'STI-R-20270401']
  );
  const sale = doc({ name: 'S1' });
  const docs = [cls(sale, [sr('10.00')])];
  const one = agg(docs).aggregates[0]?.uuid;
  t.equal(agg(docs).aggregates[0]?.uuid, one, 'the same twice');
  t.match(
    one,
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  );
  t.notEqual(
    agg(docs, [], ALL, { ...COMPANY, uen: '202788888Y' }).aggregates[0]?.uuid,
    one,
    'another UEN: another UUID'
  );
  t.equal(
    agg(docs, [], ALL, { ...COMPANY, name: 'Renamed Pte. Ltd.' }).aggregates[0]
      .uuid,
    one,
    'with a UEN, the name doesn’t count'
  );
  const noUen = { uen: null, name: 'Sample Unnumbered Pte. Ltd.' };
  t.notEqual(
    invoiceNowAggregateUuid(noUen, 'POS-20270401'),
    invoiceNowAggregateUuid(
      { ...noUen, name: 'Other Pte. Ltd.' },
      'POS-20270401'
    ),
    'without a UEN, the name tells companies apart'
  );
  t.notEqual(
    invoiceNowAggregateUuid(COMPANY, 'POS-20270401'),
    invoiceNowAggregateUuid(COMPANY, 'POS-R-20270401'),
    'another number: another UUID'
  );
  t.end();
});

test('4b: one line per code and rate, in code order', (t) => {
  const zr = doc({ name: 'Z1', codes: ['ZR'] });
  const mixed = doc({ name: 'M1', codes: ['SR', 'ZR'] });
  const out = agg([
    cls(zr, [part('ZR', '30.00', '0.00')]),
    cls(mixed, [sr('100.00'), part('ZR', '20.00', '0.00')]),
  ]);
  t.deepEqual(brief(out), [
    'POS-20270401 ready [M1,Z1] SR@9 100.00/9.00; ZR@0 50.00/0.00',
  ]);
  t.end();
});

test('4b (verifier S3-5): an out-of-scope line of an in-scope document is flagged with its reason', (t) => {
  const mixed = doc({ name: 'M2', codes: ['SR', 'OS'] });
  const out = agg([cls(mixed, [sr('100.00'), part('OS', '30.00', '0.00')])]);
  t.deepEqual(
    out.aggregates[0]?.lines.map(
      (l) => `${l.code} ${m(l.base)} ${l.outOfScope}`
    ),
    ['SR 100.00 null', 'OS 30.00 OUT_OF_SCOPE_SUPPLY'],
    'SR in scope (null); OS kept, flagged OUT_OF_SCOPE_SUPPLY'
  );
  t.end();
});

test('4b: the per-document and out lists, and the tie-out', (t) => {
  const p = doc({ name: 'P1' });
  const s = notTill({ name: 'T1', party: NAMED, baseGrandTotal: U('436') });
  const big = notTill({ name: 'D1', party: NAMED, baseGrandTotal: U('2180') });
  const u = doc({ name: 'U1', codes: ['SR', null] });
  const o = doc({ name: 'O1', codes: ['OS'] });
  const ret = note(p, { name: 'R1' });
  const out = agg([
    cls(p, [sr('100.00')]),
    cls(s, [sr('400.00')]),
    cls(big, [sr('2000.00')]),
    cls(u, [sr('5.00'), part(null, '2.00', '0.00')]),
    cls(o, [part('OS', '70.00', '0.00')]),
    cls(ret, [sr('30.00', -1)]),
  ]);
  t.deepEqual(brief(out), [
    'POS-20270401 blocked [P1] SR@9 100.00/9.00',
    'POS-R-20270401 ready [R1] SR@9 30.00/2.70',
    'STI-20270401 ready [T1] SR@9 400.00/36.00',
  ]);
  t.deepEqual(
    out.perDocument.map((d) => `${d.name} ${d.kind} ${d.reason}`),
    ['D1 sales OVER_STI_LIMIT', 'U1 sales UNCODED']
  );
  t.deepEqual(
    out.out.map((d) => `${d.name} ${d.reason} ${d.outReasons}`),
    ['O1 OUT_OF_SCOPE OUT_OF_SCOPE_SUPPLY']
  );
  t.deepEqual(
    out.tieOut.byCode.map(
      (x) =>
        `${x.code} ${m(x.f5.base)}/${m(x.f5.gst)} = ${m(
          x.aggregated.base
        )} + ${m(x.perDocument.base)}, diff ${m(x.difference.base)}/${m(
          x.difference.gst
        )}`
    ),
    [
      'SR 2475.00/222.75 = 470.00 + 2005.00, diff 0.00/0.00',
      'null 2.00/0.00 = 0.00 + 2.00, diff 0.00/0.00',
    ],
    'per code: the F5 = sales less returns totalled + per document; OS (out) not in it'
  );
  t.equal(out.tieOut.ties, true);
  t.deepEqual(out.issues, []);

  // A document whose route claims a total for an uncoded part (which the
  // classifier never gives): its part is lost to the code list, and the
  // tie-out names the difference rather than hiding it.
  const forced = cls(u, [sr('5.00'), part(null, '2.00', '0.00')]);
  forced.route = { route: 'pos', reason: 'POS_TOTAL', kind: 'sales' };
  const bad = agg([forced]);
  t.equal(bad.tieOut.ties, false, 'a difference: ties false');
  t.ok(
    bad.issues.some(
      (i) => i.code === 'TIE_OUT_DIFFERS' && i.text.startsWith('Uncoded lines')
    ),
    'TIE_OUT_DIFFERS names it'
  );
  t.end();
});

test('4b: the session cross-check (plan 5.6)', (t) => {
  const a = doc({ name: 'C1', tillSession: 'TS-5' });
  const b = doc({
    name: 'C2',
    tillSession: 'TS-5',
    party: NAMED,
    baseGrandTotal: U('2180.00'),
  });
  const ret = note(a, { name: 'C3', tillSession: 'TS-5' });
  const docs = [
    cls(a, [sr('100.00')]),
    cls(b, [sr('2000.00')]),
    cls(ret, [sr('10.00', -1)]),
  ];
  // Sales 109 + 2180 (grand totals), returns 10.90, 5.00 of points redeemed
  // on C1 (so its grand total was 104.00 of a 109.00 F5 figure).
  const close = {
    sales: U('2284.00'),
    returns: U('10.90'),
    loyaltyRedeemed: U('5.00'),
  };
  const ok = agg(docs, [session('TS-5', [D1], 'posted', close)]);
  t.deepEqual(
    ok.sessions.map((c) =>
      c.checked
        ? `${c.session} ${m(c.close)} = ${m(c.aggregated)} + ${m(
            c.perDocument
          )} + ${m(c.out)}, diff ${m(c.difference)}`
        : c.why
    ),
    ['TS-5 2278.10 = 98.10 + 2180.00 + 0.00, diff 0.00']
  );
  t.deepEqual(ok.issues, [], 'it ties');
  const off = agg(docs, [
    session('TS-5', [D1], 'posted', { ...close, sales: U('2285.00') }),
  ]);
  t.deepEqual(
    off.issues.map((i) => i.code),
    ['SESSION_TOTAL_DIFFERS'],
    'a dollar more in the close: named'
  );
  t.deepEqual(
    agg(docs, [session('TS-5', [D1]), session('TS-6', [D1], 'open')]).sessions,
    [
      { session: 'TS-5', checked: false, why: 'NO_TOTALS' },
      { session: 'TS-6', checked: false, why: 'NOT_POSTED' },
    ],
    'no readable totals, or not posted: not checked, with why'
  );
  t.deepEqual(
    agg(docs, [session('TS-5', [D1], 'posted', close, ['2027-03-31', D1])])
      .sessions,
    [{ session: 'TS-5', checked: false, why: 'ACROSS_DATES' }],
    'verifier S3-3: a session whose other documents fall before the period is across dates, not checked against half of them'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Integration: a Singapore company with two tills                     */
/* ------------------------------------------------------------------ */

const fyo: Fyo = getTestFyo();
const who = {
  agentId: 'sg-invoicenow-aggregate-120',
  reason: 'test (synthetic)',
};
const k = (s: string) => `sg-invoicenow-aggregate-120-${s}-${++seq}`;
const n: Record<string, string> = {};
const SR_ITEM = 'Sample Tea Set (synthetic)';
const ZR_ITEM = 'Sample Export Packing (synthetic)';
const FRONT = 'Front Till (synthetic)';
const BACK = 'Back Till (synthetic)';
const CASHIER = 'Sample Cashier';
const UEN = '202712345K';
const GST_NO = 'M91234567X';

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

/** A till sale through the till's own write path, paid in cash. */
async function tillSale(
  session: string,
  customer: string,
  lines: [string, number, string][],
  paid: string,
  soldAt?: string
) {
  const out = (await recordSale(fyo, session, {
    idempotencyKey: k('sale'),
    draftedBy: CASHIER,
    customer,
    lines: lines.map(([item, quantity, rate]) => ({ item, quantity, rate })),
    payments: [{ method: 'Cash', amount: paid }],
    ...(soldAt ? { soldAt } : {}),
  })) as Any;
  return out.sale.invoice as string;
}

/** Posts a session's drafts (sales, payments): the close, short-cut. */
async function postDrafts(session: string, schemaNames: string[]) {
  for (const schemaName of schemaNames)
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { tillSession: session, submitted: false, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[])
      await (await fyo.doc.getDoc(schemaName, r.name)).submit();
}

test('integration: setup, a Singapore company, two tills with a default customer', async (t) => {
  const year = new Date().getFullYear();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Shopfront Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: `${year}-01-01`,
    fiscalYearEnd: `${year}-12-31`,
  });
  await setupInstance(':memory:', options, fyo);

  const none = await aggregateInputs(fyo, {
    from: '2027-01-01',
    to: '2027-01-31',
    options: ALL,
  }).catch((e) => e);
  t.deepEqual(
    [none.code, none.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NO_GST_NUMBER'],
    'no GST registration number: refused as slice 1 refuses'
  );
  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  settings.countryCode = 'us';
  try {
    const err = await aggregateInputs(fyo, {
      from: '2027-01-01',
      to: '2027-01-31',
      options: ALL,
    }).catch((e) => e);
    t.deepEqual(
      [err.code, err.details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NOT_SINGAPORE'],
      'another country: refused'
    );
  } finally {
    settings.countryCode = country;
  }
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    taxId: UEN,
    gstRegistrationNumber: GST_NO,
  } as DocValueMap);

  await write('create_party', { name: WALK_IN, role: 'Customer' });
  await write('create_party', { name: NAMED, role: 'Customer' });
  for (const [name, tax] of [
    [SR_ITEM, 'SR'],
    [ZR_ITEM, 'ZR'],
  ])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax,
    });
  const [cash] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  n.cash = cash.name;
  const method = await fyo.doc.getDoc('PaymentMethod', 'Cash');
  await method.setAndSync('account', n.cash);
  await write('create_location', { name: 'Sample Shop Floor (synthetic)' });
  for (const till of [FRONT, BACK])
    await write('set_till_settings', {
      till,
      customer: WALK_IN,
      location: 'Sample Shop Floor (synthetic)',
    });
  t.deepEqual(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
        fields: ['name', 'posCustomer'],
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((p) => `${p.name}: ${p.posCustomer}`),
    [`${BACK}: ${WALK_IN}`, `${FRONT}: ${WALK_IN}`],
    'two tills, each with the walk-in default'
  );
  t.end();
});

test('integration: yesterday and today through the tills, a sale outside the till, a session left open', async (t) => {
  n.today = await companyToday(fyo);
  const y = parseCalendarDate(n.today)!;
  y.setDate(y.getDate() - 1);
  n.yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(y.getDate()).padStart(2, '0')}`;

  const a = await openTillSession(fyo, {
    till: FRONT,
    cashier: CASHIER,
    openingCount: [],
  });
  n.A = a.session;
  // Yesterday's sale, entered from its paper receipt (soldAt), SR and ZR.
  n.s0 = await tillSale(
    n.A,
    WALK_IN,
    [
      [SR_ITEM, 1, '100'],
      [ZR_ITEM, 1, '20'],
    ],
    '129.00',
    n.yesterday
  );
  n.s1 = await tillSale(n.A, WALK_IN, [[SR_ITEM, 2, '50']], '109.00');
  n.s2 = await tillSale(n.A, NAMED, [[SR_ITEM, 1, '300']], '327.00');
  await postDrafts(n.A, [ModelNameEnum.SalesInvoice, ModelNameEnum.Payment]);
  // Today, the return of one SR item of yesterday's sale.
  const ret = (await recordReturn(fyo, n.A, {
    idempotencyKey: k('return'),
    draftedBy: CASHIER,
    returnAgainst: n.s0,
    lines: [{ item: SR_ITEM, quantity: 1 }],
  })) as Any;
  n.r1 = ret.sale.invoice;
  await postDrafts(n.A, [ModelNameEnum.SalesInvoice, ModelNameEnum.Payment]);
  await fyo.db.update(ModelNameEnum.TillSession, {
    name: n.A,
    status: 'posted',
  } as Any);

  // A sale made outside the till, to the named buyer, paid.
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: NAMED,
    date: parseCalendarDate(n.today),
    items: [{ item: SR_ITEM, rate: fyo.pesa(400), quantity: 1 }],
  } as DocValueMap);
  await inv.sync();
  await inv.submit();
  n.n1 = inv.name!;
  const pay = fyo.doc.getNewDoc('Payment', {
    party: NAMED,
    date: inv.date as Date,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: inv.account as string,
    paymentAccount: n.cash,
    amount: fyo.pesa(436),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(436),
  });
  await pay.sync();
  await (pay as Doc).submit();

  // The back till's session stays open, a sale drafted today.
  const b = await openTillSession(fyo, {
    till: BACK,
    cashier: CASHIER,
    openingCount: [],
  });
  n.B = b.session;
  n.b1 = await tillSale(n.B, WALK_IN, [[SR_ITEM, 1, '10']], '10.90');

  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'submitted', 'outstandingAmount'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    rows.map(
      (r) =>
        `${r.name} ${r.submitted ? 'posted' : 'draft'} ${
          fyo.pesa(r.outstandingAmount ?? 0).float
        }`
    ),
    [n.s0, n.s1, n.s2, n.r1, n.n1, n.b1]
      .sort()
      .map((x) => (x === n.b1 ? `${x} draft 10.9` : `${x} posted 0`)),
    'five posted with nothing outstanding; the open session’s sale a draft'
  );
  t.end();
});

test('integration: the aggregates, their statuses and the tie-out against the F5', async (t) => {
  const period = { from: n.yesterday, to: n.today };
  const out = await aggregatePeriod(fyo, { ...period, options: ALL });
  const d = (x: string) => x.replace(/-/g, '');
  t.deepEqual(
    brief(out),
    [
      `POS-${d(n.yesterday)} ready [${n.s0}] SR@9 100.00/9.00; ZR@0 20.00/0.00`,
      `POS-${d(n.today)} waiting [${n.s1}] SR@9 100.00/9.00`,
      `POS-R-${d(n.today)} waiting [${n.r1}] SR@9 100.00/9.00`,
      `STI-${d(n.today)} waiting [${[n.n1, n.s2]
        .sort()
        .join(',')}] SR@9 700.00/63.00`,
    ],
    'yesterday’s POS total ready; today’s POS, POS returns and STI (the named till sale and the sale outside the till) wait on the open session'
  );
  t.deepEqual(
    out.aggregates.map((a) => a.waitingOn),
    [[], [n.B], [n.B], [n.B]],
    'the open session named'
  );
  t.deepEqual(out.waiting, [{ date: n.today, sessions: [n.B] }]);
  t.deepEqual(
    [out.perDocument, out.out],
    [[], []],
    'nothing per document, nothing out'
  );
  t.deepEqual(
    out.sessions,
    [
      { session: n.A, checked: false, why: 'ACROSS_DATES' },
      { session: n.B, checked: false, why: 'NOT_POSTED' },
    ],
    'the cross-check: the front till’s session spans two dates, the back till’s is open'
  );

  const f5 = (
    await invokeAgentTool(fyo, 'get_gst_f5_return', {
      fromDate: period.from,
      toDate: period.to,
    })
  ).result as Any;
  const f5Rows = (f5.byCode.sales as Any[])
    .filter((c) => c.invoices > 0)
    .map((c) => `${c.code} ${c.base}/${c.gst}`);
  const ours = out.tieOut.byCode.map(
    (c) =>
      `${c.code} ${m(c.aggregated.base + c.perDocument.base)}/${m(
        c.aggregated.gst + c.perDocument.gst
      )}`
  );
  t.deepEqual(
    ours,
    f5Rows,
    `the totals plus per document = the F5’s byCode: ${f5Rows.join('; ')}`
  );
  t.deepEqual(
    f5Rows,
    ['SR 800.00/72.00', 'ZR 20.00/0.00'],
    'the F5 for the two days'
  );
  t.equal(out.tieOut.ties, true);
  t.deepEqual(out.issues, [], 'no issue');

  const posOnly = await aggregatePeriod(fyo, { ...period, options: POS });
  t.deepEqual(
    posOnly.perDocument.map((x) => `${x.name} ${x.reason}`),
    [`${n.n1} NOT_TILL`, `${n.s2} NAMED_CUSTOMER`].sort(),
    'POS only: the named till sale and the sale outside the till per document'
  );
  const none = await aggregatePeriod(fyo, { ...period, options: NONE });
  t.deepEqual(
    [none.aggregates.length, none.perDocument.length, none.tieOut.ties],
    [0, 5, true],
    'both off (the default): all five per document, still tied'
  );
  t.deepEqual(
    none.perDocument.find((x) => x.name === n.r1),
    {
      name: n.r1,
      schemaName: 'SalesInvoice',
      date: n.today,
      kind: 'returns',
      tillSession: n.A,
      reason: 'ORIGINAL_PER_DOCUMENT',
      original: { route: 'document', reason: 'POS_OFF' },
    },
    'the return follows its original (yesterday’s sale, POS_OFF with both off)'
  );
  const todayOnly = await aggregatePeriod(fyo, {
    from: n.today,
    to: n.today,
    options: ALL,
  });
  t.deepEqual(
    todayOnly.aggregates.map((a) => a.number),
    [`POS-${d(n.today)}`, `POS-R-${d(n.today)}`, `STI-${d(n.today)}`],
    'today only: the return still follows yesterday’s sale, read outside the period'
  );
  t.deepEqual(
    todayOnly.sessions.find((x) => x.session === n.A),
    { session: n.A, checked: false, why: 'ACROSS_DATES' },
    'today only: the front till’s session still spans yesterday (allDates), so it isn’t checked'
  );
  t.end();
});

closeTestFyo(fyo, __filename);

/**
 * Verifier S3-4: the cross-check's batch path, on its own company with the
 * real posting gate (a till batch posts only with its approval), as the
 * till close specs (testTillSessionBatch) run it: the closing count, the
 * close asking for approval, a Human's approval, the posting.
 */
const gated: Fyo = getTestFyo({ postingGate: approvalsPostingGate });

test('integration (verifier S3-4): a single-date session closed through the real close and approval: its close totals tie', async (t) => {
  const token = 'test-approver-token-sg-aggregate-0123456789';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  // Sweep 2 C3: the token goes when this test ends, pass or fail.
  t.teardown(() => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
  });
  const options = await resolveSetupWizardOptions(gated, {
    country: 'Singapore',
    companyName: 'Sample Side Shop Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: `${new Date().getFullYear()}-01-01`,
    fiscalYearEnd: `${new Date().getFullYear()}-12-31`,
  });
  await setupInstance(':memory:', options, gated);
  const s = await gated.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    taxId: UEN,
    gstRegistrationNumber: GST_NO,
  } as DocValueMap);
  const put = (tool: string, input: Record<string, unknown>) =>
    invokeAgentTool(gated, tool, { idempotencyKey: k(tool), ...who, ...input });
  await put('create_party', { name: WALK_IN, role: 'Customer' });
  await put('create_party', { name: NAMED, role: 'Customer' });
  await put('create_item', {
    name: SR_ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: 'SR',
  });
  const [cash] = (await gated.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await (
    await gated.doc.getDoc('PaymentMethod', 'Cash')
  ).setAndSync('account', cash.name);
  await put('create_location', { name: 'Sample Side Floor (synthetic)' });
  const SIDE = 'Side Till (synthetic)';
  await put('set_till_settings', {
    till: SIDE,
    customer: WALK_IN,
    location: 'Sample Side Floor (synthetic)',
  });
  const today = await companyToday(gated);
  const sell = async (customer: string, quantity: number, paid: string) =>
    (
      (await recordSale(gated, n.C, {
        idempotencyKey: k('sale'),
        draftedBy: CASHIER,
        customer,
        lines: [{ item: SR_ITEM, quantity, rate: '100' }],
        payments: [{ method: 'Cash', amount: paid }],
      })) as Any
    ).sale.invoice as string;
  const c = await openTillSession(gated, {
    till: SIDE,
    cashier: CASHIER,
    openingCount: [],
  });
  n.C = c.session;
  await sell(WALK_IN, 1, '109.00');
  await sell(NAMED, 2, '218.00');
  await recordClosingCount(gated, {
    session: n.C,
    closingCount: [{ denomination: 1, count: 327 }],
    by: CASHIER,
  });
  const req = await requestTillSessionBatch(gated, {
    session: n.C,
    draftedBy: CASHIER,
    key: k('close'),
  });
  t.ok(req.batch, 'the close asked for approval');
  await decideBatch(
    gated,
    req.batch!.id,
    {
      decision: 'approve',
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'counted',
    },
    token
  );
  const posted = await postUiBatch(gated, req.batch!.id, 'Sample Owner');
  t.ok(
    posted.result.complete,
    `posted ${posted.result.posted}: ${JSON.stringify(posted.result.stoppedAt)}`
  );
  t.equal(
    await gated.getValue(ModelNameEnum.TillSession, n.C, 'status'),
    'posted',
    'the session is posted, through its batch'
  );

  const out = await aggregatePeriod(gated, {
    from: today,
    to: today,
    options: ALL,
  });
  const check = out.sessions.find((x) => x.session === n.C) as Any;
  t.deepEqual(
    [
      check.checked,
      m(check.close),
      m(check.aggregated),
      m(check.perDocument),
      m(check.out),
      m(check.difference),
    ],
    [true, '327.00', '327.00', '0.00', '0.00', '0.00'],
    'read from the batch’s till section: sales 327.00, no returns, no points; in the totals 109.00 (POS) + 218.00 (STI); difference 0'
  );
  t.notOk(
    out.issues.some((i) => i.code === 'SESSION_TOTAL_DIFFERS'),
    'no SESSION_TOTAL_DIFFERS'
  );
  t.end();
});

/**
 * Sweep 2 C2 (slice 4 verifier's S4 note): the batch mapping of the close's
 * returns and points (aggregateData.ts: `returns.total`,
 * `loyaltyRedeemed.amount`) pinned by a real close and approval, on the
 * same company: a session with a return and a sale that redeems points.
 */
test('integration (sweep 2 C2): a session with a return and a sale that redeems points, closed through the real close and approval: its returns and points read from the batch, the close tying', async (t) => {
  t.equal(
    process.env.PACIOLI_APPROVER_TOKEN,
    undefined,
    'C3: the test before took its approver token with it'
  );
  const token = 'test-approver-token-sg-aggregate-c2-0123456789';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  t.teardown(() => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
  });
  const put = (tool: string, input: Record<string, unknown>) =>
    invokeAgentTool(gated, tool, { idempotencyKey: k(tool), ...who, ...input });
  const SIDE = 'Side Till (synthetic)';
  const POINTS = 'Sample Side Points (synthetic)';
  await put('create_loyalty_program', {
    name: POINTS,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await put('set_customer_loyalty_program', { party: NAMED, program: POINTS });
  const today = await companyToday(gated);
  const sell = async (
    session: string,
    customer: string,
    quantity: number,
    paid: string,
    redeemLoyaltyPoints?: number
  ) =>
    (
      (await recordSale(gated, session, {
        idempotencyKey: k('sale'),
        draftedBy: CASHIER,
        customer,
        lines: [{ item: SR_ITEM, quantity, rate: '100' }],
        payments: [{ method: 'Cash', amount: paid }],
        ...(redeemLoyaltyPoints ? { redeemLoyaltyPoints } : {}),
      })) as Any
    ).sale.invoice as string;
  /** Counts, closes, approves and posts a session: its batch. */
  const close = async (session: string, cash: number) => {
    await recordClosingCount(gated, {
      session,
      closingCount: [{ denomination: 1, count: cash }],
      by: CASHIER,
    });
    const req = await requestTillSessionBatch(gated, {
      session,
      draftedBy: CASHIER,
      key: k('close'),
    });
    await decideBatch(
      gated,
      req.batch!.id,
      {
        decision: 'approve',
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'counted',
      },
      token
    );
    const posted = await postUiBatch(gated, req.batch!.id, 'Sample Owner');
    t.ok(
      posted.result.complete,
      `${session} posted ${posted.result.posted}: ${JSON.stringify(
        posted.result.stoppedAt
      )}`
    );
    return req.batch!.id;
  };

  // The first session: the named buyer earns points (S$109.00), the
  // walk-in buys two (S$218.00, one returned later).
  const p = await openTillSession(gated, {
    till: SIDE,
    cashier: CASHIER,
    openingCount: [],
  });
  await sell(p.session, NAMED, 1, '109.00');
  const sold = await sell(p.session, WALK_IN, 2, '218.00');
  await close(p.session, 327);

  // The second: a walk-in sale of three (S$327.00), the named buyer's sale
  // redeeming 10 points (S$109.00 less S$10.00: S$99.00 paid), and one of
  // the first session's walk-in items back (S$109.00 refunded).
  const q = await openTillSession(gated, {
    till: SIDE,
    cashier: CASHIER,
    openingCount: [],
  });
  await sell(q.session, WALK_IN, 3, '327.00');
  const redeemed = await sell(q.session, NAMED, 1, '99.00', 10);
  const back = (
    (await recordReturn(gated, q.session, {
      idempotencyKey: k('return'),
      draftedBy: CASHIER,
      returnAgainst: sold,
      lines: [{ item: SR_ITEM, quantity: 1 }],
    })) as Any
  ).sale.invoice as string;
  const batchId = await close(q.session, 327 + 99 - 109);
  t.deepEqual(
    (
      (await gated.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: ['name', 'grandTotal', 'loyaltyPoints'],
        filters: { name: ['in', [redeemed, back]] },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map(
      (r) =>
        `${r.name} ${gated.pesa(r.grandTotal).float} ${r.loyaltyPoints ?? 0}`
    ),
    [`${redeemed} 99 10`, `${back} -109 0`].sort(),
    'posted: the sale at S$99.00 after 10 points, the return at -S$109.00'
  );

  // What the batch signs, and what the loader reads from it.
  const section = await tillSectionOfBatch(
    gated,
    (await getBatch(gated, batchId))!
  );
  t.deepEqual(
    [
      section?.sales.total,
      section?.returns.total,
      section?.loyaltyRedeemed.amount,
    ],
    ['426.00', '109.00', '10.00'],
    'the batch’s till section: sales 327.00 + 99.00, returns 109.00, points worth 10.00'
  );
  const inputs = await aggregateInputs(gated, {
    from: today,
    to: today,
    options: ALL,
  });
  const totals = inputs.sessions.find((x) => x.name === q.session)?.totals;
  t.deepEqual(
    totals && {
      sales: m(totals.sales),
      returns: m(totals.returns),
      loyaltyRedeemed: m(totals.loyaltyRedeemed),
    },
    { sales: '426.00', returns: '109.00', loyaltyRedeemed: '10.00' },
    'the loader: sales, returns and points, each from its own field of the section'
  );

  const out = await aggregatePeriod(gated, {
    from: today,
    to: today,
    options: ALL,
  });
  const check = out.sessions.find((x) => x.session === q.session) as Any;
  t.deepEqual(
    [
      check?.checked,
      m(check?.close ?? ZERO),
      m(check?.aggregated ?? ZERO),
      m(check?.perDocument ?? ZERO),
      m(check?.out ?? ZERO),
      m(check?.difference ?? ZERO),
    ],
    [true, '327.00', '327.00', '0.00', '0.00', '0.00'],
    'the cross-check: 426.00 − 109.00 + 10.00 = 327.00 = 327.00 (POS) + 109.00 (STI, the named sale at its full F5 figure) − 109.00 (POS returns); difference 0'
  );
  t.notOk(
    out.issues.some((i) => i.code === 'SESSION_TOTAL_DIFFERS'),
    'no SESSION_TOTAL_DIFFERS'
  );
  t.end();
});

closeTestFyo(gated, __filename);
