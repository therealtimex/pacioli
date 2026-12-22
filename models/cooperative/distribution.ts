/**
 * Pacioli (#113 C4, task i113; plan team/task/i113/plan.md, plan-113 row C4;
 * words W6 in team/agent-dev/words-113.md with Product/UX's S4s): a
 * cooperative's year's income distribution (Law on Cooperatives 2023,
 * Art. 84, 85.1, 86, 89.1). A preview until a Vietnamese accountant has
 * answered Q-113-C2, C4, C5 and C9.
 *
 * - **Income after tax:** the fiscal year's income − expense, closing
 *   entries left out. A loss (or nothing) is refused: nothing is
 *   distributed, and a loss is carried (Art. 89).
 * - **From members, from others, the indivisible fund's own** (issue 265,
 *   Decree 113/2024 Art. 20): models/cooperative/yearSides.ts. Not known
 *   while any amount has no side (DISTRIBUTION_NOT_KNOWN).
 * - **The funds:** each takes its share of each side; indivisible funds
 *   first (Art. 86's lead-in). Never reads a fund's balance (C3).
 * - **3a:** the internal remainder by use (the charter's share, business
 *   under a member's written agreement) and the rest by capital. **3b:** the
 *   external remainder by the charter's basis.
 * - **Capital** is capital-days (capital held × days held) on the members'
 *   capital account over the year (Q-113-C2). Labour contribution isn't
 *   counted (Q-113-C5).
 * - **Exact:** every split is by largest remainder in the currency's
 *   smallest unit (models/ownership/dayShares.ts), so the funds and the
 *   members' amounts add up to the income after tax exactly.
 * - **The entry:** Dr 4211 / Cr each fund / Cr payable to members, one row
 *   per member naming them; its reference "Income distribution {year}".
 *   At posting (assertDistributionPostable, DISTRIBUTION_STALE) its rows
 *   must still be the distribution as it is then.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  AgreementOn,
  agreementOn,
  agreementsInForce,
  yearOfNothing,
} from 'models/cooperative/agreements';
import {
  charterChanges,
  charterOn,
  CharterChange,
  COOPERATIVE,
  LEFT,
  memberRows,
  MemberRow,
  memberStatusOn,
  membersCapitalAccountOf,
  percentWords,
  WHOLE,
} from 'models/cooperative/cooperative';
import {
  CountedInvoice,
  countedMarks,
} from 'models/cooperative/memberTransaction';
import { LineValues } from 'models/cooperative/lineValues';
import {
  shareByLines,
  SideAmounts,
  wholeWeights,
} from 'models/cooperative/sideShares';
import {
  EntryAmount,
  MemberLine,
  PendingAmount,
  weightOf,
  YearSides,
  yearSides,
} from 'models/cooperative/yearSides';
import { namedDistributions } from 'models/cooperative/yearStatements';
import { fiscalYearOf } from 'models/fiscalYear';
import { organizationTypeOn } from 'models/organizationType';
import {
  add,
  addDays,
  daysBetween,
  largestRemainder,
  q,
  Q,
} from 'models/ownership/dayShares';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { getCurrencyMinorUnit } from 'utils/currency';

export const DISTRIBUTION_REFERENCE = 'Income distribution';
const REFERENCE_RE = /^Income distribution (\d{4})$/;
export const distributionReference = (fiscalYear: string) =>
  `${DISTRIBUTION_REFERENCE} ${fiscalYear}`;
export const RETAINED_LEAF = '4211';

/**
 * Task co1 (issue 265; finance-architect's words): said with the figures, on
 * the draft and on its approval. An accountant checks the split before
 * members are paid, and what the rules leave open.
 */
const SPLIT_FIRST =
  "Don't approve this distribution, pay members from it, or give its split to the tax office, before an accountant has checked the split between members and others.";
const SPLIT_RULE =
  "Pacioli splits the year's income by what each amount was for: only costs directly related to business with members come off the income from members (Decree 113/2024 Art. 20; from 2027-02-01, Decree 440/2026 Art. 24).";
const NOT_SEPARABLE_RULE =
  "The owner stated that this year's income can't be separated, so everything except the indivisible fund's own income counts as from others (Law 17/2023 Art. 85).";
const SPLIT_OPEN =
  'The rules leave these points open, and the answers can change the amounts for the funds and for each member.';
/** What the rules leave open (VN-Q25, Q26, Q30, Q31, Q33). */
const OPEN_POINTS = [
  'Whether management costs may also be shared between members and others when income is distributed, and on what basis: Pacioli uses the basis the owner stated.',
  "Whether members' produce that the cooperative buys and resells is income from members: Pacioli counts it as from others unless the owner marked it.",
  "Whether a loss on one side comes off the other side's income: Pacioli does that.",
  'How much income tax each side bears: Pacioli uses the amounts the owner stated.',
  "How much income is exempt from tax because it forms the indivisible fund (Decree 320/2025 Art. 4): Pacioli doesn't work it out.",
];
const SPLIT_LAST =
  "If the accountant's amounts for the year are already posted as an ordinary journal entry, the year is done: don't draft, approve or post another distribution, or members are credited twice. The owner can name that entry on the Income distribution page, and Pacioli then refuses another.";
const splitNote = (rule: string, points: readonly string[]) =>
  [
    SPLIT_FIRST,
    rule,
    SPLIT_OPEN,
    ...points.map((p, i) => `(${i + 1}) ${p}`),
    SPLIT_LAST,
  ].join(' ');

export const DISTRIBUTION_SPLIT_NOTE = splitNote(SPLIT_RULE, OPEN_POINTS);
/** For a year the owner says can't be separated: only two points stay open. */
export const DISTRIBUTION_NOT_SEPARABLE_NOTE = splitNote(
  NOT_SEPARABLE_RULE,
  OPEN_POINTS.slice(3)
);
const PREVIEW =
  "A preview until a Vietnamese accountant has reviewed it: capital is counted by days held, and labour contribution isn't counted (Law on Cooperatives 2023, Art. 86).";
export const DISTRIBUTION_PREVIEW_NOTE = `${DISTRIBUTION_SPLIT_NOTE} ${PREVIEW}`;
/** The note first among a year's figures. */
export const previewNote = (notSeparable: boolean) =>
  notSeparable
    ? `${DISTRIBUTION_NOT_SEPARABLE_NOTE} ${PREVIEW}`
    : DISTRIBUTION_PREVIEW_NOTE;
export const CAPITAL_DAYS_WORDS = 'Capital-days are capital held × days held.';

export class DistributionError extends ValidationError {
  code: string;
  constructor(
    code: string,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'DistributionError';
    this.code = code;
    this.more = { code, ...more };
  }
}

/** DISTRIBUTION_NOT_KNOWN, with the year as far as it is known. */
export class SplitNotKnownError extends DistributionError {
  constructor(
    message: string,
    more: Record<string, unknown>,
    readonly year: YearSides,
    /** Agreements to record before use is known, beside `year.pending`. */
    readonly useWaits: readonly PendingAmount[],
    readonly decimals: number
  ) {
    super('DISTRIBUTION_NOT_KNOWN', message, more);
  }
}

/* ------------------------------------------------------------------ */
/* Units                                                                */
/* ------------------------------------------------------------------ */

const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

function currencyOf(fyo: Fyo): string {
  return (fyo.singles.SystemSettings?.currency as string) || '';
}

/** The company currency's decimals (VND: 0). */
export function unitDecimals(fyo: Fyo): number {
  return getCurrencyMinorUnit(currencyOf(fyo))?.decimals ?? 2;
}

/** A ledger amount in the currency's smallest unit, half away from zero. */
function unitsOf(fyo: Fyo, v: unknown, dec: number): bigint {
  const m = fyo.pesa(String(v ?? 0) || '0');
  return BigInt(m.mul(10 ** dec).round(0));
}

