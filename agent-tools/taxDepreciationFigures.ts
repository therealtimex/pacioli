/**
 * Pacioli (#143, task set4; Product/UX's settings audit §3 item 6): a US
 * corporation's tax depreciation for a tax year, the figure Form 1120
 * line 20 and Form 1120-S line 14 take (Form 4562's total, less any on
 * Form 1125-A or Form 8825). The owner saves it on the form's page
 * (POST /api/approvals/settings `taxDepreciation`, recorded as an approver
 * action, as the 990-PF preparer figures are); the summaries read it when
 * no `taxDepreciation` is passed. The agent never saves one (lead, set4
 * plan Q1): it's the owner's tax figure. Nothing here is signed, posted or
 * read by the approval gate.
 *
 * Append-only (TaxDepreciationFigure): the latest row for a tax year is in
 * force; an empty amount clears it (back to the books' depreciation).
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  organizationTypeOn,
} from 'models/organizationType';
import { formatOwnerAmount, fromCents, toCents } from 'regional/forms/us990';
import { AgentToolError, fieldError } from './errors';
import { fiscalYearOf } from './forms/fiscalYear';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';

export const TAX_DEPRECIATION_FIGURE = 'TaxDepreciationFigure';
/** The forms' first year in Pacioli's dated tables (2025). */
export const TAX_DEPRECIATION_FIRST_YEAR = 2025;
/** As the summaries' argument (TAX_DEPRECIATION_PATTERN): 0 or more, cents. */
const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/;
const SOURCE_MAX = 140;
const NOTHING = 'Nothing was saved.';
const CORPS = ['c-corp', 's-corp'];

export interface SavedTaxDepreciation {
  taxYear: string;
  /** Dollars, as stored ("7000.00"). */
  amount: string;
  source: string;
  /** The day it was saved, in the company's zone. */
  savedOn: string | null;
  approverId: string;
  actionId: string | null;
}

interface Row {
  name: string;
  taxYear: string;
  amount: string;
  source: string;
  approverId: string;
  actionId: string | null;
  created: unknown;
}

