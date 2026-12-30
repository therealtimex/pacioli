/**
 * What a document posts, as approved (#21, lead r11 item 7; lead r13 item 1).
 *
 * A batch item (since r11) and a single approval (since r13) store what
 * their document posts when it is requested (`postingOf`) and sign it with
 * the decision. At posting the gate compares it with what the document posts
 * then (`postingDifference`), and refuses a difference with one
 * APPROVAL_STALE for both paths (`postsDifferentlyError`). This covers what
 * the content hash does not: master data outside the content, such as the
 * write-off or round-off account, or a stock cost.
 *
 * #42 P4 (lead r113/r114): a row is kept apart per cost centre and
 * project too, each only when set (P2 puts them on income and expense rows
 * only), so the Human approves the split itself. A document without them
 * gives the same rows, and hash, as before. An approval stored before
 * (no dimension key on any row) is compared with the rows summed back
 * without them; its content hash (shape 5) still covers each line's
 * dimensions.
 *
 * #90 (lead core2-task r116, agent-dev's reading P1): a row is kept apart
 * per donor restriction too, only when set, as LedgerPosting splits it: a
 * release previews as Dr 4800 naming the restriction and Cr 4800 naming
 * none, and a restriction switched after the approval posts differently.
 * A document naming none gives the same rows, and hash, as before.
 */
import { createHash } from 'crypto';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { NotFoundError, ValidationError } from 'fyo/utils/errors';
import { decimalsOf } from 'models/inventory/valuation';
import { Units, ZERO, formatUnits, parseUnits } from './decimal';
import { AgentToolError, fieldError } from './errors';
import { canonical } from './store';

const u = (v: unknown) => parseUnits(v ?? '0') ?? ZERO;

/** A normalised ledger line: amounts at the minor unit, as strings. */
export interface PostingLine {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  /** #42 P4: only when set. */
  costCenter?: string;
  project?: string;
  /** #90: only when set. */
  donorRestriction?: string;
}

/**
 * #42 P4: a row's key: account, party, and its dimensions when set (#90:
 * the donor restriction among them).
 */
function lineKey(l: {
  account: string;
  party: string | null;
  costCenter?: string | null;
  project?: string | null;
  donorRestriction?: string | null;
}): string {
  const base = `${l.account}\u0000${l.party ?? ''}`;
  if (!l.costCenter && !l.project && !l.donorRestriction) return base;
  const dims = `${base}\u0001${l.costCenter ?? ''}\u0001${l.project ?? ''}`;
  return l.donorRestriction ? `${dims}\u0001${l.donorRestriction}` : dims;
}

/** #42 P4: whether a stored posting has the dimension split (any key). */
function hasDimensions(posting: PostingLine[]): boolean {
  return posting.some(
    (l) => 'costCenter' in l || 'project' in l || 'donorRestriction' in l
  );
}

/**
 * #42 P4: `posting` summed back without dimensions, the shape of a posting
 * stored before them (one row per account and party).
 */
export function withoutDimensions(posting: PostingLine[]): PostingLine[] {
  const rows = new Map<
    string,
    { account: string; party: string | null; debit: Units; credit: Units }
  >();
  for (const l of posting) {
    const key = lineKey({ account: l.account, party: l.party });
    const r = rows.get(key) ?? {
      account: l.account,
      party: l.party,
      debit: ZERO,
      credit: ZERO,
    };
    r.debit += u(l.debit);
    r.credit += u(l.credit);
    rows.set(key, r);
  }
  return sortLines(
    [...rows.values()].map((r) => ({
      account: r.account,
      party: r.party,
      debit: formatUnits(r.debit),
      credit: formatUnits(r.credit),
    }))
  );
}

function sortLines(lines: PostingLine[]): PostingLine[] {
  const cmp = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? '').localeCompare(b ?? '');
  return lines.sort(
    (a, b) =>
      cmp(a.account, b.account) ||
      cmp(a.party, b.party) ||
      cmp(a.costCenter, b.costCenter) ||
      cmp(a.project, b.project) ||
      cmp(a.donorRestriction, b.donorRestriction)
  );
}

/**
 * #42 P4: a row as words: "6420 (party X; cost centre A; project P)"; #90:
 * "4800 (donor restriction R)".
 */
