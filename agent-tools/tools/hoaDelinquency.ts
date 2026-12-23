/**
 * Pacioli #104 P4 (task d104; team/core-dev/plan-104.md §P4; words W7 and
 * W8 in team/core-dev/words-104.md, with Product/UX's OK): a homeowners'
 * association's delinquent units and its late fees, on a synthetic-safe,
 * read-from-the-ledger basis.
 *
 * - **A unit's statement** is #45's party statement (partyStatement), for
 *   each party ever billed for the unit, kept to the unit's own movements:
 *   its invoices and credit notes (`propertyUnit`), the part of each
 *   payment whose `for` rows name them, and journal lines referencing
 *   them. Its running balance is the unit's; its ageing is #45's items for
 *   those documents, as at the statement's last day. The result is a
 *   PartyStatement whose party is the unit, so #45's CSV and JSON are
 *   reused as they are (get_unit_ledger `fromDate`/`toDate`/`format`).
 * - **list_delinquent_units** ages every unit that way as at asOf (#45's
 *   BUCKETS), and lists the units with something 1 day or more overdue,
 *   over 90 days first. Each unit's total ties to the unit ledger
 *   (models/hoa/unitLedger.ts) and all units' totals to §P3a.3's tie.
 * - **The late-fee rule** is the owner's, in HoaSettings (an approver
 *   action, set_late_fee_rule, through POST /api/approvals/settings).
 * - **draft_late_fees** drafts one late-fee invoice per overdue assessment
 *   (once per assessment, plan Q6), linked by `lateFeeFor`, for approval
 *   as one batch. Nothing posts here.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { ownerOn, unitOwners } from 'models/hoa/units';
import { reportingPack, US_HOA } from 'models/statements/packWords';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import {
  AgentToolError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from '../errors';
import { companyCurrency } from '../helpers';
import { addDays, dateToISO, moneyToString } from '../money';
import { lockDateOf } from '../recurring/recurring';
import { recordApproverAction } from '../selfApproval';
import { InferShape, s, writeFields } from '../spec';
import { CallHandle } from '../store';
import { ReadTool, ToolContext, WriteTool } from '../types';
import { itemAssessment, numbersUp } from './hoaAssessments';
import { createDraftSalesInvoice } from './invoices';
import {
  AgedItem,
  BUCKETS,
  partyStatement,
  PartyStatement,
  StatementLine,
  statementCsv,
  statementJson,
} from './partyStatement';

const SETTINGS = ModelNameEnum.HoaSettings;
const SALES = ModelNameEnum.SalesInvoice;
/** The earliest day a unit statement reads from (everything before asOf). */
const BEGINNING = '1900-01-01';
const OVERDUE = ['1-30', '31-60', '61-90', 'over90'] as const;

/** As hoaUnits' (not imported: hoaUnits imports this file). */
async function assertAssociation(fyo: Fyo) {
  if ((await reportingPack(fyo)) !== US_HOA)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      "Delinquency and late fees are for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
      { reason: 'NOT_AN_ASSOCIATION' }
    );
}

/* ------------------------------------------------------------------ */
/* Figures                                                             */
/* ------------------------------------------------------------------ */

