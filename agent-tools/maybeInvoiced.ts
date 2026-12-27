/**
 * Pacioli (issue 405): before a shipment is invoiced, the posted invoices
 * that may be for the same goods already: of the same customer, with an item
 * of the shipment, dated from 31 days before it on, and not linked to any
 * shipment. An invoice made on its own is linked to none, so a second one for
 * the same goods would otherwise be drafted without a word.
 *
 * It tells, and refuses nothing: a customer may buy the same item again.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { ddmmyyyy } from './lateBills';
import { addDays, dayOf, inParts, isLive } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';

const { Shipment, ShipmentItem, SalesInvoice, SalesInvoiceItem } =
  ModelNameEnum;
const DAYS = 31;
const NAMED = 5;
const EPS = 1e-6;
const text = (v: unknown) => String(v ?? '');

/** finance-architect's words. */
const WORDS: HouseholdWords = {
  en: 'Invoice {invoice} of {date} to the same customer has {items} too, and isn’t linked to any shipment. If it is for these goods, don’t approve this one: they would be invoiced twice.',
  vi: 'Hóa đơn {invoice} ngày {date} cho cùng khách hàng cũng có {items} và chưa liên kết với phiếu xuất kho nào. Nếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: hàng sẽ bị lập hóa đơn hai lần.',
  pl: 'Faktura {invoice} z {date} dla tego samego klienta też zawiera {items} i nie jest powiązana z żadnym wydaniem. Jeśli dotyczy tego towaru, nie zatwierdzaj tej: towar byłby zafakturowany dwa razy.',
};

export interface MaybeInvoiced {
  count: number;
  /** At most five, the nearest to the shipment's day first. */
  invoices: {
    name: string;
    date: string;
    items: string[];
    words: HouseholdWords;
  }[];
}

export async function maybeInvoiced(
  fyo: Fyo,
  shipment: string
): Promise<MaybeInvoiced | null> {
  const get = (schema: string, fields: string[], by: string, of: string[]) =>
    inParts(fyo, schema, fields, by, of);
  const [move] = await get(Shipment, ['name', 'date', 'party'], 'name', [
    shipment,
  ]);
  if (!move) return null;
  const items = new Set(
    (await get(ShipmentItem, ['item'], 'parent', [shipment])).map((r) =>
      text(r.item)
    )
  );
  const from = addDays(dayOf(move), -DAYS);
  const bills = new Map(
    (
      (await fyo.db.getAllRaw(SalesInvoice, {
        fields: ['name', 'date', 'backReference', 'returnAgainst'],
        filters: {
          party: text(move.party),
          submitted: true,
          cancelled: false,
          // A stored moment can be on another day here: read below.
          date: ['>=', addDays(from, -2)],
        },
      })) as Row[]
    )
      .filter((r) => !r.returnAgainst && dayOf(r) >= from)
      .map((r) => [text(r.name), r])
  );
  if (!bills.size) return null;
  const names = [...bills.keys()];
  const lines = (
    await get(
      SalesInvoiceItem,
      ['parent', 'item', 'quantity', 'orderItem'],
      'parent',
      names
    )
  ).filter((l) => items.has(text(l.item)));

  // Linked: made from a shipment, one made from it, or shipped by its order.
  const posted = async (field: string, values: string[]) =>
    (
      await get(
        Shipment,
        ['name', 'backReference', 'submitted', 'cancelled'],
        field,
        values
      )
    ).filter(isLive);
  const sources = new Set(
    (
      await posted(
        'name',
        [...bills.values()].map((r) => text(r.backReference))
      )
    ).map((r) => text(r.name))
  );
  const shipped = new Set(
    (await posted('backReference', names)).map((r) => text(r.backReference))
  );
  const byOrder = await get(
    ShipmentItem,
    ['parent', 'orderItem'],
    'orderItem',
    lines.map((l) => text(l.orderItem))
  );
  const live = new Set(
    (
      await posted(
        'name',
        byOrder.map((r) => text(r.parent))
      )
    ).map((r) => text(r.name))
  );
  const orders = new Set(
    byOrder
      .filter((r) => live.has(text(r.parent)))
      .map((r) => text(r.orderItem))
  );

  // What was credited is billed no more.
  const notes = new Map(
    (
      await get(
        SalesInvoice,
        ['name', 'returnAgainst', 'submitted', 'cancelled'],
        'returnAgainst',
        names
      )
    )
      .filter(isLive)
      .map((r) => [text(r.name), text(r.returnAgainst)])
  );
  const left = new Map<string, number>();
  const count = (bill: string, item: string, n: number) => {
    const key = `${bill}\n${item}`;
    left.set(key, (left.get(key) ?? 0) + n);
  };
  for (const l of lines) {
    const name = text(l.parent);
    if (
      sources.has(text(bills.get(name)!.backReference)) ||
      shipped.has(name) ||
      orders.has(text(l.orderItem))
    )
      continue;
    count(name, text(l.item), Number(l.quantity ?? 0));
  }
  for (const l of await get(
    SalesInvoiceItem,
    ['parent', 'item', 'quantity'],
    'parent',
    [...notes.keys()]
  )) {
    const key = `${notes.get(text(l.parent))!}\n${text(l.item)}`;
    if (left.has(key))
      left.set(key, left.get(key)! - Math.abs(Number(l.quantity ?? 0)));
  }

  const found = new Map<string, string[]>();
  for (const [key, n] of left) {
    if (n <= EPS) continue;
    const [name, item] = key.split('\n');
    found.set(name, [...(found.get(name) ?? []), item]);
  }
  if (!found.size) return null;
  const day = Date.parse(dayOf(move));
  const away = (d: string) => Math.abs(Date.parse(d) - day);
  const all = [...found]
    .map(([name, its]) => ({ name, date: dayOf(bills.get(name)!), items: its }))
    .sort(
      (a, b) =>
        away(a.date) - away(b.date) ||
        a.name.localeCompare(b.name, 'en', { numeric: true })
    );
  return {
    count: all.length,
    invoices: all.slice(0, NAMED).map((i) => ({
      ...i,
      words: fillReturnWords(WORDS, {
        invoice: i.name,
        date: ddmmyyyy(i.date),
        items: i.items.join(', '),
      }),
    })),
  };
}
