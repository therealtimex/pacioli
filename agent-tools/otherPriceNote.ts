/**
 * Issue 460: `otherPrice`, where a supplier's bill has goods at another price
 * than their goods receipt (models/inventory/otherPrice.ts): on the bill's
 * draft, its approval and in a batch before it is posted, and at Month end what
 * posted bills left. Where the VAT is part of the cost, `vatInCost` says it on
 * the draft, with its own way out.
 * Read live, for display only: not in contentHash, the snapshot or the
 * signature, and nothing is refused.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { LeftAtOtherPrice } from 'models/inventory/otherPrice';
import {
  billAtOtherPrice,
  leftAtOtherPrice,
} from 'models/inventory/otherPrice';
import { quantityText } from 'models/inventory/quantities';
import type { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { freeGoodsNote } from './freeGoodsNote';
import { companyCurrency } from './helpers';
import { amountIn, joinWords } from './lateBills';
import { moneyToString } from './money';
import { AGAIN, RATE_ALONE, vatInCostNote } from './vatInCost';
import { typedBillPrice } from './typedBillPrice';
import type { OtherPricesLeft, OtherPriceView } from './viewTypes';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;

/** finance-architect's words; one paragraph each. */
const FACT: HouseholdWords = {
  en: '{item}: {units} at {came} in {receipt}, {billed} on this bill.',
  vi: '{item}: {units} giá {came} trên {receipt}, {billed} trên hóa đơn này.',
  pl: '{item}: {units} po {came} na {receipt}, po {billed} na tej fakturze.',
};
/** After either, where the bill has more. */
const AGREED: HouseholdWords = {
  en: 'Does the invoice have more than you agreed? Ask the supplier before you approve.',
  vi: 'Giá trên hóa đơn cao hơn giá đã thỏa thuận? Hãy hỏi nhà cung cấp trước khi duyệt.',
  pl: 'Na fakturze jest więcej, niż uzgodniono? Zapytaj dostawcę, zanim zatwierdzisz.',
};
const STAYS: HouseholdWords = {
  en: '{amount} would stay on the account “{account}”, and your stock or the cost of what you sold would be wrong by as much.',
  vi: '{amount} sẽ bị treo ở tài khoản “{account}”, và giá trị hàng tồn kho hoặc giá vốn của hàng đã bán sẽ sai đúng số đó.',
  pl: '{amount} zostałoby na koncie „{account}”, a wartość zapasów lub koszt sprzedanych towarów byłyby błędne o tyle samo.',
};
const EVEN: HouseholdWords = {
  en: 'Together the differences come to 0 on the account “{account}”, but your stock or the cost of what you sold would be wrong for each item.',
  vi: 'Cộng lại, các chênh lệch bằng 0 ở tài khoản “{account}”, nhưng giá trị hàng tồn kho hoặc giá vốn của từng mặt hàng sẽ sai.',
  pl: 'Razem różnice dają 0 na koncie „{account}”, ale wartość zapasów lub koszt sprzedaży każdego towaru byłyby błędne.',
};
const COMPARE: HouseholdWords = {
  en: 'Compare the price with the supplier’s invoice.',
  vi: 'Hãy so sánh giá với hóa đơn của nhà cung cấp.',
  pl: 'Porównaj cenę z fakturą dostawcy.',
};
const BILL: HouseholdWords = {
  en: 'Is the bill wrong? Have your agent correct it.',
  vi: 'Hóa đơn này sai? Hãy yêu cầu agent sửa.',
  pl: 'Faktura jest błędna? Poproś agenta o jej poprawienie.',
};
const RECEIPT: HouseholdWords = {
  en: 'Is the goods receipt wrong? Don’t approve yet. Is nothing of it sold, moved or sent back, its month open and no tax return filed for it? Then reject the request if one is waiting for you, and have your agent discard this bill, cancel the original goods receipt in Pacioli before replacing it, enter the new one with its own date at the invoice’s price, and make the bill from that one. If Pacioli refuses the cancel, stop and ask your accountant. Approve only after checking against the supplier’s invoice. Was any of it sold, moved or sent back, is its month closed, or is a tax return filed for it? Then check the bill against the supplier’s invoice first. Approve it only if they match: then what you owe is right. Show your accountant {what}.',
  vi: 'Phiếu nhập kho sai? Đừng duyệt vội. Chưa có hàng nào của phiếu này được bán, chuyển kho hoặc trả lại, tháng đó chưa khóa sổ và chưa nộp tờ khai thuế? Khi đó hãy từ chối yêu cầu nếu có yêu cầu đang chờ bạn duyệt, rồi bảo agent bỏ hóa đơn này, hủy phiếu nhập kho cũ trong Pacioli trước khi lập phiếu mới, nhập phiếu mới đúng ngày của nó theo giá trên hóa đơn và lập hóa đơn từ phiếu mới. Nếu Pacioli không cho hủy, hãy dừng lại và hỏi kế toán. Chỉ duyệt sau khi đã đối chiếu với hóa đơn của nhà cung cấp. Đã có hàng của phiếu này được bán, chuyển kho hoặc trả lại, tháng đó đã khóa sổ, hoặc đã nộp tờ khai thuế? Khi đó trước hết hãy đối chiếu hóa đơn này với hóa đơn của nhà cung cấp. Chỉ duyệt nếu khớp: khi đó số tiền bạn nợ là đúng. Hãy cho kế toán xem {what}.',
  pl: 'Przyjęcie jest błędne? Jeszcze nie zatwierdzaj. Nic z niego nie sprzedano, nie przeniesiono ani nie odesłano, jego miesiąc jest otwarty i nie złożono za niego deklaracji? Wtedy odrzuć wniosek, jeśli na Ciebie czeka, i poproś agenta, aby usunął szkic tej faktury, anulował w Pacioli pierwotne przyjęcie przed utworzeniem nowego, wprowadził nowe z jego własną datą po cenie z faktury i z niego utworzył fakturę. Jeśli Pacioli odmówi anulowania, przerwij i zapytaj księgowego. Zatwierdź dopiero po porównaniu z fakturą dostawcy. Coś z niego sprzedano, przeniesiono lub odesłano, jego miesiąc jest zamknięty albo złożono za niego deklarację? Wtedy najpierw porównaj tę fakturę z fakturą dostawcy. Zatwierdź ją tylko, jeśli się zgadzają: wtedy kwota do zapłaty jest poprawna. Pokaż księgowemu {what}.',
};
/** Issue 434: a bill in another currency, where the rate alone can be why. */
const RATE_STAYS: HouseholdWords = {
  en: '{amount} would stay on the account “{account}”.',
  vi: '{amount} sẽ bị treo ở tài khoản “{account}”.',
  pl: '{amount} zostałoby na koncie „{account}”.',
};
const RATE_EVEN: HouseholdWords = {
  en: 'Together the differences come to 0 on the account “{account}”.',
  vi: 'Cộng lại, các chênh lệch bằng 0 ở tài khoản “{account}”.',
  pl: 'Razem różnice dają 0 na koncie „{account}”.',
};
const RATE_COMPARE: HouseholdWords = {
  en: 'The bill is in {currency}, so the exchange rate alone can be the reason. Compare the price in {currency} and the rate with the supplier’s invoice and with what you agreed. Is one of them wrong on this bill? Have your agent correct it.',
  vi: 'Hóa đơn bằng {currency}, nên chênh lệch có thể chỉ do tỷ giá. Hãy so sánh giá bằng {currency} và tỷ giá với hóa đơn của nhà cung cấp và với giá đã thỏa thuận. Giá hoặc tỷ giá trên hóa đơn này sai? Hãy yêu cầu agent sửa.',
  pl: 'Faktura jest w {currency}, więc powodem może być sam kurs. Porównaj cenę w {currency} i kurs z fakturą dostawcy i z tym, co uzgodniono. Cena lub kurs na tej fakturze są błędne? Poproś agenta o poprawienie.',
};
const RATE_ASK: HouseholdWords = {
  en: 'Are both right? Before you approve, ask your accountant which rate applies to this purchase, and show them the bill, the goods receipt and any advance payment. A later rate alone doesn’t mean that the goods receipt is wrong: don’t have it cancelled for that.',
  vi: 'Cả hai đều đúng? Trước khi duyệt, hãy hỏi kế toán tỷ giá nào áp dụng cho lần mua này, và cho kế toán xem hóa đơn, phiếu nhập kho và các khoản đã trả trước, nếu có. Chỉ riêng việc tỷ giá về sau khác đi không có nghĩa là phiếu nhập kho sai: đừng cho hủy phiếu vì lý do đó.',
  pl: 'Oba są poprawne? Zanim zatwierdzisz, zapytaj księgowego, który kurs obowiązuje dla tego zakupu, i pokaż mu fakturę, przyjęcie i zaliczkę, jeśli była. Sam późniejszy kurs nie oznacza, że przyjęcie jest błędne: nie zlecaj z tego powodu jego anulowania.',
};
const THE_AMOUNT: HouseholdWords = {
  en: 'the {amount}',
  vi: 'số {amount} đó',
  pl: 'kwotę {amount}',
};
const THESE: HouseholdWords = {
  en: 'the differences',
  vi: 'các chênh lệch này',
  pl: 'te różnice',
};

