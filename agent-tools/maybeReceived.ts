/**
 * Pacioli (issue 460): goods that may come into stock twice. They came in with
 * a goods receipt, the bill wasn't made from it, and a second goods receipt is
 * drafted from the bill. It names what came in and has no bill
 * (`unbilledReceived`), of this fiscal year and the one before, or of the
 * bill's order whatever the day.
 *
 * It asks, and refuses nothing: the first delivery's bill may still be to
 * come. For goods sold, maybeTwice.ts asks. Display only: neither hashed nor
 * signed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { fiscalYearOf, previousFiscalYear } from 'models/fiscalYear';
import { quantityText } from 'models/inventory/quantities';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { OF_GOODS, unbilledReceived } from './goodsAcrossYearEnd';
import { dayWords } from './lateBills';
import { addDays, dayOf, inParts, isLive } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import type { MaybeTwiceView } from './viewTypes';

const { Item, PurchaseReceipt, PurchaseReceiptItem, PurchaseInvoice } =
  ModelNameEnum;
const NAMED = 5;
const text = (v: unknown) => String(v ?? '');

/** finance-architect's words. */
const CAME: HouseholdWords = {
  en: '{item}: {units} came in with {name} on {date}, and Pacioli has no bill for them.',
  vi: '{item}: {units} đã nhập theo {name} ngày {date}, và Pacioli chưa có hóa đơn cho số hàng đó.',
  pl: '{item}: {units} przyjęto z {name} dnia {date}, a Pacioli nie ma na nie faktury zakupu.',
};
const MORE: HouseholdWords = {
  en: ' With this goods receipt, Pacioli would have {more} more than you were billed for.',
  vi: ' Thêm phiếu nhập này, Pacioli sẽ có nhiều hơn {more} so với số lượng trên hóa đơn mua.',
  pl: ' Z tym przyjęciem Pacioli miałoby o {more} więcej, niż jest na fakturach zakupu.',
};

interface Came {
  name: string;
  date: string;
  item: string;
  units: number;
}

/** The goods receipts and bills that say what came and has no bill. */
async function readGoods(
  draft: Doc,
  /** What a batch posts before it, goods receipts and bills: as if posted. */
  before: string[] = []
): Promise<{
  receipts: Row[];
  bills: Row[];
  goods: Row[];
  source: string;
} | null> {
  const { fyo } = draft;
  const lines = ((draft.items ?? []) as Doc[]).map((l) => ({
    item: l.item,
    orderItem: l.orderItem,
    quantity: l.quantity,
  })) as Row[];
  const tracked = new Set(
    (
      await inParts(
        fyo,
        Item,
        ['name', 'trackItem'],
        'name',
        lines.map((l) => text(l.item))
      )
    )
      .filter((r) => Number(r.trackItem))
      .map((r) => text(r.name))
  );
  const goods = lines.filter((l) => tracked.has(text(l.item)));
  if (!goods.length || !draft.party) return null;
  const isReceipt = draft.schemaName === PurchaseReceipt;
  const source = isReceipt ? text(draft.backReference) : '';
  const year = await fiscalYearOf(fyo, dayOf(draft as unknown as Row));
  const since = (await previousFiscalYear(fyo, year)).start;
  const near = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: OF_GOODS,
        filters: {
          party: text(draft.party),
          submitted: true,
          cancelled: false,
          // A stored moment can be on another day here: read below.
          date: ['>=', addDays(since, -2)],
        },
      })) as Row[]
    ).filter((r) => isLive(r) && !r.returnAgainst && dayOf(r) >= since);
  const ofOrder = await inParts(
    fyo,
    PurchaseReceiptItem,
    ['parent'],
    'orderItem',
    goods.map((l) => text(l.orderItem)).filter(Boolean)
  );
  const receipts = [
    ...(await near(PurchaseReceipt)),
    ...(
      await inParts(
        fyo,
        PurchaseReceipt,
        OF_GOODS,
        'name',
        ofOrder.map((r) => text(r.parent))
      )
    ).filter((r) => isLive(r) && !r.returnAgainst),
  ];
  const inBatch = async (schemaName: string) =>
    (await inParts(fyo, schemaName, OF_GOODS, 'name', before))
      .filter(
        (r) =>
          !Number(r.cancelled) &&
          !r.returnAgainst &&
          r.name !== draft.name &&
          text(r.party) === text(draft.party)
      )
      .map((r) => ({ ...r, submitted: 1 }));
  receipts.push(...(await inBatch(PurchaseReceipt)));
  if (!receipts.length) return null;
  const bills = [
    ...(await near(PurchaseInvoice)),
    // Issue 434: else the goods that they bill would seem to have none.
    ...(await inBatch(PurchaseInvoice)),
    ...(source
      ? await inParts(fyo, PurchaseInvoice, OF_GOODS, 'name', [source])
      : []),
  ];
  return { receipts, bills, goods, source };
}

