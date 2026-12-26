/**
 * Pacioli (#114, plan-114 §1, §4): the e-invoice issue records, the sweep
 * that finds posted sales invoices to issue, and the worker that sends them.
 *
 * - **Issuing follows posting.** The sweep looks only at posted (submitted,
 *   not cancelled) sales invoices: an invoice posts only on its approval
 *   (the posting gate), so nothing unapproved is ever sent. The gate is
 *   unchanged, and no posting path calls this.
 * - **Which invoices:** a Vietnamese company with `einvoiceFrom` and a
 *   provider set (`einvoiceSettings`); an original (not a credit note), dated
 *   on or after `einvoiceFrom`; not a till sale (the till waits on plan §0 c);
 *   never one with a series or number already (imported from XML: it was
 *   issued elsewhere); and only one whose approval signed an e-invoice block
 *   (`einvoiceSnapshot`, #114 round 2; core-dev's reading S3-1). One posted
 *   before that is issued in the provider's software (plan §5 item 6).
 * - **What is sent is what was signed** (S3-2): the seller, the buyer's tax
 *   code and email, the template and series come from the invoice's signed
 *   block, not from master data at the sweep (request.ts).
 * - **One send at a time per company file** (a worker per Fyo): Viettel says
 *   two concurrent sends with one id make two invoices.
 * - **Never two invoices:** an `unknown` outcome (a timeout, a dropped
 *   connection) or a `duplicate` is looked up by its clientRef before
 *   anything else, and every send looks up first, the first one too: after
 *   an older company file was put back, the provider can hold one that this
 *   file doesn't know. Only `not-found` sends, with the same clientRef.
 * - **Never another sale's e-invoice:** what a lookup finds is compared with
 *   the request (sameInvoice.ts). A difference, or too little told of one
 *   this file never sent, isn't issued: the record stays `unknown`
 *   (PACIOLI_OTHER_INVOICE, event `other-invoice`), and nothing more is sent
 *   from this company file. A sale may have its e-invoice under another
 *   number, so sending the others could give one a second e-invoice.
 * - **Nothing is sent before the provider has answered about every record**
 *   of this file, the refused ones too (`askAbout`): the one with the
 *   question needn't be the first in line. No answer about one that was
 *   never sent leaves it queued, and the next round asks again. A number
 *   without a record here isn't asked about.
 * - **Retried only on the owner's action** (`retryIssue`): a refused or
 *   unknown record waits. Only the first send and the authority-code check
 *   of an issued invoice run on their own. Never for an invoice cancelled in
 *   the books (S3-3): the retry refuses it, and a send re-reads it first.
 * - **Credit notes (round 6a, contract-114-6a §4, §5):** a posted credit
 *   note whose approval signed an adjusting block (adjusting.ts) gets its
 *   own record, `EINV-<creditNote>-adjusting`, `kind: 'adjusting'`,
 *   `adjusts` its original. Originals are sent first; an adjusting record
 *   waits, queued, while its original's e-invoice isn't issued. The owner's
 *   retry of an original is refused while a posted credit note points at it
 *   (a credit note posted before 6a): it would issue the full amount next to
 *   the decrease.
 * - **Credentials** come from `deps.credentials` (the environment) at each
 *   send and are never stored, logged or put in a message. A provider's own
 *   words (an error, or a refusal's message) are stored masked: first line,
 *   300 characters at most, the account's values as `***` (verifier-2 r96b).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { createHash } from 'crypto';
import { paidInPoints } from 'models/einvoice/einvoiceBlock';
import {
  einvoiceSymbolFor,
  einvoiceSymbolOf,
  SymbolIssue,
} from 'models/einvoice/symbol';
import { withDbTransaction } from 'models/dbTransaction';
import { companyCopy, refuseToSend } from '../companyCopy';
import { needVersion, OTHER_EINVOICE_NEED } from '../needVersion';
import { signedAdjustingOf, signedKindOf, signedPairOf } from './adjusting';
import {
  adjustingRequest,
  einvoiceSettings,
  EInvoiceSettings,
  originalRequest,
} from './request';
import { ComparedRow, compareHeld } from './sameInvoice';
import type {
  EInvoiceProvider,
  IssueOutcome,
  IssueRequest,
  LookupOutcome,
  ProviderContext,
  ProviderCredentials,
} from './provider';

const ISSUE = ModelNameEnum.EInvoiceIssue;

export type IssueStatus =
  | 'queued'
  | 'sending'
  | 'issued'
  | 'awaiting-code'
  | 'refused'
  | 'unknown'
  /** Issue 376: from a copy that was made the books; the owner releases it. */
  | 'held';

export interface IssueRecord {
  name: string;
  invoice: string;
  kind: string;
  /** An adjusting record: the original sales invoice it adjusts. */
  adjusts: string | null;
  provider: string;
  clientRef: string;
  status: IssueStatus;
  attempts: number;
  series: string | null;
  number: string | null;
  issuedAt: string | null;
  lookupCode: string | null;
  authorityCode: string | null;
  providerRef: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  events: IssueEvent[];
}

export interface IssueEvent {
  at: string;
  event: string;
  detail?: Record<string, unknown>;
}

export interface WorkerDeps {
  /** Runs a database step in the company's request queue. */
  enqueue<T>(fn: () => Promise<T>): Promise<T>;
  /** The provider by id, or null when none is installed. */
  provider(id: string): EInvoiceProvider | null;
  /** The provider account for this company, or null when not set. */
  credentials(providerId: string): ProviderCredentials | null;
  /** How long a provider call may take before it is `unknown`. */
  timeoutMs: number;
}

