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
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPartnerShares } from '../partners';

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
  gated = false
): Promise<Fyo> {
  const fyo = gated
    ? getTestFyo({ postingGate: approvalsPostingGate })
    : getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Partners Year Closed Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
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

const shares = (fyo: Fyo) =>
  setPartnerShares(fyo, {
    date: '2025-01-01',
    partners: [
      { party: A, profitPercent: '60', partnerType: 'general' },
      { party: B, profitPercent: '40', partnerType: 'general' },
    ],
    ...owner,
  } as Any);

/** The 2025 close, drafted and posted (ungated companies). */
async function close(fyo: Fyo): Promise<Doc> {
  const plan = await planYearEndClosing(fyo, { toDate: '2025-12-31' });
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

const closedWords = (label: string, date: string, ending: string) =>
  `${label} is dated ${date}, in the year to 2025-12-31, which is closed: its close moved the year's result and the partners' drawings to their capital by their shares, and posting it would change them after that. It can't be posted. Date it after 2025-12-31 and ask for approval again, or an approver cancels the close first, then approves it, then closes the year again. ${ending}`;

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
      `JournalEntry ${String(gp.name)}`,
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
    `JournalEntry ${sale.name} is dated 2025-03-01, in the year to 2025-12-31, which is closed: its close moved the year's result and the partners' drawings to their capital by their shares, and cancelling it would change them after that. It can't be cancelled. An approver cancels the close first, then cancels it, then closes the year again. Nothing was cancelled.`,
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

  const plan = await planYearEndClosing(g, { toDate: '2025-12-31' });
  const [closeName] = await draftClosingEntries(g, plan);
  await post(ModelNameEnum.JournalEntry, closeName);

  const out = await decide(pending.approval.id);
  t.deepEqual(
    [
      out.status,
      out.payload?.error?.details?.reason ?? out.payload?.error?.code,
    ],
    [422, 'PARTNERS_YEAR_CLOSED'],
    'approve after the close: refused, PARTNERS_YEAR_CLOSED'
  );
  t.equal(
    out.payload?.error?.message,
    closedWords(
      `JournalEntry ${String(early.name)}`,
      '2025-12-20',
      'Nothing was posted.'
    ),
    'the words at approve'
  );
  t.equal(
    (
      (await invokeAgentTool(g, 'get_approval', { id: pending.approval.id }))
        .result as Any
    ).approval?.status,
    'pending',
    'the approval stays pending'
  );
  t.equal(await submitted(g, early), false, 'nothing posted');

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
        `JournalEntry ${String(late.name)}`,
        '2025-12-21',
        'Nothing was requested.'
      ),
    ],
    'at request: PARTNERS_YEAR_CLOSED, in words, nothing requested'
  );
  t.end();
});

test('cleanup: testPartnersYearClosed117', async () => {
  for (const fyo of opened) await fyo.close();
});