/** 4250 → "4,250.00" (Product/UX words-p3a A4). */
export function grouped(m: Money | string): string {
  const v = typeof m === 'string' ? m : moneyToString(m);
  const cents = toCents(v);
  const neg = cents < 0n;
  const abs = (neg ? -cents : cents).toString().padStart(3, '0');
  const int = abs.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${int}.${abs.slice(-2)}`;
}

/** A decimal string to cents, half away from zero. */
export function toCents(value: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) throw new Error(`not a decimal: "${value}"`);
  const frac = m[3] ?? '';
  let cents = BigInt(m[2] + frac.slice(0, 2).padEnd(2, '0'));
  if (frac.length > 2 && Number(frac[2]) >= 5) cents += 1n;
  return m[1] === '-' ? -cents : cents;
}

export const fromCents = (c: bigint): string => {
  const neg = c < 0n;
  const abs = (neg ? -c : c).toString().padStart(3, '0');
  return `${neg ? '-' : ''}${abs.slice(0, -2)}.${abs.slice(-2)}`;
};

/**
 * `percent` % of `amount`, in cents, half up (amount ≥ 0). Exact: the
 * amount's decimals and the percent's (at most 4) are kept as integers.
 */
export function percentOfCents(amount: string, percent: string): bigint {
  const a = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  const p = /^(\d+)(?:\.(\d+))?$/.exec(percent.trim());
  if (!a || !p) throw new Error(`not a decimal: "${amount}" × "${percent}"`);
  const aFrac = a[2] ?? '';
  const pFrac = p[2] ?? '';
  const num = BigInt(a[1] + aFrac) * BigInt(p[1] + pFrac);
  // amount × 10^aFrac, percent × 10^pFrac; cents = amount × percent / 100 × 100.
  const den = 10n ** BigInt(aFrac.length + pFrac.length);
  return (num * 2n + den) / (den * 2n);
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ */
/* The unit statement, on #45's                                        */
/* ------------------------------------------------------------------ */

interface UnitDoc {
  name: string;
  unit: string;
  party: string;
  date: string;
  dueDate: string;
  returnAgainst: string | null;
  lateFeeFor: string | null;
  billed: string;
}

/** Posted, uncancelled sales invoices (and credit notes) naming a unit. */
async function unitDocs(fyo: Fyo): Promise<Map<string, UnitDoc>> {
  const rows = (await fyo.db.getAllRaw(SALES, {
    fields: [
      'name',
      'propertyUnit',
      'party',
      'date',
      'dueDate',
      'returnAgainst',
      'lateFeeFor',
      'baseGrandTotal',
    ],
    filters: { submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
  const out = new Map<string, UnitDoc>();
  for (const r of rows) {
    if (!r.propertyUnit) continue;
    const date = dateToISO(r.date) ?? '';
    out.set(String(r.name), {
      name: String(r.name),
      unit: String(r.propertyUnit),
      party: String(r.party),
      date,
      dueDate: dateToISO(r.dueDate) ?? date,
      returnAgainst: (r.returnAgainst as string) || null,
      lateFeeFor: (r.lateFeeFor as string) || null,
      billed: moneyToString(fyo.pesa(String(r.baseGrandTotal ?? 0))),
    });
  }
  return out;
}

interface UnitActivity {
  lines: (StatementLine & { party: string; order: number })[];
  items: (AgedItem & { party: string })[];
}

/**
 * Every unit's movements to `toDate` and ageing as at it, from #45's
 * statement of each party billed for a unit.
 */
async function unitsActivity(
  fyo: Fyo,
  toDate: string,
  docs: Map<string, UnitDoc>,
  only?: string
): Promise<Map<string, UnitActivity>> {
  const wanted = [...docs.values()].filter((d) => !only || d.unit === only);
  const parties = [...new Set(wanted.map((d) => d.party))].sort();
  const fors = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'referenceType', 'referenceName', 'amount'],
    filters: { referenceType: SALES },
  })) as Record<string, unknown>[];
  const forsOf = new Map<string, { invoice: string; amount: Money }[]>();
  for (const f of fors) {
    const list = forsOf.get(String(f.parent)) ?? [];
    list.push({
      invoice: String(f.referenceName),
      amount: fyo.pesa(String(f.amount ?? 0)).abs(),
    });
    forsOf.set(String(f.parent), list);
  }
  const out = new Map<string, UnitActivity>();
  const at = (unit: string) => {
    let a = out.get(unit);
    if (!a) out.set(unit, (a = { lines: [], items: [] }));
    return a;
  };
  const unitOf = (name: string | null) => {
    const d = name ? docs.get(name) : undefined;
    return d && (!only || d.unit === only) ? d.unit : null;
  };
  let order = 0;
  for (const party of parties) {
    const st = await partyStatement(fyo, {
      party,
      fromDate: BEGINNING,
      toDate,
      side: 'receivable',
    });
    for (const l of st.lines) {
      order++;
      if (l.schemaName === SALES) {
        const unit = unitOf(l.name);
        if (unit) at(unit).lines.push({ ...l, party, order });
      } else if (l.schemaName === 'Payment') {
        // The part of the payment that settles each unit's invoices.
        const byUnit = new Map<string, { amount: Money; against: string[] }>();
        for (const f of forsOf.get(l.name) ?? []) {
          const unit = unitOf(f.invoice);
          if (!unit) continue;
          const u = byUnit.get(unit) ?? {
            amount: fyo.pesa(0),
            against: [],
          };
          u.amount = u.amount.add(
            l.amount.isNegative() ? f.amount.neg() : f.amount
          );
          u.against.push(f.invoice);
          byUnit.set(unit, u);
        }
        // Task ac1 (#245): the three figures are the whole payment's, so a
        // unit settled by only a part of it doesn't carry them.
        const { payment, ...line } = l;
        for (const [unit, u] of byUnit)
          at(unit).lines.push({
            ...line,
            ...(payment && u.amount.eq(l.amount) ? { payment } : {}),
            against: u.against.join(', '),
            amount: u.amount,
            party,
            order,
          });
      } else if (l.schemaName === 'JournalEntry') {
        const unit = unitOf(l.against);
        if (unit) at(unit).lines.push({ ...l, party, order });
      }
    }
    for (const it of st.ageing.items) {
      const unit = it.schemaName === SALES ? unitOf(it.name) : null;
      if (unit) at(unit).items.push({ ...it, party });
    }
  }
  return out;
}

/** A unit's statement for fromDate..toDate, in #45's shape. */
export async function unitStatement(
  fyo: Fyo,
  unit: string,
  fromDate: string,
  toDate: string
): Promise<PartyStatement> {
  if (fromDate > toDate)
    throw validationError([
      {
        field: 'toDate',
        message: `must be on or after fromDate (${fromDate})`,
        // Task vf1 (issue 153): the rule, for a page's own words.
        rule: 'onOrAfter',
        params: { after: 'fromDate', date: fromDate },
      },
    ]);
  const docs = await unitDocs(fyo);
  const act = (await unitsActivity(fyo, toDate, docs, unit)).get(unit) ?? {
    lines: [],
    items: [],
  };
  return statementOf(fyo, unit, fromDate, toDate, act);
}

function statementOf(
  fyo: Fyo,
  unit: string,
  fromDate: string,
  toDate: string,
  act: UnitActivity
): PartyStatement {
  const zero = fyo.pesa(0);
  const sorted = [...act.lines].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.order - b.order
  );
  let opening = zero;
  let balance = zero;
  const lines: StatementLine[] = [];
  for (const l of sorted) {
    balance = balance.add(l.amount);
    if (l.date < fromDate) {
      opening = opening.add(l.amount);
      continue;
    }
    lines.push({
      date: l.date,
      schemaName: l.schemaName,
      name: l.name,
      kind: l.kind,
      against: l.against,
      amount: l.amount,
      balance,
      foreign: l.foreign,
      ...(l.payment ? { payment: l.payment } : {}),
    });
  }
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b, zero])) as Record<
    typeof BUCKETS[number],
    Money
  >;
  let onAccount = zero;
  const items: AgedItem[] = [];
  for (const it of act.items) {
    const { party: _p, ...item } = it;
    void _p;
    if (item.bucket === 'onAccount')
      onAccount = onAccount.add(item.outstanding);
    else buckets[item.bucket] = buckets[item.bucket].add(item.outstanding);
    items.push(item);
  }
  items.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.name < b.name ? -1 : 1
  );
  const total = BUCKETS.reduce((a, b) => a.add(buckets[b]), onAccount);
  return {
    party: unit,
    side: 'receivable',
    currency: companyCurrency(fyo),
    fromDate,
    toDate,
    opening,
    lines,
    closing: balance,
    ageing: {
      asOf: toDate,
      buckets,
      onAccount,
      total,
      difference: balance.sub(total),
      items,
    },
  };
}

/** get_unit_ledger's `statement` (and `csv`), #45's formats. */
export async function unitStatementAnswer(
  fyo: Fyo,
  unit: string,
  input: { fromDate?: string; toDate?: string; format?: 'json' | 'csv' },
  today: string
) {
  const docs = [...(await unitDocs(fyo)).values()].filter(
    (d) => d.unit === unit
  );
  const toDate = input.toDate ?? today;
  const first = docs.map((d) => d.date).sort()[0];
  const fromDate = input.fromDate ?? (first && first < toDate ? first : toDate);
  const st = await unitStatement(fyo, unit, fromDate, toDate);
  return {
    statement: statementJson(st),
    ...(input.format === 'csv' ? { csv: statementCsv(st) } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* The late-fee rule                                                   */
/* ------------------------------------------------------------------ */

export interface LateFeeRule {
  graceDays: number;
  amount: string | null;
  percent: string | null;
  minimumOverdue: string | null;
  item: string;
}

/** The rule with its words (W8). */
export interface LateFeeRuleView extends LateFeeRule {
  words: string;
}

/** W8's note, always shown under the rule. */
export const LATE_FEE_NOTE =
  "This is your association's own rule. Your governing documents and your state's law may limit late fees; check them before you set it.";

const trimPercent = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n.toFixed(4).replace(/\.?0+$/, '');
};
const moneyOrNull = (fyo: Fyo, v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const m = fyo.pesa(String(v));
  return m.isZero() ? null : fromCents(toCents(moneyToString(m)));
};

export async function lateFeeRule(fyo: Fyo): Promise<LateFeeRule | null> {
  const get = (f: string) => fyo.getValue(SETTINGS, f);
  const item = (await get('lateFeeItem')) as string | null | undefined;
  const amount = moneyOrNull(fyo, await get('lateFeeAmount'));
  const percent = trimPercent(await get('lateFeePercent'));
  if (!item || (!amount && !percent)) return null;
  return {
    graceDays: Number((await get('lateFeeGraceDays')) ?? 0) || 0,
    amount,
    percent,
    minimumOverdue: moneyOrNull(fyo, await get('lateFeeMinimumOverdue')),
    item,
  };
}

/**
 * W8: "Late fee: 25.00, or 10% of the overdue assessment if more, charged
 * once per assessment unpaid 15 days after its due date". Only the parts
 * set; the minimum (not in W8) last.
 */
export function lateFeeRuleWords(r: LateFeeRule): string {
  const fee =
    r.amount && r.percent
      ? `${grouped(r.amount)}, or ${
          r.percent
        }% of the overdue assessment if more`
      : r.amount
      ? grouped(r.amount)
      : `${r.percent!}% of the overdue assessment`;
  const grace = r.graceDays
    ? `unpaid ${plural(r.graceDays, 'day', 'days')} after its due date`
    : 'unpaid after its due date';
  const min = r.minimumOverdue
    ? `, when at least ${grouped(r.minimumOverdue)} of it is overdue`
    : '';
  return `Late fee: ${fee}, charged once per assessment ${grace}${min}`;
}

export function lateFeeRuleView(r: LateFeeRule | null): {
  lateFeeRule: LateFeeRuleView | null;
  lateFeeNote: string;
} {
  return {
    lateFeeRule: r ? { ...r, words: lateFeeRuleWords(r) } : null,
    lateFeeNote: LATE_FEE_NOTE,
  };
}

/** The fee on `outstanding`: the amount, or the percent of it if more. */
export function lateFeeCents(r: LateFeeRule, outstanding: string): bigint {
  const flat = r.amount ? toCents(r.amount) : 0n;
  const pct = r.percent ? percentOfCents(outstanding, r.percent) : 0n;
  return flat > pct ? flat : pct;
}

/** The owner's input (POST /api/approvals/settings `lateFeeRule`). */
export const lateFeeRuleInput = s.nullable(
  s.object({
    graceDays: s.int({
      min: 0,
      max: 365,
      description:
        'An assessment unpaid this many days after its due date is charged.',
    }),
    amount: s.optional(
      s.nullable(
        s.money({ description: 'A flat fee, such as "25.00". null: none.' })
      )
    ),
    percent: s.optional(
      s.nullable(
        s.string({
          max: 8,
          pattern: /^\d{1,3}(\.\d{1,4})?$/,
          patternHint: 'must be a percent such as "10" or "1.5"',
          description:
            'A percent of what is overdue on the assessment, such as "10". With amount, the larger. null: none.',
        })
      )
    ),
    minimumOverdue: s.optional(
      s.nullable(
        s.money({
          description:
            'No fee on an assessment with less than this overdue. null: none.',
        })
      )
    ),
    item: s.string({
      max: 140,
      description:
        'The item the fee bills; it posts to 4200 Late fees and fines or under it.',
    }),
  }),
  "Settings, Association: the association's late-fee rule (#104 P4), the owner's. null clears it."
);
export type LateFeeRuleInput = NonNullable<
  ReturnType<typeof lateFeeRuleInput.parse>
>;

/** POST settings `lateFeeRule`: the owner's, recorded (set_late_fee_rule). */
export async function setLateFeeRule(
  fyo: Fyo,
  input: LateFeeRuleInput | null,
  by: { approverId: string; approverKind: string; reason: string }
): Promise<{ changed: boolean; actionId: string | null }> {
  await assertAssociation(fyo);
  const field = (f: string) => `lateFeeRule.${f}`;
  if (input) {
    const amount = input.amount ? toCents(input.amount) : 0n;
    const percent = input.percent ? Number(input.percent) : 0;
    if (!amount && !percent)
      throw validationError([
        {
          field: field('amount'),
          message: 'give an amount, a percent, or both, above zero',
        },
      ]);
    if (percent > 100)
      throw validationError([
        { field: field('percent'), message: 'must be at most 100' },
      ]);
    if (!(await fyo.db.exists('Item', input.item)))
      throw new AgentToolError(
        'NOT_FOUND',
        `${field('item')}: item "${input.item}" does not exist`,
        { field: field('item') }
      );
    const account = (await fyo.getValue(
      'Item',
      input.item,
      'incomeAccount'
    )) as string | null;
    if (!account || !(await numbersUp(fyo, account)).includes('4200'))
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${input.item} posts to ${
          account ?? 'no income account'
        }, not 4200 Late fees and fines. Choose an item that posts to 4200, or set its income account to it. Nothing was saved.`,
        { field: field('item'), reason: 'LATE_FEE_ITEM_NOT_4200' }
      );
  }
  const before = await lateFeeRule(fyo);
  const values: Record<string, unknown> = input
    ? {
        lateFeeGraceDays: input.graceDays,
        lateFeeAmount: input.amount ? fyo.pesa(input.amount) : null,
        lateFeePercent: input.percent ? Number(input.percent) : null,
        lateFeeMinimumOverdue: input.minimumOverdue
          ? fyo.pesa(input.minimumOverdue)
          : null,
        lateFeeItem: input.item,
      }
    : {
        lateFeeGraceDays: null,
        lateFeeAmount: null,
        lateFeePercent: null,
        lateFeeMinimumOverdue: null,
        lateFeeItem: null,
      };
  const doc = await fyo.doc.getDoc(SETTINGS);
  await doc.setAndSync(values as DocValueMap);
  const after = await lateFeeRule(fyo);
  if (JSON.stringify(before) === JSON.stringify(after))
    return { changed: false, actionId: null };
  const actionId = await recordApproverAction(fyo, {
    action: 'set_late_fee_rule',
    approverId: by.approverId,
    approverKind: by.approverKind as 'human' | 'delegate',
    reason: by.reason,
    detail: {
      before: before ? { ...before, words: lateFeeRuleWords(before) } : null,
      after: after ? { ...after, words: lateFeeRuleWords(after) } : null,
    },
  });
  return { changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* list_delinquent_units                                               */
/* ------------------------------------------------------------------ */

export interface DelinquentUnit {
  unit: string;
  unitOwners: string[];
  unitOwnerNow: string | null;
  buckets: Record<typeof BUCKETS[number], string>;
  onAccount: string;
  overdue: string;
  total: string;
  oldestOverdue: string | null;
  lastPaid: string | null;
  lateFeesCharged: string;
  words: string;
}

interface UnitAgeing {
  unit: string;
  owners: string[];
  buckets: Record<typeof BUCKETS[number], bigint>;
  onAccount: bigint;
  overdue: bigint;
  total: bigint;
  oldestOverdue: string | null;
  lastPaid: string | null;
  lateFees: bigint;
}

async function ageUnits(fyo: Fyo, asOf: string) {
  const docs = await unitDocs(fyo);
  const activity = await unitsActivity(fyo, asOf, docs);
  const cents = (m: Money) => toCents(moneyToString(m));
  const out: UnitAgeing[] = [];
  for (const [unit, act] of activity) {
    const buckets = Object.fromEntries(BUCKETS.map((b) => [b, 0n])) as Record<
      typeof BUCKETS[number],
      bigint
    >;
    let onAccount = 0n;
    let oldest: string | null = null;
    const owners: { party: string; date: string }[] = [];
    for (const it of act.items) {
      const c = cents(it.outstanding);
      if (it.bucket === 'onAccount') onAccount += c;
      else buckets[it.bucket] += c;
      if (!c) continue;
      if (!owners.some((o) => o.party === it.party))
        owners.push({ party: it.party, date: it.date });
      if (
        (OVERDUE as readonly string[]).includes(it.bucket) &&
        (!oldest || it.date < oldest)
      )
        oldest = it.date;
    }
    owners.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const overdue = OVERDUE.reduce((a, b) => a + buckets[b], 0n);
    const total = BUCKETS.reduce((a, b) => a + buckets[b], onAccount);
    const lastPaid =
      act.lines
        .filter((l) => l.schemaName === 'Payment' && l.amount.isNegative())
        .map((l) => l.date)
        .sort()
        .pop() ?? null;
    const lateFees = [...docs.values()]
      .filter((d) => d.unit === unit && d.lateFeeFor && d.date <= asOf)
      .reduce((a, d) => a + toCents(d.billed), 0n);
    out.push({
      unit,
      owners: owners.map((o) => o.party),
      buckets,
      onAccount,
      overdue,
      total,
      oldestOverdue: oldest,
      lastPaid,
      lateFees,
    });
  }
  return out;
}

/** W7's row: "Unit 101 · Avery Lane · 750.00 overdue, oldest 2026-02-01 · last paid 2026-01-15". */
export function delinquentWords(u: {
  unit: string;
  unitOwners: string[];
  overdue: string;
  oldestOverdue: string | null;
  lastPaid: string | null;
}): string {
  return [
    u.unit,
    u.unitOwners.join(' and '),
    `${grouped(u.overdue)} overdue${
      u.oldestOverdue ? `, oldest ${u.oldestOverdue}` : ''
    }`,
    u.lastPaid ? `last paid ${u.lastPaid}` : 'no payment yet',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** task u104 (#104 P6): list_delinquent_units' answer, GET /api/view/delinquent-units. */
export interface DelinquentUnitsAnswer {
  title: string;
  asOf: string;
  count: number;
  units: DelinquentUnit[];
  totals: {
    buckets: Record<typeof BUCKETS[number], string>;
    onAccount: string;
    overdue: string;
    total: string;
  };
  allUnitsTotal: string;
  lateFeeRule: LateFeeRuleView | null;
  lateFeeNote: string;
}

const delinquentInput = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
});

export const listDelinquentUnitsTool: ReadTool = {
  name: 'list_delinquent_units',
  kind: 'read',
  description:
    "#104 P4: \"Delinquent units\" as at asOf: each unit with something 1 day or more past due, by #45's buckets (notDue, 1-30, 31-60, 61-90, over90; days past each invoice's due date, outstanding as at asOf from the ledger), plus onAccount (a credit note's rest) and the unit's total; its unit owners with something outstanding (after a sale, both), unitOwnerNow, the oldest overdue invoice's date, the last payment for the unit and the late fees charged (`lateFeesCharged`: posted fees, net of credit notes on them). Over 90 days first, then 61-90, 31-60, 1-30, largest first. `words` per row (W7). `totals` adds the listed units; `allUnitsTotal` every unit's total, which with invoices naming no unit, what is owed without an invoice and unapplied receipts ties to the receivable account (get_unit_ledger `tie`). `lateFeeRule` is the association's rule (null until the owner sets it). Read-only.",
  input: delinquentInput,
  async run(ctx, input: InferShape<typeof delinquentInput.shape>) {
    const { fyo } = ctx;
    await assertAssociation(fyo);
    const aged = await ageUnits(fyo, input.asOf);
    const listed = aged
      .filter((u) => u.overdue > 0n)
      .sort((a, b) => {
        for (const k of ['over90', '61-90', '31-60', '1-30'] as const)
          if (a.buckets[k] !== b.buckets[k])
            return a.buckets[k] > b.buckets[k] ? -1 : 1;
        return a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0;
      });
    const units: DelinquentUnit[] = [];
    for (const u of listed) {
      const row = {
        unit: u.unit,
        unitOwners: u.owners,
        unitOwnerNow: ownerOn(await unitOwners(fyo, u.unit), input.asOf),
        buckets: Object.fromEntries(
          BUCKETS.map((b) => [b, fromCents(u.buckets[b])])
        ) as Record<typeof BUCKETS[number], string>,
        onAccount: fromCents(u.onAccount),
        overdue: fromCents(u.overdue),
        total: fromCents(u.total),
        oldestOverdue: u.oldestOverdue,
        lastPaid: u.lastPaid,
        lateFeesCharged: fromCents(u.lateFees),
      };
      units.push({ ...row, words: delinquentWords(row) });
    }
    const sum = (f: (u: UnitAgeing) => bigint, of: UnitAgeing[]) =>
      fromCents(of.reduce((a, u) => a + f(u), 0n));
    const answer: DelinquentUnitsAnswer = {
      title: 'Delinquent units',
      asOf: input.asOf,
      count: units.length,
      units,
      totals: {
        buckets: Object.fromEntries(
          BUCKETS.map((b) => [b, sum((u) => u.buckets[b], listed)])
        ) as Record<typeof BUCKETS[number], string>,
        onAccount: sum((u) => u.onAccount, listed),
        overdue: sum((u) => u.overdue, listed),
        total: sum((u) => u.total, listed),
      },
      allUnitsTotal: sum((u) => u.total, aged),
      ...lateFeeRuleView(await lateFeeRule(fyo)),
    };
    return answer;
  },
};

/* ------------------------------------------------------------------ */
/* draft_late_fees                                                     */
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

const keyPart = (v: string) => v.replace(/[^A-Za-z0-9._:/-]+/g, '-');

/** W8's card: "Late fees on 6 overdue assessments, 150.00". */
export function lateFeeBatchReason(
  count: number,
  cents: bigint
): string | null {
  if (!count) return null;
  return `Late fees on ${plural(
    count,
    'overdue assessment',
    'overdue assessments'
  )}, ${grouped(fromCents(cents))}`;
}

/** Whether a posted invoice is an assessment's: a line's item under 4100. */
async function isAssessment(
  fyo: Fyo,
  invoice: string,
  cache: Map<string, boolean>
): Promise<boolean> {
  const items = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['item'],
    filters: { parent: invoice },
  })) as { item: string }[];
  for (const { item } of items) {
    if (!item) continue;
    if (!cache.has(item))
      cache.set(item, (await itemAssessment(fyo, item)).assessment);
    if (cache.get(item)) return true;
  }
  return false;
}