export const issueName = (
  invoice: string,
  kind: 'original' | 'adjusting' = 'original'
) => `EINV-${invoice}-${kind}`;

const FIELDS = [
  'name',
  'invoice',
  'kind',
  'adjusts',
  'provider',
  'clientRef',
  'status',
  'attempts',
  'series',
  'number',
  'issuedAt',
  'lookupCode',
  'authorityCode',
  'providerRef',
  'errorCode',
  'errorMessage',
  'events',
];

function recordOf(r: Record<string, unknown>): IssueRecord {
  const s = (k: string) =>
    typeof r[k] === 'string' && r[k] ? (r[k] as string) : null;
  let events: IssueEvent[] = [];
  try {
    events = JSON.parse(String(r.events ?? '[]')) as IssueEvent[];
  } catch {
    events = [];
  }
  return {
    name: String(r.name),
    invoice: String(r.invoice),
    kind: String(r.kind),
    adjusts: s('adjusts'),
    provider: String(r.provider),
    clientRef: String(r.clientRef),
    status: String(r.status) as IssueStatus,
    attempts: Number(r.attempts ?? 0),
    series: s('series'),
    number: s('number'),
    issuedAt: s('issuedAt'),
    lookupCode: s('lookupCode'),
    authorityCode: s('authorityCode'),
    providerRef: s('providerRef'),
    errorCode: s('errorCode'),
    errorMessage: s('errorMessage'),
    events,
  };
}

/** The issue records, oldest first (optionally of one invoice). */
export async function listIssues(
  fyo: Fyo,
  filters: Record<string, unknown> = {}
): Promise<IssueRecord[]> {
  const rows = (await fyo.db.getAllRaw(ISSUE, {
    fields: FIELDS,
    filters: filters as never,
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map(recordOf);
}

export async function issueOf(
  fyo: Fyo,
  invoice: string
): Promise<IssueRecord | null> {
  return (await listIssues(fyo, { invoice }))[0] ?? null;
}

/** The provider holds an e-invoice under this record's id that isn't its own. */
export interface OtherInvoice {
  series: string;
  number: string;
  /** Both sides, as far as the provider told. */
  rows: ComparedRow[];
  /** Nothing differs, but the provider tells too little to say it is this one. */
  tooLittle: boolean;
}

const OTHER_INVOICE = 'PACIOLI_OTHER_INVOICE';
const NO_ANSWER = 'no-answer';
const OTHER_EVENT = 'other-invoice';

/**
 * Read from the events: a timeout, a stop or a copy's hold writes over the
 * record's code.
 */
export function otherInvoiceOf(rec: IssueRecord): OtherInvoice | null {
  if (rec.status === 'issued' || rec.status === 'awaiting-code') return null;
  const found = rec.events.filter((e) => e.event === OTHER_EVENT).at(-1);
  return found ? (found.detail as unknown as OtherInvoice) : null;
}

/** The invoices whose question stops all sending from this company file. */
export async function stoppedBy(fyo: Fyo): Promise<string[]> {
  const rows = await listIssues(fyo, {
    events: ['like', `%"event":"${OTHER_EVENT}"%`],
  });
  return rows.filter(otherInvoiceOf).map((r) => r.invoice);
}

/** Sent from this file, and no answer since says that it wasn't issued. */
function mayBeIssued(rec: IssueRecord): boolean {
  let may = false;
  for (const { event, detail } of rec.events) {
    if (event === 'sending') may = true;
    if (event === 'refused' && detail?.sent) may = false;
    if (event === 'not-sent' && detail?.afterLookup) may = false;
  }
  return may;
}

async function update(
  fyo: Fyo,
  rec: IssueRecord,
  values: Partial<Omit<IssueRecord, 'events' | 'name'>>,
  event: string,
  detail?: Record<string, unknown>
): Promise<IssueRecord> {
  const doc = await fyo.doc.getDoc(ISSUE, rec.name, {
    skipDocumentCache: true,
  });
  const events = [
    ...rec.events,
    { at: new Date().toISOString(), event, ...(detail ? { detail } : {}) },
  ];
  await doc.setAndSync({
    ...values,
    events: JSON.stringify(events),
  } as never);
  return { ...rec, ...values, events } as IssueRecord;
}

/**
 * Why a sales invoice is not one to issue (round 3: the status tool too).
 * Round 6a (contract-114-6a §1, §6): a credit note's reasons replace
 * `credit-note`: its original has no e-invoice from Pacioli
 * (`original-not-issued-here`), or one that is pending or refused (a credit
 * note posted before 6a: C refuses those now), or the credit note's own
 * approval signed no adjusting block (`not-signed`: posted before 6a).
 */
export type NotIssuedReason =
  | 'einvoicing-off'
  | 'draft'
  | 'cancelled'
  | 'no-date'
  | 'before-einvoice-from'
  | 'till-sale'
  | 'has-series'
  | 'paid-in-points'
  | 'not-signed'
  | 'no-symbol'
  | 'original-not-issued-here'
  | 'original-pending'
  | 'original-refused';

/**
 * tools r156 (Product/UX r158 S2): why a block's signed template and series
 * make no symbol under Circular 91/2026, the template's fault then the
 * series' (core's `SymbolIssue`s, `seriesMissing` for no series). Empty: the
 * block makes a symbol for the invoice's date.
 * tools r156c (core r113): a block signed from r113 on carries `symbol`, and
 * the hold reads it: a symbol, nothing held; null, the pair's faults. An
 * older block (no `symbol`) is sent with its series as signed, so a series
 * naming another year than the invoice's date (C26TAA on an invoice dated
 * 2027, approved before the upgrade) is held too: `seriesYear` (core's
 * Product/UX S4-3).
 */
export type HeldIssue = SymbolIssue | 'seriesYear';

/** core r116c's checks on a series' letters. */
const LETTER_ISSUES: SymbolIssue[] = [
  'seriesFirst',
  'seriesKind',
  'seriesLetters',
];

export function heldIssuesOf(snapshot: unknown, date: unknown): HeldIssue[] {
  const pair = signedPairOf(snapshot);
  if (!pair) return [];
  // A symbol signed (core r113 on): its pair made one for the invoice's own
  // year. core r118 (#114 option B; words-r118): one signed before core
  // r116c's letter checks can carry a series they now refuse (1X26TAA): it
  // is held, as a no-symbol one is, never sent with that symbol.
  if (typeof pair.symbol === 'string')
    return pair.series
      ? einvoiceSymbolOf(pair.template, pair.series).issues
      : [];
  if (!pair.series)
    return pair.template
      ? ['seriesMissing']
      : ['templateMissing', 'seriesMissing'];
  const issues = einvoiceSymbolOf(pair.template, pair.series).issues;
  if (issues.length) return issues;
  const built = einvoiceSymbolFor(
    pair.template,
    pair.series,
    (date as string | Date | null | undefined) ?? null
  );
  return built.namedYear !== null &&
    built.year !== null &&
    built.namedYear !== built.year
    ? ['seriesYear']
    : [];
}

/**
 * core r118 (Product/UX S4-2): Settings' series when today's letter checks
 * still refuse it (saved before core r116c), else null: a new invoice
 * drafted under it would be refused too, so the owner corrects it first.
 */
export function refusedSettingsSeries(
  settings: { template: string | null; series: string | null } | null
): string | null {
  if (!settings?.series) return null;
  return einvoiceSymbolOf(settings.template, settings.series).issues.some((i) =>
    LETTER_ISSUES.includes(i)
  )
    ? settings.series
    : null;
}

/**
 * core r118 (words-r118): a record queued before the hold, never sent,
 * whose invoice's approval signed a symbol today's checks refuse: the words
 * it is refused with at send (PACIOLI_SERIES_REFUSED), else null. The
 * sweep's own rule (heldIssuesOf), so the two never disagree.
 */
async function refusedSignedSymbol(
  fyo: Fyo,
  invoice: string
): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['date', 'einvoiceSnapshot'],
    filters: { name: invoice },
  })) as Record<string, unknown>[];
  const pair = signedPairOf(row?.einvoiceSnapshot);
  if (typeof pair?.symbol !== 'string') return null;
  if (!heldIssuesOf(row.einvoiceSnapshot, row.date).length) return null;
  const still = refusedSettingsSeries(await einvoiceSettings(fyo));
  const label = `${
    fyo.schemaMap[ModelNameEnum.SalesInvoice]?.label ?? 'Sales Invoice'
  } ${invoice}`;
  return `${label} was approved with the symbol ${
    pair.symbol
  }, whose series today's checks refuse: nothing was sent. ${
    still
      ? `The owner corrects the series in Settings first (it is still ${still} there); then cancel it and draft it again.`
      : 'Cancel it and draft it again under the series in Settings.'
  }`;
}