/** Units as a decimal string ("100000000", "12.50"). */
export function unitsToString(u: bigint, dec: number): string {
  if (!dec) return u.toString();
  const neg = u < 0n;
  const s = (neg ? -u : u).toString().padStart(dec + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -dec)}.${s.slice(-dec)}`;
}

/** n/d as a percentage, half up to 4 places: "66.6667%". */
export function fractionPercent(f: Q): string {
  if (f.d <= 0n || f.n <= 0n) return '0%';
  const v = (f.n * 2_000_000n + f.d) / (2n * f.d);
  const s = v.toString().padStart(5, '0');
  const out = `${s.slice(0, -4)}.${s.slice(-4)}`
    .replace(/0+$/, '')
    .replace(/\.$/, '');
  return `${out}%`;
}

const grouped = (n: bigint) =>
  n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/* ------------------------------------------------------------------ */
/* The shape                                                            */
/* ------------------------------------------------------------------ */

export interface DistributionFund {
  name: string;
  account: string;
  indivisible: boolean;
  /** Hundredths of a percent. */
  internalShare: number;
  externalShare: number;
  fromMembers: bigint;
  fromOthers: bigint;
  /** The indivisible fund's own income (issue 267); 0 for other funds. */
  ownIncome: bigint;
  amount: bigint;
}

export interface DistributionMember {
  party: string;
  /** Their kind on the year's last day, or `left`. */
  memberKind: string;
  use: bigint;
  capitalDays: bigint;
  useFraction: Q;
  capitalFraction: Q;
  /** Internal by use, plus external by use when that is the basis. */
  byUse: bigint;
  /** Internal by capital, plus external by capital when that is the basis. */
  byCapital: bigint;
  total: bigint;
  words: string;
}

/**
 * task d113 (Product/UX S3-5): a fallback that changes the figures, to
 * word beside the line it changes. MEMBERS_NO_INCOME / OTHERS_NO_INCOME:
 * all of the income is the other side's; NO_MEMBER_SALES: no sales marked
 * With members; NOT_MEMBER_THAT_DAY: invoices marked With members whose
 * party wasn't an official member on their date (`amount` before tax),
 * counted as with others; UNNAMED_CAPITAL: capital on rows naming no member
 * (`amount`); NO_USE / NO_CAPITAL: the members' share goes by the other
 * measure; OTHERS_BY_USE / OTHERS_BY_CAPITAL: income from others goes by
 * that measure, not the charter's.
 */
export interface DistributionFallback {
  code:
    | 'MEMBERS_NO_INCOME'
    | 'OTHERS_NO_INCOME'
    | 'NO_MEMBER_SALES'
    | 'NOT_MEMBER_THAT_DAY'
    | 'OUTSIDE_AGREEMENT'
    | 'UNNAMED_CAPITAL'
    | 'NO_USE'
    | 'NO_CAPITAL'
    | 'OTHERS_BY_USE'
    | 'OTHERS_BY_CAPITAL';
  amount?: bigint;
}

/**
 * Issue 265: a party whose invoices are marked With members but who wasn't
 * an official member on their dates, with the members register's changes
 * for them (`left`: from their last day), so the owner can see which of the
 * two is wrong.
 */
export interface DistributionNotCounted {
  party: string;
  invoices: {
    schemaName: string;
    name: string;
    date: string;
    amount: bigint;
  }[];
  membership: { kind: string; from: string }[];
}

/**
 * Issue 265: a member's invoices marked With members on days their written
 * agreement doesn't cover: business with others (Law 17/2023 Art. 4(2)).
 */
export interface DistributionOutsideAgreement {
  party: string;
  invoices: DistributionNotCounted['invoices'];
  agreements: { began: string; ended: string }[];
  /** Fiscal years for which the owner said nothing is in writing. */
  nothingIn: string[];
}

export interface IncomeDistribution {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  yearWords: string;
  decimals: number;
  charter: CharterChange;
  incomeAfterTax: bigint;
  basis: {
    revenue: bigint;
    /** Management and other shared costs, on the basis the owner stated. */
    shared: bigint;
    tax: bigint;
    /** Each side before income tax, then after it; one can be below zero. */
    beforeTax: SideAmounts | null;
    sides: SideAmounts | null;
    notSeparable: boolean;
  };
  internal: bigint;
  external: bigint;
  funds: DistributionFund[];
  internalRemainder: bigint;
  externalRemainder: bigint;
  /** Of the internal remainder. */
  internalByUse: bigint;
  internalByCapital: bigint;
  externalByUse: bigint;
  externalByCapital: bigint;
  totalUse: bigint;
  totalCapitalDays: bigint;
  members: DistributionMember[];
  notes: string[];
  /** task d113 (Product/UX S3-5): the notes' fallbacks, as codes. */
  fallbacks: DistributionFallback[];
  /** NOT_MEMBER_THAT_DAY's parties, by name. */
  notCounted: DistributionNotCounted[];
  /** OUTSIDE_AGREEMENT's members, by name. */
  outsideAgreement: DistributionOutsideAgreement[];
  /**
   * Journal entries' income that counts with members but in nobody's use,
   * by member; empty when use decides no share.
   */
  entriesNotInUse: Pick<DistributionNotCounted, 'party' | 'invoices'>[];
  /** Financial income not on the indivisible fund's side, by line. */
  interest: PendingAmount[];
  fundHasInterest: boolean;
  words: string[];
  accounts: { retained: string | null; capital: string | null };
}

/* ------------------------------------------------------------------ */
/* Reads                                                                */
/* ------------------------------------------------------------------ */

/** The fiscal year that starts in `fiscalYear` (YYYY). */
export async function distributionYear(
  fyo: Fyo,
  fiscalYear: string
): Promise<{ fromDate: string; toDate: string }> {
  if (!/^\d{4}$/.test(fiscalYear))
    throw new DistributionError(
      'DISTRIBUTION_YEAR',
      `"${fiscalYear}" isn't a year: give the calendar year the fiscal year begins in, such as 2026. Nothing was drafted.`,
      { field: 'fiscalYear' }
    );
  // The fiscal year holding the stated start's month-day in that year.
  const probe = await fiscalYearOf(fyo, `${fiscalYear}-12-31`);
  let fy = probe;
  if (!fy.start.startsWith(fiscalYear)) {
    const earlier = await fiscalYearOf(fyo, addDays(fy.start, -1));
    if (earlier.start.startsWith(fiscalYear)) fy = earlier;
  }
  return { fromDate: fy.start, toDate: fy.end };
}

const yearWordsOf = (fiscalYear: string, from: string, to: string) =>
  from === `${fiscalYear}-01-01` && to === `${fiscalYear}-12-31`
    ? fiscalYear
    : `fiscal year ${fiscalYear}`;

async function closingEntryNames(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { entryType: 'Closing Entry' },
  })) as { name: string }[];
  return new Set(rows.map((r) => String(r.name)));
}

/**
 * An invoice's amount before tax in the company's currency, in units: after
 * its discounts, once afterDiscounts has read them.
 */
const netUnits = (fyo: Fyo, r: CountedInvoice, dec: number): bigint =>
  unitsOf(
    fyo,
    inBooks(
      fyo.pesa(String(r.netTotal ?? 0)),
      Number(r.exchangeRate ?? 1) || 1
    ),
    dec
  );

/**
 * The year's invoices with their totals after their discounts: use counts what was
 * charged, as the income it shares out does (Circular 71/2024, account 521).
 */
