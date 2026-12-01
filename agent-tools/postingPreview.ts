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
 */
import { createHash } from 'crypto';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { NotFoundError } from 'fyo/utils/errors';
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
        }[];
      } | null>;
    }
  ).getPosting()) ?? { entries: [] };
  const d = decimalsOf(fyo);
  const rows = new Map<
    string,
    { account: string; party: string | null; debit: Units; credit: Units }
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
    const key = `${account}\u0000${party ?? ''}`;
    const r = rows.get(key) ?? { account, party, debit: ZERO, credit: ZERO };
    r.debit += units(e.debit);
    r.credit += units(e.credit);
    rows.set(key, r);
  }
  return [...rows.values()]
    .filter((r) => r.debit !== ZERO || r.credit !== ZERO)
    .sort((a, b) =>
      a.account === b.account
        ? (a.party ?? '').localeCompare(b.party ?? '')
        : a.account.localeCompare(b.account)
    )
    .map((r) => ({
      account: r.account,
      party: r.party,
      debit: formatUnits(r.debit),
      credit: formatUnits(r.credit),
    }));
}

/**
 * The first line (by account and party) where `now` differs from
 * `approved`, or null when they are equal.
 */
export function postingDifference(
  approved: PostingLine[],
  now: PostingLine[],
  format: (amount: string) => string = (a) => a
): {
  account: string;
  party: string | null;
  approved: string;
  now: string;
} | null {
  const key = (l: PostingLine) => `${l.account}\u0000${l.party ?? ''}`;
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
    } posts differently than approved in ${where}: ${d.account}${
      d.party ? ` (${d.party})` : ''
    } ${d.approved} approved, ${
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
