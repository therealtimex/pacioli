/**
 * Pacioli (#99, preview): `get_schedule_c_summary`, the year's books on
 * Schedule C (Form 1040) for a US sole proprietor or single-member LLC,
 * and `set_account_schedule_c_line`, the company's own line for an account.
 *
 * - Only a US company of organization type "sole-proprietor" (#98), and
 *   only a tax year in the dated table (regional/forms/usScheduleC.ts).
 *   The calendar year: a sole proprietor's tax year.
 * - Each income and expense account with a figure goes on the line the
 *   company set (`Account.scheduleCLine`, a group's for its sub-accounts),
 *   else its default by type, Standard-chart name or words in its name;
 *   else it is listed unmapped, never guessed. `outside`: never on
 *   Schedule C (entertainment, the owner's own health insurance).
 * - Meals (24b) at the year's percent, the halving shown.
 * - Line 31 is tied to the year's P&L, each difference named.
 * - Listed for the preparer, never decided: line 30 (home office), the
 *   vehicle method, depreciation (the books' figure is the book figure),
 *   self-employment tax, the meals exception.
 * - The 1099-NEC and 1099-K forms the owner received: the year's saved
 *   forms (#174, agent-tools/received1099.ts), or the ones passed in the
 *   call (argument > saved > none). Matched to line 1, with line 2's
 *   refunds and line 10's fees shown apart; never booked, and line 1 never
 *   moves for them (US-Q6). When the 1099-NEC total is above line 1, the
 *   2026 instructions' Line 1 sentence is given ("If the total amounts that
 *   were reported in box 1a of Forms 1099-NEC are more than the total you
 *   are reporting on line 1, attach a statement explaining the
 *   difference."), with a draft. For 1099-K the instructions ask no
 *   statement: Part I points to the form's Instructions for Payee and
 *   IRS.gov/Gig.
 *
 * A preview: every answer and the CSV say to review it with a US preparer.
 * Reads only; the write tool changes one setting and posts nothing.
 */
import { formatOwnerAmount } from 'regional/forms/us990';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { loadClassification } from 'models/statements/classification';
import { ModelNameEnum } from 'models/types';
import {
  companyCountryCode,
  storedOrganizationType,
} from 'models/organizationType';
import {
  deductibleMeals,
  defaultScheduleCLine,
  fromCents,
  OUTSIDE,
  OUTSIDE_BY_COMPANY,
  rootOfLine,
  SCHEDULE_C_LINE_VALUES,
  SCHEDULE_C_PREVIEW_NOTE,
  SCHEDULE_C_YEARS,
  ScheduleCYear,
  scheduleCYear,
  toCents,
  unmappedWhy,
} from 'regional/forms/usScheduleC';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { savedReceived1099 } from '../received1099';
import {
  ACCOUNTING_METHODS,
  checkHeaderArgs,
  FILED_1099,
  INVENTORY_471C,
  OTHER_METHOD_MAX,
  scheduleCHeader,
  ScheduleCHeader,
} from '../scheduleCChoices';
import { AgentToolError, fieldError } from '../errors';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { findChartAccount } from './chart';
import { profitAndLoss } from './statements';
import { getTrialBalance } from './trialBalance';
import { csvLine } from './vnReports';

const ACCOUNT = ModelNameEnum.Account;
const FIELD = 'scheduleCLine';
const SOLE_PROPRIETOR = 'sole-proprietor';

type By = 'company' | 'type' | 'standard' | 'name';

interface AccountRow {
  name: string;
  accountNumber: string | null;
  rootType: string;
  accountType: string | null;
  isGroup: boolean;
  parentAccount: string | null;
  own: string;
}

interface Placed {
  line: string;
  by: By;
  why?: string;
  /** The account whose setting it is (itself or a group above it). */
  from?: string;
}

async function chartRows(fyo: Fyo): Promise<Map<string, AccountRow>> {
  const rows = (await fyo.db.getAllRaw(ACCOUNT, {
    fields: [
      'name',
      'accountNumber',
      'rootType',
      'accountType',
      'isGroup',
      'parentAccount',
      FIELD,
    ],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      String(r.name),
      {
        name: String(r.name),
        accountNumber: String(r.accountNumber ?? '').trim() || null,
        rootType: String(r.rootType ?? ''),
        accountType: (r.accountType as string) || null,
        isGroup: Boolean(r.isGroup),
        parentAccount: (r.parentAccount as string) || null,
        own: String(r[FIELD] ?? ''),
      },
    ])
  );
}

/**
 * Where an account goes: the company's line on it or the nearest group
 * above it, else its default; undefined: unmapped.
 */
function placeOf(
  chart: Map<string, AccountRow>,
  name: string
): Placed | undefined {
  const a = chart.get(name);
  if (!a) return undefined;
  for (
    let at: AccountRow | undefined = a, depth = 0;
    at && depth < 50;
    at = at.parentAccount ? chart.get(at.parentAccount) : undefined, depth++
  ) {
    if (at.own)
      return {
        line: at.own,
        by: 'company',
        ...(at.own === OUTSIDE ? { why: OUTSIDE_BY_COMPANY } : {}),
        ...(at.name !== a.name ? { from: at.name } : {}),
      };
  }
  return defaultScheduleCLine(a);
}

