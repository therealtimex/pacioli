/**
 * Pacioli (#100 P3, tools r163; plan-100-partnership.md §5–§6, words-r163
 * with Product/UX's OK, their S2-1 and S2-2 rules and S3/S4 notes in
 * team/tools-dev/PRODUCTUX-words-r163.md): `get_form_1065_summary`, a US
 * partnership's tax year on Form 1065: page 1 (ordinary business income,
 * line 23), Schedule K, the Analysis of Net Income (Loss), Schedules L,
 * M-1 and M-2, Schedule B question 4, and each partner's Schedule K-1
 * figures.
 *
 * - Only a US company that is a partnership on every day of the tax year,
 *   and only a tax year in the dated table (regional/forms/usForm1065.ts).
 * - Box 1 is line 23 split as P2's close splits a result (models/closing/
 *   partnershipClose.ts): each partner's profit share (loss share for a
 *   loss) by days, exact; the boxes add up to the line. Every other shared
 *   box uses the same fractions.
 * - Boxes 4a/4b and 19 A/C are each partner's own rows, never shared out.
 * - Cash or property (Product/UX S2-1): property only when the other side
 *   is a non-cash asset that isn't a security or a receivable; a payable
 *   is read by what settled it (core2's settledBy), and one still owed at
 *   the year's end is listed, not distributed.
 * - Item L is the books' capital (book basis, said). Its current-year
 *   income is the partner's share of the books' net income, split by P2
 *   itself (Product/UX S2-2), so it is the same before and after a close.
 *
 * A preview: every answer and the CSV say to check it with a US preparer.
 */
import type { Fyo } from 'fyo';
import {
  companyCountryCode,
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import {
  GUARANTEED_CAPITAL,
  GUARANTEED_PAYMENTS,
  GUARANTEED_SERVICES,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import {
  partnerChanges,
  partnerShareHistory,
  PartnerType,
} from 'models/partnership/partners';
import {
  partnershipSplit,
  PartnershipCloseRefusal,
  PartnershipSplit,
  SplitPartner,
} from 'models/closing/partnershipClose';
import { addDays, largestRemainder, q, Q } from 'models/ownership/dayShares';
import { openingEntriesOf } from 'reports/statements/ledger';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import {
  CorpKey,
  L_CONTRA_KEYS,
  L_UNPLACED,
  LKey,
  sideOfLKey,
} from 'regional/forms/usCorpLines';
import { lKeyOfLine } from 'regional/forms/usForm1120';
import {
  form1065Year,
  Form1065Year,
  FORM_1065_PREVIEW_NOTE,
  FORM_1065_YEARS,
  fromCents,
  limitOf1065,
  toCents,
} from 'regional/forms/usForm1065';
import { formatOwnerAmount } from 'regional/forms/us990';
import { deductibleMeals } from 'regional/forms/usScheduleC';
import { AgentToolError, fieldError } from '../errors';
import { fiscalYearOf } from '../forms/fiscalYear';
import { FiguredPart, partsOf, splitParts } from '../forms/interimClosing';
import { bookTaxItems, PlacedPLRow, placedPLRows } from '../forms/usBookTax';
import {
  allocationFor,
  ALLOCATION_PLACE,
  methodWords,
} from '../partnershipAllocation';
import {
  corpChart,
  equityMovements,
  parentsOf,
  placeLAccount,
  scheduleLBalances,
} from '../forms/usLines';
import { typeWords } from '../shareholding';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { csvLine } from './vnReports';

const PARTNERSHIP = 'partnership';
const L_FIELD = 'scheduleLLine';
/**
 * The company's own Form 1065 line for an account comes in a later round
 * (as `form1120sLine`); until then every account is placed by its default.
 */
const PAGE1_FIELD = 'form1065Line';

const amt = (v: bigint | undefined | null) => fromCents(v ?? 0n);
const fmt = (v: bigint) => formatOwnerAmount(v);
const abs = (v: bigint) => (v < 0n ? -v : v);
const listed = (xs: string[]) =>
  xs.length < 2
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
const byName = <T extends { account: string }>(xs: T[]) =>
  xs.sort((a, b) => a.account.localeCompare(b.account));

/* ------------------------------------------------------------------ */
/* The gate and the year                                               */
/* ------------------------------------------------------------------ */

/** Each type's own return, for the refusal's words and details.form. */
const TYPE_WORDS: Record<string, string> = {
  's-corp': 'an S corporation',
  'c-corp': 'a C corporation',
  'sole-proprietor': 'a sole proprietor or single-member LLC',
  nonprofit: 'a nonprofit',
};
const RETURN_OF: Record<string, string> = {
  's-corp': 'Form 1120-S',
  'c-corp': 'Form 1120',
  'sole-proprietor': 'Schedule C (Form 1040)',
  nonprofit: 'Form 990',
};

async function assertPartnershipThroughout(
  fyo: Fyo,
  fromDate: string,
  toDate: string
) {
  const country = await companyCountryCode(fyo);
  const days = [
    fromDate,
    ...(await organizationTypeHistory(fyo))
      .map((h) => h.effectiveFrom)
      .filter((d) => d > fromDate && d <= toDate),
  ];
  for (const d of days) {
    const type = await organizationTypeOn(fyo, d);
    if (country === 'us' && type === PARTNERSHIP) continue;
    const form = country === 'us' && type ? RETURN_OF[type] ?? null : null;
    // Product/UX words-r163 S3-1: the 1120's shape, in the tax year's tense.
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Form 1065 is for a US partnership on every day of the tax year. On ${d} this company was ${
        country === 'us'
          ? (type && TYPE_WORDS[type]) ?? typeWords(type)
          : 'not a US company'
      }${
        form ? `: its return is ${form}` : ''
      }. If that type is wrong, the owner changes it in Settings.`,
      {
        reason: 'FORM_1065_NOT_A_PARTNERSHIP',
        organizationType: type,
        day: d,
        form,
        countryCode: country,
      }
    );
  }
}

function tableOf(value: string): Form1065Year {
  const y = form1065Year(Number(value));
  if (y) return y;
  const years = FORM_1065_YEARS.map((x) => x.year);
  const latest = Math.max(...years);
  throw fieldError(
    'taxYear',
    Number(value) > latest
      ? `The IRS hasn't published the ${value} Form 1065 yet; Pacioli adds it when it does. Choose ${latest}.`
      : `Pacioli has Form 1065 for ${years.join(
          ', '
        )} only (the form's lines and rules come from that year's IRS form and instructions); ${value} isn't in its table, so there is no summary for it.`,
    'VALIDATION_ERROR',
    { years: years.map(String) }
  );
}

async function taxYearSpan(fyo: Fyo, year: number) {
  const fy = await fiscalYearOf(fyo, `${year}-12-31`);
  if (fy.start.slice(0, 4) !== String(year))
    throw fieldError(
      'taxYear',
      `No fiscal year of this company begins in ${year}: the one holding ${year}-12-31 runs ${fy.start} to ${fy.end}. A Form 1065 for ${year} covers the calendar year or a fiscal year that begins in ${year}.`
    );
  return fy;
}

/** P2's refusals (no partners; income before the first partner), as tool errors. */
async function split(
  fyo: Fyo,
  input: Parameters<typeof partnershipSplit>[1]
): Promise<PartnershipSplit> {
  try {
    return await partnershipSplit(fyo, input);
  } catch (e) {
    if (!(e instanceof PartnershipCloseRefusal)) throw e;
    // tools r171b (Product/UX on ui r162, S3-2): the view reaches viewers
    // and approvers too, so the sentence says who records the partners.
    // tools r172 (Product/UX on core r121): partners recorded only from a
    // later day get core's words, which say how to record them earlier;
    // the view's own sentence is for no partners at all.
    const words =
      e.code === 'CLOSING_PARTNERS_MISSING' && !e.more.recordedFrom
        ? `No partners are recorded for the year to ${input.toDate}. The owner records each partner and their share on the Partners page, under Lists.`
        : e.message.replace(/ Nothing was drafted\.$/, '');
    throw new AgentToolError('BUSINESS_RULE_VIOLATION', words, e.more);
  }
}

/* ------------------------------------------------------------------ */
/* The ledger, read for partners                                       */
/* ------------------------------------------------------------------ */

interface Row {
  account: string;
  party: string;
  date: string;
  /** Cents, debit − credit. */
  dr: bigint;
  referenceName: string;
}

/**
 * Product/UX r163 S2: the K-1's note is P2's close words for the partner
 * (the books' result, their share, the year's drawings, the capital change),
 * from the books' split with the year's close left out (core2 r154), so the
 * same before and after the close; then, when box 1 differs, where box 1
 * comes from.
 */
function k1Note(
  p: SplitPartner | undefined,
  box1: bigint,
  basis: 'profit' | 'loss'
): string | null {
  if (!p) return null;
  return box1 === p.amount
    ? p.words
    : `${p.words} Box 1 is their share of page 1 line 23, ${fmt(
        box1
      )}; the ${fmt(p.amount)} here is their share of the books' net ${
        basis === 'loss' ? 'loss' : 'income'
      }, as item L uses.`;
}

/**
 * #123: opening entries dated `from`..`to` with rows on income or expense:
 * results carried in without the days they were earned.
 */
async function openingPLEntries(
  fyo: Fyo,
  plAccounts: string[],
  from: string,
  to: string
): Promise<{ entry: string; date: string }[]> {
  const opening = [...(await openingEntriesOf(fyo))];
  if (!opening.length || !plAccounts.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'date', 'account', 'debit', 'credit'],
    filters: {
      reverted: false,
      referenceName: ['in', opening],
      date: ['>=', from, '<', addDays(to, 1)],
    } as never,
  })) as Record<string, unknown>[];
  const pl = new Set(plAccounts);
  const out = new Map<string, string>();
  for (const r of rows) {
    if (!pl.has(String(r.account))) continue;
    const dr =
      toCents(fyo.pesa(String(r.debit ?? 0) || '0').round(2)) -
      toCents(fyo.pesa(String(r.credit ?? 0) || '0').round(2));
    if (dr === 0n) continue;
    out.set(String(r.referenceName), String(r.date).slice(0, 10));
  }
  return [...out]
    .map(([entry, date]) => ({ entry, date }))
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.entry.localeCompare(b.entry)
    );
}