async function afterDiscounts(
  marks: Map<string, CountedInvoice>,
  values: LineValues,
  year: { from: string; to: string }
): Promise<Map<string, CountedInvoice>> {
  const out = new Map<string, CountedInvoice>();
  for (const [name, r] of marks) {
    const net =
      r.date >= year.from && r.date <= year.to
        ? await values.netOf(r.schemaName, name)
        : null;
    out.set(name, net === null ? r : { ...r, netTotal: net });
  }
  return out;
}

/**
 * The split before issue 265's step 4: by supplier, and other costs by the
 * year's revenue ratio. Wrong by the decree; kept only to know a draft made
 * under it, so its refusal can say Pacioli's split was corrected.
 */
function ratioSplit(y: Awaited<ReturnType<typeof yearFigures>>): SideAmounts {
  const P = y.incomeAfterTax;
  // Internal = Ri − Ci − U·Ri/R, exact over R.
  const R = y.revenue;
  const num =
    R > 0n
      ? (y.internalRevenue - y.internalCosts) * R -
        y.otherCosts * y.internalRevenue
      : y.internalRevenue - y.internalCosts;
  const den = R > 0n ? R : 1n;
  if (num <= 0n) return { members: 0n, others: P, fund: 0n };
  if (num >= P * den) return { members: P, others: 0n, fund: 0n };
  const split = largestRemainder(P, [
    { party: 'internal', f: q(num, den * P) },
    { party: 'external', f: q(den * P - num, den * P) },
  ]);
  return {
    members: split.get('internal') ?? 0n,
    others: split.get('external') ?? 0n,
    fund: 0n,
  };
}

/** The old split's figures, in units (ratioSplit). */
async function yearFigures(
  fyo: Fyo,
  sales: Map<string, CountedInvoice>,
  purchases: Map<string, CountedInvoice>,
  from: string,
  to: string,
  dec: number
) {
  const roots = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'rootType'],
      })) as Record<string, unknown>[]
    ).map((r) => [String(r.name), String(r.rootType)])
  );
  const closing = await closingEntryNames(fyo);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false } as never,
  })) as Record<string, unknown>[];
  let revenue = 0n;
  let costs = 0n;
  let internalRevenue = 0n;
  let internalCosts = 0n;
  let externalCosts = 0n;
  for (const r of rows) {
    const d = String(r.date).slice(0, 10);
    if (d < from || d > to) continue;
    const root = roots.get(String(r.account));
    if (root !== 'Income' && root !== 'Expense') continue;
    const type = String(r.referenceType ?? '');
    const ref = String(r.referenceName ?? '');
    if (type === ModelNameEnum.JournalEntry && closing.has(ref)) continue;
    const net = unitsOf(fyo, r.debit, dec) - unitsOf(fyo, r.credit, dec);
    if (root === 'Income') {
      revenue -= net;
      if (
        type === ModelNameEnum.SalesInvoice &&
        sales.get(ref)?.mark === 'internal'
      )
        internalRevenue -= net;
    } else {
      costs += net;
      if (type === ModelNameEnum.PurchaseInvoice) {
        const mark = purchases.get(ref)?.mark;
        if (mark === 'internal') internalCosts += net;
        else if (mark === 'external') externalCosts += net;
      }
    }
  }
  return {
    incomeAfterTax: revenue - costs,
    revenue,
    internalRevenue,
    internalCosts,
    externalCosts,
    otherCosts: costs - internalCosts - externalCosts,
  };
}

/**
 * Per member, the year's use by sales, in units: only the lines on the
 * members' side of the split. Counting a sale from before the member's
 * agreement would pay too much out by use (issue 265).
 */
async function useBySales(
  fyo: Fyo,
  charter: CharterChange,
  sales: ReadonlyMap<string, CountedInvoice>,
  memberLines: ReadonlyMap<string, MemberLine[]>,
  dec: number
): Promise<Map<string, bigint>> {
  const { useMeasureItemGroup: group, useMeasureAccount: account } = charter;
  const groups = group ? await itemGroups(fyo) : null;
  const out = new Map<string, bigint>();
  for (const [name, lines] of memberLines) {
    const inv = sales.get(name);
    if (!inv) continue;
    const counts = (l: MemberLine) =>
      (!group || groups?.get(l.item) === group) &&
      (!account || l.account === account);
    const net = netUnits(fyo, inv, dec);
    for (const [party, amount] of byMember(net, lines, counts))
      out.set(party, (out.get(party) ?? 0n) + amount);
  }
  for (const [k, v] of out) if (v <= 0n) out.delete(k);
  return out;
}

/**
 * What an invoice comes to before tax, by the member each line is for; the
 * rest of each line is nobody's.
 */
function byMember(
  net: bigint,
  lines: readonly MemberLine[],
  counts: (l: MemberLine) => boolean = () => true
): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const parts = lines.flatMap((l) => {
    const weight = weightOf(l.value);
    const theirs = counts(l) ? l.members : [];
    const taken = theirs.reduce((s, m) => add(s, m.share), q(0n, 1n));
    const rest = q(taken.d - taken.n, taken.d);
    return [
      ...theirs.map((m) => ({ party: m.party, weight, share: m.share })),
      { party: '', weight, share: rest },
    ].filter((p) => p.share.n > 0n);
  });
  const shares = shareByLines(net, wholeWeights(parts));
  // Lines that cancel out: all of it when every line is one member's.
  const [first] = parts;
  if (shares)
    parts.forEach((p, i) => {
      if (p.party) out.set(p.party, (out.get(p.party) ?? 0n) + shares[i]);
    });
  else if (first?.party && parts.every((p) => p.party === first.party))
    out.set(first.party, net);
  return out;
}

async function itemGroups(fyo: Fyo): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: ['name', 'itemGroup'],
  })) as Record<string, unknown>[];
  return new Map(rows.map((r) => [String(r.name), String(r.itemGroup ?? '')]));
}

/**
 * Per member, the year's use by marked invoices, in units: for purchases.
 * `agreed` says whether an invoice is under a written agreement; those of a
 * member with none recorded are in `waits` (issue 265). Not by the line's
 * side: produce bought to resell is on the others' side, and is use. Without
 * `now`, as Pacioli counted before, to know an old draft again: any day, and
 * a line before its discounts.
 */
async function useByMember(
  fyo: Fyo,
  charter: CharterChange,
  marks: Map<string, CountedInvoice>,
  from: string,
  to: string,
  dec: number,
  now?: {
    agreed: (inv: CountedInvoice) => AgreementOn;
    values: LineValues;
  }
): Promise<{ use: Map<string, bigint>; waits: PendingAmount[] }> {
  const waits: PendingAmount[] = [];
  const schemaName =
    charter.useMeasure === 'purchases'
      ? ModelNameEnum.PurchaseInvoice
      : ModelNameEnum.SalesInvoice;
  const out = new Map<string, bigint>();
  const inYear = [...marks.values()].filter(
    (r) => r.mark === 'internal' && r.date >= from && r.date <= to
  );
  if (!inYear.length) return { use: out, waits };
  const limited = !!(charter.useMeasureItemGroup || charter.useMeasureAccount);
  let groups = new Map<string, string>();
  if (charter.useMeasureItemGroup) groups = await itemGroups(fyo);
  for (const inv of inYear) {
    const rate = Number(inv.exchangeRate ?? 1) || 1;
    let value = 0n;
    if (!limited) value = netUnits(fyo, inv, dec);
    else {
      const lines: { item?: unknown; account?: unknown; value?: unknown }[] =
        (await now?.values.of(schemaName, inv.name)) ??
        (
          (await fyo.db.getAllRaw(`${schemaName}Item`, {
            fields: ['item', 'account', 'amount'],
            filters: { parent: inv.name },
          })) as Record<string, unknown>[]
        ).map((l) => ({ ...l, value: l.amount }));
      for (const l of lines) {
        if (
          charter.useMeasureItemGroup &&
          groups.get(String(l.item ?? '')) !== charter.useMeasureItemGroup
        )
          continue;
        if (
          charter.useMeasureAccount &&
          String(l.account ?? '') !== charter.useMeasureAccount
        )
          continue;
        value += unitsOf(
          fyo,
          inBooks(fyo.pesa(String(l.value ?? 0)), rate),
          dec
        );
      }
    }
    const under = value && now ? now.agreed(inv) : 'covered';
    if (under === 'none')
      waits.push({
        why: 'agreement',
        amount: -value,
        account: '',
        documentType: schemaName,
        document: inv.name,
        line: '',
        party: inv.party,
        agreedOn: inv.agreedOn,
      });
    if (under !== 'covered') continue;
    out.set(inv.party, (out.get(inv.party) ?? 0n) + value);
  }
  for (const [k, v] of out) if (v <= 0n) out.delete(k);
  return { use: out, waits };
}

