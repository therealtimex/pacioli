/**
 * Issue 287: the posted bills, and debit notes against them, whose VAT is in
 * the goods' cost and was put where a movement, a sale or a return said the
 * goods were (receiptUnits.ts). With such a document cancelled under it, the
 * VAT would stay behind: on a lot that is gone, or on the account of an issue
 * that never was. So the bill is cancelled first (costsTaken.ts puts it among
 * the steps), and where it can't be, the document stays too.
 *
 * Issue 302: a bill's discount the same way, also of one posted before its
 * discount followed the goods: that one has the part of all goods that had
 * left on the cost of goods sold, and they would come back at the full price.
 * A document posted after the bill was not read by it, whatever its date.
 *
 * Issue 330: also a bill without either, when it put right what a cancelled
 * one left in the cost of a sale: those amounts follow the goods as well.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { PurchaseInvoice } from 'models/baseModels/PurchaseInvoice/PurchaseInvoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { postedAt } from './receiptBilling';
import {
  receiptDiscountParts,
  receiptLineDiscounts,
  ReceiptLineDiscount,
  receivedNotBilledAccount,
  wentBackBefore,
} from './receiptDiscount';
import { unitsGone } from './receiptUnits';
import { LaterGoodsError } from './noteSwaps';
import { StandsFirstError, SwapsSinceError } from './standsFirst';
import { MovementTypeEnum } from './types';
import { LaterDocument, list, rowsAmong, StockDocument } from './stockWorth';
import { sourceOf, ValuedEntry, valuedEntries } from './valuation';
import { YearMoveError } from './yearMoveEntries';

export interface VatReader extends LaterDocument {
  /** The names of those asked about that it read. */
  reads: string[];
  /** Why it can't be cancelled as it is, as a sentence; null when it can. */
  stays: string | null;
  /** `stays` says itself what to cancel first. */
  told?: boolean;
  /** What of it was put where the goods had gone. */
  puts: Puts[];
}
type Puts = 'VAT' | 'discount' | typeof CORRECTION;
/** Issue 330: what a bill without VAT of its own put there. */
export const CORRECTION = "correction of a cancelled bill's VAT";
/** `corrects`: nothing of its own, only that. */
type PutLine = ReceiptLineDiscount & {
  corrects?: boolean;
  /** Issue 467: its batch or '', if none of its goods were left for it. */
  goneOf?: string;
};

/** What one question reads more than once. */
export interface VatReadersMemo {
  lines: Map<string, PutLine[]>;
  entries: Map<string, ValuedEntry[]>;
  /** What each bill read, by its name and items, as the ledger is. */
  read: Map<string, Set<string>>;
}
export const vatReadersMemo = (): VatReadersMemo => ({
  lines: new Map(),
  entries: new Map(),
  read: new Map(),
});

type InvoiceRead = Record<
  'name' | 'date' | 'backReference' | 'returnAgainst',
  string | null
>;

/** When each stock document posted: the first of its stock entries. */
async function stockPostedAt(fyo: Fyo, names: string[]) {
  const at = new Map<string, string>();
  const items = new Set<string>();
  for (const r of await rowsAmong<Record<string, string>>(
    fyo,
    ModelNameEnum.StockLedgerEntry,
    ['referenceName', 'item', 'created'],
    'referenceName',
    names
  )) {
    items.add(r.item);
    const was = at.get(r.referenceName);
    if (!was || r.created < was) at.set(r.referenceName, r.created);
  }
  return { at, items };
}

/**
 * The bills and notes that read `doc` or one of `steps`, the documents to be
 * cancelled before it, the latest first. `stay`: those found to stay when
 * their own cancel was asked, with the document it is because of. `base`
 * (`sourceOf`): as if these were cancelled before all of it.
 */
