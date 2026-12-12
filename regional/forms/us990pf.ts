/**
 * Pacioli (#105 piece 105-4, preview): a private foundation's excise tax on
 * net investment income, pure over the year's figures by account (cents).
 *
 * - Gross investment income: Form 990-PF Part I column (b), lines 3–5
 *   (dividends and interest; rents and royalties have no accounts yet).
 * - Capital gain net income: Part I line 7 (b), from Part IV. A net loss
 *   counts as 0: it doesn't reduce other investment income and isn't
 *   carried to another year (Instructions, Part IV).
 * - Investment expenses: column (b), lines 13–23: investment management
 *   fees in full, and each management and general expense's investment
 *   share (a percent the owner sets; 0 unless set, and listed).
 * - Net investment income: line 27b, never below 0.
 * - The tax: Part V, the dated rate (1.39% for tax years beginning after
 *   2019-12-20), half up to the cent.
 *
 * A preview: never a filing (plan-105 §4; words: Product/UX B3 and
 * words-105-4).
 */
import { formatOwnerAmount, fromCents } from './us990';

export const FORM_990PF_PREVIEW_NOTE =
  'Preview: review with a US preparer. Not a filing. Pacioli never files a tax return.';

export const FOUNDATION_EXCISE_RATES: readonly {
  /** The first day a tax year may begin on for this rate. */
  effectiveFrom: string;
  /** Hundredths of a percent: 139 = 1.39%. */
  basisPoints: bigint;
  text: string;
  source: string;
  checkedOn: string;
}[] = [
  {
    effectiveFrom: '2019-12-21',
    basisPoints: 139n,
    text: '1.39%',
    source:
      'IRS, "Tax on net investment income" (www.irs.gov/charities-non-profits/private-foundations/tax-on-net-investment-income): "For tax years beginning after Dec. 20, 2019, the excise tax is 1.39% of net investment income"; Instructions for Form 990-PF (2025), Part V',
    checkedOn: '2026-12-11',
  },
];

/** The year's rate row, or null before the first row. */
export function exciseRateFor(fromDate: string) {
  let found: typeof FOUNDATION_EXCISE_RATES[number] | null = null;
  for (const r of FOUNDATION_EXCISE_RATES)
    if (fromDate >= r.effectiveFrom) found = r;
  return found;
}

/** Estimated tax is required when the year's tax is this or more (cents). */
export const ESTIMATED_TAX_FLOOR = 50000n;

// Product/UX words-105-4 §6: exempt operating foundations are said once,
// in 105-1's notCovered.
export const EXCISE_NOT_COVERED =
  "Rents, royalties and tax credits aren't counted here; the chart has no accounts for rents and royalties yet. If the foundation has any, ask your US preparer.";

export const UNREALIZED_NOTE =
  "Changes in the value of investments still held (4950 - Unrealized gains and losses on investments) aren't investment income until they're sold.";

export interface Amount {
  account: string;
  /** The year's amount in cents: income credits less debits, expenses debits less credits. */
  amount: bigint;
}

export interface SharedExpense extends Amount {
  /** The investment share in hundredths of a percent (4000 = 40%). */
  shareHundredths: bigint;
}

export interface ExciseInput {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  /** Dividends and interest (column (b), lines 3–4). */
  income: Amount[];
  /** Gains and losses on investments sold (Part IV). */
  gains: Amount[];
  /** Investment management fees: in column (b) in full. */
  fees: Amount[];
  /** Management and general expenses, each with its share (0 listed). */
  shared: SharedExpense[];
  /** Debits to 2600 - Excise tax payable dated in the year (cents). */
  paidInYear: bigint;
  /**
   * What 2600 owed at the year's start (its opening credit balance, cents):
   * last year's tax still unpaid. The year's payments settle it first
   * (Product/UX words-105-4 S3).
   */
  owedAtStart: bigint;
}