/**
 * Per member, capital-days over from..to on the members' capital account:
 * each day's balance (credit − debit, that day's rows counted; never below
 * zero), summed. `unnamed`: rows naming no member, not counted.
 */
export async function capitalDaysByMember(
  fyo: Fyo,
  account: string | null,
  from: string,
  to: string,
  dec: number
): Promise<{ by: Map<string, bigint>; unnamed: bigint }> {
  const by = new Map<string, bigint>();
  if (!account) return { by, unnamed: 0n };
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['party', 'date', 'debit', 'credit'],
    filters: { account, reverted: false } as never,
  })) as Record<string, unknown>[];
  const opening = new Map<string, bigint>();
  const changes = new Map<string, Map<string, bigint>>();
  let unnamed = 0n;
  for (const r of rows) {
    const d = String(r.date).slice(0, 10);
    if (d > to) continue;
    const net = unitsOf(fyo, r.credit, dec) - unitsOf(fyo, r.debit, dec);
    const party = String(r.party ?? '');
    if (!party) {
      unnamed += net;
      continue;
    }
    if (d < from) opening.set(party, (opening.get(party) ?? 0n) + net);
    else {
      const m = changes.get(party) ?? new Map<string, bigint>();
      m.set(d, (m.get(d) ?? 0n) + net);
      changes.set(party, m);
    }
  }
  const parties = new Set([...opening.keys(), ...changes.keys()]);
  for (const party of parties) {
    let balance = opening.get(party) ?? 0n;
    const days = [
      ...(changes.get(party) ?? new Map<string, bigint>()).entries(),
    ].sort(([a], [b]) => (a < b ? -1 : 1));
    let cursor = from;
    let total = 0n;
    for (const [d, net] of days) {
      if (d > cursor) {
        const n = BigInt(daysBetween(cursor, addDays(d, -1)));
        total += (balance > 0n ? balance : 0n) * n;
      }
      balance += net;
      cursor = d;
    }
    const n = BigInt(daysBetween(cursor, to));
    total += (balance > 0n ? balance : 0n) * n;
    if (total > 0n) by.set(party, total);
  }
  return { by, unnamed };
}

async function retainedAccount(fyo: Fyo): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'isGroup'],
    filters: { accountNumber: RETAINED_LEAF },
  })) as Record<string, unknown>[];
  return (rows.find((r) => !r.isGroup)?.name as string) ?? null;
}

export async function payableToMembersAccountOf(
  fyo: Fyo
): Promise<string | null> {
  if (!fyo.schemaMap[ModelNameEnum.CooperativeSettings]) return null;
  const v = await fyo.getValue(
    ModelNameEnum.CooperativeSettings,
    ModelNameEnum.CooperativeSettings,
    'payableToMembersAccount'
  );
  return (v as string) || null;
}

/** Largest remainder over named shares in hundredths (the rest to `rest`). */
function byShares(
  total: bigint,
  shares: [string, number][],
  rest: string
): Map<string, bigint> {
  const used = shares.reduce((s, [, v]) => s + v, 0);
  const parts = [
    ...shares.map(([k, v]) => ({ party: k, f: q(BigInt(v), BigInt(WHOLE)) })),
    { party: rest, f: q(BigInt(WHOLE - used), BigInt(WHOLE)) },
  ].filter((p) => p.f.n > 0n);
  if (!parts.length) return new Map([[rest, total]]);
  return largestRemainder(total, parts);
}

function byWeights(total: bigint, weights: Map<string, bigint>) {
  const sum = [...weights.values()].reduce((s, v) => s + v, 0n);
  if (!total || sum <= 0n) return new Map<string, bigint>();
  return largestRemainder(
    total,
    [...weights].map(([party, w]) => ({ party, f: q(w, sum) }))
  );
}

/* ------------------------------------------------------------------ */
/* The distribution                                                     */
/* ------------------------------------------------------------------ */

/**
 * `sides`: by the decree. The others only say why a draft is out of date:
 * `as-marked` leaves out the check of who was a member; the `ratio` ones
 * are how Pacioli split a year before issue 265, with and without it.
 */
type SplitWay = 'sides' | 'as-marked' | 'ratio' | 'ratio-as-marked';

/**
 * The fiscal year's distribution (a preview). Refuses (DistributionError):
 * DISTRIBUTION_YEAR, NOT_A_COOPERATIVE, DISTRIBUTION_NO_CHARTER,
 * DISTRIBUTION_LOSS, DISTRIBUTION_NOTHING, DISTRIBUTION_NO_BASIS.
 */
