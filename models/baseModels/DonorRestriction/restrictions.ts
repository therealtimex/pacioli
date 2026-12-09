/**
 * Pacioli (#90, lead core2-task r113–r115, team/core-dev-2/plan-90.md):
 * contributions with donor restrictions and their release (FASB ASC 958),
 * for a company on the US nonprofit pack (#89).
 *
 * - **A restriction** is a `DonorRestriction` record. It travels on ledger
 *   rows as `donorRestriction`, as a cost centre does (#42): a journal line
 *   names it, and LedgerPosting keeps it on Income and Equity rows.
 * - **The net asset class of a row** is whether it names a restriction:
 *   with one it is *with donor restrictions*, without one *without*.
 * - **Where a restriction may go** (checked at a draft's save and at
 *   submit, never when a posted entry is saved again):
 *   - only on a pack company (`PACK_REQUIRED`);
 *   - only on an Income line, or a line on net assets with donor
 *     restrictions, 32xx (`RESTRICTION_NOT_ALLOWED`): an expense always
 *     reduces net assets without restrictions;
 *   - a 32xx line must name one (`RESTRICTION_REQUIRED`), so each
 *     restriction's figures stay whole through openings and closes;
 *   - never a retired (disabled) one (`RESTRICTION_DISABLED`), nor one
 *     that doesn't exist (`RESTRICTION_NOT_FOUND`).
 * - **What's left** of a restriction: Σ (credit − debit) of its live rows
 *   (`reverted = 0`). A gift adds, a release (Dr 4800 naming it) and a
 *   refund take away, an opening on 3200 adds, a year-end close nets 0.
 * - **Never below zero:** after an entry, the restriction's running
 *   balance (its posted rows and this entry's, by date) stays ≥ 0 at the
 *   entry's date and at every later row's date (`RESTRICTION_EXCEEDED`).
 *   So a back-dated release can't take what a later one used. Only
 *   posted rows count; two drafts that each fit but together don't are
 *   caught at the second one's submit, and it doesn't post. Cancelling an
 *   entry is held to the same rule without its rows.
 * - **A time restriction** can be released (a 4800 debit) from its
 *   `availableFrom` (`RESTRICTION_NOT_YET_AVAILABLE`).
 *
 * Amounts are in the company currency (USD for the pack), in cents.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { isDraftOrSubmitting } from 'models/baseModels/CostCenter/dimensions';
import { calendarDateString } from 'models/posting/postingContent';
import {
  centsToString,
  toCents,
} from 'models/regionalModels/us/donorAcknowledgment';
import {
  netAssetClass,
  reportingPack,
  US_NONPROFIT,
  US_NONPROFIT_RELEASE_ACCOUNT,
} from 'models/statements/packWords';
import { ModelNameEnum } from 'models/types';

export type RestrictionCode =
  | 'PACK_REQUIRED'
  | 'RESTRICTION_NOT_FOUND'
  | 'RESTRICTION_NOT_ALLOWED'
  | 'RESTRICTION_REQUIRED'
  | 'RESTRICTION_DISABLED'
  | 'RESTRICTION_NOT_YET_AVAILABLE'
  | 'RESTRICTION_EXCEEDED';

/**
 * A refused restriction, naming the journal line (`line`, 0-based in
 * `accounts`) and its field, so a tool maps it to `lines[1].donorRestriction`
 * without reading the words.
 */
export class RestrictionError extends ValidationError {
  code: RestrictionCode;
  line?: number;
  field?: 'donorRestriction' | 'debit' | 'credit';
  restriction?: string;
  left?: string;
  constructor(
    code: RestrictionCode,
    message: string,
    at?: {
      line?: number;
      field?: 'donorRestriction' | 'debit' | 'credit';
      restriction?: string;
      left?: string;
    }
  ) {
    super(message);
    this.name = 'RestrictionError';
    this.code = code;
    Object.assign(this, at ?? {});
  }
}

type Raw = Record<string, unknown>;

interface AccountNode {
  rootType: string;
  accountNumber: string | null;
  parentAccount: string | null;
}

async function accountNode(
  fyo: Fyo,
  account: string,
  cache: Map<string, AccountNode | null>
): Promise<AccountNode | null> {
  if (cache.has(account)) return cache.get(account)!;
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['rootType', 'accountNumber', 'parentAccount'],
      filters: { name: account },
    })) as Raw[]
  )[0];
  const node = row
    ? {
        rootType: String(row.rootType ?? ''),
        accountNumber: (row.accountNumber as string) || null,
        parentAccount: (row.parentAccount as string) || null,
      }
    : null;
  cache.set(account, node);
  return node;
}