/**
 * A credit note's original, as whyNotIssued reads it: its newest `original`
 * record (or none), and whether its approval signed an original block.
 */
export interface OriginalState {
  record: IssueRecord | null;
  signed: boolean;
}

/** The SalesInvoice fields whyNotIssued reads in every company. */
const SWEEP_FIELDS = [
  'name',
  'date',
  'submitted',
  'cancelled',
  'returnAgainst',
  'tillSession',
  'redeemLoyaltyPoints',
  'loyaltyPoints',
];

/**
 * Vietnamese fields (schemas/regional/vn): a series or number of its own,
 * and the signed e-invoice block. No other company has these columns.
 */
const VN_SWEEP_FIELDS = ['invoiceSeries', 'invoiceNumber', 'einvoiceSnapshot'];

/**
 * The fields whyNotIssued reads with these settings. The Vietnamese ones
 * only while e-invoicing is on, which needs a Vietnamese company; off,
 * whyNotIssued answers einvoicing-off before reading them. (tools r133: r132
 * read `invoiceSeries` in every company, so get_einvoice_status failed
 * outside Vietnam.)
 */
export function sweepFields(settings: EInvoiceSettings | null): string[] {
  return settings ? [...SWEEP_FIELDS, ...VN_SWEEP_FIELDS] : SWEEP_FIELDS;
}

/**
 * Why this sales invoice is not one to issue, or null when it is: posted, not
 * cancelled, dated from einvoiceFrom, not a till sale (plan §0 c), with no
 * series or number already (issued elsewhere: imported from XML), and
 * approved with an e-invoice block (`einvoiceSnapshot`: `not-signed` when its
 * approval signed none, e.g. posted before e-invoicing covered it): an
 * original block for an invoice, an adjusting one for a credit note (round
 * 6a). A credit note without one says why from its original
 * (`originalOf`: originalStates). `r` holds `sweepFields(settings)`.
 * Issue 200: one partly paid with loyalty points is `paid-in-points`.
 * tools r156 (Product/UX r158 S2): a signed block whose template and series
 * make no symbol is `no-symbol`, never queued or sent: what was approved is
 * what's sent, so it can't be issued under a symbol the owner never chose.
 */
