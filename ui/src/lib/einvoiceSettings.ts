/**
 * ui r158 (issue 114, agent r205; words in team/ui-dev/words-r158.md with
 * Product/UX's answer): the e-invoice template (mẫu số) and series (ký hiệu)
 * on the Settings card of a Vietnamese company. The settings' `einvoice`
 * says the stored pair, its symbol and whether e-invoicing is on; the owner
 * sets the pair with POST /api/approvals/settings `einvoice`, and the core's
 * save check (Circular 91/2026 Art. 4) decides. The card checks a pair with
 * the same rule (symbolOf) before sending, and words the core's refusal
 * codes when one comes back. Display and words only.
 */
import { ApiError } from './api';
import { symbolOf } from './einvoices';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The settings' `einvoice` (agent r205); null outside Vietnam. */
export interface EInvoiceSettings {
  template: string | null;
  series: string | null;
  /** The printed symbol, e.g. "1C26TAA"; null while the pair is incomplete. */
  symbol: string | null;
  einvoicing: 'on' | 'off';
}

/** What the owner's write did (the response's `einvoiceRequest`). */
export interface EInvoiceSettingsRequest extends EInvoiceSettings {
  changed: boolean;
  words?: string;
  auditRecord: string | null;
}

const text = (v: string | null | undefined) => v?.trim() || null;
const TEMPLATE = /^[1-9]$/;

/**
 * A pair's faults, as the form and the read part say them: the template's
 * own (one digit 1–9, checked even with no series), a series with no
 * template, the series' length, a seven-character series whose digit isn't
 * the template's. The same rule as the core's (symbolOf), plus a template
 * standing alone.
 */
export type PairFault =
  | { kind: 'template'; template: string }
  | { kind: 'templateMissing' }
  | { kind: 'seriesLength'; series: string; n: number }
  | { kind: 'templateDigit'; series: string; digit: string; template: string };

export function pairFaults(
  template: string | null | undefined,
  series: string | null | undefined
): PairFault[] {
  const tp = text(template);
  const s = text(series);
  const out: PairFault[] = [];
  if (tp && !TEMPLATE.test(tp)) out.push({ kind: 'template', template: tp });
  if (!s) return out;
  for (const i of symbolOf(tp, s).issues) {
    if (i === 'templateMissing') out.push({ kind: 'templateMissing' });
    else if (i === 'seriesLength')
      out.push({ kind: 'seriesLength', series: s, n: [...s].length });
    else if (i === 'templateDigit')
      out.push({
        kind: 'templateDigit',
        series: s,
        digit: s[0],
        template: tp ?? '',
      });
  }
  return out;
}

export function faultWords(f: PairFault, t: T): string {
  switch (f.kind) {
    case 'template':
      return t('einvSettings.fault.template', { template: f.template });
    case 'templateMissing':
      return t('einvSettings.fault.templateMissing');
    case 'seriesLength':
      return t('einvSettings.fault.seriesLength', {
        series: f.series,
        n: f.n,
      });
    case 'templateDigit':
      return t('einvSettings.fault.templateDigit', {
        series: f.series,
        digit: f.digit,
        template: f.template,
      });
  }
}

/**
 * The read part, one paragraph per line: the pair (or what's missing) with
 * its faults, then whether e-invoicing is on.
 */
export function readLines(s: EInvoiceSettings, t: T): string[] {
  const tp = text(s.template);
  const sr = text(s.series);
  const faults = pairFaults(tp, sr);
  const on = s.einvoicing === 'on';
  const said = faults
    .filter((f) => f.kind !== 'templateMissing')
    .map((f) => faultWords(f, t));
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
      ];
    return [
      [
        t('einvSettings.read.stored', { template: tp, series: sr }),
        ...said,
        t('einvSettings.read.onBroken'),
      ].join(' '),
    ];
  }
  let pair: string;
  if (!tp && !sr) pair = t('einvSettings.read.none');
  else if (!sr) pair = t('einvSettings.read.templateOnly', { template: tp! });
  else if (!tp) pair = t('einvSettings.read.seriesOnly', { series: sr });
  else if (s.symbol && !faults.length)
    pair = t('einvSettings.read.pair', {
      template: tp,
      series: sr,
      symbol: s.symbol,
    });
  else pair = t('einvSettings.read.stored', { template: tp, series: sr });
  // Product/UX r158 S4-1: the symbol said once; "on" in the same paragraph.
  const withOn = on && s.symbol && !faults.length;
  const lines = [
    [pair, ...said, ...(withOn ? [t('einvSettings.read.on')] : [])].join(' '),
  ];
  if (!on) lines.push(t('einvSettings.read.off'));
  return lines;
}

