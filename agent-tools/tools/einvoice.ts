/**
 * Pacioli (#114 round 3, lead tools-task r132; plan-114 §6): reading
 * Vietnamese e-invoices. Both tools are read-only: they never send, queue or
 * change anything, and never show the provider's account.
 *
 * - `get_einvoice_status`: one sales invoice, or a list, with where each
 *   stands: issued (series, number, lookup code, the tax authority's code),
 *   awaiting the code, queued, sending, refused (the provider's reason),
 *   unknown, not queued yet (the next sweep takes it), or not issued and why
 *   (whyNotIssued: the sweep's own rule). Round 6a (contract-114-6a §6): a
 *   credit note is a row like an invoice, `kind: 'adjusting'` with `adjusts`;
 *   an original lists its `adjustments`. tools r138 (task 114p's two gaps):
 *   the list also holds posted invoices from einvoiceFrom that won't be
 *   issued (`not-issued`, with the reason), and every row says whether its
 *   invoice is cancelled in the books (`invoiceCancelled`).
 * - `preview_einvoice`: the request as it would be sent for one sales
 *   invoice, a draft or a posted one. When the invoice has a record, the
 *   request stored with it (what was or will be sent) and its SHA-256.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { createHash } from 'crypto';
import type { IssueRequest } from '../einvoice/provider';
import { SymbolIssue, symbolIssueSentences } from 'models/einvoice/symbol';
import { signedPairOf } from '../einvoice/adjusting';
import {
  byDateThenName,
  HeldIssue,
  heldIssuesOf,
  refusedSettingsSeries,
  IssueRecord,
  listIssues,
  otherInvoiceOf,
  stoppedBy,
  NotIssuedReason,
  originalStates,
  sweepFields,
  whyNotIssued,
} from '../einvoice/issues';
import { providerById, providerName } from '../einvoice/registry';
import {
  SignedSeriesFault,
  signedSeriesFaults,
} from '../einvoice/signedSeries';
import {
  adjustingRequest,
  einvoiceSettings,
  EInvoiceSettings,
  originalRequest,
  symbolIssueText,
} from '../einvoice/request';
import { companyToday } from 'models/companyTimeZone';
import { einvoiceSymbolFor } from 'models/einvoice/symbol';
import { AgentToolError } from '../errors';
import { moneyToString, toMoney } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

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

const REASON_TEXT: Record<NotIssuedReason, string> = {
  'einvoicing-off':
    'E-invoicing is off for this company (no einvoiceFrom or provider set).',
  draft: 'A draft: only a posted (approved) invoice is issued.',
  cancelled: 'Cancelled.',
  'no-date': 'The invoice has no date.',
  'before-einvoice-from': 'Dated before the day e-invoicing starts.',
  'till-sale': 'A till sale: not issued in this version.',
  'has-series':
    'It has an e-invoice series or number already (issued elsewhere, e.g. imported).',
  'paid-in-points':
    "Partly paid with loyalty points (or the credit note of such a sale): whether the points lower the e-invoice's total is a question for an accountant, so Pacioli doesn't issue it. Issue it in the provider's software, as the accountant advises.",
  'not-signed':
    "Its approval signed no e-invoice (posted before e-invoicing covered it): Pacioli doesn't issue it. Issue it in the provider's software.",
  'no-symbol':
    'Not issued: when it was approved, its e-invoice template and series made no symbol (Circular 91/2026 Art. 4).',
  'original-not-issued-here':
    "A credit note whose original has no e-invoice from Pacioli (posted before e-invoicing, imported, or issued elsewhere): Pacioli doesn't issue its adjusting e-invoice. Issue it in the provider's software.",
  'original-pending':
    "A credit note posted while its original's e-invoice was still being issued (before Pacioli issued adjusting e-invoices): its approval signed no adjusting e-invoice. Issue it in the provider's software.",
  'original-refused':
    "A credit note posted while the provider had refused its original's e-invoice (before Pacioli issued adjusting e-invoices): there's nothing to adjust. Cancel the credit note, have the original issued (the owner's retry), then draft the credit note again.",
};

const SYMBOL_RULE =
  'Circular 91/2026 Art. 4: a one-digit template, then the series with each invoice’s year, such as 1 and CTAA: 1C27TAA in 2027';

/**
 * tools r156 (Product/UX r158 S2, their cases 1–4 and 6; words-r156 S3s):
 * why an invoice approved with no symbol isn't issued, that setting the pair
 * now doesn't change it, what the owner does in order (a cancelled invoice is
 * never posted again: a new one is drafted in its place), and that approved
 * invoices not yet posted go stale when the pair changes. A credit note: its
 * invoice's e-invoice stays issued; a new credit note is drafted against it.
 */
