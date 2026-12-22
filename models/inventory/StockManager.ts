import { Fyo, t } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { StockLedgerEntry } from './StockLedgerEntry';
import { SMDetails, SMIDetails, SMTransferDetails } from './types';
import { getSerialNumbers } from './helpers';
import { StockDocument, TooFewGoodsError } from './stockWorth';
import { isShort, quantityText, shortBy, Total } from './quantities';
import { getItemVisibility } from 'models/helpers';
import { roundHalfAwayFromZero } from 'utils/currency';
import {
  LaterEntry,
  decimalsOf,
  splitLotsOverUnits,
  stockQuantityAround,
} from './valuation';
import { storedCalendarDate } from 'utils/dates';

/** Issue 194: the lines of the same document that count beside one. */
interface DocumentLines {
  before: SMIDetails[];
  all: SMIDetails[];
}

/** What `lines` change of an item at a location (and batch, or serials). */
function changeBy(
  lines: SMIDetails[],
  of: {
    item: string;
    location: string;
    batch?: string;
    serialNumbers: string[];
  }
): number {
  const change = new Total();
  for (const line of lines) {
    if (line.item !== of.item) continue;
    if (of.batch && line.batch !== of.batch) continue;
    let quantity = line.quantity;
    if (of.serialNumbers.length) {
      const shared = getSerialNumbers(line.serialNumber ?? '').filter((s) =>
        of.serialNumbers.includes(s)
      ).length;
      quantity = quantity < 0 ? -shared : shared;
    }
    if (line.fromLocation === of.location) change.add(-quantity);
    if (line.toLocation === of.location) change.add(quantity);
  }
  return change.value;
}

export class StockManager {
  /**
   * The Stock Manager manages a group of Stock Manager Items
   * all of which would belong to a single transaction such as a
   * single Stock Movement entry.
   */

  items: StockManagerItem[];
  details: SMDetails;

  isCancelled: boolean;
  /** Issue 281: a cancel asked as if these (`sourceOf`) were cancelled. */
  without?: Set<string>;
  fyo: Fyo;

  constructor(details: SMDetails, isCancelled: boolean, fyo: Fyo) {
    this.items = [];
    this.details = details;
    this.isCancelled = isCancelled;
    this.fyo = fyo;
  }

  async validateTransfers(transferDetails: SMTransferDetails[]) {
    const detailsList = transferDetails.map((d) => this.#getSMIDetails(d));
    for (const [i, details] of detailsList.entries()) {
      await this.#validate(details, this.#otherLines(detailsList, i));
    }
  }

  async createTransfers(transferDetails: SMTransferDetails[]) {
    const detailsList = transferDetails.map((d) => this.#getSMIDetails(d));
    for (const [i, details] of detailsList.entries()) {
      await this.#validate(details, this.#otherLines(detailsList, i));
    }

    for (const details of detailsList) {
      this.#createTransfer(details);
    }

    await this.#sync();
  }

  async cancelTransfers() {
    const { referenceName, referenceType } = this.details;
    await this.fyo.db.deleteAll(ModelNameEnum.StockLedgerEntry, {
      referenceType,
      referenceName,
    });
  }

  async validateCancel(transferDetails: SMTransferDetails[]) {
    const reverse = transferDetails.map((d) => ({
      item: d.item,
      rate: d.rate,
      quantity: d.quantity,
      fromLocation: d.toLocation,
      toLocation: d.fromLocation,
      isReturn: d.isReturn,
    }));
    await this.validateTransfers(reverse);
    // Issue 194: the item as a whole isn't enough, as another batch or serial
    // number in stock hides the one that has gone out.
    for (const key of ['batch', 'serialNumber'] as const) {
      if (!transferDetails.some((d) => d[key])) continue;
      await this.validateTransfers(
        reverse.map((d, i) => ({ ...d, [key]: transferDetails[i][key] }))
      );
    }
  }

  async #sync() {
    for (const item of this.items) {
      await item.sync();
    }
  }

  #createTransfer(details: SMIDetails) {
    const item = new StockManagerItem(details, this.fyo);
    item.transferStock();
    this.items.push(item);
  }

