/**
 * Pacioli (#100 P2, core2 r144; plan-100-partnership.md §4, the lead's
 * L-1..L-5; contract team/core-dev-2/contract-100-p2.md; words
 * team/core-dev-2/words-p2.md, Product/UX OK): a partnership's year-end
 * close into each partner's capital, by days.
 *
 * - **The split:** the year's result (income − expense still open) goes to
 *   Partners' Capital, each partner by their profit share (a loss: their
 *   loss share), each day the share in force that day (P1's changes), from
 *   the year's first day or the partners' first day if later. Exact
 *   fractions (models/ownership/dayShares.ts); cents by largest remainder,
 *   so the shares add up to the result.
 * - **Drawings:** each partner's Partners' Drawings movement for the year
 *   closes to their own capital (two Capital rows per partner, the share
 *   and the drawings, so the split stays readable).
 * - **Listed, never moved:** Retained Earnings, Capital Stock and
 *   Dividends Paid balances, and drawings from before the year.
 * - **At posting** (CLOSING_PARTNER_SPLIT_STALE): the close's Capital and
 *   Drawings rows must still be the split as it is then.
 * - **A closed year** (PARTNERS_YEAR_CLOSED, core-dev's C-1): no partners'
 *   change dated on or before a posted partnership close.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { organizationTypeOn } from 'models/organizationType';
import {
  addDays,
  daysBetween,
  fractionsOver,
  largestRemainder,
} from 'models/ownership/dayShares';
import {
  partnerAccountKind,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import {
  PartnerChange,
  partnerChanges,
  partnerShareHistory,
  partnersOn,
  PartnerType,
  percentWords,
  SPLIT_METHOD_NOTE,
} from 'models/partnership/partners';
import {
  PARTNER_CLOSE_ACCOUNTS,
  partnersClosedYears,
} from 'models/closing/partnersYearClosed';
import { ModelNameEnum } from 'models/types';
import { formatOwnerAmount, toCents } from 'regional/forms/us990';

export const PARTNERSHIP = 'partnership';
export { PARTNER_CLOSE_ACCOUNTS };

/** A refusal: yearEnd.ts throws it as a ClosingError (code, words, more). */
export class PartnershipCloseRefusal extends Error {
  code: string;
  more: Record<string, unknown>;
  constructor(code: string, message: string, more: Record<string, unknown>) {
    super(message);
    this.name = 'PartnershipCloseRefusal';
    this.code = code;
    this.more = { reason: code, ...more };
  }
}

export async function isPartnershipOn(fyo: Fyo, day: string) {
  return (await organizationTypeOn(fyo, day)) === PARTNERSHIP;
}

/**
 * A partner account (Capital, Drawings, a guaranteed payment): the only
 * lines of a partnership's close that name a partner (P1's journal rule
 * requires one there).
 */
export async function isPartnerAccount(fyo: Fyo, account: string) {
  return (await partnerAccountKind(fyo, account)) !== null;
}

/**
 * Refuses (CLOSING_PARTNERS_MISSING) when no partners are recorded by
 * `toDate`. core r121 (Product/UX r120 S3): when they are recorded only
 * from a later day, the words say how to record them from an earlier one;
 * a change is never dated before the latest, so the way is to withdraw.
 */
export async function assertPartnersRecorded(
  fyo: Fyo,
  toDate: string
): Promise<PartnerChange[]> {
  const changes = partnerChanges(await partnerShareHistory(fyo));
  const first = changes[0]?.effectiveFrom ?? null;
  if (!first)
    throw new PartnershipCloseRefusal(
      'CLOSING_PARTNERS_MISSING',
      `This partnership has no partners recorded for the year to ${toDate}, so the year's result has no one to go to. The owner records the partners and their shares first. Nothing was drafted.`,
      { field: 'toDate' }
    );
  if (first > toDate)
    throw new PartnershipCloseRefusal(
      'CLOSING_PARTNERS_MISSING',
      `This partnership's partners are recorded from ${first}, so the year to ${toDate} has no one for its result to go to. The owner records them from that year's start first: on the Partners page, under Lists, withdraw the changes, latest first, then record them again from the earlier day. Nothing was drafted.`,
      { field: 'toDate', recordedFrom: first }
    );
  return changes;
}