/** At Month end. */
const COUNT: Record<'one' | 'more', HouseholdWords> = {
  one: {
    en: '1 goods receipt was billed at another price{amount}.',
    vi: '1 phiếu nhập kho có hóa đơn với giá khác{amount}.',
    pl: 'Przyjęcia zafakturowane po innej cenie: 1{amount}.',
  },
  more: {
    en: '{count} goods receipts were billed at another price{amount}.',
    vi: '{count} phiếu nhập kho có hóa đơn với giá khác{amount}.',
    pl: 'Przyjęcia zafakturowane po innej cenie: {count}{amount}.',
  },
};
/** After it, unless it is 0. */
export const SUM: Record<'one' | 'more', HouseholdWords> = {
  one: { en: ': {amount}', vi: ': {amount}', pl: ', {amount}' },
  more: {
    en: ': {amount} in all',
    vi: ': tổng cộng {amount}',
    pl: ', razem {amount}',
  },
};
const LEFT: HouseholdWords = {
  en: '{item}: {units} came in at {came} and were billed at {billed} ({bill}).',
  vi: '{item}: {units} nhập với giá {came}, trên hóa đơn là {billed} ({bill}).',
  pl: '{item}: {units} przyjęto po {came}, a zafakturowano po {billed} ({bill}).',
};
export const OPEN: HouseholdWords = {
  en: '{amount} is left on the account “{account}”.',
  vi: '{amount} còn treo ở tài khoản “{account}”.',
  pl: 'Na koncie „{account}” zostało {amount}.',
};
export const OPEN_AFTER: HouseholdWords = {
  en: '{amount} is left on the account “{account}” after {entries}.',
  vi: 'Sau {entries}, {amount} còn treo ở tài khoản “{account}”.',
  pl: 'Po {entries} na koncie „{account}” zostało {amount}.',
};
const LEFT_EVEN: HouseholdWords = {
  en: 'Together they come to 0 on the account “{account}”, but each item’s stock value or cost is wrong.',
  vi: 'Cộng lại bằng 0 ở tài khoản “{account}”, nhưng giá trị tồn kho hoặc giá vốn của từng mặt hàng bị sai.',
  pl: 'Razem dają 0 na koncie „{account}”, ale wartość zapasu lub koszt każdego towaru jest błędny.',
};
const WITH_VAT: Record<'open' | 'after', HouseholdWords> = {
  open: {
    en: '{amount} is left on the account “{account}”, the bill’s VAT included.',
    vi: '{amount} còn treo ở tài khoản “{account}”, gồm cả thuế GTGT của hóa đơn.',
    pl: 'Na koncie „{account}” zostało {amount}, razem z VAT z faktury.',
  },
  after: {
    en: '{amount} is left on the account “{account}” after {entries}, the bill’s VAT included.',
    vi: 'Sau {entries}, {amount} còn treo ở tài khoản “{account}”, gồm cả thuế GTGT của hóa đơn.',
    pl: 'Po {entries} na koncie „{account}” zostało {amount}, razem z VAT z faktury.',
  },
};
/** Instead of any of them. */
const MOVED: HouseholdWords = {
  en: 'Stock movements of these goods are on the account “{account}” too: {entries}. They may have put it right already, in full or in part. Look at them with your accountant before you correct anything.',
  vi: 'Trên tài khoản “{account}” cũng có phiếu kho của các mặt hàng này: {entries}. Có thể các phiếu đó đã điều chỉnh rồi, toàn bộ hoặc một phần. Hãy cùng kế toán xem lại trước khi điều chỉnh gì thêm.',
  pl: 'Na koncie „{account}” są też dokumenty magazynowe tych towarów: {entries}. Mogły już to poprawić, w całości lub w części. Sprawdź je z księgowym, zanim cokolwiek poprawisz.',
};
/** The same for debit notes of a later day. */
const NOTED: HouseholdWords = {
  en: 'Debit notes for these bills came later: {entries}. They may have put it right already, in full or in part. Look at them with your accountant before you correct anything.',
  vi: 'Sau đó đã có chứng từ trả lại hàng mua cho các hóa đơn này: {entries}. Có thể các chứng từ đó đã điều chỉnh rồi, toàn bộ hoặc một phần. Hãy cùng kế toán xem lại trước khi điều chỉnh gì thêm.',
  pl: 'Później doszły korekty zakupu do tych faktur: {entries}. Mogły już to poprawić, w całości lub w części. Sprawdź je z księgowym, zanim cokolwiek poprawisz.',
};
/** Where the amount can't be told: why, and what to look at. */
export const unsureWords = (x: LeftAtOtherPrice) =>
  x.moves.length ? MOVED : NOTED;
