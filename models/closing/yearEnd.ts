/**
 * Pacioli (Spike 08 r3, issue #35): year-end closing entries.
 *
 * At the end of a fiscal year the income and expense accounts are closed:
 * their movement for the year moves to a summary account, and the result to
 * retained earnings. The accounts come from the regional pack:
 *
 * - Vietnam, TT133 (a chart with 911 and 4212): 511, 515 and 711 (with every
 *   account under them) are closed to 911 in one entry; 632, 635, 642, 811
 *   and 821 in a second; the balance of 911, the year's profit, goes to 4212
 *   (Lợi nhuận sau thuế chưa phân phối năm nay) in a third. An income or
 *   expense account outside those (611, 631 under the periodic method) with
 *   a movement is refused: TT133 transfers those to inventory or 632 first,
 *   not to 911.
 * - Vietnam, Circular 99/2025 (#110; the tt99 organization type, on the
 *   same 911 and 4212): the same three entries, with 521 (revenue
 *   deductions) in the first and 641 (selling costs) in the second. Its
 *   production accounts (621, 622, 623, 627) go to 154 first, so a movement
 *   on them is refused as 611 and 631 are. Appendix II moves 521 into 511
 *   before 511 goes to 911; closing it to 911 in the same entry leaves 911
 *   and 4212 where that would.
 * - Elsewhere: every income and expense account of the chart is closed to
 *   its retained-earnings account in one entry ("Retained Earnings" when
 *   the chart has it; otherwise the caller names it).
 *
 * The entries are journal entries of type "Closing Entry", dated on the
 * year's last day. They are drafts: they post through an approval like any
 * other. JournalEntry.validate holds such an entry to the rule
 * (validateClosingEntry), and statements that report a year's activity
 * (get_profit_and_loss, and later B02 and the cash flow statement) leave
 * posted closing entries out (closingEntryNames).
 *
 * Amounts are the year's movement of each account (fromDate..toDate, live
 * rows, closing entries already posted for the year included), so after
 * posting, each account's movement for the year is zero and retained
 * earnings has moved by the year's profit. Balances from before the year
 * (an earlier year never closed in Pacioli) are not touched; the plan lists
 * them.
 *
 * **The year start (Vietnam; core r100, plan-vn-year-start-4212.md).** At
 * the start of each fiscal year last year's profit moves from 4212 ("năm
 * nay") to 4211 ("năm trước"; TT99 "lũy kế đến cuối năm trước"): Circular
 * 133 Điều 55; Circular 99 Appendix II TK 421 3(e) and Circular 200 Điều
 * 74.3(e) give the entries, Nợ 4212 / Có 4211 for a profit, Nợ 4211 / Có
 * 4212 for a loss. It is a "Closing Entry" dated the fiscal year's first
 * day, on 4211 and 4212 only, of 4212's balance at the end of the year
 * before; none when that is zero. The close drafts it last (one batch
 * approval covers it); `yearStartOnly` drafts it alone for a year closed
 * without it, oldest first. Issue 329: the entries of that day together
 * move that balance (models/closing/yearStarts.ts), so a year closed again
 * gets one for the difference, or none. It posts only at what is still to
 * move then (CLOSING_YEAR_START_STALE). While it is posted, the closing entries
 * of the year before, and any earlier year start, aren't cancelled
 * (CLOSING_YEAR_START_POSTED). Other charts never get one.
 * A household business gets none either (issue 138, Q-111-b: Circular
 * 152/2025 has no such entry): judged on the year start's own day, so a
 * household that becomes an enterprise moves 4212's whole balance at the
 * first year start after. One drafted before is refused at posting
 * (CLOSING_YEAR_START_HOUSEHOLD), with its way out; a posted one stays.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import {
  fiscalYearOf,
  isFiscalYearEndOn,
  isFiscalYearStartOn,
} from 'models/fiscalYear';
import {
  netAssetClass,
  reportingPack,
  US_HOA,
  US_HOA_ACCOUNTS,
  US_NONPROFIT,
  US_NONPROFIT_ACCOUNTS,
} from 'models/statements/packWords';
import type { Money } from 'pesa';
import { getPeriodLock } from 'models/closing/periodLock';
import { accountFunds, listFunds, OPERATING } from 'models/fund/funds';
import { calendarDateString } from 'models/posting/postingContent';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';
import {
  assertGuaranteedLinesClose,
  assertPartnersRecorded,
  assertSplitCurrent,
  isPartnerAccount,
  isPartnershipOn,
  movementByPartner,
  PARTNER_CLOSE_ACCOUNTS,
  partnershipNotes,
  partnershipSplit,
  PartnershipCloseRefusal,
  SplitStretch,
  splitLines,
} from 'models/closing/partnershipClose';
import { PARTNERS_CAPITAL } from 'models/partnership/accounts';
import {
  isSoleProprietorOn,
  OWNER_CAPITAL,
  ownerAccounts,
} from 'models/soleProprietor/accounts';
import { loadClassification } from 'models/statements/classification';
import type { PartnerType } from 'models/partnership/partners';
import { formatOwnerAmount, fromCents } from 'regional/forms/us990';
import { remarkAmount, remarkDate, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import {
  evenedYearStartsOf,
  openYearStartsOf,
  yearStartDays,
  yearStartLedger,
  yearStartsOff,
  yearStartsOffOn,
} from 'models/closing/yearStarts';
import type {
  OpenYearStart,
  YearStartDay,
  YearStartLedger,
  YearStartMove,
  YearStartQuestion,
} from 'models/closing/yearStarts';

export const CLOSING_ENTRY_TYPE = 'Closing Entry';

/** TT133 (Circular 133/2016/TT-BTC): what closes to 911, and where 911 goes. */
export const TT133_CLOSING = {
  summary: '911',
  retained: '4212',
  income: ['511', '515', '711'],
  expense: ['632', '635', '642', '811', '821'],
} as const;

/**
 * #110: Circular 99/2025 (Appendix II): what closes to 911, and where 911
 * goes. The same as TT133's, with 521 and 641, which TT133's chart has not.
 */
export const TT99_CLOSING = {
  summary: '911',
  retained: '4212',
  income: ['511', '515', '521', '711'],
  expense: ['632', '635', '641', '642', '811', '821'],
} as const;

type VnClosingRules = {
  summary: string;
  retained: string;
  income: readonly string[];
  expense: readonly string[];
};

/** The Vietnamese pack's rules by its kind. */
const VN_CLOSING: Record<'TT133' | 'TT99', VnClosingRules> = {
  TT133: TT133_CLOSING,
  TT99: TT99_CLOSING,
};

/** #110: the company's organization type is tt99 (Circular 99/2025). */
async function isTT99Company(fyo: Fyo): Promise<boolean> {
  const rows = await fyo.db.getSingleValues({
    fieldname: 'organizationType',
    parent: ModelNameEnum.AccountingSettings,
  });
  return rows[0]?.value === 'tt99';
}

export class ClosingError extends ValidationError {
  code: string;
  constructor(
    code: string,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'ClosingError';
    this.code = code;
    this.more = { code, ...more };
  }
}

interface AccountInfo {
  name: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  parentAccount: string | null;
  isGroup: boolean;
  currency: string | null;
}

async function accountInfo(fyo: Fyo): Promise<Map<string, AccountInfo>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'rootType',
      'accountType',
      'accountNumber',
      'parentAccount',
      'isGroup',
      'currency',
    ],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      String(r.name),
      {
        name: String(r.name),
        rootType: String(r.rootType),
        accountType: (r.accountType as string) || null,
        accountNumber: (r.accountNumber as string) || null,
        parentAccount: (r.parentAccount as string) || null,
        isGroup: Boolean(r.isGroup),
        currency: (r.currency as string) || null,
      },
    ])
  );
}

const PL_ROOTS = ['Income', 'Expense'];

/* ------------------------------------------------------------------ */
/* Fiscal year                                                         */
/* ------------------------------------------------------------------ */

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** Whether `date` is the last day of a fiscal year of the company. */
export async function isFiscalYearEnd(
  fyo: Fyo,
  date: string
): Promise<boolean> {
  return isFiscalYearEndOn(fyo, date);
}

/** The fiscal year that ends on `toDate`; refuses another date. */
export async function fiscalYearEndingOn(
  fyo: Fyo,
  toDate: string
): Promise<{ fromDate: string; toDate: string }> {
  if (!(await isFiscalYearEnd(fyo, toDate))) {
    // core2 r164 (Product/UX words-core2-r164 W1): the year that holds the
    // day, by both dates, and its end; "first" for a first year that isn't
    // 12 months.
    const fy = await fiscalYearOf(fyo, toDate);
    const year = fy.otherLength ? 'the first fiscal year,' : 'the fiscal year';
    throw new ClosingError(
      'CLOSING_DATE_NOT_YEAR_END',
      `${toDate} isn't the last day of a fiscal year: it's in ${year} ${fy.start} – ${fy.end}, which ends on ${fy.end}.`,
      { field: 'toDate' }
    );
  }
  // core2 r163: the year's own first day (models/fiscalYear), so a stated
  // first year of another length closes whole.
  return { fromDate: (await fiscalYearOf(fyo, toDate)).start, toDate };
}

/* ------------------------------------------------------------------ */
/* The regional pack                                                   */
/* ------------------------------------------------------------------ */

export interface ClosingPack {
  kind: 'TT133' | 'TT99' | 'generic';
  /** The summary account (911), or null: closed straight to retained. */
  summary: string | null;
  /** Where the result goes. */
  retained: string | null;
  /** #90: the US nonprofit pack. */
  usNonprofit?: boolean;
  /** #104 P0: the homeowners' association pack (the result goes to 3100). */
  usHoa?: boolean;
  /** #90: where restricted income closes (3200), per restriction. */
  withDonorRestrictions?: string | null;
}

export async function closingPack(
  fyo: Fyo,
  accounts?: Map<string, AccountInfo>
): Promise<ClosingPack> {
  accounts ??= await accountInfo(fyo);
  const byCode = (code: string) =>
    [...accounts!.values()].find((a) => a.accountNumber === code);
  const summary = byCode(TT133_CLOSING.summary);
  const retained = byCode(TT133_CLOSING.retained);
  if (summary && retained && !summary.isGroup && !retained.isGroup) {
    return {
      kind: (await isTT99Company(fyo)) ? 'TT99' : 'TT133',
      summary: summary.name,
      retained: retained.name,
    };
  }

  // #89: the US nonprofit pack closes the year into net assets without
  // donor restrictions (3100). #90: income naming a donor restriction
  // closes into net assets with donor restrictions (3200), per restriction.
  if ((await reportingPack(fyo)) === US_NONPROFIT) {
    const target = byCode(US_NONPROFIT_ACCOUNTS.withoutDonorRestrictions);
    const withTarget = byCode(US_NONPROFIT_ACCOUNTS.withDonorRestrictions);
    return {
      kind: 'generic',
      summary: null,
      retained: target && !target.isGroup ? target.name : null,
      usNonprofit: true,
      withDonorRestrictions:
        withTarget && !withTarget.isGroup ? withTarget.name : null,
    };
  }

  // #104 P0: the homeowners' association pack closes the year into the
  // operating fund balance (3100); P1 closes each fund into its own.
  if ((await reportingPack(fyo)) === US_HOA) {
    const target = byCode(US_HOA_ACCOUNTS.operatingFundBalance);
    return {
      kind: 'generic',
      summary: null,
      retained: target && !target.isGroup ? target.name : null,
      usHoa: true,
    };
  }

  const named = accounts.get('Retained Earnings');
  return {
    kind: 'generic',
    summary: null,
    retained: named && !named.isGroup ? named.name : null,
  };
}

