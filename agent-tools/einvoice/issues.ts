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
 *   anything else, and every send after the first looks up first. Only
 *   `not-found` sends again, with the same clientRef.
 * - **Retried only on the owner's action** (`retryIssue`): a refused or
 *   unknown record waits. Only the first send and the authority-code check
 *   of an issued invoice run on their own. Never for an invoice cancelled in
 *   the books (S3-3): the retry refuses it, and a send re-reads it first.
 * - **Credentials** come from `deps.credentials` (the environment) at each
 *   send and are never stored, logged or put in a message. A provider's own
 *   words (an error, or a refusal's message) are stored masked: first line,
 *   300 characters at most, the account's values as `***` (verifier-2 r96b).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { createHash } from 'crypto';
import { einvoiceSettings, EInvoiceSettings, originalRequest } from './request';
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
  | 'unknown';

export interface IssueRecord {
  name: string;
  invoice: string;
  kind: string;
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

export const issueName = (invoice: string) => `EINV-${invoice}-original`;

const FIELDS = [
  'name',
  'invoice',
  'kind',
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

/** Why a sales invoice is not one to issue (round 3: the status tool too). */
export type NotIssuedReason =
  | 'einvoicing-off'
  | 'draft'
  | 'cancelled'
  | 'no-date'
  | 'before-einvoice-from'
  | 'credit-note'
  | 'till-sale'
  | 'has-series'
  | 'not-signed';

/** The SalesInvoice fields whyNotIssued reads in every company. */
const SWEEP_FIELDS = [
  'name',
  'date',
  'submitted',
  'cancelled',
  'returnAgainst',
  'tillSession',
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
 * cancelled, dated from einvoiceFrom, an original (not a credit note), not a
 * till sale (plan §0 c), with no series or number already (issued
 * elsewhere: imported from XML), and approved with an e-invoice block
 * (`einvoiceSnapshot`: `not-signed` when its approval signed none, e.g.
 * posted before e-invoicing covered it). `r` holds `sweepFields(settings)`.
 */
export function whyNotIssued(
  r: Record<string, unknown>,
  settings: EInvoiceSettings | null
): NotIssuedReason | null {
  if (!settings) return 'einvoicing-off';
  if (!r.submitted) return 'draft';
  if (r.cancelled) return 'cancelled';
  const date = storedCalendarDate(r.date as string);
  if (!date) return 'no-date';
  if (date < settings.from) return 'before-einvoice-from';
  if (r.returnAgainst) return 'credit-note';
  if (r.tillSession) return 'till-sale';
  if (r.invoiceSeries || r.invoiceNumber) return 'has-series';
  if (typeof r.einvoiceSnapshot !== 'string' || !r.einvoiceSnapshot.trim())
    return 'not-signed';
  return null;
}

/**
 * The posted sales invoices to issue that have no record yet: queued, each
 * with its request stored (and its SHA-256), in date then name order.
 */
export async function sweep(fyo: Fyo): Promise<string[]> {
  const settings = await einvoiceSettings(fyo);
  if (!settings) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: sweepFields(settings),
    filters: { submitted: true, cancelled: false },
    orderBy: 'date',
    order: 'asc',
  })) as Record<string, unknown>[];
  const have = new Set(
    (
      (await fyo.db.getAllRaw(ISSUE, { fields: ['invoice'] })) as {
        invoice: string;
      }[]
    ).map((r) => r.invoice)
  );
  const queued: string[] = [];
  for (const r of rows) {
    const name = String(r.name);
    if (have.has(name) || whyNotIssued(r, settings)) continue;
    const req = await originalRequest(fyo, name, settings);
    const request = JSON.stringify(req);
    await fyo.doc
      .getNewDoc(ISSUE, {
        name: issueName(name),
        invoice: name,
        kind: 'original',
        provider: settings.provider,
        clientRef: req.clientRef,
        request,
        requestSha256: createHash('sha256').update(request).digest('hex'),
        status: 'queued',
        attempts: 0,
        events: JSON.stringify([
          { at: new Date().toISOString(), event: 'queued' },
        ]),
      })
      .sync();
    queued.push(name);
  }
  return queued;
}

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

async function work(fyo: Fyo, deps: WorkerDeps): Promise<void> {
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
  for (;;) {
    const next = await deps.enqueue(async () => {
      const queued = await listIssues(fyo, { status: 'queued' });
      if (queued[0]) return queued[0];
      const waiting = (await listIssues(fyo, { status: 'awaiting-code' })).find(
        (r) => !polled.has(r.name)
      );
      return waiting ?? null;
    });
    if (!next) return;
    if (next.status === 'awaiting-code') {
      polled.add(next.name);
      await checkCode(fyo, next, deps);
    } else await send(fyo, next, deps);
  }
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
      { status: 'refused', errorCode: code, errorMessage: message },
      'not-sent',
      { code }
    )
  );
}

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