/** The number an account goes by: its own, else its nearest ancestor's. */
async function numberOf(
  fyo: Fyo,
  account: string,
  cache: Map<string, AccountNode | null>
): Promise<string | null> {
  let name: string | null = account;
  for (let hops = 0; name && hops < 32; hops++) {
    const node: AccountNode | null = await accountNode(fyo, name, cache);
    if (!node) return null;
    if (node.accountNumber) return node.accountNumber;
    name = node.parentAccount;
  }
  return null;
}

/** Whether an account is net assets with donor restrictions (32xx, or under it). */
export async function isWithRestrictionsAccount(
  fyo: Fyo,
  account: string,
  cache = new Map<string, AccountNode | null>()
): Promise<boolean> {
  const node = await accountNode(fyo, account, cache);
  if (!node || node.rootType !== 'Equity') return false;
  return (
    netAssetClass(await numberOf(fyo, account, cache)) ===
    'withDonorRestrictions'
  );
}

/** Whether an account is the release account (4800, or under it). */
export async function isReleaseAccount(
  fyo: Fyo,
  account: string,
  cache = new Map<string, AccountNode | null>()
): Promise<boolean> {
  const node = await accountNode(fyo, account, cache);
  if (!node || node.rootType !== 'Income') return false;
  const n = await numberOf(fyo, account, cache);
  return !!n && n.startsWith(US_NONPROFIT_RELEASE_ACCOUNT.slice(0, 2));
}

/** The pack's release account (4800) by number, or null when the chart lacks it. */
export async function releaseAccount(fyo: Fyo): Promise<string | null> {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'isGroup', 'rootType'],
      filters: { accountNumber: US_NONPROFIT_RELEASE_ACCOUNT },
    })) as Raw[]
  )[0];
  return row && !Number(row.isGroup) && row.rootType === 'Income'
    ? String(row.name)
    : null;
}

export interface RestrictionRecord {
  name: string;
  purpose: string;
  kind: 'Purpose' | 'Time';
  availableFrom: string | null;
  donor: string | null;
  /**
   * #90 r117: restricted to long-lived assets (a capital campaign): its
   * cash received is financing on the cash flow (ASC 958-230-45). False
   * when unset, as in a file made before it.
   */
  longLivedAssets: boolean;
  disabled: boolean;
}

const RECORD_FIELDS = [
  'name',
  'purpose',
  'kind',
  'availableFrom',
  'donor',
  'longLivedAssets',
  'disabled',
];

export async function restrictionRecord(
  fyo: Fyo,
  name: string
): Promise<RestrictionRecord | null> {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.DonorRestriction, {
      fields: RECORD_FIELDS,
      filters: { name },
    })) as Raw[]
  )[0];
  return row ? toRecord(row) : null;
}

function toRecord(row: Raw): RestrictionRecord {
  return {
    name: String(row.name),
    purpose: String(row.purpose ?? ''),
    kind: row.kind === 'Time' ? 'Time' : 'Purpose',
    availableFrom: calendarDateString(row.availableFrom),
    donor: (row.donor as string) || null,
    longLivedAssets: Boolean(Number(row.longLivedAssets ?? 0)),
    disabled: Boolean(Number(row.disabled)),
  };
}

export async function allRestrictions(fyo: Fyo): Promise<RestrictionRecord[]> {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.DonorRestriction, {
      fields: RECORD_FIELDS,
      orderBy: 'name',
      order: 'asc',
    })) as Raw[]
  ).map(toRecord);
}

/**
 * #90 r117: the restrictions marked for long-lived assets, whose cash
 * received the cash flow shows in financing.
 */
export async function longLivedRestrictions(fyo: Fyo): Promise<Set<string>> {
  return new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.DonorRestriction, {
        fields: ['name'],
        filters: { longLivedAssets: true },
      })) as Raw[]
    ).map((r) => String(r.name))
  );
}

/** A restriction's live ledger row. */
export interface RestrictionRow {
  date: string;
  account: string;
  net: bigint; // credit − debit, cents
  referenceType: string;
  referenceName: string;
}

/** The live rows naming the restrictions (all of them when `names` is omitted). */
export async function restrictionRows(
  fyo: Fyo,
  names?: string[]
): Promise<Map<string, RestrictionRow[]>> {
  const filters: Record<string, unknown> = { reverted: false };
  // `!= ''` leaves out NULL too (SQL): every row naming one.
  filters.donorRestriction = names ? ['in', names] : ['!=', ''];
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'date',
      'account',
      'debit',
      'credit',
      'donorRestriction',
      'referenceType',
      'referenceName',
    ],
    filters: filters as never,
  })) as Raw[];
  const out = new Map<string, RestrictionRow[]>();
  for (const r of raw) {
    const name = String(r.donorRestriction ?? '');
    if (!name) continue;
    const list = out.get(name) ?? [];
    list.push({
      date: calendarDateString(r.date) ?? '',
      account: String(r.account),
      net: toCents(r.credit) - toCents(r.debit),
      referenceType: String(r.referenceType ?? ''),
      referenceName: String(r.referenceName ?? ''),
    });
    out.set(name, list);
  }
  for (const list of out.values())
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return out;
}

