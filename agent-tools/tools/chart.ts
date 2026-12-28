/**
 * Chart of accounts tools (issue #7): read the tree, add an account, rename,
 * disable or enable one, change its type, delete an unused one.
 *
 * A chart change posts nothing and changes no posted or approved content, so
 * it is a recorded configuration change, not an approval:
 * - every change is an agent write (idempotency key, agentId, reason in the
 *   AgentToolCall row) and leaves an AuditRecord with before and after
 *   (agent-tools/auditLog.ts), in the same database transaction;
 * - what could change the books is refused instead of approved:
 *   - an account with ledger entries (posted or cancelled) cannot be deleted
 *     or change type (`ACCOUNT_HAS_ENTRIES`);
 *   - an account anything refers to (ledger rows, drafts, posted documents,
 *     items, parties, tax templates, settings, bank statements) cannot be
 *     renamed: the account's name is its key, and the core's rename does not
 *     follow references, so a rename would orphan them, and following them
 *     would rewrite posted, approved content (`ACCOUNT_IN_USE`);
 *   - disabling needs a zero balance, no open drafts, no master data or
 *     setting that defaults to it, no unreconciled bank lines and no enabled
 *     sub-account; a disabled account keeps its history and appears in every
 *     report, it only takes no new drafts.
 * - budget lines (#43, lead tools-task r17) are usage of their own
 *   (`budgets`): a plan doesn't stop an account being disabled, but it does
 *   stop a type change (the amounts are in the account's own direction), a
 *   rename and a delete.
 * The read-only view is `/api/view/accounts` (viewHttp.ts).
 */
import { costOfSalesTypes } from '../costOfSalesType';
import { equityOutsideEquity } from '../equityOutsideEquity';
import { accountNameProblem } from 'models/baseModels/Account/accountLabel';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { costListYearsNaming } from 'models/cooperative/yearStatements';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  configAuditName,
  configAuditsFor,
  recordConfigAudit,
} from '../auditLog';
import {
  ACCOUNT_TYPE_ROOTS,
  accountTypeMismatches,
  typeRootProblem,
} from '../accountTypeRoots';
import { AgentToolError, fieldError } from '../errors';
import { codeOfAccountName, loadAccountIndex } from '../imports/accounts';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { contributionAccounts } from 'models/regionalModels/us/donorAcknowledgment';

/** #91: an Income account's contribution setting (Account.contribution). */
const CONTRIBUTION_CHOICES = ['Cash', 'In-kind', 'None'] as const;

const ACCOUNT = ModelNameEnum.Account;
const ALE = ModelNameEnum.AccountingLedgerEntry;
/** #43: a budget line's Link to Account is its own kind of usage. */
const BUDGET = 'Budget';

export const ROOT_TYPES = [
  'Asset',
  'Liability',
  'Equity',
  'Income',
  'Expense',
] as const;

/** Core's Account.accountType options (schemas/app/Account.json). */
export const ACCOUNT_TYPES = [
  'Accumulated Depreciation',
  'Bank',
  'Cash',
  'Chargeable',
  'Cost of Goods Sold',
  'Depreciation',
  'Equity',
  'Expense Account',
  'Expenses Included In Valuation',
  'Fixed Asset',
  'Income Account',
  'Payable',
  'Receivable',
  'Round Off',
  'Stock',
  'Stock Adjustment',
  'Stock Received But Not Billed',
  'Tax',
  'Temporary',
] as const;

export interface ChartAccount {
  name: string;
  accountNumber: string | null;
  rootType: string;
  accountType: string | null;
  isGroup: boolean;
  parentAccount: string | null;
  currency: string | null;
  disabled: boolean;
}

function toChartAccount(r: Record<string, unknown>): ChartAccount {
  return {
    name: r.name as string,
    accountNumber: ((r.accountNumber as string) ?? '').trim() || null,
    rootType: r.rootType as string,
    accountType: (r.accountType as string) || null,
    isGroup: Boolean(r.isGroup),
    parentAccount: (r.parentAccount as string) || null,
    currency: (r.currency as string) || null,
    disabled: Boolean(r.disabled),
  };
}

const ACCOUNT_FIELDS = [
  'name',
  'accountNumber',
  'rootType',
  'accountType',
  'isGroup',
  'parentAccount',
  'currency',
  'disabled',
];

async function allAccounts(fyo: Fyo): Promise<ChartAccount[]> {
  return (
    (await fyo.db.getAllRaw(ACCOUNT, { fields: ACCOUNT_FIELDS })) as Record<
      string,
      unknown
    >[]
  ).map(toChartAccount);
}

async function getAccount(fyo: Fyo, name: string): Promise<ChartAccount> {
  const [row] = (await fyo.db.getAllRaw(ACCOUNT, {
    fields: ACCOUNT_FIELDS,
    filters: { name },
  })) as Record<string, unknown>[];
  return toChartAccount(row);
}

/**
 * The account an agent named, group or leaf, enabled or not: by exact name,
 * then by account number (code), then by the code at the start or end of a
 * name (`1121-01 Tiền gửi VCB`, `Cash - 1111`).
 */
export async function findChartAccount(
  fyo: Fyo,
  value: string,
  field: string
): Promise<ChartAccount> {
  const v = value.trim();
  if (await fyo.db.exists(ACCOUNT, v)) return getAccount(fyo, v);
  const code = codeOfAccountName(v) ?? v;
  const found = (await loadAccountIndex(fyo)).byCode.get(code) ?? [];
  if (found.length > 1) {
    throw fieldError(
      field,
      `code ${code} matches ${found
        .map((a) => `"${a.name}"`)
        .join(', ')}; give the account name`,
      'VALIDATION_ERROR',
      { matches: found.map((a) => a.name) }
    );
  }
  if (!found.length) {
    throw fieldError(
      field,
      `account "${v}" does not exist (give its name or its code; see get_chart_of_accounts)`,
      'NOT_FOUND'
    );
  }
  return getAccount(fyo, found[0].name);
}

/* ------------------------------------------------------------------ */
/* What refers to an account                                           */
/* ------------------------------------------------------------------ */

interface DocRef {
  schemaName: string;
  name: string;
}

interface MasterRef extends DocRef {
  field: string;
}

