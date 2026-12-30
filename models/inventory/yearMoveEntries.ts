/**
 * Issue 301: the journal entries that move a bill's part for goods that left
 * in a later year (yearMove.ts). They are a set: the first on the document's
 * day, and one on the first day such goods left in each later year. Each is
 * worked out again when it posts, and refused if it no longer matches. They
 * post together or not at all (`postingYearMove`): alone, the second finds
 * nothing to change back, and the first leaves its year without the other.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { GoneGoodsAmount } from './goneGoods';
import { removeDiscountStock } from './receiptDiscount';
import { parseLots, sourceOf } from './valuation';
import type { YearMark } from './valuation';
import { YearMovePart, yearMovePlan, YearMovePlan } from './yearMove';

/** The tool that drafts them. */
export const LATE_BILL_TOOL = 'draft_late_bill_entries';

/** JournalEntry: the bill or debit note whose part the entry moves. */
export const YEAR_MOVE_OF = 'yearMoveOf';
/** On an entry of a later year: the first entry, which it follows. */
export const YEAR_MOVE_AFTER = 'yearMoveAfter';

export type YearMoveRefusal =
  | 'YEAR_MOVE_NOT_POSTED'
  | 'YEAR_MOVE_NOTHING'
  | 'YEAR_MOVE_EXISTS'
  | 'YEAR_MOVE_TOGETHER'
  | 'YEAR_MOVE_STALE'
  | 'YEAR_MOVE_OLDER_VERSION'
  | 'YEAR_MOVE_STANDS';

export class YearMoveError extends ValidationError {
  code: YearMoveRefusal;
  constructor(
    code: YearMoveRefusal,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'YearMoveError';
    this.code = code;
    this.more = { code, ...more };
  }
}

const dayOf = (v: unknown) => calendarDateString(v) ?? String(v).slice(0, 10);

export interface YearMoveLine {
  account: string;
  debit?: Money;
  credit?: Money;
  costCenter?: string | null;
  project?: string | null;
}

/** One entry of the set. */
export interface YearMoveEntry {
  part: YearMark['part'];
  date: string;
  parts: YearMovePart[];
  lines: YearMoveLine[];
  /** What it moves: below zero for a discount. */
  amount: Money;
}

/** The first entry puts the part on the stock, a later one takes it off. */
function linesOf(
  fyo: Fyo,
  parts: YearMovePart[],
  part: YearMark['part']
): YearMoveLine[] {
  const stock = String(fyo.singles.InventorySettings?.stockInHand ?? '');
  const sums = new Map<
    string,
    { to: Omit<YearMoveLine, 'debit' | 'credit'>; amount: Money }
  >();
  const add = (to: Omit<YearMoveLine, 'debit' | 'credit'>, amount: Money) => {
    const key = JSON.stringify([
      to.account,
      to.costCenter || null,
      to.project || null,
    ]);
    const at = sums.get(key) ?? { to, amount: fyo.pesa(0) };
    at.amount = at.amount.add(amount);
    sums.set(key, at);
  };
  for (const p of parts) {
    const onStock = part === 'first' ? p.amount : p.amount.neg();
    add({ account: stock }, onStock);
    add(p.to, onStock.neg());
  }
  return [...sums.values()]
    .filter((x) => !x.amount.isZero())
    .map(
      ({ to, amount }): YearMoveLine =>
        amount.isPositive()
          ? { ...to, debit: amount }
          : { ...to, credit: amount.abs() }
    )
    .sort((a, b) => Number(!a.debit) - Number(!b.debit));
}

/** The set for a plan: the first entry, then one per later year. */
export function yearMoveEntries(fyo: Fyo, plan: YearMovePlan): YearMoveEntry[] {
  const years = plan.years.filter(
    (y) => linesOf(fyo, y.parts, 'second').length
  );
  const entry = (
    part: YearMark['part'],
    date: string,
    parts: YearMovePart[]
  ): YearMoveEntry => ({
    part,
    date,
    parts,
    lines: linesOf(fyo, parts, part),
    amount: parts.reduce((a, p) => a.add(p.amount), fyo.pesa(0)),
  });
  if (!years.length) return [];
  return [
    entry(
      'first',
      plan.date,
      years.flatMap((y) => y.parts)
    ),
    ...years.map((y) => entry('second', y.date, y.parts)),
  ];
}

export interface LiveYearMove {
  name: string;
  of: string;
  date: string;
  submitted: boolean;
  /** The first entry's name, on a later one. */
  after: string | null;
}