/**
 * A guaranteed-payments account's year movement per partner (debit −
 * credit): its closing lines name each partner, as its rows do.
 */
export async function movementByPartner(
  fyo: Fyo,
  account: string,
  from: string,
  to: string
): Promise<[string, bigint][]> {
  return [...(await byParty(fyo, account, from, to))]
    .filter(([, v]) => v !== 0n)
    .sort(([a], [b]) => a.localeCompare(b));
}

const fmt = (c: bigint) => formatOwnerAmount(c);
const abs = (c: bigint) => (c < 0n ? -c : c);
const TYPE_WORDS: Record<string, string> = {
  general: 'general',
  limited: 'limited',
  'llc-member': 'LLC member',
};
const typeWords = (t: string) => TYPE_WORDS[t] ?? t;

/** A ledger amount (any precision) in cents, half away from zero. */
function centsOf(fyo: Fyo, v: unknown): bigint {
  return toCents(fyo.pesa(String(v ?? 0) || '0').round(2));
}

/** Per party, the net debit − credit of `account`'s live rows, by day. */
async function byParty(
  fyo: Fyo,
  account: string,
  from: string | null,
  to: string,
  exclude: ReadonlySet<string> = new Set()
): Promise<Map<string, bigint>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['party', 'date', 'debit', 'credit', 'referenceName'],
    filters: { account, reverted: false } as never,
  })) as Record<string, unknown>[];
  const out = new Map<string, bigint>();
  for (const r of rows) {
    const day = String(r.date).slice(0, 10);
    if ((from && day < from) || day > to) continue;
    if (exclude.has(String(r.referenceName))) continue;
    const party = String(r.party ?? '');
    const net = centsOf(fyo, r.debit) - centsOf(fyo, r.credit);
    out.set(party, (out.get(party) ?? 0n) + net);
  }
  return out;
}

export interface SplitStretch {
  fromDate: string;
  toDate: string;
  days: number;
  /** Hundredths of a percent (6000 = 60%); 0: not a partner then. */
  share: number;
}

export interface SplitPartner {
  party: string;
  partnerType: PartnerType;
  stretches: SplitStretch[];
  fraction: { numerator: string; denominator: string };
  /** 4 decimals; the partners' add up to 100.0000. */
  percent: string;
  /** Their share of the result, signed (+ a profit). */
  amount: bigint;
  /** Their drawings for the year (debit − credit), closed to their capital. */
  drawings: bigint;
  words: string;
}

export interface PartnershipSplit {
  basis: 'profit' | 'loss';
  /** The days split: the year, or from the partners' first day. */
  fromDate: string;
  toDate: string;
  days: number;
  method: string;
  profit: bigint;
  partners: SplitPartner[];
  /** Rows on Drawings naming no partner: not closed (said in notes). */
  unnamedDrawings: bigint;
  remark: string;
}

/**
 * The split of `profit` (cents, + a profit) for the year `yearFrom`..`toDate`,
 * and each partner's drawings. Refuses (PartnershipCloseRefusal) when no
 * partners are recorded by the year's end, or when income or expense in the
 * year comes before the partners' first day.
 */
