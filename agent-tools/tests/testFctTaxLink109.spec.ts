/**
 * Task vn11 (#109/#111; the lead, 2026-12-18, team/task/vn11/
 * LEAD-OK-tax-link.md): the owner says which payment a contractor's tax
 * entry is for (POST /api/approvals/settings `fctTaxForPayment`), and
 * get_fct_return reads it.
 *
 * Synthetic company only (rule 9). Contractors on services, 5% VAT and 5%
 * CIT, price including the taxes, so a payment's base is what it settled:
 * the money paid and its tax. Every figure below is worked out by hand.
 *
 * MANY, October: paid 90m on 5 Oct (A) and 45m on 12 Oct (B); tax 5m + 5m
 * in its own entry on 15 Oct (TA) and 2.5m + 2.5m on 16 Oct (TB).
 * - before: neither payment has figures (never a split); the month's base
 *   is 150m: VAT 7.5m, CIT 7.5m;
 * - TA → A, TB → B: A's base 100m, VAT 5m, CIT 5m, total 10m; B's 50m,
 *   2.5m, 2.5m, 5m; the month is unchanged.
 * LATE, paid 90m on 30 September (P), tax 5m + 5m on 2 October (T):
 * - before: September's base is 90m, 4.5m + 4.5m, named as no tax recorded;
 *   October has T alone, base 10m;
 * - T → P: September's base 100m, 5m + 5m, tying to the ledger with T;
 *   October has nothing for LATE; both months say "Changed by a link saved
 *   on …"; the VAT return keeps T's VAT in October, the month withheld, and
 *   01/NTNN says so in both months (the lead, 12-18).
 * OTHER, paid 40m on 30 November, CIT 2m alone on 2 December, linked: the
 *   moved entry has no VAT, so nothing is said of 01/GTGT.
 */
import test from 'tape';
import {
  FCT_RETURN_CHOICE,
  TAX_FOR_PAYMENT,
} from 'models/regionalModels/vn/fctReturnChoices';
import { companyToday } from 'models/companyTimeZone';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { linkLimit } from '../fctTaxForPayment';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { APPROVER_ACTION } from '../selfApproval';
import { readFctReturn } from '../tools/fctReturn';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-fct-tax-link-01234567';
const AGENT = 'test-agent-token-fct-tax-link-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const MANY = 'Two Payments (synthetic)';
const LATE = 'Tax Next Month (synthetic)';
const OTHER = 'Someone Else (synthetic)';
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `tax-link-${++seq}`,
    agentId: 'sample-agent',
    reason: 'synthetic contract',
    ...input,
  });
type Line = [string, string | null, number, number];
/** A posted entry: [account, party, debit, credit], in millions. */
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
const je = (name: string) => ({ schemaName: 'JournalEntry', name });
async function link(
  party: string,
  withholding: string,
  payment: string | null,
  token = TOKEN
) {
  try {
    const r = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          fctTaxForPayment: {
            party,
            withholding: je(withholding),
            payment: payment ? je(payment) : null,
          },
          approverId: 'Owner (synthetic)',
          approverKind: 'human',
          reason: 'the accountant said which payment',
        },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    return r.payload.success === false
      ? {
          status: r.status,
          code: r.payload.code,
          field: r.payload.details?.field,
          message: r.payload.message ?? r.payload.error,
        }
      : r.payload.fctTaxForPaymentRequest;
  } catch (e) {
    const err = e as Any;
    return {
      code: err.code,
      field: err.details?.field,
      message: String(err.message),
    };
  }
}
const one = (period: string, name: string) =>
  read('get_fct_return', { period, payment: je(name) });
const month = (period: string) => read('get_fct_return', { period });
const row = (r: Any, party: string) =>
  r.contractors.find((c: Any) => c.party === party);
const cols = (c: Any) =>
  c ? [c.columns['7'], c.columns['9'], c.columns['13'], c.columns['14']] : null;
const codes = (r: Any) => r.issues.map((i: Any) => i.code) as string[];
const issue = (r: Any, code: string) =>
  r.issues.find((i: Any) => i.code === code);
const count = async (schema: string, filters: Record<string, string> = {}) =>
  ((await fyo.db.getAllRaw(schema, { fields: ['name'], filters })) as Any[])
    .length;