export function noSymbolText(
  snapshot: unknown,
  issues: HeldIssue[],
  creditNote: boolean,
  date: unknown = null,
  now: { template: string | null; series: string | null } | null = null
): string {
  const pair = signedPairOf(snapshot);
  const doc = creditNote ? 'credit note' : 'invoice';
  // tools r156c (Product/UX r156b S3): the owner approves both steps.
  const redo = creditNote
    ? `then this credit note is cancelled (nothing was issued; its invoice's e-invoice stays issued) and a new credit note is drafted against the invoice, both for the owner's approval`
    : `then this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner's approval`;
  if (pair && typeof pair.symbol === 'string') {
    // core r118 (#114 option B; words-r118, Product/UX's S4s): signed
    // before core r116c with a series today's checks refuse. core's
    // sentences quote the series as it sits in the symbol (X26TAA: the
    // template dropped); no stale sentence (nothing in
    // Settings caused this). Settings still holding a refused series: the
    // owner corrects it first, or the new one is refused too.
    const still = refusedSettingsSeries(now);
    const next =
      now && !still
        ? einvoiceSymbolFor(now.template, now.series, date as string | null)
            .symbol
        : null;
    const nextDoc = creditNote ? 'the new credit note' : 'the new one';
    const how = still
      ? `the owner corrects the series in Settings first (it is still ${still} there); ${redo}`
      : `${redo.replace(/^then /, '')}${
          next ? `; ${nextDoc}'s symbol comes from Settings: ${next}` : ''
        }`;
    return `Not issued: this ${doc} was approved with the symbol ${
      pair.symbol
    }, and today's checks refuse its series. ${symbolIssueSentences(
      issues.filter((i): i is SymbolIssue => i !== 'seriesYear'),
      pair.symbol
    )} It won't be sent with that symbol. To issue it: ${how}.`;
  }
  if (issues.includes('seriesYear')) {
    // tools r156c (core's Product/UX S4-3): approved before core r113 with
    // a series naming another year; the series is kept yearless now, so
    // nothing in Settings changes and nothing goes stale.
    const built = einvoiceSymbolFor(
      pair?.template,
      pair?.series,
      (date as string | Date | null | undefined) ?? null
    );
    const series = pair?.series ?? '';
    // Product/UX words-r156c S4 case: the new one's symbol is Settings' as
    // they are now, for a date in the invoice's year.
    const next = now
      ? einvoiceSymbolFor(now.template, now.series, date as string | null)
          .symbol
      : null;
    const nextDoc = creditNote ? 'the new credit note' : 'the new one';
    return `Not issued: when this ${doc} was approved, its series was ${series}, which names ${
      built.namedYear ?? ''
    }, but the ${doc} is dated in ${
      built.year ?? ''
    }, so it has no symbol for its own year (${SYMBOL_RULE}). Nothing in Settings needs changing: the series is now kept without its year. To issue it: ${redo.replace(
      /^then /,
      ''
    )}${
      next
        ? `; ${nextDoc}'s symbol comes from Settings: ${next} for a date in ${
            built.year ?? ''
          }`
        : ''
    }.`;
  }
  const noSeries = issues.includes('seriesMissing');
  const noTemplate = issues.includes('templateMissing');
  const missing =
    noSeries && noTemplate
      ? {
          what: 'no template (mẫu số) or series (ký hiệu) was',
          it: 'them',
          set: 'sets both',
          without: 'them',
        }
      : noSeries
      ? {
          what: 'no series (ký hiệu) was',
          it: 'the series',
          set: 'sets the series',
          without: 'one',
        }
      : noTemplate
      ? {
          what: 'no template (mẫu số) was',
          it: 'the template',
          set: 'sets the template',
          without: 'one',
        }
      : null;
  const head = missing
    ? `Not issued: when this ${doc} was approved, ${missing.what} set, so it has no symbol (${SYMBOL_RULE}). Setting ${missing.it} now doesn't change this ${doc}: it was approved without ${missing.without}. To issue it: the owner ${missing.set} in Settings; ${redo}.`
    : `Not issued: when this ${doc} was approved, the template was ${
        pair?.template ?? ''
      } and the series ${
        pair?.series ?? ''
      }, which make no symbol. ${symbolIssueSentences(
        issues as SymbolIssue[],
        pair?.series
      )} Changing them now doesn't change this ${doc}: it was approved with them. To issue it: the owner corrects them in Settings; ${redo}.`;
  return `${head} Invoices approved but not posted yet go stale when the template or series changes, and need approving again.`;
}

