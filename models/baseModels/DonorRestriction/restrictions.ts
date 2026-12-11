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
 * without reading the words. On an invoice (core2 r169b) `line` is 0-based in
 * `items`; the discount refusal names the invoice's discount field.
 */
export type RestrictionField =
  | 'donorRestriction'
  | 'debit'
  | 'credit'
  | 'quantity'
  | 'discountAmount'
  | 'discountPercent'
  | 'itemDiscountPercent'
  | 'itemDiscountAmount'
  | 'loyaltyPoints';

export class RestrictionError extends ValidationError {
  code: RestrictionCode;
  line?: number;
  field?: RestrictionField;
  restriction?: string;
  left?: string;
  /** core2 r172 (ui-dev's W1 S4): a sales line off income: its account. */
  account?: string | null;
  accountNumber?: string | null;
  constructor(
    code: RestrictionCode,
    message: string,
    at?: {
      line?: number;
      field?: RestrictionField;
      restriction?: string;
      left?: string;
      account?: string | null;
      accountNumber?: string | null;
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
 * core2 r169d (the lead; Product/UX words-core2-r169d-retired): retiring
 * stops new money only. An entry adding to a retired restriction is
 * refused; a release or a refund of what's left is not (never below zero
 * still holds). The way out never drops the donor's restriction.
 */
export const retiredWords = (name: string) =>
  `donor restriction "${name}" is retired, so no new gift can name it. If this gift is for the same purpose, bring "${name}" back first; otherwise name the restriction the donor gave it for.`;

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
    {
      net: bigint;
      line: number;
      addLine: number;
      releaseLine: number | null;
      released: bigint;
    }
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
    const net = toCents(row.credit) - toCents(row.debit);
    const e = effect.get(name) ?? {
      net: 0n,
      line: -1,
      addLine: -1,
      releaseLine: null,
      released: 0n,
    };
    e.net += net;
    if (net < 0n && e.line < 0) e.line = i;
    if (net > 0n && e.addLine < 0) e.addLine = i;
    if (net < 0n && (await isReleaseAccount(fyo, account, cache))) {
      e.releaseLine ??= i;
      e.released -= net;
    }
    effect.set(name, e);
  }
  for (const [name, e] of effect) {
    const record = records.get(name)!;
    // core2 r169d: a retired one takes no new money; an entry netting to
    // zero on it (a year-end close) or taking from it passes.
    if (record.disabled && e.net > 0n)
      throw new RestrictionError(
        'RESTRICTION_DISABLED',
        `${lineLabel(doc, e.addLine, rows[e.addLine].account)}: ${retiredWords(
          name
        )}`,
        { line: e.addLine, field: 'donorRestriction', restriction: name }
      );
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
 * #90 (core2 r169b; the lead's (A), narrowed by Product/UX
 * words-core2-r169b): a discount posts to the discount account with no
 * restriction, the invoice's and, outside Vietnam, a line's too
 * (Invoice.getPostedLineAmounts: the line posts its full amount), so the
 * restriction would record more than was given. The invoice's discount is
 * refused when any line is restricted, and a restricted line's own; an
 * unrestricted line's own discount is not (it posts with no restriction).
 * A loyalty redemption posts like the invoice's discount (core-dev).
 */
export const INVOICE_DISCOUNT_WITH_RESTRICTION =
  "This invoice has a line with a donor restriction, so it can't take a discount on the whole invoice: the restriction would record more than was given. Remove that discount, enter each restricted line at the amount actually given, and put any discount on the other lines.";
export const LOYALTY_WITH_RESTRICTION =
  "This invoice has a line with a donor restriction, so loyalty points can't be redeemed on it: the restriction would record more than was given. Redeem them on an invoice without restricted lines.";

/** "2", "2 and 4", "2, 4 and 5". */
function andList(items: string[]) {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Restricted lines with their own discount (0-based), in Product/UX's words. */
export function lineDiscountWords(
  lines: { index: number; account: string; restriction: string }[]
): string {
  if (lines.length === 1) {
    const [l] = lines;
    return `Line ${l.index + 1} (${l.account}) has the donor restriction “${
      l.restriction
    }”, so it can't take a discount: the restriction would record more than was given. Remove the discount and enter the line at the amount actually given.`;
  }
  return `Lines ${andList(
    lines.map((l) => String(l.index + 1))
  )} have donor restrictions, so they can't take discounts: the restrictions would record more than was given. Remove the discounts and enter the lines at the amounts actually given.`;
}

/** A posting row's amount in cents (a Money rounds to the minor unit first). */
function postedCents(v: unknown): bigint {
  const m = v as { round?: (d: number) => string } | null | undefined;
  return toCents(typeof m?.round === 'function' ? m.round(2) : v);
}

/**
 * #90 (core2 r169b): an invoice's donor restrictions, at a draft's save and
 * at submit, as a journal entry's are (the same refusals and words). Only a
 * sales line on an income account names one: a purchase line is refused
 * (Q1). An invoice-level discount beside one is refused (Q2, W3). A return
 * (credit note) taking more than is left, on its date or later, is refused;
 * its amounts are its own posting rows (getPosting), so a line discount, a
 * foreign rate and the return's sign are exactly what would post.
 */
export async function assertInvoiceRestrictions(
  doc: Doc,
  opts: { atRequest?: boolean } = {}
): Promise<void> {
  const fyo = doc.fyo;
  const rows = ((doc as unknown as { items?: Doc[] }).items ?? []) as Doc[];
  const first = rows.findIndex((r) => r.donorRestriction);
  if (first < 0) return;
  if (!(await isDraftOrSubmitting(doc))) return;
  // The stage's tail is the core's at save and at posting; at the request
  // the tool adds its own. core2 r169d (Product/UX words-core2-r169d):
  // every invoice refusal for a restriction ends with it, and names the
  // line "Line 1 (4110 - Individual contributions)".
  const tail = opts.atRequest
    ? ''
    : doc.submitted
    ? ' Nothing was posted.'
    : ' Nothing was saved.';
  const label = (i: number) =>
    `Line ${i + 1} (${String(rows[i].account ?? '')})`;
  const isReturn = Boolean((doc as unknown as { isReturn?: boolean }).isReturn);
  if ((await reportingPack(fyo)) !== US_NONPROFIT)
    throw new RestrictionError(
      'PACK_REQUIRED',
      `${label(
        first
      )}: donor restrictions are for a company on the US nonprofit chart.${tail}`,
      { line: first, field: 'donorRestriction' }
    );
  const cache = new Map<string, AccountNode | null>();
  const records = new Map<string, RestrictionRecord | null>();
  for (const [i, row] of rows.entries()) {
    const name = (row.donorRestriction as string) || '';
    if (!name) continue;
    const account = (row.account as string) || '';
    const node = account ? await accountNode(fyo, account, cache) : null;
    // core2 r169d (Product/UX, core-dev): a purchase line, or a sales line
    // off income (an edited line, an imported item), each in its words.
    if (doc.schemaName !== ModelNameEnum.SalesInvoice)
      throw new RestrictionError(
        'RESTRICTION_NOT_ALLOWED',
        `${label(
          i
        )} is a purchase line: only a sales line on an income account can name a donor restriction ("${name}"). Remove the restriction from the line.${tail}`,
        { line: i, field: 'donorRestriction', restriction: name }
      );
    if (node?.rootType !== 'Income')
      throw new RestrictionError(
        'RESTRICTION_NOT_ALLOWED',
        `${label(
          i
        )} isn't on an income account: only a sales line on an income account can name a donor restriction ("${name}"). Remove the restriction, or put the line on an income account.${tail}`,
        // core2 r172 (ui-dev's W1 S4): the account, so the page can name
        // it. A stored name that starts with its number (the nonprofit
        // chart's) is shown as it is; else "{number} - {name}"; no number,
        // the name alone (Product/UX, words-r179; core2 r172b). Both null
        // for a line with no account.
        {
          line: i,
          field: 'donorRestriction',
          restriction: name,
          account: account || null,
          accountNumber: node?.accountNumber ?? null,
        }
      );
    if (!records.has(name))
      records.set(name, await restrictionRecord(fyo, name));
    const record = records.get(name);
    if (!record)
      throw new RestrictionError(
        'RESTRICTION_NOT_FOUND',
        `${label(i)}: donor restriction "${name}" doesn't exist.${tail}`,
        { line: i, field: 'donorRestriction', restriction: name }
      );
    // core2 r169d (the lead; Product/UX): retiring stops new money only. A
    // gift line adds to it, so it is refused; a credit note's line takes
    // from it (a refund of what's left), so it is not.
    if (record.disabled && !isReturn)
      throw new RestrictionError(
        'RESTRICTION_DISABLED',
        `${label(i)}: ${retiredWords(name)}${tail}`,
        { line: i, field: 'donorRestriction', restriction: name }
      );
  }
  const invoice = doc as unknown as {
    getInvoiceDiscountAmount?: () => unknown;
    getDiscountAmount?: (row: Doc) => unknown;
    setDiscountAmount?: boolean;
    redeemLoyaltyPoints?: boolean;
    loyaltyPoints?: number;
    isReturn?: boolean;
    getPosting?: () => Promise<{
      entries: {
        donorRestriction?: string | null;
        debit?: unknown;
        credit?: unknown;
      }[];
    } | null>;
  };
  // core-dev: the amounts, not the fields, so a pricing rule's or a
  // coupon's discount on a restricted line is refused too, and one that
  // applies only after the request.
  const isZero = (m: unknown) =>
    !m || (m as { isZero: () => boolean }).isZero();
  if (!isZero(invoice.getInvoiceDiscountAmount?.()))
    throw new RestrictionError(
      'RESTRICTION_NOT_ALLOWED',
      INVOICE_DISCOUNT_WITH_RESTRICTION + tail,
      {
        line: first,
        field: invoice.setDiscountAmount ? 'discountAmount' : 'discountPercent',
        restriction: rows[first].donorRestriction as string,
      }
    );
  const discounted = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        row.donorRestriction && !isZero(invoice.getDiscountAmount?.(row))
    );
  if (discounted.length)
    throw new RestrictionError(
      'RESTRICTION_NOT_ALLOWED',
      lineDiscountWords(
        discounted.map(({ row, index }) => ({
          index,
          account: String(row.account ?? ''),
          restriction: String(row.donorRestriction),
        }))
      ) + tail,
      {
        line: discounted[0].index,
        field: discounted[0].row.setItemDiscountAmount
          ? 'itemDiscountAmount'
          : 'itemDiscountPercent',
        restriction: String(discounted[0].row.donorRestriction),
      }
    );
  if (invoice.redeemLoyaltyPoints && Number(invoice.loyaltyPoints ?? 0) > 0)
    throw new RestrictionError(
      'RESTRICTION_NOT_ALLOWED',
      LOYALTY_WITH_RESTRICTION + tail,
      {
        line: first,
        field: 'loyaltyPoints',
        restriction: rows[first].donorRestriction as string,
      }
    );
  // A gift only adds to its restriction; a return takes from it.
  if (!isReturn || !invoice.getPosting) return;
  const posting = await invoice.getPosting();
  const net = new Map<string, bigint>();
  for (const e of posting?.entries ?? []) {
    if (!e.donorRestriction) continue;
    net.set(
      e.donorRestriction,
      (net.get(e.donorRestriction) ?? 0n) +
        postedCents(e.credit) -
        postedCents(e.debit)
    );
  }
  const date = calendarDateString(doc.date) ?? '';
  for (const [name, n] of net) {
    if (n >= 0n) continue;
    const posted = (await restrictionRows(fyo, [name])).get(name) ?? [];
    const others = posted.filter(
      (r) =>
        !(r.referenceType === doc.schemaName && r.referenceName === doc.name)
    );
    const short = firstShortfall(others, date, n);
    if (!short) continue;
    const line = rows.findIndex((r) => r.donorRestriction === name);
    throw new RestrictionError(
      'RESTRICTION_EXCEEDED',
      // core2 r169d (Product/UX; the lead): the way out. The part already
      // released sits without restriction now, so its refund comes from
      // net assets without donor restrictions. With nothing left, it says
      // so (core-dev's S4, Product/UX's words).
      short.left > 0n
        ? `${label(line)}: taking ${money(
            -n
          )} from "${name}" is more than is left on ${short.date} (${money(
            short.left
          )}). Take at most ${money(
            short.left
          )} from it on this line, and put the rest on a line without a restriction.${tail}`
        : `${label(line)}: nothing is left in "${name}" on ${
            short.date
          }, so ${money(
            -n
          )} can't be taken from it. Remove the restriction from this line, and the refund comes from net assets without restrictions.${tail}`,
      { line, field: 'quantity', restriction: name, left: money(short.left) }
    );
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
      // A journal entry's lines, or an invoice's (core2 r169b).
      (
        ((doc as unknown as { accounts?: Doc[]; items?: Doc[] }).accounts ??
          (doc as unknown as { items?: Doc[] }).items ??
          []) as Doc[]
      )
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