/** The pair a form would send: both fields, empty as null. */
export function formPair(template: string, series: string) {
  return { template: text(template), series: text(series) };
}

/** What the printed symbol would be for the form's pair; null if none. */
export function formSymbol(template: string, series: string): string | null {
  const p = formPair(template, series);
  if (pairFaults(p.template, p.series).length) return null;
  return symbolOf(p.template, p.series).symbol;
}

/**
 * Above Save, while e-invoicing is on (Product/UX r158 S2, from
 * einvoiceBlock.ts: a posted invoice keeps its snapshot's pair; an approved
 * draft's snapshot changes at posting, so its approval goes stale): what a
 * change means for invoices; '' when off, unchanged or not sendable.
 */
export function beforeSaveLine(
  now: EInvoiceSettings,
  template: string,
  series: string,
  t: T
): string {
  if (now.einvoicing !== 'on') return '';
  const p = formPair(template, series);
  if (pairFaults(p.template, p.series).length) return '';
  if (p.template === text(now.template) && p.series === text(now.series))
    return '';
  const next = symbolOf(p.template, p.series).symbol;
  if (!next) return t('einvSettings.onNoSymbol');
  if (next === now.symbol) return '';
  // ui r158b (Product/UX r158 S3-3): from no symbol to one, invoices held
  // for having none (tools r156) aren't released by this.
  return now.symbol
    ? t('einvSettings.onChange', { next, now: now.symbol })
    : `${t('einvSettings.onChangeFirst', { next })} ${t(
        'einvSettings.heldStay'
      )}`;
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
  const on = r.einvoicing === 'on';
  let first: string;
  if (!tp && !sr) first = t('einvSettings.saved.cleared', { id });
  else if (r.symbol)
    first = t(on ? 'einvSettings.saved.on' : 'einvSettings.saved.off', {
      template: tp ?? '',
      series: sr ?? '',
      symbol: r.symbol,
      id,
    });
  else if (!sr)
    first = t('einvSettings.saved.templateOnly', { template: tp!, id });
  else first = t('einvSettings.saved.seriesOnly', { series: sr, id });
  return on && !r.symbol ? `${first} ${t('einvSettings.onNoSymbol')}` : first;
}

const REASONS = [
  'EINVOICE_TEMPLATE_MISSING',
  'EINVOICE_TEMPLATE_INVALID',
  'EINVOICE_TEMPLATE_DIGIT',
  'EINVOICE_SERIES_LENGTH',
] as const;

/**
 * A refusal of the write in the session's words, by `details.reason` (and
 * `details.issues` when two), never the core's English; then "Nothing was
 * saved." once. `asked` is the pair sent. null: not one of these.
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
  ).filter((i): i is typeof REASONS[number] =>
    (REASONS as readonly string[]).includes(i as string)
  );
  if (!issues.length) return null;
  const tp = asked.template ?? '';
  const sr = asked.series ?? '';
  const words = issues.map((i) =>
    i === 'EINVOICE_TEMPLATE_MISSING'
      ? t('einvSettings.refused.templateMissing')
      : i === 'EINVOICE_TEMPLATE_INVALID'
      ? t('einvSettings.refused.templateInvalid', { template: tp })
      : i === 'EINVOICE_TEMPLATE_DIGIT'
      ? t('einvSettings.refused.templateDigit', {
          series: sr,
          digit: sr.slice(0, 1),
          template: tp,
        })
      : t('einvSettings.refused.seriesLength', {
          series: sr,
          n: [...sr].length,
        })
  );
  return [...words, nothing].join(' ');
}
