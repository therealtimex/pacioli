/**
 * Vietnam (#114): the e-invoice symbol, Circular 91/2026 Art. 4. Moved here
 * from agent-tools/einvoice/request.ts (core r107) so the company's settings
 * refuse a pair that breaks it at save (AccountingSettings.beforeSync); the
 * agent tools re-export it unchanged.
 *
 * core r113 (the lead's decision (b), words-r113b.md): the series is kept
 * without its year (CTAA), and each invoice's symbol takes the year from
 * the invoice's own date (einvoiceSymbolFor: 1C27TAA for one dated in
 * 2027). That the series' 2nd and 3rd characters are the invoice's year is
 * Pacioli's reading of Art. 4 (Q-113-1 to the accountant); that sellers
 * keep their letters across years is Q-113-2 (a per-year override comes
 * later if not).
 */
import { storedCalendarDate } from 'utils/dates';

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
 *   template in front). core r113: the series isn't four characters
 *   without the year (CTAA), nor six with it (C26TAA: the 2nd and 3rd
 *   characters digits), either with the template digit in front;
 * - `seriesMissing` (core r113, words-r113 item 2): no series while
 *   e-invoicing is on. Settings' check only: a pair alone never has it.
 */
export type SymbolIssue =
  | 'templateMissing'
  | 'template'
  | 'templateDigit'
  | 'seriesLength'
  | 'seriesMissing';

export const SYMBOL_ISSUE_TEXT: Record<SymbolIssue, string> = {
  templateMissing:
    'No template (mẫu số) is set (Circular 91/2026 Art. 4: a one-digit template, then the series with each invoice’s year).',
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026 Art. 4).',
  templateDigit:
    'The series starts with a digit other than the template’s (Circular 91/2026 Art. 4: a one-digit template, then the series), so one of the two is wrong.',
  seriesLength:
    'The series (ký hiệu) isn’t four characters without the year (such as CTAA), nor six with the year’s two digits after the first letter (such as C26TAA) (Circular 91/2026 Art. 4).',
  seriesMissing: 'No series (ký hiệu) is set (Circular 91/2026 Art. 4).',
};

/**
 * tools r151 (Product/UX r150 S4): two faults (a template one, then the
 * series' length: the only pair `issues` can hold) in one sentence, the
 * rule cited once.
 */
const SYMBOL_TWO_FAULTS_TEXT: Record<'templateMissing' | 'template', string> = {
  templateMissing:
    'No template (mẫu số) is set and the series (ký hiệu) isn’t four characters without the year (such as CTAA), nor six with the year’s two digits after the first letter (such as C26TAA) (Circular 91/2026 Art. 4: a one-digit template, then the series with each invoice’s year).',
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 and the series (ký hiệu) isn’t four characters without the year (such as CTAA), nor six with the year’s two digits after the first letter (such as C26TAA) (Circular 91/2026 Art. 4).',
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
  // core r113: one reading of the series (einvoiceSeriesOf). The pair
  // alone has no date: a series stored with its year prints as before
  // (the year it names); a yearless one has no symbol until an invoice
  // gives the year (einvoiceSymbolFor), and is no fault.
  const r = einvoiceSeriesOf(template, series);
  if (r.issues.length)
    return { symbol: null, issue: r.issue, issues: r.issues };
  if (!r.series || r.namedYear === null) {
    return { symbol: null, issue: null, issues: [] };
  }
  const s = series!.trim().toUpperCase();
  return {
    symbol: r.templateInFront ? s : `${template!.trim()}${s}`,
    issue: null,
    issues: [],
  };
}

/**
 * core r113: how a typed or stored series reads under the lead's (b): the
 * series without its year (`series`: CTAA), the year it named, if any
 * (C26TAA, 1C26TAA: 2026), and the template digit typed in front, if any
 * (1CTAA, 1C26TAA). The forms: four characters (CTAA); six with the year
 * as the 2nd and 3rd characters (C26TAA); either with the template digit
 * in front. Four characters whose 2nd and 3rd are digits read as a series
 * with its year cut short (`seriesLength`). The template's issues as
 * einvoiceSymbolOf's. No series: nothing read, no issue.
 */
