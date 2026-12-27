/**
 * Task fa3 (#246 round 3): the depreciation double-booking warning where a
 * person decides (the approval, its batch, the draft's page) and in the
 * agent's approval answers. Read live from the draft's own rows and the
 * books as they are at the read; never stored, never part of what is
 * signed (snapshot, hash, posting), never a reason for staleness or a
 * refusal (lead's OK, answer 3). Nothing here writes.
 *
 * Two warnings, per asset the draft books depreciation for:
 *
 * - UNLINKED_DEPRECIATION (task fa1's rule): the asset's accumulated
 *   account holds entries naming no asset, from the asset's start to the
 *   draft's date: posted ones (less what a person's valid match took off,
 *   task fa2) and, in a batch, the batch's own unposted drafts (they post
 *   under the same decision; amendment C). The same net rule for both:
 *   credit − debit on the account, less the lines naming an asset, exact.
 *   `secondTime` says whether "this draft books it a second time" holds:
 *   false when the asset's basis changed (amendment D), as the draft may
 *   already count one of them.
 * - DEPRECIATION_BASIS_CHANGED (fa2 verifier follow-up 4): for a draft
 *   shaped as create_draft_depreciation makes it (type Depreciation Entry,
 *   on a month's last day, every line naming an asset on its expense
 *   account as a debit or its accumulated account as a credit, the two
 *   pairing), what it books for an asset differs from what the drafting
 *   would give now, more or less. Task fa5 (#250): it asks the drafting's
 *   own function (depreciationDue) with this draft left out, so a fresh
 *   draft never disagrees with its approval, and entries dated later count
 *   as drafting counts them. A manual or ambiguous shape gets no schedule
 *   conclusion.
 *
 * All or nothing (amendment G): any failure reading a document's warnings
 * gives `fixedAssetWarningsUnavailable` for that document, never a partial
 * list. A warning-free document gets neither key.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  FixedAssetRow,
  assetLiveAt,
  assetMatchBook,
  DepreciationDue,
  LaterDepreciation,
  depreciationDue,
  fixedAssets,
  isMonthEnd,
} from 'models/fixedAssets/fixedAssets';
import type { MatchBook } from 'models/fixedAssets/matches';
import { matchedOn } from 'models/fixedAssets/matches';
import {
  UnnamedEntry,
  amountIn,
  dayIn,
  unnamedEntries,
} from 'models/fixedAssets/reconciliation';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { moneyToString } from './money';

export const UNLINKED_DEPRECIATION = 'UNLINKED_DEPRECIATION';
export const DEPRECIATION_BASIS_CHANGED = 'DEPRECIATION_BASIS_CHANGED';
const DEPRECIATION_ENTRY = 'Depreciation Entry';

interface Words {
  en: string;
  vi: string;
}

/** One entry naming no asset, as a warning lists it. */
export interface UnnamedEntryOut {
  schemaName: string;
  name: string;
  date: string;
  /** What it holds on the account naming no asset, less valid matches. */
  amount: string;
  /** Posted, or a draft in the same batch (`inBatch`). */
  posted: boolean;
  inBatch: boolean;
  /**
   * Only when a person's valid match took part of it: what it holds
   * naming no asset before matches (`unnamed`) and what the matches took
   * (`matched`); `amount` = unnamed − matched.
   */
  partial?: { unnamed: string; matched: string };
}

/**
 * A journal entry dated after the draft whose expense lines name the
 * asset (not cancelled, outside this draft): `amount` is their net
 * debit, never zero. Drafting the month takes it into account (task fa5,
 * #250); an open one blocks a match too, so the way out depends on it.
 */
export interface LaterEntry {
  schemaName: 'JournalEntry';
  name: string;
  date: string;
  amount: string;
  /**
   * A person's valid match, dated after the draft, of an entry naming no
   * asset (in `laterPosted`): `name` and `date` are that entry's, `amount`
   * what the match gives this asset.
   */
  match?: true;
}

/** Later-dated depreciation for the asset, split posted and drafts. */
export interface LaterFacts {
  /** Unposted: while one is open, no match can be recorded. */
  laterDrafts: LaterEntry[];
  /** Posted, and valid matches. */
  laterPosted: LaterEntry[];
}

export interface UnlinkedWarning extends LaterFacts {
  code: typeof UNLINKED_DEPRECIATION;
  asset: string;
  account: string;
  entries: UnnamedEntryOut[];
  /** The sum of the entries' amounts. */
  amount: string;
  /** Of which posted, and of which drafts in the same batch. */
  postedAmount: string;
  inBatchAmount: string;
  /**
   * Whether "if any of it is the asset's depreciation, this draft books it
   * a second time" holds: false when the asset's basis changed.
   */
  secondTime: boolean;
  words: Words;
}

export type BasisReason = NonNullable<DepreciationDue['skip']>['reason'];

export interface BasisWarning extends LaterFacts {
  code: typeof DEPRECIATION_BASIS_CHANGED;
  asset: string;
  account: string;
  /** The draft's date (a month's last day). */
  date: string;
  /** What this draft books for the asset. */
  drafted: string;
  /** The schedule to `date` (0 with a reason). */
  schedule: string;
  /** Booked or drafted for it to `date` outside this draft, its opening too. */
  bookedOrDrafted: string;
  /**
   * Task fa5: how much of schedule − bookedOrDrafted the entries dated
   * later already hold (`laterDrafts`, `laterPosted`); 0 when none.
   */
  heldLater: string;
  /**
   * What drafting would give now (≤ 0: none): schedule − bookedOrDrafted −
   * heldLater.
   */
  due: string;
  /** Why the drafting skips the asset now; null when it doesn't. */
  reason: BasisReason | null;
  /** With `disposed` or `disposalDrafted`: the entry and its date. */
  disposal?: { entry: string; date: string };
  /** With `notInService`: its in-service date; `openingCovers`: opening. */
  inServiceDate?: string;
  openingDate?: string;
  /** Entries naming no asset are on the account too (listed separately). */
  unnamedAlso: boolean;
  words: Words;
}

