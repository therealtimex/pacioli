/**
 * Pacioli #104 P3b (task h104; team/core-dev/plan-104.md §P3b; words
 * team/agent-dev/words-104-p3b.md with Product/UX's answer, and words-104
 * W6's batch card): a homeowners' association's assessment schedule, and
 * drafting what it bills, on #41's recurring machinery.
 *
 * - **The schedule** (AssessmentSchedule): the item (posting under 4100
 *   Assessments; under 4150 a special assessment), equal per unit or split
 *   by each unit's share, monthly / quarterly / yearly on a day, a start,
 *   an optional end, and the days until due. Created with an AuditRecord.
 * - **Drafting** (models/hoa/assessmentPlan.ts decides, this file writes):
 *   for each period due by asOf, one draft sales invoice per active unit,
 *   to its unit owner on the period's date, through
 *   create_draft_sales_invoice, with the runs (AssessmentRun, one per
 *   period and unit) recorded in the same transaction. A skip is recorded
 *   but isn't a run (Product/UX's S2): the next call retries it. Nothing
 *   posts: the drafts go for approval as one batch (`batchReason`).
 * - **Runs are appended, never changed,** and read in their order: a
 *   unit's last run is its state (assessmentPlan.ts). The same skip again
 *   (same unit, same code) isn't appended twice.
 */
import { companyTodaySync } from 'models/companyTimeZone';
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  AssessmentRunRow,
  draftedUnits,
  periodWork,
  PeriodWork,
  planPeriod,
} from 'models/hoa/assessmentPlan';
import { scaled, SplitBasis, unscaled } from 'models/hoa/split';
import { activeUnitsOn, isoDay } from 'models/hoa/units';
import {
  organizationTypeDef,
  storedOrganizationType,
} from 'models/organizationType';
import { reportingPack, US_HOA } from 'models/statements/packWords';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { recordConfigAudit } from '../auditLog';
import {
  AgentToolError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from '../errors';
import { loadRaw } from '../helpers';
import { addDays } from '../money';
import { lockDateOf } from '../recurring/recurring';
import {
  isScheduled,
  nextAfter,
  periodsThrough,
  Schedule,
} from '../recurring/schedule';
import { InferShape, s, writeFields } from '../spec';
import { CallHandle } from '../store';
import { ReadTool, ToolContext, WriteTool } from '../types';
import { createDraftSalesInvoice } from './invoices';

const SCHEDULE = ModelNameEnum.AssessmentSchedule;
const RUN = ModelNameEnum.AssessmentRun;
/** An association is a US company: amounts are dollars and cents. */
const DECIMALS = 2;
/** At most this many periods per schedule per call, as #41. */
export const MAX_PERIODS_PER_CALL = 12;

export type Basis = 'equal' | 'share';
export type AssessmentFrequency = 'monthly' | 'quarterly' | 'yearly';

export interface AssessmentScheduleRecord {
  name: string;
  item: string;
  basis: Basis;
  perUnit: string | null;
  periodTotal: string | null;
  frequency: AssessmentFrequency;
  dayOfMonth: number | null;
  startDate: string;
  endDate: string | null;
  dueDays: number;
  agentId: string | null;
}

export interface StoredRun extends AssessmentRunRow {
  document: string | null;
  reason: string | null;
  by: string | null;
  at: string | null;
}

const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const num = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v);

/** The schedule's dates, as #41's schedule reads them (interval 1). */
export const scheduleOf = (r: {
  frequency: AssessmentFrequency;
  dayOfMonth: number | null;
  startDate: string;
  endDate: string | null;
}): Schedule => ({
  frequency: r.frequency,
  interval: 1,
  dayOfMonth: r.dayOfMonth,
  startDate: r.startDate,
  endDate: r.endDate,
  count: null,
});

export const basisOf = (r: AssessmentScheduleRecord): SplitBasis =>
  r.basis === 'equal'
    ? { basis: 'equal', perUnit: r.perUnit ?? '0' }
    : { basis: 'share', periodTotal: r.periodTotal ?? '0' };