export function lineLabel(l: {
  account: string;
  party: string | null;
  costCenter?: string | null;
  project?: string | null;
  donorRestriction?: string | null;
}): string {
  const parts = [
    ...(l.party ? [l.party] : []),
    ...(l.costCenter ? [`cost centre ${l.costCenter}`] : []),
    ...(l.project ? [`project ${l.project}`] : []),
    ...(l.donorRestriction ? [`donor restriction ${l.donorRestriction}`] : []),
  ];
  return parts.length ? `${l.account} (${parts.join('; ')})` : l.account;
}

export function postingHashOf(posting: PostingLine[] | null): string | null {
  if (!posting) return null;
  return createHash('sha256').update(canonical(posting)).digest('hex');
}

/**
 * What a document posts now: its getPosting() entries per account and
 * party, debit and credit summed apart, at the company currency's minor
 * unit, zero lines dropped, sorted. The same function previews at the
 * request and checks at posting, so equal means exactly equal.
 */
export async function postingOf(doc: Doc): Promise<PostingLine[]> {
  const fyo = doc.fyo;
  const posting = (await (
    doc as unknown as {
      getPosting(): Promise<{
        entries: {
          account?: string;
          party?: string;
          debit?: unknown;
          credit?: unknown;
          costCenter?: string | null;
          project?: string | null;
          donorRestriction?: string | null;
        }[];
      } | null>;
    }
  ).getPosting()) ?? { entries: [] };
  const d = decimalsOf(fyo);
  const rows = new Map<
    string,
    {
      account: string;
      party: string | null;
      costCenter: string | null;
      project: string | null;
      donorRestriction: string | null;
      debit: Units;
      credit: Units;
    }
  >();
  const units = (v: unknown) =>
    parseUnits(
      fyo
        .pesa((isPesa(v) ? v.store : (v as string | number | undefined)) ?? 0)
        .round(d)
    ) ?? ZERO;
  for (const e of posting.entries) {
    const account = String(e.account ?? '');
    const party = e.party ? String(e.party) : null;
    // #42 P4: the row's dimensions (P2 sets them on income and expense
    // rows only), each only when set.
    const costCenter = e.costCenter ? String(e.costCenter) : null;
    const project = e.project ? String(e.project) : null;
    // #90: the row's donor restriction, only when set.
    const donorRestriction = e.donorRestriction
      ? String(e.donorRestriction)
      : null;
    const key = lineKey({
      account,
      party,
      costCenter,
      project,
      donorRestriction,
    });
    const r = rows.get(key) ?? {
      account,
      party,
      costCenter,
      project,
      donorRestriction,
      debit: ZERO,
      credit: ZERO,
    };
    r.debit += units(e.debit);
    r.credit += units(e.credit);
    rows.set(key, r);
  }
  return sortLines(
    [...rows.values()]
      .filter((r) => r.debit !== ZERO || r.credit !== ZERO)
      .map((r) => ({
        account: r.account,
        party: r.party,
        debit: formatUnits(r.debit),
        credit: formatUnits(r.credit),
        ...(r.costCenter ? { costCenter: r.costCenter } : {}),
        ...(r.project ? { project: r.project } : {}),
        ...(r.donorRestriction ? { donorRestriction: r.donorRestriction } : {}),
      }))
  );
}

/**
 * The first line (by account, party and, #42 P4, dimensions) where `now`
 * differs from `approved`, or null when they are equal. An approved
 * posting stored without dimensions (before #42 P4) is compared with `now`
 * summed back without them.
 */
