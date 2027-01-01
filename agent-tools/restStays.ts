/**
 * Issue 440: what the owner reads where an amount of a goods return can stay
 * on the cost of goods sold (models/inventory/restStays.ts): beside a
 * customer's return, beside the cancel of a sale, and at Month end. Read live,
 * not signed. It stops nothing.
 */
import type { Fyo } from 'fyo';
import { customerReturnsWrongWay } from 'models/inventory/customerReturnsWrongWay';
import { fiscalYearOf, previousFiscalYear } from 'models/fiscalYear';
import { cancelOrder } from 'models/inventory/cancelOrder';
import { creditFirst } from 'models/inventory/creditFirst';
import { madeThatStays, takenSince } from 'models/inventory/madeStays';
import type { MadeStays } from 'models/inventory/madeStays';
import { notesAfterCancel } from 'models/inventory/notesAfterCancel';
import { notesLeftOff } from 'models/inventory/notesSince';
import { offAfterCancel } from 'models/inventory/offAfterCancel';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { restsThatStay } from 'models/inventory/restStays';
import type { RestStays } from 'models/inventory/restStays';
import { swapsThatStay } from 'models/inventory/swapStays';
import { worthsOutside } from 'models/inventory/worthOutside';
import { usesThatStay } from 'models/inventory/usedStays';
import type { UsedStays } from 'models/inventory/usedStays';
import type { WorthOutside } from 'models/inventory/worthOutside';
import { sourceOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from './helpers';
import { amountIn, dayWords } from './lateBills';
import {
  AND_MORE,
  MADE_STAYS,
  MADE_STAYS_TITLE,
  NOTES_AFTER_CANCEL,
  NOTES_AFTER_CANCEL_LINE,
  NOTES_AFTER_CANCEL_TITLE,
  NOTES_LEFT_OFF,
  NOTES_LEFT_OFF_LINE,
  NOTES_LEFT_OFF_TITLE,
  OFF_AFTER_CANCEL,
  OFF_AFTER_CANCEL_LINE,
  OTHERS_TITLE,
  REST_STAYS,
  REST_STAYS_LINE,
  USED_STAYS,
  USED_STAYS_LINE,
  WORTH_OUTSIDE,
  WORTH_OUTSIDE_LINE,
  WRONG_WAY_LINE,
  madeStaysLine,
  wrongWayWords,
} from './restStaysWords';
import type { Shown } from './restStaysWords';
import type { RestStaysView } from './viewTypes';

const hasAmount = ({ way }: RestStays) => way !== 'unknown' && way !== 'others';
/** The words go by what the lines show. */
const shownOf = (all: RestStays[]): Shown =>
  all.some(hasAmount)
    ? 'amounts'
    : all.some((r) => r.way === 'unknown')
    ? 'unknown'
    : 'others';

const restWords = (shown: Shown, when: 'asked' | 'cancelled') =>
  shown === 'others'
    ? { words: REST_STAYS.others[when], title: OTHERS_TITLE }
    : { words: REST_STAYS[shown] };

const view = (
  fyo: Fyo,
  all: RestStays[],
  when: 'asked' | 'cancelled'
): RestStaysView | null =>
  all.length
    ? {
        lines: all.map(({ item, documents, most, way }) =>
          fillReturnWords(REST_STAYS_LINE[way], {
            item,
            documents: documents.join(', '),
            amount: amountIn(fyo, most),
          })
        ),
        ...restWords(shownOf(all), when),
      }
    : null;

/** The same for goods used or made into others: with the account. */
const usedView = (
  fyo: Fyo,
  all: UsedStays[],
  when: 'asked' | 'cancelled'
): RestStaysView | null =>
  all.length
    ? {
        lines: all.map((r) =>
          fillReturnWords(
            USED_STAYS_LINE[
              r.severalPrices && hasAmount(r) ? 'several' : r.way
            ],
            {
              item: r.item,
              account: r.account,
              documents: r.documents.join(', '),
              amount: amountIn(fyo, r.most),
            }
          )
        ),
        words: USED_STAYS[shownOf(all)][when],
      }
    : null;

/** Issue 443: goods returns that left the stock a wrong value. */
function outsideView(fyo: Fyo, all: WorthOutside[]): RestStaysView | null {
  const lines = all.map(({ item, document, units, value, from, to }) => {
    const way = !units ? 'none' : from.eq(to) ? 'one' : 'several';
    return fillReturnWords(WORTH_OUTSIDE_LINE[way], {
      item,
      document,
      units: String(units),
      value: amountIn(fyo, value),
      from: amountIn(fyo, from.mul(units)),
      to: amountIn(fyo, to.mul(units)),
    });
  });
  return lines.length ? { lines, words: WORTH_OUTSIDE } : null;
}

/** Issue 451: customers' returns that an earlier version posted wrongly. */
async function wrongWayView(
  fyo: Fyo,
  toDate: string
): Promise<RestStaysView | null> {
  const its = await customerReturnsWrongWay(fyo, toDate);
  if (!its) return null;
  const way = its.isExact ? 'exact' : 'unsure';
  return {
    lines: its.returns.map(({ document, items, amount }) =>
      fillReturnWords(WRONG_WAY_LINE[way], {
        document,
        items: items.join(', '),
        amount: amountIn(fyo, amount),
      })
    ),
    words: wrongWayWords(way, its.returns.length > 1),
  };
}

/** So many cancelled documents by name. */
const NAMED = 3;

/**
 * Issue 467: stock whose value is off after a cancel. Only where `toDate` ends
 * a fiscal year: before that, later sales even it out.
 */
async function cancelView(
  fyo: Fyo,
  toDate: string
): Promise<RestStaysView | null> {
  const year = await fiscalYearOf(fyo, toDate);
  if (year.end !== toDate) return null;
  const all = await offAfterCancel(fyo, { fromDate: year.start, toDate });
  if (!all.length) return null;
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  const named = (all: string[]) => {
    const names = all.slice(0, NAMED).join(', ');
    const count = String(all.length - NAMED);
    return all.length > NAMED
      ? fillReturnWords(AND_MORE, { names, count })
      : names;
  };
  const lines = all.map(({ item, off, unsure, made = [], documents }) =>
    fillReturnWords(
      OFF_AFTER_CANCEL_LINE[unsure ?? (off!.isNegative() ? 'low' : 'high')],
      {
        item,
        date: dayWords(toDate),
        amount: off ? amountIn(fyo, fyo.pesa(off.abs().round(decimals))) : '',
        made: named(made),
        documents: named(documents),
      }
    )
  );
  const isKnown = all.some((o) => o.off);
  return { lines, words: OFF_AFTER_CANCEL[isKnown ? 'known' : 'unknown'] };
}
/**
 * The only goods return that all of them name, where it can be cancelled as it
 * stands, and nothing took the material or the goods made since; else none.
 */
async function onlyReturn(fyo: Fyo, all: MadeStays[]): Promise<string | null> {
  const [{ schemaName, name }] = all[0].documents;
  if (schemaName !== ModelNameEnum.PurchaseReceipt) return null;
  if (
    all.some(
      (m) =>
        m.isGone || m.documents.length !== 1 || m.documents[0].name !== name
    )
  )
    return null;
  // Issue 485: billed goods can be sent back again only for a debit note.
  if (await creditFirst(fyo, [{ schemaName, name }])) return null;
  const order = await cancelOrder(
    await fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
  );
  if (!('steps' in order) || order.steps.length || order.keeps.length)
    return null;
  const taken = await takenSince(
    fyo,
    all.flatMap((m) => [m.item, ...m.from]),
    [{ name }],
    new Set([
      sourceOf(schemaName, name),
      ...all.map((m) => sourceOf(ModelNameEnum.StockMovement, m.movement)),
    ]),
    all.map((m) => m.movement)
  );
  return taken.length ? null : name;
}

/** Issue 480: a value that a cancelled production left on what it had made. */
async function madeView(
  fyo: Fyo,
  toDate: string
): Promise<RestStaysView | null> {
  const all = await madeThatStays(fyo, toDate);
  if (!all.length) return null;
  const lines = all.map((m) =>
    fillReturnWords(
      madeStaysLine(
        m.isTransfer ? 'transfer' : 'production',
        m.amount.isNegative() ? 'low' : 'high'
      ),
      {
        ...{ movement: m.movement, finished: m.item },
        material: m.from.join(', '),
        amount: amountIn(fyo, m.amount.abs()),
        documents: m.documents.map((d) => d.name).join(', '),
      }
    )
  );
  const name = await onlyReturn(fyo, all);
  const words = name
    ? fillReturnWords(MADE_STAYS.route, { return: name })
    : MADE_STAYS.stop;
  const head = all.every((m) => m.isTransfer) ? 'transfer' : 'production';
  return { lines, words, title: MADE_STAYS_TITLE[head] };
}

/**
 * Issue 488: debit notes left off by the cancel of an earlier one, to the end
 * of the year after theirs: in it, their own year is closed. Not for good, as
 * an entry that corrected it can't be told from others.
 */
async function laterNotesView(
  fyo: Fyo,
  toDate: string
): Promise<RestStaysView | null> {
  const year = await fiscalYearOf(fyo, toDate);
  const { start } = await previousFiscalYear(fyo, year);
  const all = await notesAfterCancel(fyo, { fromDate: start, toDate });
  if (!all.length) return null;
  const account = receivedNotBilledAccount(fyo) ?? '';
  const dated = (
    later: typeof all[number]['later'],
    lang: 'en' | 'vi' | 'pl'
  ) => later.map((n) => `${n.name} (${dayWords(n.date)[lang]})`).join(', ');
  return {
    lines: all.map(({ receipt, cancelled, later, off }) =>
      fillReturnWords(NOTES_AFTER_CANCEL_LINE[off ? 'exact' : 'unsure'], {
        cancelled: cancelled.join(', '),
        later: {
          ...{ en: dated(later, 'en'), vi: dated(later, 'vi') },
          pl: dated(later, 'pl'),
        },
        ...{ account, receipt, amount: off ? amountIn(fyo, off.abs()) : '' },
      })
    ),
    words: NOTES_AFTER_CANCEL,
    title: NOTES_AFTER_CANCEL_TITLE,
  };
}

/** At Month end, on `toDate`: each only where there is one. */
export async function restsOn(
  fyo: Fyo,
  toDate: string
): Promise<{
  restStays?: RestStaysView;
  usedStays?: RestStaysView;
  madeStays?: RestStaysView;
  worthOutside?: RestStaysView;
  returnsWrongWay?: RestStaysView;
  offAfterCancel?: RestStaysView;
  notesAfterCancel?: RestStaysView;
}> {
  const outside = await worthsOutside(fyo, { toDate });
  // Each item once: a value that is known to be off, before what can be.
  const isUnknown = (r: RestStays) => !outside.some((w) => w.item === r.item);
  const swaps = await swapsThatStay(fyo, { toDate });
  const stays = (await restsThatStay(fyo, { toDate, swaps })).filter(isUnknown);
  const restStays = view(fyo, stays, 'cancelled');
  // That notice doesn't name the account: said here if it is another one.
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  const used = (
    await usesThatStay(fyo, { toDate, known: stays, swaps })
  ).filter((r) => isUnknown(r) || r.account !== cost);
  const usedStays = usedView(fyo, used, 'cancelled');
  const madeStays = await madeView(fyo, toDate);
  const worthOutside = outsideView(fyo, outside);
  const returnsWrongWay = await wrongWayView(fyo, toDate);
  const afterCancel = await cancelView(fyo, toDate);
  const laterNotes = await laterNotesView(fyo, toDate);
  return {
    ...(restStays ? { restStays } : {}),
    ...(usedStays ? { usedStays } : {}),
    ...(madeStays ? { madeStays } : {}),
    ...(worthOutside ? { worthOutside } : {}),
    ...(returnsWrongWay ? { returnsWrongWay } : {}),
    ...(afterCancel ? { offAfterCancel: afterCancel } : {}),
    ...(laterNotes ? { notesAfterCancel: laterNotes } : {}),
  };
}

/** Issue 488: later debit notes that the cancel of `name` leaves off. */
async function notesView(
  fyo: Fyo,
  name: string
): Promise<RestStaysView | null> {
  const note = (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name, {
    skipDocumentCache: true,
  })) as Invoice;
  if (!note.isReturn || !note.submitted || note.cancelled) return null;
  const all = await notesLeftOff(note);
  if (!all.length) return null;
  const account = receivedNotBilledAccount(fyo) ?? '';
  return {
    lines: all.map(({ name: later, off }) =>
      fillReturnWords(NOTES_LEFT_OFF_LINE[off ? 'exact' : 'unsure'], {
        ...{ later, note: name, account },
        amount: off ? amountIn(fyo, off.abs()) : '',
      })
    ),
    words: NOTES_LEFT_OFF,
    title: NOTES_LEFT_OFF_TITLE,
  };
}

