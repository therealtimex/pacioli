/**
 * Pacioli (issues 405 and 409): what goodsAcrossYearEnd.ts says, in
 * finance-architect's words. None hints at an entry: which one would put it
 * right is the accountant's to say. `{date}` is the year's last day.
 */
import type { HouseholdWords } from 'regional/vnHouseholdTax';

type Said =
  | 'invoicedLater'
  | 'notInvoiced'
  | 'notInvoicedOver'
  | 'notInvoicedYet'
  | 'shippedLater'
  | 'notShipped'
  | 'notShippedOver'
  | 'notShippedYet';

export const YEAR_END_WORDS: Record<Said, HouseholdWords> = {
  invoicedLater: {
    en: 'Shipped by {date} and invoiced after it: {count}. Their cost, {cost}, is in this year. Their revenue, {revenue} before tax, is in the next. If the customers had the goods by {date}, the revenue belongs to this year too, and this year’s profit and the income tax on it are usually too low. Don’t give an invoice an earlier date. Ask your accountant before you close the year.',
    vi: 'Đã xuất giao đến ngày {date} nhưng lập hóa đơn sau ngày đó: {count}. Giá vốn {cost} nằm trong năm nay, còn doanh thu {revenue} chưa thuế nằm ở năm sau. Nếu khách đã nhận hàng chậm nhất ngày {date} thì doanh thu cũng thuộc năm nay; khi đó lợi nhuận năm nay và thuế thu nhập tính trên đó thường bị thấp. Đừng ghi lùi ngày hóa đơn. Hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Wydane do {date}, a zafakturowane później: {count}. Koszt, {cost}, jest w tym roku, a przychód, {revenue} bez podatku, w następnym. Jeśli klienci mieli towar najpóźniej {date}, przychód też należy do tego roku, a zysk tego roku i podatek dochodowy od niego są zwykle za niskie. Nie wystawiaj faktury z wcześniejszą datą. Zapytaj księgowego, zanim zamkniesz rok.',
  },
  notInvoiced: {
    en: 'Shipped by {date}, and Pacioli finds no invoice for some or all of it: {count}. The cost, {cost}, is in this year.',
    vi: 'Đã xuất giao đến ngày {date} nhưng Pacioli không tìm thấy hóa đơn cho một phần hoặc toàn bộ số hàng: {count}. Giá vốn {cost} nằm trong năm nay.',
    pl: 'Wydane do {date}, a Pacioli nie znajduje faktury na część lub całość: {count}. Koszt, {cost}, jest w tym roku.',
  },
  notInvoicedOver: {
    en: 'If there is an invoice that isn’t linked to the shipment, look at its date: in this year, nothing is missing; later, its revenue is in the next year. If it was a sale and there is no invoice, make one now, with today’s date. Goods that you gave away, or that a shop is selling for you, need something else. Unless nothing is missing, ask your accountant before you close the year.',
    vi: 'Nếu có hóa đơn chưa liên kết với phiếu xuất kho, hãy xem ngày của hóa đơn: trong năm nay thì không thiếu gì; sau đó thì doanh thu nằm ở năm sau. Nếu là hàng bán mà chưa có hóa đơn, hãy lập ngay với ngày hôm nay. Hàng cho, tặng hoặc gửi đại lý bán hộ thì xử lý khác. Trừ khi không thiếu gì, hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Jeśli jest faktura niepowiązana z wydaniem, sprawdź jej datę: z tego roku – niczego nie brakuje; późniejsza – przychód jest w następnym roku. Jeśli to była sprzedaż, a faktury nie ma, wystaw ją teraz, z dzisiejszą datą. Towar podarowany albo oddany do sklepu, który sprzedaje go za Ciebie, wymaga czegoś innego. Jeśli czegoś brakuje, zapytaj księgowego, zanim zamkniesz rok.',
  },
  notInvoicedYet: {
    en: 'If it was a sale, invoice it by {date}: then the revenue and the cost are in the same year.',
    vi: 'Nếu là hàng bán, hãy lập hóa đơn chậm nhất ngày {date}: khi đó doanh thu và giá vốn nằm trong cùng một năm.',
    pl: 'Jeśli to była sprzedaż, wystaw fakturę najpóźniej {date}: przychód i koszt będą wtedy w tym samym roku.',
  },
  shippedLater: {
    en: 'Invoiced by {date} and shipped after it: {count}. Their revenue, {revenue} before tax, is in this year. Their cost, {cost}, is in the next. So this year’s profit, and the income tax on it, are too high. If the goods really left by {date}, the shipment has the wrong day. If not, leave the dates as they are. Ask your accountant before you close the year.',
    vi: 'Đã lập hóa đơn đến ngày {date} nhưng xuất giao sau ngày đó: {count}. Doanh thu {revenue} chưa thuế nằm trong năm nay, còn giá vốn {cost} nằm ở năm sau. Vì vậy lợi nhuận năm nay và thuế thu nhập tính trên đó cao hơn thực tế. Nếu hàng thực sự đã rời kho chậm nhất ngày {date} thì ngày trên phiếu xuất kho bị sai. Nếu không, hãy giữ nguyên các ngày. Hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Zafakturowane do {date}, a wydane później: {count}. Przychód, {revenue} bez podatku, jest w tym roku, a koszt, {cost}, w następnym. Dlatego zysk tego roku i podatek dochodowy od niego są za wysokie. Jeśli towar naprawdę wyszedł najpóźniej {date}, wydanie ma złą datę. Jeśli nie, zostaw daty bez zmian. Zapytaj księgowego, zanim zamkniesz rok.',
  },
  notShipped: {
    en: 'Invoiced by {date}, and Pacioli finds no shipment for some or all of it: {count}. Their revenue, {revenue} before tax, is in this year, without a cost.',
    vi: 'Đã lập hóa đơn đến ngày {date} nhưng Pacioli không tìm thấy phiếu xuất kho cho một phần hoặc toàn bộ số hàng: {count}. Doanh thu {revenue} chưa thuế nằm trong năm nay mà chưa có giá vốn.',
    pl: 'Zafakturowane do {date}, a Pacioli nie znajduje wydania na część lub całość: {count}. Przychód, {revenue} bez podatku, jest w tym roku, bez kosztu.',
  },
  notShippedOver: {
    en: 'If there is a shipment that isn’t linked to the invoice, look at its day. If the goods left by {date}, enter the shipment with the day they really left. If they haven’t left yet, for example because you invoiced in advance, leave the dates as they are and ask your accountant before you close the year.',
    vi: 'Nếu có phiếu xuất kho chưa liên kết với hóa đơn, hãy xem ngày của phiếu. Nếu hàng đã rời kho chậm nhất ngày {date}, hãy lập phiếu xuất kho với đúng ngày hàng rời kho. Nếu hàng chưa giao, ví dụ vì lập hóa đơn trước, hãy giữ nguyên các ngày và hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Jeśli jest wydanie niepowiązane z fakturą, sprawdź jego dzień. Jeśli towar wyszedł najpóźniej {date}, wprowadź wydanie z dniem, w którym naprawdę wyszedł. Jeśli jeszcze nie wyszedł, na przykład dlatego, że faktura jest z góry, zostaw daty bez zmian i zapytaj księgowego, zanim zamkniesz rok.',
  },
  notShippedYet: {
    en: 'Goods that leave by {date} have their cost in this year too: enter the shipment with the day they really leave. If they will leave later, leave the dates as they are and ask your accountant before you close the year.',
    vi: 'Hàng rời kho chậm nhất ngày {date} thì giá vốn cũng nằm trong năm nay: hãy lập phiếu xuất kho với đúng ngày hàng rời kho. Nếu hàng sẽ giao sau đó, hãy giữ nguyên các ngày và hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Towar, który wyjdzie najpóźniej {date}, ma koszt też w tym roku: wprowadź wydanie z dniem, w którym naprawdę wychodzi. Jeśli wyjdzie później, zostaw daty bez zmian i zapytaj księgowego, zanim zamkniesz rok.',
  },
};