export function whyNotIssued(
  r: Record<string, unknown>,
  settings: EInvoiceSettings | null,
  originalOf: (invoice: string) => OriginalState | undefined = () => undefined
): NotIssuedReason | null {
  if (!settings) return 'einvoicing-off';
  if (!r.submitted) return 'draft';
  if (r.cancelled) return 'cancelled';
  const date = storedCalendarDate(r.date as string);
  if (!date) return 'no-date';
  if (date < settings.from) return 'before-einvoice-from';
  if (r.tillSession) return 'till-sale';
  if (r.invoiceSeries || r.invoiceNumber) return 'has-series';
  if (paidInPoints(r)) return 'paid-in-points';
  if (r.returnAgainst) {
    if (signedAdjustingOf(r.einvoiceSnapshot))
      return heldIssuesOf(r.einvoiceSnapshot, r.date).length
        ? 'no-symbol'
        : null;
    const o = originalOf(String(r.returnAgainst));
    const st = o?.record?.status;
    if (!st) return o?.signed ? 'original-pending' : 'original-not-issued-here';
    if (st === 'refused') return 'original-refused';
    if (st !== 'issued') return 'original-pending';
    return 'not-signed';
  }
  if (signedKindOf(r.einvoiceSnapshot) !== 'original') return 'not-signed';
  if (heldIssuesOf(r.einvoiceSnapshot, r.date).length) return 'no-symbol';
  return null;
}

/**
 * Each credit note's original among `rows` (sweepFields rows): its newest
 * `original` record and whether it signed an original block. Empty while
 * e-invoicing is off (`settings` null): `einvoiceSnapshot` is a Vietnamese
 * column (tools r133), and whyNotIssued answers einvoicing-off first.
 */
export async function originalStates(
  fyo: Fyo,
  rows: Record<string, unknown>[],
  settings: EInvoiceSettings | null
): Promise<Map<string, OriginalState>> {
  const wanted = [
    ...new Set(
      rows
        .map((r) => r.returnAgainst)
        .filter((x): x is string => typeof x === 'string' && x !== '')
    ),
  ];
  const out = new Map<string, OriginalState>();
  if (!settings || !wanted.length) return out;
  const records = await listIssues(fyo, {
    invoice: ['in', wanted],
    kind: 'original',
  });
  const snaps = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'einvoiceSnapshot'],
    filters: { name: ['in', wanted] },
  })) as { name: string; einvoiceSnapshot?: unknown }[];
  for (const name of wanted) {
    // listIssues is oldest first: the newest is the last.
    const mine = records.filter((x) => x.invoice === name);
    out.set(name, {
      record: mine[mine.length - 1] ?? null,
      signed:
        signedKindOf(snaps.find((x) => x.name === name)?.einvoiceSnapshot) ===
        'original',
    });
  }
  return out;
}

/** Date, then name: the order invoices are queued and sent in. */
export function byDateThenName(
  a: Record<string, unknown>,
  b: Record<string, unknown>
): number {
  const da = storedCalendarDate(a.date as string) ?? '';
  const db = storedCalendarDate(b.date as string) ?? '';
  if (da !== db) return da < db ? -1 : 1;
  return String(a.name).localeCompare(String(b.name));
}

/**
 * The posted sales invoices to issue that have no record yet: queued, each
 * with its request stored (and its SHA-256). Originals first, then credit
 * notes' adjusting records (round 6a), each by date then name.
 */
export async function sweep(fyo: Fyo): Promise<string[]> {
  // Issue 376: a copy sends nothing, and queues nothing either.
  if ((await companyCopy(fyo)).sendsNothing) return [];
  const settings = await einvoiceSettings(fyo);
  if (!settings) return [];
  const all = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: sweepFields(settings),
    filters: { submitted: true, cancelled: false },
    orderBy: 'date',
    order: 'asc',
  })) as Record<string, unknown>[];
  const rows = [
    ...all.filter((r) => !r.returnAgainst).sort(byDateThenName),
    ...all.filter((r) => r.returnAgainst).sort(byDateThenName),
  ];
  const originals = await originalStates(fyo, rows, settings);
  const have = new Set(
    (
      (await fyo.db.getAllRaw(ISSUE, { fields: ['invoice'] })) as {
        invoice: string;
      }[]
    ).map((r) => r.invoice)
  );
  const fromCopy = await postedInCopy(fyo);
  const queued: string[] = [];
  for (const r of rows) {
    const name = String(r.name);
    if (have.has(name) || whyNotIssued(r, settings, (o) => originals.get(o)))
      continue;
    const adjusting = Boolean(r.returnAgainst);
    const req = adjusting
      ? await adjustingRequest(fyo, name, settings)
      : await originalRequest(fyo, name, settings);
    const request = JSON.stringify(req);
    await fyo.doc
      .getNewDoc(ISSUE, {
        name: issueName(name, adjusting ? 'adjusting' : 'original'),
        invoice: name,
        kind: adjusting ? 'adjusting' : 'original',
        ...(adjusting ? { adjusts: String(r.returnAgainst) } : {}),
        provider: settings.provider,
        clientRef: req.clientRef,
        request,
        requestSha256: createHash('sha256').update(request).digest('hex'),
        status: fromCopy.has(name) ? 'held' : 'queued',
        attempts: 0,
        events: JSON.stringify([
          {
            at: new Date().toISOString(),
            event: fromCopy.has(name) ? 'held' : 'queued',
          },
        ]),
      })
      .sync();
    if (!fromCopy.has(name)) queued.push(name);
  }
  return queued;
}

/** Issue 376: posted while this file was a copy (copyRelease.ts). */
async function postedInCopy(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'unmark_company_copy' },
  })) as { detail: string }[];
  return new Set(
    rows.flatMap(
      (r) => (JSON.parse(r.detail) as { held?: string[] }).held ?? []
    )
  );
}