export function postingDifference(
  approved: PostingLine[],
  current: PostingLine[],
  format: (amount: string) => string = (a) => a
): {
  account: string;
  party: string | null;
  costCenter?: string;
  project?: string;
  donorRestriction?: string;
  approved: string;
  now: string;
  moved?: MoneyMoved;
  vatInCost?: VatMoved;
  vatDeducted?: VatMoved;
  discountMoved?: DiscountMoved;
  vatOnGoods?: VatOnGoods;
} | null {
  const now = hasDimensions(approved) ? current : withoutDimensions(current);
  const key = lineKey;
  const a = new Map(approved.map((l) => [key(l), l]));
  const b = new Map(now.map((l) => [key(l), l]));
  const side = (l?: PostingLine) =>
    !l
      ? 'nothing'
      : u(l.debit) !== ZERO && u(l.credit) !== ZERO
      ? `Dr ${format(l.debit)} / Cr ${format(l.credit)}`
      : u(l.debit) !== ZERO
      ? `Dr ${format(l.debit)}`
      : `Cr ${format(l.credit)}`;
  for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const x = a.get(k);
    const y = b.get(k);
    if (x && y && x.debit === y.debit && x.credit === y.credit) continue;
    const l = (x ?? y)!;
    return {
      account: l.account,
      party: l.party,
      ...(l.costCenter ? { costCenter: l.costCenter } : {}),
      ...(l.project ? { project: l.project } : {}),
      ...(l.donorRestriction ? { donorRestriction: l.donorRestriction } : {}),
      approved: side(x),
      now: side(y),
      ...moneyMovedOnly(approved, now, format),
      ...vatMovedOnly(approved, now, format),
      ...vatDeductedOnly(approved, now, format),
      ...discountMovedOnly(approved, now, format),
      ...vatOnGoodsOnly(approved, now, format),
    };
  }
  return null;
}

/** Debit less credit over lines, exactly. */
const apart = (lines: { debit?: unknown; credit?: unknown }[]) =>
  lines.reduce((a, l) => a + u(l.debit) - u(l.credit), ZERO);

/**
 * Issue 263 (the lead's terms of 2026-12-22): how far apart (debit less
 * credit) a payment's signed rows are, when that is proved to be rounding
 * and nothing else; null otherwise, or when anything can't be read.
 *
 * A payment with a write-off, on an invoice that owes a fraction of the
 * currency's smallest unit, posts exact rows that balance; the signed rows
 * are rounded one by one, so they can be a unit apart (Dr 999,999.5 and
 * Dr 1 against Cr 1,000,000.5 read 1,000,000 and 1 against 1,000,000).
 * So can those of a payment that pays 1,000,000.5 by 1,000,001 (issue 420).
 * Proved from what the payment posts now: its exact rows balance to zero,
 * and rounded they are the signed rows, each one. Beside the approval, not
 * in it: nothing signed, no hash and no check of the gate reads this.
 */
export async function roundedApart(
  fyo: Doc['fyo'],
  item: { schemaName: string; name: string; posting?: PostingLine[] | null }
): Promise<Units | null> {
  if (item.schemaName !== 'Payment' || !item.posting) return null;
  const off = apart(item.posting);
  if (off === ZERO) return null;
  try {
    const doc = await fyo.doc.getDoc('Payment', item.name, {
      skipDocumentCache: true,
    });
    const some = (v: unknown) => isPesa(v) && !v.isZero();
    if (!some(doc.writeoff) && !some(doc.roundOff)) return null;
    const exact = await (
      doc as unknown as {
        getPosting(): Promise<{
          entries: { debit?: unknown; credit?: unknown }[];
        } | null>;
      }
    ).getPosting();
    if (!exact?.entries.length) return null;
    const stored = (v: unknown) => (isPesa(v) ? v.store : v ?? '0');
    const total = exact.entries.map((e) => ({
      debit: stored(e.debit),
      credit: stored(e.credit),
    }));
    if (
      total.some(
        (e) => parseUnits(e.debit) === null || parseUnits(e.credit) === null
      ) ||
      apart(total) !== ZERO
    )
      return null;
    return postingDifference(item.posting, await postingOf(doc)) ? null : off;
  } catch {
    return null;
  }
}

/**
 * Issue 263: a payment with a write-off, approved while Pacioli put its
 * whole amount through the cash account and the write-off back out of it.
 */
export interface MoneyMoved {
  account: string;
  /** Money in (a receipt) or out. */
  way: 'in' | 'out';
  /** As approved: the whole amount, and the write-off back. */
  whole: string;
  back: string;
  /** What moved, posted once; null when nothing did (written off in full). */
  now: string | null;
}

/**
 * The only thing that changed is that the money now moves once: with one
 * line's two sides netted, every approved line is the line posted now. A
 * changed write-off account or tax row beside it fails this, and keeps the
 * general words.
 */