export interface AccountUsage {
  /** Ledger rows on the account itself: live and reverted. */
  ledgerEntries: number;
  /** Live rows only (`reverted = false`), as the trial balance sums them. */
  liveLedgerEntries: number;
  /** Debit − credit of the live rows on it and every account under it. */
  balance: string;
  /** Accounts directly under it. */
  children: { name: string; disabled: boolean }[];
  /** Posting documents not submitted (and not cancelled) that name it. */
  drafts: DocRef[];
  /** Submitted or cancelled documents that name it. */
  postedDocuments: DocRef[];
  /** Master data and settings that name it (items, parties, tax templates…). */
  masters: MasterRef[];
  /** Budgets with a line on it (#43): a plan, not master data. */
  budgets: string[];
  /** Bank statements on it, and its lines not reconciled yet. */
  bankStatements: number;
  unreconciledBankLines: number;
}

const LIST_CAP = 50;

function pushUnique<T extends DocRef>(list: T[], ref: T) {
  if (
    !list.some(
      (r) =>
        r.schemaName === ref.schemaName &&
        r.name === ref.name &&
        (r as Partial<MasterRef>).field === (ref as Partial<MasterRef>).field
    )
  )
    list.push(ref);
}

/**
 * Everything that names `name` through a Link to Account, in every schema
 * (child tables resolved to the document they belong to), plus its ledger
 * rows, balance and sub-accounts. Read with fyo only.
 */
export async function accountUsage(
  fyo: Fyo,
  name: string
): Promise<AccountUsage> {
  const usage: AccountUsage = {
    ledgerEntries: 0,
    liveLedgerEntries: 0,
    balance: '0.00',
    children: [],
    drafts: [],
    postedDocuments: [],
    masters: [],
    budgets: [],
    bankStatements: 0,
    unreconciledBankLines: 0,
  };

  const accounts = await allAccounts(fyo);
  usage.children = accounts
    .filter((a) => a.parentAccount === name)
    .map((a) => ({ name: a.name, disabled: a.disabled }));
  const subtree = new Set([name]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const a of accounts) {
      if (
        a.parentAccount &&
        subtree.has(a.parentAccount) &&
        !subtree.has(a.name)
      ) {
        subtree.add(a.name);
        grew = true;
      }
    }
  }

  const rows = (await fyo.db.getAllRaw(ALE, {
    fields: ['account', 'debit', 'credit', 'reverted'],
    filters: { account: ['in', [...subtree]] } as never,
  })) as Record<string, unknown>[];
  let balance = fyo.pesa(0);
  for (const r of rows) {
    if (r.account === name) {
      usage.ledgerEntries += 1;
      if (!r.reverted) usage.liveLedgerEntries += 1;
    }
    if (!r.reverted) {
      balance = balance
        .add(fyo.pesa(r.debit as string))
        .sub(fyo.pesa(r.credit as string));
    }
  }
  usage.balance = moneyToString(balance);

  const submittable = new Map<
    string,
    Map<string, { submitted: boolean; cancelled: boolean }>
  >();
  const stateOf = async (schemaName: string, docName: string) => {
    let byName = submittable.get(schemaName);
    if (!byName) {
      byName = new Map();
      submittable.set(schemaName, byName);
    }
    if (!byName.has(docName)) {
      const [r] = (await fyo.db.getAllRaw(schemaName, {
        fields: ['submitted', 'cancelled'],
        filters: { name: docName },
      })) as Record<string, unknown>[];
      byName.set(docName, {
        submitted: Boolean(r?.submitted),
        cancelled: Boolean(r?.cancelled),
      });
    }
    return byName.get(docName)!;
  };

  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema || schema.isAbstract) continue;
    if (schema.name === ACCOUNT || schema.name === ALE) continue;
    const linkFields = schema.fields
      .filter(
        (f) =>
          f.fieldtype === 'Link' &&
          (f as { target?: string }).target === ACCOUNT
      )
      .map((f) => f.fieldname);
    if (!linkFields.length) continue;

    if (schema.isSingle) {
      const values = await fyo.db.getSingleValues(
        ...linkFields.map((fieldname) => ({ fieldname, parent: schema.name }))
      );
      for (const v of values) {
        if (v.value === name)
          pushUnique(usage.masters, {
            schemaName: schema.name,
            name: schema.name,
            field: v.fieldname,
          });
      }
      continue;
    }

    for (const field of linkFields) {
      const found = (await fyo.db.getAllRaw(schema.name, {
        fields: schema.isChild
          ? ['name', 'parent', 'parentSchemaName']
          : schema.name === ModelNameEnum.BankStatementLine
          ? ['name', 'status']
          : ['name'],
        filters: { [field]: name },
      })) as Record<string, unknown>[];
      for (const r of found) {
        if (schema.name === ModelNameEnum.BankStatement) {
          usage.bankStatements += 1;
          continue;
        }
        if (schema.name === ModelNameEnum.BankStatementLine) {
          if (r.status !== 'Reconciled') usage.unreconciledBankLines += 1;
          continue;
        }
        const owner = schema.isChild
          ? {
              schemaName: r.parentSchemaName as string,
              name: r.parent as string,
            }
          : { schemaName: schema.name, name: r.name as string };
        if (!owner.schemaName || !owner.name) continue;
        if (owner.schemaName === BUDGET) {
          if (!usage.budgets.includes(owner.name))
            usage.budgets.push(owner.name);
          continue;
        }
        if (fyo.schemaMap[owner.schemaName]?.isSubmittable) {
          const st = await stateOf(owner.schemaName, owner.name);
          pushUnique(
            st.submitted || st.cancelled ? usage.postedDocuments : usage.drafts,
            owner
          );
        } else {
          pushUnique(usage.masters, {
            ...owner,
            field: schema.isChild ? `${schema.name}.${field}` : field,
          });
        }
      }
    }
  }
  return usage;
}

/** Usage as returned to the agent: long lists capped, with their counts. */
function usageForAgent(u: AccountUsage) {
  return {
    ledgerEntries: u.ledgerEntries,
    liveLedgerEntries: u.liveLedgerEntries,
    balance: u.balance,
    children: u.children.slice(0, LIST_CAP),
    childCount: u.children.length,
    drafts: u.drafts.slice(0, LIST_CAP),
    draftCount: u.drafts.length,
    postedDocuments: u.postedDocuments.slice(0, LIST_CAP),
    postedDocumentCount: u.postedDocuments.length,
    masters: u.masters.slice(0, LIST_CAP),
    masterCount: u.masters.length,
    budgets: u.budgets.slice(0, LIST_CAP),
    budgetCount: u.budgets.length,
    bankStatements: u.bankStatements,
    unreconciledBankLines: u.unreconciledBankLines,
  };
}

function refused(
  accountCode: string,
  field: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return new AgentToolError('CONFLICT', `${field}: ${message}`, {
    field,
    issues: [{ field, message }],
    accountCode,
    ...extra,
  });
}