export type FixedAssetWarning = UnlinkedWarning | BasisWarning;

/** A safe code only: the owner UI never shows it (amendment G). */
export interface FixedAssetWarningsUnavailable {
  code: string;
}

export interface FixedAssetWarningsRead {
  fixedAssetWarnings?: FixedAssetWarning[];
  /** The instant the warnings were read (ISO, UTC). */
  fixedAssetWarningsCheckedAt?: string;
  fixedAssetWarningsUnavailable?: FixedAssetWarningsUnavailable;
}

/** A read shared by every document of one response (amendment I). */
export interface WarningScope {
  book: MatchBook;
  assets: Map<string, FixedAssetRow>;
  /** Unnamed posted entries per account, before matches, to a date. */
  unnamed: Map<string, { asOf: string; entries: UnnamedEntry[] }>;
  /** The batch's documents (schemaName, name), when read for a batch. */
  batch?: { schemaName: string; name: string }[];
  /** The batch's own journal drafts' rows, read once. */
  batchRows?: Map<string, DraftRows>;
}

interface DraftRow {
  account: string;
  debit: Money;
  credit: Money;
  fixedAsset: string | null;
}

interface DraftRows {
  name: string;
  date: string;
  entryType: string;
  submitted: boolean;
  cancelled: boolean;
  rows: DraftRow[];
}

let fault: ((where: string, key: string) => void) | null = null;
/**
 * Tests only: throw at a named step (`scope`, `document`, `draft`,
 * `account`, `asset`) for a key (its name; `scope`'s is empty).
 */
export function setFixedAssetWarningsFaultForTests(
  f: ((where: string, key: string) => void) | null
) {
  fault = f;
}

export async function warningScope(
  fyo: Fyo,
  batch?: { schemaName: string; name: string }[]
): Promise<WarningScope> {
  fault?.('scope', '');
  return {
    book: await assetMatchBook(fyo),
    assets: new Map((await fixedAssets(fyo)).map((a) => [a.name, a])),
    unnamed: new Map(),
    ...(batch ? { batch, batchRows: new Map() } : {}),
  };
}

async function draftRows(fyo: Fyo, name: string): Promise<DraftRows | null> {
  fault?.('draft', name);
  const [head] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'entryType', 'submitted', 'cancelled'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!head) return null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['account', 'debit', 'credit', 'fixedAsset', 'idx'],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const m = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  return {
    name,
    date: storedCalendarDate(head.date as string) ?? '',
    entryType: String(head.entryType ?? ''),
    submitted: Boolean(head.submitted),
    cancelled: Boolean(head.cancelled),
    rows: rows.map((r) => ({
      account: String(r.account),
      debit: m(r.debit),
      credit: m(r.credit),
      fixedAsset: r.fixedAsset ? String(r.fixedAsset) : null,
    })),
  };
}

/**
 * Per asset named on the draft: what its lines net on its expense account
 * (debit − credit) and on its accumulated account (credit − debit), and
 * whether every line naming it is a debit on the one or a credit on the
 * other (the system shape).
 */
function assetLines(
  fyo: Fyo,
  d: DraftRows,
  assets: Map<string, FixedAssetRow>
) {
  const out = new Map<
    string,
    { expense: Money; accumulated: Money; shaped: boolean }
  >();
  for (const r of d.rows) {
    if (!r.fixedAsset) continue;
    const a = assets.get(r.fixedAsset);
    const e = out.get(r.fixedAsset) ?? {
      expense: fyo.pesa(0),
      accumulated: fyo.pesa(0),
      shaped: Boolean(a),
    };
    if (a && r.account === a.depreciationExpenseAccount) {
      e.expense = e.expense.add(r.debit).sub(r.credit);
      if (!r.credit.isZero() || !r.debit.isPositive()) e.shaped = false;
    } else if (a && r.account === a.accumulatedDepreciationAccount) {
      e.accumulated = e.accumulated.add(r.credit).sub(r.debit);
      if (!r.debit.isZero() || !r.credit.isPositive()) e.shaped = false;
    } else {
      e.shaped = false;
    }
    out.set(r.fixedAsset, e);
  }
  return out;
}

/**
 * The system shape (amendment E): Depreciation Entry, a month's last day,
 * every line naming a registered asset as a debit on its expense account
 * or a credit on its accumulated account, each asset's two sides equal
 * and positive.
 */
function systemShaped(
  d: DraftRows,
  lines: ReturnType<typeof assetLines>
): boolean {
  if (d.entryType !== DEPRECIATION_ENTRY || !isMonthEnd(d.date)) return false;
  if (!d.rows.length || d.rows.some((r) => !r.fixedAsset)) return false;
  for (const l of lines.values())
    if (!l.shaped || !l.expense.isPositive() || !l.expense.eq(l.accumulated))
      return false;
  return true;
}

/** An open draft of a month's depreciation: its date and assets; else null. */
export async function monthlyDraftOf(
  fyo: Fyo,
  name: string,
  scope: WarningScope
): Promise<{ date: string; assets: Set<string> } | null> {
  const d = await draftRows(fyo, name);
  if (!d || d.submitted || d.cancelled || !d.date) return null;
  const lines = assetLines(fyo, d, scope.assets);
  return systemShaped(d, lines)
    ? { date: d.date, assets: new Set(lines.keys()) }
    : null;
}

/** Posted unnamed entries on an account to `asOf`, before matches; once. */
async function postedUnnamed(
  fyo: Fyo,
  scope: WarningScope,
  account: string,
  asOf: string
): Promise<UnnamedEntry[]> {
  fault?.('account', account);
  const had = scope.unnamed.get(account);
  if (had && had.asOf >= asOf) return had.entries.filter((e) => e.date <= asOf);
  const entries = await unnamedEntries(fyo, account, asOf);
  scope.unnamed.set(account, { asOf, entries });
  return entries;
}