export async function partnershipSplit(
  fyo: Fyo,
  input: {
    yearFrom: string;
    toDate: string;
    profit: bigint;
    plAccounts: string[];
    /**
     * core2 r154 (tools-dev, for the Form 1065 K-1 notes after the close):
     * entries left out of the ledger reads (the year's posted close), so
     * the split and its words read as they did in the draft. `profit` is
     * the caller's, read the same way.
     */
    excludeReferences?: string[];
  }
): Promise<PartnershipSplit> {
  const { yearFrom, toDate, profit } = input;
  const changes = await assertPartnersRecorded(fyo, toDate);
  const first = changes[0].effectiveFrom;
  const spanFrom = first > yearFrom ? first : yearFrom;
  if (spanFrom > yearFrom) {
    const early = await earliestRow(
      fyo,
      input.plAccounts,
      yearFrom,
      addDays(spanFrom, -1)
    );
    // core r121b (Product/UX r121 S3): the same way out as a later-day
    // CLOSING_PARTNERS_MISSING; a change is never dated before the latest.
    if (early)
      throw new PartnershipCloseRefusal(
        'CLOSING_PARTNERS_LATE',
        `The books have income or expense from ${early}, but partners are recorded only from ${first}, so what came before has no one to share it. The owner records them from ${early} or earlier: on the Partners page, under Lists, withdraw the changes, latest first, then record them again from the earlier day. Nothing was drafted.`,
        { field: 'toDate', firstIncomeOrExpense: early, partnersFrom: first }
      );
  }

  const basis: PartnershipSplit['basis'] = profit < 0n ? 'loss' : 'profit';
  const key = basis === 'loss' ? 'lossShare' : 'profitShare';
  const holdingsAt = (day: string) =>
    new Map(
      (partnersOn(changes, day)?.partners ?? [])
        .filter((p) => p[key] > 0)
        .map((p) => [p.party, p[key]])
    );
  const fr = fractionsOver(
    changes.map((c) => c.effectiveFrom),
    holdingsAt,
    spanFrom,
    toDate
  );
  const parts = [...fr.f].map(([party, f]) => ({ party, f }));
  const amounts = largestRemainder(profit, parts);
  const percents = largestRemainder(1_000_000n, parts);

  const drawingsBy = await byParty(
    fyo,
    PARTNERS_DRAWINGS,
    yearFrom,
    toDate,
    new Set(input.excludeReferences ?? [])
  );
  const unnamedDrawings = drawingsBy.get('') ?? 0n;
  drawingsBy.delete('');

  // Every partner on a day of the span, and anyone with drawings.
  const inForce = fr.stretches.map((s) => partnersOn(changes, s.fromDate));
  const parties = new Set<string>([...drawingsBy.keys()]);
  for (const c of inForce)
    for (const p of c?.partners ?? []) parties.add(p.party);

  const partners = [...parties]
    .sort((a, b) => a.localeCompare(b))
    .map((party): SplitPartner => {
      const stretches = merge(
        fr.stretches.map((s, i) => ({
          fromDate: s.fromDate,
          toDate: s.toDate,
          days: s.days,
          share:
            inForce[i]?.partners.find((p) => p.party === party)?.[key] ?? 0,
        }))
      );
      const f = fr.f.get(party);
      const units = percents.get(party) ?? 0n;
      const line = {
        party,
        partnerType: lastType(inForce, party),
        stretches,
        fraction: {
          numerator: String(f?.n ?? 0n),
          denominator: String(f?.d ?? 1n),
        },
        percent: `${units / 10000n}.${String(units % 10000n).padStart(4, '0')}`,
        amount: amounts.get(party) ?? 0n,
        drawings: drawingsBy.get(party) ?? 0n,
        words: '',
      };
      line.words = partnerWords(line, {
        basis,
        profit,
        spanFrom,
        toDate,
        wholeYear: spanFrom === yearFrom,
      });
      return line;
    });

  return {
    basis,
    fromDate: spanFrom,
    toDate,
    days: fr.days,
    method: SPLIT_METHOD_NOTE,
    profit,
    partners,
    unnamedDrawings,
    remark: remarkWords(yearFrom, toDate, basis, profit, partners),
  };
}

/** The first day with a posted row on `accounts` in from..to, else null. */
async function earliestRow(
  fyo: Fyo,
  accounts: string[],
  from: string,
  to: string
): Promise<string | null> {
  if (!accounts.length || to < from) return null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit'],
    filters: { account: ['in', accounts], reverted: false } as never,
  })) as Record<string, unknown>[];
  let early: string | null = null;
  for (const r of rows) {
    const day = String(r.date).slice(0, 10);
    if (day < from || day > to) continue;
    if (centsOf(fyo, r.debit) === 0n && centsOf(fyo, r.credit) === 0n) continue;
    if (!early || day < early) early = day;
  }
  return early;
}

/** Consecutive stretches with the same share, as one. */
function merge(stretches: SplitStretch[]): SplitStretch[] {
  const out: SplitStretch[] = [];
  for (const s of stretches) {
    const last = out[out.length - 1];
    if (last && last.share === s.share)
      out[out.length - 1] = {
        ...last,
        toDate: s.toDate,
        days: last.days + s.days,
      };
    else out.push({ ...s });
  }
  return out;
}

