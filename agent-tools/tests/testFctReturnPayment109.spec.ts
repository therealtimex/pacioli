/**
 * Task vn11 (#109): 01/NTNN for one payment, and reinsurers left out of it.
 *
 * - one payment's return (the rule, Circular 89/2026 Art. 30.2(a)): its own
 *   tax; or the month's when it is the contractor's only payment and the
 *   withholding names only them; otherwise no figures, what is involved and
 *   what to do, never a guessed split;
 * - when it is due: the 10th day from the day after, a weekend to Monday;
 * - the CIT line that covers securities transfers and reinsurance: which it
 *   is, saved with the terms; reinsurance is named and not counted; not
 *   decided stays counted, with a warning; the VAT return keeps both;
 * - a file made before the field opens, its terms kept, its approvals
 *   current.
 *
 * Synthetic companies only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import { fctDefaultsFor } from 'models/regionalModels/vn/fctParty';
import { setPeriodLock } from 'models/closing/periodLock';
import regionalSchemas from 'schemas/regional';
import { NewCompanyOptions, openCompanyFyo } from 'server/core';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { approvalHash } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { monthDueOn, paymentDueOn } from '../tools/fctReturn';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-fct-return-payment-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const SOLE = 'Sole Payment (synthetic)';
const MANY = 'Many Payments (synthetic)';
const NET = 'Net Price (synthetic)';
const ONE = 'Shared One (synthetic)';
const TWO = 'Shared Two (synthetic)';
const RE = 'Cover Re (synthetic)';
const LATE = 'Late Tax (synthetic)';
let seq = 0;
const readOn = async (f: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(f, tool, input)).result as Any;
const read = (tool: string, input: Record<string, unknown>) =>
  readOn(fyo, tool, input);
const writeOn = (f: Fyo, tool: string, input: Record<string, unknown>) =>
  readOn(f, tool, {
    idempotencyKey: `fct-pay-${++seq}`,
    agentId: 'sample-agent',
    reason: 'synthetic contract',
    ...input,
  });
const write = (tool: string, input: Record<string, unknown>) =>
  writeOn(fyo, tool, input);
/** A posted entry: [account, party, debit, credit] lines in millions. */
type Line = [string, string | null, number, number];
async function entry(date: string, lines: Line[]): Promise<string> {
  const m = (n: number) => String(Math.round(n * 1_000_000));
  const { name } = await write('create_draft_journal_entry', {
    date,
    lines: lines.map(([account, party, debit, credit]) => ({
      account,
      ...(party ? { party } : {}),
      ...(debit ? { debit: m(debit) } : { credit: m(credit) }),
    })),
  });
  const r = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(
    fyo,
    r.batch.id,
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  const out = await write('submit_batch', { batchId: r.batch.id });
  if (out.posted !== 1) throw new Error(JSON.stringify(out));
  return name as string;
}
const BANK = '1121-02';
/** 100m settled in one entry: 90 paid, 5 and 5 withheld. */
const withTax = (party: string, date: string) =>
  entry(date, [
    ['331', party, 100, 0],
    [BANK, null, 0, 90],
    ['33311', null, 0, 5],
    ['3334', null, 0, 5],
  ]);
const payOnly = (party: string, date: string, paid: number) =>
  entry(date, [
    ['331', party, paid, 0],
    [BANK, null, 0, paid],
  ]);
const taxOnly = (party: string, date: string, each: number) =>
  entry(date, [
    ['331', party, each * 2, 0],
    ['33311', null, 0, each],
    ['3334', null, 0, each],
  ]);
const terms = (party: string, more: Record<string, unknown> = {}) =>
  write('set_party_foreign_contractor', {
    party,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    ...more,
  });
const one = (period: string, name: string) =>
  read('get_fct_return', {
    period,
    payment: { schemaName: 'JournalEntry', name },
  });
const codes = (r: Any) => r.issues.map((i: Any) => i.code) as string[];
async function refused(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  for (const name of [SOLE, MANY, NET, ONE, TWO, RE])
    await write('create_party', { name, role: 'Supplier' });
  for (const name of [SOLE, MANY, ONE, TWO]) await terms(name);
  await terms(NET, {
    priceIncludesTax: false,
    borneTaxAccount: (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: '64227' },
      })
    )[0].name,
  });
  t.end();
});