export async function vatReaders(
  doc: Doc,
  steps: LaterDocument[],
  stay: (id: string) => string | undefined,
  memo: VatReadersMemo,
  base = new Set<string>()
): Promise<VatReader[]> {
  const { fyo } = doc;
  if (!receivedNotBilledAccount(fyo) || !isVietnamCompany(fyo)) return [];
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'backReference', 'returnAgainst'],
    filters: { submitted: true, cancelled: false },
  })) as unknown as InvoiceRead[];
  const stand = invoices.filter(
    (i) => !base.has(sourceOf(ModelNameEnum.PurchaseInvoice, i.name!))
  );
  const bills = stand.filter((i) => !i.returnAgainst && i.backReference);
  if (!bills.length) return [];

  const isBill = (d: StockDocument) =>
    d.referenceType === ModelNameEnum.PurchaseInvoice;
  const asked = [
    ...(doc.schemaName === ModelNameEnum.PurchaseInvoice ? [] : [doc.name!]),
    ...steps.filter((d) => !isBill(d)).map((d) => d.referenceName),
  ];
  const { at, items: own } = await stockPostedAt(fyo, asked);
  if (!at.size) return [];
  const items = await withMaterials(fyo, own);
  // The first ':' ends the type; a name can have one.
  const before = [...base]
    .filter((id) => !id.startsWith(`${ModelNameEnum.PurchaseInvoice}:`))
    .map((id) => id.slice(id.indexOf(':') + 1));
  const goneAt = new Map([...(await stockPostedAt(fyo, before)).at, ...at]);
  const since = [...at.values()].reduce((a, b) => (a < b ? a : b));
  const times = await postedAt(
    fyo,
    invoices.map((i) => i.name!)
  );
  const timeOf = (name: string) => times.get(name) ?? '';

  const out: { at: string; reader: VatReader }[] = [];
  const lock = await getPeriodLock(fyo);
  for (const bill of bills) {
    const receipt = bill.backReference!;
    const notes = stand.filter((n) => n.returnAgainst === bill.name);
    const later = [bill, ...notes].filter((i) => timeOf(i.name!) > since);
    if (!later.length) continue;
    const entries = await entriesOf(fyo, items, memo);
    const mine = new Set(
      entries
        .filter(
          (e) =>
            e.referenceName === receipt &&
            e.referenceType === ModelNameEnum.PurchaseReceipt
        )
        .map((e) => e.item)
    );
    if (!mine.size) continue;
    const put = (await linesOf(fyo, bill.name!, memo)).filter((l) =>
      mine.has(l.item)
    );
    if (!put.length) continue;

    // As the ledger is, and as it is once the steps posted after the bill are
    // cancelled: another sale can then be the one that took the units.
    const gone = new Set(
      [...goneAt.keys()].filter(
        (name) => name !== doc.name && goneAt.get(name)! > timeOf(bill.name!)
      )
    );
    const its = [...new Set(put.map((l) => l.item))].sort();
    const trace = async (without = new Set<string>()) =>
      (
        await unitsGone(fyo, receipt, its, undefined, async (of) =>
          (
            await entriesOf(fyo, new Set(of), memo)
          ).filter((e) => !without.has(e.referenceName))
        )
      ).documents;
    const key = [bill.name, ...its].join('\u0000');
    const read = new Set(memo.read.get(key) ?? (await trace()));
    memo.read.set(key, new Set(read));
    // Those that moved none of its units change nothing when they go.
    if ([...gone].some((name) => read.has(name)))
      for (const name of await trace(gone)) read.add(name);
    // Of a bill that found no goods, only the goods returns they went with: it
    // put nothing where a sale, an issue or a transfer had taken them.
    const lots = put.flatMap((l) =>
      l.goneOf === undefined ? [] : [lotOf({ item: l.item, batch: l.goneOf })]
    );
    const backs = new Set(
      lots.length
        ? (
            (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
              fields: ['name'],
              filters: { returnAgainst: receipt },
            })) as { name: string }[]
          ).map((r) => r.name)
        : []
    );
    const isIts = (name: string) =>
      !lots.length ||
      (backs.has(name) &&
        entries.some(
          (e) => e.referenceName === name && lots.includes(lotOf(e))
        ));
    const readBy = (i: InvoiceRead) =>
      asked.filter(
        (name) =>
          name !== receipt &&
          read.has(name) &&
          isIts(name) &&
          timeOf(i.name!) > (at.get(name) ?? '')
      );
    const without = new Set([
      ...base,
      ...[...gone].flatMap((name) =>
        [
          ModelNameEnum.Shipment,
          ModelNameEnum.PurchaseReceipt,
          ModelNameEnum.StockMovement,
        ].map((type) => sourceOf(type, name))
      ),
      ...notes.map((n) => sourceOf(ModelNameEnum.PurchaseInvoice, n.name!)),
    ]);
    // Its notes first: with one that stays, the bill stays.
    let stays: Stands | null = null;
    for (const i of [...notes, bill]) {
      const reads = readBy(i);
      if (!reads.length) continue;
      stays ??= await whyItStands(fyo, i, without, lock.lockDate, stay);
      const own = await linesOf(fyo, i.name!, memo);
      out.push({
        at: timeOf(i.name!),
        reader: {
          referenceType: ModelNameEnum.PurchaseInvoice,
          referenceName: i.name!,
          date: dayOf(i.date),
          lines: [],
          // What it put on them.
          cost: own.reduce(
            (a, l) => (l.raised ? a.add(l.vat) : a.sub(l.discount)),
            fyo.pesa(0)
          ),
          through: [],
          reads,
          puts: [
            ...(own.some((l) => l.raised) ? ['VAT' as const] : []),
            ...(own.some((l) => !l.raised && !l.corrects)
              ? ['discount' as const]
              : []),
            ...(own.every((l) => l.corrects) ? [CORRECTION as Puts] : []),
          ],
          stays: stays?.why ?? null,
          ...(stays?.told ? { told: true } : {}),
        },
      });
    }
  }
  return out
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .map((x) => x.reader);
}

