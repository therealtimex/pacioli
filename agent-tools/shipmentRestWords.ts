/**
 * Pacioli: what is said of a shipment that is invoiced only in part: on the
 * VAT return and at the year's end, by the same words (finance-architect's).
 * A line break is a paragraph on the page.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { companyCurrency } from './helpers';
import { amountIn } from './lateBills';
import { moneyToString } from './money';
import type { SmallRests } from './viewTypes';

const PARTLY: HouseholdWords = {
  en: 'Some shipments are invoiced only in part; the list says how much isn’t. Does the customer still have to pay for it? Then have your agent invoice it from the shipment. Did you give it away, or agree on one price for all? Then don’t invoice it as a sale, and ask your accountant what the invoice needs.',
  vi: 'Có phiếu xuất kho chỉ mới lập hóa đơn một phần; danh sách ghi số lượng chưa có hóa đơn. Nếu khách hàng còn phải trả tiền cho số hàng này, hãy bảo trợ lý lập hóa đơn từ phiếu xuất kho. Nếu bạn cho, tặng số hàng này hoặc đã thỏa thuận một giá cho tất cả, đừng lập hóa đơn như hàng bán mà hãy hỏi kế toán cần ghi gì trên hóa đơn.',
  pl: 'Niektóre wydania są zafakturowane tylko w części; lista podaje, ile nie jest. Czy klient ma jeszcze za to zapłacić? Zleć agentowi wystawienie faktury z wydania. Czy to był prezent albo jedna cena za wszystko? Nie fakturuj tego jako sprzedaży i zapytaj księgowego, co ma być na fakturze.',
};
/** On the VAT return the accountant comes first: from the sentence to this. */
const ON_RETURN: Record<keyof HouseholdWords, [string, string]> = {
  en: [
    'Then have your agent invoice it from the shipment.',
    'Then ask your accountant about the invoice’s date and the return its VAT belongs on, and have your agent invoice it from the shipment after that.',
  ],
  vi: [
    'Nếu khách hàng còn phải trả tiền cho số hàng này, hãy bảo trợ lý lập hóa đơn từ phiếu xuất kho.',
    'Nếu khách hàng còn phải trả tiền cho số hàng này, hãy hỏi kế toán về ngày lập hóa đơn và tờ khai phải kê khai thuế GTGT, sau đó bảo trợ lý lập hóa đơn từ phiếu xuất kho.',
  ],
  pl: [
    'Zleć agentowi wystawienie faktury z wydania.',
    'Zapytaj księgowego o datę faktury i o to, w której deklaracji ma być jej VAT, a potem zleć agentowi wystawienie faktury z wydania.',
  ],
};
/** At the year's end what to check comes last, after this. */
const ON_LIST: Record<keyof HouseholdWords, string> = {
  en: 'Then follow the advice below before your agent invoices it from the shipment.',
  vi: 'Nếu khách hàng còn phải trả tiền cho số hàng này, hãy làm theo hướng dẫn ở dưới trước khi bảo trợ lý lập hóa đơn từ phiếu xuất kho.',
  pl: 'Zanim zlecisz agentowi wystawienie faktury z wydania, postępuj zgodnie z zaleceniami poniżej.',
};
const FILED: HouseholdWords = {
  en: 'Is this return filed already? Then don’t change it yourself: ask your accountant whether it has to be corrected.',
  vi: 'Nếu tờ khai này đã nộp, đừng tự sửa: hãy hỏi kế toán có phải khai bổ sung hay không.',
  pl: 'Ta deklaracja jest już złożona? Nie zmieniaj jej samodzielnie: zapytaj księgowego, czy trzeba ją skorygować.',
};
/** In a Vietnamese company, whose law wants an invoice for these too. */
const GIFTS: HouseholdWords = {
  en: 'In Vietnam, goods given away and samples need an invoice too.',
  vi: 'Tại Việt Nam, hàng cho, biếu, tặng và hàng mẫu cũng phải có hóa đơn.',
  pl: 'W Wietnamie faktury wymagają też prezenty i próbki.',
};
const SMALL: Record<'smallNotInvoiced' | 'smallNotShipped', HouseholdWords> = {
  smallNotInvoiced: {
    en: 'Shipments with less than 1% of an item not invoiced: {count}, together {amount} before tax. That is usually only rounding of the weight. If the amount is too high for that, ask your agent which shipments they are.',
    vi: 'Phiếu xuất kho có mặt hàng còn dưới 1% số lượng chưa có hóa đơn: {count}, tổng cộng {amount} chưa gồm thuế. Thường đây chỉ là do làm tròn khối lượng. Nếu số tiền này quá lớn, hãy hỏi trợ lý đó là những phiếu nào.',
    pl: 'Wydania, w których mniej niż 1% ilości towaru nie jest zafakturowane: {count}, razem {amount} bez podatku. To zwykle tylko zaokrąglenie wagi. Jeśli kwota jest na to za wysoka, zapytaj agenta, które to wydania.',
  },
  smallNotShipped: {
    en: 'Invoices with less than 1% of an item not shipped: {count}, together {amount} before tax. That is usually only rounding of the weight. If the amount is too high for that, ask your agent which invoices they are.',
    vi: 'Hóa đơn có mặt hàng còn dưới 1% số lượng chưa có phiếu xuất kho: {count}, tổng cộng {amount} chưa gồm thuế. Thường đây chỉ là do làm tròn khối lượng. Nếu số tiền này quá lớn, hãy hỏi trợ lý đó là những hóa đơn nào.',
    pl: 'Faktury, w których mniej niż 1% ilości towaru nie jest wydane: {count}, razem {amount} bez podatku. To zwykle tylko zaokrąglenie wagi. Jeśli kwota jest na to za wysoka, zapytaj agenta, które to faktury.',
  },
};

