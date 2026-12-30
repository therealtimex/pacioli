/**
 * Pacioli (#61 part 2, lead core2-task r60): the goods return of a credit
 * or debit note. A core function for the agent tools; it drafts, never
 * posts (each return goes through approval like any stock document).
 *
 * A posted credit note (a sales invoice returning another) gives Shipment
 * returns; a posted debit note (a purchase invoice returning another)
 * gives PurchaseReceipt returns. For each stocked line of the note:
 *
 * - **The sources** are the posted shipments (receipts) that delivered the
 *   returned invoice: those made from it (`backReference`), the one it was
 *   made from (its own `backReference`), and, for an invoice made from an
 *   order, those that delivered the same order lines and weren't made from
 *   another invoice.
 * - **Latest first** (lead r60, option a): the goods go back against the
 *   most recent source first (by date, then as entered), then the earlier
 *   ones, as a customer return already puts lots back, last taken first
 *   (r12). Each source is capped at what it delivered (per item, batch and
 *   location) less its returns not cancelled, drafts included, so drafting
 *   twice can't take the same goods back twice.
 * - **What moved by the note's day first** (issue 472), or by the day given,
 *   then what moved later. A return is of the note's day, or of its source's
 *   when that is later: goods can't come back before they left.
 * - **One draft return per source**, `returnAgainst` it, so valuation is
 *   #18's, unchanged: a customer return comes back at its shipment's cost
 *   (into the lots it took), a purchase return goes out at its receipt's
 *   rate (issue 358: where a receipt has the goods at several prices, at the
 *   note's price first). Each line keeps its source line's location, batch,
 *   rate and order line. Each return's `backReference` is the note, so the
 *   note's goods aren't drafted twice.
 *
 * Lead r62 (verifier-2 r70 note 2): a return made against one of these
 * sources by hand, from no credit or debit note, is named with its
 * quantities in `warnings` (OTHER_RETURNS), never refused: if it was for
 * this note's goods, the two together take them back twice, and only the
 * Human can tell before approving.
 *
 * What can't go back is said in words (`notReturned`): a line invoiced and
 * never delivered (the note alone is the answer), a part beyond what was
 * delivered, an item with serial numbers (they're named by hand on a
 * return drafted from its source). Nothing to draft at all is refused.
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { openAfterNote } from './billedAgain';
import { onReceipt } from './waitingNotes';
import {
  goodsBackOf,
  goodsKey,
  openForNotes,
  q,
  rateOf,
  sourceLines,
  str,
} from './goodsBack';
import type {
  GoodsReturn,
  Raw,
  Source,
  SourceLine,
  TransferType,
} from './goodsBack';
import { isAtSeveral, notedPrices, ratesIn, takeOff } from './notePrices';
import type { NotedPrice } from './notePrices';
import { postedAt } from './receiptBilling';
import { inStockOrder, stockDatesUpdatedAt } from './stockOrder';
import {
  DraftedLink,
  INVOICE_TO_TRANSFER,
  StockLinkError,
  lineSummary,
  posted,
} from './stockLinks';
import { draftReturnOf } from './stockReturn';

export interface DraftedReturn extends DraftedLink {
  /** The shipment or receipt it returns. */
  returnAgainst: string;
  /** Issue 472: it is of this day, its goods', as that is after the note's. */
  movedOn?: string;
}

export interface NotReturned {
  item: string;
  batch: string | null;
  /** In the stock unit, positive. */
  quantity: number;
  message: string;
}

export interface OtherReturn {
  name: string;
  /** The shipment or receipt it returns. */
  returnAgainst: string;
  item: string;
  batch: string | null;
  /** In the stock unit, positive. */
  quantity: number;
  posted: boolean;
}

export interface ReturnWarning {
  code: 'OTHER_RETURNS';
  message: string;
  returns: OtherReturn[];
}

