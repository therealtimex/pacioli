/**
 * Task fa2 (#246 round 2): a person's match of a posted journal entry to
 * fixed assets (schema FixedAssetMatch, insert-only).
 *
 * **What a match is.** A hand-booked or imported entry that names no asset
 * holds, on an accumulated depreciation account, its rows there (credit −
 * debit) less its lines naming an asset (task fa1's `unnamedEntries`). A
 * person (the owner's key or a named approver, never the agent or a
 * Delegate) says whose depreciation that is: one or more registered assets
 * on the account, each with an amount. The scope is the entry's **net
 * amount on that account**, not its lines one by one: an entry crediting
 * 2141 3,000,000 on one line and debiting it 1,000,000 on another holds
 * 2,000,000, and only that net is matched (gross line-by-line attribution
 * isn't offered; lead's control 8).
 *
 * **Never the entry.** Nothing here writes a journal entry, a line, a
 * ledger row or an approval. A match is a row beside the entry; taking it
 * back is another row, and the latest row on the key (the entry and the
 * account) counts.
 *
 * **Counting.** A valid match counts, for each asset, exactly as a posted
 * line naming it on its accumulated account dated the entry's date would
 * (fixedAssets.ts assetState: booked and accumulated), and the entry holds
 * that much less naming no asset (reconciliation.ts).
 *
 * **Lapse.** Every read checks each match again. It counts nothing, and is
 * listed as lapsed until taken back, when:
 * - `cancelled`: the entry is cancelled, or isn't posted;
 * - `changed`: its content differs from what was decided (fingerprint), or
 *   what it holds naming no asset on the account isn't what was decided;
 * - `assetRemoved`: an asset it names no longer exists;
 * - `notOnAccount`: an asset's accumulated account is no longer the
 *   match's;
 * - `beforeOpening`: an asset's opening now covers the entry's date (the
 *   opening holds that history; counting it again would be twice);
 * - `beforeInService`: an asset's in-service date is now after the entry;
 * - `afterDisposal`: the entry is dated after a posted disposal of an
 *   asset it names.
 * All of a match's assets lapse together.
 *
 * **The fingerprint** (lead's control 2) is sha256 of the canonical JSON of
 * everything a review shows or a rule reads: the entry's name, type, date,
 * remarks, reference number and date, posted and cancelled flags; each of
 * its lines (account, debit, credit, party, cost centre, project, donor
 * restriction, allocation schedule, fixed asset); and its live ledger rows
 * (account, date, debit, credit, party, cost centre, project, donor
 * restriction). Foreign amounts, rates and attachments are left out: the
 * ledger rows already carry the company-currency amounts a match is about.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import type { FixedAssetRow } from './fixedAssets';

export const FIXED_ASSET_MATCH = ModelNameEnum.FixedAssetMatch;
export const MATCH_ACTIONS = ['matched', 'unmatched'] as const;
export type MatchAction = typeof MATCH_ACTIONS[number];
/** The warnings a person may accept when confirming (lead's L-5). */
export const ACKNOWLEDGEABLE = ['DUPLICATE_PERIOD'] as const;
export type Acknowledgeable = typeof ACKNOWLEDGEABLE[number];

export type LapseReason =
  | 'cancelled'
  | 'changed'
  | 'assetRemoved'
  | 'notOnAccount'
  | 'beforeOpening'
  | 'beforeInService'
  | 'afterDisposal';

export type MatchAsset = Pick<
  FixedAssetRow,
  | 'name'
  | 'inServiceDate'
  | 'openingDate'
  | 'assetAccount'
  | 'accumulatedDepreciationAccount'
>;

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** JSON with sorted keys (as postingContent's, kept here to stay out of its imports). */
function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJSON(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Money as an exact decimal string, trailing zeros trimmed (at least 2). */
export function moneyString(value: Money): string {
  const store = value.store;
  const negative = store.startsWith('-');
  const [int, frac = ''] = (negative ? store.slice(1) : store).split('.');
  const out = `${int}.${frac.replace(/0+$/, '').padEnd(2, '0')}`;
  return negative && !/^0\.0+$/.test(out) ? `-${out}` : out;
}
const money = (fyo: Fyo, v: unknown) =>
  fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));

/** The key of an entry's match on an account. */
export function matchKey(entry: string, account: string): string {
  return createHash('sha256')
    .update(`${ModelNameEnum.JournalEntry}\u0000${entry}\u0000${account}\u0000`)
    .digest('hex')
    .slice(0, 16);
}

/* ------------------------------------------------------------------ */
/* An entry's posted content                                           */
/* ------------------------------------------------------------------ */

export interface ContentLine {
  account: string;
  debit: Money;
  credit: Money;
  party: string;
  costCenter: string;
  project: string;
  donorRestriction: string;
  allocationSchedule: string;
  fixedAsset: string;
}

