/**
 * Pacioli (#105 piece 105-2a, core-dev; plan-105 §2 with the 12-12
 * corrections; Product/UX words-105-2a): a private foundation's Grant
 * record and its model (models/foundation/grants.ts, Grant.ts).
 *
 * - The refusals at save, word for word: not a foundation, the recipient
 *   status, the purpose (the seven words, case, spaces and trailing
 *   punctuation aside, echoing what was typed), conditional, the amount.
 * - The entries: the commitment's shape and amount, one commitment, a
 *   payment's account (2500 after a commitment, 5500 when paid on
 *   approval), overpaying and over-reducing (drafts counted), and the same
 *   checks again when an edited entry is posted.
 * - What's left, from posted entries only; a cancelled entry no longer
 *   counts; the history line; a grant awaiting its commitment counts
 *   nowhere.
 * - Part XIV 3a (paid in the year) and 3b (approved in the year, left at
 *   its end; an older grant not again).
 * Synthetic figures and parties only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import {
  grantHistoryWords,
  grantsPartXIV,
  grantStates,
  partXIV3bWords,
  VAGUE_PURPOSES,
} from 'models/foundation/grants';
import { toAgentToolError } from '../errors';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];
const READING = 'Reading Bridge (synthetic)';
const CLINIC = 'Harbor Clinic (synthetic)';
const BANK = '1010';

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Grant Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [READING, CLINIC])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

async function numbers(fyo: Fyo) {
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  return (n: string) => {
    const name = m.get(n);
    if (!name) throw new Error(`no account ${n}`);
    return name;
  };
}

/** A draft entry: [account number, debit, credit, party?]. */
async function draft(
  fyo: Fyo,
  date: string,
  rows: [string, number, number, string?][]
): Promise<Doc> {
  const n = await numbers(fyo);
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account: n(account),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  return je;
}

const posted = async (
  fyo: Fyo,
  date: string,
  rows: [string, number, number, string?][]
) => {
  const je = await draft(fyo, date, rows);
  await je.submit();
  return je;
};

async function grant(fyo: Fyo, over: Record<string, unknown> = {}) {
  const g = fyo.doc.getNewDoc(ModelNameEnum.Grant, {
    grantee: READING,
    recipientStatus: 'PC',
    purpose: 'After-school reading program, 2026–27',
    approvedOn: '2026-03-10',
    amount: fyo.pesa(30000),
    unconditional: true,
    ...over,
  } as Any);
  await g.sync();
  return g;
}

async function link(g: Doc | string, kind: string, je: Doc) {
  // Fresh from the database: a refused save leaves the cached doc dirty.
  const name = typeof g === 'string' ? g : (g.name as string);
  const fresh = await fyo.doc.getDoc(ModelNameEnum.Grant, name);
  await fresh.load();
  await fresh.append('entries', { kind, journalEntry: je.name } as Any);
  await fresh.sync();
}

async function refusal(p: Promise<unknown>): Promise<[string, string] | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const x = toAgentToolError(e);
    return [String(x.details?.reason ?? x.code), x.message];
  }
}

const stateOf = async (fyo: Fyo, name: string, asOf?: string) =>
  (await grantStates(fyo, asOf)).find((s) => s.name === name)!;

let fyo: Fyo;