/** The listed code an account falls under (itself or an ancestor). */
function vnGroup(
  rules: VnClosingRules,
  account: AccountInfo,
  accounts: Map<string, AccountInfo>
): 'income' | 'expense' | null {
  let node: AccountInfo | undefined = account;
  while (node) {
    const code = node.accountNumber;
    if (code && rules.income.includes(code)) {
      return 'income';
    }
    if (code && rules.expense.includes(code)) {
      return 'expense';
    }
    node = node.parentAccount ? accounts.get(node.parentAccount) : undefined;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Closing entries already posted                                      */
/* ------------------------------------------------------------------ */

/** Names of posted (and not cancelled) closing entries, optionally by date. */
export async function closingEntryNames(
  fyo: Fyo,
  options: { date?: string; drafts?: boolean } = {}
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { entryType: CLOSING_ENTRY_TYPE },
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => !r.cancelled)
    .filter((r) => (options.drafts ? !r.submitted : !!r.submitted))
    .filter((r) => !options.date || calendarDateString(r.date) === options.date)
    .map((r) => String(r.name));
}

/**
 * Issue 439: what closing entries drafted again would take, when the year's
 * are posted and something of the year came after them (such as year-end
 * rates made again): the part of its result that isn't in equity. A profit,
 * or below 0 a loss. Null when nothing is left, none are posted, or new ones
 * are drafted already.
 */
export async function leftAfterClosing(
  fyo: Fyo,
  date: string
): Promise<Money | null> {
  if (
    !(await closingEntryNames(fyo, { date })).length ||
    (await closingEntryNames(fyo, { date, drafts: true })).length
  )
    return null;
  const { fromDate, toDate } = await fiscalYearEndingOn(fyo, date);
  const accounts = await accountInfo(fyo);
  const { summary } = await closingPack(fyo, accounts);
  const names = [...accounts.values()]
    .filter((a) => PL_ROOTS.includes(a.rootType) || a.name === summary)
    .map((a) => a.name);
  const left = [...(await movements(fyo, names, fromDate, toDate)).values()];
  const places = fyo.singles.SystemSettings?.displayPrecision ?? 2;
  return left.some((net) => Number(net.round(places)))
    ? left.reduce((sum, net) => sum.sub(net), fyo.pesa(0))
    : null;
}

/* ------------------------------------------------------------------ */
/* The plan                                                            */
/* ------------------------------------------------------------------ */

export interface ClosingLine {
  account: string;
  debit: Money;
  credit: Money;
  /** #90: the donor restriction the line belongs to. */
  donorRestriction?: string;
  /** #100 P2: the partner a Partners' Capital or Drawings line names. */
  party?: string;
}

export interface ClosingDraftPlan {
  purpose: 'income' | 'expense' | 'result' | 'all' | 'yearStart';
  remark: string;
  /** Task en1: the remark's English copy, when the company's isn't en. */
  remarkEn?: string;
  lines: ClosingLine[];
  /** The year start's own date (the next fiscal year's first day). */
  date?: string;
}

export interface ClosingPlan {
  fromDate: string;
  toDate: string;
  pack: ClosingPack['kind'];
  summaryAccount: string | null;
  retainedEarningsAccount: string;
  /** Income − expense for the year still to close (the result line). */
  profit: Money;
  /**
   * #90 (US nonprofit pack): the part of `profit` naming a donor
   * restriction, closed into net assets with donor restrictions, per
   * restriction; the rest goes to retainedEarningsAccount.
   */
  withDonorRestrictions?: {
    account: string;
    restrictions: { restriction: string; amount: Money }[];
  };
  drafts: ClosingDraftPlan[];
  /** Income and expense accounts with a balance from before the year. */
  unclosedBefore: { account: string; balance: Money }[];
  /** Closing entries for the year already posted (counted in the amounts). */
  alreadyPosted: string[];
  /**
   * Vietnam only (TT133, TT99): the year start drafted with the close, or
   * why not (`skipped`). Absent when 4212 ends the year at zero, and on
   * every other chart.
   */
  yearStart?: YearStartPlan;
  /**
   * #100 P2 (core2 r144): a partnership's split of the result into each
   * partner's capital, by days, and their drawings closed to it.
   */
  partners?: ClosingPartners;
  /**
   * Issue 170: a sole proprietor's draws for the year (each account the
   * company classifies capital / distributions), closed into the owner's
   * capital in the same entry; absent elsewhere and when there are none.
   */
  draws?: { accounts: { account: string; amount: Money }[]; total: Money };
}

export interface ClosingPartners {
  basis: 'profit' | 'loss';
  fromDate: string;
  toDate: string;
  days: number;
  /** P1's sentence (SPLIT_METHOD_NOTE, Q-100-P1). */
  method: string;
  partners: {
    party: string;
    partnerType: PartnerType;
    stretches: SplitStretch[];
    fraction: { numerator: string; denominator: string };
    percent: string;
    /** Signed: + a share of profit. */
    amount: Money;
    drawings: Money;
    /** amount − drawings. */
    capitalChange: Money;
    words: string;
  }[];
  /** Listed, never moved (words-p2 §3). */
  notes: string[];
}

const PARTNER_WORDS =
  "Partners' Capital, Partners' Drawings and the guaranteed payments";

/** A partnership refusal, as the ClosingError every caller maps. */
async function asClosing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof PartnershipCloseRefusal)
      throw new ClosingError(e.code, e.message, e.more);
    throw e;
  }
}

export interface YearStartPlan {
  date: string;
  /** 4212's balance moved (credit − debit): positive a profit. */
  amount: Money;
  direction: 'profit' | 'loss';
  from: string;
  to: string;
  /** Not drafted, and why: an earlier year start missing, or a locked day. */
  skipped?: { code: string; message: string };
  /** Issue 329: entries of that day moved this already; `amount` is the rest. */
  before?: {
    amount: Money;
    entries: string[];
    /** What they should have moved. */
    right: Money;
    /** The part of the difference a later year start has evened out. */
    evened: Money;
  };
  /** Entries left out at the accountant's word. */
  notYearStart?: string[];
  /** The rest goes back, and 4211 is in debit only because of distributions. */
  overDistributed?: boolean;
}

/** Net debit − credit per account over live rows, by calendar day. */
async function movements(
  fyo: Fyo,
  accounts: string[],
  from: string | null,
  to: string,
  byRestriction = false
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!accounts.length) return out;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'date', 'debit', 'credit', 'donorRestriction'],
    filters: { account: ['in', accounts], reverted: false } as never,
  })) as Record<string, unknown>[];
  for (const r of rows) {
    const day = String(r.date).slice(0, 10);
    if ((from && day < from) || day > to) continue;
    // #90: keyed account + RESTRICTION_KEY + restriction (none: '').
    const account =
      String(r.account) +
      (byRestriction
        ? `${RESTRICTION_KEY}${(r.donorRestriction as string) || ''}`
        : '');
    const net = fyo
      .pesa(String(r.debit ?? 0) || '0')
      .sub(fyo.pesa(String(r.credit ?? 0) || '0'));
    out.set(account, (out.get(account) ?? fyo.pesa(0)).add(net));
  }
  return out;
}

/**
 * Issue 170: the accounts a sole proprietor's close takes as draws: each
 * leaf classified capital / distributions (Owner's Draws, or one the
 * company marks so), by its classification, never by its name.
 */
async function drawsAccounts(fyo: Fyo): Promise<string[]> {
  return [...(await loadClassification(fyo)).accounts.values()]
    .filter(
      (a) =>
        !a.isGroup &&
        a.equity?.component === 'capital' &&
        a.equity.movement === 'distributions'
    )
    .map((a) => a.account)
    .sort();
}

/** #90: separates an account from its restriction in a movement key. */
const RESTRICTION_KEY = '\u0001';

/** #90: an account in net assets with donor restrictions (32xx, Equity). */
function isWithClass(
  account: AccountInfo,
  accounts: Map<string, AccountInfo>
): boolean {
  if (account.rootType !== 'Equity') return false;
  let node: AccountInfo | undefined = account;
  while (node) {
    if (node.accountNumber)
      return netAssetClass(node.accountNumber) === 'withDonorRestrictions';
    node = node.parentAccount ? accounts.get(node.parentAccount) : undefined;
  }
  return false;
}

/**
 * What closing the fiscal year ending `toDate` needs. Refuses when the year
 * has nothing left to close, when a closing draft for it already exists,
 * when an account the pack does not close has a movement (TT133, TT99), or when
 * there is no retained-earnings account.
 */
