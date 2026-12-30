/**
 * Task fa2b (issue 246 round 2b): the Fixed asset register page's match
 * screen, as pure logic (no Vue, no DOM; tested in
 * ui/tests/testFixedAssetMatch246Ui.spec.ts).
 *
 * GET /api/view/fixed-asset-matches?asOf (agent-tools/tools/fixedAssets.ts
 * matchCandidatesView) gives, per accumulated depreciation account, the
 * posted entries naming no asset with Pacioli's suggestion, the valid and
 * lapsed matches and every decision. A person (the owner or a named
 * approver) matches an entry with POST /api/approvals/fixed-asset-match.
 *
 * Money is exact: decimal strings, compared and summed as scaled BigInts
 * (money.ts toUnits), never floats. A reversal (a negative amount) is
 * compared by its size (lead's amendment 5).
 */
import { ApiError } from './apiError';
import { toUnits, unitsToString } from './money';
import { typedNumber } from './typedNumber';
import { unregisteredRows } from './assets';
import type {
  FixedAssetRegister,
  LedgerTieRow,
  RegisterAsset,
  UnregisteredReason,
} from './assets';

export type ReconciliationState =
  | 'reconciled'
  | 'unreconciled'
  | 'contradicted'
  | 'indeterminate';
export type Fit = 'exact' | 'ambiguous' | 'split' | 'reversal' | 'none';
export type NotMatchable =
  | 'NOT_JOURNAL_ENTRY'
  | 'OPENING_ENTRY'
  | 'HAND_BOOKED_DISPOSAL'
  | 'MATCH_EXISTS'
  | 'MATCH_LAPSED';
export type IneligibleReason =
  | 'BEFORE_OPENING'
  | 'BEFORE_IN_SERVICE'
  | 'ASSET_DISPOSED'
  | 'DEPRECIATION_DRAFT_PENDING'
  | 'ASSET_DRAFT_PENDING';
export type LapseReason =
  | 'cancelled'
  | 'changed'
  | 'assetRemoved'
  | 'notOnAccount'
  | 'beforeOpening'
  | 'beforeInService'
  | 'afterDisposal';

/** The lapse reasons the page words itself (pl has no served words). */
export const LAPSE_REASONS: readonly LapseReason[] = [
  'cancelled',
  'changed',
  'assetRemoved',
  'notOnAccount',
  'beforeOpening',
  'beforeInService',
  'afterDisposal',
];
export const INELIGIBLE_REASONS: readonly IneligibleReason[] = [
  'BEFORE_OPENING',
  'BEFORE_IN_SERVICE',
  'ASSET_DISPOSED',
  'DEPRECIATION_DRAFT_PENDING',
  'ASSET_DRAFT_PENDING',
];

export interface ServedWords {
  en: string;
  vi: string;
  /** Task fa6: only an account with no registered asset has it. */
  pl?: string;
}

export interface MatchLine {
  account: string;
  debit: string;
  credit: string;
  party: string | null;
  costCenter: string | null;
  project: string | null;
  donorRestriction?: string | null;
  allocationSchedule?: string | null;
  fixedAsset: string | null;
}

export interface EntryContentView {
  date: string;
  entryType: string;
  userRemark: string;
  remarkEn: string;
  referenceNumber: string;
  referenceDate: string;
  lines: MatchLine[];
  fingerprint: string;
}

export interface Sources {
  opening: string;
  linked: string;
  matched: string;
}

export interface EligibleView {
  asset: string;
  name: string;
  scheduleMonth: string;
  /** Booked now, every date: opening, lines naming it, matches. */
  booked: string;
  bookedBy: Sources;
  /** As at the page's date. */
  accumulatedDepreciation: string;
  netBookValue: string;
  /** How much more may be matched to it (cost − residual − booked). */
  room: string;
  duplicate: {
    amount: string;
    entries: { entry: string; amount: string; matched: boolean }[];
  } | null;
}

export interface CandidateView {
  schemaName: string;
  entry: string;
  date: string;
  remaining: string;
  kind: 'depreciation' | 'reversal';
  mixed: boolean;
  matchable: boolean;
  notMatchable: NotMatchable | null;
  content: EntryContentView | null;
  fit: Fit;
  proposal: { asset: string; amount: string }[] | null;
  fitting: string[];
  eligible: EligibleView[];
  ineligible: { asset: string; reason: IneligibleReason }[];
}

export interface MatchedView {
  id: string;
  entry: string;
  date: string;
  amount: string;
  allocations: { asset: string; amount: string }[];
  decidedBy: string;
  decidedAt: string | null;
  inClosedPeriod: boolean;
}

export interface LapsedView {
  id: string;
  entry: string;
  /** The account the match was made on (fa2b v2): where it is taken back. */
  account: string;
  date: string;
  reason: LapseReason;
  reasonAsset: string | null;
  assets: string[];
  words: ServedWords;
}

export interface HistoryView {
  id: string;
  entry: string;
  account: string;
  action: 'matched' | 'unmatched';
  allocations: { asset: string; amount: string }[];
  entryAmount: string;
  entryDate: string;
  fingerprint: string;
  note: string;
  acknowledged: string[];
  inClosedPeriod: boolean;
  decidedBy: string;
  approverKind: string;
  credential: string;
  actionId: string;
  decidedAt: string | null;
}