/** The entries of `document`'s set that aren't cancelled, the first first. */
export async function liveYearMoves(
  fyo: Fyo,
  document: string
): Promise<LiveYearMove[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled', YEAR_MOVE_AFTER],
    filters: { [YEAR_MOVE_OF]: document },
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => !r.cancelled)
    .map((r) => ({
      name: String(r.name),
      of: document,
      date: dayOf(r.date),
      submitted: !!r.submitted,
      after: (r[YEAR_MOVE_AFTER] as string) || null,
    }))
    .sort(
      (a, b) =>
        Number(!!a.after) - Number(!!b.after) ||
        (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
        (a.name < b.name ? -1 : 1)
    );
}

const named = (xs: LiveYearMove[]) =>
  xs.map((x) => `${x.name} (${x.submitted ? 'posted' : 'a draft'})`).join(', ');

interface Together {
  names: Set<string>;
  /** Asking for approval tries each alone: nothing before it has posted. */
  rehearsal: boolean;
}
const together = new WeakMap<Fyo, Together>();

async function within<T>(
  fyo: Fyo,
  value: Together,
  fn: () => Promise<T>
): Promise<T> {
  const before = together.get(fyo);
  together.set(fyo, value);
  try {
    return await fn();
  } finally {
    if (before) together.set(fyo, before);
    else together.delete(fyo);
  }
}

/**
 * Posts the entries `names` with `post`, in one transaction: if it throws, or
 * leaves one of them unposted, none of them is.
 */
export async function postingYearMove<T>(
  fyo: Fyo,
  names: string[],
  post: () => Promise<T>
): Promise<T> {
  return await within(
    fyo,
    { names: new Set(names), rehearsal: false },
    async () =>
      await withDbTransaction(fyo, async () => {
        const out = await post();
        const posted = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['name'],
          filters: { name: ['in', names], submitted: true, cancelled: false },
        })) as unknown[];
        if (posted.length !== new Set(names).size)
          throw new YearMoveError(
            'YEAR_MOVE_TOGETHER',
            `${names.join(', ')} post together, and not all of them did. ` +
              'None was posted.',
            { entries: names }
          );
        return out;
      })
  );
}

/** Tries entries of a set one by one, as members of `names`. Posts nothing. */
export const rehearsingYearMove = <T>(
  fyo: Fyo,
  names: string[],
  fn: () => Promise<T>
): Promise<T> => within(fyo, { names: new Set(names), rehearsal: true }, fn);

const keyOf = (l: {
  account?: unknown;
  costCenter?: unknown;
  project?: unknown;
}) =>
  JSON.stringify([
    String(l.account ?? ''),
    String(l.costCenter ?? ''),
    String(l.project ?? ''),
  ]);

/** Whether the entry's rows are the plan's, account by account. */
function sameLines(fyo: Fyo, doc: Doc, lines: YearMoveLine[]): boolean {
  const net = (
    rows: {
      account?: unknown;
      costCenter?: unknown;
      project?: unknown;
      debit?: unknown;
      credit?: unknown;
    }[]
  ) => {
    const out = new Map<string, Money>();
    for (const r of rows)
      out.set(
        keyOf(r),
        (out.get(keyOf(r)) ?? fyo.pesa(0))
          .add(fyo.pesa(String(r.debit ?? 0)))
          .sub(fyo.pesa(String(r.credit ?? 0)))
      );
    for (const [k, v] of out) if (v.isZero()) out.delete(k);
    return out;
  };
  const want = net(lines);
  const have = net(
    ((doc.get('accounts') as Doc[] | undefined) ?? []).map((r) => ({
      account: r.account,
      costCenter: r.costCenter,
      project: r.project,
      debit: r.debit,
      credit: r.credit,
    }))
  );
  return (
    want.size === have.size &&
    [...want].every(([k, v]) => have.get(k)?.eq(v) ?? false)
  );
}

/** The document's receipt: its own, or for a debit note its bill's. */
async function receiptOfDocument(
  fyo: Fyo,
  document: string
): Promise<string | null> {
  const read = async (name: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['backReference', 'returnAgainst', 'submitted', 'cancelled'],
        filters: { name },
      })) as Record<string, unknown>[]
    )[0];
  const row = await read(document);
  if (!row?.submitted || row.cancelled) return null;
  const bill = row.returnAgainst ? await read(String(row.returnAgainst)) : row;
  return (bill?.backReference as string) || null;
}

