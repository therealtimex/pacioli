/**
 * Pacioli core r117 (#100, agent-verify r159 S3-2; words-r117.md; core-dev-2
 * on Q1: by account, whatever the document): nothing that changes what a
 * posted partnership close moved (a line on an income or expense account,
 * or on Partners' Capital or Drawings) posts, or is cancelled, dated on or
 * before the last day of that closed year: PARTNERS_YEAR_CLOSED. At the
 * core posting gate, at request and at the owner's approve. A
 * balance-sheet-only posting still posts; the close itself is never
 * refused (cancelling it reopens the year); a company with no partnership
 * close is unaffected.
 *
 * Synthetic names and figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import {
  GUARANTEED_SERVICES,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import {
  beforeClosedYears,
  partnersClosedYears,
} from 'models/closing/partnersYearClosed';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPeriodLock } from 'models/closing/periodLock';
import {
  ORGANIZATION_TYPE_CHANGE,
  organizationTypeOn,
} from 'models/organizationType';
import { setPartnerShares, withdrawPartnerShares } from '../partners';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const A = 'Partner A (synthetic)';
const B = 'Partner B (synthetic)';
const CUSTOMER = 'Customer (synthetic)';
const ITEM = 'Consulting hour (synthetic)';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partnership agreement (synthetic)',
};
const APPROVER_TOKEN = 'test-approver-token-partners-year-closed-117';
const opened: Fyo[] = [];
let seq = 0;

async function company(
  organizationType = 'partnership',
  gated = false,
  year = '2025'
): Promise<Fyo> {
  const fyo = gated
    ? getTestFyo({ postingGate: approvalsPostingGate })
    : getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Partners Year Closed Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: `${year}-01-01`,
    fiscalYearEnd: `${year}-12-31`,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, CUSTOMER])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

async function accountOf(
  fyo: Fyo,
  filters: Record<string, unknown>
): Promise<string> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters } as never,
  })) as { name: string }[];
  return row.name;
}

type Row = [string, number, number, string?];

/** A journal entry ('Bank' is the company's bank), drafted or posted. */
async function je(fyo: Fyo, day: string, rows: Row[], submit = true) {
  const bank = await accountOf(fyo, { accountType: 'Bank' });
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: rows.map(([account, debit, credit, party]) => ({
      account: account === 'Bank' ? bank : account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    })),
  } as DocValueMap);
  await doc.sync();
  if (submit) await doc.submit();
  return doc;
}

/** A drafted sales invoice for one consulting hour. */
async function invoice(fyo: Fyo, day: string): Promise<Doc> {
  if (!(await fyo.db.exists(ModelNameEnum.Item, ITEM)))
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        for: 'Sales',
        itemType: 'Service',
        incomeAccount: 'Sales',
        rate: fyo.pesa(300),
      } as DocValueMap)
      .sync();
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    account: await accountOf(fyo, { accountType: 'Receivable' }),
    date: parseCalendarDate(day),
    items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(300) }],
  } as DocValueMap);
  await doc.sync();
  return doc;
}

const shares = (fyo: Fyo, date = '2025-01-01') =>
  setPartnerShares(fyo, {
    date,
    partners: [
      { party: A, profitPercent: '60', partnerType: 'general' },
      { party: B, profitPercent: '40', partnerType: 'general' },
    ],
    ...owner,
  } as Any);

/** The 2025 close, drafted and posted (ungated companies). */
async function close(fyo: Fyo, toDate = '2025-12-31'): Promise<Doc> {
  const plan = await planYearEndClosing(fyo, { toDate });
  const [name] = await draftClosingEntries(fyo, plan);
  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
  await doc.submit();
  return doc;
}

async function caught(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
}

const ledgerRows = async (fyo: Fyo, doc: Doc) =>
  (
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { referenceName: String(doc.name) } as never,
    })
  ).length;

const submitted = async (fyo: Fyo, doc: Doc) =>
  Boolean(
    (
      (await fyo.db.getAllRaw(doc.schemaName, {
        fields: ['submitted'],
        filters: { name: String(doc.name) },
      })) as Any[]
    )[0]?.submitted
  );

// Product/UX's words (PRODUCTUX-words-r117.md, S3-1 and Q3).
const closedWords = (label: string, date: string, ending: string) =>
  `${label} is dated ${date}, in the year to 2025-12-31, which is closed. Its close moved the year's result and the partners' drawings into their capital by their shares, and this entry would change them afterwards, so it can't be posted. If it belongs to that year, an approver cancels the close, approves this entry, then closes the year again. If its date is wrong, date it correctly and ask for approval again. ${ending}`;