export interface AccountMatchesView {
  account: string;
  /**
   * fa2b v2: false for an account the register as at the date doesn't
   * list, served only for its lapsed matches (state null: no tie state).
   */
  inRegister: boolean;
  state: ReconciliationState | null;
  entries: CandidateView[];
  matched: MatchedView[];
  lapsed: LapsedView[];
  history: HistoryView[];
}

export interface FixedAssetMatchesView {
  asOf: string;
  accounts: AccountMatchesView[];
}

/** The register's per-account tie, with fa1/fa2's reconciliation fields. */
export interface ReconciledTieRow extends LedgerTieRow {
  state?: ReconciliationState;
  difference?: string;
  words?: ServedWords | null;
}

/** A register line with fa2's sources and matches. */
export interface MatchedRegisterAsset extends RegisterAsset {
  accumulatedBy?: Sources;
  matches?: {
    id: string;
    entry: string;
    date: string;
    account: string;
    amount: string;
    decidedBy: string;
    decidedAt: string | null;
    inClosedPeriod: boolean;
  }[];
  lapsedMatches?: LapsedView[];
}

/* ------------------------------------------------------------------ */
/* Keys                                                                */
/* ------------------------------------------------------------------ */

/** FNV-1a, 32 bits, as 8 hex digits: a short, stable id part. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const slug = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40);

/**
 * An entry's key on an account, safe as a DOM id (lead's amendment 10):
 * one journal entry can be listed on more than one accumulated account.
 */
export function reviewKey(account: string, entry: string): string {
  return `fam-${fnv(`${account}\u0000${entry}`)}-${slug(entry)}`;
}
/** An account section's heading id. */
export function sectionId(account: string): string {
  return `fam-account-${fnv(account)}-${slug(account)}`;
}
/** A match row's key (take back), by account and the row id. */
export function matchKey(account: string, id: string): string {
  return `fam-${fnv(`${account}\u0000${id}`)}-${slug(id)}`;
}

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */

export type TieKind = 'asset' | 'accumulated';

/**
 * The short state word's key, aware of the account's kind (lead's
 * amendment 1): "entries name no asset" is a cause only an accumulated
 * depreciation account has.
 */
export function stateWordKey(
  kind: TieKind,
  state: ReconciliationState | undefined,
  ties: boolean
): string {
  const s = state ?? (ties ? 'reconciled' : 'contradicted');
  if (s === 'reconciled') return 'assets.match.state.reconciled';
  if (kind === 'asset') return 'assets.match.state.assetDiffers';
  return `assets.match.state.${s}`;
}

/** The banner's sentence key for a non-reconciled account. */
export function stateLineKey(
  kind: TieKind,
  state: ReconciliationState | undefined
): string {
  if (kind === 'asset') return 'assets.match.line.asset';
  return `assets.match.line.${state ?? 'contradicted'}`;
}

export interface BannerLine {
  account: string;
  kind: TieKind;
  state: ReconciliationState;
  lineKey: string;
  difference: string;
  words: ServedWords | null;
  /** Entries a person can open from here (an accumulated account only). */
  reviewCount: number;
  lapsedCount: number;
  section: string | null;
}

const kindRows = (r: FixedAssetRegister) => [
  ...r.ledger.assetAccounts.map((x) => ({
    row: x as ReconciledTieRow,
    kind: 'asset' as TieKind,
  })),
  ...r.ledger.accumulatedDepreciationAccounts.map((x) => ({
    row: x as ReconciledTieRow,
    kind: 'accumulated' as TieKind,
  })),
];

function differenceOf(row: ReconciledTieRow): string {
  if (row.difference !== undefined) return row.difference;
  const a = toUnits(row.ledger);
  const b = toUnits(row.register);
  return a === null || b === null ? '' : unitsToString(a - b);
}

function stateOf(row: ReconciledTieRow): ReconciliationState {
  if (row.state) return row.state;
  return differenceOf(row) !== '' && toUnits(differenceOf(row)) === 0n
    ? 'reconciled'
    : 'contradicted';
}

/** The register's accounts that aren't reconciled, in tie-table order. */
export function bannerLines(
  r: FixedAssetRegister,
  m: FixedAssetMatchesView | null
): BannerLine[] {
  return kindRows(r)
    .filter(({ row }) => stateOf(row) !== 'reconciled')
    .map(({ row, kind }) => {
      const view =
        kind === 'accumulated'
          ? m?.accounts.find((a) => a.account === row.account) ?? null
          : null;
      return {
        account: row.account,
        kind,
        state: stateOf(row),
        lineKey: stateLineKey(kind, stateOf(row)),
        difference: differenceOf(row),
        words: row.words ?? null,
        reviewCount: view ? view.entries.length : 0,
        lapsedCount: view ? view.lapsed.length : 0,
        section: kind === 'accumulated' ? sectionId(row.account) : null,
      };
    });
}

/** Whether any account's difference isn't zero (the banner's title). */
export function anyDifference(r: FixedAssetRegister): boolean {
  return (
    unregisteredRows(r).length > 0 ||
    kindRows(r).some(({ row }) => {
      const d = toUnits(differenceOf(row));
      return d === null || d !== 0n;
    })
  );
}

