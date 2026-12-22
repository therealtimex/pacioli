/**
 * What a document posts, as approved (#21, lead r11 item 7; lead r13 item 1).
 *
 * A batch item (since r11) and a single approval (since r13) store what
 * their document posts when it is requested (`postingOf`) and sign it with
 * the decision. At posting the gate compares it with what the document posts
 * then (`postingDifference`), and refuses a difference with one
 * APPROVAL_STALE for both paths (`postsDifferentlyError`). This covers what
 * the content hash does not: master data outside the content, such as the
 * write-off or round-off account, or a stock cost.
 *
 * #42 P4 (lead r113/r114): a row is kept apart per cost centre and
 * project too, each only when set (P2 puts them on income and expense rows
 * only), so the Human approves the split itself. A document without them
 * gives the same rows, and hash, as before. An approval stored before
 * (no dimension key on any row) is compared with the rows summed back
 * without them; its content hash (shape 5) still covers each line's
 * dimensions.
 *
 * #90 (lead core2-task r116, agent-dev's reading P1): a row is kept apart
 * per donor restriction too, only when set, as LedgerPosting splits it: a
 * release previews as Dr 4800 naming the restriction and Cr 4800 naming
 * none, and a restriction switched after the approval posts differently.
 * A document naming none gives the same rows, and hash, as before.
 */
import { createHash } from 'crypto';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { NotFoundError, ValidationError } from 'fyo/utils/errors';
import { decimalsOf } from 'models/inventory/valuation';
import { Units, ZERO, formatUnits, parseUnits } from './decimal';
import { AgentToolError, fieldError } from './errors';
import { canonical } from './store';

const u = (v: unknown) => parseUnits(v ?? '0') ?? ZERO;

/** A normalised ledger line: amounts at the minor unit, as strings. */
export interface PostingLine {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  /** #42 P4: only when set. */
  costCenter?: string;
  project?: string;
  /** #90: only when set. */
  donorRestriction?: string;
}

/**
 * #42 P4: a row's key: account, party, and its dimensions when set (#90:
 * the donor restriction among them).
 */
function lineKey(l: {
  account: string;
  party: string | null;
  costCenter?: string | null;
  project?: string | null;
  donorRestriction?: string | null;
}): string {
  const base = `${l.account}\u0000${l.party ?? ''}`;
  if (!l.costCenter && !l.project && !l.donorRestriction) return base;
  const dims = `${base}\u0001${l.costCenter ?? ''}\u0001${l.project ?? ''}`;
  return l.donorRestriction ? `${dims}\u0001${l.donorRestriction}` : dims;
}

/** #42 P4: whether a stored posting has the dimension split (any key). */
function hasDimensions(posting: PostingLine[]): boolean {
  return posting.some(
    (l) => 'costCenter' in l || 'project' in l || 'donorRestriction' in l
  );
}

/**
 * #42 P4: `posting` summed back without dimensions, the shape of a posting
 * stored before them (one row per account and party).
 */
export function withoutDimensions(posting: PostingLine[]): PostingLine[] {
  const rows = new Map<
    string,
    { account: string; party: string | null; debit: Units; credit: Units }
  >();
  for (const l of posting) {
    const key = lineKey({ account: l.account, party: l.party });
    const r = rows.get(key) ?? {
      account: l.account,
      party: l.party,
      debit: ZERO,
      credit: ZERO,
    };
    r.debit += u(l.debit);
    r.credit += u(l.credit);
    rows.set(key, r);
  }
  return sortLines(
    [...rows.values()].map((r) => ({
      account: r.account,
      party: r.party,
      debit: formatUnits(r.debit),
      credit: formatUnits(r.credit),
    }))
  );
}

function sortLines(lines: PostingLine[]): PostingLine[] {
  const cmp = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? '').localeCompare(b ?? '');
  return lines.sort(
    (a, b) =>
      cmp(a.account, b.account) ||
      cmp(a.party, b.party) ||
      cmp(a.costCenter, b.costCenter) ||
      cmp(a.project, b.project) ||
      cmp(a.donorRestriction, b.donorRestriction)
  );
}

/**
 * #42 P4: a row as words: "6420 (party X; cost centre A; project P)"; #90:
 * "4800 (donor restriction R)".
 */