const lineKey = (item: string, batch: string) => `${item}\u0000${batch}`;
const wantedKey = (
  item: string,
  batch: string,
  dims: { costCenter: string; project: string }
) => `${lineKey(item, batch)}\u0000${dims.costCenter}\u0000${dims.project}`;
export async function draftStockReturnForInvoiceReturn(
  fyo: Fyo,
  input: {
    invoiceType: 'SalesInvoice' | 'PurchaseInvoice';
    creditNote: string;
    date?: string;
  }
): Promise<{
  drafts: DraftedReturn[];
  notReturned: NotReturned[];
  warnings: ReturnWarning[];
}> {
  const sales = input.invoiceType === ModelNameEnum.SalesInvoice;
  const transferType = INVOICE_TO_TRANSFER[input.invoiceType];
  const noteWord = sales ? 'credit note' : 'debit note';
  const delivered = sales ? 'shipped' : 'received';
  const sourceWord = sales ? 'shipment' : 'receipt';
  const note = (await posted(
    fyo,
    input.invoiceType,
    input.creditNote
  )) as Invoice;
  const invoice = str(note.returnAgainst);
  if (!invoice) {
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${input.creditNote} returns no invoice, so it isn't a ${noteWord}; its goods are drafted with draftStockTransferFromInvoice`
    );
  }

  // The note's stocked lines, in the stock unit (a return's are negative).
  const noteRows = (note.items ?? []).filter((r) => r.item);
  const items = (
    noteRows.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.Item, {
          fields: ['name', 'trackItem', 'hasSerialNumber'],
          filters: { name: ['in', [...new Set(noteRows.map((r) => r.item!))]] },
        })) as Raw[])
      : []
  ).reduce((m, r) => m.set(str(r.name), r), new Map<string, Raw>());
  // #42 (verifier-2 r76): kept apart by the line's cost centre and
  // project too, so each goes back against the source lines that carry the
  // same ones (a shipment drafted from the invoice carries them line by
  // line); see the two passes below.
  const wanted = new Map<
    string,
    {
      item: string;
      batch: string;
      costCenter: string;
      project: string;
      quantity: number;
      serial: boolean;
      /** Issue 358: the note's units by the price of their line. */
      prices: NotedPrice[];
    }
  >();
  const pricesOf = sales ? null : await notedPrices(fyo, note);
  for (const r of noteRows) {
    const it = items.get(r.item!);
    const quantity = -Number(r.quantity ?? 0);
    if (!Number(it?.trackItem) || !(quantity > 0)) {
      continue;
    }
    const dims = { costCenter: str(r.costCenter), project: str(r.project) };
    const k = wantedKey(r.item!, str(r.batch), dims);
    const w = wanted.get(k) ?? {
      item: r.item!,
      batch: str(r.batch),
      ...dims,
      quantity: 0,
      serial: !!Number(it?.hasSerialNumber),
      prices: [],
    };
    const its = pricesOf?.(r);
    if (its) w.prices.push(its);
    w.quantity = q(w.quantity + quantity);
    wanted.set(k, w);
  }
  if (!wanted.size) {
    throw new StockLinkError(
      'NOTHING_TO_RETURN',
      `${input.creditNote} has no stocked lines: no goods go back`
    );
  }

  // Returns already drafted from this note (not cancelled).
  const earlier = (
    (await fyo.db.getAllRaw(transferType, {
      fields: ['name', 'submitted', 'returnAgainst'],
      filters: { backReference: input.creditNote, cancelled: false },
    })) as Raw[]
  ).filter((r) => str(r.returnAgainst));
  const drafted = new Map<string, number>();
  const sources = await sourcesOf(fyo, input.invoiceType, invoice);
  if (earlier.length) {
    const from = new Map(
      earlier.map((e) => [
        str(e.name),
        sources.find((s) => s.name === str(e.returnAgainst)),
      ])
    );
    const posted = new Set(
      earlier.filter((e) => Number(e.submitted)).map((e) => str(e.name))
    );
    for (const r of (await fyo.db.getAllRaw(`${transferType}Item`, {
      fields: [
        ...['parent', 'item', 'batch', 'quantity', 'rate'],
        ...['costCenter', 'project'],
      ],
      filters: { parent: ['in', earlier.map((e) => str(e.name))] },
    })) as Raw[]) {
      // What an earlier return took back comes off the line with the same
      // dimensions first, then off the item's other lines.
      let back = -Number(r.quantity ?? 0);
      if (!posted.has(str(r.parent))) {
        const k = `${str(r.item)}\u0000${str(r.batch)}`;
        drafted.set(k, q((drafted.get(k) ?? 0) + back));
      }
      const exact = wanted.get(
        wantedKey(str(r.item), str(r.batch), {
          costCenter: str(r.costCenter),
          project: str(r.project),
        })
      );
      const same = [...wanted.values()].filter(
        (w) => w.item === str(r.item) && w.batch === str(r.batch)
      );
      for (const w of exact
        ? [exact, ...same.filter((x) => x !== exact)]
        : same) {
        const off = Math.min(back, w.quantity);
        if (!(off > 0)) {
          continue;
        }
        w.quantity = q(w.quantity - off);
        back = q(back - off);
        // Issue 379: off the price that they went back at.
        const s = from.get(str(r.parent));
        const its = (s?.lines ?? []).filter(
          (l) => l.item === w.item && (!w.batch || l.batch === w.batch)
        );
        takeOff(
          w.prices,
          off,
          (x, by) => !!s && ratesIn(fyo, s, its, x, by).includes(rateOf(r))
        );
      }
    }
    for (const [k, w] of wanted) {
      if (!(w.quantity > 0)) {
        wanted.delete(k);
      }
    }
    if (!wanted.size) {
      throw new StockLinkError(
        'ALREADY_RETURNED',
        `${input.creditNote}'s goods are returned already by ${earlier
          .map((e) => `${str(e.name)}${Number(e.submitted) ? '' : ' (draft)'}`)
          .join(', ')}`
      );
    }
  }

  const notReturned: NotReturned[] = [];
  // Issue 343: goods the supplier billed again since are kept.
  const again = sales ? null : await openAfterNote(fyo, note);
  for (const [k, w] of again ? wanted : []) {
    const key = `${w.item}\u0000${w.batch}`;
    const open = again!.units.get(key);
    if (open === undefined) continue;
    const goes = Math.max(
      0,
      Math.min(w.quantity, q(open - (drafted.get(key) ?? 0)))
    );
    again!.units.set(key, q(open - goes));
    if (goes === w.quantity) continue;
    notReturned.push({
      item: w.item,
      batch: w.batch || null,
      quantity: q(w.quantity - goes),
      message: `${q(w.quantity - goes)} of ${w.item}${
        w.batch ? ` (batch ${w.batch})` : ''
      } ${
        again!.bills.length
          ? `are billed again (${again!.bills.join(
              ', '
            )}), so they don't go back for ${
              input.creditNote
            }; if they do go back, enter a debit note for the new bill first`
          : `went back already, or a bill is for them, so they don't go back for ${input.creditNote}`
      }`,
    });
    w.quantity = goes;
    if (!goes) wanted.delete(k);
  }
  // Issue 364: goods that had gone before their bill don't go back again.
  const gone = await goneBeforeBill(fyo, input.invoiceType, invoice);
  let wayOn: string | null = null;
  for (const [k, w] of gone ? wanted : []) {
    const key = goodsKey(w);
    const g = gone!.get(key);
    if (!g?.names.length || again?.units.has(key)) continue;
    const goes = Math.min(w.quantity, g.open);
    g.open = q(g.open - goes);
    if (goes === w.quantity) continue;
    const less = q(w.quantity - goes);
    wayOn ??= sales ? '' : await otherNoteFirst(fyo, input.creditNote, invoice);
    notReturned.push({
      item: w.item,
      batch: w.batch || null,
      quantity: less,
      message: `${less} of ${w.item}${
        w.batch ? ` (batch ${w.batch})` : ''
      } went back already, before they were billed (${g.names.join(
        ', '
      )}), so they don't go back again for ${input.creditNote}${wayOn}`,
    });
    w.quantity = goes;
    if (!goes) wanted.delete(k);
  }
  // Issue 415: a bill entered after debit notes, for goods of one of them.
  for (const w of wanted.values()) {
    const at = w.prices.find((x) => x.units > 0 && x.after)?.after;
    if (!at || at.prices.length < 2 || w.serial) continue;
    const note = input.creditNote;
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${invoice} can be for ${w.item} at ${
        at.prices.length
      } different prices, so Pacioli can't tell which goods go back for ${note}. ${
        at.notes.length
          ? `Ask the Human which ones go back, by their price on the goods receipt. Then draft the goods return for the earlier debit note that they belong to, not for ${note}: ${at.notes.join(
              ' or '
            )}.${
              at.notes.length > 1
                ? ' If goods of more than one of them go back, draft and post a goods return for each, one after the other. Compare each draft with the goods before you ask for its approval: if it has more units at a price than go back at that price, discard it, start with another of these debit notes, and then draft the first one again.'
                : ''
            }`
          : 'Ask your accountant before any goods go back'
      }`
    );
  }
  const noteDay = toCalendarDate(note.date as Date | string) ?? '';
  const day = input.date ?? noteDay;
  const movedOn = (s: Source) => storedCalendarDate(s.date) ?? '';
  const inOrder = [
    ...sources.filter((s) => movedOn(s) <= day),
    ...sources.filter((s) => movedOn(s) > day),
  ];
  const picked = new Map<string, { source: Source; lines: SourceLine[] }>();
  for (const w of wanted.values()) {
    if (w.serial) {
      notReturned.push({
        item: w.item,
        batch: w.batch || null,
        quantity: w.quantity,
        message: `${w.item} has serial numbers: draft its return from its ${sourceWord} by hand, naming them`,
      });
      continue;
    }
    let rest = w.quantity;
    let ever = 0;
    // #42 (verifier-2 r76): first the source lines with the note line's
    // cost centre and project, then the item's others; each pass latest
    // source first, its last line first. Without dimensions anywhere, the
    // first pass is the order as before.
    const sameDims = (l: SourceLine) =>
      l.costCenter === w.costCenter && l.project === w.project;
    /** Its draft lines, each of one of a source's. */
    const mine = new Map<SourceLine, SourceLine>();
    const takeFrom = (s: Source, l: SourceLine, most: number) => {
      const take = q(Math.min(rest, l.left, most));
      if (!(take > 0)) return 0;
      l.left = q(l.left - take);
      rest = q(rest - take);
      const p = picked.get(s.name) ?? { source: s, lines: [] };
      const same = mine.get(l);
      if (same) same.left = q(same.left + take);
      else {
        mine.set(l, { ...l, left: take });
        p.lines.push(mine.get(l)!);
      }
      picked.set(s.name, p);
      return take;
    };
    const linesOf = (s: Source) =>
      [...s.lines]
        .reverse()
        .filter((l) => l.item === w.item && (!w.batch || l.batch === w.batch));
    // Issue 358: goods go back at the price of their line, so where the bill or
    // a receipt has several, those of the note's lines come first
    // (notePrices.ts). Else the last receipt's goods do, whatever they cost.
    if (
      !sales &&
      (w.prices.some((x) => isAtSeveral(fyo, x)) ||
        sources.some((s) => new Set(linesOf(s).map(rateOf)).size > 1))
    )
      for (const by of [0, 1] as const)
        for (const noted of w.prices)
          for (const pass of [true, false])
            for (const s of inOrder) {
              const its = linesOf(s);
              const rates = ratesIn(fyo, s, [...its].reverse(), noted, by);
              for (const l of its)
                if (rates.includes(rateOf(l)) && sameDims(l) === pass) {
                  const took = takeFrom(s, l, noted.units);
                  noted.units = q(noted.units - took);
                }
            }
    for (const pass of [true, false]) {
      for (const s of inOrder) {
        const its = linesOf(s).filter((l) => sameDims(l) === pass);
        ever += its.length;
        for (const l of its) {
          if (!(rest > 0)) {
            break;
          }
          takeFrom(s, l, rest);
        }
        if (!(rest > 0)) {
          break;
        }
      }
      if (!(rest > 0)) {
        break;
      }
    }
    if (rest > 0) {
      const what = `${w.item}${w.batch ? ` (batch ${w.batch})` : ''}`;
      notReturned.push({
        item: w.item,
        batch: w.batch || null,
        quantity: rest,
        message: ever
          ? `${rest} of ${what}: ${invoice}'s ${sourceWord}s have no more left to return (what they ${delivered}, less their returns); ${
              rest === w.quantity ? 'none' : `${q(w.quantity - rest)}`
            } of the ${w.quantity} go back`
          : `${what}: ${invoice} was invoiced and never ${delivered}, so no goods go back; the ${noteWord} alone is the answer`,
      });
    }
  }
  if (!picked.size) {
    throw new StockLinkError(
      'NOTHING_TO_RETURN',
      `${input.creditNote}: no goods go back. ${notReturned
        .map((n) => n.message)
        .join('; ')}`
    );
  }

  const dayFor = (s: Source) => (movedOn(s) > day ? movedOn(s) : day);
  const its = sources.filter((s) => picked.has(s.name));
  const later = its.filter((s) => movedOn(s) > day);
  const { lockDate } = await getPeriodLock(fyo);
  const open = lockDate
    ? DateTime.fromISO(lockDate).plus({ days: 1 }).toISODate()
    : '';
  /** By then all of these goods had moved, and the books are open. */
  const fits = [open, ...its.map(movedOn)].sort().pop()!;
  const first = its.map(dayFor).sort()[0];
  const isOtherYear =
    Boolean(lockDate) && (await fiscalYearOf(fyo, first)).end < fits;
  const isOpen = fits === open;
  const askFirst = `The first ${
    isOpen ? 'open day' : `open day by which all were ${delivered}`
  }, ${fits}, is in another financial year: ask your accountant before the goods go back on it`;
  if (input.date && later.length) {
    // Without a day it would be refused for the closed period.
    const isClosed = lockDate && noteDay <= lockDate;
    const way = isOtherYear
      ? askFirst
      : isClosed
      ? `Give ${fits} or a later day`
      : `Give ${fits} or a later day, or leave the date out: each return is then of the ${noteWord}'s day, or of the day its goods were ${delivered} when that is later`;
    throw new StockLinkError(
      'DATE',
      `The goods can't go back on ${day}, before they were ${delivered}: ${later
        .map((s) => `${s.name} is of ${movedOn(s)}`)
        .join(', ')}. ${
        isClosed ? `The books are closed up to ${lockDate}. ` : ''
      }${way}. Nothing was saved`,
      { field: 'date' }
    );
  }
  // No other day is taken silently: it can be in another month or year.
  if (lockDate && first <= lockDate) {
    throw new StockLinkError(
      'DATE',
      `The goods would go back on ${first}, and the books are closed up to ${lockDate}. ${
        isOtherYear
          ? askFirst
          : `Ask the Human whether they go back on ${fits}, the first open day${
              isOpen ? '' : ` by which all of them were ${delivered}`
            }, and then send date: "${fits}"`
      }. An approver can also reopen the period, with a reason. Nothing was saved`,
      { field: 'date', lockDate }
    );
  }
  const drafts = await withDbTransaction(fyo, async () => {
    const out: DraftedReturn[] = [];
    // One per source, the latest first.
    for (const s of sources) {
      const p = picked.get(s.name);
      if (!p) {
        continue;
      }
      const { source, lines } = p;
      const doc = await draftReturnOf(fyo, transferType, source, lines, {
        party: note.party,
        date: dayFor(s),
        backReference: input.creditNote,
      });
      out.push({
        schemaName: transferType,
        name: doc.name!,
        date: dayFor(s),
        returnAgainst: source.name,
        ...(movedOn(s) > day ? { movedOn: movedOn(s) } : {}),
        lines: lineSummary(doc),
      });
    }
    return out;
  });
  const warnings: ReturnWarning[] = [];
  const others = (
    await otherReturnsOf(
      fyo,
      input.invoiceType,
      sources.map((s) => s.name)
    )
  ).filter((o) => !gone?.get(goodsKey(o))?.isTold);
  if (others.length) {
    warnings.push({
      code: 'OTHER_RETURNS',
      message: `${invoice}'s ${sourceWord}s have returns made from no ${noteWord}: ${others
        .map(
          (o) =>
            `${o.name}${o.posted ? '' : ' (draft)'} takes back ${
              o.quantity
            } of ${o.item} from ${o.returnAgainst}`
        )
        .join('; ')}. If one was for ${
        input.creditNote
      }'s goods, they'd go back twice: remove one before approving.`,
      returns: others,
    });
  }
  return { drafts, notReturned, warnings };
}