/** Issue 376: on its way when the copy was made: the books send it. */
export const holdIssue = (fyo: Fyo, rec: IssueRecord): Promise<IssueRecord> =>
  update(
    fyo,
    rec,
    {
      status: 'held',
      errorCode: null,
      errorMessage: null,
    },
    'held',
    { was: rec.status }
  );

/**
 * A provider's words as stored and shown: the first line, at most 300
 * characters, with the account's values masked (`***`). An error's and a
 * refusal's message alike (verifier-2 r96b S3: a viewer reads them).
 */
export function maskProviderText(
  text: unknown,
  creds: ProviderCredentials | null
): string {
  let msg = String(text ?? '')
    .split('\n')[0]
    .slice(0, 300);
  for (const secret of [creds?.password, creds?.username])
    if (secret) msg = msg.split(secret).join('***');
  return msg;
}

/**
 * A provider's error, as a message that names no credential: its code and
 * first line only, with the account's values masked.
 */
export function safeError(
  e: unknown,
  creds: ProviderCredentials | null
): string {
  const err = e as { code?: unknown; message?: unknown };
  const msg = maskProviderText(err?.message ?? e, creds);
  const code = typeof err?.code === 'string' ? `${err.code}: ` : '';
  return `${code}${msg}`;
}

class Timeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout(`no answer in ${ms} ms`)), ms);
    timer.unref?.();
  });
  return Promise.race([p, t]).finally(() => timer && clearTimeout(timer));
}

/** Calls the provider; a throw or a timeout is `unknown`. */
async function call<T extends IssueOutcome | LookupOutcome>(
  fn: () => Promise<T>,
  deps: WorkerDeps,
  creds: ProviderCredentials
): Promise<T | { status: 'unknown'; why: string }> {
  try {
    return await withTimeout(fn(), deps.timeoutMs);
  } catch (e) {
    return {
      status: 'unknown',
      why: e instanceof Timeout ? `timeout: ${e.message}` : safeError(e, creds),
    };
  }
}

/**
 * The record's values for an outcome. A refusal's code and message are the
 * provider's words, masked as an error's are.
 */
function valuesOf(
  o: IssueOutcome | { status: 'not-found' },
  creds: ProviderCredentials | null
): Partial<IssueRecord> {
  switch (o.status) {
    case 'issued':
      return {
        status: 'issued',
        series: o.series,
        number: o.number,
        issuedAt: o.issuedAt,
        lookupCode: o.lookupCode,
        authorityCode: o.authorityCode,
        providerRef: o.providerRef,
        errorCode: null,
        errorMessage: null,
      };
    case 'awaiting-code':
      return {
        status: 'awaiting-code',
        series: o.series,
        number: o.number,
        issuedAt: o.issuedAt,
        lookupCode: o.lookupCode,
        providerRef: o.providerRef,
        errorCode: null,
        errorMessage: null,
      };
    case 'refused':
      return {
        status: 'refused',
        errorCode: maskProviderText(o.code, creds),
        errorMessage: maskProviderText(o.message, creds),
      };
    default:
      return {
        status: 'unknown',
        errorCode: 'UNKNOWN',
        errorMessage:
          o.status === 'unknown'
            ? o.why
            : 'the provider answered neither issued nor refused',
      };
  }
}

const workers = new WeakMap<Fyo, Promise<void>>();

/**
 * Sends what is queued and checks issued invoices awaiting the authority's
 * code, one at a time. A second call while one runs joins it, so a company
 * never has two sends in flight.
 */
export function runWorker(fyo: Fyo, deps: WorkerDeps): Promise<void> {
  const running = workers.get(fyo);
  if (running) return running;
  const run = work(fyo, deps).finally(() => workers.delete(fyo));
  workers.set(fyo, run);
  return run;
}

/**
 * Issue 376: a copy sends nothing, nor does it ask the provider about what the
 * books sent. The file can be marked between any two steps, so this is read in
 * the last one before each call.
 */
const sendsNothing = async (fyo: Fyo) => (await companyCopy(fyo)).sendsNothing;

async function work(fyo: Fyo, deps: WorkerDeps): Promise<void> {
  if (await deps.enqueue(() => sendsNothing(fyo))) return;
  // A record left `sending` when no worker runs (runWorker allows one per
  // company file): a server stopped mid-call. Whether it was issued isn't
  // known, so it is unknown, looked up with the provider on a retry.
  await deps.enqueue(async () => {
    for (const r of await listIssues(fyo, { status: 'sending' }))
      await update(
        fyo,
        r,
        {
          status: 'unknown',
          errorCode: 'UNKNOWN',
          errorMessage:
            'the server stopped while sending: whether it was issued is checked with the provider on a retry',
        },
        'interrupted'
      );
  });
  const polled = new Set<string>();
  let answers = true;
  for (;;) {
    const next = await deps.enqueue(async () => {
      if (await sendsNothing(fyo)) return null;
      const queued = answers ? await nextQueued(fyo) : null;
      if (queued) return queued;
      const waiting = (await listIssues(fyo, { status: 'awaiting-code' })).find(
        (r) => !polled.has(r.name)
      );
      return waiting ?? null;
    });
    if (!next) return;
    if (next.status === 'awaiting-code') {
      polled.add(next.name);
      await checkCode(fyo, next, deps);
      continue;
    }
    const open = await deps.enqueue(() => notAskedYet(fyo, next, deps));
    answers = open
      ? await askAbout(fyo, open, next, deps)
      : await send(fyo, next, deps);
  }
}

/** The provider said that it has none, or whose it is. */
const isAsked = (rec: IssueRecord) =>
  rec.events.some(
    ({ event, detail }) =>
      event === 'not-found' || event === OTHER_EVENT || detail?.afterLookup
  );