function describeUsage(u: AccountUsage): string {
  const parts: string[] = [];
  if (u.ledgerEntries) parts.push(`${u.ledgerEntries} ledger entries`);
  if (u.drafts.length)
    parts.push(
      `drafts ${u.drafts
        .slice(0, 5)
        .map((d) => `${d.schemaName} ${d.name}`)
        .join(', ')}${
        u.drafts.length > 5 ? ` and ${u.drafts.length - 5} more` : ''
      }`
    );
  if (u.postedDocuments.length)
    parts.push(`${u.postedDocuments.length} posted or cancelled documents`);
  if (u.masters.length)
    parts.push(
      `${u.masters
        .slice(0, 5)
        .map((m) => `${m.schemaName} ${m.name} (${m.field})`)
        .join(', ')}${
        u.masters.length > 5 ? ` and ${u.masters.length - 5} more` : ''
      }`
    );
  if (u.budgets.length)
    parts.push(
      `budgets ${u.budgets
        .slice(0, 5)
        .map((b) => `"${b}"`)
        .join(', ')}${
        u.budgets.length > 5 ? ` and ${u.budgets.length - 5} more` : ''
      }`
    );
  if (u.bankStatements) parts.push(`${u.bankStatements} bank statements`);
  if (u.unreconciledBankLines)
    parts.push(`${u.unreconciledBankLines} unreconciled bank lines`);
  return parts.join('; ');
}

/**
 * Refuses a code another account already has, as its number or as the code
 * in its name (`except`: the account being renamed). `asNumber`: it will be
 * the account's own number, and an account that has it only in its name
 * doesn't stand in the way: every lookup then finds the one with the number.
 */
async function assertCodeFree(
  fyo: Fyo,
  code: string,
  field: string,
  except: string | null,
  asNumber = false
) {
  // Without regard to letter case (verifier-2, tools-verify2 r2): 1113a and
  // 1113A would be two keys, but an agent or a reader could take one for the
  // other.
  const key = code.toLowerCase();
  const others = [...(await loadAccountIndex(fyo)).byCode.entries()]
    .filter(([c]) => c.toLowerCase() === key)
    .flatMap(([, accounts]) => accounts)
    .filter(
      (a) => a.name !== except && !(asNumber && !a.hasNumber && a.code === code)
    );
  const numbered = (
    (await fyo.db.getAllRaw(ACCOUNT, {
      fields: ['name', 'accountNumber'],
    })) as { name: string; accountNumber: string | null }[]
  ).filter(
    (a) => a.name !== except && a.accountNumber?.trim().toLowerCase() === key
  );
  const clash = others[0]
    ? { name: others[0].name, code: others[0].code }
    : numbered[0]
    ? {
        name: numbered[0].name,
        code: (numbered[0].accountNumber ?? '').trim(),
      }
    : null;
  if (clash) {
    const theirs = clash.code;
    const sameCase = theirs === code;
    throw refused(
      'ACCOUNT_EXISTS',
      field,
      sameCase
        ? `code ${code} is already "${clash.name}"'s; two accounts with one code would make every lookup of ${code} ambiguous`
        : `code ${code} differs only in letter case from ${theirs}, "${clash.name}"'s; codes are compared without regard to case, so the two would be taken for one another`,
      { existing: await getAccount(fyo, clash.name) }
    );
  }
}

/* ------------------------------------------------------------------ */
/* get_chart_of_accounts                                               */
/* ------------------------------------------------------------------ */

const chartInput = s.object({
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Only this account and the accounts under it (name or code). Default: the whole chart.',
    })
  ),
  rootType: s.optional(
    s.enum(ROOT_TYPES, 'Only the accounts of this root type.')
  ),
  includeDisabled: s.optional(
    s.boolean('Include disabled accounts (flagged `disabled`). Default true.')
  ),
});

export interface ChartTreeRow extends ChartAccount {
  level: number;
  /** Ledger rows on the account itself, live or reverted. */
  ledgerEntries: number;
  /** Debit − credit of the live rows on it and everything under it. */
  balance: string;
  /** #91: its own contribution setting ("" = as its group). */
  contribution?: string;
  /** #91: Cash or In-kind when credits to it are donor contributions (own or inherited), else null. */
  contributionKind?: string | null;
}

/** The chart as a tree, depth first, siblings by code then name. */
export async function chartTree(
  fyo: Fyo,
  input: InferShape<typeof chartInput.shape>
): Promise<{ count: number; accounts: ChartTreeRow[] }> {
  const accounts = await allAccounts(fyo);
  const byName = new Map(accounts.map((a) => [a.name, a]));
  const children = new Map<string | null, ChartAccount[]>();
  for (const a of accounts) {
    const parent =
      a.parentAccount && byName.has(a.parentAccount) ? a.parentAccount : null;
    children.set(parent, [...(children.get(parent) ?? []), a]);
  }
  const order = (x: ChartAccount, y: ChartAccount) => {
    const cx = x.accountNumber ?? codeOfAccountName(x.name) ?? '';
    const cy = y.accountNumber ?? codeOfAccountName(y.name) ?? '';
    if (cx && cy && cx !== cy) return cx < cy ? -1 : 1;
    if (cx && !cy) return -1;
    if (!cx && cy) return 1;
    return x.name < y.name ? -1 : x.name > y.name ? 1 : 0;
  };
  for (const list of children.values()) list.sort(order);

  const own = new Map<
    string,
    { count: number; balance: ReturnType<Fyo['pesa']> }
  >();
  const rows = (await fyo.db.getAllRaw(ALE, {
    fields: ['account', 'debit', 'credit', 'reverted'],
  })) as Record<string, unknown>[];
  for (const r of rows) {
    const key = r.account as string;
    const cur = own.get(key) ?? { count: 0, balance: fyo.pesa(0) };
    cur.count += 1;
    if (!r.reverted)
      cur.balance = cur.balance
        .add(fyo.pesa(r.debit as string))
        .sub(fyo.pesa(r.credit as string));
    own.set(key, cur);
  }

  const out: ChartTreeRow[] = [];
  const walk = (a: ChartAccount, level: number): ReturnType<Fyo['pesa']> => {
    const row: ChartTreeRow = {
      ...a,
      level,
      ledgerEntries: own.get(a.name)?.count ?? 0,
      balance: '0.00',
    };
    out.push(row);
    let total = own.get(a.name)?.balance ?? fyo.pesa(0);
    for (const c of children.get(a.name) ?? [])
      total = total.add(walk(c, level + 1));
    row.balance = moneyToString(total);
    return total;
  };

  let roots = children.get(null) ?? [];
  if (input.account) {
    roots = [await findChartAccount(fyo, input.account, 'account')];
  }
  for (const r of roots) walk(r, 0);

  // #91: each account's own contribution setting and the resolved kind.
  const contributions = await contributionAccounts(fyo);
  for (const r of out) {
    const c = contributions.get(r.name);
    r.contribution = c?.own ?? '';
    r.contributionKind = c?.kind ?? null;
  }

  const includeDisabled = input.includeDisabled ?? true;
  const filtered = out.filter(
    (r) =>
      (!input.rootType || r.rootType === input.rootType) &&
      (includeDisabled || !r.disabled)
  );
  return { count: filtered.length, accounts: filtered };
}

