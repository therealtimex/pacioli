/**
 * Issue 235 round 1: Vietnam's tax calendar (02-spec-tax-cash.md §5.1).
 *
 * Each obligation comes from an existing tool or an account's movement by
 * an existing classification; nothing new is computed:
 * - VAT owed: get_vat_return [40] ([43] a credit); accruing: the ledger from
 *   the period's start to asOf by the return's own tie classification
 *   (`ledgerTie`: settle-only entries and FCT withholdings out), less [22];
 * - FCT: the withholdings on 33311 and 3334 in documents on a foreign
 *   contractor's payable, due as get_fct_return dates them;
 * - CIT provisional: get_cit_quarters cut at asOf (its internal `asOf`);
 * - CIT final remainder: get_cit_return's E1, E5, G1 with G2 = provisional
 *   paid by asOf (citI1), less the unpaid quarters;
 * - PIT withheld: 3335's payroll credits (payrollCreditOf, get_pit_return's
 *   tie classifier) by quarter;
 * - insurance (3383, 3384, BHTN) and the trade-union fee (3382): the payroll
 *   credits by month.
 *
 * Payments (§4.4): a document debiting the liability whose other lines are
 * all cash (the forecast's cash accounts); VAT may also credit 1331 (the
 * offset, recorded). A 33311 debit is the foreign contractor's VAT when
 * its document names a contractor on a payable line or links (issue 231)
 * a document that does; otherwise the company's own (lead, item 10).
 */
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import { outputVatAccounts } from 'models/baseModels/Tax/outputVatAccounts';
import {
  heldBesides,
  heldTaxRows,
} from 'models/baseModels/Invoice/heldTaxRows';
import { calendarDateString } from 'models/posting/postingContent';
import { ownSalesCategories } from 'models/regionalModels/vn/ownSalesTax';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { whoCannotDeductOn } from 'models/vatMethod';
import { firstYearsAsk } from '../../firstYears';
import { organizationTypeOn } from 'models/organizationType';
import {
  declaredByMonth,
  savedDeclareByMonth,
} from 'models/regionalModels/vn/fctReturnChoices';
import { savedCitReturnChoices } from 'models/regionalModels/vn/citReturnChoices';
import {
  FilingStretch,
  filingPeriods,
  savedFiling,
  stretchAt,
} from 'models/taxFilingChoices';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import { vnPayrollAccountsFor } from 'regional/payroll/vnRules';
import { taxDeadline } from 'regional/vnTaxDeadlines';
import { carsInCalendar } from '../../carLimitCalendar';
import {
  formatUnits,
  roundHalfAwayFromZero,
  Units,
  WHOLE,
  ZERO,
} from '../../decimal';
import { companyDecimals } from '../../tools/imports';
import {
  contractorDocuments,
  contractorVat,
  filingPeriodStart,
} from '../../contractorTax';
import { least, TaxPart } from '../../contractorTaxPaid';
import { salesVatElsewhere, unreadTaxAccounts } from '../../vatReturnSides';
import {
  contractorVatOff1331,
  UnnamedVatEntry,
  unnamedVatIssues,
  vatRefunds,
} from '../../contractorVatOff1331';
import { AgentToolError } from '../../errors';
import { fctSetups } from '../../fctSetup';
import { returnDeadline } from '../../returnDeadline';
import { vatNotByBankIn } from '../../notByBank';
import {
  bankListWithout,
  billsLeftOut,
  ContractorsInUse,
  contractorVatIn,
  savedContractorsInUse,
} from '../../vatContractorBills';
import type { NotByBankView } from '../../viewTypes';
import { Back, leftOutSentence, takeBack } from '../../cit/citPayments';
import { CIT_ACCOUNT, readCitQuarters } from '../../tools/citQuarters';
import {
  citI1,
  fiscalYearStartsJanuary,
  getCitReturnTool,
} from '../../tools/citReturn';
import { ImportVatPart, importVatOf } from '../../vat/importVat';
import { filedBelowOf } from '../../vat/filedBelow';
import { namedInFiled } from '../../vat/filedNamed';
import {
  creditAfter,
  takenBackIn as importsTakenBack,
} from '../../vat/importVatBefore';
import { dongOf, openingHasInputVat } from '../../vat/importVatReturn';
import { customsOf } from '../../vat/customs';
import { leftOutIssues, unclearIssues } from '../../vat/filedIssues';
import {
  namedAsks,
  namedBefore,
  NamedFor,
  isStatedOpen,
  namedLines,
  notNamedIn,
  statedAbove,
  statedAsks,
  StatedChoice,
  sumFor,
} from '../../vat/namedLines';
import { statedFor } from '../../vat/statedLines';
import { maybeLate, unclearBelow } from '../../vat/unclearBelow';
import { importsFiled, periodAt } from '../../vat/filedLater';
import {
  filedAmount,
  filedFor,
  FiledReturn,
  filedSaid,
  lineOr0,
} from '../../vat/filedReturns';
import { vatBeforeFirst } from '../../vat/beforeFirst';
import type { ReturnToRecord } from '../../vat/creditByReturns';
import { isFirstReturn, vatNumbersGiven } from '../../vat/numbersGiven';
import { FCT_DUE_NOTE, monthDueOn, paymentDueOn } from '../../tools/fctReturn';
import { inDayOrder } from '../../tools/taxLedger';
import {
  balanceBefore,
  filedIn,
  statedIn,
  besideFiled,
  readingAsOf,
  differsOf,
  filedWithOlder22,
  getVatReturnTool,
  pageNow,
  statedBeforeOn,
  creditAfterOld,
  oldBelowOf,
  inputVatAccounts,
  inputVatBefore,
  ledgerTie,
  oneReading,
  VAT_RETURN_FORM_FROM,
  withheldIsDeducted,
} from '../../tools/vatReturn';
import {
  byParty,
  notBooked,
  REFUND_FROM,
  notByThisPeriod,
  takenBackIn,
} from '../../vatCarriedIn';
import { filingWords } from '../../taxFilingFrequency';
import { ledgerDateToISO } from '../../money';
import { ToolContext } from '../../types';
import {
  addMonths,
  allocate,
  Correction,
  creditBalance,
  CashSets,
  DateUsed,
  payPartWith,
  refusalCode,
  heldTaxPairs,
  dayBefore,
  isWeekend,
  money,
  LedgerDoc,
  ledgerDocs,
  monthEnd,
  monthOf,
  netCredit,
  Obligation,
  obligation,
  Payment,
  quarterOf,
  quarterSpan,
  sum,
  u,
  unpaidOf,
} from './common';
import {
  allocateInTwo,
  dongFigures,
  notApart,
  NOT_COMPARED,
  notKnownWithout,
  settlingOf,
} from './dong';
import { DONG, importVatAsk, ImportVatMonths } from './importVatMonths';
import {
  Carried,
  carriedOn,
  changeNear,
  deductionChanges,
  returnNotices,
  ReturnRead,
  reviewOf,
} from './returnNotices';
import {
  PayrollBooks,
  PayrollQueue,
  payrollQueue as payrollQueueOf,
} from './payrollQueue';
import { heldTaxLines, vatEntriesOf } from './vatEntries';

/** Issue 427: beside VAT that is on no filed return (`allocate`). */
const PAID_FOR_WHICH =
  'Pacioli doesn’t know which debt a payment was for. It takes the returns that were filed first, the oldest first, and VAT that is on no return last. Whoever pays chooses the amount by its number, so go by the tax account with the tax office.';

/** A [22] as filed: nothing in it is taken off or told apart. */
const AS_FILED = { off: ZERO, imported: ZERO, lowered: ZERO };

/** What contractorVatOff1331 can't tell (issue 391). */
const UNLESS_TAKEN_OFF =
  'if an entry has taken a part of it off 1331 again without naming the contractor or the bill, this is too high by that part';

/** Whether the other answer would leave less to pay. */
const lessIfNot = (x: UnnamedVatEntry) => (x.countedAs === 'own') === !x.on;

/**
 * The same questions, for the amounts they can change: `ask` stands with the
 * amount in the answer. A period to pay takes the difference up, so the ones
 * after it are right whatever the owner says.
 */
function asksWithAmounts(asks: UnnamedVatEntry[], money: (v: Units) => string) {
  const left = new Map(asks.map((x) => [x, x.amount]));
  return {
    /** Starts from the books again, so all of them count again. */
    again: () => asks.forEach((x) => left.set(x, x.amount)),
    /** For an amount that the entries before `day` count in. */
    with: (amount: Units, day: string): { ask?: string[] } => {
      const mine = asks.filter((x) => x.date < day && left.get(x)! > ZERO);
      let rest = above(amount);
      for (const x of mine) {
        // What would come off can be more than there is to pay in one period.
        const part = lessIfNot(x) ? least(left.get(x)!, rest) : left.get(x)!;
        if (rest > ZERO) left.set(x, left.get(x)! - part);
        if (lessIfNot(x)) rest -= part;
      }
      return mine.length
        ? {
            ask: mine.map((x) => {
              const about = x.about.join(', ');
              const own = 'the company’s own';
              const did = x.on ? 'put on' : 'take off';
              const [theirs, other] =
                x.on || x.withheld
                  ? [
                      `the VAT withheld for ${about}`,
                      `VAT withheld for a foreign contractor (${about})`,
                    ]
                  : [
                      `the VAT on ${about}`,
                      `VAT on a foreign contractor’s bill (${about})`,
                    ];
              const [as, if_] =
                x.countedAs === 'own'
                  ? [own, other]
                  : [`${theirs}, as the amount is the same`, own];
              const sum = money(x.amount);
              return `Whose VAT did ${x.name} ${did} 1331 on ${
                x.date
              }, ${sum}? It is counted as ${as}. If it was ${if_}, ${
                lessIfNot(x) ? 'less' : 'more'
              } is to pay: up to ${sum}.`;
            }),
          }
        : {};
    },
  };
}

/** The questions of an amount, and after them what else is asked beside it. */
const withAsks = (extra: { ask?: string[] }, more: string[]) =>
  more.length ? { ...extra, ask: [...(extra.ask ?? []), ...more] } : extra;

/** Issue 393: nothing compares the two there, so this is said. */
const vatInNoReturn = (entries: string[], amount: string, currency: string) =>
  `More can be to pay than shown: ${entries.join(', ')} put${
    entries.length === 1 ? 's' : ''
  } ${amount} ${currency} on 33311 that isn’t on an invoice in the return, so it isn’t counted here. Ask the accountant what it is.`;
/** Issue 393: what a period in đồng can't take from books in dollars. */
const creditInBooks = (credit: string, currency: string) =>
  `The books have a VAT credit of ${credit} ${currency} from before this period, and it isn’t taken off here: its đồng aren’t known. Ask the owner for [43] of the return for the period just before this one, as first filed. If it was above zero, less is to pay than shown.`;
const CREDIT_NOT_KNOWN =
  'The return of the period before can’t be worked out, so no credit from it is taken off here. Ask the owner for [43] of that return, as first filed. If it was above zero, less is to pay than shown.';
/**
 * Why a return isn't known, and the fact that it waits for. A missing đồng rate
 * in words, with the documents: the code alone tells an owner nothing.
 */
function refusedWords(e: unknown, tool: string, period: string) {
  const code = refusalCode(e);
  if (code !== 'VND_RATE_MISSING')
    return {
      reason: `${tool} refused ${period}: ${String(code)}`,
      fact: 'what the refusal asks for',
    };
  const { documents } = ((e as AgentToolError).details ?? {}) as {
    documents?: { referenceName: string }[];
  };
  const names = (documents ?? []).map((d) => d.referenceName);
  const some = names.slice(0, 5).join(', ');
  const which = !names.length
    ? 'some entries'
    : names.length > 5
    ? `${some} and ${names.length - 5} more`
    : some;
  return {
    reason: `the books don't say how many đồng ${which} came to, so ${period} isn't known`,
    fact: `the đồng rate of ${which} (set_vnd_rates). For money that left an account: the đồng on the payment slip ÷ the amount that left it. For an invoice: the rate on it. For anything else: ask the accountant`,
  };
}
const journal = ({ name }: { name: string }) => ({
  schemaName: 'JournalEntry',
  name,
});
const refundNotInDong = (entry: string) =>
  `The VAT to pay can be higher than shown: ${entry} took VAT off 1331, such as a refund, and its đồng aren’t known, so it isn’t counted here. Record its rate with set_vnd_rates.`;

const refundQuestion = (
  toPay: boolean,
  credit: string,
  /** The first day after the period: one booked in it counts. */
  day: string
) =>
  `The credit carried forward, ${credit}, is ${
    toPay ? 'taken off' : 'counted'
  } here. Has the company asked for a VAT refund on an earlier return ([42]) that wasn’t booked on 1331 before ${day}? Then it is still in that credit, and ${
    toPay ? 'more is to pay' : 'the credit is lower or tax is to pay'
  }: up to ${credit}.`;

export type VatFrequency = 'monthly' | 'quarterly';

export interface VnFacts {
  vatFrequency?: VatFrequency;
  annualEstimate?: Units;
  annualFinalised?: Units;
  insuranceAccounts?: { bhxh?: string; bhyt?: string; bhtn?: string };
}

/**
 * Issue 419: without figures for the periods before, nobody can say what a
 * payment was for. What the accounts show beside the listed periods can.
 * `more`: to pay by the accounts than those periods leave unpaid.
 */