test('the refusals at save, word for word (Product/UX words-105-2a)', async (t) => {
  fyo = await company('private-foundation');
  const charity = await company('nonprofit');
  t.deepEqual(
    await refusal(grant(charity)),
    [
      'NOT_A_FOUNDATION',
      "Grants are for a private foundation's books: Grant Sample nonprofit (synthetic) isn't one on 2026-03-10, the board's approval date (Settings, Type of organization). Nothing was saved.",
    ],
    'a public charity keeps no grants'
  );
  const status = await refusal(grant(fyo, { recipientStatus: 'Other' }));
  t.deepEqual(
    status,
    [
      'GRANT_STATUS_UNKNOWN',
      "'Other' isn't one of Form 990-PF's recipient statuses (PC, PF, POF, EOF, GOV, SO I, SO II, SO III FI, SO III NFI, SO-DP, TPS, NC, I). Nothing was saved.",
    ],
    "not one of the form's 13 codes (there is no 'Other')"
  );
  t.deepEqual(
    await refusal(grant(fyo, { purpose: '  Educational. ' })),
    [
      'GRANT_PURPOSE_VAGUE',
      "Say what the grant is for, for example 'after-school reading program, 2026–27': Form 990-PF lists each grant's purpose, so 'Educational.' alone isn't enough. Nothing was saved.",
    ],
    'what was typed is echoed; case, spaces and trailing punctuation aside'
  );
  const vague: string[] = [];
  for (const w of VAGUE_PURPOSES)
    vague.push(
      (await refusal(grant(fyo, { purpose: w.toUpperCase() })))?.[0] ?? 'saved'
    );
  t.deepEqual(
    vague,
    VAGUE_PURPOSES.map(() => 'GRANT_PURPOSE_VAGUE'),
    'each of the seven words (grant, contribution, gift, charitable, educational, religious, scientific)'
  );
  t.equal(
    await refusal(
      grant(fyo, { purpose: 'Educational scholarships for nursing students' })
    ),
    null,
    'a purpose that says more is fine'
  );
  t.deepEqual(
    await refusal(grant(fyo, { unconditional: false })),
    [
      'GRANT_CONDITIONAL',
      "This grant has conditions that aren't met yet, so it isn't booked as payable. Record it when the conditions are met. Nothing was saved.",
    ],
    'a conditional grant'
  );
  t.deepEqual(
    await refusal(grant(fyo, { amount: fyo.pesa(0) })),
    [
      'GRANT_AMOUNT',
      "A grant's amount must be more than 0. Nothing was saved.",
    ],
    'the amount'
  );
  t.end();
});

