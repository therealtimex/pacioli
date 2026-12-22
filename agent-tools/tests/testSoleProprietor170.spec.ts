/**
 * Issue 170 (US-1; team/task/us1/plan.md): a sole proprietor's Owner's
 * Capital and Owner's Draws, found again by links and classification, never
 * by name; Schedule C's draws by classification; the year-end close taking
 * the draws into the capital (Retained Earnings refused); the contribution
 * and draw recipes through the approval gate. All data is made up (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { loadClassification } from 'models/statements/classification';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { toCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setOrganizationType } from '../organizationType';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-sole-prop-170-0123';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'issue 170 test (synthetic)',
};
const CAPITAL = "Owner's Capital";
const DRAWS = "Owner's Draws";
const opened: Fyo[] = [];
let seq = 0;

async function company(
  organizationType: string,
  { gate = true, start = '2026-01-01' } = {}
): Promise<Fyo> {
  const fyo = gate
    ? getTestFyo({ postingGate: approvalsPostingGate })
    : getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Sole Sample ${organizationType} ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: start,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `sole-170-${++seq}`,
      agentId: 'sole-agent',
      reason: 'issue 170 test',
      ...input,
    })
  ).result as Any;
const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

const decide = async (fyo: Fyo, id: string, decision: string) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: { decision, ...owner },
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
const requestApproval = async (fyo: Fyo, name: string) =>
  (await write(fyo, 'request_approval', { schemaName: 'JournalEntry', name }))
    .approval.id as string;
async function approveAndSubmit(fyo: Fyo, name: string) {
  const d = await decide(fyo, await requestApproval(fyo, name), 'approve');
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  return write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
}

/** A journal entry: drafted, approved and posted with the gate. */
async function book(
  fyo: Fyo,
  date: string,
  lines: [string, 'debit' | 'credit', string][]
) {
  const d = await write(fyo, 'create_draft_journal_entry', {
    date,
    userRemark: 'synthetic',
    lines: lines.map(([account, side, amount]) => ({
      account,
      [side]: amount,
    })),
  });
  await approveAndSubmit(fyo, d.name);
  return d.name as string;
}

/** Posted straight (a company with no gate). */
async function post(fyo: Fyo, date: string, rows: [string, number, number][]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
  return je.name as string;
}

async function newAccount(fyo: Fyo, name: string, parentAccount: string) {
  const parent = await fyo.doc.getDoc('Account', parentAccount);
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType: parent.rootType as string,
      isGroup: false,
    })
    .sync();
}
const equityGroup = async (fyo: Fyo) =>
  (await fyo.getValue('Account', 'Capital Stock', 'parentAccount')) as string;

/** A journal entry's lines, as [account, debit, credit] in cents. */
async function linesOf(fyo: Fyo, name: string) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'debit', 'credit', 'idx'],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  return rows.map((r) => [
    r.account,
    fyo.pesa(r.debit ?? 0).float,
    fyo.pesa(r.credit ?? 0).float,
  ]);
}
/** debit − credit of an account's live rows, up to a day. */
async function balance(fyo: Fyo, account: string, from = '', to = '9999') {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit'],
    filters: { account, reverted: false } as never,
  })) as Any[];
  let b = fyo.pesa(0);
  for (const r of rows) {
    const day = String(r.date).slice(0, 10);
    if (day < from || day > to) continue;
    b = b.add(fyo.pesa(r.debit ?? 0)).sub(fyo.pesa(r.credit ?? 0));
  }
  return b.float;
}
const links = async (fyo: Fyo) => [
  (await fyo.getValue('AccountingSettings', 'ownerCapitalAccount')) || null,
  (await fyo.getValue('AccountingSettings', 'ownerDrawsAccount')) || null,
];
async function equityOf(fyo: Fyo, account: string) {
  const c = (await loadClassification(fyo)).accounts.get(account);
  return c?.equity
    ? [c.equity.component, c.equity.movement, c.equity.source]
    : null;
}