export function einvoiceSeriesOf(
  template: string | null | undefined,
  series: string | null | undefined
): {
  series: string | null;
  namedYear: number | null;
  templateInFront: string | null;
  issue: SymbolIssue | null;
  issues: SymbolIssue[];
} {
  // core r116 (Product/UX, a pre-existing S2): case means nothing in a
  // series, and the symbol prints in capitals, so 'ctaa' reads CTAA.
  const s = series?.trim().toUpperCase() ?? '';
  const none = {
    series: null,
    namedYear: null,
    templateInFront: null,
    issue: null,
    issues: [],
  };
  if (!s) return none;
  const t = template?.trim() ?? '';
  const issues: SymbolIssue[] = [];
  if (!t) issues.push('templateMissing');
  else if (!/^[1-9]$/.test(t)) issues.push('template');
  const front =
    (s.length === 5 || s.length === 7) && /^[1-9]$/.test(s[0]) ? s[0] : null;
  const rest = front ? s.slice(1) : s;
  if (front && !issues.length && front !== t) issues.push('templateDigit');
  const yearDigits = /^\d\d$/.test(rest.slice(1, 3));
  let yearless: string | null = null;
  let namedYear: number | null = null;
  if (rest.length === 4 && !yearDigits) yearless = rest;
  else if (rest.length === 6 && yearDigits) {
    yearless = `${rest[0]}${rest.slice(3)}`;
    namedYear = 2000 + Number(rest.slice(1, 3));
  } else issues.push('seriesLength');
  return {
    series: yearless,
    namedYear,
    templateInFront: front,
    issue: issues[0] ?? null,
    issues,
  };
}

/** The year's last two digits in the series' 2nd and 3rd places. */
function withYear(yearless: string, year: number): string {
  return `${yearless[0]}${String(year % 100).padStart(2, '0')}${yearless.slice(
    1
  )}`;
}

/** The calendar year of a document date, in any time zone. */
function calendarYear(date: string | Date | null | undefined): number | null {
  if (date instanceof Date && Number.isNaN(+date)) return null;
  const day = date ? storedCalendarDate(date) : null;
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? Number(day.slice(0, 4))
    : null;
}

/**
 * core r113 (the lead's (b)): THE symbol of an invoice dated `date` (its
 * calendar day, 'YYYY-MM-DD' or a Date): the template, then the series with
 * the date's year: ('1', 'CTAA', '2027-01-05') is 1C27TAA, `datedSeries`
 * C27TAA. A series stored with a year (C26TAA) reads as CTAA (`namedYear`
 * 2026): the invoice's date decides. The approval signs it (the e-invoice
 * block's `symbol` and `series`, models/einvoice/einvoiceBlock.ts), so what
 * is signed is what is sent. No symbol when the pair has issues, there is
 * no series, or no date.
 */
export function einvoiceSymbolFor(
  template: string | null | undefined,
  series: string | null | undefined,
  date: string | Date | null | undefined
): {
  symbol: string | null;
  datedSeries: string | null;
  series: string | null;
  year: number | null;
  namedYear: number | null;
  issue: SymbolIssue | null;
  issues: SymbolIssue[];
} {
  const r = einvoiceSeriesOf(template, series);
  const year = calendarYear(date);
  const base = {
    series: r.series,
    year,
    namedYear: r.namedYear,
    issue: r.issue,
    issues: r.issues,
  };
  if (!r.series || r.issues.length || year === null) {
    return { ...base, symbol: null, datedSeries: null };
  }
  const datedSeries = withYear(r.series, year);
  return { ...base, datedSeries, symbol: `${template!.trim()}${datedSeries}` };
}

