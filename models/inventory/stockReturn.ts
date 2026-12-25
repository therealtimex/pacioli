/**
 * Issue 364: goods that go back before they are billed: to a supplier, from
 * its posted receipt, or from a customer, from its posted shipment. It drafts
 * one return and posts nothing; the return is approved as every stock
 * document. Goods that are billed go back for their debit or credit note
 * (invoiceReturnStock.ts).
 *
 * How many can go back is `goodsBackOf`'s count. The return keeps its line's
 * place, batch, price, order line, cost centre and project, so it posts as one
 * drafted for a note: what a customer sends back at what the shipment took
 * out, what goes back to a supplier at the price of its own line (issue 358).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearOf } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import {
  parseCalendarDate,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { goodsBackOf, goodsKey, pricesOf, q, rateOf, str } from './goodsBack';
import type {
  GoodsBack,
  Raw,
  SourceHead,
  SourceLine,
  TransferType,
} from './goodsBack';
import { isAtPrice } from './lineUnits';
import { noteFirst } from './noteFirst';
import { SHORT, isShort } from './quantities';
import {
  openAtPrices,
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { StockLinkError, lineSummary, posted } from './stockLinks';
import type { DraftedLink } from './stockLinks';
import type { StockTransfer } from './StockTransfer';
import { ValuationMethod } from './types';
import {
  decimalsOf,
  pendingDocuments,
  rawEntries,
  receiptLotsLeft,
  sourceOf,
  valuationMethodOf,
} from './valuation';

/** What goes back: one of the transfer's lines, or an item (and batch). */
export interface ReturnAsk {
  line?: string;
  item?: string;
  batch?: string;
  /** In the stock unit, above zero. */
  quantity: number;
}

export interface ReturnLineLeft {
  line: string;
  item: string;
  batch: string | null;
  location: string;
  rate: string;
  came: number;
  /** Not on a return, posted or draft. */
  notReturned: number;
}

export interface ReturnNote {
  code: 'DRAFT_BILL' | 'EARLIER_YEAR';
  message: string;
}

export interface DraftedStockReturn extends DraftedLink {
  returnAgainst: string;
  /** Per line of the transfer, with this return counted. */
  left: ReturnLineLeft[];
  notes: ReturnNote[];
}

/** One draft return of `source`'s lines, `left` of each. */
export async function draftReturnOf(
  fyo: Fyo,
  transferType: string,
  source: SourceHead,
  lines: SourceLine[],
  head: {
    party: unknown;
    date: string;
    backReference?: string;
    terms?: string;
  }
): Promise<StockTransfer> {
  const doc = fyo.doc.getNewDoc(transferType, {
    party: head.party as string,
    date: parseCalendarDate(head.date),
    returnAgainst: source.name,
    ...(head.backReference ? { backReference: head.backReference } : {}),
    ...(head.terms ? { terms: head.terms } : {}),
    ...(source.order ? { order: source.order } : {}),
  }) as StockTransfer;
  for (const l of lines) {
    const unit = (await fyo.getValue(
      ModelNameEnum.Item,
      l.item,
      'unit'
    )) as string;
    await doc.append('items', {
      item: l.item,
      unit,
      transferUnit: unit,
      transferQuantity: -l.left,
      quantity: -l.left,
      unitConversionFactor: 1,
      location: l.location,
      batch: l.batch || null,
      rate: fyo.pesa(str(l.rate) || 0),
      description: str(l.description) || null,
      ...(l.orderItem ? { orderItem: l.orderItem } : {}),
      // #42 (verifier-2 r75): the source line's cost centre and
      // project, so its cost of sales comes back where it went out (a
      // return line takes no default).
      costCenter: l.costCenter || null,
      project: l.project || null,
    });
  }
  await doc.sync();
  return doc;
}

const named = (g: { item: string; batch: string }) =>
  g.batch ? `${g.item} (batch ${g.batch})` : g.item;

export const lineView = (fyo: Fyo, l: SourceLine): ReturnLineLeft => ({
  line: l.row,
  item: l.item,
  batch: l.batch || null,
  location: l.location,
  rate: fyo.pesa(str(l.rate) || 0).store,
  came: l.units,
  notReturned: l.left,
});

/** Words that differ between goods from a supplier and to a customer. */
const wordsOf = (transferType: TransferType) =>
  transferType === ModelNameEnum.PurchaseReceipt
    ? {
        came: 'came in',
        bill: 'bill',
        note: 'debit note',
        type: 'PurchaseInvoice',
      }
    : {
        came: 'left',
        bill: 'invoice',
        note: 'credit note',
        type: 'SalesInvoice',
      };

