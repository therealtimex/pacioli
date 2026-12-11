/**
 * issue 114 (task 114p, round 4): Vietnam's e-invoices, as the view
 * `GET /api/view/einvoices` (agent-tools get_einvoice_status) gives them.
 * The states, the reasons an invoice isn't issued, the codes Pacioli
 * itself writes on a refusal, and the record's events, each with its words
 * (locales `einv.*`). Read-only: the page never sends or queues, except the
 * owner's retry (`POST /api/einvoices/:invoice/retry`).
 */
import type { DocumentTone } from './statusTone';

export const EINVOICE_STATES = [
  'issued',
  'awaiting-code',
  'queued',
  'sending',
  'refused',
  'unknown',
  'not-queued-yet',
  'not-issued',
] as const;
export type EInvoiceState = typeof EINVOICE_STATES[number];

export const EINVOICE_REASONS = [
  'einvoicing-off',
  'draft',
  'cancelled',
  'no-date',
  'before-einvoice-from',
  'till-sale',
  'has-series',
  'not-signed',
  'no-symbol',
  'original-not-issued-here',
  'original-pending',
  'original-refused',
] as const;
export type EInvoiceReason = typeof EINVOICE_REASONS[number];

/** The codes Pacioli writes itself when nothing was sent (with words). */
export const PACIOLI_CODES = [
  'PACIOLI_NO_PROVIDER',
  'PACIOLI_NO_CREDENTIALS',
  'PACIOLI_NOT_POSTED',
] as const;

/** The record's events (issues.ts `update`), each with words. */
export const EINVOICE_EVENTS = [
  'queued',
  'sending',
  'looking-up',
  'issued',
  'awaiting-code',
  'authority-code',
  'refused',
  'unknown',
  'not-found',
  'not-sent',
  'interrupted',
  'retry',
] as const;

export interface EInvoiceEvent {
  at: string;
  event: string;
  detail?: Record<string, unknown>;
}

export interface EInvoiceIssue {
  name: string;
  kind: string;
  provider: string;
  clientRef: string;
  status: string;
  attempts: number;
  series: string | null;
  number: string | null;
  issuedAt: string | null;
  lookupCode: string | null;
  authorityCode: string | null;
  providerRef: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  events: EInvoiceEvent[];
}

export type EInvoicing =
  | { on: false }
  | {
      on: true;
      provider: string;
      /** tools r149: the provider's name (absent from older servers). */
      providerName?: string;
      providerInstalled: boolean;
      environment: string;
      template: string | null;
      series: string | null;
      from: string;
    };

/**
 * tools r138: an original's posted credit notes (its adjusting e-invoices),
 * as the view lists them.
 */
export interface EInvoiceAdjustment {
  creditNote: string;
  date: string | null;
  state: EInvoiceState | string;
  series: string | null;
  number: string | null;
  total: string;
}

export interface EInvoiceEntry {
  invoice: string;
  /**
   * tools r138/r139 (round 6a): `original`, or `adjusting` for a credit
   * note (its adjusting e-invoice, for the invoice it `adjusts`). Optional:
   * an older server leaves them out.
   */
  kind?: 'original' | 'adjusting' | string;
  adjusts?: string | null;
  /** Cancelled in the books (a refused one then cancelled stays refused). */
  invoiceCancelled?: boolean;
  /** An adjusting one queued behind its original (the original's name). */
  waitingFor?: string | null;
  /** An original's posted credit notes. */
  adjustments?: EInvoiceAdjustment[];
  date: string | null;
  party: string | null;
  grandTotal: string;
  currency: string | null;
  state: EInvoiceState | string;
  reason: EInvoiceReason | string | null;
  reasonText: string | null;
  /**
   * tools r156 (ui r158a): with reason `no-symbol`, why the template and
   * series it was approved with make no symbol: `templateMissing`,
   * `seriesMissing`, `template`, `templateDigit`, `seriesLength`.
   */
  symbolIssues?: string[];
  issue: EInvoiceIssue | null;
}

