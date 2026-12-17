/**
 * Task vn12 (issue 116): the stock an opening holds against the stock
 * received item by item.
 *
 * An opening that holds stock in total and a material receipt of the same
 * stock count it twice: the receipt debits stock in hand and credits the
 * receipt account (3381 in Vietnam) for value the opening already holds.
 * `openingStock` says so, with what is left to take out, and the entry that
 * takes it out is checked again when it posts.
 *
 * Reads only: no posted row is changed here.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { ValidationError } from 'fyo/utils/errors';

const OPENING_ENTRY = 'Opening Entry';

/** The tool whose drafts take an opening's stock out. */
export const OPENING_STOCK_OFFSET_TOOL = 'create_draft_opening_stock_offset';

export interface LiveOpeningEntry {
  name: string;
  /** Its calendar day, YYYY-MM-DD. */
  date: string;
  submitted: boolean;
}

const day = (v: unknown) => calendarDateString(v) ?? String(v).slice(0, 10);

/** Every Opening Entry, draft or posted and not cancelled, by date. */
export async function liveOpeningEntries(
  fyo: Fyo
): Promise<LiveOpeningEntry[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { entryType: OPENING_ENTRY },
    orderBy: ['date', 'name'],
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => !r.cancelled)
    .map((r) => ({
      name: String(r.name),
      date: day(r.date),
      submitted: !!r.submitted,
    }));
}

export interface JournalLine {
  entry: string;
  account: string;
  party: string | null;
  /** Debit less credit. */
  net: Money;
}

/** The lines of journal entries, drafts too (the entries' own rows). */
export async function journalLinesOf(
  fyo: Fyo,
  entries: string[]
): Promise<JournalLine[]> {
  if (!entries.length) return [];
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'party', 'debit', 'credit'],
    filters: { parent: ['in', entries] },
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    entry: String(r.parent),
    account: String(r.account),
    party: r.party ? String(r.party) : null,
    net: fyo.pesa(String(r.debit ?? 0)).sub(String(r.credit ?? 0)),
  }));
}

/**
 * The accounts stock is kept on: type Stock and the stock in hand setting;
 * in Vietnam also 151 to 157, which its charts leave untyped.
 */
async function stockAccounts(
  fyo: Fyo
): Promise<Map<string, { number: string; byItem: boolean }>> {
  const inHand = fyo.singles.InventorySettings?.stockInHand;
  const vn = fyo.singles.SystemSettings?.countryCode === 'vn';
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as Record<string, unknown>[];
  const out = new Map<string, { number: string; byItem: boolean }>();
  for (const r of rows) {
    if (r.isGroup) continue;
    const name = String(r.name);
    const number = String(r.accountNumber ?? '');
    const typed = r.accountType === 'Stock' || name === inHand;
    if (!typed && !(vn && /^15[1-7]/.test(number))) continue;
    // Goods on the way (151), work in progress (154) and goods out on
    // consignment (157) are rarely items on a shelf: not taken out unless
    // the caller names them.
    out.set(name, { number, byItem: typed || /^15[2356]/.test(number) });
  }
  return out;
}

export interface OpeningStock {
  /** The opening's day: the receipts are dated on it. */
  date: string;
  entries: LiveOpeningEntry[];
  /** Per stock account: what the opening holds and what is taken out. */
  accounts: {
    account: string;
    accountNumber: string;
    byItem: boolean;
    opening: Money;
    takenOut: Money;
    /** Of takenOut, what the tool's own entries take. */
    byTool: Money;
    left: Money;
    /** What is taken out and what the opening holds, when the tool's entries
     * no longer fit it. */
    mismatch: { taken: Money; holds: Money } | null;
  }[];
  receiptAccount: string | null;
  /** The material receipts of that day on the receipt account, live. */
  receipts: {
    name: string;
    submitted: boolean;
    value: Money;
    items: { item: string; quantity: number; value: Money }[];
  }[];
  received: Money;
  /** Entries that already take the opening's value out. */
  takenOutBy: { name: string; submitted: boolean; byTool: boolean }[];
  takenOut: Money;
  /**
   * none: the opening holds no stock received item by item, so one total is
   * right; twice: some of it is counted a second time and nothing takes it
   * out; waiting: an entry that does is still a draft, so until it posts the
   * books count it twice; once: taken out, posted; changed: an entry the
   * tool drafted takes out another amount than the opening holds on that
   * account now (it was cancelled, made again or added to since), so the
   * books' stock isn't the items'. An entry made by hand may take out any
   * part and be completed by others, so it is never judged so.
   */
  state: 'none' | 'twice' | 'waiting' | 'once' | 'changed';
  /** Live material receipts on the receipt account of any other day. */
  otherReceipts: { name: string; date: string }[];
  /** The value counted twice (twice), else zero. */
  twice: Money;
  /** Opening value taken out less what was received: what stays on the
   * receipt account (debit positive). */
  difference: Money;
}