test("the commitment, payments and a reduction: what's left from posted entries only", async (t) => {
  const g = await grant(fyo);
  const name = g.name as string;
  // The commitment's shape and amount (Product/UX S4 G3: the rule).
  const short = await draft(fyo, '2026-03-10', [
    ['5500', 25000, 0],
    ['2500', 0, 25000, READING],
  ]);
  t.deepEqual(
    await refusal(link(g, 'commitment', short)),
    [
      'GRANT_ENTRY_MISMATCH',
      `${
        short.name as string
      } doesn't book this grant: a commitment for it must name ${READING} on Grants payable (2500) for 30,000.00. Nothing was saved.`,
    ],
    'a commitment for another amount'
  );
  const g2 = await fyo.doc.getDoc(ModelNameEnum.Grant, name);
  const commit = await draft(fyo, '2026-03-10', [
    ['5500', 30000, 0],
    ['2500', 0, 30000, READING],
  ]);
  await link(g2, 'commitment', commit);
  const waiting = await stateOf(fyo, name);
  t.deepEqual(
    [waiting.awaiting, waiting.left.float, grantHistoryWords(waiting)],
    [
      true,
      30000,
      "Approved by the board 2026-03-10 · 30,000.00 · not counted yet: its commitment entry isn't posted",
    ],
    'awaiting its commitment: counted nowhere (G4, Product/UX S4)'
  );
  t.deepEqual(
    (await grantsPartXIV(fyo, '2026-01-01', '2026-12-31')).approvedNotPaid,
    [],
    'not on Part XIV before the commitment posts'
  );
  const again = await draft(fyo, '2026-03-11', [
    ['5500', 30000, 0],
    ['2500', 0, 30000, READING],
  ]);
  t.deepEqual(
    await refusal(link(g2, 'commitment', again)),
    [
      'GRANT_COMMITMENT_TWICE',
      `${name} already has its commitment (${
        commit.name as string
      }). Nothing was saved.`,
    ],
    'one commitment'
  );
  const g3 = await fyo.doc.getDoc(ModelNameEnum.Grant, name);
  await commit.submit();
  const pay = await posted(fyo, '2026-05-01', [
    ['2500', 18000, 0, READING],
    [BANK, 0, 18000],
  ]);
  await link(g3, 'payment', pay);
  const s = await stateOf(fyo, name);
  t.deepEqual(
    [s.awaiting, s.paid.float, s.left.float, grantHistoryWords(s)],
    [
      false,
      18000,
      12000,
      'Approved 2026-03-10 · 30,000.00 · paid 18,000.00 · 12,000.00 left',
    ],
    'the history line ✓'
  );
  t.equal(
    (await stateOf(fyo, name, '2026-04-30')).paid.float,
    0,
    'as of a day before the payment, nothing paid'
  );
  const noBank = await draft(fyo, '2026-05-03', [
    ['2500', 1000, 0, READING],
    ['4920', 0, 1000],
  ]);
  t.equal(
    (await refusal(link(name, 'payment', noBank)))?.[0],
    'GRANT_ENTRY_MISMATCH',
    'a payment is paid from a bank or cash account'
  );
  const toBank = await draft(fyo, '2026-05-04', [
    ['2500', 1000, 0, READING],
    [BANK, 0, 1000],
  ]);
  t.equal(
    (await refusal(link(name, 'reduction', toBank)))?.[0],
    'GRANT_ENTRY_MISMATCH',
    'a reduction goes back to 5500 or 4920, not to the bank'
  );
  const wrong = await draft(fyo, '2026-05-02', [
    ['5500', 1000, 0],
    [BANK, 0, 1000],
  ]);
  t.deepEqual(
    await refusal(link(name, 'payment', wrong)),
    [
      'GRANT_ENTRY_MISMATCH',
      `${
        wrong.name as string
      } doesn't book this grant: a payment for it must name ${READING} on Grants payable (2500), paid from a bank or cash account for the same amount. Nothing was saved.`,
    ],
    'after a commitment, a payment is on 2500'
  );
  const over = await draft(fyo, '2026-06-01', [
    ['2500', 17000, 0, READING],
    [BANK, 0, 17000],
  ]);
  t.deepEqual(
    await refusal(link(name, 'payment', over)),
    [
      'GRANT_OVERPAID',
      "This payment is 5,000.00 more than what's left on the grant (12,000.00 left). Nothing was saved. Pay up to 12,000.00, or, if the board approved more, record the extra as a grant of its own.",
    ],
    'overpaying (Q2, the lead and Product/UX)'
  );
  const reduce = await posted(fyo, '2026-11-02', [
    ['2500', 5000, 0, READING],
    ['5500', 0, 5000],
  ]);
  await link(name, 'reduction', reduce);
  const r = await stateOf(fyo, name);
  t.equal(
    grantHistoryWords(r),
    'Approved 2026-03-10 · 30,000.00 · paid 18,000.00 · 7,000.00 left · reduced 5,000.00 on 2026-11-02',
    'a reduction in the history'
  );
  const reduceOver = await draft(fyo, '2026-11-03', [
    ['2500', 8000, 0, READING],
    ['4920', 0, 8000],
  ]);
  t.deepEqual(
    await refusal(link(name, 'reduction', reduceOver)),
    [
      'GRANT_REDUCTION_OVER',
      "This reduction is 1,000.00 more than what's left on the grant (7,000.00 left). Nothing was saved. Reduce by up to 7,000.00.",
    ],
    'reducing by more than what is left (4920 for an earlier year accepted as the shape)'
  );
  // A draft payment that fits, edited after linking: refused when posted.
  const later = await draft(fyo, '2026-12-01', [
    ['2500', 7000, 0, READING],
    [BANK, 0, 7000],
  ]);
  await link(name, 'payment', later);
  const more = await draft(fyo, '2026-12-02', [
    ['2500', 1000, 0, READING],
    [BANK, 0, 1000],
  ]);
  t.deepEqual(
    await refusal(link(name, 'payment', more)),
    [
      'GRANT_OVERPAID',
      "This payment is 1,000.00 more than what's left on the grant: 0.00, after 7,000.00 waiting for approval. Nothing was saved. Pay up to 0.00, or, if the board approved more, record the extra as a grant of its own.",
    ],
    'drafts count, and the refusal says so (Product/UX asbuilt Q3)'
  );
  t.equal(
    grantHistoryWords(await stateOf(fyo, name)),
    'Approved 2026-03-10 · 30,000.00 · paid 18,000.00 · 7,000.00 left · reduced 5,000.00 on 2026-11-02 · 7,000.00 waiting for approval',
    'the history line names what waits (Product/UX asbuilt S4)'
  );
  // core-verify r114 S2-1: an entry books one grant, once.
  t.deepEqual(
    await refusal(link(name, 'payment', later)),
    [
      'GRANT_ENTRY_TAKEN',
      `${
        later.name as string
      } is already this grant's payment: an entry books one grant, once. Nothing was saved.`,
    ],
    'the same entry twice on one grant'
  );
  const edited = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    later.name as string
  );
  for (const row of edited.accounts as Doc[]) {
    if (Number((row.debit as Any).float) > 0)
      await row.set('debit', fyo.pesa(9000));
    else await row.set('credit', fyo.pesa(9000));
  }
  const atPost = await refusal(edited.submit());
  t.deepEqual(
    atPost?.[0],
    'GRANT_OVERPAID',
    `an entry edited after it was linked is checked again when posted: ${atPost?.[1]}`
  );
  t.equal(
    (await stateOf(fyo, name)).left.float,
    7000,
    'the draft counted nowhere'
  );
  const commitDoc = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    commit.name as string
  );
  t.deepEqual(
    await refusal(commitDoc.cancel()),
    [
      'GRANT_COMMITMENT_IN_USE',
      `${
        commit.name as string
      } can't be cancelled: it is grant ${name}'s commitment, and ${
        pay.name as string
      }, ${
        reduce.name as string
      } are posted against it. Cancel those first. Nothing was cancelled.`,
    ],
    'a commitment is not cancelled under posted payments and reductions (core-verify r114 S2-2)'
  );
  await pay.cancel();
  t.equal(
    (await stateOf(fyo, name)).left.float,
    25000,
    'a cancelled payment no longer counts'
  );
  const rest = await draft(fyo, '2026-12-15', [
    ['2500', 18000, 0, READING],
    [BANK, 0, 18000],
  ]);
  t.equal(
    await refusal(link(name, 'payment', rest)),
    null,
    'nor at save: 18,000.00 fits (30,000.00 less the reduction and the 7,000.00 draft)'
  );
  t.end();
});