export async function planYearEndClosing(
  fyo: Fyo,
  input: { toDate: string; retainedEarningsAccount?: string | null }
): Promise<ClosingPlan> {
  const { fromDate, toDate } = await fiscalYearEndingOn(fyo, input.toDate);
  const accounts = await accountInfo(fyo);
  const pack = await closingPack(fyo, accounts);

  // #100 P2: a partnership's year closes into Partners' Capital only.
  const partnership =
    pack.kind === 'generic' &&
    !pack.usNonprofit &&
    (await isPartnershipOn(fyo, toDate));
  if (
    partnership &&
    input.retainedEarningsAccount &&
    input.retainedEarningsAccount !== PARTNERS_CAPITAL
  )
    throw new ClosingError(
      'CLOSING_PARTNERSHIP_TARGET',
      `A partnership's year closes into each partner's capital on ${PARTNERS_CAPITAL}, not into "${input.retainedEarningsAccount}". Leave the account out. Nothing was drafted.`,
      { field: 'retainedEarningsAccount', reason: 'CLOSING_PARTNERSHIP_TARGET' }
    );
  if (partnership) await asClosing(() => assertPartnersRecorded(fyo, toDate));
  // Issue 170: a sole proprietor's year closes into the owner's capital
  // (its link, never a name), with the draws.
  const sole =
    pack.kind === 'generic' &&
    !pack.usNonprofit &&
    !pack.usHoa &&
    !partnership &&
    (await isSoleProprietorOn(fyo, toDate));
  const soleDraws = sole ? await drawsAccounts(fyo) : [];
  const ownerCapital = sole ? (await ownerAccounts(fyo)).capital : null;
  if (sole && !ownerCapital && !input.retainedEarningsAccount)
    throw new ClosingError(
      'CLOSING_RETAINED_EARNINGS_REQUIRED',
      `A sole proprietor's year closes into the owner's capital, and this company has no ${OWNER_CAPITAL} yet: set_up_owner_accounts makes it. Nothing was drafted.`,
      { field: 'retainedEarningsAccount', candidates: [] }
    );
  if (sole && input.retainedEarningsAccount) {
    const named = (await loadClassification(fyo)).accounts.get(
      input.retainedEarningsAccount
    );
    // us1 verify S3: nor the draws account (capital / distributions),
    // which the close empties into the capital.
    const draws = named?.equity?.movement === 'distributions';
    if (named?.isGroup || named?.equity?.component !== 'capital' || draws) {
      const into = ownerCapital ?? OWNER_CAPITAL;
      throw new ClosingError(
        'CLOSING_SOLE_PROPRIETOR_TARGET',
        `A sole proprietor's year closes into the owner's capital, ${into}, not into "${
          input.retainedEarningsAccount
        }": ${
          draws
            ? "that account holds the owner's draws, which the close moves into the capital"
            : 'a sole proprietorship has no retained earnings'
        }. Leave the account out and the year's result and the owner's draws close into ${into}, or name another account in the owner's capital. Nothing was drafted.`,
        {
          field: 'retainedEarningsAccount',
          reason: 'CLOSING_SOLE_PROPRIETOR_TARGET',
          closesInto: into,
        }
      );
    }
  }
  const retained = partnership
    ? PARTNERS_CAPITAL
    : sole
    ? input.retainedEarningsAccount ?? ownerCapital!
    : input.retainedEarningsAccount ?? pack.retained;
  if (!retained && pack.usNonprofit) {
    // #90 (reading note on #89): the pack's own account, by its number.
    throw new ClosingError(
      'CLOSING_RETAINED_EARNINGS_REQUIRED',
      `This chart has no account ${US_NONPROFIT_ACCOUNTS.withoutDonorRestrictions} (net assets without donor restrictions), where the year's result goes: add it, or name the account it goes to (retainedEarningsAccount).`,
      { field: 'retainedEarningsAccount', candidates: [] }
    );
  }
  if (!retained && pack.usHoa) {
    // #104 P0: the pack's own account, by its number, as the nonprofit's.
    throw new ClosingError(
      'CLOSING_RETAINED_EARNINGS_REQUIRED',
      `This chart has no account ${US_HOA_ACCOUNTS.operatingFundBalance} (operating fund balance), where the year's result goes: add it, or name the account it goes to (retainedEarningsAccount).`,
      { field: 'retainedEarningsAccount', candidates: [] }
    );
  }
  if (!retained) {
    const candidates = [...accounts.values()]
      .filter((a) => !a.isGroup && ['Equity', 'Liability'].includes(a.rootType))
      .filter(
        (a) => !['Receivable', 'Payable', 'Tax'].includes(a.accountType ?? '')
      )
      .map((a) => a.name)
      .sort();
    throw new ClosingError(
      'CLOSING_RETAINED_EARNINGS_REQUIRED',
      `This chart has no "Retained Earnings" account: name the account the year's result goes to (retainedEarningsAccount), e.g. one of ${candidates
        .slice(0, 8)
        .map((c) => `"${c}"`)
        .join(', ')}.`,
      { field: 'retainedEarningsAccount', candidates }
    );
  }
  const retainedInfo = accounts.get(retained);
  if (
    !retainedInfo ||
    retainedInfo.isGroup ||
    !['Equity', 'Liability'].includes(retainedInfo.rootType) ||
    ['Receivable', 'Payable', 'Bank', 'Cash'].includes(
      retainedInfo.accountType ?? ''
    )
  ) {
    throw new ClosingError(
      'CLOSING_RETAINED_EARNINGS_INVALID',
      `"${retained}" cannot take the year's result: it must be a leaf Equity or Liability account that is not a receivable, payable, bank or cash account.`,
      { field: 'retainedEarningsAccount' }
    );
  }

  if (pack.usNonprofit && isWithClass(retainedInfo, accounts)) {
    // #90 (reading note on #89): the year's result without restrictions
    // never goes into net assets with donor restrictions; restricted income
    // closes there on its own, per restriction.
    throw new ClosingError(
      'CLOSING_RETAINED_EARNINGS_INVALID',
      `"${retained}" is net assets with donor restrictions: the year's result without restrictions goes to net assets without donor restrictions (${US_NONPROFIT_ACCOUNTS.withoutDonorRestrictions}); income naming a restriction closes into "${retained}" by itself, per restriction.`,
      { field: 'retainedEarningsAccount' }
    );
  }

  const drafts = [
    ...(await closingEntryNames(fyo, { date: toDate, drafts: true })),
    ...(await closingEntryNames(fyo, {
      date: addDays(toDate, 1),
      drafts: true,
    })),
  ];
  if (drafts.length) {
    throw new ClosingError(
      'CLOSING_DRAFT_EXISTS',
      `Closing entries for the year ending ${toDate} are already drafted (${drafts.join(
        ', '
      )}): post or discard them first.`,
      { field: 'toDate', drafts }
    );
  }

  const plAccounts = [...accounts.values()].filter((a) =>
    PL_ROOTS.includes(a.rootType)
  );
  const names = plAccounts.map((a) => a.name);
  const year = await movements(
    fyo,
    names,
    fromDate,
    toDate,
    !!pack.usNonprofit
  );
  const before = await movements(
    fyo,
    [...names, ...soleDraws],
    null,
    addDays(fromDate, -1)
  );
  // Issue 170: the draws' movement for the year (before it: listed in
  // unclosedBefore, never moved, as a partnership's drawings).
  const drawsYear = await movements(fyo, soleDraws, fromDate, toDate);
  const zero = fyo.pesa(0);
  const sorted = (m: Map<string, Money>) =>
    [...m.entries()]
      .filter(([, v]) => !v.isZero())
      .sort(([a], [b]) => a.localeCompare(b));

  // A line that brings the account's movement to zero.
  const closeLine = (account: string, net: Money): ClosingLine => ({
    account,
    debit: net.isNegative() ? net.neg() : zero,
    credit: net.isPositive() ? net : zero,
  });
  const counterLine = (account: string, lines: ClosingLine[]): ClosingLine => {
    const net = lines.reduce((s, l) => s.add(l.debit).sub(l.credit), zero);
    return {
      account,
      debit: net.isNegative() ? net.neg() : zero,
      credit: net.isPositive() ? net : zero,
    };
  };

  const open = sorted(year);
  // #100 P2: the split, before "nothing to close" (drawings alone close).
  const toCentsMoney = (m: Money) => BigInt(m.mul(100).round(0));
  const split = partnership
    ? await asClosing(() =>
        partnershipSplit(fyo, {
          yearFrom: fromDate,
          toDate,
          profit: toCentsMoney(open.reduce((s, [, v]) => s.sub(v), zero)),
          plAccounts: names,
        })
      )
    : null;
  // core2 r166 (#117, pre-existing): on a Vietnamese chart what 911
  // already holds for the year (revenue or costs closed by an entry posted
  // earlier, whose siblings were redrafted; a result cancelled alone) is
  // part of the result still to move to 4212. Zero for a close drafted
  // whole.
  const vnHeld =
    (pack.kind === 'TT133' || pack.kind === 'TT99') && pack.summary
      ? (await movements(fyo, [pack.summary], fromDate, toDate)).get(
          pack.summary
        ) ?? fyo.pesa(0)
      : fyo.pesa(0);
  const drawsOpen = sorted(drawsYear);
  if (
    !open.length &&
    vnHeld.isZero() &&
    !split?.partners.some((p) => p.drawings) &&
    !drawsOpen.length
  ) {
    throw new ClosingError(
      'CLOSING_NOTHING_TO_CLOSE',
      `The income and expense accounts have no movement left for the year ${fromDate}..${toDate}: it is closed already, or nothing was posted.`,
      { field: 'toDate' }
    );
  }
  // Income − expense = −(net debit of every income and expense account),
  // and of 911 on a Vietnamese chart (vnHeld).
  const profit = open.reduce((s, [, v]) => s.sub(v), zero.sub(vnHeld));

  const planned: ClosingDraftPlan[] = [];
  let withRestrictions: ClosingPlan['withDonorRestrictions'];
  if (pack.kind === 'TT133' || pack.kind === 'TT99') {
    const rules = VN_CLOSING[pack.kind];
    const income: ClosingLine[] = [];
    const expense: ClosingLine[] = [];
    const unmapped: string[] = [];
    for (const [account, net] of open) {
      const group = vnGroup(rules, accounts.get(account)!, accounts);
      if (group === 'income') income.push(closeLine(account, net));
      else if (group === 'expense') expense.push(closeLine(account, net));
      else unmapped.push(account);
    }
    if (unmapped.length) {
      throw new ClosingError(
        'CLOSING_ACCOUNT_NOT_MAPPED',
        pack.kind === 'TT99'
          ? `Circular 99 closes 511, 515, 521 and 711, and 632, 635, 641, 642, 811 and 821 to 911. ${unmapped.join(
              ', '
            )} also moved in the year; transfer it (e.g. 621, 622, 623 or 627 to 154) before closing.`
          : `TT133 closes 511, 515 and 711, and 632, 635, 642, 811 and 821 to 911. ${unmapped.join(
              ', '
            )} also moved in the year; transfer it (e.g. 611 or 631 to inventory or 632) before closing.`,
        { field: 'toDate', accounts: unmapped }
      );
    }
    const summary = pack.summary!;
    if (income.length) {
      planned.push({
        purpose: 'income',
        remark: `Kết chuyển doanh thu và thu nhập ${fromDate}..${toDate} sang ${rules.summary}`,
        lines: [...income, counterLine(summary, income)],
      });
    }
    if (expense.length) {
      planned.push({
        purpose: 'expense',
        remark: `Kết chuyển chi phí ${fromDate}..${toDate} sang ${rules.summary}`,
        lines: [...expense, counterLine(summary, expense)],
      });
    }
    if (!profit.isZero()) {
      const toRetained: ClosingLine = {
        account: retained,
        debit: profit.isNegative() ? profit.neg() : zero,
        credit: profit.isPositive() ? profit : zero,
      };
      planned.push({
        purpose: 'result',
        remark: `Kết chuyển ${
          profit.isNegative() ? 'lỗ' : 'lãi'
        } ${fromDate}..${toDate} từ ${rules.summary} sang ${rules.retained}`,
        lines: [
          {
            account: summary,
            debit: toRetained.credit,
            credit: toRetained.debit,
          },
          toRetained,
        ],
      });
    }
  } else if (pack.usNonprofit) {
    // #90: rows without a restriction close to 3100 (retained); each
    // restriction's rows close to 3200 naming it, so what is left of it
    // doesn't move. One entry.
    const free: ClosingLine[] = [];
    const held = new Map<string, ClosingLine[]>();
    for (const [key, net] of open) {
      const [account, restriction] = key.split(RESTRICTION_KEY);
      const line = closeLine(account, net);
      if (!restriction) free.push(line);
      else
        held.set(restriction, [
          ...(held.get(restriction) ?? []),
          { ...line, donorRestriction: restriction },
        ]);
    }
    const lines: ClosingLine[] = [];
    // A counter line only where its side doesn't net to zero (a restriction
    // given and released in the year closes its lines against each other).
    const nonZero = (l: ClosingLine) => !l.debit.isZero() || !l.credit.isZero();
    if (free.length)
      lines.push(...free, ...[counterLine(retained, free)].filter(nonZero));
    const restrictions: { restriction: string; amount: Money }[] = [];
    const target = pack.withDonorRestrictions ?? null;
    if (held.size && !target)
      throw new ClosingError(
        'CLOSING_RETAINED_EARNINGS_REQUIRED',
        `Income naming a donor restriction (${[...held.keys()].join(
          ', '
        )}) closes into net assets with donor restrictions, account ${
          US_NONPROFIT_ACCOUNTS.withDonorRestrictions
        }; this chart has none: add it.`,
        { field: 'toDate', candidates: [] }
      );
    for (const restriction of [...held.keys()].sort()) {
      const own = held.get(restriction)!;
      const counter = {
        ...counterLine(target!, own),
        donorRestriction: restriction,
      };
      lines.push(...own, ...[counter].filter(nonZero));
      restrictions.push({
        restriction,
        amount: counter.credit.sub(counter.debit),
      });
    }
    planned.push({
      purpose: 'all',
      remark: `Closing the income and expense accounts for ${fromDate}..${toDate} to ${retained}${
        held.size ? ` and, per donor restriction, to ${target!}` : ''
      }`,
      lines,
    });
    if (held.size) withRestrictions = { account: target!, restrictions };
  } else if (split) {
    const money = (c: bigint) => fyo.pesa(fromCents(c));
    // A guaranteed payment closes per partner, as its rows name them.
    const pl: ClosingLine[] = [];
    for (const [account, net] of open) {
      if (!(await isPartnerAccount(fyo, account))) {
        pl.push(closeLine(account, net));
        continue;
      }
      for (const [party, c] of await movementByPartner(
        fyo,
        account,
        fromDate,
        toDate
      ))
        pl.push({
          ...closeLine(account, money(c)),
          ...(party ? { party } : {}),
        });
    }
    planned.push({
      purpose: 'all',
      remark: split.remark,
      lines: [
        ...pl,
        ...splitLines(split).map((l) => ({
          account: l.account,
          party: l.party,
          debit: money(l.debit),
          credit: money(l.credit),
        })),
      ],
    });
  } else if (pack.usHoa && (await listFunds(fyo)).length) {
    // #104 P1: each fund's income and expense close into its own fund
    // balance (the operating fund's into the retained account, 3100; the
    // reserve's into 3200), so the close balances within each fund and
    // each fund's balance stays its own. One entry.
    const funds = await listFunds(fyo);
    const operating = funds.find((f) => f.kind === OPERATING)!;
    const fundOf = await accountFunds(fyo, operating.name);
    const target = (fund: string) =>
      fund === operating.name
        ? retained
        : funds.find((f) => f.name === fund)?.balanceAccount ?? null;
    const byFund = new Map<string, ClosingLine[]>();
    for (const [account, net] of open) {
      const fund = fundOf.get(account) ?? operating.name;
      byFund.set(fund, [...(byFund.get(fund) ?? []), closeLine(account, net)]);
    }
    const lines: ClosingLine[] = [];
    const targets: string[] = [];
    for (const f of funds) {
      const own = byFund.get(f.name);
      if (!own?.length) continue;
      const to = target(f.name);
      if (!to)
        throw new ClosingError(
          'CLOSING_RETAINED_EARNINGS_REQUIRED',
          `The ${f.name} has no fund balance account, where its year's result goes: set one on the fund. Nothing was drafted.`,
          { field: 'toDate', candidates: [] }
        );
      const counter = counterLine(to, own);
      lines.push(
        ...own,
        ...(counter.debit.isZero() && counter.credit.isZero() ? [] : [counter])
      );
      targets.push(to);
    }
    planned.push({
      purpose: 'all',
      remark: `Closing the income and expense accounts for ${fromDate}..${toDate} to each fund's balance: ${targets.join(
        ', '
      )}`,
      lines,
    });
  } else {
    const lines = open.map(([account, net]) => closeLine(account, net));
    // Issue 170: a sole proprietor's draws close into the capital with
    // the year's result, in the same entry.
    const drawLines = drawsOpen.map(([account, net]) =>
      closeLine(account, net)
    );
    lines.push(...drawLines);
    // Task en1: with its English copy.
    const { userRemark: remark, remarkEn } = remarkPair(fyo, (language) =>
      language === 'en'
        ? `Closing the income and expense accounts${
            drawLines.length ? " and the owner's draws" : ''
          } for ${fromDate}..${toDate} to ${retained}`
        : // Task lr1: vi or pl.
          (drawLines.length
            ? REMARK_WORDS.yearEndCloseWithDraws
            : REMARK_WORDS.yearEndClose)[language](
            remarkDate(language, fromDate),
            remarkDate(language, toDate),
            retained
          )
    );
    planned.push({
      purpose: 'all',
      remark,
      ...(remarkEn ? { remarkEn } : {}),
      lines: [...lines, counterLine(retained, lines)],
    });
  }

  // core r100: Vietnam's year start, last, of 4212 after this close.
  let yearStart: YearStartPlan | null = null;
  if (pack.kind === 'TT133' || pack.kind === 'TT99') {
    const ys = await yearStartAccounts(fyo, accounts);
    if (ys) {
      yearStart = await planYearStart(fyo, ys, toDate, {
        // The result line moves 4212 by the year's profit before it.
        extra: retained === ys.from.name ? profit : zero,
        inClose: true,
      });
      if (yearStart && !yearStart.skipped) {
        planned.push(yearStartDraft(fyo, yearStart));
      }
    }
  }

  return {
    fromDate,
    toDate,
    pack: pack.kind,
    summaryAccount: pack.kind !== 'generic' ? pack.summary : null,
    retainedEarningsAccount: retained,
    profit,
    ...(withRestrictions ? { withDonorRestrictions: withRestrictions } : {}),
    drafts: planned,
    unclosedBefore: sorted(before).map(([account, balance]) => ({
      account,
      balance,
    })),
    alreadyPosted: await closingEntryNames(fyo, { date: toDate }),
    ...(yearStart ? { yearStart } : {}),
    ...(drawsOpen.length
      ? {
          draws: {
            accounts: drawsOpen.map(([account, net]) => ({
              account,
              amount: net,
            })),
            total: drawsOpen.reduce((t, [, v]) => t.add(v), zero),
          },
        }
      : {}),
    ...(split
      ? {
          partners: {
            basis: split.basis,
            fromDate: split.fromDate,
            toDate: split.toDate,
            days: split.days,
            method: split.method,
            partners: split.partners.map((p) => ({
              party: p.party,
              partnerType: p.partnerType,
              stretches: p.stretches,
              fraction: p.fraction,
              percent: p.percent,
              amount: fyo.pesa(fromCents(p.amount)),
              drawings: fyo.pesa(fromCents(p.drawings)),
              capitalChange: fyo.pesa(fromCents(p.amount - p.drawings)),
              words: p.words,
            })),
            notes: await partnershipNotes(fyo, split, fromDate),
          },
        }
      : {}),
  };
}