export const getChartOfAccountsTool: ReadTool = {
  name: 'get_chart_of_accounts',
  kind: 'read',
  description:
    'The chart of accounts as a tree, depth first (siblings by code, then name): each account with accountNumber (code), rootType, accountType, isGroup, parentAccount, level, currency, disabled, ledgerEntries (rows on the account itself, live or reverted: an account with any cannot be deleted or change type) and balance (debit − credit of the live rows on it and every account under it). `account` limits it to one account and its sub-accounts; `rootType` to one root type; `includeDisabled: false` leaves disabled accounts out.',
  input: chartInput,
  async run(ctx, input: InferShape<typeof chartInput.shape>) {
    return chartTree(ctx.fyo, input);
  },
};

/* ------------------------------------------------------------------ */
/* Write helpers                                                       */
/* ------------------------------------------------------------------ */

interface Who {
  idempotencyKey: string;
  agentId: string;
  reason: string;
}

async function accountResult(
  fyo: Fyo,
  name: string,
  extra: Record<string, unknown>
) {
  return {
    account: await getAccount(fyo, name),
    ...extra,
  };
}

/** Issue 419: older accounts that have the new one's number in their names. */
async function sameCodeInName(fyo: Fyo, name: string) {
  const { all } = await loadAccountIndex(fyo);
  const its = all.get(name);
  if (!its?.hasNumber) return {};
  const older = [...all.values()].filter(
    (a) => a.name !== name && a.code === its.code
  );
  if (!older.length) return {};
  const names = older.map((a) => `"${a.name}"`).join(', ');
  return {
    sameCodeInName: {
      accounts: older.map((a) => a.name),
      message: `${names} ${older.length > 1 ? 'have' : 'has'} the code ${
        its.code
      } only in the name, not as a number. Nothing moves: what is posted there stays there, and drafts, tax templates, items and settings that name it go on using it. From now on the code ${
        its.code
      } means "${name}" everywhere; for the older account give its whole name. Tell the Human.`,
    },
  };
}

/** A resumed call whose change committed: report it from the audit record. */
async function resumed(
  fyo: Fyo,
  key: string,
  name: string,
  more: Record<string, unknown> = {}
) {
  const auditRecord = configAuditName(key, name);
  const changed = await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord);
  return accountResult(fyo, name, {
    changed,
    auditRecord: changed ? auditRecord : null,
    ...more,
  });
}

/**
 * The core gives an account saved without a type its parent's type
 * (Account.beforeSync), so `accountType: null` under a typed parent would
 * not stick; refused rather than reported as done.
 */
function noTypeUnder(parent: ChartAccount) {
  return fieldError(
    'accountType',
    `null is not possible under "${parent.name}" (type ${String(
      parent.accountType
    )}): the core gives an account without a type its parent's type. Give a type, or omit accountType to keep the parent's`
  );
}

const accountRef = (description: string) => s.string({ max: 200, description });

/* ------------------------------------------------------------------ */
/* create_account                                                      */
/* ------------------------------------------------------------------ */

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 200,
    description:
      'The new account\'s name, unique in the chart (e.g. "Office Supplies", or "6421-05 - Office supplies" for a coded chart).',
  }),
  parentAccount: accountRef(
    'The group it goes under, by name or code. Its root type is inherited. A leaf is refused: make it a group first with change_account_type { isGroup: true } (only an account nothing uses).'
  ),
  isGroup: s.boolean(
    'true for a group that holds sub-accounts; false for an account that takes postings.'
  ),
  accountType: s.optional(
    s.nullable(
      s.enum(ACCOUNT_TYPES),
      "Account type (Bank, Cash, Receivable, Payable, Tax, …). Omitted: the parent's, as the core does. null: none, only under a parent without a type (the core gives an untyped account its parent's type)."
    )
  ),
  accountNumber: s.optional(
    s.string({
      max: 50,
      description:
        'Account code, unique in the chart (e.g. "6421-05"). Required under a numbered parent, and must start with the parent\'s number followed by more (6421 → "6421-05").',
    })
  ),
  currency: s.optional(
    s.string({
      max: 10,
      description:
        'Currency for a foreign-currency account (e.g. "USD"). Omitted: the parent\'s currency, or the company currency.',
    })
  ),
  contribution: s.optional(
    s.enum(
      CONTRIBUTION_CHOICES,
      '#91, Income accounts only: Cash (credits are donor contributions), In-kind (non-cash contributions), None (not, whatever the group says). Omitted: as its group (see set_account_contribution).'
    )
  ),
});