/** `?invoice=`: one invoice. */
export type EInvoiceOne = { einvoicing: EInvoicing } & EInvoiceEntry;

/** The list. */
export interface EInvoiceList {
  einvoicing: EInvoicing;
  counts?: Record<string, number>;
  total?: number;
  truncated?: boolean;
  invoices?: EInvoiceEntry[];
}

const known = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

export const isEInvoiceState = (v: unknown): v is EInvoiceState =>
  known(EINVOICE_STATES, v);

/** A state's word key; one the page doesn't know: null (shown as given). */
export const stateKey = (s: unknown) =>
  isEInvoiceState(s) ? `einv.state.${s}` : null;
/** What a state means for the owner, a sentence. */
export const stateHelpKey = (s: unknown) =>
  isEInvoiceState(s) ? `einv.stateHelp.${s}` : null;
export const reasonKey = (r: unknown) =>
  known(EINVOICE_REASONS, r) ? `einv.reason.${r}` : null;
export const codeKey = (c: unknown) =>
  known(PACIOLI_CODES, c) ? `einv.code.${c}` : null;
export const eventKey = (e: unknown) =>
  known(EINVOICE_EVENTS, e) ? `einv.event.${e}` : null;

/**
 * task 114p v2 (Product/UX S3 8): a state's word key for this entry. A
 * draft is "Not issued yet", not "Not issued": once posted, it's issued.
 */
export function entryStateKey(e: Pick<EInvoiceEntry, 'state' | 'reason'>) {
  if (e.state === 'not-issued' && e.reason === 'draft')
    return 'einv.state.notYet';
  return stateKey(e.state);
}

/** Pacioli's own code: nothing was sent to the provider. */
export const isOwnCode = (c: unknown) => codeKey(c) !== null;

/**
 * task 114p v2 (Product/UX S3 6, verifier note 2): why an e-invoice's
 * outcome isn't known, in words by cause; the server's own text is shown
 * small under them. Read from the worker's messages (issues.ts).
 */
export const UNKNOWN_CAUSES = [
  'timeout',
  'unreachable',
  'interrupted',
  'lookupNone',
  'oddAnswer',
  'unclear',
] as const;
export function unknownCauseKey(message: string | null | undefined): string {
  const m = String(message ?? '');
  const cause: typeof UNKNOWN_CAUSES[number] = /^timeout\b/i.test(m)
    ? 'timeout'
    : /server stopped/i.test(m)
    ? 'interrupted'
    : /lookup found none/i.test(m)
    ? 'lookupNone'
    : /neither issued nor refused/i.test(m)
    ? 'oddAnswer'
    : /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|EHOSTUNREACH|ETIMEDOUT|connect|socket|network/i.test(
        m
      )
    ? 'unreachable'
    : 'unclear';
  return `einv.unknownCause.${cause}`;
}

/** tools r156's faults of a signed pair that the page words (ui r158a). */
const HELD_FAULTS = ['template', 'templateDigit', 'seriesLength'] as const;

/**
 * ui r158a (tools r156, Product/UX r158 S2, words-r156): an invoice approved
 * with a template and series that make no symbol is never sent. In the
 * session's words from `symbolIssues`: what was missing or wrong when it was
 * approved, that setting the pair now doesn't change it, what the owner does
 * (Settings, then cancel and draft a new one in its place; for a credit
 * note, its invoice's e-invoice stays issued), and that anything approved
 * but not posted yet goes stale when the pair changes.
 */
