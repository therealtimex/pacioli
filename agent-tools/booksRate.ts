/**
 * Issue 378, A.1: the books' rate of a currency, for one approval rule. A
 * rule counts a foreign document at no more than 5 percent below what this
 * rate gives (ruleCounted.ts), so the rate a document gives itself can't
 * bring it below a limit.
 *
 * - **From the documents' own rates, never the ledger's quotient:** an
 *   invoice's or a note's `exchangeRate`, and a journal entry line's; a line
 *   without one gives its amount over its foreign amount, if they aren't
 *   tiny (`lineRate`).
 * - **Only where somebody the rule names approved it:** a decision that
 *   verifies (the approval's or its batch's signature), by a person in the
 *   rule's list, whose signed content has the rate the document posted with.
 *   Read from the signed snapshot, so a posted invoice whose lines changed
 *   since (issue 384) keeps its rate. Before the company had rules, whoever
 *   could approve could approve everything: a document posted then, or a
 *   decision made then, counts for every rule.
 * - **A rule that asks for a passkey** (issue 360) is there because a program
 *   may have the approver key, and a document below its limit needs no
 *   passkey. So only a decision that meets that rule as it is now gives it a
 *   rate: with a passkey that still counts, and none from before the rules.
 *   The others above may raise that rate, never give it: leaving them out
 *   could lower it, as the highest counts.
 * - **Posted documents:** not cancelled ones, not the document being judged
 *   and none of the same batch, so a batch can't move its own count.
 * - **Two windows,** the 30 days up to the document's date and the 30 days
 *   up to today. Each gives its highest rate that counts, or if it holds
 *   none, the last one before it. The higher of the two counts. The highest,
 *   so posting more documents dilutes nothing; a mistyped high rate stops
 *   counting when its document is cancelled.
 *
 * The documents are read once per currency and the decisions once per
 * request (requestReads.ts); a decision is verified only when its document's
 * rate is the next candidate, from the highest down.
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import { currencyDecimals } from 'models/baseModels/JournalEntry/foreignCurrency';
import { keptInRequest } from 'models/requestReads';
import { ModelNameEnum } from 'models/types';
import { OWNER } from './approvalRuleShape';
import { firstRulesSetAt } from './approvalRules';
import {
  AGENT_APPROVAL,
  APPROVAL_SIGNED_FIELDS,
  contentHashOf,
  documentContentOf,
  requireApproverToken,
  rowToApproval,
  signatureValid,
} from './approvals';
import {
  AGENT_APPROVAL_BATCH,
  AGENT_APPROVAL_BATCH_ITEM,
  batchHashOf,
  batchSignatureValid,
  getBatch,
  getBatchItems,
} from './batches';
import type { Units } from './decimal';
import { abs, formatUnits, parseUnits, SCALE, ZERO } from './decimal';
import { companyCurrency } from './helpers';
import { passkeyOfDecision } from './passkeyDecision';
import { readPasskeysAgain } from './passkeys';
import type { Decided } from './ruleJudgement';
import type { Judged } from './ruleCounted';
import { INVOICES } from './ruleCounted';
import { whatWasApproved } from './ruleJudgement';
import type { BooksRate, Counted } from './viewTypes';

/** How far below the books' rate a count may be (A.2) and B's warning. */
export const RATE_TOLERANCE_PERCENT = 5n;
export const RATE_WINDOW_DAYS = 30;

const ONE = 10n ** BigInt(SCALE);

/** Who decided, as `inList` reads it, and whether it was before the rules. */
interface Decider {
  approverKind: string | null;
  approverCredential: string | null;
  rulesVersion: number | null;
  decidedAt: string | null;
  /** Whether it names a passkey; `usablePasskey` says whether that counts. */
  passkey: boolean;
  /** What was signed of the document, or null if it doesn't verify. */
  signed: () => Promise<Signed | null>;
}

interface Signed {
  content: Record<string, unknown>;
  /** The approval or the batch. */
  by: Decided;
}

interface Candidate {
  schemaName: string;
  name: string;
  date: string;
  rate: Units;
  /** Before the rules: the document was last changed then. */
  modified: string;
  /** Whether signed content has the rate this document posted with. */
  hasRate: (signed: Record<string, unknown>) => boolean;
}

/** What a rule asks of a rate's document: its list of approvers. */
export interface RateRule {
  approvers: readonly string[];
  passkey?: boolean;
  deviceBound?: boolean;
}

const key = (schemaName: string, name: string) => `${schemaName}\u0000${name}`;
const text = (v: unknown) =>
  v === null || v === undefined ? null : parseUnits(String(v));

/**
 * The rate of a journal entry line: its own, or its amount over its foreign
 * amount, if the amount is at least 10 of the smallest unit of the company's
 * currency and the foreign amount at least 1. Null when it gives none.
 */
