/**
 * Pacioli (core r100; plan team/core-dev/plan-vn-year-start-4212.md, accepted
 * by the lead): Vietnam's year start. At the start of each fiscal year,
 * last year's profit moves from 4212 ("năm nay") to 4211 ("năm trước"; TT99
 * "lũy kế đến cuối năm trước"): Circular 133 Điều 55; Circular 99 Appendix II
 * TK 421 3(e) and Circular 200 Điều 74.3(e) give the entries (a profit Nợ
 * 4212 / Có 4211, a loss the other way).
 *
 * - **With the close:** create_draft_closing_entries drafts it last, a
 *   `Closing Entry` dated the fiscal year's first day, of 4212's balance
 *   after the close; one batch approval covers it.
 * - **Two closings** (TT133, a calendar year; TT99, a year from 1 April):
 *   4211 and 4212 after each, a dividend from last year's profit between
 *   (TT133 to 3388, TT99 to 332), a loss year, a zero year (no entry).
 *   TT133's B01a 417 doesn't move with it; TT99's B01-DN 420a ← 4211 and
 *   420b ← 4212.
 * - **Held:** posted only at 4212's balance as it stands; the closing
 *   entries it follows aren't cancelled while it is posted, nor an earlier
 *   year start while a later one is.
 * - **Catch-up** (`yearStartOnly`) for years closed without it, oldest first;
 *   get_period_close_check names them; a locked day is refused.
 * - **yearStartTransfer(fyo, year)**, the helper for an opening.
 * - **Other countries:** the closing drafts byte for byte as before.
 *
 * Synthetic names and amounts only (rule 9).
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import * as yearEnd from 'models/closing/yearEnd';
import { setPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// New exports, read loosely so this file fails as a test before they exist.
const Y = yearEnd as Any;

const APPROVER_TOKEN = 'test-approver-token-yearstart-0123456789';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'yearstart-agent',
      reason: 'year start test',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>): Promise<Any> => {
    try {
      await fn();
    } catch (e) {
      return e;
    }
    return null;
  };
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  const post = async (names: string[]) => {
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== names.length) {
      throw new Error(
        `posted ${String(out.posted)}: ${JSON.stringify(out.stoppedAt)}`
      );
    }
    return req.batch;
  };
  /** A year's income and expense, posted. */
  const year = async (
    tag: string,
    dates: [string, string],
    income: string,
    expense: string,
    codes: { income: string; expense: string; cash: string }
  ) => {
    const a = await je(dates[0], `${tag}-IN`, [
      { account: codes.cash, debit: income },
      { account: codes.income, credit: income },
    ]);
    const b = await je(dates[1], `${tag}-EX`, [
      { account: codes.expense, debit: expense },
      { account: codes.cash, credit: expense },
    ]);
    await post([a, b]);
  };
  /** Balance (credit − debit) of the account with `code`, rows dated ≤ upTo. */
  const credit = async (code: string, upTo: string) => {
    const acc = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: code },
      })) as Any[]
    )[0].name as string;
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit'],
      filters: { account: acc, reverted: false },
    })) as Any[];
    let n = 0;
    for (const r of rows) {
      if (String(r.date).slice(0, 10) > upTo) continue;
      n += Number(r.credit ?? 0) - Number(r.debit ?? 0);
    }
    return n;
  };
  const jeRows = async (name: string) => {
    const doc = await fyo.doc.getDoc('JournalEntry', name, {
      skipDocumentCache: true,
    });
    return {
      entryType: doc.entryType,
      date: toCalendarDate(doc.date as Date) ?? String(doc.date),
      lines: ((doc.accounts ?? []) as Any[]).map((r) => [
        r.account,
        Number(r.debit?.float ?? r.debit ?? 0),
        Number(r.credit?.float ?? r.credit ?? 0),
      ]),
    };
  };
  const nameOf = async (code: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: code },
      })) as Any[]
    )[0].name as string;
  return { read, write, refused, je, post, year, credit, jeRows, nameOf };
}