/** Creates the plan's journal entries as drafts; returns their names. */
export async function draftClosingEntries(
  fyo: Fyo,
  plan: ClosingPlan
): Promise<string[]> {
  const names: string[] = [];
  for (const d of plan.drafts) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: CLOSING_ENTRY_TYPE,
      date: parseCalendarDate(d.date ?? plan.toDate),
      userRemark: d.remark,
      ...(d.remarkEn ? { remarkEn: d.remarkEn } : {}),
      accounts: d.lines.map((l) => ({
        account: l.account,
        debit: l.debit,
        credit: l.credit,
        ...(l.donorRestriction ? { donorRestriction: l.donorRestriction } : {}),
        ...(l.party ? { party: l.party } : {}),
      })),
    });
    await doc.sync();
    names.push(doc.name as string);
  }
  return names;
}

/* ------------------------------------------------------------------ */
/* The rule a closing entry is held to                                 */
/* ------------------------------------------------------------------ */

/**
 * A "Closing Entry" is dated on a fiscal year's last day and moves amounts
 * only between income and expense accounts and equity or liability
 * accounts (the summary and retained earnings): no bank, cash, receivable,
 * payable or tax account, no party, no foreign amount. So marking an
 * ordinary entry as a closing one, to leave it out of a P&L, is refused.
 */
export async function validateClosingEntry(doc: Doc): Promise<void> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (date && (await isFiscalYearStart(fyo, date))) {
    await validateYearStartShape(doc);
    return;
  }
  if (!date || !(await isFiscalYearEnd(fyo, date))) {
    throw new ClosingError(
      'CLOSING_ENTRY_INVALID',
      `A closing entry is dated on the last day of a fiscal year; ${String(
        date
      )} is not.`
    );
  }
  const accounts = await accountInfo(fyo);
  // #100 P2: a partnership's close moves the result into Partners'
  // Capital and closes Drawings, each row naming its partner (P1's journal
  // rule checks who); no other equity or liability account, and a party on
  // no other line.
  const partnership = await isPartnershipOn(fyo, date);
  for (const row of (doc.accounts as Doc[] | undefined) ?? []) {
    const account = String(row.account ?? '');
    const info = accounts.get(account);
    const partnerLine = PARTNER_CLOSE_ACCOUNTS.includes(account);
    const named =
      !row.party ||
      (partnership && (partnerLine || (await isPartnerAccount(fyo, account))));
    if (!named)
      throw new ClosingError(
        'CLOSING_ENTRY_INVALID',
        (await isPartnerAccount(fyo, account))
          ? `A closing line names a partner only on a partnership's partner accounts (${PARTNER_WORDS}), and this company isn't a partnership on ${date}.`
          : `A closing entry moves amounts only between income and expense accounts and an equity or liability account (the summary account, retained earnings). A closing line names a partner only on a partnership's partner accounts (${PARTNER_WORDS}); ${account} is not one of them.`
      );
    if (
      partnership &&
      info &&
      !PL_ROOTS.includes(info.rootType) &&
      !partnerLine
    )
      throw new ClosingError(
        'CLOSING_ENTRY_INVALID',
        `A partnership's closing entry moves amounts only between income and expense accounts and ${PARTNER_CLOSE_ACCOUNTS.join(
          ' or '
        )}, each row naming its partner; ${account} is not one of them.`
      );
    const allowed =
      !!info &&
      !info.currency &&
      (PL_ROOTS.includes(info.rootType) ||
        (['Equity', 'Liability'].includes(info.rootType) &&
          !['Receivable', 'Payable', 'Bank', 'Cash', 'Tax'].includes(
            info.accountType ?? ''
          )));
    if (!allowed) {
      throw new ClosingError(
        'CLOSING_ENTRY_INVALID',
        `A closing entry moves amounts only between income and expense accounts and an equity or liability account (the summary account, retained earnings); ${String(
          row.account
        )} is not one of them.`
      );
    }
  }
}

/**
 * core r124 (milestone-verify v0.4.14 S4; Product/UX words-r124): a
 * year-end close posts only while each of its income and expense lines
 * still moves exactly that account's year (per donor restriction for a
 * nonprofit): an entry posted or cancelled in the year after it was
 * drafted makes it stale (CLOSING_ENTRY_STALE). Every pack; Vietnam's
 * TT133/TT99, whose closes are several entries, by assertVnCloseCurrent
 * (core2 r166, folded in r167); a partnership too, beside its split check,
 * which compares only the year's total. Before the posting gate, so its
 * approval isn't used.
 */
export async function assertCloseCurrent(doc: Doc): Promise<void> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (!date || !(await isFiscalYearEnd(fyo, date))) return;
  const accounts = await accountInfo(fyo);
  const pack = await closingPack(fyo, accounts);
  // core2 r167: Vietnam's closes (TT133, TT99), several entries, each by
  // its own lines (core2 r166).
  if (pack.kind !== 'generic') return assertVnCloseCurrent(doc);
  const { fromDate } = await fiscalYearEndingOn(fyo, date);
  const byRestriction = !!pack.usNonprofit;
  // Issue 170: a sole proprietor's draws are closed with the year, so a
  // draw posted since makes the close stale too.
  const draws = new Set(
    !pack.usNonprofit && !pack.usHoa && (await isSoleProprietorOn(fyo, date))
      ? await drawsAccounts(fyo)
      : []
  );
  const tracked = (account: string) =>
    PL_ROOTS.includes(accounts.get(account)?.rootType ?? '') ||
    draws.has(account);
  const pl = [...accounts.values()].filter(
    (a) => PL_ROOTS.includes(a.rootType) || draws.has(a.name)
  );
  const cents = (m: Money) => BigInt(m.mul(100).round(0));
  // The year as posted (this draft is not), debit − credit.
  const year = new Map<string, bigint>();
  for (const [key, net] of await movements(
    fyo,
    pl.map((a) => a.name),
    fromDate,
    date,
    byRestriction
  ))
    year.set(key, cents(net));
  // What the close moves, as the year it brings to zero (debit − credit).
  const moves = new Map<string, bigint>();
  for (const row of (doc.accounts as Doc[] | undefined) ?? []) {
    const account = String(row.account ?? '');
    if (!tracked(account)) continue;
    const key =
      account +
      (byRestriction
        ? `${RESTRICTION_KEY}${(row.donorRestriction as string) || ''}`
        : '');
    const net =
      cents(fyo.pesa(String(row.credit ?? 0) || '0')) -
      cents(fyo.pesa(String(row.debit ?? 0) || '0'));
    moves.set(key, (moves.get(key) ?? 0n) + net);
  }
  const stale = [...new Set([...year.keys(), ...moves.keys()])]
    .filter((k) => (year.get(k) ?? 0n) !== (moves.get(k) ?? 0n))
    .sort((a, b) => a.localeCompare(b));
  if (!stale.length) return;
  const named = (key: string) => {
    const [account, restriction] = key.split(RESTRICTION_KEY);
    return { account, restriction: restriction || null };
  };
  const label = (key: string) => {
    const { account, restriction } = named(key);
    return restriction ? `${account} (${restriction})` : account;
  };
  // An income account's year is a credit, an expense's a debit: the size
  // is said, and only an unusual side is named.
  const amount = (key: string, c: bigint) => {
    const income = accounts.get(named(key).account)?.rootType === 'Income';
    const size = formatOwnerAmount(c < 0n ? -c : c);
    const unusual = income ? c > 0n : c < 0n;
    return unusual ? `${size} (${income ? 'a debit' : 'a credit'})` : size;
  };
  const first = stale[0];
  let what: string;
  if (stale.length === 1) {
    const now = year.get(first) ?? 0n;
    const moved = moves.get(first) ?? 0n;
    what =
      moved === 0n
        ? `${label(first)} now has ${amount(
            first,
            now
          )} for the year, which the close doesn't move`
        : `${label(first)} for the year now comes to ${amount(
            first,
            now
          )}, but the close moves ${amount(first, moved)} from it`;
  } else {
    const more = stale.length - 2;
    const names =
      more === 0
        ? `${label(stale[0])} and ${label(stale[1])}`
        : `${label(stale[0])}, ${label(stale[1])} and ${more} more account${
            more === 1 ? '' : 's'
          }`;
    what = `the year's figures for ${names} aren't what the close moves`;
  }
  // core r125 (#118): `since`, the clause the Approvals page says too.
  const since = `since it was drafted, entries in the year ${fromDate} – ${date} were posted or cancelled, and ${what}`;
  throw new ClosingError(
    'CLOSING_ENTRY_STALE',
    `This year-end close can't be posted: ${since}. Discard this draft and draft the close again: it then closes the accounts as they are now, and goes for approval. Nothing was posted.`,
    {
      field: 'accounts',
      since,
      account: named(first).account,
      ...(named(first).restriction
        ? { donorRestriction: named(first).restriction }
        : {}),
      accounts: stale.map((k) => named(k).account),
    }
  );
}

/**
 * What posting (JournalEntry.beforeSubmit) checks of a year-end closing
 * entry, in its order; it throws posting's ClosingError. agent r216 (lead):
 * discard_draft asks the very same check, so an approved approval of a
 * closing draft posting would refuse doesn't block its discard.
 */
export async function assertClosingPostable(doc: Doc): Promise<void> {
  // core r100: a VN year start moves 4212's balance as it stands.
  await assertYearStartPostable(doc);
  // #100 P2: a partnership's close posts at the split as it is.
  await assertPartnershipClosePostable(doc);
  // core r124: a year-end close posts only while it closes the year as
  // it is (an entry posted or cancelled since makes it stale); after the
  // partnership's own checks, whose words are more particular.
  await assertCloseCurrent(doc);
}

/**
 * core r125 (#118): what posting would refuse a year-end close for now,
 * as the Approvals page and the decision say it: the partnership's split
 * (its check runs first, as at posting), then each account's year (r124).
 * Null when the close is current, or isn't a generic pack's close; any
 * other refusal is left to posting.
 */
export async function closeStaleness(
  doc: Doc,
  options: { asUnit?: boolean; yearStartResult?: boolean } = {}
): Promise<ClosingStale | null> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return null;
  const own = await ownStaleness(doc);
  if (own || !(options.asUnit || options.yearStartResult)) return own;
  const drafts = await vnCloseDrafts(doc);
  // core2 r170b (Product/UX, PRODUCTUX-r170-approved.md): the year start
  // moves the result's amount out of 4212, so while the result's draft is
  // out of date it can't post either. It reads the result's staleness as
  // its own, pending (asUnit) or approved (yearStartResult), naming it.
  const result = await yearStartsResult(doc, drafts);
  if (result || !options.asUnit) return result;
  // core2 r170: a Vietnamese close as one unit, for a pending approval (a
  // single approval's view, the Approvals lists, and the decision; core2
  // r170b: an approved one reads only its own, as posting and a batch
  // judge each entry alone).
  for (const d of drafts ?? []) {
    if (d.name === doc.name || d.entry === 'yearStart') continue;
    const other = await doc.fyo.doc.getDoc(ModelNameEnum.JournalEntry, d.name);
    const stale = await ownStaleness(other);
    if (stale)
      return { ...stale, otherEntry: { name: d.name, entry: d.entry } };
  }
  return null;
}