export const createAccountTool: WriteTool = {
  name: 'create_account',
  kind: 'write',
  description:
    'Add an account under a group of the chart (a recorded configuration change, no approval: it posts nothing). Root type from the parent; accountType and currency from the parent unless given. Refuses a name or code already in the chart (CONFLICT, accountCode ACCOUNT_EXISTS); an accountNumber that so far is only a part of the name of an account without a number is taken, and `sameCodeInName` says which account that is and that it keeps its rows. Refuses a leaf or disabled parent, and under a numbered parent an accountNumber that is missing or does not extend the parent number (VALIDATION_ERROR on accountNumber). Leaves an AuditRecord (AccountAdded). Returns the account.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape> & Who, call) {
    const { fyo } = ctx;
    const name = input.name.trim();
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      return {
        result: await resumed(
          fyo,
          call.key,
          call.reference.name,
          await sameCodeInName(fyo, call.reference.name)
        ),
        reference: call.reference,
      };
    }
    if (!name) throw fieldError('name', 'must not be empty');
    if (await fyo.db.exists(ACCOUNT, name)) {
      throw refused(
        'ACCOUNT_EXISTS',
        'name',
        `account "${name}" already exists`,
        {
          existing: await getAccount(fyo, name),
        }
      );
    }
    // #48 (lead r60, verifier-2 core2-verify r47 note 2): the core refuses a
    // name that is another account's label, with no field; the same check,
    // first, names the field. The core's words.
    const labelled = await accountNameProblem(fyo, null, name);
    if (labelled) {
      throw fieldError('name', labelled, 'BUSINESS_RULE_VIOLATION');
    }
    const parent = await findChartAccount(
      fyo,
      input.parentAccount,
      'parentAccount'
    );
    if (!parent.isGroup) {
      throw fieldError(
        'parentAccount',
        `"${parent.name}" is not a group; make it one with change_account_type { isGroup: true } first (refused if anything uses it), or choose a group`
      );
    }
    if (parent.disabled) {
      throw fieldError(
        'parentAccount',
        `"${parent.name}" is disabled; enable it first with set_account_disabled { disabled: false }`
      );
    }
    const accountNumber = input.accountNumber?.trim() || null;
    const nameCode = codeOfAccountName(name);
    if (accountNumber && nameCode && nameCode !== accountNumber) {
      throw fieldError(
        'accountNumber',
        `${accountNumber} differs from the code ${nameCode} the name starts or ends with; give the same code, or a name without one`
      );
    }
    // The code lookups go by accountNumber, else by the code in the name:
    // a second account with the same number, or two that have it only in
    // their names, would make every lookup of it ambiguous.
    const code = accountNumber ?? nameCode;
    if (code)
      await assertCodeFree(
        fyo,
        code,
        accountNumber ? 'accountNumber' : 'name',
        null,
        !!accountNumber
      );
    // After the clash check: a code the chart has is the first problem.
    // Lead tools-task r6 (verifier-2, ui r22): a numbered chart stays
    // numbered. Under a parent with an account number, the new account
    // needs one of its own that extends the parent's (TT133: 6421 → 6421-05),
    // so the statutory forms and the code lookups find it.
    const parentNumber = parent.accountNumber;
    if (parentNumber && !accountNumber) {
      throw fieldError(
        'accountNumber',
        `required: "${parent.name}" is numbered ${parentNumber}, so an account under it needs a number starting with ${parentNumber} (e.g. "${parentNumber}-01")`
      );
    }
    if (
      parentNumber &&
      accountNumber &&
      (!accountNumber.startsWith(parentNumber) ||
        accountNumber.length <= parentNumber.length)
    ) {
      throw fieldError(
        'accountNumber',
        `${accountNumber} does not extend ${parentNumber}, the number of "${parent.name}": an account under it is numbered ${parentNumber} followed by more (e.g. "${parentNumber}-01")`
      );
    }
    const currency = input.currency?.trim() || parent.currency || null;
    if (currency && !(await fyo.db.exists(ModelNameEnum.Currency, currency))) {
      throw fieldError('currency', `currency ${currency} does not exist`);
    }
    const accountType =
      input.accountType === undefined ? parent.accountType : input.accountType;
    if (accountType === null && parent.accountType) {
      throw noTypeUnder(parent);
    }
    // #18: the type must fit the root it inherits (accountTypeRoots.ts).
    const rootProblem = typeRootProblem(name, accountType, parent.rootType);
    if (rootProblem) {
      throw fieldError(
        'accountType',
        input.accountType === undefined
          ? `${rootProblem} (its type is inherited from "${parent.name}"; give accountType)`
          : rootProblem
      );
    }

    if (input.contribution && parent.rootType !== 'Income') {
      throw fieldError(
        'contribution',
        `only an Income account can be a contribution account; "${parent.name}" is ${parent.rootType}`
      );
    }
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = fyo.doc.getNewDoc(ACCOUNT, {
        name,
        parentAccount: parent.name,
        rootType: parent.rootType,
        accountType: accountType ?? '',
        isGroup: input.isGroup,
        accountNumber,
        currency,
        disabled: false,
        ...(input.contribution ? { contribution: input.contribution } : {}),
      });
      await doc.sync();
      const after = await getAccount(fyo, name);
      const record = await recordConfigAudit(fyo, {
        tool: 'create_account',
        kind: 'AccountAdded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: name,
        before: null,
        after,
      });
      await call.attach(ACCOUNT, name);
      return record;
    });
    return {
      result: await accountResult(fyo, name, {
        changed: true,
        auditRecord,
        ...(await sameCodeInName(fyo, name)),
      }),
      reference: { schemaName: ACCOUNT, name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* rename_account                                                      */
/* ------------------------------------------------------------------ */

const renameInput = s.object({
  ...writeFields,
  account: accountRef('The account to rename, by name or code.'),
  newName: s.string({
    max: 200,
    description: 'The new name, unique in the chart.',
  }),
});

export const renameAccountTool: WriteTool = {
  name: 'rename_account',
  kind: 'write',
  description:
    "Rename an account that nothing uses yet (a recorded configuration change). The name is the account's key, and ledger entries, documents, items, parties, tax templates, settings, budgets and bank statements refer to it by name, so an account any of them names is refused (CONFLICT, accountCode ACCOUNT_IN_USE, with `usage`): renaming it would rewrite posted, approved content. Sub-accounts move to the new name. The same name again: changed false. Leaves an AuditRecord (AccountChanged, before and after).",
  input: renameInput,
  async run(ctx, input: InferShape<typeof renameInput.shape> & Who, call) {
    const { fyo } = ctx;
    const newName = input.newName.trim();
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      return {
        result: await resumed(fyo, call.key, call.reference.name),
        reference: call.reference,
      };
    }
    if (!newName) throw fieldError('newName', 'must not be empty');
    const account = await findChartAccount(fyo, input.account, 'account');
    if (account.name === newName) {
      return {
        result: await accountResult(fyo, newName, {
          changed: false,
          auditRecord: null,
        }),
        reference: { schemaName: ACCOUNT, name: newName },
      };
    }
    if (await fyo.db.exists(ACCOUNT, newName)) {
      throw refused(
        'ACCOUNT_EXISTS',
        'newName',
        `account "${newName}" already exists`,
        {
          existing: await getAccount(fyo, newName),
        }
      );
    }
    // #48 (lead r60): a new name that is another account's label, on the
    // field, in the core's words (its rename refuses it with no field).
    const labelled = await accountNameProblem(fyo, account.name, newName);
    if (labelled) {
      throw fieldError('newName', labelled, 'BUSINESS_RULE_VIOLATION');
    }
    const newCode = codeOfAccountName(newName);
    if (account.accountNumber) {
      if (newCode && newCode !== account.accountNumber) {
        throw fieldError(
          'newName',
          `"${newName}" carries the code ${newCode}, but the account's number is ${account.accountNumber}; keep its code in the name or leave the code out`
        );
      }
    } else if (newCode) {
      // Without a number, the account's code is read from its name.
      await assertCodeFree(fyo, newCode, 'newName', account.name);
    }
    const usage = await accountUsage(fyo, account.name);
    if (
      usage.ledgerEntries ||
      usage.drafts.length ||
      usage.postedDocuments.length ||
      usage.masters.length ||
      usage.budgets.length ||
      usage.bankStatements ||
      usage.unreconciledBankLines
    ) {
      throw refused(
        'ACCOUNT_IN_USE',
        'account',
        `"${account.name}" is in use (${describeUsage(
          usage
        )}); an account's name is its key, so it can be renamed only while nothing refers to it`,
        { usage: usageForAgent(usage) }
      );
    }
    // Issue 265: the owner's list of costs by side names accounts too.
    const listed = await costListYearsNaming(fyo, account.name);
    if (listed.length)
      throw refused(
        'ACCOUNT_IN_USE',
        'account',
        `"${
          account.name
        }" is on the owner's list of costs and entries by side for ${listed.join(
          ', '
        )}, which names it; renamed, the list would no longer cover it. The owner withdraws that list first and states it again with the new name`,
        { usage: usageForAgent(usage) }
      );

    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.rename(newName);
      // Nothing names the old account any more; no cached copy may serve it.
      fyo.doc.removeFromCache(ACCOUNT, account.name);
      for (const child of usage.children) {
        const c = await fyo.doc.getDoc(ACCOUNT, child.name, {
          skipDocumentCache: true,
        });
        await c.setAndSync('parentAccount', newName);
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'rename_account',
        kind: 'AccountChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: newName,
        before: { name: account.name },
        after: { name: newName, children: usage.children.map((c) => c.name) },
      });
      await call.attach(ACCOUNT, newName);
      return record;
    });
    return {
      result: await accountResult(fyo, newName, {
        changed: true,
        previousName: account.name,
        movedChildren: usage.children.map((c) => c.name),
        auditRecord,
      }),
      reference: { schemaName: ACCOUNT, name: newName },
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_account_disabled                                                */
/* ------------------------------------------------------------------ */

const disableInput = s.object({
  ...writeFields,
  account: accountRef('The account, by name or code.'),
  disabled: s.boolean('true to disable, false to enable again.'),
});

export const setAccountDisabledTool: WriteTool = {
  name: 'set_account_disabled',
  kind: 'write',
  description:
    'Disable an account so it takes no new drafts, or enable it again (a recorded configuration change). A disabled account keeps its ledger entries and stays in every report and in get_chart_of_accounts (`disabled: true`); the draft tools, imports and settings refuse it, and get_company_context leaves it out. Disabling is refused (CONFLICT, `accountCode`, `usage`) while it has a balance (ACCOUNT_HAS_BALANCE: move it first with a journal entry), open drafts name it, an item, party, tax template, payment method or setting defaults to it, or it has unreconciled bank lines (ACCOUNT_IN_USE), or a sub-account is still enabled (ACCOUNT_HAS_CHILDREN). Budget lines do not block it: a plan does not stop an account being closed, and the budget variance marks it disabled. Enabling an account under a disabled group is refused (ACCOUNT_PARENT_DISABLED). The same state again: changed false. Leaves an AuditRecord (AccountChanged).',
  input: disableInput,
  async run(ctx, input: InferShape<typeof disableInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      return {
        result: await resumed(fyo, call.key, call.reference.name),
        reference: call.reference,
      };
    }
    const account = await findChartAccount(fyo, input.account, 'account');
    const reference = { schemaName: ACCOUNT, name: account.name };
    if (account.disabled === input.disabled) {
      return {
        result: await accountResult(fyo, account.name, {
          changed: false,
          auditRecord: null,
        }),
        reference,
      };
    }
    if (input.disabled) {
      const usage = await accountUsage(fyo, account.name);
      if (!fyo.pesa(usage.balance).isZero()) {
        throw refused(
          'ACCOUNT_HAS_BALANCE',
          'account',
          `"${account.name}" has a balance of ${usage.balance} (debit − credit, live rows); move it to another account with a journal entry before disabling`,
          { usage: usageForAgent(usage) }
        );
      }
      const enabledChildren = usage.children.filter((c) => !c.disabled);
      if (enabledChildren.length) {
        throw refused(
          'ACCOUNT_HAS_CHILDREN',
          'account',
          `"${
            account.name
          }" has sub-accounts that are not disabled: ${enabledChildren
            .slice(0, 10)
            .map((c) => `"${c.name}"`)
            .join(', ')}; disable them first`,
          { usage: usageForAgent(usage) }
        );
      }
      if (
        usage.drafts.length ||
        usage.masters.length ||
        usage.unreconciledBankLines
      ) {
        throw refused(
          'ACCOUNT_IN_USE',
          'account',
          `"${account.name}" is still used for new work (${describeUsage({
            ...usage,
            ledgerEntries: 0,
            postedDocuments: [],
            budgets: [],
            bankStatements: 0,
          })}); post or discard the drafts, point the defaults elsewhere and reconcile the lines first`,
          { usage: usageForAgent(usage) }
        );
      }
    } else if (account.parentAccount) {
      const parent = await getAccount(fyo, account.parentAccount);
      if (parent.disabled) {
        throw refused(
          'ACCOUNT_PARENT_DISABLED',
          'account',
          `"${account.name}" is under "${parent.name}", which is disabled; enable the group first`
        );
      }
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.setAndSync('disabled', input.disabled);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_account_disabled',
        kind: 'AccountChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before: { disabled: account.disabled },
        after: { disabled: input.disabled },
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: await accountResult(fyo, account.name, {
        changed: true,
        auditRecord,
      }),
      reference,
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_account_contribution (#91)                                      */
/* ------------------------------------------------------------------ */

const contributionInput = s.object({
  ...writeFields,
  account: accountRef('The Income account or group, by name or code.'),
  contribution: s.nullable(
    s.enum(CONTRIBUTION_CHOICES),
    'Cash: credits to it (and to its sub-accounts that say nothing) are donor contributions. In-kind: non-cash contributions (listed, but described, not valued: in no letter or check yet). None: not contributions, whatever its group says. null: as its group.'
  ),
});

export const setAccountContributionTool: WriteTool = {
  name: 'set_account_contribution',
  kind: 'write',
  description:
    "#91 (US nonprofits, preview): mark an Income account or group as a contribution account, for donor acknowledgments (get_donor_contributions, get_donor_acknowledgment_check, print_donor_letter). A group's setting applies to every sub-account that has none of its own; a sub-account's own setting (None included) wins. Master data: a recorded configuration change, no approval, posts nothing. Refused on a non-Income account (VALIDATION_ERROR on account). The same setting again: changed false, no record. Leaves an AuditRecord (AccountContributionChanged). Returns the account, before, after (own setting and resolved kind) and the auditRecord.",
  input: contributionInput,
  async run(
    ctx,
    input: InferShape<typeof contributionInput.shape> & Who,
    call
  ) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      const done = await resumed(fyo, call.key, call.reference.name);
      return {
        result: {
          ...done,
          ...(await contributionOf(fyo, call.reference.name)),
        },
        reference: call.reference,
      };
    }
    const account = await findChartAccount(fyo, input.account, 'account');
    if (account.rootType !== 'Income') {
      throw fieldError(
        'account',
        `only an Income account can be a contribution account; "${account.name}" is ${account.rootType}`
      );
    }
    const reference = { schemaName: ACCOUNT, name: account.name };
    const before = await contributionOf(fyo, account.name);
    const next = input.contribution ?? '';
    if (before.contribution === next) {
      return {
        result: {
          account: account.name,
          before,
          after: before,
          changed: false,
          auditRecord: null,
        },
        reference,
      };
    }
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.setAndSync('contribution', next);
      const after = await contributionOf(fyo, account.name);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_account_contribution',
        kind: 'AccountContributionChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before,
        after,
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: {
        account: account.name,
        before,
        after: await contributionOf(fyo, account.name),
        changed: true,
        auditRecord,
      },
      reference,
    };
  },
};

async function contributionOf(fyo: Fyo, name: string) {
  const c = (await contributionAccounts(fyo)).get(name);
  return { contribution: c?.own ?? '', contributionKind: c?.kind ?? null };
}

/* ------------------------------------------------------------------ */
/* change_account_type                                                 */
/* ------------------------------------------------------------------ */

const typeInput = s.object({
  ...writeFields,
  account: accountRef('The account, by name or code.'),
  accountType: s.optional(
    s.nullable(
      s.enum(ACCOUNT_TYPES),
      "The new account type, or null for none (refused under a parent that has a type: the core would give it the parent's)."
    )
  ),
  isGroup: s.optional(
    s.boolean(
      'true: make it a group (refused while anything uses it); false: make a group a leaf (refused while it has sub-accounts).'
    )
  ),
});

export const changeAccountTypeTool: WriteTool = {
  name: 'change_account_type',
  kind: 'write',
  description:
    "Change an account's accountType and/or isGroup (a recorded configuration change). Refused for an account with ledger entries, posted or cancelled (CONFLICT, accountCode ACCOUNT_HAS_ENTRIES): its entries were posted as that type. Also refused while drafts or budgets name it (ACCOUNT_IN_USE; a budget's amounts are in the account's own direction); a group with sub-accounts cannot become a leaf (ACCOUNT_HAS_CHILDREN), and an account that items, parties, settings or bank statements name cannot become a group (ACCOUNT_IN_USE). The root type follows the parent and is not changed here. Give at least one of accountType, isGroup; the same values again: changed false. Leaves an AuditRecord (AccountChanged).",
  input: typeInput,
  async run(ctx, input: InferShape<typeof typeInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (input.accountType === undefined && input.isGroup === undefined) {
      throw fieldError('accountType', 'give accountType, isGroup or both');
    }
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      return {
        result: await resumed(fyo, call.key, call.reference.name),
        reference: call.reference,
      };
    }
    const account = await findChartAccount(fyo, input.account, 'account');
    const reference = { schemaName: ACCOUNT, name: account.name };
    const before = {
      accountType: account.accountType,
      isGroup: account.isGroup,
    };
    const after = {
      accountType:
        input.accountType === undefined
          ? account.accountType
          : input.accountType,
      isGroup: input.isGroup === undefined ? account.isGroup : input.isGroup,
    };
    if (after.accountType === null && account.parentAccount) {
      const parent = await getAccount(fyo, account.parentAccount);
      if (parent.accountType) throw noTypeUnder(parent);
    }
    // #18: a new type must fit the account's root (accountTypeRoots.ts).
    // Only a change is checked: an existing account is never refused for
    // the type it already has.
    if (
      input.accountType !== undefined &&
      input.accountType !== before.accountType
    ) {
      const rootProblem = typeRootProblem(
        account.name,
        input.accountType,
        account.rootType
      );
      if (rootProblem) throw fieldError('accountType', rootProblem);
    }
    if (
      before.accountType === after.accountType &&
      before.isGroup === after.isGroup
    ) {
      return {
        result: await accountResult(fyo, account.name, {
          changed: false,
          auditRecord: null,
        }),
        reference,
      };
    }
    const usage = await accountUsage(fyo, account.name);
    if (usage.ledgerEntries) {
      throw refused(
        'ACCOUNT_HAS_ENTRIES',
        'account',
        `"${account.name}" has ${usage.ledgerEntries} ledger entries; an account with posted entries cannot change type. Create a new account for the new type instead`,
        { usage: usageForAgent(usage) }
      );
    }
    if (usage.drafts.length) {
      throw refused(
        'ACCOUNT_IN_USE',
        'account',
        `"${account.name}" is named by drafts (${describeUsage({
          ...usage,
          masters: [],
          budgets: [],
          postedDocuments: [],
          bankStatements: 0,
          unreconciledBankLines: 0,
        })}); post or discard them first`,
        { usage: usageForAgent(usage) }
      );
    }
    if (usage.budgets.length) {
      // #43 (lead tools-task r17): a budget's amounts are in the account's
      // own direction, which a type change could turn under them.
      throw refused(
        'ACCOUNT_IN_USE',
        'account',
        `"${account.name}" is budgeted (${describeUsage({
          ...usage,
          ledgerEntries: 0,
          drafts: [],
          postedDocuments: [],
          masters: [],
          bankStatements: 0,
          unreconciledBankLines: 0,
        })}); a budget's amounts are in the account's own direction, so its type cannot change while a budget names it. Take its lines out of those budgets first (set_budget)`,
        { usage: usageForAgent(usage) }
      );
    }
    if (before.isGroup && !after.isGroup && usage.children.length) {
      throw refused(
        'ACCOUNT_HAS_CHILDREN',
        'isGroup',
        `"${account.name}" has ${usage.children.length} sub-accounts; a group with sub-accounts cannot become a leaf`,
        { usage: usageForAgent(usage) }
      );
    }
    if (
      !before.isGroup &&
      after.isGroup &&
      (usage.postedDocuments.length ||
        usage.masters.length ||
        usage.bankStatements)
    ) {
      throw refused(
        'ACCOUNT_IN_USE',
        'isGroup',
        `"${account.name}" is named by ${describeUsage({
          ...usage,
          drafts: [],
        })}; a group takes no postings, so it cannot become one`,
        { usage: usageForAgent(usage) }
      );
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.setAndSync({
        accountType: after.accountType ?? '',
        isGroup: after.isGroup,
      });
      const record = await recordConfigAudit(fyo, {
        tool: 'change_account_type',
        kind: 'AccountChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before,
        after,
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: await accountResult(fyo, account.name, {
        changed: true,
        auditRecord,
      }),
      reference,
    };
  },
};

/* ------------------------------------------------------------------ */
/* delete_account                                                      */
/* ------------------------------------------------------------------ */

/** Why an account can't be deleted; null: nothing ever used it. */
export function whyInUse(
  name: string,
  usage: AccountUsage
): { code: string; message: string } | null {
  if (usage.ledgerEntries)
    return {
      code: 'ACCOUNT_HAS_ENTRIES',
      message: `"${name}" has ${usage.ledgerEntries} ledger entries; an account with posted entries cannot be deleted. Disable it instead (set_account_disabled)`,
    };
  if (usage.children.length)
    return {
      code: 'ACCOUNT_HAS_CHILDREN',
      message: `"${name}" has ${usage.children.length} sub-accounts; delete or move them first`,
    };
  return usage.drafts.length ||
    usage.postedDocuments.length ||
    usage.masters.length ||
    usage.budgets.length ||
    usage.bankStatements ||
    usage.unreconciledBankLines
    ? {
        code: 'ACCOUNT_IN_USE',
        message: `"${name}" is in use (${describeUsage(usage)})`,
      }
    : null;
}

const deleteInput = s.object({
  ...writeFields,
  account: accountRef('The account to delete, by name or code.'),
});

export const deleteAccountTool: WriteTool = {
  name: 'delete_account',
  kind: 'write',
  description:
    'Delete an account that was never used (a recorded configuration change). Refused for an account with ledger entries, posted or cancelled (CONFLICT, accountCode ACCOUNT_HAS_ENTRIES: disable it instead with set_account_disabled), one that anything else names: drafts, documents, items, parties, tax templates, settings, budgets, bank statements (ACCOUNT_IN_USE), a group with sub-accounts (ACCOUNT_HAS_CHILDREN) and a root account (ACCOUNT_IS_ROOT). The AuditRecord (AccountDeleted) keeps the account as it was.',
  input: deleteInput,
  async run(ctx, input: InferShape<typeof deleteInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === ACCOUNT) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      if (await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord)) {
        return {
          result: {
            deleted: true,
            account:
              (await configAuditsFor(fyo, ACCOUNT, call.reference.name)).find(
                (a) => a.auditRecord === auditRecord
              )?.before ?? null,
            auditRecord,
          },
          reference: call.reference,
        };
      }
    }
    const account = await findChartAccount(fyo, input.account, 'account');
    if (!account.parentAccount) {
      throw refused(
        'ACCOUNT_IS_ROOT',
        'account',
        `"${account.name}" is a root account of the chart; it cannot be deleted`
      );
    }
    const usage = await accountUsage(fyo, account.name);
    const why = whyInUse(account.name, usage);
    if (why)
      throw refused(why.code, 'account', why.message, {
        usage: usageForAgent(usage),
      });

    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc: Doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.delete();
      if (await fyo.db.exists(ACCOUNT, account.name)) {
        throw new AgentToolError(
          'EXECUTION_ERROR',
          `account: "${account.name}" was not deleted`,
          { field: 'account' }
        );
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'delete_account',
        kind: 'AccountDeleted',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before: account,
        after: null,
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: { deleted: true, account, auditRecord },
      reference: { schemaName: ACCOUNT, name: account.name },
    };
  },
};