/** The partner's type in the span's last stretch naming them (C-3). */
function lastType(
  inForce: (PartnerChange | null)[],
  party: string
): PartnerType {
  let type: PartnerType = 'general';
  for (const c of inForce) {
    const p = c?.partners.find((x) => x.party === party);
    if (p) type = p.partnerType;
  }
  return type;
}

const list = (xs: string[]) =>
  xs.length <= 1
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** words-p2 §1, as folded in after Product/UX. */
function partnerWords(
  p: Omit<SplitPartner, 'words'>,
  y: {
    basis: PartnershipSplit['basis'];
    profit: bigint;
    spanFrom: string;
    toDate: string;
    wholeYear: boolean;
  }
): string {
  const who = `${p.party}, ${typeWords(p.partnerType)}:`;
  const basisWords = y.basis === 'loss' ? 'losses' : 'profit';
  const result = y.basis === 'loss' ? 'loss' : 'profit';
  const held = p.stretches.filter((s) => s.share > 0);
  let head: string;
  if (y.profit === 0n) head = `${who} no share, as the year's result is zero.`;
  else if (!held.length)
    head = `${who} no share of the year's ${result} of ${fmt(abs(y.profit))}.`;
  else {
    const of = `${fmt(abs(p.amount))} of the year's ${result} of ${fmt(
      abs(y.profit)
    )}`;
    const only = held.length === 1 && p.stretches.length === 1 && held[0];
    if (only) {
      const when = y.wholeYear
        ? 'all year'
        : `from ${only.fromDate} to ${only.toDate} (${only.days} days)`;
      head = `${who} ${percentWords(
        only.share
      )} of ${basisWords} ${when}: ${of}.`;
    } else {
      const parts = list(
        held.map(
          (s, i) =>
            `${percentWords(s.share)}${
              i === 0 ? ` of ${basisWords}` : ''
            } from ${s.fromDate} to ${s.toDate} (${s.days} days)`
        )
      );
      const joined = held[0].fromDate > y.spanFrom;
      const left = held[held.length - 1].toDate < y.toDate;
      const suffix = `${joined ? `, a partner from ${held[0].fromDate}` : ''}${
        left ? ', then none' : ''
      }`;
      head = `${who} ${parts}${suffix}; ${p.percent}% of the year: ${of}.`;
    }
  }
  const d = p.drawings;
  const drew =
    d > 0n
      ? `Their drawings of ${fmt(d)} close to their capital.`
      : d < 0n
      ? `Their drawings end the year with a credit of ${fmt(
          -d
        )}, which closes to their capital.`
      : 'No drawings this year.';
  const change = p.amount - d;
  const a = p.amount;
  let moved: string;
  if (change > 0n)
    moved = `Their capital goes up by ${fmt(change)}: ${
      d === 0n
        ? 'their share'
        : d > 0n
        ? 'their share, less their drawings'
        : 'their share and the credit on their drawings'
    }.`;
  else if (change < 0n)
    moved = `Their capital goes down by ${fmt(-change)}: ${
      a < 0n && d === 0n
        ? 'their share of the loss'
        : a < 0n
        ? 'their share of the loss and their drawings'
        : a === 0n
        ? 'their drawings'
        : `their share of ${fmt(a)}, less their drawings of ${fmt(d)}`
    }.`;
  else
    moved =
      a === 0n && d === 0n
        ? "Their capital doesn't change."
        : "Their capital doesn't change: their share and their drawings are equal.";
  return `${head} ${drew} ${moved}`;
}

/** words-p2 §2: the closing entry's remark, which the approver reads. */
function remarkWords(
  yearFrom: string,
  toDate: string,
  basis: PartnershipSplit['basis'],
  profit: bigint,
  partners: Omit<SplitPartner, 'words'>[]
): string {
  const shares = partners.filter((p) => p.amount !== 0n);
  const drew = partners.filter((p) => p.drawings !== 0n);
  const head =
    profit === 0n
      ? `Closing the income and expense accounts for ${yearFrom}..${toDate} into Partners' Capital: the year's result is zero, so no share is closed.`
      : `Closing the income and expense accounts for ${yearFrom}..${toDate} into Partners' Capital, each partner by their share of ${
          basis === 'loss' ? 'the loss' : 'profit'
        } over the days: ${shares
          .map((p) => `${p.party} ${fmt(abs(p.amount))}`)
          .join(', ')}.`;
  return drew.length
    ? `${head} Each partner's drawings close to their own capital: ${drew
        .map((p) => `${p.party} ${fmt(p.drawings)}`)
        .join(', ')}.`
    : head;
}