function moneyMovedOnly(
  approved: PostingLine[],
  now: PostingLine[],
  format: (amount: string) => string
): { moved?: MoneyMoved } {
  const both = approved.filter(
    (l) => u(l.debit) !== ZERO && u(l.credit) !== ZERO
  );
  const after = new Map(now.map((l) => [lineKey(l), l]));
  const line = both.find((l) => {
    const n = after.get(lineKey(l));
    return !n || u(n.debit) === ZERO || u(n.credit) === ZERO;
  });
  if (!line) return {};
  const net = u(line.debit) - u(line.credit);
  const rest = approved.filter((l) => l !== line);
  const same = rest.every((l) => {
    const n = after.get(lineKey(l));
    return n && u(n.debit) === u(l.debit) && u(n.credit) === u(l.credit);
  });
  const n = after.get(lineKey(line));
  const netted = n ? u(n.debit) - u(n.credit) === net : net === ZERO;
  if (!same || !netted || after.size !== rest.length + (n ? 1 : 0)) return {};
  // Written off in full, both sides are equal: which came first isn't
  // known, and nothing is said of it.
  const way = net < ZERO ? 'out' : 'in';
  const [whole, back] =
    way === 'in' ? [line.debit, line.credit] : [line.credit, line.debit];
  return {
    moved: {
      account: line.account,
      way,
      whole: format(whole),
      back: format(back),
      now: n ? format(way === 'in' ? n.debit : n.credit) : null,
    },
  };
}

/** A batch item's state when that is all that changed (batches.ts). */
export const MONEY_MOVED = 'posts only the money that moved';

/** Why, for the person deciding or posting: `asked` "approved" or "requested". */
export function moneyMovedWords(
  m: MoneyMoved,
  asked: 'approved' | 'requested'
): string {
  const was = !m.now
    ? `${m.whole} in and out of ${m.account}`
    : m.way === 'in'
    ? `${m.whole} into ${m.account} and ${m.back} back out`
    : `${m.whole} out of ${m.account} and ${m.back} back in`;
  const is = m.now
    ? `it now posts ${m.now} ${m.way}, once`
    : `no money moved, so it now posts nothing on ${m.account}`;
  return `Pacioli now posts only the money that moved. It was ${asked} as ${was}; ${is}. The balance, the debt settled and the write-off are the same.`;
}

/**
 * Issue 287: a purchase invoice asked for while Pacioli put VAT the company
 * can't deduct on 133.
 */
export interface VatMoved {
  /** The account under 133, and what it was to take. */
  account: string;
  amount: string;
}

/**
 * The VAT left 133 and what is owed is the same. Told by the account's number
 * in its name; one named without it keeps the general words.
 */
function vatMovedOnly(
  approved: PostingLine[],
  now: PostingLine[],
  format: (amount: string) => string
): { vatInCost?: VatMoved } {
  const input = (l: PostingLine) => /^133\d*\b/.test(l.account);
  const vat = approved.filter(input);
  if (vat.length !== 1 || u(vat[0].debit) <= ZERO || now.some(input)) return {};
  // What is owed is a bill's largest credit: its total.
  const owed = (lines: PostingLine[]) => {
    const top = lines.reduce((a, l) => (u(l.credit) > u(a.credit) ? l : a));
    return `${lineKey(top)} ${String(u(top.credit))}`;
  };
  if (!now.length || owed(approved) !== owed(now)) return {};
  return {
    vatInCost: { account: vat[0].account, amount: format(vat[0].debit) },
  };
}

/**
 * The other way round (part 2b): it was in the cost, and goes to 133, since
 * the owner saved the deduction method.
 */
function vatDeductedOnly(
  approved: PostingLine[],
  now: PostingLine[],
  format: (amount: string) => string
): { vatDeducted?: VatMoved } {
  const { vatInCost } = vatMovedOnly(now, approved, format);
  return vatInCost ? { vatDeducted: vatInCost } : {};
}

/**
 * Issue 302: a purchase invoice asked for while the discount on goods that had
 * left their warehouse came off the cost of goods sold, all of it.
 */
export interface DiscountMoved {
  /** The cost of goods sold, and what of the discount no longer comes off it. */
  account: string;
  amount: string;
  /** Where that comes off now. */
  to: string[];
}

