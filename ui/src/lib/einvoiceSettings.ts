/**
 * ui r158 (issue 114, agent r205; words in team/ui-dev/words-r158.md with
 * Product/UX's answer), r158b (core r113: the series kept without its year,
 * each invoice adding its own date's year): the e-invoice template (mẫu số)
 * and series (ký hiệu) on the Settings card of a Vietnamese company.
 *
 * The browser keeps no symbol rule of its own (the lead, Product/UX's S2 on
 * core r113: a second copy called a correct yearless series wrong). The
 * settings' `einvoice` says the stored pair, the symbol an invoice dated the
 * company's today prints and its year, the pair's issues as Settings' codes,
 * and whether e-invoicing is on; the owner's write (POST
 * /api/approvals/settings `einvoice`) is judged by the core, and a refusal
 * comes back with the same codes. Display and words only.
 */
import { ApiError } from './api';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The settings' `einvoice` (agent r205, core r113b); null outside Vietnam. */
export interface EInvoiceSettings {
  template: string | null;
  /** As stored: without its year (CTAA), or with it from before core r113. */
  series: string | null;
  /** What an invoice dated the company's today prints; null: none. */
  symbol: string | null;
  /** core r113b: the year `symbol` is for. */
  symbolYear?: number | null;
  /** core r113b: the stored pair's issues, as Settings' refusal codes. */
  symbolIssues?: string[];
  einvoicing: 'on' | 'off';
  /** core r113: a series stored with its year, read without it. */
  seriesNote?: { code: string; text: string } | null;
  /**
   * Asked of core-dev (Product/UX words-r158b Q2): the series as read,
   * without its year (CTAA); and, in the company's December, what an
   * invoice dated 1 January prints (1C27TAA). Said only when present.
   */
  seriesRead?: string | null;
  symbolNext?: string | null;
}

/** What the owner's write did (the response's `einvoiceRequest`). */
export interface EInvoiceSettingsRequest extends EInvoiceSettings {
  changed: boolean;
  /** core r113b: the series as stored when the one typed had its year. */
  seriesStoredAs?: string | null;
  words?: string;
  auditRecord: string | null;
}

const text = (v: string | null | undefined) => v?.trim() || null;

/**
 * ui r160 (core r116, words-r160): GET /api/approvals/settings with a
 * proposed pair answers `einvoicePreview`, the pair as a save would store
 * and print it. Nothing is saved. `words` is the core's English, used only
 * for an issue code the card doesn't know.
 */
export interface EInvoicePreview {
  template: string | null;
  /** As a save would store it (C26TAA and ctaa are CTAA). */
  series: string | null;
  /** The series as stored when it differs from the one typed; else null. */
  seriesStoredAs: string | null;
  seriesRead: string | null;
  symbol: string | null;
  symbolYear: number | null;
  symbolNext: string | null;
  symbolIssues: string[];
  /** Saving it would change nothing. */
  sameAsSaved: boolean;
  words: string;
}

export const TEMPLATE_MISSING = 'EINVOICE_TEMPLATE_MISSING';
export const SERIES_MISSING = 'EINVOICE_SERIES_MISSING';

/** core r116c: the series' letter faults, as Settings' codes and the page's names. */
export const SERIES_LETTER_CODES = [
  'EINVOICE_SERIES_FIRST',
  'EINVOICE_SERIES_KIND',
  'EINVOICE_SERIES_LETTERS',
] as const;
const LETTER_KEY: Record<string, 'first' | 'kind' | 'letters'> = {
  EINVOICE_SERIES_FIRST: 'first',
  EINVOICE_SERIES_KIND: 'kind',
  EINVOICE_SERIES_LETTERS: 'letters',
  seriesFirst: 'first',
  seriesKind: 'kind',
  seriesLetters: 'letters',
};
export const isLetterIssue = (code: string) => code in LETTER_KEY;

/**
 * The series as core r116c quotes it: in capitals, less a template digit
 * typed in front, with its letters' places; null when it isn't four
 * characters, or six with the year.
 */