test('when it is due: the 10th day from the day after, a weekend to Monday', (t) => {
  t.equal(paymentDueOn('2026-08-10'), '2026-08-20', 'paid on the 10th');
  t.equal(paymentDueOn('2026-08-12'), '2026-08-24', 'a Saturday');
  t.equal(paymentDueOn('2026-08-13'), '2026-08-24', 'a Sunday');
  t.equal(paymentDueOn('2026-12-28'), '2027-01-07', 'over the year end');
  t.equal(monthDueOn('2026-08-31'), '2026-09-21', '20 September is a Sunday');
  t.equal(monthDueOn('2026-12-31'), '2027-01-20');
  t.end();
});

test('a payment that carries its tax: its own figures; the two add up to the month', async (t) => {
  const a = await withTax(MANY, '2026-08-10');
  const b = await withTax(MANY, '2026-08-20');
  const month = await read('get_fct_return', { period: '2026-08' });
  t.deepEqual(
    [month.declared, month.dueOn, month.payment],
    ['month', '2026-09-21', undefined]
  );
  t.deepEqual(
    month.contractors
      .find((c: Any) => c.party === MANY)
      .payments.map((p: Any) => [p.name, p.dueOn]),
    [
      [a, '2026-08-20'],
      [b, '2026-08-31'],
    ],
    'each with its own day (30 August is a Sunday)'
  );
  const r = await one('2026-08', a);
  t.deepEqual(
    [r.declared, r.payment],
    [
      'payment',
      {
        schemaName: 'JournalEntry',
        name: a,
        date: '2026-08-10',
        dueOn: '2026-08-20',
        linkedTax: [],
        // vn11 screens: its own entry holds its tax: nothing to ask.
        linkQuestion: [],
      },
    ]
  );
  t.deepEqual(
    r.contractors.map((c: Any) => [c.party, c.columns['5'], c.columns['7']]),
    [[MANY, '90000000.00', '100000000.00']],
    'the contractor it pays, and nobody at zero'
  );
  t.equal(r.totals[14], '10000000.00');
  t.equal(month.totals[14], '20000000.00');
  t.equal(r.ledger.ties, true);
  t.deepEqual(codes(r), []);
});

test('the tax in an entry of its own, one payment in the month: the month’s figures', async (t) => {
  const paid = await payOnly(SOLE, '2026-09-10', 90);
  const tax = await taxOnly(SOLE, '2026-09-12', 5);
  const r = await one('2026-09', paid);
  const [c] = r.contractors;
  t.deepEqual(
    [c.columns['5'], c.columns['7'], c.columns['14'], c.ledger.ties],
    ['90000000.00', '100000000.00', '10000000.00', true]
  );
  t.deepEqual(
    c.withholdings.map((d: Any) => d.name),
    [tax],
    'both entries named'
  );
  t.deepEqual(r.unlinked, []);
  const month = await read('get_fct_return', { period: '2026-09' });
  t.deepEqual(
    c.columns,
    month.contractors.find((x: Any) => x.party === SOLE).columns
  );
  // The tax doesn't match the terms: said, as the month says it.
  await terms(SOLE, { citLine: 'royalties' });
  const off = await one('2026-09', paid);
  t.deepEqual(codes(off), ['LEDGER_DIFFERS']);
  await terms(SOLE);
});