/* ------------------------------------------------------------------ */
/* Words                                                               */
/* ------------------------------------------------------------------ */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** 2026-04-01 → "April 2026". */
export function periodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${end}`;
}

/** Minor units → "9,750.00" (Product/UX words-p3a A4's figures). */
export function grouped(minor: bigint): string {
  const [int, frac] = unscaled(minor, DECIMALS).split('.');
  const neg = int.startsWith('-');
  const digits = (neg ? int.slice(1) : int).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ','
  );
  return `${neg ? '-' : ''}${digits}${frac ? `.${frac}` : ''}`;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const PER: Record<AssessmentFrequency, string> = {
  monthly: 'a month',
  quarterly: 'a quarter',
  yearly: 'a year',
};

/**
 * The schedule in words (words-104-p3b P2, W6 as Product/UX edited it):
 * "Assessments: 250.00 a month per unit, 40 units, 10,000.00 a month,
 * billed on the 1st, due in 15 days". `units` is the active units' count
 * (an equal schedule's period total depends on it).
 */
export function scheduleSummary(
  r: AssessmentScheduleRecord,
  special: boolean,
  units: number
): string {
  const per = PER[r.frequency];
  const parts: string[] = [];
  let perPeriod: bigint;
  if (r.basis === 'equal') {
    const each = scaled(r.perUnit ?? '0', DECIMALS, 'perUnit');
    perPeriod = each * BigInt(units);
    parts.push(
      `${grouped(each)} ${per} per unit`,
      plural(units, 'unit', 'units'),
      `${grouped(perPeriod)} ${per}`
    );
  } else {
    perPeriod = scaled(r.periodTotal ?? '0', DECIMALS, 'periodTotal');
    parts.push(`${grouped(perPeriod)} ${per}`, "split by each unit's share");
  }
  const day = r.dayOfMonth ?? Number(r.startDate.slice(8, 10));
  parts.push(
    day === -1
      ? "billed on the month's last day"
      : `billed on the ${ordinal(day)}`
  );
  if (r.endDate) {
    const all = periodsThrough(scheduleOf(r), r.endDate);
    if (all.length)
      parts.push(
        `first ${all[0]}`,
        `last ${all[all.length - 1]} (${plural(
          all.length,
          'instalment',
          'instalments'
        )}, ${grouped(perPeriod * BigInt(all.length))} in all)`
      );
  }
  parts.push(
    r.dueDays === 0
      ? 'due on the day billed'
      : `due in ${plural(r.dueDays, 'day', 'days')}`
  );
  return `${special ? 'Special assessment' : 'Assessments'}: ${parts.join(
    ', '
  )}`;
}

/** A unit skip in the result line: "Unit 12: no unit owner". */
const SKIP_SHORT: Partial<Record<string, string>> = {
  UNIT_NO_OWNER: 'no unit owner',
};

export interface PeriodResult {
  schedule: string;
  period: string;
  special: boolean;
  drafted: { unit: string; unitOwner: string; name: string; amount: string }[];
  skipped: { unit: string | null; code: string; message: string }[];
  total: string;
  /** The result line (words-104-p3b P4). */
  line: string;
}

/**
 * "April 2026: 39 invoices drafted, 9,750.00; 1 skipped (Unit 12: no unit
 * owner)." A whole period skipped: "April 2026: nothing drafted. <why>"
 */
export function resultLine(
  period: string,
  drafted: number,
  totalMinor: bigint,
  skipped: { unit: string | null; code: string; message: string }[]
): string {
  const label = periodLabel(period);
  const whole = skipped.find((x) => x.unit === null);
  if (whole) return `${label}: nothing drafted. ${whole.message}`;
  const head = `${label}: ${plural(
    drafted,
    'invoice',
    'invoices'
  )} drafted, ${grouped(totalMinor)}`;
  const units = skipped.filter((x) => x.unit !== null);
  if (!units.length) return `${head}.`;
  const list = units
    .map((x) => `${x.unit ?? ''}: ${SKIP_SHORT[x.code] ?? x.code}`)
    .join('; ');
  return `${head}; ${units.length} skipped (${list}).`;
}

/**
 * The batch card (words-104 W6, Product/UX's S4: what's in the batch):
 * "Assessments for April 2026: 39 invoices, 9,750.00"; several periods
 * joined by "; ". Null when nothing was drafted.
 */
export function batchReason(periods: PeriodResult[]): string | null {
  const parts = periods
    .filter((p) => p.drafted.length)
    .map(
      (p) =>
        `${p.special ? 'Special assessment' : 'Assessments'} for ${periodLabel(
          p.period
        )}: ${plural(p.drafted.length, 'invoice', 'invoices')}, ${grouped(
          scaled(p.total, DECIMALS, 'total')
        )}`
    );
  return parts.length ? parts.join('; ') : null;
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export async function loadSchedule(
  fyo: Fyo,
  name: string
): Promise<AssessmentScheduleRecord | null> {
  if (!(await fyo.db.exists(SCHEDULE, name))) return null;
  const row = (await fyo.db.get(SCHEDULE, name)) as Record<string, unknown>;
  return {
    name,
    item: String(row.item),
    basis: row.basis as Basis,
    perUnit: str(row.perUnit),
    periodTotal: str(row.periodTotal),
    frequency: row.frequency as AssessmentFrequency,
    // An empty Int is stored as 0: 0 is "not set" (0 isn't a valid day).
    dayOfMonth: num(row.dayOfMonth) || null,
    startDate: isoDay(row.startDate),
    endDate: isoDay(row.endDate) || null,
    dueDays: num(row.dueDays) ?? 0,
    agentId: str(row.agentId),
  };
}

/** The schedule's runs, in the order they were recorded. */
export async function loadRuns(fyo: Fyo, name: string): Promise<StoredRun[]> {
  const rows = (await fyo.db.getAllRaw(RUN, {
    fields: [
      'period',
      'unit',
      'outcome',
      'document',
      'code',
      'reason',
      'by',
      'at',
      'idx',
    ],
    filters: { parent: name, parentSchemaName: SCHEDULE },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    period: isoDay(r.period),
    unit: str(r.unit),
    outcome: r.outcome as StoredRun['outcome'],
    document: str(r.document),
    code: str(r.code),
    reason: str(r.reason),
    by: str(r.by),
    at: r.at ? new Date(String(r.at)).toISOString() : null,
  }));
}

async function scheduleNames(fyo: Fyo): Promise<string[]> {
  return (
    (await fyo.db.getAllRaw(SCHEDULE, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
}

/**
 * An account as the chart shows it, number first (ui r179's rule):
 * "4110 - Regular assessments", whether its stored name has the number
 * first, last ("Regular assessments - 4110") or not at all.
 */
export function accountNumberFirst(
  name: string,
  number: string | null
): string {
  if (!number || name.startsWith(`${number} - `)) return name;
  const last = ` - ${number}`;
  const bare = name.endsWith(last) ? name.slice(0, -last.length) : name;
  return `${number} - ${bare}`;
}

async function accountShown(fyo: Fyo, account: string): Promise<string> {
  return accountNumberFirst(
    account,
    str(await fyo.getValue('Account', account, 'accountNumber'))
  );
}

/** The account numbers from `account` up to its root. */
export async function numbersUp(fyo: Fyo, account: string): Promise<string[]> {
  const out: string[] = [];
  let at: string | null = account;
  for (let i = 0; at && i < 50; i++) {
    const row = await loadRaw(fyo, 'Account', at);
    if (!row) break;
    const n = str(row.accountNumber);
    if (n) out.push(n);
    at = str(row.parentAccount);
  }
  return out;
}

/**
 * Whether the item is an assessment's, and a special one's: its income
 * account is 4100 Assessments or under it; under 4150, special.
 */
export async function itemAssessment(
  fyo: Fyo,
  item: string
): Promise<{ assessment: boolean; special: boolean; account: string | null }> {
  const account = str(await fyo.getValue('Item', item, 'incomeAccount'));
  if (!account) return { assessment: false, special: false, account: null };
  const up = await numbersUp(fyo, account);
  return {
    assessment: up.includes('4100'),
    special: up.includes('4150'),
    account,
  };
}

/* ------------------------------------------------------------------ */
/* Drafting                                                            */
/* ------------------------------------------------------------------ */

const stubCall = (key: string): CallHandle =>
  ({
    key,
    reference: null,
    attach: () => Promise.resolve(),
    detach: () => Promise.resolve(),
    checkpointed: null,
    checkpoint: () => Promise.resolve(),
    clearCheckpoint: () => Promise.resolve(),
  } as unknown as CallHandle);

interface Who {
  agentId: string;
  reason: string;
  key: string;
}

/** One unit's draft invoice through create_draft_sales_invoice. */
async function draftInvoice(
  ctx: ToolContext,
  r: AssessmentScheduleRecord,
  period: string,
  d: { unit: string; owner: string; minor: bigint },
  who: Who
): Promise<string> {
  const tool = createDraftSalesInvoice;
  const issues: FieldIssue[] = [];
  const parsed = tool.input.parse(
    {
      party: d.owner,
      date: period,
      dueDate: addDays(period, r.dueDays),
      propertyUnit: d.unit,
      items: [
        {
          item: r.item,
          quantity: 1,
          rate: unscaled(d.minor, DECIMALS),
          tax: null,
        },
      ],
      idempotencyKey: who.key.slice(0, 200),
      agentId: who.agentId,
      reason: who.reason,
    },
    '',
    issues
  );
  if (!parsed || issues.length) throw validationError(issues);
  const out = await tool.run(ctx, parsed, stubCall(who.key));
  return (out.reference as { name: string }).name;
}

/** A key part: letters, digits and . _ : - / only. */
const keyPart = (v: string) => v.replace(/[^A-Za-z0-9._:/-]+/g, '-');

const lockedMessage = (period: string, lock: string) =>
  `${period} is in the closed period (the books are closed up to ${lock}), so nothing was drafted. Reopen the period to bill it; the next drafting of due assessments bills the period.`;

/**
 * One period's drafts and skips, with their runs, in one transaction. The
 * runs are read again inside it, so a period done meanwhile is left as it
 * is (null). `again`: a redraft, every active unit drafted anew.
 *
 * Callers must be inside the write queue (`serialized()`, as every tool is
 * through invokeAgentTool), as #41's draftPeriod.
 */
export async function draftAssessmentPeriod(
  ctx: ToolContext,
  r: AssessmentScheduleRecord,
  period: string,
  who: Who,
  options: { again?: boolean; lockDate: string | null; special: boolean }
): Promise<PeriodResult | null> {
  const { fyo } = ctx;
  return withDbTransaction(fyo, async () => {
    const runs = await loadRuns(fyo, r.name);
    let work: PeriodWork | undefined;
    if (options.again) work = { period, kind: 'new' };
    else work = periodWork([period], runs)[0];
    if (!work) return null;

    const last = new Map<string, StoredRun>();
    for (const x of runs) if (x.period === period) last.set(x.unit ?? '', x);
    const before = (unit: string | null) => {
      const b = last.get(unit ?? '');
      return b
        ? ` (before: ${b.outcome}${b.document ? ` ${b.document}` : ''}${
            b.code ? ` ${b.code}` : ''
          }${b.by ? ` by ${b.by}` : ''})`
        : '';
    };
    const rows: Omit<StoredRun, 'at'>[] = [];
    const result: PeriodResult = {
      schedule: r.name,
      period,
      special: options.special,
      drafted: [],
      skipped: [],
      total: unscaled(0n, DECIMALS),
      line: '',
    };
    const skip = (unit: string | null, code: string, message: string) => {
      result.skipped.push({ unit, code, message });
      const b = last.get(unit ?? '');
      // The same skip again isn't recorded twice (still reported).
      if (!options.again && b?.outcome === 'skipped' && b.code === code) return;
      rows.push({
        period,
        unit,
        outcome: 'skipped',
        document: null,
        code,
        reason: `${message}${options.again ? before(unit) : ''}`,
        by: who.agentId,
      });
    };

    let total = 0n;
    if (options.lockDate && period <= options.lockDate) {
      skip(null, 'PERIOD_LOCKED', lockedMessage(period, options.lockDate));
    } else {
      const active = await activeUnitsOn(fyo, period);
      const drafted = options.again
        ? new Set<string>()
        : draftedUnits(runs, period);
      const plan = planPeriod(work, active, drafted, basisOf(r), {
        decimals: DECIMALS,
        pesa: (v: string) => fyo.pesa(v),
      });
      // verifier v2 S4: a period retried with nothing left to do (its units
      // drafted before a whole-period skip) isn't reported each call.
      if (
        !options.again &&
        work.kind === 'retryPeriod' &&
        !plan.drafts.length &&
        !plan.skips.length
      )
        return null;
      for (const x of plan.skips) skip(x.unit, x.code, x.message);
      for (const d of plan.drafts) {
        let name: string;
        try {
          name = await withDbTransaction(fyo, () =>
            draftInvoice(ctx, r, period, d, {
              ...who,
              key: `${who.key}:${keyPart(d.unit)}`,
            })
          );
        } catch (err) {
          const e = toAgentToolError(err);
          const code =
            (e.details?.reason as string) ||
            (e.details?.draftCode as string) ||
            e.code;
          skip(d.unit, code, e.message);
          continue;
        }
        total += d.minor;
        result.drafted.push({
          unit: d.unit,
          unitOwner: d.owner,
          name,
          amount: unscaled(d.minor, DECIMALS),
        });
        rows.push({
          period,
          unit: d.unit,
          outcome: 'drafted',
          document: name,
          code: null,
          reason: options.again ? `${who.reason}${before(d.unit)}` : null,
          by: who.agentId,
        });
      }
    }
    if (rows.length) {
      const doc = await fyo.doc.getDoc(SCHEDULE, r.name, {
        skipDocumentCache: true,
      });
      for (const x of rows)
        await doc.append('runs', {
          ...x,
          period: parseCalendarDate(x.period),
          at: new Date(),
        });
      await doc.sync();
    }
    result.total = unscaled(total, DECIMALS);
    result.line = resultLine(
      period,
      result.drafted.length,
      total,
      result.skipped
    );
    return result;
  });
}

/* ------------------------------------------------------------------ */
/* Tools                                                               */
/* ------------------------------------------------------------------ */

export async function assertHoa(fyo: Fyo): Promise<void> {
  if ((await reportingPack(fyo)) === US_HOA) return;
  const type = await storedOrganizationType(fyo);
  const label = (type && organizationTypeDef(type)?.label) || 'not set';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Assessment schedules are for a homeowners or condo association (HOA); this company's type is ${label}. Nothing was saved.`,
    { reason: 'NOT_AN_HOA' }
  );
}