/**
 * A debit note lowers what is owed; a bill raises it. When a note of the same
 * bill posted first, the rounding of the next one can change (noteCents.ts):
 * no discount, no VAT and no update moved it, and returnsMoved.ts says why.
 */
const isNote = (approved: PostingLine[]) =>
  apart(approved.filter((l) => /^331\d*\b/.test(l.account))) > ZERO;

/**
 * Less comes off 632, that much more comes off other accounts, and no other
 * line changed. Told by the account's number in its name, as the VAT is. Only
 * where the approved posting had a discount on 632: when goods were sold since,
 * a bill's VAT that isn't deducted goes there and off the stock, which is the
 * same change (issue 346).
 */
function discountMovedOnly(
  approved: PostingLine[],
  now: PostingLine[],
  format: (amount: string) => string
): { discountMoved?: DiscountMoved } {
  const less = new Map<string, Units>();
  for (const [lines, sign] of [
    [approved, 1n],
    [now, -1n],
  ] as const)
    for (const l of lines)
      less.set(
        l.account,
        (less.get(l.account) ?? ZERO) + sign * (u(l.credit) - u(l.debit))
      );
  const changed = [...less].filter(([, v]) => v !== ZERO);
  const from = changed.filter(([a]) => /^632\d*\b/.test(a));
  const offIt = (account: string) =>
    approved.reduce(
      (n, l) => (l.account === account ? n + u(l.credit) - u(l.debit) : n),
      ZERO
    );
  const to = changed.filter(([a]) => !/^632\d*\b/.test(a));
  if (
    isNote(approved) ||
    from.length !== 1 ||
    !to.length ||
    from[0][1] <= ZERO ||
    offIt(from[0][0]) < from[0][1] ||
    to.some(([, v]) => v >= ZERO) ||
    changed.reduce((a, [, v]) => a + v, ZERO) !== ZERO
  )
    return {};
  return {
    discountMoved: {
      account: from[0][0],
      amount: format(formatUnits(from[0][1])),
      to: to.map(([a]) => a).sort(),
    },
  };
}

/**
 * Issue 355: a bill asked for while the VAT of one for only some of a
 * receipt's prices stayed on goods received, not yet invoiced.
 */
export interface VatOnGoods {
  /** 3389, and what no longer stays there. */
  account: string;
  amount: string;
  /** Where it goes now: the stock, and the cost of goods that are gone. */
  to: string[];
}

/** 3389 gets less, other accounts that much more, and no other line changed. */
function vatOnGoodsOnly(
  approved: PostingLine[],
  now: PostingLine[],
  format: (amount: string) => string
): { vatOnGoods?: VatOnGoods } {
  const more = new Map<string, Units>();
  for (const [lines, sign] of [
    [approved, -1n],
    [now, 1n],
  ] as const)
    for (const l of lines)
      more.set(
        l.account,
        (more.get(l.account) ?? ZERO) + sign * (u(l.debit) - u(l.credit))
      );
  const changed = [...more].filter(([, v]) => v !== ZERO);
  const isOpenGoods = ([account]: [string, Units]) => /^3389\b/.test(account);
  const from = changed.filter(isOpenGoods);
  const to = changed.filter((x) => !isOpenGoods(x));
  if (
    isNote(approved) ||
    from.length !== 1 ||
    !to.length ||
    to.some(([, v]) => v <= ZERO) ||
    changed.reduce((a, [, v]) => a + v, ZERO) !== ZERO
  )
    return {};
  return {
    vatOnGoods: {
      account: from[0][0],
      amount: format(formatUnits(-from[0][1])),
      to: to.map(([a]) => a).sort(),
    },
  };
}

/** A batch item's state when that is what changed (batches.ts). */
export const VAT_ON_GOODS = 'puts its VAT on the goods it is for';

/** Why, for the person deciding or posting. */
export function vatOnGoodsWords(
  v: VatOnGoods,
  asked: 'approved' | 'requested'
): string {
  return `Pacioli now puts VAT that can't be deducted in the cost of the goods also when a bill is for only some of a receipt's prices, or also has goods that are still to come. It was ${asked} with ${
    v.amount
  } more on ${v.account}; that now goes to ${v.to.join(
    ' and '
  )}. What is owed to the supplier is the same.`;
}