/**
 * core2 r170b: when `doc` is the year start of a Vietnamese close whose
 * result draft is out of date, that staleness, naming the result; else
 * null.
 */
async function yearStartsResult(
  doc: Doc,
  drafts: VnCloseDraft[] | null
): Promise<ClosingStale | null> {
  if (drafts?.find((d) => d.name === doc.name)?.entry !== 'yearStart')
    return null;
  const result = drafts.find((d) => d.entry === 'result');
  if (!result) return null;
  const stale = await ownStaleness(
    await doc.fyo.doc.getDoc(ModelNameEnum.JournalEntry, result.name)
  );
  return stale
    ? { ...stale, otherEntry: { name: result.name, entry: 'result' } }
    : null;
}

async function ownStaleness(doc: Doc): Promise<ClosingStale | null> {
  // Issue 138 (task vn9): a household's year start draft never posts, so
  // the approval says so before it is approved.
  const day = toCalendarDate(doc.date as Date | string);
  if (
    day &&
    (await isFiscalYearStart(doc.fyo, day)) &&
    (await yearStartAccounts(doc.fyo)) &&
    (await householdOn(doc.fyo, day))
  )
    return {
      code: 'CLOSING_YEAR_START_HOUSEHOLD',
      since: householdYearStartWords(day),
    };
  try {
    await assertPartnershipClosePostable(doc);
    await assertCloseCurrent(doc);
  } catch (e) {
    const code = (e as ClosingError)?.code;
    const since = (e as ClosingError)?.more?.since;
    if (
      e instanceof ClosingError &&
      (code === 'CLOSING_ENTRY_STALE' ||
        code === 'CLOSING_PARTNER_SPLIT_STALE') &&
      typeof since === 'string'
    ) {
      // core2 r167: a Vietnamese close's facts, for the vi/pl page.
      const facts = (e as ClosingError).more?.facts as VnCloseFacts | undefined;
      return { code, since, ...(facts ? { facts } : {}) };
    }
  }
  return null;
}

/**
 * core2 r170: the drafts of the Vietnamese close `doc` belongs to (its
 * year's closing drafts, and the year start dated the next day), in the
 * close's order: revenue, both, costs, the result, the year start. null
 * when `doc` is no draft of a Vietnamese (TT133, TT99) close.
 */
export async function vnCloseDrafts(doc: Doc): Promise<VnCloseDraft[] | null> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return null;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (!date) return null;
  const end = (await isFiscalYearEnd(fyo, date))
    ? date
    : (await isFiscalYearEnd(fyo, addDays(date, -1)))
    ? addDays(date, -1)
    : null;
  if (!end) return null;
  const accounts = await accountInfo(fyo);
  const pack = await closingPack(fyo, accounts);
  if ((pack.kind !== 'TT133' && pack.kind !== 'TT99') || !pack.summary)
    return null;
  const rules = VN_CLOSING[pack.kind];
  const names = [
    ...(await closingEntryNames(fyo, { date: end, drafts: true })),
    ...(await closingEntryNames(fyo, { date: addDays(end, 1), drafts: true })),
  ];
  const out: VnCloseDraft[] = [];
  for (const name of names) {
    const d =
      name === doc.name
        ? doc
        : await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
    const day = toCalendarDate(d.date as Date | string);
    if (day !== end) {
      out.push({ name, entry: 'yearStart' });
      continue;
    }
    const rows = (d.accounts as Doc[] | undefined) ?? [];
    const groups = new Set<'income' | 'expense'>();
    for (const r of rows) {
      const info = accounts.get(String(r.account ?? ''));
      const g =
        info && PL_ROOTS.includes(info.rootType)
          ? vnGroup(rules, info, accounts)
          : null;
      if (g) groups.add(g);
    }
    if (groups.size) {
      out.push({ name, entry: groups.size === 2 ? 'both' : [...groups][0] });
      continue;
    }
    if (rows.some((r) => String(r.account ?? '') === pack.summary))
      out.push({ name, entry: 'result' });
  }
  return out.sort(
    (a, b) =>
      VN_DRAFT_ORDER.indexOf(a.entry) - VN_DRAFT_ORDER.indexOf(b.entry) ||
      a.name.localeCompare(b.name)
  );
}

/**
 * #100 P2 (CLOSING_PARTNER_SPLIT_STALE): a partnership's closing entry
 * posts only while its Capital and Drawings rows are the split as it is
 * then (shares, the year's result, drawings). Before the posting gate, so a
 * stale close is refused without using its approval.
 */
export async function assertPartnershipClosePostable(doc: Doc): Promise<void> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (!date || !(await isFiscalYearEnd(fyo, date))) return;
  if (!(await isPartnershipOn(fyo, date))) return;
  const accounts = await accountInfo(fyo);
  if ((await closingPack(fyo, accounts)).kind !== 'generic') return;
  const { fromDate } = await fiscalYearEndingOn(fyo, date);
  const names = [...accounts.values()]
    .filter((a) => PL_ROOTS.includes(a.rootType))
    .map((a) => a.name);
  const year = await movements(fyo, names, fromDate, date);
  const profit = [...year.values()].reduce((s, v) => s.sub(v), fyo.pesa(0));
  await asClosing(() =>
    assertGuaranteedLinesClose(doc, { yearFrom: fromDate, toDate: date })
  );
  await asClosing(() =>
    assertSplitCurrent(doc, {
      yearFrom: fromDate,
      toDate: date,
      profitNow: BigInt(profit.mul(100).round(0)),
      plAccounts: names,
    })
  );
}

/* ------------------------------------------------------------------ */
/* The year start (Vietnam; core r100)                                  */
/* ------------------------------------------------------------------ */

/** Whether `date` is the first day of a fiscal year of the company. */
export async function isFiscalYearStart(
  fyo: Fyo,
  date: string
): Promise<boolean> {
  return isFiscalYearStartOn(fyo, date);
}

interface YearStartAccounts {
  from: AccountInfo;
  to: AccountInfo;
}

/** 4212 and 4211 (leaves) on a Vietnamese 421 chart (TT133, TT99); else null. */
async function yearStartAccounts(
  fyo: Fyo,
  accounts?: Map<string, AccountInfo>
): Promise<YearStartAccounts | null> {
  accounts ??= await accountInfo(fyo);
  const pack = await closingPack(fyo, accounts);
  if (pack.kind !== 'TT133' && pack.kind !== 'TT99') return null;
  const leaf = (code: string) =>
    [...accounts!.values()].find((a) => a.accountNumber === code && !a.isGroup);
  const from = leaf('4212');
  const to = leaf('4211');
  return from && to ? { from, to } : null;
}

/** 4212's balance (credit − debit) from live rows dated before `date`. */
async function balanceBefore(
  fyo: Fyo,
  account: string,
  date: string
): Promise<Money> {
  const m = await movements(fyo, [account], null, addDays(date, -1));
  return (m.get(account) ?? fyo.pesa(0)).neg();
}

/** Issue 138 (Q-111-b): whether the company is a household on `day`. */
const householdOn = async (fyo: Fyo, day: string): Promise<boolean> =>
  (await organizationTypeOn(fyo, day)) === 'household';

/** Why a household's year start isn't posted: one clause, no full stop. */
const householdYearStartWords = (date: string) =>
  `this company is a household business on ${date}, and a household has no year start (4212 to 4211), so this draft isn't needed and nothing takes its place`;

/**
 * Issue 138 (task vn9): year start drafts a household no longer needs (made
 * before Pacioli stopped drafting them), each with its way out.
 */
export async function unneededYearStarts(
  fyo: Fyo
): Promise<{ name: string; date: string; words: string }[]> {
  if (!(await yearStartAccounts(fyo))) return [];
  const out: { name: string; date: string; words: string }[] = [];
  for (const name of await yearStartEntryNames(fyo, { drafts: true })) {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['date'],
      filters: { name },
    })) as Record<string, unknown>[];
    const date = calendarDateString(row?.date);
    if (!date || !(await householdOn(fyo, date))) continue;
    out.push({
      name,
      date,
      words: `${name} can't be posted: ${householdYearStartWords(
        date
      )}. Reject its approval if one is waiting, then discard it (discard_draft).`,
    });
  }
  return out;
}

/** Year starts (Closing Entries dated a fiscal year's first day). */
export async function yearStartEntryNames(
  fyo: Fyo,
  options: { date?: string; drafts?: boolean } = {}
): Promise<string[]> {
  const out: string[] = [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { entryType: CLOSING_ENTRY_TYPE },
  })) as Record<string, unknown>[];
  for (const r of rows) {
    if (r.cancelled) continue;
    if (options.drafts ? !!r.submitted : !r.submitted) continue;
    const day = calendarDateString(r.date);
    if (!day || (options.date && day !== options.date)) continue;
    if (!(await isFiscalYearStart(fyo, day))) continue;
    out.push(String(r.name));
  }
  return out;
}

/**
 * The years closed in Pacioli (posted closing entries on a fiscal year's
 * last day), and `also` (the one being closed), oldest first, each with the
 * next year's first and last day. Issue 138: none for a household; its
 * amount stays on 4212 for the next one.
 */
async function closedYears(
  fyo: Fyo,
  also?: string
): Promise<YearStartQuestion['years']> {
  const ends = new Set<string>(also ? [also] : []);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['date', 'submitted', 'cancelled'],
    filters: { entryType: CLOSING_ENTRY_TYPE },
  })) as Record<string, unknown>[];
  const days = new Set<string>();
  for (const r of rows) {
    const day = calendarDateString(r.date);
    if (day && r.submitted && !r.cancelled) days.add(day);
  }
  for (const day of days) if (await isFiscalYearEnd(fyo, day)) ends.add(day);
  const out: YearStartQuestion['years'] = [];
  for (const fiscalYearEnd of [...ends].sort()) {
    const date = addDays(fiscalYearEnd, 1);
    if (await householdOn(fyo, date)) continue;
    const until = (await fiscalYearOf(fyo, date)).end;
    out.push({ fiscalYearEnd, date, until });
  }
  return out;
}

const ledgerOf = (fyo: Fyo, ys: YearStartAccounts) =>
  yearStartLedger(fyo, { from: ys.from.name, to: ys.to.name });

/**
 * Issue 329: every closed year's start, for month end. Null on any chart
 * but a Vietnamese 421 one. `wrongOn`: 4211 is wrong on `asOf`, by entries
 * that surely count. `evened`: a later year start took the difference along.
 */
export async function yearStartStates(
  fyo: Fyo,
  asOf: string
): Promise<{
  open: OpenYearStart[];
  evened: YearStartDay[];
  /** Right, with another entry that moves between the two as well. */
  beside: YearStartDay[];
  /** The first days with entries that count. */
  posted: string[];
  wrongOn: boolean;
  /**
   * Issue 349: with `wrongOn`, each year start that is off by the entries
   * dated up to `asOf`, never empty then. `since`: what has set it right
   * after that day, so nothing is left to draft: an entry of the same year
   * (`by`), or a later year start. Without `since`, `by` moved a part.
   */
  onDay: (OpenYearStart & {
    /** Still to move as the books are today: what would be drafted. */
    left: Money;
    since: 'entry' | 'laterYearStart' | null;
    by: YearStartMove[];
  })[];
} | null> {
  const ys = await yearStartAccounts(fyo);
  if (!ys) return null;
  const years = await closedYears(fyo);
  const ledger = await ledgerOf(fyo, ys);
  const days = yearStartDays(ledger, { years });
  const then = yearStartDays(ledger, { years, asOf });
  const wrongOn =
    !yearStartsOff(ledger, then).isZero() &&
    !openYearStartsOf(then).some((o) => o.kind === 'unsure');
  const onDay = (wrongOn ? yearStartsOffOn(then, asOf) : []).map((o) => {
    const now = days.find((d) => d.date === o.date)!;
    const since = !now.rest.isZero()
      ? null
      : now.diff.isZero()
      ? ('entry' as const)
      : ('laterYearStart' as const);
    return {
      ...o,
      left: now.rest,
      evened: now.diff.sub(now.rest),
      since,
      by:
        since === 'laterYearStart'
          ? []
          : now.entries.filter((e) => e.date > asOf),
    };
  });
  return {
    open: openYearStartsOf(days),
    evened: evenedYearStartsOf(days),
    beside: days.filter((d) => d.rest.isZero() && d.others.length > 0),
    posted: days.filter((d) => d.entries.length).map((d) => d.date),
    wrongOn,
    onDay,
  };
}