/**
 * Task fa4 (issue 246 round 4): the notice's sentence for an account no
 * asset in this register view uses. The amount has no sign: the words give
 * the side (the tie table keeps the sign).
 */
export interface UnregisteredLine {
  account: string;
  kind: TieKind;
  reason: UnregisteredReason;
  lineKey: string;
  amount: string;
  /** The earliest asset still to come, and its opening. */
  asset: string;
  from: string | null;
  words: ServedWords;
}
export function unregisteredLines(r: FixedAssetRegister): UnregisteredLine[] {
  return unregisteredRows(r).map((x) => ({
    account: x.account,
    kind: x.kind,
    reason: x.reason,
    lineKey: `assets.unregistered.line.${
      x.reason === 'OPENING_LATER' && x.registeredAssets.length > 1
        ? 'laterSeveral'
        : UNREGISTERED_WORD[x.reason]
    }`,
    amount: x.ledger.replace(/^-/, ''),
    asset: x.registeredAssets[0] ?? '',
    from: x.registeredFrom,
    words: x.words,
  }));
}
const UNREGISTERED_WORD: Record<UnregisteredReason, string> = {
  NO_REGISTERED_ASSET: 'none',
  CREDIT_BALANCE: 'credit',
  OPENING_LATER: 'later',
  WRONG_SIDE: 'wrongSide',
};
/** The tie table's state word for such an account. */
export const unregisteredStateKey = (reason: UnregisteredReason): string =>
  `assets.unregistered.state.${
    reason === 'CREDIT_BALANCE' ? 'none' : UNREGISTERED_WORD[reason]
  }`;
/** Whether an account has no registered asset at any date: the help is true. */
export const needsRegistering = (r: FixedAssetRegister): boolean =>
  unregisteredRows(r).some(
    (x) => x.reason === 'NO_REGISTERED_ASSET' || x.reason === 'CREDIT_BALANCE'
  );

export interface MatchSection {
  account: string;
  /** Null for an account the register doesn't list: no tie state. */
  state: ReconciliationState | null;
  /** False for an account the register doesn't list (fa2b v2). */
  inRegister: boolean;
  view: AccountMatchesView;
  section: string;
}

/**
 * fa2b v2 (the verifier's v1 S2): the accounts served for their lapsed
 * matches that the register as at the date doesn't list (no asset in that
 * register view uses them), in the order served: after the register's,
 * by account. Never a tie state.
 */
export function matchOnlyAccounts(
  r: FixedAssetRegister,
  m: FixedAssetMatchesView
): AccountMatchesView[] {
  const listed = new Set(
    r.ledger.accumulatedDepreciationAccounts.map((x) => x.account)
  );
  return m.accounts.filter(
    (a) => a.inRegister === false && !listed.has(a.account) && a.lapsed.length
  );
}

/**
 * fa2b v4 (the verifier's v3 item 2): the matches read with a match just
 * taken back dropped from its account's lapsed list (the POST succeeded, so
 * the row is known gone); a match-only account left with nothing lapsed
 * goes too. A failed reread or Refresh then never shows it again.
 */
export function withoutTakenBack(
  m: FixedAssetMatchesView,
  account: string,
  id: string
): FixedAssetMatchesView {
  return {
    ...m,
    accounts: m.accounts
      .map((a) =>
        a.account === account
          ? // fa2b v6 (the verifier's note 4): the server's taken-back
            // id, wherever the page still holds it (active when read).
            {
              ...a,
              lapsed: a.lapsed.filter((l) => l.id !== id),
              matched: a.matched.filter((l) => l.id !== id),
            }
          : a
      )
      .filter((a) => a.inRegister || a.lapsed.length > 0),
  };
}

/**
 * fa2b v5 (the lead's v5b ruling 1): the register read with the same taken-
 * back match dropped from its line's lapsed matches (by account and id), so
 * no line says it no longer counts once the server took it back.
 */
export function registerWithoutTakenBack(
  r: FixedAssetRegister,
  account: string,
  id: string
): FixedAssetRegister {
  const gone = (l: LapsedView) => l.id === id && l.account === account;
  return {
    ...r,
    assets: (r.assets as MatchedRegisterAsset[]).map((a) =>
      a.lapsedMatches?.some(gone)
        ? { ...a, lapsedMatches: a.lapsedMatches.filter((l) => !gone(l)) }
        : a
    ),
  };
}

/**
 * Whether no lapsed match is left anywhere the page shows one (fa2b v4,
 * the verifier's v3 item 1): every account's lapsed list, and every
 * register line's.
 */
export function noLapsedLeft(
  r: FixedAssetRegister,
  m: FixedAssetMatchesView
): boolean {
  return (
    m.accounts.every((a) => !a.lapsed.length) &&
    (r.assets as MatchedRegisterAsset[]).every((x) => !x.lapsedMatches?.length)
  );
}

/**
 * The accounts that get a section, in the tie table's order (Product/UX
 * Q1): one with entries, matches, lapsed matches or a state other than
 * reconciled; then (fa2b v2) the match-only accounts.
 */
