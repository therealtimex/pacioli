/**
 * Task fa1 (#246): how the fixed asset register ties to the ledger, account
 * by account, and why not.
 *
 * The register counts only journal lines that name an asset
 * (`JournalEntryAccount.fixedAsset`), and an asset brought in part-way from
 * its opening. A hand-booked or imported entry that names no asset is in
 * the ledger and not in the register. Nothing here matches an entry to an
 * asset: an entry that names no asset is listed, never attributed to one.
 *
 * **On an accumulated depreciation account**, each posted entry's rows on
 * the account (credit − debit), less its lines that name an asset, is what
 * it holds unnamed. Only the register's assets on the account at `asOf`
 * count (one brought in after `asOf` isn't in the register yet). An entry
 * dated `t` (an Opening Entry that starts the books: the day before) is:
 * - **history** when some asset's opening covers it (t ≤ its opening date)
 *   and no asset on the account can have depreciation of its own at t yet
 *   (opened: after its opening date; else once its schedule has begun,
 *   elapsedMonths > 0 by its first-month rule). The opening holds it; the
 *   opening's check (assertOpeningInLedger) bounds it.
 * - **mixed** when an opening covers it but another asset is in the
 *   register at t: it may be the later asset's history or the earlier
 *   one's depreciation, and Pacioli can't tell (lead's control 1).
 * - **unlinked** when no opening covers it.
 *
 * With D = ledger − register and U the unlinked entries' total:
 * - `reconciled`: D = 0, no unlinked and no mixed entry;
 * - `indeterminate`: D = 0, but some unlinked or mixed entry (the totals
 *   agree; whose they are is unknown); it does not tie (lead's L-3);
 * - `unreconciled`: D ≠ 0 and U = D: exactly the unlinked entries;
 * - `contradicted`: D ≠ 0 and U ≠ D: something else is off too.
 *
 * **On an asset account** acquisitions are never expected to name the
 * asset, so the state is the tie: `reconciled` or `unreconciled`.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { bookStartOpenings } from 'models/openings/bookStart';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import type { LapseReason, LapsedMatch, MatchBook } from './matches';
import { matchedOn } from './matches';

export type ReconciliationState =
  | 'reconciled'
  | 'unreconciled'
  | 'contradicted'
  | 'indeterminate';

export interface UnnamedEntry {
  schemaName: string;
  name: string;
  date: string;
  /** What it holds on the account naming no asset (credit − debit). */
  amount: Money;
}

export interface Words {
  en: string;
  vi: string;
}

export interface AccountReconciliation {
  account: string;
  kind: 'asset' | 'accumulated';
  state: ReconciliationState;
  ledger: Money;
  register: Money;
  /** ledger − register. */
  difference: Money;
  /** Entries after every opening on the account that name no asset. */
  unlinked: UnnamedEntry[];
  unlinkedTotal: Money;
  /**
   * Entries an opening covers while another asset is in the register. `from`
   * and `to` are the first and last opening on the account, not the
   * entries' dates.
   */
  mixed: {
    from: string;
    to: string;
    entries: UnnamedEntry[];
    total: Money;
  } | null;
  /** What to tell the owner; null when reconciled. */
  words: Words | null;
  /**
   * Task fa2 (#246 round 2): entries a person matched to assets on this
   * account (valid, dated on or before asOf); they no longer count as
   * naming no asset, as far as matched.
   */
  matched: MatchedEntry[];
  matchedTotal: Money;
  /** Matches on this account that no longer count, until taken back. */
  lapsed: LapsedEntry[];
}

export interface MatchedEntry {
  id: string;
  entry: string;
  date: string;
  amount: Money;
  allocations: { asset: string; amount: Money }[];
  decidedBy: string;
  decidedAt: string | null;
  inClosedPeriod: boolean;
}

export interface LapsedEntry {
  id: string;
  entry: string;
  /**
   * Task fa2b: the accumulated depreciation account the match was made on,
   * where it is listed and taken back (an asset's account may have moved
   * since).
   */
  account: string;
  date: string;
  reason: LapseReason;
  reasonAsset: string | null;
  assets: string[];
  words: Words;
}