const cents = (m: Money) => formatOwnerAmount(BigInt(m.mul(100).round(0)));

/** "JV-1 of 2027-01-10 moves 600,000", for each entry. */
const movesWords = (moves: YearStartMove[]) =>
  moves
    .map((m) => `${m.name} of ${m.date} moves ${cents(m.amount)}`)
    .join(', ');

const unsureWords = (o: { date: string; others: YearStartMove[] }) =>
  `The year start of ${o.date} (4212 → 4211) can't be worked out: ${movesWords(
    o.others
  )} from 4212 to 4211, and Pacioli can't tell whether that is last year's result. Ask the accountant.`;

/** Drafts of that day on 4211 and 4212 alone, made by hand too. */
async function waitingYearStarts(
  fyo: Fyo,
  ys: YearStartAccounts,
  date: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'entryType', 'submitted', 'cancelled'],
  })) as Record<string, unknown>[];
  const out: string[] = [];
  for (const r of rows) {
    if (r.submitted || r.cancelled || r.entryType === 'Opening Entry') continue;
    if (calendarDateString(r.date) !== date) continue;
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['account'],
      filters: { parent: String(r.name) },
    })) as { account: string }[];
    const used = new Set(lines.map((l) => l.account));
    if (used.size === 2 && used.has(ys.from.name) && used.has(ys.to.name))
      out.push(String(r.name));
  }
  return out;
}

/**
 * Whether 4211 would be in debit after `back` leaves it, and only because
 * of what else was taken from it since `date` (a distribution).
 */
function distributedMore(
  rows: { name: string; date: string; net: Money }[],
  moves: YearStartMove[],
  date: string,
  back: Money
): boolean {
  const starts = new Set(moves.filter((m) => m.alone).map((m) => m.name));
  let credit = back.neg();
  let taken = back.sub(back);
  for (const r of rows) {
    credit = credit.sub(r.net);
    if (r.date >= date && r.net.isPositive() && !starts.has(r.name))
      taken = taken.add(r.net);
  }
  return credit.isNegative() && !credit.add(taken).isNegative();
}

/**
 * The year start after the fiscal year ending `toDate`: what is still to
 * move, or null when nothing is. In the close (`inClose`), whatever stops it
 * leaves it out (`skipped`); alone (yearStartOnly), it refuses.
 */
async function planYearStart(
  fyo: Fyo,
  ys: YearStartAccounts,
  toDate: string,
  options: { extra: Money; inClose: boolean; notYearStart?: string[] }
): Promise<YearStartPlan | null> {
  const date = addDays(toDate, 1);
  if (await householdOn(fyo, date)) return null;
  const years = await closedYears(fyo, toDate);
  const ledger = await ledgerOf(fyo, ys);
  const notYearStart = options.notYearStart ?? [];
  const until = years.find((y) => y.date === date)?.until ?? date;
  for (const name of notYearStart) {
    const move = ledger.moves.find((m) => m.name === name);
    if (!move || !(move.date >= date && move.date <= until))
      throw new ClosingError(
        'CLOSING_YEAR_START_NOT_AN_ENTRY',
        `${name} is no posted entry between 4212 and 4211 dated ${date} to ${until}. Nothing was drafted.`,
        { field: 'notYearStart' }
      );
    if (!canBeLeftOut(move, date))
      throw new ClosingError(
        'CLOSING_YEAR_START_NOT_AN_ENTRY',
        `${name} is dated ${date}, the fiscal year's first day, with 4212 and 4211 alone: such an entry always counts as the year start. If it is something else, have the accountant correct or cancel it. Nothing was drafted.`,
        { field: 'notYearStart' }
      );
  }
  // As the books are, then with this close's result on 4212.
  const was = yearStartDays(ledger, { years, notYearStart });
  const days = yearStartDays(ledger, {
    years,
    notYearStart,
    extra: { fiscalYearEnd: toDate, amount: options.extra },
  });
  const day = days.find((d) => d.date === date);
  if (!day) return null;
  const refuse = (code: string, message: string, more = {}) => {
    if (options.inClose) return { ...plan, skipped: { code, message } };
    throw new ClosingError(code, message, { field: 'toDate', ...more });
  };
  const planOf = (amount: Money): YearStartPlan => ({
    date,
    amount,
    direction: amount.isNegative() ? 'loss' : 'profit',
    from: ys.from.name,
    to: ys.to.name,
    ...(day.entries.length
      ? {
          before: {
            amount: day.moved,
            entries: day.entries.map((e) => e.name),
            right: day.need,
            evened: day.diff.sub(day.rest),
          },
        }
      : {}),
    ...(notYearStart.length ? { notYearStart } : {}),
  });
  const plan = planOf(day.rest);

  const open = openYearStartsOf(was);
  const earlier = open.filter((o) => o.date < date);
  if (earlier.length) {
    // Nothing of this year's to move: no word about the earlier ones.
    if (options.inClose && day.rest.isZero()) return null;
    const unsure = earlier.find((o) => o.kind === 'unsure');
    if (unsure)
      return refuse('CLOSING_YEAR_START_UNSURE', unsureWords(unsure), {
        entries: unsure.others.map((m) => m.name),
      });
    const wrong = earlier.filter((o) => o.kind === 'wrong');
    const one = earlier.length === 1;
    return refuse(
      'CLOSING_YEAR_START_EARLIER_MISSING',
      `The year start of ${date} (4212 → 4211) waits for an earlier one: ${earlier
        .map((m) => `${m.date} (${m.amount.toString()})`)
        .join(', ')} ${one ? 'is' : 'are'} ${
        !wrong.length
          ? 'missing'
          : wrong.length === earlier.length
          ? 'still to move, or back when negative'
          : 'missing or still to move'
      }. Draft and post ${one ? 'it' : 'them'} first, oldest first ${
        missingYearStartWords(earlier).tool
      }.`,
      { missing: earlier.map((m) => m.date) }
    );
  }
  if (plan.amount.isZero()) return null;
  if (day.others.length)
    return refuse(
      'CLOSING_YEAR_START_UNSURE',
      `${unsureWords(
        day
      )} If it is something else, draft the year start with yearStartOnly and notYearStart naming it.`,
      { entries: day.others.map((m) => m.name) }
    );

  if (
    plan.amount.isNegative() &&
    day.entries.length &&
    distributedMore(ledger.rows4211, ledger.moves, date, plan.amount.neg())
  )
    plan.overDistributed = true;

  const waiting = await waitingYearStarts(fyo, ys, date);
  if (waiting.length)
    return refuse(
      'CLOSING_DRAFT_EXISTS',
      `The year start of ${date} is already drafted (${waiting.join(
        ', '
      )}): post or discard it first.`,
      { drafts: waiting }
    );
  const { lockDate } = await getPeriodLock(fyo);
  if (lockDate && date <= lockDate) {
    return refuse(
      'CLOSING_YEAR_START_LOCKED',
      `The year start is dated ${date}, the fiscal year's first day, and the books are closed up to ${lockDate}: it can't be posted there, and Pacioli doesn't date it elsewhere. An approver can reopen the period, with a reason.`
    );
  }
  return plan;
}

/** Said on the draft and in its remark, so the approver reads it. */
export const OVER_DISTRIBUTED = {
  vi: 'đã phân phối nhiều hơn lãi năm trước hiện nay, hãy hỏi kế toán',
  en: "More was distributed than last year's profit now is. Ask your accountant.",
};

/**
 * Issue 329: the remark of an entry for the difference, in Vietnamese with
 * its English copy: what was moved, by which entry, and the right amount.
 */
function restRemark(
  fyo: Fyo,
  ys: YearStartPlan
): { remark: string; remarkEn: string } {
  const { amount, entries, right, evened } = ys.before!;
  const back = ys.amount.isNegative();
  const names = entries.join(', ');
  const currency = String(fyo.singles.SystemSettings?.currency ?? 'VND');
  const say = (lang: 'vi' | 'en', m: Money) =>
    `${m.isNegative() ? '-' : ''}${remarkAmount(
      lang,
      m.abs().round(2),
      currency
    )}`;
  const left = ys.notYearStart?.join(', ');
  return {
    remark: `Kết chuyển bổ sung kết quả năm trước từ ${
      back ? '4211 về 4212' : '4212 sang 4211'
    }, đầu năm tài chính ${ys.date}: đã kết chuyển ${say(
      'vi',
      amount
    )} (${names}), số đúng là ${say('vi', right)}${
      evened.isZero()
        ? ''
        : `; phần chênh ${say(
            'vi',
            evened.abs()
          )} đã được bù trừ giữa các năm nên giữ nguyên`
    }${ys.overDistributed ? `; ${OVER_DISTRIBUTED.vi}` : ''}${
      left ? `; không tính ${left}` : ''
    }`,
    remarkEn: `Last year's result, the difference, from ${
      back ? '4211 back to 4212' : '4212 to 4211'
    }, start of the fiscal year ${ys.date}: ${say(
      'en',
      amount
    )} was moved already (${names}), the right amount is ${say('en', right)}${
      evened.isZero()
        ? ''
        : `; ${say(
            'en',
            evened.abs()
          )} of the difference has evened out between the years and is left as it is`
    }${left ? `; ${left} not counted` : ''}${
      ys.overDistributed ? `. ${OVER_DISTRIBUTED.en}` : ''
    }`,
  };
}

function yearStartDraft(fyo: Fyo, ys: YearStartPlan): ClosingDraftPlan {
  const zero = fyo.pesa(0);
  const abs = ys.amount.isNegative() ? ys.amount.neg() : ys.amount;
  const profit = ys.direction === 'profit';
  const left = ys.notYearStart?.join(', ');
  return {
    purpose: 'yearStart',
    date: ys.date,
    ...(ys.before
      ? restRemark(fyo, ys)
      : {
          remark: `Kết chuyển ${
            profit ? 'lãi' : 'lỗ'
          } chưa phân phối từ 4212 sang 4211, đầu năm tài chính ${ys.date}${
            left ? `; không tính ${left}` : ''
          }`,
        }),
    // A profit: Nợ 4212 / Có 4211; a loss: Nợ 4211 / Có 4212.
    lines: profit
      ? [
          { account: ys.from, debit: abs, credit: zero },
          { account: ys.to, debit: zero, credit: abs },
        ]
      : [
          { account: ys.to, debit: abs, credit: zero },
          { account: ys.from, debit: zero, credit: abs },
        ],
  };
}

/**
 * yearStartOnly: the year start after the fiscal year ending `toDate`,
 * alone, for a year closed without it, or for what the posted ones of that
 * day lack. Refused when the year isn't closed, when nothing is left to
 * move, when an earlier one is missing, or when the day is locked;
 * CLOSING_NOTHING_TO_CLOSE when 4212 ended the year at zero.
 */
export async function planYearStartOnly(
  fyo: Fyo,
  input: { toDate: string; notYearStart?: string[] }
): Promise<ClosingPlan> {
  const { fromDate, toDate } = await fiscalYearEndingOn(fyo, input.toDate);
  const accounts = await accountInfo(fyo);
  const ys = await yearStartAccounts(fyo, accounts);
  if (!ys) {
    throw new ClosingError(
      'CLOSING_YEAR_START_NOT_VN',
      'The year start (4212 → 4211) is for a Vietnamese chart with 4211 and 4212 (TT133, Circular 99); this company has none.',
      { field: 'yearStartOnly' }
    );
  }
  const date = addDays(toDate, 1);
  if (await householdOn(fyo, date))
    throw new ClosingError(
      'CLOSING_YEAR_START_HOUSEHOLD',
      `No year start is drafted: this company is a household business on ${date}, and a household has no year start (4212 to 4211). Its result stays on 4212. Nothing was drafted.`,
      { field: 'yearStartOnly' }
    );
  const drafts = [
    ...(await closingEntryNames(fyo, { date: toDate, drafts: true })),
    ...(await closingEntryNames(fyo, { date, drafts: true })),
  ];
  if (drafts.length) {
    throw new ClosingError(
      'CLOSING_DRAFT_EXISTS',
      `Closing entries for the year ending ${toDate}, or its year start, are already drafted (${drafts.join(
        ', '
      )}): post or discard them first.`,
      { field: 'toDate', drafts }
    );
  }
  if (!(await closingEntryNames(fyo, { date: toDate })).length) {
    throw new ClosingError(
      'CLOSING_YEAR_START_NOT_CLOSED',
      `The year ending ${toDate} has no posted closing entries: close it first. create_draft_closing_entries drafts the year start with the close.`,
      { field: 'toDate' }
    );
  }
  const plan = await planYearStart(fyo, ys, toDate, {
    extra: fyo.pesa(0),
    inClose: false,
    notYearStart: input.notYearStart,
  });
  if (!plan) {
    const day = yearStartDays(await ledgerOf(fyo, ys), {
      years: await closedYears(fyo),
      notYearStart: input.notYearStart,
    }).find((d) => d.date === date);
    const posted = day?.entries.map((e) => e.name) ?? [];
    if (day && !day.diff.isZero())
      throw new ClosingError(
        'CLOSING_YEAR_START_EVENED',
        `The entries of ${date} moved ${cents(day.moved)} from 4212 to 4211${
          posted.length ? ` (${posted.join(', ')})` : ''
        }, and ${cents(
          day.need
        )} is right. A later year start has moved the difference along, so 4211 is right from that day: nothing is drafted. If the figures of the year in between must be corrected, ask the accountant.`,
        { field: 'toDate', posted }
      );
    if (posted.length)
      throw new ClosingError(
        'CLOSING_DRAFT_EXISTS',
        `The year start of ${date} is already posted (${posted.join(', ')}).`,
        { field: 'toDate', posted }
      );
    throw new ClosingError(
      'CLOSING_NOTHING_TO_CLOSE',
      `4212 ends the year ${fromDate}..${toDate} at zero: there is nothing to move to 4211.`,
      { field: 'toDate' }
    );
  }
  return {
    fromDate,
    toDate,
    pack: (await closingPack(fyo, accounts)).kind,
    summaryAccount: null,
    retainedEarningsAccount: ys.from.name,
    profit: fyo.pesa(0),
    drafts: [yearStartDraft(fyo, plan)],
    unclosedBefore: [],
    alreadyPosted: await closingEntryNames(fyo, { date: toDate }),
    yearStart: plan,
  };
}