async function rowsOn(
  fyo: Fyo,
  accounts: string[],
  toDate: string
): Promise<Row[]> {
  if (!accounts.length) return [];
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'date', 'debit', 'credit', 'referenceName'],
    filters: { account: ['in', accounts], reverted: false } as never,
  })) as Record<string, unknown>[];
  const cents = (v: unknown) =>
    toCents(fyo.pesa(String(v ?? 0) || '0').round(2));
  return raw
    .map((r) => ({
      account: String(r.account),
      party: String(r.party ?? ''),
      date: String(r.date).slice(0, 10),
      dr: cents(r.debit) - cents(r.credit),
      referenceName: String(r.referenceName),
    }))
    .filter((r) => r.date <= toDate);
}

/* ------------------------------------------------------------------ */
/* The summary                                                         */
/* ------------------------------------------------------------------ */

const summaryInput = s.object({
  taxYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2025',
    description:
      'The tax year: the calendar year, or the fiscal year that begins in it. Only a year in the dated table (2025).',
  }),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first.'
    )
  ),
});
type SummaryInput = InferShape<typeof summaryInput.shape>;

interface AccountOut {
  account: string;
  accountNumber: string | null;
  amount: string;
}

interface LineOut {
  line: string;
  label: string;
  kind: string;
  amount: string | null;
  note: string | null;
  accounts: AccountOut[];
}

type Kind = 'cash' | 'property';

/** One partner-account movement, read by Product/UX's S2-1 rule. */
interface CapitalItem {
  date: string;
  party: string | null;
  referenceName: string;
  /** contribution / distribution / other (M-2 4 or 7) / owed (still owed). */
  kind: 'contribution' | 'distribution' | 'other' | 'owed';
  form: Kind | null;
  /** Cents; + an increase in capital, − a decrease. */
  amount: bigint;
  against: string[];
  note: string | null;
}

export interface K1065Box {
  box: string;
  kLine: string;
  label: string;
  /** #123: null when the year's allocation is unresolved (the preparer's). */
  amount: string | null;
}

/**
 * #123 (task p123): page 1 and Schedule K from P&L rows, for the year and
 * for each part of it under an interim closing (one rule, so the parts
 * are figured as the year is).
 */
function linesOf(
  table: Form1065Year,
  allRows: PlacedPLRow[],
  gpKind: (name: string) => 'services' | 'capital' | 'other' | null
) {
  const gpRows = allRows.filter((r) => gpKind(r.account) !== null);
  const rows: PlacedPLRow[] = allRows.filter((r) => gpKind(r.account) === null);
  const sums = new Map<string, bigint>();
  const accountsOf = new Map<string, AccountOut[]>();
  const outside: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    why: string;
  }[] = [];
  const unmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    why: string | null;
  }[] = [];
  let netIncome = 0n;
  let mealsTotal = 0n;
  const put = (line: string, r: PlacedPLRow, onLine: bigint) => {
    sums.set(line, (sums.get(line) ?? 0n) + onLine);
    accountsOf.set(line, [
      ...(accountsOf.get(line) ?? []),
      {
        account: r.account,
        accountNumber: r.accountNumber,
        amount: fromCents(onLine),
      },
    ]);
  };
  for (const r of allRows)
    netIncome += r.rootType === 'Income' ? r.natural : -r.natural;
  for (const r of rows) {
    const natural = r.natural;
    const key = r.place?.key;
    const where = key && key !== 'outside' ? table.places[key] : undefined;
    if (!where || 'none' in where) {
      unmapped.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        why: where && 'none' in where ? where.none : null,
      });
      continue;
    }
    if ('outside' in where) {
      outside.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        why: where.outside,
      });
      continue;
    }
    const line = 'schedule' in where ? `K${where.line}` : where.line;
    const onLine = key === 'returnsAllowances' ? -natural : natural;
    if (key === 'meals') mealsTotal += onLine;
    put(line, r, onLine);
  }
  // Guaranteed payments: line 10, and K 4a/4b by kind (Q3: another account
  // under the group counts as for services, with a note).
  const gpOther: string[] = [];
  for (const r of gpRows) {
    const k = gpKind(r.account);
    put('10', r, r.natural);
    put(k === 'capital' ? 'K4b' : 'K4a', r, r.natural);
    if (k === 'other') gpOther.push(r.account);
  }
  const mealsPercent = Number(limitOf1065(table, 'meals').amount);
  const mealsDeductible = deductibleMeals(mealsTotal, mealsPercent);
  const of = (l: string) =>
    l === '21'
      ? (sums.get('21') ?? 0n) - mealsTotal + mealsDeductible
      : sums.get(l) ?? 0n;
  const p1: Record<string, bigint> = {};
  for (const l of table.page1) if (l.kind !== 'total') p1[l.line] = of(l.line);
  p1['1c'] = p1['1a'] - p1['1b'];
  p1['3'] = p1['1c'] - p1['2'];
  p1['8'] = p1['3'] + p1['4'] + p1['5'] + p1['6'] + p1['7'];
  p1['16c'] = p1['16a'] - p1['16b'];
  p1['22'] = [
    '9',
    '10',
    '11',
    '12',
    '13',
    '14',
    '15',
    '16c',
    '17',
    '18',
    '19',
    '20',
    '21',
  ].reduce((t, l) => t + p1[l], 0n);
  p1['23'] = p1['8'] - p1['22'];

  const ks = (l: string) => sums.get(`K${l}`) ?? 0n;
  const k: Record<string, bigint> = {};
  for (const l of table.scheduleK) {
    if (l.kind === 'line1') k[l.line] = p1['23'];
    else if (l.kind === 'keys')
      k[l.line] = l.line === '3c' ? ks('3a') : ks(l.line);
    else if (l.kind === 'gpServices') k[l.line] = ks('4a');
    else if (l.kind === 'gpCapital') k[l.line] = ks('4b');
    else if (l.kind === 'gpTotal') k[l.line] = ks('4a') + ks('4b');
    else if (l.kind === 'nondeductible')
      k[l.line] = ks('18c') + (mealsTotal - mealsDeductible);
  }
  return {
    rows,
    sums,
    accountsOf,
    outside,
    unmapped,
    netIncome,
    mealsTotal,
    gpOther,
    mealsPercent,
    mealsDeductible,
    p1,
    k,
  };
}