export interface ExcisePreview {
  status: 'preview';
  statusNote: string;
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  investmentIncome: {
    total: string;
    accounts: { account: string; amount: string }[];
  };
  capitalGain: {
    /** What counts on line 7: the net gain, or 0 on a net loss. */
    counted: string;
    net: string;
    lossNote: string | null;
    accounts: { account: string; amount: string }[];
  };
  investmentExpenses: {
    total: string;
    fees: { account: string; amount: string }[];
    shared: {
      account: string;
      amount: string;
      share: string;
      counted: string;
      words: string;
    }[];
    /** Said when no shared expense has a share above 0. */
    noShareNote: string | null;
  };
  netInvestmentIncome: string;
  rate: {
    text: string;
    effectiveFrom: string;
    source: string;
    checkedOn: string;
  };
  tax: string;
  paidInYear: string;
  owedAtStart: string;
  /** Of the year's payments, what settled last year's tax. */
  settledPrior: string;
  /** The year's payments less what settled last year's tax. */
  estimatedPaid: string;
  leftToPay: string;
  /**
   * true when 2600 owed nothing at the start, so a payment of last year's
   * tax can't be told apart: leftToPay is then a floor ("at least").
   */
  leftIsFloor: boolean;
  headline: string;
  lines: string[];
  paymentNote: string;
  unrealizedNote: string;
  notCovered: string;
}

const money = (c: bigint) => formatOwnerAmount(c);
const sum = (xs: readonly Amount[]) => xs.reduce((a, x) => a + x.amount, 0n);
const number = (account: string) => /^(\d+)/.exec(account)?.[1] ?? account;

/** "40", "12.5", "33.33" from hundredths of a percent. */
export function shareText(h: bigint): string {
  const w = h / 100n;
  const f = h % 100n;
  if (f === 0n) return String(w);
  return `${w}.${String(f).padStart(2, '0').replace(/0$/, '')}`;
}

/** a × h / 10000, half up (a ≥ 0). */
const part = (a: bigint, h: bigint) =>
  a <= 0n ? 0n : (a * h * 2n + 10000n) / 20000n;