const cancelWords = (label: string, date: string, ending: string) =>
  `${label} is dated ${date}, in the year to 2025-12-31, which is closed. Its close moved the year's result and the partners' drawings into their capital by their shares, and cancelling this would change them afterwards, so it can't be cancelled. An approver cancels the close, cancels this, then closes the year again. ${ending}`;

let f: Fyo;
let closing: Doc;
let gp: Doc;

test('setup: a 60/40 partnership with a 2025 sale; a guaranteed payment drafted on 2025-12-20; then the 2025 close posted', async (t) => {
  f = await company();
  await shares(f);
  await je(f, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  gp = await je(
    f,
    '2025-12-20',
    [
      [GUARANTEED_SERVICES, 500, 0, A],
      ['Bank', 0, 500],
    ],
    false
  );
  closing = await close(f);
  t.ok(closing.submitted, 'the close is posted');
  t.end();
});

test('a guaranteed payment drafted before the close, posted after it: refused at the gate (PARTNERS_YEAR_CLOSED), in words; nothing posted, the draft stays', async (t) => {
  const e = await caught(gp.submit());
  t.deepEqual(
    [e?.name, e?.code, e?.extra?.closedYears, e?.extra?.date],
    [
      'PostingRefusedError',
      'PARTNERS_YEAR_CLOSED',
      ['2025-12-31'],
      '2025-12-20',
    ],
    'refused: PARTNERS_YEAR_CLOSED, the closed year and the date'
  );
  t.equal(
    e?.message,
    closedWords(
      `Journal Entry ${String(gp.name)}`,
      '2025-12-20',
      'Nothing was posted.'
    ),
    'the words'
  );
  t.deepEqual(
    [await submitted(f, gp), await ledgerRows(f, gp)],
    [false, 0],
    'still a draft; no ledger rows'
  );
  t.end();
});

test('by account, whatever the document (core-dev-2): a sales invoice dated in the closed year is refused; a balance-sheet-only entry posts', async (t) => {
  const si = await invoice(f, '2025-12-22');
  const e = await caught(si.submit());
  t.deepEqual(
    [e?.code, await submitted(f, si), await ledgerRows(f, si)],
    ['PARTNERS_YEAR_CLOSED', false, 0],
    'the invoice (income): refused, nothing posted'
  );
  const cash = await accountOf(f, { accountType: 'Cash' });
  const transfer = await je(f, '2025-12-23', [
    [cash, 200, 0],
    ['Bank', 0, 200],
  ]);
  t.ok(
    await submitted(f, transfer),
    'bank to cash on 2025-12-23: posts (it moves nothing the close split)'
  );
  t.end();
});

test('a drawings line dated in the closed year is refused too (Partners’ Drawings is what the close moved)', async (t) => {
  const draw = await je(
    f,
    '2025-12-24',
    [
      [PARTNERS_DRAWINGS, 100, 0, B],
      ['Bank', 0, 100],
    ],
    false
  );
  const e = await caught(draw.submit());
  t.equal(e?.code, 'PARTNERS_YEAR_CLOSED', 'drawings: refused');
  const capital = await je(
    f,
    '2025-12-24',
    [
      ['Bank', 100, 0],
      [PARTNERS_CAPITAL, 0, 100, B],
    ],
    false
  );
  t.equal(
    (await caught(capital.submit()))?.code,
    'PARTNERS_YEAR_CLOSED',
    'capital: refused'
  );
  t.end();
});

test('a cancel of a posted 2025 entry after the close: refused, in words; nothing cancelled', async (t) => {
  const [sale] = (await f.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { entryType: 'Journal Entry', submitted: true, cancelled: false },
    orderBy: 'date',
    order: 'asc',
  })) as { name: string }[];
  const doc = await f.doc.getDoc(ModelNameEnum.JournalEntry, sale.name);
  const e = await caught(doc.cancel());
  t.equal(e?.code, 'PARTNERS_YEAR_CLOSED', 'refused');
  t.equal(
    e?.message,
    `Journal Entry ${sale.name} is dated 2025-03-01, in the year to 2025-12-31, which is closed. Its close moved the year's result and the partners' drawings into their capital by their shares, and cancelling this would change them afterwards, so it can't be cancelled. An approver cancels the close, cancels this, then closes the year again. Nothing was cancelled.`,
    'the words'
  );
  const again = await f.doc.getDoc(ModelNameEnum.JournalEntry, sale.name);
  t.equal(Boolean(again.cancelled), false, 'not cancelled');
  t.end();
});