const FOREIGN: HouseholdWords = {
  en: 'The bill is in {currency}: the difference can come from the exchange rate alone.',
  vi: 'Hóa đơn bằng {currency}: chênh lệch có thể chỉ do tỷ giá.',
  pl: 'Faktura jest w {currency}: różnica może wynikać z samego kursu.',
};
/** `close`: in the year's last month. */
const TODO: HouseholdWords = {
  en: 'Compare each bill with the supplier’s invoice, and show the list to your accountant{close}. Is the bill right? Then your stock or the cost of what you sold is wrong. Is the bill wrong? Then what you owe is wrong, and the VAT with it. Is an entry made for it? Include the receipt or bill number in the remark so Month end can match the entry.',
  vi: 'Hãy so sánh từng hóa đơn với hóa đơn của nhà cung cấp và cho kế toán xem danh sách này{close}. Hóa đơn đã nhập đúng? Khi đó giá trị hàng tồn kho hoặc giá vốn của hàng đã bán bị sai. Hóa đơn đã nhập sai? Khi đó số tiền bạn nợ và thuế GTGT bị sai. Có bút toán điều chỉnh? Hãy ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải, để phần khóa sổ cuối tháng đối chiếu được bút toán.',
  pl: 'Porównaj każdą fakturę z fakturą dostawcy i pokaż tę listę księgowemu{close}. Faktura jest poprawna? Wtedy błędna jest wartość zapasów lub koszt sprzedanych towarów. Faktura jest błędna? Wtedy błędna jest kwota do zapłaty, a z nią VAT. Powstaje zapis, który to poprawia? Podaj w opisie numer przyjęcia lub faktury, aby zamknięcie miesiąca mogło go dopasować.',
};
export const NONE: HouseholdWords = { en: '', vi: '', pl: '' };
export const CLOSE: HouseholdWords = {
  en: ' before you close the year',
  vi: ' trước khi khóa sổ năm',
  pl: ' przed zamknięciem roku',
};
const UNNAMED: HouseholdWords = {
  en: 'Entries without such a number have {amount} on this account. Was one of them made for these goods receipts? Then a part is put right already: your accountant takes it off before making another entry.',
  vi: 'Các bút toán không ghi số như vậy có {amount} trên tài khoản này. Có bút toán nào dành cho các phiếu trên không? Nếu có, một phần đã được điều chỉnh: kế toán cần trừ phần đó trước khi ghi thêm.',
  pl: 'Zapisy bez takiego numeru mają na tym koncie {amount}. Czy któryś dotyczył tych przyjęć? Wtedy część jest już poprawiona: księgowy odejmuje ją przed kolejnym zapisem.',
};