/** The register's asset as the reconciliation reads it. */
export interface ReconciledAsset {
  name: string;
  inServiceDate: string;
  openingDate: string | null;
  /**
   * Whether it can have depreciation of its own dated `t`
   * (fixedAssets.ts assetLiveAt).
   */
  liveAt: (t: string) => boolean;
}

function dayBefore(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const money = (fyo: Fyo, v: unknown) =>
  fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));

/**
 * Each posted entry's rows on `account` dated on or before `asOf` (credit −
 * debit), less its lines naming an asset; the entries holding something
 * unnamed, by date then name.
 */
export async function unnamedEntries(
  fyo: Fyo,
  account: string,
  asOf: string,
  /** Task fa2: what valid matches take off, by journal entry name. */
  matched?: Map<string, Money>
): Promise<UnnamedEntry[]> {
  const { start, names: openings } = await bookStartOpenings(fyo);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'date', 'referenceType', 'referenceName'],
    filters: { account, reverted: false },
  })) as Record<string, unknown>[];
  const byEntry = new Map<string, UnnamedEntry>();
  for (const r of rows) {
    const schemaName = String(r.referenceType);
    const name = String(r.referenceName);
    const date =
      start && schemaName === ModelNameEnum.JournalEntry && openings.has(name)
        ? dayBefore(start)
        : storedCalendarDate(r.date as string) ?? '';
    if (date > asOf) continue;
    const key = `${schemaName}\u0000${name}`;
    const e = byEntry.get(key) ?? {
      schemaName,
      name,
      date,
      amount: fyo.pesa(0),
    };
    e.amount = e.amount.add(money(fyo, r.credit)).sub(money(fyo, r.debit));
    byEntry.set(key, e);
  }
  const journals = [...byEntry.values()]
    .filter((e) => e.schemaName === ModelNameEnum.JournalEntry)
    .map((e) => e.name);
  if (journals.length) {
    const named = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['parent', 'debit', 'credit', 'fixedAsset'],
      filters: { account, parent: ['in', journals] },
    })) as Record<string, unknown>[];
    for (const l of named) {
      if (!l.fixedAsset) continue;
      const e = byEntry.get(
        `${ModelNameEnum.JournalEntry}\u0000${String(l.parent)}`
      );
      if (e)
        e.amount = e.amount.sub(money(fyo, l.credit)).add(money(fyo, l.debit));
    }
  }
  for (const [name, total] of matched ?? []) {
    const e = byEntry.get(`${ModelNameEnum.JournalEntry}\u0000${name}`);
    if (e) e.amount = e.amount.sub(total);
  }
  return [...byEntry.values()]
    .filter((e) => !e.amount.isZero())
    .sort(
      (x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name)
    );
}

/** An accumulated depreciation account's state (see the header). */
export async function accumulatedReconciliation(
  fyo: Fyo,
  input: {
    account: string;
    asOf: string;
    ledger: Money;
    register: Money;
    /** The register's assets on the account at asOf. */
    assets: ReconciledAsset[];
    /** Task fa2: every match; none when not given. */
    book?: MatchBook;
  }
): Promise<AccountReconciliation> {
  const { account, asOf, ledger, register, assets, book } = input;
  const zero = fyo.pesa(0);
  const unlinked: UnnamedEntry[] = [];
  const mixed: UnnamedEntry[] = [];
  const takenOff = book ? matchedOn(book, account) : undefined;
  for (const e of await unnamedEntries(fyo, account, asOf, takenOff)) {
    const covered = assets.some(
      (a) => a.openingDate && e.date <= a.openingDate
    );
    if (!covered) unlinked.push(e);
    else if (assets.some((a) => a.liveAt(e.date))) mixed.push(e);
  }
  const sum = (es: UnnamedEntry[]) =>
    es.reduce((s, e) => s.add(e.amount), zero);
  const difference = ledger.sub(register);
  const unlinkedTotal = sum(unlinked);
  const state: ReconciliationState = difference.isZero()
    ? unlinked.length || mixed.length
      ? 'indeterminate'
      : 'reconciled'
    : unlinkedTotal.eq(difference)
    ? 'unreconciled'
    : 'contradicted';
  const openings = assets
    .map((a) => a.openingDate)
    .filter((d): d is string => !!d)
    .sort();
  const out: AccountReconciliation = {
    account,
    kind: 'accumulated',
    state,
    ledger,
    register,
    difference,
    unlinked,
    unlinkedTotal,
    mixed: mixed.length
      ? {
          from: openings[0],
          to: openings[openings.length - 1],
          entries: mixed,
          total: sum(mixed),
        }
      : null,
    words: null,
    ...matchesOut(fyo, book, account, asOf),
  };
  out.words = accountWords(
    fyo,
    out,
    asOf,
    openings[openings.length - 1] ?? null
  );
  return out;
}