async function send(fyo: Fyo, queued: IssueRecord, deps: WorkerDeps) {
  const c = await contextFor(fyo, queued, deps);
  if (!c) return;
  const { provider, ctx } = c;
  // Every send after the first looks up first; so does a duplicate.
  // verifier-2 r95 S2: `attempts` counts sends **started**, written before
  // the provider is called, so a send cut off by a stop (or never answered)
  // still counts, and the next one looks up first.
  const lookupFirst = queued.attempts > 0;
  const started = await deps.enqueue(async () => {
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
    const raw = (await fyo.db.get(ISSUE, queued.name)) as { request: string };
    const rec = await update(
      fyo,
      queued,
      lookupFirst
        ? { status: 'sending' }
        : { status: 'sending', attempts: queued.attempts + 1 },
      lookupFirst ? 'looking-up' : 'sending'
    );
    return { rec, request: JSON.parse(raw.request) as IssueRequest };
  });
  if (!started) return;
  const { request } = started;
  let { rec } = started;

  let outcome: IssueOutcome | { status: 'not-found' } = { status: 'not-found' };
  if (lookupFirst)
    outcome = await call(
      () => provider.lookup(rec.clientRef, ctx),
      deps,
      ctx.credentials
    );
  let sent = false;
  if (outcome.status === 'not-found') {
    sent = true;
    if (lookupFirst) {
      const looked = rec;
      rec = await deps.enqueue(() =>
        update(fyo, looked, { attempts: looked.attempts + 1 }, 'sending', {
          afterLookup: 'not-found',
        })
      );
    }
    outcome = await call(
      () => provider.issue(request, ctx),
      deps,
      ctx.credentials
    );
    if (outcome.status === 'duplicate') {
      outcome = await call(
        () => provider.lookup(rec.clientRef, ctx),
        deps,
        ctx.credentials
      );
      if (outcome.status === 'not-found')
        outcome = {
          status: 'unknown',
          why: 'the provider said it has this invoice but its lookup found none',
        };
    }
  }
  const final = outcome;
  const done = rec;
  await deps.enqueue(() =>
    update(
      fyo,
      done,
      valuesOf(final, ctx.credentials),
      final.status === 'unknown' ? 'unknown' : final.status,
      { sent, ...(lookupFirst ? { lookedUp: true } : {}) }
    )
  );
}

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
 */
export async function retryIssue(
  fyo: Fyo,
  invoice: string,
  who: { approverId: string; approverKind: string; reason: string }
): Promise<IssueRecord> {
  const rec = await issueOf(fyo, invoice);
  if (!rec)
    throw new RetryRefused(
      'NOT_FOUND',
      `${invoice} has no e-invoice record: it isn't posted, or isn't one Pacioli issues (e-invoicing off, before einvoiceFrom, a credit note, a till sale, or issued elsewhere).`
    );
  if (rec.status !== 'refused' && rec.status !== 'unknown')
    throw new RetryRefused(
      'CONFLICT',
      `${invoice}'s e-invoice is ${rec.status}: only a refused or unknown one is retried.`
    );
  // core-dev's reading S3-3: a refused e-invoice's invoice may be cancelled
  // (round 2: nothing was issued). A retry then would issue an e-invoice for
  // a cancelled invoice.
  if (!(await postedNow(fyo, invoice)))
    throw new RetryRefused(
      'CONFLICT',
      `${invoice} is cancelled in the books: there is nothing to issue, so its ${rec.status} e-invoice isn't retried. Nothing was queued.`
    );
  return update(
    fyo,
    rec,
    { status: 'queued', errorCode: null, errorMessage: null },
    'retry',
    { by: who.approverId, kind: who.approverKind, reason: who.reason }
  );
}
