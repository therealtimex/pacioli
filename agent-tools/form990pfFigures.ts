/**
 * Pacioli (#105 piece 105-5; plan-105 §5; Product/UX words-105-5 and its
 * S3): the figures a private foundation's owner records from the
 * preparer, for the minimum distribution (Form 990-PF Parts IX and XII),
 * on the approver surface only (POST /api/approvals/settings
 * `form990pfFigure`), each an approver action. Rows are never rewritten:
 * the latest for a kind and year is in force.
 *
 * - `opening`: what carries into a year from before Pacioli (last year's
 *   undistributed income, and the extra distributions by year), for a
 *   foundation's first year in Pacioli only; later years roll from
 *   Pacioli's own figures.
 * - `otherAssets`: Part IX line 1c, the other assets that count toward the
 *   minimum.
 * - `acquisitionDebt`: Part IX line 2, the debt taken on to buy
 *   investments.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
import {
  organizationTypeHistory,
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { formatOwnerAmount, fromCents, toCents } from 'regional/forms/us990';
import {
  excessWords,
  FORM_990PF_FIRST_YEAR,
  openingWords,
  PreparerKind,
  statedWords,
} from 'regional/forms/us990pfDistribution';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';
import { setupYearStart } from './tools/shareholders';

export const FORM_990PF_FIGURE = 'Form990PFFigure';
export const PREPARER_KINDS = [
  'opening',
  'otherAssets',
  'acquisitionDebt',
] as const;

const NOTHING = 'Nothing was saved.';
const AMOUNT = /^-?\d{1,13}(\.\d{1,2})?$/;
const FIRST_YEAR = Number(FORM_990PF_FIRST_YEAR.effectiveFrom.slice(0, 4));

export interface PreparerFigure {
  kind: PreparerKind;
  fiscalYear: string;
  amount: bigint;
  excess: { year: number; amount: bigint }[];
  source: string;
  approverId: string;
  actionId: string | null;
  seq: number;
}

/** The figures in force: the latest for each kind and year. */
export async function preparerFigures(fyo: Fyo): Promise<PreparerFigure[]> {
  const rows = (await fyo.db.getAllRaw(FORM_990PF_FIGURE, {
    fields: [
      'name',
      'kind',
      'fiscalYear',
      'amount',
      'excess',
      'source',
      'approverId',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  const latest = new Map<string, PreparerFigure>();
  for (const r of rows) {
    const f: PreparerFigure = {
      kind: String(r.kind) as PreparerKind,
      fiscalYear: String(r.fiscalYear),
      amount: toCents(String(r.amount)),
      excess: (
        JSON.parse(String(r.excess || '[]')) as {
          year: number;
          amount: string;
        }[]
      ).map((e) => ({ year: e.year, amount: toCents(e.amount) })),
      source: String(r.source ?? ''),
      approverId: String(r.approverId ?? ''),
      actionId: (r.actionId as string) || null,
      seq: Number(r.name),
    };
    const k = `${f.kind}\u0000${f.fiscalYear}`;
    const had = latest.get(k);
    if (!had || f.seq > had.seq) latest.set(k, f);
  }
  return [...latest.values()].sort(
    (a, b) =>
      a.fiscalYear.localeCompare(b.fiscalYear) || a.kind.localeCompare(b.kind)
  );
}

export async function preparerFigure(
  fyo: Fyo,
  kind: PreparerKind,
  fiscalYear: string
) {
  return (
    (await preparerFigures(fyo)).find(
      (f) => f.kind === kind && f.fiscalYear === fiscalYear
    ) ?? null
  );
}

/** The fiscal year beginning in `year`, or null when none does. */
export async function fiscalYearBeginningIn(fyo: Fyo, year: number) {
  const fy = await fiscalYearOf(fyo, `${year}-12-31`);
  if (fy.start.slice(0, 4) === String(year)) return fy;
  // A year beginning after 12-31's: the one after it.
  return null;
}

export const typeSaid = (type: string | null) =>
  type === 'nonprofit' ? 'a nonprofit' : typeWords(type);

/**
 * Whether last year comes from Pacioli's own figures: it is wholly in the
 * books, wholly a private foundation's, and in the form's years.
 */
export async function previousYearInBooks(
  fyo: Fyo,
  fromDate: string
): Promise<{ year: string; fromDate: string; toDate: string } | null> {
  const day = new Date(`${fromDate}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  const prev = await fiscalYearOf(fyo, day.toISOString().slice(0, 10));
  const books = await setupYearStart(fyo);
  if (!books || prev.start < books) return null;
  if (prev.start < FORM_990PF_FIRST_YEAR.effectiveFrom) return null;
  if (
    (await organizationTypeOn(fyo, prev.start)) !== PRIVATE_FOUNDATION ||
    (await organizationTypeOn(fyo, prev.end)) !== PRIVATE_FOUNDATION
  )
    return null;
  return {
    year: prev.start.slice(0, 4),
    fromDate: prev.start,
    toDate: prev.end,
  };
}

export interface Form990PFFigureInput {
  fiscalYear: string;
  kind: PreparerKind;
  amount: string;
  excess?: { fromYear: string; amount: string }[];
  source: string;
}

/** "Nothing changed: 2026's other assets (line 1c) are already 3,200.00, from '…'." */
function sameWords(
  kind: PreparerKind,
  fiscalYear: string,
  amount: bigint,
  excess: { year: number; amount: bigint }[],
  source: string
) {
  if (kind === 'otherAssets')
    return `Nothing changed: ${fiscalYear}'s other assets (line 1c) are already ${formatOwnerAmount(
      amount
    )}, from '${source}'.`;
  if (kind === 'acquisitionDebt')
    return `Nothing changed: ${fiscalYear}'s debt for investments (line 2) is already ${formatOwnerAmount(
      amount
    )}, from '${source}'.`;
  return `Nothing changed: ${fiscalYear}'s figures carried from last year are already undistributed income from ${
    Number(fiscalYear) - 1
  }, ${formatOwnerAmount(amount)}${
    excess.length ? `; ${excessWords(excess)}` : ''
  }, from '${source}'.`;
}

const refuse = (field: string, words: string, reason: string) =>
  fieldError(
    `form990pfFigure.${field}`,
    `${words} ${NOTHING}`,
    'VALIDATION_ERROR',
    { reason }
  );
// As P5b's "not an association": a business rule, in plain words.
const rule = (words: string, reason: string) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', `${words} ${NOTHING}`, {
    field: 'form990pfFigure.fiscalYear',
    reason,
  });

export async function setForm990pfFigure(
  fyo: Fyo,
  input: Form990PFFigureInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  kind: PreparerKind;
  fiscalYear: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const year = Number(input.fiscalYear);
  const { kind } = input;
  if (year < FIRST_YEAR)
    throw refuse(
      'fiscalYear',
      `Pacioli's Form 990-PF figures start with ${FIRST_YEAR}, so there's nothing to record for ${year}. Choose ${FIRST_YEAR} or later.`,
      'FORM_990PF_YEAR_BEFORE_THE_FORM'
    );
  const fy = await fiscalYearBeginningIn(fyo, year);
  if (!fy)
    throw refuse(
      'fiscalYear',
      `No fiscal year of this company begins in ${year}.`,
      'FORM_990PF_NO_SUCH_YEAR'
    );
  // Refusal 6: not a foundation that year.
  const first = await organizationTypeOn(fyo, fy.start);
  const lastType = await organizationTypeOn(fyo, fy.end);
  if (first !== PRIVATE_FOUNDATION || lastType !== PRIVATE_FOUNDATION) {
    const not = first !== PRIVATE_FOUNDATION ? first : lastType;
    const later = (await organizationTypeHistory(fyo))
      .filter(
        (h) => h.toType === PRIVATE_FOUNDATION && h.effectiveFrom > fy.end
      )
      .map((h) => h.effectiveFrom)
      .sort()[0];
    throw rule(
      `In ${year} this company is ${typeSaid(
        not
      )}, not a private foundation, so there's no minimum distribution to ${
        kind === 'opening' ? 'carry' : 'work out'
      }.${
        later ? ` It's a private foundation from ${later.slice(0, 4)}.` : ''
      }`,
      'FORM_990PF_NOT_A_FOUNDATION_YEAR'
    );
  }
  // Refusal 1: a year Pacioli has.
  if (kind === 'opening') {
    const prev = await previousYearInBooks(fyo, fy.start);
    if (prev)
      throw rule(
        `Pacioli has ${prev.year} in its books as a private foundation for the whole year, so ${year}'s opening figures come from there. Record an opening only for a foundation's first year in Pacioli.`,
        'FORM_990PF_OPENING_IN_THE_BOOKS'
      );
  }
  const amountOf = (field: string, v: string) => {
    if (!AMOUNT.test(v.trim()))
      throw refuse(
        field,
        `"${v}" is not an amount: give dollars and cents, for example 3200.00.`,
        'FORM_990PF_NOT_AN_AMOUNT'
      );
    const c = toCents(v.trim());
    // Refusal 4.
    if (c < 0n)
      throw refuse(
        field,
        "An amount can't be below 0.00.",
        'FORM_990PF_BELOW_ZERO'
      );
    return c;
  };
  const amount = amountOf('amount', input.amount);
  const given = input.excess ?? [];
  if (given.length && kind !== 'opening')
    throw refuse(
      'excess',
      // Product/UX on 105-5 as built, #8: name it.
      `Extra distributions are recorded with the figures carried from last year, not with ${
        kind === 'otherAssets'
          ? 'other assets (line 1c)'
          : 'debt for investments (line 2)'
      }.`,
      'FORM_990PF_EXCESS_NOT_FOR_THIS'
    );
  const excess: { year: number; amount: bigint }[] = [];
  for (const e of given) {
    const from = Number(e.fromYear);
    // Refusal 3.
    if (from >= year)
      throw refuse(
        'excess',
        `Extra distributions carried into ${year} come from earlier years. ${from} isn't one.`,
        'FORM_990PF_EXCESS_NOT_EARLIER'
      );
    // Refusal 2: they last five years.
    if (from < year - 5)
      throw refuse(
        'excess',
        `Extra distributions from ${from} can't be used in ${year}. They last five years, so ${
          year - 5
        } is the oldest.`,
        'FORM_990PF_EXCESS_TOO_OLD'
      );
    if (excess.some((x) => x.year === from))
      throw refuse(
        'excess',
        `Extra distributions from ${from} are given twice: give each year once.`,
        'FORM_990PF_EXCESS_TWICE'
      );
    excess.push({ year: from, amount: amountOf('excess', e.amount) });
  }
  excess.sort((a, b) => a.year - b.year);
  const source = input.source.trim();
  // Refusal 5.
  if (!source)
    throw refuse(
      'source',
      "Say where the figures come from, for example 'Form 990-PF 2025, Part XII'.",
      'FORM_990PF_NO_SOURCE'
    );

  const said = (s: string) =>
    kind === 'opening'
      ? openingWords(input.fiscalYear, amount, excess, s)
      : statedWords(kind, input.fiscalYear, { amount, source: s });
  const now = await preparerFigure(fyo, kind, input.fiscalYear);
  const sameExcess =
    now !== null &&
    now.excess.length === excess.length &&
    now.excess.every(
      (e, i) => e.year === excess[i].year && e.amount === excess[i].amount
    );
  if (now && now.amount === amount && sameExcess && now.source === source)
    return {
      kind,
      fiscalYear: input.fiscalYear,
      changed: false,
      actionId: null,
      // Product/UX on 105-5 as built, #6.
      words: sameWords(kind, input.fiscalYear, amount, excess, source),
    };

  const stored = excess.map((e) => ({
    year: e.year,
    amount: fromCents(e.amount),
  }));
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_form_990pf_figure',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        kind,
        fiscalYear: input.fiscalYear,
        amount: fromCents(amount),
        excess: stored,
        source,
        before: now
          ? {
              amount: fromCents(now.amount),
              excess: now.excess.map((e) => ({
                year: e.year,
                amount: fromCents(e.amount),
              })),
              source: now.source,
            }
          : null,
      },
    });
    await fyo.doc
      .getNewDoc(FORM_990PF_FIGURE, {
        kind,
        fiscalYear: input.fiscalYear,
        amount: fromCents(amount),
        excess: JSON.stringify(stored),
        source,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    kind,
    fiscalYear: input.fiscalYear,
    changed: true,
    actionId,
    words: `${said(source)} Recorded as ${actionId}.`,
  };
}

/** GET /api/approvals/settings: the preparer's figures recorded, by year. */
export async function form990pfFigureSettings(fyo: Fyo) {
  const all = await preparerFigures(fyo);
  if (!all.length) return {};
  return {
    form990pfFigures: all.map((f) => ({
      kind: f.kind,
      fiscalYear: f.fiscalYear,
      amount: fromCents(f.amount),
      excess: f.excess.map((e) => ({
        fromYear: String(e.year),
        amount: fromCents(e.amount),
      })),
      source: f.source,
      recordedBy: f.approverId,
      actionId: f.actionId,
      words:
        f.kind === 'opening'
          ? openingWords(f.fiscalYear, f.amount, f.excess, f.source)
          : statedWords(f.kind, f.fiscalYear, f),
    })),
  };
}