export interface LedgerRow {
  account: string;
  date: string;
  debit: Money;
  credit: Money;
  party: string;
  costCenter: string;
  project: string;
  donorRestriction: string;
}

export interface EntryContent {
  name: string;
  exists: boolean;
  date: string;
  entryType: string;
  submitted: boolean;
  cancelled: boolean;
  userRemark: string;
  remarkEn: string;
  referenceNumber: string;
  referenceDate: string;
  lines: ContentLine[];
  /** Its live ledger rows (not reverted). */
  rows: LedgerRow[];
  fingerprint: string;
}

const LINE_FIELDS = [
  'party',
  'costCenter',
  'project',
  'donorRestriction',
  'allocationSchedule',
  'fixedAsset',
] as const;
const ROW_FIELDS = ['party', 'costCenter', 'project', 'donorRestriction'];

const present = (fyo: Fyo, schema: string, fields: readonly string[]) =>
  fields.filter((f) => !!fyo.getField(schema, f));

/** Each named journal entry's posted content and fingerprint. */
export async function entryContents(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, EntryContent>> {
  const out = new Map<string, EntryContent>();
  const wanted = [...new Set(names)];
  if (!wanted.length) return out;
  const headFields = present(fyo, ModelNameEnum.JournalEntry, [
    'userRemark',
    'remarkEn',
    'referenceNumber',
    'referenceDate',
  ]);
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: [
      'name',
      'date',
      'entryType',
      'submitted',
      'cancelled',
      ...headFields,
    ],
    filters: { name: ['in', wanted] },
  })) as Record<string, unknown>[];
  const lineFields = present(
    fyo,
    ModelNameEnum.JournalEntryAccount,
    LINE_FIELDS
  );
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'idx', 'account', 'debit', 'credit', ...lineFields],
    filters: { parent: ['in', wanted] },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const rowFields = present(
    fyo,
    ModelNameEnum.AccountingLedgerEntry,
    ROW_FIELDS
  );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'referenceName',
      'account',
      'date',
      'debit',
      'credit',
      ...rowFields,
    ],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', wanted],
      reverted: false,
    },
  })) as Record<string, unknown>[];
  for (const name of wanted) {
    const h = heads.find((x) => str(x.name) === name);
    const ls: ContentLine[] = lines
      .filter((l) => str(l.parent) === name)
      .sort((a, b) => Number(a.idx ?? 0) - Number(b.idx ?? 0))
      .map((l) => ({
        account: str(l.account),
        debit: money(fyo, l.debit),
        credit: money(fyo, l.credit),
        party: str(l.party),
        costCenter: str(l.costCenter),
        project: str(l.project),
        donorRestriction: str(l.donorRestriction),
        allocationSchedule: str(l.allocationSchedule),
        fixedAsset: str(l.fixedAsset),
      }));
    const rs: LedgerRow[] = rows
      .filter((r) => str(r.referenceName) === name)
      .map((r) => ({
        account: str(r.account),
        date: storedCalendarDate(r.date as string) ?? '',
        debit: money(fyo, r.debit),
        credit: money(fyo, r.credit),
        party: str(r.party),
        costCenter: str(r.costCenter),
        project: str(r.project),
        donorRestriction: str(r.donorRestriction),
      }));
    const c: EntryContent = {
      name,
      exists: !!h,
      date: h ? toCalendarDate(h.date as string) ?? '' : '',
      entryType: str(h?.entryType),
      submitted: !!Number(h?.submitted ?? 0),
      cancelled: !!Number(h?.cancelled ?? 0),
      userRemark: str(h?.userRemark),
      remarkEn: str(h?.remarkEn),
      referenceNumber: str(h?.referenceNumber),
      referenceDate: h?.referenceDate
        ? toCalendarDate(h.referenceDate as string) ?? ''
        : '',
      lines: ls,
      rows: rs,
      fingerprint: '',
    };
    c.fingerprint = fingerprintOf(c);
    out.set(name, c);
  }
  return out;
}

const ROW_KEY = (r: LedgerRow) =>
  [
    r.account,
    r.date,
    moneyString(r.debit),
    moneyString(r.credit),
    r.party,
    r.costCenter,
    r.project,
    r.donorRestriction,
  ].join('\u0000');