/**
 * Task fa2: an account's valid matches to asOf, and its lapsed ones.
 * Exported for fa2b's match-only accounts (matchCandidates).
 */
export function matchesOut(
  fyo: Fyo,
  book: MatchBook | undefined,
  account: string,
  asOf: string
): Pick<AccountReconciliation, 'matched' | 'matchedTotal' | 'lapsed'> {
  const matched: MatchedEntry[] = (book?.active ?? [])
    .filter((m) => m.account === account && m.entryDate <= asOf)
    .map((m) => ({
      id: m.id,
      entry: m.entry,
      date: m.entryDate,
      amount: m.total,
      allocations: m.amounts,
      decidedBy: m.decidedBy,
      decidedAt: m.decidedAt,
      inClosedPeriod: m.inClosedPeriod,
    }))
    .sort(
      (x, y) => x.date.localeCompare(y.date) || x.entry.localeCompare(y.entry)
    );
  const lapsed: LapsedEntry[] = (book?.lapsed ?? [])
    .filter((m) => m.account === account)
    .map((m) => lapsedEntry(fyo, m))
    .sort(
      (x, y) => x.date.localeCompare(y.date) || x.entry.localeCompare(y.entry)
    );
  return {
    matched,
    matchedTotal: matched.reduce((s, m) => s.add(m.amount), fyo.pesa(0)),
    lapsed,
  };
}

export function lapsedEntry(fyo: Fyo, m: LapsedMatch): LapsedEntry {
  return {
    id: m.id,
    entry: m.entry,
    account: m.account,
    date: m.entryDate,
    reason: m.reason,
    reasonAsset: m.reasonAsset,
    assets: m.allocations.map((a) => a.asset),
    words: lapsedMatchWords(fyo, m),
  };
}

/** An asset account's state: the tie. */
export function assetReconciliation(
  fyo: Fyo,
  input: { account: string; asOf: string; ledger: Money; register: Money }
): AccountReconciliation {
  const difference = input.ledger.sub(input.register);
  const out: AccountReconciliation = {
    account: input.account,
    kind: 'asset',
    state: difference.isZero() ? 'reconciled' : 'unreconciled',
    ledger: input.ledger,
    register: input.register,
    difference,
    unlinked: [],
    unlinkedTotal: fyo.pesa(0),
    mixed: null,
    words: null,
    matched: [],
    matchedTotal: fyo.pesa(0),
    lapsed: [],
  };
  out.words = accountWords(fyo, out, input.asOf, null);
  return out;
}

/**
 * Unnamed entries on an asset's accumulated depreciation account after its
 * own start (after its opening date, else from its in-service date) to
 * `date`: what a depreciation draft for it may book a second time.
 */
export async function unnamedAfterStart(
  fyo: Fyo,
  asset: ReconciledAsset & { accumulatedDepreciationAccount: string },
  date: string,
  /** Task fa2: valid matches take their amounts off. */
  book?: MatchBook
): Promise<UnnamedEntry[]> {
  return (
    await unnamedEntries(
      fyo,
      asset.accumulatedDepreciationAccount,
      date,
      book ? matchedOn(book, asset.accumulatedDepreciationAccount) : undefined
    )
  ).filter((e) => asset.liveAt(e.date));
}

/* ------------------------------------------------------------------ */
/* Words                                                               */
/* ------------------------------------------------------------------ */

const decimals = (fyo: Fyo) =>
  getCurrencyMinorUnit(
    (fyo.singles.SystemSettings?.currency as string) || 'USD'
  )?.decimals ?? 2;

/**
 * 2,000,000 (en) / 2.000.000 (vi) / 2 000 000 (pl); decimals only when not
 * zero. With `currency`, another one than the company's, its code follows.
 */