test('core-verify r114: the commitment on the board’s day; each side the whole amount; an entry on one grant only', async (t) => {
  const g = await grant(fyo, {
    purpose: 'Library books for two schools, 2026',
  });
  const name = g.name as string;
  const early = await draft(fyo, '2026-03-09', [
    ['5500', 30000, 0],
    ['2500', 0, 30000, READING],
  ]);
  t.deepEqual(
    await refusal(link(name, 'commitment', early)),
    [
      'GRANT_COMMITMENT_DATE',
      `${
        early.name as string
      } is dated 2026-03-09: a grant's commitment is dated the day the board approved it, 2026-03-10. Nothing was saved.`,
    ],
    'S3-1: a commitment on another day'
  );
  const split = await draft(fyo, '2026-03-10', [
    ['5500', 1, 0],
    ['6100', 29999, 0],
    ['2500', 0, 30000, READING],
  ]);
  t.equal(
    (await refusal(link(name, 'commitment', split)))?.[0],
    'GRANT_ENTRY_MISMATCH',
    'S3-2: the commitment puts the whole amount on 5500'
  );
  const commit = await draft(fyo, '2026-03-10', [
    ['5500', 30000, 0],
    ['2500', 0, 30000, READING],
  ]);
  await link(name, 'commitment', commit);
  const moved = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    commit.name as string
  );
  await moved.set('date', new Date('2026-03-11T00:00:00'));
  t.equal(
    (await refusal(moved.submit()))?.[0],
    'GRANT_COMMITMENT_DATE',
    'and again when posted with another date'
  );
  await moved.load();
  await moved.submit();
  const partBank = await draft(fyo, '2026-04-01', [
    ['2500', 1000, 0, READING],
    [BANK, 0, 900],
    ['4920', 0, 100],
  ]);
  t.equal(
    (await refusal(link(name, 'payment', partBank)))?.[0],
    'GRANT_ENTRY_MISMATCH',
    'S3-2: a payment takes the whole amount from the bank'
  );
  const partBack = await draft(fyo, '2026-04-02', [
    ['2500', 1000, 0, READING],
    ['5500', 0, 500],
    [BANK, 0, 500],
  ]);
  t.deepEqual(
    await refusal(link(name, 'reduction', partBack)),
    [
      'GRANT_ENTRY_MISMATCH',
      `${
        partBack.name as string
      } doesn't book this grant: a reduction for it must name ${READING} on Grants payable (2500), with the same amount back on Grants (5500), or on 4920 for an earlier year. Nothing was saved.`,
    ],
    'S3-2: a reduction puts the whole amount back'
  );
  const pay = await posted(fyo, '2026-04-03', [
    ['2500', 500, 0, READING],
    [BANK, 0, 500],
  ]);
  await link(name, 'payment', pay);
  const other = await grant(fyo, {
    purpose: 'Reading tutors, summer 2026',
    amount: fyo.pesa(500),
  });
  t.deepEqual(
    await refusal(link(other.name as string, 'payment', pay)),
    [
      'GRANT_ENTRY_TAKEN',
      `${
        pay.name as string
      } is already the payment of grant ${name}: an entry books one grant, once. Nothing was saved.`,
    ],
    'S2-1: one entry on two grants'
  );
  t.end();
});