/** A batch item's state when that is what changed (batches.ts). */
export const DISCOUNT_MOVED = 'takes its discount off where the goods went';

/** Why, for the person deciding or posting. */
export function discountMovedWords(
  m: DiscountMoved,
  asked: 'approved' | 'requested'
): string {
  return `Pacioli now takes a supplier's discount off where the goods went. It was ${asked} with ${
    m.amount
  } off ${m.account}; that now comes off ${m.to.join(
    ' and '
  )}. What is owed to the supplier is the same.`;
}

/** A batch item's state when that is what changed (batches.ts). */
export const VAT_IN_COST = "posts VAT that can't be deducted in the cost";

/** Why, for the person deciding or posting. */
export function vatMovedWords(
  v: VatMoved,
  asked: 'approved' | 'requested'
): string {
  return `VAT this company can't deduct goes into the cost. Since then, Pacioli was updated, or the VAT method or tax group in Settings was changed, or the owner gave an account its number for VAT. It was ${asked} with ${v.amount} on ${v.account}; that now goes into the cost of what was bought. What is owed to the supplier is the same.`;
}

/** A batch item's state when that is what changed (batches.ts). */
export const VAT_DEDUCTED = 'posts its VAT to be deducted';

/** Why, for the person deciding or posting. */
export function vatDeductedWords(
  v: VatMoved,
  asked: 'approved' | 'requested'
): string {
  return `Either the company can now deduct this bill's VAT, as the VAT method or tax group in Settings was changed since, or the owner took back an account's number for VAT. It was ${asked} with the VAT in the cost; ${v.amount} now goes to ${v.account}. What is owed to the supplier is the same.`;
}

/**
 * The words of a change Pacioli made itself, or the owner made in Settings, by
 * document; else null.
 */
export function ownChangeWords(
  schemaName: string,
  d: Pick<
    PostingDifference,
    'moved' | 'vatInCost' | 'vatDeducted' | 'discountMoved' | 'vatOnGoods'
  >,
  asked: 'approved' | 'requested'
): string | null {
  if (d.moved && schemaName === 'Payment')
    return moneyMovedWords(d.moved, asked);
  if (d.vatInCost && schemaName === 'PurchaseInvoice')
    return vatMovedWords(d.vatInCost, asked);
  if (d.vatDeducted && schemaName === 'PurchaseInvoice')
    return vatDeductedWords(d.vatDeducted, asked);
  if (d.discountMoved && schemaName === 'PurchaseInvoice')
    return discountMovedWords(d.discountMoved, asked);
  if (d.vatOnGoods && schemaName === 'PurchaseInvoice')
    return vatOnGoodsWords(d.vatOnGoods, asked);
  return null;
}

/** Beside another reason why it has to be asked again: the money moved too. */
export function alsoMovedWords(
  schemaName: string,
  d: PostingDifference | null,
  asked: 'approved' | 'requested'
): string {
  if (!d) return '';
  const own = ownChangeWords(schemaName, d, asked);
  return own
    ? ` It also posts differently. ${own}`
    : ` It also posts differently: ${lineLabel(d)} ${d.approved} ${asked}, ${
        d.now
      } now.`;
}

/** A stored posting (JSON text); null when absent or not a list. */
export function parsePosting(value: unknown): PostingLine[] | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value as string) as unknown;
    return Array.isArray(parsed) ? (parsed as PostingLine[]) : null;
  } catch {
    return null;
  }
}

export type PostingDifference = NonNullable<
  ReturnType<typeof postingDifference>
>;

/**
 * The one APPROVAL_STALE for a document that posts differently than
 * approved, in a batch or by a single approval: it names the first
 * differing account, approved vs now, and what to do.
 */
