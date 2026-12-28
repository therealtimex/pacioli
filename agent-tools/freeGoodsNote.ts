/**
 * Issue 422: `freeGoods`, where goods came in free, the supplier's bill leaves
 * them out, and it has more of the same item still to come. Pacioli then counts
 * the free ones as billed. On the bill's draft it asks whether the supplier
 * charges for them; on the draft of the receipt for the rest it says how many
 * units it has too few, as a bill from before this wasn't asked about.
 * Read live, for display only: not in contentHash, the snapshot or the
 * signature, and nothing is refused.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  FreeLeftOff,
  freeLeftOff,
  freeStillShort,
} from 'models/inventory/freeLeftOff';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, joinWords } from './lateBills';
import { moneyToString } from './money';
import type { FreeGoodsLeft, FreeGoodsView } from './viewTypes';

const ASK: HouseholdWords = {
  en: "{item}: {free} units on goods receipt {receipt} came free, and this bill has {beyond} units more than the ones that came at a price.\nIf they came free with this order, check the supplier's invoice before you approve: does it charge for them after all? If not, ask your agent to add them to this bill at price 0. If so, ask your agent to correct the goods receipt first. If some of the goods are already sold, ask your accountant first. If nothing is changed, {amount} can stay on {account}.",
  vi: '{item}: phiếu nhập kho {receipt} có {free} đơn vị hàng tặng, và hóa đơn này nhiều hơn số hàng nhập có đơn giá trên phiếu là {beyond} đơn vị.\nNếu đây là hàng tặng kèm đơn hàng này, trước khi phê duyệt hãy xem hóa đơn của nhà cung cấp: số hàng tặng có bị tính tiền không? Nếu không, hãy bảo trợ lý thêm số hàng tặng vào hóa đơn này với đơn giá 0. Nếu có, hãy bảo trợ lý sửa phiếu nhập kho trước. Nếu đã bán một phần hàng, hãy hỏi kế toán trước. Nếu không làm vậy, {amount} có thể nằm lại ở {account}.',
  pl: '{item}: na przyjęciu {receipt} jest {free} szt. towaru gratis, a ta faktura ma o {beyond} szt. więcej, niż przyszło po cenie.\nJeśli towar gratis należy do tego zamówienia, przed zatwierdzeniem sprawdź fakturę dostawcy: czy jednak za niego liczy? Jeśli nie, poproś agenta o dodanie go do tej faktury z ceną 0. Jeśli tak, poproś agenta, aby najpierw poprawił przyjęcie. Jeśli część towaru jest już sprzedana, najpierw zapytaj księgowego. Jeśli nic się nie zmieni, {amount} może zostać na {account}.',
};
const SHORT: HouseholdWords = {
  en: "{item}: {free} units on goods receipt {receipt} came free, and bill {bill} doesn't have them. Pacioli counts them as billed, so this goods receipt has {units} units fewer than are still to come on the bill.",
  vi: '{item}: phiếu nhập kho {receipt} có {free} đơn vị hàng tặng mà hóa đơn {bill} không có. Pacioli tính số hàng tặng này là đã có hóa đơn, nên phiếu nhập kho này thiếu {units} đơn vị so với số hàng của hóa đơn còn chưa về.',
  pl: '{item}: na przyjęciu {receipt} jest {free} szt. towaru gratis, których nie ma na fakturze {bill}. Pacioli liczy je jako zafakturowane, dlatego na tym przyjęciu jest o {units} szt. mniej, niż ma jeszcze przyjść z faktury.',
};
/** What to do once it is posted; `each` is what a unit costs on the bill. */
const OWN: HouseholdWords = {
  en: "If the supplier doesn't charge for the free ones and everything comes in, also have your agent enter a goods receipt of its own for the missing units: {units} of {item} at {each}{vat}, not made from the bill. Without it, {amount} stays on {account}.",
  vi: 'Nếu nhà cung cấp không tính tiền hàng tặng và toàn bộ hàng đều về, hãy bảo trợ lý lập thêm một phiếu nhập kho riêng cho số hàng còn thiếu: {units} đơn vị {item} với đơn giá {each}{vat}, không lập từ hóa đơn. Nếu không, {amount} sẽ nằm lại ở {account}.',
  pl: 'Jeśli dostawca nie liczy za towar gratis i wszystko przyjdzie, poproś też agenta o osobne przyjęcie na brakujące sztuki: {units} szt. {item} po {each}{vat}, nieutworzone z faktury. Bez niego {amount} zostanie na {account}.',
};
const NO_BILL: HouseholdWords = {
  en: "Don't have a bill made from that goods receipt: the units are on {bill} already.",
  vi: 'Đừng lập hóa đơn từ phiếu nhập kho đó: số hàng này đã có trên hóa đơn {bill}.',
  pl: 'Nie twórz faktury z tego przyjęcia: te sztuki są już na fakturze {bill}.',
};
const WITH_VAT: HouseholdWords = {
  en: ' (this price has the VAT in it)',
  vi: ' (đơn giá này đã gồm thuế GTGT)',
  pl: ' (ta cena zawiera VAT)',
};
/** A bill from before issue 421: its VAT is on the account as well. */
const OLDER: HouseholdWords = {
  en: "This bill was posted before v0.4.76, so some of its VAT is on {account} too.\nIf the supplier doesn't charge for the free ones, have your agent cancel the goods receipt for the rest, if there is one, and then the bill. Then have it enter the bill again with the free ones at price 0, and the goods receipt for the rest, each with its old date.\nAsk your accountant first if some of the goods are sold, the bill is paid, the month is closed, a tax return for that time is filed, goods went back, or there is an entry for this already.",
  vi: 'Hóa đơn này được ghi sổ trước v0.4.76, nên một phần thuế GTGT của hóa đơn cũng còn nằm ở {account}.\nNếu nhà cung cấp không tính tiền hàng tặng, hãy bảo trợ lý hủy phiếu nhập kho của số hàng về sau (nếu có), rồi hủy hóa đơn. Sau đó lập lại hóa đơn, có hàng tặng với đơn giá 0, và phiếu nhập kho của số hàng về sau, mỗi chứng từ giữ ngày cũ.\nHãy hỏi kế toán trước nếu đã bán một phần hàng, đã thanh toán hóa đơn, đã khóa tháng, đã nộp tờ khai thuế của kỳ đó, đã trả lại hàng hoặc đã có bút toán cho khoản này.',
  pl: 'Tę fakturę zaksięgowano przed v0.4.76, więc część jej VAT też jest na {account}.\nJeśli dostawca nie liczy za towar gratis, poproś agenta o anulowanie przyjęcia reszty, jeśli już jest, a potem faktury. Następnie niech wprowadzi fakturę ponownie, z towarem gratis po cenie 0, i przyjęcie reszty, każdy dokument z dawną datą.\nNajpierw zapytaj księgowego, jeśli część towaru jest sprzedana, faktura jest zapłacona, miesiąc jest zamknięty, deklaracja za ten okres jest złożona, towar wrócił do dostawcy albo jest już zapis na tę kwotę.',
};
const BATCH: HouseholdWords = {
  en: 'Its batch is {batch}, as on the bill.',
  vi: 'Lô hàng là {batch}, như trên hóa đơn.',
  pl: 'Partia to {batch}, jak na fakturze.',
};
const SEVERAL: HouseholdWords = {
  en: "If the supplier doesn't charge for the free ones and everything comes in, a difference stays on {account}. Ask your accountant at which price to enter the missing units: the bill has several.",
  vi: 'Nếu nhà cung cấp không tính tiền hàng tặng và toàn bộ hàng đều về, một khoản chênh lệch sẽ nằm lại ở {account}. Hãy hỏi kế toán nên nhập số hàng còn thiếu với đơn giá nào: hóa đơn có nhiều đơn giá.',
  pl: 'Jeśli dostawca nie liczy za towar gratis i wszystko przyjdzie, na {account} zostanie różnica. Zapytaj księgowego, po jakiej cenie wprowadzić brakujące sztuki: faktura ma kilka cen.',
};
/** At Month end, before `OWN`. */
const LEFT: HouseholdWords = {
  en: "{item}: {free} units on goods receipt {receipt} ({party}) came free, and bill {bill} doesn't have them. Pacioli counted them as billed, so the last goods receipt was drafted for {units} units too few. Count the goods. Is the number the same as in Pacioli? Then the supplier charged for the free ones after all, or sent fewer: ask your accountant.",
  vi: '{item}: phiếu nhập kho {receipt} ({party}) có {free} đơn vị hàng tặng mà hóa đơn {bill} không có. Pacioli đã tính số hàng tặng này là đã có hóa đơn, nên phiếu nhập kho cuối cùng được soạn thiếu {units} đơn vị. Hãy đếm hàng. Nếu số lượng khớp với Pacioli thì nhà cung cấp đã tính tiền hàng tặng hoặc giao thiếu: hãy hỏi kế toán.',
  pl: '{item}: na przyjęciu {receipt} ({party}) jest {free} szt. towaru gratis, których nie ma na fakturze {bill}. Pacioli policzył je jako zafakturowane, dlatego w ostatnim przyjęciu zabrakło {units} szt. Policz towar. Czy liczba zgadza się z Pacioli? Wtedy dostawca jednak policzył za towar gratis albo wysłał mniej: zapytaj księgowego.',
};
const DIFFERENCE: HouseholdWords = {
  en: 'a difference',
  vi: 'một khoản chênh lệch',
  pl: 'różnica',
};