const closeTool = (
  h: ReturnType<typeof helpers>,
  toDate: string,
  more: Record<string, unknown> = {}
) => h.write('create_draft_closing_entries', { toDate, ...more });
const draftNames = (out: Any) =>
  (out.drafts as Any[]).map((d) => d.name as string);

/* ================================================================== */
/* TT133, a calendar year: two closings, a loss, a zero year           */
/* ================================================================== */

const a = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(a, __filename, { fiscalYear: 2025 });
const A = helpers(a, 'tt133');
const CODES_A = { income: '5113-05', expense: '64227', cash: '1111' };

test('TT133 setup: 2025, a profit of 600,000', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await A.year(
    'Y25',
    ['2025-03-10', '2025-04-10'],
    '1000000',
    '400000',
    CODES_A
  );
  t.equal(
    await A.credit('4212', '2025-12-31'),
    0,
    '4212 empty before the close'
  );
});

let closeA25: Any;
test('pin 1: the close drafts the year start last, dated the next fiscal year’s first day', async (t) => {
  closeA25 = await closeTool(A, '2025-12-31');
  t.deepEqual(
    (closeA25.entries as Any[]).map((e) => e.purpose),
    ['income', 'expense', 'result', 'yearStart'],
    'four drafts: the year start last'
  );
  const ys = (closeA25.entries as Any[])[3].journalEntry.name as string;
  t.deepEqual(
    await A.jeRows(ys),
    {
      entryType: 'Closing Entry',
      date: '2026-01-01',
      lines: [
        [await A.nameOf('4212'), 600000, 0],
        [await A.nameOf('4211'), 0, 600000],
      ],
    },
    'Nợ 4212 / Có 4211 600,000, a Closing Entry dated 2026-01-01'
  );
  t.deepEqual(
    closeA25.yearStart,
    {
      date: '2026-01-01',
      amount: '600000.00',
      direction: 'profit',
      from: await A.nameOf('4212'),
      to: await A.nameOf('4211'),
    },
    '`yearStart` in the result'
  );
});

test('pin 1: posted in one batch; B01a 417 doesn’t move with it; 4211 opens the year, 4212 at 0', async (t) => {
  const names = draftNames(closeA25);
  const b01 = async () =>
    (
      await A.read('get_statutory_form', {
        form: 'VN-B01a-DNN',
        asOf: '2026-01-31',
      })
    ).lines.find((l: Any) => l.code === '417').amounts;
  await A.post(names.slice(0, 3));
  const before = await b01();
  await A.post(names.slice(3));
  t.deepEqual(await b01(), before, 'B01a 417 at 2026-01-31: unchanged');
  t.deepEqual(
    [
      await A.credit('4211', '2026-01-01'),
      await A.credit('4212', '2026-01-01'),
      await A.credit('4212', '2025-12-31'),
    ],
    [600000, 0, 600000],
    '4211 600,000 and 4212 0 from 2026-01-01; 4212 600,000 at 2025-12-31'
  );
});

test('pin 2: the second year, a dividend from last year’s profit (3388), its close', async (t) => {
  await A.year(
    'Y26',
    ['2026-05-10', '2026-06-10'],
    '2000000',
    '500000',
    CODES_A
  );
  const div = await A.je('2026-06-30', 'DIV-26', [
    { account: '4211', debit: '200000' },
    { account: '3388-05', credit: '200000' },
  ]);
  await A.post([div]);
  const close = await closeTool(A, '2026-12-31');
  t.deepEqual(
    close.yearStart?.amount,
    '1500000.00',
    'the year start: 1,500,000'
  );
  await A.post(draftNames(close));
  t.deepEqual(
    [
      await A.credit('4211', '2027-01-01'),
      await A.credit('4212', '2027-01-01'),
    ],
    [1900000, 0],
    '4211 = 600,000 − 200,000 + 1,500,000; 4212 at 0'
  );
});

