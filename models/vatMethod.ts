/**
 * Who can't deduct input VAT on a day (issue 287), decided here only: what a
 * purchase posts (models/baseModels/Invoice/vatInCost.ts), what is said of it
 * and the VAT return all ask this.
 *
 * - **A micro-enterprise** goes by its tax group, **a household business and
 *   a landlord** by their type.
 * - **Any other company** may be on the deduction or the direct method (VAT
 *   Law 48/2024, Art. 11 and 12), and nothing in the books tells which. The
 *   owner saves it (VatMethod, agent-tools/vatMethod.ts): each change is a
 *   row from a day, none is overwritten. On a day, the latest row from that
 *   day or earlier holds. Until one is saved it isn't known, and purchases
 *   post as they always did, to 133.
 * - **A row holds within one stretch:** a company that was a micro-enterprise,
 *   a household or a landlord in between is asked again.
 */
import type { Fyo } from 'fyo';
import { booksFromDay, microTaxGroupOn } from 'models/microTaxGroup';
import type { MicroTaxGroupRow } from 'models/microTaxGroup';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { toCalendarDate } from 'utils/dates';

export const VAT_METHOD = 'VatMethod';
export const VAT_METHODS = ['deduction', 'direct'] as const;
export type VatMethodValue = typeof VAT_METHODS[number];

export interface VatMethodRow {
  method: VatMethodValue;
  effectiveFrom: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  /** The order it was recorded in (1, 2, …). */
  seq: number;
}

const OWN_RULE = ['micro', 'household', 'landlord'];
/** Whether a company of this type has to say which method it is on. */
const asks = (type: string | null) => !OWN_RULE.includes(type ?? '');

/** Every row, by effectiveFrom, then the order recorded. */
export async function vatMethodHistory(fyo: Fyo): Promise<VatMethodRow[]> {
  if (!isVietnamCompany(fyo)) return [];
  const rows = (await fyo.db.getAllRaw(VAT_METHOD, {
    fields: [
      'name',
      'method',
      'effectiveFrom',
      'approverId',
      'reason',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      method: r.method as VatMethodValue,
      effectiveFrom:
        toCalendarDate(r.effectiveFrom as Date | string) ??
        String(r.effectiveFrom ?? '').slice(0, 10),
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
      actionId: (r.actionId as string) || null,
      seq: Number(r.name),
    }))
    .sort(
      (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
    );
}

/**
 * The method on a day. `asks`: false where the type or the tax group decides.
 * `stretchFrom`: the day the company last became one that is asked; null when
 * it always was. `inForce`: null when it isn't known.
 */
export async function vatMethodOn(fyo: Fyo, asOf: string) {
  const history = await vatMethodHistory(fyo);
  const asked =
    isVietnamCompany(fyo) && asks(await organizationTypeOn(fyo, asOf));
  let stretchFrom: string | null = null;
  if (asked) {
    const days = (await organizationTypeHistory(fyo))
      .map((h) => h.effectiveFrom)
      .filter((d) => d <= asOf);
    for (const day of [...new Set(days)].sort().reverse())
      if (!asks(await organizationTypeOn(fyo, dayBefore(day)))) {
        stretchFrom = day;
        break;
      }
  }
  const inForce = asked
    ? history
        .filter(
          (h) =>
            h.effectiveFrom <= asOf &&
            (stretchFrom === null || h.effectiveFrom >= stretchFrom)
        )
        .pop() ?? null
    : null;
  return { asOf, asks: asked, stretchFrom, inForce, history };
}

/**
 * Whether the method isn't known on some day of the period, and the day in
 * it one is saved from (`before`; null: none is). Days before the books began
 * don't count: no method can be saved for them.
 */
export async function vatMethodMissing(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ before: string | null } | null> {
  if (!isVietnamCompany(fyo)) return null;
  const books = await booksFromDay(fyo);
  const start = books > fromDate ? books : fromDate;
  if (start > toDate) return null;
  const changes = (await organizationTypeHistory(fyo))
    .map((h) => h.effectiveFrom)
    .filter((d) => d > start && d <= toDate);
  for (const day of new Set([start, ...changes])) {
    const { asks: asked, inForce, history } = await vatMethodOn(fyo, day);
    if (!asked || inForce) continue;
    const next = history.find(
      (h) => h.effectiveFrom > day && h.effectiveFrom <= toDate
    );
    return { before: next?.effectiveFrom ?? null };
  }
  return null;
}

export function dayBefore(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export type NoDeductionReason =
  | { who: 'micro'; group: MicroTaxGroupRow }
  | { who: 'household' | 'landlord' | 'direct' };

/** Who can't deduct on the day, and by what; null when it can, or it isn't known. */
export async function whoCannotDeductOn(
  fyo: Fyo,
  day: string
): Promise<NoDeductionReason | null> {
  if (!isVietnamCompany(fyo)) return null;
  const type = await organizationTypeOn(fyo, day);
  if (type === 'household' || type === 'landlord') return { who: type };
  if (type === 'micro') {
    const group = (await microTaxGroupOn(fyo, day)).inForce;
    return group && group.vat !== 'deduction' ? { who: 'micro', group } : null;
  }
  const { inForce } = await vatMethodOn(fyo, day);
  return inForce?.method === 'direct' ? { who: 'direct' } : null;
}