export async function form1065Summary(ctx: { fyo: Fyo }, args: SummaryInput) {
  const fyo = ctx.fyo;
  const table = tableOf(args.taxYear);
  const fy = await taxYearSpan(fyo, table.year);
  const fromDate = fy.start;
  const toDate = fy.end;
  await assertPartnershipThroughout(fyo, fromDate, toDate);
  const chart = await corpChart(fyo, [L_FIELD]);
  const currency = String(
    (await fyo.getValue('AccountingSettings', 'currency')) ?? 'USD'
  );
  const closing = await closingEntryNamesForStatements(fyo);
  const lKey = (name: string) =>
    placeLAccount(chart, name, L_FIELD, lKeyOfLine)?.key;

  /* ---- the guaranteed-payment accounts (P1's group) ---- */
  const gpKind = (name: string): 'services' | 'capital' | 'other' | null => {
    const up = [name, ...parentsOf(chart, name)];
    if (!up.includes(GUARANTEED_PAYMENTS) || name === GUARANTEED_PAYMENTS)
      return null;
    if (up.includes(GUARANTEED_CAPITAL)) return 'capital';
    if (up.includes(GUARANTEED_SERVICES)) return 'services';
    return 'other';
  };

  /* ---- page 1 and Schedule K from the year's P&L ---- */
  const allRows = await placedPLRows(
    fyo,
    chart,
    { fromDate, toDate },
    PAGE1_FIELD,
    () => undefined
  );
  const {
    rows,
    sums,
    accountsOf,
    outside,
    unmapped,
    netIncome,
    mealsTotal,
    gpOther,
    mealsPercent,
    mealsDeductible,
    p1,
    k,
  } = linesOf(table, allRows, gpKind);
  const ks = (l: string) => sums.get(`K${l}`) ?? 0n;

  /* ---- the partners' accounts: cash or property (Product/UX S2-1) ---- */
  const moves = await equityMovements(
    fyo,
    chart,
    [PARTNERS_CAPITAL, PARTNERS_DRAWINGS].filter((a) => chart.has(a)),
    { fromDate, toDate },
    lKey
  );
  const isCashLike = (name: string) => {
    const a = chart.get(name);
    if (!a || a.rootType !== 'Asset') return false;
    if (['Cash', 'Bank', 'Receivable'].includes(a.accountType ?? ''))
      return true;
    const key = lKey(name);
    return (
      (key !== undefined &&
        [
          'cash',
          'receivables',
          'loansToShareholders',
          'usGovernmentObligations',
          'taxExemptSecurities',
        ].includes(key)) ||
      /receivable|due from|securit|marketable/i.test(name)
    );
  };
  const isPayable = (name: string) => {
    const a = chart.get(name);
    return (
      !!a &&
      a.rootType === 'Liability' &&
      (a.accountType === 'Payable' || /payable|due to|owed to/i.test(name))
    );
  };
  const isPL = (name: string) =>
    ['Income', 'Expense'].includes(chart.get(name)?.rootType ?? '');
  // An entry's other-side asset weights (credits for a decrease, debits
  // for an increase), for splitting a property movement.
  const entryRows = new Map<string, Row[]>();
  const refs = [...new Set(moves.map((m) => m.referenceName))];
  if (refs.length) {
    const raw = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'party', 'date', 'debit', 'credit', 'referenceName'],
      filters: { referenceName: ['in', refs], reverted: false } as never,
    })) as Record<string, unknown>[];
    for (const r of raw) {
      const ref = String(r.referenceName);
      const cents = (v: unknown) =>
        toCents(fyo.pesa(String(v ?? 0) || '0').round(2));
      entryRows.set(ref, [
        ...(entryRows.get(ref) ?? []),
        {
          account: String(r.account),
          party: String(r.party ?? ''),
          date: String(r.date).slice(0, 10),
          dr: cents(r.debit) - cents(r.credit),
          referenceName: ref,
        },
      ]);
    }
  }
  const splitProperty = (
    ref: string,
    against: string[],
    total: bigint,
    decrease: boolean
  ): { cash: bigint; property: bigint } => {
    let cashW = 0n;
    let propW = 0n;
    for (const r of entryRows.get(ref) ?? []) {
      if (!against.includes(r.account)) continue;
      const acc = chart.get(r.account);
      if (acc?.rootType !== 'Asset') continue;
      // core already gave cash and bank their own movement (r138c).
      if (acc.accountType === 'Cash' || acc.accountType === 'Bank') continue;
      const w = decrease ? -r.dr : r.dr;
      if (w <= 0n) continue;
      if (isCashLike(r.account)) cashW += w;
      else propW += w;
    }
    if (cashW === 0n) return { cash: 0n, property: total };
    if (propW === 0n) return { cash: total, property: 0n };
    const parts = largestRemainder(total, [
      { party: 'cash', f: q(cashW, cashW + propW) },
      { party: 'property', f: q(propW, cashW + propW) },
    ]);
    return {
      cash: parts.get('cash') ?? 0n,
      property: parts.get('property') ?? 0n,
    };
  };
  const items: CapitalItem[] = [];
  for (const m of moves) {
    if (m.kind === 'internal') continue;
    const cents = toCents(m.amount);
    const decrease = m.side === 'debit';
    const base = {
      date: m.date,
      party: m.party,
      referenceName: m.referenceName,
      against: m.against,
    };
    const push = (
      kind: CapitalItem['kind'],
      form: Kind | null,
      v: bigint,
      note: string | null = null
    ) => {
      if (v === 0n) return;
      items.push({
        ...base,
        kind,
        form,
        amount: decrease ? -v : v,
        note,
      });
    };
    const flow = decrease ? 'distribution' : 'contribution';
    if (m.kind === 'cash') {
      if (decrease && m.settledBy && m.against.some(isPayable)) {
        // A payable is read by what settled it (the 1120's settledBy).
        push(flow, 'cash', toCents(m.settledBy.cash));
        push(flow, 'property', toCents(m.settledBy.property));
        const payable = m.against.find(isPayable) ?? m.against[0];
        push(
          'owed',
          null,
          toCents(m.settledBy.open),
          `${fmt(toCents(m.settledBy.open))} on ${payable} for ${
            m.party ?? 'no partner named'
          } is still owed at the year's end: not distributed yet.`
        );
      } else push(flow, 'cash', cents);
    } else if (m.kind === 'property') {
      const p = splitProperty(m.referenceName, m.against, cents, decrease);
      push(flow, 'cash', p.cash);
      push(flow, 'property', p.property);
    } else if (m.kind === 'other' && m.against.length && m.against.every(isPL))
      // A partner's bill paid by the partnership, or the partnership's
      // expense paid by a partner: money (Product/UX S2-1).
      push(flow, 'cash', cents);
    else push('other', null, cents);
  }
  const sumItems = (pred: (i: CapitalItem) => boolean, party?: string | null) =>
    items
      .filter((i) => pred(i) && (party === undefined || i.party === party))
      .reduce((t, i) => t + i.amount, 0n);
  const isC = (form: Kind) => (i: CapitalItem) =>
    i.kind === 'contribution' && i.form === form;
  const isD = (form: Kind) => (i: CapitalItem) =>
    i.kind === 'distribution' && i.form === form;
  k['19a'] = -sumItems(isD('cash'));
  k['19b'] = -sumItems(isD('property'));

  /* ---- the Analysis of Net Income (Loss), line 1 ---- */
  const analysis1 = table.scheduleK
    .filter((l) => l.inAnalysis && k[l.line] !== undefined)
    .reduce((t, l) => t + BigInt(l.inAnalysis!) * k[l.line], 0n);

  /* ---- box 1 and the books' share: P2's split ---- */
  const plAccounts = [...chart.values()]
    .filter((a) => !a.isGroup && ['Income', 'Expense'].includes(a.rootType))
    .map((a) => a.name);
  const box1 = await split(fyo, {
    yearFrom: fromDate,
    toDate,
    profit: p1['23'],
    plAccounts,
    excludeReferences: [...closing],
  });
  const books = await split(fyo, {
    yearFrom: fromDate,
    toDate,
    profit: netIncome,
    plAccounts,
    // core2 r154: the year's posted close left out, so the drawings, and the
    // words, are the draft's before and after it (Product/UX r163 S2).
    excludeReferences: [...closing],
  });
  const parts = box1.partners
    .filter((p) => p.fraction.numerator !== '0')
    .map((p) => ({
      party: p.party,
      f: {
        n: BigInt(p.fraction.numerator),
        d: BigInt(p.fraction.denominator),
      } as Q,
    }));
  const shared = (total: bigint) =>
    parts.length ? largestRemainder(total, parts) : new Map<string, bigint>();

  /* ---- #123: a year whose shares change, by the year's method ---- */
  const changes = partnerChanges(await partnerShareHistory(fyo));
  const method = await allocationFor(fyo, args.taxYear);
  const yearParts = partsOf(changes, box1.fromDate, toDate);
  const varying = yearParts.length > 1;
  const sharedLines = table.scheduleK.filter(
    (l) => l.k1 && (l.kind === 'keys' || l.kind === 'nondeductible')
  );
  let interim: ReturnType<typeof splitParts> = null;
  let lumps: { entry: string; date: string }[] = [];
  if (varying && method.method === 'interim-closing') {
    // An opening entry carries results earned before its day, undated: one
    // dated on or after the first change may hold more than one part's.
    // Before it, every day it covers is in the first part.
    lumps = await openingPLEntries(
      fyo,
      plAccounts,
      yearParts[1].fromDate,
      toDate
    );
    if (!lumps.length) {
      const figured: FiguredPart[] = [];
      for (const part of yearParts) {
        const f = linesOf(
          table,
          await placedPLRows(
            fyo,
            chart,
            { fromDate: part.fromDate, toDate: part.toDate },
            PAGE1_FIELD,
            () => undefined
          ),
          gpKind
        );
        figured.push({
          ...part,
          line23: f.p1['23'],
          lines: Object.fromEntries(
            sharedLines.map((l) => [l.line, f.k[l.line] ?? 0n])
          ),
        });
      }
      interim = splitParts(figured, {
        '23': p1['23'],
        ...Object.fromEntries(
          sharedLines.map((l) => [l.line, k[l.line] ?? 0n])
        ),
      });
    }
  }
  const unresolved = varying && method.method === 'interim-closing' && !interim;

  /* ---- guaranteed payments by partner ---- */
  const gpAccounts = [...chart.values()]
    .filter((a) => !a.isGroup && gpKind(a.name) !== null)
    .map((a) => a.name);
  const gpBy = new Map<string, { services: bigint; capital: bigint }>();
  const gpUnnamed: { ref: string; amount: bigint }[] = [];
  for (const r of await rowsOn(fyo, gpAccounts, toDate)) {
    if (r.date < fromDate || closing.has(r.referenceName)) continue;
    if (!r.party) {
      gpUnnamed.push({ ref: r.referenceName, amount: r.dr });
      continue;
    }
    const g = gpBy.get(r.party) ?? { services: 0n, capital: 0n };
    if (gpKind(r.account) === 'capital') g.capital += r.dr;
    else g.services += r.dr;
    gpBy.set(r.party, g);
  }

  /* ---- capital by partner: the year's start and end per the books ---- */
  const capRows = await rowsOn(
    fyo,
    [PARTNERS_CAPITAL, PARTNERS_DRAWINGS].filter((a) => chart.has(a)),
    toDate
  );
  const startBy = new Map<string, bigint>();
  const endBy = new Map<string, bigint>();
  let closedInYear = false;
  for (const r of capRows) {
    const credit = -r.dr;
    if (r.date < fromDate)
      startBy.set(r.party, (startBy.get(r.party) ?? 0n) + credit);
    endBy.set(r.party, (endBy.get(r.party) ?? 0n) + credit);
    if (r.date >= fromDate && closing.has(r.referenceName)) closedInYear = true;
  }

  /* ---- the partners ---- */
  const recorded = new Set(
    changes.flatMap((c) => c.partners.map((p) => p.party))
  );
  const parties = new Set<string>([
    ...box1.partners.map((p) => p.party),
    ...books.partners.map((p) => p.party),
    ...gpBy.keys(),
    ...items.map((i) => i.party).filter((p): p is string => !!p),
  ]);
  const typeOf = (party: string): PartnerType | null =>
    box1.partners.find((p) => p.party === party)?.partnerType ??
    books.partners.find((p) => p.party === party)?.partnerType ??
    null;
  const shareLines = table.scheduleK.filter(
    (l) =>
      l.k1 &&
      (l.kind === 'keys' || l.kind === 'nondeductible') &&
      (k[l.line] ?? 0n) !== 0n
  );
  const sharedBy = new Map(
    shareLines.map((l) => [
      l.line,
      interim
        ? interim.by[l.line] ?? new Map<string, bigint>()
        : shared(k[l.line]),
    ])
  );
  // #123: box 1 and the shared boxes are the preparer's when unresolved.
  const isShared = (line: string) =>
    line === '1' || sharedLines.some((l) => l.line === line);
  const boxAmount = (party: string, line: string): bigint => {
    if (line === '1')
      return interim
        ? interim.by['23'].get(party) ?? 0n
        : box1.partners.find((p) => p.party === party)?.amount ?? 0n;
    if (line === '4a') return gpBy.get(party)?.services ?? 0n;
    if (line === '4b') return gpBy.get(party)?.capital ?? 0n;
    if (line === '4c')
      return (
        (gpBy.get(party)?.services ?? 0n) + (gpBy.get(party)?.capital ?? 0n)
      );
    if (line === '19a') return -sumItems(isD('cash'), party);
    if (line === '19b') return -sumItems(isD('property'), party);
    return sharedBy.get(line)?.get(party) ?? 0n;
  };
  const LIMITED_SE = `A limited partner's self-employment earnings are their guaranteed payments for services only (${table.cites.limitedSE}).`;
  // verifier-2 r163 S2-1 (words-r163, item J: "at the year's start and
  // end (or the partner's first and last days)"): the shares in force on a
  // day of the year, in order (P1 refuses two changes on one day; the
  // filter also skips any change that lasts no day of the year); each
  // partner's beginning and end are their first and last of those with a
  // share.
  const inYear = changes.filter((c, i) => {
    const next = changes[i + 1]?.effectiveFrom;
    const from = c.effectiveFrom > fromDate ? c.effectiveFrom : fromDate;
    return c.effectiveFrom <= toDate && (!next || next > from);
  });
  const heldShares = (party: string) =>
    inYear
      .map((c) => c.partners.find((p) => p.party === party))
      .filter(
        (p): p is NonNullable<typeof p> =>
          !!p && (p.profitShare > 0 || p.lossShare > 0)
      );
  const pct = (h: number | undefined) => ((h ?? 0) / 100).toFixed(2);
  const namedStart = [...startBy]
    .filter(([p]) => p)
    .reduce((t, [, v]) => t + v, 0n);
  const k1 = [...parties]
    .sort((a, b) => a.localeCompare(b))
    .map((party) => {
      const type = typeOf(party);
      const boxes: K1065Box[] = table.scheduleK
        .filter(
          (l) => l.k1 && l.kind !== 'listed' && l.kind !== 'selfEmployment'
        )
        .map((l) => ({
          box: l.k1!,
          kLine: l.line,
          label: l.label,
          amount:
            unresolved && isShared(l.line)
              ? null
              : fromCents(boxAmount(party, l.line)),
        }))
        .filter(
          (b) =>
            b.box === '1' ||
            (b.amount === null
              ? (k[b.kLine] ?? 0n) !== 0n
              : toCents(b.amount) !== 0n)
        );
      const b1 = boxAmount(party, '1');
      const gpS = boxAmount(party, '4a');
      const gpT = boxAmount(party, '4c');
      const se =
        unresolved && type === 'general'
          ? {
              amount: null,
              note: "Box 1 and box 4c, before the exclusions in the Form 1065 instructions (Line 14a, General partners): box 1 is the preparer's this year (see the allocation).",
            }
          : unresolved && type === 'llc-member'
          ? {
              amount: null,
              asGeneral: null,
              asLimited: fromCents(gpS),
              note: `The preparer decides whether this member is treated as a general or a limited partner (section 1402(a)(13)): as a limited partner ${fmt(
                gpS
              )}; as a general partner, box 1 is the preparer's this year (see the allocation).`,
            }
          : type === 'general'
          ? {
              amount: fromCents(b1 + gpT),
              note: `Box 1 and box 4c, before the exclusions in the Form 1065 instructions (Line 14a, General partners), which are the preparer's.`,
            }
          : type === 'limited'
          ? { amount: fromCents(gpS), note: LIMITED_SE }
          : type === 'llc-member'
          ? {
              amount: null,
              asGeneral: fromCents(b1 + gpT),
              asLimited: fromCents(gpS),
              note: `The preparer decides whether this member is treated as a general or a limited partner (section 1402(a)(13)): as a general partner ${fmt(
                b1 + gpT
              )}; as a limited partner ${fmt(gpS)}.`,
            }
          : {
              amount: null,
              note: `${party} isn't recorded as a partner: the preparer's.`,
            };
      const beginning = startBy.get(party) ?? 0n;
      const contributed =
        sumItems(isC('cash'), party) + sumItems(isC('property'), party);
      const currentYear =
        books.partners.find((p) => p.party === party)?.amount ?? 0n;
      const other = sumItems(
        (i) => i.kind === 'other' || i.kind === 'owed',
        party
      );
      const withdrawals = -(
        sumItems(isD('cash'), party) + sumItems(isD('property'), party)
      );
      const ending =
        beginning + contributed + currentYear + other - withdrawals;
      const perBooks =
        (endBy.get(party) ?? 0n) + (closedInYear ? 0n : currentYear);
      const held = heldShares(party);
      const atStart = held[0] ?? null;
      const atEnd = held[held.length - 1] ?? null;
      const bookShare = books.partners.find((p) => p.party === party);
      // #123: box 1 by the year's method; unresolved, the books' words only.
      const note = k1Note(
        bookShare,
        unresolved ? bookShare?.amount ?? 0n : boxAmount(party, '1'),
        books.basis
      );
      return {
        partner: party,
        partnerType: type,
        recorded: recorded.has(party),
        itemG:
          type === 'general'
            ? 'General partner or LLC member-manager'
            : type === 'limited'
            ? 'Limited partner or other LLC member'
            : type === 'llc-member'
            ? "the preparer's (member-manager or other member)"
            : "the preparer's",
        itemJ: {
          profit: {
            beginning: pct(atStart?.profitShare),
            end: pct(atEnd?.profitShare),
          },
          loss: {
            beginning: pct(atStart?.lossShare),
            end: pct(atEnd?.lossShare),
          },
          capital: { beginning: beginning, ending },
        },
        boxes,
        selfEmployment: se,
        itemL: {
          beginning: fromCents(beginning),
          contributed: fromCents(contributed),
          currentYear: fromCents(currentYear),
          other: fromCents(other),
          withdrawals: fromCents(withdrawals),
          ending: fromCents(ending),
          perBooks: fromCents(perBooks),
          basisNote:
            "The K-1 asks for tax-basis capital. These are the books' figures; the preparer moves them to tax basis.",
          currentYearNote: closedInYear
            ? null
            : "The year isn't closed yet: the year's income is their share as the close would make it.",
        },
        note,
      };
    });
  // Item J's capital share: over the partners' capital, start and end.
  const namedEnd = k1.reduce((t, c) => t + toCents(c.itemL.ending), 0n);
  const k1Out = k1.map((c) => {
    const start = c.itemJ.capital.beginning;
    const end = c.itemJ.capital.ending;
    const capShare = (own: bigint, all: bigint) =>
      all <= 0n || own < 0n
        ? {
            percent: null,
            note: `Capital share: the preparer's (the books' capital is ${fmt(
              all
            )}).`,
          }
        : {
            percent: (() => {
              const u = (own * 1_000_000n + all / 2n) / all;
              return `${u / 10000n}.${String(u % 10000n).padStart(4, '0')}`;
            })(),
            note: null,
          };
    return {
      ...c,
      itemJ: {
        profit: c.itemJ.profit,
        loss: c.itemJ.loss,
        capital: {
          beginning: capShare(start, namedStart),
          end: capShare(end, namedEnd),
          note: "Capital share is from the books' capital.",
        },
      },
    };
  });

  /* ---- Schedule K out, with 14a ---- */
  const anyLlc = k1Out.some((c) => c.partnerType === 'llc-member');
  const anyUnknown = k1Out.some((c) => c.partnerType === null);
  const anyGeneral = k1Out.some((c) => c.partnerType === 'general');
  k['14a'] = k1Out.reduce(
    (t, c) =>
      t + (c.selfEmployment.amount ? toCents(c.selfEmployment.amount) : 0n),
    0n
  );
  const scheduleK: LineOut[] = table.scheduleK.map((l) => {
    const known =
      l.kind !== 'listed' &&
      !(
        l.kind === 'selfEmployment' &&
        (anyLlc || anyUnknown || (unresolved && anyGeneral))
      );
    return {
      line: l.line,
      label: l.label,
      kind: l.kind,
      amount: known ? amt(k[l.line]) : null,
      note:
        l.kind === 'listed'
          ? "The preparer's: the books don't hold it."
          : l.kind === 'line1'
          ? 'Page 1, line 23.'
          : l.line === '3c'
          ? "Line 3a less 3b; the books keep no separate rental expenses, so 3b is the preparer's."
          : l.kind === 'gpServices' && gpOther.length
          ? listed(
              [...new Set(gpOther)].map(
                (a) =>
                  `${a} is counted as for services (4a). If it's for the use of capital, it's moved under ${GUARANTEED_CAPITAL}.`
              )
            )
          : l.kind === 'nondeductible' && mealsTotal !== mealsDeductible
          ? `Includes the meals not deductible: ${fmt(
              mealsTotal - mealsDeductible
            )}.`
          : l.kind === 'selfEmployment' && unresolved && anyGeneral
          ? "The preparer's this year: a general partner's self-employment earnings start from box 1, which isn't split (see the allocation)."
          : l.kind === 'selfEmployment'
          ? anyLlc || anyUnknown
            ? "The preparer's: an LLC member's (or someone not recorded as a partner) self-employment earnings depend on how the preparer treats them. Each K-1 shows the figures."
            : "The partners' box 14 code A added up. General partners: box 1 and box 4c, before the instructions' exclusions; limited partners: guaranteed payments for services."
          : l.kind === 'cash'
          ? "Rows on Partners' Drawings and Partners' Capital that take capital out, paid in cash, from a bank, by card, through a payable settled in cash, or by setting off what a partner owes."
          : l.kind === 'property'
          ? "Rows that take capital out in property (inventory, equipment, other assets). The property's tax basis is the preparer's."
          : null,
      accounts: byName(accountsOf.get(`K${l.line}`) ?? []),
    };
  });

  /* ---- page 1 out ---- */
  const page1: LineOut[] = table.page1.map((l) => ({
    line: l.line,
    label: l.label,
    kind: l.kind,
    amount:
      l.kind === 'listed' &&
      l.line !== '4' &&
      l.line !== '5' &&
      l.line !== '16b'
        ? null
        : l.kind === 'listed'
        ? null
        : amt(p1[l.line]),
    note:
      l.kind === 'listed'
        ? "The preparer's: never computed by Pacioli."
        : l.line === '10'
        ? `Guaranteed payments to partners: ${fmt(
            ks('4a')
          )} for services and ${fmt(
            ks('4b')
          )} for the use of capital (Schedule K, lines 4a and 4b).`
        : l.line === '9' && p1['9'] !== 0n
        ? "Salaries and wages, other than to partners: a partner's pay is a guaranteed payment (line 10), never a wage."
        : l.line === '21' && mealsTotal !== 0n
        ? `Includes meals at ${mealsPercent}%: ${fmt(mealsDeductible)} of ${fmt(
            mealsTotal
          )}; the rest is on Schedule K line 18c.`
        : null,
    accounts: byName(accountsOf.get(l.line) ?? []),
  }));

  /* ---- the tie: books to the Analysis line 1 ---- */
  const differences: {
    kind: string;
    account?: string;
    amount: string;
    why: string;
  }[] = [];
  for (const o of outside)
    differences.push({
      kind: 'outside',
      account: o.account,
      amount: fromCents(
        o.rootType === 'Expense' ? toCents(o.amount) : -toCents(o.amount)
      ),
      why: o.why,
    });
  if (ks('4a') + ks('4b') !== 0n)
    differences.push({
      kind: 'guaranteedPayments',
      amount: fromCents(ks('4a') + ks('4b')),
      why: 'guaranteed payments (Schedule K line 4c): an expense in the books, a partner item in line 1',
    });
  if (k['18c'] !== 0n)
    differences.push({
      kind: 'nondeductible',
      amount: fromCents(k['18c']),
      why: 'nondeductible expenses (Schedule K line 18c): in the books, not in line 1',
    });
  if ((k['18a'] ?? 0n) !== 0n)
    differences.push({
      kind: 'taxExempt',
      amount: fromCents(-(k['18a'] ?? 0n)),
      why: 'tax-exempt interest (Schedule K line 18a): in the books, not in line 1',
    });
  for (const u of unmapped)
    differences.push({
      kind: 'unmapped',
      account: u.account,
      amount: fromCents(
        u.rootType === 'Expense' ? toCents(u.amount) : -toCents(u.amount)
      ),
      why: u.why ?? 'on no line: Pacioli has no Form 1065 line for it',
    });
  const diffSum = differences.reduce((t, d) => t + toCents(d.amount), 0n);

  /* ---- Schedule L ---- */
  const lb = await scheduleLBalances(
    fyo,
    chart,
    { fromDate, toDate },
    L_FIELD,
    lKeyOfLine
  );
  const byKey = new Map<
    LKey,
    {
      account: string;
      accountNumber: string | null;
      beginning: string;
      end: string;
      by: string;
    }[]
  >();
  const lUnmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    line: string;
    beginning: string;
    end: string;
  }[] = [];
  const keyLine = new Map<LKey, string>();
  for (const l of table.scheduleL)
    for (const kk of l.keys ?? []) keyLine.set(kk, l.line);
  const naturalL = (key: LKey, dr: bigint) => {
    const n = sideOfLKey(key) === 'asset' ? dr : -dr;
    return L_CONTRA_KEYS.includes(key) ? -n : n;
  };
  for (const a of lb.accounts) {
    const side =
      a.rootType === 'Asset'
        ? 'asset'
        : a.rootType === 'Liability'
        ? 'liability'
        : 'equity';
    let key = a.placement?.key ?? L_UNPLACED[side];
    // A partner's own account (not capital or drawings): loans to or from
    // partners, as the 1120-S's shareholder loans by name.
    if (
      a.placement?.by !== 'company' &&
      side !== 'equity' &&
      /\bpartners?\b/i.test(a.account)
    )
      key = side === 'asset' ? 'loansToShareholders' : 'loansFromShareholders';
    // Partners' capital: every equity account (line 21), drawings and
    // treasury-like contra accounts at their own sign.
    const n = side === 'equity' ? -1n : 1n;
    const row = {
      account: a.account,
      accountNumber: a.accountNumber,
      beginning: fromCents(
        side === 'equity' ? n * a.beginning : naturalL(key, a.beginning)
      ),
      end: fromCents(side === 'equity' ? n * a.end : naturalL(key, a.end)),
      by: a.placement?.by ?? 'unmapped',
    };
    if (side === 'equity') key = 'retained';
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
    if (!a.placement)
      lUnmapped.push({
        account: a.account,
        accountNumber: a.accountNumber,
        rootType: a.rootType,
        line: keyLine.get(key) ?? '',
        beginning: row.beginning,
        end: row.end,
      });
  }
  if (lb.profitNotClosed.beginning !== 0n || lb.profitNotClosed.end !== 0n)
    byKey.set('retained', [
      ...(byKey.get('retained') ?? []),
      {
        account: 'Income and expense not yet closed',
        accountNumber: null,
        beginning: fromCents(-lb.profitNotClosed.beginning),
        end: fromCents(-lb.profitNotClosed.end),
        by: 'books',
      },
    ]);
  const lineSum = (keys: readonly LKey[], at: 'beginning' | 'end') =>
    keys.reduce(
      (t, kk) =>
        t + (byKey.get(kk) ?? []).reduce((u, r) => u + toCents(r[at]), 0n),
      0n
    );
  const lValues = new Map<string, { beginning: bigint; end: bigint }>();
  let assets = { beginning: 0n, end: 0n };
  let claims = { beginning: 0n, end: 0n };
  for (const l of table.scheduleL) {
    if (!l.keys) continue;
    // Line 21 holds every equity account (keyed 'retained' above).
    const keys: readonly LKey[] =
      l.line === '21'
        ? ['retained']
        : l.keys.filter((x) => x !== 'retained' || l.line === '21');
    const v = {
      beginning: lineSum(keys, 'beginning'),
      end: lineSum(keys, 'end'),
    };
    lValues.set(l.line, v);
    const sign = l.less ? -1n : 1n;
    const side = sideOfLKey(l.keys[0]);
    const next = (x: { beginning: bigint; end: bigint }) => ({
      beginning: x.beginning + sign * v.beginning,
      end: x.end + sign * v.end,
    });
    if (side === 'asset') assets = next(assets);
    else claims = next(claims);
  }
  const lLines = [];
  let prev: { beginning: bigint; end: bigint } | null = null;
  for (const l of table.scheduleL) {
    const v = l.total
      ? l.total === 'assets'
        ? assets
        : claims
      : lValues.get(l.line) ?? { beginning: 0n, end: 0n };
    const isAssetLess = l.less && l.keys && sideOfLKey(l.keys[0]) === 'asset';
    const keys: readonly LKey[] = l.line === '21' ? ['retained'] : l.keys ?? [];
    lLines.push({
      line: l.line,
      label: l.label,
      less: !!l.less,
      beginning: l.listed ? null : fromCents(v.beginning),
      end: l.listed ? null : fromCents(v.end),
      net:
        isAssetLess && prev
          ? {
              beginning: fromCents(prev.beginning - v.beginning),
              end: fromCents(prev.end - v.end),
            }
          : null,
      note: l.listed
        ? "The preparer's: the books don't say which loans are nonrecourse."
        : l.line === '21'
        ? `Partners' capital, ${fmt(
            v.end
          )}: each partner's balance is on their K-1 (item L); they add up to this line.`
        : null,
      accounts: byName(keys.flatMap((kk) => byKey.get(kk) ?? [])),
    });
    prev = v;
  }
  const line21 = lValues.get('21') ?? { beginning: 0n, end: 0n };
  const totalAssets = lb.accounts
    .filter((a) => a.rootType === 'Asset')
    .reduce(
      (t, a) => ({ beginning: t.beginning + a.beginning, end: t.end + a.end }),
      { beginning: 0n, end: 0n }
    );

  /* ---- Schedule M-1 ---- */
  const bookTax = bookTaxItems(rows, { percent: mealsPercent }, undefined);
  const m1Items = bookTax
    .filter((b) => !b.listed)
    .map((b) => ({
      line:
        b.side === 'income'
          ? b.key === 'taxExemptInterest'
            ? '6a'
            : '6'
          : b.key === 'bookDepreciation'
          ? '4a'
          : b.key === 'mealsNotDeducted' || b.key === 'entertainment'
          ? '4b'
          : '4',
      key: b.key,
      amount: b.amount,
      accounts: b.accounts,
      rule: b.rule,
    }));
  const m1Sum = (...lines: string[]) =>
    m1Items
      .filter((i) => lines.includes(i.line))
      .reduce((t, i) => t + toCents(i.amount), 0n);
  const m1: Record<string, bigint> = {
    '1': netIncome,
    '3': ks('4a') + ks('4b'),
    '4': m1Sum('4', '4a', '4b'),
    '4a': m1Sum('4a'),
    '4b': m1Sum('4b'),
    '6': m1Sum('6', '6a'),
    '6a': m1Sum('6a'),
  };
  m1['5'] = m1['1'] + m1['3'] + m1['4'];
  m1['8'] = m1['6'];
  m1['9'] = m1['5'] - m1['8'];
  const m1Diff = m1['9'] - analysis1;

  /* ---- Schedule M-2 (the books' capital) ---- */
  const otherInc = sumItems((i) => i.kind === 'other' && i.amount > 0n);
  const otherDec = -sumItems(
    (i) => (i.kind === 'other' && i.amount < 0n) || i.kind === 'owed'
  );
  const bookVsReturn = netIncome - analysis1;
  const m2v: Record<string, bigint> = {
    '1': line21.beginning,
    '2a': sumItems(isC('cash')),
    '2b': sumItems(isC('property')),
    '3': analysis1,
    '4': otherInc + (bookVsReturn > 0n ? bookVsReturn : 0n),
    '6a': k['19a'],
    '6b': k['19b'],
    '7': otherDec + (bookVsReturn < 0n ? -bookVsReturn : 0n),
  };
  m2v['5'] = m2v['1'] + m2v['2a'] + m2v['2b'] + m2v['3'] + m2v['4'];
  m2v['8'] = m2v['6a'] + m2v['6b'] + m2v['7'];
  m2v['9'] = m2v['5'] - m2v['8'];
  const m2Diff = m2v['9'] - line21.end;
  const m2Items = [
    ...items
      .filter((i) => i.kind === 'other' || i.kind === 'owed')
      .map((i) => ({
        line: i.amount > 0n ? '4' : '7',
        date: i.date,
        party: i.party,
        referenceName: i.referenceName,
        amount: fromCents(abs(i.amount)),
        note:
          i.note ??
          `${
            i.party ?? 'No partner named'
          }: a capital row that isn't a contribution, a distribution or the close (${listed(
            i.against
          )}).`,
      })),
    ...(bookVsReturn !== 0n
      ? [
          {
            line: bookVsReturn > 0n ? '4' : '7',
            date: toDate,
            party: null,
            referenceName: '',
            amount: fromCents(abs(bookVsReturn)),
            note: `The books' net income, ${fmt(netIncome)}, ${
              bookVsReturn > 0n ? 'is more' : 'is less'
            } than line 3 (the Analysis of Net Income, line 1, ${fmt(
              analysis1
            )}): the differences on Schedule M-1, so the capital here stays the books'.`,
          },
        ]
      : []),
  ];

  /* ---- question 4 ---- */
  const positive = (v: bigint | undefined) => (v && v > 0n ? v : 0n);
  const receipts =
    p1['1a'] +
    positive(p1['6']) +
    positive(p1['7']) +
    ['3a', '5', '6a', '7', '9a'].reduce(
      (t, l) => t + positive(l === '3a' ? ks('3a') : k[l]),
      0n
    );
  const a4 = receipts < toCents(limitOf1065(table, 'receipts').amount);
  const b4 = assets.end < toCents(limitOf1065(table, 'assets').amount);
  const m3 = assets.end >= toCents(limitOf1065(table, 'scheduleM3').amount);

  /* ---- #123: the year's method, in words ---- */
  const pctOf = (h: number) =>
    h % 100 === 0 ? `${h / 100}%` : `${(h / 100).toFixed(2)}%`;
  const lumpWords = listed(
    lumps.map(
      (l, i) =>
        `${
          i ? '' : lumps.length === 1 ? 'opening entry ' : 'opening entries '
        }${l.entry} on ${l.date}`
    )
  );
  const firstCut = varying ? yearParts[1].fromDate : '';
  // task w1212 (p123 follow-up 4): why the year can't be split. An opening
  // entry carrying results; with none, a part of the year with income or
  // expense while no partner held a share (splitParts' null).
  const unsplitWhy = lumps.length
    ? `${lumpWords} carr${
        lumps.length === 1 ? 'ies' : 'y'
      } income or expense without the days it was earned`
    : 'part of the year has income or expense while no partner held a share in it';
  const preparerTail =
    "For the preparer: whether the partners may reallocate items under §1.706-4(b), and whether the safe harbor for a partnership whose capital isn't a material income-producing factor applies. Either can change these figures.";
  const recordProration = `If the partners agreed in writing to prorate by days, the owner records it, with its date, in ${ALLOCATION_PLACE}.`;
  const allocationNote = !varying
    ? null
    : method.method === 'proration'
    ? `Shares changed in ${
        table.year
      }. Box 1 and the other shared items are prorated by days, as the partners selected in writing on ${
        method.selectedOn ?? ''
      } (recorded by ${method.recordedBy ?? ''}: '${
        method.why ?? ''
      }'). ${box1.partners.map((p) => p.words).join(' ')} ${preparerTail}`
    : unresolved
    ? `Shares changed in ${
        table.year
      }, and the preview can't split the year by an interim closing of the books: ${unsplitWhy}, so ${
        lumps.length
          ? "what each part of the year earned isn't known"
          : "that part's share can't be given to anyone"
      }. Box 1 and the other shared items are left to the preparer. To fix it, ${
        lumps.length
          ? "post the year's income and expense by date in place of the opening entry"
          : 'record the shares the partners held then'
      }, or, if the partners agreed in writing to prorate by days, record that in ${ALLOCATION_PLACE}. ${preparerTail}`
    : `Shares changed in ${
        table.year
      }. Box 1 and the other shared items follow an interim closing of the books, ${
        method.recorded
          ? `as recorded for the year by ${method.recordedBy ?? ''}: '${
              method.why ?? ''
            }'`
          : 'the default under 26 CFR §1.706-4 when no proration is recorded for the year'
      }. The year is split at each change (a change recorded from ${firstCut} counts as made at the end of ${addDays(
        firstCut,
        -1
      )}), and each part's results go by the shares in that part: ${interim!.parts
        .map(
          (p) =>
            `${p.fromDate} to ${p.toDate}, line 23 ${fmt(p.line23)} (${
              p.basis === 'loss' ? 'by loss shares: ' : ''
            }${p.shares
              .map((x) => `${x.party} ${pctOf(x.share)}`)
              .join(', ')})${
              p.adjustments['23']
                ? `, with ${fmt(
                    p.adjustments['23']
                  )} from rounding the year's meals once`
                : ''
            }`
        )
        .join('; ')}. ${preparerTail} ${recordProration}`;
  const allocation = {
    method: method.method,
    methodWords: methodWords(method.method, method.selectedOn),
    recorded: method.recorded,
    selectedOn: method.selectedOn,
    why: method.why,
    recordedBy: method.recordedBy,
    actionId: method.actionId,
    status: !varying
      ? ('one-part' as const)
      : method.method === 'proration'
      ? ('prorated' as const)
      : unresolved
      ? ('unresolved' as const)
      : ('split' as const),
    parts: (interim?.parts ?? []).map((p) => ({
      fromDate: p.fromDate,
      toDate: p.toDate,
      basis: p.basis,
      line23: fromCents(p.line23),
      shares: p.shares.map((x) => ({
        party: x.party,
        percent: (x.share / 100).toFixed(2),
      })),
      box1: [...p.amounts['23']]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([party, a]) => ({ party, amount: fromCents(a) })),
      roundingAdjustment: p.adjustments['23']
        ? fromCents(p.adjustments['23'])
        : null,
    })),
    openingEntries: lumps,
    recordAt: ALLOCATION_PLACE,
    note: allocationNote,
  };

  /* ---- the checks (listed, never refused) ---- */
  const checks: {
    check: string;
    partner: string | null;
    amount: string | null;
    note: string;
  }[] = [];
  const box1Sum = k1Out.reduce(
    (t, c) => t + toCents(c.boxes.find((b) => b.box === '1')?.amount ?? '0'),
    0n
  );
  if (unresolved)
    checks.push({
      check: 'allocation-unresolved',
      partner: null,
      amount: fromCents(p1['23']),
      note: `Box 1 and the other shared items aren't split among the partners this year: ${unsplitWhy}. See the shares that changed in the year.`,
    });
  else if (box1Sum !== p1['23'])
    checks.push({
      check: 'box1-total',
      partner: null,
      amount: fromCents(box1Sum),
      note: `The partners' box 1s add up to ${fmt(
        box1Sum
      )}, not line 23's ${fmt(p1['23'])}.`,
    });
  if (namedEnd !== line21.end) {
    const unnamedEnd = endBy.get('') ?? 0n;
    checks.push({
      check: 'item-l-total',
      partner: null,
      amount: fromCents(line21.end - namedEnd),
      note: `The partners' ending capital (item L) adds up to ${fmt(
        namedEnd
      )}; Schedule L line 21 is ${fmt(line21.end)}. The difference is ${fmt(
        abs(line21.end - namedEnd)
      )}${
        unnamedEnd !== 0n
          ? `: rows on Partners' Capital or Drawings with no partner named (${fmt(
              unnamedEnd
            )})`
          : ''
      }${
        lb.profitNotClosed.beginning !== 0n
          ? `, earlier years' income not closed to the partners (${fmt(
              -lb.profitNotClosed.beginning
            )})`
          : ''
      }, and any other equity account on line 21.`,
    });
  }
  if (m1Diff !== 0n)
    checks.push({
      check: 'm1-tie',
      partner: null,
      amount: fromCents(abs(m1Diff)),
      note: `Schedule M-1 line 9 is ${fmt(abs(m1Diff))} ${
        m1Diff > 0n ? 'more' : 'less'
      } than the Analysis of Net Income, line 1: accounts on no line (${listed(
        unmapped.map((u) => u.account)
      )}) are in the books' income but not on Schedule K.`,
    });
  for (const a of lb.accounts) {
    if (a.rootType !== 'Equity') continue;
    const key = a.placement?.key;
    const stockOrDividend =
      key === 'capitalStockCommon' ||
      key === 'capitalStockPreferred' ||
      /dividend|capital stock/i.test(a.account);
    if (!stockOrDividend || (a.beginning === 0n && a.end === 0n)) continue;
    checks.push({
      check: 'capital-stock-or-dividends',
      partner: null,
      amount: fromCents(-a.end),
      note: `${a.account} has a balance of ${fmt(
        -(a.end !== 0n ? a.end : a.beginning)
      )}: a partnership has no capital stock or dividends. It's listed on Schedule L line 21; the preparer moves it.`,
    });
  }
  const unnamedOf = (pred: (i: CapitalItem) => boolean) =>
    items.filter((i) => !i.party && pred(i));
  const unnamedDraw = unnamedOf((i) => i.amount < 0n);
  if (unnamedDraw.length)
    checks.push({
      check: 'drawings-not-named',
      partner: null,
      amount: fromCents(-unnamedDraw.reduce((t, i) => t + i.amount, 0n)),
      note: `Rows on Partners' Drawings with no partner named: ${fmt(
        -unnamedDraw.reduce((t, i) => t + i.amount, 0n)
      )} (${listed([
        ...new Set(unnamedDraw.map((i) => i.referenceName)),
      ])}). They're in no partner's K-1.`,
    });
  const unnamedIn = unnamedOf((i) => i.amount > 0n);
  if (unnamedIn.length)
    checks.push({
      check: 'capital-not-named',
      partner: null,
      amount: fromCents(unnamedIn.reduce((t, i) => t + i.amount, 0n)),
      note: `Rows on Partners' Capital with no partner named: ${fmt(
        unnamedIn.reduce((t, i) => t + i.amount, 0n)
      )} (${listed([
        ...new Set(unnamedIn.map((i) => i.referenceName)),
      ])}). They're in no partner's K-1.`,
    });
  if (gpUnnamed.length) {
    const total = gpUnnamed.reduce((t, g) => t + g.amount, 0n);
    checks.push({
      check: 'guaranteed-payments-not-named',
      partner: null,
      amount: fromCents(total),
      note: `Guaranteed payments with no partner named: ${fmt(total)} (${listed(
        [...new Set(gpUnnamed.map((g) => g.ref))]
      )}). They're in no partner's K-1; name the partner on each row.`,
    });
  }
  for (const c of k1Out)
    if (!c.recorded)
      checks.push({
        check: 'not-a-partner',
        partner: c.partner,
        amount: null,
        note: `${c.partner} is named on a partner account but isn't recorded as a partner: their K-1 has no box 1. Record them on the Partners page, under Lists, or correct the row's name.`,
      });

  /* ---- for the preparer ---- */
  const forThePreparer: {
    item: string;
    line: string;
    amount: string | null;
    note: string;
  }[] = [
    {
      item: 'tax-basis-capital',
      line: 'K-1 item L, M-2',
      amount: null,
      note: "The K-1 asks for tax-basis capital, and the instructions tie Schedule M-2 to it. These are the books' figures; the preparer moves them to tax basis, or says Schedule L isn't on the tax basis.",
    },
    {
      item: 'special-allocations',
      line: 'K-1',
      amount: null,
      note: `Every shared item is split by the profit share (the loss share for a loss)${
        !varying
          ? ''
          : method.method === 'proration'
          ? ', by days (proration, as recorded for the year)'
          : unresolved
          ? ": this year, the preparer's (see the shares that changed)"
          : ', part by part (an interim closing of the books)'
      }. Special allocations in the partnership agreement are the preparer's.`,
    },
    {
      item: 'liabilities-and-built-in-gain',
      line: 'K-1 items K, M, N',
      amount: null,
      note: "Each partner's share of liabilities (item K), property contributed with a built-in gain (item M) and section 704(c) amounts (item N): the preparer's.",
    },
    {
      item: 'other-schedules',
      line: 'Schedule B, K-2, K-3, M-3',
      amount: null,
      note: "Schedule B's other questions, Schedules K-2 and K-3, Schedule M-3 and state returns: the preparer's.",
    },
    {
      item: 'due-date',
      line: 'page 1',
      amount: null,
      note: `A calendar-year partnership files by March 15 (${table.cites.dueDate}).`,
    },
  ];
  if (varying)
    forThePreparer.push({
      item: 'varying-interests',
      line: 'K-1',
      amount: null,
      note: allocationNote!,
    });
  if (
    k1Out.some(
      (c) => c.partnerType === 'limited' || c.partnerType === 'llc-member'
    )
  )
    forThePreparer.push({
      item: 'self-employment',
      line: 'K 14a',
      amount: null,
      note: "Self-employment for limited partners and LLC members: each K-1 shows the figures; whether an LLC member is treated as a general or a limited partner is the preparer's.",
    });
  if (ks('4a') + ks('4b') !== 0n)
    forThePreparer.push({
      item: 'health-insurance',
      line: '10, M-1 3',
      amount: fromCents(ks('4a') + ks('4b')),
      note: "Guaranteed payments for a partner's health insurance aren't marked in the books: Schedule M-1 line 3 counts them all; the preparer separates them.",
    });
  for (const i of items.filter(
    (x) => x.kind === 'distribution' && x.form === 'property'
  ))
    forThePreparer.push({
      item: 'property-distribution',
      line: 'K 19b, M-2 6b',
      amount: fromCents(-i.amount),
      note: `${fmt(-i.amount)} left the partnership as property, not cash (${
        i.referenceName
      } on ${i.date}, ${
        i.party ?? 'no partner named'
      }). Line 19b and Schedule M-2 line 6b take the property's tax basis: the preparer's.`,
    });
  for (const i of items.filter(
    (x) => x.kind === 'contribution' && x.form === 'property'
  ))
    forThePreparer.push({
      item: 'property-contribution',
      line: 'M-2 2b',
      amount: fromCents(i.amount),
      note: `${fmt(i.amount)} came in as property (${i.referenceName} on ${
        i.date
      }, ${
        i.party ?? 'no partner named'
      }), at the books' value. Schedule M-2 line 2b and item M (built-in gain) are the preparer's.`,
    });
  for (const i of items.filter((x) => x.kind === 'owed'))
    forThePreparer.push({
      item: 'drawings-still-owed',
      line: 'K 19a',
      amount: fromCents(-i.amount),
      note: i.note ?? '',
    });
  if (lb.profitNotClosed.beginning !== 0n)
    forThePreparer.push({
      item: 'earlier-years-not-closed',
      line: 'L 21, item L',
      amount: fromCents(-lb.profitNotClosed.beginning),
      note: `${fmt(
        abs(lb.profitNotClosed.beginning)
      )} of earlier years' income and expense isn't closed to the partners' capital: it's in Schedule L line 21, in no partner's beginning capital. Close the earlier year first.`,
    });
  if (p1['2'] !== 0n)
    forThePreparer.push({
      item: 'form-1125-a',
      line: '2',
      amount: amt(p1['2']),
      note: `Cost of goods sold comes from Form 1125-A (${table.instructions}, Line 2); the books' figure is shown.`,
    });
  if (p1['16a'] !== 0n)
    forThePreparer.push({
      item: 'form-4562',
      line: '16a',
      amount: amt(p1['16a']),
      note: "Line 16a uses the books' depreciation; Form 4562, line 16b and section 179 (Schedule K line 12) are the preparer's.",
    });
  if (mealsTotal !== 0n)
    forThePreparer.push({
      item: 'meals-exceptions',
      line: '21',
      amount: fromCents(mealsTotal),
      note: `Meals at ${mealsPercent}%, the rest on Schedule K line 18c. Exceptions aren't applied: the preparer's.`,
    });
  if (fy.months !== 12)
    forThePreparer.push({
      item: 'short-tax-year',
      line: 'top of page 1',
      amount: null,
      note: `This tax year is ${fy.months} months (${fromDate} to ${toDate}), not 12: the preparer decides how it's filed.`,
    });

  const complete = unmapped.length === 0;
  const small = a4 && b4;
  return {
    status: 'preview' as const,
    complete,
    statusNote: complete
      ? FORM_1065_PREVIEW_NOTE
      : `${FORM_1065_PREVIEW_NOTE} Not final: ${unmapped.length} account${
          unmapped.length === 1 ? ' is' : 's are'
        } on no line.`,
    taxYear: String(table.year),
    fromDate,
    toDate,
    months: fy.months,
    currency,
    source: {
      form: table.form,
      instructions: table.instructions,
      k1Form: table.k1Form,
      k1Instructions: table.k1Instructions,
      checkedOn: table.checkedOn,
    },
    page1,
    // #123: how box 1 and the shared items are split this year.
    allocation,
    meals: {
      line: '21',
      total: fromCents(mealsTotal),
      percent: mealsPercent,
      deductible: fromCents(mealsDeductible),
      notDeductible: fromCents(mealsTotal - mealsDeductible),
    },
    scheduleK,
    analysis: {
      line1: fromCents(analysis1),
      line2: (() => {
        const sumOf = (t: PartnerType | null) =>
          k1Out
            .filter((c) => c.partnerType === t)
            .reduce(
              (acc, c) =>
                acc +
                c.boxes.reduce((u, b) => {
                  const l = table.scheduleK.find((x) => x.line === b.kLine);
                  return (
                    u +
                    (l?.inAnalysis && b.amount !== null
                      ? BigInt(l.inAnalysis) * toCents(b.amount)
                      : 0n)
                  );
                }, 0n),
              0n
            );
        // #123: by partner, so the preparer's while the allocation is.
        if (unresolved)
          return {
            generalPartners: null,
            limitedPartners: null,
            llcMembers: null,
            note: "By the kind of partner: the preparer's this year, as box 1 is (see the allocation).",
          };
        return {
          generalPartners: fromCents(sumOf('general')),
          limitedPartners: fromCents(sumOf('limited')),
          llcMembers: anyLlc ? fromCents(sumOf('llc-member')) : null,
          note: "The column (corporate, individual active or passive, partnership, exempt organization, nominee) is the preparer's: Pacioli doesn't record what kind of person or entity a partner is, or whether they take part in the business. LLC members go in row a or b by the K-1 box the preparer checks (item G).",
        };
      })(),
    },
    tie: {
      netIncomePerBooks: fromCents(netIncome),
      analysisLine1: fromCents(analysis1),
      differences,
      ties: netIncome + diffSum === analysis1,
      difference: fromCents(analysis1 - netIncome - diffSum),
      note: 'The Analysis of Net Income, line 1, is the net income per books plus each difference named.',
    },
    outside: byName(outside),
    unmapped: byName(unmapped),
    scheduleL: {
      lines: lLines,
      unmapped: byName(lUnmapped),
      tie: {
        totalAssets: {
          beginning: fromCents(totalAssets.beginning),
          end: fromCents(totalAssets.end),
        },
        line14: {
          beginning: fromCents(assets.beginning),
          end: fromCents(assets.end),
        },
        line22: {
          beginning: fromCents(claims.beginning),
          end: fromCents(claims.end),
        },
        ties:
          totalAssets.beginning === assets.beginning &&
          totalAssets.end === assets.end &&
          assets.beginning === claims.beginning &&
          assets.end === claims.end,
        note: "Schedule L is the books' balance sheet: line 14 is its total assets, and line 22 equals line 14. Every equity account, and income and expense not yet closed, are in line 21.",
      },
    },
    scheduleM1: {
      lines: table.m1.map((l) => ({
        line: l.line,
        label: l.label,
        kind: l.kind,
        amount: l.kind === 'listed' ? null : fromCents(m1[l.line] ?? 0n),
        note:
          l.line === '3'
            ? "Guaranteed payments: an expense in the books, part of the partners' income on the return."
            : l.kind === 'listed'
            ? "The preparer's (counted as 0 here)."
            : null,
      })),
      items: m1Items,
      tie: {
        line9: fromCents(m1['9']),
        analysisLine1: fromCents(analysis1),
        ties: m1Diff === 0n,
        difference: fromCents(m1Diff),
        note:
          m1Diff === 0n
            ? "Line 9 equals the Analysis of Net Income, line 1. The listed lines count as 0 here; the preparer's figures change both."
            : `Line 9 is ${fmt(abs(m1Diff))} ${
                m1Diff > 0n ? 'more' : 'less'
              } than the Analysis of Net Income, line 1: accounts on no line are in the books' income but not on Schedule K.`,
      },
    },
    scheduleM2: {
      lines: table.m2.map((l) => ({
        line: l.line,
        label: l.label,
        amount: fromCents(m2v[l.line] ?? 0n),
        note:
          l.line === '1'
            ? "Schedule M-2 here is the books' capital. The instructions tie it to the partners' tax-basis capital (item L); the preparer moves it to tax basis, or says Schedule L isn't on the tax basis."
            : l.line === '3'
            ? 'The Analysis of Net Income (Loss), line 1.'
            : null,
      })),
      items: m2Items,
      tie: {
        line9: fromCents(m2v['9']),
        line21: fromCents(line21.end),
        ties: m2Diff === 0n,
        difference: fromCents(m2Diff),
        note:
          m2Diff === 0n
            ? "Line 9 equals Schedule L line 21 at the year's end."
            : `Line 9 is ${fmt(abs(m2Diff))} ${
                m2Diff > 0n ? 'more' : 'less'
              } than Schedule L line 21: movements on equity accounts other than Partners' Capital and Partners' Drawings aren't read here.`,
      },
    },
    schedules: {
      question4: {
        totalReceipts: fromCents(receipts),
        totalAssets: fromCents(assets.end),
        a: a4,
        b: b4,
        ask: "Were the K-1s furnished to the partners by the return's due date, with extensions? Is the partnership not filing Schedule M-3?",
        note: small
          ? "Total receipts are under 250,000.00 and total assets under 1,000,000.00. Schedules L, M-1 and M-2 and item L on each K-1 aren't required if the other two also hold. They're shown anyway."
          : 'Schedules L, M-1 and M-2 and item L on each K-1 are required.',
      },
      M3: m3 ? ('required' as const) : ('notRequired' as const),
      limits: table.limits.map((l) => ({
        id: l.id,
        when: l.when,
        amount: l.amount,
        source: l.source,
        checkedOn: l.checkedOn,
      })),
    },
    k1: k1Out,
    k1Note: `Box 1 is line 23 split by each partner's profit share (loss share for a loss), by days, as the year's close splits the result: the boxes add up to the line. Every other shared box uses the same fractions. Boxes 4a/4b and 19 A/C are each partner's own rows. Box 13's code (60% or 30%) and box 18's are the preparer's.`,
    checks,
    forThePreparer,
  };
}