/** A credit note's `not-signed`: posted before 6a. */
const CREDIT_NOTE_NOT_SIGNED =
  "A credit note posted before Pacioli issued adjusting e-invoices: its approval signed none. Issue it in the provider's software.";

/** The invoice fields read: the sweep's (its snapshot while on), and more. */
const invoiceFields = (settings: EInvoiceSettings | null) => [
  ...sweepFields(settings),
  'party',
  'grandTotal',
  'currency',
];

/** The reasons that keep an invoice off the list: not an e-invoice question. */
const UNLISTED: (NotIssuedReason | null)[] = [
  'einvoicing-off',
  'draft',
  'cancelled',
  'no-date',
  'before-einvoice-from',
];

/** tools r149: the symbol, or why there is none (Product/UX r148 S3-2). */
// core r113b: through the one builder, for an invoice dated the company's
// today (`today`): the series is kept without its year (1 and CTAA print
// 1C26TAA in 2026), with that year (`symbolYear`).
function symbolView(
  template: string | null,
  series: string | null,
  today: string
) {
  const { symbol, issue, issues, year } = einvoiceSymbolFor(
    template,
    series,
    today
  );
  const text = symbolIssueText(issues, series);
  return {
    symbol,
    symbolYear: symbol ? year : null,
    symbolIssue: issue,
    symbolIssues: issues,
    ...(text ? { symbolIssueText: text } : {}),
  };
}

/** The company's e-invoice settings as shown: never the account. */
function settingsView(settings: EInvoiceSettings | null, today: string) {
  return settings
    ? {
        on: true,
        provider: settings.provider,
        // tools r149 (Product/UX r148 S4): its name, not only its id.
        providerName: providerName(settings.provider),
        providerInstalled: !!providerById(settings.provider),
        environment: settings.environment,
        template: settings.template,
        series: settings.series,
        // tools r148 (issue 114): the symbol as printed (Circular 91/2026),
        // never the template twice. r149: none for a pair that
        // breaks the rule, with why.
        ...symbolView(settings.template, settings.series, today),
        from: settings.from,
      }
    : { on: false };
}

function issueView(r: IssueRecord) {
  return {
    name: r.name,
    kind: r.kind,
    adjusts: r.adjusts,
    provider: r.provider,
    clientRef: r.clientRef,
    status: r.status,
    attempts: r.attempts,
    series: r.series,
    number: r.number,
    issuedAt: r.issuedAt,
    lookupCode: r.lookupCode,
    authorityCode: r.authorityCode,
    providerRef: r.providerRef,
    errorCode: r.errorCode,
    errorMessage: r.errorMessage,
    events: r.events,
  };
}

type Originals = Awaited<ReturnType<typeof originalStates>>;

/**
 * tools r156c (ui-dev, Product/UX r158a S3-2): a no-symbol entry's facts,
 * for the page's own words: the faults (`symbolIssues`), the pair the
 * approval signed (`heldTemplate`, `heldSeries`, null when missing), the year
 * a `seriesYear` series names (`heldSeriesYear`, else null), and the symbol
 * Settings give now for the invoice's date (`nextSymbol`: what a new one in
 * its place would carry; null when Settings make none).
 */
function heldView(
  row: Record<string, unknown>,
  settings: EInvoiceSettings | null
) {
  const issues = heldIssuesOf(row.einvoiceSnapshot, row.date);
  const pair = signedPairOf(row.einvoiceSnapshot);
  const date = (row.date as string | Date | null | undefined) ?? null;
  return {
    symbolIssues: issues,
    // core r118 (words-r118, for ui-dev): the symbol the approval signed,
    // when it signed one (a held one's: refused by today's checks).
    heldSymbol: pair?.symbol ?? null,
    heldTemplate: pair?.template ?? null,
    heldSeries: pair?.series ?? null,
    heldSeriesYear: issues.includes('seriesYear')
      ? einvoiceSymbolFor(pair?.template, pair?.series, date).namedYear
      : null,
    nextSymbol: settings
      ? einvoiceSymbolFor(settings.template, settings.series, date).symbol
      : null,
  };
}