async function rowsInOrder(fyo: Fyo): Promise<Row[]> {
  if (!fyo.schemaMap[TAX_DEPRECIATION_FIGURE]) return [];
  const rows = (await fyo.db.getAllRaw(TAX_DEPRECIATION_FIGURE, {
    fields: [
      'name',
      'taxYear',
      'amount',
      'source',
      'approverId',
      'actionId',
      'created',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      taxYear: String(r.taxYear ?? ''),
      amount: String(r.amount ?? '').trim(),
      source: String(r.source ?? ''),
      approverId: String(r.approverId ?? ''),
      actionId: (r.actionId as string) || null,
      created: r.created,
    }))
    .sort((a, b) => Number(a.name) - Number(b.name));
}

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

/** The figures in force, one per tax year, newest year first; cleared ones left out. */
export async function savedTaxDepreciations(
  fyo: Fyo
): Promise<SavedTaxDepreciation[]> {
  const rows = await rowsInOrder(fyo);
  if (!rows.length) return [];
  const latest = new Map<string, Row>();
  for (const r of rows) latest.set(r.taxYear, r);
  const zone = (await companyTimeZone(fyo)).timeZone;
  return [...latest.values()]
    .filter((r) => r.amount !== '')
    .map((r) => ({
      taxYear: r.taxYear,
      amount: r.amount,
      source: r.source,
      savedOn: dayOf(r.created, zone),
      approverId: r.approverId,
      actionId: r.actionId,
    }))
    .sort((a, b) => b.taxYear.localeCompare(a.taxYear));
}

/** The figure in force for `taxYear`, or null (never saved, or cleared). */
export async function savedTaxDepreciation(
  fyo: Fyo,
  taxYear: string | number
): Promise<SavedTaxDepreciation | null> {
  const y = String(taxYear);
  return (
    (await savedTaxDepreciations(fyo)).find((f) => f.taxYear === y) ?? null
  );
}

export type TaxDepreciationSource = 'argument' | 'saved' | 'none';

export interface TaxDepreciationFrom {
  from: TaxDepreciationSource;
  saved: {
    amount: string;
    source: string;
    savedOn: string | null;
    actionId: string | null;
  } | null;
  note: string;
}

/**
 * A summary's tax depreciation: the argument wins; else the owner's saved
 * figure for `taxYear`; else none (the books'). `line` is "20" (Form 1120)
 * or "14" (Form 1120-S), for the note.
 */
export async function taxDepreciationFor(
  fyo: Fyo,
  taxYear: string | number,
  given: string | undefined,
  line: '20' | '14'
): Promise<{ cents: bigint | undefined; report: TaxDepreciationFrom }> {
  const y = String(taxYear);
  const kept = await savedTaxDepreciation(fyo, y);
  const saved = kept
    ? {
        amount: kept.amount,
        source: kept.source,
        savedOn: kept.savedOn,
        actionId: kept.actionId,
      }
    : null;
  if (given !== undefined) {
    const cents = toCents(given);
    return {
      cents,
      report: {
        from: 'argument',
        saved,
        note: `Line ${line} uses the taxDepreciation passed, ${formatOwnerAmount(
          cents
        )}. ${
          saved
            ? `The owner's saved figure for ${y} is ${formatOwnerAmount(
                saved.amount
              )}.`
            : `Nothing is saved for ${y}.`
        }`,
      },
    };
  }
  if (saved)
    return {
      cents: toCents(saved.amount),
      report: {
        from: 'saved',
        saved,
        note: `Line ${line} uses the owner's saved tax depreciation for ${y}, ${formatOwnerAmount(
          saved.amount
        )} (from '${
          saved.source
        }'). Pass taxDepreciation to read another figure; only the owner saves one.`,
      },
    };
  return {
    cents: undefined,
    report: {
      from: 'none',
      saved: null,
      note: `Line ${line} is the books' depreciation: no tax depreciation is passed or saved for ${y}.`,
    },
  };
}

export interface TaxDepreciationInput {
  taxYear: string;
  amount?: string | null;
  source?: string | null;
}

const refuse = (field: string, words: string, reason: string) =>
  fieldError(
    `taxDepreciation.${field}`,
    `${words} ${NOTHING}`,
    'VALIDATION_ERROR',
    {
      reason,
    }
  );