test('pin 3: a loss year: Nợ 4211 / Có 4212; a zero year: no year start', async (t) => {
  await A.year(
    'Y27',
    ['2027-02-10', '2027-03-10'],
    '100000',
    '300000',
    CODES_A
  );
  const close = await closeTool(A, '2027-12-31');
  const ys = (close.entries as Any[]).find((e) => e.purpose === 'yearStart')
    .journalEntry.name as string;
  t.deepEqual(
    (await A.jeRows(ys)).lines,
    [
      [await A.nameOf('4211'), 200000, 0],
      [await A.nameOf('4212'), 0, 200000],
    ],
    'a loss of 200,000: Nợ 4211 / Có 4212'
  );
  t.equal(close.yearStart.direction, 'loss', 'direction loss');
  await A.post(draftNames(close));
  await A.year(
    'Y28',
    ['2028-02-10', '2028-03-10'],
    '100000',
    '100000',
    CODES_A
  );
  const zero = await closeTool(A, '2028-12-31');
  t.deepEqual(
    [(zero.entries as Any[]).map((e) => e.purpose), zero.yearStart ?? null],
    [['income', 'expense'], null],
    'a zero year: no result, no year start'
  );
  await A.post(draftNames(zero));
});

test('drafted twice: one draft (the close refuses while its drafts exist)', async (t) => {
  await A.year(
    'Y29',
    ['2029-02-10', '2029-03-10'],
    '300000',
    '100000',
    CODES_A
  );
  const first = await closeTool(A, '2029-12-31');
  const e = await A.refused(() => closeTool(A, '2029-12-31'));
  t.equal(e?.code, 'CONFLICT', `again: ${e?.message}`);
  const again = await A.refused(() =>
    closeTool(A, '2029-12-31', { yearStartOnly: true })
  );
  t.equal(again?.code, 'CONFLICT', `yearStartOnly too: ${again?.message}`);
  await A.post(draftNames(first));
});

test('held at posting: only at 4212’s balance as it stands (a draft gone stale)', async (t) => {
  await A.year(
    'Y30',
    ['2030-02-10', '2030-03-10'],
    '500000',
    '100000',
    CODES_A
  );
  const close = await closeTool(A, '2030-12-31');
  const names = draftNames(close);
  await A.post(names.slice(0, 3));
  // A late correction to 4212 dated in the year, after drafting.
  const late = await A.je('2030-12-31', 'LATE-30', [
    { account: '4212', debit: '50000' },
    { account: '3388-05', credit: '50000' },
  ]);
  await A.post([late]);
  const e = await A.refused(() => A.post(names.slice(3)));
  t.ok(
    /CLOSING_YEAR_START_STALE|4212/.test(String(e?.message)),
    `refused: ${e?.message}`
  );
  t.equal(
    await A.credit('4211', '2031-01-01'),
    1900000 - 200000 + 200000,
    '4211 unmoved'
  );
});

async function approveCancel(name: string) {
  const req = await A.write('request_approval', {
    schemaName: 'JournalEntry',
    name,
    action: 'cancel',
  });
  await decideApproval(a, req.approval.id, approve, APPROVER_TOKEN);
}

test('pin 4: the closing entries aren’t cancelled while their year start is posted', async (t) => {
  // 2029's close is posted with its year start (2030-01-01).
  const closing = (await Y.closingEntryNames(a, {
    date: '2029-12-31',
  })) as string[];
  const asked = await A.refused(() => approveCancel(closing[0]));
  t.equal(
    (asked as Any)?.details?.reason,
    'CLOSING_YEAR_START_POSTED',
    'refused when it is asked for (issue 328)'
  );
  const doc = await a.doc.getDoc('JournalEntry', closing[0], {
    skipDocumentCache: true,
  });
  const e = await A.refused(() => doc.cancel());
  t.deepEqual(
    [e?.code, Number(doc.cancelled ?? 0)],
    ['CLOSING_YEAR_START_POSTED', 0],
    `refused: ${e?.message}`
  );
  const starts = (await Y.yearStartEntryNames(a, {
    date: '2028-01-01',
  })) as string[];
  const asked2 = await A.refused(() => approveCancel(starts[0]));
  t.equal(
    (asked2 as Any)?.details?.reason,
    'CLOSING_YEAR_START_POSTED',
    'refused when it is asked for (issue 328)'
  );
  const earlier = await a.doc.getDoc('JournalEntry', starts[0], {
    skipDocumentCache: true,
  });
  const e2 = await A.refused(() => earlier.cancel());
  t.equal(
    e2?.code,
    'CLOSING_YEAR_START_POSTED',
    `an earlier year start while a later one is posted: ${e2?.message}`
  );
});