export async function draftStockReturn(
  fyo: Fyo,
  input: {
    transferType: TransferType;
    transfer: string;
    lines: ReturnAsk[];
    /** The day it posts on (YYYY-MM-DD). Default: today. */
    date?: string;
    /** The day the goods went back, when `date` is a later one. */
    wentBackOn?: string;
    /** Why, in the owner's words. */
    note?: string;
    /** The stock was corrected for this before, by an entry or a count. */
    isCorrected?: boolean;
  }
): Promise<DraftedStockReturn> {
  const { transferType } = input;
  const words = wordsOf(transferType);
  const transfer = (await posted(
    fyo,
    transferType,
    input.transfer
  )) as StockTransfer;
  if (transfer.isReturn)
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${input.transfer} is a goods return itself; name the ${
        transferType === 'Shipment' ? 'shipment' : 'receipt'
      } it returns (${str(transfer.returnAgainst)})`
    );
  if (transfer.backReference)
    throw new StockLinkError(
      'BILLED',
      `${input.transfer} was made from ${
        transfer.backReference
      }, so its goods are billed there. ${byNote(
        words,
        transfer.backReference
      )}`
    );
  const head = {
    name: input.transfer,
    date: toCalendarDate(transfer.date as Date | string) ?? '',
    order: str(transfer.order),
    created: '',
  };
  const now = await goodsBackOf(fyo, transferType, head);
  const date = await dayFor(fyo, input, head, now);
  const picked = await pick(fyo, input, now, words);
  await assertNoSerials(fyo, picked, input.transfer);
  if (transferType === ModelNameEnum.PurchaseReceipt) {
    const its = picked.map((l) => ({ ...l, units: l.left }));
    const why = await noteFirst(fyo, now, its, (r) => r.isPosted);
    if (why) throw new StockLinkError('NOTE_FIRST', why, { field: 'lines' });
    await assertStillThere(fyo, input.transfer, picked, date);
  }
  if (input.isCorrected)
    throw new StockLinkError(
      'CORRECTED_ALREADY',
      'The stock was corrected for these goods already, so a goods return would take them off a second time. Nothing was drafted: the accountant decides whether the correction is taken back and the return entered instead'
    );
  if (input.isCorrected === undefined) {
    const found = await correctionsSince(fyo, picked, input.wentBackOn ?? date);
    if (found.length)
      throw new StockLinkError(
        'ASK_IF_CORRECTED',
        `Ask the Human first: "Has the stock been corrected for these goods already, by an entry or a stock count?" These are dated on or after the day the goods went back: ${found.join(
          ', '
        )}. If not, call again with stockCorrected: false. If so, don't draft it: this return would take the goods off a second time, so the accountant has a look first`,
        { found }
      );
  }

  const terms = [input.wentBackOn, input.note].filter(Boolean).join(': ');
  const doc = await draftReturnOf(fyo, transferType, head, picked, {
    party: transfer.party,
    date,
    ...(terms ? { terms } : {}),
  });
  const gone = new Map(picked.map((l) => [l.row, l.left]));
  return {
    schemaName: transferType,
    name: doc.name!,
    date,
    returnAgainst: input.transfer,
    lines: lineSummary(doc),
    left: now.lines.map((l) =>
      lineView(fyo, { ...l, left: q(l.left - (gone.get(l.row) ?? 0)) })
    ),
    notes: await notesFor(fyo, input, now, date),
  };
}

const byNote = (words: ReturnType<typeof wordsOf>, invoice: string) =>
  `Goods that are billed go back for a ${words.note}: ${
    words.type === 'PurchaseInvoice'
      ? 'when the supplier has credited them'
      : 'when they are credited'
  }, enter it against ${invoice} (create_draft_credit_note), and once it is posted draft the goods' return with draft_stock_return_for_note`;

/** What a return takes, by item and batch, in the stock unit. */
function goesOf(doc: Doc): Map<string, number> {
  const goes = new Map<string, number>();
  for (const l of (doc.items ?? []) as Doc[]) {
    const key = goodsKey({ item: l.item, batch: l.batch });
    goes.set(key, q((goes.get(key) ?? 0) + Math.abs(Number(l.quantity ?? 0))));
  }
  return goes;
}