/** One text: a line break between two of them. */
export const paragraphs = (xs: HouseholdWords[]): HouseholdWords => ({
  en: xs.map((x) => x.en).join('\n'),
  vi: xs.map((x) => x.vi).join('\n'),
  pl: xs.map((x) => x.pl).join('\n'),
});

/** `words`, and in a Vietnamese company what its law says of gifts. */
export function withGifts(fyo: Fyo, words: HouseholdWords): HouseholdWords {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return words;
  return {
    en: `${words.en} ${GIFTS.en}`,
    vi: `${words.vi} ${GIFTS.vi}`,
    pl: `${words.pl} ${GIFTS.pl}`,
  };
}

export function partlyWords(fyo: Fyo): HouseholdWords[] {
  const its = (l: keyof HouseholdWords) =>
    PARTLY[l].replace(ON_RETURN[l][0], ON_LIST[l]);
  return [withGifts(fyo, { en: its('en'), vi: its('vi'), pl: its('pl') })];
}
export function partlyOnReturn(fyo: Fyo): HouseholdWords[] {
  const its = (l: keyof HouseholdWords) => PARTLY[l].replace(...ON_RETURN[l]);
  const words = withGifts(fyo, { en: its('en'), vi: its('vi'), pl: its('pl') });
  return [
    {
      en: `${words.en} ${FILED.en}`,
      vi: `${words.vi} ${FILED.vi}`,
      pl: `${words.pl} ${FILED.pl}`,
    },
  ];
}

export function smallRests(
  fyo: Fyo,
  kind: keyof typeof SMALL,
  documents: string[],
  amount: Money
): SmallRests {
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  const sum = roundHalfAwayFromZero(amount, decimals);
  return {
    count: documents.length,
    amount: moneyToString(sum),
    documents,
    words: fillReturnWords(SMALL[kind], {
      count: String(documents.length),
      amount: amountIn(fyo, sum),
    }),
  };
}