const n: Record<string, string> = {};
test('setup: two contractors, and someone else', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  for (const name of [MANY, LATE, OTHER]) {
    await write('create_party', { name, role: 'Supplier' });
    await write('set_party_foreign_contractor', {
      party: name,
      foreignContractor: true,
      vatGroup: 'services',
      citLine: 'services',
      priceIncludesTax: true,
    });
  }
  n.A = await payOnly(MANY, '2026-10-05', 90);
  n.B = await payOnly(MANY, '2026-10-12', 45);
  n.TA = await taxOnly(MANY, '2026-10-15', 5);
  n.TB = await taxOnly(MANY, '2026-10-16', 2.5);
  n.P = await payOnly(LATE, '2026-09-30', 90);
  n.T = await taxOnly(LATE, '2026-10-02', 5);
  n.TOO_LATE = await taxOnly(LATE, '2026-11-02', 1);
  n.OTHER_TAX = await taxOnly(OTHER, '2026-10-03', 1);
  n.JUNE = await payOnly(OTHER, '2026-06-30', 10);
  n.JULY_TAX = await taxOnly(OTHER, '2026-07-02', 0.5);
  n.OTHER_PAY = await payOnly(OTHER, '2026-10-18', 20);
  // Pays and withholds in one entry: its tax is its own payment's.
  n.OTHER_BOTH = await entry('2026-10-20', [
    ['331', OTHER, 100, 0],
    [BANK, null, 0, 90],
    ['33311', null, 0, 5],
    ['3334', null, 0, 5],
  ]);
  t.end();
});

test('the limit: the end of the month after the payment', (t) => {
  t.equal(linkLimit('2026-09-30'), '2026-10-31');
  t.equal(linkLimit('2026-11-15'), '2026-12-31');
  t.equal(linkLimit('2026-12-05'), '2027-01-31', 'across a year');
  t.equal(linkLimit('2027-01-31'), '2027-02-28');
  t.end();
});

test('before any link: no figures for either payment, the month whole', async (t) => {
  const a = await one('2026-10', n.A);
  t.deepEqual(a.contractors, [], 'never a guessed split');
  t.ok(codes(a).includes('FCT_PAYMENT_UNLINKED'));
  t.ok(
    issue(a, 'FCT_PAYMENT_UNLINKED').message.includes("this payment's page"),
    'the next step is the link'
  );
  const oct = await month('2026-10');
  t.deepEqual(
    cols(row(oct, MANY)),
    ['150000000.00', '7500000.00', '7500000.00', '15000000.00'],
    'MANY: 150m settled, 5% and 5%'
  );
  t.deepEqual(oct.taxLinks, {
    here: [],
    linkedIn: [],
    linkedOut: [],
    stale: [],
  });
  const sep = await month('2026-09');
  t.deepEqual(
    cols(row(sep, LATE)),
    ['90000000.00', '4500000.00', '4500000.00', '9000000.00'],
    'LATE in September: 90m, no tax recorded in the month'
  );
  t.ok(codes(sep).includes('FCT_TAX_NOT_RECORDED'));
  t.ok(
    issue(sep, 'FCT_TAX_NOT_RECORDED').message.includes('owner links'),
    'with the way to link it'
  );
  t.deepEqual(
    cols(row(oct, LATE)),
    ['10000000.00', '500000.00', '500000.00', '1000000.00'],
    'LATE in October: T alone'
  );
});

test('the question on a payment’s page: only what saving accepts', async (t) => {
  const a = (await one('2026-10', n.A)).payment.linkQuestion;
  const at = (d: string) => ({ schemaName: 'JournalEntry', name: n[d] });
  const choice = (d: string, date: string, paid: string) => ({
    ...at(d),
    date,
    paid,
  });
  t.deepEqual(
    a,
    [
      {
        party: MANY,
        entries: [
          {
            withholding: { ...at('TA'), date: '2026-10-15' },
            vat: '5000000.00',
            cit: '5000000.00',
            linkedTo: null,
            choices: [
              choice('A', '2026-10-05', '90000000.00'),
              choice('B', '2026-10-12', '45000000.00'),
            ],
          },
          {
            withholding: { ...at('TB'), date: '2026-10-16' },
            vat: '2500000.00',
            cit: '2500000.00',
            linkedTo: null,
            choices: [
              choice('A', '2026-10-05', '90000000.00'),
              choice('B', '2026-10-12', '45000000.00'),
            ],
          },
        ],
      },
    ],
    'A: both tax entries, A first, then the newest'
  );
  const b = (await one('2026-10', n.B)).payment.linkQuestion;
  t.deepEqual(
    b[0].entries[0].choices.map((c: Any) => c.name),
    [n.B, n.A],
    'B first on its own page'
  );
  const p = (await one('2026-09', n.P)).payment.linkQuestion;
  t.deepEqual(
    p[0].entries.map((e: Any) => [
      e.withholding.name,
      e.choices.map((c: Any) => c.name),
    ]),
    [[n.T, [n.P]]],
    'P: T from October, not the entry of 2 November'
  );
  t.deepEqual(
    (await one('2026-10', n.OTHER_PAY)).payment.linkQuestion,
    [],
    'OTHER_PAY: the tax before it and the entry that pays too, never offered'
  );
  // Each pair offered saves; each is then taken away.
  for (const q of [...a, ...p])
    for (const e of q.entries)
      for (const c of e.choices) {
        const r = await link(q.party, e.withholding.name, c.name);
        t.equal(r.changed, true, `${e.withholding.name} → ${c.name} saves`);
        await link(q.party, e.withholding.name, null);
      }
});