/** The first record to ask the provider about before `next` is sent. */
async function notAskedYet(
  fyo: Fyo,
  next: IssueRecord,
  deps: WorkerDeps
): Promise<IssueRecord | null> {
  const reached = (r: IssueRecord) =>
    Boolean(deps.provider(r.provider) && deps.credentials(r.provider));
  if (otherInvoiceOf(next) || !reached(next)) return null;
  const rows = await listIssues(fyo, {
    status: ['in', ['queued', 'held', 'refused', 'unknown']],
  });
  // In order, `next` too: the question belongs to the first that differs.
  // Alone it needs no asking here: its send looks first.
  const open = rows.filter((r) => !isAsked(r) && reached(r));
  return open.some((r) => r.name !== next.name) ? open[0] : null;
}

const storedRequest = async (fyo: Fyo, rec: IssueRecord) => {
  const raw = (await fyo.db.get(ISSUE, rec.name)) as { request: string };
  return JSON.parse(raw.request) as IssueRequest;
};

const readAgain = async (fyo: Fyo, rec: IssueRecord) =>
  (await listIssues(fyo, { name: rec.name }))[0] ?? rec;

/** Asks about `rec` before `next` is sent; false: nothing more this round. */
async function askAbout(
  fyo: Fyo,
  rec: IssueRecord,
  next: IssueRecord,
  deps: WorkerDeps
): Promise<boolean> {
  const c = await contextFor(fyo, rec, deps);
  if (!c) return false;
  const { credentials } = c.ctx;
  if (await deps.enqueue(() => sendsNothing(fyo))) return false;
  const o = await call(
    () => c.provider.lookup(rec.clientRef, c.ctx),
    deps,
    credentials
  );
  return await deps.enqueue(async () => {
    // The owner's retry can have come meanwhile: its event stays.
    rec = await readAgain(fyo, rec);
    next = await readAgain(fyo, next);
    const other = anotherSale(
      o,
      await storedRequest(fyo, rec),
      mayBeIssued(rec),
      credentials
    );
    if (other) await askWhose(fyo, rec, other);
    else if (o.status === 'unknown') await noAnswer(fyo, next, o.why);
    // The account, say: `next` would be refused in the same way.
    else if (o.status === 'refused')
      await update(
        fyo,
        next,
        {
          ...valuesOf(o, credentials),
          status: notIssued(next),
          ...(rec.name === next.name
            ? {}
            : {
                errorMessage: `Asked about ${
                  rec.invoice
                } first, the provider refused: ${maskProviderText(
                  o.message,
                  credentials
                )}`,
              }),
        },
        'not-sent',
        { code: maskProviderText(o.code, credentials) }
      );
    else if (o.status === 'not-found') await update(fyo, rec, {}, 'not-found');
    else await update(fyo, rec, valuesOf(o, credentials), o.status);
    return o.status !== 'unknown';
  });
}

/** Never sent, and still queued: the next round asks again by itself. */
const noAnswer = (fyo: Fyo, queued: IssueRecord, why: string) =>
  update(
    fyo,
    // One event, however often it was asked in vain.
    { ...queued, events: queued.events.filter((e) => e.event !== NO_ANSWER) },
    {
      status: 'queued',
      errorCode: 'PACIOLI_NO_ANSWER',
      errorMessage: `The provider doesn't answer (${why}). Nothing was sent; Pacioli asks again by itself.`,
    },
    NO_ANSWER
  );

/**
 * The next queued record to send: an original first (oldest record first),
 * then an adjusting one whose original's e-invoice is issued. An adjusting
 * record whose original isn't issued waits, queued (contract-114-6a §5).
 */
async function nextQueued(fyo: Fyo): Promise<IssueRecord | null> {
  const queued = await listIssues(fyo, { status: 'queued' });
  // Those with the question are only asked about; the others wait.
  if (queued.length && (await stoppedBy(fyo)).length)
    return queued.find(otherInvoiceOf) ?? null;
  const original = queued.find((r) => r.kind !== 'adjusting');
  if (original) return original;
  for (const r of queued) {
    if (r.adjusts && (await originalIssued(fyo, r.adjusts))) return r;
  }
  return null;
}

/** Whether sales invoice `invoice`'s newest original e-invoice is issued. */
export async function originalIssued(
  fyo: Fyo,
  invoice: string
): Promise<boolean> {
  const mine = await listIssues(fyo, { invoice, kind: 'original' });
  return mine[mine.length - 1]?.status === 'issued';
}

/**
 * contract-114-6a §5: the posted credit notes (submitted, not cancelled) that
 * point at sales invoice `invoice`, by name.
 */
export async function postedCreditNotesOf(
  fyo: Fyo,
  invoice: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: { returnAgainst: invoice, submitted: true, cancelled: false },
  })) as { name: string }[];
  return rows.map((r) => r.name).sort();
}

async function refusedHere(
  fyo: Fyo,
  rec: IssueRecord,
  deps: WorkerDeps,
  code: string,
  message: string
) {
  await deps.enqueue(() =>
    update(
      fyo,
      rec,
      { status: notIssued(rec), errorCode: code, errorMessage: message },
      'not-sent',
      { code }
    )
  );
}

/**
 * The status when nothing was sent now. `refused` says that there is no
 * e-invoice, and lets the invoice be cancelled: not while there may be one.
 */
const notIssued = (rec: IssueRecord): IssueStatus =>
  mayBeIssued(rec) || otherInvoiceOf(rec) ? 'unknown' : 'refused';

