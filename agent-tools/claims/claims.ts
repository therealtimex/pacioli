/**
 * Employee expense claims (#44): what the claim tools share.
 *
 * No schema of its own. An employee is a Party (Supplier role, made with
 * create_party); their open items are the ledger's rows on two untyped
 * accounts with the employee as `party` (core-dev-2, master 1fd0a3ec):
 * the advance account (VN 141 Tạm ứng) and the reimbursement payable (VN
 * 3388). Balances are read from the ledger by (account, party); drafts not
 * yet posted are read from the journal entries' lines.
 */
import { Fyo } from 'fyo';
import { codeOfAccountName, loadAccountIndex } from '../imports/accounts';
import { formatUnits, parseUnits, SCALE, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency, JOURNAL_ENTRY } from '../helpers';
import { ledgerDateToISO } from '../money';
import { companyDecimals } from '../tools/imports';
import { ChartAccount, findChartAccount } from '../tools/chart';

/** Import-record sources (AgentImportRecord): which document a claim became. */
export const CLAIM_SOURCE = {
  /**
   * The claim itself (key: employee + reference), written by every filing;
   * its import key marks the current filing, so the records of an earlier
   * one (cancelled, then filed again) are not read as this one's.
   */
  claim: 'expense-claim-filing',
  /** The claim's journal entry for its receipts that aren't VAT invoices. */
  entry: 'expense-claim',
  /** A receipt that is a VAT invoice: its purchase invoice (key + index). */
  invoice: 'expense-claim-vat-invoice',
  /** The entry settling the claim's VAT invoices (key + filing). */
  settlement: 'expense-claim-settlement',
  /** The claim's content hash, to tell the same claim from another. */
  content: 'expense-claim-content',
  /** An advance returned through salary (REDUCE_NEXT_SALARY_PAYMENT). */
  salaryReturn: 'expense-advance-salary-return',
  /**
   * #96: each receipt line of a filing (key + index), on the document it is
   * on (the entry, or its VAT invoice). With `noReceipt`, the lines marked
   * as having no receipt. Both are read for the current filing only (their
   * import key), so a discarded and refiled claim counts its new lines.
   */
  receipt: 'expense-claim-receipt',
  noReceipt: 'expense-claim-no-receipt',
  /** #96: the filing is a volunteer's (key), not an employee's. */
  volunteer: 'expense-claim-volunteer',
} as const;

/** The key of one claim: the employee's stored name and the reference. */
export const claimKey = (employee: string, reference: string) =>
  `${employee}\u0000${reference}`;

/**
 * A claim's reference and a receipt's description go into the documents
 * and the tool-call log, so they are checked as payroll labels are (#39,
 * verifier-2 r13): no run of 9 or more digits (never an ID, card or bank
 * account number).
 */