test('two payments and the tax apart: no figures, the entries and the next step', async (t) => {
  const first = await payOnly(MANY, '2026-10-05', 90);
  const second = await payOnly(MANY, '2026-10-12', 45);
  const tax = await taxOnly(MANY, '2026-10-15', 7.5);
  const r = await one('2026-10', first);
  t.deepEqual(r.contractors, [], 'never a guessed split');
  t.equal(r.totals[14], '0.00');
  t.deepEqual(
    r.unlinked.map((x: Any) => [
      x.party,
      x.paid,
      x.payments.map((d: Any) => d.name),
      x.withholdings.map((d: Any) => d.name),
    ]),
    [[MANY, '90000000.00', [first], [tax]]]
  );
  const said = r.issues.find((i: Any) => i.code === 'FCT_PAYMENT_UNLINKED');
  // vn11 (tax link): a tax-only entry can be linked on the payment's page,
  // in place of cancelling both (the lead, 2026-12-18, L-6).
  for (const word of [
    tax,
    'accountant',
    '2026-10-15',
    "this payment's page",
    'changes no entry',
    "can change this month's figures",
  ])
    t.ok(said.message.includes(word), word);
  t.notOk(said.message.includes('cancel'), 'nothing to cancel');
  t.deepEqual(
    r.unlinked[0].otherPayments.map((d: Any) => d.name),
    [second],
    'the other payment without tax: it may be its tax'
  );
  t.ok(said.message.includes(`No tax is recorded for ${second} either`));
  t.equal(r.unlinked[0].booksClosed, false, 'October is open');
  t.ok(
    said.message.indexOf('accountant') < said.message.indexOf('page'),
    'the accountant first (Product/UX 7, S2-1)'
  );
  // One with its tax and one without: the first is known, the second isn't.
  const whole = await withTax(MANY, '2026-10-20');
  t.equal((await one('2026-10', whole)).totals[14], '10000000.00');
  t.equal((await one('2026-10', second)).unlinked.length, 1);
  const month = await read('get_fct_return', { period: '2026-10' });
  t.equal(
    month.contractors.find((c: Any) => c.party === MANY).columns['14'],
    '25000000.00',
    'the month still has all of it'
  );
});

test('a payment that withholds only part, the rest apart: no figures', async (t) => {
  const part = await entry('2026-11-03', [
    ['331', MANY, 95, 0],
    [BANK, null, 0, 90],
    ['33311', null, 0, 5],
  ]);
  await withTax(MANY, '2026-11-05');
  const cit = await entry('2026-11-06', [
    ['331', MANY, 5, 0],
    ['3334', null, 0, 5],
  ]);
  const r = await one('2026-11', part);
  t.deepEqual(r.contractors, []);
  t.deepEqual(
    r.unlinked[0].withholdings.map((d: Any) => d.name),
    [part, cit]
  );
});

test('another payment’s tax: exactly its own is not in question, more than its own is', async (t) => {
  const bare = await payOnly(MANY, '2026-09-03', 45);
  await withTax(MANY, '2026-09-04');
  const r = await one('2026-09', bare);
  t.deepEqual(
    [r.contractors, r.unlinked[0].reason, r.unlinked[0].withholdings],
    [[], 'TAX_NOT_RECORDED', []],
    'the other explains all of its own tax; none is recorded for this one'
  );
  const double = await entry('2026-09-07', [
    ['331', MANY, 105, 0],
    [BANK, null, 0, 90],
    ['33311', null, 0, 7.5],
    ['3334', null, 0, 7.5],
  ]);
  const now = await one('2026-09', bare);
  t.deepEqual(
    [now.contractors, now.unlinked[0].withholdings.map((d: Any) => d.name)],
    [[], [double]],
    'it may hold this payment’s tax: no figures'
  );
  const over = await one('2026-09', double);
  t.deepEqual(
    [
      over.contractors,
      over.unlinked[0].reason,
      over.unlinked[0].withholdings.map((d: Any) => d.name),
    ],
    [[], 'TAX_APART', [double]],
    'nor has the one that holds it (the verifier’s S3-1), named once'
  );
  t.deepEqual(
    over.unlinked[0].otherPayments.map((d: Any) => d.name),
    [bare],
    'and the payment without tax is named, so it isn’t recorded twice'
  );
});

test('more than its own tax, and the month’s other payment has its own: its figures, and the difference said', async (t) => {
  const TWICE = 'Too Much Tax (synthetic)';
  await write('create_party', { name: TWICE, role: 'Supplier' });
  await terms(TWICE);
  await withTax(TWICE, '2026-08-03');
  const more = await entry('2026-08-05', [
    ['331', TWICE, 110, 0],
    [BANK, null, 0, 90],
    ['33311', null, 0, 10],
    ['3334', null, 0, 10],
  ]);
  const r = await one('2026-08', more);
  t.deepEqual(
    [r.unlinked, r.contractors.map((c: Any) => c.columns['7']), codes(r)],
    [[], ['110000000.00'], ['LEDGER_DIFFERS']],
    'nobody else’s tax can be in it'
  );
});