/** What a posted bill or debit note has to move, or null: nothing. */
export async function yearMoveOf(
  fyo: Fyo,
  document: string
): Promise<YearMovePlan | null> {
  const receipt = await receiptOfDocument(fyo, document);
  return receipt ? await yearMovePlan(fyo, receipt, document) : null;
}

const plans = new WeakMap<Doc, YearMoveEntry>();

/** JournalEntry.validate, while a draft: one set per document. */
export async function assertOneYearMove(doc: Doc): Promise<void> {
  const of = doc.get(YEAR_MOVE_OF) as string | undefined;
  if (!of) return;
  const after = (doc.get(YEAR_MOVE_AFTER) as string | undefined) || null;
  const live = (await liveYearMoves(doc.fyo, of)).filter(
    (x) => x.name !== String(doc.name)
  );
  const date = dayOf(doc.get('date'));
  const other = after
    ? live.filter((x) => x.after && (x.after !== after || x.date === date))
    : live.filter((x) => x.after !== String(doc.name));
  if (other.length)
    throw new YearMoveError(
      'YEAR_MOVE_EXISTS',
      `${of}'s part for goods that left in a later year is moved by ` +
        `${named(other)} already. ${
          other.some((x) => !x.submitted)
            ? 'Post or discard those drafts'
            : 'Cancel those first to draft them again'
        }.`,
      { entries: other.map((x) => x.name) }
    );
  if (after && !live.some((x) => x.name === after && !x.after))
    throw new YearMoveError(
      'YEAR_MOVE_TOGETHER',
      `${String(doc.name)} follows ${after}, which isn't there any more. ` +
        'Discard it and draft both again.',
      { entries: [after] }
    );
}

/**
 * JournalEntry.beforeSubmit: only with the rest of its set, and only for what
 * the document has to move now.
 */
export async function assertYearMoveCurrent(doc: Doc): Promise<void> {
  const of = doc.get(YEAR_MOVE_OF) as string | undefined;
  if (!of) return;
  const { fyo } = doc;
  const name = String(doc.name);
  const after = (doc.get(YEAR_MOVE_AFTER) as string | undefined) || null;
  const set = await liveYearMoves(fyo, of);
  const older = await yearMovesWithoutStock(
    fyo,
    set.filter((x) => x.submitted && x.name !== name).map((x) => x.name)
  );
  if (older.length)
    throw new YearMoveError(
      'YEAR_MOVE_OLDER_VERSION',
      `${name} can't be posted: it belongs with ${older.join(
        ', '
      )}, which an ` +
        `older version of Pacioli posted for ${of} without changing the value ` +
        `of the goods. Cancel ${older.join(', ')}, discard ${name}, then ` +
        'have the entries drafted again.',
      { entries: older }
    );
  const plan = await yearMoveOf(fyo, of);
  const entries = plan ? yearMoveEntries(fyo, plan) : [];
  const date = dayOf(doc.get('date'));
  const mine = entries.find(
    (e) => e.part === (after ? 'second' : 'first') && e.date === date
  );
  if (
    !mine ||
    !sameLines(fyo, doc, mine.lines) ||
    set.length !== entries.length
  )
    throw new YearMoveError(
      'YEAR_MOVE_STALE',
      `${name} no longer matches what ${of} has to move to a later year. ` +
        'Nothing was posted. Discard the drafts of the set and draft them again.',
      { entries: set.map((x) => x.name) }
    );
  const now = together.get(fyo);
  const missing = set.filter((x) => !now?.names.has(x.name));
  const first = after ? set.find((x) => x.name === after) : null;
  if (missing.length || (after && !now?.rehearsal && !first?.submitted))
    throw new YearMoveError(
      'YEAR_MOVE_TOGETHER',
      `${set.map((x) => x.name).join(' and ')} belong together: they move ` +
        `a part of ${of} from one year to the next. Ask for approval of all ` +
        'of them in one batch. They then post together, or none does.',
      { entries: set.map((x) => x.name) }
    );
  plans.set(doc, mine);
}

/** JournalEntry.afterSubmit: the value-only stock entries, unit by unit. */
export async function writeYearMoveStock(doc: Doc): Promise<void> {
  const entry = plans.get(doc);
  plans.delete(doc);
  if (!entry) return;
  const of = doc.get(YEAR_MOVE_OF) as string;
  const move = (doc.get(YEAR_MOVE_AFTER) as string) || String(doc.name);
  // In their order in the lot, so that the later entry finds the same ones.
  const parts = [...entry.parts].sort((a, b) => a.after - b.after);
  for (const p of parts) {
    const year: YearMark = {
      move,
      of,
      part: entry.part,
      left: p.leftOn,
      ...(entry.part === 'first' ? { after: p.after } : {}),
    };
    await doc.fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: p.item,
        location: p.location,
        batch: p.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: doc.fyo.pesa(0),
        value: entry.part === 'first' ? p.amount : p.amount.neg(),
        lots: JSON.stringify([{ source: p.lot, quantity: p.units, year }]),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      } as DocValueMap)
      .sync();
  }
}