export function noSymbolWords(
  e: Pick<EInvoiceEntry, 'kind' | 'symbolIssues'>,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const issues = e.symbolIssues ?? [];
  const noSeries = issues.includes('seriesMissing');
  const noTemplate = issues.includes('templateMissing');
  const faults = HELD_FAULTS.filter((f) => issues.includes(f));
  const head =
    noSeries && noTemplate
      ? t('einv.noSymbol.both')
      : noSeries
      ? t('einv.noSymbol.series')
      : noTemplate
      ? t('einv.noSymbol.template')
      : faults.length
      ? t('einv.noSymbol.pair', {
          faults: faults.map((f) => t(`einv.noSymbol.fault.${f}`)).join('; '),
        })
      : t('einv.reason.no-symbol');
  const redo = t(
    e.kind === 'adjusting'
      ? 'einv.noSymbol.redoCreditNote'
      : 'einv.noSymbol.redo'
  );
  return [head, redo, t('einv.noSymbol.stale')].join(' ');
}

/**
 * ui r146: why an invoice isn't issued, in the session's words. A credit
 * note (`kind` adjusting) has its own words where its reason means
 * something else for it (not-signed: the server's reasonText for a credit
 * note); a reason the page doesn't know reads as the server's reasonText.
 */
export function reasonWords(
  e: Pick<EInvoiceEntry, 'reason' | 'reasonText' | 'kind' | 'symbolIssues'>,
  t: (key: string, params?: Record<string, string>) => string
): string {
  if (!e.reason) return '';
  if (e.reason === 'no-symbol') return noSymbolWords(e, t);
  if (e.kind === 'adjusting') {
    const own = `einv.reasonAdjusting.${e.reason}`;
    const w = t(own);
    if (w !== own) return w;
  }
  const k = reasonKey(e.reason);
  return k ? t(k) : e.reasonText ?? e.reason;
}

/**
 * ui r146 (Product/UX 114p v2 S3-2, verifier S4-3): the names of this
 * company's two secrets for the provider's account, as the server reads
 * them (agent-tools einvoice/registry.ts credentialEnvNames): its id in
 * capitals, anything but letters and digits as `_`.
 */
export function credentialNames(companyId: string | null | undefined): {
  user: string;
  password: string;
} {
  const key = (companyId || 'main').toUpperCase().replace(/[^A-Z0-9]/g, '_');
  return {
    user: `PACIOLI_EINVOICE_${key}_USER`,
    password: `PACIOLI_EINVOICE_${key}_PASSWORD`,
  };
}

/**
 * ui r146 (Product/UX 114p v2 S3-1): after a retry the page reads again
 * while the e-invoice is queued or being sent, at these delays (ms) after
 * the retry, then stops and says to reload.
 */
export const RETRY_REREADS_MS = [3000, 10000, 30000];
/** Still queued or being sent after a retry: the page reads again. */
export const stillGoing = (s: unknown) => s === 'queued' || s === 'sending';

/**
 * task 114p v2 (Product/UX S3 3): after the owner tries again, what the
 * page read back, in words: issued, refused again, still no answer,
 * queued, being sent (it reads again) or, once it has stopped reading,
 * still being sent (reload).
 */
export function retriedKey(state: unknown): string {
  switch (state) {
    case 'sending':
      return 'einv.retry.done.sending';
    case 'still':
      return 'einv.retry.done.still';
    case 'issued':
    case 'awaiting-code':
      return 'einv.retry.done.issued';
    case 'refused':
      return 'einv.retry.done.refused';
    case 'unknown':
      return 'einv.retry.done.unknown';
    default:
      return 'einv.retry.done.queued';
  }
}

/**
 * The states the list's filter offers: not `not-issued`, which the view
 * never lists (its list holds records and posted invoices waiting).
 */
export const LIST_STATES = EINVOICE_STATES.filter((s) => s !== 'not-issued');

/** A state's colour: issued success, refused danger, waiting warning. */
export function einvoiceTone(s: unknown): DocumentTone | 'warning' {
  switch (s) {
    case 'issued':
      return 'success';
    case 'refused':
      return 'danger';
    case 'unknown':
    case 'awaiting-code':
      return 'warning';
    case 'queued':
    case 'sending':
    case 'not-queued-yet':
      return 'info';
    default:
      return 'outline';
  }
}

/** The owner retries a refused or unknown one (the route's rule). */
export const retryable = (s: unknown) => s === 'refused' || s === 'unknown';