/** A closing line of the split, in cents. */
export interface SplitLine {
  account: string;
  party: string;
  debit: bigint;
  credit: bigint;
}

/**
 * The split's rows: per partner, a Capital row with their share (credit a
 * profit, debit a loss), then their drawings closed to their own capital
 * (Cr Drawings / Dr Capital). A zero gives no row.
 */
export function splitLines(split: PartnershipSplit): SplitLine[] {
  const row = (account: string, party: string, net: bigint): SplitLine => ({
    account,
    party,
    debit: net < 0n ? -net : 0n,
    credit: net > 0n ? net : 0n,
  });
  const out: SplitLine[] = [];
  for (const p of split.partners) {
    if (p.amount) out.push(row(PARTNERS_CAPITAL, p.party, p.amount));
    if (p.drawings) {
      out.push(row(PARTNERS_DRAWINGS, p.party, p.drawings));
      out.push(row(PARTNERS_CAPITAL, p.party, -p.drawings));
    }
  }
  return out;
}

/** words-p2 §3: balances listed with the plan, never moved. */
export async function partnershipNotes(
  fyo: Fyo,
  split: PartnershipSplit,
  yearFrom: string
): Promise<string[]> {
  const notes: string[] = [];
  if (split.profit === 0n)
    notes.push(
      "The year's result is zero, so no share is closed; each partner's drawings close to their own capital."
    );
  if (split.profit !== 0n && split.partners.filter((p) => p.amount).length > 1)
    notes.push(
      "Each share is exact to the cent and the shares add up to the year's result; a cent left by rounding goes to the largest remainder."
    );
  const listed: [string, 1n | -1n, string][] = [
    ['Retained Earnings', -1n, 'has no retained earnings'],
    ['Capital Stock', -1n, 'has no stock'],
    ['Dividends Paid', 1n, 'pays no dividends'],
  ];
  for (const [account, sign, why] of listed) {
    if (!(await fyo.db.exists(ModelNameEnum.Account, account))) continue;
    const net = [
      ...(await byParty(fyo, account, null, split.toDate)).values(),
    ].reduce((s, v) => s + v, 0n);
    if (net)
      notes.push(
        `${account} holds ${fmt(
          net * sign
        )}. A partnership ${why}, so the close leaves it there: your US preparer decides where it belongs.`
      );
  }
  const before = await byParty(
    fyo,
    PARTNERS_DRAWINGS,
    null,
    addDays(yearFrom, -1)
  );
  for (const [party, net] of [...before].sort(([a], [b]) => a.localeCompare(b)))
    if (net)
      notes.push(
        `Partners' Drawings has ${fmt(net)}${
          party ? ` for ${party}` : ' naming no partner'
        } from before ${yearFrom}, not closed by this year's close.`
      );
  if (split.unnamedDrawings)
    notes.push(
      `Partners' Drawings has ${fmt(
        split.unnamedDrawings
      )} in the year naming no partner, so it isn't closed: name the partner on those rows, then draft the close again.`
    );
  return notes;
}

/* ------------------------------------------------------------------ */
/* At posting: the split as it is then (CLOSING_PARTNER_SPLIT_STALE)    */
/* ------------------------------------------------------------------ */

const sameMap = (a: Map<string, bigint>, b: Map<string, bigint>) => {
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].every((k) => (a.get(k) ?? 0n) === (b.get(k) ?? 0n));
};

/**
 * core2 r144c (core-verify r80 S4-1, core-dev): a partnership's closing
 * line on a guaranteed-payments account closes that partner's year there
 * and nothing else: per partner, the lines on the account credit exactly
 * their year's movement (debit − credit, posted; this draft is not), and
 * every partner with a movement on an account the close touches is
 * closed. P1's journal rule lets a Closing Entry name a partner who left
 * on those lines (core r115c), so the amount is bounded here.
 */