export const REFERENCE = /^(?!.*\d{9})[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/;
export const REFERENCE_HINT =
  'must be a voucher number such as "CP-2026-07": letters, digits, "-", "_", "/" and ".", no spaces and no run of 9 or more digits';
export const LONG_DIGITS = /\d{9}/;
export const LONG_DIGITS_HINT =
  'has a run of 9 or more digits; descriptions are short words (never an ID, card or bank account number)';

/** VN defaults, by account code (TT133 chart; the RTA chart has the same). */
export const VN_ACCOUNTS = {
  advance: '141',
  payable: '3388',
  /** The salary payable a return through salary debits: 3341, else 334. */
  salary: ['3341', '334'],
} as const;

export async function isVietnam(fyo: Fyo): Promise<boolean> {
  return (
    ((await fyo.getValue('AccountingSettings', 'country')) as string) ===
    'Vietnam'
  );
}

export type ClaimAccountRole =
  | 'advance'
  | 'payable'
  | 'salary'
  | 'expense'
  | 'bank'
  | 'collected';

const ROLE_RULE: Record<
  ClaimAccountRole,
  { rootType: string | null; what: string }
> = {
  advance: { rootType: 'Asset', what: 'an advance is an asset (VN 141)' },
  payable: {
    rootType: 'Liability',
    what: 'what is owed to an employee is a liability (VN 3388)',
  },
  salary: {
    rootType: 'Liability',
    what: 'the salary payable is a liability (VN 3341 or 334)',
  },
  expense: { rootType: 'Expense', what: 'a receipt is an expense' },
  bank: { rootType: null, what: 'money is paid from a bank or cash account' },
  collected: {
    rootType: null,
    what: 'cash collected is income (e.g. raffle sales) or an asset handed back (e.g. a change float)',
  },
};

/**
 * The account an agent named, checked for its role: an enabled leaf in the
 * company currency, of the right root type. The advance and the payable
 * must be untyped (the core lets a party onto an untyped asset or
 * liability line; a typed Receivable or Payable line would put the
 * employee in the customers' or suppliers' ageing).
 */
export async function claimAccount(
  fyo: Fyo,
  value: string,
  field: string,
  role: ClaimAccountRole
): Promise<ChartAccount> {
  const a = await findChartAccount(fyo, value, field);
  const currency = companyCurrency(fyo);
  const rule = ROLE_RULE[role];
  const problem = a.isGroup
    ? 'is a group; post to one of its sub-accounts'
    : a.disabled
    ? 'is disabled (set_account_disabled)'
    : a.currency && a.currency !== currency
    ? `is in ${a.currency}; claims are in the company currency (${currency})`
    : role === 'bank'
    ? ['Bank', 'Cash'].includes(a.accountType ?? '')
      ? null
      : `is not a bank or cash account; ${rule.what}`
    : role === 'collected'
    ? !['Income', 'Asset'].includes(a.rootType)
      ? `is ${
          a.rootType === 'Expense' ? 'an' : 'a'
        } ${a.rootType.toLowerCase()} account; ${rule.what}`
      : ['Receivable', 'Payable'].includes(a.accountType ?? '')
      ? `is a ${a.accountType ?? ''} account, which takes a party; ${rule.what}`
      : null
    : a.rootType !== rule.rootType
    ? `is ${
        a.rootType === 'Asset' ? 'an' : 'a'
      } ${a.rootType.toLowerCase()} account; ${rule.what}`
    : (role === 'advance' || role === 'payable') && a.accountType
    ? `is a ${a.accountType} account; the employee's ${
        role === 'advance' ? 'advance' : 'amount owed'
      } goes on an untyped account (e.g. ${
        role === 'advance' ? '141' : '3388'
      }), so it stays out of the customers' and suppliers' ageing`
    : null;
  if (problem) throw fieldError(field, `"${a.name}" ${problem}`);
  return a;
}

/** The default account for a code, or null if the chart has none. */
async function byCode(fyo: Fyo, code: string): Promise<string | null> {
  const found = (await loadAccountIndex(fyo)).byCode.get(code) ?? [];
  return found.length === 1 ? found[0].name : null;
}

/**
 * The advance account: the one given, else VN 141. Null when neither (a
 * US company with no advance account: a claim then credits only the
 * payable).
 */
export async function advanceAccount(
  fyo: Fyo,
  given: string | undefined,
  field = 'advanceAccount',
  required = false
): Promise<string | null> {
  if (given?.trim())
    return (await claimAccount(fyo, given, field, 'advance')).name;
  const name = (await isVietnam(fyo))
    ? await byCode(fyo, VN_ACCOUNTS.advance)
    : null;
  if (name) return (await claimAccount(fyo, name, field, 'advance')).name;
  if (required)
    throw fieldError(
      field,
      'is required: name the asset account employee advances are kept on (an untyped leaf, e.g. "Employee Advances" made with create_account); only Vietnamese books have a default (141)'
    );
  return null;
}

/** The reimbursement payable: the one given, else VN 3388; else refused. */
export async function payableAccount(
  fyo: Fyo,
  given: string | undefined,
  field = 'payableAccount'
): Promise<string> {
  if (given?.trim())
    return (await claimAccount(fyo, given, field, 'payable')).name;
  const name = (await isVietnam(fyo))
    ? await byCode(fyo, VN_ACCOUNTS.payable)
    : null;
  if (name) return (await claimAccount(fyo, name, field, 'payable')).name;
  throw fieldError(
    field,
    'is required: name the liability account what the company owes employees is kept on (an untyped leaf, e.g. "Employee Reimbursements" made with create_account); only Vietnamese books have a default (3388)'
  );
}

/**
 * The salary payable a return through salary debits: the one given, else
 * the chart's 334 leaf (3341 where 334 is split, as in the TT133 pack and
 * #40's payroll; 334 itself where it is a leaf). Never assumed.
 */
export async function salaryAccount(
  fyo: Fyo,
  given: string | undefined,
  field = 'salaryAccount'
): Promise<string> {
  if (given?.trim())
    return (await claimAccount(fyo, given, field, 'salary')).name;
  const index = await loadAccountIndex(fyo);
  for (const code of VN_ACCOUNTS.salary) {
    const found = index.byCode.get(code) ?? [];
    if (found.length === 1 && !found[0].isGroup)
      return (await claimAccount(fyo, found[0].name, field, 'salary')).name;
  }
  throw fieldError(
    field,
    'is required: the chart has no 334 leaf (3341, or 334 itself); name the salary payable the deduction is taken from'
  );
}

/** The employee: an existing party, by its exact name. */
export async function employeeParty(
  fyo: Fyo,
  value: string,
  field = 'employee'
): Promise<string> {
  const name = value.normalize('NFC').trim();
  if (!name || !(await fyo.db.exists('Party', name)))
    throw fieldError(
      field,
      field === 'volunteer'
        ? `no party "${value}"; create the volunteer first with create_party (any role), by name`
        : `no party "${value}"; create the employee first with create_party (role Supplier), by name or a staff code`,
      'NOT_FOUND'
    );
  return name;
}

/** An amount given by the caller, in Units, refused below the minor unit. */
export function claimAmount(
  fyo: Fyo,
  value: string,
  field: string,
  allowZero = false
): Units {
  const decimals = companyDecimals(fyo);
  const u = parseUnits(value) as Units;
  const step = 10n ** BigInt(SCALE - decimals);
  if (u % step !== ZERO)
    throw fieldError(
      field,
      `has more decimals than ${companyCurrency(fyo)} has (${decimals})`
    );
  if (allowZero ? u < ZERO : u <= ZERO)
    throw fieldError(
      field,
      allowZero ? 'must not be negative' : 'must be greater than zero'
    );
  return u;
}

export const show = (fyo: Fyo, u: Units) =>
  formatUnits(u, companyDecimals(fyo));

/* ------------------------------------------------------------------ */
/* Balances by (account, party)                                        */
/* ------------------------------------------------------------------ */

/** Debit − credit of the live ledger on `account` for `party`, to `asOf`. */
export async function postedBalance(
  fyo: Fyo,
  account: string,
  party: string,
  asOf?: string
): Promise<Units> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'debit', 'credit'],
    filters: { account, party, reverted: false },
  })) as { date: unknown; debit: unknown; credit: unknown }[];
  let sum = ZERO;
  for (const r of rows) {
    if (asOf && (ledgerDateToISO(r.date) ?? '') > asOf) continue;
    sum +=
      (parseUnits(String(r.debit ?? 0)) ?? ZERO) -
      (parseUnits(String(r.credit ?? 0)) ?? ZERO);
  }
  return sum;
}

