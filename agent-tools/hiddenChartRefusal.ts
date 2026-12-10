/**
 * Pacioli (#112, task 112b; the lead's decisions of 2026-12-09): a type
 * whose TT133 chart is kept underneath and hidden (`hiddenChart`: a
 * household business, Circular 152/2025; a micro-enterprise, Circular
 * 58/2026) keeps its own circular's books, views of that ledger, not
 * Circular 133's. So Circular 133's DNN books and forms (S03a–S12-DNN,
 * B01–B09-DNN, F01-DNN), marked `exceptHiddenChart`, don't apply to it.
 * Asked for by address, each is refused in these words, the same for the
 * book or form, its CSV and its PDF.
 */
import type { Fyo } from 'fyo';
import {
  ORGANIZATION_TYPES,
  storedOrganizationType,
} from 'models/organizationType';

/**
 * The company's type when its chart is hidden (the type's `hiddenChart`),
 * else null.
 */
export async function hiddenChartType(fyo: Fyo): Promise<string | null> {
  const type = await storedOrganizationType(fyo);
  if (!type) return null;
  return ORGANIZATION_TYPES.find((t) => t.value === type)?.hiddenChart
    ? type
    : null;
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
  if (type === 'micro')
    return `${what}: ${id} is a Circular 133/2016 ${thing}. This company is a micro-enterprise (organization type micro), which keeps Circular 58/2026's books and statements instead, by its tax group (list_accounting_books lists those Pacioli has built); its Circular 133 chart is only kept underneath. Nothing was read.`;
  return `${what}: ${id} is a Circular 133/2016 ${thing}, and this company's type (${type}) keeps its own books on a hidden Circular 133 chart. Nothing was read.`;
}
