/**
 * Pacioli: a draft invoice made from a shipment of an order, with more units
 * than the whole order has left to invoice (models/inventory/orderRest.ts).
 * Read anew for the draft, its approval and a batch: another draft may have
 * been posted meanwhile. It refuses nothing, since the customer may still owe
 * more. Not said of an invoice made from the order: that may come before the
 * goods. Display only: neither hashed nor signed.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { moreThanOrderHas } from 'models/inventory/orderRest';
import type { MoreThanLeft } from 'models/inventory/orderRest';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { numberIn } from './leavesOut';
import type { MoreThanLeftView } from './viewTypes';

const FACT: HouseholdWords = {
  en: 'The whole order {order} has less left to invoice than is on this invoice: {items}.',
  vi: 'Hóa đơn này ghi nhiều hàng hơn phần chưa lập hóa đơn của cả đơn hàng {order}: {items}.',
  pl: 'Całe zamówienie {order} ma do zafakturowania mniej, niż jest na tej fakturze: {items}.',
};
const IF_PRICE: HouseholdWords = {
  en: 'Is this credit for goods that came back: {notes}? If it only lowered a price, the whole order {order} has less left to invoice than is on this invoice: {items}.',
  vi: 'Hóa đơn điều chỉnh giảm {notes} có phải là cho hàng trả lại không? Nếu hóa đơn đó chỉ giảm giá, thì hóa đơn này ghi nhiều hàng hơn phần chưa lập hóa đơn của cả đơn hàng {order}: {items}.',
  pl: 'Faktura korygująca {notes}: czy dotyczy zwróconego towaru? Jeśli tylko obniżyła cenę, całe zamówienie {order} ma do zafakturowania mniej, niż jest na tej fakturze: {items}.',
};
/** An owner who knows that goods came back has to find that here too. */
const IF_NOT_UNDONE: HouseholdWords = {
  en: "Were too many units invoiced, and did this credit take them off: {notes}? If it only lowered a price, or was for goods that came back and whose return isn't entered yet, the whole order {order} has less left to invoice than is on this invoice: {items}.",
  vi: 'Hóa đơn điều chỉnh giảm {notes} có phải là để bớt số hàng đã ghi thừa trên hóa đơn không? Nếu hóa đơn đó chỉ giảm giá, hoặc là cho hàng trả lại mà chưa lập phiếu trả hàng, thì hóa đơn này ghi nhiều hàng hơn phần chưa lập hóa đơn của cả đơn hàng {order}: {items}.',
  pl: 'Faktura korygująca {notes}: czy odjęła towar, którego zafakturowano za dużo? Jeśli tylko obniżyła cenę albo dotyczyła zwróconego towaru, a zwrotu jeszcze nie wprowadzono, całe zamówienie {order} ma do zafakturowania mniej, niż jest na tej fakturze: {items}.',
};
const OF: HouseholdWords = {
  en: '{units} {item} here, {left} left',
  vi: '{item} (hóa đơn này {units}, còn lại {left})',
  pl: '{item} (na tej fakturze {units}, pozostało {left})',
};
const TODO: HouseholdWords = {
  en: 'That is by all shipments, returns, credit notes and invoices of the order, also those that are still drafts. So the customer could be asked to pay twice. Compare them before you approve. Too many here? Have your agent lower the quantity, or discard the draft that is wrong. Does the customer still have to pay for all of it? Then it can stay as it is.',
  vi: 'Phần còn lại được tính theo mọi phiếu xuất kho, phiếu trả hàng, hóa đơn điều chỉnh giảm và hóa đơn của đơn hàng, kể cả bản nháp. Khách hàng có thể bị yêu cầu trả tiền hai lần. Hãy đối chiếu trước khi duyệt. Nếu hóa đơn này ghi thừa, hãy bảo trợ lý giảm số lượng, hoặc hủy bản nháp bị sai. Nếu khách hàng vẫn còn phải trả tiền cho toàn bộ số hàng này, có thể giữ nguyên.',
  pl: 'Liczą się wszystkie wydania, zwroty, faktury korygujące i faktury do tego zamówienia, także te, które są jeszcze szkicami. Klient mógłby więc zostać poproszony o zapłatę dwa razy. Porównaj je, zanim zatwierdzisz. Jest tu za dużo? Zleć agentowi zmniejszenie ilości albo odrzucenie błędnego szkicu. Czy klient nadal ma zapłacić za całość? Wtedy może zostać tak, jak jest.',
};
const LANGS = ['en', 'vi', 'pl'] as const;

/** One text for each language. */
const each = (of: (l: keyof HouseholdWords) => string): HouseholdWords => ({
  en: of('en'),
  vi: of('vi'),
  pl: of('pl'),
});
const itemsOf = (goods: MoreThanLeft[]) => {
  const its = goods.map((g) =>
    fillReturnWords(OF, {
      item: g.item,
      units: numberIn(g.units),
      left: numberIn(g.left),
    })
  );
  return each((l) => its.map((w) => w[l]).join('; '));
};

/** What a draft has too many of for its order; null for nothing. */
export async function moreThanLeft(doc: Doc): Promise<MoreThanLeftView | null> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  if (!doc.backReference || !doc.order) return null;
  if (doc.returnAgainst || doc.submitted) return null;
  const goods = await moreThanOrderHas(doc.fyo, doc as Invoice);
  if (!goods.length) return null;
  const order = String(doc.order);
  const sure = goods.filter((g) => !g.notes && !g.undoing);
  const asked = (words: HouseholdWords, key: 'notes' | 'undoing') => {
    const rows = goods.filter((g) => g[key]);
    const names = [...new Set(rows.flatMap((g) => g[key] ?? []))];
    const values = { order, notes: names.join(', '), items: itemsOf(rows) };
    return rows.length ? [{ names, fact: fillReturnWords(words, values) }] : [];
  };
  const questions = [
    ...asked(IF_PRICE, 'notes'),
    ...asked(IF_NOT_UNDONE, 'undoing'),
  ];
  const notes = [...new Set(questions.flatMap((x) => x.names))];
  const facts = [
    ...(sure.length
      ? [fillReturnWords(FACT, { order, items: itemsOf(sure) })]
      : []),
    ...questions.map((x) => x.fact),
  ];
  const fact = each((l) => facts.map((f) => f[l]).join(' '));
  return { order, goods, notes, fact, todo: TODO };
}

/** For the answer to the agent. */
export async function moreThanLeftField(doc: Doc) {
  const its = await moreThanLeft(doc);
  if (!its) return {};
  const { order, goods, fact, todo } = its;
  const words = Object.fromEntries(
    LANGS.map((l) => [l, `${fact[l]} ${todo[l]}`])
  );
  return { moreThanLeft: { order, goods, words } };
}