export function matchSections(
  r: FixedAssetRegister,
  m: FixedAssetMatchesView,
  /**
   * fa2b v6 (the lead's ruling on the verifier's v6 probe): register
   * accounts whose own accepted Take back removed rows, kept on the page
   * until a matches read succeeds, so its line and focus stay.
   */
  keep: ReadonlySet<string> = new Set(),
  /**
   * Task fa6: the account holding an answer the person must still see (a
   * refusal). Its section stays whatever a read says, with an empty view if
   * the read no longer serves it: never a lapsed match to count.
   */
  held: string | null = null
): MatchSection[] {
  const out: MatchSection[] = [];
  for (const row of r.ledger
    .accumulatedDepreciationAccounts as ReconciledTieRow[]) {
    const view =
      m.accounts.find((a) => a.account === row.account) ??
      (held === row.account ? emptyView(row.account, true) : undefined);
    if (!view) continue;
    const state = stateOf(row);
    if (
      view.entries.length ||
      view.matched.length ||
      view.lapsed.length ||
      state !== 'reconciled' ||
      keep.has(row.account) ||
      held === row.account
    )
      out.push({
        account: row.account,
        state,
        inRegister: true,
        view,
        section: sectionId(row.account),
      });
  }
  for (const view of matchOnlyAccounts(r, m))
    out.push({
      account: view.account,
      state: null,
      inRegister: false,
      view,
      section: sectionId(view.account),
    });
  if (held !== null && !out.some((x) => x.account === held))
    out.push({
      account: held,
      state: null,
      inRegister: false,
      view: emptyView(held, false),
      section: sectionId(held),
    });
  return out;
}

const emptyView = (
  account: string,
  inRegister: boolean
): AccountMatchesView => ({
  account,
  inRegister,
  state: null,
  entries: [],
  matched: [],
  lapsed: [],
  history: [],
});

/* ------------------------------------------------------------------ */
/* Amounts                                                             */
/* ------------------------------------------------------------------ */

const abs = (x: bigint) => (x < 0n ? -x : x);
const units = (s: string) => toUnits(s) ?? 0n;

/** An amount for an input: the currency's decimals, no grouping. */
export function plainAmount(value: string, decimals: number): string {
  const u = toUnits(value);
  if (u === null) return value;
  const s = unitsToString(u, decimals);
  if (decimals > 0) return s;
  return s.replace(/\.0+$/, '');
}

export type AmountRead =
  | { ok: true; value: string; units: bigint }
  | { ok: false; reason: 'shape' | 'decimals' | 'empty' };

/**
 * What a person typed as an exact amount, with an optional minus (a typed
 * U+2212 too): thousands may be set apart (lib/typedNumber); no more decimals
 * than the company currency has.
 */
export function readAmount(text: string, decimals: number): AmountRead {
  const s = text.trim().replace(/\u2212/g, '-');
  const sign = s.startsWith('-') ? '-' : '';
  // With three decimals "1.234" is also how the page fills the field itself.
  const read = typedNumber(s.slice(sign.length), {
    decimals,
    ...(decimals > 2 ? { marks: { '.': 'decimal' as const } } : {}),
  });
  if (!read) return { ok: false, reason: sign ? 'shape' : 'empty' };
  if ('issue' in read) {
    const isLong = /amount(Decimals|Whole)$/.test(read.issue.key);
    return { ok: false, reason: isLong ? 'decimals' : 'shape' };
  }
  const value = `${sign}${read.value}`;
  return { ok: true, value, units: toUnits(value)! };
}

export interface AllocationRow {
  asset: string;
  amount: string;
}

/** Posted (remaining), allocated here and left, exactly; by size. */
export interface Summary {
  remaining: string;
  allocated: string;
  left: string;
  /** Something is allocated, and less than the whole remaining amount. */
  partial: boolean;
  /** The allocations add up to more than the remaining amount (by size). */
  over: boolean;
}

export function summary(
  c: CandidateView,
  rows: AllocationRow[],
  decimals: number
): Summary {
  const rem = units(c.remaining);
  let total = 0n;
  for (const r of rows) {
    const a = readAmount(r.amount, decimals);
    if (a.ok) total += a.units;
  }
  return {
    remaining: unitsToString(rem),
    allocated: unitsToString(total),
    left: unitsToString(rem - total),
    partial: total !== 0n && abs(total) < abs(rem),
    over: abs(total) > abs(rem),
  };
}

export interface Impact {
  asset: string;
  name: string;
  amount: string;
  accumulatedBefore: string;
  accumulatedAfter: string;
  nbvBefore: string;
  nbvAfter: string;
  bookedBefore: string;
  bookedAfter: string;
  /** The most it can take: cost − residual. */
  cap: string;
  scheduleMonth: string;
  /** After is beyond the cap (OVER_DEPRECIATED above). */
  overCap: boolean;
  /** A reversal below what is named or matched after its start. */
  belowFloor: boolean;
  floor: string;
}

/**
 * What a match of `amount` does to an eligible asset, from the served
 * facts only (nothing recomputed from a schedule). The entry is dated on
 * or before the page's date, so it counts in accumulated as at it.
 */