export function seriesLetters(
  series: string | null | undefined
): { shown: string; first: string; kind: string; last: string } | null {
  const s = series?.trim().toUpperCase() ?? '';
  const rest =
    (s.length === 5 || s.length === 7) && /^[1-9]$/.test(s[0]) ? s.slice(1) : s;
  const yearDigits = /^\d\d$/.test(rest.slice(1, 3));
  const yearless =
    rest.length === 6 && yearDigits
      ? `${rest[0]}${rest.slice(3)}`
      : rest.length === 4 && !yearDigits
      ? rest
      : null;
  if (!yearless) return null;
  return {
    shown: rest,
    first: yearless[0],
    kind: yearless[1],
    last: yearless.slice(2),
  };
}

/**
 * core r116c (Product/UX's ruling, words-r116c): one sentence per letter
 * fault, the series quoted when given; the shape's citation ends the last
 * letter sentence. `series` null: the rule alone (the E-invoices page).
 */
export function letterSentences(
  codes: string[],
  series: string | null,
  t: T
): string[] {
  const p = series === null ? null : seriesLetters(series);
  const said = codes.filter(isLetterIssue).map((c) => {
    const k = LETTER_KEY[c];
    const rule = t(`einvSettings.series.${k}`);
    if (!p) return rule;
    const letter = k === 'first' ? p.first : k === 'kind' ? p.kind : p.last;
    // Product/UX (words-r160b part 2 S4): quoted without its year, the
    // kind letter is the second.
    const is = k === 'kind' && p.shown.length === 4 ? 'kindIsSecond' : `${k}Is`;
    return `${rule} ${t(`einvSettings.series.${is}`, {
      series: p.shown,
      letter,
    })}`;
  });
  if (said.length)
    said[said.length - 1] = `${said[said.length - 1].replace(/[.。]$/, '')} ${t(
      'einvSettings.series.cite'
    )}.`;
  return said;
}

/**
 * Faults in the session's words, letter faults together (one citation);
 * `one` words any other code.
 */
function faultsSaid(
  codes: string[],
  series: string | null,
  one: (code: string) => string,
  t: T
): string[] {
  const letters = letterSentences(codes, series, t);
  const out: string[] = [];
  let put = false;
  for (const c of codes) {
    if (isLetterIssue(c)) {
      if (!put) out.push(...letters);
      put = true;
    } else out.push(one(c));
  }
  return out;
}

/**
 * One of Settings' issue codes about a pair that is there, in the session's
 * words with the pair's values; '' for a missing one (the cases say those)
 * or a code the page doesn't know.
 */
export function issueWords(
  code: string,
  pair: { template: string | null; series: string | null },
  t: T
): string {
  const tp = pair.template ?? '';
  const sr = pair.series ?? '';
  switch (code) {
    case 'EINVOICE_TEMPLATE_INVALID':
      return t('einvSettings.fault.template', { template: tp });
    case 'EINVOICE_TEMPLATE_DIGIT':
      return t('einvSettings.fault.templateDigit', {
        series: sr,
        digit: sr.slice(0, 1),
        template: tp,
      });
    case 'EINVOICE_SERIES_LENGTH':
      return t('einvSettings.fault.seriesLength', { series: sr });
    default:
      return '';
  }
}

/** The pair in words: the symbol for its year, when the server gives one. */
function pairWords(
  tp: string,
  sr: string,
  s: Pick<EInvoiceSettings, 'symbol' | 'symbolYear' | 'symbolNext'>,
  t: T
) {
  if (s.symbolYear && s.symbolNext)
    return t('einvSettings.read.pairYearNext', {
      template: tp,
      series: sr,
      year: s.symbolYear,
      symbol: s.symbol!,
      next: s.symbolNext,
    });
  return s.symbolYear
    ? t('einvSettings.read.pairYear', {
        template: tp,
        series: sr,
        year: s.symbolYear,
        symbol: s.symbol!,
      })
    : t('einvSettings.read.pair', {
        template: tp,
        series: sr,
        symbol: s.symbol!,
      });
}

/**
 * core r113's note on a series stored with its year (Product/UX's words
 * after r113b): what it reads as (when the core says) and that saving
 * stores it without the year.
 */
function hasYearWords(s: EInvoiceSettings, t: T): string {
  const stored = text(s.series) ?? '';
  // ui r158c (Product/UX r158b S4-1): the pair line says the symbol; the
  // note says only how the series is read and what saving stores.
  return s.seriesRead
    ? t('einvSettings.read.hasYearRead', { stored, read: s.seriesRead })
    : t('einvSettings.read.hasYearPlain', { stored });
}