/* ================================================================== */
/* TT99, a fiscal year from 1 April: two closings, 420a / 420b          */
/* ================================================================== */

const b = getTestFyo({ postingGate: approvalsPostingGate });
const B = helpers(b, 'tt99');
const CODES_B = { income: '5113', expense: '6422', cash: '1111' };

test('TT99 setup: a fiscal year from 1 April 2025', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(b, {
      companyName: 'Công ty TNHH Mẫu Năm Tài Chính',
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      organizationType: 'tt99',
      fiscalYearStart: '2025-04-01',
      fiscalYearEnd: '2026-03-31',
    } as Any),
    b
  );
  await B.year('F1', ['2025-06-10', '2025-07-10'], '900000', '300000', CODES_B);
  t.pass('ready');
});

const b01dn = async (asOf: string) => {
  const out = await B.read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf,
  });
  const line = (code: string) =>
    out.lines.find((l: Any) => l.code === code).amounts;
  return { a: line('420a'), b: line('420b') };
};

test('pin 6 + TT99: the year start on the company’s own first day (2026-04-01)', async (t) => {
  const close = await closeTool(B, '2026-03-31');
  t.deepEqual(
    [close.pack, close.yearStart?.date, close.yearStart?.amount],
    ['TT99', '2026-04-01', '600000.00'],
    'TT99, dated 2026-04-01, 600,000'
  );
  await B.post(draftNames(close));
  const q = await b01dn('2026-06-30');
  t.deepEqual(
    [q.a.current, q.b.current],
    ['600000.00', '0.00'],
    '420a ← 4211: last year’s 600,000; 420b ← 4212: 0'
  );
});

test('TT99 pin 2: the second year, a dividend to 332, its close; 420a and 420b across both', async (t) => {
  await B.year(
    'F2',
    ['2026-06-10', '2026-07-10'],
    '2000000',
    '800000',
    CODES_B
  );
  const div = await B.je('2026-09-30', 'DIV-F2', [
    { account: '4211', debit: '100000' },
    { account: '332', credit: '100000' },
  ]);
  await B.post([div]);
  const yearEndQ = await b01dn('2027-03-31');
  t.deepEqual(
    [yearEndQ.a.current, yearEndQ.b.current],
    ['500000.00', '1200000.00'],
    'at the year end before closing: 420a 500,000; 420b this year’s 1,200,000'
  );
  const close = await closeTool(B, '2027-03-31');
  t.equal(close.yearStart?.amount, '1200000.00', 'the year start: 1,200,000');
  await B.post(draftNames(close));
  const after = await b01dn('2027-03-31');
  t.deepEqual(
    [after.a.current, after.b.current],
    ['500000.00', '1200000.00'],
    'at the year end, closed: the same (the year start is the next day)'
  );
  const next = await b01dn('2027-04-30');
  t.deepEqual(
    [next.a.current, next.b.current],
    ['1700000.00', '0.00'],
    'in the new year: 420a 1,700,000; 420b 0'
  );
  // core-dev-2's day-one reading (reply-core-dev-r100-day-one.md, AGREE):
  // the year start is a Closing Entry, not an Opening Entry, so the opening
  // column (the year before's end) keeps last year's profit on 420b.
  t.deepEqual(
    [next.a.opening, next.b.opening],
    ['500000.00', '1200000.00'],
    'the opening column: 420a 500,000, 420b 1,200,000, as last year’s closing column'
  );
});