  #getSMIDetails(transferDetails: SMTransferDetails): SMIDetails {
    return Object.assign({}, this.details, transferDetails);
  }

  /**
   * Issue 194: the document's other lines that count for line `i`: posting,
   * those before it, in the order they are posted and valued (what one brings
   * in a later one may take); cancelling, all of them, as they go together.
   */
  #otherLines(detailsList: SMIDetails[], i: number): DocumentLines {
    return {
      before: detailsList.filter((_, j) =>
        this.isCancelled ? j !== i : j < i
      ),
      all: detailsList.filter((_, j) => j !== i),
    };
  }

  async #validate(details: SMIDetails, others: DocumentLines) {
    this.#validateRate(details);
    await this.#validateQuantity(details);
    this.#validateLocation(details);
    await this.#validateStockAvailability(details, others);
  }

  async #validateQuantity(details: SMIDetails) {
    const itemVisibility = await getItemVisibility(this.fyo);
    if (itemVisibility !== 'Inventory Items') {
      return;
    }

    if (!details.quantity) {
      throw new ValidationError(t`Quantity needs to be set`);
    }
    if (!details.isReturn && details.quantity <= 0) {
      throw new ValidationError(
        t`Quantity (${details.quantity}) has to be greater than zero`
      );
    }
  }

  #validateRate(details: SMIDetails) {
    if (!details.rate) {
      throw new ValidationError(t`Rate needs to be set`);
    }

    if (details.rate.lt(0)) {
      throw new ValidationError(
        t`Rate (${details.rate.float}) has to be greater than zero`
      );
    }
  }

  #validateLocation(details: SMIDetails) {
    if (details.fromLocation) {
      return;
    }

    if (details.toLocation) {
      return;
    }

    throw new ValidationError(t`Both From and To Location cannot be undefined`);
  }

  /**
   * Issue 194: a cancel that takes stock away (`change`, below 0) where an
   * earlier version had already let it go below zero: says since when, and
   * what makes the cancel possible.
   */
  async #assertNotBelowZero(
    of: {
      item: string;
      location: string;
      batch?: string;
      serialNumber?: string;
    },
    day: string,
    change: number
  ) {
    const { later } = await stockQuantityAround(this.fyo, {
      ...of,
      date: '',
      without: this.without,
    });
    const balance = new Total();
    const days: { date: string; balance: number }[] = [];
    for (const { date, quantity } of later) {
      balance.add(quantity);
      if (days.at(-1)?.date === date) days.pop();
      days.push({ date, balance: balance.value });
    }
    let since = days.findIndex((d) => d.date >= day && isShort(0, d.balance));
    if (since < 0) return;
    while (since > 0 && isShort(0, days[since - 1].balance)) since--;
    const missing = Math.max(
      ...days
        .slice(since)
        .map((d) => shortBy(0, d.balance + (d.date >= day ? change : 0)))
    );
    const { date } = days[since];
    // After the cancelled document's own day, entries count in the order they
    // were posted: a receipt recorded now for that day comes too late in it.
    const by = day >= date ? t`${date} or earlier` : t`before ${date}`;
    const which = of.serialNumber
      ? t`${of.item}, serial number ${of.serialNumber},`
      : of.batch
      ? t`${of.item}, batch ${of.batch},`
      : of.item;
    throw new ValidationError(
      [
        t`Insufficient Quantity.`,
        t`${which} went below zero in ${of.location} on ${date}, and this cancel would take it further down. Nothing was cancelled.`,
        t`First put that right: cancel the document that took out too much, or record the receipt of ${missing} that is missing, dated ${by}. Then cancel this one again.`,
      ].join('\n')
    );
  }

  async #validateStockAvailability(details: SMIDetails, others: DocumentLines) {
    const trackItem = await this.fyo.getValue(
      ModelNameEnum.Item,
      details.item,
      'trackItem'
    );

    // Pacioli (lead r11 decision 3): a purchase return takes stock out of
    // its "to" location (a negative quantity there), and gets the same
    // check as an issue, at its date and every later one. Upstream checked
    // only "from" locations, so a back-dated return could leave stock
    // negative.
    const takesOut =
      !!details.isReturn &&
      !details.fromLocation &&
      !!details.toLocation &&
      details.quantity < 0;
    const location = takesOut ? details.toLocation : details.fromLocation;
    const quantity = takesOut ? -details.quantity : details.quantity;
    if (!location || !trackItem) {
      return;
    }

    const date = details.date.toISOString();
    const formattedDate = this.fyo.format(details.date, 'Datetime');
    const batch = details.batch || undefined;
    const serialNumbers = getSerialNumbers(details.serialNumber ?? '');

    // Pacioli (#18, r7 item 4): by calendar date in the company's time
    // zone, entries of the same day in posting order (upstream compared
    // UTC datetimes strictly, so a receipt posted earlier the same day did
    // not count). Serial numbers keep upstream's per-serial check.
    // A cancel checks each number on its own, at every later entry: it may
    // have gone out and come back (issue 194).
    if (this.isCancelled && serialNumbers.length > 1) {
      for (const serialNumber of serialNumbers) {
        await this.#validateStockAvailability(
          { ...details, serialNumber, quantity: Math.sign(details.quantity) },
          others
        );
      }
      return;
    }
    const day = storedCalendarDate(details.date) ?? '';
    const around =
      serialNumbers.length && !this.isCancelled
        ? null
        : await stockQuantityAround(this.fyo, {
            item: details.item,
            location,
            batch,
            serialNumber: serialNumbers[0],
            date: day,
            without: this.without,
          });
    let quantityBefore =
      around?.before ??
      (await this.fyo.db.getStockQuantity(
        details.item,
        location,
        undefined,
        date,
        batch,
        serialNumbers
      )) ??
      0;

    const ownKey = { item: details.item, location, batch, serialNumbers };
    if (this.isCancelled && around) {
      const change = changeBy(others.all, ownKey) - quantity;
      // It takes nothing away in all: never refused, also below zero.
      if (!isShort(0, change)) return;
      await this.#assertNotBelowZero(
        {
          item: details.item,
          location,
          batch,
          serialNumber: serialNumbers[0],
        },
        day,
        change
      );
    }
    quantityBefore += changeBy(others.before, ownKey);

    const batchMessage = !!batch ? t` in Batch ${batch}` : '';

    const of = { item: details.item, location };
    if ((takesOut || !details.isReturn) && isShort(quantity, quantityBefore)) {
      throw new TooFewGoodsError(
        [
          t`Insufficient Quantity.`,
          t`Additional quantity (${shortBy(
            quantity,
            quantityBefore
          )}) required${batchMessage} to make outward transfer of item ${
            details.item
          } from ${location} on ${formattedDate}`,
        ].join('\n'),
        { ...of, short: shortBy(quantity, quantityBefore), date: day }
      );
    }

    if (around) {
      // Pacioli (#18, verifier-2 r21): the running balance must stay at or
      // above 0 at every later entry, not only their net: a back-dated
      // outward entry must not take stock a later-dated one already took.
      // Issue 194: and the whole document against each of them.
      const balance = new Total(around.before)
        .add(changeBy(others.all, ownKey))
        .add(-quantity);
      const start = balance.value;
      for (const later of around.later) {
        balance.add(later.quantity);
        if (isShort(0, balance.value)) {
          throw new TooFewGoodsError(
            [
              t`Insufficient Quantity.`,
              t`Taking ${quantity} of ${
                details.item
              }${batchMessage} from ${location} on ${formattedDate} would leave ${
                later.referenceType
              } ${later.referenceName} (${later.date}) short by ${shortBy(
                0,
                balance.value
              )}: a later-dated entry already uses that stock.`,
            ].join('\n'),
            {
              ...of,
              short: shortBy(0, balance.value),
              date: later.date,
              later,
              allShort: allShort(start, around.later),
            }
          );
        }
      }
      return;
    }

    const quantityAfter = await this.fyo.db.getStockQuantity(
      details.item,
      location,
      details.date.toISOString(),
      undefined,
      batch,
      serialNumbers
    );

    if (quantityAfter === null) {
      // No future transactions
      return;
    }

    const quantityRemaining = quantityBefore - quantity;
    const futureQuantity = quantityRemaining + quantityAfter;
    if (isShort(0, futureQuantity)) {
      throw new ValidationError(
        [
          t`Insufficient Quantity.`,
          t`Transfer will cause future entries to have negative stock.`,
          t`Additional quantity (${shortBy(
            0,
            futureQuantity
          )}) required${batchMessage} to make outward transfer of item ${
            details.item
          } from ${location} on ${formattedDate}`,
        ].join('\n')
      );
    }
  }
}