/** The live or cancelled entries create_draft_opening_stock_offset drafted. */
async function offsetsMade(fyo: Fyo): Promise<Set<string>> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return new Set();
  const rows = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['referenceName'],
    filters: {
      tool: OPENING_STOCK_OFFSET_TOOL,
      referenceType: ModelNameEnum.JournalEntry,
    },
  })) as { referenceName: string }[];
  return new Set(rows.map((r) => String(r.referenceName)));
}

/**
 * Null when no live Opening Entry holds stock and no entry took any out.
 * `postedOnly`: as the books
 * stand, without the drafts (an entry about to post is still stored as one).
 */
export async function openingStock(
  fyo: Fyo,
  postedOnly = false
): Promise<OpeningStock | null> {
  const counts = (e: { submitted?: unknown }) => !postedOnly || !!e.submitted;
  const zero = fyo.pesa(0);
  const sum = (list: Money[]) => list.reduce((a, m) => a.add(m), zero);
  const openings = (await liveOpeningEntries(fyo)).filter(counts);
  const made = await offsetsMade(fyo);
  if (!openings.length && !made.size) return null;
  const stock = await stockAccounts(fyo);
  const held = (
    await journalLinesOf(
      fyo,
      openings.map((o) => o.name)
    )
  ).filter((l) => stock.has(l.account));
  const entries = openings.filter((o) => held.some((l) => l.entry === o.name));
  const journals = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date', 'entryType', 'submitted', 'cancelled'],
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).filter((e) => !e.cancelled && counts(e) && e.entryType !== OPENING_ENTRY);
  // The opening's day; with none left, the day of what took its stock out.
  const date =
    entries[0]?.date ??
    journals.filter((e) => made.has(String(e.name))).map((e) => day(e.date))[0];
  if (!date) return null;

  const receiptAccount =
    fyo.singles.InventorySettings?.stockReceiptAdjustment || null;
  const movements = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
      fields: ['name', 'date', 'submitted', 'cancelled'],
      filters: { movementType: 'MaterialReceipt' },
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).filter((m) => !m.cancelled && counts(m));
  const rows = movements.length
    ? ((await fyo.db.getAllRaw('StockMovementItem', {
        fields: ['parent', 'item', 'quantity', 'amount', 'account'],
        filters: { parent: ['in', movements.map((m) => String(m.name))] },
        orderBy: 'idx',
        order: 'asc',
      })) as Record<string, unknown>[])
    : [];
  const onReceiptAccount = movements
    .map((m) => {
      const items = rows
        .filter(
          (r) =>
            r.parent === m.name && (!r.account || r.account === receiptAccount)
        )
        .map((r) => ({
          item: String(r.item),
          quantity: Number(r.quantity ?? 0),
          value: fyo.pesa(String(r.amount ?? 0)),
        }));
      return {
        name: String(m.name),
        date: day(m.date),
        submitted: !!m.submitted,
        value: sum(items.map((i) => i.value)),
        items,
      };
    })
    .filter((r) => r.items.length);
  const receipts = onReceiptAccount
    .filter((r) => r.date === date)
    .map(({ name, submitted, value, items }) => ({
      name,
      submitted,
      value,
      items,
    }));
  const received = sum(receipts.map((r) => r.value));

  // What an entry since then already took out: Dr the receipt account, Cr
  // the stock accounts, on the opening's day; or the tool's own, any day, as
  // the opening may have been made again on another one.
  const others = new Map(
    journals
      .filter((e) => day(e.date) === date || made.has(String(e.name)))
      .map((e) => [String(e.name), !!e.submitted] as const)
  );
  const back = await journalLinesOf(fyo, [...others.keys()]);
  const takers = [...others.keys()].filter(
    (name) =>
      made.has(name) ||
      (back.some(
        (l) =>
          l.entry === name && l.account === receiptAccount && l.net.isPositive()
      ) &&
        back.some(
          (l) => l.entry === name && stock.has(l.account) && l.net.isNegative()
        ))
  );
  // Also what the tool took out of an account the opening no longer names.
  const emptied = back.filter(
    (l) => made.has(l.entry) && stock.has(l.account) && l.net.isNegative()
  );
  const openingPosted = new Set(
    entries.filter((e) => e.submitted).map((e) => e.name)
  );
  const accounts = [...new Set([...held, ...emptied].map((l) => l.account))]
    .sort()
    .map((account) => {
      const holds = (wanted: (entry: string) => boolean) =>
        sum(
          held
            .filter((l) => l.account === account && wanted(l.entry))
            .map((l) => l.net)
        );
      const taken = (wanted: (entry: string) => boolean) =>
        sum(
          back
            .filter(
              (l) =>
                takers.includes(l.entry) &&
                l.account === account &&
                wanted(l.entry)
            )
            .map((l) => l.net)
        ).neg();
      const opening = holds(() => true);
      const takenOut = taken(() => true);
      // The tool takes an account out whole. What it posted is held to the
      // posted openings: a second one still a draft changes nothing yet. Its
      // draft may fit the books as posted, or as they will be.
      const isPosted = (entry: string) => !!others.get(entry);
      const posted = taken((e) => made.has(e) && isPosted(e));
      const draft = taken((e) => made.has(e) && !isPosted(e));
      const allPosted = taken(isPosted);
      const postedHolds = holds((e) => openingPosted.has(e));
      const mismatch =
        !posted.isZero() &&
        !posted.eq(postedHolds) &&
        // Part by hand and the rest by the tool is whole too.
        !allPosted.eq(postedHolds)
          ? { taken: allPosted, holds: postedHolds }
          : !draft.isZero() &&
            !opening.eq(takenOut) &&
            !draft.eq(postedHolds.sub(allPosted))
          ? { taken: takenOut, holds: opening }
          : null;
      return {
        account,
        accountNumber: stock.get(account)!.number,
        byItem: stock.get(account)!.byItem,
        opening,
        takenOut,
        byTool: posted.add(draft),
        left: opening.sub(takenOut),
        mismatch,
      };
    });
  const takenOut = sum(accounts.map((a) => a.takenOut));
  const changed = accounts.some((a) => a.mismatch);
  const left = sum(accounts.filter((a) => a.byItem).map((a) => a.left));
  const over = received.sub(takenOut);
  const twice =
    !changed && over.isPositive() && left.isPositive()
      ? over.gt(left)
        ? left
        : over
      : zero;
  return {
    date,
    entries,
    accounts,
    receiptAccount,
    receipts,
    received,
    takenOutBy: takers.map((name) => ({
      name,
      submitted: others.get(name)!,
      byTool: made.has(name),
    })),
    takenOut,
    otherReceipts: onReceiptAccount
      .filter((r) => r.date !== date)
      .map(({ name, date }) => ({ name, date })),
    state: changed
      ? 'changed'
      : twice.isPositive()
      ? 'twice'
      : !receipts.length && !takers.length
      ? 'none'
      : takers.some((name) => !others.get(name))
      ? 'waiting'
      : 'once',
    twice,
    difference: takenOut.isZero() ? zero : takenOut.sub(received),
  };
}