/** What's left of a restriction up to and including `asOf` (all rows when null), cents. */
export function leftOf(rows: RestrictionRow[], asOf: string | null): bigint {
  let left = 0n;
  for (const r of rows) if (!asOf || r.date <= asOf) left += r.net;
  return left;
}

/**
 * The first date, from `from` on, at which the running balance of `rows`
 * plus `delta` (dated `from`) goes below zero, and the balance there; null
 * when it never does.
 */
export function firstShortfall(
  rows: RestrictionRow[],
  from: string,
  delta: bigint
): { date: string; left: bigint } | null {
  const dates = [from, ...rows.map((r) => r.date).filter((d) => d > from)];
  for (const d of [...new Set(dates)].sort()) {
    const before = leftOf(rows, d);
    if (before + delta < 0n) return { date: d, left: before };
  }
  return null;
}

function money(c: bigint) {
  return centsToString(c);
}

/** The label a line's refusal starts with. */
function lineLabel(doc: Doc, i: number, account: unknown) {
  return `${doc.schemaName} ${doc.name ?? ''}, line ${i + 1} (${String(
    account ?? ''
  )})`
    .replace(' ,', ',')
    .replace(/^\S+ New [^,]*, (line \d+)/, '$1');
}

/**
 * A journal entry's restrictions, at a draft's save and at submit: where
 * they may go, which must be named, and that none is taken below zero.
 */
export async function assertJournalRestrictions(doc: Doc): Promise<void> {
  const fyo = doc.fyo;
  const rows = ((doc as unknown as { accounts?: Doc[] }).accounts ??
    []) as Doc[];
  if (!rows.length) return;
  if (!(await isDraftOrSubmitting(doc))) return;
  const named = rows.some((r) => r.donorRestriction);
  const pack = (await reportingPack(fyo)) === US_NONPROFIT;
  if (!pack) {
    const i = rows.findIndex((r) => r.donorRestriction);
    if (named)
      throw new RestrictionError(
        'PACK_REQUIRED',
        `${lineLabel(
          doc,
          i,
          rows[i].account
        )}: donor restrictions are for a company on the US nonprofit chart.`,
        { line: i, field: 'donorRestriction' }
      );
    return;
  }
  const cache = new Map<string, AccountNode | null>();
  const records = new Map<string, RestrictionRecord | null>();
  const date = calendarDateString(doc.date) ?? '';
  // Per restriction: this entry's net (credit − debit), its first taking
  // line, and its release lines.
  const effect = new Map<
    string,
    { net: bigint; line: number; releaseLine: number | null; released: bigint }
  >();
  for (const [i, row] of rows.entries()) {
    const account = (row.account as string) || '';
    if (!account) continue;
    const name = (row.donorRestriction as string) || '';
    const node = await accountNode(fyo, account, cache);
    const withClass = await isWithRestrictionsAccount(fyo, account, cache);
    const label = lineLabel(doc, i, account);
    if (!name) {
      if (withClass)
        throw new RestrictionError(
          'RESTRICTION_REQUIRED',
          `${label}: net assets with donor restrictions need the restriction they belong to.`,
          { line: i, field: 'donorRestriction' }
        );
      continue;
    }
    if (!(node?.rootType === 'Income' || withClass))
      throw new RestrictionError(
        'RESTRICTION_NOT_ALLOWED',
        `${label}: only an income line or net assets with donor restrictions can name a restriction ("${name}").`,
        { line: i, field: 'donorRestriction', restriction: name }
      );
    if (!records.has(name))
      records.set(name, await restrictionRecord(fyo, name));
    const record = records.get(name);
    if (!record)
      throw new RestrictionError(
        'RESTRICTION_NOT_FOUND',
        `${label}: donor restriction "${name}" doesn't exist.`,
        { line: i, field: 'donorRestriction', restriction: name }
      );
    if (record.disabled)
      throw new RestrictionError(
        'RESTRICTION_DISABLED',
        `${label}: donor restriction "${name}" is retired.`,
        { line: i, field: 'donorRestriction', restriction: name }
      );
    const net = toCents(row.credit) - toCents(row.debit);
    const e = effect.get(name) ?? {
      net: 0n,
      line: -1,
      releaseLine: null,
      released: 0n,
    };
    e.net += net;
    if (net < 0n && e.line < 0) e.line = i;
    if (net < 0n && (await isReleaseAccount(fyo, account, cache))) {
      e.releaseLine ??= i;
      e.released -= net;
    }
    effect.set(name, e);
  }
  for (const [name, e] of effect) {
    const record = records.get(name)!;
    if (
      e.releaseLine !== null &&
      record.kind === 'Time' &&
      record.availableFrom &&
      date < record.availableFrom
    )
      throw new RestrictionError(
        'RESTRICTION_NOT_YET_AVAILABLE',
        `${lineLabel(
          doc,
          e.releaseLine,
          rows[e.releaseLine].account
        )}: "${name}" can be released from ${record.availableFrom}.`,
        { line: e.releaseLine, field: 'debit', restriction: name }
      );
    if (e.net >= 0n) continue;
    const posted = (await restrictionRows(fyo, [name])).get(name) ?? [];
    // A posted entry saved again isn't judged (above); a draft has no rows.
    const others = posted.filter(
      (r) =>
        !(r.referenceType === doc.schemaName && r.referenceName === doc.name)
    );
    const short = firstShortfall(others, date, e.net);
    if (short) {
      const line = e.releaseLine ?? e.line;
      const what =
        e.releaseLine !== null
          ? `a release of ${money(-e.net)}`
          : `taking ${money(-e.net)}`;
      throw new RestrictionError(
        'RESTRICTION_EXCEEDED',
        `${lineLabel(
          doc,
          line,
          rows[line].account
        )}: ${what} from "${name}" is more than is left on ${
          short.date
        } (${money(short.left)}).`,
        {
          line,
          field: 'debit',
          restriction: name,
          left: money(short.left),
        }
      );
    }
  }
}