process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/* ------------------------------------------------------------------ */
/* Setup, and the accounts found again                                 */
/* ------------------------------------------------------------------ */

test('setup as sole-proprietor makes both accounts, linked and classified', async (t) => {
  const fyo = await company('sole-proprietor');
  const group = await equityGroup(fyo);
  for (const name of [CAPITAL, DRAWS]) {
    const a = (await fyo.db.get('Account', name)) as Any;
    t.deepEqual(
      [a.rootType, a.accountType, Boolean(a.isGroup), a.parentAccount],
      ['Equity', 'Equity', false, group],
      `${name}: an Equity leaf beside Capital Stock`
    );
  }
  t.deepEqual(await links(fyo), [CAPITAL, DRAWS], 'found by their links');
  t.deepEqual(
    [await equityOf(fyo, CAPITAL), await equityOf(fyo, DRAWS)],
    [
      ['capital', 'contributions', 'company'],
      ['capital', 'distributions', 'company'],
    ],
    'classified as the owner’s contributions and draws'
  );
  const again = await write(fyo, 'set_up_owner_accounts', {});
  t.deepEqual(
    [again.capital, again.draws],
    [
      { name: CAPITAL, created: false, adopted: false },
      { name: DRAWS, created: false, adopted: false },
    ],
    'set_up_owner_accounts again: nothing made'
  );
  t.ok(/never to an expense/.test(again.words), 'its words say what for');
  t.deepEqual(again.warnings, [], 'no warning: both classified as made');
  const ctx = await read(fyo, 'get_company_context', {});
  t.deepEqual(
    ctx.ownerAccounts,
    { capital: CAPITAL, draws: DRAWS },
    'get_company_context names them'
  );
  const rename = await refusal(
    write(fyo, 'rename_account', { account: DRAWS, newName: 'Withdrawals' })
  );
  t.deepEqual(
    [rename.code, rename.details?.accountCode],
    ['CONFLICT', 'ACCOUNT_IN_USE'],
    'renamed: refused, since the settings name it (never stale)'
  );
});