export function amountIn(
  fyo: Fyo,
  v: Money,
  language: 'en' | 'vi' | 'pl',
  currency?: string
): string {
  const s = v.round(
    currency ? getCurrencyMinorUnit(currency)?.decimals ?? 2 : decimals(fyo)
  );
  const negative = s.startsWith('-');
  const [int, frac = ''] = (negative ? s.slice(1) : s).split('.');
  const sep = { en: ',', vi: '.', pl: '\u00a0' }[language];
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const tail =
    frac && /[1-9]/.test(frac) ? (language === 'en' ? '.' : ',') + frac : '';
  return `${negative ? '-' : ''}${grouped}${tail}${
    currency ? ` ${currency}` : ''
  }`;
}

/** 2026-03-31 (en) / 31/03/2026 (vi) / 31.03.2026 (pl). */
export const dayIn = (d: string, language: 'en' | 'vi' | 'pl') =>
  language === 'en'
    ? d
    : [d.slice(8, 10), d.slice(5, 7), d.slice(0, 4)].join(
        language === 'vi' ? '/' : '.'
      );

const LISTED = 10;

/** The entries, at most ten, then how many more. */
export function entryList(
  fyo: Fyo,
  entries: UnnamedEntry[],
  language: 'en' | 'vi'
): string {
  const shown = entries
    .slice(0, LISTED)
    .map(
      (e) =>
        `${e.name} (${dayIn(e.date, language)}, ${amountIn(
          fyo,
          e.amount,
          language
        )})`
    )
    .join('; ');
  const more = entries.length - LISTED;
  if (more <= 0) return shown;
  return language === 'vi'
    ? `${shown}; và ${more} bút toán khác`
    : `${shown}; and ${more} more`;
}

/**
 * What to do about entries already posted (lead's control 4). Task fa2b
 * (issue 246 round 2b): the match on the Fixed asset register page is real
 * now, and only the owner or a named approver records one.
 */
export const POSTED_ACTION: Words = {
  en: "For entries already posted: the owner or a named approver can match them to an asset on the Fixed asset register page, whatever their period; the entries themselves don't change. Or, if their period is still open and nothing filed relies on them, an accountant may cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several). Until one of these is done, or an accountant directs a correction, leave this account unreconciled.",
  vi: 'Với các bút toán đã ghi sổ: chủ doanh nghiệp hoặc người duyệt được chỉ định có thể đối chiếu chúng với tài sản trên trang Sổ tài sản cố định, dù kỳ của chúng đã khóa hay chưa; bản thân các bút toán không thay đổi. Hoặc, nếu kỳ của chúng chưa khóa và chưa có báo cáo đã nộp nào dựa trên chúng, kế toán có thể hủy và ghi lại có tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản). Cho đến khi làm một trong hai việc đó, hoặc kế toán chỉ định cách điều chỉnh, hãy để tài khoản này ở trạng thái chưa đối chiếu.',
};

/**
 * The mixed entries' sentence. Task fa6: dated by the entries themselves
 * (`mixed.from` and `mixed.to` are the openings', never said as theirs).
 */
function mixedEntryWords(
  fyo: Fyo,
  entries: UnnamedEntry[],
  language: 'en' | 'vi'
): string {
  // By date (unnamedEntries).
  const first = dayIn(entries[0].date, language);
  const last = dayIn(entries[entries.length - 1].date, language);
  const list = entryList(fyo, entries, language);
  const one = entries.length === 1;
  if (language === 'en')
    return `${
      one
        ? 'One entry names'
        : first === last
        ? `Entries dated ${first} name`
        : `Entries from ${first} to ${last} name`
    } no asset (${list}): ${
      one ? 'it' : 'they'
    } may be the history of an asset brought in at a later opening, or depreciation of an asset already in use then. Pacioli can't tell which.`;
  return `${
    one
      ? 'Một bút toán'
      : first === last
      ? `Các bút toán ngày ${first}`
      : `Các bút toán từ ngày ${first} đến ngày ${last}`
  } không ghi tên tài sản nào (${list}): có thể là số đã khấu hao trước khi đưa vào sổ của một tài sản có số dư đầu kỳ muộn hơn, hoặc khấu hao của một tài sản đã đưa vào sử dụng lúc đó. Pacioli không xác định được.`;
}