export async function incomeDistribution(
  fyo: Fyo,
  fiscalYear: string,
  by: SplitWay = 'sides'
): Promise<IncomeDistribution> {
  const { fromDate, toDate } = await distributionYear(fyo, fiscalYear);
  const yearWords = yearWordsOf(fiscalYear, fromDate, toDate);
  const dec = unitDecimals(fyo);
  const fmt = (u: bigint) =>
    fyo.format(fyo.pesa(unitsToString(u < 0n ? -u : u, dec)), 'Currency');

  if ((await organizationTypeOn(fyo, toDate)) !== COOPERATIVE)
    throw new DistributionError(
      'NOT_A_COOPERATIVE',
      `On ${toDate}, the last day of ${yearWords}, this company isn't a cooperative, so there is no cooperative income to distribute. Nothing was drafted.`,
      { field: 'fiscalYear', date: toDate }
    );
  const charter = charterOn(await charterChanges(fyo), toDate);
  if (!charter)
    throw new DistributionError(
      'DISTRIBUTION_NO_CHARTER',
      `No charter is recorded by ${toDate}, the last day of ${yearWords}, so its funds and shares aren't known. The owner records the charter in Settings first. Nothing was drafted.`,
      { field: 'fiscalYear', date: toDate }
    );

  const rows = await memberRows(fyo);
  const checked = by === 'as-marked' || by === 'ratio-as-marked' ? null : rows;
  // An old draft was worked out before discounts: the ratio ways stay so.
  const values =
    by === 'ratio' || by === 'ratio-as-marked'
      ? null
      : await LineValues.read(fyo);
  const read = async (schemaName: string) => {
    const marks = await countedMarks(fyo, schemaName, checked);
    return values
      ? await afterDiscounts(marks, values, { from: fromDate, to: toDate })
      : marks;
  };
  const sales = await read(ModelNameEnum.SalesInvoice);
  const purchases = await read(ModelNameEnum.PurchaseInvoice);
  const y = await yearSides(
    fyo,
    { fiscalYear, fromDate, toDate },
    (v) => unitsOf(fyo, v, dec),
    !!checked
  );
  const P = y.income;
  if (P < 0n)
    throw new DistributionError(
      'DISTRIBUTION_LOSS',
      `${yearWords} ends in a loss of ${fmt(
        P
      )}, so there is nothing to distribute. The loss is carried forward (Art. 89).`,
      { field: 'fiscalYear', loss: unitsToString(-P, dec) }
    );
  if (P === 0n)
    throw new DistributionError(
      'DISTRIBUTION_NOTHING',
      `${yearWords} ends with no income after tax, so there is nothing to distribute. Nothing was drafted.`,
      { field: 'fiscalYear' }
    );

  const shown = (of: readonly PendingAmount[]) =>
    of.map((p) => ({ ...p, amount: unitsToString(p.amount, dec) }));
  const notKnown = (
    message: string,
    pending: readonly PendingAmount[],
    useWaits: readonly PendingAmount[]
  ) =>
    new SplitNotKnownError(
      `${message} Nothing was drafted.`,
      {
        field: 'fiscalYear',
        pending: shown(pending),
        unreadable: y.unreadable,
      },
      y,
      useWaits,
      dec
    );
  const agreements = await agreementsInForce(fyo);
  const agreedOn = (r: CountedInvoice) =>
    agreementOn(agreements, r.party, r.agreedOn);
  const byPurchases = charter.useMeasure === 'purchases';
  const useOfInvoices = () =>
    useByMember(
      fyo,
      charter,
      byPurchases ? purchases : sales,
      fromDate,
      toDate,
      dec,
      values ? { agreed: agreedOn, values } : undefined
    );
  const capitalDays = async () =>
    capitalDaysByMember(
      fyo,
      await membersCapitalAccountOf(fyo),
      fromDate,
      toDate,
      dec
    );
  /** Asked with the rest, so the questions don't grow as they are answered. */
  const useWaitsToo = async () => {
    const mayDecide =
      charter.externalBasis === 'use' ||
      (!y.notSeparable && charter.useShare > 0) ||
      ![...(await capitalDays()).by.values()].some((v) => v);
    if (!mayDecide) return [];
    return byPurchases ? (await useOfInvoices()).waits : y.useWaits;
  };

  const notes: string[] = [];
  const fallbacks: DistributionFallback[] = [];
  let paid: SideAmounts;
  if (by === 'ratio' || by === 'ratio-as-marked')
    paid = ratioSplit(
      await yearFigures(fyo, sales, purchases, fromDate, toDate, dec)
    );
  else {
    if (!y.paid || !y.sides)
      throw notKnown(
        `${yearWords} can't be split between members, others and the indivisible fund yet: ${
          y.pending.length
        } amount${
          y.pending.length === 1 ? " isn't" : "s aren't"
        } on a side. The owner says which side each is on, with their accountant.`,
        y.pending,
        await useWaitsToo()
      );
    paid = y.paid;
    if (y.sides.members < 0n) {
      fallbacks.push({ code: 'MEMBERS_NO_INCOME' });
      notes.push(
        'Business with members made a loss this year, so nothing is paid out as income from members, and income from others bears that loss.'
      );
    }
    if (y.sides.others < 0n) {
      fallbacks.push({ code: 'OTHERS_NO_INCOME' });
      notes.push(
        "Business with others made a loss this year, so nothing is paid out as income from others, and income from members bears that loss. The indivisible fund bears only what members' income can't."
      );
    }
  }
  const internal = paid.members;
  const external = paid.others;
  // Marked With members, but the party had left, or was an associate, by the
  // invoice's date: with others (Law 17/2023 Art. 4(1)), and said. A bill's
  // mark decides nothing in the split, only use by purchases.
  const thisYear = [
    ...sales.values(),
    ...(charter.useMeasure === 'purchases' ? purchases.values() : []),
  ].filter((r) => r.date >= fromDate && r.date <= toDate);
  type Named = DistributionNotCounted['invoices'][number] & { party: string };
  const whole = (r: CountedInvoice): Named => ({
    party: r.party,
    schemaName: r.schemaName,
    name: r.name,
    date: r.date,
    amount: netUnits(fyo, r, dec),
  });
  // And by line: the member the owner named for a household, or a line said
  // to be for the customer.
  const ofLines = (why: 'notMember' | 'outside') =>
    [...y.leftOut].flatMap(([name, left]) => {
      const r = sales.get(name);
      return r
        ? [...byMember(netUnits(fyo, r, dec), left[why])].map(
            ([party, amount]): Named => ({ ...whole(r), party, amount })
          )
        : [];
    });
  const ofEntries = (of: readonly EntryAmount[]) =>
    of.map((e): Named => ({ ...e, schemaName: ModelNameEnum.JournalEntry }));
  const kindsOf = (of: readonly Named[]) =>
    of.some((r) => r.schemaName === (ModelNameEnum.JournalEntry as string))
      ? 'Invoices and journal entries'
      : 'Invoices';
  const listed = (party: string, of: readonly Named[]) =>
    of
      .filter((r) => r.party === party)
      .sort(
        (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
      )
      .map(({ schemaName, name, date, amount }) => ({
        schemaName,
        name,
        date,
        amount,
      }));
  // A sale whose lines all name a member goes by them, not its customer.
  const namesMembers = (r: CountedInvoice) =>
    r.schemaName === (ModelNameEnum.SalesInvoice as string) &&
    !!y.leftOut.get(r.name)?.allNamed;
  const notMembers = [
    ...thisYear.filter((r) => r.notMember && !namesMembers(r)).map(whole),
    ...ofLines('notMember'),
    ...ofEntries(y.entriesLeftOut.notMember),
  ];
  const notCounted = [...new Set(notMembers.map((r) => r.party))]
    .sort((a, b) => a.localeCompare(b))
    .map(
      (party): DistributionNotCounted => ({
        party,
        invoices: listed(party, notMembers),
        membership: rows
          .filter((r) => r.party === party)
          .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
          .map((r) => ({ kind: r.memberKind, from: r.effectiveFrom })),
      })
    );
  if (notMembers.length) {
    const amount = notMembers.reduce((s, r) => s + r.amount, 0n);
    fallbacks.push({ code: 'NOT_MEMBER_THAT_DAY', amount });
    notes.push(
      `${kindsOf(notMembers)} of ${fmt(
        amount
      )} before tax are marked as business with members, but their party, or the member named for a household (${notCounted
        .map((n) => n.party)
        .join(
          ', '
        )}), wasn't an official member on their date, so they count as business with others (Art. 4). If the members register is wrong, the owner corrects it there.`
    );
  }
  // Of a member, but on a day their written agreement doesn't cover.
  const outside = [
    ...thisYear
      .filter((r) => r.mark === 'internal' && agreedOn(r) === 'outside')
      .map(whole),
    ...ofLines('outside'),
    ...ofEntries(y.entriesLeftOut.outside),
  ];
  const outsideAgreement = [...new Set(outside.map((r) => r.party))]
    .sort((a, b) => a.localeCompare(b))
    .map(
      (party): DistributionOutsideAgreement => ({
        party,
        invoices: listed(party, outside),
        agreements: agreements.written
          .filter((a) => a.party === party)
          .map(({ began, ended }) => ({ began, ended })),
        nothingIn: agreements.nothing
          .filter((a) => a.party === party)
          .map(yearOfNothing),
      })
    );
  if (outside.length) {
    const amount = outside.reduce((s, r) => s + r.amount, 0n);
    fallbacks.push({ code: 'OUTSIDE_AGREEMENT', amount });
    notes.push(
      `${kindsOf(outside)} of ${fmt(
        amount
      )} before tax are marked as business with members, but no written agreement with the member (${outsideAgreement
        .map((n) => n.party)
        .join(
          ', '
        )}) covers their dates, so they count as business with others (Art. 4). If what is recorded about an agreement is wrong, the owner corrects it.`
    );
  }
  // Nor a line said to be for members, or a fee from anyone.
  const noSales =
    ![...sales.values()].some(
      (r) => r.mark === 'internal' && r.date >= fromDate && r.date <= toDate
    ) &&
    ![...notMembers, ...outside].some(
      (r) => r.schemaName !== (ModelNameEnum.PurchaseInvoice as string)
    ) &&
    !y.memberLines.size &&
    !paid.members;
  if (noSales) fallbacks.push({ code: 'NO_MEMBER_SALES' });
  if (noSales)
    notes.push(
      'No sales are marked as business with members this year, so all income counts as income from others (Art. 85).'
    );

  // The funds, indivisible first.
  const ordered = charter.funds
    .map((f, i) => ({ f, i }))
    .sort(
      (a, b) => Number(b.f.indivisible) - Number(a.f.indivisible) || a.i - b.i
    );
  const key = (i: number) => `f${String(i).padStart(3, '0')}`;
  const fromIn = byShares(
    internal,
    ordered.map(({ f }, i) => [key(i), f.internalShare]),
    'rest'
  );
  const fromOut = byShares(
    external,
    ordered.map(({ f }, i) => [key(i), f.externalShare]),
    'rest'
  );
  const funds: DistributionFund[] = ordered.map(({ f }, i) => {
    const a = fromIn.get(key(i)) ?? 0n;
    const b = fromOut.get(key(i)) ?? 0n;
    // The fund's own income goes to it whole, before any share of a side.
    const own = i === 0 ? paid.fund : 0n;
    return {
      name: f.name,
      account: f.account,
      indivisible: f.indivisible,
      internalShare: f.internalShare,
      externalShare: f.externalShare,
      fromMembers: a,
      fromOthers: b,
      ownIncome: own,
      amount: own + a + b,
    };
  });
  if (paid.fund && !funds[0]?.indivisible)
    throw new DistributionError(
      'DISTRIBUTION_NO_FUND',
      `${yearWords} has income of the indivisible fund, ${fmt(
        paid.fund
      )}, and the charter names no indivisible fund for it to go to. The owner records the fund in Settings first. Nothing was drafted.`,
      { field: 'fiscalYear' }
    );
  const internalRemainder = fromIn.get('rest') ?? 0n;
  const externalRemainder = fromOut.get('rest') ?? 0n;

  // The measures.
  const byRatio = by === 'ratio' || by === 'ratio-as-marked';
  const { use, waits } =
    byRatio || byPurchases
      ? await useOfInvoices()
      : {
          use: await useBySales(fyo, charter, sales, y.memberLines, dec),
          waits: y.useWaits,
        };
  const capital = await capitalDays();
  const totalUse = [...use.values()].reduce((s, v) => s + v, 0n);
  const totalCapitalDays = [...capital.by.values()].reduce((s, v) => s + v, 0n);
  // Left out quietly, these would pay the other members too much.
  const useDecides =
    (internalRemainder && (charter.useShare > 0 || !totalCapitalDays)) ||
    (externalRemainder &&
      (charter.externalBasis === 'use' || !totalCapitalDays));
  if (waits.length && useDecides)
    throw notKnown(
      `${yearWords} can't be shared out by use yet: no written agreement is recorded with ${[
        ...new Set(waits.map((p) => p.party)),
      ].join(
        ', '
      )}, so it isn't known whether their business counts. The owner records it first.`,
      waits,
      waits
    );
  // Income from members that no member's use has, so others share it. A
  // charter that counts purchases has no sale in its use, by invoice either.
  const notInUse =
    useDecides && charter.useMeasure === 'sales'
      ? ofEntries(y.entriesNotInUse)
      : [];
  const entriesNotInUse = [...new Set(notInUse.map((r) => r.party))]
    .sort((a, b) => a.localeCompare(b))
    .map((party) => ({ party, invoices: listed(party, notInUse) }));
  for (const { party, invoices } of entriesNotInUse)
    notes.push(
      `${invoices
        .map((i) => `${fmt(i.amount)} in ${i.name}`)
        .join(
          ', '
        )} (${party}) counts as income from members, but not in their use: Pacioli counts use from invoices. Ask the accountant whether the charter counts it.`
    );
  if (capital.unnamed)
    fallbacks.push({ code: 'UNNAMED_CAPITAL', amount: capital.unnamed });
  if (capital.unnamed)
    notes.push(
      `The members' capital account has ${fmt(
        capital.unnamed
      )} on rows naming no member; it isn't counted in anyone's capital-days.`
    );
  if (
    !totalUse &&
    !totalCapitalDays &&
    (internalRemainder || externalRemainder)
  )
    throw new DistributionError(
      'DISTRIBUTION_NO_BASIS',
      `No member used the cooperative's services through invoices marked With members or held capital in ${yearWords}, so there is no one to distribute to. Nothing was drafted.`,
      { field: 'fiscalYear' }
    );

  // 3a and 3b.
  let internalByUse = 0n;
  let internalByCapital = 0n;
  if (internalRemainder) {
    if (!totalUse) {
      internalByCapital = internalRemainder;
      fallbacks.push({ code: 'NO_USE' });
      notes.push(
        "No member's use is recorded this year, so the use share goes by capital."
      );
    } else if (!totalCapitalDays) {
      internalByUse = internalRemainder;
      fallbacks.push({ code: 'NO_CAPITAL' });
      notes.push(
        'No member held capital this year, so the capital share goes by use.'
      );
    } else {
      const s = byShares(
        internalRemainder,
        [['use', charter.useShare]],
        'capital'
      );
      internalByUse = s.get('use') ?? 0n;
      internalByCapital = s.get('capital') ?? 0n;
    }
  }
  let externalByUse = 0n;
  let externalByCapital = 0n;
  if (externalRemainder) {
    const byUse =
      (charter.externalBasis === 'use' && totalUse > 0n) || !totalCapitalDays;
    if (byUse) externalByUse = externalRemainder;
    else externalByCapital = externalRemainder;
    if (byUse !== (charter.externalBasis === 'use'))
      fallbacks.push({ code: byUse ? 'OTHERS_BY_USE' : 'OTHERS_BY_CAPITAL' });
    if (byUse !== (charter.externalBasis === 'use'))
      notes.push(
        `Income from others goes ${
          charter.externalBasis === 'use' ? 'by use' : 'by capital'
        } under the charter, and no member has any this year, so it goes ${
          byUse ? 'by use' : 'by capital'
        }.`
      );
  }
  const useParts = byWeights(internalByUse + externalByUse, use);
  const capParts = byWeights(internalByCapital + externalByCapital, capital.by);

  // Every member of a day in the year, and anyone with use or capital.
  const parties = new Set<string>();
  for (const r of rows) {
    if (r.effectiveFrom > toDate) continue;
    const st = memberStatusOn(rows, r.party, fromDate);
    const inYear =
      (st && 'kind' in st) ||
      (r.memberKind !== LEFT && r.effectiveFrom >= fromDate);
    if (inYear) parties.add(r.party);
  }
  for (const p of [...use.keys(), ...capital.by.keys()]) parties.add(p);

  const members = [...parties]
    .sort((a, b) => a.localeCompare(b))
    .map((party): DistributionMember => {
      const u = use.get(party) ?? 0n;
      const c = capital.by.get(party) ?? 0n;
      const byUse = useParts.get(party) ?? 0n;
      const byCapital = capParts.get(party) ?? 0n;
      const useFraction = totalUse ? q(u, totalUse) : { n: 0n, d: 1n };
      const capitalFraction = totalCapitalDays
        ? q(c, totalCapitalDays)
        : { n: 0n, d: 1n };
      return {
        party,
        memberKind: kindOn(rows, party, toDate),
        use: u,
        capitalDays: c,
        useFraction,
        capitalFraction,
        byUse,
        byCapital,
        total: byUse + byCapital,
        words: `${party}: by use ${fmt(byUse)} (${fmt(u)} of ${fmt(
          totalUse
        )}, ${fractionPercent(useFraction)}); by capital ${fmt(
          byCapital
        )} (${grouped(c)} of ${grouped(
          totalCapitalDays
        )} capital-days, ${fractionPercent(capitalFraction)}); total ${fmt(
          byUse + byCapital
        )}.`,
      };
    });

  const sum =
    funds.reduce((s, f) => s + f.amount, 0n) +
    members.reduce((s, m) => s + m.total, 0n);
  if (sum !== P)
    throw new Error(
      `incomeDistribution: the parts add up to ${sum}, not ${P} (a bug).`
    );

  const words = [
    `Distributing ${yearWords}'s income after tax: ${fmt(P)} (preview).`,
    `From members ${fmt(internal)}, from others ${fmt(external)}.`,
    ...(funds.length
      ? [
          `Funds: ${funds
            .map(
              (f) =>
                `${f.name}${
                  f.indivisible ? ' (indivisible)' : ''
                } ${percentWords(
                  f.internalShare
                )} of income from members and ${percentWords(
                  f.externalShare
                )} of income from others, ${fmt(f.amount)}`
            )
            .join('; ')}.`,
        ]
      : []),
    `Income from members left after the funds, ${fmt(
      internalRemainder
    )}: by use ${percentWords(charter.useShare)}, by capital ${percentWords(
      WHOLE - charter.useShare
    )}.`,
    `Income from others left after the funds, ${fmt(
      externalRemainder
    )}, goes by ${charter.externalBasis === 'use' ? 'use' : 'capital'}.`,
    CAPITAL_DAYS_WORDS,
    ...members.map((m) => m.words),
    `The funds and members' shares add up to ${fmt(
      P
    )}, the year's income after tax.`,
  ];
  notes.unshift(previewNote(y.notSeparable));

  return {
    fiscalYear,
    fromDate,
    toDate,
    yearWords,
    decimals: dec,
    charter,
    incomeAfterTax: P,
    basis: {
      revenue: y.revenue,
      shared: -y.shared,
      tax: y.tax,
      beforeTax: y.beforeTax,
      sides: y.sides,
      notSeparable: y.notSeparable,
    },
    internal,
    external,
    funds,
    internalRemainder,
    externalRemainder,
    internalByUse,
    internalByCapital,
    externalByUse,
    externalByCapital,
    totalUse,
    totalCapitalDays,
    members,
    notes,
    fallbacks,
    notCounted,
    outsideAgreement,
    entriesNotInUse,
    interest: y.interest,
    fundHasInterest: y.fundHasInterest,
    words,
    accounts: {
      retained: await retainedAccount(fyo),
      capital: await membersCapitalAccountOf(fyo),
    },
  };
}

function kindOn(rows: MemberRow[], party: string, d: string): string {
  const st = memberStatusOn(rows, party, d);
  if (st && 'kind' in st) return st.kind;
  if (st && 'left' in st) return LEFT;
  return '';
}

/* ------------------------------------------------------------------ */
/* The entry                                                            */
/* ------------------------------------------------------------------ */

export interface DistributionLine {
  account: string;
  party: string | null;
  debit: bigint;
  credit: bigint;
}

/** Dr 4211 / Cr each fund / Cr payable to members per member (no zeros). */
export function distributionLines(
  d: IncomeDistribution,
  accounts: { retained: string; payable: string }
): DistributionLine[] {
  const out: DistributionLine[] = [
    {
      account: accounts.retained,
      party: null,
      debit: d.incomeAfterTax,
      credit: 0n,
    },
  ];
  for (const f of d.funds)
    if (f.amount)
      out.push({
        account: f.account,
        party: null,
        debit: 0n,
        credit: f.amount,
      });
  for (const m of d.members)
    if (m.total)
      out.push({
        account: accounts.payable,
        party: m.party,
        debit: 0n,
        credit: m.total,
      });
  return out;
}

/** The fiscal year an entry's reference names, or null. */
export function distributionYearOf(doc: Doc): string | null {
  const m = REFERENCE_RE.exec(String(doc.referenceNumber ?? '').trim());
  return m ? m[1] : null;
}

/**
 * The fiscal year `doc` distributes, or null: a journal entry with a
 * distribution's reference, of a company that is a cooperative on its date.
 */
export async function cooperativeDistributionYear(
  doc: Doc
): Promise<string | null> {
  if (doc.schemaName !== ModelNameEnum.JournalEntry) return null;
  const fiscalYear = distributionYearOf(doc);
  if (!fiscalYear) return null;
  const date = day(doc.date);
  if (!date || (await organizationTypeOn(doc.fyo, date)) !== COOPERATIVE)
    return null;
  return fiscalYear;
}

/**
 * Posted distributions of `fiscalYear` other than `except`: Pacioli's own,
 * and the accountant's entry the owner named (issue 265).
 */
export async function postedDistributions(
  fyo: Fyo,
  fiscalYear: string,
  except?: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: {
      referenceNumber: distributionReference(fiscalYear),
      submitted: true,
      cancelled: false,
    },
  })) as { name: string }[];
  const named = (await namedDistributions(fyo, fiscalYear))
    .filter((n) => !n.lapsed)
    .map((n) => n.entry);
  return [...new Set([...rows.map((r) => String(r.name)), ...named])].filter(
    (n) => n !== except
  );
}