/**
 * The posted shipments (receipts) that delivered `invoice`, latest first,
 * each line with what is left to return.
 */
export async function sourcesOf(
  fyo: Fyo,
  invoiceType: 'SalesInvoice' | 'PurchaseInvoice',
  invoice: string
): Promise<Source[]> {
  const transferType = INVOICE_TO_TRANSFER[invoiceType];
  const fields = ['name', 'date', 'created', 'order', 'backReference'];
  const live = (r: Raw) => !str(r.returnAgainst);
  const header = [...fields, 'returnAgainst'];
  // Made from the invoice.
  const fromInvoice = (await fyo.db.getAllRaw(transferType, {
    fields: header,
    filters: { backReference: invoice, submitted: true, cancelled: false },
  })) as Raw[];
  // The one the invoice was made from.
  const madeFrom = str(
    (
      (await fyo.db.getAllRaw(invoiceType, {
        fields: ['backReference'],
        filters: { name: invoice },
      })) as Raw[]
    )[0]?.backReference
  );
  const fromSource = madeFrom
    ? ((await fyo.db.getAllRaw(transferType, {
        fields: header,
        filters: { name: madeFrom, submitted: true, cancelled: false },
      })) as Raw[])
    : [];
  // The same order lines, not made from another invoice.
  const orderItems = [
    ...new Set(
      (
        (await fyo.db.getAllRaw(`${invoiceType}Item`, {
          fields: ['orderItem'],
          filters: { parent: invoice },
        })) as Raw[]
      )
        .map((r) => str(r.orderItem))
        .filter(Boolean)
    ),
  ];
  const orderParents = orderItems.length
    ? [
        ...new Set(
          (
            (await fyo.db.getAllRaw(`${transferType}Item`, {
              fields: ['parent'],
              filters: { orderItem: ['in', orderItems] },
            })) as Raw[]
          ).map((r) => str(r.parent))
        ),
      ]
    : [];
  const fromOrder = (
    orderParents.length
      ? ((await fyo.db.getAllRaw(transferType, {
          fields: header,
          filters: {
            name: ['in', orderParents],
            submitted: true,
            cancelled: false,
          },
        })) as Raw[])
      : []
  ).filter((r) => !str(r.backReference) || str(r.backReference) === invoice);

  const byName = new Map<string, { row: Raw; orderOnly: boolean }>();
  for (const r of [...fromInvoice, ...fromSource].filter(live)) {
    byName.set(str(r.name), { row: r, orderOnly: false });
  }
  for (const r of fromOrder.filter(live)) {
    if (!byName.has(str(r.name))) {
      byName.set(str(r.name), { row: r, orderOnly: true });
    }
  }
  if (!byName.size) {
    return [];
  }
  const names = [...byName.keys()];
  const sources = await sourceLines(
    fyo,
    transferType,
    names.map((name) => {
      const { row } = byName.get(name)!;
      return {
        name,
        date: str(row.date),
        created: str(row.created),
        order: str(row.order),
      };
    }),
    {
      isByPrice: invoiceType === 'PurchaseInvoice',
      isMine: (name, r) =>
        !byName.get(name)!.orderOnly || orderItems.includes(str(r.orderItem)),
    }
  );
  for (const s of sources)
    s.isOfBill = str(byName.get(s.name)!.row.backReference) === invoice;
  return latestFirst(sources, await stockDatesUpdatedAt(fyo));
}