/** The gate: a US company whose organization type is sole-proprietor. */
export async function assertSoleProprietor(fyo: Fyo) {
  const country = await companyCountryCode(fyo);
  const type = await storedOrganizationType(fyo);
  if (country === 'us' && type === SOLE_PROPRIETOR) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The Schedule C summary is for a US sole proprietor or single-member LLC (organization type "${SOLE_PROPRIETOR}"); this company is ${
      country === 'us'
        ? `of type ${type ? `"${type}"` : 'none'}`
        : 'not a US company'
    }. The owner sets the type in Settings (organizationType); it keeps the Standard chart.`,
    {
      reason: 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR',
      organizationType: type,
      countryCode: country,
    }
  );
}

function yearOf(value: string): ScheduleCYear {
  const y = scheduleCYear(Number(value));
  if (y) return y;
  const have = SCHEDULE_C_YEARS.map((x) => x.year).join(', ');
  throw fieldError(
    'year',
    `Pacioli has Schedule C for ${have} only (the form's lines and rules come from that year's IRS form and instructions); ${value} isn't in its table, so there is no summary for it`,
    'VALIDATION_ERROR',
    { years: SCHEDULE_C_YEARS.map((x) => String(x.year)) }
  );
}

const summaryInput = s.object({
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2026',
    description:
      'The tax year (the calendar year). Only a year in the dated table (2026).',
  }),
  received1099: s.optional(
    s.array(
      s.object({
        form: s.enum(['1099-NEC', '1099-K'] as const, 'The form received.'),
        payer: s.string({
          max: 200,
          description: 'Who sent it, as on the form. Echoed, never checked.',
        }),
        amount: s.money({
          description:
            'Box 1a (nonemployee compensation) of a 1099-NEC, box 1a (gross amount) of a 1099-K, in dollars, as on the form.',
        }),
      }),
      {
        max: 50,
        description:
          "For this read only: the 1099-NEC and 1099-K forms received for the year, as on the forms, used in place of the ones saved (an empty list counts: none). Leave it out to read the saved forms (the owner's, on the Schedule C page, and record_1099_received's). Matched to line 1, never booked.",
      }
    )
  ),
  // #172 (task us2): a one-off answer for this read; the owner's saved
  // answer is used when none is passed. The summary never saves one.
  accountingMethod: s.optional(
    s.enum(
      ACCOUNTING_METHODS,
      'Line F for this read only: "cash", "accrual" or "other" (with accountingMethodOther). Leave it out to read the owner\'s saved answer.'
    )
  ),
  accountingMethodOther: s.optional(
    s.string({
      max: OTHER_METHOD_MAX,
      description:
        'With accountingMethod "other": which method, e.g. "hybrid".',
    })
  ),
  inventory471c: s.optional(
    s.enum(
      INVENTORY_471C,
      'The section 471(c) inventory treatment for this read only: "inventory" (keeps an inventory, Part III), "supplies" (treats it as nonincidental materials and supplies) or "books" (follows its books\' own treatment). Leave it out to read the owner\'s saved answer.'
    )
  ),
  filed1099: s.optional(
    s.enum(
      FILED_1099,
      'Line J for this read only: "yes" or "no". Leave it out to read the owner\'s saved answer.'
    )
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first.'
    )
  ),
});
type SummaryInput = InferShape<typeof summaryInput.shape>;

export interface ScheduleCAccount {
  account: string;
  accountNumber: string | null;
  amount: string;
  by: By;
  /** The group whose line it takes, when not its own. */
  from?: string;
}

export interface ScheduleCLineOut {
  line: string;
  part: 'I' | 'II' | 'III';
  label: string;
  kind: 'account' | 'total' | 'listed';
  /** null: listed, never computed (line 30). */
  amount: string | null;
  listed?: true;
  note: string | null;
  accounts: ScheduleCAccount[];
}

export interface ScheduleCSummary {
  status: 'preview';
  /** v2: false while any account is on no line (line 31 isn't final). */
  complete: boolean;
  statusNote: string;
  year: string;
  fromDate: string;
  toDate: string;
  currency: string;
  source: { form: string; instructions: string; checkedOn: string };
  /**
   * #172 (task us2): lines F, I and J and the 471(c) inventory treatment.
   * F, 471(c) and J are the owner's stated answers (or a one-off argument),
   * never assumed; I is the 1099 totals'.
   */
  header: ScheduleCHeader & {
    labels: { F: string; I: string; J: string; inventory471c: string };
    source: string;
    checkedOn: string;
  };
  lines: ScheduleCLineOut[];
  meals: {
    line: '24b';
    total: string;
    percent: number;
    deductible: string;
    notDeductible: string;
    rule: string;
    source: string;
  };
  tie: {
    profitAndLoss: string;
    line31: string;
    differences: {
      kind: 'meals-not-deductible' | 'outside' | 'unmapped';
      account?: string;
      amount: string;
      why: string;
    }[];
    ties: boolean;
    difference: string;
    /**
     * v2 (Product/UX S2): the accounts on no line, and how much line 31
     * leaves out because of them; null when every account is placed.
     */
    unplaced: { accounts: number; amount: string } | null;
    note: string;
  };
  outside: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    by: By;
    why: string;
  }[];
  unmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    /** core2 r139c: why it's on no line, and the choice when it's a federal tax that doesn't say which. */
    why: string;
  }[];
  draws: { account: string; amount: string; note: string }[];
  forThePreparer: {
    item:
      | 'home-office'
      | 'vehicle'
      | 'depreciation'
      | 'self-employment-tax'
      | 'meals-80-percent';
    line: string;
    amount: string | null;
    note: string;
  }[];
  received1099: Received1099Out;
}