/** `items`, and what goods of theirs that were made here were made from. */
async function withMaterials(
  fyo: Fyo,
  items: Set<string>
): Promise<Set<string>> {
  const makes = (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
    fields: ['name'],
    filters: {
      movementType: MovementTypeEnum.Manufacture,
      submitted: true,
      cancelled: false,
    },
  })) as { name: string }[];
  const out = new Set(items);
  if (!makes.length) return out;
  const rows = await rowsAmong<
    Record<'parent' | 'item', string> & { fromLocation: string | null }
  >(
    fyo,
    ModelNameEnum.StockMovementItem,
    ['parent', 'item', 'fromLocation'],
    'parent',
    makes.map((m) => m.name)
  );
  for (let before = 0; before !== out.size; ) {
    before = out.size;
    const by = new Set(
      rows
        .filter((r) => !r.fromLocation && out.has(r.item))
        .map((r) => r.parent)
    );
    for (const r of rows)
      if (r.fromLocation && by.has(r.parent)) out.add(r.item);
  }
  return out;
}

const lotOf = (l: { item: string; batch: string }) =>
  `${l.item}\u0000${l.batch || ''}`;

const dayOf = (d: string | null) =>
  storedCalendarDate(d ?? undefined) ?? String(d ?? '').slice(0, 10);

async function entriesOf(
  fyo: Fyo,
  items: Set<string>,
  memo: VatReadersMemo
): Promise<ValuedEntry[]> {
  const key = [...items].sort().join('\u0000');
  const known = memo.entries.get(key);
  if (known) return known;
  const read = await valuedEntries(fyo, undefined, [...items]);
  memo.entries.set(key, read);
  return read;
}

async function linesOf(
  fyo: Fyo,
  name: string,
  memo: VatReadersMemo
): Promise<PutLine[]> {
  const known = memo.lines.get(name);
  if (known) return known;
  const doc = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    name
  )) as Invoice;
  let lines: PutLine[] = (await receiptLineDiscounts(doc)).filter(
    (l) => l.raised || !l.discount.isZero()
  );
  if (!doc.isReturn) {
    const parts = await receiptDiscountParts(doc);
    // One posted before issue 221 left its discount on 3389. So does one of
    // which no goods were left as it posted (issue 467): they went back.
    if (!parts.length) {
      const back = lines.length ? await wentBackBefore(doc) : [];
      const none = new Set(back.filter((b) => b.stayed <= 0).map(lotOf));
      lines = lines
        .map((l) => ({
          ...l,
          goneOf: String((doc.items ?? [])[l.index]?.batch ?? ''),
        }))
        .filter((l) => none.has(lotOf({ item: l.item, batch: l.goneOf })));
    }
    const zero = fyo.pesa(0);
    for (const p of parts)
      if (p.outs?.length && !lines.some((l) => l.index === p.index))
        lines.push({
          index: p.index,
          row: p.row,
          item: p.item,
          quantity: p.units,
          beforeDiscount: zero,
          posted: zero,
          discount: zero,
          vat: zero,
          raised: false,
          corrects: true,
        });
  }
  memo.lines.set(name, lines);
  return lines;
}