export function impact(e: EligibleView, amount: string): Impact {
  const x = units(amount);
  const acc = units(e.accumulatedDepreciation);
  const nbv = units(e.netBookValue);
  const booked = units(e.booked);
  const cap = booked + units(e.room);
  const floor = units(e.bookedBy.linked) + units(e.bookedBy.matched);
  return {
    asset: e.asset,
    name: e.name,
    amount: unitsToString(x),
    accumulatedBefore: unitsToString(acc),
    accumulatedAfter: unitsToString(acc + x),
    nbvBefore: unitsToString(nbv),
    nbvAfter: unitsToString(nbv - x),
    bookedBefore: unitsToString(booked),
    bookedAfter: unitsToString(booked + x),
    cap: unitsToString(cap),
    scheduleMonth: e.scheduleMonth,
    overCap: booked + x > cap,
    belowFloor: floor + x < 0n,
    floor: unitsToString(floor),
  };
}

/* ------------------------------------------------------------------ */
/* Suggestions                                                         */
/* ------------------------------------------------------------------ */

export interface Prefill {
  rows: AllocationRow[];
  /** The rows are Pacioli's suggestion (exact, split, reversal). */
  suggested: boolean;
}

/**
 * The review's first rows: an exact, split or reversal suggestion fills
 * them, labelled as such; ambiguous and none fill nothing (Product/UX).
 */
export function prefill(c: CandidateView, decimals: number): Prefill {
  const eligible = new Set(c.eligible.map((e) => e.asset));
  if (
    (c.fit === 'exact' || c.fit === 'split' || c.fit === 'reversal') &&
    c.proposal?.length &&
    c.proposal.every((p) => eligible.has(p.asset))
  )
    return {
      rows: c.proposal.map((p) => ({
        asset: p.asset,
        amount: plainAmount(p.amount, decimals),
      })),
      suggested: true,
    };
  return { rows: [{ asset: '', amount: '' }], suggested: false };
}

/**
 * Whether the rows are still Pacioli's suggestion as the candidate reads
 * now (the verifier's fa2b v1 follow-up): the fresh proposal, the same
 * assets and amounts in the same order. Edited rows, or a proposal that
 * changed or went, are no longer labelled as Pacioli's.
 */
export function stillSuggested(
  c: CandidateView,
  rows: AllocationRow[],
  decimals: number
): boolean {
  const p = prefill(c, decimals);
  if (!p.suggested || p.rows.length !== rows.length) return false;
  return p.rows.every((r, i) => {
    const a = readAmount(rows[i].amount, decimals);
    const b = readAmount(r.amount, decimals);
    return rows[i].asset === r.asset && a.ok && b.ok && a.units === b.units;
  });
}

/** The fit's words key and its parameters. */
export function fitWords(
  c: CandidateView,
  nameOf: (asset: string) => string
): { key: string; params: Record<string, string | number> } {
  const month = c.date.slice(0, 7);
  switch (c.fit) {
    case 'exact':
      return {
        key: 'assets.match.fit.exact',
        params: { asset: nameOf(c.proposal?.[0]?.asset ?? ''), month },
      };
    case 'split':
      return {
        key: 'assets.match.fit.split',
        params: { month, count: c.proposal?.length ?? 0 },
      };
    case 'reversal':
      return {
        key: 'assets.match.fit.reversal',
        params: { asset: nameOf(c.proposal?.[0]?.asset ?? '') },
      };
    case 'ambiguous':
      return {
        key: 'assets.match.fit.ambiguous',
        params: { count: c.fitting.length },
      };
    default:
      return { key: 'assets.match.fit.none', params: {} };
  }
}

/* ------------------------------------------------------------------ */
/* Checks before Confirm                                               */
/* ------------------------------------------------------------------ */

export interface Issue {
  field: string;
  key: string;
  params?: Record<string, string | number>;
}

export const MIN_NOTE = 10;

/**
 * The duplicate-month warning for the current rows (lead's amendment 4):
 * only the assets given a positive amount, as the backend applies
 * DUPLICATE_PERIOD to positive allocations only.
 */
export function duplicateWarning(
  c: CandidateView,
  rows: AllocationRow[],
  decimals: number
): { assets: EligibleView[]; signature: string } {
  const assets: EligibleView[] = [];
  for (const r of rows) {
    const e = c.eligible.find((x) => x.asset === r.asset);
    const a = readAmount(r.amount, decimals);
    if (!e?.duplicate?.entries.length || !a.ok || a.units <= 0n) continue;
    if (!assets.includes(e)) assets.push(e);
  }
  const signature = assets
    .map(
      (e) =>
        `${e.asset}:${e
          .duplicate!.entries.map((d) => `${d.entry}=${d.amount}`)
          .join(',')}`
    )
    .sort()
    .join('|');
  return { assets, signature };
}

/**
 * Every client-side reason Confirm can't proceed yet, each tied to its
 * field. The server stays authoritative.
 */