function accountWords(
  fyo: Fyo,
  r: AccountReconciliation,
  asOf: string,
  latestOpening: string | null
): Words | null {
  if (r.state === 'reconciled') return null;
  const w = (language: 'en' | 'vi') => {
    const a = (m: Money) => amountIn(fyo, m, language);
    const d = (x: string) => dayIn(x, language);
    const en = language === 'en';
    const figures = en
      ? `${r.account}: the ledger holds ${a(r.ledger)}, the register ${a(
          r.register
        )} as at ${d(asOf)}`
      : `${r.account}: sổ cái ${a(r.ledger)}, sổ tài sản cố định ${a(
          r.register
        )} tại ngày ${d(asOf)}`;
    if (r.kind === 'asset')
      return en
        ? `${figures} (difference ${a(
            r.difference
          )}). Either an asset on this account isn't registered, or a registered asset's cost differs from what was booked for it. Register the missing asset (with an opening if its depreciation so far is already booked), or check each asset's cost against its purchase.`
        : `${figures} (chênh lệch ${a(
            r.difference
          )}). Hoặc có tài sản trên tài khoản này chưa được đăng ký, hoặc nguyên giá của một tài sản đã đăng ký khác với số đã ghi sổ. Hãy đăng ký tài sản còn thiếu (kèm số dư đầu kỳ nếu khấu hao đến nay đã được ghi sổ), hoặc đối chiếu nguyên giá từng tài sản với chứng từ mua.`;
    const after = latestOpening
      ? en
        ? ` dated after ${d(latestOpening)}`
        : ` ghi sau ngày ${d(latestOpening)}`
      : '';
    const unnamed = en
      ? `posted entries${after} that name no asset`
      : `các bút toán đã ghi sổ${after} không ghi tên tài sản nào`;
    const mixedWords = r.mixed
      ? ` ${mixedEntryWords(fyo, r.mixed.entries, language)}`
      : '';
    const list = entryList(fyo, r.unlinked, language);
    const forward = en
      ? 'Name the asset on each line of future depreciation (create_draft_depreciation does; a journal line takes fixedAsset).'
      : 'Khấu hao các kỳ sau hãy ghi tên tài sản trên từng dòng (create_draft_depreciation tự ghi; dòng bút toán có trường fixedAsset).';
    const unregistered = en
      ? "If they belong to an asset that isn't registered, register it (with an opening if its depreciation so far is already booked)."
      : 'Nếu chúng thuộc một tài sản chưa đăng ký, hãy đăng ký tài sản đó (kèm số dư đầu kỳ nếu khấu hao đến nay đã được ghi sổ).';
    if (r.state === 'unreconciled')
      return en
        ? `${figures}. The difference, ${a(
            r.difference
          )}, is exactly what ${unnamed} hold: ${list}. Pacioli can't tell which asset, if any, they belong to. ${forward} ${
            POSTED_ACTION.en
          } ${unregistered}${mixedWords}`
        : `${figures}. Chênh lệch ${a(
            r.difference
          )} đúng bằng số của ${unnamed}: ${list}. Pacioli không biết chúng thuộc tài sản nào, nếu có. ${forward} ${
            POSTED_ACTION.vi
          } ${unregistered}${mixedWords}`;
    if (r.state === 'contradicted') {
      const left = r.difference.sub(r.unlinkedTotal);
      const held = r.unlinked.length
        ? en
          ? ` ${unnamed[0].toUpperCase()}${unnamed.slice(1)} hold ${a(
              r.unlinkedTotal
            )} (${list}), which doesn't explain it: ${a(left)} is left.`
          : ` ${unnamed[0].toUpperCase()}${unnamed.slice(1)} có tổng ${a(
              r.unlinkedTotal
            )} (${list}), không giải thích được chênh lệch: còn ${a(left)}.`
        : en
        ? ` There are no ${unnamed} to explain it.`
        : ` Không có bút toán đã ghi sổ nào${after} thiếu tên tài sản để giải thích chênh lệch này.`;
      return en
        ? `${figures} (difference ${a(
            r.difference
          )}).${held} Check each asset's opening (its date and accumulated depreciation), the entries that name the assets on this account (amount and account), and whether an asset is registered on the wrong account.${mixedWords}`
        : `${figures} (chênh lệch ${a(
            r.difference
          )}).${held} Hãy kiểm tra số dư đầu kỳ của từng tài sản (ngày và hao mòn lũy kế), các bút toán ghi tên tài sản trên tài khoản này (số tiền và tài khoản), và xem có tài sản nào đăng ký nhầm tài khoản không.${mixedWords}`;
    }
    // indeterminate
    const held = r.unlinked.length
      ? en
        ? `, but ${unnamed} hold ${a(
            r.unlinkedTotal
          )}: ${list}. If they are depreciation of assets in the register, the entries naming those assets over-state it by the same amount; or they belong to an asset that isn't registered.`
        : `, nhưng ${unnamed} có tổng ${a(
            r.unlinkedTotal
          )}: ${list}. Nếu đó là khấu hao của các tài sản trong sổ thì các bút toán ghi tên tài sản đang ghi thừa đúng số đó; hoặc chúng thuộc một tài sản chưa đăng ký.`
      : '.';
    return en
      ? `${r.account}: the ledger and the register agree (${a(
          r.ledger
        )}) as at ${d(
          asOf
        )}${held}${mixedWords} Which asset holds what can't be relied on: check the entries on this account; until that is settled, don't treat it as reconciled.`
      : `${r.account}: sổ cái và sổ tài sản cố định khớp nhau (${a(
          r.ledger
        )}) tại ngày ${d(
          asOf
        )}${held}${mixedWords} Không thể dựa vào sổ để biết tài sản nào giữ bao nhiêu: hãy kiểm tra các bút toán trên tài khoản này; trước khi làm rõ, đừng coi tài khoản này là đã đối chiếu khớp.`;
  };
  return { en: w('en'), vi: w('vi') };
}