async function contextFor(
  fyo: Fyo,
  rec: IssueRecord,
  deps: WorkerDeps
): Promise<{ provider: EInvoiceProvider; ctx: ProviderContext } | null> {
  const provider = deps.provider(rec.provider);
  if (!provider) {
    await refusedHere(
      fyo,
      rec,
      deps,
      'PACIOLI_NO_PROVIDER',
      `Pacioli has no adapter for the provider "${rec.provider}": nothing was sent.`
    );
    return null;
  }
  const credentials = deps.credentials(rec.provider);
  if (!credentials) {
    await refusedHere(
      fyo,
      rec,
      deps,
      'PACIOLI_NO_CREDENTIALS',
      "The provider's account isn't set for this company (RealTimeX secrets, passed to Pacioli at launch): nothing was sent."
    );
    return null;
  }
  const settings = await deps.enqueue(() => einvoiceSettings(fyo));
  return {
    provider,
    ctx: { credentials, environment: settings?.environment ?? 'sandbox' },
  };
}

/** Whether sales invoice `invoice` is posted now: submitted, not cancelled. */
async function postedNow(fyo: Fyo, invoice: string): Promise<boolean> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['submitted', 'cancelled'],
    filters: { name: invoice },
  })) as { submitted?: unknown; cancelled?: unknown }[];
  return Boolean(row?.submitted) && !row?.cancelled;
}

/** Sends it, unless the provider has it; false: the provider is silent. */
async function send(
  fyo: Fyo,
  queued: IssueRecord,
  deps: WorkerDeps
): Promise<boolean> {
  const c = await contextFor(fyo, queued, deps);
  if (!c) return true;
  const { provider, ctx } = c;
  // Every send looks up first; so does a duplicate.
  // verifier-2 r95 S2: `attempts` counts sends **started**, written before
  // the provider is asked to issue, so a send cut off by a stop (or never
  // answered) still counts.
  // Issue 376: released from a copy: the books may have sent it meanwhile,
  // under the same clientRef.
  const again =
    queued.attempts > 0 || queued.events.some((e) => e.event === 'held');
  const started = await deps.enqueue(async () => {
    // Marked since it was taken up.
    if (await sendsNothing(fyo)) return null;
    // core-dev's reading S3-3: an invoice cancelled in the books is never
    // sent, whatever queued it. Read in the step that marks it sending.
    if (!(await postedNow(fyo, queued.invoice))) {
      await update(
        fyo,
        queued,
        {
          status: 'refused',
          errorCode: 'PACIOLI_NOT_POSTED',
          errorMessage: `Sales invoice ${queued.invoice} is cancelled in the books (or no longer posted): nothing was sent.`,
        },
        'not-sent',
        { code: 'PACIOLI_NOT_POSTED' }
      );
      return null;
    }
    // core r118 (#114 option B): a record queued before the hold, never
    // sent, under a signed symbol today's checks refuse: refused here. One
    // sent before (`again`) is looked up first, as ever, and refused only if
    // the provider has none (below). The first is asked about before the next
    // send (`askAbout`).
    const refusedSymbol = again
      ? null
      : await refusedSignedSymbol(fyo, queued.invoice);
    if (refusedSymbol) {
      await update(
        fyo,
        queued,
        {
          status: 'refused',
          errorCode: 'PACIOLI_SERIES_REFUSED',
          errorMessage: refusedSymbol,
        },
        'not-sent',
        { code: 'PACIOLI_SERIES_REFUSED' }
      );
      return null;
    }
    const rec = await update(fyo, queued, { status: 'sending' }, 'looking-up');
    return { rec, request: await storedRequest(fyo, queued) };
  });
  if (!started) return true;
  const { request } = started;
  let { rec } = started;

  let other: OtherInvoice | null = null;
  const lookup = async () => {
    const o = await call(
      () => provider.lookup(rec.clientRef, ctx),
      deps,
      ctx.credentials
    );
    other = anotherSale(o, request, mayBeIssued(queued), ctx.credentials);
    return o;
  };
  let outcome: IssueOutcome | { status: 'not-found' } = await lookup();
  let sent = false;
  if (
    outcome.status === 'unknown' &&
    !mayBeIssued(queued) &&
    !otherInvoiceOf(queued)
  ) {
    const { why } = outcome;
    await deps.enqueue(() => noAnswer(fyo, queued, why));
    return false;
  }
  if (outcome.status === 'not-found' && otherInvoiceOf(queued))
    outcome = {
      status: 'unknown',
      why: 'the provider had another e-invoice under this id and now finds none: nothing was sent',
    };
  if (outcome.status === 'not-found') {
    // core r118: sent before, found nowhere at the provider: never sent
    // again under a signed symbol today's checks refuse.
    const refusedAfterLookup = again
      ? await deps.enqueue(() => refusedSignedSymbol(fyo, rec.invoice))
      : null;
    if (refusedAfterLookup) {
      const looked = rec;
      await deps.enqueue(() =>
        update(
          fyo,
          looked,
          {
            status: 'refused',
            errorCode: 'PACIOLI_SERIES_REFUSED',
            errorMessage: refusedAfterLookup,
          },
          'not-sent',
          { code: 'PACIOLI_SERIES_REFUSED', afterLookup: 'not-found' }
        )
      );
      return true;
    }
    const looked = rec;
    const sending = await deps.enqueue(async () => {
      // Marked as a copy while the provider was asked, or others were queued:
      // they come first.
      if ((await sendsNothing(fyo)) || (await notAskedYet(fyo, queued, deps))) {
        await update(fyo, queued, { status: 'queued' }, 'not-found');
        return null;
      }
      return await update(
        fyo,
        looked,
        { attempts: looked.attempts + 1 },
        'sending',
        { afterLookup: 'not-found' }
      );
    });
    if (!sending) return true;
    rec = sending;
    sent = true;
    outcome = await call(
      () => provider.issue(request, ctx),
      deps,
      ctx.credentials
    );
    if (outcome.status === 'duplicate') {
      outcome = await lookup();
      if (outcome.status === 'not-found')
        outcome = {
          status: 'unknown',
          why: 'the provider said it has this invoice but its lookup found none',
        };
    }
  }
  const final = outcome;
  const done = rec;
  const found = other as OtherInvoice | null;
  if (found) {
    await deps.enqueue(() => askWhose(fyo, done, found));
    return true;
  }
  const values = valuesOf(final, ctx.credentials);
  // The lookup was refused (the account, say): that isn't the invoice's answer.
  if (values.status === 'refused' && !sent) values.status = notIssued(done);
  await deps.enqueue(() =>
    update(fyo, done, values, final.status, {
      sent,
      ...(again ? { lookedUp: true } : {}),
    })
  );
  return true;
}

