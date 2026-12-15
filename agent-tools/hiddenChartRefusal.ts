/**
 * Pacioli (#112, task 112b; the lead's decisions of 2026-12-09): a type
 * whose TT133 chart is kept underneath and hidden (`hiddenChart`: a
 * household business, Circular 152/2025; a micro-enterprise, Circular
 * 58/2026) keeps its own circular's books, views of that ledger, not
 * Circular 133's. So Circular 133's DNN books and forms (S03a–S12-DNN,
 * B01–B09-DNN, F01-DNN), marked `exceptHiddenChart`, don't apply to it.
 * Asked for by address, each is refused in these words, the same for the
 * book or form, its CSV and its PDF.
 *
 * The type is the one in force on the read's own day (core-dev's S2 on
 * DONE v1): a company that becomes micro from a year's start still reads
 * the year before's DNN statements, and an enterprise that becomes a
 * household mid-year the months before.
 */
import type { Fyo } from 'fyo';
import {
  ORGANIZATION_TYPES,
  organizationTypeHistory,
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';

/** Whether `type` keeps TT133's chart hidden (household, micro). */
export function isHiddenChartType(type: string | null | undefined): boolean {
  return (
    !!type && !!ORGANIZATION_TYPES.find((t) => t.value === type)?.hiddenChart
  );
}

/**
 * The company's type on `day` (today when not given: the lists without
 * asOf) when its chart is hidden (the type's `hiddenChart`), else null.
 */
export async function hiddenChartType(
  fyo: Fyo,
  day?: string
): Promise<string | null> {
  const type = day
    ? await organizationTypeOn(fyo, day)
    : await storedOrganizationType(fyo);
  return isHiddenChartType(type) ? type : null;
}

/**
 * agent r191 (112b follow-up 8): the type a list judges by: the one in
 * force on `asOf`, else today's; `typeOverride` (the types-in-force read)
 * names it outright.
 */
export interface AppliesAt {
  asOf?: string;
  type?: string | null;
}

export async function typeAt(fyo: Fyo, at: AppliesAt): Promise<string | null> {
  if ('type' in at) return at.type ?? null;
  return at.asOf
    ? organizationTypeOn(fyo, at.asOf)
    : storedOrganizationType(fyo);
}

/**
 * The refusal's words: `what` was asked for, `id` is the book or form,
 * `type` the company's hidden-chart type.
 */
export function notOnHiddenChartWords(
  what: string,
  id: string,
  kind: 'book' | 'form',
  type: string
): string {
  const thing = kind === 'book' ? 'accounting book' : 'form';
  if (type === 'household')
    return `${what}: ${id} is a Circular 133/2016 ${thing} for an enterprise. This company is a household business (organization type household), which is not an enterprise: it keeps Circular 152/2025's books instead, VN-S1a-HKD or VN-S2a-HKD by its tax status (list_accounting_books; the household page, GET /api/view/household). Nothing was read.`;
  if (type === 'landlord')
    return `${what}: ${id} is a Circular 133/2016 ${thing} for an enterprise. This company is an individual landlord (organization type landlord), which keeps a lease register instead, not enterprise books (list_leases; get_landlord_tax; the landlord page, GET /api/view/landlord). Nothing was read.`;
  if (type === 'micro')
    return `${what}: ${id} is a Circular 133/2016 ${thing}. This company is a micro-enterprise (organization type micro), which keeps Circular 58/2026's books and statements instead (for a fiscal year starting before 1 July 2026, Circular 132/2018's), by its tax group (microTaxGroup, set by the owner in GET/POST /api/approvals/settings; list_accounting_books lists the books Pacioli has built); its Circular 133 chart is only kept underneath. Nothing was read.`;
  return `${what}: ${id} is a Circular 133/2016 ${thing}, and this company's type (${type}) keeps its own books on a hidden Circular 133 chart. Nothing was read.`;
}

/**
 * tools r145: the types in force from `fromDate` to `toDate`, in order
 * (the one on the first day, then each change within), repeats dropped.
 */
export async function typesOverPeriod(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<(string | null)[]> {
  const days = [
    fromDate,
    ...(await organizationTypeHistory(fyo))
      .map((h) => h.effectiveFrom)
      .filter((d) => d > fromDate && d <= toDate)
      .sort(),
  ];
  const out: (string | null)[] = [];
  for (const d of days) {
    const type = await organizationTypeOn(fyo, d);
    if (out[out.length - 1] !== type) out.push(type);
  }
  return out;
}

/**
 * tools r145 (core-dev's S3-3): Circular 58's book asked for over a period
 * the company is micro on no day of.
 */
export function notMicroOverPeriodWords(
  what: string,
  id: string,
  fromDate: string,
  toDate: string,
  types: (string | null)[]
): string {
  const was = types.map((x) => x ?? 'not set').join(', then ');
  return `${what}: ${id} is a Circular 58/2026 accounting book, kept by a micro-enterprise (organization type micro). From ${fromDate} to ${toDate} this company is ${was}, a micro-enterprise on no day of it, so it doesn't keep it then: read the books of its type then (list_accounting_books with asOf, the period's last day). Nothing was read.`;
}