/** The batch's other unposted journal drafts naming no asset on `account`. */
async function batchUnnamed(
  fyo: Fyo,
  scope: WarningScope,
  self: string,
  account: string
): Promise<UnnamedEntry[]> {
  const out: UnnamedEntry[] = [];
  for (const i of scope.batch ?? []) {
    if (i.schemaName !== ModelNameEnum.JournalEntry || i.name === self)
      continue;
    let d = scope.batchRows!.get(i.name);
    if (d === undefined) {
      d = (await draftRows(fyo, i.name)) ?? undefined;
      if (d) scope.batchRows!.set(i.name, d);
    }
    if (!d || d.submitted || d.cancelled) continue;
    const amount = d.rows
      .filter((r) => r.account === account && !r.fixedAsset)
      .reduce((s, r) => s.add(r.credit).sub(r.debit), fyo.pesa(0));
    if (!amount.isZero())
      out.push({
        schemaName: ModelNameEnum.JournalEntry,
        name: d.name,
        date: d.date,
        amount,
      });
  }
  return out;
}

/**
 * The warnings of one document: `{}` for anything but an open journal
 * entry draft, and for one with nothing to say. Throws on a failed read;
 * `withFixedAssetWarnings` turns that into unavailable.
 */
export async function fixedAssetWarningsOf(
  fyo: Fyo,
  doc: { schemaName: string; name: string },
  scope: WarningScope
): Promise<FixedAssetWarning[]> {
  if (doc.schemaName !== ModelNameEnum.JournalEntry) return [];
  fault?.('document', doc.name);
  const d = await draftRows(fyo, doc.name);
  if (!d || d.submitted || d.cancelled || !d.date) return [];
  const lines = assetLines(fyo, d, scope.assets);
  if (!lines.size) return [];
  const shaped = systemShaped(d, lines);
  const out: FixedAssetWarning[] = [];
  for (const [name, l] of lines) {
    fault?.('asset', name);
    const asset = scope.assets.get(name);
    // The drafting rule: only an asset whose expense lines net a debit
    // (a reversal un-books, it can't book anything twice).
    if (!asset || !l.expense.isPositive()) continue;
    const now = await depreciationDue(fyo, asset, d.date, scope.book, d.name);
    const basis = shaped ? basisOf(fyo, now, asset, d, l.expense) : null;
    const later = laterFacts(now.later);
    const unlinked = await unlinkedOf(fyo, scope, asset, d, !basis, later);
    if (basis)
      out.push({
        ...basis,
        unnamedAlso: Boolean(unlinked),
        ...later,
        words: basisWords(fyo, basis, asset, Boolean(unlinked), later),
      });
    if (unlinked) out.push(unlinked);
  }
  // A stable order (amendment A's canonical identity): account, asset,
  // the basis before the entries.
  return out.sort(
    (x, y) =>
      x.account.localeCompare(y.account) ||
      x.asset.localeCompare(y.asset) ||
      Number(x.code === UNLINKED_DEPRECIATION) -
        Number(y.code === UNLINKED_DEPRECIATION)
  );
}

type BasisFacts = Omit<
  BasisWarning,
  'unnamedAlso' | 'words' | 'laterDrafts' | 'laterPosted'
>;

/** What the drafting would give the asset now, when that isn't `drafted`. */
function basisOf(
  fyo: Fyo,
  now: DepreciationDue,
  asset: FixedAssetRow,
  d: DraftRows,
  drafted: Money
): BasisFacts | null {
  const zero = moneyToString(fyo.pesa(0));
  const base = {
    code: DEPRECIATION_BASIS_CHANGED,
    asset: asset.name,
    account: asset.accumulatedDepreciationAccount,
    date: d.date,
    drafted: moneyToString(drafted),
  } as const;
  if (now.skip)
    return {
      ...base,
      schedule: zero,
      bookedOrDrafted: zero,
      heldLater: zero,
      due: zero,
      ...now.skip,
    };
  // Nothing due by its own date: entries dated later change nothing.
  const due = now.due.isPositive() ? now.missing : now.due;
  if (due.eq(drafted)) return null;
  return {
    ...base,
    schedule: moneyToString(now.schedule),
    bookedOrDrafted: moneyToString(now.booked),
    heldLater: moneyToString(now.due.sub(due)),
    due: moneyToString(due),
    reason: null,
  };
}

/** Later-dated depreciation as the answers give it, drafts apart. */
export function laterFacts(later: LaterDepreciation[]): LaterFacts {
  const out = (e: LaterDepreciation): LaterEntry => ({
    schemaName: 'JournalEntry',
    name: e.entry,
    date: e.date,
    amount: moneyToString(e.amount),
    ...(e.match ? { match: true as const } : {}),
  });
  return {
    laterDrafts: later.filter((e) => !e.submitted).map(out),
    laterPosted: later.filter((e) => e.submitted).map(out),
  };
}

