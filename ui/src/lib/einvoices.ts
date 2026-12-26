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
  'held',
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
  'paid-in-points',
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
  // Still queued: the next round asks again by itself.
  'PACIOLI_NO_ANSWER',
  'PACIOLI_NOT_POSTED',
  // core r118 (issue 114, option B): queued before the hold, its signed series
  // refused by today's checks.
  'PACIOLI_SERIES_REFUSED',
  // The provider holds another sale's under its number (`otherInvoice`).
  'PACIOLI_OTHER_INVOICE',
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
  'no-answer',
  'interrupted',
  'retry',
  'held',
  'released',
  'other-invoice',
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

/** One thing compared: the books' side and the provider's (null: none). */
export interface ComparedRow {
  what: string;
  books: string | null;
  provider: string | null;
  same: boolean;
}

/**
 * The provider holds an e-invoice under this invoice's number that isn't, or
 * may not be, this sale's: an older company file was put back.
 */
export interface OtherInvoice {
  series: string;
  number: string;
  rows: ComparedRow[];
  tooLittle: boolean;
}

const COMPARED: Record<string, string> = {
  buyerTaxId: 'einv.other.taxId',
  buyerName: 'einv.col.customer',
  date: 'einv.col.date',
  currency: 'einv.other.currency',
  total: 'einv.col.total',
  vat: 'einv.other.vat',
  lines: 'einv.other.lines',
  adjusts: 'einv.other.adjusts',
};
export const comparedKey = (what: string) => COMPARED[what] ?? null;

/** One side as people read it; `money` and `date` are the page's formats. */
export function comparedWords(
  { what }: ComparedRow,
  said: string | null,
  money: (v: string) => string,
  date: (v: string) => string
): string {
  if (!said) return '—';
  if (what === 'date') return date(said);
  if (what === 'total' || what === 'vat') return money(said);
  if (what === 'lines')
    return said.replace(/: (-?\d[\d.]*)$/gm, (_, v: string) => `: ${money(v)}`);
  return said;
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
      /**
       * tools r148/r149, core r113b (read by ui r158b; the browser keeps no
       * symbol rule): what an invoice dated the company's today prints, its
       * year, the pair's faults (`templateMissing`, `template`,
       * `templateDigit`, `seriesLength`) and the server's words for them.
       */
      symbol?: string | null;
      symbolYear?: number | null;
      symbolIssues?: string[];
      symbolIssueText?: string;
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
  /**
   * ui r158b (asked of tools-dev for Product/UX r158a S3-2 and words-r156c;
   * names to confirm): on a no-symbol hold, the template and series it was
   * approved with; for seriesYear the year the series names; and the symbol
   * a new one dated the invoice's date prints under Settings as they are
   * now. Each is said only when present.
   */
  heldTemplate?: string | null;
  heldSeries?: string | null;
  heldSeriesYear?: number | null;
  /**
   * core r118: the symbol the approval signed, when it signed one (a held
   * one's: today's checks refuse its series); else null.
   */
  heldSymbol?: string | null;
  nextSymbol?: string | null;
  issue: EInvoiceIssue | null;
  /** Absent from older servers. */
  otherInvoice?: OtherInvoice | null;
}

/** `?invoice=`: one invoice. */
export type EInvoiceOne = {
  einvoicing: EInvoicing;
  stopped?: Stopped | null;
} & EInvoiceEntry;

/** Nothing more is sent from this company file, because of these invoices. */
export interface Stopped {
  invoices: string[];
}

