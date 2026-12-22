/**
 * Task fa3 (issue 246 round 3): the depreciation double-booking warning as the
 * pages show it, pure (no Vue, no DOM).
 *
 * - `warningIdentity`: the canonical identity the approval and batch pages
 *   compare on every Approve press (lead's amendment A): every deciding
 *   fact (code, asset, account, each entry's identity, date, amount,
 *   remainder, posted or same-batch marker; drafted, schedule, booked or
 *   drafted, due, date, reason and its facts; the later-dated drafts and
 *   posted depreciation naming the asset) and the unavailable state,
 *   in a stable order; never `checkedAt` or the agent's words.
 * - `accountGroups`: one group per account and set of entries (the same
 *   entries listed once for the assets they concern), basis warnings per
 *   asset beside them, in the server's order (account, asset).
 * - `entrySplit`: Product/UX's three-entry disclosure (PRODUCTUX-1 S3) and
 *   the ten-entry limit, past which the Fixed asset register page lists
 *   the rest.
 */
import type {
  FixedAssetLaterEntry,
  FixedAssetUnnamedEntry,
  FixedAssetWarning,
  FixedAssetWarningsRead,
} from './view';

export type UnlinkedWarning = Extract<
  FixedAssetWarning,
  { code: 'UNLINKED_DEPRECIATION' }
>;
export type BasisWarning = Extract<
  FixedAssetWarning,
  { code: 'DEPRECIATION_BASIS_CHANGED' }
>;

/** Shown before "Show N more entries" (PRODUCTUX-1 S3). */
export const FIRST_ENTRIES = 3;
/** Listed at most; the rest on the Fixed asset register page. */
export const LISTED_ENTRIES = 10;

const entryKey = (e: FixedAssetUnnamedEntry) => [
  e.schemaName,
  e.name,
  e.date,
  e.amount,
  e.posted,
  e.inBatch,
  e.partial ? [e.partial.unnamed, e.partial.matched] : null,
];

function laterKey(es: FixedAssetLaterEntry[] | undefined): string[][] {
  return (es ?? [])
    .map((e) => [e.name, e.date, e.amount, e.match ? 'match' : ''])
    .sort((x, y) => (x.join('|') < y.join('|') ? -1 : 1));
}

/**
 * Lead addendum 1: later-dated depreciation is part of what was shown;
 * a later draft appearing, posted or discarded is a change.
 */
function warningKey(w: FixedAssetWarning): unknown[] {
  return [...ownKey(w), laterKey(w.laterDrafts), laterKey(w.laterPosted)];
}

function ownKey(w: FixedAssetWarning): unknown[] {
  if (w.code === 'UNLINKED_DEPRECIATION')
    return [
      w.code,
      w.account,
      w.asset,
      w.amount,
      w.postedAmount,
      w.inBatchAmount,
      w.secondTime,
      [...w.entries]
        .map(entryKey)
        .sort((x, y) =>
          JSON.stringify(x) < JSON.stringify(y)
            ? -1
            : JSON.stringify(x) > JSON.stringify(y)
            ? 1
            : 0
        ),
    ];
  return [
    w.code,
    w.account,
    w.asset,
    w.date,
    w.drafted,
    w.schedule,
    w.bookedOrDrafted,
    w.heldLater ?? null,
    w.due,
    w.reason,
    w.disposal ? [w.disposal.entry, w.disposal.date] : null,
    w.inServiceDate ?? null,
    w.openingDate ?? null,
    w.unnamedAlso,
  ];
}

/**
 * What a person has been shown, as one string: equal when nothing that
 * matters to the decision changed (order, words and the check time
 * ignored); "none" with nothing to say, "unavailable" when unchecked.
 */
export function warningIdentity(
  read: FixedAssetWarningsRead | null | undefined
): string {
  if (!read) return 'none';
  if (read.fixedAssetWarningsUnavailable) return 'unavailable';
  const ws = read.fixedAssetWarnings ?? [];
  if (!ws.length) return 'none';
  return JSON.stringify(
    ws
      .map(warningKey)
      .map((k) => JSON.stringify(k))
      .sort()
  );
}

/** A batch's identity: each unposted item's, by item name, and the counts. */
export function batchWarningIdentity(
  items: ({ name: string } & FixedAssetWarningsRead)[] | undefined,
  summary: {
    fixedAssetWarningsIn?: { documents: number; names: string[] };
    fixedAssetWarningsUnavailableIn?: { documents: number; names: string[] };
  }
): string {
  return JSON.stringify({
    warned: [...(summary.fixedAssetWarningsIn?.names ?? [])].sort(),
    unavailable: [
      ...(summary.fixedAssetWarningsUnavailableIn?.names ?? []),
    ].sort(),
    items: (items ?? [])
      .map((i) => [i.name, warningIdentity(i)])
      .filter(([, id]) => id !== 'none')
      .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)),
  });
}