/** The reason in words for an invoice row (`sweepFields` and more). */
function reasonTextOf(
  row: Record<string, unknown>,
  why: NotIssuedReason,
  settings: EInvoiceSettings | null
): string {
  if (why === 'no-symbol')
    return noSymbolText(
      row.einvoiceSnapshot,
      heldIssuesOf(row.einvoiceSnapshot, row.date),
      Boolean(row.returnAgainst),
      row.date,
      settings
    );
  if (why === 'not-signed' && row.returnAgainst) return CREDIT_NOTE_NOT_SIGNED;
  return REASON_TEXT[why];
}

function entryOf(
  fyo: Fyo,
  row: Record<string, unknown>,
  issue: IssueRecord | null,
  settings: EInvoiceSettings | null,
  originals: Originals
) {
  const why = issue
    ? null
    : whyNotIssued(row, settings, (o) => originals.get(o));
  const state: EInvoiceState = issue
    ? issue.status
    : why
    ? 'not-issued'
    : 'not-queued-yet';
  const adjusts = (row.returnAgainst as string) || null;
  // An adjusting record waits, queued, while its original isn't issued.
  const original = adjusts ? originals.get(adjusts)?.record : undefined;
  const waitingFor =
    adjusts && state === 'queued' && original?.status !== 'issued'
      ? adjusts
      : null;
  return {
    invoice: String(row.name),
    kind: adjusts ? 'adjusting' : 'original',
    adjusts,
    otherInvoice: issue ? otherInvoiceOf(issue) : null,
    date: storedCalendarDate(row.date as string) ?? null,
    party: (row.party as string) ?? null,
    grandTotal: moneyToString(toMoney(fyo, (row.grandTotal as string) ?? '0')),
    currency: (row.currency as string) ?? null,
    state,
    invoiceCancelled: Boolean(row.cancelled),
    waitingFor,
    reason: why,
    reasonText: why ? reasonTextOf(row, why, settings) : null,
    ...(why === 'no-symbol' ? heldView(row, settings) : {}),
    issue: issue ? issueView(issue) : null,
  };
}

type Entry = ReturnType<typeof entryOf>;

/** An original's adjustments: its posted credit notes, as listed. */
function adjustmentsOf(entry: Entry, all: Entry[]) {
  return all
    .filter((e) => e.adjusts === entry.invoice && !e.invoiceCancelled)
    .filter((e) => e.state !== 'not-issued' || e.reason !== 'draft')
    .map((e) => ({
      creditNote: e.invoice,
      date: e.date,
      state: e.state,
      series: e.issue?.series ?? null,
      number: e.issue?.number ?? null,
      total: e.grandTotal,
    }));
}

async function invoiceRow(
  fyo: Fyo,
  invoice: string,
  settings: EInvoiceSettings | null
) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: invoiceFields(settings),
    filters: { name: invoice },
  })) as Record<string, unknown>[];
  if (!rows.length)
    throw new AgentToolError(
      'NOT_FOUND',
      `Sales invoice ${invoice} was not found.`,
      { field: 'invoice' }
    );
  return rows[0];
}

/**
 * tools r169 (#114, verifier r83 S4-2): the invoices approved with a symbol
 * today's series checks refuse (signedSeries.ts), book-wide whatever the
 * filters: `count`, `invoices`, and `text`, one line for the owner (null at
 * none): Product/UX's option A with its S3-1 (PRODUCTUX-words-r169.md);
 * tools r169b, on core r118's hold: a record not yet issued, in Product/UX's
 * words-r118 (it won't be sent).
 */