/**
 * Why the draft of a goods return can't post: more would go back than came in
 * or went out. What isn't on its receipt or shipment is for the core to refuse.
 */
function moreThanLeft(doc: Doc, now: GoodsBack): string | null {
  // The earlier drafts of a batch will have posted before this one.
  const first = pendingDocuments(doc.fyo, doc.schemaName);
  const before = now.returns.filter((r) => r.isPosted || first.has(r.name));
  for (const [key, units] of goesOf(doc)) {
    const g = now.goods.get(key);
    if (!g) continue;
    const its = before.filter((r) => r.lines.some((l) => goodsKey(l) === key));
    const back = its
      .flatMap((r) => r.lines)
      .filter((l) => goodsKey(l) === key)
      .reduce((a, l) => a + l.units, 0);
    const left = Math.max(0, q(g.came - back));
    if (!isShort(units, left)) continue;
    const names = its.map((r) => r.name);
    return `${units} of ${named(g)} would go back against ${str(
      doc.returnAgainst
    )}, and only ${left} of ${g.came} are left${
      names.length ? `: the rest is on ${names.join(', ')}` : ''
    }. Correct the quantity, or discard this return`;
  }
  return null;
}

/** Why the draft of a goods return can't post, else null; it only reads. */
export async function returnProblem(doc: Doc): Promise<{
  reason: 'TOO_MANY' | 'BILLED_SINCE' | 'NOTE_FIRST';
  why: string;
} | null> {
  const against = str(doc.returnAgainst);
  const type = doc.schemaName as TransferType;
  const isTransfer =
    type === ModelNameEnum.PurchaseReceipt || type === ModelNameEnum.Shipment;
  if (!isTransfer || !against || doc.submitted) return null;
  const [source] = (await doc.fyo.db.getAllRaw(type, {
    fields: ['order', 'backReference'],
    filters: { name: against },
  })) as Raw[];
  if (!source) return null;
  const head = { name: against, date: '', order: str(source.order) };
  const now = await goodsBackOf(doc.fyo, type, head, { except: doc.name });
  const tooMany = moreThanLeft(doc, now);
  if (tooMany) return { reason: 'TOO_MANY', why: tooMany };
  // One for a debit note goes by the note.
  if (source.backReference || doc.backReference) return null;
  const why = await billedSinceDrafted(doc, now);
  if (why) return { reason: 'BILLED_SINCE', why };
  if (type !== ModelNameEnum.PurchaseReceipt) return null;
  const pending = pendingDocuments(doc.fyo, type);
  const wait = await noteFirst(
    doc.fyo,
    now,
    ((doc.items ?? []) as Doc[]).map((l) => ({
      item: str(l.item),
      batch: str(l.batch),
      rate: l.rate,
      units: Math.abs(Number(l.quantity ?? 0)),
    })),
    (r) => r.isPosted || pending.has(r.name)
  );
  return wait ? { reason: 'NOTE_FIRST', why: wait } : null;
}

/**
 * Why the draft of such a return can't post: since it was drafted, a bill that
 * has these goods too was posted, dated after it. First in, first out, the goods
 * leave at its date without the VAT or discount that the bill put on them, and
 * that would stay behind. In any other case it posts, and its note follows.
 */
async function billedSinceDrafted(
  doc: Doc,
  now: GoodsBack
): Promise<string | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.PurchaseReceipt) return null;
  if (valuationMethodOf(fyo) !== ValuationMethod.FIFO) return null;
  const date = toCalendarDate(doc.date as Date) ?? '';
  const since = now.bills.filter((b) => b.date > date).map((b) => b.name);
  if (!since.length) return null;
  const over = [...goesOf(doc)].flatMap(([key, units]) => {
    const g = now.goods.get(key);
    return g && isShort(g.billed, q(g.came - g.back - units)) ? [g.item] : [];
  });
  if (!over.length || !(await putOnGoods(fyo, since, over))) return null;
  return `${since.join(
    ', '
  )} was posted since, dated after this return, and has these goods too. If the supplier will correct it with a debit note: discard this return, enter the note, then draft the goods' return for it. If the supplier replaces it with a bill for the goods kept: cancel it, then this return can post. If it can't be cancelled because goods were sold since, take the first way`;
}

