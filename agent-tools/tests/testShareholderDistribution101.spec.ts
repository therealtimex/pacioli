/**
 * #101 part 3 (agent r203b): draft_shareholder_distribution.
 *
 * An S corporation with two shareholders (A 60 shares, C 40) and a C
 * corporation:
 * - one entry, Dr Shareholder Distributions (party = the shareholder) / Cr
 *   the bank; the account made on first use; a draft, posted only through
 *   approval;
 * - the checks, listed and never refused: no wages that year, out of
 *   proportion (A alone: 100 % of the distributions against 60 % of the
 *   share-days; then C's brings them in line), the AAA not known yet;
 * - refused: a C corporation, a party holding no shares, an expense account
 *   as the bank, a zero amount.
 * All names and figures are made up (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { SHAREHOLDER_DISTRIBUTIONS } from 'models/sCorp/accounts';
import { SHAREHOLDING } from 'models/sCorp/shareholding';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-distribution-101';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const A = 'Shareholder A (synthetic)';
const C = 'Shareholder C (synthetic)';
const X = 'Not a shareholder (synthetic)';
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Distribution Draft ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, C, X])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

const holding = (fyo: Fyo, party: string, shares: number, from: string) =>
  fyo.doc
    .getNewDoc(SHAREHOLDING, {
      party,
      shares,
      effectiveFrom: parseCalendarDate(from),
      kind: 'issued',
      changeDate: parseCalendarDate(from),
      approverId: 'Owner (synthetic)',
      reason: 'synthetic',
    } as DocValueMap)
    .sync();

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `dist-101-${++seq}`,
      agentId: 'dist-agent',
      reason: 'issue 101 test',
      ...input,
    })
  ).result as Any;
async function fails(fyo: Fyo, input: Record<string, unknown>) {
  try {
    await write(fyo, 'draft_shareholder_distribution', input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error('draft_shareholder_distribution unexpectedly succeeded');
}

async function approveAndSubmit(fyo: Fyo, name: string) {
  const req = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  const d = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  return write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
}

const check = (out: Any, name: string) =>
  (out.checks as Any[]).find((c) => c.check === name);

let s: Fyo;
let bank = '';

test('setup: an S corporation, A 60 shares and C 40 from the year start', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  s = await company('s-corp');
  await holding(s, A, 60, '2026-01-01');
  await holding(s, C, 40, '2026-01-01');
  bank = await bankOf(s);
  t.equal(
    await s.db.exists(ModelNameEnum.Account, SHAREHOLDER_DISTRIBUTIONS),
    false,
    'no Shareholder Distributions account before the first one'
  );
  t.end();
});

test('a distribution to A: one entry, Dr Shareholder Distributions (A) / Cr the bank; a draft; the checks listed', async (t) => {
  const out = await write(s, 'draft_shareholder_distribution', {
    party: A,
    amount: '600.00',
    date: '2026-06-15',
    bankAccount: bank,
  });
  const je = await s.doc.getDoc(ModelNameEnum.JournalEntry, out.name);
  t.deepEqual(
    (je.accounts as Any[]).map((l) => [
      l.account,
      Number(l.debit?.float ?? 0),
      Number(l.credit?.float ?? 0),
      l.party || null,
    ]),
    [
      [SHAREHOLDER_DISTRIBUTIONS, 600, 0, A],
      [bank, 0, 600, null],
    ],
    'one entry: Dr Shareholder Distributions naming A, Cr the bank'
  );
  t.deepEqual(
    [
      je.submitted,
      out.distribution.accountCreated,
      await s.getValue(
        ModelNameEnum.Account,
        SHAREHOLDER_DISTRIBUTIONS,
        'rootType'
      ),
    ],
    [false, true, 'Equity'],
    'a draft, not posted; the account made, an equity account (never an expense)'
  );
  t.deepEqual(
    (out.checks as Any[]).map((c) => [c.check, c.status]),
    [
      ['wages', 'listed'],
      ['proportion', 'listed'],
      ['aaa', 'unknown'],
    ],
    'the three checks: no wages in 2026, out of proportion, the AAA not known yet'
  );
  t.ok(
    /No wages were paid in 2026/.test(check(out, 'wages').words),
    'wages: the words'
  );
  const a = (check(out, 'proportion').details.shareholders as Any[]).find(
    (x) => x.party === A
  );
  t.deepEqual(
    [a.percentOfDistributions, a.percentOfShareDays],
    ['100.0000', '60.0000'],
    'A: 100 % of the distributions, 60 % of the share-days'
  );
  t.ok(/isn't known yet/.test(check(out, 'aaa').words), 'aaa: not known yet');
  await approveAndSubmit(s, out.name);
  const rows = (await s.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: { account: SHAREHOLDER_DISTRIBUTIONS, reverted: false },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.party, Number(r.debit)]),
    [[A, 600]],
    'posted through approval: on the ledger with A as party'
  );
  t.end();
});

test("then C's 400: in proportion (60/40), the account found", async (t) => {
  const out = await write(s, 'draft_shareholder_distribution', {
    party: C,
    amount: '400.00',
    date: '2026-07-01',
    bankAccount: bank,
  });
  t.deepEqual(
    [out.distribution.accountCreated, check(out, 'proportion').status],
    [false, 'clear'],
    'A 600 posted + C 400 drafted: 60 % and 40 %, as the share-days'
  );
  t.end();
});

test('refusals: a C corporation, a party with no shares, an expense account, a zero amount', async (t) => {
  const c = await company('c-corp');
  const notS = await fails(c, {
    party: A,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: await bankOf(c),
  });
  t.deepEqual(
    [
      notS.code,
      notS.details?.reason,
      await c.db.exists(ModelNameEnum.Account, SHAREHOLDER_DISTRIBUTIONS),
    ],
    ['BUSINESS_RULE_VIOLATION', 'NOT_S_CORPORATION', false],
    'a C corporation: refused, nothing made'
  );
  const nobody = await fails(s, {
    party: X,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: bank,
  });
  t.deepEqual(
    [nobody.code, nobody.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOT_A_SHAREHOLDER'],
    'a party holding no shares: refused'
  );
  const expense = (
    (await s.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
    })) as Any[]
  )[0].name as string;
  const asExpense = await fails(s, {
    party: A,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: expense,
  });
  const issue = (asExpense.details?.issues ?? [])[0];
  t.deepEqual(
    [asExpense.code, issue?.field],
    ['VALIDATION_ERROR', 'bankAccount'],
    'an expense account: refused'
  );
  t.ok(
    /never an expense/.test(String(issue?.message)),
    'in words: never an expense'
  );
  const zero = await fails(s, {
    party: A,
    amount: '0',
    date: '2026-06-15',
    bankAccount: bank,
  });
  t.deepEqual(
    [zero.code, (zero.details?.issues ?? []).map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['amount']],
    'zero: refused'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