async function mustLoad(
  fyo: Fyo,
  name: string,
  field: string
): Promise<AssessmentScheduleRecord> {
  const r = await loadSchedule(fyo, name);
  if (!r)
    throw new AgentToolError(
      'NOT_FOUND',
      `${field}: assessment schedule "${name}" does not exist`,
      { field }
    );
  return r;
}

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'The schedule\'s name, e.g. "Assessments 2026".',
  }),
  item: s.string({
    max: 140,
    description:
      'The item each invoice bills; it posts to 4100 Assessments or an account under it (4150 Special assessments for a special assessment).',
  }),
  basis: s.enum(
    ['equal', 'share'] as const,
    "equal: every active unit is billed perUnit; share: periodTotal split by each unit's share (largest remainder, so a period totals it exactly)."
  ),
  perUnit: s.optional(
    s.money({
      positive: true,
      description: 'An equal schedule: per unit and period.',
    })
  ),
  periodTotal: s.optional(
    s.money({
      positive: true,
      description: 'A split-by-share schedule: the total per period.',
    })
  ),
  frequency: s.enum(
    ['monthly', 'quarterly', 'yearly'] as const,
    'How often it bills.'
  ),
  dayOfMonth: s.optional(
    s.int({
      min: -1,
      max: 31,
      description:
        "The billing day, 1 to 31 (a shorter month's last day), or -1 for the last day. Default: startDate's day.",
    })
  ),
  startDate: s.date('The first billing date (or the schedule starts here).'),
  endDate: s.optional(s.date('No period after this date (inclusive).')),
  dueDays: s.int({
    min: 0,
    max: 365,
    description: 'Each invoice is due this many days after its date.',
  }),
});