/** #174 (task us6): the forms received, matched to line 1. */
export interface Received1099Out {
  /** argument > saved > none. */
  from: 'argument' | 'saved' | 'none';
  forms: {
    entry: string | null;
    form: string;
    payer: string;
    amount: string;
    note: string | null;
    recordedBy: 'owner' | 'agent' | null;
    savedOn: string | null;
  }[];
  totals: { nec: string; k: string };
  total: string;
  line1: string;
  overLine1: boolean;
  match: {
    line1: string;
    /** total less line 1: negative when the forms are below it. */
    difference: string;
    /** Shown apart, never taken off: the books' returns and allowances. */
    refunds: { line: '2'; amount: string; accounts: ScheduleCAccount[] };
    /** Shown apart, never taken off: commissions and fees. */
    fees: { line: '10'; amount: string; accounts: ScheduleCAccount[] };
    note: string;
  };
  /** Only when the 1099-NEC total is above line 1 (the instructions, Line 1). */
  statement: {
    form: '1099-NEC';
    necTotal: string;
    line1: string;
    over: string;
    instruction: string;
    source: string;
    draft: string;
  } | null;
  /** When the forms are above line 1 and a 1099-K is among them. */
  k: { over: string; instruction: string; source: string; note: string } | null;
  note: string;
}

/** The forms received for the summary: argument > saved > none. */
async function received1099Of(
  fyo: Fyo,
  table: ScheduleCYear,
  args: SummaryInput,
  line1: bigint,
  accountsOf: (line: string) => ScheduleCAccount[],
  of: (line: string) => bigint
): Promise<Received1099Out> {
  const year = String(table.year);
  const saved = await savedReceived1099(fyo, year);
  const given = args.received1099 !== undefined;
  const forms: Received1099Out['forms'] = given
    ? (args.received1099 ?? []).map((x) => ({
        entry: null,
        form: x.form,
        payer: x.payer,
        amount: fromCents(toCents(String(x.amount))),
        note: null,
        recordedBy: null,
        savedOn: null,
      }))
    : saved.map((x) => ({
        entry: x.entry,
        form: x.form,
        payer: x.payer,
        amount: x.amount,
        note: x.note,
        recordedBy: x.recordedBy,
        savedOn: x.savedOn,
      }));
  const from = given ? 'argument' : saved.length ? 'saved' : 'none';
  const sum = (f: string) =>
    forms
      .filter((x) => x.form === f)
      .reduce((a, x) => a + toCents(x.amount), 0n);
  const nec = sum('1099-NEC');
  const k = sum('1099-K');
  const total = nec + k;
  const n = (c: number) => `${c} form${c === 1 ? '' : 's'}`;
  const byOwner = saved.filter((x) => x.recordedBy === 'owner').length;
  const whose =
    byOwner === saved.length
      ? ''
      : byOwner === 0
      ? ', all by the agent'
      : ` (${byOwner} by the owner, ${saved.length - byOwner} by the agent)`;
  const fromNote =
    from === 'argument'
      ? `From the ${n(forms.length)} passed in this call; ${
          saved.length
            ? `${n(saved.length)} ${
                saved.length === 1 ? 'is' : 'are'
              } saved for ${year} and weren't used.`
            : `nothing is saved for ${year}.`
        }`
      : from === 'saved'
      ? `From the ${n(saved.length)} saved for ${year}${whose}.`
      : `No 1099-NEC or 1099-K is saved for ${year}, and none was passed. The owner enters them on the Schedule C page, or the agent with record_1099_received.`;
  const words = table.received1099;
  const statement =
    nec > line1
      ? {
          form: '1099-NEC' as const,
          necTotal: fromCents(nec),
          line1: fromCents(line1),
          over: fromCents(nec - line1),
          instruction: words.statement,
          source: words.statementSource,
          draft: [
            `Statement for Schedule C (Form 1040) ${year}, line 1. The Forms 1099-NEC received total $${formatOwnerAmount(
              nec
            )}. Line 1 reports gross receipts of $${formatOwnerAmount(
              line1
            )}, $${formatOwnerAmount(
              nec - line1
            )} less. The difference: ____ (to be explained by the owner or preparer).`,
            ...forms
              .filter((x) => x.form === '1099-NEC')
              .map(
                (x) =>
                  `- ${x.payer}: $${formatOwnerAmount(x.amount)}${
                    x.note ? ` (${x.note})` : ''
                  }`
              ),
          ].join('\n'),
        }
      : null;
  const kOut =
    total > line1 && k > 0n
      ? {
          over: fromCents(total - line1),
          instruction: words.k,
          source: words.kSource,
          note: `The forms together come to ${formatOwnerAmount(
            total - line1
          )} more than line 1. The instructions ask for a statement only for Forms 1099-NEC; for a 1099-K they point to the form's Instructions for Payee and IRS.gov/Gig. The refunds and fees are shown apart; how a 1099-K is matched is the preparer's (US-Q6).`,
        }
      : null;
  return {
    from,
    forms,
    totals: { nec: fromCents(nec), k: fromCents(k) },
    total: fromCents(total),
    line1: fromCents(line1),
    overLine1: total > line1,
    match: {
      line1: fromCents(line1),
      difference: fromCents(total - line1),
      refunds: {
        line: '2',
        amount: fromCents(of('2')),
        accounts: accountsOf('2'),
      },
      fees: {
        line: '10',
        amount: fromCents(of('10')),
        accounts: accountsOf('10'),
      },
      note: "A 1099-K counts card and app payments gross: refunds, fees and sales tax included. Line 2's refunds and line 10's fees are shown beside it so the preparer can match them; Pacioli doesn't adjust line 1 (US-Q6).",
    },
    statement,
    k: kOut,
    note: `${fromNote} The forms are as on paper; the books record none, and line 1 is the books' own figure.`,
  };
}