function signedSeriesCheck(faults: SignedSeriesFault[]) {
  const and = (xs: string[]) =>
    xs.length < 2
      ? xs.join('')
      : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
  const isIssued = (f: SignedSeriesFault) =>
    f.state === 'issued' || f.state === 'awaiting-code';
  const toSend = faults.filter((f) => !isIssued(f));
  const sent = faults.filter(isIssued);
  const lines: string[] = [];
  // tools r169b (Product/UX words-r118, on core r118's hold): an unsent
  // one is held and leaves the list, so what's left to send is a record
  // queued before the hold, which the send refuses: one action.
  const named = and(toSend.map((f) => `${f.invoice} (${f.symbol})`));
  if (toSend.length === 1)
    lines.push(
      `${named} was queued with a series that today's checks refuse, so it won't be sent. Cancel it and draft it again under the series in Settings.`
    );
  else if (toSend.length)
    lines.push(
      `${named} were queued with series that today's checks refuse, so they won't be sent. Cancel each and draft it again under the series in Settings.`
    );
  // Product/UX words-r169 Q3: an issued one after the others; alone, it
  // says why it's listed.
  const sentNamed = and(sent.map((f) => `${f.invoice} (${f.symbol})`));
  if (sent.length === 1)
    lines.push(
      toSend.length
        ? `${sent[0].invoice} was already issued with ${sent[0].symbol}; a correction goes through your provider.`
        : `${sent[0].invoice} was issued with a series that today's checks refuse (${sent[0].symbol}); a correction goes through your provider.`
    );
  else if (sent.length)
    lines.push(
      toSend.length
        ? `${sentNamed} were already issued with those series; corrections go through your provider.`
        : `${sentNamed} were issued with series that today's checks refuse; corrections go through your provider.`
    );
  return {
    count: faults.length,
    text: lines.length ? lines.join(' ') : null,
    invoices: faults,
  };
}

/** Why nothing is sent any more, and whose question it is; else null. */
function stoppedView(invoices: string[]) {
  return invoices.length
    ? {
        invoices,
        text: `The provider already has an e-invoice that differs, or can't be compared, under the number of ${invoices.join(
          ', '
        )}. That usually happens after an older company file was put back; it can also be the same sale, entered again with a slip. Pacioli sends no e-invoices from this company file until it is settled: a sale here may already have its e-invoice under another number. Trying again only asks the provider again. Don't cancel these sales, enter them again or issue their e-invoices by hand: a sale could get two. Tell the owner to compare both sides on the e-invoice's page, and to look in the provider's own software which sales have an e-invoice.`,
      }
    : null;
}

const statusInput = s.object({
  invoice: s.optional(
    s.string({
      max: 140,
      description:
        'One sales invoice (its name). Without it, a list: every invoice with an e-invoice record, and every posted one waiting for the next sweep.',
    })
  ),
  state: s.optional(
    s.enum(EINVOICE_STATES, 'The list: only invoices in this state.')
  ),
  from: s.optional(s.date('The list: invoices dated on or after this day.')),
  to: s.optional(s.date('The list: invoices dated on or before this day.')),
  limit: s.optional(
    s.int({
      min: 1,
      max: 1000,
      description: 'The list: at most this many. Default 200.',
    })
  ),
});
type StatusArgs = InferShape<typeof statusInput.shape>;

