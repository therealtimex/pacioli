import type { Fyo } from 'fyo';
import { organizationTypeOn } from 'models/organizationType';
import {
  taxDeadline,
  TaxDeadline,
  TaxDeadlineKind,
} from 'regional/vnTaxDeadlines';

/**
 * A return's last day (regional/vnTaxDeadlines.ts) for this company, or null.
 * A household business has none here: Decree 252/2026 Art. 10(9) leaves its
 * returns to Decree 68/2026, which this table doesn't hold.
 */
export async function returnDeadline(
  fyo: Fyo,
  kind: TaxDeadlineKind,
  periodEnd: string
): Promise<TaxDeadline | null> {
  if ((await organizationTypeOn(fyo, periodEnd)) === 'household') return null;
  return taxDeadline(kind, periodEnd);
}