/** task u104 (#104 P6): a run with its invoice's status, for the page. */
export interface AssessmentRunView extends StoredRun {
  status: 'draft' | 'posted' | 'cancelled' | 'discarded' | null;
}

/** task u104 (#104 P6): one schedule, GET /api/view/assessment-schedules. */
export interface AssessmentScheduleView {
  name: string;
  item: string;
  special: boolean;
  basis: Basis;
  perUnit: string | null;
  periodTotal: string | null;
  frequency: AssessmentFrequency;
  dayOfMonth: number | null;
  startDate: string;
  endDate: string | null;
  dueDays: number;
  summary: string;
  nextDue: string | null;
  dueAsOf: string[];
  agentId: string | null;
  runs?: AssessmentRunView[];
}

/** task u104: list_assessment_schedules' answer. */
export interface AssessmentSchedulesAnswer {
  asOf: string;
  schedules: AssessmentScheduleView[];
}

async function scheduleView(
  fyo: Fyo,
  r: AssessmentScheduleRecord,
  asOf: string,
  withRuns: boolean
): Promise<AssessmentScheduleView> {
  const { special } = await itemAssessment(fyo, r.item);
  const units = (await activeUnitsOn(fyo, asOf)).length;
  const runs = await loadRuns(fyo, r.name);
  const sched = scheduleOf(r);
  const due = periodWork(periodsThrough(sched, asOf), runs).map(
    (w) => w.period
  );
  const nextDue = due[0] ?? nextAfter(sched, asOf);
  return {
    name: r.name,
    item: r.item,
    special,
    basis: r.basis,
    perUnit: r.perUnit,
    periodTotal: r.periodTotal,
    frequency: r.frequency,
    dayOfMonth: r.dayOfMonth,
    startDate: r.startDate,
    endDate: r.endDate,
    dueDays: r.dueDays,
    summary: scheduleSummary(r, special, units),
    nextDue,
    dueAsOf: due,
    agentId: r.agentId,
    ...(withRuns
      ? {
          runs: await Promise.all(
            runs.map(async (x) => ({
              ...x,
              status:
                x.outcome === 'drafted' && x.document
                  ? await invoiceStatus(fyo, x.document)
                  : null,
            }))
          ),
        }
      : {}),
  };
}