test('yearStartTransfer(fyo, year): what the year start of a fiscal year is', async (t) => {
  t.equal(typeof Y.yearStartTransfer, 'function', 'exported');
  if (typeof Y.yearStartTransfer !== 'function') return;
  const got = await Y.yearStartTransfer(b, 2027);
  t.deepEqual(
    [
      got?.date,
      got?.amount?.toString?.() ?? got?.amount,
      got?.direction,
      got?.posted?.length,
    ],
    ['2027-04-01', '1200000', 'profit', 1],
    'the fiscal year starting 2027-04-01: 1,200,000, posted'
  );
  t.equal(
    await Y.yearStartTransfer(await usCompany(), 2026),
    null,
    'outside Vietnam: null'
  );
});

/* ================================================================== */
/* Catch-up: a company that closed two years without the year start   */
/* ================================================================== */

const c = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(c, `${__filename}-catchup.spec.ts`, { fiscalYear: 2025 });
const C = helpers(c, 'catchup');

test('catch-up setup: 2025 and 2026 closed, each year start discarded', async (t) => {
  for (const [tag, y, inc, exp] of [
    ['C25', 2025, '700000', '200000'],
    ['C26', 2026, '900000', '100000'],
  ] as const) {
    await C.year(tag, [`${y}-03-10`, `${y}-04-10`], inc, exp, CODES_A);
    const close = await closeTool(C, `${y}-12-31`);
    const names = draftNames(close);
    const ys = (close.entries as Any[]).find((e) => e.purpose === 'yearStart');
    if (ys) {
      await C.write('discard_draft', {
        schemaName: 'JournalEntry',
        name: ys.journalEntry.name,
      });
    }
    await C.post(names.filter((n) => n !== ys?.journalEntry.name));
  }
  t.deepEqual(
    [
      await C.credit('4211', '2027-12-31'),
      await C.credit('4212', '2027-12-31'),
    ],
    [0, 1300000],
    'both years’ profit still on 4212'
  );
});

test('pin 5: get_period_close_check names the closed years with no year start', async (t) => {
  const check = await C.read('get_period_close_check', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    check.yearStart?.missing,
    [
      { fiscalYearEnd: '2025-12-31', date: '2026-01-01', amount: '500000.00' },
      { fiscalYearEnd: '2026-12-31', date: '2027-01-01', amount: '800000.00' },
    ],
    'both, oldest first, each amount once the earlier is posted'
  );
});