/** The list. */
export interface EInvoiceList {
  einvoicing: EInvoicing;
  stopped?: Stopped | null;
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
const HELD_FAULTS = [
  'template',
  'templateDigit',
  'seriesLength',
  // core r116c: the series' letters.
  'seriesFirst',
  'seriesKind',
  'seriesLetters',
] as const;
/** Every no-symbol issue code the page words (ui r158b adds seriesYear). */
const HELD_KNOWN: readonly string[] = [
  ...HELD_FAULTS,
  'templateMissing',
  'seriesMissing',
  'seriesYear',
];

type HeldEntry = Pick<EInvoiceEntry, 'kind' | 'symbolIssues'> & {
  /** `?invoice=` answers Settings' pair as it is now (ui r158c). */
  einvoicing?: EInvoicing;
} & Partial<
    Pick<
      EInvoiceEntry,
      | 'reasonText'
      | 'date'
      | 'heldTemplate'
      | 'heldSeries'
      | 'heldSeriesYear'
      | 'heldSymbol'
      | 'nextSymbol'
    >
  >;

/** How a no-symbol hold is worded (ui r158b): null, the server's words. */
export function noSymbolCase(
  e: Pick<EInvoiceEntry, 'symbolIssues'>
): 'both' | 'series' | 'template' | 'pair' | 'seriesYear' | 'plain' | null {
  const issues = e.symbolIssues ?? [];
  if (issues.some((i) => !HELD_KNOWN.includes(i))) return null;
  const noSeries = issues.includes('seriesMissing');
  const noTemplate = issues.includes('templateMissing');
  if (noSeries && noTemplate) return 'both';
  if (noSeries) return 'series';
  if (noTemplate) return 'template';
  if (HELD_FAULTS.some((f) => issues.includes(f))) return 'pair';
  if (issues.includes('seriesYear')) return 'seriesYear';
  return 'plain';
}

/**
 * Whether the way out has a Settings step (the owner's link to the card,
 * Product/UX r158a S3-3): not for seriesYear (the series is now kept
 * without its year) nor for words the page doesn't have.
 */
export const noSymbolSettingsStep = (
  e: Pick<EInvoiceEntry, 'symbolIssues'> & { einvoicing?: EInvoicing }
) =>
  ['both', 'series', 'template', 'pair'].includes(noSymbolCase(e) ?? '') &&
  !settingsSymbolNow(e);

/**
 * ui r158c (Product/UX r158b S3): Settings' pair as it is now makes a
 * symbol (the view's `einvoicing`), so the held invoice's way out needs no
 * Settings step; null when it makes none or the entry doesn't say.
 */
export function settingsSymbolNow(e: {
  einvoicing?: EInvoicing;
}): { symbol: string; year: number } | null {
  const s = e.einvoicing;
  return s && s.on && s.symbol && s.symbolYear
    ? { symbol: s.symbol, year: s.symbolYear }
    : null;
}

/**
 * ui r158a (tools r156, Product/UX r158 S2, words-r156), r158b (Product/UX
 * r158a S3s/S4, words-r156c S2): an invoice approved with a template and
 * series that make no symbol is never sent. In the session's words from
 * `symbolIssues`: what was missing or wrong when it was approved (the signed
 * pair named when the entry carries it), that setting the pair now doesn't
 * change it, how the sale is issued (Settings, then this one cancelled and a
 * new one drafted, both for the owner's approval; for a credit note, its
 * invoice's e-invoice stays issued), and that invoices approved but not
 * posted yet go stale when the pair changes. seriesYear (signed with a
 * series naming another year): no Settings step, no stale sentence. An
 * issue code the page doesn't know: the server's reasonText.
 */
export function noSymbolWords(
  e: HeldEntry,
  t: (key: string, params?: Record<string, string>) => string
): string {
  return heldWords(e, t, t('einv.noSymbol.inSettings'));
}

/** Marks where "in Settings" goes, to split the words around the link. */
const LINK = '\u0001';

/**
 * ui r158b (Product/UX words-r158b S4-2): the words around "in Settings" in
 * the way out, so the owner's "in Settings" is the link to the e-invoice
 * card; null when the way out has no Settings step. Read with a space
 * between each part, they are the words.
 */
export function noSymbolLinkParts(
  e: HeldEntry,
  t: (key: string, params?: Record<string, string>) => string
): { before: string; link: string; after: string } | null {
  if (!noSymbolSettingsStep(e)) return null;
  const parts = heldWords(e, t, LINK).split(LINK);
  if (parts.length !== 2) return null;
  // The punctuation right after "in Settings" goes with the link, so the
  // page puts a real space on each side (testDesign: no text glued to it).
  const glued = /^\S*/.exec(parts[1])?.[0] ?? '';
  return {
    before: parts[0].trimEnd(),
    link: t('einv.noSymbol.inSettings') + glued,
    after: parts[1].slice(glued.length).trimStart(),
  };
}

function heldWords(
  e: HeldEntry,
  t: (key: string, params?: Record<string, string>) => string,
  settings: string
): string {
  const c = noSymbolCase(e);
  if (c === null) return e.reasonText ?? t('einv.reason.no-symbol');
  if (c === 'plain') return t('einv.reason.no-symbol');
  const credit = e.kind === 'adjusting';
  const redo = t(
    credit ? 'einv.noSymbol.redoCreditNote' : 'einv.noSymbol.redo'
  );
  const rule = t('einv.noSymbol.rule');
  if (c === 'seriesYear') {
    const year = e.date?.slice(0, 4) ?? '';
    const head =
      e.heldSeries && e.heldSeriesYear && year
        ? t('einv.noSymbol.seriesYear', {
            series: e.heldSeries,
            named: String(e.heldSeriesYear),
            year,
            rule,
          })
        : t('einv.noSymbol.seriesYearPlain', { rule });
    const next =
      e.nextSymbol && year
        ? [
            t(credit ? 'einv.noSymbol.nextCreditNote' : 'einv.noSymbol.next', {
              symbol: e.nextSymbol,
              year,
            }),
          ]
        : [];
    return [head, t('einv.noSymbol.wayOutNoSettings', { redo }), ...next].join(
      ' '
    );
  }
  const issues = e.symbolIssues ?? [];
  const faults = HELD_FAULTS.filter((f) => issues.includes(f))
    .map((f) => t(`einv.noSymbol.fault.${f}`))
    .join('; ');
  // ui r164 (Product/UX r118 S3): approved with a symbol that today's
  // checks refuse: said as the symbol it was approved with, as reasonText.
  const head =
    c === 'pair' && e.heldSymbol
      ? t('einv.noSymbol.pairSigned', { symbol: e.heldSymbol, faults })
      : c === 'pair'
      ? e.heldTemplate && e.heldSeries
        ? t('einv.noSymbol.pairNamed', {
            template: e.heldTemplate,
            series: e.heldSeries,
            rule,
            faults,
          })
        : t('einv.noSymbol.pair', { rule, faults })
      : t(`einv.noSymbol.${c}`, { rule });
  // ui r158c (Product/UX r158b S3): Settings already makes a symbol, so
  // say so and leave out the Settings step (and the stale sentence: nothing
  // in Settings is to change).
  const now = settingsSymbolNow(e);
  if (now)
    return [
      // ui r185 (Product/UX r158c S4, words-r185 W6): the series is set by
      // now, so its sentence is in the past tense.
      c === 'series' ? t('einv.noSymbol.seriesSince', { rule }) : head,
      t(`einv.noSymbol.now.${c}`, {
        year: String(now.year),
        symbol: now.symbol,
      }),
      t('einv.noSymbol.wayOutNoSettings', { redo }),
    ].join(' ');
  const wayOut = t('einv.noSymbol.wayOut', {
    fix: t(`einv.noSymbol.fix.${c}`),
    settings,
    redo,
  });
  return [head, wayOut, t('einv.noSymbol.stale')].join(' ');
}

/**
 * ui r146: why an invoice isn't issued, in the session's words. A credit
 * note (`kind` adjusting) has its own words where its reason means
 * something else for it (not-signed: the server's reasonText for a credit
 * note); a reason the page doesn't know reads as the server's reasonText.
 */
export function reasonWords(
  e: Pick<EInvoiceEntry, 'reason' | 'reasonText'> & HeldEntry,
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
    case 'held':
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

/** The owner retries a refused, unknown or held one (the route's rule). */
export const retryable = (s: unknown) =>
  s === 'refused' || s === 'unknown' || s === 'held';

/**
 * The pair faults the page words (tools r149/r150; Circular 91/2026 Art. 4,
 * as core r113 keeps the series without its year). ui r158b: the browser no
 * longer judges a pair; it words the server's `symbolIssues`, and a fault
 * not listed here reads as the server's `symbolIssueText`.
 */
export type SymbolIssue =
  | 'templateMissing'
  | 'template'
  | 'templateDigit'
  | 'seriesLength'
  | 'seriesFirst'
  | 'seriesKind'
  | 'seriesLetters';
export const SYMBOL_ISSUES: readonly SymbolIssue[] = [
  'templateMissing',
  'template',
  'templateDigit',
  'seriesLength',
  // core r116c (words-r116c): the series' letters, the series quoted.
  'seriesFirst',
  'seriesKind',
  'seriesLetters',
];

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