export function lineLabel(l: {
  account: string;
  party: string | null;
  costCenter?: string | null;
  project?: string | null;
  donorRestriction?: string | null;
}): string {
  const parts = [
    ...(l.party ? [l.party] : []),
    ...(l.costCenter ? [`cost centre ${l.costCenter}`] : []),
    ...(l.project ? [`project ${l.project}`] : []),
    ...(l.donorRestriction ? [`donor restriction ${l.donorRestriction}`] : []),
  ];
  return parts.length ? `${l.account} (${parts.join('; ')})` : l.account;
}

export function postingHashOf(posting: PostingLine[] | null): string | null {
  if (!posting) return null;
  return createHash('sha256').update(canonical(posting)).digest('hex');
}

/**
 * What a document posts now: its getPosting() entries per account and
 * party, debit and credit summed apart, at the company currency's minor
 * unit, zero lines dropped, sorted. The same function previews at the
 * request and checks at posting, so equal means exactly equal.
 */
export async function postingOf(doc: Doc): Promise<PostingLine[]> {
  const fyo = doc.fyo;
  const posting = (await (
    doc as unknown as {
      getPosting(): Promise<{
        entries: {
          account?: string;
          party?: string;
          debit?: unknown;
          credit?: unknown;
          costCenter?: string | null;
          project?: string | null;
          donorRestriction?: string | null;
        }[];
      } | null>;
    }
  ).getPosting()) ?? { entries: [] };
  const d = decimalsOf(fyo);
  const rows = new Map<
    string,
    {
      account: string;
      party: string | null;
      costCenter: string | null;
      project: string | null;
      donorRestriction: string | null;
      debit: Units;
      credit: Units;
    }
  >();
  const units = (v: unknown) =>
    parseUnits(
      fyo
        .pesa((isPesa(v) ? v.store : (v as string | number | undefined)) ?? 0)
        .round(d)
    ) ?? ZERO;
  for (const e of posting.entries) {
    const account = String(e.account ?? '');
    const party = e.party ? String(e.party) : null;
    // #42 P4: the row's dimensions (P2 sets them on income and expense
    // rows only), each only when set.
    const costCenter = e.costCenter ? String(e.costCenter) : null;
    const project = e.project ? String(e.project) : null;
    // #90: the row's donor restriction, only when set.
    const donorRestriction = e.donorRestriction
      ? String(e.donorRestriction)
      : null;
    const key = lineKey({
      account,
      party,
      costCenter,
      project,
      donorRestriction,
    });
    const r = rows.get(key) ?? {
      account,
      party,
      costCenter,
      project,
      donorRestriction,
      debit: ZERO,
      credit: ZERO,
    };
    r.debit += units(e.debit);
    r.credit += units(e.credit);
    rows.set(key, r);
  }
  return sortLines(
    [...rows.values()]
      .filter((r) => r.debit !== ZERO || r.credit !== ZERO)
      .map((r) => ({
        account: r.account,
        party: r.party,
        debit: formatUnits(r.debit),
        credit: formatUnits(r.credit),
        ...(r.costCenter ? { costCenter: r.costCenter } : {}),
        ...(r.project ? { project: r.project } : {}),
        ...(r.donorRestriction ? { donorRestriction: r.donorRestriction } : {}),
      }))
  );
}

/**
 * The first line (by account, party and, #42 P4, dimensions) where `now`
 * differs from `approved`, or null when they are equal. An approved
 * posting stored without dimensions (before #42 P4) is compared with `now`
 * summed back without them.
 */
export function postingDifference(
  approved: PostingLine[],
  current: PostingLine[],
  format: (amount: string) => string = (a) => a
): {
  account: string;
  party: string | null;
  costCenter?: string;
  project?: string;
  donorRestriction?: string;
  approved: string;
  now: string;
} | null {
  const now = hasDimensions(approved) ? current : withoutDimensions(current);
  const key = lineKey;
  const a = new Map(approved.map((l) => [key(l), l]));
  const b = new Map(now.map((l) => [key(l), l]));
  const side = (l?: PostingLine) =>
    !l
      ? 'nothing'
      : u(l.debit) !== ZERO && u(l.credit) !== ZERO
      ? `Dr ${format(l.debit)} / Cr ${format(l.credit)}`
      : u(l.debit) !== ZERO
      ? `Dr ${format(l.debit)}`
      : `Cr ${format(l.credit)}`;
  for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const x = a.get(k);
    const y = b.get(k);
    if (x && y && x.debit === y.debit && x.credit === y.credit) continue;
    const l = (x ?? y)!;
    return {
      account: l.account,
      party: l.party,
      ...(l.costCenter ? { costCenter: l.costCenter } : {}),
      ...(l.project ? { project: l.project } : {}),
      ...(l.donorRestriction ? { donorRestriction: l.donorRestriction } : {}),
      approved: side(x),
      now: side(y),
    };
  }
  return null;
}