export type Form1065Summary = Awaited<ReturnType<typeof form1065Summary>>;

/** The summary for a preparer: the preview line first, then each section. */
export function form1065Csv(r: Form1065Summary): string {
  const nums = (xs: { account: string; accountNumber: string | null }[]) =>
    xs.map((a) => a.accountNumber ?? a.account).join('; ');
  const lineRow = (section: string, l: LineOut) =>
    csvLine([
      section,
      l.line,
      l.label,
      l.amount ?? '',
      nums(l.accounts),
      l.note ?? '',
    ]);
  return `${[
    csvLine(['key', 'value', 'source', 'note']),
    csvLine(['status', r.statusNote]),
    csvLine(['taxYear', r.taxYear]),
    csvLine(['fromDate', r.fromDate]),
    csvLine(['toDate', r.toDate]),
    csvLine(['currency', r.currency]),
    csvLine(['form', r.source.form, '', `checked ${r.source.checkedOn}`]),
    csvLine(['instructions', r.source.instructions]),
    csvLine(['page1', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.page1.map((l) => lineRow('page1', l)),
    csvLine(['scheduleK', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.scheduleK.map((l) => lineRow('scheduleK', l)),
    csvLine(['analysis', '1', 'Net income (loss)', r.analysis.line1]),
    csvLine([
      'analysis',
      '2a',
      'General partners',
      r.analysis.line2.generalPartners,
      '',
      r.analysis.line2.note,
    ]),
    csvLine([
      'analysis',
      '2b',
      'Limited partners',
      r.analysis.line2.limitedPartners,
    ]),
    csvLine(['scheduleL', 'line', 'label', 'beginning', 'end', 'note']),
    ...r.scheduleL.lines.map((l) =>
      csvLine([
        'scheduleL',
        l.line,
        l.label,
        l.beginning ?? '',
        l.end ?? '',
        l.note ?? '',
      ])
    ),
    csvLine(['scheduleM1', 'line', 'label', 'amount', '', 'note']),
    ...r.scheduleM1.lines.map((l) =>
      csvLine(['scheduleM1', l.line, l.label, l.amount ?? '', '', l.note ?? ''])
    ),
    csvLine(['scheduleM2', 'line', 'label', 'amount', '', 'note']),
    ...r.scheduleM2.lines.map((l) =>
      csvLine(['scheduleM2', l.line, l.label, l.amount, '', l.note ?? ''])
    ),
    ...r.scheduleM2.items.map((i) =>
      csvLine([
        'scheduleM2-item',
        i.line,
        i.referenceName,
        i.amount,
        i.party ?? '',
        i.note,
      ])
    ),
    csvLine([
      'question4',
      r.schedules.question4.totalReceipts,
      r.schedules.question4.totalAssets,
      '',
      '',
      r.schedules.question4.note,
    ]),
    csvLine(['k1', 'partner', 'box', 'amount', 'note']),
    ...r.k1.flatMap((c) => [
      ...c.boxes.map((b) =>
        csvLine(['k1', c.partner, b.box, b.amount, b.label])
      ),
      csvLine([
        'k1',
        c.partner,
        '14 A',
        c.selfEmployment.amount ?? '',
        c.selfEmployment.note,
      ]),
      csvLine(['k1', c.partner, 'G', '', c.itemG]),
      ...(
        [
          'beginning',
          'contributed',
          'currentYear',
          'other',
          'withdrawals',
          'ending',
        ] as const
      ).map((key) =>
        csvLine([
          'k1',
          c.partner,
          `L ${key}`,
          c.itemL[key],
          key === 'ending' ? c.itemL.basisNote : '',
        ])
      ),
    ]),
    ...r.checks.map((c) =>
      csvLine(['check', c.check, c.partner ?? '', c.amount ?? '', c.note])
    ),
    ...r.forThePreparer.map((x) =>
      csvLine(['preparer', x.item, x.line, x.amount ?? '', x.note])
    ),
  ].join('\n')}\n`;
}