export class OpeningStockError extends ValidationError {
  code = 'OPENING_STOCK_CHANGED';
  constructor(message: string, more: Record<string, unknown> = {}) {
    super(message);
    this.name = 'OpeningStockError';
    this.more = { code: this.code, ...more };
  }
}

/**
 * JournalEntry.beforeSubmit (before the posting gate): an entry drafted by
 * create_draft_opening_stock_offset posts only for what the posted opening
 * holds then, and only once items were received against it. An opening
 * cancelled, changed or not posted yet, a receipt cancelled, or another
 * entry that took it out first: refused, and it stays a draft.
 */
export async function assertOpeningStockOffsetCurrent(doc: Doc): Promise<void> {
  const { fyo } = doc;
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return;
  const own = await journalLinesOf(fyo, [String(doc.name)]);
  // The tool calls have no index: only for an entry that credits stock.
  const stocked = await stockAccounts(fyo);
  if (!own.some((l) => stocked.has(l.account) && l.net.isNegative())) return;
  const made = await fyo.db.count('AgentToolCall', {
    filters: {
      tool: OPENING_STOCK_OFFSET_TOOL,
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: String(doc.name),
    },
  });
  if (!made) return;
  const stock = await openingStock(fyo, true);
  const refuse = (why: string, draftOpenings: string[] = []): never => {
    const drafts = draftOpenings.join(', ');
    throw new OpeningStockError(
      `${String(
        doc.name
      )} takes out opening stock that was also received item by item, but ${why}. Nothing was posted. ${
        drafts
          ? `${drafts}, an opening that is still a draft, is counted in this amount: post or discard that one first. If you discard it, discard this draft too and draft it again.`
          : 'Discard this draft; if the stock is still counted twice, draft it again.'
      }`,
      {
        field: 'name',
        name: String(doc.name),
        ...(drafts ? { draftOpenings } : {}),
      }
    );
  };
  // An opening not posted yet that this entry's amount counts (the tool
  // reads drafts too): drafting it again would give the same amount.
  const draftHolds = async (account: string, missing: Money) => {
    const drafts = (await liveOpeningEntries(fyo)).filter((e) => !e.submitted);
    const held = (
      await journalLinesOf(
        fyo,
        drafts.map((e) => e.name)
      )
    ).filter((l) => l.account === account);
    const sum = held.reduce((a, l) => a.add(l.net), fyo.pesa(0));
    return held.length && sum.eq(missing)
      ? [...new Set(held.map((l) => l.entry))]
      : [];
  };
  if (!stock?.entries.length)
    return refuse('no posted opening entry holds stock now');
  if (!stock.receipts.length)
    return refuse(
      `no item received on ${stock.date}, the opening’s day, is posted`
    );
  const taken = new Map<string, Money>();
  for (const l of own)
    if (l.account !== stock.receiptAccount)
      taken.set(l.account, (taken.get(l.account) ?? fyo.pesa(0)).sub(l.net));
  for (const [account, amount] of taken) {
    const left =
      stock.accounts.find((a) => a.account === account)?.left ?? fyo.pesa(0);
    if (!amount.eq(left))
      refuse(
        `the opening’s stock still to take out on ${account} is ${left.round(
          2
        )} now, not ${amount.round(2)}`,
        await draftHolds(account, amount.sub(left))
      );
  }
}