export interface AccountGroup {
  account: string;
  /** Unlinked warnings for the same entries, one group (in server order). */
  unlinked: {
    assets: string[];
    entries: FixedAssetUnnamedEntry[];
    amount: string;
    postedAmount: string;
    inBatchAmount: string;
    secondTime: boolean;
  }[];
  basis: BasisWarning[];
}

/** The warnings by account, each account once, in the server's order. */
export function accountGroups(warnings: FixedAssetWarning[]): AccountGroup[] {
  const out: AccountGroup[] = [];
  const byAccount = new Map<string, AccountGroup>();
  for (const w of warnings) {
    let g = byAccount.get(w.account);
    if (!g) {
      g = { account: w.account, unlinked: [], basis: [] };
      byAccount.set(w.account, g);
      out.push(g);
    }
    if (w.code === 'DEPRECIATION_BASIS_CHANGED') {
      g.basis.push(w);
      continue;
    }
    const same = g.unlinked.find(
      (u) =>
        u.secondTime === w.secondTime &&
        JSON.stringify(u.entries.map(entryKey)) ===
          JSON.stringify(w.entries.map(entryKey))
    );
    if (same) same.assets.push(w.asset);
    else
      g.unlinked.push({
        assets: [w.asset],
        entries: w.entries,
        amount: w.amount,
        postedAmount: w.postedAmount,
        inBatchAmount: w.inBatchAmount,
        secondTime: w.secondTime,
      });
  }
  return out;
}

/**
 * The entries shown at once, those behind "Show N more entries", and how
 * many past the ten listed (named on the Fixed asset register page).
 */
export function entrySplit(entries: FixedAssetUnnamedEntry[]): {
  first: FixedAssetUnnamedEntry[];
  more: FixedAssetUnnamedEntry[];
  beyond: number;
} {
  const listed = entries.slice(0, LISTED_ENTRIES);
  return {
    first: listed.slice(0, FIRST_ENTRIES),
    more: listed.slice(FIRST_ENTRIES),
    beyond: Math.max(0, entries.length - LISTED_ENTRIES),
  };
}

/**
 * The basis sentence's case: a reason, what entries dated later hold of the
 * month (task fa5, issue 250: part, all, or more than the schedule allows),
 * or the sign of what is due.
 */
export function basisCase(
  b: BasisWarning
):
  | 'notInService'
  | 'openingCovers'
  | 'disposed'
  | 'disposalDrafted'
  | 'laterPart'
  | 'laterAll'
  | 'laterOver'
  | 'needs'
  | 'nothing'
  | 'beyond' {
  if (b.reason) return b.reason;
  const due = b.due.trim();
  const held = holdsLater(b);
  if (due.startsWith('-')) return held ? 'laterOver' : 'beyond';
  if (/[1-9]/.test(due)) return held ? 'laterPart' : 'needs';
  return held ? 'laterAll' : 'nothing';
}

/** Whether entries dated later hold any of what the month is due. */
export function holdsLater(b: BasisWarning): boolean {
  return /[1-9]/.test(b.heldLater ?? '');
}

/** Due by the draft's own date, before what entries dated later hold. */
export function dueByDate(b: BasisWarning): string {
  return addAmounts([b.due, b.heldLater ?? '0']);
}

/** −due as a positive decimal string (for "beyond"): exact, no float. */
export function beyondAmount(b: BasisWarning): string {
  return b.due.trim().replace(/^-/, '');
}

/**
 * The three keys of a read, each set (undefined when absent), so spreading
 * a fresh read over an old one clears what the fresh one doesn't carry.
 */
export function warningsOf(r: FixedAssetWarningsRead): FixedAssetWarningsRead {
  return {
    fixedAssetWarnings: r.fixedAssetWarnings,
    fixedAssetWarningsCheckedAt: r.fixedAssetWarningsCheckedAt,
    fixedAssetWarningsUnavailable: r.fixedAssetWarningsUnavailable,
  };
}

/**
 * How a re-read differs from what was shown (Product/UX fa3 S2's line):
 * null when the same; else appeared, changed, gone or unavailable.
 */
export function changeKind(
  shown: string,
  fresh: string
): 'appeared' | 'changed' | 'gone' | 'unavailable' | null {
  if (shown === fresh) return null;
  if (fresh === 'unavailable') return 'unavailable';
  if (fresh === 'none') return 'gone';
  if (shown === 'none' || shown === 'unavailable') return 'appeared';
  return 'changed';
}