test('the same payment dated in the open year posts; cancelling the close (never refused) reopens 2025, and the 2025-12-20 payment posts', async (t) => {
  const next = await je(f, '2026-01-05', [
    [GUARANTEED_SERVICES, 500, 0, A],
    ['Bank', 0, 500],
  ]);
  t.ok(await submitted(f, next), '2026-01-05: posts');
  await closing.cancel();
  t.ok(closing.cancelled, 'the close is cancelled');
  const draft = await f.doc.getDoc(ModelNameEnum.JournalEntry, String(gp.name));
  await draft.submit();
  t.ok(
    await submitted(f, draft),
    'the 2025-12-20 payment posts once 2025 is open'
  );
  t.end();
});

test('core r120b (core-verify r88 S3-1): a closed year starts as yearEnd reads it, the day after its end a year earlier, around 29 February too', (t) => {
  t.deepEqual(
    [
      beforeClosedYears('2024-02-29', ['2025-02-28']),
      beforeClosedYears('2024-03-01', ['2025-02-28']),
      beforeClosedYears('2023-02-28', ['2024-02-29']),
      beforeClosedYears('2023-03-01', ['2024-02-29']),
      beforeClosedYears('2024-12-31', ['2025-12-31']),
      beforeClosedYears('2025-01-01', ['2025-12-31']),
    ],
    [true, false, true, false, true, false],
    'the year to 2025-02-28 starts 2024-03-01; the year to 2024-02-29 starts 2023-03-01; a calendar year starts on 1 January'
  );
  t.end();
});

test('core r121b (core-verify r90 S4, R90a): partners recorded from the year-end day itself: the year closes (not CLOSING_PARTNERS_MISSING)', async (t) => {
  const h = await company('partnership', false, '2025');
  await shares(h, '2025-12-31');
  await je(h, '2025-12-31', [
    ['Bank', 500, 0],
    ['Sales', 0, 500],
  ]);
  const e = await caught(close(h, '2025-12-31'));
  t.equal(e?.code ?? 'closed', 'closed', 'the year to 2025-12-31 closes');
  t.deepEqual(
    await partnersClosedYears(h, '2025-12-31'),
    ['2025-12-31'],
    'its close is a partnership close'
  );
  t.end();
});

test('core r122 (after core2 r163): a long first year 2025-10-15..2026-12-31, closed whole: a 2025-11-20 entry is in that closed year (not before it); a 2025-09-30 one is before it; the draft tools say the same', async (t) => {
  const h = await company('partnership', false, '2025');
  const settings = await h.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('fiscalYearStart', parseCalendarDate('2025-10-15'));
  await settings.setAndSync('fiscalYearEnd', parseCalendarDate('2026-12-31'));
  await shares(h, '2025-01-01');
  await je(h, '2025-11-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const posted = await je(h, '2025-11-05', [
    ['Bank', 70, 0],
    ['Sales', 0, 70],
  ]);
  await close(h, '2026-12-31');
  const inside = await je(
    h,
    '2025-11-20',
    [
      ['Bank', 50, 0],
      ['Sales', 0, 50],
    ],
    false
  );
  t.equal(
    (await caught(inside.submit()))?.message,
    `Journal Entry ${String(
      inside.name
    )} is dated 2025-11-20, in the year to 2026-12-31, which is closed. Its close moved the year's result and the partners' drawings into their capital by their shares, and this entry would change them afterwards, so it can't be posted. If it belongs to that year, an approver cancels the close, approves this entry, then closes the year again. If its date is wrong, date it correctly and ask for approval again. Nothing was posted.`,
    'posting 2025-11-20: in the long closed year, its own words'
  );
  t.equal(
    (await caught(posted.cancel()))?.message?.includes(
      'is dated 2025-11-05, in the year to 2026-12-31, which is closed.'
    ),
    true,
    'cancelling a 2025-11-05 entry: the same'
  );
  const before = await je(
    h,
    '2025-09-30',
    [
      ['Bank', 40, 0],
      ['Sales', 0, 40],
    ],
    false
  );
  t.equal(
    (await caught(before.submit()))?.message,
    `Journal Entry ${String(
      before.name
    )} is dated 2025-09-30, before the closed year to 2026-12-31, and it would change the partners' capital that year started with, so it can't be posted. If its date is wrong, date it correctly and ask for approval again. If it's right, an approver cancels the close, approves this entry, closes the year it falls in, then closes the year to 2026-12-31 again. Nothing was posted.`,
    'posting 2025-09-30: before it'
  );
  // core r123 (core-verify r92 S4-1, R92a): the long year's first day is
  // in it; the day before is before it.
  const edge = async (day: string) => {
    const e = await je(
      h,
      day,
      [
        ['Bank', 5, 0],
        ['Sales', 0, 5],
      ],
      false
    );
    const m = String((await caught(e.submit()))?.message);
    return m.includes(
      `is dated ${day}, in the year to 2026-12-31, which is closed.`
    )
      ? 'in'
      : m.includes(`is dated ${day}, before the closed year to 2026-12-31,`)
      ? 'before'
      : m;
  };
  t.deepEqual(
    [await edge('2025-10-15'), await edge('2025-10-14')],
    ['in', 'before'],
    'the first day 2025-10-15: in the closed year; 2025-10-14: before it'
  );
  const bank = await accountOf(h, { accountType: 'Bank' });
  const draft = (await caught(
    invokeAgentTool(h, 'draft_partner_distribution', {
      idempotencyKey: 'partners-year-closed-122-1',
      agentId: 'partner-agent',
      reason: 'issue 100 test',
      party: A,
      amount: '10',
      date: '2025-11-20',
      bankAccount: bank,
    })
  )) as Any;
  t.equal(
    String(draft?.message).startsWith(
      `A distribution to ${A} is dated 2025-11-20, in the year to 2026-12-31, which is closed.`
    ),
    true,
    `drafting on 2025-11-20 (agent-dev's words): in the closed year — ${String(
      draft?.message
    ).slice(0, 120)}`
  );
  t.end();
});

