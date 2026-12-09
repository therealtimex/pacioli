/**
 * Pacioli (#109): a tax period ("YYYY-MM" or "YYYY-Qn") and the preview
 * note, shared by the Vietnamese returns. Moved here from vatReturn.ts in
 * agent r186, so get_vat_return can read get_fct_return without an import
 * cycle.
 */
import { fieldError } from '../errors';

export const VAT_RETURN_PREVIEW_NOTE =
  'Preview: a Vietnamese accountant must review this before it is used. Pacioli never files or submits a tax return.';

/** "2026-07" or "2026-Q3" → its first and last day. */
export function vatPeriod(period: string): {
  kind: 'month' | 'quarter';
  fromDate: string;
  toDate: string;
  label: string;
} {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (!m && !q)
    throw fieldError(
      'period',
      `"${period}" is not a month "YYYY-MM" or a quarter "YYYY-Qn" (e.g. 2026-10 or 2026-Q4)`
    );
  const year = Number((m ?? q)![1]);
  const first = m ? Number(m[2]) : (Number(q![2]) - 1) * 3 + 1;
  const last = m ? first : first + 2;
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, last, 0)).getUTCDate();
  return {
    kind: m ? 'month' : 'quarter',
    fromDate: `${year}-${pad(first)}-01`,
    toDate: `${year}-${pad(last)}-${pad(lastDay)}`,
    label: m ? `Tháng ${pad(first)} năm ${year}` : `Quý ${q![2]} năm ${year}`,
  };
}