/** What came in and has no bill, for a goods receipt or a bill that is a draft. */
export async function cameWithoutBill(
  draft: Doc,
  before: string[] = []
): Promise<Came[]> {
  const { fyo } = draft;
  const read = await readGoods(draft, before);
  if (!read) return [];
  const { receipts, bills, goods, source } = read;
  const found = await unbilledReceived(fyo, receipts, bills, goods, source);
  if (!found.length) return [];
  const days = new Map(
    (
      await inParts(
        fyo,
        PurchaseReceipt,
        ['name', 'date'],
        'name',
        found.map((x) => x.name)
      )
    ).map((r) => [text(r.name), dayOf(r)])
  );
  return found.map((x) => ({ ...x, date: days.get(x.name) ?? '' }));
}

/**
 * Issue 434: the same for a bill typed by itself, where other bills were typed
 * by themselves too. Nothing says which goods receipts these are for, and
 * `cameWithoutBill` gives them the oldest. `units`: that, for how many there
 * are. `open`: as if there were no such bills. `typed`: the bills.
 */
export async function cameForTyped(
  draft: Doc,
  before: string[] = []
): Promise<{ units: Units[]; open: Units[]; typed: string[] }> {
  const { fyo } = draft;
  const read = await readGoods(draft, before);
  if (!read) return { units: [], open: [], typed: [] };
  const { receipts, goods } = read;
  const bills = [...new Map(read.bills.map((b) => [text(b.name), b])).values()];
  const names = bills.filter((b) => !b.backReference).map((b) => text(b.name));
  const ofOrder = new Set(
    (await inParts(fyo, PurchaseInvoice, ['name', 'order'], 'name', names))
      .filter((r) => r.order)
      .map((r) => text(r.name))
  );
  const received = new Set(
    (
      await inParts(
        fyo,
        PurchaseReceipt,
        ['backReference', 'submitted', 'cancelled'],
        'backReference',
        names
      )
    )
      .filter(isLive)
      .concat(receipts)
      .map((r) => text(r.backReference))
  );
  const typed = names.filter((n) => !ofOrder.has(n) && !received.has(n));
  const units = await unbilledReceived(fyo, receipts, bills, goods);
  if (!typed.length) return { units, open: units, typed };
  const others = bills.filter((b) => !typed.includes(text(b.name)));
  const open = await unbilledReceived(fyo, receipts, others, goods);
  return { units, open, typed };
}
type Units = { name: string; item: string; units: number };

const join = (all: HouseholdWords[]): HouseholdWords => ({
  en: all.map((w) => w.en).join(' '),
  vi: all.map((w) => w.vi).join(' '),
  pl: all.map((w) => w.pl).join(' '),
});

/** On the approval of a goods receipt drafted from a bill, and in its answer. */
export async function maybeReceivedNote(
  doc: Doc,
  before: string[] = []
): Promise<MaybeTwiceView | null> {
  if (doc.schemaName !== PurchaseReceipt) return null;
  if (doc.returnAgainst || !doc.backReference) return null;
  const came = await cameWithoutBill(doc, before);
  if (!came.length) return null;
  // What would be in and has no bill, this draft with it.
  const more = (item: string) =>
    came.filter((x) => x.item === item).reduce((n, x) => n + x.units, 0);
  const names = [...new Set(came.map((x) => x.name))];
  const documents = names
    .map((name) => {
      const its = came.filter((x) => x.name === name);
      const words = join(
        its.flatMap((x) => [
          fillReturnWords(
            {
              en: CAME.en + MORE.en,
              vi: CAME.vi + MORE.vi,
              pl: CAME.pl + MORE.pl,
            },
            {
              item: x.item,
              units: quantityText(x.units),
              name,
              date: dayWords(x.date),
              more: quantityText(more(x.item)),
            }
          ),
        ])
      );
      return {
        name,
        date: its[0].date,
        items: its.map((x) => x.item),
        words,
        fact: words,
      };
    })
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.name.localeCompare(a.name, 'en', { numeric: true })
    );
  const rest = documents.slice(NAMED).map(({ name, date }) => ({ name, date }));
  return {
    of: PurchaseReceipt,
    count: documents.length,
    documents: documents.slice(0, NAMED),
    ...(rest.length ? { others: rest } : {}),
  };
}

/** For the answer of draft_receipt_from_invoice: what the agent does with it. */
export async function maybeReceived(draft: Doc) {
  const its = await maybeReceivedNote(draft);
  if (!its) return null;
  const bill = text(draft.backReference);
  const receipts = its.documents.map(({ fact: _, ...x }) => x);
  const names = [...receipts, ...(its.others ?? [])].map((r) => r.name);
  return {
    count: its.count,
    receipts,
    ifSame: `Ask the Human whether these goods are the ones that came in with ${names.join(
      ' or '
    )}, and wait for the answer before request_approval. If they are, discard_draft this goods receipt. If only some of them are, lower the quantity to what came now (update_draft_stock_document). ${bill} wasn't made from that receipt. If the company can deduct VAT and both have the same price, leave them as they are. Otherwise the VAT or the difference in price stays on goods received, not yet invoiced: ask the owner whether ${bill} may be cancelled and made again with draft_invoice_from_receipt. Only if it isn't paid, its month is open and no VAT return with it was filed; else the accountant decides (issue 460). Don't make a second bill from that receipt while ${bill} stands: the same goods would be owed twice.`,
  };
}