export function vatPaidForWhat(
  t: Tie,
  more: Units,
  over: Units,
  money: (v: Units) => string
): { code: string; amount: string; message: string } | null {
  const from = t.figuresFrom;
  if (!from || more === ZERO || (more < ZERO && !t.anyPaid)) return null;
  const said = (v: Units) =>
    v < ZERO ? `there is a credit of ${money(-v)}` : `${money(v)} is to pay`;
  return {
    code: 'VAT_PAID_FOR_WHICH_PERIOD',
    amount: money(more),
    message: `By the VAT accounts, ${said(
      t.unpaid - over + more
    )}. By the periods listed here, ${said(t.unpaid)}${
      over > ZERO ? `, and ${money(over)} was paid beyond them` : ''
    }. Pacioli doesn't know what was due for the periods before ${from}, so it can't say which period a payment was for. ${
      more > ZERO
        ? `These amounts can be right: the credit in [43] of an earlier return may never have been booked on 1331, or a VAT payment may have been booked on another account. If that doesn't explain all of the difference, VAT from before ${from} is unpaid, or a later period that is shown as paid. The Human checks soon with the accountant which it is, and doesn't let an overdue amount wait for that: interest runs for each day on VAT that is unpaid.`
        : `These amounts can be right: older VAT can still stand on the accounts, such as a credit that was refunded elsewhere, or a bill that is on no return. If a payment from before was for ${from} or later, less is unpaid. If older VAT is unpaid as well, it is more. The Human checks soon with the accountant which periods were paid, and doesn't let an overdue amount wait for that: interest runs for each day, and tax paid twice can as a rule be set off later.`
    }`,
  };
}

export interface Tie {
  /** Issue 419: the first period with figures; those before it have none. */
  figuresFrom?: string;
  /** Issue 419: something was paid since the first listed period. */
  anyPaid?: boolean;
  queue: string;
  accounts: string[];
  /** The accounts' credit balance at asOf (VAT: output less input). */
  balance: Units;
  /** Σ unpaid (owed + accruing), credits counted as negative. */
  unpaid: Units;
  /** CIT (K3): the final remainders' part not booked on the account. */
  notBooked?: Units;
  /**
   * VAT (issue 298): what the foreign contractors' bills have on 1331 that no
   * return deducts.
   */
  contractorVat?: Units;
  /** Issue 381: a car's VAT over the limit that no entry has moved yet. */
  carLimit?: Units;
  /**
   * VAT paid at customs (issue 403) that is on 1331, and in no figure here:
   * the return leaves it out.
   */
  importVat?: Units;
  /** Issue 403: what recorded returns were filed with, beyond the books. */
  filed?: Units;
  /** Issue 455: in [37] less [38] as the owner stated them; no account has it. */
  stated?: Units;
  /** Issue 410: paid, and the books don't say for which kind. */
  notPlaced?: Units;
  /** Issue 410: claimed or paid for staff, to come in from the insurer. */
  toComeIn?: Units;
  /** Issue 393: why the two can't be compared (two currencies). */
  notCompared?: string;
}

/** An entry on 3334 that the quarters leave out, with the reason. */
interface CitLeftOut {
  name: string;
  date: string;
  amount: string;
  side: string;
  reason: string;
  why: string;
  part?: boolean;
}

export interface CountryAnswer {
  /** Issue 293, Vietnam: purchases not paid by bank, by VAT period. */
  notByBank?: {
    period: string;
    bills: number;
    /** VAT that may not be deductible, and that can be deducted again. */
    off: string;
    back: string;
    /** Bills whose period or payment the books can't tell. */
    toCheck: number;
    /** Suppliers with cash that names no bill. */
    namesNoBill?: number;
    /** The running period: what a bank payment still saves. */
    inTime?: Omit<NonNullable<NotByBankView['inTime']>, 'rows'>;
  }[];
  obligations: Obligation[];
  filingDates: Record<string, unknown>[];
  ties: Tie[];
  /** `currency` where it isn't the books' own. */
  overpaid: { queue: string; amount: Units; currency?: string }[];
  issues: Record<string, unknown>[];
  choices: Record<string, unknown>;
  lateCharges: Record<string, unknown>[];
  citLine: Record<string, unknown> | null;
  /** Held tax (§4.5, §8.4): what settlements will release, by account. */
  held: Record<string, unknown>[];
  coveredAccounts: string[];
  assumptions: string[];
  cannotKnow: string[];
}

export const VN_SOURCES = {
  insurance:
    'Social Insurance Law 41/2024/QH15 (in force 2025-07-01): paid by the last day of the following month',
  insuranceWeekend:
    'Whether a Saturday or Sunday moves this day is not confirmed (accountant question VN-Q16): the day itself is used, never a later one.',
  tradeUnion:
    'Decree 105/2026/NĐ-CP Art. 4(2)(a) (in force 2026-05-16): paid by the last day of the following month',
  tradeUnionNote:
    'Paying late can be fined. There is no fixed rate per day: ask the union. A farming, forestry, fishing or salt company or organisation that registered with the union to pay every three months has until the last day of the month after those three (Art. 4(2)(b)). Whether a Saturday or Sunday moves this day is not confirmed: the day itself is used, never a later one.',
  pitQuarterly:
    'Circular 89/2026/TT-BTC Art. 22.1(a): salary PIT is declared by quarter',
  lateTax: 'Law 108/2025/QH15 Art. 16: 0.03% a day of the tax paid late',
  lateInsurance:
    'Social Insurance Law 41/2024/QH15: 0.03% a day of the insurance paid late',
  eighty:
    'Decree 252/2026/NĐ-CP Art. 24(3): the four provisional payments reach 80% of the year’s CIT, else interest on the shortfall from the day after the fourth quarter’s last day',
};

const VAT_UNSAVED =
  'the owner has not saved the VAT filing frequency (monthly or quarterly)';

/** A refusal of a sub-tool, as an unknown item's code. */

async function codeOf(fyo: Fyo, code: string): Promise<string | null> {
  return (await getAccountByCode(fyo, code))?.name ?? null;
}

/**
 * A Vietnamese due date from vnTaxDeadlines.ts (a weekend already moved),
 * or none for a period before the rule.
 */
function ruleDate(
  d: {
    dueOn: string;
    lawDay: string;
    onHoliday: boolean;
    source: string;
    note: string;
  } | null,
  reason = 'rule in force from 2026-07-01'
): DateUsed {
  if (!d) return { used: null, basis: 'none', reason };
  return {
    used: d.dueOn,
    basis: 'rule',
    source: d.source,
    ...(d.lawDay !== d.dueOn ? { lawDay: d.lawDay } : {}),
    ...(d.onHoliday ? { onHoliday: true } : {}),
    note: d.note,
  };
}

const above = (v: Units) => (v > ZERO ? v : ZERO);

const BEFORE_THE_RULE =
  'the first of these returns was due by the rules before 1 July 2026, which Pacioli doesn’t hold: take it as late unless the accountant says otherwise';
const NO_TAX_ACCOUNT =
  'Pacioli finds the tax accounts by their number in the chart, and this one isn’t there';
const NOT_READ =
  'Pacioli reads VAT on sales only from accounts whose own number begins with 33311, and VAT on bills from the accounts under 133, and this tax is on another one';

const taxAccountsNotFound = (numbers: string[]) =>
  `The calendar can’t see all of the company’s tax: Pacioli finds the tax accounts by their number, and the chart has no account with the number ${numbers.join(
    ', '
  )}. A number that is only part of an account's name doesn't count. A tax that isn’t listed here can still be in the books and due. Read the accounts themselves (get_trial_balance), and tell the Human.`;

const taxElsewhere = (accounts: string[]) =>
  `Invoices put tax on ${accounts.join(
    ', '
  )}, and the calendar doesn’t read it: it reads VAT on sales only from accounts whose own number begins with 33311, and VAT on bills from the accounts under 133. What stands there can be VAT that is owed or can be deducted. Tell the Human the accounts and their balances, and have the accountant say what it is.`;
/** Of what an entry pays and corrects, this much: from the payment first. */
const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The 12 months before asOf's month and asOf's own (plan-235 item 6). */
export const windowStart = (asOf: string) =>
  `${addMonths(monthOf(asOf), -12)}-01`;

export async function vietnam(
  caller: ToolContext,
  asOf: string,
  facts: VnFacts,
  cash: CashSets
): Promise<CountryAnswer> {
  // Each period's return is worked out once for all of them.
  const ctx = oneReading(caller);
  const { fyo } = ctx;
  const ans: CountryAnswer = {
    obligations: [],
    filingDates: [],
    ties: [],
    overpaid: [],
    issues: [],
    choices: {},
    lateCharges: [
      {
        kinds: ['VAT', 'FCT', 'CIT provisional', 'CIT final', 'PIT withheld'],
        rate: '0.03% a day',
        source: VN_SOURCES.lateTax,
      },
      {
        kinds: ['insurance'],
        rate: '0.03% a day',
        source: VN_SOURCES.lateInsurance,
      },
    ],
    citLine: null,
    held: [],
    coveredAccounts: [],
    assumptions: [],
    cannotKnow: [],
  };
  const currency = booksCurrency(fyo);
  /** Issue 393: then a return's figures are in đồng, the ledger's aren't. */
  const foreign = currency !== 'VND';
  const orgType = await organizationTypeOn(fyo, asOf);
  if (orgType === 'household') {
    ans.issues.push({
      code: 'TAX_CALENDAR_HOUSEHOLD',
      message:
        'A household business files under Decree 68/2026 (Decree 252/2026 Art. 10(9)), which this calendar does not hold: no obligation is dated.',
    });
    return ans;
  }
  const win = windowStart(asOf);
  const payrollCodes = vnPayrollAccountsFor(orgType);
  const out = await codeOf(fyo, '33311');
  // 33311 first, and the accounts below it, such as 33311-01 (issue 427).
  const outs = out ? await outputVatAccounts(fyo, out) : [];
  const inp = await codeOf(fyo, '1331');
  // 1331, and the chart's other input VAT accounts (1332, issue 291).
  const inputs = inp ? await inputVatAccounts(fyo, inp) : [];
  const cit = await codeOf(fyo, '3334');
  const pit = await codeOf(fyo, payrollCodes.pit);
  const payable = await codeOf(fyo, payrollCodes.payable);
  // Held VAT (§8.4): an invoice's VAT on a holding account until it is
  // settled. [40] and [24] count it on the invoice's own date, so the
  // ledger reads count the tax rows held for 33311 and 1331 with them. The
  // rows, not the account: 1388 holds other receivables too (issue 291).
  const allHeld = await heldTaxRows(fyo);
  const heldRows = heldBesides(allHeld, [...outs, ...inputs]);
  /** To list what waits, also on an account that is read anyway. */
  const waiting = allHeld.filter(
    (r) => outs.includes(r.releasedTo) || inputs.includes(r.releasedTo)
  );
  /** Debit less credit of the held rows dated in `from`..`to`. */
  const heldIn = (from: string, to: string, rows = heldRows) =>
    sum(
      rows.filter((r) => r.date >= from && r.date <= to).map((r) => u(r.amount))
    );
  const heldBefore = (day: string) => heldIn('', dayBefore(day));

  // A chart without these numbers, as in a file from Frappe Books: said, so
  // that a missing tax never reads as none to pay.
  const missing = [
    ...(out ? [] : ['33311']),
    ...(inp ? [] : ['1331']),
    ...(cit ? [] : ['3334']),
  ];
  const unseen = (
    id: string,
    kind: Obligation['kind'],
    label: string,
    layer: 1 | 3,
    fact: string,
    accounts: string[] = []
  ) => {
    const reason = accounts.length ? NOT_READ : NO_TAX_ACCOUNT;
    return obligation({
      id,
      kind,
      label,
      country: 'VN',
      period: null,
      accounts,
      amount: null,
      currency,
      basis: 'unknown',
      method: null,
      source: 'the chart of accounts',
      date: { used: null, basis: 'none', reason },
      layer,
      queue: null,
      reason,
      fact,
    });
  };
  const noNumber = (numbers: string) =>
    `the chart has no account with the number ${numbers}`;
  if (missing.length) {
    ans.issues.push({
      code: 'TAX_ACCOUNTS_NOT_FOUND',
      accounts: missing,
      message: taxAccountsNotFound(missing),
    });
    if (!out || !inp)
      ans.obligations.push(
        unseen(
          'vn-vat',
          'VAT',
          'VAT (the company’s own)',
          1,
          noNumber(missing.filter((c) => c !== '3334').join(' or '))
        )
      );
    if (!cit)
      ans.obligations.push(
        unseen(
          'vn-cit',
          'CIT provisional',
          'Corporate income tax',
          3,
          noNumber('3334')
        )
      );
  }
  // The numbers can be on newer accounts, with the invoices' tax still on the
  // ones without. VAT on sales can also be on an account below 33311.
  const elsewhere = await unreadTaxAccounts(
    fyo,
    asOf,
    new Set([...outs, ...inputs]),
    allHeld
  );
  const putElsewhere = (accounts: string[]) => {
    ans.issues.push({
      code: 'TAX_ON_OTHER_ACCOUNTS',
      accounts,
      message: taxElsewhere(accounts),
    });
    ans.obligations.push(
      unseen(
        'vn-vat-elsewhere',
        'VAT',
        'Tax on other accounts',
        1,
        `invoices put tax on ${accounts.join(', ')}`,
        accounts
      )
    );
  };
  if (elsewhere.length && out && inp)
    putElsewhere(elsewhere.map((e) => e.account));

  // Foreign contractors: whoever was one at any time (issue 390).
  const setups = fctSetups(fyo);
  const contractors = await setups.ever();
  const { terms } = await setups.at(asOf.slice(0, 4));
  const contractorDocs = contractorDocuments(
    fyo,
    {
      parties: contractors,
      noVat: new Set(
        [...terms]
          .filter(([, d]) => d.vatGroup === 'notSubject')
          .map(([party]) => party)
      ),
    },
    outs
  );
  const isFct = async (doc: LedgerDoc) =>
    (await contractorDocs.of(doc)) !== null;

  /**
   * §4.4: what a document debiting `account` pays. Cash credits (the
   * forecast's set), capped at the debit; with `input`, the same return's
   * input credit is the offset. The rest of the debit is a correction.
   */
  const payPart = payPartWith(cash, ans.issues);

  // ---------------------------------------------------------------- VAT
  // #235 round 4: a frequency passed in the call wins; else the owner's
  // saved stretches (the VAT return page); else none.
  const vatFreq = facts.vatFrequency ?? null;
  const savedVat = vatFreq ? null : await savedFiling(fyo);
  const vatStretches: FilingStretch[] = vatFreq
    ? [{ from: '0000-01', months: vatFreq === 'monthly' ? 1 : 3 }]
    : savedVat?.stretches ?? [];
  ans.choices.vatFrequency = vatFreq
    ? { value: vatFreq, from: 'argument' }
    : vatStretches.length
    ? {
        value: vatStretches,
        from: 'saved',
        words: filingWords('vatFrequency', vatStretches),
        savedOn: savedVat?.savedOn ?? null,
        actionId: savedVat?.actionId ?? null,
      }
    : { value: null, from: 'none' };
  const fctItems: Obligation[] = [];
  const fctPayments: Payment[] = [];
  const fctCorrections: Correction[] = [];
  let fctOpening = ZERO;
  let fctVatPaid = ZERO;
  let fctCitPaid = ZERO;
  let fctVatCorrected = ZERO;
  /** By entry, what it paid that is counted as the company's own VAT. */
  const ownVatPaysUnnamed = new Map<string, Units>();
  /** Issue 390: the parts that name nobody and count as the contractors'. */
  let countedAsTheirs: TaxPart[] = [];
  if (out && inp) {
    ans.coveredAccounts.push(...outs, inp);
    // FCT withholdings and payments on 33311 (and 3334 below), and the
    // company's own VAT payments, from the window's start.
    // Issue 390: one reading for the return's [22] and for this. A part that
    // counts otherwise than its entry says goes to the other queue.
    const theirVat = await contractorVat(
      fyo,
      { output: outs, inputs, held: heldRows },
      contractorDocs,
      filingPeriodStart(vatStretches, 'month'),
      dayAfter(asOf),
      (day) => billsLeftOut(fyo, setups, VAT_RETURN_FORM_FROM, day)
    );
    countedAsTheirs = theirVat.parts.theirs.filter((x) => x.date >= win);
    const before = await ledgerDocs(fyo, outs, '0000-01-01', dayBefore(win));
    for (const doc of before)
      if (await isFct(doc)) fctOpening += netCredit(doc, outs);
    fctOpening +=
      sum(theirVat.parts.own.filter((x) => x.date < win).map((x) => x.amount)) -
      sum(
        theirVat.parts.theirs.filter((x) => x.date < win).map((x) => x.amount)
      );
    // Issue 391: the first listed quarter can begin before the window, and what
    // was paid of the company's own VAT since then counts. The contractors'
    // part of those entries is in fctOpening.
    const vatDocs = await ledgerDocs(
      fyo,
      outs,
      filingPeriodStart(vatStretches, 'month')(win),
      asOf
    );
    const ownPayments: Payment[] = [];
    const ownCorrections: Correction[] = [];
    /** Of a document, all that isn't a payment, whosever VAT it is. */
    const corrected = new Map<string, Units>();
    const declares = await savedDeclareByMonth(fyo);
    const vatEntries = await vatEntriesOf(vatDocs, {
      out: outs,
      inputs,
      parts: theirVat.parts,
      isFct,
      isHeld: async (doc) =>
        doc.schemaName === 'JournalEntry' &&
        !!(await heldTaxLines(fyo, doc.name, outs)),
      payPart,
    });
    for (const { doc, fct, net, own, theirs, offset, ...e } of vatEntries) {
      const listed = doc.date >= win;
      if (net > ZERO) {
        if (!listed) continue;
        // A withholding: one FCT obligation, VAT and CIT together.
        const citPart = cit ? netCredit(doc, cit) : ZERO;
        fctItems.push(fctObligation(doc, net, citPart > ZERO ? citPart : ZERO));
        continue;
      }
      corrected.set(`${doc.schemaName}\u0000${doc.name}`, e.correction);
      const { why } = e;
      if (listed && theirs.pay > ZERO) {
        fctPayments.push({ ...ref(doc), amount: theirs.pay });
        fctVatPaid += theirs.pay;
      }
      if (listed && theirs.correction > ZERO) {
        fctCorrections.push({ ...ref(doc), amount: theirs.correction, why });
        fctVatCorrected += theirs.correction;
      }
      if (own.pay > ZERO) {
        ownPayments.push({
          ...ref(doc),
          amount: own.pay,
          ...(offset > ZERO ? { offset } : {}),
        });
        if (!fct && listed && doc.schemaName === 'JournalEntry')
          ownVatPaysUnnamed.set(
            doc.name,
            (ownVatPaysUnnamed.get(doc.name) ?? ZERO) + own.pay
          );
      }
      if (own.correction > ZERO)
        ownCorrections.push({ ...ref(doc), amount: own.correction, why });
    }

    function fctObligation(
      doc: LedgerDoc,
      vat: Units,
      citPart: Units
    ): Obligation {
      const amount = vat + citPart;
      const m = monthOf(doc.date);
      const byMonth = declaredByMonth(declares.periods, m);
      const used = byMonth ? monthDueOn(monthEnd(m)) : paymentDueOn(doc.date);
      return obligation({
        id: `vn-fct-${doc.name}`,
        kind: 'FCT',
        label: `Foreign contractor tax withheld by ${doc.name}`,
        country: 'VN',
        period: { from: doc.date, to: doc.date },
        accounts: [...outs, ...(cit ? [cit] : [])],
        amount,
        currency,
        basis: 'owed',
        method: 'ledgerMovement',
        source: `${doc.name}: 33311 and 3334 credited on a foreign contractor’s payable (as get_fct_return’s ledger reads it)`,
        date: {
          used,
          basis: 'rule',
          source: byMonth
            ? 'declared by month (the owner’s saved choice): the 20th of the next month (Decree 252/2026/NĐ-CP Art. 10(1)-(2))'
            : 'declared for each payment: within 10 days (Circular 89/2026/TT-BTC Art. 30.2(a))',
          note: FCT_DUE_NOTE,
        },
        layer: 1,
        queue: 'vn-fct',
        extra: { vat, cit: citPart },
      });
    }
    // A withholding of the contractor's CIT alone (no VAT line).
    if (cit)
      for (const doc of await ledgerDocs(fyo, [cit], win, asOf)) {
        if (
          vatDocs.some(
            (d) => d.name === doc.name && d.schemaName === doc.schemaName
          )
        )
          continue;
        const c = netCredit(doc, cit);
        if (c > ZERO && (await isFct(doc)))
          fctItems.push(fctObligation(doc, ZERO, c));
      }
    fctItems.sort(
      (a, b) =>
        (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
        a.id.localeCompare(b.id)
    );

    if (!vatStretches.length) {
      ans.issues.push({
        code: 'VAT_FREQUENCY_NOT_SAVED',
        message:
          'The calendar has no VAT in it, neither amounts nor due days: Pacioli doesn’t know whether the company files VAT by the month or by the quarter. Ask the owner, who saves it on the VAT return page.',
      });
      ans.obligations.push(
        obligation({
          id: 'vn-vat',
          kind: 'VAT',
          label: 'VAT (the company’s own)',
          country: 'VN',
          period: null,
          accounts: [...outs, inp],
          amount: null,
          currency,
          basis: 'unknown',
          method: null,
          source: 'get_vat_return',
          date: { used: null, basis: 'none', reason: VAT_UNSAVED },
          layer: 1,
          queue: null,
          reason: VAT_UNSAVED,
          fact: 'vatFrequency: monthly or quarterly (the owner saves it on the VAT return page)',
        })
      );
    } else {
      const items: Obligation[] = [];
      const periods: {
        key: string;
        from: string;
        to: string;
        kind: 'month' | 'quarter';
      }[] = [];
      // Months, or calendar quarters (a saved quarterly stretch starts on
      // one), from the stretch in force in each month of the window.
      for (const p of filingPeriods(
        vatStretches,
        monthOf(win),
        monthOf(asOf)
      )) {
        if (p.months === 1)
          periods.push({
            key: p.from,
            from: `${p.from}-01`,
            to: monthEnd(p.from),
            kind: 'month',
          });
        else {
          const q = quarterOf(p.from);
          periods.push({ key: q, ...quarterSpan(q), kind: 'quarter' });
        }
      }
      if (!vatFreq && vatStretches[0].from > monthOf(win))
        ans.assumptions.push(
          `The VAT filing frequency is saved from ${vatStretches[0].from}: VAT before it is in the opening item, undated.`
        );
      // [22] is the previous period's [43]: its own net, credit negative.
      // undefined: no listed period before; null: its figure is unknown.
      let prevNet: Units | null | undefined;
      // The first listed period's first day. None listed: a saved stretch
      // starts after asOf, so everything to asOf is before it.
      const start =
        periods[0]?.from ??
        new Date(Date.parse(`${asOf}T00:00:00Z`) + 86_400_000)
          .toISOString()
          .slice(0, 10);
      // Issue 298: the return leaves the VAT of the contractors' bills out.
      const byYear = new Map<string, ContractorsInUse | null>();
      const years = [];
      for (let y = 2026; y < Number(start.slice(0, 4)); y++)
        years.push(`${y}-12-31`);
      for (const day of [...years, start, ...periods.map((p) => p.from)]) {
        const year = day.slice(0, 4);
        if (!byYear.has(year))
          byYear.set(year, await savedContractorsInUse(setups, year));
      }
      const inUseOn = (day: string) => byYear.get(day.slice(0, 4)) ?? null;
      const atStart = inUseOn(start);
      const before = atStart
        ? await contractorVatIn(
            fyo,
            atStart,
            outs,
            VAT_RETURN_FORM_FROM,
            dayBefore(start)
          )
        : { vat: ZERO, owed: ZERO };
      /** On 1331 from bills up to now, and no return deducts it. */
      let onlyInBooks = before.vat;
      /** And what entries have taken off 1331 again. */
      const listedBills = [...byYear.values()].some(Boolean)
        ? await billsLeftOut(fyo, setups, VAT_RETURN_FORM_FROM, asOf)
        : [];
      const withheld = await withheldIsDeducted(
        fyo,
        asOf,
        byYear,
        new Map([...terms].map(([party, d]) => [party, d.vatGroup]))
      );
      const { taken, asks, ahead, moves } = await contractorVatOff1331(
        fyo,
        { output: outs, inputs },
        listedBills,
        asOf,
        new Set(
          [...contractors].filter(
            (p) => terms.get(p)?.vatGroup !== 'notSubject'
          )
        ),
        withheld.deducts
      );
      /** Booked on 1331 before it is withheld, or twice. */
      const aheadBefore = (day: string) =>
        sum(ahead.filter((x) => x.date < day).map((x) => x.amount));
      const takenBefore = (day: string) =>
        sum(taken.filter((x) => x.date < day).map((x) => x.amount));
      /** What a return deducts and isn't on 1331, by the entries before a day. */
      const unbookedOn = (day: string) =>
        notBooked(
          moves.filter((x) => x.date < day),
          withheld.from
        ).filter((x) => x.deducted);
      const unbookedBefore = (day: string) =>
        sum(unbookedOn(day).map((x) => x.amount));
      /** On 1331 when a period began, and taken off it again by its entries. */
      const takenBack = (first: string, end: string, deducted: boolean) =>
        sum(
          takenBackIn(
            moves,
            withheld.from,
            { eve: dayBefore(first), end },
            deducted
          ).map((x) => x.amount)
        );
      ans.issues.push(...unnamedVatIssues(asks, money));
      const asked = asksWithAmounts(asks, money);
      // Issue 381: a car's VAT over the limit, by the owner's answers.
      const cars = await carsInCalendar(
        ctx,
        { output: outs, inputs },
        asOf,
        currency !== 'VND'
      );
      ans.issues.push(...cars.issues);
      const records = await filedIn(ctx);
      // Issue 403: declared imports count by their slips, as on the return,
      // not by the day of the entry. In đồng, so not in other books.
      const customs = foreign
        ? null
        : await customsOf(fyo, {
            periodStart: filingPeriodStart(vatStretches, 'month'),
            filed: records.all,
            today: companyTodaySync(fyo),
          });
      const undeclaredFiled = (x: FiledReturn) =>
        importsFiled(x, records) - (customs?.inFiled(x.period) ?? ZERO);
      /** The books' own credit before a day: without that, nor the FCT. */
      const creditBefore = async (day: string) =>
        (await inputVatBefore(fyo, inputs, [], day)) +
        (await balanceBefore(fyo, outs, day)) +
        heldBefore(day) +
        theirVat.before(day) -
        (onlyInBooks - takenBefore(day)) -
        aheadBefore(day) +
        unbookedBefore(day) +
        (customs?.carried(day) ?? ZERO) -
        // Issue 381, in full, paid or not: from here on all VAT that is due is
        // added and all that is paid taken off, a car's part with it. Before
        // the first period it is owed like any VAT that is unpaid by then.
        // The returns of books in another currency are in VND.
        (currency === 'VND' ? cars.off(day) : ZERO);
      const creditAtStart = await creditBefore(start);
      const onlyBefore = before.vat - takenBefore(start);
      const openingNet = -creditAtStart - theirVat.ownBillsBefore(start);
      const openingAsk =
        openingNet > ZERO ? asked.with(openingNet, start) : undefined;
      // Issue 391: what a period takes as [22] is the books' credit the day
      // before, so entries on 1331, such as a refund, count. VAT paid beyond
      // what was due isn't in it, and VAT still unpaid doesn't lower it: with
      // all that was due added, and all that was paid taken off, neither is.
      /** Due since `paidFrom`; null: starts again from the books. */
      let due: Units | null = null;
      let paidFrom = start;
      const carriedInto = async (day: string) => {
        const inBooks = await creditBefore(day);
        const paid = sum(
          [...ownPayments, ...ownCorrections]
            .filter((x) => due !== null && x.date >= paidFrom && x.date < day)
            .map((x) => x.amount)
        );
        if (due === null) {
          due = above(-inBooks);
          paidFrom = day;
        }
        const before = inBooks - paid + due;
        const all = above(before);
        // Issue 403: the return's [22] has VAT paid at customs that no figure
        // here counts yet, but for what tax still unpaid that day takes up.
        const { left } = months.state();
        const imported = months.in22(above(due - paid), all);
        return {
          credit: above(all - (least(above(left), all) - imported)),
          imported,
          lowered: months.lowers(before),
          inBooks: above(inBooks),
        };
      };
      const periodIs = (amount: Units) => {
        due = (due ?? ZERO) + above(amount);
      };
      // Issue 403: VAT paid at customs, which the return leaves out. Decided
      // by month before the payments are allocated (importVatMonths.ts).
      const imports = await importVatOf(fyo, asOf);
      const importsInDong = await dongOf(
        fyo,
        imports?.booked ?? [],
        foreign ? inputs : null
      );
      const inPeriod = (
        parts: ImportVatPart[] | undefined,
        p: { from: string; to: string }
      ) => (parts ?? []).filter((x) => x.date >= p.from && x.date <= p.to);
      const inOpening = !!imports && (await openingHasInputVat(fyo, inputs));
      const importsBackIn = (from: string, to: string) =>
        importsTakenBack(imports?.booked ?? [], from, to, inOpening);
      /**
       * A [22] without the VAT on imports that the period's entries take back:
       * as the return, all of it up to the credit, also what an earlier return
       * had. That part is more than was in no figure (`lowered`).
       */
      const withoutBack = (
        p: { from: string },
        to: string,
        imported: Units,
        credit: Units
      ) =>
        // Of the rest that is in no figure, a month open at the highest amount
        // can have used up some: so that counts as on an earlier return.
        creditAfter(
          importsBackIn(p.from, to),
          { imported, left: imported },
          credit
        );
      const paidDong = foreign
        ? await dongFigures(fyo, imports ? ownPayments : [])
        : null;
      const exact = [];
      for (const x of imports ? ownPayments : []) {
        const dong = await paidDong?.part(x, [...outs, ...inputs], x.amount);
        if (!foreign) exact.push({ ...x, within: DONG });
        else if (dong)
          exact.push({
            date: x.date,
            amount: dong.vnd,
            within: dong.within > DONG ? dong.within : DONG,
          });
      }
      const months = new ImportVatMonths(
        exact.sort((a, b) => a.date.localeCompare(b.date)),
        'highest'
      );
      /** Nothing by the return, and still a tax by another figure. */
      const toSay = (m: {
        added: Units;
        without: Units;
        addedCareful: Units;
      }) => m.added > ZERO || m.without > ZERO || m.addedCareful > ZERO;
      type Span = { key: string; from: string; to: string };
      const itemOf = new Map<string, Obligation>();
      /** The VAT on imports of a period whose return is in the form of 2026. */
      const importsOf = (p: Span) =>
        imports && p.from >= VAT_RETURN_FORM_FROM
          ? {
              key: p.key,
              to: p.to,
              booked: importsInDong.sum(inPeriod(imports.booked, p)),
              deductible: importsInDong.sum(inPeriod(imports.deductible, p)),
              unpaid: importsInDong.sum(imports.unpaidOn(p.to)),
              unpaidBefore: importsInDong.sum(
                imports.unpaidOn(p.to).filter((x) => x.date < p.from)
              ),
              back: importsBackIn(p.from, p.to),
              careful: {
                deductible: importsInDong.sum(
                  inPeriod(imports.careful.deductible, p)
                ),
                unpaid: importsInDong.sum(imports.careful.unpaidOn(p.to)),
              },
            }
          : null;
      /** A period's figures; what a payment decides is due from then on. */
      const withImports = (
        p: Span,
        shown: Units | null,
        in22: Units,
        lowered = ZERO
      ) => {
        const facts = importsOf(p);
        if (!facts) return null;
        const was = new Map(months.months.map((m) => [m, m.figure]));
        const month = months.add({
          ...facts,
          shown,
          in22,
          lowered: foreign ? ZERO : lowered,
        });
        was.set(month, shown);
        if (due !== null)
          for (const [m, before] of was)
            due += above(m.figure ?? ZERO) - above(before ?? ZERO);
        return month;
      };
      // Issue 293: purchases not paid by bank, by period; in no amount.
      const byBank = await vatNotByBankIn(
        fyo,
        periods.map((p) => p.key),
        asOf
      );
      // As the return has them, without the contractors' bills.
      const bankLists = await Promise.all(
        periods.map((p, k) => {
          const by = inUseOn(p.from);
          return by
            ? bankListWithout(byBank[k], by, setups, p.kind)
            : byBank[k];
        })
      );
      ans.notByBank = periods.flatMap((p, k) => {
        const v = bankLists[k];
        const rows = v
          ? [
              ...v.off.rows,
              ...v.back.rows,
              ...v.toCheck,
              ...(v.inTime?.rows ?? []),
            ]
          : [];
        const unnamed = v?.namesNoBill?.length ?? 0;
        return v && rows.length + unnamed
          ? [
              {
                period: p.key,
                bills: new Set(rows.map((r) => r.bill)).size,
                off: v.off.total,
                back: v.back.total,
                toCheck: new Set(v.toCheck.map((r) => r.bill)).size,
                ...(unnamed ? { namesNoBill: unnamed } : {}),
                ...(v.inTime
                  ? {
                      inTime: {
                        late: v.inTime.late,
                        soon: v.inTime.soon,
                        total: v.inTime.total,
                        payBy: v.inTime.payBy,
                      },
                    }
                  : {}),
              },
            ]
          : [];
      });
      const refunds = await vatRefunds(
        fyo,
        { output: outs, inputs },
        contractors,
        listedBills
      );
      /** What each listed period took as its credit, and its item. */
      const creditsInto: Units[] = [];
      // Issue 393: on books in another currency, the last return's own credit
      // in đồng. undefined: no return before; null: its figure is unknown.
      let dongNet: Units | null | undefined;
      // What took VAT off the credit that still goes on, in no known đồng.
      let notCounted: string[] = [];
      const refundsInDong = foreign
        ? await dongFigures(fyo, refunds.map(journal))
        : null;
      /** Issue 455: the first open return for which a notice names something. */
      let namedFirst: { period: string; named: NamedFor[] } | null = null;
      /** By that one and by every open return since. */
      const namedSoFar: NamedFor[] = [];
      const carried: { item: Obligation; credit: Units; to: string }[] = [];
      // Issue 403: from a return on that the owner recorded as filed, [22] is
      // [43] of the return before, no more the books' credit.
      // Issue 455: that goes for a day before the filing too, such as the last
      // of the month for the board: what was filed is what is to pay.
      const filed = filedFor(records, asOf);
      // Issue 455: a period that still ran on that day has what was stated.
      const reading = await readingAsOf(ctx, { ...records, all: filed });
      ans.issues.push(...leftOutIssues(records.leftOut));
      // Issue 427: VAT on sales that is in no amount here, by period.
      const periodStart = filingPeriodStart(vatStretches, 'month');
      const belowIn = filedBelowOf(fyo, {
        filed: { ...records, all: filed },
        ...{ outputs: outs, inputs, held: allHeld },
        isOld: async (x) =>
          (await oldBelowOf(ctx, periods[0].kind)).includes(x.from),
      });
      if (!foreign && periods.length) {
        const by = {
          filed: { ...records, all: filed },
          ...{ inputs, below33311: belowIn },
        };
        const until = dayAfter(asOf);
        const unclear = await unclearBelow(
          fyo,
          {
            ...by,
            ...{ outputs: outs, held: allHeld, periodStart },
            old: await oldBelowOf(ctx, periods[0].kind),
            formFrom: VAT_RETURN_FORM_FROM,
          },
          until
        );
        const late = await maybeLate(
          fyo,
          { ...by, output: outs, periodStart },
          until
        );
        unclear.vat.push(...late);
        unclear.vat.sort((a, b) => a.period.localeCompare(b.period));
        ans.issues.push(...unclearIssues(unclear));
      }
      const notRead: { period: string; account: string; vat: string }[] = [];
      for (const p of foreign ? [] : periods) {
        const record = filed.find((x) => x.period === p.key);
        const had = record
          ? await namedInFiled(
              fyo,
              record,
              await belowIn(record, record.last),
              { outputs: outs, inputs }
            )
          : [];
        for (const x of await salesVatElsewhere(
          fyo,
          { from: p.from, to: p.to <= asOf ? p.to : asOf },
          new Set([...outs, ...inputs])
        )) {
          const by = had.find((h) => h.account === x.account)?.vat ?? ZERO;
          if (x.vat !== by)
            notRead.push({
              period: p.key,
              account: x.account,
              vat: formatUnits(x.vat - by),
            });
        }
      }
      // Its balance can be zero again, after a credit note or an entry.
      if (notRead.length && !elsewhere.length)
        putElsewhere([...new Set(notRead.map((x) => x.account))]);
      const row = ans.obligations.find((o) => o.id === 'vn-vat-elsewhere');
      const words = ans.issues.find((i) => i.code === 'TAX_ON_OTHER_ACCOUNTS');
      if (row && words && notRead.length) {
        const by = `By the sales of each period, this is in none of the amounts here: ${notRead
          .map((x) => `${x.vat} in ${x.period} on ${x.account}`)
          .join('; ')}.`;
        row.extra = { ...row.extra, notCounted: notRead };
        row.fact = `${row.fact ?? ''}: ${notRead
          .map((x) => `${x.vat} of VAT on sales in ${x.period}`)
          .join(', ')}`;
        Object.assign(words, {
          notCounted: notRead,
          message: `${String(
            words.message
          )} ${by} If it is VAT on sales, that much more is due for the period, or less is carried forward; an amount below zero, for credit notes, is the other way round.`,
        });
      }
      /** [22] of the next return by the returns; null: by the books. */
      let chain: Units | null = null;
      const numbers = await vatNumbersGiven(fyo);
      // Issue 419: before the first return that is known here, a listed period
      // has no figure. What was paid by then is for those, or can be: it must
      // not settle the later ones. So these count what comes after the first
      // period that has a figure.
      let noFigureBefore = false;
      let inGap = false;
      /** The first period with a figure after each gap. */
      const restarts: Span[] = [];
      let paidEarlier = false;
      // Issue 427: [22] is known only from the return before, where an old one
      // may lack VAT below 33311. So there can be a gap at any time.
      const old427 =
        foreign || numbers || outs.length < 2 || !periods.length
          ? []
          : await oldBelowOf(ctx, periods[periods.length - 1].kind);
      /** Which return is to be recorded first, by the period that needs it. */
      const toRecord = new Map<string, ReturnToRecord>();
      for (const p of periods)
        if (
          old427.some((from) => from < p.from) &&
          !filed.some((x) => x.to === dayBefore(p.from))
        ) {
          const its = await creditAfterOld(reading, p.kind, p.from);
          if ('ask' in its) toRecord.set(p.key, its);
        }
      const needsRecord = (p: Span) => toRecord.has(p.key);
      const isGap = (p: Span) =>
        needsRecord(p) &&
        !(p.to <= asOf && filed.some((x) => x.period === p.key));
      /** The last period that is over, or else the one that runs. */
      const askedAt =
        [...periods].reverse().find((p) => p.to <= asOf) ?? periods[0];
      let tail = periods.length;
      while (tail > 0 && isGap(periods[tail - 1])) tail--;
      const asked427 =
        periods
          .slice(tail)
          .filter((p) => p.to <= asOf)
          .pop() ?? periods[tail];
      /** The name of the period before one. */
      const periodBefore = (p: { kind: 'month' | 'quarter'; from: string }) => {
        const startOf = filingPeriodStart(vatStretches, p.kind);
        return periodAt(startOf(dayBefore(p.from)), startOf).key;
      };
      /** The return just before is recorded: its [43] is without refunds. */
      let straight = false;
      /** Asked for in [42] of recorded returns, and not booked yet. */
      let asked42 = ZERO;
      /** Owed here by recorded returns, and not by the books. */
      let notAsBooks = ZERO;
      /**
       * Issue 455: what the owner stated, beyond the books: the tax by it, and
       * of the credit only what goes on to the next return, or is the last.
       */
      let byStated = ZERO;
      let creditStated = ZERO;
      const follow = (x: FiledReturn) => {
        const v43 = lineOr0(x.first, '43');
        if (!foreign) chain = v43;
        else dongNet = -v43;
        straight = true;
        asked42 += lineOr0(x.first, '42');
        return v43;
      };
      /** A refund that no recorded return asks for, and that is in a credit. */
      const notAsked = (p: Span, vat: Units) => {
        if (vat > ZERO)
          ans.issues.push({
            code: 'REFUND_NOT_ON_RECORD',
            period: p.key,
            amount: formatUnits(vat),
            message: `An entry took ${formatUnits(
              vat
            )} đồng of VAT off 1331 in ${
              p.key
            }, such as a refund, and no return recorded as filed asks for it in [42]. The figures here stay as filed, without it. The Human checks with the accountant: if it was asked for on a filed return, that record is corrected on the VAT return page.`,
          });
      };
      /**
       * Of a refund booked in a period, what its [22] doesn't have to give any
       * more: asked for in [42] of a recorded return; or on none, and then
       * [22] stays as filed, unless more was refunded than it has.
       */
      const outOf22 = (p: Span, refund: Units, credit: Units) => {
        const asked = least(above(refund), asked42);
        const rest = above(refund) - asked;
        const kept = straight && rest <= credit ? rest : ZERO;
        asked42 -= asked;
        notAsBooks -= asked + kept;
        notAsked(p, kept);
        return asked + kept;
      };
      const differsBy = new Map<string, { message: string }[]>();
      /** Issue 427: what a filed return is without, as its own page says it. */
      interface MissingBelow {
        toPay?: string;
        in37?: string;
        /** Nobody can tell yet: the owner says it of each sale. */
        asks?: { vat: string; without: string };
      }
      const missingIn = (
        ret: Record<string, unknown>,
        period: string
      ): MissingBelow | undefined => {
        const its = (
          (ret.issues ?? []) as {
            code: string;
            periods?: {
              period: string;
              below33311?: { toPay: string; in37: string };
              asks33311?: { vat: string; without: string };
            }[];
          }[]
        )
          .filter((i) => i.code === 'FILED_LATER')
          .flatMap((i) => i.periods ?? [])
          .find((x) => x.period === period);
        return its?.asks33311 ? { asks: its.asks33311 } : its?.below33311;
      };
      /** A recorded period owes what was filed; `own`: what it would be here. */
      const putFiled = (
        p: Span,
        x: FiledReturn,
        /** As it would be here. */
        own: {
          amount: Units | null;
          in22: Units;
          lowered: Units;
          /** Issue 427: what a supplementary return has to pay, and [37]. */
          below?: MissingBelow;
        },
        /** What was refunded in it, and that beyond its [22]. */
        refund: Units,
        beyond: Units,
        base: Pick<
          Parameters<typeof obligation>[0],
          | 'kind'
          | 'country'
          | 'period'
          | 'accounts'
          | 'layer'
          | 'queue'
          | 'date'
        >
      ) => {
        const facts = importsOf(p);
        const freed = facts
          ? months.addFiled(
              { ...facts, amount: filedAmount(x), claimed: undeclaredFiled(x) },
              { ...own, shown: own.amount }
            )
          : ZERO;
        const v43 = follow(x);
        // On no return: it is to pay back, beside what was filed.
        const back = v43 > ZERO ? ZERO : beyond;
        notAsked(p, refund - back);
        const amount = filedAmount(x) + back;
        const net = lineOr0(x.last, '40') - v43 + back;
        // Slips that it has of an earlier period: in the books, and not in what
        // this return would be here.
        const later = customs?.later(x.period) ?? ZERO;
        if (own.amount !== null) notAsBooks += net - own.amount - freed + later;
        prevNet = v43 > ZERO ? -v43 : net;
        const differs = differsBy.get(x.period) ?? [];
        const toPay = u(own.below?.toPay);
        const in37 = u(own.below?.in37);
        if (toPay > ZERO) {
          notAsBooks -= toPay;
          items.push(
            obligation({
              ...base,
              currency: 'VND',
              id: `vn-vat-${p.key}-supplementary`,
              label: `VAT ${p.key}, missing from the return`,
              amount: toPay,
              unfiled: toPay,
              basis: 'owed',
              method: 'filedReturn',
              source: `get_vat_return ${p.key}, FILED_LATER: VAT on sales on accounts below 33311 that the return filed for ${p.key} is without`,
              extra: {
                ask: [
                  `The return filed for ${
                    p.key
                  } is without VAT on sales on accounts below 33311, which older versions of Pacioli left out. ${money(
                    toPay
                  )} of it is still to pay, on a supplementary return for ${
                    p.key
                  }, with interest for each day: ask the accountant soon.`,
                  PAID_FOR_WHICH,
                ],
              },
            })
          );
        }
        if (own.below?.asks)
          items.push(
            obligation({
              ...base,
              currency: 'VND',
              id: `vn-vat-${p.key}-supplementary`,
              label: `VAT ${p.key}, maybe missing from the return`,
              amount: null,
              basis: 'unknown',
              method: null,
              source: `get_vat_return ${p.key}, FILED_LATER`,
              code: 'SALES_VAT_MAYBE_NOT_FILED',
              reason: `the books have ${own.below.asks.vat} of VAT on sales on accounts below 33311 for ${p.key}, and the return recorded as filed differs from Pacioli’s by ${own.below.asks.without} without it, so nobody can tell from the record how much of it was on that return`,
              fact: `which of these sales were on the return for ${p.key}: the Human looks at the return as filed, and says it for each of them on the VAT return page. If tax is missing, interest runs for each day`,
            })
          );
        if (in37 > ZERO)
          ans.issues.push({
            code: 'FILED_CREDIT_TOO_HIGH',
            period: p.key,
            amount: formatUnits(in37),
            message: `The credit on the return filed for ${
              p.key
            } was ${formatUnits(
              in37
            )} đồng too high: it is without VAT on sales on accounts below 33311, which older versions of Pacioli left out. The figures here stay as filed. The Human asks the accountant soon about a supplementary return for ${
              p.key
            } and [37] of the return for the period in which this was found.`,
          });
        if (amount === ZERO && !differs.length) return;
        const item = obligation({
          ...base,
          currency: 'VND',
          id: `vn-vat-${p.key}`,
          label: `VAT ${p.key}`,
          amount,
          basis: 'owed',
          method: 'filedReturn',
          source: `the return for ${p.key} as the owner recorded it, filed on ${
            x.last.filedOn
          } [${filedAmount(x) > ZERO ? '40' : '43'}]${
            back > ZERO
              ? `; and ${money(
                  back
                )} to pay back: VAT that an entry took off 1331 in this period, such as a refund, beyond the credit before it`
              : ''
          }`,
          extra: {
            filed: filedSaid(x),
            ...(differs.length ? { ask: differs.map((i) => i.message) } : {}),
          },
        });
        items.push(item);
      };
      for (const x of filed)
        if (periods.some((p) => p.key === x.period))
          differsBy.set(
            x.period,
            await differsOf(ctx, { ...records, all: filed }, x)
          );
      const eve = filed.find((x) => x.to === dayBefore(start));
      if (eve && periods.length)
        notAsBooks += above(creditAtStart) - follow(eve);
      // Issue 419: "none was filed yet", and the books have VAT before the
      // first return, or before the earliest recorded one: from that one on
      // each period is named by itself. Due since the first of them.
      const said = foreign ? null : numbers?.firstReturnFrom ?? null;
      const first =
        said && filed.reduce((a, x) => (x.from < a ? x.from : a), said);
      const early = first
        ? await vatBeforeFirst(fyo, [...outs, ...inputs], first)
        : null;
      if (first && early) {
        const until = dayBefore(first);
        const month = monthOf(early.from);
        const quarter =
          (stretchAt(vatStretches, month) ?? vatStretches[0]).months !== 1;
        const due = await returnDeadline(
          fyo,
          quarter ? 'quarter' : 'month',
          quarter ? quarterSpan(quarterOf(month)).to : monthEnd(month)
        );
        ans.obligations.push(
          obligation({
            kind: 'VAT',
            country: 'VN',
            period: { from: early.from, to: until },
            accounts: [...outs, inp],
            currency,
            layer: 1,
            queue: 'vn-vat-before-first',
            id: 'vn-vat-before-first',
            label: `VAT before ${first}`,
            amount: null,
            basis: 'unknown',
            method: null,
            source: 'give_vat_account_numbers',
            date: ruleDate(due, BEFORE_THE_RULE),
            code: 'VAT_BEFORE_FIRST_RETURN',
            reason: `${
              first === said
                ? `the owner said that no VAT return was filed before the one from ${first}`
                : `no VAT return is recorded as filed before the one from ${first}`
            }, and the books have VAT before it: ${early.sales} on sales, ${
              early.purchases
            } on purchases. A return is due for each of those periods too, also without tax to pay. Tax can be missing, and interest runs for each day`,
            fact: 'whether returns were filed for those periods: the Human asks the accountant soon, and records what was filed on the VAT return page',
          })
        );
      }
      /** Issue 482: when the return's documents can be of the other method. */
      const changes = await deductionChanges(fyo);
      /** What the notices of a return can change in the credit after it. */
      let flagged: (Carried & { to: string }) | null = null;
      const flaggedBefore = (p: Span) =>
        flagged?.to === dayBefore(p.from) ? flagged : null;
      /** Of a period that still runs: its amount is from the books. */
      const noticesSoFar = async (p: Span) => {
        const isOut = async (day: string) =>
          !!(await whoCannotDeductOn(fyo, day));
        if ((await isOut(p.from)) && (await isOut(p.to))) return null;
        let ret: ReturnRead = {};
        const isStatedElsewhere = [...(await statedIn(ctx)).keys()].some(
          (key) => {
            const its = key.includes('Q')
              ? quarterSpan(key)
              : { from: `${key}-01`, to: monthEnd(key) };
            return key !== p.key && its.from <= p.to && its.to >= p.from;
          }
        );
        if (changeNear(p, changes) || isStatedElsewhere)
          try {
            ret = (await pageNow(reading, p.key)) as ReturnRead;
          } catch (e) {
            if (!refusalCode(e)) throw e;
          }
        return returnNotices(
          p,
          {
            ...ret,
            // The books have the VAT of a sale that the return leaves out.
            issues: ret.issues?.filter(
              (i) => i.code === 'STATED_FOR_OTHER_PERIOD'
            ),
          },
          { currency, changes, carried: flaggedBefore(p) }
        );
      };
      /** The last days of those without an amount, and without an item. */
      const unknown427: string[] = [];
      for (const p of periods) {
        const record = filed.find((x) => x.period === p.key);
        const ended = p.to <= asOf;
        const by = p.from < VAT_RETURN_FORM_FROM ? null : inUseOn(p.from);
        const theirs = by
          ? await contractorVatIn(fyo, by, outs, p.from, ended ? p.to : asOf)
          : { vat: ZERO, owed: ZERO };
        const leftOut = theirs.vat - theirs.owed;
        const base = {
          kind: 'VAT',
          country: 'VN',
          period: { from: p.from, to: p.to },
          accounts: [...outs, inp],
          currency,
          layer: 1 as const,
          queue: 'vn-vat',
        };
        const date = ruleDate(await returnDeadline(fyo, p.kind, p.to));
        const isFirst = !!numbers && isFirstReturn(numbers, p.from, filed);
        if (
          inGap &&
          !isGap(p) &&
          (chain !== null ||
            isFirst ||
            (record && ended && p.from >= VAT_RETURN_FORM_FROM))
        ) {
          restarts.push(p);
          inGap = false;
        }
        // Issue 419: [22] by the returns only, and none is recorded yet.
        if ((numbers && !foreign && chain === null) || needsRecord(p)) {
          if (isFirst) chain = ZERO;
          else if (record && ended) {
            due = null;
            // Only [43] is recorded of one before the form of July 2026.
            if (p.from < VAT_RETURN_FORM_FROM) noFigureBefore = inGap = true;
            if (p.from >= VAT_RETURN_FORM_FROM)
              putFiled(
                p,
                record,
                {
                  ...{ amount: null, in22: ZERO, lowered: ZERO },
                  // Its [22] isn't known, and still it can be without some.
                  ...(needsRecord(p)
                    ? {
                        below: missingIn(
                          (await getVatReturnTool.run(ctx, {
                            period: p.key,
                          } as never)) as Record<string, unknown>,
                          p.key
                        ),
                      }
                    : {}),
                },
                ZERO,
                ZERO,
                { ...base, date }
              );
            else {
              const v43 = follow(record);
              prevNet = v43 > ZERO ? -v43 : null;
            }
            continue;
          } else {
            noFigureBefore = inGap = true;
            prevNet = null;
            due = null;
            chain = null;
            straight = false;
            // One answer does for all periods, so it is asked for once. None is
            // needed for those before the first return.
            if (p !== asked427 && !numbers) {
              unknown427.push(p.to);
              continue;
            }
            if (
              numbers &&
              (p !== askedAt || p.from < (numbers.firstReturnFrom ?? ''))
            )
              continue;
            withImports(p, null, ZERO);
            asked.again();
            const direct = await whoCannotDeductOn(fyo, dayBefore(p.from));
            const { ask, more = 0 } = toRecord.get(p.key) ?? {};
            const last = ask ?? periodBefore(p);
            const whyNot = numbers
              ? 'the accounts for VAT got their numbers late'
              : "the books have VAT on accounts below 33311 from before this version, which counts it, and don't say whether the returns filed then had it";
            items.push(
              obligation({
                ...base,
                id: `vn-vat-${p.key}`,
                label: `VAT ${p.key}`,
                amount: null,
                basis: 'unknown',
                method: null,
                source: 'get_vat_return',
                date,
                code: 'CREDIT_BEFORE_NOT_KNOWN',
                ...(direct
                  ? {
                      reason: `${whyNot}, and the company wasn't on the deduction method in the period before ${p.key}, so no return gives its [22]`,
                      fact: `[22] of the return for ${p.key}, from the accountant: usually it is 0`,
                    }
                  : {
                      reason: numbers
                        ? `${whyNot}, and no return before ${p.key} is recorded as filed, so its [22] isn't known`
                        : `${whyNot}. The credit goes by that, so [22] of ${p.key} isn't known. The return for ${last} is to be recorded`,
                      fact: numbers
                        ? 'the last VAT return that was filed, with its [43]: the Human records it on the VAT return page'
                        : `the VAT return filed for ${last}, with its [43]: the Human records it on the VAT return page${
                            more ? `, then ${more} more that it asks for` : ''
                          }`,
                    }),
              })
            );
            continue;
          }
        }
        if (p.from < VAT_RETURN_FORM_FROM || !ended) {
          // Before the 2026-07 form, or still running: the ledger.
          const to = ended ? p.to : asOf;
          const tie = await ledgerTie(
            fyo,
            outs,
            inputs,
            p.from,
            to,
            { output: ZERO, input: ZERO },
            contractors,
            null,
            [],
            cars.names
          );
          // Not the balance alone: a payment beyond what was owed is in it,
          // and is allocated to this period as well (#235 round 4).
          const into = await carriedInto(p.from);
          const taken =
            chain === null
              ? withoutBack(p, to, into.imported, into.credit)
              : AS_FILED;
          const byChain = chain !== null;
          const v22 = chain ?? above(into.credit - taken.off);
          // Issue 403: the return of a period still running leaves it out.
          const atCustoms = ended
            ? ZERO
            : sum(
                inPeriod(imports?.booked, { from: p.from, to }).map(
                  (x) => x.amount
                )
              );
          creditsInto.push(foreign ? above(-(dongNet ?? ZERO)) : v22);
          // Held VAT: the held rows' movement (an invoice's VAT on
          // its date; a release moves it to 33311, netting to nothing).
          const heldNet = -heldIn(p.from, to);
          // What was taken off 33311 but not paid is a correction of its own,
          // allocated below: not off the month's VAT as well.
          const apart = sum(
            tie.differences.map(
              (d) =>
                corrected.get(
                  `${String(d.schemaName)}\u0000${String(d.name)}`
                ) ?? ZERO
            )
          );
          // The tie leaves out a refund that came in as money: it isn't the
          // period's input VAT, but the credit is lower by it.
          const refunded = sum(
            tie.settlementsLeftOut
              .filter((x) => x.kind === 'refund')
              .map((x) => -u(x.inputVat))
          );
          const refund =
            refunded - (chain === null ? ZERO : outOf22(p, refunded, chain));
          // Declared ones: off by the entry, on by the slips so far.
          const declared = customs
            ? sum([...customs.onBooks(p.from, to).values()]) -
              sum(
                customs
                  .on(p.from, p.to)
                  .slips.filter((s) => s.day <= to)
                  .map((s) => s.vat)
              )
            : ZERO;
          const amount =
            u(tie.outputVat.ledger) -
            u(tie.inputVat.ledger) +
            atCustoms +
            declared +
            refund +
            apart +
            heldNet +
            leftOut -
            (takenBefore(dayAfter(to)) - takenBefore(p.from)) +
            (aheadBefore(dayAfter(to)) - aheadBefore(p.from)) -
            v22 +
            notByThisPeriod(moves, withheld.from, {
              eve: dayBefore(p.from),
              end: to,
            }) +
            (currency === 'VND'
              ? cars.counted('25', p.from, p.to) +
                cars.counted('37', p.from, p.to)
              : ZERO);
          // Issue 381: a car's part is in đồng, and this amount isn't.
          const carsHere =
            currency === 'VND'
              ? ZERO
              : cars.counted('25', p.from, p.to) +
                cars.counted('37', p.from, p.to);
          if (carsHere !== ZERO)
            ans.issues.push({
              code: 'CAR_LIMIT_NOT_COUNTED',
              amount: formatUnits(carsHere),
              period: p.key,
              message: `The VAT of ${
                p.key
              } so far is in ${currency}, from the ledger, and is without ${formatUnits(
                carsHere
              )} đồng of VAT on cars that can't be deducted. get_vat_return for ${
                p.key
              } has it.`,
            });
          onlyInBooks += theirs.vat;
          // Its [22] is from the books again, without what the owner stated.
          if (!byChain) creditStated = ZERO;
          prevNet = amount;
          periodIs(amount);
          straight = false;
          if (chain !== null) chain = above(-amount);
          if (record && ended) {
            // Before the form of July 2026: only its [43] is recorded.
            const v43 = follow(record);
            if (!foreign) notAsBooks += above(-amount) - v43;
            prevNet = v43 > ZERO ? -v43 : above(amount);
          }
          // In the books' currency here: only đồng can be compared.
          const month =
            foreign || ended
              ? null
              : withImports(
                  p,
                  amount,
                  taken.imported,
                  byChain ? ZERO : into.lowered + taken.lowered
                );
          const notices = ended ? null : await noticesSoFar(p);
          // With nothing so far, what a return can miss is said once it is over.
          if (amount === ZERO && !notices?.flags && !(month && toSay(month)))
            continue;
          items.push(
            obligation({
              ...base,
              id: `vn-vat-${p.key}`,
              label: `VAT ${p.key}${ended ? '' : ' so far'}`,
              amount,
              basis: ended ? 'owed' : 'accruing',
              method: 'ledgerMovement',
              source: `33311 less 1331, ${
                p.from
              } to ${to}, by get_vat_return’s ledger classification (offsets, payments and FCT withholdings out), less [22] ${
                v22 > ZERO ? `(${money(v22)})` : '(0)'
              }${
                theirs.vat !== ZERO || theirs.owed !== ZERO
                  ? `, without the VAT on foreign contractors’ bills (${money(
                      theirs.vat
                    )} on 1331, ${money(
                      theirs.owed
                    )} on 33311), which the return leaves out; ${UNLESS_TAKEN_OFF}`
                  : ''
              }${cars.why(p.from, p.to)}`,
              date,
              ...(notices ? { toReview: reviewOf(p.key, notices) } : {}),
              extra: {
                ...(ended ? {} : { soFar: true, to }),
                ...withAsks(asked.with(amount, dayAfter(to)), [
                  ...(notices?.sentences ?? []).map((x) => x.en),
                  ...(byChain || foreign
                    ? []
                    : await statedBeforeOn(reading, p.key)),
                ]),
              },
            })
          );
          itemOf.set(p.key, items[items.length - 1]);
          carried.push({
            item: items[items.length - 1],
            credit: v22,
            to: p.to,
          });
          continue;
        }
        // The books' [22] would take that VAT in: the last [43] is known here
        // (as the return's CONTRACTOR_VAT_IN_22 advises), or it is taken off.
        let last43: string | null = null;
        // Issue 390: nor does the return read the entries as at `asOf`.
        const on1331 = onlyInBooks - takenBefore(p.from);
        const theirsIn22 =
          on1331 !== ZERO || theirVat.any || aheadBefore(p.from) !== ZERO;
        const {
          credit: carriedIn,
          inBooks,
          imported,
          lowered,
        } = await carriedInto(p.from);
        // As the return: not what an entry of this period says was never there.
        const atFirst = above(carriedIn - takenBack(p.from, p.to, false));
        // Booked in this period, a refund was asked for on an earlier return,
        // so this one can't take it off. The return doesn't read the entry:
        // what the credit doesn't cover any more is to pay.
        const back = refunds.filter((x) => x.date >= p.from && x.date <= p.to);
        const refundDong = refundsInDong
          ? await Promise.all(
              back.map((x) => refundsInDong.part(journal(x), inputs, x.amount))
            )
          : [];
        // Issue 403: VAT on imports that goes back against 33312 is no refund.
        // It was in no return's figure, only in the [22] that took it along.
        const importsBack = above(
          -importsInDong.sum(
            inPeriod(imports?.booked, p).filter(
              (x) => x.amount < ZERO && back.some((r) => r.name === x.entry)
            )
          )
        );
        const taken =
          chain === null
            ? withoutBack(p, p.to, imported, foreign ? ZERO : atFirst)
            : AS_FILED;
        const refunded = above(
          sum(
            back.map((x, k) =>
              // One with no đồng figure: the return below refuses, or asks.
              foreign
                ? (refundDong[k]?.vnd ?? ZERO) * (x.amount < ZERO ? -1n : 1n)
                : x.amount
            )
          ) - importsBack
        );
        /** The last return's credit; in đồng, where it is known. */
        const byReturns = foreign || chain !== null;
        if (byReturns) byStated += creditStated;
        creditStated = ZERO;
        const before22 = foreign
          ? above(-(dongNet ?? ZERO))
          : chain ?? above(atFirst - taken.off);
        const refund = refunded - outOf22(p, refunded, before22);
        creditsInto.push(before22);
        const credit = above(before22 - refund);
        const beyondCredit = above(refund - before22);
        if (
          foreign
            ? credit > ZERO
            : theirsIn22 ||
              byReturns ||
              credit !== inBooks ||
              // The return takes that off the books' credit itself: equal here
              // is chance, as with the same amount of tax unpaid.
              taken.off > ZERO ||
              cars.any
        )
          last43 = money(credit);
        const in37 = cars.counted('37', p.from, p.to);
        let ret: Record<string, unknown> | null = null;
        try {
          // Nobody has stated it here, and the tax is due all the same.
          // The owner's own [37] has all of it (issue 455): the return reads it.
          const car =
            in37 > ZERO &&
            statedFor((await statedIn(ctx)).get(p.key), '37') === null
              ? { adjustmentDown: formatUnits(in37) }
              : null;
          const its = record ? await besideFiled(ctx, p.key) : reading;
          ret = (await (last43 === null && !car
            ? pageNow(its, p.key)
            : getVatReturnTool.run(its, {
                period: p.key,
                ...(last43 === null ? {} : { carriedForwardIn: last43 }),
                ...car,
              } as never))) as Record<string, unknown>;
        } catch (e) {
          const code = refusalCode(e);
          if (!code) throw e;
          if (record) {
            due = null;
            putFiled(
              p,
              record,
              { amount: null, in22: ZERO, lowered: ZERO },
              refund,
              beyondCredit,
              { ...base, date }
            );
            continue;
          }
          prevNet = null;
          chain = null;
          straight = false;
          dongNet = null;
          due = null;
          withImports(p, null, ZERO);
          asked.again();
          items.push(
            obligation({
              ...base,
              id: `vn-vat-${p.key}`,
              label: `VAT ${p.key}`,
              currency: 'VND',
              amount: null,
              basis: 'unknown',
              method: null,
              source: 'get_vat_return',
              date,
              code,
              ...refusedWords(e, 'get_vat_return', p.key),
            })
          );
          continue;
        }
        const ind = Object.fromEntries(
          ((ret.indicators ?? []) as { id: string; value: unknown }[]).map(
            (i) => [i.id, i.value]
          )
        );
        const v40 = u(ind['40']);
        const v43 = u(ind['43']);
        const amount =
          (v40 > ZERO ? v40 : v43 > ZERO ? -v43 : ZERO) + beyondCredit;
        onlyInBooks += theirs.vat;
        const importsIn = {
          in22: foreign ? ZERO : least(taken.imported, credit),
          lowered: chain === null ? lowered + taken.lowered : ZERO,
        };
        if (record) {
          const below = missingIn(ret, p.key);
          putFiled(
            p,
            record,
            { amount, ...importsIn, below },
            refund,
            beyondCredit,
            { ...base, date }
          );
          continue;
        }
        // Nor is a period known without its credit from before in đồng.
        const inDollars =
          foreign && dongNet === undefined && atFirst !== ZERO
            ? creditInBooks(money(atFirst), currency)
            : foreign && dongNet === null
            ? CREDIT_NOT_KNOWN
            : null;
        const lost = foreign
          ? [
              ...(credit > ZERO ? notCounted : []),
              ...back.filter((_, k) => !refundDong[k]).map((x) => x.name),
            ]
          : [];
        notCounted = lost;
        // Issue 393: VAT an entry adds, in no return.
        const added = foreign
          ? (
              (
                ret.ledger as {
                  differences?: {
                    name: string;
                    outputVat: string;
                    payableParties?: string[];
                  }[];
                }
              ).differences ?? []
            ).filter((d) => !d.payableParties && u(d.outputVat) > ZERO)
          : [];
        // Issue 455: named only, never counted here. A car's part is in it.
        // Only what the return's own page names. It isn't given [22] from the
        // books, and then it asks for that, not for [38].
        const isOnPage = ({ code }: { code: string }) =>
          !code.startsWith('CAR_LIMIT') &&
          (byReturns || code !== 'IMPORT_VAT_IN_22');
        const namedHere = namedLines(
          ((ret.issues ?? []) as { code: string }[]).filter(isOnPage)
        );
        // Issue 455: what the owner stated is in the amount, and said beside it.
        const own = (ret.choices ?? {}) as Record<string, StatedChoice>;
        const byOwner = { 37: own.adjustmentDown, 38: own.adjustmentUp };
        const ownLine = (line: 37 | 38) =>
          byOwner[line]?.from === 'saved' ? u(byOwner[line]?.value) : null;
        const saidOwn = (['37', '38'] as const).flatMap((line) =>
          statedAsks(line, byOwner[line])
        );
        const toAsk = namedHere.filter(
          (x) => byOwner[x.line]?.from !== 'saved'
        );
        const stated37 = ownLine(37);
        const extra =
          (stated37 === null ? ZERO : stated37 - in37) - (ownLine(38) ?? ZERO);
        const taxStated = above(amount) - above(amount - extra);
        byStated += taxStated;
        creditStated = extra - taxStated;
        const isLater = namedFirst;
        const asksNow = isLater ? notNamedIn(toAsk, namedSoFar) : toAsk;
        const named = [
          ...(byReturns ? [] : await statedBeforeOn(reading, p.key)),
          ...saidOwn,
          ...namedAsks(asksNow),
        ];
        // Not in the amount, so "paid" or "credit" would be too early.
        const openLines = (['37', '38'] as const).filter(
          (line) =>
            asksNow.some((x) => x.line === line) ||
            isStatedOpen(line, byOwner[line])
        );
        const overStated = openLines.filter(
          (line) => statedAbove(line, byOwner[line]) !== null
        );
        // Interest: more [37], or less than the [38] stated, and no credit
        // that covers it.
        const for37 = (stated37 === null ? asksNow : namedHere).filter(
          (x) => x.line === '37'
        );
        const mayOwe = {
          left:
            openLines.includes('37') &&
            !overStated.includes('37') &&
            (!!byOwner[37]?.saved?.unchecked ||
              for37.some((x) => x.undecided) ||
              amount + above(sumFor('37', for37) - (stated37 ?? ZERO)) > ZERO),
          stated:
            !!(byOwner[38]?.since?.less ?? byOwner[38]?.since?.gone) &&
            above(amount + (statedAbove('38', byOwner[38]) ?? ZERO)) >
              above(amount),
        };
        const besides = isLater
          ? namedBefore(isLater.named, isLater.period)
          : [];
        if (!isLater && namedHere.length)
          namedFirst = { period: p.key, named: namedHere };
        namedSoFar.push(...namedHere);
        prevNet = amount;
        if (foreign) {
          dongNet = amount;
          // The ledger's own credit starts again from the books.
          due = null;
          // What the owner stated is on no account, so not unpaid there either.
        } else periodIs(amount - extra);
        const month = withImports(p, amount, importsIn.in22, importsIn.lowered);
        if (month?.figure != null) prevNet = month.figure;
        straight = false;
        if (chain !== null) chain = above(-(prevNet ?? ZERO));
        // Issue 482: beside the amount, and in no figure here.
        const notices = returnNotices(p, ret as ReturnRead, {
          currency: String(ret.currency ?? currency),
          changes,
          carried: flaggedBefore(p),
        });
        const goesOn = notices && carriedOn(p.key, amount, notices, byReturns);
        flagged = goesOn && { ...goesOn, to: p.to };
        if (
          amount === ZERO &&
          !notices &&
          !inDollars &&
          !lost.length &&
          !added.length &&
          !named.length &&
          !(month && toSay(month))
        )
          continue;
        // Issue 427: an old return can have been filed and paid without it.
        const { old: isOld, vat: oldVat } = (ret.below33311 ?? {}) as {
          old?: boolean;
          vat?: string;
        };
        const unfiled = isOld ? least(above(u(oldVat)), above(amount)) : ZERO;
        items.push(
          obligation({
            ...base,
            currency: 'VND',
            id: `vn-vat-${p.key}`,
            label: `VAT ${p.key}`,
            amount,
            ...(unfiled > ZERO ? { unfiled } : {}),
            ...(notices ? { toReview: reviewOf(p.key, notices) } : {}),
            ...(openLines.length
              ? {
                  toCheck: {
                    lines: openLines,
                    overStated,
                    mayOwe,
                    period: p.key,
                    page: `/#/vat-return?period=${p.key}&to=lines`,
                  },
                }
              : {}),
            basis: 'owed',
            method: 'returnTool',
            source: `get_vat_return ${p.key} [${amount > ZERO ? '40' : '43'}]${
              last43 === null
                ? ''
                : byReturns
                ? `, with carriedForwardIn ${last43}, the credit of the return before it`
                : `, with carriedForwardIn ${last43}, not [22] from the books: ${
                    on1331 !== ZERO
                      ? `1331 still holds VAT on foreign contractors’ bills that no return deducts; ${UNLESS_TAKEN_OFF}`
                      : theirsIn22
                      ? 'this calendar’s own credit from before it, without the VAT withheld for foreign contractors'
                      : 'the books’ credit without VAT paid beyond what was due, and not lowered by VAT still unpaid'
                  }`
            }${
              refund > ZERO
                ? `; VAT of ${money(
                    refund
                  )} that an entry took off 1331 in this period, such as a refund, is no longer in the credit${
                    beyondCredit > ZERO
                      ? `, and ${money(beyondCredit)} of it is to pay`
                      : ''
                  }`
                : ''
            }${byOwner[37]?.from === 'saved' ? '' : cars.why(p.from, p.to)}`,
            date,
            extra: foreign
              ? {
                  ...(inDollars ||
                  notices ||
                  lost.length ||
                  added.length ||
                  named.length ||
                  besides.length
                    ? {
                        ask: [
                          ...(notices?.sentences ?? []).map((x) => x.en),
                          ...(inDollars ? [inDollars] : []),
                          ...(added.length
                            ? [
                                vatInNoReturn(
                                  added.map((d) => d.name),
                                  money(sum(added.map((d) => u(d.outputVat)))),
                                  currency
                                ),
                              ]
                            : []),
                          ...lost.map(refundNotInDong),
                          ...named,
                          ...besides,
                        ],
                      }
                    : {}),
                }
              : withAsks(asked.with(amount, p.from), [
                  ...(notices?.sentences ?? []).map((x) => x.en),
                  ...named,
                  ...besides,
                ]),
          })
        );
        itemOf.set(p.key, items[items.length - 1]);
        carried.push({ item: items[items.length - 1], credit, to: p.to });
      }
      // Issue 403: only now, as a later payment can settle an earlier month.
      // The last return that is due and not recorded as filed: said once, as the
      // credit after it then comes from the books. One record starts it again.
      const due43: Span[] = [];
      const first43 = periods.findIndex((p) => itemOf.has(p.key));
      for (const p of first43 < 0 ? [] : periods.slice(first43))
        if (p.to < asOf && !filed.some((x) => x.period === p.key)) {
          const last = await returnDeadline(fyo, p.kind, p.to);
          if (last && last.dueOn <= asOf) due43.push(p);
        }
      const open43 = due43[due43.length - 1];
      if (
        open43 &&
        !filed.some((x) => x.from > open43.to) &&
        // The line without a figure asks for it, or for the one before it.
        !(asked427 && asked427.to <= asOf) &&
        !records.leftOut.some((x) => x.period === open43.key)
      )
        ans.issues.push({
          code: 'FILED_RETURN_NOT_RECORDED',
          period: open43.key,
          message: `Pacioli has no record of the VAT return filed for ${
            open43.key
          }. ${
            old427.some((from) => from <= open43.from)
              ? "The books have VAT on accounts below 33311 from before this version, which counts it, so the next return's [22] stays empty until that return is recorded, and the VAT here has no figure after it."
              : numbers
              ? "The accounts for VAT got their numbers late, so the next return's [22] stays empty until that return is recorded. The VAT here goes on by Pacioli's own returns."
              : "So the credit that goes from it into the next one ([22]) comes from the books, not from its [43], and the VAT here goes by Pacioli's own returns."
          } Nobody has to have missed a filing: Pacioli can't see the tax office. Ask the owner to open the VAT return for ${
            open43.key
          } and use "Record filed return".`,
        });
      // The next return's [22] is as filed. Where that began with a [22] of an
      // earlier version: which return, and why, as its own page says it.
      const last = filed[filed.length - 1];
      const older =
        last && !numbers && notAsBooks !== ZERO
          ? await filedWithOlder22(ctx, { ...records, all: filed }, last)
          : null;
      if (older) ans.issues.push(older);
      for (const [i, m] of months.months.entries()) {
        const item = itemOf.get(m.key);
        if (!item || m.shown === null || m.figure === null) continue;
        if (m.filed === 'record') continue;
        item.amount = m.figure;
        const p = periods.find((x) => x.key === m.key) as Span;
        const entries = [
          ...new Set(
            [
              ...inPeriod(imports?.booked, p),
              ...inPeriod(imports?.deductible, p),
            ].map((x) => x.entry)
          ),
        ].sort();
        const noDong = entries.filter((x) => importsInDong.unknown.has(x));
        const ask = [
          ...importVatAsk(
            m,
            months.state(i + 1).left - m.unpaid,
            money,
            months.goesBy(m)
          ),
          ...(noDong.length
            ? [
                `The đồng of ${noDong.join(
                  ', '
                )} aren’t known, so VAT paid at customs (33312) in it is in no amount here. Record its rate (set_vnd_rates).`,
              ]
            : []),
        ];
        if (!ask.length) continue;
        item.extra = {
          ...item.extra,
          importVat: {
            byTheReturn: money(m.shown),
            withIt: money(m.added),
            ...(m.without !== m.shown ? { without: money(m.without) } : {}),
            ...(m.filed ? { paidAs: m.filed } : {}),
            ...(entries.length ? { entries } : {}),
          },
          ask: [...((item.extra?.ask as string[] | undefined) ?? []), ...ask],
        };
      }
      // The limit is in đồng: a credit that only the ledger of books in
      // another currency gives can't be compared.
      const onlyLedger =
        foreign && !carried.some((x) => x.item.currency === 'VND');
      if (onlyLedger || creditsInto.some((credit) => credit >= REFUND_FROM))
        for (const { item, credit, to } of carried) {
          const toPay = (item.amount ?? ZERO) > ZERO;
          if (credit > ZERO && (toPay || item === items[items.length - 1]))
            item.extra = {
              ...item.extra,
              ask: [
                ...((item.extra?.ask as string[] | undefined) ?? []),
                refundQuestion(
                  toPay,
                  foreign ? `${money(credit)} ${item.currency}` : money(credit),
                  dayAfter(to)
                ),
              ],
            };
        }
      // The opening: the own part of 33311 less 1331 before the first
      // listed period, when owed (a credit is already [22] there).
      // Foreign contractor tax before it has items of its own, as has what the
      // company owes itself on the bills with no VAT withheld: while that isn't
      // paid, no return deducts it, and 1331 has it.
      const ownCredit = creditAtStart;
      const ownBills = theirVat.ownBillsBefore(start);
      const unpaidOwn = above(ownCredit + ownBills) - above(ownCredit);
      const opening =
        openingNet > ZERO
          ? obligation({
              id: 'vn-vat-opening',
              kind: 'VAT',
              label: `VAT owed before ${start}`,
              country: 'VN',
              period: null,
              accounts: [...outs, inp],
              amount: openingNet,
              currency,
              basis: 'owed',
              method: 'ledgerMovement',
              source: `33311 less 1331 (own VAT) on ${dayBefore(start)}${
                onlyBefore !== ZERO
                  ? `, without ${money(
                      onlyBefore
                    )} of VAT on foreign contractors’ bills, which the return leaves out of [24]; ${UNLESS_TAKEN_OFF}`
                  : ''
              }`,
              date: {
                used: null,
                basis: 'none',
                reason: 'an earlier period: its due day is not read here',
              },
              layer: 1,
              queue: 'vn-vat',
              extra: openingAsk,
            })
          : null;
      // Issue 391: the opening is the balance the day before, so it is
      // already without what was paid or corrected by then.
      const starts = restarts.map((p) => dayAfter(p.to));
      const countsFrom = !noFigureBefore
        ? start
        : starts[starts.length - 1] ?? null;
      const counts = (x: { date: string }) =>
        countsFrom !== null && x.date >= countsFrom;
      const paidSince = ownPayments.filter(counts);
      const correctedSince = ownCorrections.filter(counts);
      const firstFigure = restarts[restarts.length - 1] ?? null;
      /** The items from the last gap on. */
      const itemsSince = firstFigure
        ? items.filter((o) => (o.period?.from ?? '') >= firstFigure.from)
        : noFigureBefore
        ? []
        : items;
      // From gap to gap: what is left of a payment is for the periods without
      // a figure, or can be.
      if (noFigureBefore)
        for (const [i, until] of [...starts, null].entries()) {
          if (until === null && starts.length) break;
          const from = starts[i - 1] ?? start;
          const within = (x: { date: string }) =>
            x.date >= from && (until === null || x.date < until);
          const paid = ownPayments.filter(within);
          // What was owed at the start comes first, as always.
          allocate(
            i ? null : opening,
            items.filter((o) => {
              const its = o.period?.from ?? '';
              return (
                (!i || its >= restarts[i - 1].from) &&
                (!restarts[i] || its < restarts[i].from)
              );
            }),
            paid,
            ownCorrections.filter(within),
            unknown427
          );
          paidEarlier ||= paid.some((x) => x.amount > ZERO);
        }
      if (foreign) {
        const { overpaid, noDong } = allocateInTwo(
          opening,
          items,
          await settlingOf(
            await dongFigures(fyo, [...paidSince, ...correctedSince]),
            // Input VAT set off in the same entry isn't money paid.
            [...outs, ...inputs],
            paidSince,
            correctedSince
          ),
          currency
        );
        notKnownWithout(items, noDong);
        for (const x of overpaid) ans.overpaid.push({ queue: 'vn-vat', ...x });
      } else {
        const { overpaid } = allocate(
          opening,
          itemsSince,
          paidSince,
          correctedSince,
          unknown427
        );
        if (overpaid > ZERO && !inGap)
          ans.overpaid.push({ queue: 'vn-vat', amount: overpaid });
      }
      // Issue 403: what was decided for a month is lost once it isn't listed.
      const importsBefore = sum(
        (imports?.booked ?? [])
          .filter((x) => x.date < start)
          .map((x) => x.amount)
      );
      if (importsBefore > ZERO) {
        const asFiled = `${money(
          importsBefore
        )} of VAT on imports (33312) booked before ${start} counts as deducted on the returns filed for those months; if a return was filed without it, there is more VAT to pay than shown`;
        if (opening) opening.source += `; ${asFiled}`;
        else ans.assumptions.push(`${asFiled}.`);
      }
      // Issue 427: by a [22] that isn't known, unless it is all paid.
      const eveFrom = filingPeriodStart(
        vatStretches,
        'month'
      )(dayBefore(start));
      if (
        opening &&
        unpaidOf(opening) > ZERO &&
        old427.some((from) => from < eveFrom)
      ) {
        opening.amount = null;
        opening.basis = 'unknown';
        opening.reason = `the books have VAT on accounts below 33311 from before ${start}, and don't say whether the returns filed then had it`;
        opening.fact = `whether VAT is still owed for the time before ${start}: the Human asks the accountant`;
      }
      if (opening) ans.obligations.push(opening);
      // An old month without a record: nobody can tell how it was filed.
      for (const p of periods) {
        const item = items.find((x) => x.id === `vn-vat-${p.key}`);
        if (
          item?.amount &&
          old427.includes(p.from) &&
          !filed.some((x) => x.period === p.key)
        )
          item.extra = {
            ...item.extra,
            ask: [
              ...((item.extra?.ask as string[] | undefined) ?? []),
              `This is VAT ${p.key} as Pacioli makes the return, with VAT on sales on accounts below 33311, which older versions left out. If it was filed otherwise, the Human records it on the VAT return page as it was filed.`,
              PAID_FOR_WHICH,
            ],
          };
      }
      ans.obligations.push(...items);
      // The tie (§4.4): own 33311 less 1331 against Σ unpaid; only the last
      // credit counts (an earlier one is the next period's [22]).
      // A period that comes to nothing has no item: it used the credit up.
      const end = dayAfter(asOf);
      // A period still running has no credit yet for what it withheld.
      const lastTo =
        periods.filter((p) => p.to <= asOf).pop()?.to ?? dayBefore(start);
      const inCredit = unbookedOn(end).filter((x) => x.date <= lastTo);
      /** On 1331 and in no return, less what is in one and not on 1331. */
      const theirsOnly =
        onlyInBooks -
        takenBefore(end) +
        unpaidOwn +
        aheadBefore(end) -
        sum(inCredit.map((x) => x.amount));
      if (inCredit.length)
        ans.issues.push({
          code: 'CONTRACTOR_VAT_IN_CREDIT',
          amount: money(sum(inCredit.map((x) => x.amount))),
          contractors: byParty(inCredit).map((x) => ({
            ...x,
            amount: money(x.amount),
          })),
          message: `The credit has ${money(
            sum(inCredit.map((x) => x.amount))
          )} of VAT withheld for foreign contractors that nobody has booked on 1331. That is right only if the returns of those months were filed with it in [24]: ask the owner. If not, there is more VAT to pay than shown here.`,
        });
      // On 1331, and in no figure here: also declared ones without their slip.
      const importsLeft = foreign
        ? ZERO
        : months.inNoFigure() - (customs?.carried(end, asOf) ?? ZERO);
      const lastNet = periods.length ? prevNet ?? ZERO : -above(ownCredit);
      ans.ties.push({
        queue: 'vn-vat',
        ...(noFigureBefore && firstFigure
          ? {
              figuresFrom: firstFigure.key,
              anyPaid: paidEarlier || paidSince.length > 0,
            }
          : {}),
        accounts: [...outs, inp],
        balance:
          (await creditBalance(fyo, outs, asOf)) +
          sum(
            await Promise.all(inputs.map((a) => creditBalance(fyo, a, asOf)))
          ) -
          heldIn('', asOf) -
          fctVatBalance(),
        unpaid:
          sum(
            [opening, ...items]
              .filter((o): o is Obligation => !!o)
              .map(unpaidOf)
          ) + (lastNet < ZERO ? lastNet : ZERO),
        ...(theirsOnly !== ZERO ? { contractorVat: theirsOnly } : {}),
        ...(!foreign && cars.notInBooks !== ZERO
          ? { carLimit: cars.notInBooks }
          : {}),
        ...(importsLeft !== ZERO ? { importVat: importsLeft } : {}),
        ...(!foreign && notAsBooks !== ZERO ? { filed: notAsBooks } : {}),
        ...(!foreign && byStated + creditStated !== ZERO
          ? { stated: byStated + creditStated }
          : {}),
        ...(items.some((o) => o.currency !== currency)
          ? { notCompared: NOT_COMPARED }
          : {}),
      });
    }
    // §8.4: held VAT is listed, already in the return: what each document's
    // rows still hold (a settlement's count with the invoice they name).
    const holdings = new Map<string, string>();
    for (const p of await heldTaxPairs(fyo))
      if (outs.includes(p.releasedTo) || inputs.includes(p.releasedTo))
        holdings.set(p.holding, p.releasedTo);
    for (const r of waiting) holdings.set(r.holding, r.releasedTo);
    for (const [holding, releasedTo] of [...holdings].sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      ans.coveredAccounts.push(holding);
      const rows = waiting.filter(
        (r) => r.holding === holding && r.date <= asOf
      );
      const output = outs.includes(releasedTo);
      const side = output ? -1n : 1n;
      const documents = new Map<
        string,
        { schemaName: string; name: string; held: Units }
      >();
      for (const r of rows) {
        const [schemaName, name] = r.invoice
          ? [output ? 'SalesInvoice' : 'PurchaseInvoice', r.invoice]
          : [r.schemaName, r.name];
        const key = `${schemaName}\u0000${name}`;
        const at = documents.get(key) ?? { schemaName, name, held: ZERO };
        at.held += side * u(r.amount);
        documents.set(key, at);
      }
      const docs = [...documents.values()].filter((d) => d.held !== ZERO);
      if (!docs.length) continue;
      // Issue 296: a sale whose template doesn't show its rate is named by
      // the return and left out of it.
      const unclear = output
        ? await unclearSales(
            fyo,
            outs,
            docs.filter((d) => d.schemaName === 'SalesInvoice')
          )
        : [];
      ans.held.push({
        account: holding,
        releasedTo,
        side: output ? 'output' : 'input',
        held: sum(docs.map((d) => d.held)),
        documents: docs.sort((a, b) => a.name.localeCompare(b.name)),
        inReturn: !unclear.length,
        ...(unclear.length ? { notInReturn: unclear } : {}),
        note: output
          ? unclear.length === docs.length
            ? 'held VAT, not in the VAT return: the tax templates don’t show which line these sales belong on, so the return names them and leaves out what is on those templates. Its VAT is due for the month of the sale, paid or not: ask the accountant'
            : `held VAT, already in [40]: the VAT return counts it on the invoice’s date, and its payment changes nothing there${
                unclear.length
                  ? `; except ${unclear.join(
                      ', '
                    )}, with a tax template that doesn’t show the line: the return names them and leaves out what is on that template, and its VAT is due for the month of the sale all the same`
                  : ''
              }`
          : 'held input VAT, already in [24]: the VAT return counts it on the invoice’s date',
      });
    }

    /** The FCT part of 33311 at asOf: withheld less paid and corrected. */
    function fctVatBalance(): Units {
      return (
        fctOpening +
        sum(fctItems.map((o) => (o.extra?.vat as Units | undefined) ?? ZERO)) -
        fctVatPaid -
        fctVatCorrected
      );
    }
  }

  // ---------------------------------------------------------------- CIT
  const citYear = (() => {
    const y = +asOf.slice(0, 4);
    const prevQ4 = taxDeadline('citProvisional', `${y - 1}-12-31`);
    return prevQ4 && asOf <= prevQ4.dueOn ? y - 1 : y;
  })();
  ans.choices.citYear = {
    value: citYear,
    note: 'annualEstimate and annualFinalised are for this year: the one whose fourth provisional payment is next due on or after asOf.',
  };
  ans.choices.annualEstimate =
    facts.annualEstimate !== undefined
      ? { value: money(facts.annualEstimate), from: 'argument' }
      : { value: null, from: 'none' };
  ans.choices.annualFinalised =
    facts.annualFinalised !== undefined
      ? { value: money(facts.annualFinalised), from: 'argument' }
      : { value: null, from: 'none' };
  const fctCitPayments = new Set<string>();
  /** Of such a payment, what settles tax from before: [of it, the whole]. */
  const fctOfOpening = new Map<string, [Units, Units]>();
  // The bank and cash accounts, read once (employerShare).
  let payrollBooks: PayrollBooks | null = null;
  if (cit) {
    ans.coveredAccounts.push(cit);
    if (!(await fiscalYearStartsJanuary(ctx))) {
      for (const kind of ['CIT provisional', 'CIT final'])
        ans.obligations.push(
          obligation({
            id: `vn-${kind === 'CIT final' ? 'cit-final' : 'cit'}`,
            kind,
            label: kind,
            country: 'VN',
            period: null,
            accounts: [cit],
            amount: null,
            currency,
            basis: 'unknown',
            method: null,
            source:
              kind === 'CIT final' ? 'get_cit_return' : 'get_cit_quarters',
            date: {
              used: null,
              basis: 'none',
              reason: 'the fiscal year does not start on 1 January',
            },
            layer: 3,
            queue: null,
            code: 'CIT_RETURN_CALENDAR_YEAR_ONLY',
            reason:
              'get_cit_quarters builds calendar quarters and get_cit_return reads a calendar year only (CIT_RETURN_CALENDAR_YEAR_ONLY)',
            fact: 'a stated obligation (stated) for the CIT due',
          })
        );
    } else {
      const firstYear = Math.max(+win.slice(0, 4), 2026);
      // K3 (#235 r1, LEAD-235-r1-S2): every CIT obligation is one queue,
      // paid in due-date order after the opening item; a payment whose
      // issue-231 links name the entry that booked an obligation pays it
      // first. Quarters' amounts are get_cit_quarters' set-asides (as at
      // asOf); payments are its own (issue 400: what an entry pays on 3334,
      // whatever else is in it, never the contractor's).
      /** By year: the return's tax, and how much less than was set aside. */
      const belowSetAside = new Map<number, [Units, Units]>();
      interface CitItem {
        o: Obligation;
        year: number;
        bookedBy: Set<string>;
        /** A final remainder: the part booked on 3334. */
        booked?: Units;
      }
      const items: CitItem[] = [];
      const citPays = new Map<string, Payment & { within: Units }>();
      // Issue 400: money that came back, and what the quarters leave out.
      const citBacks = new Map<string, Back>();
      const citLeftOut = new Map<string, CitLeftOut>();
      const citAsks = new Set<string>();
      let citOverpaidBefore = ZERO;
      const lines: {
        y: number;
        base: Units;
        from: string;
      }[] = [];
      // Year N's tax not booked in N, for N+1's reading (K3 2).
      let prev: {
        y: number;
        notBooked: Units;
        item: CitItem | null;
        entries: Set<string>;
      } | null = null;
      type Row = {
        schemaName: string;
        name: string;
        date: string;
        amount: string;
        kind?: string;
        quarter?: number;
        afterYearEnd?: boolean;
        within?: string;
      };
      const citArgs = (y: number, extra: Record<string, unknown> = {}) => {
        const yearFacts = y === citYear ? facts : {};
        return {
          year: y,
          ...(yearFacts.annualEstimate !== undefined
            ? { annualEstimate: money(yearFacts.annualEstimate) }
            : {}),
          ...(yearFacts.annualFinalised !== undefined
            ? { annualFinalised: money(yearFacts.annualFinalised) }
            : {}),
          ...extra,
        } as never;
      };
      const linksOf = async (name: string) =>
        (
          (await fyo.db.getAllRaw('JournalEntryLink', {
            fields: ['linkedType', 'linkedName'],
            filters: { parent: name },
          })) as { linkedType: string; linkedName: string }[]
        )
          .filter((l) => l.linkedType === 'JournalEntry')
          .map((l) => l.linkedName);
      for (let y = firstYear; y <= +asOf.slice(0, 4); y++) {
        let q: Record<string, unknown>;
        try {
          q = await readCitQuarters(ctx, citArgs(y), { asOf });
        } catch (e) {
          const code = refusalCode(e);
          if (!code) throw e;
          prev = null;
          ans.obligations.push(
            obligation({
              id: `vn-cit-${y}`,
              kind: 'CIT provisional',
              label: `CIT provisional ${y}`,
              country: 'VN',
              period: { from: `${y}-01-01`, to: `${y}-12-31` },
              accounts: [cit],
              amount: null,
              currency: 'VND',
              basis: 'unknown',
              method: null,
              source: 'get_cit_quarters',
              date: {
                used: null,
                basis: 'none',
                reason: refusedWords(e, 'get_cit_quarters', String(y)).reason,
              },
              layer: 3,
              queue: null,
              code,
              ...refusedWords(e, 'get_cit_quarters', String(y)),
            })
          );
          continue;
        }
        // Issue 393: on books in another currency, its figures in đồng.
        let ledger = (q.vndLedger ?? q.ledger) as {
          entries: Row[];
          payments: Row[];
          broughtBack?: {
            name: string;
            date: string;
            amount: string;
            links: string[];
            ofEarlierYear?: string;
          }[];
          differences?: CitLeftOut[];
          fct?: { payments?: (Row & { ofOpening?: string })[] };
        };
        // K3 2: year N's tax booked late in N+1. The owner's saved
        // priorYearInQ1 wins; then a 3334 credit against 821 in Q1 whose
        // links name one of N's own CIT entries; then one dated by 31
        // March, inferred. Up to the part of N's tax not booked in N.
        let prior = ZERO;
        if (prev && prev.y === y - 1 && prev.item) {
          const remItem = prev.item;
          const ch = (q.choices as Record<string, unknown> | undefined)
            ?.priorYearInQ1 as { value: string; from: string } | undefined;
          const q1Set = u(
            (q.quarters as { setAside: string }[])[0]?.setAside ?? '0'
          );
          const booked: { row: Row; amount: Units; how: string }[] = [];
          if (ch?.from === 'saved') {
            prior = u(ch.value);
            ans.assumptions.push(
              `${money(prior)} of ${y}-Q1's set-aside is ${
                y - 1
              }'s tax, as the owner saved it (priorYearInQ1 on the CIT return page).`
            );
          } else if (prev.notBooked > ZERO && q1Set > ZERO) {
            let room = prev.notBooked < q1Set ? prev.notBooked : q1Set;
            const q1 = ledger.entries.filter(
              (e) =>
                e.kind === 'setAside' &&
                e.quarter === 1 &&
                e.date <= `${y}-03-31`
            );
            const linked: Row[] = [];
            const rest: Row[] = [];
            for (const e of q1) {
              const names =
                e.schemaName === 'JournalEntry' ? await linksOf(e.name) : [];
              (names.some((n) => prev!.entries.has(n)) ? linked : rest).push(e);
            }
            for (const [rows, how] of [
              [linked, 'linked'],
              [rest, 'inferred'],
            ] as const)
              for (const e of rows) {
                if (room <= ZERO) break;
                const amt = u(e.amount);
                const take = amt < room ? amt : room;
                room -= take;
                prior += take;
                booked.push({ row: e, amount: take, how });
              }
            if (prior > ZERO) {
              q = await readCitQuarters(
                ctx,
                citArgs(y, { priorYearInQ1: money(prior) }),
                { asOf }
              );
              ledger = (q.vndLedger ?? q.ledger) as typeof ledger;
              for (const b of booked)
                ans.assumptions.push(
                  `${money(b.amount)} of the 3334 credit on ${b.row.date} (${
                    b.row.name
                  }) is read as ${
                    y - 1
                  }'s remainder, not ${y}'s provisional tax (${
                    b.how === 'linked'
                      ? `its links name ${y - 1}'s CIT entries`
                      : `against 821 by 31 March, up to the part of ${
                          y - 1
                        }'s tax not booked in ${y - 1}; inferred`
                  }; the owner can save another amount as ${y}'s priorYearInQ1 on the CIT return page).`
                );
            }
          }
          if (prior > ZERO) {
            // Added to what N booked itself (its 31 December true-up,
            // round 4), up to the remainder.
            const before = remItem.booked ?? ZERO;
            const amount = remItem.o.amount ?? ZERO;
            const total = before + prior < amount ? before + prior : amount;
            remItem.booked = total;
            for (const b of booked) remItem.bookedBy.add(b.row.name);
            remItem.o.extra = {
              ...(remItem.o.extra ?? {}),
              bookedIn:
                before > ZERO
                  ? `${String(
                      remItem.o.extra?.bookedIn ?? `${y - 1}-Q4`
                    )}, ${y}-Q1`
                  : `${y}-Q1`,
              booked: money(total),
            };
          }
        }
        prev = null;
        for (const p of ledger?.fct?.payments ?? []) fctCitPayments.add(p.name);
        for (const iss of (q.issues ?? []) as Record<string, unknown>[])
          if (
            iss.code === 'CIT_PROVISIONAL_SHORT' ||
            iss.code === 'CIT_FCT_PAYMENTS_UNSTATED' ||
            iss.code === 'CIT_PAYMENT_CHECK'
          ) {
            ans.issues.push({ ...iss, from: `get_cit_quarters ${y}` });
            if (iss.code === 'CIT_PAYMENT_CHECK')
              citAsks.add(String(iss.message));
          }
        for (const b of ledger.broughtBack ?? [])
          citBacks.set(b.name, {
            ...b,
            amount: u(b.amount),
            ...(b.ofEarlierYear ? { earlier: u(b.ofEarlierYear) } : {}),
          });
        for (const d of ledger.differences ?? [])
          if (d.reason) citLeftOut.set(`${d.name} ${d.reason}`, d);
        for (const p of ledger.payments ?? [])
          if (!p.afterYearEnd && !citPays.has(p.name))
            citPays.set(p.name, {
              schemaName: p.schemaName,
              name: p.name,
              date: p.date,
              amount: u(p.amount),
              within: u(p.within),
            });
        // The opening item, for the first year read only (a later year's
        // opening is this calendar's earlier obligations).
        const op = q.openingOwed as {
          amount: string;
          paid: string;
          overpaid?: string;
          takenBack?: { amount: string }[];
          reopened?: { amount: string }[];
          contractors?: {
            amount: string;
            entries: { name: string; amount: string }[];
          };
        };
        const sumRows = (rows: { amount: string }[] = []) =>
          sum(rows.map((x) => u(x.amount)));
        // Of it, the contractors' tax that has an item of its own here.
        const theirs = u(op.contractors?.amount ?? '0');
        const listed = sumRows(
          op.contractors?.entries.filter((e) =>
            fctItems.some((o) => o.id === `vn-fct-${e.name}`)
          )
        );
        const theirsHere = theirs > listed ? theirs - listed : ZERO;
        const owedBefore =
          above(u(op.amount) - theirs) + theirsHere + sumRows(op.reopened);
        if (y === firstYear) citOverpaidBefore = u(op.overpaid ?? '0');
        if (y === firstYear && owedBefore > ZERO) {
          const lastDay =
            taxDeadline('finalisation', `${y - 1}-12-31`)?.dueOn ??
            `${y}-03-31`;
          const o = obligation({
            id: `vn-cit-opening-${y}`,
            kind: 'CIT',
            label: op.reopened
              ? `CIT of years before ${y}`
              : `CIT owed on 1 January ${y}`,
            country: 'VN',
            period: null,
            accounts: [cit],
            amount: owedBefore,
            currency: 'VND',
            basis: 'owed',
            method: 'returnTool',
            source: `get_cit_quarters ${y} openingOwed`,
            // The last day for any tax of an earlier year: the return's.
            date: {
              ...ruleDate(taxDeadline('finalisation', `${y - 1}-12-31`)),
              used: lastDay,
              basis: 'rule',
            },
            layer: 3,
            queue: 'vn-cit',
            ...(asOf <= lastDay
              ? {
                  extra: {
                    ask: [
                      'Part of it may be due already: ask your accountant.',
                    ],
                  },
                }
              : {}),
          });
          let theirsLeft = theirsHere;
          for (const p of ledger.fct?.payments ?? []) {
            const part = u(p.ofOpening ?? '0');
            const take = part < theirsLeft ? part : theirsLeft;
            if (take <= ZERO) continue;
            theirsLeft -= take;
            fctOfOpening.set(p.name, [take, u(p.amount)]);
            o.paid += take;
            o.payments.push({
              schemaName: p.schemaName,
              name: p.name,
              date: p.date,
              amount: take,
            });
          }
          // Listed like any other amount owed, with the question beside it.
          ans.obligations.push(o);
          items.push({ o, year: y, bookedBy: new Set() });
        }
        const quarters = q.quarters as {
          quarter: string;
          fromDate: string;
          toDate: string;
          setAside: string;
        }[];
        let setAsideYear = ZERO;
        const yearEnd = `${y}-12-31`;
        // #235 round 4 (K3): the owner's stated 31 December true-up moves
        // that much of Q4's set-aside to the final remainder, due with the
        // return; it moves only when the remainder is read (else the 3334
        // tie would lose it).
        const savedTrueUp = (await savedCitReturnChoices(fyo, y)).yearEndTrueUp;
        if (savedTrueUp)
          ans.choices.yearEndTrueUp = {
            ...((ans.choices.yearEndTrueUp as Record<string, unknown>) ?? {}),
            [y]: {
              value: savedTrueUp.value,
              from: 'saved',
              savedOn: savedTrueUp.savedOn,
              actionId: savedTrueUp.actionId,
            },
          };
        let q4: CitItem | null = null;
        let q4YearEnd: Row[] = [];
        for (const [qi, r] of quarters.entries()) {
          const amount = u(r.setAside) - (qi === 0 ? prior : ZERO);
          setAsideYear += amount;
          if (amount === ZERO) continue;
          const own = ledger.entries.filter(
            (e) => e.kind === 'setAside' && e.quarter === qi + 1
          );
          const o = obligation({
            id: `vn-cit-${r.quarter}`,
            kind: 'CIT provisional',
            label: `CIT provisional ${r.quarter}`,
            country: 'VN',
            period: { from: r.fromDate, to: r.toDate },
            accounts: [cit],
            amount,
            currency: 'VND',
            basis: 'estimated',
            method: 'returnTool',
            source: `get_cit_quarters ${y} ${r.quarter} (set aside on 3334${
              qi === 0 && prior > ZERO
                ? `, less ${money(prior)} read as ${y - 1}'s tax`
                : ''
            })`,
            date: ruleDate(taxDeadline('citProvisional', r.toDate)),
            layer: 3,
            queue: 'vn-cit',
          });
          // K3: a 31 December entry may be the year's true-up; unstated,
          // it is Q4's set-aside.
          const trueUp = own.filter((e) => e.date === yearEnd);
          if (qi === 3 && trueUp.length && !savedTrueUp)
            o.extra = {
              caveat: `${trueUp
                .map((e) => `${e.name} (${money(u(e.amount))})`)
                .join(
                  ', '
                )} on 31 December may be the year's true-up, due with the return on ${
                taxDeadline('finalisation', yearEnd)?.dueOn ?? 'the return'
              }, not Q4's provisional tax; it is counted in Q4 until the owner states it as ${y}'s 31 December true-up on the CIT return page.`,
            };
          ans.obligations.push(o);
          const item: CitItem = {
            o,
            year: y,
            bookedBy: new Set(own.map((e) => e.name)),
          };
          items.push(item);
          if (qi === 3) {
            q4 = item;
            q4YearEnd = trueUp;
          }
        }
        const q4Amount: Units = q4?.o.amount ?? ZERO;
        const stated = savedTrueUp ? u(savedTrueUp.value) : ZERO;
        const moved = stated < q4Amount ? stated : q4Amount;
        const trueUpSource = () =>
          `${y}'s 31 December true-up as the owner saved it on the CIT return page (${money(
            stated
          )}${
            moved < stated ? `, up to Q4's set-aside ${money(q4Amount)}` : ''
          })`;
        /** Moves the true-up from Q4 to the remainder `it`: booked in y. */
        const takeTrueUp = (it: CitItem) => {
          if (!q4 || moved <= ZERO) return;
          q4.o.amount = q4Amount - moved;
          q4.o.source = `${q4.o.source}, less ${money(
            moved
          )}: ${trueUpSource()}`;
          q4.o.extra = { ...(q4.o.extra ?? {}), trueUpMoved: money(moved) };
          const amount = it.o.amount ?? ZERO;
          const booked = (it.booked ?? ZERO) + moved;
          it.booked = booked < amount ? booked : amount;
          for (const e of q4YearEnd) it.bookedBy.add(e.name);
          it.o.extra = {
            ...(it.o.extra ?? {}),
            trueUp: money(moved),
            bookedIn: `${y}-Q4`,
            booked: money(it.booked),
          };
          ans.assumptions.push(
            `${money(
              moved
            )} of ${y}-Q4's set-aside is ${trueUpSource()}: it is due with the return, in the final remainder, not with Q4.`
          );
        };
        const trueUpNotMoved = (why: string) => {
          if (moved <= ZERO) return;
          ans.assumptions.push(
            `${trueUpSource()} is not moved out of Q4: ${why}.`
          );
        };
        const notBookedOf = (it: CitItem) => {
          const v = (it.o.amount ?? ZERO) - (it.booked ?? ZERO);
          return v > ZERO ? v : ZERO;
        };
        // The final remainder (§5.1.2): what year y's tax leaves beyond its
        // own set-asides. Paid down by the queue.
        const finalDate = ruleDate(taxDeadline('finalisation', yearEnd));
        const remainder = (
          amount: Units,
          method: Obligation['method'],
          source: string,
          extra: Record<string, unknown>
        ) => {
          const it: CitItem = {
            year: y,
            bookedBy: new Set(),
            booked: ZERO,
            o: obligation({
              id: `vn-cit-final-${y}`,
              kind: 'CIT final',
              label: `CIT final remainder ${y}`,
              country: 'VN',
              period: { from: `${y}-01-01`, to: yearEnd },
              accounts: [cit],
              amount: amount > ZERO ? amount : ZERO,
              currency: 'VND',
              basis: 'estimated',
              method,
              source,
              date: finalDate,
              layer: 3,
              queue: 'vn-cit',
              extra,
            }),
          };
          ans.obligations.push(it.o);
          items.push(it);
          return it;
        };
        const yearEntries = new Set(ledger.entries.map((e) => e.name));
        if (yearEnd < asOf) {
          let e: Record<string, unknown> | null = null;
          let code: string | null = null;
          let refused: unknown = null;
          try {
            e = (await getCitReturnTool.run(ctx, {
              year: y,
            } as never)) as Record<string, unknown>;
          } catch (err) {
            code = refusalCode(err);
            if (!code) throw err;
            refused = err;
          }
          const ind = e
            ? Object.fromEntries(
                ((e.indicators ?? []) as { id: string; value: unknown }[]).map(
                  (i) => [i.id, i.value]
                )
              )
            : {};
          if (e) {
            const e1 = u(ind.E1);
            const due = citI1({
              e1,
              e5: u(ind.E5),
              // As at this day: also less what came back since the return.
              g1: u(op.overpaid ?? '0') - sumRows(op.takenBack),
              g2: setAsideYear - moved,
            });
            // Without [G1]: that is an overpayment of the year before.
            const tax = e1 + u(ind.E5);
            const less = setAsideYear - moved - tax;
            if (less > ZERO) belowSetAside.set(y, [tax, less]);
            const it = remainder(
              due,
              'returnTool',
              `get_cit_return ${y}: E1 + E5 − G1 (the form's I1 before G2) less the year's provisional set-asides (${money(
                setAsideYear - moved
              )}), paid or not; payments after 31 December pay the oldest first (K3)`,
              { e1: ind.E1 ?? null }
            );
            takeTrueUp(it);
            prev = {
              y,
              notBooked: notBookedOf(it),
              item: it,
              entries: yearEntries,
            };
            if (y === citYear)
              lines.push({
                y,
                base: facts.annualFinalised ?? e1,
                from:
                  facts.annualFinalised !== undefined
                    ? 'annualFinalised'
                    : 'E1',
              });
            continue;
          }
          if (facts.annualEstimate === undefined || y !== citYear) {
            trueUpNotMoved(`${y}'s final remainder is not read`);
            ans.obligations.push(
              unknownFinal(y, code ?? 'CIT_RETURN', finalDate, refused)
            );
            continue;
          }
        }
        // A year after citYear, read in its January: its Q4 is not in the
        // books yet, so there is no true-up to move (verifier r4 X4).
        if (y !== citYear) continue;
        const base = facts.annualFinalised ?? facts.annualEstimate;
        const from =
          facts.annualFinalised !== undefined
            ? 'annualFinalised'
            : 'annualEstimate';
        if (base !== undefined) {
          const it = remainder(
            base - (setAsideYear - moved),
            'stated',
            `the stated ${from} (${money(
              base
            )}) less the year's provisional set-asides (${money(
              setAsideYear - moved
            )}), paid or not`,
            {}
          );
          takeTrueUp(it);
          prev = {
            y,
            notBooked: notBookedOf(it),
            item: it,
            entries: yearEntries,
          };
          lines.push({ y, base, from });
        } else {
          trueUpNotMoved(
            `${y}'s final remainder needs an annual CIT estimate (annualEstimate)`
          );
          ans.obligations.push(unknownFinal(y, null, finalDate));
          ans.citLine = {
            year: y,
            target: null,
            fact: 'give an annual CIT estimate (annualEstimate)',
            source: VN_SOURCES.eighty,
          };
        }
      }
      // The queue: the opening item first, then by due date (a quarter
      // with no date by its end), a linked payment's obligation first.
      const order = [...items].sort(
        (a, b) =>
          (a.o.id.startsWith('vn-cit-opening') ? -1 : 0) -
            (b.o.id.startsWith('vn-cit-opening') ? -1 : 0) ||
          (a.o.date.used ?? a.o.period?.to ?? '').localeCompare(
            b.o.date.used ?? b.o.period?.to ?? ''
          ) ||
          a.o.id.localeCompare(b.o.id)
      );
      let citOver = ZERO;
      const paysInOrder = [...citPays.values()].sort(inDayOrder);
      const back = takeBack(
        paysInOrder,
        // One whose entry names a payment of the list is taken off that one.
        [...citBacks.values()].map((b) =>
          b.links.some((l) => citPays.has(l)) ? { ...b, earlier: undefined } : b
        ),
        citOverpaidBefore
      );
      for (const p of paysInOrder) {
        const links =
          p.schemaName === 'JournalEntry'
            ? new Set(await linksOf(p.name))
            : null;
        const first = links?.size
          ? order.filter((it) => [...it.bookedBy].some((n) => links.has(n)))
          : [];
        let left = back.left.get(p.name) ?? p.amount;
        const cameBack = back.by.get(p.name) ?? [];
        for (const it of [
          ...first,
          ...order.filter((x) => !first.includes(x)),
        ]) {
          if (left <= ZERO) break;
          const room = unpaidOf(it.o);
          if (room <= ZERO) continue;
          // Issue 393: what books in another currency can't tell apart.
          const apart = room > left ? room - left : left - room;
          const close = apart > ZERO && apart <= p.within;
          const take = close || left >= room ? room : left;
          left = close ? ZERO : left - take;
          const notes = [
            ...(close ? [notApart(apart)] : []),
            ...cameBack.map(
              (x) =>
                `${money(x.amount)} đồng of it came back on ${x.date} (${
                  x.name
                }) and isn't counted`
            ),
          ];
          it.o.paid += take;
          it.o.payments.push({
            schemaName: p.schemaName,
            name: p.name,
            date: p.date,
            amount: take,
            ...(first.includes(it) ? { linked: true } : {}),
            ...(notes.length ? { note: notes.join('; ') } : {}),
          });
        }
        if (left > ZERO) citOver += left;
      }
      if (citOver > ZERO)
        ans.overpaid.push({
          queue: 'vn-cit',
          amount: citOver,
          ...(foreign ? { currency: 'VND' } : {}),
        });
      // Issue 400: what isn't counted stands beside the oldest amount open.
      for (const d of citLeftOut.values())
        citAsks.add(leftOutSentence(d, d.why, CIT_ACCOUNT, !!d.part));
      if (citLeftOut.size)
        ans.issues.push({
          code: 'CIT_ENTRIES_NOT_COUNTED',
          entries: [...new Set([...citLeftOut.values()].map((d) => d.name))],
          message: [...citLeftOut.values()]
            .map((d) => leftOutSentence(d, d.why, CIT_ACCOUNT, !!d.part))
            .join(' '),
        });
      const oldest = order.find((it) => unpaidOf(it.o) > ZERO);
      if (oldest && citAsks.size)
        oldest.o.extra = {
          ...(oldest.o.extra ?? {}),
          ask: [
            ...((oldest.o.extra?.ask as string[] | undefined) ?? []),
            ...citAsks,
          ],
        };
      // Issue 277: a return with less tax than the books set aside, as after
      // earlier losses: what is still unpaid of it may not be owed.
      for (const [year, [tax, less]] of belowSetAside) {
        const open = items.find(
          (it) =>
            it.year === year &&
            it.o.kind === 'CIT provisional' &&
            unpaidOf(it.o) > ZERO
        );
        // No interest runs on one quarter: only on what the four are short of
        // 80% after the fourth's last day (Decree 252/2026 Art. 24(3)(b)).
        const by = taxDeadline('citProvisional', `${year}-12-31`)?.dueOn;
        const when =
          by && asOf <= by
            ? `Ask your accountant now how much, and pay what is owed by ${by} at the latest: by then the four quarters together have to reach 80% of the year's tax, or interest runs on what is missing.`
            : `${
                by
                  ? `The last day to pay for the four quarters was ${by}, and interest`
                  : 'Interest'
              } may be running on what is owed: ask your accountant now how much that is.`;
        if (open)
          open.o.extra = withAsks((open.o.extra ?? {}) as { ask?: string[] }, [
            `The income tax return for ${year}, as Pacioli has it now, gives ${money(
              tax
            )} of tax, ${money(
              less
            )} less than the books set aside for it. So some or all of what is unpaid may not be owed. ${when} What was set aside too much has to be taken off the books by an entry.`,
          ]);
      }
      for (const l of lines) {
        const qs = items.filter(
          (it) => it.year === l.y && it.o.kind === 'CIT provisional'
        );
        const paid = sum(qs.map((it) => it.o.paid));
        const unpaid = sum(qs.map((it) => unpaidOf(it.o)));
        ans.citLine = eightyLine(l.y, l.base, l.from, paid, unpaid);
      }
      for (const it of items)
        if (it.o.kind === 'CIT final' && it.o.method === 'returnTool') {
          const g2 = sum(
            items
              .filter(
                (x) => x.year === it.year && x.o.kind === 'CIT provisional'
              )
              .map((x) => x.o.paid)
          );
          it.o.extra = {
            ...(it.o.extra ?? {}),
            g2PaidByAsOf: money(g2),
            i1: money((it.o.amount ?? ZERO) + setAsideOf(it.year) - g2),
          };
        }
      function setAsideOf(y: number) {
        return sum(
          items
            .filter((x) => x.year === y && x.o.kind === 'CIT provisional')
            .map((x) => x.o.amount ?? ZERO)
        );
      }
      // The first amount still to pay for a year asks it, once.
      if (orgType !== 'cooperative')
        for (const year of [...new Set(items.map((it) => it.year))]) {
          const first = items.find(
            (it) =>
              it.year === year &&
              // Not what is owed from before.
              it.o.kind !== 'CIT' &&
              unpaidOf(it.o) > ZERO
          );
          // The rule is on the returns from 2026 on, as they are.
          if (first && year >= 2026)
            first.o.extra = {
              ...(first.o.extra ?? {}),
              ask: [
                ...((first.o.extra?.ask as string[] | undefined) ?? []),
                firstYearsAsk(year),
              ],
            };
        }
      const notBooked = sum(
        items
          .filter((it) => it.o.kind === 'CIT final')
          .map((it) => (it.o.amount ?? ZERO) - (it.booked ?? ZERO))
          .map((v) => (v > ZERO ? v : ZERO))
      );
      ans.ties.push({
        queue: 'vn-cit',
        accounts: [cit],
        balance: (await creditBalance(fyo, cit, asOf)) - fctCitBalance(),
        unpaid: sum(items.map((it) => unpaidOf(it.o))),
        ...(notBooked > ZERO ? { notBooked } : {}),
        ...(foreign ? { notCompared: NOT_COMPARED } : {}),
      });
    }
  }

  function unknownFinal(
    y: number,
    code: string | null,
    date: DateUsed,
    refused: unknown = null
  ): Obligation {
    return obligation({
      id: `vn-cit-final-${y}`,
      kind: 'CIT final',
      label: `CIT final remainder ${y}`,
      country: 'VN',
      period: { from: `${y}-01-01`, to: `${y}-12-31` },
      accounts: cit ? [cit] : [],
      amount: null,
      currency: 'VND',
      basis: 'unknown',
      method: null,
      source: 'get_cit_return',
      date,
      layer: 3,
      queue: null,
      ...(code ? { code } : {}),
      reason: refused
        ? refusedWords(refused, 'get_cit_return', String(y)).reason
        : code
        ? `get_cit_return refused ${y}: ${code}`
        : `the year ${y} is still running`,
      fact:
        code === 'VND_RATE_MISSING'
          ? refusedWords(refused, 'get_cit_return', String(y)).fact
          : 'annualEstimate (or annualFinalised) for the year',
    });
  }

  function eightyLine(
    y: number,
    base: Units,
    from: string,
    paid: Units,
    unpaid: Units
  ) {
    const target = (base * 80n) / 100n;
    const toReach = target - paid - unpaid;
    const q4 = taxDeadline('citProvisional', `${y}-12-31`);
    return {
      year: y,
      basedOn: { from, amount: money(base) },
      target: money(target),
      paid: money(paid),
      unpaid: money(unpaid),
      toReach: money(toReach > ZERO ? toReach : ZERO),
      by: q4?.dueOn ?? null,
      interestFrom: q4
        ? new Date(Date.parse(`${q4.dueOn}T00:00:00Z`) + 86_400_000)
            .toISOString()
            .slice(0, 10)
        : null,
      interestRate: '0.03% a day',
      source: VN_SOURCES.eighty,
      note: '“toReach” is advice: the layers use the books’ unpaid amounts. Paid and unpaid are the provisional quarters as at asOf; get_cit_quarters’ own CIT_PROVISIONAL_SHORT (paid by the fourth quarter’s day) is in issues when it applies.',
    };
  }

  // ---------------------------------------------------------------- FCT
  if (cit) {
    // The contractor's CIT paid (get_cit_quarters' fctPayments) in the window.
    for (const doc of await ledgerDocs(fyo, [cit], win, asOf)) {
      if (!fctCitPayments.has(doc.name)) continue;
      // Issue 400: often in one entry with the contractor's VAT.
      const p = payPart(doc, [cit], null);
      const all = p.mixed.length ? -netCredit(doc, cit) : p.pay;
      const [part, whole] = fctOfOpening.get(doc.name) ?? [ZERO, WHOLE];
      const pay =
        all - roundHalfAwayFromZero((all * part) / whole, companyDecimals(fyo));
      if (pay > ZERO) {
        fctPayments.push({ ...ref(doc), amount: pay });
        fctCitPaid += pay;
      }
    }
  }
  if (fctItems.length || fctOpening > ZERO || fctPayments.length) {
    const opening =
      fctOpening > ZERO
        ? obligation({
            id: 'vn-fct-opening',
            kind: 'FCT',
            label: `Foreign contractor VAT withheld before ${win}`,
            country: 'VN',
            period: null,
            accounts: [...outs],
            amount: fctOpening,
            currency,
            basis: 'owed',
            method: 'ledgerMovement',
            source: `33311 on foreign contractors’ documents before ${win}`,
            date: {
              used: null,
              basis: 'none',
              reason: 'an earlier period: its due day is not read here',
            },
            layer: 1,
            queue: 'vn-fct',
          })
        : null;
    const { overpaid } = allocate(
      opening,
      fctItems,
      fctPayments,
      fctCorrections
    );
    if (overpaid > ZERO)
      ans.overpaid.push({ queue: 'vn-fct', amount: overpaid });
    if (opening) ans.obligations.push(opening);
    ans.obligations.push(...fctItems);
    const fctUnpaid = sum(
      [opening, ...fctItems].filter((o): o is Obligation => !!o).map(unpaidOf)
    );
    // Issue 402: until the owner chooses them, no return has the VAT withheld for them.
    const setAside = fctItems.filter(
      (o) => (o.period?.from ?? '') >= VAT_RETURN_FORM_FROM
    );
    for (const year of new Set(
      setAside.map((o) => (o.period?.from ?? '').slice(0, 4))
    )) {
      if (await savedContractorsInUse(setups, year)) continue;
      const entries = setAside
        .filter((o) => o.period?.from.startsWith(year))
        .map((o) => o.id.replace('vn-fct-', ''));
      ans.issues.push({
        code: 'CONTRACTORS_NOT_CHOSEN',
        year,
        entries,
        message: `${entries.join(
          ', '
        )} withheld VAT for foreign contractors, and the VAT returns of ${year} have none chosen, so they don’t deduct it: the company’s own VAT can show as due here, or in another month, when it isn’t. Before the owner pays it, ask them to choose the contractors on the VAT return page (get_vat_return’s fctCandidates lists them).`,
      });
    }
    if (countedAsTheirs.length)
      ans.issues.push({
        code: 'FCT_VAT_PAYMENT_UNNAMED',
        entries: countedAsTheirs.map((x) => x.name),
        countedAs: 'contractors',
        amount: money(sum(countedAsTheirs.map((x) => x.amount))),
        message: `${countedAsTheirs
          .map((x) => x.name)
          .join(
            ', '
          )} took VAT off 33311 without naming a contractor. Going by what was due, ${money(
          sum(countedAsTheirs.map((x) => x.amount))
        )} of it is counted as VAT withheld for foreign contractors, not as the company’s own VAT. Ask the owner what the tax payment slip says. If it was the company’s own VAT, that VAT is paid already, though it shows as unpaid here: don’t tell the owner to pay it again. The next such payment should link the voucher that withheld it (the journal entry’s links), so it counts against the contractor’s tax.`,
      });
    const theirs = sum([...ownVatPaysUnnamed.values()]);
    if (fctUnpaid > ZERO && ownVatPaysUnnamed.size)
      ans.issues.push({
        code: 'FCT_VAT_PAYMENT_UNNAMED',
        entries: [...ownVatPaysUnnamed.keys()],
        countedAs: 'own',
        message: `Foreign contractor tax withheld is still unpaid (${money(
          fctUnpaid
        )}), and ${[...ownVatPaysUnnamed.keys()].join(
          ', '
        )} paid VAT without naming a contractor: going by what was due, it is counted as the company’s own VAT. Ask the owner what the tax payment slip says. If one of them paid a contractor’s VAT, that tax is paid already, though it shows as unpaid here: don’t tell the owner to pay it again. The company’s own VAT, of up to ${money(
          theirs < fctUnpaid ? theirs : fctUnpaid
        )}, is then still owed, though it shows as paid. The next such payment should link the voucher that withheld it (the journal entry’s links), so it counts against the contractor’s tax.`,
      });
  }
  /**
   * The contractors' part of 3334 at asOf: withheld in the window less its
   * payments (get_cit_quarters keeps both out of the quarters).
   */
  function fctCitBalance(): Units {
    return (
      sum(fctItems.map((o) => (o.extra?.cit as Units | undefined) ?? ZERO)) -
      fctCitPaid
    );
  }

  // ------------------------------------------------- PIT and insurance
  if (pit && payable) {
    ans.coveredAccounts.push(pit);
    await payrollQueue({
      key: 'vn-pit',
      kind: 'PIT withheld',
      accounts: [pit],
      group: 'quarter',
      layer: 2,
      source: '3335 ledger (as get_pit_return’s tie)',
      dateOf: (to) => {
        const d = taxDeadline('quarter', to);
        return d
          ? {
              ...ruleDate(d),
              source: `${d.source}; ${VN_SOURCES.pitQuarterly}`,
            }
          : ruleDate(null);
      },
      other: 'tax',
      to: 'the tax office',
      // Declared with the VAT (Issue 410); not saved: the earlier day.
      otherPeriod: (month) => {
        const quarterly =
          vatStretches.filter((x) => x.from <= month).pop()?.months === 3;
        const key = quarterly ? quarterOf(month) : month;
        const span = quarterly
          ? quarterSpan(key)
          : { from: `${month}-01`, to: monthEnd(month) };
        return {
          key,
          ...span,
          date: ruleDate(taxDeadline(quarterly ? 'quarter' : 'month', span.to)),
        };
      },
    });
  }
  const ins = {
    bhxh: facts.insuranceAccounts?.bhxh ?? payrollCodes.bhxh,
    bhyt: facts.insuranceAccounts?.bhyt ?? payrollCodes.bhyt,
    bhtn: facts.insuranceAccounts?.bhtn ?? payrollCodes.bhtn,
  };
  ans.choices.insuranceAccounts = {
    value: ins,
    from: facts.insuranceAccounts ? 'argument' : 'chart',
    note:
      orgType === 'tt99'
        ? 'Circular 99: BHTN on 3386'
        : 'Circular 133: BHTN on 3385; 3386 (deposits received) is never read as insurance',
  };
  const insNames = (
    await Promise.all(
      Object.values(ins).map(async (c) => ({
        code: c,
        name: await codeOf(fyo, c),
      }))
    )
  ).filter((x): x is { code: string; name: string } => !!x.name);
  if (payable && insNames.length) {
    ans.coveredAccounts.push(...insNames.map((x) => x.name));
    await payrollQueue({
      key: 'vn-insurance',
      kind: 'insurance',
      accounts: insNames.map((x) => x.name),
      group: 'month',
      layer: 2,
      source: `${insNames
        .map((x) => x.code)
        .join(', ')} payroll credits (BHXH, BHYT, BHTN)`,
      other: 'staff',
      to: 'the insurer',
      paidAhead: true,
      benefits: insNames.find((x) => x.code === ins.bhxh)?.name,
      dateOf: (to) =>
        to < '2025-07-01'
          ? {
              used: null,
              basis: 'none',
              reason:
                'Social Insurance Law 41/2024 is in force from 2025-07-01',
            }
          : (() => {
              const used = monthEnd(addMonths(monthOf(to), 1));
              return {
                used,
                basis: 'rule' as const,
                source: VN_SOURCES.insurance,
                ...(isWeekend(used) ? { onWeekend: true } : {}),
                note: VN_SOURCES.insuranceWeekend,
              };
            })(),
    });
    // Other 338x credited in payroll entries: possibly insurance elsewhere.
    const others = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber', 'isGroup'],
      })) as { name: string; accountNumber?: string; isGroup?: unknown }[]
    ).filter(
      (a) =>
        !a.isGroup &&
        (a.accountNumber ?? '').startsWith('338') &&
        !['3382', '3388', ...Object.values(ins)].includes(
          a.accountNumber ?? ''
        ) &&
        !(orgType !== 'tt99' && a.accountNumber === '3386')
    );
    const flagged: string[] = [];
    for (const doc of await ledgerDocs(
      fyo,
      others.map((a) => a.name),
      win,
      asOf
    ))
      if (
        doc.rows.some((r) => r.account === payable && r.debit !== r.credit) &&
        others.some((a) => netCredit(doc, a.name) > ZERO)
      )
        flagged.push(doc.name);
    if (flagged.length)
      ans.issues.push({
        code: 'POSSIBLE_INSURANCE_ON_OTHER_ACCOUNT',
        entries: flagged,
        message: `${flagged.join(
          ', '
        )} credit another 338x account in a payroll entry (with 3341): possibly insurance on another account. Pass insuranceAccounts to read it.`,
      });
  }
  const union = await codeOf(fyo, payrollCodes.tradeUnion);
  if (union && payable) {
    ans.coveredAccounts.push(union);
    await payrollQueue({
      key: 'vn-trade-union',
      kind: 'trade-union fee',
      accounts: [union],
      group: 'month',
      layer: 2,
      source: '3382 payroll credits (KPCĐ)',
      dateOf: (to) => {
        const used = monthEnd(addMonths(monthOf(to), 1));
        return used < '2026-05-16'
          ? {
              used: null,
              basis: 'none',
              reason:
                'No last day was set for this month: the fee was to be paid together with the insurance, so its time has passed. If you haven’t paid it, pay it before the later ones, or ask the union.',
            }
          : {
              used,
              basis: 'rule',
              source: VN_SOURCES.tradeUnion,
              ...(isWeekend(used) ? { onWeekend: true } : {}),
              note: VN_SOURCES.tradeUnionNote,
            };
      },
      other: 'staff',
      to: 'the union',
    });
  }

  // Issue 410: other taxes owed, which this calendar doesn't list.
  const notListed = await otherTaxAccounts(fyo, asOf);
  if (notListed.length)
    ans.issues.push({
      code: 'TAX_ACCOUNTS_NOT_LISTED',
      accounts: notListed.map((x) => ({
        account: x.name,
        balance: money(x.balance),
        since: x.since,
      })),
      message: `This calendar doesn’t list the tax on ${notListed
        .map(
          (x) => `${x.name} (${money(x.balance)}, unchanged since ${x.since})`
        )
        .join(
          ', '
        )}, and it is in no amount here. Ask the accountant what is to pay and by when. Tell the owner once, and again only when a balance has changed.`,
    });

  async function payrollQueue(q: PayrollQueue) {
    payrollBooks ??= await payrollBooksOf();
    const got = await payrollQueueOf(payrollBooks, q);
    if (got.overpaid > ZERO)
      ans.overpaid.push({ queue: q.key, amount: got.overpaid });
    ans.obligations.push(...got.obligations);
    ans.ties.push(got.tie);
    ans.issues.push(...got.issues);
  }

  async function payrollBooksOf(): Promise<PayrollBooks> {
    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'isGroup'],
    })) as { name: string; accountNumber?: string; isGroup?: unknown }[];
    const under = (codes: RegExp) =>
      new Set(
        accounts
          .filter((a) => !a.isGroup && codes.test(a.accountNumber ?? ''))
          .map((a) => a.name)
      );
    const wages = under(/^334/);
    if (payable) wages.add(payable);
    return {
      fyo,
      win,
      asOf,
      currency,
      wages,
      profit: under(/^421/),
      equity: under(/^4/),
      results: under(/^[5-9]/),
      firstDay: await firstDayOf(fyo),
      costs: under(/^(6|8|15|241)/),
      bankOrCash: cash.bankOrCash,
      fines: under(/^3339/),
      suppliers: await onlySuppliers(fyo),
      payPart,
      earlyPart: payPartWith(cash, []),
    };
  }

  ans.assumptions.push(
    'Each queue lists the periods ending in the 12 months before asOf’s month and the running one; anything older is its “owed before” item (plan-235 item 6).',
    'A payment is a posted document debiting the tax account whose other lines are cash (the cash forecast’s accounts); VAT may also credit 1331 in the same entry (`offset`). Other debits not inside a return are corrections. Payments and corrections settle the oldest amount first.',
    'VAT accruing for the running period is 33311 less 1331 from its first day to asOf, by get_vat_return’s ledger classification, less [22] carried in.',
    'Only the last VAT credit carried forward counts in the VAT tie: an earlier one is already the next period’s [22].'
  );
  ans.cannotKnow.push(
    'public holidays (Tết, 30 April, 1 May, compensated days): each moves a due day later; the day given is never too late',
    'payroll not run through Pacioli: PIT and insurance hold only what the accounts show'
  );
  return ans;
}