/** Goods received, not yet invoiced, as the owner reads it. */
export function notInvoicedAccount(fyo: Fyo): HouseholdWords {
  const account =
    fyo.singles.InventorySettings?.stockReceivedButNotBilled ?? '';
  const number = /^\d+/.exec(account)?.[0];
  const beside = account ? ` (${number ?? account})` : '';
  return {
    en: `goods received, not yet invoiced${beside}`,
    vi: `hàng đã nhận, chưa có hóa đơn${beside}`,
    pl: `koncie towarów otrzymanych, jeszcze niezafakturowanych${beside}`,
  };
}

/** The way on for a posted bill, in the owner's words. */
export function freeWayOn(fyo: Fyo, x: FreeLeftOff, bill: string) {
  const account = notInvoicedAccount(fyo);
  if (x.vatLeft === 'older') return fillReturnWords(OLDER, { account });
  if (!x.each || !x.amount || x.vatLeft)
    return fillReturnWords(SEVERAL, { account });
  const own = joinWords([
    fillReturnWords(OWN, {
      item: x.item,
      account,
      units: String(x.units),
      each: amountIn(fyo, x.each),
      vat: x.hasVat ? WITH_VAT : '',
      amount: amountIn(fyo, x.amount),
    }),
    ...(x.batch ? [fillReturnWords(BATCH, { batch: x.batch })] : []),
  ]);
  return inLines([own, fillReturnWords(NO_BILL, { bill })]);
}

