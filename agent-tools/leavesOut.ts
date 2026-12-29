/**
 * Pacioli: a draft invoice made from a shipment, with fewer units than are
 * left to invoice of it (models/inventory/uninvoiced.ts). It is said when the
 * draft is made or changed and on its approval, while the owner still knows
 * the reason, and not first at the end of the month. It refuses nothing.
 * Display only: neither hashed nor signed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { goodsKey, q } from 'models/inventory/goodsBack';
import { isSmallRest, uninvoicedOf } from 'models/inventory/uninvoiced';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { inParts, dayOf, isLive } from './salesAcrossPeriods';
import { withGifts } from './shipmentRestWords';
import type { LeavesOutView } from './viewTypes';

const FACT: HouseholdWords = {
  en: 'This invoice leaves out goods of shipment {name}: {items}.',
  vi: 'Hóa đơn này còn thiếu hàng của phiếu xuất kho {name}: {items}.',
  pl: 'Na tej fakturze brakuje towaru z wydania {name}: {items}.',
};
const OF: HouseholdWords = {
  en: '{rest} of {shipped} {item}',
  vi: '{rest} trong {shipped} {item}',
  pl: '{rest} z {shipped} {item}',
};
const TODO: HouseholdWords = {
  en: 'Does the customer still have to pay for them? Then have your agent add them here, or invoice them later from the shipment. Did you give them away, or agree on one price for all? Then ask your accountant what the invoice needs.',
  vi: 'Nếu khách hàng còn phải trả tiền cho số hàng này, hãy bảo trợ lý thêm vào hóa đơn này, hoặc lập hóa đơn sau từ phiếu xuất kho. Nếu bạn cho, tặng số hàng này hoặc đã thỏa thuận một giá cho tất cả, hãy hỏi kế toán cần ghi gì trên hóa đơn.',
  pl: 'Czy klient ma jeszcze za to zapłacić? Zleć agentowi dopisanie tego tutaj albo późniejszą fakturę z wydania. Czy to był prezent albo jedna cena za wszystko? Zapytaj księgowego, co ma być na fakturze.',
};
const LANGS = ['en', 'vi', 'pl'] as const;

export const numberIn = (n: number): HouseholdWords => {
  const en = String(Number(n.toFixed(6)));
  const comma = en.replace('.', ',');
  return { en, vi: comma, pl: comma };
};
const itemWords = (goods: LeavesOutView['goods']): HouseholdWords => {
  const its = goods.map((g) =>
    fillReturnWords(OF, {
      item: g.item,
      rest: numberIn(g.rest),
      shipped: numberIn(g.shipped),
    })
  );
  const [en, vi, pl] = LANGS.map((l) => its.map((w) => w[l]).join(', '));
  return { en, vi, pl };
};

/** What a draft invoice leaves out of its shipment; null for nothing. */
export async function leavesOut(doc: Doc): Promise<LeavesOutView | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  if (!doc.backReference || doc.returnAgainst || doc.submitted) return null;
  const [shipment] = await inParts(
    fyo,
    ModelNameEnum.Shipment,
    ['name', 'date', 'order', 'submitted', 'cancelled'],
    'name',
    [String(doc.backReference)]
  );
  if (!shipment || !isLive(shipment)) return null;
  const name = String(shipment.name);
  const { goods } = await uninvoicedOf(fyo, {
    ...{ name, date: dayOf(shipment) },
    order: (shipment.order as string | null) ?? undefined,
  });
  const on = new Map<string, number>();
  for (const { item, batch, quantity } of (doc.items ?? []) as Doc[]) {
    const key = goodsKey({ item, batch });
    on.set(key, (on.get(key) ?? 0) + Number(quantity ?? 0));
  }
  const out = goods.flatMap((x) => {
    const rest = q(x.left - (on.get(goodsKey(x)) ?? 0));
    if (rest <= 0 || isSmallRest(rest, x.shipped - x.back, x.isWhole))
      return [];
    const { item, batch, shipped } = x;
    return [{ item, ...(batch ? { batch } : {}), rest, shipped }];
  });
  if (!out.length) return null;
  const fact = fillReturnWords(FACT, { name, items: itemWords(out) });
  return { shipment: name, goods: out, fact, todo: todoOf(fyo) };
}

const todoOf = (fyo: Fyo) => withGifts(fyo, TODO);

/** For the answer to the agent. */
export async function leavesOutField(doc: Doc) {
  const its = await leavesOut(doc);
  if (!its) return {};
  const { shipment, goods, fact, todo } = its;
  const words = Object.fromEntries(
    LANGS.map((l) => [l, `${fact[l]} ${todo[l]}`])
  );
  return { leavesOut: { shipment, goods, words } };
}