function ref(doc: LedgerDoc) {
  return { schemaName: doc.schemaName, name: doc.name, date: doc.date };
}

async function firstDayOf(fyo: Fyo): Promise<string> {
  const [first] = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: unknown }[];
  return ledgerDateToISO(first?.date) ?? '';
}

async function onlySuppliers(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw('Party', {
    fields: ['name'],
    filters: { role: 'Supplier' },
  })) as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

/**
 * Tax accounts that no queue here reads, where they aren't zero: import VAT
 * and duty, excise, resource, land, environment and other taxes and fees. With
 * the day of the last entry on each.
 */
async function otherTaxAccounts(fyo: Fyo, asOf: string) {
  const names = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'isGroup'],
    })) as { name: string; accountNumber?: string; isGroup?: unknown }[]
  )
    .filter(
      (a) => !a.isGroup && /^(33312|333[236789])/.test(a.accountNumber ?? '')
    )
    .map((a) => a.name);
  if (!names.length) return [];
  const found = new Map<string, { balance: Units; since: string }>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'date'],
    filters: { account: ['in', names], reverted: false } as never,
  })) as {
    account: string;
    debit: unknown;
    credit: unknown;
    date: unknown;
  }[]) {
    const day = ledgerDateToISO(r.date) ?? '';
    if (day > asOf) continue;
    const x = found.get(r.account) ?? { balance: ZERO, since: '' };
    x.balance += u(r.credit) - u(r.debit);
    if (day > x.since) x.since = day;
    found.set(r.account, x);
  }
  return names
    .filter((name) => (found.get(name)?.balance ?? ZERO) !== ZERO)
    .map((name) => ({ name, ...found.get(name)! }));
}

/** The sales among `docs` that the return leaves out (ownSalesTax.ts). */
async function unclearSales(
  fyo: Fyo,
  out: string[],
  docs: { name: string }[]
): Promise<string[]> {
  if (!docs.length) return [];
  const names = docs.map((d) => d.name);
  const categoryOf = ownSalesCategories(fyo, new Set(out));
  const days = new Map(
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'date'],
        filters: { name: ['in', names] },
      })) as { name: string; date: unknown }[]
    ).map((r) => [r.name, calendarDateString(r.date as string) ?? ''])
  );
  const holding = new Set(
    (
      (await fyo.db.getAllRaw('TaxDetail', {
        fields: ['parent', 'payment_account'],
      })) as { parent: string; payment_account?: string | null }[]
    )
      .filter((d) => !!d.payment_account && out.includes(d.payment_account))
      .map((d) => d.parent)
  );
  const unclear = new Set<string>();
  for (const { parent, tax } of (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['parent', 'tax'],
    filters: { parent: ['in', names] },
  })) as { parent: string; tax?: string | null }[])
    if (
      tax &&
      holding.has(tax) &&
      !(await categoryOf(tax, days.get(parent) ?? ''))
    )
      unclear.add(parent);
  return [...unclear].sort();
}