/**
 * The year start of the fiscal year starting in calendar year `year`:
 * 4212's balance before its first day, with the posted year starts of that
 * day; null on any chart but a Vietnamese 421 one, when no fiscal year
 * starts in `year` (core2 r164: the year after a first year that runs into
 * the next calendar year, models/fiscalYear), and when the balance is zero
 * and none is posted. For an opening (agent r186's TT200 opening): the
 * same rule. core2 r165 (verifier-2's r164 S4-3): or `year` as a fiscal
 * year's first day (YYYY-MM-DD), for a calendar year where two start (a
 * short first year and the next); null when it isn't one.
 */
export async function yearStartTransfer(
  fyo: Fyo,
  year: number | string
): Promise<{
  date: string;
  amount: Money;
  direction: 'profit' | 'loss';
  from: string;
  to: string;
  posted: string[];
} | null> {
  const ys = await yearStartAccounts(fyo);
  if (!ys) return null;
  let date: string;
  if (typeof year === 'string') {
    if (!(await isFiscalYearStartOn(fyo, year))) return null;
    date = year;
  } else {
    // The fiscal year holding the year's last day starts in it, or none does.
    date = (await fiscalYearOf(fyo, `${year}-12-31`)).start;
    if (Number(date.slice(0, 4)) !== year) return null;
  }
  const posted = await yearStartEntryNames(fyo, { date });
  // Before that day: a posted year start is dated on it, so not in it.
  const amount = await balanceBefore(fyo, ys.from.name, date);
  if (amount.isZero() && !posted.length) return null;
  // Issue 138: a household has none; one already posted still reads.
  if (!posted.length && (await householdOn(fyo, date))) return null;
  return {
    date,
    amount,
    direction: amount.isNegative() ? 'loss' : 'profit',
    from: ys.from.name,
    to: ys.to.name,
    posted,
  };
}

/**
 * A year start's shape: only 4211 and 4212 (Equity, so the journal's own
 * rule already refuses a party on them).
 */
async function validateYearStartShape(doc: Doc): Promise<void> {
  const ys = await yearStartAccounts(doc.fyo);
  const rows = ((doc.accounts as Doc[] | undefined) ?? []).map((r) =>
    String(r.account ?? '')
  );
  const ok =
    !!ys &&
    rows.length > 0 &&
    rows.every((a) => a === ys.from.name || a === ys.to.name);
  if (!ok) {
    throw new ClosingError(
      'CLOSING_ENTRY_INVALID',
      'A closing entry is dated on the last day of a fiscal year. On its first day, only the Vietnamese year start is one: 4212 to 4211 (or back, for a loss), on those two accounts alone.'
    );
  }
}

/** The year start's net move out of 4212 (credit − debit on 4212, negated). */
function movedOutOf4212(doc: Doc, from: string, fyo: Fyo): Money {
  let net = fyo.pesa(0);
  for (const r of (doc.accounts as Doc[] | undefined) ?? []) {
    if (String(r.account) !== from) continue;
    net = net
      .add((r.debit as Money | undefined) ?? fyo.pesa(0))
      .sub((r.credit as Money | undefined) ?? fyo.pesa(0));
  }
  return net;
}

/**
 * core2 r170c (core-dev's S4 on r170b; Product/UX words-core2-r170c): the
 * missing earlier year starts, by date, oldest first, and the tool call
 * that drafts them (each with its own toDate, the year it follows).
 */
function missingYearStartWords(
  earlier: { fiscalYearEnd: string; date: string }[]
): { one: boolean; starts: string; tool: string } {
  const dates = earlier.map((m) => m.date);
  const list =
    dates.length < 2
      ? dates.join('')
      : `${dates.slice(0, -1).join(', ')} and ${dates[dates.length - 1]}`;
  const one = earlier.length === 1;
  return {
    one,
    starts: `the year start${one ? '' : 's'} of ${list}`,
    tool: `(create_draft_closing_entries with ${earlier
      .map((m) => `toDate ${m.fiscalYearEnd}`)
      .join(', then ')} and yearStartOnly)`,
  };
}

/**
 * Entries of the first day with 4212 and 4211 alone always count; one of a
 * later day, or with other accounts, doesn't when the accountant says so.
 */
const canBeLeftOut = (m: YearStartMove, date: string) =>
  !m.alone || m.date > date;

/**
 * Issue 329: whether `add`, a year start about to post, is what is still to
 * move on its day, with every earlier one right. Entries its own remark
 * leaves out (the accountant's word) aren't counted.
 */
function yearStartFits(
  ledger: YearStartLedger,
  q: {
    years: YearStartQuestion['years'];
    add: YearStartMove;
    remark: string;
  }
): { fits: boolean; left: Money; day: YearStartDay; earlier: OpenYearStart[] } {
  const { years, add } = q;
  const said = new Set(
    (q.remark.split('; không tính ')[1] ?? '').split(', ').map((n) => n.trim())
  );
  const notYearStart = ledger.moves
    .filter((m) => said.has(m.name) && canBeLeftOut(m, add.date))
    .map((m) => m.name);
  const on = (days: YearStartDay[]) => days.find((d) => d.date === add.date)!;
  const was = yearStartDays(ledger, { years, notYearStart });
  const day = on(was);
  const earlier = openYearStartsOf(was).filter((o) => o.date < add.date);
  const after = on(yearStartDays(ledger, { years, notYearStart, add }));
  return {
    fits:
      !earlier.length &&
      !day.rest.isZero() &&
      // Only what has evened out stays.
      after.diff.eq(day.diff.sub(day.rest)),
    left: day.rest,
    day,
    earlier,
  };
}

/**
 * At posting (JournalEntry.beforeSubmit): a year start moves what is still
 * to move of 4212's balance before its day, and only once every earlier one
 * is posted. Otherwise CLOSING_YEAR_START_STALE: draft it again.
 */
export async function assertYearStartPostable(doc: Doc): Promise<void> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (!date || !(await isFiscalYearStart(fyo, date))) return;
  const ys = await yearStartAccounts(fyo);
  if (!ys) return;
  // Issue 138 (task vn9): a draft made before households stopped having one.
  if (await householdOn(fyo, date))
    throw new ClosingError(
      'CLOSING_YEAR_START_HOUSEHOLD',
      `Year start ${String(
        doc.name
      )} can't be posted: ${householdYearStartWords(
        date
      )}. Discard it (discard_draft). Nothing was posted.`,
      { field: 'name', since: householdYearStartWords(date) }
    );
  const moved = movedOutOf4212(doc, ys.from.name, fyo);
  const { fits, left, day, earlier } = yearStartFits(await ledgerOf(fyo, ys), {
    years: await closedYears(fyo, addDays(date, -1)),
    add: {
      name: String(doc.name),
      date,
      amount: moved,
      alone: true,
    },
    remark: String(doc.userRemark ?? ''),
  });
  if (!fits) {
    // core2 r170b (Product/UX words-r173; agent-dev's r216 S4): while the
    // year's result is still a draft, nothing posted to 4212: say so. Out
    // of date, in Product/UX's split sentence; current, it posts first
    // (Product/UX words-core2-r170b).
    const drafts = await vnCloseDrafts(doc);
    const waiting = await yearStartsResult(doc, drafts);
    const result =
      drafts?.find((d) => d.name === doc.name)?.entry === 'yearStart'
        ? drafts.find((d) => d.entry === 'result')
        : undefined;
    // core2 r170c: a missing earlier year start is said too, by date.
    const missing = earlier.length ? missingYearStartWords(earlier) : null;
    const missingMore = earlier.length
      ? { missing: earlier.map((m) => m.date) }
      : {};
    if (!waiting && result)
      throw new ClosingError(
        'CLOSING_YEAR_START_STALE',
        missing
          ? `Year-end close ${String(
              doc.name
            )} can't be posted yet: it moves the result of ${
              result.name
            }, which isn't posted, and ${missing.starts} ${
              missing.one ? 'is' : 'are'
            } missing. Draft and post ${missing.starts} first${
              missing.one ? '' : ', oldest first'
            } ${missing.tool}, then post ${result.name}, then ${String(
              doc.name
            )}. Nothing was posted.`
          : `Year-end close ${String(
              doc.name
            )} can't be posted yet: it moves the result of ${
              result.name
            }, which isn't posted. Post ${result.name} first, then ${String(
              doc.name
            )}. Nothing was posted.`,
        {
          field: 'name',
          otherEntry: { name: result.name, entry: 'result' },
          ...missingMore,
        }
      );
    if (waiting?.otherEntry)
      throw new ClosingError(
        'CLOSING_YEAR_START_STALE',
        `Year-end close ${String(
          doc.name
        )} won't post. It moves the result of ${
          waiting.otherEntry.name
        }, which is out of date: ${waiting.since}.${
          missing
            ? ` ${missing.starts[0].toUpperCase()}${missing.starts.slice(1)} ${
                missing.one ? 'is' : 'are'
              } missing too: draft and post ${
                missing.one
                  ? `it ${missing.tool}`
                  : `them, oldest first ${missing.tool},`
              } before the one of ${date}.`
            : ''
        } Nothing was posted.`,
        {
          field: 'name',
          since: waiting.since,
          otherEntry: waiting.otherEntry,
          ...missingMore,
        }
      );
    if (day.others.length && !day.rest.isZero())
      throw new ClosingError(
        'CLOSING_YEAR_START_STALE',
        `Year start ${String(
          doc.name
        )} can't be posted: since it was drafted, ${movesWords(
          day.others
        )} from 4212 to 4211 as well. If that is last year's result, discard this draft; if not, draft it again (create_draft_closing_entries with yearStartOnly and notYearStart naming it). Ask the accountant. Nothing was posted.`,
        { field: 'name', entries: day.others.map((m) => m.name) }
      );
    throw new ClosingError(
      'CLOSING_YEAR_START_STALE',
      `Year start ${String(doc.name)} moves ${cents(moved)} out of 4212, but ${
        day.entries.length
          ? `${cents(left)} is still to move on ${date}: ${movesWords(
              day.entries
            )} already`
          : `4212 stands at ${cents(left)} before ${date}`
      }${
        earlier.length
          ? `, and an earlier year start is ${
              earlier.some((m) => m.kind === 'missing')
                ? 'missing'
                : 'still to be put right'
            } (${earlier.map((m) => m.date).join(', ')})`
          : ''
      }. Something posted since it was drafted: discard it and draft it again if anything is left to move (create_draft_closing_entries with yearStartOnly). Nothing was posted.`,
      { field: 'name' }
    );
  }
}

/**
 * At a cancel (JournalEntry.beforeCancel): the closing entries of a fiscal
 * year, and any year start, aren't cancelled while a later year start is
 * posted: its amount was 4212's balance after them.
 */