/**
 * The read part, one paragraph per line: the pair (or what's missing) with
 * its faults, a series stored with its year, then whether e-invoicing is on.
 */
export function readLines(s: EInvoiceSettings, t: T): string[] {
  const tp = text(s.template);
  const stored = text(s.series);
  const said = faultsSaid(
    s.symbolIssues ?? [],
    stored ?? '',
    (c) => issueWords(c, { template: tp, series: stored }, t),
    t
  ).filter(Boolean);
  // ui r160b (Product/UX r160 S4-2): the series as read (ctaa is CTAA), as
  // the form fills it; a fault, and the note on a series stored with its
  // year, quote the stored text.
  const sr = said.length ? stored : text(s.seriesRead) ?? stored;
  const on = s.einvoicing === 'on';
  const note = s.seriesNote ? [hasYearWords(s, t)] : [];
  // ui r158b (Product/UX r158 S4-1/S4-2, S3-1): while on with no symbol, what
  // is missing and that invoices can't be issued, said once; a broken pair
  // "until they are corrected", not "set".
  if (on && !s.symbol) {
    if (!tp && !sr) return [t('einvSettings.read.noneOn')];
    if (!sr)
      return [
        [
          t('einvSettings.read.templateOnlyOn', { template: tp! }),
          ...said,
        ].join(' '),
      ];
    if (!tp)
      return [
        [t('einvSettings.read.seriesOnlyOn', { series: sr }), ...said].join(
          ' '
        ),
        ...note,
      ];
    return [
      [
        t('einvSettings.read.stored', { template: tp, series: sr }),
        ...said,
        t('einvSettings.read.onBroken'),
      ].join(' '),
      ...note,
    ];
  }
  let pair: string;
  if (!tp && !sr) pair = t('einvSettings.read.none');
  else if (!sr) pair = t('einvSettings.read.templateOnly', { template: tp! });
  else if (!tp) pair = t('einvSettings.read.seriesOnly', { series: sr });
  else if (s.symbol && !said.length) pair = pairWords(tp, sr, s, t);
  else pair = t('einvSettings.read.stored', { template: tp, series: sr });
  // Product/UX r158 S4-1: the symbol said once; "on" in the same paragraph.
  const withOn = on && s.symbol && !said.length;
  const lines = [
    [pair, ...said, ...(withOn ? [t('einvSettings.read.on')] : [])].join(' '),
    ...note,
  ];
  if (!on) lines.push(t('einvSettings.read.off'));
  return lines;
}

/** The pair a form would send: both fields, empty as null. */
export function formPair(template: string, series: string) {
  return { template: text(template), series: text(series) };
}

/**
 * Above Save, while e-invoicing is on (Product/UX r158 S2, from
 * einvoiceBlock.ts: a posted invoice keeps its snapshot's pair; an approved
 * draft's snapshot changes at posting, so its approval goes stale): what a
 * change means for invoices; '' when off, unchanged, or cleared or
 * half-filled (the core refuses that while on, and says why). The new symbol isn't worked out
 * here: the core says it once saved.
 */
export function beforeSaveLine(
  now: EInvoiceSettings,
  template: string,
  series: string,
  t: T,
  /**
   * ui r160 (r158b's gap): the core's answer for this pair, when it has
   * answered: C26TAA over a saved CTAA is the same pair. null: not yet,
   * so the typed text is compared.
   */
  sameAsSaved: boolean | null = null
): string {
  if (now.einvoicing !== 'on') return '';
  const p = formPair(template, series);
  // Cleared or half-filled while on: the core refuses it and says why.
  if (!p.template || !p.series) return '';
  if (sameAsSaved === true) return '';
  if (
    sameAsSaved === null &&
    p.template === text(now.template) &&
    p.series === (text(now.seriesRead) ?? text(now.series))
  )
    return '';
  // ui r158b (Product/UX r158 S3-3): from no symbol to a pair, invoices held
  // for having none (tools r156) aren't released by this.
  return now.symbol
    ? t('einvSettings.onChange', { now: now.symbol })
    : `${t('einvSettings.onChangeFirst')} ${t('einvSettings.heldStay')}`;
}