async function invoiceStatus(
  fyo: Fyo,
  name: string
): Promise<'draft' | 'posted' | 'cancelled' | 'discarded'> {
  const row = await loadRaw(fyo, 'SalesInvoice', name);
  if (!row) return 'discarded';
  if (Number(row.cancelled)) return 'cancelled';
  return Number(row.submitted) ? 'posted' : 'draft';
}

export const createAssessmentScheduleTool: WriteTool = {
  name: 'create_assessment_schedule',
  kind: 'write',
  description:
    "#104 P3b: an HOA's assessment schedule: the item (posting to Assessments, or Special assessments for a special assessment), equal per unit or split by each unit's share, how often, the billing day, the start, an optional end, and the days until due. It drafts nothing by itself: draft_due_assessments does. Refused, nothing saved: a company that isn't an HOA (NOT_AN_HOA); an item that doesn't post under 4100 Assessments (ASSESSMENT_ITEM_ACCOUNT); perUnit with a share schedule or periodTotal with an equal one. AuditRecord AssessmentScheduleCreated.",
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    await assertHoa(fyo);
    const issues: FieldIssue[] = [];
    if (input.basis === 'equal') {
      if (input.periodTotal !== undefined)
        issues.push({
          field: 'periodTotal',
          message: 'An equal schedule takes perUnit, not periodTotal.',
        });
      if (input.perUnit === undefined)
        issues.push({
          field: 'perUnit',
          message: 'An equal schedule takes perUnit.',
        });
    } else {
      if (input.perUnit !== undefined)
        issues.push({
          field: 'perUnit',
          message: 'A schedule split by share takes periodTotal, not perUnit.',
        });
      if (input.periodTotal === undefined)
        issues.push({
          field: 'periodTotal',
          message: 'A schedule split by share takes periodTotal.',
        });
    }
    if (input.dayOfMonth === 0)
      issues.push({ field: 'dayOfMonth', message: 'must be 1 to 31, or -1' });
    if (input.endDate && input.endDate < input.startDate)
      issues.push({ field: 'endDate', message: 'is before startDate' });
    const amount = input.perUnit ?? input.periodTotal;
    let normal: string | null = null;
    if (amount !== undefined)
      try {
        normal = unscaled(scaled(amount, DECIMALS, 'amount'), DECIMALS);
      } catch {
        issues.push({
          field: input.basis === 'equal' ? 'perUnit' : 'periodTotal',
          message: `has more than ${DECIMALS} decimals`,
        });
      }
    const record: AssessmentScheduleRecord = {
      name: input.name,
      item: input.item,
      basis: input.basis,
      perUnit: input.basis === 'equal' ? normal : null,
      periodTotal: input.basis === 'share' ? normal : null,
      frequency: input.frequency,
      dayOfMonth: input.dayOfMonth ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      dueDays: input.dueDays,
      agentId: input.agentId,
    };
    if (!issues.length && !nextAfter(scheduleOf(record), null))
      issues.push({
        field: 'startDate',
        message: 'the schedule has no period',
      });
    if (issues.length) throw validationError(issues);
    if (!(await fyo.db.exists('Item', input.item)))
      throw new AgentToolError(
        'NOT_FOUND',
        `item: "${input.item}" does not exist`,
        {
          field: 'item',
        }
      );
    const item = await itemAssessment(fyo, input.item);
    if (!item.assessment)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${input.item} posts to ${
          item.account
            ? await accountShown(fyo, item.account)
            : 'no income account'
        }, not to 4100 - Assessments or 4150 - Special assessments, so it can't be an assessment. Pick an item that posts to one of them. Nothing was saved.`,
        { field: 'item', reason: 'ASSESSMENT_ITEM_ACCOUNT' }
      );
    if (await fyo.db.exists(SCHEDULE, input.name))
      throw new AgentToolError(
        'CONFLICT',
        `Assessment schedule "${input.name}" exists`,
        { field: 'name' }
      );
    const doc = fyo.doc.getNewDoc(SCHEDULE, {
      ...record,
      startDate: parseCalendarDate(record.startDate),
      endDate: record.endDate ? parseCalendarDate(record.endDate) : null,
    });
    let auditRecord = '';
    await withDbTransaction(fyo, async () => {
      await doc.sync();
      auditRecord = await recordConfigAudit(fyo, {
        tool: 'create_assessment_schedule',
        kind: 'AssessmentScheduleCreated',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: SCHEDULE,
        targetName: input.name,
        before: null,
        after: record,
      });
    });
    const asOf = companyTodaySync(fyo);
    return {
      result: {
        schedule: await scheduleView(fyo, record, asOf, false),
        auditRecord,
      },
      reference: { schemaName: SCHEDULE, name: input.name },
    };
  },
};