/** Each on a line of its own: what it is, what to do, what not to do. */
const inLines = (all: HouseholdWords[]): HouseholdWords => ({
  en: all.map((w) => w.en).join('\n'),
  vi: all.map((w) => w.vi).join('\n'),
  pl: all.map((w) => w.pl).join('\n'),
});

export async function freeGoodsNote(doc: Doc): Promise<FreeGoodsView | null> {
  if (doc.submitted || doc.cancelled || doc.isReturn) return null;
  const { fyo } = doc;
  const isBill = doc.schemaName === ModelNameEnum.PurchaseInvoice;
  let bill: Invoice;
  if (isBill) bill = doc as Invoice;
  else {
    const name = doc.backReference as string | undefined;
    if (doc.schemaName !== ModelNameEnum.PurchaseReceipt || !name) return null;
    bill = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    if (!bill.submitted || bill.cancelled) return null;
  }
  const mine = new Set(
    ((doc.items as Doc[] | undefined) ?? []).map((r) => String(r.item ?? ''))
  );
  const found = (await freeLeftOff(bill)).filter((x) => mine.has(x.item));
  if (!found.length) return null;
  const account = notInvoicedAccount(fyo);
  const said = found.flatMap((x) => {
    const vars = {
      item: x.item,
      receipt: x.receipt,
      bill: bill.name ?? '',
      free: String(x.free),
      beyond: String(x.beyond),
      units: String(x.units),
      account,
      amount: x.amount ? amountIn(fyo, x.amount) : DIFFERENCE,
    };
    return isBill
      ? [fillReturnWords(ASK, vars)]
      : [fillReturnWords(SHORT, vars), freeWayOn(fyo, x, vars.bill)];
  });
  return {
    documents: [...new Set(found.map((x) => x.receipt))].map((name) => ({
      schemaName: ModelNameEnum.PurchaseReceipt,
      name,
    })),
    goods: found.map((x) => ({
      item: x.item,
      receipt: x.receipt,
      free: x.free,
      units: x.units,
      each: x.each ? moneyToString(x.each) : null,
      amount: x.amount ? moneyToString(x.amount) : null,
    })),
    words: inLines(said),
    next: isBill
      ? "Ask the Human whether the supplier charges for the free units. If not: update_draft_invoice with a line for them at rate 0. If so: discard this draft, cancel the goods receipt, receive the goods again at the invoice's price, then draft_invoice_from_receipt."
      : "Tell the Human. Once this receipt is posted and all goods are in, draft a purchase receipt of its own (create_draft_purchase_receipt, no bill named) for `units` at `each`, with the batch and the place of the goods still to come. Do not make a bill from it. Where the VAT can't be deducted, Month end goes on saying that it can't check the first receipt, as no bill has its free units: say that this is expected.",
  };
}

/** Month end's list: posted bills where such units still make a difference. */
export async function freeGoodsLeft(
  fyo: Fyo,
  toDate: string,
  limit: number
): Promise<FreeGoodsLeft | null> {
  const all = await freeStillShort(fyo, toDate);
  if (!all.length) return null;
  return {
    count: all.length,
    bills: all.slice(0, limit).map((x) => ({
      bill: x.bill,
      party: x.party,
      date: x.date,
      receipt: x.receipt,
      item: x.item,
      units: x.units,
      each: moneyToString(x.each!),
      amount: moneyToString(x.amount!),
      documents: [
        { schemaName: ModelNameEnum.PurchaseReceipt, name: x.receipt },
        { schemaName: ModelNameEnum.PurchaseInvoice, name: x.bill },
      ],
      words: inLines([
        fillReturnWords(LEFT, {
          item: x.item,
          receipt: x.receipt,
          party: x.party,
          bill: x.bill,
          free: String(x.free),
          units: String(x.units),
        }),
        freeWayOn(fyo, x, x.bill),
      ]),
    })),
  };
}

/** `{ freeGoods }` for an answer, only when there is something to say. */
export async function freeGoodsField(
  doc: Doc
): Promise<{ freeGoods?: FreeGoodsView }> {
  const note = await freeGoodsNote(doc);
  return note ? { freeGoods: note } : {};
}