/** "4911 and 4910", "4911, 4910 and 4912". */
function andList(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export function excisePreview(input: ExciseInput): ExcisePreview {
  const rate = exciseRateFor(input.fromDate);
  if (!rate)
    throw new RangeError(
      `Pacioli figures the excise tax at ${FOUNDATION_EXCISE_RATES[0].text}, the rate for tax years that begin after 2019-12-20. The ${input.fiscalYear} year began ${input.fromDate}, so ask your US preparer about that year.`
    );
  const year = input.fiscalYear;
  const income = sum(input.income);
  const net = sum(input.gains);
  const counted = net > 0n ? net : 0n;
  const fees = sum(input.fees);
  const shared = input.shared.map((x) => {
    const c = part(x.amount, x.shareHundredths);
    return {
      account: x.account,
      amount: fromCents(x.amount),
      share: shareText(x.shareHundredths),
      counted: fromCents(c),
      c,
      words:
        x.shareHundredths > 0n
          ? `${shareText(x.shareHundredths)}% of ${x.account} (${money(
              c
            )} of ${money(x.amount)}) is counted as an investment expense.`
          : '',
    };
  });
  const sharedTotal = shared.reduce((a, x) => a + x.c, 0n);
  const expenses = fees + sharedTotal;
  const nii0 = income + counted - expenses;
  const nii = nii0 > 0n ? nii0 : 0n;
  const tax = (nii * rate.basisPoints * 2n + 10000n) / 20000n;
  const owed = input.owedAtStart > 0n ? input.owedAtStart : 0n;
  const settled = input.paidInYear < owed ? input.paidInYear : owed;
  const estimated = input.paidInYear - settled;
  const left = tax - estimated;
  const floor = owed === 0n && input.paidInYear > 0n;
  const prior = String(Number(year) - 1);

  const headline =
    nii > 0n
      ? `Net investment income ${money(nii)} × ${
          rate.text
        } = excise tax ${money(
          tax
        )} (a preview). Estimated tax payments are needed when the year's tax is ${money(
          ESTIMATED_TAX_FLOOR
        )} or more.`
      : `Net investment income for ${year} is 0.00, so there's no excise tax.`;

  // Product/UX words-105-4 §1: the chart's names in full, number first.
  const byNumber = (xs: Amount[]) =>
    xs
      .filter((x) => x.amount !== 0n)
      .map((x) => x.account)
      .sort((a, b) => number(a).localeCompare(number(b)));
  const incomeNos = byNumber(input.income);
  const gainNos = byNumber(input.gains);
  const feeNames = input.fees
    .filter((x) => x.amount !== 0n)
    .map((x) => x.account);
  const lines = [
    `Investment income: ${money(income)}${
      incomeNos.length ? ` (${andList(incomeNos)})` : ''
    }.`,
    `Capital gains: ${money(counted)}${
      gainNos.length ? ` (${andList(gainNos)})` : ''
    }.`,
    `Investment expenses: ${money(expenses)}${
      feeNames.length || sharedTotal > 0n
        ? ` (${[
            ...feeNames,
            ...(sharedTotal > 0n
              ? ['the part of other expenses counted as investment expenses']
              : []),
          ].join(', and ')})`
        : ''
    }.`,
    `Net investment income: ${money(income)} + ${money(counted)} − ${money(
      expenses
    )} = ${money(nii0)}${nii0 < 0n ? `, counted as ${money(0n)}` : ''}.`,
  ];
  const lossNote =
    net < 0n
      ? `Investments sold in ${year} at a net loss of ${money(
          -net
        )}: the capital gain counts as ${money(
          0n
        )}. The loss doesn't reduce other investment income and isn't carried to another year.`
      : null;
  const noShareNote = input.shared.some((x) => x.shareHundredths > 0n)
    ? null
    : 'No part of the other management and general expenses is counted as an investment expense. If part of one goes to managing the investments, ask your agent to set how much of it counts, or ask your US preparer.';

  // Product/UX words-105-4 §4 and its S3: the year's payments settle what
  // 2600 owed at the start (last year's tax) first; when it owed nothing,
  // a payment of last year's tax can't be told apart, so "at least".
  const paidIn = `Paid in ${year} from 2600 - Excise tax payable: ${money(
    input.paidInYear
  )}.`;
  const choose =
    "Your preparer chooses on the return whether the difference is refunded or credited to next year's tax.";
  const paymentNote =
    input.paidInYear === 0n
      ? tax >= ESTIMATED_TAX_FLOOR
        ? `No estimated tax is recorded as paid for ${year} yet, and the year's tax is ${money(
            tax
          )}, so estimated payments are needed. Your preparer works out any penalty for paying late.`
        : ''
      : floor
      ? estimated > tax
        ? `Paid in ${year} from 2600 - Excise tax payable: ${money(
            input.paidInYear
          )}, ${money(
            estimated - tax
          )} more than ${year}'s tax. If any of it settled ${prior}'s tax, it isn't ${year}'s estimated tax. Otherwise ${choose[0].toLowerCase()}${choose.slice(
            1
          )}`
        : `${paidIn} If any of it settled ${prior}'s tax, it isn't ${year}'s estimated tax. Left to pay for ${year}: at least ${money(
            left
          )}.`
      : `${paidIn} Of that, ${money(
          settled
        )} settled ${prior}'s tax, which 2600 - Excise tax payable held at the start of the year; estimated tax paid for ${year}: ${money(
          estimated
        )}. ${
          estimated > tax
            ? `That is ${money(estimated - tax)} more than the tax. ${choose}`
            : `Left to pay for ${year}: ${money(left)}.`
        }`;

  return {
    status: 'preview',
    statusNote: FORM_990PF_PREVIEW_NOTE,
    fiscalYear: year,
    fromDate: input.fromDate,
    toDate: input.toDate,
    investmentIncome: {
      total: fromCents(income),
      accounts: input.income.map((x) => ({
        account: x.account,
        amount: fromCents(x.amount),
      })),
    },
    capitalGain: {
      counted: fromCents(counted),
      net: fromCents(net),
      lossNote,
      accounts: input.gains.map((x) => ({
        account: x.account,
        amount: fromCents(x.amount),
      })),
    },
    investmentExpenses: {
      total: fromCents(expenses),
      fees: input.fees.map((x) => ({
        account: x.account,
        amount: fromCents(x.amount),
      })),
      shared: shared.map(({ c: _c, ...x }) => x),
      noShareNote,
    },
    netInvestmentIncome: fromCents(nii),
    rate: {
      text: rate.text,
      effectiveFrom: rate.effectiveFrom,
      source: rate.source,
      checkedOn: rate.checkedOn,
    },
    tax: fromCents(tax),
    paidInYear: fromCents(input.paidInYear),
    owedAtStart: fromCents(owed),
    settledPrior: fromCents(settled),
    estimatedPaid: fromCents(estimated),
    leftToPay: fromCents(left > 0n ? left : 0n),
    leftIsFloor: floor,
    headline,
    lines,
    paymentNote,
    unrealizedNote: UNREALIZED_NOTE,
    notCovered: EXCISE_NOT_COVERED,
  };
}