const listInput = s.object({
  asOf: s.optional(
    s.date(
      "Due as at this date, and the units counted in an equal schedule's summary. Default today."
    )
  ),
});

export const listAssessmentSchedulesTool: ReadTool = {
  name: 'list_assessment_schedules',
  kind: 'read',
  description:
    '#104 P3b: each assessment schedule with its summary, the next period due, the periods due as at asOf, and its runs by period and unit (drafted, with the invoice and its status: draft, posted, cancelled or discarded; or skipped, with the code and the reason), in the order recorded.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const asOf = input.asOf ?? companyTodaySync(ctx.fyo);
    const out: AssessmentScheduleView[] = [];
    for (const n of await scheduleNames(ctx.fyo))
      out.push(
        await scheduleView(
          ctx.fyo,
          (await loadSchedule(ctx.fyo, n))!,
          asOf,
          true
        )
      );
    const answer: AssessmentSchedulesAnswer = { asOf, schedules: out };
    return answer;
  },
};

const dueInput = s.object({
  ...writeFields,
  asOf: s.date('Draft the periods billed on or before this date.'),
  schedules: s.optional(
    s.array(s.string({ max: 140 }), {
      min: 1,
      max: 200,
      description: 'Only these schedules.',
    })
  ),
});

export const draftDueAssessmentsTool: WriteTool = {
  name: 'draft_due_assessments',
  kind: 'write',
  description: `#104 P3b: for each period due by asOf that hasn't run, one draft invoice per active unit, to that unit's owner on the period's date, dated on the period, due dueDays later, naming the unit (oldest first, at most ${MAX_PERIODS_PER_CALL} periods per schedule per call: \`more\`). Each unit's drafted period is recorded once, so it is never drafted twice. A skip is recorded with its reason but isn't a run: the next call drafts a skipped unit or period once its cause is fixed. Whole period skipped: NO_ACTIVE_UNITS, SHARE_MISSING, SHARES_DONT_ADD_UP, PERIOD_LOCKED; one unit: UNIT_NO_OWNER, or the invoice tool's own code. \`lines\` gives each period's result line. The drafts go for approval as one batch: pass \`documents\` to request_batch_approval with \`batchReason\` as its reason.`,
  input: dueInput,
  async run(ctx, input: InferShape<typeof dueInput.shape>, call) {
    const { fyo } = ctx;
    await assertHoa(fyo);
    const names = input.schedules ?? (await scheduleNames(fyo));
    for (const [i, n] of names.entries())
      if (!(await fyo.db.exists(SCHEDULE, n)))
        throw new AgentToolError(
          'NOT_FOUND',
          `schedules[${i}]: assessment schedule "${n}" does not exist`,
          { field: `schedules[${i}]` }
        );
    const lockDate = await lockDateOf(fyo);
    const periods: PeriodResult[] = [];
    const more: { schedule: string; next: string; due: number }[] = [];
    for (const n of names) {
      const r = (await loadSchedule(fyo, n))!;
      const { special } = await itemAssessment(fyo, r.item);
      const work = periodWork(
        periodsThrough(scheduleOf(r), input.asOf),
        await loadRuns(fyo, n)
      );
      for (const w of work.slice(0, MAX_PERIODS_PER_CALL)) {
        const out = await draftAssessmentPeriod(
          ctx,
          r,
          w.period,
          {
            agentId: input.agentId,
            reason: input.reason,
            key: `${call.key}:${keyPart(n)}:${w.period}`,
          },
          { lockDate, special }
        );
        if (out) periods.push(out);
      }
      if (work.length > MAX_PERIODS_PER_CALL)
        more.push({
          schedule: n,
          next: work[MAX_PERIODS_PER_CALL].period,
          due: work.length - MAX_PERIODS_PER_CALL,
        });
    }
    return {
      result: {
        asOf: input.asOf,
        periods,
        lines: periods.map((p) => p.line),
        more,
        documents: periods.flatMap((p) =>
          p.drafted.map((d) => ({ schemaName: 'SalesInvoice', name: d.name }))
        ),
        batchReason: batchReason(periods),
      },
      reference: null,
    };
  },
};