/** JournalEntry.beforeCancel: a later year's entry goes before the first. */
export async function assertYearMoveCancelOrder(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const of = doc.get(YEAR_MOVE_OF) as string | undefined;
  if (!of || doc.get(YEAR_MOVE_AFTER)) return;
  const later = (await liveYearMoves(doc.fyo, of)).filter(
    (x) =>
      x.after === String(doc.name) &&
      x.submitted &&
      !without?.has(sourceOf(ModelNameEnum.JournalEntry, x.name))
  );
  if (!later.length) return;
  throw new YearMoveError(
    'YEAR_MOVE_STANDS',
    `${String(doc.name)} can't be cancelled while ${named(later)} stands: ` +
      `it changes back what this one changed. Cancel ${later
        .map((x) => x.name)
        .join(', ')} first, then this one.`,
    { entries: later.map((x) => x.name) }
  );
}

/** JournalEntry.beforeDelete: a draft that follows it goes first. */
export async function assertYearMoveDeleteOrder(doc: Doc): Promise<void> {
  const of = doc.get(YEAR_MOVE_OF) as string | undefined;
  if (!of || doc.get(YEAR_MOVE_AFTER)) return;
  const later = (await liveYearMoves(doc.fyo, of)).filter(
    (x) => x.after === String(doc.name)
  );
  if (!later.length) return;
  throw new YearMoveError(
    'YEAR_MOVE_STANDS',
    `${String(doc.name)} can't be discarded while ${named(later)} follows ` +
      `it. Discard ${later.map((x) => x.name).join(', ')} first.`,
    { entries: later.map((x) => x.name) }
  );
}

/** JournalEntry.afterCancel: its stock entries go with it. */
export async function removeYearMoveStock(doc: Doc): Promise<void> {
  if (doc.get(YEAR_MOVE_OF)) await removeDiscountStock(doc);
}

/** PurchaseInvoice.beforeCancel: not while its entries stand. */
export async function assertNoYearMoveStands(
  document: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const live = (
    await liveYearMoves(document.fyo, String(document.name))
  ).filter((x) => !without?.has(sourceOf(ModelNameEnum.JournalEntry, x.name)));
  if (!live.length) return;
  const order = [...live].reverse();
  throw new YearMoveError(
    'YEAR_MOVE_STANDS',
    `${String(document.name)} can't be cancelled while ${named(order)} ` +
      `move${order.length > 1 ? '' : 's'} a part of it to a later year. ` +
      `${
        live.some((x) => x.submitted) ? 'Cancel' : 'Discard'
      } them first, in that order, then cancel it.`,
    { entries: order.map((x) => x.name) }
  );
}

/**
 * For the stock books, beside `goneGoodsAmounts`: what the posted entries of
 * a time took off, or put on, the cost of goods that left in it. The bill's
 * own part is there too, so with all three in the time they add up to it.
 */
export async function yearMoveAmounts(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<GoneGoodsAmount[]> {
  const inTime = (d: string) => d >= fromDate && d <= toDate;
  const entries = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: {
          [YEAR_MOVE_OF]: ['!=', ''],
          submitted: true,
          cancelled: false,
        },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  if (!entries.size) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['date', 'item', 'location', 'value', 'lots', 'referenceName'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', [...entries]],
    },
  })) as Record<string, string>[];
  return rows.flatMap((r) => {
    const left = parseLots(r.lots)?.find((l) => l.year)?.year?.left;
    const date = dayOf(r.date);
    if (!left || !inTime(date) || !inTime(left)) return [];
    return [
      {
        referenceType: ModelNameEnum.JournalEntry as string,
        referenceName: r.referenceName,
        date,
        item: r.item,
        location: r.location,
        leftOn: left,
        amount: fyo.pesa(String(r.value)).neg(),
      },
    ];
  });
}

/** Of these posted entries, those with no stock rows: posted by an older Pacioli. */
export async function yearMovesWithoutStock(
  fyo: Fyo,
  names: string[]
): Promise<string[]> {
  if (!names.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', names],
    },
  })) as { referenceName: string }[];
  const has = new Set(rows.map((r) => r.referenceName));
  return names.filter((n) => !has.has(n));
}