/** sha256 of the entry's content (see the header). */
export function fingerprintOf(c: EntryContent): string {
  const canonical = {
    name: c.name,
    exists: c.exists,
    date: c.date,
    entryType: c.entryType,
    submitted: c.submitted,
    cancelled: c.cancelled,
    userRemark: c.userRemark,
    remarkEn: c.remarkEn,
    referenceNumber: c.referenceNumber,
    referenceDate: c.referenceDate,
    lines: c.lines.map((l) => ({
      ...l,
      debit: moneyString(l.debit),
      credit: moneyString(l.credit),
    })),
    rows: [...c.rows]
      .sort((a, b) => (ROW_KEY(a) < ROW_KEY(b) ? -1 : 1))
      .map((r) => ({
        ...r,
        debit: moneyString(r.debit),
        credit: moneyString(r.credit),
      })),
  };
  return createHash('sha256').update(canonicalJSON(canonical)).digest('hex');
}

/**
 * What the entry holds on `account` naming no asset: its live rows there
 * (credit − debit) less its lines naming an asset (credit − debit), as
 * reconciliation.ts unnamedEntries reads it.
 */
export function unnamedOn(fyo: Fyo, c: EntryContent, account: string): Money {
  let v = fyo.pesa(0);
  for (const r of c.rows)
    if (r.account === account) v = v.add(r.credit).sub(r.debit);
  for (const l of c.lines)
    if (l.account === account && l.fixedAsset) v = v.sub(l.credit).add(l.debit);
  return v;
}

/* ------------------------------------------------------------------ */
/* The rows                                                            */
/* ------------------------------------------------------------------ */