/**
 * JournalEntry.beforeSubmit (before the posting gate): an entry whose
 * reference is "Income distribution {year}", of a company that is a
 * cooperative on its date, posts only while its rows are that year's
 * distribution as it is now (DISTRIBUTION_STALE, W6).
 */
export async function assertDistributionPostable(doc: Doc): Promise<void> {
  const stale = await distributionStaleAtPosting(doc);
  if (!stale) return;
  const { kind, why, fiscalYear } = stale;
  // This draft is discarded either way. Only one that recomputes
  // differently can be drafted again; a posted year or a year that now
  // refuses can't be drafted at all.
  const message =
    kind === 'posted'
      ? `${why}, so this draft can't post as well. Discard it.`
      : kind === 'refused'
      ? `This draft can't post: ${why} Discard it.`
      : `The members' shares have changed since this draft: ${why}. Discard it, then draft it again.`;
  throw new DistributionError('DISTRIBUTION_STALE', message, {
    why,
    kind,
    fiscalYear,
  });
}

/**
 * task d113: why, as facts, so a page words it in its own language.
 * Amounts are decimal strings in the company's currency.
 */
export type DistributionStaleFact =
  | { what: 'posted'; entries: string[] }
  | { what: 'refused'; code: string; loss?: string; date?: string }
  | { what: 'income'; now: string; was: string }
  | { what: 'fund' | 'member'; name: string; now: string; was: string }
  /** Right but for issue 265's check of who was a member. */
  | { what: 'membership'; parties: string[] }
  /** Right by the split Pacioli made before issue 265. */
  | { what: 'split' }
  | { what: 'rows'; accounts: string[] };

