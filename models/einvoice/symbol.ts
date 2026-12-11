/**
 * Vietnam (#114): the e-invoice symbol, Circular 91/2026 Art. 4. Moved here
 * from agent-tools/einvoice/request.ts (core r107) so the company's settings
 * refuse a pair that breaks it at save (AccountingSettings.beforeSync); the
 * agent tools re-export it unchanged.
 */

/**
 * tools r149 (Product/UX r148 S3-2), r150 (Product/UX r149 S4s): why a
 * template and series can't make a symbol under Circular 91/2026 Art. 4
 * (cl. 1: the template symbol is one digit, 1–9; cl. 2: the invoice symbol
 * is six characters):
 * - `templateMissing`: no template is set;
 * - `template`: the template isn't one digit;
 * - `templateDigit`: a seven-character series whose first digit isn't the
 *   template (template "2", series "1C26TAA": one of the two is wrong);
 * - `seriesLength`: the series isn't six characters (nor seven with its
 *   template in front).
 */
export type SymbolIssue =
  | 'templateMissing'
  | 'template'
  | 'templateDigit'
  | 'seriesLength';

export const SYMBOL_ISSUE_TEXT: Record<SymbolIssue, string> = {
  templateMissing:
    'No template (mẫu số) is set (Circular 91/2026 Art. 4: a one-digit template, then a six-character series).',
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026 Art. 4).',
  templateDigit:
    'The series starts with a digit other than the template’s (Circular 91/2026 Art. 4: a one-digit template, then a six-character series), so one of the two is wrong.',
  seriesLength:
    'The series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4).',
};

/**
 * tools r151 (Product/UX r150 S4): two faults (a template one, then the
 * series' length: the only pair `issues` can hold) in one sentence, the
 * rule cited once.
 */
const SYMBOL_TWO_FAULTS_TEXT: Record<'templateMissing' | 'template', string> = {
  templateMissing:
    'No template (mẫu số) is set and the series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4: a one-digit template, then a six-character series).',
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 and the series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4).',
};

/** The issues in words, then whom to check with; null for none. */
export function symbolIssueText(issues: SymbolIssue[]): string | null {
  if (!issues.length) return null;
  const first = issues[0];
  const faults =
    issues.length === 2 && (first === 'templateMissing' || first === 'template')
      ? SYMBOL_TWO_FAULTS_TEXT[first]
      : issues.map((i) => SYMBOL_ISSUE_TEXT[i]).join(' ');
  return `${faults} ${SYMBOL_CHECK_TEXT}`;
}

/**
 * tools r150: said once after the issues: whom to ask, and where they are
 * set. core r113 (words-r113 item 3, Product/UX Q3): since agent r205 the
 * agent sets them too while e-invoicing is off; no tool name in the words.
 */
export const SYMBOL_CHECK_TEXT =
  'Check the template and series with your provider before invoices are approved. The owner sets them in Settings; while e-invoicing is off, the agent can set them too.';

/**
 * tools r148 (issue 114, from core r102), r149, r150: the symbol as the
 * invoice prints it, Circular 91/2026 Art. 4: the template symbol (ký hiệu
 * mẫu số), one digit, then the invoice symbol (ký hiệu), six characters
 * ("1" and "C26TAA": 1C26TAA). A seven-character series stored with its
 * own template in front ("1C26TAA" beside "1") is the two joined: the
 * template is never added twice. A pair that breaks the rule has no
 * symbol, and says why: `issues`, the template's then the series' (both
 * when both are wrong; a series beginning with a digit isn't compared with
 * a template that is itself wrong), `issue` the first. No series: no
 * symbol and no issue. Display only: the request sends the stored template
 * and series as approved. The UI's symbolOf (ui/src/lib/einvoices.ts) has
 * the same rule; agent-tools/tests/einvoiceSymbolCases.ts runs one table of
 * cases against both.
 */
export function einvoiceSymbolOf(
  template: string | null | undefined,
  series: string | null | undefined
): {
  symbol: string | null;
  issue: SymbolIssue | null;
  issues: SymbolIssue[];
} {
  const s = series?.trim() ?? '';
  if (!s) return { symbol: null, issue: null, issues: [] };
  const t = template?.trim() ?? '';
  const issues: SymbolIssue[] = [];
  if (!t) issues.push('templateMissing');
  else if (!/^[1-9]$/.test(t)) issues.push('template');
  const joined = s.length === 7 && /^[1-9]$/.test(s[0]);
  if (joined) {
    if (!issues.length && s[0] !== t) issues.push('templateDigit');
  } else if (s.length !== 6) issues.push('seriesLength');
  if (issues.length) return { symbol: null, issue: issues[0], issues };
  return { symbol: joined ? s : `${t}${s}`, issue: null, issues };
}

/**
 * core r108 (Product/UX r107 S4-1): each issue as the code Settings'
 * refusal of the pair carries (`error.code`; the agent's details.coreCode),
 * so a page or tool words it in its own language.
 */
export const SYMBOL_ISSUE_CODE: Record<SymbolIssue, string> = {
  templateMissing: 'EINVOICE_TEMPLATE_MISSING',
  template: 'EINVOICE_TEMPLATE_INVALID',
  templateDigit: 'EINVOICE_TEMPLATE_DIGIT',
  seriesLength: 'EINVOICE_SERIES_LENGTH',
};