export interface MatchRow {
  id: string;
  key: string;
  entry: string;
  account: string;
  action: MatchAction;
  /** As stored: exact money strings. */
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

const json = <T>(v: unknown, empty: T): T => {
  try {
    return v ? (JSON.parse(String(v)) as T) : empty;
  } catch {
    return empty;
  }
};

/** Every match row, oldest first (names are `<key>-0001`, …). */
export async function matchRows(fyo: Fyo): Promise<MatchRow[]> {
  if (!fyo.schemaMap[FIXED_ASSET_MATCH]) return [];
  const rows = (await fyo.db.getAllRaw(FIXED_ASSET_MATCH, {
    fields: [
      'name',
      'key',
      'entry',
      'account',
      'action',
      'allocations',
      'entryAmount',
      'entryDate',
      'fingerprint',
      'note',
      'acknowledged',
      'inClosedPeriod',
      'decidedBy',
      'approverKind',
      'credential',
      'actionId',
      'created',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: str(r.name),
    key: str(r.key),
    entry: str(r.entry),
    account: str(r.account),
    action: str(r.action) as MatchAction,
    allocations: json<{ asset: string; amount: string }[]>(r.allocations, []),
    entryAmount: str(r.entryAmount),
    entryDate: r.entryDate ? toCalendarDate(r.entryDate as string) ?? '' : '',
    fingerprint: str(r.fingerprint),
    note: str(r.note),
    acknowledged: json<string[]>(r.acknowledged, []),
    inClosedPeriod: !!Number(r.inClosedPeriod ?? 0),
    decidedBy: str(r.decidedBy),
    approverKind: str(r.approverKind),
    credential: str(r.credential),
    actionId: str(r.actionId),
    decidedAt: r.created ? new Date(r.created as string).toISOString() : null,
  }));
}

/**
 * The next row's name on a key. Names sort as text in the order of the
 * decisions (up to 9,999 on one key): what stands is the last one.
 */
export async function nextMatchName(fyo: Fyo, key: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(FIXED_ASSET_MATCH, {
    fields: ['name'],
    filters: { key },
  })) as Record<string, unknown>[];
  return `${key}-${String(rows.length + 1).padStart(4, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Valid and lapsed                                                    */
/* ------------------------------------------------------------------ */

export interface ActiveMatch extends MatchRow {
  amounts: { asset: string; amount: Money }[];
  total: Money;
}

export interface LapsedMatch extends MatchRow {
  reason: LapseReason;
  /** The asset the reason is about, for the asset reasons. */
  reasonAsset: string | null;
}

export interface MatchBook {
  /** Latest row per key that is `matched` and valid. */
  active: ActiveMatch[];
  /** Latest row per key that is `matched` and no longer valid. */
  lapsed: LapsedMatch[];
  /** Every row, by key, oldest first. */
  history: Map<string, MatchRow[]>;
  /** The latest row per key. */
  latest: Map<string, MatchRow>;
}

const EMPTY_BOOK = (): MatchBook => ({
  active: [],
  lapsed: [],
  history: new Map(),
  latest: new Map(),
});

/**
 * Each asset's first posted disposal date: a posted entry, not cancelled,
 * with a line naming the asset that credits its asset account.
 */
export async function disposalDates(
  fyo: Fyo,
  assets: MatchAsset[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!assets.length) return out;
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'credit', 'fixedAsset'],
    filters: { fixedAsset: ['in', assets.map((a) => a.name)] },
  })) as Record<string, unknown>[];
  const byName = new Map(assets.map((a) => [a.name, a]));
  const disposing = lines.filter((l) => {
    const a = byName.get(str(l.fixedAsset));
    return (
      a &&
      str(l.account) === a.assetAccount &&
      money(fyo, l.credit).isPositive()
    );
  });
  if (!disposing.length) return out;
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date', 'submitted', 'cancelled'],
        filters: {
          name: ['in', [...new Set(disposing.map((l) => str(l.parent)))]],
        },
      })) as Record<string, unknown>[]
    )
      .filter((e) => !!Number(e.submitted) && !Number(e.cancelled))
      .map((e) => [str(e.name), toCalendarDate(e.date as string) ?? ''])
  );
  for (const l of disposing) {
    const date = entries.get(str(l.parent));
    if (!date) continue;
    const asset = str(l.fixedAsset);
    const was = out.get(asset);
    if (!was || date < was) out.set(asset, date);
  }
  return out;
}

/**
 * Why an allocation to `asset` of an entry dated `date` on `account` can't
 * count, or null when it can (the asset rules a read checks again).
 */
export function assetLapse(
  asset: MatchAsset | undefined,
  account: string,
  date: string,
  disposedOn: string | undefined
): LapseReason | null {
  if (!asset) return 'assetRemoved';
  if (asset.accumulatedDepreciationAccount !== account) return 'notOnAccount';
  if (asset.openingDate && date <= asset.openingDate) return 'beforeOpening';
  if (date < asset.inServiceDate) return 'beforeInService';
  if (disposedOn && date > disposedOn) return 'afterDisposal';
  return null;
}

/** Every match, valid or lapsed, as the books are now. */
export async function matchBook(
  fyo: Fyo,
  assetsOf: MatchAsset[] | (() => Promise<MatchAsset[]>)
): Promise<MatchBook> {
  const rows = await matchRows(fyo);
  if (!rows.length) return EMPTY_BOOK();
  const assets = Array.isArray(assetsOf) ? assetsOf : await assetsOf();
  const book = EMPTY_BOOK();
  for (const r of rows) {
    book.history.set(r.key, [...(book.history.get(r.key) ?? []), r]);
    book.latest.set(r.key, r);
  }
  const matched = [...book.latest.values()].filter(
    (r) => r.action === 'matched'
  );
  if (!matched.length) return book;
  const contents = await entryContents(
    fyo,
    matched.map((r) => r.entry)
  );
  const byName = new Map(assets.map((a) => [a.name, a]));
  const disposed = await disposalDates(fyo, assets);
  for (const r of matched) {
    const c = contents.get(r.entry)!;
    const lapse = (reason: LapseReason, reasonAsset: string | null = null) =>
      book.lapsed.push({ ...r, reason, reasonAsset });
    if (!c.exists || !c.submitted || c.cancelled || !c.rows.length) {
      lapse('cancelled');
      continue;
    }
    if (
      c.fingerprint !== r.fingerprint ||
      !unnamedOn(fyo, c, r.account).eq(money(fyo, r.entryAmount))
    ) {
      lapse('changed');
      continue;
    }
    let bad: { reason: LapseReason; asset: string } | null = null;
    for (const a of r.allocations) {
      const reason = assetLapse(
        byName.get(a.asset),
        r.account,
        c.date,
        disposed.get(a.asset)
      );
      if (reason) {
        bad = { reason, asset: a.asset };
        break;
      }
    }
    if (bad) {
      lapse(bad.reason, bad.asset);
      continue;
    }
    const amounts = r.allocations.map((a) => ({
      asset: a.asset,
      amount: money(fyo, a.amount),
    }));
    book.active.push({
      ...r,
      amounts,
      total: amounts.reduce((s, a) => s.add(a.amount), fyo.pesa(0)),
    });
  }
  return book;
}

/** What valid matches take off each entry on `account`, by entry name. */
export function matchedOn(
  book: MatchBook,
  account: string
): Map<string, Money> {
  const out = new Map<string, Money>();
  for (const m of book.active)
    if (m.account === account) out.set(m.entry, m.total);
  return out;
}

/** An asset's valid allocations: each with its entry and date. */
export function allocationsOf(
  book: MatchBook,
  asset: string
): { match: ActiveMatch; amount: Money }[] {
  const out: { match: ActiveMatch; amount: Money }[] = [];
  for (const m of book.active)
    for (const a of m.amounts)
      if (a.asset === asset) out.push({ match: m, amount: a.amount });
  return out;
}

/** An asset's lapsed matches. */
export function lapsedOf(book: MatchBook, asset: string): LapsedMatch[] {
  return book.lapsed.filter((m) =>
    m.allocations.some((a) => a.asset === asset)
  );
}