export function postsDifferentlyError(args: {
  schemaName: string;
  name: string;
  /** A single approval (`APR-…`) or the batches (`APB-…`) it differs from. */
  approvalId?: string;
  batchIds?: string[];
  difference: PostingDifference;
  /** The till session, when the document is one of its drafts. */
  till?: string | null;
  /** Issue 273: what changed since, when Pacioli knows (returnsMoved.ts). */
  because?: string;
}): AgentToolError {
  const d = args.difference;
  const where = args.approvalId
    ? `approval ${args.approvalId}`
    : `batch ${(args.batchIds ?? [])[0]}`;
  const again = args.till
    ? `the cashier requests till session ${args.till}'s batch again (closing): a new request takes fresh previews.`
    : args.approvalId
    ? 'request approval again: a new request takes a fresh preview.'
    : 'request the batch again: a new request takes fresh previews.';
  const details = {
    field: 'name',
    schemaName: args.schemaName,
    documentName: args.name,
    ...(args.approvalId
      ? { approvalId: args.approvalId }
      : { batchIds: args.batchIds ?? [] }),
    difference: d,
  };
  const own = ownChangeWords(args.schemaName, d, 'approved');
  if (own)
    return new AgentToolError(
      'APPROVAL_STALE',
      `${args.schemaName} ${
        args.name
      } posts differently than approved in ${where}. ${own} ${
        args.approvalId
          ? `Nothing was posted; ${again}`
          : `This ${
              args.schemaName === 'Payment' ? 'payment' : 'bill'
            } wasn't posted; what the batch posted before it stays posted; ${
              args.till
                ? again
                : 'request a new batch of the documents not posted yet: a new request takes fresh previews.'
            }`
      }`,
      details
    );
  return new AgentToolError(
    'APPROVAL_STALE',
    `${args.schemaName} ${
      args.name
    } posts differently than approved in ${where}: ${lineLabel(d)} ${
      d.approved
    } approved, ${d.now} now.${
      args.because ||
      ' Something it depends on changed after the request (a stock entry posted before it, master data, or an update of Pacioli).'
    } Nothing was posted; ${again}`,
    details
  );
}

/** Issue 215: a draft under review that posting would refuse now, and why. */
export interface CantPost {
  schemaName: string;
  name: string;
  /** The core's words. */
  message: string;
  /** A return: what it returns against, to name it so. */
  returnAgainst?: string;
  /** Issue 254: an invoice's (invoicePostable.ts); absent for goods. */
  code?: string;
  /** DISCOUNT_ACCOUNT_MISSING: the discount, formatted. */
  discount?: string;
}

/**
 * Issue 215: for pages that show a request: what `fn` gives, or the core's
 * words when a rule of the books refuses it now (goods to send back that
 * were sold meanwhile). Any other error is thrown. Only to show: the
 * request, the decision, the gate and posting ask the core itself, and are
 * refused.
 */
export async function orRefusal<T>(
  fn: () => Promise<T>
): Promise<{ value: T; refusal: null } | { value: null; refusal: string }> {
  try {
    return { value: await fn(), refusal: null };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { value: null, refusal: error.message };
  }
}

/** The posting settings a document can need and a company can lack. */
const POSTING_SETTINGS = [
  { field: 'writeOffAccount', label: 'Write Off Account' },
  { field: 'roundOffAccount', label: 'Round Off Account' },
] as const;

/**
 * Lead r14 (verifier-2 r41 note 2): `postingOf` at a request (a single
 * approval or a batch). A posting setting the document needs and the
 * company lacks (the write-off account for a payment with a write-off, the
 * round-off account) is refused as VALIDATION_ERROR with `field` and the
 * setting named, not the core's NOT_FOUND with no field. Every other error
 * is the core's, unchanged. The gate keeps calling `postingOf`.
 */
export async function requestPostingOf(doc: Doc): Promise<PostingLine[]> {
  try {
    return await postingOf(doc);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    const text = `${error.name} ${error.message}`;
    const settings = doc.fyo.singles.AccountingSettings as
      | Record<string, unknown>
      | undefined;
    const missing = POSTING_SETTINGS.find(
      (s) => text.includes(s.label) && !settings?.[s.field]
    );
    if (!missing) throw error;
    throw fieldError(
      missing.field,
      `${doc.schemaName} ${String(doc.name)} needs the ${
        missing.label
      } to post, and it is not set (Accounting Settings → ${
        missing.label
      }). Set it, then request again. Nothing was requested.`,
      'VALIDATION_ERROR',
      {
        setting: `AccountingSettings.${missing.field}`,
        schemaName: doc.schemaName,
        documentName: doc.name,
      }
    );
  }
}
