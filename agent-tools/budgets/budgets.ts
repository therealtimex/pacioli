/**
 * #43: budgets against actuals (plan: team/tools-dev/plan-43-budgets.md,
 * lead tools-task r14/r15).
 *
 * A budget (`Budget`, `BudgetLine`) covers one fiscal year in months: per
 * leaf account and month (`YYYY-MM`), an amount in the company currency in
 * the account's own direction. Several budgets per year are allowed, by
 * name. A group account carries no line: the report sums its children.
 *
 * Actuals are the live ledger (`reverted = false`), per account and month,
 * in the same direction: expense and asset debit − credit; income,
 * liability and equity credit − debit. For a balance sheet account that is
 * the net movement in the month, not the balance. Year-end closing entries
 * are left out for income and expense accounts, by the P&L's own
 * recognition (closingEntryNamesForStatements), so the actuals match the
 * monthly P&L. Variance = actual − budget.
 */
import { Fyo } from 'fyo';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { formatUnits, parseUnits, SCALE, Units, ZERO } from '../decimal';
import { ledgerDateToISO } from '../money';

export const BUDGET = 'Budget';
export const BUDGET_LINE = 'BudgetLine';
export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Issue 234 round 3: where a draft budget promoted from a what-if copy came
 * from (promote_whatif). Stored on the Budget as canonical JSON in this key
 * order; set only by promote_whatif, never by an agent's input.
 */
export interface FromWhatIf {
  copyId: string;
  sourceSha256: string;
  copySha256: string;
  runAt: string;
}

const FROM_WHATIF_KEYS = [
  'copyId',
  'sourceSha256',
  'copySha256',
  'runAt',
] as const;

/** The stored form: JSON with exactly the four keys, in their fixed order. */
export function fromWhatIfJson(v: FromWhatIf): string {
  return JSON.stringify({
    copyId: v.copyId,
    sourceSha256: v.sourceSha256,
    copySha256: v.copySha256,
    runAt: v.runAt,
  });
}

/**
 * The stored value read back: null when unset (every budget before round 3,
 * and any other); the four keys when it is exactly that shape; otherwise the
 * text as stored (a row changed outside Pacioli), so it is shown and signed
 * as it is, never dropped.
 */
export function readFromWhatIf(raw: unknown): FromWhatIf | string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const text = String(raw);
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    if (
      o &&
      typeof o === 'object' &&
      !Array.isArray(o) &&
      Object.keys(o).length === FROM_WHATIF_KEYS.length &&
      FROM_WHATIF_KEYS.every((k) => typeof o[k] === 'string')
    )
      return {
        copyId: o.copyId as string,
        sourceSha256: o.sourceSha256 as string,
        copySha256: o.copySha256 as string,
        runAt: o.runAt as string,
      };
  } catch {
    // not JSON: kept as text
  }
  return text;
}

/** A budget's name as stored: trimmed and composed (NFC), lead r17. */
export const budgetName = (name: string) => name.normalize('NFC').trim();

/**
 * The months from `from` to `to` (dates YYYY-MM-DD), as YYYY-MM: from the
 * calendar fields of the strings, never a JS Date (core-dev-2's review).
 */
