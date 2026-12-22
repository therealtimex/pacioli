/**
 * Task fa2 (#246 round 2): which posted entries naming no asset a person
 * may match to which assets, and what Pacioli's own schedule proposes.
 *
 * A proposal is data in a read and changes nothing: no state, no booked
 * amount, no tie (lead's control 7). The person decides; the schedule only
 * makes a suggestion when it fits exactly.
 *
 * **Matchable** (`notMatchable` otherwise): a posted Journal Entry (other
 * documents aren't offered: `NOT_JOURNAL_ENTRY`), not an Opening Entry
 * that starts the books (that is history: `OPENING_ENTRY`), with no live
 * row crediting a fixed asset account (a hand-booked disposal, not matched
 * in this round: `HAND_BOOKED_DISPOSAL`), and not already matched on the
 * account (`MATCH_EXISTS`; a lapsed match: `MATCH_LAPSED`, take it back
 * first).
 *
 * **Eligible assets** for an entry dated `t` on account X: the assets
 * whose accumulated depreciation account is X and
 * - `BEFORE_OPENING`: t is after its opening date (an entry its opening
 *   covers is its history);
 * - `BEFORE_IN_SERVICE`: t is on or after its in-service date;
 * - `ASSET_DISPOSED`: it has no posted disposal (a match can't correct a
 *   disposal already posted: its accumulated depreciation removed is in
 *   the ledger);
 * - `DEPRECIATION_DRAFT_PENDING`: it has no depreciation draft not posted
 *   (that draft was computed without the match and would book the month
 *   twice, its approval still valid).
 *
 * **Fits** (the entry's remaining amount R, the asset's schedule for the
 * entry's month S(A) = cumulative to the month's end − cumulative to the
 * previous month's end):
 * - `exact`: R > 0 and exactly one eligible asset with nothing booked in
 *   the month has S(A) = R;
 * - `ambiguous`: two or more such assets; nothing is proposed;
 * - `split`: R > 0 equals Σ S(A) over every eligible asset with nothing
 *   booked in the month and S(A) > 0, two or more of them;
 * - `reversal`: R < 0 and exactly one eligible asset holds an entry (a
 *   line naming it, or a valid match) of exactly −R on the account dated
 *   on or before the reversal: the absolute amount is compared (lead's
 *   control 12); two or more: `ambiguous`;
 * - `none`: anything else.
 * An asset with depreciation already booked in the month (a posted line
 * naming it or a valid match on the account) is `duplicate` and never in a
 * proposal.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import { bookStartOpenings } from 'models/openings/bookStart';
import {
  AssetState,
  FixedAssetRow,
  assetMatchBook,
  assetState,
  cumulativeDepreciation,
  fixedAssetRegister,
  fixedAssets,
  linesOf,
  monthEnd,
} from './fixedAssets';
import {
  EntryContent,
  MatchBook,
  allocationsOf,
  disposalDates,
  entryContents,
  matchKey,
} from './matches';
import {
  MatchedEntry,
  LapsedEntry,
  ReconciliationState,
  matchesOut,
} from './reconciliation';

export type IneligibleReason =
  | 'BEFORE_OPENING'
  | 'BEFORE_IN_SERVICE'
  | 'ASSET_DISPOSED'
  | 'DEPRECIATION_DRAFT_PENDING'
  | 'ASSET_DRAFT_PENDING';

export type NotMatchableReason =
  | 'NOT_JOURNAL_ENTRY'
  | 'OPENING_ENTRY'
  | 'HAND_BOOKED_DISPOSAL'
  | 'MATCH_EXISTS'
  | 'MATCH_LAPSED';

export type Fit = 'exact' | 'ambiguous' | 'split' | 'reversal' | 'none';

export interface MonthBooked {
  amount: Money;
  entries: { entry: string; amount: Money; matched: boolean }[];
}

export interface EligibleAsset {
  asset: string;
  assetName: string;
  /** Its schedule for the entry's month. */
  scheduleMonth: Money;
  /** Booked now: opening, lines naming it (posted and drafts), matches. */
  booked: Money;
  bookedBy: AssetState['bookedBy'];
  /** Accumulated depreciation as at the read's date, and book value. */
  accumulated: Money;
  netBookValue: Money;
  /** Cost − residual − booked: how much more may be matched to it. */
  room: Money;
  /** Depreciation already booked for it in the entry's month. */
  duplicate: MonthBooked | null;
}