/**
 * A register line's words when its accumulated account isn't reconciled
 * (lead's control 5): the account's state, never that an entry is this
 * asset's.
 */
export function assetLineWords(
  asset: string,
  r: AccountReconciliation
): Words | null {
  if (r.state === 'reconciled') return null;
  const en = {
    unreconciled: `${asset}'s accumulated depreciation account ${r.account} holds entries that name no asset; whether any of them is ${asset}'s, Pacioli can't tell.`,
    contradicted: `${asset}'s accumulated depreciation account ${r.account} doesn't tie to the register, and the entries naming no asset don't explain it; whether any of it is ${asset}'s, Pacioli can't tell.`,
    indeterminate: `${asset}'s accumulated depreciation account ${r.account} ties in total, but holds entries that name no asset; whether any of them is ${asset}'s, Pacioli can't tell.`,
  }[r.state];
  const vi = {
    unreconciled: `Tài khoản hao mòn ${r.account} của ${asset} có các bút toán không ghi tên tài sản nào; Pacioli không biết có bút toán nào thuộc ${asset} hay không.`,
    contradicted: `Tài khoản hao mòn ${r.account} của ${asset} không khớp với sổ tài sản cố định, và các bút toán không ghi tên tài sản không giải thích được chênh lệch; Pacioli không biết phần nào thuộc ${asset}.`,
    indeterminate: `Tài khoản hao mòn ${r.account} của ${asset} khớp về tổng số, nhưng có các bút toán không ghi tên tài sản nào; Pacioli không biết có bút toán nào thuộc ${asset} hay không.`,
  }[r.state];
  return { en, vi };
}

/**
 * The warning on a depreciation draft for `asset` (UNLINKED_DEPRECIATION):
 * never a refusal.
 */
