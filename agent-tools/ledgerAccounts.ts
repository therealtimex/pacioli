/**
 * Accounts and ledger lines as the read views show them (Spike 06 WP4,
 * shared with get_general_ledger in Spike 08): an account by name or code
 * (a group allowed), its tree, and each line's remark.
 */
import { Fyo } from 'fyo';
import { AgentToolError } from './errors';
import { JOURNAL_ENTRY, PAYMENT } from './helpers';
import { codeOfAccountName, loadAccountIndex } from './imports/accounts';

export interface AccountRow {
  name: string;
  isGroup: boolean;
  rootType: string;
  parentAccount: string | null;
  currency: string | null;
}

export async function accountRows(fyo: Fyo): Promise<Map<string, AccountRow>> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'isGroup', 'rootType', 'parentAccount', 'currency'],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      r.name as string,
      {
        name: r.name as string,
        isGroup: Boolean(r.isGroup),
        rootType: r.rootType as string,
        parentAccount: (r.parentAccount as string) || null,
        currency: (r.currency as string) || null,
      },
    ])
  );
}

/** The account a name or code names; a group is allowed here (read-only). */
export async function resolveAccount(
  fyo: Fyo,
  value: string,
  accounts: Map<string, AccountRow>
) {
  const v = value.trim();
  const byName = accounts.get(v);
  if (byName) return byName;
  const code = codeOfAccountName(v) ?? v;
  const found = (await loadAccountIndex(fyo)).byCode.get(code) ?? [];
  if (found.length > 1) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `account: code ${code} matches ${found
        .map((a) => `"${a.name}"`)
        .join(', ')}; give the account name`,
      { field: 'account', matches: found.map((a) => a.name) }
    );
  }
  if (!found.length) {
    throw new AgentToolError(
      'NOT_FOUND',
      `account: "${v}" does not exist (give its name or its code)`,
      {
        field: 'account',
      }
    );
  }
  return accounts.get(found[0].name)!;
}

/**
 * An account's tree: its leaf accounts, and every account whose rows its
 * ledger sums (the leaves, plus the group itself and its subgroups, since
 * the trial balance counts rows posted on a group too).
 */
export function treeOf(
  root: AccountRow,
  accounts: Map<string, AccountRow>
): { leaves: string[]; posting: string[] } {
  if (!root.isGroup) return { leaves: [root.name], posting: [root.name] };
  const children = new Map<string, string[]>();
  for (const a of accounts.values()) {
    if (a.parentAccount)
      children.set(a.parentAccount, [
        ...(children.get(a.parentAccount) ?? []),
        a.name,
      ]);
  }
  const leaves: string[] = [];
  const posting: string[] = [];
  const stack = [root.name];
  while (stack.length) {
    const name = stack.pop()!;
    posting.push(name);
    const kids = children.get(name);
    if (kids) stack.push(...kids);
    else if (!accounts.get(name)?.isGroup) leaves.push(name);
  }
  return { leaves: leaves.sort((a, b) => a.localeCompare(b)), posting };
}

/** A line's remark: a journal entry's user remark, a payment's reference. */
/**
 * core2 r131b (Product/UX S3): a till session's closing entry carries
 * Pacioli's English remark ("Till session TILL-0001 closing; cash out
 * ₫ 100.000.000,00 to 1121 - Tiền Việt Nam", the till's own money format).
 * A Vietnamese statutory book says it in its own words, the amounts left
 * to its columns. A remark the company wrote instead is kept.
 */
function tillCloseWords(r: Record<string, unknown>): string | null {
  const session = String(r.tillSession ?? '');
  if (!session) return null;
  const remark = String(r.userRemark ?? '');
  if (remark && !remark.startsWith(`Till session ${session} closing`))
    return null;
  return `Kết thúc phiên bán hàng tại quầy ${session}`;
}

export async function remarksOf(
  fyo: Fyo,
  rows: Record<string, unknown>[],
  opts: { bookWords?: boolean } = {}
) {
  const out = new Map<string, string>();
  const names = (type: string) => [
    ...new Set(
      rows
        .filter((r) => r.referenceType === type)
        .map((r) => r.referenceName as string)
    ),
  ];
  const je = names(JOURNAL_ENTRY);
  if (je.length) {
    for (const r of (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
      fields: ['name', 'userRemark', 'tillSession'],
      filters: { name: ['in', je] } as never,
    })) as Record<string, unknown>[]) {
      const words = opts.bookWords ? tillCloseWords(r) : null;
      if (words) out.set(`${JOURNAL_ENTRY}:${String(r.name)}`, words);
      else if (r.userRemark)
        out.set(`${JOURNAL_ENTRY}:${String(r.name)}`, String(r.userRemark));
    }
  }
  const pay = names(PAYMENT);
  if (pay.length) {
    for (const r of (await fyo.db.getAllRaw(PAYMENT, {
      fields: ['name', 'referenceId'],
      filters: { name: ['in', pay] } as never,
    })) as Record<string, unknown>[]) {
      if (r.referenceId)
        out.set(`${PAYMENT}:${String(r.name)}`, String(r.referenceId));
    }
  }
  return out;
}