export interface Candidate {
  schemaName: string;
  entry: string;
  date: string;
  account: string;
  /** What it holds naming no asset now (after valid matches). */
  remaining: Money;
  kind: 'depreciation' | 'reversal';
  content: EntryContent | null;
  matchable: boolean;
  notMatchable: NotMatchableReason | null;
  fit: Fit;
  proposal: { asset: string; amount: Money }[] | null;
  /** For `ambiguous`: the assets that fit equally. */
  fitting: string[];
  eligible: EligibleAsset[];
  ineligible: { asset: string; reason: IneligibleReason }[];
  /** The entry is covered by an opening while another asset is live. */
  mixed: boolean;
}

export interface AccountCandidates {
  account: string;
  /**
   * Task fa2b: whether the register as at the date lists the account. An
   * account it doesn't list is served only for its lapsed matches (to be
   * seen and taken back): `state` null, no candidates. Never a tie state.
   */
  inRegister: boolean;
  state: ReconciliationState | null;
  candidates: Candidate[];
  matched: MatchedEntry[];
  lapsed: LapsedEntry[];
}

/** `YYYY-MM` of a date, and the previous month's last day. */
const monthOf = (d: string) => d.slice(0, 7);
function previousMonthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const p = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return monthEnd(p);
}

/** The asset's schedule for a month. */
export function scheduleMonth(
  fyo: Fyo,
  asset: FixedAssetRow,
  month: string
): Money {
  return cumulativeDepreciation(fyo, asset, monthEnd(month)).sub(
    cumulativeDepreciation(fyo, asset, previousMonthEnd(month))
  );
}

/**
 * What is booked for the asset in a month on its accumulated account:
 * posted lines naming it (credit − debit, per entry) and valid matches.
 */
export async function bookedInMonth(
  fyo: Fyo,
  asset: FixedAssetRow,
  month: string,
  book: MatchBook
): Promise<MonthBooked> {
  const per = new Map<string, Money>();
  for (const l of await linesOf(fyo, asset.name))
    if (
      l.submitted &&
      l.account === asset.accumulatedDepreciationAccount &&
      monthOf(l.date) === month
    )
      per.set(
        l.entry,
        (per.get(l.entry) ?? fyo.pesa(0)).add(l.credit).sub(l.debit)
      );
  const entries: MonthBooked['entries'] = [...per]
    .filter(([, v]) => !v.isZero())
    .map(([entry, amount]) => ({ entry, amount, matched: false }));
  for (const { match, amount } of allocationsOf(book, asset.name))
    if (monthOf(match.entryDate) === month)
      entries.push({ entry: match.entry, amount, matched: true });
  return {
    amount: entries.reduce((s, e) => s.add(e.amount), fyo.pesa(0)),
    entries,
  };
}

/** Why an asset can't take an entry dated `date`, or null. */
export function ineligibility(
  asset: FixedAssetRow,
  date: string,
  state: Pick<AssetState, 'draftEntries' | 'pendingEntries'>,
  disposedOn: string | undefined
): IneligibleReason | null {
  if (asset.openingDate && date <= asset.openingDate) return 'BEFORE_OPENING';
  if (date < asset.inServiceDate) return 'BEFORE_IN_SERVICE';
  if (disposedOn) return 'ASSET_DISPOSED';
  return pendingDraft(state);
}

/**
 * An open draft naming the asset (core reading B1): a match now would
 * make it stale, and it would post as drafted. Depreciation drafts keep
 * their own reason; any other (a disposal with no catch-up, …) is
 * ASSET_DRAFT_PENDING. Used on confirm and on take-back.
 */
export function pendingDraft(
  state: Pick<AssetState, 'draftEntries' | 'pendingEntries'>
): 'DEPRECIATION_DRAFT_PENDING' | 'ASSET_DRAFT_PENDING' | null {
  if (state.draftEntries.length) return 'DEPRECIATION_DRAFT_PENDING';
  if (state.pendingEntries.length) return 'ASSET_DRAFT_PENDING';
  return null;
}

/** The leaf accounts of type Fixed Asset. */
export async function fixedAssetAccounts(fyo: Fyo): Promise<Set<string>> {
  return new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType: 'Fixed Asset' },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
}