export const inLines = (all: HouseholdWords[]): HouseholdWords => ({
  en: all.map((w) => w.en).join('\n'),
  vi: all.map((w) => w.vi).join('\n'),
  pl: all.map((w) => w.pl).join('\n'),
});
export const abs = (m: Money) => (m.isNegative() ? m.neg() : m);

/**
 * `batch`: the documents that it posts before this one. The last paragraph is
 * the same for all of its bills then, as the page tells it once.
 */
export async function otherPriceNote(
  doc: Doc,
  batch?: string[]
): Promise<OtherPriceView | null> {
  const { fyo } = doc;
  const found = await billAtOtherPrice(doc, batch);
  const typed = found ? null : await typedBillPrice(doc, batch);
  if (!(found || typed) || (await vatInCostNote(doc))) return null;
  if (!found) return typed;
  // Free goods that the bill leaves out are asked about by themselves.
  const free = new Set(
    (await freeGoodsNote(doc))?.goods.map((x) => x.item) ?? []
  );
  const its = found.differences.filter((x) => !free.has(x.item));
  if (!its.length) return null;
  const total = its.reduce((a, x) => a.sub(x.difference), fyo.pesa(0));
  const amount = amountIn(fyo, abs(total));
  const { account, byRate, currency } = found;
  const isEven = total.isZero();
  const facts = its.map((x) =>
    fillReturnWords(FACT, {
      item: x.item,
      receipt: x.receipts.join(', '),
      units: quantityText(x.quantity),
      came: amountIn(fyo, x.receiptRate),
      billed: amountIn(fyo, x.invoiceRate),
    })
  );
  return {
    account,
    amount: moneyToString(total),
    goods: its.map((x) => ({
      item: x.item,
      receipts: x.receipts,
      units: x.quantity,
      receiptRate: moneyToString(x.receiptRate),
      billRate: moneyToString(x.invoiceRate),
      amount: moneyToString(x.difference.neg()),
    })),
    words: byRate
      ? inLines([
          joinWords([
            ...facts,
            fillReturnWords(isEven ? RATE_EVEN : RATE_STAYS, {
              amount,
              account,
            }),
          ]),
          fillReturnWords(RATE_COMPARE, { currency: byRate }),
          RATE_ASK,
        ])
      : inLines([
          joinWords([
            ...facts,
            fillReturnWords(isEven ? EVEN : STAYS, { amount, account }),
          ]),
          joinWords([
            COMPARE,
            ...(currency ? [fillReturnWords(FOREIGN, { currency })] : []),
            ...(its.some((x) => x.difference.isPositive()) ? [AGREED] : []),
          ]),
          BILL,
          fillReturnWords(RECEIPT, {
            what:
              isEven || batch ? THESE : fillReturnWords(THE_AMOUNT, { amount }),
          }),
        ]),
    next: byRate
      ? `Before request_approval, compare the price in ${byRate} and exchangeRate with the supplier's invoice. One of them is wrong: update_draft_invoice. Both are right: tell the Human the amount, and to ask the accountant which rate applies to this purchase, with the bill, the goods receipt and any advance payment. ${RATE_ALONE} ${AGAIN}`
      : `Before request_approval, compare the price with the supplier's invoice, and tell the Human. The bill is wrong: update_draft_invoice. The goods receipt is wrong: only with the Human's go-ahead, and only if nothing of it was sold, moved or sent back, its month is open and no tax return is filed for it: discard_draft this bill (if a request is pending, the Human rejects it first); ask for the cancel of the original goods receipt by itself (request_approval, action cancel) and wait for it; if it is refused, stop, and tell the Human that the bill isn't in the books now and that the accountant decides; then enter the receipt again with its own date at the invoice's price, and make the bill from that one with draft_invoice_from_receipt, with the same date, invoiceSeries, invoiceNumber, invoiceDate and lineTaxes. If one of these isn't so, change nothing of the goods receipt: check the bill against the supplier's invoice, go on only if they match, and tell the Human to show the amount to the accountant. After a refused cancel, don't go on. ${AGAIN}`,
  };
}