/** A stored posting (JSON text); null when absent or not a list. */
export function parsePosting(value: unknown): PostingLine[] | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value as string) as unknown;
    return Array.isArray(parsed) ? (parsed as PostingLine[]) : null;
  } catch {
    return null;
  }
}

export type PostingDifference = NonNullable<
  ReturnType<typeof postingDifference>
>;

/**
 * The one APPROVAL_STALE for a document that posts differently than
 * approved, in a batch or by a single approval: it names the first
 * differing account, approved vs now, and what to do.
 */
export function postsDifferentlyError(args: {
  schemaName: string;
  name: string;
  /** A single approval (`APR-…`) or the batches (`APB-…`) it differs from. */
  approvalId?: string;
  batchIds?: string[];
  difference: PostingDifference;
  /** The till session, when the document is one of its drafts. */
  till?: string | null;
}): AgentToolError {
  const d = args.difference;
  const where = args.approvalId
    ? `approval ${args.approvalId}`
    : `batch ${(args.batchIds ?? [])[0]}`;
  const again = args.till
    ? `the cashier requests till session ${args.till}'s batch again (closing): a new request takes fresh previews.`
    : args.approvalId
    ? 'request approval again: a new request takes a fresh preview.'
    : 'request the batch again: a new request takes fresh previews.';
  return new AgentToolError(
    'APPROVAL_STALE',
    `${args.schemaName} ${
      args.name
    } posts differently than approved in ${where}: ${lineLabel(d)} ${
      d.approved
    } approved, ${
      d.now
    } now. Something it depends on changed after the request (a stock entry posted before it, master data). Nothing was posted; ${again}`,
    {
      field: 'name',
      schemaName: args.schemaName,
      documentName: args.name,
      ...(args.approvalId
        ? { approvalId: args.approvalId }
        : { batchIds: args.batchIds ?? [] }),
      difference: d,
    }
  );
}

/** Issue 215: a draft under review that posting would refuse now, and why. */
export interface CantPost {
  schemaName: string;
  name: string;
  /** The core's words. */
  message: string;
  /** A return: what it returns against, to name it so. */
  returnAgainst?: string;
  /** Issue 254: an invoice's (invoicePostable.ts); absent for goods. */
  code?: string;
  /** DISCOUNT_ACCOUNT_MISSING: the discount, formatted. */
  discount?: string;
}

/**
 * Issue 215: for pages that show a request: what `fn` gives, or the core's
 * words when a rule of the books refuses it now (goods to send back that
 * were sold meanwhile). Any other error is thrown. Only to show: the
 * request, the decision, the gate and posting ask the core itself, and are
 * refused.
 */
export async function orRefusal<T>(
  fn: () => Promise<T>
): Promise<{ value: T; refusal: null } | { value: null; refusal: string }> {
  try {
    return { value: await fn(), refusal: null };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { value: null, refusal: error.message };
  }
}

/** The posting settings a document can need and a company can lack. */
const POSTING_SETTINGS = [
  { field: 'writeOffAccount', label: 'Write Off Account' },
  { field: 'roundOffAccount', label: 'Round Off Account' },
] as const;

/**
 * Lead r14 (verifier-2 r41 note 2): `postingOf` at a request (a single
 * approval or a batch). A posting setting the document needs and the
 * company lacks (the write-off account for a payment with a write-off, the
 * round-off account) is refused as VALIDATION_ERROR with `field` and the
 * setting named, not the core's NOT_FOUND with no field. Every other error
 * is the core's, unchanged. The gate keeps calling `postingOf`.
 */
export async function requestPostingOf(doc: Doc): Promise<PostingLine[]> {
  try {
    return await postingOf(doc);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    const text = `${error.name} ${error.message}`;
    const settings = doc.fyo.singles.AccountingSettings as
      | Record<string, unknown>
      | undefined;
    const missing = POSTING_SETTINGS.find(
      (s) => text.includes(s.label) && !settings?.[s.field]
    );
    if (!missing) throw error;
    throw fieldError(
      missing.field,
      `${doc.schemaName} ${String(doc.name)} needs the ${
        missing.label
      } to post, and it is not set (Accounting Settings → ${
        missing.label
      }). Set it, then request again. Nothing was requested.`,
      'VALIDATION_ERROR',
      {
        setting: `AccountingSettings.${missing.field}`,
        schemaName: doc.schemaName,
        documentName: doc.name,
      }
    );
  }
}