const byName = <T extends { account: string }>(xs: T[]) =>
  xs.sort((a, b) => a.account.localeCompare(b.account));

export async function scheduleCSummary(
  ctx: { fyo: Fyo },
  args: SummaryInput,
  /** #177 (task us3): the year to this day, for Schedule SE's preview. */
  to: { toDate?: string } = {}
): Promise<ScheduleCSummary> {
  const fyo = ctx.fyo;
  await assertSoleProprietor(fyo);
  const table = yearOf(args.year);
  checkHeaderArgs(args);
  const fromDate = `${table.year}-01-01`;
  const toDate = to.toDate ?? `${table.year}-12-31`;
  const chart = await chartRows(fyo);
  const classes = await loadClassification(fyo);
  const tb = (await getTrialBalance.run(ctx as never, {
    bookStartOpening: false,
    fromDate,
    toDate,
    excludeClosingEntries: true,
  })) as {
    accounts: {
      account: string;
      accountNumber: string | null;
      rootType: string;
      debit: string;
      credit: string;
      openingDebit: string;
      openingCredit: string;
      closingDebit: string;
      closingCredit: string;
    }[];
  };

  const sums = new Map<string, bigint>();
  const accountsOf = new Map<string, ScheduleCAccount[]>();
  const outside: ScheduleCSummary['outside'] = [];
  const unmapped: ScheduleCSummary['unmapped'] = [];
  const draws: ScheduleCSummary['draws'] = [];
  let stockOpening = 0n;
  let stockClosing = 0n;
  for (const r of tb.accounts) {
    const row = chart.get(r.account);
    const dr = toCents(r.debit) - toCents(r.credit);
    if (row?.accountType === 'Stock') {
      stockOpening += toCents(r.openingDebit) - toCents(r.openingCredit);
      stockClosing += toCents(r.closingDebit) - toCents(r.closingCredit);
    }
    // Issue 170: the owner's draws by the account's classification
    // (equity movement "distributions": Owner's Draws, or any account the
    // company marks so), never by its name.
    if (
      dr !== 0n &&
      classes.accounts.get(r.account)?.equity?.movement === 'distributions'
    )
      draws.push({
        account: r.account,
        amount: fromCents(dr),
        note: 'equity: what the owner took out, never on Schedule C',
      });
    if (r.rootType !== 'Income' && r.rootType !== 'Expense') continue;
    // The account's own figure: income credits less debits, expenses
    // debits less credits.
    const natural = r.rootType === 'Income' ? -dr : dr;
    if (natural === 0n) continue;
    const place = placeOf(chart, r.account);
    if (!place) {
      unmapped.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        why: unmappedWhy(r.account, r.rootType),
      });
      continue;
    }
    if (place.line === OUTSIDE) {
      outside.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        by: place.by,
        why: place.why ?? OUTSIDE_BY_COMPANY,
      });
      continue;
    }
    // Returns and allowances (line 2) are an income account's debits.
    const onLine = place.line === '2' ? -natural : natural;
    sums.set(place.line, (sums.get(place.line) ?? 0n) + onLine);
    accountsOf.set(place.line, [
      ...(accountsOf.get(place.line) ?? []),
      {
        account: r.account,
        accountNumber: r.accountNumber,
        amount: fromCents(onLine),
        by: place.by,
        ...(place.from ? { from: place.from } : {}),
      },
    ]);
  }

  const of = (l: string) => sums.get(l) ?? 0n;
  const mealsTotal = of('24b');
  const mealsDeductible = deductibleMeals(mealsTotal, table.meals.percent);
  const totals = new Map<string, bigint>();
  totals.set('24b', mealsDeductible);
  const l3 = of('1') - of('2');
  const l5 = l3 - of('4');
  const l7 = l5 + of('6');
  let l28 = 0n;
  for (const l of table.lines)
    if (l.part === 'II' && l.kind === 'account')
      l28 += l.line === '24b' ? mealsDeductible : of(l.line);
  const l29 = l7 - l28;
  const l31 = l29;
  const l42 = of('4');
  const l3639 = l42 + stockClosing - stockOpening;
  const computed: Record<string, bigint> = {
    '3': l3,
    '5': l5,
    '7': l7,
    '28': l28,
    '29': l29,
    '31': l31,
    '35': stockOpening,
    '36-39': l3639,
    '40': stockOpening + l3639,
    '41': stockClosing,
    '42': l42,
  };
  const notes: Record<string, string> = {
    '13': 'the books’ depreciation: the book figure, not the tax figure (Form 4562, section 179 and bonus elections are the preparer’s)',
    '24b': `${formatOwnerAmount(mealsTotal)} of meals at ${
      table.meals.percent
    }%: ${formatOwnerAmount(mealsDeductible)}`,
    '30': 'listed, never computed: the business use of the home (Form 8829, or the simplified method) is the preparer’s',
    '31': 'line 29 less line 30, with line 30 not taken: the preparer enters it',
    '36-39':
      'worked out: line 42 plus line 41 less line 35 (the books don’t split purchases, labor, materials and other costs)',
    '35': 'the stock accounts at the year’s start',
    '41': 'the stock accounts at the year’s end',
    '42': 'the cost of goods sold accounts on line 4',
  };
  const header = await scheduleCHeader(fyo, String(table.year), args);
  const lines: ScheduleCLineOut[] = table.lines.map((l) => {
    const amount =
      l.kind === 'listed'
        ? null
        : fromCents(
            l.kind === 'total'
              ? computed[l.line] ?? 0n
              : l.line === '24b'
              ? mealsDeductible
              : of(l.line)
          );
    return {
      line: l.line,
      part: l.part,
      label: l.label,
      kind: l.kind,
      amount,
      ...(l.kind === 'listed' ? { listed: true as const } : {}),
      note: notes[l.line] ?? null,
      accounts: byName(accountsOf.get(l.line) ?? []),
    };
  });

  const pl = await profitAndLoss(fyo, { fromDate, toDate, wholeRange: true });
  const plNet = toCents(moneyToString(pl.netProfit.total));
  byName(outside);
  byName(unmapped);
  const differences: ScheduleCSummary['tie']['differences'] = [];
  if (mealsTotal !== mealsDeductible)
    differences.push({
      kind: 'meals-not-deductible',
      amount: fromCents(mealsTotal - mealsDeductible),
      why: `the ${
        100 - table.meals.percent
      }% of meals not deductible: in the P&L, not on line 24b`,
    });
  // An expense left off Schedule C raises line 31 against the P&L; an
  // income left off lowers it.
  const signed = (x: { rootType: string; amount: string }) =>
    x.rootType === 'Income' ? -toCents(x.amount) : toCents(x.amount);
  for (const x of outside)
    differences.push({
      kind: 'outside',
      account: x.account,
      amount: fromCents(signed(x)),
      why: x.why,
    });
  for (const x of unmapped)
    differences.push({
      kind: 'unmapped',
      account: x.account,
      amount: fromCents(signed(x)),
      why: x.why,
    });
  const explained = differences.reduce((a, d) => a + toCents(d.amount), 0n);
  const gap = l31 - (plNet + explained);
  // v2 (Product/UX S2): an account on no line explains the tie's arithmetic
  // but leaves line 31 unfinished: say so on the tie and on line 31.
  const unplacedCents = unmapped.reduce((a, x) => a + signed(x), 0n);
  const unplaced = unmapped.length
    ? { accounts: unmapped.length, amount: fromCents(unplacedCents) }
    : null;
  // What leaving them out does to line 31, in words: a signed "in all"
  // never said which way (task usu1).
  const effect =
    unplacedCents === 0n
      ? ''
      : `, which makes it ${formatOwnerAmount(
          fromCents(unplacedCents < 0n ? -unplacedCents : unplacedCents)
        )} ${unplacedCents < 0n ? 'lower' : 'higher'}`;
  const tieNote =
    'line 31 = the year’s P&L net profit (closing entries left out) plus each difference';
  if (unplaced) {
    const n = `${unplaced.accounts} account${
      unplaced.accounts === 1 ? '' : 's'
    }`;
    const l31Line = lines.find((l) => l.line === '31');
    if (l31Line)
      l31Line.note = `Not final: ${n} on no line (unmapped) ${
        unplaced.accounts === 1 ? 'is' : 'are'
      } left out of line 31 until ${
        unplaced.accounts === 1 ? 'it is' : 'each is'
      } placed${effect}.${l31Line.note ? ` ${l31Line.note}` : ''}`;
  }

  const received1099 = await received1099Of(
    fyo,
    table,
    args,
    of('1'),
    (line) => byName([...(accountsOf.get(line) ?? [])]),
    of
  );
  const rates = table.mileage
    .map((m) => `${m.centsPerMile}¢ a mile from ${m.from} to ${m.to}`)
    .join(', ');
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  return {
    status: 'preview',
    complete: !unplaced,
    statusNote: SCHEDULE_C_PREVIEW_NOTE,
    year: String(table.year),
    fromDate,
    toDate,
    currency,
    source: {
      form: table.form,
      instructions: table.instructions,
      checkedOn: table.checkedOn,
    },
    header: {
      ...header,
      labels: {
        F: table.header.F,
        I: table.header.I,
        J: table.header.J,
        inventory471c: table.header.inventory471c,
      },
      source: table.header.source,
      checkedOn: table.header.checkedOn,
    },
    lines,
    meals: {
      line: '24b',
      total: fromCents(mealsTotal),
      percent: table.meals.percent,
      deductible: fromCents(mealsDeductible),
      notDeductible: fromCents(mealsTotal - mealsDeductible),
      rule: table.meals.rule,
      source: table.meals.source,
    },
    tie: {
      profitAndLoss: fromCents(plNet),
      line31: fromCents(l31),
      differences,
      ties: gap === 0n,
      difference: fromCents(gap),
      unplaced,
      note: unplaced
        ? `Not final: line 31 leaves out ${unplaced.accounts} account${
            unplaced.accounts === 1 ? '' : 's'
          } on no line (unmapped)${effect}; place each, then read again. ${tieNote}`
        : tieNote,
    },
    outside,
    unmapped,
    draws: byName(draws),
    forThePreparer: [
      {
        item: 'home-office',
        line: '30',
        amount: null,
        note: 'The business use of the home: Form 8829, or the simplified method (5 dollars a square foot, up to 300). Pacioli doesn’t compute it; line 31 here is before it.',
      },
      {
        item: 'vehicle',
        line: '9',
        amount: fromCents(of('9')),
        note: `The vehicle method is the preparer’s: the standard mileage rate (${rates}; ${table.mileageSource}) or the actual expenses. Line 9 shows the books’ car and truck accounts; Part IV (lines 43 to 47) needs the miles, which the books don’t have.`,
      },
      {
        item: 'depreciation',
        line: '13',
        amount: fromCents(of('13')),
        note: 'The books’ depreciation (fixed assets): the book figure. Tax depreciation, section 179 and bonus depreciation elections (Form 4562) are the preparer’s.',
      },
      {
        item: 'self-employment-tax',
        line: '31',
        amount: fromCents(l31),
        note: 'Self-employment tax is figured on Schedule SE from line 31 (after line 30). The Schedule C page shows a preview of it, from line 31 to date; the return’s figure is the preparer’s.',
      },
      {
        item: 'meals-80-percent',
        line: '24b',
        amount: fromCents(mealsTotal),
        note: table.meals.exception,
      },
    ],
    received1099,
  };
}