export function checkReview(
  c: CandidateView,
  rows: AllocationRow[],
  opts: { acknowledged: boolean; note: string; decimals: number }
): Issue[] {
  const issues: Issue[] = [];
  const negative = units(c.remaining) < 0n;
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const asset = `allocations[${i}].asset`;
    const field = `allocations[${i}].amount`;
    const e = c.eligible.find((x) => x.asset === r.asset);
    if (!r.asset) issues.push({ field: asset, key: 'assets.match.err.asset' });
    else if (seen.has(r.asset))
      issues.push({ field: asset, key: 'assets.match.err.twice' });
    else if (!e)
      issues.push({ field: asset, key: 'assets.match.err.notEligible' });
    if (r.asset) seen.add(r.asset);
    const a = readAmount(r.amount, opts.decimals);
    if (!a.ok) {
      issues.push({
        field,
        key:
          a.reason === 'decimals'
            ? 'assets.match.err.decimals'
            : 'assets.match.err.shape',
        params: { n: opts.decimals },
      });
      return;
    }
    if (a.units === 0n) {
      issues.push({ field, key: 'assets.match.err.zero' });
      return;
    }
    if (a.units < 0n !== negative) {
      issues.push({
        field,
        key: negative
          ? 'assets.match.err.signReversal'
          : 'assets.match.err.signDepreciation',
        params: { entry: c.entry },
      });
      return;
    }
    if (e) {
      const x = impact(e, a.value);
      if (x.overCap)
        issues.push({
          field,
          key: 'assets.match.err.overCap',
          params: { name: e.name, after: x.bookedAfter, cap: x.cap },
        });
      else if (x.belowFloor)
        issues.push({
          field,
          key: 'assets.match.err.belowFloor',
          params: { name: e.name, booked: x.floor },
        });
    }
  });
  const s = summary(c, rows, opts.decimals);
  if (s.over)
    issues.push({
      field: 'allocations',
      key: 'assets.match.err.over',
      params: { total: s.allocated, remaining: s.remaining, entry: c.entry },
    });
  if (
    duplicateWarning(c, rows, opts.decimals).assets.length &&
    !opts.acknowledged
  )
    issues.push({ field: 'acknowledge', key: 'assets.match.err.acknowledge' });
  if (opts.note.trim().length < MIN_NOTE)
    issues.push({
      field: 'note',
      key: 'assets.match.err.note',
      params: { min: MIN_NOTE },
    });
  return issues;
}

/** The request body for a match, from the candidate as read now. */
export function matchBody(
  account: string,
  c: CandidateView,
  rows: AllocationRow[],
  opts: {
    acknowledged: boolean;
    note: string;
    decimals: number;
    approverId: string;
  }
) {
  const dup = duplicateWarning(c, rows, opts.decimals).assets.length > 0;
  return {
    answer: 'matched' as const,
    entry: c.entry,
    account,
    fingerprint: c.content?.fingerprint ?? '',
    entryAmount: c.remaining,
    allocations: rows.map((r) => {
      const a = readAmount(r.amount, opts.decimals);
      return { asset: r.asset, amount: a.ok ? a.value : r.amount };
    }),
    ...(dup && opts.acknowledged
      ? { acknowledge: ['DUPLICATE_PERIOD'] as string[] }
      : {}),
    note: opts.note.trim(),
    approverId: opts.approverId,
    approverKind: 'human' as const,
  };
}

/* ------------------------------------------------------------------ */
/* Freshness                                                           */
/* ------------------------------------------------------------------ */

/** What the open review was read from (lead's amendment 2). */
export interface ReadMark {
  fingerprint: string;
  remaining: string;
  matchable: boolean;
  notMatchable: NotMatchable | null;
}

export const readMark = (c: CandidateView): ReadMark => ({
  fingerprint: c.content?.fingerprint ?? '',
  remaining: c.remaining,
  matchable: c.matchable,
  notMatchable: c.notMatchable,
});

/**
 * The open review against a fresh read: `same` only when the entry is
 * listed with the same fingerprint, remaining amount and matchability;
 * `gone` when it is no longer listed; else `changed`.
 */
export function freshness(
  mark: ReadMark,
  now: CandidateView | undefined
): 'same' | 'changed' | 'gone' {
  if (!now) return 'gone';
  const m = readMark(now);
  return m.fingerprint === mark.fingerprint &&
    toUnits(m.remaining) === toUnits(mark.remaining) &&
    m.matchable === mark.matchable &&
    m.notMatchable === mark.notMatchable
    ? 'same'
    : 'changed';
}

/**
 * Rows kept after a fresh read (amendments 2 and 3): the asset, the
 * amount and whether that asset is still eligible.
 */
export function keptRows(
  rows: AllocationRow[],
  now: CandidateView
): { rows: AllocationRow[]; noLonger: string[] } {
  const eligible = new Set(now.eligible.map((e) => e.asset));
  return {
    rows: rows.length ? rows : [{ asset: '', amount: '' }],
    noLonger: rows
      .filter((r) => r.asset && !eligible.has(r.asset))
      .map((r) => r.asset),
  };
}

/* ------------------------------------------------------------------ */
/* Matched, lapsed, history                                            */
/* ------------------------------------------------------------------ */

/**
 * History newest first (lead's amendment 6: served oldest first): by
 * decidedAt, then by id (its sequence ends the id), both descending.
 */
export function sortedHistory(h: HistoryView[]): HistoryView[] {
  return [...h].sort(
    (a, b) =>
      (b.decidedAt ?? '').localeCompare(a.decidedAt ?? '') ||
      b.id.localeCompare(a.id)
  );
}

/** A valid match with its row's note and acknowledgement. */
export interface MatchedDetail extends MatchedView {
  note: string;
  acknowledged: string[];
  entryAmount: string;
  /** What still names no asset when only part was matched, else null. */
  left: string | null;
}