type Links = { of: string; after: string | null; date?: string };

/** The sets the tool drafted, from its calls: an older Pacioli keeps those. */
async function draftedSets(fyo: Fyo): Promise<Map<string, Links>> {
  const calls = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request', 'response'],
    filters: { tool: LATE_BILL_TOOL, status: 'completed' },
  })) as { request?: string | null; response?: string | null }[];
  const out = new Map<string, Links>();
  for (const c of calls) {
    let of: string | undefined;
    let entries: { name: string; date: string }[] | undefined;
    // One record that can't be read doesn't stop the others.
    try {
      of = (JSON.parse(c.request ?? '{}') as { document?: string }).document;
      entries = (
        JSON.parse(c.response ?? '{}') as {
          journalEntries?: { name: string; date: string }[];
        }
      ).journalEntries;
    } catch {
      continue;
    }
    if (!of || !entries?.length) continue;
    for (const [i, j] of entries.entries())
      out.set(j.name, {
        of: of.trim(),
        after: i ? entries[0].name : null,
        date: j.date,
      });
  }
  return out;
}

/**
 * On opening a company: an older Pacioli drops the two links. The stock rows
 * of a posted entry still name both, and the call that drafted a set names its
 * entries: a draft without them would be a plain entry that posts alone, and a
 * second set could be drafted. Returns the entries that got theirs back.
 */
export async function restoreYearMoves(fyo: Fyo): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'lots'],
    filters: { referenceType: ModelNameEnum.JournalEntry },
  })) as { referenceName: string; lots?: string | null }[];
  const links = await draftedSets(fyo);
  for (const r of rows) {
    if (!r.lots?.includes('"year"')) continue;
    for (const l of JSON.parse(r.lots) as { year?: YearMark }[])
      if (l.year?.of)
        links.set(r.referenceName, {
          of: l.year.of,
          after: l.year.move === r.referenceName ? null : l.year.move,
        });
  }
  if (!links.size) return [];
  const empty = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted'],
    filters: { name: ['in', [...links.keys()]], [YEAR_MOVE_OF]: null },
  })) as { name: string; date: string; submitted?: unknown }[];
  if (!empty.length) return [];
  const names = empty
    .filter((r) => {
      const { date } = links.get(r.name)!;
      return !date || date === dayOf(r.date);
    })
    .map((r) => r.name)
    .sort();
  // An entry can't follow one that is gone. And one that an older version
  // posted alone would hold the first draft for good, also once it is
  // cancelled: that draft has to be discarded.
  const firsts = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'submitted'],
        filters: {
          name: ['in', names.flatMap((n) => links.get(n)!.after ?? [])],
        },
      })) as { name: string; submitted?: unknown }[]
    ).map((r) => [r.name, !!r.submitted])
  );
  const booked = new Set(empty.filter((r) => r.submitted).map((r) => r.name));
  const follows = (name: string, first: string) =>
    firsts.has(first) && (firsts.get(first)! || !booked.has(name));
  if (names.length)
    await withDbTransaction(fyo, async () => {
      for (const name of names) {
        const { of, after } = links.get(name)!;
        await fyo.db.update(ModelNameEnum.JournalEntry, {
          name,
          [YEAR_MOVE_OF]: of,
          ...(after && follows(name, after)
            ? { [YEAR_MOVE_AFTER]: after }
            : {}),
        });
      }
    });
  return names;
}

/**
 * On opening a company: an entry that an older Pacioli cancelled left its
 * stock rows, which go with a cancel (`removeYearMoveStock`). Takes them away,
 * so that the stock ties to the ledger again. Returns those entries.
 */
export async function dropCancelledYearMoveStock(fyo: Fyo): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'lots'],
    filters: { referenceType: ModelNameEnum.JournalEntry },
  })) as { referenceName: string; lots?: string | null }[];
  const marked = new Set(
    rows
      .filter((r) => parseLots(r.lots)?.some((l) => l.year))
      .map((r) => r.referenceName)
  );
  if (!marked.size) return [];
  const cancelled = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
      filters: { name: ['in', [...marked]], cancelled: true },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .sort();
  if (cancelled.length)
    await withDbTransaction(fyo, async () => {
      for (const name of cancelled)
        await fyo.db.deleteAll(ModelNameEnum.StockLedgerEntry, {
          referenceType: ModelNameEnum.JournalEntry,
          referenceName: name,
        });
    });
  return cancelled;
}