export const CHART_TOOLS = [
  getChartOfAccountsTool,
  createAccountTool,
  renameAccountTool,
  setAccountDisabledTool,
  changeAccountTypeTool,
  deleteAccountTool,
];

/**
 * #18: the typed accounts whose root does not fit their type
 * (accountTypeRoots.ts), read-only. Nothing is changed: retype an unused
 * one with change_account_type, or leave it and know it is there.
 */
export const listAccountTypeMismatchesTool: ReadTool = {
  name: 'list_account_type_mismatches',
  kind: 'read',
  description:
    'Typed accounts whose root type does not fit their account type (e.g. a Stock account under Income), with the roots the type belongs under, and the table used (`rules`). Read-only: nothing is changed. The charts Pacioli ships for Vietnam (TT133), the standard chart (US, Japan, …) and India list none. `equityOutsideEquity` (issue 243): accounts that are equity by name (share capital, shareholders funds, reserves and surplus, retained earnings, capital account, patrimonio, …, or under a group so named) but kept under another root, so their balance counts as debt or as an asset; a company set up before the Singapore, India and Guatemala charts were fixed keeps them so. Each has its `balance` (credit − debit, all dates) and a `sentence` with the way out: a journal entry, made by the accountant, from it to an equity account, then disabling it (`equityGroup` false: the chart has no Equity group to move it to yet). One at 0 that is disabled is left out. Also `costOfSalesType`: cost of sales in a verified chart left without the type Cost of Goods Sold (Cost of Sales in Singapore, and others; `kind` untyped), or a loss on selling fixed assets typed so (Nicaragua; `kind` notCostOfSales), as companies set up before issue 243 keep them, so stock days and gross margin leave out (or count) its amount; each with `hasEntries`, `amount` (debit − credit, all dates) and a `sentence` with the way out (change_account_type while it has no entries; otherwise a journal entry to a correctly typed account, then disabling it). Nothing is moved or changed by this tool.',
  input: s.object({}),
  async run(ctx) {
    const accounts = await accountTypeMismatches(ctx.fyo);
    const equity = await equityOutsideEquity(ctx.fyo);
    const cost = await costOfSalesTypes(ctx.fyo);
    return {
      count: accounts.length,
      accounts,
      rules: ACCOUNT_TYPE_ROOTS,
      equityOutsideEquity: {
        count: equity.accounts.length,
        equityGroup: equity.equityGroup,
        ...(equity.addEquityGroup
          ? { addEquityGroup: equity.addEquityGroup }
          : {}),
        accounts: equity.accounts,
      },
      costOfSalesType: { count: cost.length, accounts: cost },
    };
  },
};
