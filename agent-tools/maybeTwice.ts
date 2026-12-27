/**
 * Pacioli (issue 405): goods that may be invoiced, or shipped, twice.
 *
 * - An invoice drafted from a shipment: `maybeInvoiced`, the posted invoices
 *   that may be for the same goods already.
 * - A shipment drafted from an invoice: `maybeShipped`, the posted shipments
 *   that may have been these goods.
 *
 * Which ones: of the same customer, with an item of the source, dated from 31
 * days before it on, or of its order whatever the day; and with units that no
 * other shipment (invoice) has. The units find each other as Month end pairs
 * them (goodsAcrossYearEnd.ts), so one that is shipped in part, or credited
 * and made anew, is told by its units and not by having a link.
 *
 * It tells, and refuses nothing: a customer may buy the same item again. On
 * an approval (`maybeTwice`) it is read anew, display only: neither hashed
 * nor signed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { leftOver, OF_GOODS } from './goodsAcrossYearEnd';
import type { LeftOver } from './goodsAcrossYearEnd';
import { ddmmyyyy } from './lateBills';
import { addDays, dayOf, inParts, isLive } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import type { MaybeTwiceView } from './viewTypes';

const { Shipment, ShipmentItem, SalesInvoice, SalesInvoiceItem } =
  ModelNameEnum;
const LINES: Record<string, string> = {
  [Shipment]: ShipmentItem,
  [SalesInvoice]: SalesInvoiceItem,
};
const DAYS = 31;
const NAMED = 5;
const text = (v: unknown) => String(v ?? '');

type Link = LeftOver['link'];
/** finance-architect's words: what there is, then what to do about it. */
const INVOICED: Record<Link, HouseholdWords> = {
  none: {
    en: 'Invoice {name} of {date} to the same customer has {items} too, and isn’t linked to any shipment.\nIf it is for these goods, don’t approve this one: they would be invoiced twice.',
    vi: 'Hóa đơn {name} ngày {date} cho cùng khách hàng cũng có {items} và chưa liên kết với phiếu xuất kho nào.\nNếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: hàng sẽ bị lập hóa đơn hai lần.',
    pl: 'Faktura {name} z {date} dla tego samego klienta też zawiera {items} i nie jest powiązana z żadnym wydaniem.\nJeśli dotyczy tego towaru, nie zatwierdzaj tej: towar byłby zafakturowany dwa razy.',
  },
  some: {
    en: 'Invoice {name} of {date} to the same customer has {items} too, and the shipments linked to it, less what came back, don’t cover all of that.\nIf the rest is these goods, don’t approve this one: they would be invoiced twice.',
    vi: 'Hóa đơn {name} ngày {date} cho cùng khách hàng cũng có {items}, và các phiếu xuất kho liên kết với hóa đơn đó, sau khi trừ hàng trả lại, chưa đủ số lượng đó.\nNếu phần còn thiếu là số hàng này, đừng duyệt hóa đơn này: hàng sẽ bị lập hóa đơn hai lần.',
    pl: 'Faktura {name} z {date} dla tego samego klienta też zawiera {items}, a powiązane z nią wydania, po odjęciu zwrotów, nie obejmują całej ilości.\nJeśli reszta to ten towar, nie zatwierdzaj tej: towar byłby zafakturowany dwa razy.',
  },
  order: {
    en: 'Invoice {name} of {date} is for the same order and has {items} that no other shipment covers.\nIf it is for these goods, don’t approve this one: they would be invoiced twice.',
    vi: 'Hóa đơn {name} ngày {date} là của cùng đơn hàng và có {items} chưa thuộc phiếu xuất kho nào khác.\nNếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: hàng sẽ bị lập hóa đơn hai lần.',
    pl: 'Faktura {name} z {date} dotyczy tego samego zamówienia i zawiera {items} w ilości, której nie obejmuje żadne inne wydanie.\nJeśli dotyczy tego towaru, nie zatwierdzaj tej: towar byłby zafakturowany dwa razy.',
  },
};
const SHIPPED: Record<Link, HouseholdWords> = {
  none: {
    en: 'Shipment {name} of {date} to the same customer has {items} too, and isn’t linked to any invoice.\nIf it was these goods, don’t approve this one: they would leave your stock twice.',
    vi: 'Phiếu xuất kho {name} ngày {date} cho cùng khách hàng cũng có {items} và chưa liên kết với hóa đơn nào.\nNếu phiếu đó là cho số hàng này, đừng duyệt phiếu này: hàng sẽ bị trừ khỏi kho hai lần.',
    pl: 'Wydanie {name} z {date} dla tego samego klienta też zawiera {items} i nie jest powiązane z żadną fakturą.\nJeśli to był ten towar, nie zatwierdzaj tego: towar zostałby zdjęty ze stanu dwa razy.',
  },
  some: {
    en: 'Shipment {name} of {date} to the same customer has {items} too, and the invoices linked to it, less what was credited, don’t cover all of that.\nIf the rest was these goods, don’t approve this one: they would leave your stock twice.',
    vi: 'Phiếu xuất kho {name} ngày {date} cho cùng khách hàng cũng có {items}, và các hóa đơn liên kết với phiếu đó, sau khi trừ phần đã điều chỉnh giảm, chưa đủ số lượng đó.\nNếu phần còn thiếu là số hàng này, đừng duyệt phiếu này: hàng sẽ bị trừ khỏi kho hai lần.',
    pl: 'Wydanie {name} z {date} dla tego samego klienta też zawiera {items}, a powiązane z nim faktury, po odjęciu korekt, nie obejmują całej ilości.\nJeśli reszta to był ten towar, nie zatwierdzaj tego: towar zostałby zdjęty ze stanu dwa razy.',
  },
  order: {
    en: 'Shipment {name} of {date} is for the same order and has {items} that no other invoice covers.\nIf it was these goods, don’t approve this one: they would leave your stock twice.',
    vi: 'Phiếu xuất kho {name} ngày {date} là của cùng đơn hàng và có {items} chưa thuộc hóa đơn nào khác.\nNếu phiếu đó là cho số hàng này, đừng duyệt phiếu này: hàng sẽ bị trừ khỏi kho hai lần.',
    pl: 'Wydanie {name} z {date} dotyczy tego samego zamówienia i zawiera {items} w ilości, której nie obejmuje żadna inna faktura.\nJeśli to był ten towar, nie zatwierdzaj tego: towar zostałby zdjęty ze stanu dwa razy.',
  },
};