export function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (;;) {
    const p = `${y}-${String(m).padStart(2, '0')}`;
    out.push(p);
    if (p >= end || out.length > 24) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** The last day of a YYYY-MM month. */
export function monthEnd(period: string): string {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(d).padStart(2, '0')}`;
}

/**
 * An annual amount spread evenly over the months at the minor unit, the
 * remainder on the last month: the parts add up to it exactly.
 */
export function spread(
  total: Units,
  months: number,
  decimals: number
): Units[] {
  const unit = 10n ** BigInt(SCALE - decimals);
  const negative = total < ZERO;
  const t = negative ? -total : total;
  const each = (t / BigInt(months) / unit) * unit;
  const parts = Array.from({ length: months }, () => each);
  parts[months - 1] = t - each * BigInt(months - 1);
  return negative ? parts.map((p) => -p) : parts;
}

export interface AccountInfo {
  name: string;
  accountNumber: string | null;
  rootType: string;
  isGroup: boolean;
  parentAccount: string | null;
  disabled: boolean;
  currency: string | null;
}

export async function loadAccounts(
  fyo: Fyo
): Promise<Map<string, AccountInfo>> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: [
      'name',
      'accountNumber',
      'rootType',
      'isGroup',
      'parentAccount',
      'disabled',
      'currency',
    ],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      r.name as string,
      {
        name: r.name as string,
        accountNumber: ((r.accountNumber as string) ?? '').trim() || null,
        rootType: r.rootType as string,
        isGroup: Boolean(r.isGroup),
        parentAccount: (r.parentAccount as string) || null,
        disabled: Boolean(r.disabled),
        currency: (r.currency as string) || null,
      },
    ])
  );
}

/** The account's own direction: +1 debit − credit, −1 credit − debit. */
export function direction(rootType: string): 1n | -1n {
  return rootType === 'Asset' || rootType === 'Expense' ? 1n : -1n;
}

/** #93: which rows (and budget lines) count, by cost centre and project. */
export type RowTest = (row: {
  costCenter?: unknown;
  project?: unknown;
}) => boolean;

/** A ledger row as the movement rule reads it (#234 R3: the key's input). */
export interface MovementRow {
  account: string;
  costCenter: string | null;
  project: string | null;
}

/**
 * Issue 234 round 3: the one movement rule. Net movement per key and month
 * for the months given, from live ledger rows (`reverted = false`), in each
 * account's direction; closing entries left out for income and expense
 * (closingEntryNamesForStatements). `keep` (#93) narrows the rows by cost
 * centre and project; `keyOf` groups them (default: the account, which is
 * actualsOf). Rows on an account the map lacks are skipped.
 */
export async function movementsOf(
  fyo: Fyo,
  accounts: Map<string, AccountInfo>,
  months: string[],
  keep?: RowTest,
  keyOf: (row: MovementRow) => string = (row) => row.account
): Promise<Map<string, Map<string, Units>>> {
  const from = `${months[0]}-01`;
  const to = monthEnd(months[months.length - 1]);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceName',
      'costCenter',
      'project',
    ],
    filters: { reverted: false },
  })) as Record<string, unknown>[];
  const closing = await closingEntryNamesForStatements(fyo);
  const out = new Map<string, Map<string, Units>>();
  for (const r of rows) {
    const day = ledgerDateToISO(r.date);
    if (!day || day < from || day > to) continue;
    if (keep && !keep(r)) continue;
    const acc = accounts.get(r.account as string);
    if (!acc) continue;
    if (
      (acc.rootType === 'Income' || acc.rootType === 'Expense') &&
      closing.has(r.referenceName as string)
    )
      continue;
    const net =
      (parseUnits(String(r.debit ?? '0')) ?? ZERO) -
      (parseUnits(String(r.credit ?? '0')) ?? ZERO);
    const period = day.slice(0, 7);
    const key = keyOf({
      account: acc.name,
      costCenter: (r.costCenter as string) || null,
      project: (r.project as string) || null,
    });
    const byMonth = out.get(key) ?? new Map<string, Units>();
    byMonth.set(
      period,
      (byMonth.get(period) ?? ZERO) + net * direction(acc.rootType)
    );
    out.set(key, byMonth);
  }
  return out;
}

/**
 * Actuals per account and month for the months given, from live ledger
 * rows, in each account's direction; closing entries left out for income
 * and expense. `keep` (#93) narrows the rows by cost centre and project.
 */
export function actualsOf(
  fyo: Fyo,
  accounts: Map<string, AccountInfo>,
  months: string[],
  keep?: RowTest
): Promise<Map<string, Map<string, Units>>> {
  return movementsOf(fyo, accounts, months, keep);
}

export interface VarianceCell {
  period: string;
  budget: Units;
  actual: Units;
}

export interface VarianceRow {
  account: string;
  accountNumber: string | null;
  rootType: string;
  isGroup: boolean;
  /** Disabled now: its lines and actuals still show (lead r17). */
  disabled: boolean;
  parentAccount: string | null;
  level: number;
  /**
   * The rows posted on a group account itself (an account that became a
   * group after it was posted to; older books): their own row under the
   * group, `account` the group, `isGroup` false (tools-task r33).
   */
  postedOnGroup: boolean;
  cells: VarianceCell[];
}

/**
 * The rows: each leaf with a budget or an actual, and its groups up the
 * tree (sums of their children), in tree order (root type, then the
 * path). Rows posted on a group itself are a row of their own, first under
 * the group (`postedOnGroup`), and count in the group and up the tree, as
 * the P&L and the trial balance count them (tools-task r33). `within`
 * limits them to an account's subtree.
 */
export function varianceRows(
  accounts: Map<string, AccountInfo>,
  months: string[],
  budget: Map<string, Map<string, Units>>,
  actual: Map<string, Map<string, Units>>,
  within: string | null
): VarianceRow[] {
  const pathOf = (name: string): string[] => {
    const out: string[] = [];
    let cur: string | null = name;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      out.unshift(cur);
      cur = accounts.get(cur)?.parentAccount ?? null;
    }
    return out;
  };
  // Accounts with a budget or an actual in the months: leaves, and groups
  // with rows (or a line) on the group itself.
  const posted = new Set<string>();
  for (const name of [...budget.keys(), ...actual.keys()]) {
    if (!accounts.has(name)) continue;
    if (within && !pathOf(name).includes(within)) continue;
    const any = months.some(
      (m) =>
        (budget.get(name)?.get(m) ?? ZERO) !== ZERO ||
        (actual.get(name)?.get(m) ?? ZERO) !== ZERO
    );
    if (any) posted.add(name);
  }
  type Cell = { budget: Units; actual: Units };
  // Keyed by node: an account's name, or OWN + a group's name for the rows
  // posted on the group itself.
  const OWN = '\u0001';
  const sums = new Map<string, Map<string, Cell>>();
  const add = (node: string, m: string, b: Units, a: Units) => {
    const byMonth = sums.get(node) ?? new Map<string, Cell>();
    const cur = byMonth.get(m) ?? { budget: ZERO, actual: ZERO };
    byMonth.set(m, { budget: cur.budget + b, actual: cur.actual + a });
    sums.set(node, byMonth);
  };
  for (const name of posted) {
    const path = pathOf(name);
    const start = within ? path.indexOf(within) : 0;
    const own = accounts.get(name)!.isGroup ? [OWN + name] : [];
    for (const m of months) {
      const b = budget.get(name)?.get(m) ?? ZERO;
      const a = actual.get(name)?.get(m) ?? ZERO;
      for (const node of [...path.slice(Math.max(start, 0)), ...own])
        add(node, m, b, a);
    }
  }
  const ROOTS = ['Income', 'Expense', 'Asset', 'Liability', 'Equity'];
  const accountOf = (node: string) =>
    node.startsWith(OWN) ? node.slice(OWN.length) : node;
  // The group's own row sorts first under the group: its path is the
  // group's plus an empty step.
  const pathOfNode = (node: string) =>
    node.startsWith(OWN) ? [...pathOf(accountOf(node)), ''] : pathOf(node);
  const key = (node: string) => {
    const acc = accounts.get(accountOf(node))!;
    return `${String(ROOTS.indexOf(acc.rootType)).padStart(
      2,
      '0'
    )}|${pathOfNode(node).join('\u0000')}`;
  };
  return [...sums.keys()]
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
    .map((node) => {
      const name = accountOf(node);
      const own = node !== name;
      const acc = accounts.get(name)!;
      const path = pathOfNode(node);
      return {
        account: name,
        accountNumber: acc.accountNumber,
        rootType: acc.rootType,
        isGroup: own ? false : acc.isGroup,
        disabled: acc.disabled,
        parentAccount: own ? name : acc.parentAccount,
        level: within
          ? path.length - 1 - Math.max(path.indexOf(within), 0)
          : path.length - 1,
        postedOnGroup: own,
        cells: months.map((m) => {
          const v = sums.get(node)?.get(m) ?? { budget: ZERO, actual: ZERO };
          return { period: m, budget: v.budget, actual: v.actual };
        }),
      };
    });
}

export const show = (u: Units, decimals: number) => formatUnits(u, decimals);