export function matchedDetails(v: AccountMatchesView): MatchedDetail[] {
  return v.matched.map((m) => {
    const row = v.history.find((h) => h.id === m.id);
    const listed = v.entries.find(
      (e) => e.entry === m.entry && e.notMatchable === 'MATCH_EXISTS'
    );
    return {
      ...m,
      note: row?.note ?? '',
      acknowledged: row?.acknowledged ?? [],
      entryAmount: row?.entryAmount ?? m.amount,
      left: listed && units(listed.remaining) !== 0n ? listed.remaining : null,
    };
  });
}

/** The valid match of an entry that is only partly matched. */
export function partialOf(
  v: AccountMatchesView,
  c: CandidateView
): MatchedView | null {
  return c.notMatchable === 'MATCH_EXISTS'
    ? v.matched.find((m) => m.entry === c.entry) ?? null
    : null;
}

export type LapsedNow =
  | { kind: 'amount'; amount: string }
  | { kind: 'cancelled' }
  | { kind: 'notListed' };

/**
 * What a lapsed match's entry holds naming no asset now (Product/UX S2-3),
 * from its own listing; nothing invented when it isn't listed.
 */
export function lapsedNow(v: AccountMatchesView, l: LapsedView): LapsedNow {
  const c = v.entries.find(
    (e) => e.entry === l.entry && e.notMatchable === 'MATCH_LAPSED'
  );
  if (c) return { kind: 'amount', amount: c.remaining };
  return l.reason === 'cancelled'
    ? { kind: 'cancelled' }
    : { kind: 'notListed' };
}

/** The lapsed match's served words in en/vi; pl is the page's own. */
export function servedWords(
  w: ServedWords | null | undefined,
  lang: string
): { text: string; lang: 'en' | 'vi' | 'pl' } | null {
  if (!w) return null;
  if (lang === 'pl' && w.pl) return { text: w.pl, lang: 'pl' };
  return lang === 'vi'
    ? { text: w.vi, lang: 'vi' }
    : { text: w.en, lang: 'en' };
}

/**
 * Focus after a decision: the next entry in the list (as it was ordered
 * before the decision) still listed and open to a review, else the first
 * such entry, else null (the section heading).
 */
export function nextUnresolved(
  before: string[],
  after: CandidateView[],
  decided: string
): string | null {
  const open = new Set(after.filter((c) => c.matchable).map((c) => c.entry));
  const i = before.indexOf(decided);
  for (const e of [...before.slice(i + 1), ...before.slice(0, Math.max(i, 0))])
    if (e !== decided && open.has(e)) return e;
  const first = after.find((c) => c.matchable && c.entry !== decided);
  return first ? first.entry : null;
}

/* ------------------------------------------------------------------ */
/* Refusals                                                            */
/* ------------------------------------------------------------------ */

/** The server's refusal reasons the page words itself. */
export const REFUSAL_REASONS = [
  'NEEDS_PERSON',
  'NOTE_TOO_SHORT',
  'REQUIRED',
  'UNKNOWN_ACKNOWLEDGEMENT',
  'NOT_EXACT_MONEY',
  'ZERO_AMOUNT',
  'DUPLICATE_ASSET',
  'MIXED_SIGNS',
  'OVER_REMAINING',
  'NOT_FOUND',
  'NOT_MATCHABLE',
  'NOTHING_TO_MATCH',
  'MATCH_EXISTS',
  'NOT_ON_ACCOUNT',
  'BEFORE_OPENING',
  'BEFORE_IN_SERVICE',
  'ASSET_DISPOSED',
  'DEPRECIATION_DRAFT_PENDING',
  'ASSET_DRAFT_PENDING',
  'OVER_DEPRECIATED',
  'DUPLICATE_PERIOD',
  'NOTHING_TO_UNDO',
  'MATCH_CHANGED',
  'MATCH_REQUIRED',
] as const;

/**
 * Task fa6: the refusals that prove the page is old (a current page wouldn't
 * have offered this, or sent it), so it reads both lists again. An asset's
 * reason proves it for a match (only assets that can take the entry are
 * offered) and not for a take back (offered on a current page too). A
 * changed entry has its own reread (Refusal.changed). Any reason not listed
 * here, a new one too, rereads nothing.
 */
export const PROVES_OLD: Record<'matched' | 'unmatched', readonly string[]> = {
  matched: [
    'MATCH_EXISTS',
    'NOT_MATCHABLE',
    'NOTHING_TO_MATCH',
    'NOT_FOUND',
    'NOT_ON_ACCOUNT',
    'BEFORE_OPENING',
    'BEFORE_IN_SERVICE',
    'ASSET_DISPOSED',
    'DEPRECIATION_DRAFT_PENDING',
    'ASSET_DRAFT_PENDING',
    'OVER_DEPRECIATED',
    'DUPLICATE_PERIOD',
  ],
  unmatched: ['MATCH_CHANGED', 'NOTHING_TO_UNDO'],
};
export const provesOld = (
  action: 'matched' | 'unmatched',
  reason: string
): boolean => PROVES_OLD[action].includes(reason);

/**
 * Task fa6: whether a failure is no answer from Pacioli, so nobody can say
 * whether the decision was recorded: a dropped connection, or a reply that
 * isn't the server's own (its refusals and errors always carry a code; the
 * client puts the bare status where there is none, e.g. a proxy's 502 page).
 */