/**
 * #90: cancelling an entry that names a restriction: refused when its rows
 * going would take the restriction below zero from its date on, naming the
 * entries that used it.
 */
export async function assertRestrictionCancelAllowed(doc: Doc): Promise<void> {
  const fyo = doc.fyo;
  const names = [
    ...new Set(
      (((doc as unknown as { accounts?: Doc[] }).accounts ?? []) as Doc[])
        .map((r) => (r.donorRestriction as string) || '')
        .filter(Boolean)
    ),
  ];
  if (!names.length) return;
  const rows = await restrictionRows(fyo, names);
  const date = calendarDateString(doc.date) ?? '';
  for (const name of names) {
    const all = rows.get(name) ?? [];
    const own = (r: RestrictionRow) =>
      r.referenceType === doc.schemaName && r.referenceName === doc.name;
    const ownNet = all.filter(own).reduce((s, r) => s + r.net, 0n);
    if (ownNet <= 0n) continue;
    const others = all.filter((r) => !own(r));
    const short = firstShortfall(others, date, 0n);
    if (!short) continue;
    const users = [
      ...new Set(
        others
          .filter((r) => r.net < 0n && r.date <= short.date && r.date >= date)
          .map((r) => r.referenceName)
      ),
    ];
    throw new RestrictionError(
      'RESTRICTION_EXCEEDED',
      `${doc.schemaName} ${
        doc.name
      }: cancelling it would take "${name}" below zero on ${
        short.date
      } (${money(short.left)} left without it); ${
        users.join(', ') || 'a later entry'
      } used it.`,
      { restriction: name, left: money(short.left) }
    );
  }
}

/**
 * #90: net assets with donor restrictions at `date` (inclusive), credit −
 * debit as equity reads: every live row naming a restriction (restricted
 * income not yet closed, and 32xx rows, which name one), and any 32xx row
 * that doesn't (one posted before #90). The rest of net assets is without
 * donor restrictions. Exact (pesa).
 */
export async function netAssetsWithRestrictionsAt(fyo: Fyo, date: string) {
  const cache = new Map<string, AccountNode | null>();
  const equity = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { rootType: 'Equity', isGroup: false },
  })) as Raw[];
  const withClass: string[] = [];
  for (const a of equity)
    if (await isWithRestrictionsAccount(fyo, String(a.name), cache))
      withClass.push(String(a.name));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'account', 'debit', 'credit', 'donorRestriction'],
    filters: { reverted: false },
  })) as Raw[];
  let total = fyo.pesa(0);
  for (const r of rows) {
    if (!r.donorRestriction && !withClass.includes(String(r.account))) continue;
    if ((calendarDateString(r.date) ?? '') > date) continue;
    total = total
      .add(fyo.pesa(String(r.credit ?? 0)))
      .sub(String(r.debit ?? 0));
  }
  return total;
}