test('the question: an entry holding two contractors’ tax is never offered', async (t) => {
  const shared = await entry('2026-10-17', [
    ['331', MANY, 2, 0],
    ['331', OTHER, 2, 0],
    ['33311', null, 0, 2],
    ['3334', null, 0, 2],
  ]);
  const names = (await one('2026-10', n.A)).payment.linkQuestion.flatMap(
    (q: Any) => q.entries.map((e: Any) => e.withholding.name)
  );
  t.deepEqual(names, [n.TA, n.TB], 'A: its own two, not the shared one');
  // Cancelled again, so the months below are as they were.
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: shared,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'test entry',
    },
    TOKEN
  );
  await write('cancel_document', { schemaName: 'JournalEntry', name: shared });
});

test('refused, nothing saved: the field named', async (t) => {
  const before = [await count(FCT_RETURN_CHOICE), await count(APPROVER_ACTION)];
  const pays = await link(MANY, n.A, n.B);
  t.equal(pays.field, 'fctTaxForPayment.withholding', 'an entry that pays');
  t.ok(/pays .* too/.test(pays.message), pays.message);
  const both = await link(OTHER, n.OTHER_BOTH, n.OTHER_PAY);
  t.equal(both.field, 'fctTaxForPayment.withholding', 'pays and withholds');
  t.ok(/pays .* too, so its tax stays/.test(both.message), both.message);
  const other = await link(MANY, n.OTHER_TAX, n.A);
  t.equal(other.field, 'fctTaxForPayment.withholding', "another's tax");
  const notPay = await link(MANY, n.TA, n.TB);
  t.equal(
    notPay.field,
    'fctTaxForPayment.payment',
    'a tax entry as the payment'
  );
  const self = await link(MANY, n.TA, n.TA);
  t.equal(self.field, 'fctTaxForPayment.payment');
  const otherPay = await link(MANY, n.TA, n.P);
  t.equal(otherPay.field, 'fctTaxForPayment.payment', "LATE's payment");
  const june = await link(OTHER, n.JULY_TAX, n.JUNE);
  t.equal(june.field, 'fctTaxForPayment.payment', 'a payment before July 2026');
  t.ok(/Art\. 100\.1/.test(june.message));
  const before5 = await link(MANY, n.TA, n.B);
  t.notOk(before5.field, 'the tax after its payment: TA 15 Oct, B 12 Oct');
  await link(MANY, n.TA, null);
  const early = await link(LATE, n.T, n.A);
  t.equal(early.field, 'fctTaxForPayment.payment', 'not LATE’s payment');
  const late = await link(LATE, n.TOO_LATE, n.P);
  t.equal(
    late.field,
    'fctTaxForPayment.withholding',
    'after the end of October'
  );
  for (const word of [
    '2026-10-31',
    // 30 September + 10 days is Saturday 10 October: Monday the 12th.
    'due on 2026-10-12',
    'Circular 89/2026 Art. 30.2(a)',
    'accountant',
    'one entry',
  ])
    t.ok(late.message.includes(word), word);
  t.equal(
    late.message.includes('has passed'),
    (await companyToday(fyo)) > '2026-10-12',
    'the due date said passed only when it has'
  );
  const agent = await link(MANY, n.TA, n.A, AGENT);
  t.ok(agent.status === 401 || agent.status === 403, 'not the agent');
  t.deepEqual(
    [await count(FCT_RETURN_CHOICE), await count(APPROVER_ACTION)],
    [before[0] + 2, before[1] + 2],
    'only the one link saved and taken away recorded anything'
  );
});