/**
 * The note's way out with depreciation dated later (lead addendum 1; task
 * fa5, issue 250). Drafting the month again takes it into account
 * ('counted'), so only this draft is discarded. But an open draft naming an
 * asset blocks its match: with entries to settle for an asset that has
 * later drafts, those are discarded too and the months drafted again in
 * date order ('discard'). 'none' with nothing later.
 */
export function laterCase(
  warnings: FixedAssetWarning[]
): 'none' | 'counted' | 'discard' {
  if (
    warnings.some(
      (w) => w.code === 'UNLINKED_DEPRECIATION' && (w.laterDrafts ?? []).length
    )
  )
    return 'discard';
  return warnings.some(hasLater) ? 'counted' : 'none';
}

/**
 * Which kinds of entries naming no asset the warnings list (agent-dev fa3
 * reading v2, R1; verifier fa3 interim 3, I1). Only a posted entry can be
 * matched or cancelled; a draft of the same batch is corrected or taken out
 * of the batch. A basis-only note lists neither.
 */
export function listedKinds(warnings: FixedAssetWarning[]): {
  posted: boolean;
  inBatch: boolean;
} {
  const es = warnings.flatMap((w) =>
    w.code === 'UNLINKED_DEPRECIATION' ? w.entries : []
  );
  return {
    posted: es.some((e) => !e.inBatch),
    inBatch: es.some((e) => e.inBatch),
  };
}

/** Whether a warning carries later-dated depreciation (lead addendum 1). */
export function hasLater(w: FixedAssetWarning): boolean {
  return Boolean((w.laterDrafts ?? []).length || (w.laterPosted ?? []).length);
}

/** Exact decimal sum of amounts as stored ('1000000.00', '-5.5'): no float. */
export function addAmounts(amounts: string[]): string {
  const parts = amounts.map((a) => {
    const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(a.trim());
    return m ? { neg: m[1] === '-', int: m[2] || '0', frac: m[3] ?? '' } : null;
  });
  if (parts.some((p) => !p)) return amounts[0] ?? '0';
  const scale = Math.max(0, ...parts.map((p) => p!.frac.length));
  let sum = 0n;
  for (const p of parts) {
    const v = BigInt(`${p!.int}${p!.frac.padEnd(scale, '0')}`);
    sum += p!.neg ? -v : v;
  }
  const neg = sum < 0n;
  const digits = (neg ? -sum : sum).toString().padStart(scale + 1, '0');
  const int = digits.slice(0, digits.length - scale);
  const frac = scale ? `.${digits.slice(digits.length - scale)}` : '';
  return `${neg ? '-' : ''}${int}${frac}`;
}

/**
 * The later entries of one kind across the warnings, once each, by date
 * (verifier fa3 interim 2, A). One later monthly draft can name several
 * warned assets: an asset's unlinked and basis warnings repeat the same
 * facts, so each asset counts once, and the entry's amount is the sum
 * over the assets warned.
 */
export function laterEntries(
  warnings: FixedAssetWarning[],
  kind: 'laterDrafts' | 'laterPosted'
): FixedAssetLaterEntry[] {
  const perAsset = new Map<string, FixedAssetLaterEntry>();
  for (const w of warnings)
    for (const e of w[kind] ?? [])
      perAsset.set(`${w.asset}|${e.name}|${e.match ? 'm' : ''}`, e);
  const by = new Map<string, { e: FixedAssetLaterEntry; amounts: string[] }>();
  for (const [key, e] of perAsset) {
    const k = key.slice(key.indexOf('|') + 1);
    const got = by.get(k);
    if (got) got.amounts.push(e.amount);
    else by.set(k, { e, amounts: [e.amount] });
  }
  return [...by.values()]
    .map(({ e, amounts }) => ({ ...e, amount: addAmounts(amounts) }))
    .sort(
      (x, y) =>
        x.date.localeCompare(y.date) ||
        x.name.localeCompare(y.name) ||
        Number(Boolean(x.match)) - Number(Boolean(y.match))
    );
}

/** The warned assets that carry later entries of one kind, once each. */
export function laterAssets(
  warnings: FixedAssetWarning[],
  kind: 'laterDrafts' | 'laterPosted'
): string[] {
  return [
    ...new Set(
      warnings.filter((w) => (w[kind] ?? []).length).map((w) => w.asset)
    ),
  ].sort((x, y) => x.localeCompare(y));
}