/** "31 Dec 2025", as the owner's words elsewhere say a day. */
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const daySaid = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${
    MONTHS[Number(iso.slice(5, 7)) - 1]
  } ${iso.slice(0, 4)}`;

/**
 * The owner saves (or clears, with an empty amount) the tax depreciation
 * for a tax year. One approver action and one row, in one transaction; a
 * save that changes nothing records nothing.
 */
export async function setTaxDepreciation(
  fyo: Fyo,
  input: TaxDepreciationInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  taxYear: string;
  changed: boolean;
  actionId: string | null;
  saved: { amount: string; source: string } | null;
  words: string;
}> {
  if ((await companyCountryCode(fyo)) !== 'us')
    throw fieldError(
      'taxDepreciation',
      `Tax depreciation for Forms 1120 and 1120-S is saved for a US company only. ${NOTHING}`,
      'VALIDATION_ERROR',
      { reason: 'TAX_DEPRECIATION_NOT_US' }
    );
  const taxYear = String(input.taxYear ?? '').trim();
  if (!/^\d{4}$/.test(taxYear) || Number(taxYear) < TAX_DEPRECIATION_FIRST_YEAR)
    throw refuse(
      'taxYear',
      `"${taxYear}" isn't a year Forms 1120 and 1120-S read: give it as YYYY, ${TAX_DEPRECIATION_FIRST_YEAR} or later.`,
      'TAX_DEPRECIATION_BAD_YEAR'
    );
  const fy = await fiscalYearOf(fyo, `${taxYear}-12-31`);
  if (fy.start.slice(0, 4) !== taxYear)
    throw refuse(
      'taxYear',
      `No fiscal year of this company begins in ${taxYear}.`,
      'TAX_DEPRECIATION_NO_SUCH_YEAR'
    );
  // Form 1120's own test day: the type on the tax year's last day.
  const type = await organizationTypeOn(fyo, fy.end);
  if (!type || !CORPS.includes(type))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `On ${daySaid(fy.end)} this company is ${typeWords(
        type
      )}, not a C corporation or an S corporation, so Forms 1120 and 1120-S don't apply. ${NOTHING}`,
      {
        field: 'taxDepreciation.taxYear',
        reason: 'TAX_DEPRECIATION_NOT_A_CORPORATION',
        organizationType: type,
        onDay: fy.end,
      }
    );

  const amountText = String(input.amount ?? '').trim();
  const clearing = amountText === '';
  let cents = 0n;
  let source = '';
  if (!clearing) {
    if (!AMOUNT.test(amountText))
      throw refuse(
        'amount',
        `"${amountText}" is not an amount: give dollars and cents, 0 or more, for example 7000.00.`,
        'TAX_DEPRECIATION_NOT_AN_AMOUNT'
      );
    cents = toCents(amountText);
    source = String(input.source ?? '').trim();
    if (!source)
      throw refuse(
        'source',
        "Say where the figure comes from, for example 'Form 4562, 2025'.",
        'TAX_DEPRECIATION_NO_SOURCE'
      );
    if (source.length > SOURCE_MAX)
      throw refuse(
        'source',
        `Keep where it comes from to ${SOURCE_MAX} characters.`,
        'TAX_DEPRECIATION_SOURCE_TOO_LONG'
      );
  }

  const now = await savedTaxDepreciation(fyo, taxYear);
  const amount = clearing ? '' : fromCents(cents);
  if (clearing && !now)
    return {
      taxYear,
      changed: false,
      actionId: null,
      saved: null,
      words: `Nothing changed: no tax depreciation is saved for ${taxYear}.`,
    };
  if (now && !clearing && now.amount === amount && now.source === source)
    return {
      taxYear,
      changed: false,
      actionId: null,
      saved: { amount, source },
      words: `Nothing changed: tax depreciation for ${taxYear} is already ${formatOwnerAmount(
        cents
      )}, from '${source}'.`,
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_tax_depreciation',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        taxYear,
        amount: clearing ? null : amount,
        source: clearing ? null : source,
        before: now ? { amount: now.amount, source: now.source } : null,
      },
    });
    await fyo.doc
      .getNewDoc(TAX_DEPRECIATION_FIGURE, {
        taxYear,
        amount,
        source,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  const was = now ? formatOwnerAmount(now.amount) : 'none';
  return {
    taxYear,
    changed: true,
    actionId,
    saved: clearing ? null : { amount, source },
    words: clearing
      ? `Cleared: tax depreciation for ${taxYear} (it was ${was}). Line 20 of Form 1120 and line 14 of Form 1120-S use the books' depreciation. Recorded as ${actionId}.`
      : `Saved: tax depreciation for ${taxYear} is ${formatOwnerAmount(
          cents
        )}, from '${source}' (it was ${was}). Forms 1120 and 1120-S use it for line 20 and line 14. Recorded as ${actionId}.`,
  };
}

/**
 * GET /api/approvals/settings: the figures saved, newest year first, for a
 * US company that is a C or S corporation today or has one saved (the
 * Settings row's data).
 */
export async function taxDepreciationSettings(
  fyo: Fyo,
  today: string
): Promise<Record<string, unknown>> {
  if ((await companyCountryCode(fyo)) !== 'us') return {};
  const years = await savedTaxDepreciations(fyo);
  const type = await organizationTypeOn(fyo, today);
  if (!years.length && !(type && CORPS.includes(type))) return {};
  return {
    taxDepreciation: {
      years: years.map((f) => ({
        taxYear: f.taxYear,
        amount: f.amount,
        source: f.source,
        savedOn: f.savedOn,
        actionId: f.actionId,
      })),
    },
  };
}