test('TA → A and TB → B: each payment has its own figures; the month is the same', async (t) => {
  const rows0 = await count(FCT_RETURN_CHOICE, { choice: TAX_FOR_PAYMENT });
  const saved = await link(MANY, n.TA, n.A);
  t.equal(saved.changed, true);
  t.deepEqual(saved.after, je(n.A));
  t.ok(saved.actionId, 'one approver action');
  t.ok(saved.words.includes(n.TA) && saved.words.includes(n.A), saved.words);
  t.equal((await link(MANY, n.TA, n.A)).changed, false, 'the same again');
  await link(MANY, n.TB, n.B);
  t.equal(
    await count(FCT_RETURN_CHOICE, { choice: TAX_FOR_PAYMENT }),
    rows0 + 2,
    'a row for each change, none for the same again'
  );

  const a = await one('2026-10', n.A);
  t.deepEqual(
    cols(row(a, MANY)),
    ['100000000.00', '5000000.00', '5000000.00', '10000000.00'],
    'A: 90m and its tax, 10m'
  );
  t.deepEqual(
    a.payment.linkedTax.map((l: Any) => [l.withholding.name, l.savedOn]),
    [[n.TA, await companyToday(fyo)]],
    'the entry named, with the day it was linked'
  );
  t.notOk(codes(a).includes('FCT_PAYMENT_UNLINKED'));
  t.notOk(codes(a).includes('LEDGER_DIFFERS'), 'TA holds exactly that');
  const b = await one('2026-10', n.B);
  t.deepEqual(
    cols(row(b, MANY)),
    ['50000000.00', '2500000.00', '2500000.00', '5000000.00'],
    'B: 45m and its 5m'
  );
  const oct = await month('2026-10');
  t.deepEqual(
    cols(row(oct, MANY)),
    ['150000000.00', '7500000.00', '7500000.00', '15000000.00'],
    'the month: the two add up to it, unchanged'
  );
  t.deepEqual(
    oct.taxLinks.here.map((l: Any) => [l.withholding.name, l.payment.name]),
    [
      [n.TA, n.A],
      [n.TB, n.B],
    ]
  );
  t.notOk(codes(oct).includes('FCT_LINK_MOVED'), 'nothing moved months');
  const ta = row(oct, MANY).withholdings.find((w: Any) => w.name === n.TA);
  t.deepEqual(ta.linkedTo, je(n.A), 'the row says whose it is');
  t.notOk('postedIn' in ta, 'posted in this month');
});

test('T → P across a month: September takes it, October names where it went', async (t) => {
  const saved = await link(LATE, n.T, n.P);
  t.equal(saved.changed, true);
  const today = await companyToday(fyo);

  const sep = await month('2026-09');
  t.deepEqual(
    cols(row(sep, LATE)),
    ['100000000.00', '5000000.00', '5000000.00', '10000000.00'],
    'September: 90m paid and its 10m tax'
  );
  t.notOk(codes(sep).includes('FCT_TAX_NOT_RECORDED'), 'its tax is known');
  t.notOk(codes(sep).includes('LEDGER_DIFFERS'), 'ties, with T counted here');
  const t0 = row(sep, LATE).withholdings.find((w: Any) => w.name === n.T);
  t.deepEqual(
    [t0.date, t0.postedIn, t0.linkedTo, t0.linkedOn],
    ['2026-10-02', '2026-10', je(n.P), today],
    'T on its row: posted in October, linked to P'
  );
  t.deepEqual(
    sep.taxLinks.linkedIn.map((l: Any) => [
      l.withholding.name,
      l.withholding.date,
      l.payment.name,
      l.payment.date,
    ]),
    [[n.T, '2026-10-02', n.P, '2026-09-30']]
  );
  const moved = issue(sep, 'FCT_LINK_MOVED');
  t.ok(moved, 'named on September');
  t.ok(
    moved.message.startsWith(`Changed by a link saved on ${today}`),
    moved.message
  );
  t.ok(moved.message.includes('supplementary'), 'filed before: ask');
  // The lead, 12-18: 01/GTGT keeps T's VAT in October, said on 01/NTNN.
  t.ok(
    moved.message.includes(
      'Its VAT stays on 01/GTGT in 2026-10, the month it was withheld'
    ),
    moved.message
  );
  t.ok(moved.message.includes('two returns show this VAT in different months'));
  t.equal(sep.taxLinks.linkedIn[0].vatStaysIn, '2026-10');
  t.equal(sep.totals[14], '10000000.00');

  const oct = await month('2026-10');
  t.deepEqual(
    cols(row(oct, LATE)),
    ['0.00', '0.00', '0.00', '0.00'],
    'October: nothing of LATE left'
  );
  t.equal(row(oct, LATE).movement, false);
  t.deepEqual(
    oct.taxLinks.linkedOut.map((l: Any) => [
      l.withholding.name,
      l.payment.name,
    ]),
    [[n.T, n.P]]
  );
  const out = issue(oct, 'FCT_LINK_MOVED');
  t.ok(out.message.includes('counts in 2026-09, and not here'), out.message);
  t.ok(out.message.includes(`Changed by a link saved on ${today}`));
  t.ok(
    out.message.includes('Its VAT stays on 01/GTGT in 2026-10'),
    'October says the VAT stays here on 01/GTGT'
  );
  t.equal(oct.taxLinks.linkedOut[0].vatStaysIn, '2026-10');
  t.equal(row(oct, LATE).ledger.ties, true, 'never a difference for LATE');
  t.deepEqual(
    cols(row(oct, MANY)),
    ['150000000.00', '7500000.00', '7500000.00', '15000000.00'],
    'MANY untouched'
  );

  const p = await one('2026-09', n.P);
  t.deepEqual(
    cols(row(p, LATE)),
    ['100000000.00', '5000000.00', '5000000.00', '10000000.00'],
    "P's own return: the same"
  );
  t.deepEqual(
    p.payment.linkedTax.map((l: Any) => l.withholding.name),
    [n.T]
  );
});