/**
 * tools r148 (issue 114, from core r102), r149 (Product/UX r148 S3-2), r150
 * (Product/UX r149 S4s, verifier-2 r149 S3-1): Circular 91/2026 Art. 4: the
 * template symbol (ký hiệu mẫu số) is one digit, 1–9, the invoice symbol
 * (ký hiệu) six characters, printed together ("1" and "C26TAA": 1C26TAA).
 * A series stored with its own template in front ("1C26TAA" beside
 * template "1") is the two joined: its own part is the last six, so the
 * template is never shown twice. A pair that breaks the rule has no
 * symbol, and says why (`issues`, the template's then the series'; `issue`
 * the first): `templateMissing` (none set), `template` (not one digit),
 * `templateDigit` (seven characters beginning with another digit: template
 * "2", series "1C26TAA"), `seriesLength` (not six characters). The
 * server's agent-tools/einvoice/request.ts (`einvoiceSymbolOf`) has the
 * same rule; the UI imports nothing from agent-tools, and one table of
 * cases (agent-tools/tests/einvoiceSymbolCases.ts) is run against both.
 */
export type SymbolIssue =
  | 'templateMissing'
  | 'template'
  | 'templateDigit'
  | 'seriesLength';
export const SYMBOL_ISSUES: readonly SymbolIssue[] = [
  'templateMissing',
  'template',
  'templateDigit',
  'seriesLength',
];

export function symbolOf(
  template: string | null | undefined,
  series: string | null | undefined
): {
  series: string | null;
  symbol: string | null;
  issue: SymbolIssue | null;
  issues: SymbolIssue[];
} {
  const s = series?.trim() ?? '';
  if (!s) return { series: null, symbol: null, issue: null, issues: [] };
  const t = template?.trim() ?? '';
  const issues: SymbolIssue[] = [];
  if (!t) issues.push('templateMissing');
  else if (!/^[1-9]$/.test(t)) issues.push('template');
  const joined = s.length === 7 && /^[1-9]$/.test(s[0]);
  if (joined) {
    if (!issues.length && s[0] !== t) issues.push('templateDigit');
  } else if (s.length !== 6) issues.push('seriesLength');
  if (issues.length)
    return { series: s, symbol: null, issue: issues[0], issues };
  return joined
    ? { series: s.slice(1), symbol: s, issue: null, issues }
    : { series: s, symbol: `${t}${s}`, issue: null, issues };
}

/** The series' own six characters (as stored when the pair breaks Art. 4). */
export const seriesPart = (
  template: string | null | undefined,
  series: string | null | undefined
) => symbolOf(template, series).series;

/** The symbol as the invoice prints it; null when the pair breaks Art. 4. */
export const einvoiceSymbol = (
  template: string | null | undefined,
  series: string | null | undefined
) => symbolOf(template, series).symbol;

/** Issued with its number (series and number, or awaiting the code). */
export const hasNumber = (e: EInvoiceEntry) =>
  !!e.issue && !!(e.issue.series || e.issue.number);

/** The counts shown: every state with at least one, in the states' order. */
export function countsShown(
  counts: Record<string, number> | undefined
): { state: EInvoiceState; count: number }[] {
  if (!counts) return [];
  return EINVOICE_STATES.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({
    state: s,
    count: counts[s],
  }));
}

/** The address's filters, as the view takes them (an odd value: unset). */
export function filtersOf(query: Record<string, unknown>): {
  state: EInvoiceState | null;
  from: string | null;
  to: string | null;
} {
  const one = (v: unknown) =>
    typeof v === 'string' ? v : Array.isArray(v) ? v[0] : null;
  const date = (v: unknown) => {
    const s = one(v);
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  };
  const st = one(query.state);
  return {
    state: isEInvoiceState(st) ? st : null,
    from: date(query.from),
    to: date(query.to),
  };
}

/** The view's `limit` (its default). */
export const EINVOICE_LIMIT = 200;