/** `{ otherPrice }` for an answer, only when there is something to say. */
export async function otherPriceField(
  doc: Doc
): Promise<{ otherPrice?: OtherPriceView }> {
  const note = await otherPriceNote(doc);
  return note ? { otherPrice: note } : {};
}

/** Month end's list; not the goods receipts that another list has. */
export async function otherPricesLeft(
  fyo: Fyo,
  toDate: string,
  options: {
    limit: number;
    isYearEnd: boolean;
    /**
     * Whether another list has it. `hasAmount`: this one gives an amount, and
     * not of what stock movements have left, which the other can't tell.
     */
    isSaid: (receipt: string, hasAmount: boolean) => boolean;
    read?: typeof receivedNotBilled;
  }
): Promise<OtherPricesLeft | null> {
  const found = await leftAtOtherPrice(fyo, toDate, options.read);
  const its =
    found?.receipts.filter(
      (x) =>
        !x.receipt.receipts.some((r) =>
          options.isSaid(r, !x.isUnsure && !x.moves.length)
        )
    ) ?? [];
  if (!found || !its.length) return null;
  const { account, unnamed } = found;
  const listed = its.slice(0, options.limit);
  const bills = new Map<string, { currency?: string; vatPostedTo?: string }>();
  for (const x of listed)
    for (const b of (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: ['name', 'currency', 'vatPostedTo'],
      filters: { name: ['in', x.receipt.invoices] },
    })) as { name: string; currency?: string; vatPostedTo?: string }[])
      bills.set(b.name, b);
  const isInCost = (x: LeftAtOtherPrice) =>
    x.receipt.invoices.some((name) => bills.get(name)?.vatPostedTo === 'Cost');
  const leftWords = (x: LeftAtOtherPrice) => {
    if (x.isUnsure) return unsureWords(x);
    if (x.amount.isZero() && !after(x).length) return LEFT_EVEN;
    if (isInCost(x)) return WITH_VAT[after(x).length ? 'after' : 'open'];
    return after(x).length ? OPEN_AFTER : OPEN;
  };
  const own = companyCurrency(fyo);
  const currenciesOf = (x: LeftAtOtherPrice) => [
    ...new Set(
      x.receipt
        .byPrice!.differences.map((d) => bills.get(d.invoice)?.currency)
        .filter((c): c is string => !!c && c !== own)
    ),
  ];
  return leftList(fyo, {
    ...{ its, listed, account, isYearEnd: options.isYearEnd },
    summary: (many, sum) =>
      fillReturnWords(COUNT[many], {
        count: String(its.length),
        amount:
          !sum || sum.isZero()
            ? NONE
            : fillReturnWords(SUM[many], { amount: amountIn(fyo, sum) }),
      }),
    todo: joinWords([
      fillReturnWords(TODO, { close: options.isYearEnd ? CLOSE : NONE }),
      ...unnamedWords(fyo, unnamed),
    ]),
    words: (x) => [
      ...x.receipt.byPrice!.differences.map((d) =>
        fillReturnWords(LEFT, {
          item: d.item,
          units: quantityText(d.quantity),
          came: amountIn(fyo, d.receiptRate),
          billed: amountIn(fyo, d.invoiceRate),
          bill: d.invoice,
        })
      ),
      fillReturnWords(leftWords(x), {
        amount: amountIn(fyo, abs(x.amount)),
        account,
        entries: namedBy(x),
      }),
      ...currenciesOf(x).map((currency) =>
        fillReturnWords(FOREIGN, { currency })
      ),
    ],
  });
}