/**
 * Fees already charged (draft or posted, not cancelled), by assessment. A
 * credit note on a fee copies its lateFeeFor (getReturnDoc) and isn't a
 * fee: a fee credited is still the one charged (plan Q6: once).
 */
async function feesCharged(fyo: Fyo): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(SALES, {
    fields: ['name', 'lateFeeFor', 'returnAgainst'],
    filters: { cancelled: false },
  })) as {
    name: string;
    lateFeeFor: string | null;
    returnAgainst: string | null;
  }[];
  const out = new Map<string, string>();
  for (const r of rows)
    if (r.lateFeeFor && !r.returnAgainst) out.set(r.lateFeeFor, r.name);
  return out;
}

const lateFeesInput = s.object({
  ...writeFields,
  asOf: s.date('The fees are dated this day, and what is overdue is as at it.'),
});

interface Drafted {
  name: string;
  lateFeeFor: string;
  unit: string;
  unitOwner: string;
  overdue: string;
  amount: string;
}
interface Skipped {
  lateFeeFor: string;
  unit: string;
  code: string;
  message: string;
}

export const draftLateFeesTool: WriteTool = {
  name: 'draft_late_fees',
  kind: 'write',
  description:
    "#104 P4: the association's late fees as at asOf, by its rule (Settings, Association, set by the owner; `lateFeeRule`). For each posted assessment invoice (an item under 4100) naming a unit, unpaid more than graceDays after its due date, with at least minimumOverdue outstanding as at asOf, and no late fee yet (a draft or posted fee, not cancelled, whose lateFeeFor is it), one draft invoice dated asOf, to the same unit and unit owner, billing the rule's item: the amount, or the percent of what is overdue if more. Charged once per assessment (plan Q6). `alreadyDrafted`: fees drafted earlier and not yet posted, for the same batch. Skipped, nobody else billed: the unit's owner on asOf is no longer the one billed (UNIT_OWNER_CHANGED), or the invoice tool's own code. Refused: no rule (LATE_FEE_RULE_NONE), asOf in the closed period (PERIOD_LOCKED). The drafts go for approval as one batch: pass `documents` to request_batch_approval with `batchReason` (\"Late fees on 6 overdue assessments, 150.00\") as its reason. `lateFeeNote`: the association's own rule; governing documents and state law may limit it.",
  input: lateFeesInput,
  async run(
    ctx: ToolContext,
    input: InferShape<typeof lateFeesInput.shape>,
    call
  ) {
    const { fyo } = ctx;
    await assertAssociation(fyo);
    const rule = await lateFeeRule(fyo);
    if (!rule)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        'The association has no late-fee rule yet. The owner sets it in Settings, Association. Nothing was drafted.',
        { reason: 'LATE_FEE_RULE_NONE' }
      );
    const lock = await lockDateOf(fyo);
    if (lock && input.asOf <= lock)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${input.asOf} is in the closed period (the books are closed up to ${lock}), so no late fee can be dated then. Nothing was drafted.`,
        { field: 'asOf', reason: 'PERIOD_LOCKED' }
      );
    const docs = await unitDocs(fyo);
    const activity = await unitsActivity(fyo, input.asOf, docs);
    const charged = await feesCharged(fyo);
    const cache = new Map<string, boolean>();
    const drafted: Drafted[] = [];
    const skipped: Skipped[] = [];
    const open: { name: string; lateFeeFor: string; unit: string }[] = [];
    const candidates = [...docs.values()]
      .filter((d) => !d.returnAgainst && !d.lateFeeFor && d.date <= input.asOf)
      .sort((a, b) =>
        a.unit !== b.unit
          ? a.unit < b.unit
            ? -1
            : 1
          : a.date !== b.date
          ? a.date < b.date
            ? -1
            : 1
          : a.name < b.name
          ? -1
          : 1
      );
    for (const d of candidates) {
      if (input.asOf <= addDays(d.dueDate, rule.graceDays)) continue;
      const item = activity
        .get(d.unit)
        ?.items.find((i) => i.name === d.name && i.bucket !== 'onAccount');
      const overdue = item ? toCents(moneyToString(item.outstanding)) : 0n;
      if (overdue <= 0n) continue;
      if (rule.minimumOverdue && overdue < toCents(rule.minimumOverdue))
        continue;
      if (!(await isAssessment(fyo, d.name, cache))) continue;
      const existing = charged.get(d.name);
      if (existing) {
        // Charged already. A fee still in draft is named, so a batch can
        // still take it (an earlier call's drafts).
        if (!(await fyo.getValue(SALES, existing, 'submitted')))
          open.push({ name: existing, lateFeeFor: d.name, unit: d.unit });
        continue;
      }
      const owner = ownerOn(await unitOwners(fyo, d.unit), input.asOf);
      if (owner !== d.party) {
        skipped.push({
          lateFeeFor: d.name,
          unit: d.unit,
          code: 'UNIT_OWNER_CHANGED',
          message: `${d.name} billed ${d.party} for ${d.unit}, whose owner on ${
            input.asOf
          } is ${
            owner ?? 'not recorded'
          }. No late fee was drafted: a late fee bills the owner on its date.`,
        });
        continue;
      }
      const fee = lateFeeCents(rule, fromCents(overdue));
      if (fee <= 0n) continue;
      const days = Math.max(
        0,
        Math.round(
          (Date.parse(d.dueDate) - Date.parse(d.date)) / (24 * 3600 * 1000)
        )
      );
      try {
        const name = await withDbTransaction(fyo, async () => {
          const n = await draftFee(ctx, {
            party: d.party,
            unit: d.unit,
            date: input.asOf,
            dueDate: addDays(input.asOf, days),
            item: rule.item,
            amount: fromCents(fee),
            key: `${call.key}:${keyPart(d.name)}`.slice(0, 200),
            agentId: input.agentId,
            reason: input.reason,
          });
          const doc = await fyo.doc.getDoc(SALES, n, {
            skipDocumentCache: true,
          });
          await doc.setAndSync('lateFeeFor', d.name);
          return n;
        });
        charged.set(d.name, name);
        drafted.push({
          name,
          lateFeeFor: d.name,
          unit: d.unit,
          unitOwner: d.party,
          overdue: fromCents(overdue),
          amount: fromCents(fee),
        });
      } catch (err) {
        const e = toAgentToolError(err);
        skipped.push({
          lateFeeFor: d.name,
          unit: d.unit,
          code:
            (e.details?.reason as string) ||
            (e.details?.draftCode as string) ||
            e.code,
          message: e.message,
        });
      }
    }
    const total = drafted.reduce((a, x) => a + toCents(x.amount), 0n);
    return {
      result: {
        asOf: input.asOf,
        ...lateFeeRuleView(rule),
        drafted,
        skipped,
        alreadyDrafted: open,
        total: fromCents(total),
        documents: drafted.map((x) => ({ schemaName: SALES, name: x.name })),
        batchReason: lateFeeBatchReason(drafted.length, total),
      },
      reference: null,
    };
  },
};

async function draftFee(
  ctx: ToolContext,
  a: {
    party: string;
    unit: string;
    date: string;
    dueDate: string;
    item: string;
    amount: string;
    key: string;
    agentId: string;
    reason: string;
  }
): Promise<string> {
  const tool = createDraftSalesInvoice;
  const issues: FieldIssue[] = [];
  const parsed = tool.input.parse(
    {
      party: a.party,
      date: a.date,
      dueDate: a.dueDate,
      propertyUnit: a.unit,
      items: [{ item: a.item, quantity: 1, rate: a.amount, tax: null }],
      idempotencyKey: a.key,
      agentId: a.agentId,
      reason: a.reason,
    },
    '',
    issues
  );
  if (!parsed || issues.length) throw validationError(issues);
  const out = await tool.run(ctx, parsed, stubCall(a.key));
  return (out.reference as { name: string }).name;
}