export function lineRate(
  row: Record<string, unknown>,
  decimals: number
): Units | null {
  const own = text(row.exchangeRate);
  if (own !== null && own > ZERO) return own;
  const given = abs(text(row.debit) ?? ZERO) + abs(text(row.credit) ?? ZERO);
  const foreign =
    abs(text(row.foreignDebit) ?? ZERO) + abs(text(row.foreignCredit) ?? ZERO);
  const tiny = (10n * ONE) / 10n ** BigInt(decimals);
  if (given < tiny || foreign < ONE) return null;
  return (given * ONE) / foreign;
}

/** Every posted document's rate in `currency`, read once per request. */
function candidatesOf(fyo: Fyo, currency: string): Promise<Candidate[]> {
  return keptInRequest(
    fyo,
    `booksRateDocuments:${currency}`,
    () => readCandidates(fyo, currency),
    [
      ModelNameEnum.SalesInvoice,
      ModelNameEnum.PurchaseInvoice,
      ModelNameEnum.JournalEntry,
      ModelNameEnum.JournalEntryAccount,
    ]
  );
}

async function readCandidates(
  fyo: Fyo,
  currency: string
): Promise<Candidate[]> {
  const found: Candidate[] = [];
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ])
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'exchangeRate', 'modified'],
      filters: { currency, submitted: true, cancelled: false },
    })) as Record<string, unknown>[]) {
      const rate = text(r.exchangeRate);
      if (rate === null || rate <= ZERO) continue;
      found.push({
        schemaName,
        name: String(r.name),
        date: String(r.date).slice(0, 10),
        rate,
        modified: String(r.modified ?? ''),
        hasRate: (s) =>
          s.currency === currency && text(s.exchangeRate) === rate,
      });
    }
  const decimals = currencyDecimals(companyCurrency(fyo));
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: [
      'parent',
      'debit',
      'credit',
      'foreignDebit',
      'foreignCredit',
      'exchangeRate',
    ],
    filters: { currency },
  })) as Record<string, unknown>[];
  if (!lines.length) return found;
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date', 'modified'],
        filters: {
          name: ['in', [...new Set(lines.map((l) => String(l.parent)))]],
          submitted: true,
          cancelled: false,
        },
      })) as Record<string, unknown>[]
    ).map((e) => [String(e.name), e])
  );
  const onLine = (s: Record<string, unknown>, rate: Units) =>
    ((s.accounts ?? []) as Record<string, unknown>[]).some(
      (row) => row.currency === currency && lineRate(row, decimals) === rate
    );
  for (const line of lines) {
    const entry = entries.get(String(line.parent));
    const rate = entry ? lineRate(line, decimals) : null;
    if (!entry || rate === null) continue;
    found.push({
      schemaName: ModelNameEnum.JournalEntry,
      name: String(entry.name),
      date: String(entry.date).slice(0, 10),
      rate,
      modified: String(entry.modified ?? ''),
      hasRate: (s) => onLine(s, rate),
    });
  }
  return found;
}

/** Every approved decision of a document, read once per request. */
function decisionsOf(fyo: Fyo): Promise<Map<string, Decider[]>> {
  return keptInRequest(fyo, 'booksRateDecisions', () => readDecisions(fyo), [
    AGENT_APPROVAL,
    AGENT_APPROVAL_BATCH,
    AGENT_APPROVAL_BATCH_ITEM,
  ]);
}

const once = <T>(read: () => Promise<T>) => {
  let kept: Promise<T> | null = null;
  return () => (kept ??= read());
};

async function readDecisions(fyo: Fyo): Promise<Map<string, Decider[]>> {
  const by = new Map<string, Decider[]>();
  const add = (k: string, d: Decider) => by.set(k, [...(by.get(k) ?? []), d]);
  const fields = [
    'name',
    'approverKind',
    'approverCredential',
    'rulesVersion',
    'decidedAt',
    'passkey',
  ];
  for (const r of (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: [...fields, 'referenceType', 'referenceName', 'action'],
    filters: { status: 'approved' },
  })) as Record<string, unknown>[]) {
    if (r.action === 'cancel' || r.action === 'confirm') continue;
    add(key(String(r.referenceType), String(r.referenceName)), {
      ...deciderOf(r),
      signed: once(() => signedApproval(fyo, String(r.name))),
    });
  }
  const batches = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields,
    filters: { status: 'approved' },
  })) as Record<string, unknown>[];
  if (!batches.length) return by;
  const items = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['batch', 'referenceType', 'referenceName'],
    filters: { batch: ['in', batches.map((b) => String(b.name))] },
  })) as Record<string, unknown>[];
  const batchOf = new Map(batches.map((b) => [String(b.name), b]));
  const verified = new Map<string, () => Promise<BatchContent>>();
  for (const i of items) {
    const id = String(i.batch);
    if (!verified.has(id))
      verified.set(
        id,
        once(() => signedBatch(fyo, id))
      );
    const k = key(String(i.referenceType), String(i.referenceName));
    add(k, {
      ...deciderOf(batchOf.get(id)!),
      signed: async () => {
        const batch = await verified.get(id)!();
        const content = batch?.contents.get(k);
        return batch && content ? { content, by: batch.by } : null;
      },
    });
  }
  return by;
}