export const getEInvoiceStatusTool: ReadTool = {
  name: 'get_einvoice_status',
  kind: 'read',
  description:
    "Vietnam (#114): where a sales invoice's e-invoice stands, read-only. `einvoicing`: on or off, and the provider (its id, and `providerName`), environment, template, series, `symbol` (the template then the six-character series, as the invoice prints them, Circular 91/2026: template \"1\" and series \"C26TAA\" print 1C26TAA, and a series stored as \"1C26TAA\" doesn't add the 1 again; null, with `symbolIssues` (every fault, the template's then the series'; `symbolIssue` the first) and `symbolIssueText` (each fault in words, then whom to check with and where the pair is set), when the pair breaks the rule: `templateMissing` no template set, `template` not one digit 1–9, `templateDigit` a seven-character series beginning with another digit, `seriesLength` not four characters without the year nor six with it (core r113: a yearless series, such as CTAA, is good; `symbol` is what an invoice dated the company's today prints, 1C26TAA, and `symbolYear` its year) (tools r150: an empty `symbolIssues` for a good pair); what is sent is the template and series the approval signed, the series with the invoice's year) and start day (`from`); never the provider's account. With `invoice`: that invoice's `state`: issued (with `issue.series`, `number`, `lookupCode`, `authorityCode`), awaiting-code (issued, the tax authority's code not back yet), queued, sending, refused (approved, not issued: `issue.errorCode`/`errorMessage`; only the owner retries it), unknown (we can't tell whether the provider issued it; the next try looks it up first; only the owner retries it), not-queued-yet (the next sweep, within a minute, takes it), or not-issued with `reason` (einvoicing-off, draft, cancelled, before-einvoice-from, till-sale, has-series, not-signed: posted before e-invoicing covered it, so its approval signed no e-invoice; no-symbol (tools r156): approved with a template and series that make no symbol under Circular 91/2026, never sent, with `symbolIssues` (`seriesMissing` among them) and words saying the owner sets the pair, cancels it and drafts a new one in its place; a credit note's original-not-issued-here, original-pending, original-refused) and `reasonText`. Each row has `kind` (original, or adjusting for a credit note: its adjusting e-invoice), `adjusts` (a credit note's original), `invoiceCancelled` (cancelled in the books: a refused one then cancelled stays refused and isn't retried), `waitingFor` (an adjusting one queued behind its original) and, for an original, `adjustments` (its posted credit notes: creditNote, date, state, series, number, total). Without `invoice`, `invoices`: every invoice with an e-invoice record, every posted one waiting for the sweep, and every posted one from the start day that won't be issued (not-issued, with why), by date then name, filtered by `state`, `from`, `to`, at most `limit` (200), and `counts` by state over the filtered list. tools r169: `signedSeriesCheck`, book-wide whatever the filters: `count`, `invoices` (each posted invoice or credit note approved with a symbol today's series checks refuse that would be sent or has a record not yet issued, or issued under a series those checks refuse (judged by the provider's series): invoice, kind, date, state (the record's, or not-sent), the `symbol` (an issued one's as issued, else as signed), `issues`, `codes` (EINVOICE_SERIES_FIRST and the like) and `faultText`; one held as no-symbol isn't listed), and `text`, a line for the owner (null when none). `stopped`, book-wide, null or why nothing more is sent (`invoices`, `text`): the provider has an e-invoice that differs, or can't be compared, under these invoices' numbers; each of them then has `otherInvoice` (`series`, `number`, `rows`: what, books, provider, same). Nothing is sent or changed. NOT_FOUND for an invoice that doesn't exist.",
  input: statusInput,
  async run(ctx, args: StatusArgs) {
    const { fyo } = ctx;
    const settings = await einvoiceSettings(fyo);
    // One invoice (verifier-2 r99 S4 3): that invoice and its credit notes
    // only (its `adjustments`), not the whole book.
    const rows = (
      args.invoice
        ? [
            await invoiceRow(fyo, args.invoice, settings),
            ...((await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
              fields: invoiceFields(settings),
              filters: { returnAgainst: args.invoice },
            })) as Record<string, unknown>[]),
          ]
        : ((await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
            fields: invoiceFields(settings),
            orderBy: 'date',
            order: 'asc',
          })) as Record<string, unknown>[])
    ).sort(byDateThenName);
    const records = await listIssues(
      fyo,
      args.invoice ? { invoice: ['in', rows.map((r) => String(r.name))] } : {}
    );
    // Oldest first: the newest record of an invoice wins.
    const byInvoice = new Map(records.map((r) => [r.invoice, r]));
    const originals = await originalStates(fyo, rows, settings);
    const entries = rows.map((row) =>
      entryOf(
        fyo,
        row,
        byInvoice.get(String(row.name)) ?? null,
        settings,
        originals
      )
    );
    const withAdjustments = (e: Entry) =>
      e.kind === 'original'
        ? { ...e, adjustments: adjustmentsOf(e, entries) }
        : e;
    const stopped = stoppedView(await stoppedBy(fyo));
    if (args.invoice) {
      const one = entries.find((e) => e.invoice === args.invoice)!;
      return {
        stopped,
        einvoicing: settingsView(settings, await companyToday(fyo)),
        signedSeriesCheck: signedSeriesCheck(await signedSeriesFaults(fyo)),
        ...withAdjustments(one),
      };
    }
    const all = entries
      // Listed: a record; posted and waiting for the sweep; or posted from
      // einvoiceFrom and not issued, with why (tools r138, task 114p).
      .filter((e) => e.issue || !UNLISTED.includes(e.reason))
      .filter((e) => !args.state || e.state === args.state)
      .filter((e) => !args.from || (e.date ?? '') >= args.from)
      .filter((e) => !args.to || (e.date ?? '') <= args.to)
      .map(withAdjustments);
    const counts = Object.fromEntries(
      EINVOICE_STATES.map((st) => [
        st,
        all.filter((e) => e.state === st).length,
      ])
    );
    const limit = args.limit ?? 200;
    return {
      stopped,
      einvoicing: settingsView(settings, await companyToday(fyo)),
      signedSeriesCheck: signedSeriesCheck(await signedSeriesFaults(fyo)),
      counts,
      total: all.length,
      truncated: all.length > limit,
      invoices: all.slice(0, limit),
    };
  },
};