test('a c-corp gets nothing; a change to sole-proprietor makes them', async (t) => {
  const fyo = await company('c-corp', { gate: false });
  t.deepEqual(
    [await links(fyo), await fyo.db.exists('Account', CAPITAL)],
    [[null, null], false],
    'a C corporation: no owner accounts'
  );
  t.ok(
    !('ownerAccounts' in (await read(fyo, 'get_company_context', {}))),
    'nor in its context'
  );
  const no = await refusal(write(fyo, 'set_up_owner_accounts', {}));
  t.deepEqual(
    [no.code, no.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOT_A_SOLE_PROPRIETOR'],
    'set_up_owner_accounts: refused for a C corporation'
  );
  t.ok(/“C corporation”/.test(no.message), 'naming the type it is');

  const r = (await setOrganizationType(fyo, {
    value: 'sole-proprietor',
    ...owner,
  })) as Any;
  t.deepEqual(
    [r.changed, r.ownerAccounts, await links(fyo)],
    [true, [CAPITAL, DRAWS], [CAPITAL, DRAWS]],
    'the change makes and links them'
  );
  const back = (await setOrganizationType(fyo, {
    value: 'c-corp',
    ...owner,
  })) as Any;
  t.deepEqual(
    [back.changed, await fyo.db.exists('Account', CAPITAL), await links(fyo)],
    [true, true, [CAPITAL, DRAWS]],
    'changing back: the accounts stay'
  );
});

test('a change refused by a clashing account changes nothing', async (t) => {
  const fyo = await company('c-corp', { gate: false });
  await newAccount(fyo, CAPITAL, 'Current Assets');
  const no = await refusal(
    setOrganizationType(fyo, { value: 'sole-proprietor', ...owner })
  );
  t.deepEqual(
    [no.code, no.details?.reason, no.details?.account],
    ['BUSINESS_RULE_VIOLATION', 'OWNER_OWNER_ACCOUNT_CONFLICT', CAPITAL],
    'an Asset account named Owner’s Capital: refused'
  );
  t.ok(
    /an Asset account, not an Equity account/.test(no.message) &&
      /the type stays C corporation and no account was added/i.test(no.message),
    `in words: ${no.message}`
  );
  t.deepEqual(
    [
      await fyo.getValue('AccountingSettings', 'organizationType'),
      await fyo.db.exists('Account', DRAWS),
      await links(fyo),
    ],
    ['c-corp', false, [null, null]],
    'the type, the chart and the links as they were'
  );
});

/* ------------------------------------------------------------------ */
/* Schedule C's draws: by classification                               */
/* ------------------------------------------------------------------ */

test('an account of the default name classified otherwise: linked, with a warning', async (t) => {
  const fyo = await company('c-corp', { gate: false });
  await newAccount(fyo, DRAWS, await equityGroup(fyo));
  await write(fyo, 'set_statement_classification', {
    statement: 'equity',
    account: DRAWS,
    component: 'otherEquity',
    movement: 'other',
  });
  await fyo.singles.AccountingSettings!.setAndSync(
    'organizationType',
    'sole-proprietor'
  );
  const r = await write(fyo, 'set_up_owner_accounts', {});
  t.deepEqual(
    [r.draws, await equityOf(fyo, DRAWS)],
    [
      { name: DRAWS, created: false, adopted: false },
      ['otherEquity', 'other', 'company'],
    ],
    'used, its classification never rewritten'
  );
  t.deepEqual(
    r.warnings,
    [
      "Owner's Draws is classified as otherEquity / other, so the year-end close and Schedule C don't treat it as the owner's draws: classify it as capital / distributions (set_statement_classification) if it is.",
    ],
    'and said'
  );
});

test("Schedule C's draws read the classification, never the name", async (t) => {
  const fyo = await company('sole-proprietor', { gate: false });
  const group = await equityGroup(fyo);
  const bank = await bankOf(fyo);
  await newAccount(fyo, 'Draws (unclassified)', group);
  await newAccount(fyo, 'Personal Withdrawals', group);
  await newAccount(fyo, 'Household Money', group);
  await write(fyo, 'set_statement_classification', {
    statement: 'equity',
    account: 'Household Money',
    component: 'capital',
    movement: 'distributions',
  });
  await post(fyo, '2026-01-10', [
    [bank, 5000, 0],
    [CAPITAL, 0, 5000],
  ]);
  await post(fyo, '2026-02-10', [
    [DRAWS, 300, 0],
    ['Draws (unclassified)', 10, 0],
    ['Personal Withdrawals', 20, 0],
    ['Household Money', 40, 0],
    [bank, 0, 370],
  ]);
  const r = await read(fyo, 'get_schedule_c_summary', { year: '2026' });
  t.deepEqual(
    r.draws.map((d: Any) => [d.account, d.amount]),
    [
      ['Household Money', '40.00'],
      [DRAWS, '300.00'],
    ],
    'the accounts classified as distributions, whatever their names; names with “draw” or “withdrawal” alone are not'
  );
});

/* ------------------------------------------------------------------ */
/* The recipes, the close and its refusals                             */
/* ------------------------------------------------------------------ */

test('the recipes, Schedule C and the close into Owner’s Capital (pinned)', async (t) => {
  const fyo = await company('sole-proprietor');
  const bank = await bankOf(fyo);
  // Recipe §10: a contribution and a draw, through the approval gate.
  const contribution = await book(fyo, '2026-01-05', [
    [bank, 'debit', '2000'],
    [CAPITAL, 'credit', '2000'],
  ]);
  const draw = await book(fyo, '2026-06-30', [
    [DRAWS, 'debit', '300'],
    [bank, 'credit', '300'],
  ]);
  await book(fyo, '2026-03-31', [
    [bank, 'debit', '900'],
    ['Sales', 'credit', '900'],
  ]);
  await book(fyo, '2026-04-30', [
    ['Office Rent', 'debit', '100'],
    [bank, 'credit', '100'],
  ]);
  t.deepEqual(
    [await linesOf(fyo, contribution), await linesOf(fyo, draw)],
    [
      [
        [bank, 2000, 0],
        [CAPITAL, 0, 2000],
      ],
      [
        [DRAWS, 300, 0],
        [bank, 0, 300],
      ],
    ],
    'the contribution and the draw posted as the recipe says'
  );
  t.deepEqual(
    [await balance(fyo, CAPITAL), await balance(fyo, DRAWS)],
    [-2000, 300],
    'Owner’s Capital 2,000 credit, Owner’s Draws 300 debit'
  );
  const sc = await read(fyo, 'get_schedule_c_summary', { year: '2026' });
  t.deepEqual(
    sc.draws.map((d: Any) => [d.account, d.amount]),
    [[DRAWS, '300.00']],
    'Schedule C lists the draw, never on a line'
  );

  // Retained Earnings: refused, and says where the year closes.
  const re = await refusal(
    write(fyo, 'create_draft_closing_entries', {
      toDate: '2026-12-31',
      retainedEarningsAccount: 'Retained Earnings',
    })
  );
  t.deepEqual(
    [re.code, re.details?.closingCode, re.details?.closesInto],
    ['VALIDATION_ERROR', 'CLOSING_SOLE_PROPRIETOR_TARGET', CAPITAL],
    'into Retained Earnings: refused'
  );
  t.ok(
    /closes into the owner's capital, Owner's Capital, not into "Retained Earnings"/.test(
      re.message
    ) && /Nothing was drafted/.test(re.message),
    `in words: ${re.message}`
  );
  t.deepEqual(
    (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name'],
      filters: { entryType: CLOSING_ENTRY_TYPE },
    })) as unknown[],
    [],
    'nothing drafted'
  );

  // us1 verify S3: nor into the draws account itself.
  const intoDraws = await refusal(
    write(fyo, 'create_draft_closing_entries', {
      toDate: '2026-12-31',
      retainedEarningsAccount: DRAWS,
    })
  );
  t.deepEqual(
    [intoDraws.details?.closingCode, intoDraws.details?.closesInto],
    ['CLOSING_SOLE_PROPRIETOR_TARGET', CAPITAL],
    'into Owner’s Draws: refused too'
  );
  t.ok(
    /not into "Owner's Draws": that account holds the owner's draws, which the close moves into the capital/.test(
      intoDraws.message
    ),
    `in words: ${intoDraws.message}`
  );

  // The close, pinned.
  const close = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [close.retainedEarningsAccount, close.profit, close.draws],
    [
      CAPITAL,
      '800.00',
      { accounts: [{ account: DRAWS, amount: '300.00' }], total: '300.00' },
    ],
    'into Owner’s Capital: profit 800, draws 300'
  );
  const [entry] = close.drafts;
  t.deepEqual(
    await linesOf(fyo, entry.name),
    [
      ['Office Rent', 0, 100],
      ['Sales', 900, 0],
      [DRAWS, 0, 300],
      [CAPITAL, 0, 500],
    ],
    'Dr Sales 900 / Cr Office Rent 100, Cr Owner’s Draws 300, Cr Owner’s Capital 500'
  );
  const doc = (await fyo.db.get('JournalEntry', entry.name)) as Any;
  t.deepEqual(
    [doc.entryType, toCalendarDate(doc.date), doc.userRemark],
    [
      CLOSING_ENTRY_TYPE,
      '2026-12-31',
      "Closing the income and expense accounts and the owner's draws for 2026-01-01..2026-12-31 to Owner's Capital",
    ],
    'a Closing Entry on the year’s last day, its remark naming the draws'
  );

  // A draw posted after the draft makes it stale.
  await book(fyo, '2026-12-20', [
    [DRAWS, 'debit', '50'],
    [bank, 'credit', '50'],
  ]);
  t.match(
    (await refusal(requestApproval(fyo, entry.name))).message,
    /Owner's Draws for the year now comes to 350\.00/,
    'asked for now: refused, with the reason'
  );
  // One asked for before issue 259 still waits.
  const approval = await approvedEarlier(() =>
    requestApproval(fyo, entry.name)
  );
  const stale = await decide(fyo, approval, 'approve');
  t.deepEqual(
    [stale.payload.code, stale.payload.details?.closingStale?.code],
    ['APPROVAL_STALE', 'CLOSING_ENTRY_STALE'],
    'a draw since the draft: the close is stale, and not approved'
  );
  t.ok(
    /Owner's Draws for the year now comes to 350\.00, but the close moves 300\.00/.test(
      stale.payload.error
    ),
    `naming the draws: ${stale.payload.error}`
  );
  t.equal(
    (await decide(fyo, approval, 'reject')).status,
    200,
    'the approver rejects it'
  );
  await write(fyo, 'discard_draft', {
    schemaName: 'JournalEntry',
    name: entry.name,
  });

  const again = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  await approveAndSubmit(fyo, again.drafts[0].name);
  t.deepEqual(
    [
      await balance(fyo, DRAWS, '2026-01-01', '2026-12-31'),
      await balance(fyo, 'Sales', '2026-01-01', '2026-12-31'),
      await balance(fyo, CAPITAL),
    ],
    [0, 0, -2450],
    'posted: the draws and the P&L at zero for the year; capital 2,000 + 800 − 350'
  );
  const ce = await read(fyo, 'get_changes_in_equity', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const bs = await read(fyo, 'get_balance_sheet', { date: '2026-12-31' });
  t.equal(
    ce.rows.find((x: Any) => x.row === 'closing').total,
    bs.equity.total,
    'the equity statement agrees with the balance sheet'
  );
  t.deepEqual(
    ce.closingEntries.map((e: Any) => e.name),
    [again.drafts[0].name],
    'the close is recognised'
  );
});