const deciderOf = (r: Record<string, unknown>) => ({
  approverKind: (r.approverKind as string) || null,
  approverCredential: (r.approverCredential as string) || null,
  rulesVersion: Number(r.rulesVersion) || null,
  decidedAt: r.decidedAt ? String(r.decidedAt) : null,
  passkey: !!r.passkey,
});

/** An approval's signed document content, if it verifies. */
async function signedApproval(fyo: Fyo, id: string): Promise<Signed | null> {
  const [row] = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: [
      ...new Set([
        ...APPROVAL_SIGNED_FIELDS,
        'action',
        'snapshot',
        'passkeyAssertion',
      ]),
    ],
    filters: { name: id },
  })) as Record<string, unknown>[];
  if (!row) return null;
  const a = rowToApproval(row);
  if (!signatureValid(requireApproverToken(fyo), a)) return null;
  const content = verifiedContent(a.contentHash, a.snapshot);
  return content && { content, by: a };
}

type BatchContent = {
  contents: Map<string, Record<string, unknown>>;
  by: Decided;
} | null;

/** A batch's signed contents, by document, if the batch verifies. */
async function signedBatch(fyo: Fyo, id: string): Promise<BatchContent> {
  const b = await getBatch(fyo, id);
  if (!b || !batchSignatureValid(requireApproverToken(fyo), b)) return null;
  const items = await getBatchItems(fyo, id);
  if (batchHashOf(items) !== b.batchHash) return null;
  const all = new Map<string, Record<string, unknown>>();
  for (const i of items) {
    const content = verifiedContent(i.contentHash, i.snapshot);
    if (content) all.set(key(i.schemaName, i.name), content);
  }
  return { contents: all, by: b };
}

/** The snapshot's document content, if it is what the hash was taken of. */
function verifiedContent(
  hash: string | null | undefined,
  snapshot: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!snapshot || !hash || contentHashOf(snapshot) !== hash) return null;
  return documentContentOf(snapshot) ?? null;
}

/**
 * Whether the passkey of a decision counts for a rule now. `posted` is left
 * out on purpose, though the document has posted: that asks whether it may
 * stay, and takes a passkey that was revoked, or whose chain was started
 * anew, since. A doubted device lends no rate.
 */
async function usablePasskey(
  fyo: Fyo,
  by: Decided,
  { deviceBound }: RateRule
): Promise<boolean> {
  const signed = passkeyOfDecision(
    await readPasskeysAgain(fyo),
    by,
    await whatWasApproved(fyo, by)
  );
  return signed.ok && (!deviceBound || signed.deviceBound);
}

/** The days a window starts and ends, as YYYY-MM-DD. */
const windowOf = (end: string) => ({
  from: DateTime.fromISO(end).minus({ days: RATE_WINDOW_DAYS }).toISODate()!,
  to: end,
});

async function first<T>(
  all: readonly T[],
  test: (one: T) => Promise<boolean>
): Promise<T | null> {
  for (const one of all) if (await test(one)) return one;
  return null;
}

/**
 * The books' rate of `currency` for `rule`, for a document dated `date`;
 * null when no document gives one (A.3: then it counts above every limit).
 * `exclude`: the documents being judged, by `schemaName` and `name`.
 */