/**
 * task d113: what assertDistributionPostable would refuse a draft for, or
 * null (not a cooperative's distribution entry, or still right); the
 * Approvals page reads it before posting.
 */
export async function distributionStaleAtPosting(
  doc: Doc
): Promise<(DistributionStaleness & { fiscalYear: string }) | null> {
  const fiscalYear = await cooperativeDistributionYear(doc);
  if (!fiscalYear) return null;
  const stale = await distributionStaleness(doc, fiscalYear);
  return stale ? { ...stale, fiscalYear } : null;
}

export type DistributionStaleness = {
  /** posted: the year's distribution is already posted; refused: the
   * year now refuses a distribution; changed: it recomputes differently. */
  kind: 'posted' | 'refused' | 'changed';
  why: string;
  fact: DistributionStaleFact;
};

/** Why the entry isn't the distribution as it is now, or null. */
export async function distributionStaleness(
  doc: Doc,
  fiscalYear: string
): Promise<DistributionStaleness | null> {
  const fyo = doc.fyo;
  const posted = await postedDistributions(fyo, fiscalYear, String(doc.name));
  if (posted.length)
    return {
      kind: 'posted',
      why: `${fiscalYear}'s distribution is already posted (${posted.join(
        ', '
      )})`,
      fact: { what: 'posted', entries: posted },
    };
  let now: IncomeDistribution;
  try {
    now = await incomeDistribution(fyo, fiscalYear);
  } catch (e) {
    if (!(e instanceof DistributionError)) throw e;
    // Nothing in the books moved: Pacioli split the year wrongly then.
    if (
      e.code === 'DISTRIBUTION_NOT_KNOWN' &&
      (await splitBy(doc, fiscalYear, OLD_SPLITS))
    )
      return {
        kind: 'refused',
        why: `${SPLIT_CORRECTED}. ${e.message.replace(
          / Nothing was drafted\.$/,
          ''
        )}`,
        fact: { what: 'refused', code: 'DISTRIBUTION_SPLIT_CORRECTED' },
      };
    const more = e.more ?? {};
    return {
      kind: 'refused',
      why: e.message.replace(/ Nothing was drafted\.$/, ''),
      fact: {
        what: 'refused',
        code: e.code,
        ...(typeof more.loss === 'string' ? { loss: more.loss } : {}),
        // The year's last day, when the refusal names it (no charter).
        ...(typeof more.date === 'string' ? { date: more.date } : {}),
      },
    };
  }
  const stale = await rowsDiffer(doc, now);
  if (!stale) return stale;
  // Nothing moved but the members register: that is the reason to give.
  const parties = now.notCounted.map((n) => n.party);
  if (parties.length && (await splitBy(doc, fiscalYear, ['as-marked'])))
    return {
      kind: 'changed',
      why: `the split between members and others changed: business with ${parties.join(
        ', '
      )} now counts as with others, because they weren't official members on the invoices' dates`,
      fact: { what: 'membership', parties },
    };
  if (!(await splitBy(doc, fiscalYear, OLD_SPLITS))) return stale;
  return {
    kind: 'changed',
    why: SPLIT_CORRECTED,
    fact: { what: 'split' },
  };
}

