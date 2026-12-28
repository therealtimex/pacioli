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
 * A number comes first: where one account has the code as its number, others
 * that have it only in their names are found by name (issue 419).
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
  /** The code is its number, not only a part of its name. */
  hasNumber: boolean;
  isGroup: boolean;
  rootType: string;
  parentAccount: string | null;
  /** Disabled with set_account_disabled: kept for history, no new drafts. */
  disabled: boolean;
}

export interface AccountIndex {
  byCode: Map<string, AccountInfo[]>;
  /** Every account with a code, by name: also one that byCode leaves out. */
  all: Map<string, AccountInfo>;
}

export async function loadAccountIndex(fyo: Fyo): Promise<AccountIndex> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: [
      'name',
      'accountNumber',
      'isGroup',
      'rootType',
      'parentAccount',
      'disabled',
    ],
  })) as {
    name: string;
    accountNumber: string | null;
    isGroup: unknown;
    rootType: string;
    parentAccount: string | null;
    disabled: unknown;
  }[];
  const byCode = new Map<string, AccountInfo[]>();
  const all = new Map<string, AccountInfo>();
  for (const r of rows) {
    const number = r.accountNumber?.trim();
    const code = number || codeOfAccountName(r.name);
    if (!code) continue;
    const info = {
      name: r.name,
      code,
      hasNumber: !!number,
      isGroup: Boolean(r.isGroup),
      rootType: r.rootType,
      parentAccount: r.parentAccount || null,
      disabled: Boolean(r.disabled),
    };
    all.set(r.name, info);
    byCode.set(code, [...(byCode.get(code) ?? []), info]);
  }
  for (const [code, found] of byCode)
    if (found.some((a) => a.hasNumber))
      byCode.set(
        code,
        found.filter((a) => a.hasNumber)
      );
  return { byCode, all };
}

export type Resolved =
  | { ok: true; account: AccountInfo }
  | {
      ok: false;
      reason: AccountRefReason;
      message: string;
    };

export type AccountRefReason =
  | 'invalid'
  | 'missing'
  | 'ambiguous'
  | 'group'
  | 'disabled';

/** The message for a disabled account an agent named for a new draft. */
export function disabledAccountMessage(name: string): string {
  return `account "${name}" is disabled (set_account_disabled); it keeps its history but takes no new drafts. Use another account, or enable it again`;
}

/** The postable (leaf, enabled) account for `code`. */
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
  if (found[0].disabled) {
    return {
      ok: false,
      reason: 'disabled',
      message: disabledAccountMessage(found[0].name),
    };
  }
  return { ok: true, account: found[0] };
}

/**
 * The postable account an agent named, by account name or by code (`3341`,
 * `1121-01`, or a name such as `1121-01 Tiền gửi VCB`): the name is tried
 * first, then the code. A group account is refused either way, and a
 * disabled one (set_account_disabled) unless `allowDisabled` (reads only).
 */
export async function resolveAccountRef(
  fyo: Fyo,
  value: string,
  index?: AccountIndex,
  options: { allowDisabled?: boolean } = {}
): Promise<
  | { ok: true; name: string }
  | {
      ok: false;
      reason: AccountRefReason;
      message: string;
    }
> {
  const v = value.trim();
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'isGroup', 'disabled'],
    filters: { name: v },
  })) as { name: string; isGroup: unknown; disabled: unknown }[];
  if (row) {
    if (row.isGroup) {
      return {
        ok: false,
        reason: 'group',
        message: `account "${v}" is a group; post to one of its sub-accounts`,
      };
    }
    if (row.disabled && !options.allowDisabled) {
      return {
        ok: false,
        reason: 'disabled',
        message: disabledAccountMessage(row.name),
      };
    }
    return { ok: true, name: row.name };
  }
  const code = codeOfAccountName(v) ?? v;
  const res = resolveAccountCode(index ?? (await loadAccountIndex(fyo)), code);
  if (res.ok) return { ok: true, name: res.account.name };
  if (res.reason === 'disabled' && options.allowDisabled) {
    const [found] = (index ?? (await loadAccountIndex(fyo))).byCode.get(code)!;
    return { ok: true, name: found.name };
  }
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