type Same = Omit<MaybeTwiceView, 'of'>;
const each = (w: HouseholdWords, f: (s: string) => string): HouseholdWords => ({
  en: f(w.en),
  vi: f(w.vi),
  pl: f(w.pl),
});

/** The documents of `schemaName` that may be for the goods of this draft. */
async function sameGoods(
  fyo: Fyo,
  schemaName: typeof Shipment | typeof SalesInvoice,
  draft: Doc
): Promise<Same | null> {
  const source = text(draft.backReference);
  const from = schemaName === SalesInvoice ? Shipment : SalesInvoice;
  const [move] = await inParts(fyo, from, ['name', 'date', 'party'], 'name', [
    source,
  ]);
  if (!move) return null;
  const own = ((draft.items ?? []) as Doc[]).map((l) => ({
    item: l.item,
    orderItem: l.orderItem,
    quantity: l.quantity,
  })) as Row[];
  const goods = await inParts(
    fyo,
    ModelNameEnum.Item,
    ['name', 'trackItem'],
    'name',
    own.map((l) => text(l.item))
  );
  const kept = new Set(
    goods.filter((r) => Number(r.trackItem)).map((r) => text(r.name))
  );
  const lines = own.filter((l) => kept.has(text(l.item)));
  if (!lines.length) return null;
  const sourceLines = await inParts(
    fyo,
    LINES[from],
    ['item', 'orderItem'],
    'parent',
    [source]
  );
  const day = dayOf(move);
  const since = addDays(day, -DAYS);
  const near = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: OF_GOODS,
      filters: {
        party: text(move.party),
        submitted: true,
        cancelled: false,
        // A stored moment can be on another day here: read below.
        date: ['>=', addDays(since, -2)],
      },
    })) as Row[]
  ).filter((r) => dayOf(r) >= since);
  const ofOrder = await inParts(
    fyo,
    LINES[schemaName],
    ['parent'],
    'orderItem',
    sourceLines
      .filter((l) => kept.has(text(l.item)))
      .map((l) => text(l.orderItem))
  );
  const rows = new Map(
    [
      ...near,
      ...(await inParts(
        fyo,
        schemaName,
        OF_GOODS,
        'name',
        ofOrder.map((r) => text(r.parent))
      )),
    ]
      .filter((r) => isLive(r) && !r.returnAgainst)
      .map((r) => [text(r.name), r])
  );
  const found = await leftOver(
    fyo,
    schemaName,
    [...rows.values()],
    source,
    lines
  );
  if (!found.length) return null;
  const away = (d: string) => Math.abs(Date.parse(d) - Date.parse(day));
  const words = schemaName === SalesInvoice ? INVOICED : SHIPPED;
  const all = found
    .map((x) => ({ ...x, date: dayOf(rows.get(x.name)!) }))
    .sort(
      (a, b) =>
        Number(b.link === 'order') - Number(a.link === 'order') ||
        away(a.date) - away(b.date) ||
        a.name.localeCompare(b.name, 'en', { numeric: true })
    );
  const rest = all.slice(NAMED).map(({ name, date }) => ({ name, date }));
  return {
    count: all.length,
    documents: all.slice(0, NAMED).map(({ link, ...x }) => {
      const both = fillReturnWords(words[link], {
        name: x.name,
        date: ddmmyyyy(x.date),
        items: x.items.join(', '),
      });
      return {
        ...x,
        words: each(both, (w) => w.replace('\n', ' ')),
        fact: each(both, (w) => w.split('\n')[0]),
      };
    }),
    ...(rest.length ? { others: rest } : {}),
  };
}

/** An answer to the agent: the words whole, and how many there are. */
const withoutFact = (its: Same) => its.documents.map(({ fact: _, ...x }) => x);

/** For the answer of draft_invoice_from_shipment. */
export async function maybeInvoiced(draft: Doc) {
  const its = await sameGoods(draft.fyo, SalesInvoice, draft);
  return its && { count: its.count, invoices: withoutFact(its) };
}

/** For the answer of draft_shipment_from_invoice. */
export async function maybeShipped(draft: Doc) {
  const its = await sameGoods(draft.fyo, Shipment, draft);
  return its && { count: its.count, shipments: withoutFact(its) };
}

/** On an approval: a draft made from a shipment, or from an invoice. */
export async function maybeTwiceNote(doc: Doc): Promise<MaybeTwiceView | null> {
  const { schemaName, fyo } = doc;
  if (schemaName !== SalesInvoice && schemaName !== Shipment) return null;
  if (doc.returnAgainst || !doc.backReference) return null;
  const its = await sameGoods(fyo, schemaName, doc);
  return its && { of: schemaName, ...its };
}