export async function assertGuaranteedLinesClose(
  doc: Doc,
  input: { yearFrom: string; toDate: string }
): Promise<void> {
  const fyo = doc.fyo;
  const lines = new Map<string, Map<string, bigint>>();
  for (const row of (doc.accounts as Doc[] | undefined) ?? []) {
    const account = String(row.account ?? '');
    if (PARTNER_CLOSE_ACCOUNTS.includes(account)) continue;
    if (!(await isPartnerAccount(fyo, account))) continue;
    const party = String(row.party ?? '');
    const m = lines.get(account) ?? new Map<string, bigint>();
    m.set(
      party,
      (m.get(party) ?? 0n) + centsOf(fyo, row.credit) - centsOf(fyo, row.debit)
    );
    lines.set(account, m);
  }
  const side = (c: bigint, none: string) =>
    c > 0n ? `credits ${fmt(c)}` : c < 0n ? `debits ${fmt(-c)}` : none;
  for (const [account, closing] of lines) {
    const year = new Map(
      await movementByPartner(fyo, account, input.yearFrom, input.toDate)
    );
    for (const party of [...new Set([...closing.keys(), ...year.keys()])].sort(
      (a, b) => a.localeCompare(b)
    )) {
      const want = year.get(party) ?? 0n;
      const got = closing.get(party) ?? 0n;
      if (want === got) continue;
      const who = party || 'no partner';
      throw new PartnershipCloseRefusal(
        'CLOSING_PARTNERS_GUARANTEED_LINE',
        `This year-end close can't be posted: on ${account}, ${who}'s year ${
          want === 0n
            ? 'has nothing to close'
            : `comes to ${fmt(abs(want))}${want < 0n ? ' (a credit)' : ''}`
        }, so the close ${side(
          want,
          'has no line for them'
        )} there; this one ${side(
          got,
          'has no line for them'
        )}. Discard this draft and draft the close again. Nothing was posted.`,
        { field: 'accounts', account, party: party || null }
      );
    }
  }
}

/**
 * Refuses posting a partnership's closing entry whose Capital and Drawings
 * rows are not the split computed now: each partner's share (their Capital
 * rows plus what their Drawings rows close) and their drawings. `profitNow`
 * is the year's income − expense still open, as posted (this draft is not).
 */