export async function booksRateOf(
  fyo: Fyo,
  currency: string,
  date: string,
  rule: RateRule,
  exclude: readonly { schemaName: string; name: string }[] = []
): Promise<BooksRate | null> {
  if (!currency || currency === companyCurrency(fyo)) return null;
  const left = new Set(exclude.map((d) => key(d.schemaName, d.name)));
  const all = (await candidatesOf(fyo, currency)).filter(
    (c) => !left.has(key(c.schemaName, c.name))
  );
  if (!all.length) return null;
  const decisions = await decisionsOf(fyo);
  const rulesSince = await firstRulesSetAt(fyo);
  const before = (at: string | null) =>
    !!rulesSince && !!at && Date.parse(at) < Date.parse(rulesSince);
  const inList = (d: Decider) =>
    d.approverKind === 'human' &&
    rule.approvers.includes(d.approverCredential ?? OWNER);
  /** By somebody the rule names, or from before the rules: the plan's. */
  const lends = async (c: Candidate) => {
    const ds = decisions.get(key(c.schemaName, c.name)) ?? [];
    if (!ds.length) return before(c.modified);
    for (const d of ds) {
      if (!inList(d) && (d.rulesVersion || !before(d.decidedAt))) continue;
      const signed = await d.signed();
      if (signed && c.hasRate(signed.content)) return true;
    }
    return false;
  };
  /** By one that meets a rule with a passkey; the cheap tests first. */
  const meets = async (c: Candidate) => {
    for (const d of decisions.get(key(c.schemaName, c.name)) ?? []) {
      if (!d.passkey || !inList(d)) continue;
      const signed = await d.signed();
      if (
        signed &&
        c.hasRate(signed.content) &&
        (await usablePasskey(fyo, signed.by, rule))
      )
        return true;
    }
    return false;
  };
  const byRate = [...all].sort((a, b) =>
    a.rate === b.rate ? (a.date < b.date ? 1 : -1) : a.rate < b.rate ? 1 : -1
  );
  const byDate = [...all].sort((a, b) => (a.date < b.date ? 1 : -1));
  const today = DateTime.local().toISODate()!;
  /** The higher of what the two windows give, of the documents that count. */
  const highest = async (counts: (c: Candidate) => Promise<boolean>) => {
    const seen = new Map<Candidate, Promise<boolean>>();
    const asked = (c: Candidate) => {
      if (!seen.has(c)) seen.set(c, counts(c));
      return seen.get(c)!;
    };
    let best: Candidate | null = null;
    for (const end of [date.slice(0, 10), today]) {
      const { from, to } = windowOf(end);
      const found =
        (await first(
          byRate.filter((c) => c.date >= from && c.date <= to),
          asked
        )) ??
        (await first(
          byDate.filter((c) => c.date < from),
          asked
        ));
      if (found && (!best || found.rate > best.rate)) best = found;
    }
    return best;
  };
  const given = rule.passkey ? await highest(meets) : null;
  if (rule.passkey && !given) return null;
  const lent = await highest(lends);
  const best = given && (!lent || given.rate >= lent.rate) ? given : lent;
  if (!best) return null;
  return {
    currency,
    rate: formatUnits(best.rate),
    document: { schemaName: best.schemaName, name: best.name, date: best.date },
  };
}

/**
 * A.2: what `counted` (the company's currency) becomes against `foreign` (the
 * document's currency) at the books' rate: the books' amount if `counted` is
 * more than 5 percent below it, else `counted` itself (null: unchanged).
 */
export function belowBooks(
  counted: Units,
  foreign: Units,
  rate: Units
): Units | null {
  const books = (abs(foreign) * rate) / ONE;
  return abs(counted) * 100n < books * (100n - RATE_TOLERANCE_PERCENT)
    ? books
    : null;
}

/**
 * What a document's one total is in another currency: an invoice's, a note's
 * or an order's, also when that is cancelled. Null for one in the company's
 * currency, and for the kinds that are counted by their lines.
 */
function foreignTotal(
  fyo: Fyo,
  d: Judged
): { currency: string; amount: Units | null; date: string } | null {
  if (
    !INVOICES.includes(d.schemaName) &&
    d.schemaName !== ModelNameEnum.PurchaseOrder
  )
    return null;
  const { currency, grandTotal, date } = documentContentOf(d.content);
  if (!currency || currency === companyCurrency(fyo)) return null;
  return {
    currency: String(currency),
    amount: text(grandTotal),
    date: String(date ?? ''),
  };
}

/**
 * A.2: what `rule` counts of a document whose own count is `own`: never more
 * than 5 percent below what the books' rate gives. Without such a rate (A.3)
 * it can't be compared, and counts as above every limit. `all`: everything
 * judged at once, none of which lends a rate to another.
 */
export async function countedAtBooks(
  fyo: Fyo,
  d: Judged,
  own: Counted,
  rule: RateRule,
  all: readonly Judged[]
): Promise<Counted> {
  const foreign = foreignTotal(fyo, d);
  const mine = text(own.amount);
  if (!foreign || mine === null) return own;
  const { currency, amount, date } = foreign;
  if (amount === ZERO) return own;
  const books = await booksRateOf(fyo, currency, date, rule, all);
  if (!books || amount === null)
    return { ...own, amount: null, why: 'NO_BOOKS_RATE', currency };
  const more = belowBooks(mine, amount, text(books.rate)!);
  return more === null
    ? own
    : {
        ...own,
        amount: formatUnits(more),
        why: 'BOOKS_RATE',
        booksRate: books,
      };
}