test('its own entry holds exactly its tax: another month’s tax beside it changes nothing (the verifier’s S2)', async (t) => {
  const OWN = 'Own Tax (synthetic)';
  await write('create_party', { name: OWN, role: 'Supplier' });
  await terms(OWN);
  await payOnly(OWN, '2026-09-30', 180);
  const late = await taxOnly(OWN, '2026-10-02', 10);
  const paid = await withTax(OWN, '2026-10-15');
  const r = await one('2026-10', paid);
  const [c] = r.contractors;
  t.deepEqual(
    [c.columns['5'], c.columns['7'], c.columns['14'], c.ledger.ties],
    ['90000000.00', '100000000.00', '10000000.00', true],
    '10m, not 12m'
  );
  t.deepEqual(
    c.withholdings.map((d: Any) => d.name),
    [paid]
  );
  t.deepEqual(codes(r), [], 'nothing in doubt');
  const month = (
    await read('get_fct_return', { period: '2026-10' })
  ).contractors.find((x: Any) => x.party === OWN);
  t.ok(month.withholdings.some((d: Any) => d.name === late));
  t.equal(month.columns['14'], '12000000.00', 'the month as before');
});

test('the tax recorded the month after: no figures for the payment, and the month says it may be too low', async (t) => {
  await write('create_party', { name: LATE, role: 'Supplier' });
  await terms(LATE);
  const paid = await payOnly(LATE, '2026-09-30', 90);
  await taxOnly(LATE, '2026-10-02', 5);
  const r = await one('2026-09', paid);
  t.deepEqual(
    [r.contractors, r.totals[14], r.unlinked[0].reason],
    [[], '0.00', 'TAX_NOT_RECORDED'],
    'never a tax worked out on too little'
  );
  const month = await read('get_fct_return', { period: '2026-09' });
  const c = month.contractors.find((x: Any) => x.party === LATE);
  t.deepEqual(
    [c.columns['7'], c.taxNotRecorded, c.payments[0].figures],
    ['90000000.00', [paid], false]
  );
  const said = month.issues.find((i: Any) => i.code === 'FCT_TAX_NOT_RECORDED');
  t.ok(said.message.includes(paid) && said.message.includes('too low'));
  // Nothing to withhold: nothing is missing.
  await terms(LATE, { vatGroup: 'notSubject', citLine: 'notSubject' });
  const free = await one('2026-09', paid);
  t.deepEqual([free.unlinked, free.totals[14]], [[], '0.00']);
  await terms(LATE);
});

test('a price before tax needs no link: figures, and the books not compared', async (t) => {
  const first = await payOnly(NET, '2026-11-10', 90);
  await payOnly(NET, '2026-11-17', 45);
  const tax = await entry('2026-11-18', [
    ['64227', null, 15, 0],
    ['331', NET, 0, 15],
  ]);
  const taken = await taxOnly(NET, '2026-11-19', 7.5);
  const r = await one('2026-11', first);
  const [c] = r.contractors;
  t.equal(c.columns['7'], '100000000.00', '90m / 0.9');
  t.equal(r.totals[14], '10000000.00');
  t.deepEqual(r.unlinked, []);
  t.equal(c.ledger.compared, false);
  t.deepEqual(
    c.ledger.elsewhere.map((d: Any) => d.name),
    [taken]
  );
  t.notOk(codes(r).includes('LEDGER_DIFFERS'), 'not called a difference');
  t.ok(tax);
});