export interface DraftLineRow {
  entry: string;
  account: string;
  party: string | null;
  debit: Units;
  credit: Units;
}

/** The lines of draft (not posted, not cancelled) journal entries. */
export async function draftJournalLines(
  fyo: Fyo,
  accounts: string[]
): Promise<DraftLineRow[]> {
  if (!accounts.length) return [];
  const drafts = (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
    fields: ['name'],
    filters: { submitted: false, cancelled: false },
  })) as { name: string }[];
  if (!drafts.length) return [];
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'party', 'debit', 'credit'],
    filters: {
      parent: ['in', drafts.map((d) => d.name)],
      account: ['in', accounts],
    } as never,
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    entry: r.parent as string,
    account: r.account as string,
    party: (r.party as string) || null,
    debit: parseUnits(String(r.debit ?? 0)) ?? ZERO,
    credit: parseUnits(String(r.credit ?? 0)) ?? ZERO,
  }));
}

/** Debit − credit of the drafts on `account` for `party`, but `except`. */
export async function draftBalance(
  fyo: Fyo,
  account: string,
  party: string,
  except: string[] = []
): Promise<Units> {
  let sum = ZERO;
  for (const l of await draftJournalLines(fyo, [account])) {
    if (l.party !== party || except.includes(l.entry)) continue;
    sum += l.debit - l.credit;
  }
  return sum;
}

/**
 * The advance still open for a new draft to settle: the posted balance
 * (a debit), less what other drafts already credit (two draft claims can't
 * settle one advance twice). Draft advances not yet posted don't count:
 * an advance is settled only once it is paid.
 */
export async function openAdvance(
  fyo: Fyo,
  account: string,
  party: string,
  except: string[] = []
): Promise<Units> {
  const posted = await postedBalance(fyo, account, party);
  let credits = ZERO;
  for (const l of await draftJournalLines(fyo, [account])) {
    if (l.party !== party || except.includes(l.entry)) continue;
    credits += l.credit;
  }
  const open = posted - credits;
  return open > ZERO ? open : ZERO;
}

/**
 * What the company owes the employee for a new reimbursement: the posted
 * credit balance, less what draft reimbursements already debit.
 */
export async function owedToEmployee(
  fyo: Fyo,
  account: string,
  party: string,
  except: string[] = []
): Promise<Units> {
  const posted = -(await postedBalance(fyo, account, party));
  let debits = ZERO;
  for (const l of await draftJournalLines(fyo, [account])) {
    if (l.party !== party || except.includes(l.entry)) continue;
    debits += l.debit;
  }
  const owed = posted - debits;
  return owed > ZERO ? owed : ZERO;
}

/** Bank Entry or Cash Entry, from the money account's type. */
export function entryTypeFor(account: ChartAccount): string {
  return account.accountType === 'Cash' ? 'Cash Entry' : 'Bank Entry';
}

/** A refusal that names what is open, for the caller to correct. */
export function overLimit(
  field: string,
  message: string,
  details: Record<string, unknown>
) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', `${field}: ${message}`, {
    field,
    issues: [{ field, message }],
    ...details,
  });
}

/** The account name a code-like value names, for messages. */
export const codeOf = (name: string) => codeOfAccountName(name) ?? name;