/**
 * Beside a customer's return that waits, or the cancel of a sale, of a stock
 * issue, of a movement that made other goods, or of a debit note.
 */
export async function withRestStays(
  fyo: Fyo,
  approval: { schemaName: string; name: string; action?: string }
): Promise<{ restStays?: RestStaysView; usedStays?: RestStaysView }> {
  const { Shipment, StockMovement, PurchaseInvoice } = ModelNameEnum;
  if (approval.schemaName === PurchaseInvoice && approval.action === 'cancel') {
    const restStays = await notesView(fyo, approval.name);
    return restStays ? { restStays } : {};
  }
  if (approval.schemaName === StockMovement && approval.action === 'cancel') {
    const movement = approval.name;
    const swaps = await swapsThatStay(fyo, {
      asked: { schemaName: StockMovement, name: movement },
    });
    const used = await usesThatStay(fyo, { movement, swaps });
    const usedStays = usedView(fyo, used, 'asked');
    return usedStays ? { usedStays } : {};
  }
  if (approval.schemaName !== Shipment) return {};
  const [doc] = (await fyo.db.getAllRaw(Shipment, {
    fields: ['name', 'returnAgainst', 'submitted', 'cancelled'],
    filters: { name: approval.name },
  })) as Record<string, string | number | null>[];
  if (!doc || Number(doc.cancelled)) return {};
  const isCancel = approval.action === 'cancel';
  if (isCancel ? doc.returnAgainst : !doc.returnAgainst || doc.submitted)
    return {};
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
    fields: ['item'],
    filters: { parent: approval.name },
  })) as { item: string }[];
  const sale = String(isCancel ? doc.name : doc.returnAgainst);
  // What a customer brings back takes its part of these along.
  const swaps = isCancel
    ? await swapsThatStay(fyo, { asked: { schemaName: Shipment, name: sale } })
    : undefined;
  const its = (await restsThatStay(fyo, { sale, swaps })).filter((r) =>
    rows.some((l) => l.item === r.item)
  );
  const restStays = view(fyo, its, 'asked');
  return restStays ? { restStays } : {};
}