test('one entry that pays two contractors: a line each; a shared tax entry decides nothing', async (t) => {
  const both = await entry('2026-12-02', [
    ['331', ONE, 100, 0],
    ['331', TWO, 50, 0],
    [BANK, null, 0, 135],
    ['33311', null, 0, 7.5],
    ['3334', null, 0, 7.5],
  ]);
  const r = await one('2026-12', both);
  t.deepEqual(
    r.contractors.map((c: Any) => [c.party, c.columns['14']]).sort(),
    [
      [ONE, '10000000.00'],
      [TWO, '5000000.00'],
    ]
  );
  t.deepEqual(codes(r), ['FCT_SHARED_ENTRY']);
  const paid = await payOnly(SOLE, '2026-12-08', 90);
  await entry('2026-12-09', [
    ['331', SOLE, 10, 0],
    ['331', TWO, 10, 0],
    ['33311', null, 0, 10],
    ['3334', null, 0, 10],
  ]);
  const apart = await one('2026-12', paid);
  t.deepEqual(
    [apart.contractors.length, apart.unlinked.length],
    [0, 1],
    'its only payment, but the tax entry names another contractor too'
  );
});

test('refused: a document that pays no contractor that month', async (t) => {
  const tax = await taxOnly(SOLE, '2026-12-20', 5);
  for (const [period, name, found] of [
    ['2026-12', tax, true],
    ['2026-12', 'JV-0', false],
  ] as const) {
    const e = await refused(one(period, name));
    t.deepEqual(
      [e.code, e.details?.reason, e.details?.found],
      ['BUSINESS_RULE_VIOLATION', 'FCT_PAYMENT_NOT_FOUND', found],
      name
    );
  }
});

test('reinsurance: the choice, and what the return does with each', async (t) => {
  const wrong = await refused(terms(RE, { securitiesKind: 'reinsurance' }));
  t.equal(wrong.details?.field, 'securitiesKind', 'only with its CIT line');
  const line = { vatGroup: 'notSubject', citLine: 'securitiesReinsurance' };
  await terms(RE, line);
  const paid = await entry('2026-07-10', [
    ['331', RE, 100, 0],
    [BANK, null, 0, 99.9],
    ['3334', null, 0, 0.1],
  ]);
  await withTax(MANY, '2026-07-11');
  const month = () => read('get_fct_return', { period: '2026-07' });
  const has = (r: Any) => r.contractors.some((c: Any) => c.party === RE);

  let r = await month();
  t.deepEqual([has(r), r.totals[14]], [true, '10100000.00'], 'not decided');
  t.deepEqual(codes(r), ['FCT_MAYBE_REINSURANCE']);

  const set = await terms(RE, { ...line, securitiesKind: 'reinsurance' });
  t.deepEqual(
    [set.before.securitiesKind, set.after.securitiesKind, set.after.citLine],
    [null, 'reinsurance', 'securitiesReinsurance'],
    'the rate already saved stays'
  );
  r = await month();
  t.deepEqual([has(r), r.totals[14]], [false, '10000000.00'], 'not counted');
  t.deepEqual(
    r.otherForm.map((x: Any) => [x.party, x.form, x.declared, x.paid]),
    [[RE, '01/TBH', 'quarter', '99900000.00']]
  );
  t.deepEqual(codes(r), ['FCT_OTHER_FORM'], 'named, and no difference');
  t.equal(r.ledger.ties, true, 'their tax on 3334 is no difference');
  t.deepEqual(
    (await one('2026-07', paid)).otherForm.map((x: Any) => x.party),
    [RE],
    'the same for one payment'
  );

  await terms(RE, { ...line, securitiesKind: 'securitiesTransfer' });
  r = await month();
  t.deepEqual([has(r), codes(r)], [true, []], 'a securities transfer');

  // Another line clears it: it doesn't come back with the line.
  await terms(RE, { ...line, securitiesKind: 'reinsurance' });
  await terms(RE, { vatGroup: 'notSubject' });
  await terms(RE, line);
  t.equal((await fctDefaultsFor(fyo, RE))?.securitiesKind, null);
});