test('pin 5: yearStartOnly, oldest first; a locked first day is refused', async (t) => {
  const later = await C.refused(() =>
    closeTool(C, '2026-12-31', { yearStartOnly: true })
  );
  t.ok(
    /2026-01-01/.test(String(later?.message)) &&
      later?.details?.closingCode === 'CLOSING_YEAR_START_EARLIER_MISSING',
    `the later one first: refused, naming the earlier: ${later?.message}`
  );
  await setPeriodLock(c, {
    lockDate: '2026-03-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'synthetic lock',
  });
  const locked = await C.refused(() =>
    closeTool(C, '2025-12-31', { yearStartOnly: true })
  );
  t.ok(
    /2026-01-01/.test(String(locked?.message)) &&
      /closed up to 2026-03-31|locked/.test(String(locked?.message)),
    `locked: refused in words: ${locked?.message}`
  );
  await setPeriodLock(c, {
    lockDate: null,
    reopen: true,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'synthetic reopen for the test',
  });
  const first = await closeTool(C, '2025-12-31', { yearStartOnly: true });
  t.deepEqual(
    [(first.entries as Any[]).map((e) => e.purpose), first.yearStart.amount],
    [['yearStart'], '500000.00'],
    '2026-01-01: 500,000'
  );
  await C.post(draftNames(first));
  const second = await closeTool(C, '2026-12-31', { yearStartOnly: true });
  t.equal(second.yearStart.amount, '800000.00', '2027-01-01: 800,000');
  await C.post(draftNames(second));
  t.deepEqual(
    [
      await C.credit('4211', '2027-01-01'),
      await C.credit('4212', '2027-01-01'),
    ],
    [1300000, 0],
    'caught up: 4211 1,300,000, 4212 0'
  );
  const check = await C.read('get_period_close_check', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(check.yearStart?.missing, [], 'none missing');
  const open = await C.refused(() =>
    closeTool(C, '2027-12-31', { yearStartOnly: true })
  );
  t.equal(
    open?.details?.closingCode,
    'CLOSING_YEAR_START_NOT_CLOSED',
    `a year not closed: refused: ${open?.message}`
  );
});

test('the shape: on a first day, a closing entry is the year start only (4211 and 4212)', async (t) => {
  const doc = c.doc.getNewDoc('JournalEntry', {
    entryType: 'Closing Entry',
    date: '2028-01-01',
    accounts: [
      { account: await C.nameOf('4211'), debit: 1000, credit: 0 },
      { account: await C.nameOf('1111'), debit: 0, credit: 1000 },
    ],
  });
  const e = await C.refused(() => doc.sync());
  t.equal(e?.code, 'CLOSING_ENTRY_INVALID', `refused: ${e?.message}`);
  const party = c.doc.getNewDoc('JournalEntry', {
    entryType: 'Closing Entry',
    date: '2028-01-01',
    accounts: [
      { account: await C.nameOf('4212'), debit: 1000, credit: 0 },
      {
        account: await C.nameOf('4211'),
        debit: 0,
        credit: 1000,
        party: 'Khách hàng thử nghiệm',
      },
    ],
  });
  const e2 = await C.refused(() => party.sync());
  t.ok(e2, `with a party: refused: ${e2?.message}`);
});

/* ================================================================== */
/* core r102: verifier-2 r64 S3 1 and 2 (mutants Y1, Y5)              */
/* ================================================================== */

test('r64 S3 1 (Y1): a cancelled year start is missing again', async (t) => {
  // The catch-up company is caught up: 2027-01-01's year start is posted.
  const [start] = (await Y.yearStartEntryNames(c, {
    date: '2027-01-01',
  })) as string[];
  const req = await C.write('request_approval', {
    schemaName: 'JournalEntry',
    name: start,
    action: 'cancel',
  });
  await decideApproval(c, req.approval.id, approve, APPROVER_TOKEN);
  const doc = await c.doc.getDoc('JournalEntry', start, {
    skipDocumentCache: true,
  });
  await doc.cancel();
  const check = await C.read('get_period_close_check', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    check.yearStart?.missing,
    [{ fiscalYearEnd: '2026-12-31', date: '2027-01-01', amount: '800000.00' }],
    'listed as missing again'
  );
});

test('r64 S3 2 (Y5): a close with an earlier year start missing: three drafts, the year start skipped', async (t) => {
  await C.year(
    'C27',
    ['2027-03-10', '2027-04-10'],
    '400000',
    '100000',
    CODES_A
  );
  const close = await closeTool(C, '2027-12-31');
  t.deepEqual(
    [
      (close.drafts as Any[]).length,
      (close.entries as Any[]).some((e) => e.purpose === 'yearStart'),
      close.yearStart?.skipped?.code,
      /2027-01-01/.test(String(close.yearStart?.skipped?.message)),
    ],
    [3, false, 'CLOSING_YEAR_START_EARLIER_MISSING', true],
    `three drafts; skipped, naming the earlier: ${close.yearStart?.skipped?.message}`
  );
  await C.post(draftNames(close));
  // Y1's other half: the cancelled one is drafted again, then this year's.
  const again = await closeTool(C, '2026-12-31', { yearStartOnly: true });
  t.deepEqual(
    [(again.entries as Any[]).map((e) => e.purpose), again.yearStart.amount],
    [['yearStart'], '800000.00'],
    'yearStartOnly drafts the cancelled one again: 800,000'
  );
  await C.post(draftNames(again));
  const next = await closeTool(C, '2027-12-31', { yearStartOnly: true });
  t.equal(next.yearStart.amount, '300000.00', '2028-01-01: 300,000');
  await C.post(draftNames(next));
  t.deepEqual(
    [
      await C.credit('4211', '2028-01-01'),
      await C.credit('4212', '2028-01-01'),
    ],
    [1600000, 0],
    'caught up again: 4211 1,600,000, 4212 0'
  );
});

/* ================================================================== */
/* Other countries: the closing drafts byte for byte as before         */
/* ================================================================== */

const us = getTestFyo({ postingGate: approvalsPostingGate });
let usReady = false;
async function usCompany(): Promise<Fyo> {
  if (usReady) return us;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(us, {
      companyName: 'Year Start Golden Co',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    us
  );
  usReady = true;
  return us;
}

test('other countries: the close, its drafts and its batch byte for byte as before', async (t) => {
  const fyo = await usCompany();
  const U = helpers(fyo, 'us');
  await U.year('US26', ['2026-03-10', '2026-04-10'], '1000', '400', {
    income: 'Sales',
    expense: 'Cost of Goods Sold',
    cash: 'Cash',
  });
  const plan = (await Y.planYearEndClosing(fyo, {
    toDate: '2026-12-31',
  })) as Any;
  t.deepEqual(
    [plan.drafts.length, 'yearStart' in plan],
    [1, false],
    'the model’s plan: its drafts, and no `yearStart` key'
  );
  const close = await closeTool(U, '2026-12-31');
  const req = await U.write('request_batch_approval', {
    documents: draftNames(close).map((name) => ({
      schemaName: 'JournalEntry',
      name,
    })),
  });
  const check = await U.read('get_period_close_check', {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  // core2 r164 added yearEnd.fiscalYearStart (the year by both dates); the
  // rest is pinned byte for byte as before.
  t.equal(
    check.yearEnd?.fiscalYearStart,
    '2026-01-01',
    'r164: fiscalYearStart'
  );
  const { fiscalYearStart: _added, ...yearEndBefore } = check.yearEnd ?? {};
  // Issue 349 added why it isn't ready, by name.
  const { notReady, ...checkBefore } = check;
  t.deepEqual(notReady, ['drafts', 'approvals'], 'issue 349: notReady');
  const record = JSON.stringify(
    {
      close,
      batchHash: req.batch.batchHash ?? null,
      items: req.batch.documents ?? req.batch.items ?? null,
      lines: await Promise.all(draftNames(close).map((n) => U.jeRows(n))),
      check: { ...checkBefore, yearEnd: yearEndBefore },
    },
    null,
    1
  );
  t.notOk(record.includes('yearStart'), 'no `yearStart` anywhere');
  // Written at master 20889e51, before the year start.
  t.equal(
    createHash('sha256').update(record).digest('hex'),
    '936a68abb14a61f00e1f980588ee6e57f8be4d5b14873f084066d3a63aa8d036',
    'the close, its drafts, the batch and the check as at 20889e51'
  );
});

test('a Polish general year-end draft keeps the English copy of its remark', async (t) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  try {
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        companyName: 'Polish Remark Sample (synthetic)',
        country: 'United States',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      } as Any),
      fyo
    );
    const P = helpers(fyo, 'pl-close-copy');
    await P.year('PL26', ['2026-03-10', '2026-04-10'], '1000', '400', {
      income: 'Sales', expense: 'Cost of Goods Sold', cash: 'Cash',
    });
    // Use the generic chart's short account names; select Polish as the
    // company's print language before drafting the closing entry. In memory
    // only, so after the approvals: they read the settings again.
    (fyo.singles.AccountingSettings as Any).country = 'Poland';
    const close = await closeTool(P, '2026-12-31');
    const name = close.entries[0].journalEntry.name;
    const doc = await fyo.doc.getDoc('JournalEntry', name);
    t.ok(
      String(doc.userRemark).includes('2026') &&
        String(doc.remarkEn).startsWith('Closing the income and expense accounts') &&
        doc.userRemark !== doc.remarkEn,
      `Polish year-end draft keeps its English copy: ${doc.userRemark} / ${doc.remarkEn}`
    );
  } finally {
    closeTestFyo(fyo, `${__filename}-pl`);
  }
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(a, __filename);
  await closeTestFyo(b, __filename);
  await closeTestFyo(c, `${__filename}-catchup.spec.ts`);
  await closeTestFyo(us, __filename);
});

// Keep the imports the pins need even before they run.
void ModelNameEnum;
void AgentToolError;
void decideApproval;