/** Why an entry can't be matched at all (before the match rows), or null. */
export async function entryNotMatchable(
  fyo: Fyo,
  schemaName: string,
  content: EntryContent | null,
  fa: Set<string>
): Promise<NotMatchableReason | null> {
  if (schemaName !== ModelNameEnum.JournalEntry || !content)
    return 'NOT_JOURNAL_ENTRY';
  const { names } = await bookStartOpenings(fyo);
  if (names.has(content.name)) return 'OPENING_ENTRY';
  if (content.rows.some((r) => fa.has(r.account) && r.credit.isPositive()))
    return 'HAND_BOOKED_DISPOSAL';
  return null;
}

/** Each asset's state now, and its first posted disposal. */
export interface MatchContext {
  assets: FixedAssetRow[];
  book: MatchBook;
  states: Map<string, AssetState>;
  disposed: Map<string, string>;
  fa: Set<string>;
}

export async function matchContext(fyo: Fyo): Promise<MatchContext> {
  const assets = await fixedAssets(fyo);
  const book = await assetMatchBook(fyo);
  const states = new Map<string, AssetState>();
  for (const a of assets)
    states.set(a.name, await assetState(fyo, a, '9999-12-31', book));
  return {
    assets,
    book,
    states,
    disposed: await disposalDates(fyo, assets),
    fa: await fixedAssetAccounts(fyo),
  };
}

/** An entry's candidates on an account (see the header). */
export async function candidateFor(
  fyo: Fyo,
  ctx: MatchContext,
  input: {
    schemaName: string;
    entry: string;
    date: string;
    account: string;
    remaining: Money;
    mixed: boolean;
    content: EntryContent | null;
    asOf: string;
  }
): Promise<Candidate> {
  const { account, date, remaining, content } = input;
  let notMatchable = await entryNotMatchable(
    fyo,
    input.schemaName,
    content,
    ctx.fa
  );
  if (!notMatchable) {
    const latest = ctx.book.latest.get(matchKey(input.entry, account));
    if (latest?.action === 'matched')
      notMatchable = ctx.book.active.some((m) => m.id === latest.id)
        ? 'MATCH_EXISTS'
        : 'MATCH_LAPSED';
  }
  const month = monthOf(date);
  const eligible: EligibleAsset[] = [];
  const ineligible: Candidate['ineligible'] = [];
  const onAccount = ctx.assets.filter(
    (a) => a.accumulatedDepreciationAccount === account
  );
  for (const a of onAccount) {
    const state = ctx.states.get(a.name)!;
    const reason = ineligibility(a, date, state, ctx.disposed.get(a.name));
    if (reason) {
      ineligible.push({ asset: a.name, reason });
      continue;
    }
    const at = await assetState(fyo, a, input.asOf, ctx.book);
    const inMonth = await bookedInMonth(fyo, a, month, ctx.book);
    eligible.push({
      asset: a.name,
      assetName: a.assetName,
      scheduleMonth: scheduleMonth(fyo, a, month),
      booked: state.booked,
      bookedBy: state.bookedBy,
      accumulated: at.accumulated,
      netBookValue: a.cost.sub(at.accumulated),
      room: a.cost.sub(a.residualValue).sub(state.booked),
      duplicate:
        inMonth.amount.isZero() && !inMonth.entries.length ? null : inMonth,
    });
  }
  const out: Candidate = {
    schemaName: input.schemaName,
    entry: input.entry,
    date,
    account,
    remaining,
    kind: remaining.isNegative() ? 'reversal' : 'depreciation',
    content,
    matchable: !notMatchable,
    notMatchable,
    fit: 'none',
    proposal: null,
    fitting: [],
    eligible,
    ineligible,
    mixed: input.mixed,
  };
  if (notMatchable || remaining.isZero()) return out;
  if (remaining.isPositive()) {
    const free = eligible.filter(
      (e) => !e.duplicate && e.scheduleMonth.isPositive()
    );
    const fits = free.filter((e) => e.scheduleMonth.eq(remaining));
    if (fits.length === 1) {
      out.fit = 'exact';
      out.proposal = [{ asset: fits[0].asset, amount: remaining }];
    } else if (fits.length > 1) {
      out.fit = 'ambiguous';
      out.fitting = fits.map((e) => e.asset);
    } else if (
      free.length > 1 &&
      free.reduce((s, e) => s.add(e.scheduleMonth), fyo.pesa(0)).eq(remaining)
    ) {
      out.fit = 'split';
      out.proposal = free.map((e) => ({
        asset: e.asset,
        amount: e.scheduleMonth,
      }));
    }
    return out;
  }
  // A reversal: the asset holding an entry of exactly −R on the account.
  const size = remaining.neg();
  const holders: string[] = [];
  for (const e of eligible) {
    const a = onAccount.find((x) => x.name === e.asset)!;
    const per = new Map<string, Money>();
    for (const l of await linesOf(fyo, a.name))
      if (l.submitted && l.account === account && l.date <= date)
        per.set(
          l.entry,
          (per.get(l.entry) ?? fyo.pesa(0)).add(l.credit).sub(l.debit)
        );
    for (const { match, amount } of allocationsOf(ctx.book, a.name))
      if (match.entryDate <= date)
        per.set(match.entry, (per.get(match.entry) ?? fyo.pesa(0)).add(amount));
    if ([...per.values()].some((v) => v.eq(size))) holders.push(a.name);
  }
  if (holders.length === 1) {
    out.fit = 'reversal';
    out.proposal = [{ asset: holders[0], amount: remaining }];
  } else if (holders.length > 1) {
    out.fit = 'ambiguous';
    out.fitting = holders;
  }
  return out;
}