test('a loss: the capital takes the loss and the draws (pinned)', async (t) => {
  const fyo = await company('sole-proprietor', { gate: false });
  const bank = await bankOf(fyo);
  await post(fyo, '2026-03-31', [
    [bank, 100, 0],
    ['Sales', 0, 100],
  ]);
  await post(fyo, '2026-04-30', [
    ['Office Rent', 400, 0],
    [bank, 0, 400],
  ]);
  await post(fyo, '2026-06-30', [
    [DRAWS, 300, 0],
    [bank, 0, 300],
  ]);
  const close = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [close.profit, close.draws.total],
    ['-300.00', '300.00'],
    'a loss of 300 and draws of 300'
  );
  t.deepEqual(
    await linesOf(fyo, close.drafts[0].name),
    [
      ['Office Rent', 0, 400],
      ['Sales', 100, 0],
      [DRAWS, 0, 300],
      [CAPITAL, 600, 0],
    ],
    'Dr Sales 100 / Cr Office Rent 400, Cr Owner’s Draws 300, Dr Owner’s Capital 600'
  );
});

test('draws alone still close', async (t) => {
  const fyo = await company('sole-proprietor', { gate: false });
  await post(fyo, '2026-06-30', [
    [DRAWS, 120, 0],
    [await bankOf(fyo), 0, 120],
  ]);
  const close = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    await linesOf(fyo, close.drafts[0].name),
    [
      [DRAWS, 0, 120],
      [CAPITAL, 120, 0],
    ],
    'no income or expense: the draws still close into the capital'
  );
});

