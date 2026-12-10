/**
 * Vietnam (#114): the e-invoice symbol, Circular 91/2026 Art. 4. Moved here
 * from agent-tools/einvoice/request.ts (core r107) so the company's settings
 * refuse a pair that breaks it at save (AccountingSettings.beforeSync); the
 * agent tools re-export it unchanged.
 */

/**
 * tools r149 (Product/UX r148 S3-2): why a template and series can't make a
 * symbol under Circular 91/2026 Art. 4 (cl. 1: the template symbol is one
 * digit, 1–9; cl. 2: the invoice symbol is six characters):
 * - `template`: the template isn't one digit;
 * - `templateDigit`: a seven-character series whose first digit isn't the
 *   template (template "2", series "1C26TAA": one of the two is wrong);
 * - `seriesLength`: the series isn't six characters (nor seven with its
 *   template in front).
 */
export type SymbolIssue = 'template' | 'templateDigit' | 'seriesLength';

export const SYMBOL_ISSUE_TEXT: Record<SymbolIssue, string> = {
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026 Art. 4): check it with your provider.',
  templateDigit:
    'The series starts with a digit other than the template’s (Circular 91/2026 Art. 4: a one-digit template, then a six-character series): check both with your provider.',
  seriesLength:
    'The series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4): check it with your provider.',
};

/**
 * tools r148 (issue 114, from core r102), r149: the symbol as the invoice
 * prints it, Circular 91/2026 Art. 4: the template symbol (ký hiệu mẫu số),
 * one digit, then the invoice symbol (ký hiệu), six characters ("1" and
 * "C26TAA": 1C26TAA). A seven-character series stored with its own
 * template in front ("1C26TAA" beside "1") is the two joined: the template
 * is never added twice. A pair that breaks the rule has no symbol, and
 * says why (`issue`). Display only: the request sends the stored template
 * and series as approved.
 */
export function einvoiceSymbolOf(
  template: string | null | undefined,
  series: string | null | undefined
): { symbol: string | null; issue: SymbolIssue | null } {
  const s = series?.trim() ?? '';
  if (!s) return { symbol: null, issue: null };
  const t = template?.trim() ?? '';
  if (!/^[1-9]$/.test(t)) return { symbol: null, issue: 'template' };
  if (s.length === 7 && /^[1-9]$/.test(s[0]))
    return s[0] === t
      ? { symbol: s, issue: null }
      : { symbol: null, issue: 'templateDigit' };
  if (s.length !== 6) return { symbol: null, issue: 'seriesLength' };
  return { symbol: `${t}${s}`, issue: null };
}