/** Whether one of the bills puts VAT or a discount on these items. */
async function putOnGoods(fyo: Fyo, bills: string[], items: string[]) {
  for (const name of bills) {
    const bill = (await posted(
      fyo,
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    const amounts = await receiptLineDiscounts(bill);
    if (amounts.some((l) => items.includes(l.item))) return true;
  }
  return false;
}

/** The day it posts on; refused where the books can't take it. */
async function dayFor(
  fyo: Fyo,
  input: { date?: string; wentBackOn?: string },
  head: SourceHead,
  now: GoodsBack
): Promise<string> {
  const date = input.date ?? (await companyToday(fyo));
  const refuse = (field: string, message: string, more?: Raw) =>
    new StockLinkError('DATE', message, { field, ...more });
  if (date < head.date)
    throw refuse('date', `${date} is before ${head.name} (${head.date})`);
  if (input.wentBackOn && input.wentBackOn < head.date)
    throw refuse(
      'wentBackOn',
      `${input.wentBackOn} is before ${head.name} (${head.date})`
    );
  if (input.wentBackOn && input.wentBackOn > date)
    throw refuse('wentBackOn', `${input.wentBackOn} is after ${date}`);
  const { lockDate } = await getPeriodLock(fyo);
  if (lockDate && date <= lockDate)
    throw refuse(
      'date',
      `the books are closed up to ${lockDate}. Date the return today and give the day the goods went back as wentBackOn`,
      { lockDate }
    );
  const last = [...now.bills].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (last && last.date > date)
    throw refuse(
      'date',
      `${last.name} of ${last.date} is posted. A return entered after it can't be dated before it: give ${last.date} or later, and the day the goods went back as wentBackOn`,
      { bill: last.name }
    );
  return date;
}

/** The lines that go back, `left` how many of each. */
async function pick(
  fyo: Fyo,
  input: { transfer: string; transferType: TransferType; lines: ReturnAsk[] },
  now: GoodsBack,
  words: ReturnType<typeof wordsOf>
): Promise<SourceLine[]> {
  const taken = new Map<string, number>();
  const leftOf = (l: SourceLine) => q(l.left - (taken.get(l.row) ?? 0));
  const view = (its: SourceLine[]) => ({
    lines: its.map((l) => lineView(fyo, l)),
  });
  for (const [i, ask] of input.lines.entries()) {
    const its = now.lines.filter((l) =>
      ask.line
        ? l.row === ask.line
        : l.item === ask.item && (!ask.batch || l.batch === ask.batch)
    );
    const at = { field: `lines[${i}]` };
    if (!its.length)
      throw new StockLinkError(
        'NOT_ON_IT',
        `${
          ask.line
            ? `line ${ask.line}`
            : named({ item: str(ask.item), batch: str(ask.batch) })
        } is not on ${input.transfer}`,
        { ...at, ...view(now.lines) }
      );
    const open = its.filter((l) => leftOf(l) > 0);
    const all = q(open.reduce((a, l) => a + leftOf(l), 0));
    const isTold =
      new Set(open.map((l) => [l.batch, l.location, rateOf(l)].join('\u0000')))
        .size < 2;
    if (!isTold && ask.quantity < all - SHORT)
      throw new StockLinkError(
        'WHICH_LINE',
        `${input.transfer} has ${str(
          its[0].item
        )} on several lines, with different prices, places or batches. Ask the Human which ones went back, never guess, and name the line`,
        { ...at, ...view(open) }
      );
    if (isShort(ask.quantity, all))
      throw tooMany(fyo, input, now, words, its, ask.quantity, all, at);
    let rest = ask.quantity;
    for (const l of [...open].reverse()) {
      const n = Math.min(rest, leftOf(l));
      if (!(n > 0)) break;
      taken.set(l.row, q((taken.get(l.row) ?? 0) + n));
      rest = q(rest - n);
    }
  }
  const out = now.lines.flatMap((l) =>
    taken.get(l.row) ? [{ ...l, left: taken.get(l.row)! }] : []
  );
  for (const [key, g] of now.goods) {
    const its = out.filter((l) => goodsKey(l) === key);
    if (!its.length) continue;
    const asked = q(its.reduce((a, l) => a + l.left, 0));
    if (isShort(asked, g.most))
      throw tooMany(fyo, input, now, words, its, asked, g.most, {
        field: 'lines',
      });
    await assertUnbilledAtPrice(fyo, input, now, words, key, its);
  }
  return out;
}

/** What is billed of goods at several prices isn't sent back without a note. */
async function assertUnbilledAtPrice(
  fyo: Fyo,
  input: { transfer: string; transferType: TransferType },
  now: GoodsBack,
  words: ReturnType<typeof wordsOf>,
  key: string,
  its: SourceLine[]
) {
  if (
    input.transferType !== ModelNameEnum.PurchaseReceipt ||
    !now.goods.get(key)!.billed ||
    pricesOf(now.lines, key).length < 2
  )
    return;
  const open = await openAtPrices(fyo, input.transfer, key);
  const least = 10 ** -decimalsOf(fyo);
  for (const price of new Set(its.map(rateOf))) {
    const at = open?.find((x) => isAtPrice(x.price, price, 1, least));
    if (!at) continue;
    const drafts = now.returns
      .filter((r) => !r.isPosted)
      .flatMap((r) => r.lines)
      .filter((l) => goodsKey(l) === key && rateOf(l) === price)
      .reduce((a, l) => a + l.units, 0);
    const asked = its
      .filter((l) => rateOf(l) === price)
      .reduce((a, l) => a + l.left, 0);
    const most = Math.max(0, q(at.units - drafts));
    if (isShort(asked, most))
      throw tooMany(fyo, input, now, words, its, asked, most, {
        field: 'lines',
      });
  }
}

/** More than can go back, with what became of the rest. */
function tooMany(
  fyo: Fyo,
  input: { transfer: string },
  now: GoodsBack,
  words: ReturnType<typeof wordsOf>,
  its: SourceLine[],
  asked: number,
  most: number,
  at: Raw
) {
  const g = now.goods.get(goodsKey(its[0]))!;
  const became = [
    g.back ? `${g.back} went back` : '',
    g.backDrafts
      ? `${g.backDrafts} are on draft returns (${now.returns
          .filter((r) => !r.isPosted)
          .map((r) => r.name)
          .join(', ')})`
      : '',
    g.billed
      ? `${g.billed} are billed (${now.bills.map((b) => b.name).join(', ')})`
      : '',
    g.forNotes
      ? `${g.forNotes} are credited and go back for the note (${now.notes.join(
          ', '
        )}): draft_stock_return_for_note`
      : '',
  ].filter(Boolean);
  return new StockLinkError(
    'TOO_MANY',
    `${asked} of ${named(g)} are more than the ${most} that can go back from ${
      input.transfer
    } now: ${g.came} ${words.came}${
      became.length ? `, ${became.join(', ')}` : ''
    }. ${g.billed ? byNote(words, now.bills[0].name) : ''}`.trim(),
    { ...at, most, lines: now.lines.map((l) => lineView(fyo, l)) }
  );
}

async function assertNoSerials(fyo: Fyo, its: SourceLine[], transfer: string) {
  for (const item of new Set(its.map((l) => l.item)))
    if (Number(await fyo.getValue(ModelNameEnum.Item, item, 'hasSerialNumber')))
      throw new StockLinkError(
        'SERIAL_NUMBERS',
        `${item} has serial numbers: Pacioli can't draft its return from ${transfer} yet, since each unit has to be named`
      );
}

/**
 * Goods that were sold, used or moved since can't go back: first in, first
 * out the receipt's own units have to be there, at average cost as many. On
 * that day and on each after it.
 */
async function assertStillThere(
  fyo: Fyo,
  receipt: string,
  its: SourceLine[],
  date: string
) {
  const items = [...new Set(its.map((l) => l.item))];
  const placeOf = (r: {
    item?: unknown;
    batch?: unknown;
    location?: unknown;
  }) => `${goodsKey(r)}\u0000${str(r.location)}`;
  const rows = (await rawEntries(fyo, items)) as unknown as {
    item: string;
    batch?: string;
    location: string;
    quantity: number;
    calendarDate: string;
  }[];
  const isFifo = valuationMethodOf(fyo) === 'FIFO';
  const source = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const lots = isFifo
    ? [
        await receiptLotsLeft(fyo, items, source, date),
        await receiptLotsLeft(fyo, items, source),
      ]
    : [];
  for (const place of new Set(its.map(placeOf))) {
    const mine = its.filter((l) => placeOf(l) === place);
    const asked = q(mine.reduce((a, l) => a + l.left, 0));
    let held = 0;
    let least = Infinity;
    for (const [i, r] of rows.entries()) {
      if (placeOf(r) === place) held = q(held + Number(r.quantity ?? 0));
      const next = rows[i + 1]?.calendarDate;
      if (r.calendarDate !== next && (!next || next > date))
        least = Math.min(least, held);
    }
    for (const at of lots)
      least = Math.min(
        least,
        q(
          at.filter((x) => placeOf(x) === place).reduce((a, x) => a + x.left, 0)
        )
      );
    if (!isShort(asked, least)) continue;
    const there = Math.max(0, least === Infinity ? 0 : least);
    throw new StockLinkError(
      'NOT_THERE',
      `${asked} of ${named(mine[0])} were to go back from ${
        mine[0].location
      }, and ${there} of ${
        isFifo ? `${receipt}'s` : 'them'
      } are still there from ${date} on: the others were sold, used or moved. ${waysOut(
        fyo,
        receipt
      )}`,
      { there }
    );
  }
}

/** When goods that went back are counted as sold since. */
export const waysOut = (fyo: Fyo, receipt: string) => {
  const isVn = isVietnamCompany(fyo);
  const open = receivedNotBilledAccount(fyo) ?? 'goods received, not billed';
  const cost = isVn ? '632' : 'cost of goods sold';
  return `If they did go back and only the return was never entered: (1) when the later sale or issue can still be cancelled, tell the Human, and with their yes cancel it, enter this return, and enter the sale again${
    isVn
      ? ' (ask first whether an e-invoice for it was sent: then keep it, and take the second way)'
      : ''
  }; (2) if not, the accountant takes them out with a stock issue against ${cost}, and an entry debits ${open} and credits ${cost} with their price on ${receipt}. The bill made from ${receipt} still offers them: correct its quantity to the goods kept. Propose neither as your own decision`;
};

/**
 * Entries on the accounts of goods, and stock movements of these goods, dated
 * on the day they went back or later: someone may have corrected the stock.
 */
async function correctionsSince(
  fyo: Fyo,
  its: SourceLine[],
  day: string
): Promise<string[]> {
  const settings = fyo.singles.InventorySettings;
  const accounts = [
    settings?.stockInHand,
    settings?.stockReceivedButNotBilled,
  ].filter(Boolean) as string[];
  const isSince = (r: Raw) =>
    (storedCalendarDate(r.date as string) ?? '') >= day;
  const entries = accounts.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['referenceName', 'date'],
        filters: {
          referenceType: ModelNameEnum.JournalEntry,
          account: ['in', accounts],
        },
      })) as Raw[])
    : [];
  const moves = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'date'],
    filters: {
      referenceType: ModelNameEnum.StockMovement,
      item: ['in', [...new Set(its.map((l) => l.item))]],
    },
  })) as Raw[];
  const names = [
    ...new Set(entries.filter(isSince).map((r) => str(r.referenceName))),
  ];
  const journals = names.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { name: ['in', names], cancelled: false },
      })) as { name: string }[])
    : [];
  return [
    ...new Set([
      ...journals.map((r) => r.name),
      ...moves.filter(isSince).map((r) => str(r.referenceName)),
    ]),
  ].sort();
}

async function notesFor(
  fyo: Fyo,
  input: { transferType: TransferType; transfer: string; wentBackOn?: string },
  now: GoodsBack,
  date: string
): Promise<ReturnNote[]> {
  const out: ReturnNote[] = [];
  if (now.draftBills.length)
    out.push({
      code: 'DRAFT_BILL',
      message: `${now.draftBills.join(', ')} is a draft for goods of ${
        input.transfer
      }, made before this return. Look at its quantities: for the goods kept only, or as the ${
        input.transferType === 'Shipment'
          ? 'invoice was sent'
          : "supplier's bill says"
      }`,
    });
  const went = input.wentBackOn ?? date;
  const year = (await fiscalYearOf(fyo, date)).start;
  const today = await companyToday(fyo);
  const isSale = input.transferType === 'Shipment';
  if (date < (await fiscalYearOf(fyo, today)).start)
    out.push({
      code: 'EARLIER_YEAR',
      message: `This return is dated ${date}, in an earlier year, and changes that year's closing stock${
        isSale ? ' and cost' : ''
      }. Tell the Human to ask their accountant before it is approved`,
    });
  else if (went < year)
    out.push({
      code: 'EARLIER_YEAR',
      message: isSale
        ? `The goods came back on ${went}, in an earlier year. Tell the Human to ask their accountant before this is approved: it lowers this year's cost for goods sold last year, and the correction may belong in last year's books`
        : `The goods went back on ${went}, in an earlier year. Tell the Human that their accountant should know: last year's closing stock was too high by them. This year's profit doesn't change`,
    });
  return out;
}