export async function assertYearStartCancelOrder(doc: Doc): Promise<void> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (!date || !(await yearStartAccounts(fyo))) return;
  const later: string[] = [];
  for (const name of await yearStartEntryNames(fyo)) {
    if (name === doc.name) continue;
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['date'],
      filters: { name },
    })) as Record<string, unknown>[];
    const day = calendarDateString(row?.date);
    if (day && day > date) later.push(`${name} (${day})`);
  }
  if (later.length) {
    throw new ClosingError(
      'CLOSING_YEAR_START_POSTED',
      `${String(
        doc.name
      )} (${date}) can't be cancelled while a later year start is posted: ${later.join(
        ', '
      )} moved 4212's balance after it. Cancel the later year start first. Nothing was cancelled.`,
      { field: 'name', yearStarts: later }
    );
  }
}

/* ------------------------------------------------------------------ */
/* A Vietnamese close drafted before the year changed (#117)           */
/* ------------------------------------------------------------------ */

/** Which of a Vietnamese close's entries a closing entry is. */
export type VnCloseEntry = 'income' | 'expense' | 'result';
// A hand-made entry with both revenue and cost lines is 'both' (core-dev's
// r166 S4).

/** An account as the Vietnamese pages name it: its number and its name. */
export interface VnAccountName {
  number: string | null;
  name: string;
}

/**
 * core2 r167 (Product/UX words-core2-r167, their words-r166 note): a
 * Vietnamese stale close's facts, so a vi or pl page words the whole
 * sentence (the English stays in `since`). Amounts are whole đồng as
 * decimal strings, unformatted (ui-dev formats them per session):
 * - `accounts` (revenue/costs entries): every stale account, in the words'
 *   order; `kind` its side's reading (core2 r167b, ui-dev's ask: 'income'
 *   is usually a credit, 'expense' a debit; the same test as the English
 *   "(a debit)"/"(a credit)", so a 'both' entry's negative is worded
 *   right); `now` the year and `moved` what the entry moves, on the
 *   account's usual side (a revenue account's credit, a cost's debit),
 *   negative on the other; `moved` '0' when the entry has no line for it;
 * - `result` (the result entry): positive a profit, negative a loss.
 */
export interface VnCloseFacts {
  entry: VnCloseEntry | 'both';
  fromDate: string;
  toDate: string;
  accounts?: (VnAccountName & {
    kind: 'income' | 'expense';
    now: string;
    moved: string;
  })[];
  result?: {
    now: string;
    moved: string;
    from: VnAccountName;
    to: VnAccountName;
  };
}

/**
 * core2 r167 (Product/UX words-core2-r167 Q2): what else the way out of a
 * Vietnamese stale close discards, at an approval's or a batch's decision
 * (posting's refusal says the same, core2 r166).
 */
/**
 * core2 r170 (Product/UX words-core2-r170 W2): what a single approval's way
 * out discards, once every pending approval of the close is rejected.
 */
export const VN_CLOSING_DRAFTS =
  "the year's closing drafts, the year start's too,";

export const VN_OTHER_CLOSING_DRAFTS =
  "the year's other closing drafts, the year start's too,";

/** core r125's closeStaleness answer; `facts` for a Vietnamese close only. */
export interface ClosingStale {
  code: string;
  since: string;
  facts?: VnCloseFacts;
  /**
   * core2 r170 (Product/UX's S3 on ui r168, words-core2-r170): a
   * Vietnamese close is one unit on the Approvals page. When this entry is
   * current but another draft of the same close isn't, `otherEntry` names
   * that draft (the first in the close's order), and `since` and `facts`
   * are its own.
   */
  otherEntry?: { name: string; entry: VnCloseEntry | 'both' };
  /**
   * core2 r170 (agent-tools fills it, on a Vietnamese close's single
   * approval): every pending approval of the close, this one included, in
   * the close's order, for the way out (Product/UX words-core2-r170 W2).
   */
  closeApprovals?: { id: string; name: string; entry: VnCloseDraftEntry }[];
}

/** core2 r170: a draft of a Vietnamese close, as the close orders them. */
export type VnCloseDraftEntry = VnCloseEntry | 'both' | 'yearStart';
export interface VnCloseDraft {
  name: string;
  entry: VnCloseDraftEntry;
}
const VN_DRAFT_ORDER: VnCloseDraftEntry[] = [
  'income',
  'both',
  'expense',
  'result',
  'yearStart',
];

export const VN_ENTRY_WORDS: Record<VnCloseEntry | 'both', string> = {
  income: 'revenue to 911',
  expense: 'costs to 911',
  both: 'revenue and costs to 911',
  result: 'the result, 911 to 4212',
};

/**
 * core2 r166 (#117; core r124's CLOSING_ENTRY_STALE, per entry;
 * Product/UX words-core2-r166): a Vietnamese (TT133, TT99) year-end close
 * is several entries, each held to the year as it is when it posts, before
 * the posting gate, so its approval isn't used:
 * - revenue → 911, costs → 911: each account of its group (vnGroup) moves
 *   exactly that account's year as posted, closing entries posted for the
 *   year included; an account of the group with a movement the entry
 *   lacks counts too;
 * - the result, 911 → 4212 (no income or expense line, a line on 911):
 *   moves the year's result as it stands, what 911 holds for the year and
 *   what is still open on the income and expense accounts (which the other
 *   entries move into 911), so it is right in any posting order.
 * The year start (4212 → 4211, the next day) has its own check
 * (assertYearStartPostable). core2 r167: reached through assertCloseCurrent
 * (core r124), so posting and core r125's Approvals check share it; the
 * refusal carries `facts` (VnCloseFacts).
 */
async function assertVnCloseCurrent(doc: Doc): Promise<void> {
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return;
  const fyo = doc.fyo;
  const date = toCalendarDate(doc.date as Date | string);
  if (!date || !(await isFiscalYearEnd(fyo, date))) return;
  const accounts = await accountInfo(fyo);
  const pack = await closingPack(fyo, accounts);
  if ((pack.kind !== 'TT133' && pack.kind !== 'TT99') || !pack.summary) return;
  const rules = VN_CLOSING[pack.kind];
  const { fromDate } = await fiscalYearEndingOn(fyo, date);
  const cents = (m: Money) => BigInt(m.mul(100).round(0));
  const pesa = (v: unknown) => fyo.pesa(String(v ?? 0) || '0');
  const rows = (doc.accounts as Doc[] | undefined) ?? [];
  const pl = [...accounts.values()].filter((a) =>
    PL_ROOTS.includes(a.rootType)
  );
  // The year as posted (this draft is not), debit − credit.
  const year = new Map<string, bigint>();
  for (const [account, net] of await movements(
    fyo,
    pl.map((a) => a.name),
    fromDate,
    date
  ))
    year.set(account, cents(net));
  const groupOf = (account: string) => {
    const info = accounts.get(account);
    return info && PL_ROOTS.includes(info.rootType)
      ? vnGroup(rules, info, accounts)
      : null;
  };
  // What the entry moves, as the year it brings to zero (debit − credit).
  const moves = new Map<string, bigint>();
  const groups = new Set<'income' | 'expense'>();
  for (const row of rows) {
    const account = String(row.account ?? '');
    const group = groupOf(account);
    if (!group) continue;
    groups.add(group);
    moves.set(
      account,
      (moves.get(account) ?? 0n) +
        cents(pesa(row.credit)) -
        cents(pesa(row.debit))
    );
  }
  const labels = await accountLabels(fyo);
  // As the Vietnamese pages name an account: its number, then its name
  // (the key is "5113 - Doanh thu cung cấp dịch vụ"; a label wins).
  const parts = (account: string): VnAccountName => {
    const label = labelOf(labels, account);
    const code = accounts.get(account)?.accountNumber ?? null;
    if (!code) return { number: null, name: label };
    const bare = label.startsWith(`${code} - `)
      ? label.slice(code.length + 3)
      : label;
    return bare.startsWith(code)
      ? { number: code, name: bare.slice(code.length).trim() || bare }
      : { number: code, name: bare };
  };
  const named = (account: string) => {
    const { number, name } = parts(account);
    return number ? `${number} ${name}` : name;
  };
  // Whole đồng as a decimal string (fromCents' two places otherwise).
  const decimal = (c: bigint) =>
    c % 100n === 0n ? (c / 100n).toString() : fromCents(c);
  const size = (c: bigint) =>
    formatOwnerAmount(c < 0n ? -c : c, { dropZeroCents: true });
  // core r125 (#118): `since`, the refusal's clause, in the details for
  // the Approvals page (closeStaleness reads { code, since }).
  const sinceOf = (what: string) =>
    `since it was drafted, entries in the year ${fromDate} – ${date} were posted or cancelled, and ${what}`;
  const refuse = (
    entry: VnCloseEntry | 'both',
    what: string,
    more: Record<string, unknown>,
    facts: Pick<VnCloseFacts, 'accounts' | 'result'>
  ) => {
    const since = sinceOf(what);
    const all: VnCloseFacts = { entry, fromDate, toDate: date, ...facts };
    return new ClosingError(
      'CLOSING_ENTRY_STALE',
      `This closing entry (${VN_ENTRY_WORDS[entry]}) can't be posted: ${since}. Discard it and the year's other closing drafts, the year start's too, and draft the close again: it then closes the accounts as they are now, and goes for approval. This entry wasn't posted.`,
      { field: 'accounts', entry, since, facts: all, ...more }
    );
  };

  if (groups.size) {
    const entry: VnCloseEntry | 'both' =
      groups.size === 2 ? 'both' : [...groups][0];
    const keys = new Set<string>(moves.keys());
    for (const [account, c] of year) {
      const group = groupOf(account);
      if (c !== 0n && group && groups.has(group)) keys.add(account);
    }
    const stale = [...keys]
      .filter((k) => (year.get(k) ?? 0n) !== (moves.get(k) ?? 0n))
      .sort((a, b) => named(a).localeCompare(named(b)));
    if (!stale.length) return;
    // An income account's year is a credit, an expense's a debit: the
    // size is said, and only an unusual side is named (as r124).
    const amount = (account: string, c: bigint) => {
      const income = accounts.get(account)?.rootType === 'Income';
      const unusual = income ? c > 0n : c < 0n;
      return unusual
        ? `${size(c)} (${income ? 'a debit' : 'a credit'})`
        : size(c);
    };
    const first = stale[0];
    let what: string;
    if (stale.length === 1) {
      const now = year.get(first) ?? 0n;
      const moved = moves.get(first) ?? 0n;
      what =
        moved === 0n
          ? `${named(first)} now has ${amount(
              first,
              now
            )} for the year, which the entry doesn't move`
          : `${named(first)} for the year now comes to ${amount(
              first,
              now
            )}, but the entry moves ${amount(first, moved)} from it`;
    } else {
      const more = stale.length - 2;
      const names =
        more === 0
          ? `${named(stale[0])} and ${named(stale[1])}`
          : `${named(stale[0])}, ${named(stale[1])} and ${more} more account${
              more === 1 ? '' : 's'
            }`;
      what = `the year's figures for ${names} aren't what the entry moves`;
    }
    // On the usual side: a revenue account's credit, a cost's debit.
    const usual = (account: string, c: bigint) =>
      accounts.get(account)?.rootType === 'Income' ? -c : c;
    throw refuse(
      entry,
      what,
      { account: first, accounts: stale },
      {
        accounts: stale.map((k) => ({
          ...parts(k),
          kind:
            accounts.get(k)?.rootType === 'Income'
              ? ('income' as const)
              : ('expense' as const),
          now: decimal(usual(k, year.get(k) ?? 0n)),
          moved: decimal(usual(k, moves.get(k) ?? 0n)),
        })),
      }
    );
  }

  // The result entry: a line on 911, no income or expense line.
  const summary = pack.summary;
  if (!rows.some((r) => String(r.account ?? '') === summary)) return;
  const held =
    cents(
      (await movements(fyo, [summary], fromDate, date)).get(summary) ??
        fyo.pesa(0)
    ) + [...year.values()].reduce((s, c) => s + c, 0n);
  // A profit is positive: 911 debited, 4212 credited.
  const now = -held;
  const moved = rows
    .filter((r) => String(r.account ?? '') === summary)
    .reduce((s, r) => s + cents(pesa(r.debit)) - cents(pesa(r.credit)), 0n);
  if (now === moved) return;
  const result = (c: bigint) =>
    c === 0n ? '0' : `a ${c > 0n ? 'profit' : 'loss'} of ${size(c)}`;
  const retained = rows
    .map((r) => String(r.account ?? ''))
    .find((a) => a !== summary);
  throw refuse(
    'result',
    `the year's result now comes to ${result(
      now
    )}, but the entry moves ${result(moved)} from ${named(summary)} to ${named(
      retained ?? pack.retained!
    )}`,
    { account: summary, accounts: [summary] },
    {
      result: {
        now: decimal(now),
        moved: decimal(moved),
        from: parts(summary),
        to: parts(retained ?? pack.retained!),
      },
    }
  );
}