/**
 * Shipments or receipts, the latest first: the stock ledger's order
 * (stockOrder.ts), turned round.
 */
export function latestFirst<
  T extends { name: string; date: string; created: string }
>(documents: T[], updatedAt: string | null): T[] {
  const given = [...documents].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.created.localeCompare(b.created) ||
      a.name.localeCompare(b.name)
  );
  return inStockOrder(given, updatedAt).reverse();
}

/**
 * The returns against `sources` (not cancelled) made from no credit or
 * debit note: by hand (getReturnDoc carries the source's invoice, if any,
 * as its backReference), not by this function.
 */
async function otherReturnsOf(
  fyo: Fyo,
  invoiceType: 'SalesInvoice' | 'PurchaseInvoice',
  sources: string[]
): Promise<OtherReturn[]> {
  if (!sources.length) {
    return [];
  }
  const transferType = INVOICE_TO_TRANSFER[invoiceType];
  const returns = (await fyo.db.getAllRaw(transferType, {
    fields: ['name', 'returnAgainst', 'backReference', 'submitted'],
    filters: { returnAgainst: ['in', sources], cancelled: false },
  })) as Raw[];
  const refs = [
    ...new Set(returns.map((r) => str(r.backReference)).filter(Boolean)),
  ];
  const notes = new Set(
    refs.length
      ? (
          (await fyo.db.getAllRaw(invoiceType, {
            fields: ['name', 'returnAgainst'],
            filters: { name: ['in', refs] },
          })) as Raw[]
        )
          .filter((r) => str(r.returnAgainst))
          .map((r) => str(r.name))
      : []
  );
  const hand = returns.filter((r) => !notes.has(str(r.backReference)));
  if (!hand.length) {
    return [];
  }
  const head = new Map(hand.map((r) => [str(r.name), r]));
  const out = new Map<string, OtherReturn>();
  for (const r of (await fyo.db.getAllRaw(`${transferType}Item`, {
    fields: ['parent', 'item', 'batch', 'quantity'],
    filters: { parent: ['in', [...head.keys()]] },
    orderBy: 'idx',
    order: 'asc',
  })) as Raw[]) {
    const h = head.get(str(r.parent))!;
    const k = `${str(r.parent)}\u0000${lineKey(str(r.item), str(r.batch))}`;
    const o = out.get(k) ?? {
      name: str(r.parent),
      returnAgainst: str(h.returnAgainst),
      item: str(r.item),
      batch: str(r.batch) || null,
      quantity: 0,
      posted: !!Number(h.submitted),
    };
    o.quantity = q(o.quantity - Number(r.quantity ?? 0));
    out.set(k, o);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** What a bill's notes still send back, of goods that went without a note. */
interface Gone {
  open: number;
  /** The returns posted before the bill, without a note. */
  names: string[];
  /** What each return was for is told: none is to be looked at. */
  isTold: boolean;
}

/**
 * Issue 364: for an invoice made from its receipt or shipment, the goods that
 * went back without a note, by item and batch. Those that had gone when it was
 * billed count for its note where it bills them all the same. Null for others.
 */
async function goneBeforeBill(
  fyo: Fyo,
  invoiceType: 'SalesInvoice' | 'PurchaseInvoice',
  invoice: string
): Promise<Map<string, Gone> | null> {
  const transferType = INVOICE_TO_TRANSFER[invoiceType] as TransferType;
  const name = str(await fyo.getValue(invoiceType, invoice, 'backReference'));
  if (!name || !(await fyo.db.exists(transferType, name))) return null;
  const now = await goodsBackOf(fyo, transferType, { name, date: '' });
  const hand = now.returns.filter((r) => !r.note);
  if (!hand.length) return null;
  const times = await postedAt(fyo, [invoice, ...hand.map((r) => r.name)]);
  // Of free goods it posts no amounts: then its stock entries say when.
  const isPosted = hand.filter((r) => r.isPosted && !times.has(r.name));
  for (const e of isPosted.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: ['referenceName', 'created'],
        filters: {
          referenceType: transferType,
          referenceName: ['in', isPosted.map((r) => r.name)],
        },
      })) as { referenceName: string; created: string }[])
    : [])
    times.set(e.referenceName, String(e.created));
  const billedAt = times.get(invoice) ?? '';
  const isEarly = (r: GoodsReturn) =>
    r.isPosted && (times.get(r.name) ?? '~') < billedAt;
  const out = new Map<string, Gone>();
  for (const [key, g] of now.goods) {
    const of = (keep: (r: GoodsReturn) => boolean) =>
      now.returns
        .filter(keep)
        .flatMap((r) => r.lines)
        .filter((l) => goodsKey(l) === key)
        .reduce((a, l) => a + l.units, 0);
    const others = of((r) => !r.note);
    const early = of((r) => !r.note && isEarly(r));
    out.set(key, {
      open: openForNotes({
        came: g.came,
        onBills: g.onBills,
        noted: g.noted,
        forNotes: of((r) => Boolean(r.note)),
        others: early,
      }),
      names: hand
        .filter((r) => isEarly(r) && r.lines.some((l) => goodsKey(l) === key))
        .map((r) => r.name),
      isTold: others === early || g.onBills <= q(g.came - others),
    });
  }
  return out;
}

/**
 * Issue 452: the note counts as that of goods at another price, which went back
 * before it. What to do first if it is for other goods.
 */
async function otherNoteFirst(fyo: Fyo, note: string, invoice: string) {
  const { PurchaseInvoice } = ModelNameEnum;
  const receipt = str(
    await fyo.getValue(PurchaseInvoice, invoice, 'backReference')
  );
  const on = receipt ? await onReceipt(fyo, receipt) : null;
  const its = (on?.pairs ?? []).filter((x) => x.note === note);
  if (!its.length) return '';
  const names = [...new Set(its.map((x) => x.back))].join(', ');
  return `. If ${note} is for other goods than ${names}, the debit note for the goods of ${names} is missing: enter that one first, then draft this goods return again`;
}