export function noAnswer(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status === 0 || err.code === String(err.status);
}
/** The same for a reply that came as a success: it must hold the decision. */
export function requireDecision<T extends { match?: unknown }>(res: T): T {
  if (!res?.match) throw new ApiError(0, 'NO_ANSWER', 'no decision in reply');
  return res;
}

/** What the page still says of the last send, on its account's section. */
export interface Held {
  account: string;
  /** Refused (an alert), or done or found out since (a status). */
  tone: 'refused' | 'done';
  text: string;
  /** The match the refusal says stands now. */
  standing: string | null;
}

export interface Refusal {
  /** The server's own reason ('' when none). */
  reason: string;
  /** MATCH_CHANGED: the match that stands now. */
  standing: {
    id: string;
    allocations: { asset: string; amount: string }[];
    lapsed: boolean;
  } | null;
  /** Who made that match, or took back the one named, and when. */
  who: string;
  when: string;
  key: string;
  params: Record<string, string | number>;
  field: string | null;
  /** The entry changed: read again before another confirmation. */
  changed: boolean;
  /** No words of ours: show the server's message. */
  fallback: boolean;
}

/**
 * A refused POST, in the page's words: its code and details (reason,
 * field, asset, drafts, entries, ownerApproverName).
 */
export function refusalOf(
  code: string,
  details: unknown,
  entry: string,
  nameOf: (asset: string) => string
): Refusal {
  const d = (details ?? {}) as Record<string, unknown>;
  const reason = typeof d.reason === 'string' ? d.reason : '';
  const field = typeof d.field === 'string' ? d.field : null;
  const asset = typeof d.asset === 'string' ? nameOf(d.asset) : '';
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const st = (d.standing ?? null) as {
    id?: unknown;
    allocations?: { asset: string; amount: string }[];
    decidedBy?: unknown;
    decidedAt?: unknown;
    lapsed?: unknown;
  } | null;
  const base = {
    reason,
    standing: st
      ? {
          id: str(st.id),
          allocations: st.allocations ?? [],
          lapsed: st.lapsed === true,
        }
      : null,
    who: str(st ? st.decidedBy : d.takenBackBy),
    when: str(st ? st.decidedAt : d.takenBackAt),
  };
  if (code === 'APPROVER_NAME_MISMATCH')
    return {
      ...base,
      key: 'assets.match.refused.nameMismatch',
      params: { name: String(d.ownerApproverName ?? '') },
      field: null,
      changed: false,
      fallback: false,
    };
  if (code === 'FORBIDDEN' || code === 'UNAUTHORIZED')
    return {
      ...base,
      key: 'assets.match.refused.forbidden',
      params: {},
      field: null,
      changed: false,
      fallback: false,
    };
  if (reason === 'ENTRY_CHANGED')
    return {
      ...base,
      key: 'assets.match.refused.changed',
      params: { entry },
      field: null,
      changed: true,
      fallback: false,
    };
  if (!(REFUSAL_REASONS as readonly string[]).includes(reason))
    return {
      ...base,
      key: '',
      params: {},
      field,
      changed: false,
      fallback: true,
    };
  const list = (v: unknown) =>
    Array.isArray(v)
      ? v
          .map((x) =>
            typeof x === 'string'
              ? x
              : `${(x as { entry?: string }).entry ?? ''} (${
                  (x as { amount?: string }).amount ?? ''
                })`
          )
          .join(', ')
      : '';
  return {
    ...base,
    key: `assets.match.refused.${
      // Nobody to name: no match was ever there, or the id was another's.
      reason === 'NOTHING_TO_UNDO' && !(base.who && base.when)
        ? 'nothingThere'
        : reason
    }`,
    params: {
      entry,
      asset,
      drafts: list(d.drafts),
      entries: list(d.entries),
      remaining: typeof d.remaining === 'string' ? d.remaining : '',
    },
    field,
    changed: false,
    fallback: false,
  };
}

/** The asset's name from the register, else its code. */
export function assetNames(
  r: FixedAssetRegister | null | undefined
): (asset: string) => string {
  const map = new Map((r?.assets ?? []).map((a) => [a.asset, a.name]));
  return (a: string) => map.get(a) ?? a;
}

/**
 * A register line's "where its depreciation comes from" is shown only
 * when a person's match is part of it (or a match to it lapsed): ordinary
 * lines read as before.
 */
export function showSources(a: MatchedRegisterAsset): boolean {
  return (
    (!!a.accumulatedBy && units(a.accumulatedBy.matched) !== 0n) ||
    !!a.matches?.length ||
    !!a.lapsedMatches?.length
  );
}

/** The ineligible reason's words key. */
export const ineligibleKey = (r: string) =>
  (INELIGIBLE_REASONS as readonly string[]).includes(r)
    ? `assets.match.ineligible.${r}`
    : 'assets.match.ineligible.unknown';

/** The entry's month as YYYY-MM. */
export const monthOf = (date: string) => date.slice(0, 7);

/**
 * fa2b v6: what an accepted Match or Take back came to, for the page: the
 * match taken back (if it was one), and where the action left focus (its
 * form), for the one focus rule.
 */
export interface SentAnswer {
  tookBack?: { id: string; lapsed: boolean };
  from: string;
}