async function unlinkedOf(
  fyo: Fyo,
  scope: WarningScope,
  asset: FixedAssetRow,
  d: DraftRows,
  secondTime: boolean,
  later: LaterFacts
): Promise<UnlinkedWarning | null> {
  const account = asset.accumulatedDepreciationAccount;
  const live = assetLiveAt(asset);
  const taken = matchedOn(scope.book, account);
  const zero = fyo.pesa(0);
  const posted: UnnamedEntryOut[] = [];
  let postedSum = zero;
  for (const e of await postedUnnamed(fyo, scope, account, d.date)) {
    if (!live(e.date)) continue;
    const matched = taken.get(e.name);
    // unnamedEntries' own rule with matches: less their total, zero gone.
    const amount = matched ? e.amount.sub(matched) : e.amount;
    if (amount.isZero()) continue;
    postedSum = postedSum.add(amount);
    posted.push({
      schemaName: e.schemaName,
      name: e.name,
      date: e.date,
      amount: moneyToString(amount),
      posted: true,
      inBatch: false,
      ...(matched && !matched.isZero()
        ? {
            partial: {
              unnamed: moneyToString(e.amount),
              matched: moneyToString(matched),
            },
          }
        : {}),
    });
  }
  const drafts: UnnamedEntryOut[] = [];
  let draftSum = zero;
  for (const e of await batchUnnamed(fyo, scope, d.name, account)) {
    if (e.date > d.date || !live(e.date)) continue;
    draftSum = draftSum.add(e.amount);
    drafts.push({
      schemaName: e.schemaName,
      name: e.name,
      date: e.date,
      amount: moneyToString(e.amount),
      posted: false,
      inBatch: true,
    });
  }
  if (!posted.length && !drafts.length) return null;
  const entries = [...posted, ...drafts].sort(
    (x, y) =>
      x.date.localeCompare(y.date) ||
      Number(x.inBatch) - Number(y.inBatch) ||
      x.name.localeCompare(y.name)
  );
  return {
    code: UNLINKED_DEPRECIATION,
    asset: asset.name,
    account,
    entries,
    amount: moneyToString(postedSum.add(draftSum)),
    postedAmount: moneyToString(postedSum),
    inBatchAmount: moneyToString(draftSum),
    secondTime,
    ...later,
    words: unlinkedWords(
      fyo,
      asset,
      account,
      posted,
      postedSum,
      drafts,
      draftSum,
      secondTime,
      later
    ),
  };
}

/** Never throws: the warnings, or unavailable, or nothing (amendment G). */
export async function withFixedAssetWarnings(
  fyo: Fyo,
  doc: { schemaName: string; name: string },
  scope?: WarningScope
): Promise<FixedAssetWarningsRead> {
  if (doc.schemaName !== ModelNameEnum.JournalEntry) return {};
  try {
    // Only an open draft can carry a warning: a posted or cancelled
    // entry's view never reads the match book or the assets.
    if (!scope) {
      const d = await draftRows(fyo, doc.name);
      if (!d || d.submitted || d.cancelled || !d.date) return {};
    }
    const ws = await fixedAssetWarningsOf(
      fyo,
      doc,
      scope ?? (await warningScope(fyo))
    );
    return ws.length
      ? {
          fixedAssetWarnings: ws,
          fixedAssetWarningsCheckedAt: new Date().toISOString(),
        }
      : {};
  } catch (err) {
    return {
      fixedAssetWarningsUnavailable: { code: safeCode(err) },
      fixedAssetWarningsCheckedAt: new Date().toISOString(),
    };
  }
}

function safeCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code)
    ? code
    : 'READ_FAILED';
}