/* ------------------------------------------------------------------ */
/* A company that was a sole proprietor already                        */
/* ------------------------------------------------------------------ */

test('an existing sole proprietor: its own accounts adopted, its past close into Retained Earnings untouched', async (t) => {
  const fyo = await company('c-corp', { gate: false, start: '2025-01-01' });
  const group = await equityGroup(fyo);
  const bank = await bankOf(fyo);
  await newAccount(fyo, 'Owner Capital', group);
  await newAccount(fyo, 'Owner Drawings', group);
  for (const [account, movement] of [
    ['Owner Capital', 'contributions'],
    ['Owner Drawings', 'distributions'],
  ])
    await write(fyo, 'set_statement_classification', {
      statement: 'equity',
      account,
      component: 'capital',
      movement,
    });
  // 2025, as books kept before issue 170: closed into Retained Earnings.
  await post(fyo, '2025-03-31', [
    [bank, 1000, 0],
    ['Owner Capital', 0, 1000],
  ]);
  await post(fyo, '2025-05-31', [
    [bank, 700, 0],
    ['Sales', 0, 700],
  ]);
  await post(fyo, '2025-08-31', [
    ['Owner Drawings', 200, 0],
    [bank, 0, 200],
  ]);
  const old = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2025-12-31',
    retainedEarningsAccount: 'Retained Earnings',
  });
  const oldDoc = await fyo.doc.getDoc('JournalEntry', old.drafts[0].name);
  await oldDoc.submit();
  const oldLines = await linesOf(fyo, old.drafts[0].name);
  t.deepEqual(
    oldLines,
    [
      ['Sales', 700, 0],
      ['Retained Earnings', 0, 700],
    ],
    '2025 closed into Retained Earnings, as before'
  );
  // The type set before issue 170: no accounts made, no links.
  await fyo.singles.AccountingSettings!.setAndSync(
    'organizationType',
    'sole-proprietor'
  );
  t.deepEqual(await links(fyo), [null, null], 'no links yet');
  t.deepEqual(
    (await read(fyo, 'get_company_context', {})).ownerAccounts,
    { capital: null, draws: null },
    'the context says they are not set up'
  );

  const set = await write(fyo, 'set_up_owner_accounts', {});
  t.deepEqual(
    [set.capital, set.draws],
    [
      { name: 'Owner Capital', created: false, adopted: true },
      { name: 'Owner Drawings', created: false, adopted: true },
    ],
    'the company’s own classified accounts are adopted'
  );
  t.deepEqual(
    [
      await links(fyo),
      await fyo.db.exists('Account', CAPITAL),
      await fyo.db.exists('Account', DRAWS),
    ],
    [['Owner Capital', 'Owner Drawings'], false, false],
    'linked; nothing duplicated'
  );

  await post(fyo, '2026-02-28', [
    [bank, 500, 0],
    ['Sales', 0, 500],
  ]);
  await post(fyo, '2026-07-31', [
    ['Owner Drawings', 150, 0],
    [bank, 0, 150],
  ]);
  const re = await refusal(
    write(fyo, 'create_draft_closing_entries', {
      toDate: '2026-12-31',
      retainedEarningsAccount: 'Retained Earnings',
    })
  );
  t.deepEqual(
    [re.details?.closingCode, re.details?.closesInto],
    ['CLOSING_SOLE_PROPRIETOR_TARGET', 'Owner Capital'],
    '2026 into Retained Earnings: refused, naming its own capital account'
  );
  const close = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    await linesOf(fyo, close.drafts[0].name),
    [
      ['Sales', 500, 0],
      ['Owner Drawings', 0, 150],
      ['Owner Capital', 0, 350],
    ],
    '2026 closes into Owner Capital, the year’s draws with it'
  );
  t.deepEqual(
    close.unclosedBefore,
    [{ account: 'Owner Drawings', balance: '200.00' }],
    'the 2025 draws, never closed, are listed, not moved'
  );
  t.deepEqual(
    [
      await linesOf(fyo, old.drafts[0].name),
      Boolean((await fyo.db.get('JournalEntry', old.drafts[0].name)).submitted),
      await balance(fyo, 'Retained Earnings'),
    ],
    [oldLines, true, -700],
    'the 2025 close into Retained Earnings stays as posted'
  );
});

test('cleanup', async () => {
  for (const f of opened) await f.close();
});