/**
 * Every account's entries naming no asset as at `asOf`, with their
 * candidates; and each account's valid and lapsed matches.
 */
export async function matchCandidates(
  fyo: Fyo,
  input: { asOf: string; account?: string; asset?: string }
): Promise<AccountCandidates[]> {
  const register = await fixedAssetRegister(fyo, input.asOf);
  const ctx = await matchContext(fyo);
  const out: AccountCandidates[] = [];
  const wantAccount = input.asset
    ? ctx.assets.find((a) => a.name === input.asset)
        ?.accumulatedDepreciationAccount ?? '\u0000'
    : input.account;
  for (const row of register.ledger.accumulatedAccounts) {
    if (wantAccount && row.account !== wantAccount) continue;
    const r = row.reconciliation;
    const listed = [
      ...r.unlinked.map((e) => ({ e, mixed: false })),
      ...(r.mixed?.entries ?? []).map((e) => ({ e, mixed: true })),
    ].sort(
      (x, y) =>
        x.e.date.localeCompare(y.e.date) || x.e.name.localeCompare(y.e.name)
    );
    const contents = await entryContents(
      fyo,
      listed
        .filter((x) => x.e.schemaName === ModelNameEnum.JournalEntry)
        .map((x) => x.e.name)
    );
    const candidates: Candidate[] = [];
    for (const { e, mixed } of listed) {
      const c = await candidateFor(fyo, ctx, {
        schemaName: e.schemaName,
        entry: e.name,
        date: e.date,
        account: row.account,
        remaining: e.amount,
        mixed,
        content:
          e.schemaName === ModelNameEnum.JournalEntry
            ? contents.get(e.name) ?? null
            : null,
        asOf: input.asOf,
      });
      if (
        input.asset &&
        !c.eligible.some((x) => x.asset === input.asset) &&
        !c.ineligible.some((x) => x.asset === input.asset)
      )
        continue;
      candidates.push(c);
    }
    out.push({
      account: row.account,
      inRegister: true,
      state: r.state,
      candidates,
      matched: r.matched,
      lapsed: r.lapsed,
    });
  }
  // Task fa2b (the lead's v2 answer): an account the register doesn't list
  // (its only asset moved to another account, or was removed) still has
  // its lapsed matches served, so a person sees them and can take them
  // back. Only accounts with a lapsed match; after the register's, by name.
  const listed = new Set(
    register.ledger.accumulatedAccounts.map((r) => r.account)
  );
  const orphaned = [
    ...new Set(
      ctx.book.lapsed.map((m) => m.account).filter((a) => !listed.has(a))
    ),
  ].sort();
  for (const account of orphaned) {
    if (wantAccount && account !== wantAccount) continue;
    if (input.asset) continue;
    const m = matchesOut(fyo, ctx.book, account, input.asOf);
    out.push({
      account,
      inRegister: false,
      state: null,
      candidates: [],
      matched: m.matched,
      lapsed: m.lapsed,
    });
  }
  return out;
}