/** What `entries` is in the words for one of them. */
export const namedBy = (x: LeftAtOtherPrice) =>
  (!x.isUnsure ? after(x) : x.moves.length ? x.moves : x.notes).join(', ');

/** What put a part of it right. */
export const after = (x: LeftAtOtherPrice) => [...x.entries, ...x.moves];

/** What entries that name none of them have on the account, if any. */
export const unnamedWords = (fyo: Fyo, unnamed: Money | null) =>
  unnamed
    ? [fillReturnWords(UNNAMED, { amount: amountIn(fyo, abs(unnamed)) })]
    : [];

/** One of Month end's lists of goods receipts, as the page shows it. */
export function leftList(
  fyo: Fyo,
  of: {
    its: LeftAtOtherPrice[];
    listed: LeftAtOtherPrice[];
    account: string;
    isYearEnd: boolean;
    /** `sum`: null when it can't be told of one of them. */
    summary: (many: 'one' | 'more', sum: Money | null) => HouseholdWords;
    todo: HouseholdWords;
    /** After the goods receipts and the supplier. */
    words: (x: LeftAtOtherPrice) => HouseholdWords[];
  }
): OtherPricesLeft {
  const sum = of.its.some((x) => x.isUnsure)
    ? null
    : of.its.reduce((a, x) => a.add(abs(x.amount)), fyo.pesa(0));
  return {
    count: of.its.length,
    account: of.account,
    amount: sum && moneyToString(sum),
    isYearEnd: of.isYearEnd,
    summary: of.summary(of.its.length === 1 ? 'one' : 'more', sum),
    todo: of.todo,
    receipts: of.listed.map((x) => ({
      receipt: x.receipt.receipt,
      receipts: x.receipt.receipts,
      invoices: x.receipt.invoices,
      party: x.receipt.party,
      date: x.receipt.date,
      amount: x.isUnsure ? null : moneyToString(x.amount),
      documents: [
        ...x.receipt.receipts.map((name) => ({
          schemaName: PurchaseReceipt as string,
          name,
        })),
        ...[...x.receipt.invoices, ...x.notes].map((name) => ({
          schemaName: PurchaseInvoice as string,
          name,
        })),
        ...x.entries.map((name) => ({
          schemaName: ModelNameEnum.JournalEntry as string,
          name,
        })),
        ...x.moves.map((name) => ({
          schemaName: ModelNameEnum.StockMovement as string,
          name,
        })),
      ],
      words: joinWords([
        fillReturnWords(
          {
            en: '{names} ({party}):',
            vi: '{names} ({party}):',
            pl: '{names} ({party}):',
          },
          { names: x.receipt.receipts.join(', '), party: x.receipt.party }
        ),
        ...of.words(x),
      ]),
    })),
  };
}