export const getForm1065Summary: ReadTool = {
  name: 'get_form_1065_summary',
  kind: 'read',
  description: `United States partnerships and multi-member LLCs (#100 P3, preview): a tax year's books on Form 1065, U.S. Return of Partnership Income, and each partner's Schedule K-1 figures. Only for a US company of organization type "partnership" on every day of the tax year (BUSINESS_RULE_VIOLATION, details.reason FORM_1065_NOT_A_PARTNERSHIP, with details.organizationType, day and form, the type's own return), only for a tax year in Pacioli's dated table (2025; VALIDATION_ERROR on taxYear otherwise, and for a year the IRS hasn't published), and only with partners recorded for the year (BUSINESS_RULE_VIOLATION, the year's close refusals: CLOSING_PARTNERS_MISSING, CLOSING_PARTNERS_LATE). \`page1\`: lines 1a to 32 as printed; line 10 the year's rows on the accounts under Guaranteed Payments to Partners; 23 = 8 − 22; 24–32 listed (the preparer's). \`scheduleK\`: line 1 = line 23; 4a/4b/4c the guaranteed payments for services and capital (an account under the group that is neither counted in 4a, with a note); 19a/19b the year's rows taking partners' capital out, cash (cash, bank, card, a security, setting off a receivable, a payable settled in cash) or property (other assets), split by weight; a payable still owed at the year's end is listed, not distributed; 14a the partners' 14A, null with an LLC member. \`analysis\`: line 1 by the form's formula; line 2 general and limited partners (columns the preparer's). \`scheduleL\` (every equity account in line 21), \`scheduleM1\` (line 3 the guaranteed payments; line 9 tied to the Analysis line 1), \`scheduleM2\` (the books' capital: 2a/2b contributions by the same rule, 3 the Analysis line 1, 4/7 other rows and the books-to-return difference, 6a/6b distributions; line 9 tied to L line 21), \`schedules.question4\` (receipts under 250,000 and assets under 1,000,000; the other two conditions asked in words). \`k1\`: one card per partner, or anyone named on a partner account: boxes (1: line 23 by P2's split, by days; shared boxes by the same fractions; 4a/4b/4c, 19 A/C the partner's own), \`selfEmployment\` (14 A: general box 1 + 4c; limited 4a; LLC member both figures, amount null), item G, item J (profit and loss shares at the start and end; capital share over the partners' capital, or the preparer's), item L (book basis: beginning, contributed, current-year net income as P2 splits the books' net income, other, withdrawals, ending; \`perBooks\` the ledger's). \`checks\` and \`forThePreparer\`: listed, never refused. Amounts are decimal strings in dollars. ${FORM_1065_PREVIEW_NOTE} format "csv": the summary as rows, the preview line first.`,
  input: summaryInput,
  async run(ctx, args: SummaryInput) {
    const r = await form1065Summary(ctx, args);
    if (args.format !== 'csv') return r;
    return {
      status: r.status,
      statusNote: r.statusNote,
      taxYear: r.taxYear,
      csv: form1065Csv(r),
    };
  },
};