interface Stands {
  why: string;
  told?: boolean;
}

/** Why the bill or note `i` can't be cancelled as it is, or null. */
async function whyItStands(
  fyo: Fyo,
  i: InvoiceRead,
  without: Set<string>,
  lockDate: string | null,
  stay: (id: string) => string | undefined
): Promise<Stands | null> {
  const name = i.name!;
  if (lockDate && dayOf(i.date) <= lockDate)
    return {
      why: `${name} is dated ${dayOf(
        i.date
      )}, and the books are closed up to ${lockDate}.`,
    };
  const by = stay(sourceOf(ModelNameEnum.PurchaseInvoice, name));
  if (by)
    return {
      why: `Cancelling ${name} would leave goods worth less than nothing, because of ${by}.`,
    };
  const invoice = (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name, {
    skipDocumentCache: true,
  })) as PurchaseInvoice;
  const paid = (await invoice.getLinkedPayments())
    .filter((p) => p.submitted && !p.cancelled)
    .map((p) => p.name);
  if (paid.length)
    return {
      why: `${name} is paid: cancel ${list(
        paid
      )} first. If you can't, ask your accountant.`,
      told: true,
    };
  try {
    await invoice.assertNothingStands(without);
    return null;
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    // Issue 301: this one names the entries to cancel first, in order.
    if (e instanceof YearMoveError) return { why: e.message, told: true };
    // Issue 485: so does this, of goods returns.
    if (e instanceof SwapsSinceError) return { why: e.message, told: true };
    return (
      (await afterItsReturns(fyo, invoice, without, lockDate)) ?? {
        why: withoutOrder(name, e),
      }
    );
  }
}

/**
 * That `name` stays, without its own refusal's words: they can say what to
 * cancel first, and with that alone the other document still couldn't go.
 */
function withoutOrder(name: string, e: ValidationError): string {
  const first =
    e instanceof StandsFirstError
      ? e.first
      : e instanceof LaterGoodsError
      ? e.cancelFirst
      : [];
  const by = first.length
    ? `, because of ${first.map((d) => d.name).join(', ')}`
    : '';
  return `${name} can't be cancelled as the books are now${by}.`;
}

/**
 * Issue 323: what to do first when only the goods' returns made from a debit
 * note keep it from being cancelled, a draft of one too; else null.
 */
async function afterItsReturns(
  fyo: Fyo,
  invoice: PurchaseInvoice,
  without: Set<string>,
  lockDate: string | null
): Promise<Stands | null> {
  if (!invoice.returnAgainst) return null;
  const type = ModelNameEnum.PurchaseReceipt;
  const returns = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'submitted', 'date'],
      filters: { backReference: invoice.name!, cancelled: false },
      orderBy: 'name',
      order: 'desc',
    })) as { name: string; submitted: unknown; date: string }[]
  ).filter((r) => !without.has(sourceOf(type, r.name)));
  const closed = (day: string) => !!lockDate && dayOf(day) <= lockDate;
  if (!returns.length || returns.some((r) => r.submitted && closed(r.date)))
    return null;
  try {
    await invoice.assertNothingStands(
      new Set([...without, ...returns.map((r) => sourceOf(type, r.name))])
    );
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    return null;
  }
  const steps = returns.map((r) =>
    r.submitted ? `cancel ${r.name}` : `discard the draft ${r.name}`
  );
  return {
    why: `The goods' return was made from ${invoice.name!}. First ${list(
      steps
    )}, then cancel ${invoice.name!}, then this one. If this one did happen, make it again first. Then make the debit note again, and its goods' return right after it, each with its own date.`,
    told: true,
  };
}