/** What a lookup found, when it isn't, or may not be, `request`'s own. */
function anotherSale(
  o: LookupOutcome,
  request: IssueRequest,
  sentBefore: boolean,
  creds: ProviderCredentials
): OtherInvoice | null {
  if (o.status !== 'issued' && o.status !== 'awaiting-code') return null;
  const { rows, differs, enough } = compareHeld(request, o.holds);
  if (!differs && (enough || sentBefore)) return null;
  const said = (v: string) => maskProviderText(v, creds);
  return {
    series: said(o.series),
    number: said(o.number),
    rows: rows.map((r) => ({
      ...r,
      provider:
        r.provider && r.provider.split('\n').slice(0, 50).map(said).join('\n'),
    })),
    tooLittle: !differs,
  };
}

/** Kept as a question, with both sides; from here on nothing more is sent. */
const askWhose = (fyo: Fyo, rec: IssueRecord, other: OtherInvoice) =>
  withDbTransaction(fyo, async () => {
    await needVersion(fyo, OTHER_EINVOICE_NEED);
    await update(
      fyo,
      rec,
      {
        status: 'unknown',
        errorCode: OTHER_INVOICE,
        errorMessage: `The provider already has e-invoice ${other.series} ${
          other.number
        } under ${rec.invoice}'s id, and ${
          other.tooLittle
            ? "doesn't tell enough to say that it is the same one"
            : 'it differs from the invoice in the books'
        }. Pacioli sends no e-invoices from this company file until that is settled.`,
      },
      OTHER_EVENT,
      { ...other }
    );
  });

async function checkCode(fyo: Fyo, rec: IssueRecord, deps: WorkerDeps) {
  const provider = deps.provider(rec.provider);
  const credentials = deps.credentials(rec.provider);
  if (!provider?.authorityCode || !credentials || !rec.providerRef) return;
  const settings = await deps.enqueue(() => einvoiceSettings(fyo));
  const ctx: ProviderContext = {
    credentials,
    environment: settings?.environment ?? 'sandbox',
  };
  const ref = rec.providerRef;
  if (await deps.enqueue(() => sendsNothing(fyo))) return;
  const o = await call(
    () => provider.authorityCode!(ref, ctx),
    deps,
    credentials
  );
  // Only a code moves it on; anything else waits for the next check.
  if (o.status === 'issued' && o.authorityCode)
    await deps.enqueue(() =>
      update(fyo, rec, valuesOf(o, credentials), 'authority-code')
    );
}

export class RetryRefused extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/**
 * The owner's retry (#114): a refused or unknown record is queued again.
 * Its next send looks the invoice up with the provider first, so an
 * invoice issued but not heard back about is found, never issued twice.
 * Where the provider holds another sale's, it is only asked again.
 */
export async function retryIssue(
  fyo: Fyo,
  invoice: string,
  who: { approverId: string; approverKind: string; reason: string }
): Promise<IssueRecord> {
  refuseToSend(await companyCopy(fyo));
  const rec = await issueOf(fyo, invoice);
  if (!rec)
    throw new RetryRefused(
      'NOT_FOUND',
      `${invoice} has no e-invoice record: it isn't posted, or isn't one Pacioli issues (e-invoicing off, before einvoiceFrom, a till sale, issued elsewhere, or a credit note without an adjusting e-invoice).`
    );
  if (!['refused', 'unknown', 'held'].includes(rec.status))
    throw new RetryRefused(
      'CONFLICT',
      `${invoice}'s e-invoice is ${rec.status}: only a refused, unknown or held one is retried.`
    );
  // core-dev's reading S3-3: a refused e-invoice's invoice may be cancelled
  // (round 2: nothing was issued). A retry then would issue an e-invoice for
  // a cancelled invoice.
  if (!(await postedNow(fyo, invoice)))
    throw new RetryRefused(
      'CONFLICT',
      `${invoice} is cancelled in the books: there is nothing to issue, so its ${rec.status} e-invoice isn't retried. Nothing was queued.`
    );
  // contract-114-6a §5: an original with a posted credit note against it (one
  // posted before 6a, while this e-invoice was refused or unknown): a retry
  // would issue the full amount next to the decrease.
  if (rec.kind === 'original') {
    const notes = await postedCreditNotesOf(fyo, invoice);
    if (notes.length)
      throw new RetryRefused(
        'CONFLICT',
        `${invoice} has a posted credit note (${notes.join(
          ', '
        )}) made while its e-invoice was ${
          rec.status
        }; retrying would issue the full amount next to it. Cancel the credit note first, then retry. Nothing was queued.`
      );
  }
  return update(
    fyo,
    rec,
    { status: 'queued', errorCode: null, errorMessage: null },
    rec.status === 'held' ? 'released' : 'retry',
    { by: who.approverId, kind: who.approverKind, reason: who.reason }
  );
}