/** The notice after a write: saved, cleared, or nothing changed. */
export function savedWords(
  r: EInvoiceSettingsRequest,
  id: string,
  t: T
): string {
  if (!r.changed) return t('settings.unchanged');
  const tp = text(r.template);
  const sr = text(r.series);
  const year = r.symbolYear ?? '';
  if (!tp && !sr) return t('einvSettings.saved.cleared', { id });
  if (!r.symbol)
    return !sr
      ? t('einvSettings.saved.templateOnly', { template: tp!, id })
      : t('einvSettings.saved.seriesOnly', { series: sr, id });
  // Product/UX's words after core r113b: a series typed with its year (or
  // the template in front) is kept without it.
  if (r.seriesStoredAs)
    return t('einvSettings.saved.storedAs', {
      template: tp ?? '',
      stored: r.seriesStoredAs,
      symbol: r.symbol,
      year,
      id,
    });
  return t(
    r.einvoicing === 'on' ? 'einvSettings.saved.on' : 'einvSettings.saved.off',
    { template: tp ?? '', series: sr ?? '', symbol: r.symbol, year, id }
  );
}

const REASONS = [
  TEMPLATE_MISSING,
  'EINVOICE_TEMPLATE_INVALID',
  'EINVOICE_TEMPLATE_DIGIT',
  'EINVOICE_SERIES_LENGTH',
  ...SERIES_LETTER_CODES,
  SERIES_MISSING,
];

/**
 * A refusal of the write in the session's words, by `details.reason` (and
 * `details.issues` when more than one), never the core's English; then
 * "Nothing was saved." once. `asked` is the pair sent. null: not one of these.
 */
export function einvoiceRefusal(
  err: unknown,
  asked: { template: string | null; series: string | null },
  t: T
): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const reason = typeof d.reason === 'string' ? d.reason : '';
  const nothing = t('einvSettings.refused.nothing');
  if (reason === 'EINVOICE_NOT_AVAILABLE')
    return `${t('einvSettings.refused.notAvailable')} ${nothing}`;
  const issues = (
    Array.isArray(d.issues) && d.issues.length ? d.issues : [reason]
  ).filter((i): i is string => REASONS.includes(i as string));
  if (!issues.length) return null;
  // core r116c (words-r116c): at save, a letter fault's next step.
  const copy = issues.some(isLetterIssue)
    ? [t('einvSettings.refused.copySeries')]
    : [];
  return [...issuesSaid(issues, asked, t), ...copy, nothing].join(' ');
}

/** Settings' issue codes in the session's words; [] for an unknown one. */
function issuesSaid(
  issues: string[],
  asked: { template: string | null; series: string | null },
  t: T
): string[] {
  // core r113b: both missing while on, one sentence.
  const both =
    issues.includes(TEMPLATE_MISSING) && issues.includes(SERIES_MISSING);
  const tp = asked.template ?? '';
  const sr = asked.series ?? '';
  return both
    ? [t('einvSettings.refused.bothMissing')]
    : faultsSaid(
        issues,
        sr,
        (i) =>
          i === TEMPLATE_MISSING
            ? t('einvSettings.refused.templateMissing')
            : i === SERIES_MISSING
            ? t('einvSettings.refused.seriesMissing')
            : i === 'EINVOICE_TEMPLATE_INVALID'
            ? t('einvSettings.refused.templateInvalid', { template: tp })
            : i === 'EINVOICE_TEMPLATE_DIGIT'
            ? t('einvSettings.refused.templateDigit', {
                series: sr,
                digit: sr.slice(0, 1),
                template: tp,
              })
            : t('einvSettings.refused.seriesLength', { series: sr }),
        t
      );
}

/**
 * Product/UX S4 on words-r160: "without the year" only when one was typed.
 * Read from the core's answer, not a symbol rule: the series typed (less
 * the template in front) is two characters longer than the one stored.
 */
function yearTyped(
  typed: { template: string | null; series: string | null },
  stored: string
): boolean {
  const sr = (typed.series ?? '').trim().toUpperCase();
  const tp = typed.template ?? '';
  const bare = tp && sr.startsWith(tp) ? sr.slice(tp.length) : sr;
  return bare.length === stored.length + 2;
}

/** Whether a preview is a refusal (Product/UX S3-1: said on leaving a field). */
export const previewRefuses = (p: EInvoicePreview | null) =>
  !!p && (p.symbolIssues ?? []).length > 0;

/**
 * ui r175 (the bookkeeper's v0.4.15 note): the fields the preview's issues
 * are about (the core's codes, as refusedField reads a refusal), so each is
 * marked invalid while the line says it would be refused.
 */