const SPLIT_CORRECTED =
  "Pacioli's split between members, others and the indivisible fund was corrected since";

/** How Pacioli split a year before issue 265's correction. */
const OLD_SPLITS = ['ratio', 'ratio-as-marked'] as const;

/**
 * Whether the entry is the year's distribution when split one of these
 * ways, on the books as they are now: then nothing else has changed.
 */
async function splitBy(
  doc: Doc,
  fiscalYear: string,
  ways: readonly SplitWay[]
): Promise<boolean> {
  for (const by of ways)
    try {
      if (
        !(await rowsDiffer(
          doc,
          await incomeDistribution(doc.fyo, fiscalYear, by)
        ))
      )
        return true;
    } catch (e) {
      if (!(e instanceof DistributionError)) throw e;
    }
  return false;
}

/** What the entry gives each fund and member, by the distribution `now`. */
async function entryShares(doc: Doc, now: IncomeDistribution) {
  const { retained } = now.accounts;
  const payable = await payableToMembersAccountOf(doc.fyo);
  const funds = new Set(now.funds.map((f) => f.account));
  let debit = 0n;
  const fundGot = new Map<string, bigint>();
  const memberGot = new Map<string, bigint>();
  const otherGot = new Map<string, bigint>();
  const add = (to: Map<string, bigint>, key: string, net: bigint) =>
    to.set(key, (to.get(key) ?? 0n) + net);
  for (const row of (doc.accounts as Doc[] | undefined) ?? []) {
    const account = String(row.account ?? '');
    const net =
      unitsOf(doc.fyo, row.credit, now.decimals) -
      unitsOf(doc.fyo, row.debit, now.decimals);
    if (account === retained && !row.party) debit -= net;
    else if (funds.has(account) && !row.party) add(fundGot, account, net);
    else if (account === payable && row.party)
      add(memberGot, String(row.party), net);
    else add(otherGot, account, net);
  }
  return { debit, fundGot, memberGot, otherGot };
}

/** What a posted entry gave, and what the figures give now. */
export interface DistributionDifference {
  /** account: a row on an account the distribution doesn't use now. */
  kind: 'fund' | 'member' | 'account';
  name: string;
  was: bigint;
  now: bigint;
}

/** Issue 265: every fund and member whose amount differs, for a posted one. */
export async function distributionDifferences(
  doc: Doc,
  now: IncomeDistribution
): Promise<DistributionDifference[]> {
  const { fundGot, memberGot, otherGot } = await entryShares(doc, now);
  const total = new Map(now.members.map((m) => [m.party, m.total]));
  const parties = [...new Set([...memberGot.keys(), ...total.keys()])];
  return [
    ...now.funds.map((f) => ({
      kind: 'fund' as const,
      name: f.name,
      was: fundGot.get(f.account) ?? 0n,
      now: f.amount,
    })),
    ...[...otherGot].map(([name, was]) => ({
      kind: 'account' as const,
      name,
      was,
      now: 0n,
    })),
    ...parties
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({
        kind: 'member' as const,
        name,
        was: memberGot.get(name) ?? 0n,
        now: total.get(name) ?? 0n,
      })),
  ].filter((d) => d.was !== d.now);
}

/** How the entry's rows differ from the distribution `now`, or null. */
async function rowsDiffer(
  doc: Doc,
  now: IncomeDistribution
): Promise<DistributionStaleness | null> {
  const fyo = doc.fyo;
  const dec = now.decimals;
  const fmt = (u: bigint) =>
    fyo.format(fyo.pesa(unitsToString(u < 0n ? -u : u, dec)), 'Currency');
  const changed = (
    why: string,
    fact: DistributionStaleFact
  ): DistributionStaleness => ({ kind: 'changed', why, fact });
  const dstr = (u: bigint) => unitsToString(u, dec);
  const { debit, fundGot, memberGot, otherGot } = await entryShares(doc, now);
  const other = [...otherGot.keys()];
  if (debit !== now.incomeAfterTax)
    return changed(
      `the year's income after tax is now ${fmt(now.incomeAfterTax)}, not ${fmt(
        debit
      )}`,
      { what: 'income', now: dstr(now.incomeAfterTax), was: dstr(debit) }
    );
  for (const f of now.funds) {
    const got = fundGot.get(f.account) ?? 0n;
    if (got !== f.amount)
      return changed(
        `${f.name}'s share is now ${fmt(f.amount)}, not ${fmt(got)}`,
        { what: 'fund', name: f.name, now: dstr(f.amount), was: dstr(got) }
      );
  }
  const parties = new Set([
    ...memberGot.keys(),
    ...now.members.map((m) => m.party),
  ]);
  for (const p of [...parties].sort((a, b) => a.localeCompare(b))) {
    const want = now.members.find((m) => m.party === p)?.total ?? 0n;
    const got = memberGot.get(p) ?? 0n;
    if (want !== got)
      return changed(`${p}'s share is now ${fmt(want)}, not ${fmt(got)}`, {
        what: 'member',
        name: p,
        now: dstr(want),
        was: dstr(got),
      });
  }
  if (other.length)
    return changed(
      `the entry has rows that aren't the distribution's (${other.join(', ')})`,
      { what: 'rows', accounts: other }
    );
  return null;
}