test('core r120 (core-dev-2’s cost S4): partnersClosedYears’ answers, pinned before its queries change', async (t) => {
  const h = await company('partnership', false, '2024');
  await shares(h, '2024-01-01');
  await je(h, '2024-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const y24 = await close(h, '2024-12-31');
  await je(h, '2025-03-01', [
    ['Bank', 2000, 0],
    ['Sales', 0, 2000],
  ]);
  // A drafted (unposted) 2025 close: not counted.
  const plan = await planYearEndClosing(h, { toDate: '2025-12-31' });
  const [draftName] = await draftClosingEntries(h, plan);
  const years = async () => [
    await partnersClosedYears(h, '2023-06-30'),
    await partnersClosedYears(h, '2024-12-31'),
    await partnersClosedYears(h, '2025-01-01'),
  ];
  t.deepEqual(
    await years(),
    [['2024-12-31'], ['2024-12-31'], []],
    'one posted close; the drafted one not counted; the year-end day itself counts'
  );
  const draft = await h.doc.getDoc(ModelNameEnum.JournalEntry, draftName);
  await draft.submit();
  t.deepEqual(
    await years(),
    [
      ['2024-12-31', '2025-12-31'],
      ['2024-12-31', '2025-12-31'],
      ['2025-12-31'],
    ],
    'both posted: every year from the date on, sorted'
  );
  await draft.cancel();
  await y24.cancel();
  t.deepEqual(await years(), [[], [], []], 'both cancelled: none');
  t.end();
});

test('two closed years (2024 and 2025): a 2024 entry names both, the latest close first, then the earliest first again (core r121, Product/UX r120 S4); a cancel the same', async (t) => {
  const h = await company('partnership', false, '2024');
  await shares(h, '2024-01-01');
  // core r120 (core-verify r85 S4-3): a 2023 entry, posted before the closes.
  const older = await je(h, '2023-06-30', [
    ['Bank', 30, 0],
    ['Sales', 0, 30],
  ]);
  const old = await je(h, '2024-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await close(h, '2024-12-31');
  await je(h, '2025-03-01', [
    ['Bank', 2000, 0],
    ['Sales', 0, 2000],
  ]);
  await close(h, '2025-12-31');
  const late = await je(
    h,
    '2024-06-30',
    [
      ['Bank', 50, 0],
      ['Sales', 0, 50],
    ],
    false
  );
  t.equal(
    (await caught(late.submit()))?.message,
    `Journal Entry ${String(
      late.name
    )} is dated 2024-06-30, and the years to 2024-12-31 and 2025-12-31 are closed. Their closes moved each year's result and the partners' drawings into their capital by their shares, and this entry would change them afterwards, so it can't be posted. If it belongs to that year, an approver cancels those closes, the latest first, approves this entry, then closes the years again, the earliest first. If its date is wrong, date it correctly and ask for approval again. Nothing was posted.`,
    'posting: both years, the latest close first'
  );
  t.equal(
    (await caught(old.cancel()))?.message,
    `Journal Entry ${String(
      old.name
    )} is dated 2024-03-01, and the years to 2024-12-31 and 2025-12-31 are closed. Their closes moved each year's result and the partners' drawings into their capital by their shares, and cancelling this would change them afterwards, so it can't be cancelled. An approver cancels those closes, the latest first, cancels this, then closes the years again, the earliest first. Nothing was cancelled.`,
    'cancelling: the same'
  );
  const earlier = await je(
    h,
    '2023-06-30',
    [
      ['Bank', 40, 0],
      ['Sales', 0, 40],
    ],
    false
  );
  t.equal(
    (await caught(earlier.submit()))?.message,
    `Journal Entry ${String(
      earlier.name
    )} is dated 2023-06-30, before the closed years to 2024-12-31 and 2025-12-31, and it would change the partners' capital those years started with, so it can't be posted. If its date is wrong, date it correctly and ask for approval again. If it's right, an approver cancels those closes, the latest first, approves this entry, closes the year it falls in, then closes the years again, the earliest first. Nothing was posted.`,
    'core r120: posting a 2023 entry, before both closed years (Product/UX words-r120)'
  );
  t.equal(
    (await caught(older.cancel()))?.message,
    `Journal Entry ${String(
      older.name
    )} is dated 2023-06-30, before the closed years to 2024-12-31 and 2025-12-31, and cancelling it would change the partners' capital those years started with, so it can't be cancelled. An approver cancels those closes, the latest first, cancels this, then closes the years again, the earliest first. Nothing was cancelled.`,
    'core r120: cancelling one, the same'
  );
  t.end();
});

test('core r120 (core-verify r85 S4-3; Product/UX words-r120): books from 2025, the 2025 close posted: a 2024-06-01 sale is refused “before the closed year”; the way out followed (the 2024 partners recorded, 2024 closed, 2025 closed again) ends with a 1065 that has no earlier years not closed', async (t) => {
  const h = await company('partnership', false, '2025');
  const from2025 = await shares(h, '2025-01-01');
  await je(h, '2025-03-01', [
    ['Bank', 2000, 0],
    ['Sales', 0, 2000],
  ]);
  const c25 = await close(h, '2025-12-31');
  const late = await je(
    h,
    '2024-06-01',
    [
      ['Bank', 50, 0],
      ['Sales', 0, 50],
    ],
    false
  );
  const label = `Journal Entry ${String(late.name)}`;
  t.equal(
    (await caught(late.submit()))?.message,
    `${label} is dated 2024-06-01, before the closed year to 2025-12-31, and it would change the partners' capital that year started with, so it can't be posted. If its date is wrong, date it correctly and ask for approval again. If it's right, an approver cancels the close, approves this entry, closes the year it falls in, then closes the year to 2025-12-31 again. Nothing was posted.`,
    'posting: before the closed year, the date branch first'
  );
  t.equal(await submitted(h, late), false, 'nothing posted');
  await c25.cancel();
  await late.submit();
  t.equal(await submitted(h, late), true, 'the close cancelled: it posts');
  const earlierNote = async () =>
    (
      (
        (await invokeAgentTool(h, 'get_form_1065_summary', {
          taxYear: '2025',
        })) as Any
      ).result.forThePreparer as Any[]
    )
      .filter((x) => x.item === 'earlier-years-not-closed')
      .map((x) => x.amount);
  // Only the 2025 close again: the 2024 sale is in no partner's capital.
  const again = await close(h, '2025-12-31');
  t.deepEqual(
    await earlierNote(),
    ['50.00'],
    'the year it falls in left open: the 1065 says earlier years not closed'
  );
  t.equal(
    (await caught(late.cancel()))?.message,
    `${label} is dated 2024-06-01, before the closed year to 2025-12-31, and cancelling it would change the partners' capital that year started with, so it can't be cancelled. An approver cancels the close, cancels this, then closes the year again. Nothing was cancelled.`,
    'cancelling it now: refused, in words'
  );
  await again.cancel();
  // The year it falls in can be closed in books that start in 2025 once the
  // partners are recorded for it (closing it first says so:
  // CLOSING_PARTNERS_MISSING).
  const missing = await caught(close(h, '2024-12-31'));
  t.deepEqual(
    [missing?.code, missing?.message],
    [
      'CLOSING_PARTNERS_MISSING',
      "This partnership's partners are recorded from 2025-01-01, so the year to 2024-12-31 has no one for its result to go to. The owner records them from that year's start first: on the Partners page, under Lists, withdraw the changes, latest first, then record them again from the earlier day. Nothing was drafted.",
    ],
    'no partners for 2024 yet: closing it says how to record them earlier (core r121, Product/UX r120 S3)'
  );
  t.deepEqual(
    [missing?.more?.reason, missing?.more?.recordedFrom],
    ['CLOSING_PARTNERS_MISSING', '2025-01-01'],
    'core r121b (core-verify r90 S4, R90b): the details carry the day they are recorded from'
  );
  await withdrawPartnerShares(h, {
    change: String(from2025.actionId),
    ...owner,
  } as Any);
  await shares(h, '2024-01-01');
  await close(h, '2024-12-31');
  await close(h, '2025-12-31');
  t.deepEqual(
    await partnersClosedYears(h, '2024-06-01'),
    ['2024-12-31', '2025-12-31'],
    'both years closed, the earliest first'
  );
  t.deepEqual(await earlierNote(), [], 'the 1065: no earlier years not closed');
  t.end();
});

test('core r118 (core-dev-2’s S4): a partnership in 2024, a C corporation from 2025: a 2024-12-15 invoice is still refused (the posted close is read, not the type)', async (t) => {
  const h = await company('partnership', false, '2024');
  await shares(h, '2024-01-01');
  await je(h, '2024-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await close(h, '2024-12-31');
  // As older books hold it (L-3 refuses this change once anything posts).
  await h.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: '2025-01-01',
      fromType: 'partnership',
      toType: 'c-corp',
      approverId: 'Owner (synthetic)',
      reason: 'incorporated (synthetic)',
      actionId: null,
    })
    .sync();
  t.equal(
    await organizationTypeOn(h, '2025-06-01'),
    'c-corp',
    'a C corporation from 2025'
  );
  const si = await invoice(h, '2024-12-15');
  t.equal(
    (await caught(si.submit()))?.code,
    'PARTNERS_YEAR_CLOSED',
    'the 2024-12-15 invoice: refused'
  );
  t.end();
});

test('a company with no partnership close (a C corporation, its 2025 close posted): a 2025 expense posts', async (t) => {
  const c = await company('c-corp');
  await je(c, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await close(c);
  const expense = await accountOf(c, { rootType: 'Expense' });
  const late = await je(c, '2025-12-20', [
    [expense, 50, 0],
    ['Bank', 0, 50],
  ]);
  t.ok(await submitted(c, late), 'posts: no partnership close');
  t.end();
});

/* The agent path: refused at request and at the owner's approve. */

test('approvals: requested before the close, approved after it: refused at approve (the approval stays pending); requested after it: refused at request', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const g = await company('partnership', true);
  await shares(g);
  const who = { agentId: 'partners-agent', reason: 'synthetic' };
  let n = 0;
  const run = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(g, tool, {
        idempotencyKey: `py117-${tool}-${++n}`,
        ...who,
        ...input,
      })
    ).result as Any;
  const ask = (schemaName: string, name: string) =>
    run('request_approval', { schemaName, name });
  const decide = (id: string) =>
    handleApprovalsRequest(
      {
        method: 'POST',
        id,
        action: 'decide',
        body: { decision: 'approve', ...owner },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => g }
    ) as Promise<{ status: number; payload: Any }>;
  const post = async (schemaName: string, name: string) => {
    const req = await ask(schemaName, name);
    const out = await decide(req.approval.id);
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    return run('submit_document', { schemaName, name });
  };

  const sale = await je(
    g,
    '2025-03-01',
    [
      ['Bank', 1000, 0],
      ['Sales', 0, 1000],
    ],
    false
  );
  await post(ModelNameEnum.JournalEntry, String(sale.name));
  const early = await je(
    g,
    '2025-12-20',
    [
      [GUARANTEED_SERVICES, 500, 0, A],
      ['Bank', 0, 500],
    ],
    false
  );
  const pending = await ask(ModelNameEnum.JournalEntry, String(early.name));
  t.equal(pending.approval.status, 'pending', 'requested before the close');
  const inBatch = await je(
    g,
    '2025-12-19',
    [
      [GUARANTEED_SERVICES, 200, 0, B],
      ['Bank', 0, 200],
    ],
    false
  );
  const batch = await run('request_batch_approval', {
    documents: [
      { schemaName: ModelNameEnum.JournalEntry, name: String(inBatch.name) },
    ],
  });

  // Product/UX's pin: a December invoice and a December EUR bill, both
  // posted before the close; paid on 2025-12-31 after it.
  for (const [name, parent] of [
    ['Exchange Gain', 'Indirect Income'],
    ['Exchange Loss', 'Indirect Expenses'],
  ]) {
    const rootType = await g.getValue('Account', parent, 'rootType');
    await g.doc
      .getNewDoc('Account', {
        name,
        parentAccount: parent,
        rootType,
        isGroup: false,
      })
      .sync();
  }
  await run('update_accounting_settings', {
    exchangeGainAccount: 'Exchange Gain',
    exchangeLossAccount: 'Exchange Loss',
  });
  await run('create_party', {
    name: 'EUR Supplier (synthetic)',
    role: 'Supplier',
    currency: 'EUR',
  });
  await run('create_item', {
    name: 'Tool (synthetic)',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  const si = await run('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2025-12-10',
    receivableAccount: 'Debtors',
    items: [
      { item: 'Tool (synthetic)', quantity: 1, rate: '400.00', tax: null },
    ],
  });
  await post(ModelNameEnum.SalesInvoice, si.name);
  const bill = await run('create_draft_purchase_invoice', {
    party: 'EUR Supplier (synthetic)',
    date: '2025-12-10',
    payableAccount: 'Creditors',
    exchangeRate: '1.0875',
    items: [
      { item: 'Tool (synthetic)', quantity: 4, rate: '500.00', tax: null },
    ],
  });
  await post(ModelNameEnum.PurchaseInvoice, bill.name);

  // core-verify r85 S4-1: a cancel asked for before the close.
  const cancelBefore = await run('request_approval', {
    schemaName: ModelNameEnum.JournalEntry,
    name: String(sale.name),
    action: 'cancel',
  });

  const plan = await planYearEndClosing(g, { toDate: '2025-12-31' });
  const [closeName] = await draftClosingEntries(g, plan);
  await post(ModelNameEnum.JournalEntry, closeName);

  const out = await decide(pending.approval.id);
  t.deepEqual(
    [out.status, out.payload?.details?.reason],
    [422, 'PARTNERS_YEAR_CLOSED'],
    'approve after the close: refused, PARTNERS_YEAR_CLOSED'
  );
  t.equal(
    out.payload?.error,
    closedWords(
      `Journal Entry ${String(early.name)}`,
      '2025-12-20',
      'Nothing was posted.'
    ),
    'the words at approve'
  );
  t.equal(
    (
      (await invokeAgentTool(g, 'get_approval', { id: pending.approval.id }))
        .result as Any
    ).status,
    'pending',
    'the approval stays pending'
  );
  t.equal(await submitted(g, early), false, 'nothing posted');
  const batchOut = await decide(batch.batch.id);
  t.deepEqual(
    [
      batchOut.status,
      batchOut.payload?.details?.reason,
      batchOut.payload?.error,
    ],
    [
      422,
      'PARTNERS_YEAR_CLOSED',
      closedWords(
        `Journal Entry ${String(inBatch.name)}`,
        '2025-12-19',
        'Nothing was posted.'
      ),
    ],
    'a batch requested before the close, approved after it: refused, in words'
  );

  const paid = await run('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: si.name,
    amount: '400.00',
    date: '2025-12-31',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await post(ModelNameEnum.Payment, paid.payment.name);
  t.equal(
    (await g.doc.getDoc(ModelNameEnum.Payment, paid.payment.name)).submitted,
    true,
    'a customer payment on 2025-12-31 (balance sheet only): posts'
  );
  const fx = await run('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    amount: '2000.00',
    exchangeRate: '1.10',
    date: '2025-12-31',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  const fxRefused = await caught(
    ask(ModelNameEnum.JournalEntry, fx.journalEntry.name)
  );
  t.equal(
    fxRefused?.details?.reason,
    'PARTNERS_YEAR_CLOSED',
    'the EUR bill paid on 2025-12-31 at 1.10 (an exchange loss): refused'
  );

  const late = await je(
    g,
    '2025-12-21',
    [
      [GUARANTEED_SERVICES, 300, 0, B],
      ['Bank', 0, 300],
    ],
    false
  );
  const e = await caught(ask(ModelNameEnum.JournalEntry, String(late.name)));
  t.ok(e instanceof AgentToolError, 'requested after the close: refused');
  t.deepEqual(
    [e?.details?.reason ?? e?.code, e?.message],
    [
      'PARTNERS_YEAR_CLOSED',
      closedWords(
        `Journal Entry ${String(late.name)}`,
        '2025-12-21',
        'Nothing was requested.'
      ),
    ],
    'at request: PARTNERS_YEAR_CLOSED, in words, nothing requested'
  );
  const batchLate = await caught(
    run('request_batch_approval', {
      documents: [
        { schemaName: ModelNameEnum.JournalEntry, name: String(late.name) },
      ],
    })
  );
  t.deepEqual(
    [batchLate?.details?.reason, batchLate?.details?.field],
    ['PARTNERS_YEAR_CLOSED', 'documents[0].name'],
    'a batch requested after the close: refused, naming the document'
  );

  // core r118 (core-verify r85 S4-1, mutant R85a): the cancel path.
  const cancelOut = await decide(cancelBefore.approval.id);
  t.deepEqual(
    [
      cancelOut.status,
      cancelOut.payload?.details?.reason,
      cancelOut.payload?.error,
    ],
    [
      422,
      'PARTNERS_YEAR_CLOSED',
      cancelWords(
        `Journal Entry ${String(sale.name)}`,
        '2025-03-01',
        'Nothing was cancelled.'
      ),
    ],
    'a cancel asked for before the close, approved after it: refused at approve, in words'
  );
  const cancelLate = await caught(
    run('request_approval', {
      schemaName: ModelNameEnum.PurchaseInvoice,
      name: bill.name,
      action: 'cancel',
    })
  );
  t.deepEqual(
    [cancelLate?.details?.reason, cancelLate?.message],
    [
      'PARTNERS_YEAR_CLOSED',
      cancelWords(
        `Purchase Invoice ${String(bill.name)}`,
        '2025-12-10',
        'Nothing was requested.'
      ),
    ],
    'a cancel asked for after the close: refused at request, in words'
  );

  // core r118 (Product/UX's r117 S4): PERIOD_LOCKED and ACCOUNT_DISABLED
  // name the document by its type and name, at request and at the gate.
  await setPeriodLock(g, {
    lockDate: '2026-01-31',
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'January closed (synthetic)',
  });
  const cash = await accountOf(g, { accountType: 'Cash' });
  const locked = await je(
    g,
    '2026-01-10',
    [
      [cash, 50, 0],
      ['Bank', 0, 50],
    ],
    false
  );
  const lockedLabel = `Journal Entry ${String(
    locked.name
  )} is dated 2026-01-10, and the books are closed up to 2026-01-31`;
  t.ok(
    String(
      (await caught(ask(ModelNameEnum.JournalEntry, String(locked.name))))
        ?.message
    ).startsWith(lockedLabel),
    'PERIOD_LOCKED at request: "Journal Entry …"'
  );
  t.ok(
    String((await caught(locked.submit()))?.message).startsWith(lockedLabel),
    'PERIOD_LOCKED at the gate: "Journal Entry …"'
  );
  const off = await je(
    g,
    '2026-02-10',
    [
      [cash, 50, 0],
      ['Bank', 0, 50],
    ],
    false
  );
  const cashDoc = await g.doc.getDoc(ModelNameEnum.Account, cash);
  await cashDoc.setAndSync({ disabled: true } as never);
  const offLabel = `Journal Entry ${String(
    off.name
  )} posts to the disabled account "${cash}"`;
  t.ok(
    String(
      (await caught(ask(ModelNameEnum.JournalEntry, String(off.name))))?.message
    ).startsWith(offLabel),
    'ACCOUNT_DISABLED at request: "Journal Entry …"'
  );
  t.ok(
    String((await caught(off.submit()))?.message).startsWith(offLabel),
    'ACCOUNT_DISABLED at the gate: "Journal Entry …"'
  );
  t.end();
});

test('issue 254: a discounted invoice with no discount account, in a partnership with a closed year: request_approval says the account is missing, whichever year it is dated in', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const g = await company('partnership', false);
  await shares(g);
  await je(g, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await close(g);
  const settings = await g.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: await accountOf(g, { rootType: 'Expense' }),
  } as never);
  const drafts: Doc[] = [];
  for (const day of ['2025-12-20', '2026-02-10']) {
    const doc = await invoice(g, day);
    await doc.setAndSync({
      setDiscountAmount: true,
      discountAmount: g.pesa(50),
    } as never);
    drafts.push(doc);
  }
  await settings.setAndSync({ discountAccount: null } as never);
  for (const doc of drafts) {
    const refused = await caught(
      invokeAgentTool(g, 'request_approval', {
        idempotencyKey: `py117-254-${String(doc.name)}`,
        agentId: 'partners-agent',
        reason: 'synthetic',
        schemaName: doc.schemaName,
        name: doc.name,
      })
    );
    t.equal(
      refused?.details?.coreCode,
      'DISCOUNT_ACCOUNT_MISSING',
      refused?.message
    );
  }
  t.end();
});

test('cleanup: testPartnersYearClosed117', async () => {
  for (const fyo of opened) await fyo.close();
});