test('the VAT return keeps a reinsurer’s withheld VAT, as before', async (t) => {
  const vat = async () => {
    const r = await read('get_vat_return', {
      period: '2026-07',
      fctContractors: [{ party: RE }, { party: MANY }],
    });
    return ['23', '24'].map(
      (id) => r.indicators.find((i: Any) => i.id === id).ofWhichFct
    );
  };
  const line = { vatGroup: 'services', citLine: 'securitiesReinsurance' };
  await terms(RE, line);
  const before = await vat();
  await terms(RE, { ...line, securitiesKind: 'reinsurance' });
  t.deepEqual(await vat(), before);
  t.equal(before[1], '10000000.00', 'both contractors’ VAT is in it');
});

test('the books closed up to the payment or its tax: said, so they are reopened first', async (t) => {
  const month = await read('get_fct_return', { period: '2026-10' });
  const [first] = month.contractors.find((c: Any) => c.party === MANY).payments;
  t.equal((await one('2026-10', first.name)).unlinked[0].booksClosed, false);
  await setPeriodLock(fyo, {
    lockDate: first.date,
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'closed',
  });
  t.equal((await one('2026-10', first.name)).unlinked[0].booksClosed, true);
  // A later payment, and its tax later still: the closed one is the month's
  // other payment without tax, which is cancelled too.
  const later = month.contractors
    .find((c: Any) => c.party === MANY)
    .payments.find((p: Any) => p.date === '2026-10-12');
  const r = (await one('2026-10', later.name)).unlinked[0];
  t.deepEqual(
    [r.otherPayments.map((d: Any) => d.name), r.booksClosed],
    [[first.name], true]
  );
});

test('a file made before the field: it opens, the terms and an asked approval stand', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-vn11-'));
  const file = path.join(dir, 'before-vn11.db');
  const vn = (
    regionalSchemas as unknown as Record<
      string,
      { name: string; fields: Any[] }[]
    >
  ).vn;
  const party = vn.find((s) => s.name === 'Party')!;
  const kept = party.fields;
  party.fields = kept.filter((f) => f.fieldname !== 'fctSecuritiesKind');
  const P = 'Old Reinsurer (synthetic)';
  let entryName = '';
  let approvalId = '';
  let hash = '';
  const hashOf = async (f: Fyo) =>
    approvalHash(await f.doc.getDoc('JournalEntry', entryName), 'submit');
  try {
    const old = await openCompanyFyo(file, {
      companyName: 'Công ty Mẫu vn11 (synthetic)',
      bankName: 'Synthetic Bank',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as NewCompanyOptions);
    await old.doc
      .getNewDoc('Party', {
        name: P,
        role: 'Supplier',
        foreignContractor: true,
        fctVatGroup: 'notSubject',
        fctCitLine: 'securitiesReinsurance',
        fctPriceIncludesTax: 'includes',
      })
      .sync();
    const columns = await old.db.getAllRaw('Party', { fields: ['*'] as Any });
    t.notOk('fctSecuritiesKind' in (columns[0] as Any), 'made without it');
    entryName = (
      await writeOn(old, 'create_draft_journal_entry', {
        date: '2026-08-10',
        lines: [
          { account: '331', party: P, debit: '100000000' },
          { account: '1111', credit: '99900000' },
          { account: '3334', credit: '100000' },
        ],
      })
    ).name;
    approvalId = (
      await writeOn(old, 'request_approval', {
        schemaName: 'JournalEntry',
        name: entryName,
      })
    ).approval.id;
    hash = await hashOf(old);
    await old.close();
  } finally {
    party.fields = kept;
  }
  const now = await openCompanyFyo(file);
  try {
    t.deepEqual(await fctDefaultsFor(now, P), {
      foreignContractor: true,
      vatGroup: 'notSubject',
      citLine: 'securitiesReinsurance',
      securitiesKind: null,
      priceIncludesTax: true,
      treatyCitReliefPercent: 0,
      borneTaxAccount: null,
    });
    await writeOn(now, 'set_party_foreign_contractor', {
      party: P,
      securitiesKind: 'reinsurance',
    });
    const a = await readOn(now, 'get_approval', { id: approvalId });
    t.deepEqual(
      [a.approval?.current ?? a.current, await hashOf(now)],
      [true, hash],
      'the approval asked for before is current, its content the same'
    );
  } finally {
    await now.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cleanup: the token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