/** The summary for a preparer: the preview line first, `key,value` rows. */
export function scheduleCCsv(r: ScheduleCSummary): string {
  const nums = (xs: ScheduleCAccount[]) =>
    xs.map((a) => a.accountNumber ?? a.account).join('; ');
  return `${[
    csvLine(['key', 'value', 'source', 'note']),
    csvLine(['status', r.statusNote]),
    csvLine(['year', r.year]),
    csvLine(['fromDate', r.fromDate]),
    csvLine(['toDate', r.toDate]),
    csvLine(['currency', r.currency]),
    csvLine(['form', r.source.form, '', `checked ${r.source.checkedOn}`]),
    csvLine(['instructions', r.source.instructions]),
    csvLine([
      'header',
      'F',
      r.header.lineF.method === 'other'
        ? `other: ${r.header.lineF.other ?? ''}`
        : r.header.lineF.method ?? 'not set',
      r.header.lineF.from,
      r.header.lineF.note,
    ]),
    csvLine([
      'header',
      '471(c)',
      r.header.inventory471c.choice ?? 'not set',
      r.header.inventory471c.from,
      r.header.inventory471c.note,
    ]),
    csvLine([
      'header',
      'I',
      r.header.lineI.answer ?? 'not known',
      'get_1099_totals',
      r.header.lineI.note,
    ]),
    csvLine([
      'header',
      'J',
      r.header.lineJ.asked
        ? r.header.lineJ.answer ?? 'not answered'
        : 'not asked',
      r.header.lineJ.from,
      r.header.lineJ.note,
    ]),
    csvLine(['part', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.lines.map((l) =>
      csvLine([
        'line',
        l.line,
        l.label,
        l.amount ?? '',
        nums(l.accounts),
        l.note ?? '',
      ])
    ),
    csvLine([
      'meals',
      r.meals.total,
      `${r.meals.percent}%`,
      r.meals.deductible,
      r.meals.source,
    ]),
    csvLine(['tie', r.tie.profitAndLoss, r.tie.line31, r.tie.difference]),
    ...r.tie.differences.map((d) =>
      csvLine(['difference', d.kind, d.account ?? '', d.amount, d.why])
    ),
    ...r.outside.map((x) =>
      csvLine(['outside', x.accountNumber ?? '', x.account, x.amount, x.why])
    ),
    ...r.unmapped.map((x) =>
      csvLine([
        'unmapped',
        x.accountNumber ?? '',
        x.account,
        x.amount,
        x.rootType,
        x.why,
      ])
    ),
    ...r.draws.map((x) => csvLine(['draws', '', x.account, x.amount, x.note])),
    ...r.forThePreparer.map((x) =>
      csvLine(['preparer', x.item, x.line, x.amount ?? '', x.note])
    ),
    csvLine([
      'received1099',
      'from',
      r.received1099.from,
      '',
      r.received1099.note,
    ]),
    ...r.received1099.forms.map((x) =>
      csvLine([
        'received1099',
        x.entry ?? '',
        x.form,
        x.payer,
        x.amount,
        x.note ?? '',
        x.recordedBy ?? '',
      ])
    ),
    csvLine(['match', 'total', r.received1099.total]),
    csvLine(['match', '1', r.received1099.match.line1]),
    csvLine([
      'match',
      'difference',
      r.received1099.match.difference,
      '',
      r.received1099.match.note,
    ]),
    csvLine([
      'match',
      'refunds (line 2)',
      r.received1099.match.refunds.amount,
      nums(r.received1099.match.refunds.accounts),
    ]),
    csvLine([
      'match',
      'fees (line 10)',
      r.received1099.match.fees.amount,
      nums(r.received1099.match.fees.accounts),
    ]),
    ...(r.received1099.statement
      ? [
          csvLine([
            'statement',
            r.received1099.statement.instruction,
            r.received1099.statement.source,
            r.received1099.statement.draft,
          ]),
        ]
      : []),
    ...(r.received1099.k
      ? [csvLine(['1099-K', r.received1099.k.note, r.received1099.k.source])]
      : []),
  ].join('\n')}\n`;
}