export function unlinkedDepreciationWords(
  fyo: Fyo,
  asset: { name: string; openingDate: string | null; inServiceDate: string },
  account: string,
  entries: UnnamedEntry[]
): Words {
  const total = entries.reduce((s, e) => s.add(e.amount), fyo.pesa(0));
  const since = (language: 'en' | 'vi') =>
    asset.openingDate
      ? language === 'en'
        ? `after its opening on ${dayIn(asset.openingDate, language)}`
        : `sau ngày số dư đầu kỳ ${dayIn(asset.openingDate, language)}`
      : language === 'en'
      ? `from its in-service date (${dayIn(asset.inServiceDate, language)})`
      : `từ ngày đưa vào sử dụng (${dayIn(asset.inServiceDate, language)})`;
  return {
    en: `${account} has posted entries ${since(
      'en'
    )} that name no asset, holding ${amountIn(fyo, total, 'en')}: ${entryList(
      fyo,
      entries,
      'en'
    )}. If any of it is ${
      asset.name
    }'s depreciation, this draft books it a second time. Then don't post this draft. First discard it: while it is open, it blocks matching. Then settle those entries: the owner or a named approver can match them to the asset on the Fixed asset register page, or an accountant may cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several), if their period is still open and nothing filed relies on them. Then draft the depreciation again.`,
    vi: `${account} có các bút toán đã ghi sổ ${since(
      'vi'
    )} không ghi tên tài sản nào, tổng ${amountIn(
      fyo,
      total,
      'vi'
    )}: ${entryList(fyo, entries, 'vi')}. Nếu trong đó có khấu hao của ${
      asset.name
    } thì bản nháp này ghi khấu hao đó lần thứ hai. Khi đó đừng ghi sổ bản nháp này. Trước hết hãy hủy bản nháp: khi bản nháp còn mở, không thể đối chiếu. Sau đó xử lý các bút toán kia: chủ doanh nghiệp hoặc người duyệt được chỉ định có thể đối chiếu chúng với tài sản trên trang Sổ tài sản cố định, hoặc kế toán có thể hủy chúng và ghi lại có tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản), nếu kỳ của chúng chưa khóa và chưa có báo cáo đã nộp nào dựa trên chúng. Rồi lập lại bản nháp khấu hao.`,
  };
}

/**
 * Task fa2 (#246 round 2): why a person's match no longer counts, and the
 * way out. Never says the entry is the asset's: the match counts nothing
 * now.
 */
export function lapsedMatchWords(fyo: Fyo, m: LapsedMatch): Words {
  const assets = m.allocations.map((a) => a.asset).join(', ');
  const who = m.reasonAsset ?? assets;
  const day = (l: 'en' | 'vi') => dayIn(m.entryDate, l);
  const head = {
    en: `The match of ${m.entry} to ${assets} on ${m.account} no longer counts`,
    vi: `Đối chiếu ${m.entry} với ${assets} trên ${m.account} không còn hiệu lực`,
  };
  const why: Record<LapseReason, Words> = {
    cancelled: {
      en: `${m.entry} was cancelled.`,
      vi: `${m.entry} đã bị hủy.`,
    },
    changed: {
      en: `what ${m.entry} holds on ${m.account} changed since it was matched. It is listed as naming no asset again; review it, and match it again if it is still ${assets}'s.`,
      vi: `số tiền của ${m.entry} trên ${m.account} đã thay đổi từ lúc đối chiếu. Bút toán lại được liệt kê là không ghi tên tài sản; hãy rà soát và đối chiếu lại nếu vẫn thuộc ${assets}.`,
    },
    assetRemoved: {
      en: `${who} is no longer in the register.`,
      vi: `${who} không còn trong sổ tài sản cố định.`,
    },
    notOnAccount: {
      en: `${who}'s accumulated depreciation account is no longer ${m.account}.`,
      vi: `tài khoản hao mòn của ${who} không còn là ${m.account}.`,
    },
    beforeOpening: {
      en: `${who}'s opening now covers ${day(
        'en'
      )}: that history is in its opening already, so counting the entry too would count it twice.`,
      vi: `số dư đầu kỳ của ${who} nay đã bao gồm ngày ${day(
        'vi'
      )}: phần đó đã nằm trong số dư đầu kỳ, nên tính thêm bút toán này sẽ tính hai lần.`,
    },
    beforeInService: {
      en: `${who} is now put in use after ${day(
        'en'
      )}, so it has no depreciation then.`,
      vi: `${who} nay có ngày đưa vào sử dụng sau ngày ${day(
        'vi'
      )}, nên chưa có khấu hao vào ngày đó.`,
    },
    afterDisposal: {
      en: `${m.entry} is dated after ${who}'s disposal.`,
      vi: `${m.entry} ghi sau ngày ghi giảm ${who}.`,
    },
  };
  const tail = {
    en: 'It counts for no asset now. The owner or a named approver can take the match back to clear this.',
    vi: 'Hiện bút toán không được tính cho tài sản nào. Chủ doanh nghiệp hoặc người duyệt được chỉ định có thể hủy đối chiếu để xóa thông báo này.',
  };
  return {
    en: `${head.en}: ${why[m.reason].en} ${tail.en}`,
    vi: `${head.vi}: ${why[m.reason].vi} ${tail.vi}`,
  };
}
