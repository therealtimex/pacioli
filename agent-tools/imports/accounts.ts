/**
 * Accounts by code (Vietnamese TT133 codes such as `1121`, `1121-01`,
 * `642280`).
 *
 * The Vietnam pack stores the code in `Account.accountNumber` (core's
 * getAccountByCode / createSubAccount, models/baseModels/Account/
 * accountCode.ts); that is the code when set. Accounts without a number
 * (other charts, accounts made by hand) fall back to a code read from the
 * name:
 * - the whole name is the code (`1121-01`);
 * - the name starts with the code, then a space or " - " (`1121-01 Tiền gửi
 *   VCB`, `1121 - Tiền gửi ngân hàng`);
 * - upstream's form, the name ends with " - <code>" (`Cash - 1111`).
 * Lookups go through this module only, so the rule changes in one place. An
 * index is loaded once per import, so thousands of rows cost one query.
 */
import { Fyo } from 'fyo';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';

/** A TT133-style code: 3+ digits, then letters/digits, then `-xx` parts. */
export const ACCOUNT_CODE = /^\d{3,}[0-9A-Za-z]*(?:-[0-9A-Za-z]+)*$/;

const DATE_LIKE = /^\d{4}-\d{1,2}-\d{1,2}$/;

export function isAccountCode(value: string): boolean {
  return ACCOUNT_CODE.test(value) && !DATE_LIKE.test(value);
}

/** The code in an account name, or null. */
export function codeOfAccountName(name: string): string | null {
  const trimmed = name.trim();
  if (isAccountCode(trimmed)) return trimmed;
  const lead = /^(\d{3,}[0-9A-Za-z]*(?:-[0-9A-Za-z]+)*)(?:\s+-\s+|\s+)\S/.exec(
    trimmed
  );
  if (lead) return lead[1];
  const tail = /\s-\s(\d{3,}[0-9A-Za-z]*(?:-[0-9A-Za-z]+)*)$/.exec(trimmed);
  if (tail) return tail[1];
  return null;
}

export interface AccountInfo {
  name: string;
  code: string;
  isGroup: boolean;
  rootType: string;
  parentAccount: string | null;
}

export interface AccountIndex {
  byCode: Map<string, AccountInfo[]>;
}

export async function loadAccountIndex(fyo: Fyo): Promise<AccountIndex> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup', 'rootType', 'parentAccount'],
  })) as {
    name: string;
    accountNumber: string | null;
    isGroup: unknown;
    rootType: string;
    parentAccount: string | null;
  }[];
  const byCode = new Map<string, AccountInfo[]>();
  for (const r of rows) {
    const code = r.accountNumber?.trim() || codeOfAccountName(r.name);
    if (!code) continue;
    const info = {
      name: r.name,
      code,
      isGroup: Boolean(r.isGroup),
      rootType: r.rootType,
      parentAccount: r.parentAccount || null,
    };
    byCode.set(code, [...(byCode.get(code) ?? []), info]);
  }
  return { byCode };
}

export type Resolved =
  | { ok: true; account: AccountInfo }
  | {
      ok: false;
      reason: 'invalid' | 'missing' | 'ambiguous' | 'group';
      message: string;
    };

/** The postable (leaf) account for `code`. */
export function resolveAccountCode(
  index: AccountIndex,
  code: string
): Resolved {
  if (!isAccountCode(code)) {
    return {
      ok: false,
      reason: 'invalid',
      message: `"${code}" is not an account code`,
    };
  }
  const found = index.byCode.get(code) ?? [];
  if (!found.length) {
    return {
      ok: false,
      reason: 'missing',
      message: `account ${code} does not exist (create it, e.g. with import_chart_from_trial_balance)`,
    };
  }
  if (found.length > 1) {
    return {
      ok: false,
      reason: 'ambiguous',
      message: `account code ${code} matches ${found
        .map((a) => `"${a.name}"`)
        .join(', ')}`,
    };
  }
  if (found[0].isGroup) {
    return {
      ok: false,
      reason: 'group',
      message: `account ${code} ("${found[0].name}") is a group; post to one of its sub-accounts`,
    };
  }
  return { ok: true, account: found[0] };
}

/**
 * The postable account an agent named, by account name or by code (`3341`,
 * `1121-01`, or a name such as `1121-01 Tiền gửi VCB`): the name is tried
 * first, then the code. A group account is refused either way.
 */
export async function resolveAccountRef(
  fyo: Fyo,
  value: string,
  index?: AccountIndex
): Promise<
  | { ok: true; name: string }
  | {
      ok: false;
      reason: 'invalid' | 'missing' | 'ambiguous' | 'group';
      message: string;
    }
> {
  const v = value.trim();
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'isGroup'],
    filters: { name: v },
  })) as { name: string; isGroup: unknown }[];
  if (row) {
    return row.isGroup
      ? {
          ok: false,
          reason: 'group',
          message: `account "${v}" is a group; post to one of its sub-accounts`,
        }
      : { ok: true, name: row.name };
  }
  const code = codeOfAccountName(v) ?? v;
  const res = resolveAccountCode(index ?? (await loadAccountIndex(fyo)), code);
  if (res.ok) return { ok: true, name: res.account.name };
  return {
    ok: false,
    reason: res.reason,
    message:
      res.reason === 'invalid'
        ? `account "${v}" does not exist (give its name or its code)`
        : res.message,
  };
}

/**
 * Accounts kept in a foreign currency (core's `Account.currency`, set and
 * not the company currency), by account name. Their journal lines need a
 * foreign amount, or `fxAdjustment` for a company-currency-only line.
 */
export async function loadForeignAccounts(
  fyo: Fyo
): Promise<Map<string, string>> {
  const base = companyCurrency(fyo);
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'currency'],
  })) as { name: string; currency: string | null }[];
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.currency && r.currency !== base) out.set(r.name, r.currency);
  }
  return out;
}

/** Receivable and payable leaf accounts by name: the ones a party may go on. */
export async function loadPartyAccounts(
  fyo: Fyo
): Promise<Map<string, 'Receivable' | 'Payable'>> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountType'],
  })) as { name: string; accountType: string | null }[];
  const out = new Map<string, 'Receivable' | 'Payable'>();
  for (const r of rows) {
    if (r.accountType === 'Receivable' || r.accountType === 'Payable')
      out.set(r.name, r.accountType);
  }
  return out;
}