export const getScheduleCSummary: ReadTool = {
  name: 'get_schedule_c_summary',
  kind: 'read',
  description: `United States sole proprietors and single-member LLCs (#99, preview): the year's books on Schedule C (Form 1040), Profit or Loss From Business. Only for a US company of organization type "sole-proprietor" (BUSINESS_RULE_VIOLATION, details.reason SCHEDULE_C_NOT_A_SOLE_PROPRIETOR, otherwise), and only for a tax year in Pacioli's dated table (2026, from the IRS's 2026 form and instructions; VALIDATION_ERROR on year otherwise). The calendar year. \`lines\`: Part I (1 to 7), Part II (8 to 31, as printed: 16a/16b/16c, 20a/20b, 24a/24b, 27a/27b) and Part III (35, 36-39 together, 40 to 42), each with its amount and its accounts; an account's \`by\` says why it is there: "company" (set with set_account_schedule_c_line, or on a group above it, \`from\`), "type" (cost of goods sold and stock types on 4, depreciation on 13), "standard" (the Standard chart's own accounts by name) or "name" (words in a company's own account's name). Line 2 takes income accounts' debits (returns); line 30 is listed, never computed (amount null), and line 31 is before it. \`meals\`: line 24b at the year's percent (50%), the total, the deductible and the other half, with the rule and source. \`tie\`: line 31 against the year's P&L net profit (closing entries left out), each difference named (the meals not deductible, accounts \`outside\` Schedule C such as entertainment and the owner's own health insurance, \`unmapped\` accounts), \`ties\` and \`difference\`; \`tie.unplaced\` ({accounts, amount}, null when none; amount is what leaving them out does to line 31: negative, income left out, makes it lower) and \`complete\` false while any account is on no line: line 31 then isn't final (its note and the tie's say so), and \`ties\` only means the arithmetic holds. \`unmapped\`: income and expense accounts with figures on no line, by name and amount (never guessed). \`draws\`: the owner's draws (equity), never on Schedule C: every account classified as equity distributions (issue 170: Owner's Draws, made with the type, or one the company marks so with set_statement_classification), by its classification, never by its name. \`forThePreparer\`: the home office (line 30), the vehicle method (with the year's standard mileage rates, never applied), depreciation (the books' figure is the book figure), self-employment tax (Schedule SE) and the 80% meals exception: listed, never decided. \`received1099\` (issue 174): the 1099-NEC and 1099-K forms received, as on the forms, never booked: the year's saved forms (entered by the owner on the Schedule C page, or by the agent with record_1099_received), or the ones passed in this call (\`from\`: "argument" > "saved" > "none"); \`totals\` by form; \`match\` against line 1 (\`difference\`, and line 2's refunds and line 10's fees with their accounts, shown apart, never taken off: line 1 is never adjusted, US-Q6); \`statement\` only when the 1099-NEC total is above line 1: the 2026 instructions' Line 1 sentence (attach a statement explaining the difference), its source and a \`draft\` with the figures, the explanation left blank; \`k\` when the forms are above line 1 with a 1099-K among them: the instructions ask no statement for 1099-K (Part I points to the form's Instructions for Payee and IRS.gov/Gig). \`header\` (issue 172): \`lineF\` (the accounting method: cash, accrual or other with words), \`inventory471c\` (the small business taxpayer's inventory treatment: "inventory" keeps one, "supplies" treats it as nonincidental materials and supplies, "books" follows the books' own treatment) and \`lineJ\` (Forms 1099 filed, or to be filed: yes or no; \`asked\` only when line I is yes) are the owner's stated answers, saved by the owner on the Schedule C page; each has \`from\` ("saved", "argument" when passed in this call, or "none": not set, nothing assumed) and a \`note\`. Line F and 471(c) carry to later years until the owner changes them (\`statedFor\` says the year stated). \`lineI\` is the books': yes when a supplier marked as a 1099 payee (set_party_1099) was paid at or above its box's threshold (get_1099_totals), otherwise no, from the marked suppliers only. Only the owner saves an answer; the agent never does. Amounts are decimal strings in dollars. ${SCHEDULE_C_PREVIEW_NOTE} format "csv": the summary as rows, the preview line first.`,
  input: summaryInput,
  async run(ctx, args: SummaryInput) {
    const r = await scheduleCSummary(ctx, args);
    if (args.format !== 'csv') return r;
    return {
      status: r.status,
      statusNote: r.statusNote,
      year: r.year,
      csv: scheduleCCsv(r),
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_account_schedule_c_line                                         */
/* ------------------------------------------------------------------ */

const setInput = s.object({
  ...writeFields,
  account: s.string({
    max: 200,
    description: 'The income or expense account or group, by name or code.',
  }),
  line: s.nullable(
    s.enum(SCHEDULE_C_LINE_VALUES as unknown as readonly [string, ...string[]]),
    'The Schedule C line: an income account on 1, 2 or 6; an expense account on 4 or 8 to 27b; "outside": never on Schedule C (e.g. the owner’s own health insurance). null: the default by type and name again. A group’s line applies to its sub-accounts that have none.'
  ),
});

interface Who {
  idempotencyKey: string;
  agentId: string;
  reason: string;
}

async function lineState(fyo: Fyo, name: string) {
  const chart = await chartRows(fyo);
  const p = placeOf(chart, name);
  return {
    own: chart.get(name)?.own || null,
    line: p?.line ?? null,
    by: p?.by ?? null,
  };
}

export const setAccountScheduleCLineTool: WriteTool = {
  name: 'set_account_schedule_c_line',
  kind: 'write',
  description:
    '#99 (US sole proprietors, preview): the Schedule C line of an income or expense account or group, for get_schedule_c_summary. Master data: a recorded configuration change, no approval, posts nothing. Only for a US sole proprietor (BUSINESS_RULE_VIOLATION, SCHEDULE_C_NOT_A_SOLE_PROPRIETOR). Refused on an account that is not Income or Expense (VALIDATION_ERROR on account), and a line of the other kind (VALIDATION_ERROR on line). The same setting again: changed false, no record. Leaves an AuditRecord (AccountScheduleCLineChanged). Returns the account, before and after (own setting, the line it goes on, and by what) and the auditRecord.',
  input: setInput,
  async run(ctx, input: InferShape<typeof setInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      const changed = await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        auditRecord
      );
      const now = await lineState(fyo, call.reference.name);
      return {
        result: {
          account: call.reference.name,
          before: now,
          after: now,
          changed,
          auditRecord: changed ? auditRecord : null,
        },
        reference: call.reference,
      };
    }
    await assertSoleProprietor(fyo);
    const account = await findChartAccount(fyo, input.account, 'account');
    if (account.rootType !== 'Income' && account.rootType !== 'Expense')
      throw fieldError(
        'account',
        `only an income or expense account goes on Schedule C; "${account.name}" is ${account.rootType}`
      );
    const next = input.line ?? '';
    if (next && next !== OUTSIDE && rootOfLine(next) !== account.rootType)
      throw fieldError(
        'line',
        `line ${next} takes ${
          rootOfLine(next) === 'Income' ? 'income' : 'expense'
        } accounts; "${account.name}" is ${account.rootType}`
      );
    const reference = { schemaName: ACCOUNT, name: account.name };
    const before = await lineState(fyo, account.name);
    if ((before.own ?? '') === next)
      return {
        result: {
          account: account.name,
          before,
          after: before,
          changed: false,
          auditRecord: null,
        },
        reference,
      };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.setAndSync(FIELD, next);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_account_schedule_c_line',
        kind: 'AccountScheduleCLineChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before,
        after: await lineState(fyo, account.name),
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: {
        account: account.name,
        before,
        after: await lineState(fyo, account.name),
        changed: true,
        auditRecord,
      },
      reference,
    };
  },
};