export async function assertSplitCurrent(
  doc: Doc,
  input: {
    yearFrom: string;
    toDate: string;
    profitNow: bigint;
    plAccounts: string[];
  }
): Promise<void> {
  const fyo = doc.fyo;
  const capital = new Map<string, bigint>();
  const closed = new Map<string, bigint>();
  for (const row of (doc.accounts as Doc[] | undefined) ?? []) {
    const account = String(row.account ?? '');
    if (!PARTNER_CLOSE_ACCOUNTS.includes(account)) continue;
    const party = String(row.party ?? '');
    const net = centsOf(fyo, row.credit) - centsOf(fyo, row.debit);
    const m = account === PARTNERS_CAPITAL ? capital : closed;
    m.set(party, (m.get(party) ?? 0n) + net);
  }
  const drafted = new Map<string, bigint>();
  for (const k of new Set([...capital.keys(), ...closed.keys()]))
    drafted.set(k, (capital.get(k) ?? 0n) + (closed.get(k) ?? 0n));
  const draftedProfit = [...drafted.values()].reduce((s, v) => s + v, 0n);

  // core r125 (#118): `since`, the clause the Approvals page says too.
  const stale = (kinds: string[], figures: string, more = {}) => {
    const since = `since it was drafted, ${list(kinds)} have changed${
      figures ? ` (${figures})` : ''
    }`;
    return new PartnershipCloseRefusal(
      'CLOSING_PARTNER_SPLIT_STALE',
      `This year-end close can't be posted: ${since}. Discard this draft and draft the close again: it then uses the shares and entries as they are now, and goes for approval. Nothing was posted.`,
      { kinds, since, ...more }
    );
  };

  const base = {
    yearFrom: input.yearFrom,
    toDate: input.toDate,
    plAccounts: input.plAccounts,
  };
  let now: PartnershipSplit;
  try {
    now = await partnershipSplit(fyo, { ...base, profit: input.profitNow });
  } catch (e) {
    if (!(e instanceof PartnershipCloseRefusal)) throw e;
    // The partners themselves changed (withdrawn, or recorded later).
    throw stale(
      ["the partners' shares for the year"],
      e.message.replace(/ Nothing was drafted\.$/, '').replace(/\.$/, ''),
      { cause: e.code }
    );
  }
  const shareNow = new Map(now.partners.map((p) => [p.party, p.amount]));
  const drawNow = new Map(now.partners.map((p) => [p.party, p.drawings]));
  if (sameMap(drafted, shareNow) && sameMap(closed, drawNow)) return;

  // What changed, each kind named (Product/UX S3-3): the shares (the
  // drafted result split by today's shares), the year's result, drawings.
  const atDrafted = await partnershipSplit(fyo, {
    ...base,
    profit: draftedProfit,
  }).catch(() => null);
  const sharesChanged =
    !atDrafted ||
    !sameMap(
      drafted,
      new Map(atDrafted.partners.map((p) => [p.party, p.amount]))
    );
  const entriesChanged = input.profitNow !== draftedProfit;
  const drewChanged = [...new Set([...closed.keys(), ...drawNow.keys()])]
    .filter((k) => (closed.get(k) ?? 0n) !== (drawNow.get(k) ?? 0n))
    .sort((a, b) => a.localeCompare(b));

  const kinds: string[] = [];
  const figures: string[] = [];
  if (sharesChanged || (!entriesChanged && !drewChanged.length)) {
    kinds.push("the partners' shares for the year");
    const party = [...new Set([...drafted.keys(), ...shareNow.keys()])]
      .sort((a, b) => a.localeCompare(b))
      .find((k) => (drafted.get(k) ?? 0n) !== (shareNow.get(k) ?? 0n));
    if (party)
      figures.push(
        `${party}'s share is now ${fmt(shareNow.get(party) ?? 0n)}, not ${fmt(
          drafted.get(party) ?? 0n
        )}`
      );
  }
  if (entriesChanged) {
    kinds.push("the year's entries");
    const was = draftedProfit;
    const is = input.profitNow;
    figures.push(
      was >= 0n && is >= 0n
        ? `the year's profit is now ${fmt(is)}, not ${fmt(was)}`
        : was < 0n && is < 0n
        ? `the year's loss is now ${fmt(-is)}, not ${fmt(-was)}`
        : `the year's result is now ${resultWords(is)}, not ${resultWords(was)}`
    );
  }
  if (drewChanged.length) {
    const one = drewChanged.length === 1;
    kinds.push(
      one
        ? `${drewChanged[0]}'s drawings for the year`
        : "the partners' drawings for the year"
    );
    const k = drewChanged[0];
    figures.push(
      `${one ? '' : `${k}'s are `}${fmt(drawNow.get(k) ?? 0n)}, not ${fmt(
        closed.get(k) ?? 0n
      )}`
    );
  }
  throw stale(kinds, figures[0] ?? '');
}

function resultWords(c: bigint): string {
  return c > 0n
    ? `a profit of ${fmt(c)}`
    : c < 0n
    ? `a loss of ${fmt(-c)}`
    : 'zero';
}

/* ------------------------------------------------------------------ */
/* C-1: no partners' change inside a closed year                        */
/* ------------------------------------------------------------------ */

/**
 * core-dev's C-1 (P1 calls it from setPartnerShares and
 * withdrawPartnerShares): refuses a change dated on or before the last day
 * of a year whose partnership close is posted, since that close split the
 * result by the shares then. Every posted close is looked at, so a change
 * after one closed year but inside a later closed one is refused too.
 */
export async function assertPartnersYearOpen(
  fyo: Fyo,
  day: string,
  verb: 'record' | 'withdraw' = 'record'
): Promise<void> {
  // core r117: the closed years are read by partnersClosedYears, which the
  // posting gate shares (models/closing/partnersYearClosed.ts).
  const closed = await partnersClosedYears(fyo, day);
  if (!closed.length) return;
  const one = closed.length === 1;
  throw new PartnershipCloseRefusal(
    'PARTNERS_YEAR_CLOSED',
    `${
      one
        ? `The year to ${closed[0]} is closed, and its close split`
        : `The years to ${list(closed)} are closed, and their closes split`
    } the result by the partners' shares then. Cancel ${
      one ? 'that close first' : 'those closes, the latest first'
    } (an approver), ${verb} the change, then close again. Nothing was changed.`,
    { field: 'date', day, closedYears: closed }
  );
}

export { daysBetween };