/**
 * Issue 281: the later documents that are short of goods from `start` on, each
 * once those before it are cancelled. In one read, as there can be thousands.
 */
function allShort(start: number, later: LaterEntry[]): StockDocument[] {
  const id = (e: LaterEntry) => `${e.referenceType}\u0000${e.referenceName}`;
  const balance = new Total(start);
  /** What each document has moved here so far. */
  const moved = new Map<string, Total>();
  const out = new Map<string, StockDocument>();
  for (const e of later) {
    if (out.has(id(e))) continue;
    balance.add(e.quantity);
    const own = moved.get(id(e)) ?? new Total();
    moved.set(id(e), own.add(e.quantity));
    if (!isShort(0, balance.value)) continue;
    const { date, referenceType, referenceName } = e;
    out.set(id(e), { date, referenceType, referenceName });
    balance.add(-own.value);
  }
  return [...out.values()];
}

class StockManagerItem {
  /**
   * The Stock Manager Item is used to move stock to and from a location. It
   * updates the Stock Queue and creates Stock Ledger Entries.
   *
   * 1. Get existing stock Queue
   * 5. Create Stock Ledger Entry
   * 7. Insert Stock Ledger Entry
   */

  date: Date;
  item: string;
  rate: Money;
  quantity: number;
  referenceName: string;
  referenceType: string;
  fromLocation?: string;
  toLocation?: string;
  batch?: string;
  serialNumber?: string;
  outValue?: Money | null;
  inValue?: Money | null;
  /** Lead r10 item 1: a linked purchase return's receipt (outward). */
  lot?: string | null;
  lots?: { source: string; quantity: number }[] | null;