/** A batch's warnings per item, and its summary (amendment C). */
export async function batchFixedAssetWarnings(
  fyo: Fyo,
  items: { id: string; schemaName: string; name: string }[]
): Promise<{
  byItem: Map<string, FixedAssetWarningsRead>;
  summary: {
    fixedAssetWarningsIn?: { documents: number; names: string[] };
    fixedAssetWarningsUnavailableIn?: { documents: number; names: string[] };
  };
}> {
  const byItem = new Map<string, FixedAssetWarningsRead>();
  const journals = items.filter(
    (i) => i.schemaName === ModelNameEnum.JournalEntry
  );
  if (!journals.length) return { byItem, summary: {} };
  let scope: WarningScope | null = null;
  try {
    scope = await warningScope(
      fyo,
      items.map((i) => ({ schemaName: i.schemaName, name: i.name }))
    );
  } catch (err) {
    // Nothing could be read: every journal item is unavailable.
    for (const i of journals)
      byItem.set(i.id, {
        fixedAssetWarningsUnavailable: { code: safeCode(err) },
        fixedAssetWarningsCheckedAt: new Date().toISOString(),
      });
  }
  if (scope)
    for (const i of journals) {
      const r = await withFixedAssetWarnings(fyo, i, scope);
      if (Object.keys(r).length) byItem.set(i.id, r);
    }
  const named = (k: keyof FixedAssetWarningsRead) => {
    const names = [
      ...new Set(
        journals.filter((i) => byItem.get(i.id)?.[k]).map((i) => i.name)
      ),
    ];
    return names.length ? { documents: names.length, names } : null;
  };
  const warned = named('fixedAssetWarnings');
  const unavailable = named('fixedAssetWarningsUnavailable');
  return {
    byItem,
    summary: {
      ...(warned ? { fixedAssetWarningsIn: warned } : {}),
      ...(unavailable ? { fixedAssetWarningsUnavailableIn: unavailable } : {}),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Words (the agent's; the owner pages render from the fields)          */
/* ------------------------------------------------------------------ */

const list = (fyo: Fyo, es: UnnamedEntryOut[], l: 'en' | 'vi') =>
  es
    .map((e) => {
      const amount = amountIn(fyo, fyo.pesa(e.amount), l);
      const part = e.partial
        ? l === 'en'
          ? `, ${amount} of its ${amountIn(
              fyo,
              fyo.pesa(e.partial.unnamed),
              l
            )} not matched`
          : `, ${amount} trong ${amountIn(
              fyo,
              fyo.pesa(e.partial.unnamed),
              l
            )} chưa đối chiếu`
        : '';
      return `${e.name} (${dayIn(e.date, l)}, ${amount}${part})`;
    })
    .join('; ');

/**
 * What settles the listed entries naming no asset (agent-dev fa3 reading
 * v2, R1): only a posted entry can be matched or cancelled; a draft of this
 * batch is corrected to name the asset, or taken out of the batch. A basis
 * warning points to its UNLINKED_DEPRECIATION companion, or has nothing to
 * settle.
 */
type Settle = { settle: Words | null; inBatch: boolean };

const SETTLE_POSTED: Words = {
  en: 'have the owner or a named approver match what is the asset’s on the Fixed asset register page, or an accountant cancel such an entry and book it again naming the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several) if its period is still open and nothing filed relies on it',
  vi: 'chủ doanh nghiệp hoặc người duyệt được chỉ định đối chiếu phần thuộc tài sản trên trang Sổ tài sản cố định, hoặc kế toán hủy bút toán đó và ghi lại có tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản) nếu kỳ của nó chưa khóa và chưa có báo cáo đã nộp nào dựa trên nó',
};

const SETTLE_IN_BATCH: Words = {
  en: "have each draft of this batch that names no asset corrected to name the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several), or taken out of the batch (posted on its own, then matched on the Fixed asset register page), since a draft can't be matched",
  vi: 'cho sửa từng bản nháp trong lô này không ghi tên tài sản để ghi tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản), hoặc đưa bản nháp đó ra khỏi lô (ghi sổ riêng, rồi đối chiếu trên trang Sổ tài sản cố định), vì bản nháp không thể đối chiếu',
};

function settleListed(posted: boolean, inBatch: boolean): Settle {
  if (posted && inBatch)
    return {
      settle: {
        en: `for the posted entries, ${SETTLE_POSTED.en}; and ${SETTLE_IN_BATCH.en}`,
        vi: `với các bút toán đã ghi sổ, ${SETTLE_POSTED.vi}; và ${SETTLE_IN_BATCH.vi}`,
      },
      inBatch,
    };
  return {
    settle: posted ? SETTLE_POSTED : inBatch ? SETTLE_IN_BATCH : null,
    inBatch,
  };
}

function settleElsewhere(account: string, unnamedAlso: boolean): Settle {
  return {
    settle: unnamedAlso
      ? {
          en: `settle the entries naming no asset on ${account} as the UNLINKED_DEPRECIATION warning says`,
          vi: `xử lý các bút toán không ghi tên tài sản trên ${account} như cảnh báo UNLINKED_DEPRECIATION hướng dẫn`,
        }
      : null,
    inBatch: false,
  };
}

const settleThen = (s: Settle) =>
  s.settle
    ? { en: `; then ${s.settle.en}`, vi: `; sau đó ${s.settle.vi}` }
    : { en: '', vi: '' };

const batchAgain = (s: Settle) =>
  s.inBatch
    ? { en: ', and request the batch again', vi: ', và yêu cầu duyệt lại lô' }
    : { en: '', vi: '' };

/**
 * Task ac1 (#246, Product/UX's v0.4.38 check, P1): entries naming no asset
 * may be for something else, so they are checked before anything is
 * rejected. Ends in its condition, as fa5's `first` does. Only what names
 * no asset is in question: depreciation dated later, named beside it, is
 * this asset's.
 */
const checkEntriesFirst = (asset: string): Words => ({
  en: `First check what the entries naming no asset are for (of one matched in part, what is not matched): if none of them is ${asset}'s depreciation, this warning is no reason to reject the request. If any of them is:`,
  vi: `Trước hết hãy kiểm tra các bút toán không ghi tên tài sản là của khoản nào (bút toán đã đối chiếu một phần thì xét phần chưa đối chiếu): nếu không có bút toán nào là khấu hao của ${asset} thì cảnh báo này không phải là lý do để từ chối yêu cầu. Nếu có:`,
});

/**
 * Neither later drafts nor later posted depreciation. `first`: what to
 * check before the way out, ending in its condition.
 */
function wayOutWords(s: Settle, first: Words | null = null): Words {
  const then = settleThen(s);
  const again = batchAgain(s);
  return {
    en: `${
      first?.en ?? 'To settle it:'
    } reject the request; have this draft discarded (while it is open, it blocks matching)${
      then.en
    }; then draft the month again${again.en}.`,
    vi: `${
      first?.vi ?? 'Cách xử lý:'
    } từ chối yêu cầu; cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu)${
      then.vi
    }; rồi lập lại khấu hao tháng${again.vi}.`,
  };
}

const hasLater = (l: LaterFacts) =>
  l.laterDrafts.length > 0 || l.laterPosted.length > 0;

function laterList(fyo: Fyo, es: LaterEntry[], l: 'en' | 'vi'): string {
  return es
    .map(
      (e) =>
        `${e.name} (${dayIn(e.date, l)}, ${amountIn(
          fyo,
          fyo.pesa(e.amount),
          l
        )}${
          e.match ? (l === 'en' ? ', matched to it' : ', đã đối chiếu') : ''
        })`
    )
    .join(', ');
}

/**
 * The way out when depreciation for the asset is dated later (lead
 * addendum 1; task fa5, #250). Drafting the month again takes those
 * entries into account, so nothing else has to be discarded for it. But an
 * open draft naming the asset, of any date, blocks a match: with entries
 * to settle, the later drafts are discarded too. Null with nothing later.
 * `first`: what to check before the way out, ending in its condition.
 */
function laterWords(
  fyo: Fyo,
  asset: FixedAssetRow,
  later: LaterFacts,
  s: Settle,
  plain: Words,
  first: Words | null = null
): Words | null {
  if (!hasLater(later)) return null;
  const { laterDrafts: drafts, laterPosted: posted } = later;
  if (!drafts.length || !s.settle) {
    const all = (l: 'en' | 'vi') =>
      [
        ...(posted.length ? [laterList(fyo, posted, l)] : []),
        ...(drafts.length
          ? [
              l === 'en'
                ? `not posted yet: ${laterList(fyo, drafts, l)}`
                : `chưa ghi sổ: ${laterList(fyo, drafts, l)}`,
            ]
          : []),
      ].join('; ');
    return {
      en: `Depreciation for ${
        asset.name
      } is also booked or drafted after this draft's date (${all(
        'en'
      )}); the month drafted again takes it into account. ${plain.en}`,
      vi: `Khấu hao của ${
        asset.name
      } cũng đã được ghi sổ hoặc lập nháp sau ngày của bản nháp này (${all(
        'vi'
      )}); khi lập lại khấu hao tháng, các bút toán đó sẽ được tính đến. ${
        plain.vi
      }`,
    };
  }
  const then = settleThen(s);
  const again = batchAgain(s);
  const also = posted.length
    ? {
        en: ` Depreciation dated later is already posted too (${laterList(
          fyo,
          posted,
          'en'
        )}); the months drafted again take it into account.`,
        vi: ` Khấu hao ghi ngày sau cũng đã được ghi sổ (${laterList(
          fyo,
          posted,
          'vi'
        )}); khi lập lại khấu hao, các bút toán đó sẽ được tính đến.`,
      }
    : { en: '', vi: '' };
  return {
    en: `Drafts dated after this one book depreciation for ${
      asset.name
    } (${laterList(
      fyo,
      drafts,
      'en'
    )}); while any of them is open, no match can be recorded.${also.en} ${
      first?.en ?? 'To settle it:'
    } reject the request (rejecting doesn't discard the draft); have this draft discarded (while it is open, it blocks matching), and those later drafts too${
      then.en
    }; then draft the months again in date order, this one first${
      again.en
    }. Discarding only this draft is not enough.`,
    vi: `Các bản nháp ghi ngày sau bản nháp này có ghi khấu hao của ${
      asset.name
    } (${laterList(
      fyo,
      drafts,
      'vi'
    )}); khi còn bản nháp nào trong số đó mở thì không thể đối chiếu.${
      also.vi
    } ${
      first?.vi ?? 'Cách xử lý:'
    } từ chối yêu cầu (từ chối không hủy bản nháp); cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu) và cả các bản nháp ghi ngày sau đó${
      then.vi
    }; rồi lập lại khấu hao từng tháng theo thứ tự ngày, bắt đầu từ tháng này${
      again.vi
    }. Chỉ hủy bản nháp này là chưa đủ.`,
  };
}

function unlinkedWords(
  fyo: Fyo,
  asset: FixedAssetRow,
  account: string,
  posted: UnnamedEntryOut[],
  postedSum: Money,
  drafts: UnnamedEntryOut[],
  draftSum: Money,
  secondTime: boolean,
  later: LaterFacts
): Words {
  const since = (l: 'en' | 'vi') =>
    asset.openingDate
      ? l === 'en'
        ? `after its opening on ${dayIn(asset.openingDate, l)}`
        : `sau ngày số dư đầu kỳ ${dayIn(asset.openingDate, l)}`
      : l === 'en'
      ? `from its in-service date (${dayIn(asset.inServiceDate, l)})`
      : `từ ngày đưa vào sử dụng (${dayIn(asset.inServiceDate, l)})`;
  const parts: Words[] = [];
  if (posted.length)
    parts.push({
      en: `${account} has posted entries ${since(
        'en'
      )} that name no asset, ${amountIn(fyo, postedSum, 'en')} in all: ${list(
        fyo,
        posted,
        'en'
      )}.`,
      vi: `${account} có các bút toán đã ghi sổ ${since(
        'vi'
      )} không ghi tên tài sản nào, tổng ${amountIn(
        fyo,
        postedSum,
        'vi'
      )}: ${list(fyo, posted, 'vi')}.`,
    });
  if (drafts.length)
    parts.push({
      en: `Drafts in this batch, not posted yet, would post to ${account} naming no asset, ${amountIn(
        fyo,
        draftSum,
        'en'
      )} in all: ${list(
        fyo,
        drafts,
        'en'
      )}; they post under the same decision.`,
      vi: `Các bản nháp trong lô này, chưa ghi sổ, sẽ ghi vào ${account} không ghi tên tài sản nào, tổng ${amountIn(
        fyo,
        draftSum,
        'vi'
      )}: ${list(
        fyo,
        drafts,
        'vi'
      )}; chúng được ghi sổ theo cùng một quyết định duyệt.`,
    });
  parts.push(
    secondTime
      ? {
          en: `If any of it is ${asset.name}'s depreciation, this draft books it a second time.`,
          vi: `Nếu trong đó có khấu hao của ${asset.name} thì bản nháp này ghi khấu hao đó lần thứ hai.`,
        }
      : hasLater(later)
      ? {
          en: `What this draft books for ${asset.name} isn't what the month needs on the books as they are now (DEPRECIATION_BASIS_CHANGED): either something booked or drafted for it changed since this draft was worked out, or the draft counted depreciation for it dated after the draft (named below), as older versions of Pacioli did. So whether this draft already counts any of these entries, Pacioli can't tell.`,
          vi: `Số bản nháp này ghi cho ${asset.name} không phải là số tháng này cần theo sổ sách hiện tại (DEPRECIATION_BASIS_CHANGED): hoặc số đã ghi sổ hoặc lập nháp cho tài sản đã thay đổi từ lúc lập bản nháp, hoặc khi lập, bản nháp đã tính cả khấu hao của tài sản ghi ngày sau bản nháp (nêu bên dưới), như cách các phiên bản Pacioli trước đây đã làm. Vì vậy Pacioli không biết bản nháp này đã tính các bút toán trên hay chưa.`,
        }
      : {
          en: `What is booked or drafted for ${asset.name} to the draft's date changed since this draft was worked out (DEPRECIATION_BASIS_CHANGED), so whether this draft already counts any of these entries, Pacioli can't tell; the month drafted again is checked against them.`,
          vi: `Số đã ghi sổ hoặc lập nháp cho ${asset.name} đến ngày của bản nháp đã thay đổi từ lúc lập bản nháp này (DEPRECIATION_BASIS_CHANGED), nên Pacioli không biết bản nháp này đã tính các bút toán trên hay chưa; khi lập lại khấu hao tháng, bản nháp mới sẽ được kiểm tra với chúng.`,
        },
    ((s, first) => {
      const plain = wayOutWords(s, first);
      return laterWords(fyo, asset, later, s, plain, first) ?? plain;
    })(
      settleListed(posted.length > 0, drafts.length > 0),
      // A changed basis is a fault of its own: checking these isn't enough.
      secondTime ? checkEntriesFirst(asset.name) : null
    )
  );
  return {
    en: parts.map((p) => p.en).join(' '),
    vi: parts.map((p) => p.vi).join(' '),
  };
}

/**
 * Task fa5 (#250): entries dated later hold part or all of what is due by
 * the draft's date, or more than the schedule allows; they are the cause
 * named (verifier E1), and the way out lists them.
 */
function heldLaterWhy(fyo: Fyo, b: BasisFacts): Words {
  const due = fyo.pesa(b.due);
  const f = (l: 'en' | 'vi') => {
    const a = (v: string) => amountIn(fyo, fyo.pesa(v), l);
    const day = dayIn(b.date, l);
    const left = amountIn(
      fyo,
      fyo.pesa(b.schedule).sub(fyo.pesa(b.bookedOrDrafted)),
      l
    );
    const over = amountIn(fyo, due.neg(), l);
    if (l === 'en')
      return due.isPositive()
        ? `on the books as they are now it needs ${a(
            b.due
          )}: ${left} is due to ${day}, and depreciation dated later (named below) already holds ${a(
            b.heldLater
          )} of it.`
        : due.isZero()
        ? `on the books as they are now it needs nothing more: ${left} is due to ${day}, and depreciation dated later (named below) already holds all of it.`
        : `on the books as they are now it needs nothing more: ${left} is due to ${day}, but with the depreciation dated later (named below) it is already ${over} above its schedule.`;
    return due.isPositive()
      ? `theo sổ sách hiện tại chỉ cần ghi ${a(
          b.due
        )}: đến ngày ${day} còn ${left}, và khấu hao ghi ngày sau (nêu bên dưới) đã gồm ${a(
          b.heldLater
        )} trong số đó.`
      : due.isZero()
      ? `theo sổ sách hiện tại không cần ghi thêm: đến ngày ${day} còn ${left}, và khấu hao ghi ngày sau (nêu bên dưới) đã gồm toàn bộ số đó.`
      : `theo sổ sách hiện tại không cần ghi thêm: đến ngày ${day} còn ${left}, nhưng tính cả khấu hao ghi ngày sau (nêu bên dưới) thì số đã ghi vượt lịch khấu hao ${over}.`;
  };
  return { en: f('en'), vi: f('vi') };
}

function basisWords(
  fyo: Fyo,
  b: BasisFacts,
  asset: FixedAssetRow,
  unnamedAlso: boolean,
  later: LaterFacts
): Words {
  const a = (v: string, l: 'en' | 'vi') => amountIn(fyo, fyo.pesa(v), l);
  const day = (l: 'en' | 'vi') => dayIn(b.date, l);
  const head = {
    en: `${asset.name}: this draft books ${a(b.drafted, 'en')}, but`,
    vi: `${asset.name}: bản nháp này ghi ${a(b.drafted, 'vi')}, nhưng`,
  };
  const due = fyo.pesa(b.due);
  let why: Words;
  if (b.reason === 'notInService')
    why = {
      en: `on the books as they are now it is put in use on ${dayIn(
        b.inServiceDate!,
        'en'
      )}, after ${day('en')}, so it has no depreciation to ${day('en')}.`,
      vi: `theo sổ sách hiện tại tài sản được đưa vào sử dụng ngày ${dayIn(
        b.inServiceDate!,
        'vi'
      )}, sau ngày ${day('vi')}, nên chưa có khấu hao đến ngày ${day('vi')}.`,
    };
  else if (b.reason === 'openingCovers')
    why = {
      en: `on the books as they are now its opening is as at ${dayIn(
        b.openingDate!,
        'en'
      )}, which covers ${day(
        'en'
      )}: that depreciation is in its opening already.`,
      vi: `theo sổ sách hiện tại số dư đầu kỳ của tài sản tính đến ngày ${dayIn(
        b.openingDate!,
        'vi'
      )}, đã bao gồm ngày ${day('vi')}: khấu hao đó đã nằm trong số dư đầu kỳ.`,
    };
  else if (b.reason === 'disposed')
    why = {
      en: `on the books as they are now it was disposed of by ${
        b.disposal!.entry
      } on ${dayIn(
        b.disposal!.date,
        'en'
      )}, so the drafting gives it nothing for this month.`,
      vi: `theo sổ sách hiện tại tài sản đã được ghi giảm bởi ${
        b.disposal!.entry
      } ngày ${dayIn(
        b.disposal!.date,
        'vi'
      )}, nên không còn khấu hao cho tháng này.`,
    };
  else if (b.reason === 'disposalDrafted')
    why = {
      en: `its disposal is drafted for ${dayIn(b.disposal!.date, 'en')} (${
        b.disposal!.entry
      }), and that draft books its depreciation to that date, so the drafting gives it nothing for this month.`,
      vi: `việc ghi giảm tài sản đã được lập nháp cho ngày ${dayIn(
        b.disposal!.date,
        'vi'
      )} (${
        b.disposal!.entry
      }), và bản nháp đó đã ghi khấu hao của tài sản đến ngày đó, nên không còn khấu hao cho tháng này.`,
    };
  else if (fyo.pesa(b.heldLater).isPositive()) why = heldLaterWhy(fyo, b);
  else if (due.isPositive())
    why = {
      en: `on the books as they are now its schedule needs ${a(
        b.due,
        'en'
      )} to ${day('en')} (${a(b.schedule, 'en')} by its schedule, less ${a(
        b.bookedOrDrafted,
        'en'
      )} booked or drafted for it to ${day('en')} outside this draft).`,
      vi: `theo sổ sách hiện tại lịch khấu hao cần ${a(
        b.due,
        'vi'
      )} đến ngày ${day('vi')} (${a(b.schedule, 'vi')} theo lịch, trừ ${a(
        b.bookedOrDrafted,
        'vi'
      )} đã ghi sổ hoặc lập nháp cho tài sản đến ngày ${day(
        'vi'
      )} ngoài bản nháp này).`,
    };
  else if (due.isZero())
    why = {
      en: `on the books as they are now its schedule needs nothing more to ${day(
        'en'
      )}: the ${a(
        b.schedule,
        'en'
      )} its schedule reaches is booked or drafted for it to that date outside this draft.`,
      vi: `theo sổ sách hiện tại lịch khấu hao không cần ghi thêm đến ngày ${day(
        'vi'
      )}: ${a(
        b.schedule,
        'vi'
      )} theo lịch đã được ghi sổ hoặc lập nháp cho tài sản đến ngày đó ngoài bản nháp này.`,
    };
  else
    why = {
      en: `on the books as they are now ${a(
        b.bookedOrDrafted,
        'en'
      )} is booked or drafted for it to ${day('en')} outside this draft, ${a(
        moneyToString(due.neg()),
        'en'
      )} more than the ${a(b.schedule, 'en')} its schedule reaches by ${day(
        'en'
      )}; it needs nothing more.`,
      vi: `theo sổ sách hiện tại đã ghi sổ hoặc lập nháp ${a(
        b.bookedOrDrafted,
        'vi'
      )} cho tài sản đến ngày ${day('vi')} ngoài bản nháp này, nhiều hơn ${a(
        moneyToString(due.neg()),
        'vi'
      )} so với ${a(b.schedule, 'vi')} theo lịch đến ngày ${day(
        'vi'
      )}; không cần ghi thêm.`,
    };
  const changed = hasLater(later)
    ? {
        en: `Either what is booked or drafted for it, to ${day(
          'en'
        )} or later, or its schedule, changed since this draft was worked out, or the draft was changed; or the draft counted depreciation for it dated after ${day(
          'en'
        )} (named below), as older versions of Pacioli did.`,
        vi: `Có thể số đã ghi sổ hoặc lập nháp cho tài sản, đến ngày ${day(
          'vi'
        )} hoặc sau đó, hoặc lịch khấu hao, đã thay đổi từ lúc lập bản nháp, hoặc bản nháp đã bị sửa; hoặc khi lập, bản nháp đã tính cả khấu hao của tài sản ghi ngày sau ${day(
          'vi'
        )} (nêu bên dưới), như cách các phiên bản Pacioli trước đây đã làm.`,
      }
    : {
        en: `What is booked or drafted for it to ${day(
          'en'
        )}, or its schedule, changed since this draft was worked out, or the draft was changed.`,
        vi: `Số đã ghi sổ hoặc lập nháp cho tài sản đến ngày ${day(
          'vi'
        )}, hoặc lịch khấu hao, đã thay đổi từ lúc lập bản nháp, hoặc bản nháp đã bị sửa.`,
      };
  const also = unnamedAlso
    ? {
        en: ` Entries naming no asset are on ${b.account} too (UNLINKED_DEPRECIATION, listed with this draft); the month drafted again is checked against them.`,
        vi: ` ${b.account} cũng có các bút toán không ghi tên tài sản (UNLINKED_DEPRECIATION, liệt kê cùng bản nháp này); khi lập lại khấu hao tháng, bản nháp mới sẽ được kiểm tra với chúng.`,
      }
    : { en: '', vi: '' };
  const settle = settleElsewhere(b.account, unnamedAlso);
  const first = settle.settle
    ? { en: ` ${settle.settle.en},`, vi: ` ${settle.settle.vi},` }
    : { en: '', vi: '' };
  // Verifier fa5 E1: the later entry may be what is wrong, not this draft,
  // so the draft is rejected only if it still isn't right after the check.
  const check = fyo.pesa(b.heldLater).isPositive()
    ? {
        en: "Don't approve it yet. Check those later entries first: if one of them books too much, have it corrected, and this draft may be right as it is. Only if it still isn't right after that:",
        vi: 'Khoan duyệt bản nháp này. Trước hết hãy kiểm tra các bút toán ghi ngày sau: nếu có bút toán ghi thừa thì cho sửa, và bản nháp này có thể vẫn đúng. Chỉ khi sau đó bản nháp vẫn chưa đúng:',
      }
    : null;
  const plain = {
    en: `${
      check?.en ?? "Don't approve it as it is:"
    } reject the request, have this draft discarded,${
      first.en
    } then draft the month again; the new draft is checked again.`,
    vi: `${
      check?.vi ?? 'Đừng duyệt bản nháp như hiện tại: hãy'
    } từ chối yêu cầu, cho hủy bản nháp này,${
      first.vi
    } rồi lập lại khấu hao tháng; bản nháp mới sẽ được kiểm tra lại.`,
  };
  const out = laterWords(fyo, asset, later, settle, plain, check) ?? plain;
  return {
    en: `${head.en} ${why.en} ${changed.en}${also.en} ${out.en}`,
    vi: `${head.vi} ${why.vi} ${changed.vi}${also.vi} ${out.vi}`,
  };
}

/** An approval's: only a submit approval's draft (a cancel posts nothing new). */
export async function approvalFixedAssetWarnings(
  fyo: Fyo,
  record: { schemaName: string; name: string; action: string }
): Promise<FixedAssetWarningsRead> {
  return record.action === 'submit' ? withFixedAssetWarnings(fyo, record) : {};
}