export function previewIssueFields(
  p: EInvoicePreview | null
): ('template' | 'series')[] {
  const codes = p?.symbolIssues ?? [];
  return (['template', 'series'] as const).filter((f) =>
    codes.some((c) => new RegExp(f.toUpperCase()).test(String(c)))
  );
}

/**
 * The saved pair has an issue, or is read otherwise than it's stored
 * (books from before core r116 holding "ctaa" or "C26TAA"): Product/UX Q2,
 * the line shows when the form opens.
 */
export const previewOnOpen = (s: EInvoiceSettings) =>
  (s.symbolIssues ?? []).length > 0 ||
  (!!s.seriesRead && s.seriesRead !== (s.series ?? ''));

/**
 * ui r160 (words-r160): the preview in the session's words, one line:
 * how the series would be stored, then the refusal, "already saved", the
 * symbol (and next year's in December) or no symbol; then "Nothing is
 * saved yet." unless saving changes nothing. An issue code the card doesn't
 * know: the core's English words, whole. `typed` is the pair on screen.
 */
/**
 * ui r160b (Product/UX r160 S3-2): the pair is the saved one as read, though
 * stored otherwise (ctaa, or C26TAA from before core r113): saving changes
 * the stored text, not what invoices print.
 */
export function readSame(
  saved: EInvoiceSettings | null | undefined,
  p: EInvoicePreview
): boolean {
  if (!saved || p.sameAsSaved || (p.symbolIssues ?? []).length) return false;
  const read = text(saved.seriesRead);
  return (
    !!read &&
    !!p.symbol &&
    read !== text(saved.series) &&
    text(p.template) === text(saved.template) &&
    text(p.series) === read
  );
}

/** Product/UX r160 S3-2: the printed symbol stays: no change to warn of. */
export function samePrint(
  saved: EInvoiceSettings | null | undefined,
  p: EInvoicePreview
): boolean {
  return p.sameAsSaved || readSame(saved, p);
}

export function previewLine(
  p: EInvoicePreview,
  typed: { template: string | null; series: string | null },
  t: T,
  saved?: EInvoiceSettings | null
): string {
  const issues = p.symbolIssues ?? [];
  if (issues.some((i) => !REASONS.includes(i))) return p.words;
  if (readSame(saved, p))
    return [
      t('einvSettings.preview.readSame', {
        stored: text(saved!.series) ?? '',
        read: text(saved!.seriesRead) ?? '',
        symbol: p.symbol ?? '',
      }),
      t('einvSettings.preview.nothingYet'),
    ].join(' ');
  const parts: string[] = [];
  if (p.seriesStoredAs)
    parts.push(
      t(
        yearTyped(typed, p.seriesStoredAs)
          ? 'einvSettings.preview.storedAsYear'
          : 'einvSettings.preview.storedAs',
        { stored: p.seriesStoredAs }
      )
    );
  if (issues.length)
    parts.push(
      t('einvSettings.preview.refused'),
      ...issuesSaid(
        issues,
        { template: typed.template, series: typed.series },
        t
      )
    );
  else if (p.sameAsSaved)
    parts.push(
      t('einvSettings.preview.same', {
        template: p.template ?? '',
        series: p.series ?? '',
      })
    );
  else if (p.symbol)
    parts.push(
      p.symbolNext
        ? t('einvSettings.preview.symbolNext', {
            year: p.symbolYear ?? '',
            symbol: p.symbol,
            next: p.symbolNext,
          })
        : t('einvSettings.preview.symbol', {
            year: p.symbolYear ?? '',
            symbol: p.symbol,
          })
    );
  else
    parts.push(
      t(
        p.series
          ? 'einvSettings.preview.noTemplate'
          : 'einvSettings.preview.noSeries'
      )
    );
  if (!p.sameAsSaved || issues.length)
    parts.push(t('einvSettings.preview.nothingYet'));
  return parts.join(' ');
}

/** The form field a refusal is about: the first issue's. */
export function refusedField(err: unknown): 'template' | 'series' | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const first =
    Array.isArray(d.issues) && d.issues.length ? String(d.issues[0]) : '';
  const code = first || (typeof d.reason === 'string' ? d.reason : '');
  if (/TEMPLATE/.test(code)) return 'template';
  if (/SERIES/.test(code)) return 'series';
  return null;
}