test('paid on approval (no commitment): Dr 5500 / Cr bank; Part XIV 3a and 3b', async (t) => {
  const g = await grant(fyo, {
    grantee: CLINIC,
    recipientStatus: 'GOV',
    purpose: 'Free vaccination days, spring 2026',
    approvedOn: '2026-04-01',
    amount: fyo.pesa(4000),
    relationship: 'Employment',
  });
  const viaPayable = await draft(fyo, '2026-04-02', [
    ['2500', 4000, 0, CLINIC],
    [BANK, 0, 4000],
  ]);
  t.deepEqual(
    await refusal(link(g, 'payment', viaPayable)),
    [
      'GRANT_ENTRY_MISMATCH',
      `${
        viaPayable.name as string
      } doesn't book this grant: a payment on approval for it must be on Grants (5500), paid from a bank or cash account for the same amount. Nothing was saved.`,
    ],
    'with no commitment, a payment is on 5500 (an expense line names no party)'
  );
  const mixed = await draft(fyo, '2026-04-02', [
    ['5500', 4000, 0],
    ['2500', 100, 0, CLINIC],
    [BANK, 0, 4000],
    ['4920', 0, 100],
  ]);
  const short = await draft(fyo, '2026-04-02', [
    ['5500', 4000, 0],
    [BANK, 0, 3000],
    ['4920', 0, 1000],
  ]);
  t.equal(
    (await refusal(link(g, 'payment', short)))?.[0],
    'GRANT_ENTRY_MISMATCH',
    'a payment on approval takes the whole amount from the bank (core-verify r114 S3-2)'
  );
  t.equal(
    (await refusal(link(g, 'payment', mixed)))?.[0],
    'GRANT_ENTRY_MISMATCH',
    'a payment on approval touches no 2500'
  );
  const pay = await posted(fyo, '2026-04-02', [
    ['5500', 4000, 0],
    [BANK, 0, 4000],
  ]);
  await link(g.name as string, 'payment', pay);
  const xiv = await grantsPartXIV(fyo, '2026-01-01', '2026-12-31');
  const rows = (r: Any[]) =>
    r.map((x) => [
      x.recipient,
      x.relationship,
      x.recipientStatus,
      x.purpose,
      x.amount.float,
    ]);
  t.deepEqual(
    [rows(xiv.paid), rows(xiv.approvedNotPaid)],
    [
      [
        [READING, 'None', 'PC', 'Library books for two schools, 2026', 500],
        [
          CLINIC,
          'Employment',
          'GOV',
          'Free vaccination days, spring 2026',
          4000,
        ],
      ],
      [
        [READING, 'None', 'PC', 'After-school reading program, 2026–27', 25000],
        [READING, 'None', 'PC', 'Library books for two schools, 2026', 29500],
      ],
    ],
    "3a: paid in 2026 (the first grant's payment was cancelled); 3b: approved in 2026, left at its end"
  );
  t.deepEqual(
    [
      (await grantsPartXIV(fyo, '2027-01-01', '2027-12-31')).approvedNotPaid,
      (await grantsPartXIV(fyo, '2027-01-01', '2027-12-31')).paid,
      partXIV3bWords(2027),
    ],
    [
      [],
      [],
      "Part XIV line 3b lists only grants approved in 2027: an older grant still unpaid isn't listed again (Form 990-PF instructions).",
    ],
    '3b: a grant approved in 2026, still unpaid, is not in 2027’s list'
  );
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