test('the VAT return keeps T in October, the month withheld', async (t) => {
  const ctx = { fyo } as Any;
  const contractors = [{ party: LATE }];
  const sep = (await readFctReturn(
    ctx,
    { period: '2026-09', contractors } as Any,
    { allForms: true }
  )) as Any;
  t.equal(row(sep, LATE).columns['9'], '4500000.00', 'September: 90m alone');
  const oct = (await readFctReturn(
    ctx,
    { period: '2026-10', contractors } as Any,
    { allForms: true }
  )) as Any;
  t.equal(row(oct, LATE).columns['9'], '500000.00', 'October: T');
  t.deepEqual(oct.taxLinks.linkedOut, [], 'no link read for 01/GTGT');
});

test('taken away: as before; a cancelled entry makes a link stale, named', async (t) => {
  const off = await link(MANY, n.TB, null);
  t.equal(off.changed, true);
  t.equal(off.after, null);
  t.ok(off.words.includes('no longer linked'));
  t.equal((await link(MANY, n.TB, null)).changed, false, 'nothing to take');
  t.deepEqual((await one('2026-10', n.B)).contractors.length, 0, 'B: none');
  t.deepEqual(
    cols(row(await one('2026-10', n.A), MANY)),
    ['100000000.00', '5000000.00', '5000000.00', '10000000.00'],
    'A keeps its link'
  );

  // Cancel T (through its own approval): September loses it, named.
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: n.T,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'recorded twice',
    },
    TOKEN
  );
  await write('cancel_document', { schemaName: 'JournalEntry', name: n.T });
  const sep = await month('2026-09');
  t.deepEqual(
    cols(row(sep, LATE)),
    ['90000000.00', '4500000.00', '4500000.00', '9000000.00'],
    'September: back to what was paid'
  );
  const stale = issue(sep, 'FCT_LINK_STALE');
  t.ok(stale, 'the link named, not used');
  t.ok(stale.message.includes(n.T) && stale.message.includes(n.P));
  t.deepEqual(
    sep.taxLinks.stale.map((x: Any) => [x.withholding.name, x.reason]),
    [[n.T, 'withholdingGone']],
    'named, with the reason the page words'
  );
  t.notOk(codes(sep).includes('FCT_LINK_MOVED'));
});

test('a moved entry with no VAT: nothing said about 01/GTGT', async (t) => {
  const pay = await payOnly(OTHER, '2026-11-30', 40);
  // CIT only: 2m on 3334, no VAT.
  const cit = await entry('2026-12-02', [
    ['331', OTHER, 2, 0],
    ['3334', null, 0, 2],
  ]);
  t.equal((await link(OTHER, cit, pay)).changed, true);
  const nov = await month('2026-11');
  t.deepEqual(
    nov.taxLinks.linkedIn.map((l: Any) => [l.withholding.name, l.vatStaysIn]),
    [[cit, null]],
    'linked in, no VAT month'
  );
  const moved = issue(nov, 'FCT_LINK_MOVED');
  t.ok(moved.message.includes(cit), moved.message);
  t.notOk(moved.message.includes('01/GTGT'), 'no VAT, no word of 01/GTGT');
  const dec = await month('2026-12');
  t.deepEqual(
    dec.taxLinks.linkedOut.map((l: Any) => l.vatStaysIn),
    [null]
  );
  t.notOk(issue(dec, 'FCT_LINK_MOVED').message.includes('01/GTGT'));
});

closeTestFyo(fyo, __filename);
