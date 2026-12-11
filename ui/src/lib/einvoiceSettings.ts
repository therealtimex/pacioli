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

export const TEMPLATE_MISSING = 'EINVOICE_TEMPLATE_MISSING';
export const SERIES_MISSING = 'EINVOICE_SERIES_MISSING';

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
 * after r113b): what it reads as (when the core says), what invoices print,
 * and that saving stores it without the year.
 */
function hasYearWords(s: EInvoiceSettings, t: T): string {
  const stored = text(s.series) ?? '';
  if (!s.symbol || !s.symbolYear)
    return t('einvSettings.read.hasYearPlain', { stored });
  return s.seriesRead
    ? t('einvSettings.read.hasYearRead', {
        stored,
        read: s.seriesRead,
        year: s.symbolYear,
        symbol: s.symbol,
      })
    : t('einvSettings.read.hasYear', {
        stored,
        year: s.symbolYear,
        symbol: s.symbol,
      });
}

/**
 * The read part, one paragraph per line: the pair (or what's missing) with
 * its faults, a series stored with its year, then whether e-invoicing is on.
 */
export function readLines(s: EInvoiceSettings, t: T): string[] {
  const tp = text(s.template);
  const sr = text(s.series);
  const on = s.einvoicing === 'on';
  const said = (s.symbolIssues ?? [])
    .map((c) => issueWords(c, { template: tp, series: sr }, t))
    .filter(Boolean);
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
  t: T
): string {
  if (now.einvoicing !== 'on') return '';
  const p = formPair(template, series);
  // Cleared or half-filled while on: the core refuses it and says why.
  if (!p.template || !p.series) return '';
  if (p.template === text(now.template) && p.series === text(now.series))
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
  // core r113b: both missing while on, one sentence.
  const both =
    issues.includes(TEMPLATE_MISSING) && issues.includes(SERIES_MISSING);
  const tp = asked.template ?? '';
  const sr = asked.series ?? '';
  const words = both
    ? [t('einvSettings.refused.bothMissing')]
    : issues.map((i) =>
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
          : t('einvSettings.refused.seriesLength', { series: sr })
      );
  return [...words, nothing].join(' ');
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