/**
 * core r113: what Settings store for a series typed or held: the series
 * without its year. With no template yet (e-invoicing off), a digit typed
 * in front stays in front. A series that doesn't read (a fault) is
 * returned as given: the save check refuses it in words.
 */
export function einvoiceSeriesToStore(
  template: string | null | undefined,
  series: string | null | undefined
): string | null {
  // core r116: stored in capitals ('ctaa' is CTAA), as it prints.
  const s = series?.trim().toUpperCase() || null;
  const r = einvoiceSeriesOf(template, s);
  // A pair with a fault (other than no template yet) is left as typed.
  if (!s || !r.series || r.issues.some((i) => i !== 'templateMissing')) {
    return s;
  }
  const t = template?.trim() ?? '';
  if (/^[1-9]$/.test(t)) return r.series;
  return t ? s : `${r.templateInFront ?? ''}${r.series}`;
}

/** The example year of the words (words-r113b): an invoice dated in 2027. */
const EXAMPLE_YEAR = 2027;

/**
 * core r113 (Product/UX S3 on words-r113b): the save's words when a series
 * typed with its year, or with the template in front, was stored without
 * them; null otherwise (typed yearless, a fault, none).
 */
export function einvoiceSeriesStoredText(
  template: string | null | undefined,
  typed: string | null | undefined
): string | null {
  const r = einvoiceSeriesOf(template, typed);
  if (!r.series || r.issues.length) return null;
  const stored = einvoiceSeriesToStore(template, typed);
  if (stored === typed!.trim()) return null;
  const year = r.namedYear ?? EXAMPLE_YEAR;
  return `Stored as ${
    stored ?? ''
  }, without the year: each invoice adds its own year (${template!.trim()}${withYear(
    r.series,
    year
  )} for one dated in ${year}).`;
}

/**
 * core r113 (the upgrade): a series stored with its year (C26TAA, before
 * the lead's (b)) isn't rewritten; it reads as CTAA, and Settings and the
 * agent's reads say so with this note until the series is saved again.
 * Null for a yearless series, none, or one with issues.
 */
export function einvoiceSeriesYearNote(
  template: string | null | undefined,
  stored: string | null | undefined
): { code: 'EINVOICE_SERIES_HAS_YEAR'; text: string } | null {
  const r = einvoiceSeriesOf(template, stored);
  if (!r.series || r.issues.length || r.namedYear === null) return null;
  const next = r.namedYear + 1;
  return {
    code: 'EINVOICE_SERIES_HAS_YEAR',
    text: `The series is stored as ${stored!.trim()}, with the year ${
      r.namedYear
    } in it. Pacioli now takes the year from each invoice’s date, so it reads it as ${
      r.series
    }: an invoice dated in ${next} prints ${template!.trim()}${withYear(
      r.series,
      next
    )}. The next save of the series in Settings stores ${r.series}.`,
  };
}

/**
 * core r113b (for ui-dev's r158b): a stored pair's issues as Settings judge
 * it: the pair's own (einvoiceSeriesOf); no template is an issue only while
 * e-invoicing is `on`; and while on, no series is `seriesMissing` (with the
 * template's issue first when it has one). Settings' save check refuses
 * with these; the settings read answers them as codes.
 */
export function einvoicePairIssues(
  template: string | null | undefined,
  series: string | null | undefined,
  on: boolean
): SymbolIssue[] {
  const t = template?.trim() ?? '';
  const issues = einvoiceSeriesOf(t, series).issues.filter(
    (i) => on || i !== 'templateMissing'
  );
  if (on && !series?.trim()) {
    if (!t) issues.push('templateMissing');
    else if (!/^[1-9]$/.test(t)) issues.push('template');
    issues.push('seriesMissing');
  }
  return issues;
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
  seriesMissing: 'EINVOICE_SERIES_MISSING',
};