  stockLedgerEntries?: StockLedgerEntry[];

  fyo: Fyo;

  constructor(details: SMIDetails, fyo: Fyo) {
    this.date = details.date;
    this.item = details.item;
    this.rate = details.rate;
    this.quantity = details.quantity;
    this.fromLocation = details.fromLocation;
    this.toLocation = details.toLocation;
    this.referenceName = details.referenceName;
    this.referenceType = details.referenceType;
    this.batch = details.batch;
    this.serialNumber = details.serialNumber;
    this.outValue = details.outValue ?? null;
    this.inValue = details.inValue ?? null;
    this.lot = details.lot ?? null;
    this.lots = details.lots ?? null;

    this.fyo = fyo;
  }

  transferStock() {
    this.#clear();
    this.#moveStockForBothLocations();
  }

  async sync() {
    const sles = [
      this.stockLedgerEntries?.filter((s) => s.quantity! <= 0),
      this.stockLedgerEntries?.filter((s) => s.quantity! > 0),
    ]
      .flat()
      .filter(Boolean);

    for (const sle of sles) {
      await sle!.sync();
    }
  }

  #moveStockForBothLocations() {
    if (this.fromLocation) {
      this.#moveStockForSingleLocation(this.fromLocation, true);
    }

    if (this.toLocation) {
      this.#moveStockForSingleLocation(this.toLocation, false);
    }
  }

  #moveStockForSingleLocation(location: string, isOutward: boolean) {
    let quantity: number = this.quantity;
    if (quantity === 0) {
      return;
    }

    const serialNumbers = getSerialNumbers(this.serialNumber ?? '');
    if (serialNumbers.length) {
      const snStockLedgerEntries = this.#getSerialNumberedStockLedgerEntries(
        location,
        isOutward,
        serialNumbers,
        quantity
      );

      this.stockLedgerEntries?.push(...snStockLedgerEntries);
      return;
    }

    if (isOutward) {
      quantity = -quantity;
    }

    const stockLedgerEntry = this.#getStockLedgerEntry(
      location,
      quantity,
      undefined,
      this.#valueOf(quantity),
      isOutward
    );
    this.stockLedgerEntries?.push(stockLedgerEntry);
  }

  /**
   * Pacioli (#18, r7 item 4): the stored value of an entry, signed like
   * its quantity: the line's value out (an outward entry) or in. #63 (lead
   * r47): as computed, so the stock ledger and the posting read the same
   * number (an outflow's cost is never negative: valuation.ts refuses one).
   */
  #valueOf(entryQuantity: number): Money | null {
    const v = entryQuantity < 0 ? this.outValue : this.inValue;
    if (!v) {
      return null;
    }
    return entryQuantity < 0 ? v.neg() : v;
  }

  #getSerialNumberedStockLedgerEntries(
    location: string,
    isOutward: boolean,
    serialNumbers: string[],
    quantity: number
  ): StockLedgerEntry[] {
    // Pacioli (#20, verifier-2 r24): one entry per serial, signed by the
    // side and by the line's sign, as the plain path signs it: out of the
    // "from" side −1, into the "to" side +1; a return's negative quantity
    // reverses it (a shipment return +1 back in, a purchase return −1 back
    // out). Frappe Books gave any negative quantity +1, so a serial-numbered
    // purchase return added the unit to stock instead of removing it.
    quantity = (isOutward ? -1 : 1) * (quantity < 0 ? -1 : 1);

    // A line's value is split over its serial numbers, the last taking the
    // rest, so the entries add up to the line exactly.
    const total = this.#valueOf(quantity);
    const n = serialNumbers.length;
    let given = this.fyo.pesa(0);
    // #63 (verifier-2 r62): each row records its own unit's lot, so a
    // row's lots add up to its quantity (1).
    const ownLots = splitLotsOverUnits(
      this.lots,
      serialNumbers.map(() => 1)
    );
    return serialNumbers.map((sn, i) => {
      let value: Money | null = null;
      if (total) {
        value =
          i === n - 1
            ? total.sub(given)
            : roundHalfAwayFromZero(total.div(String(n)), this.#decimals());
        given = given.add(value);
      }
      return this.#getStockLedgerEntry(
        location,
        quantity,
        sn,
        value,
        isOutward,
        ownLots[i]
      );
    });
  }

  #decimals(): number {
    return decimalsOf(this.fyo);
  }

  #getStockLedgerEntry(
    location: string,
    quantity: number,
    serialNumber?: string,
    value?: Money | null,
    fromSide = false,
    lots: { source: string; quantity: number }[] | null | undefined = this.lots
  ): StockLedgerEntry {
    // Pacioli (#18, verifier-2 r20): an entry with a stored value carries
    // its value per unit as its rate (not a shipment's selling rate), so
    // Frappe Books' stock reports read the same cost.
    const rate =
      value && quantity !== 0
        ? value.abs().div(quantityText(Math.abs(quantity)))
        : this.rate;
    return this.fyo.doc.getNewDoc(ModelNameEnum.StockLedgerEntry, {
      date: this.date,
      item: this.item,
      rate,
      ...(value ? { value } : {}),
      ...(this.lot && quantity < 0 ? { lot: this.lot } : {}),
      // Lead r12 item 2: the lots a shipment took, or a return put back.
      // #63 (lead r47): the lots any outflow took; not on a transfer's or
      // a manufacture's inward "to" side, which takes from no layer.
      ...(lots?.length && (quantity < 0 || fromSide)
        ? { lots: JSON.stringify(lots) }
        : {}),
      batch: this.batch || null,
      serialNumber: serialNumber || null,
      quantity,
      location,
      referenceName: this.referenceName,
      referenceType: this.referenceType,
    }) as StockLedgerEntry;
  }

  #clear() {
    this.stockLedgerEntries = [];
  }
}