const redraftInput = s.object({
  ...writeFields,
  schedule: s.string({ max: 140 }),
  period: s.date('The billing date of the period to draft again.'),
});

export const redraftAssessmentPeriodTool: WriteTool = {
  name: 'redraft_assessment_period',
  kind: 'write',
  description:
    "#104 P3b: drafts a period again for every active unit, recorded with who asked (agentId) and why (reason), each unit's run keeping what it was. Refused in a closed period (PERIOD_LOCKED, checked first), while a draft from that period is still open (discard it first), for a period with a posted invoice (correct it with a credit note), and for a period never drafted (draft_due_assessments drafts it). A unit or period skipped for a reason needs no redraft: the next draft_due_assessments drafts it once the reason is fixed.",
  input: redraftInput,
  async run(ctx, input: InferShape<typeof redraftInput.shape>, call) {
    const { fyo } = ctx;
    await assertHoa(fyo);
    const r = await mustLoad(fyo, input.schedule, 'schedule');
    if (!isScheduled(scheduleOf(r), input.period))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `period: ${input.period} is not one of ${r.name}'s billing dates`,
        { field: 'period' }
      );
    const label = periodLabel(input.period);
    // verifier v2 S4: a closed period is refused first, before anything is
    // recorded, so no whole-period skip is left behind.
    const lockDate = await lockDateOf(fyo);
    if (lockDate && input.period <= lockDate)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${label} is in the closed period (the books are closed up to ${lockDate}), so it can't be drafted again. Reopen the period first. Nothing was drafted.`,
        { field: 'period', reason: 'PERIOD_LOCKED' }
      );
    const runs = (await loadRuns(fyo, r.name)).filter(
      (x) => x.period === input.period
    );
    const last = new Map<string, StoredRun>();
    for (const x of runs) if (x.unit) last.set(x.unit, x);
    const drafted = [...last.values()].filter(
      (x) => x.outcome === 'drafted' && x.document
    );
    if (!drafted.length)
      throw new AgentToolError(
        'CONFLICT',
        `period: ${label} has not been drafted yet; draft_due_assessments drafts it`,
        { field: 'period', reason: 'NOT_DRAFTED' }
      );
    const status = await Promise.all(
      drafted.map(async (x) => ({
        unit: x.unit!,
        name: x.document!,
        status: await invoiceStatus(fyo, x.document!),
      }))
    );
    const byUnit = (a: { unit: string }, b: { unit: string }) =>
      a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0;
    const posted = status.filter((x) => x.status === 'posted').sort(byUnit);
    if (posted.length)
      throw new AgentToolError(
        'CONFLICT',
        `${label} has a posted assessment for ${posted
          .map((x) => x.unit)
          .join(
            ', '
          )}. Correct it with a credit note, not by drafting the period again.`,
        {
          field: 'period',
          reason: 'ASSESSMENT_POSTED',
          invoices: posted.map((x) => x.name),
        }
      );
    const open = status.filter((x) => x.status === 'draft').sort(byUnit);
    if (open.length)
      throw new AgentToolError(
        'CONFLICT',
        `${label} still has ${plural(
          open.length,
          'draft assessment',
          'draft assessments'
        )} open (${open
          .map((x) => x.unit)
          .join(', ')}). Discard them first, then draft the period again.`,
        {
          field: 'period',
          reason: 'ASSESSMENTS_OPEN',
          invoices: open.map((x) => x.name),
        }
      );
    const { special } = await itemAssessment(fyo, r.item);
    const out = (await draftAssessmentPeriod(
      ctx,
      r,
      input.period,
      {
        agentId: input.agentId,
        reason: input.reason,
        key: `${call.key}:redraft`,
      },
      { again: true, lockDate, special }
    ))!;
    const done = `${label} drafted again for ${plural(
      out.drafted.length,
      'unit',
      'units'
    )}, as ${input.agentId} asked: '${input.reason}'.`;
    return {
      result: {
        ...out,
        done,
        documents: out.drafted.map((d) => ({
          schemaName: 'SalesInvoice',
          name: d.name,
        })),
        batchReason: batchReason([out]),
      },
      reference: null,
    };
  },
};