/** The stored template and series, read even while e-invoicing is off. */
async function storedSettings(fyo: Fyo): Promise<EInvoiceSettings> {
  const rows = (await fyo.db.getSingleValues(
    ...['einvoiceTemplate', 'einvoiceSeries'].map((fieldname) => ({
      fieldname,
      parent: 'AccountingSettings',
    }))
  )) as { fieldname: string; value: unknown }[];
  const v = (f: string) => {
    const x = rows.find((r) => r.fieldname === f)?.value;
    return typeof x === 'string' && x.trim() ? x.trim() : null;
  };
  return {
    provider: '',
    environment: 'sandbox',
    template: v('einvoiceTemplate'),
    series: v('einvoiceSeries'),
    from: '',
  };
}

const previewInput = s.object({
  invoice: s.string({
    max: 140,
    description: 'The sales invoice (its name), a draft or a posted one.',
  }),
});
type PreviewArgs = InferShape<typeof previewInput.shape>;

export const PREVIEW_EINVOICE_NOTE =
  'Preview: nothing was sent or queued. Only a posted (approved) invoice is issued, by the server, after posting.';

export const previewEInvoiceTool: ReadTool = {
  name: 'preview_einvoice',
  kind: 'read',
  description:
    'Vietnam (#114): the e-invoice request as it would be sent for one sales invoice, a draft or a posted one, read-only: `request` (clientRef, template, series, issue date, currency, seller and buyer with tax codes and addresses, lines with VAT rates, VAT rows, totals), built from the invoice as it prints. When the invoice has an e-invoice record, `source` is "stored": the request kept with it (what was or will be sent) and `requestSha256`; otherwise "built", now. `wouldIssue` and `reason`/`reasonText` as in get_einvoice_status (a draft: reason draft; it would be issued once posted, if nothing else stops it). `einvoicing` as in get_einvoice_status. `preview`: nothing is sent or queued. Vietnamese companies only (BUSINESS_RULE_VIOLATION, details.reason EINVOICE_NOT_VIETNAM); NOT_FOUND for an invoice that doesn\'t exist.',
  input: previewInput,
  async run(ctx, args: PreviewArgs) {
    const { fyo } = ctx;
    const country = fyo.singles.AccountingSettings?.country as
      | string
      | undefined;
    if (country !== 'Vietnam')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `E-invoices are for a Vietnamese company; this company is in ${
          country ?? 'an unknown country'
        }.`,
        { field: 'invoice', reason: 'EINVOICE_NOT_VIETNAM' }
      );
    const settings = await einvoiceSettings(fyo);
    const row = await invoiceRow(fyo, args.invoice, settings);
    const originals = await originalStates(fyo, [row], settings);
    const why = whyNotIssued(row, settings, (o) => originals.get(o));
    const stored = (
      (await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
        fields: ['request', 'requestSha256'],
        filters: { invoice: args.invoice },
      })) as { request: string; requestSha256: string }[]
    )[0];
    const build = row.returnAgainst ? adjustingRequest : originalRequest;
    const request: IssueRequest = stored
      ? (JSON.parse(stored.request) as IssueRequest)
      : await build(fyo, args.invoice, settings ?? (await storedSettings(fyo)));
    const sha =
      stored?.requestSha256 ??
      createHash('sha256').update(JSON.stringify(request)).digest('hex');
    return {
      einvoicing: settingsView(settings, await companyToday(fyo)),
      invoice: args.invoice,
      source: stored ? 'stored' : 'built',
      wouldIssue: !stored && why === null,
      reason: stored ? null : why,
      reasonText: stored ? null : why ? reasonTextOf(row, why, settings) : null,
      requestSha256: sha,
      request,
      preview: PREVIEW_EINVOICE_NOTE,
    };
  },
};
