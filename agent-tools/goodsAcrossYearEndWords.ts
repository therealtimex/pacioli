/**
 * Pacioli (issues 405 and 409): what goodsAcrossYearEnd.ts says, in
 * finance-architect's words. None hints at an entry: which one would put it
 * right is the accountant's to say. `{date}` is the year's last day.
 * A line break is a paragraph on the page.
 */
import type { HouseholdWords } from 'regional/vnHouseholdTax';

type Said =
  | 'invoicedLater'
  | 'notInvoiced'
  | 'notInvoicedOver'
  | 'notInvoicedYet'
  | 'sameAsInvoiced'
  | 'shippedLater'
  | 'notShipped'
  | 'notShippedOver'
  | 'notShippedYet'
  | 'sameAsShipped'
  | 'moreShipped'
  | 'moreInvoiced'
  | 'moreDiffer';

export const YEAR_END_WORDS: Record<Said, HouseholdWords> = {
  invoicedLater: {
    en: 'Shipped by {date} and invoiced after it: {count}. Their cost, {cost}, is in this year. Their revenue, {revenue} before tax, is in the next.\nIf the customers had the goods by {date}, the revenue belongs to this year too, and this year’s profit and the income tax on it are usually too low. Don’t give an invoice an earlier date. Ask your accountant before you close the year.',
    vi: 'Đã xuất giao đến ngày {date} nhưng lập hóa đơn sau ngày đó: {count}. Giá vốn {cost} nằm trong năm nay, còn doanh thu {revenue} chưa thuế nằm ở năm sau.\nNếu khách đã nhận hàng chậm nhất ngày {date} thì doanh thu cũng thuộc năm nay; khi đó lợi nhuận năm nay và thuế thu nhập tính trên đó thường bị thấp. Đừng ghi lùi ngày hóa đơn. Hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Wydane do {date}, a zafakturowane później: {count}. Koszt, {cost}, jest w tym roku, a przychód, {revenue} bez podatku, w następnym.\nJeśli klienci mieli towar najpóźniej {date}, przychód też należy do tego roku, a zysk tego roku i podatek dochodowy od niego są zwykle za niskie. Nie wystawiaj faktury z wcześniejszą datą. Zapytaj księgowego, zanim zamkniesz rok.',
  },
  notInvoiced: {
    en: 'Shipped by {date}, and Pacioli finds no invoice for some or all of it: {count}. The cost, {cost}, is in this year.',
    vi: 'Đã xuất giao đến ngày {date} nhưng Pacioli không tìm thấy hóa đơn cho một phần hoặc toàn bộ số hàng: {count}. Giá vốn {cost} nằm trong năm nay.',
    pl: 'Wydane do {date}, a Pacioli nie znajduje faktury na część lub całość: {count}. Koszt, {cost}, jest w tym roku.',
  },
  notInvoicedOver: {
    en: 'If there is an invoice that isn’t linked to the shipment, look at its date: in this year, nothing is missing if it covers the whole sale; later, its revenue is in the next year. If any part of a sale still needs an invoice, ask your accountant now about the dates and any applicable tax before invoicing. Issue any overdue invoice promptly with the actual issue date, never an earlier one. Goods that you gave away, or that a shop is selling for you, need something else. Unless nothing is missing, ask your accountant before you close the year.',
    vi: 'Nếu có hóa đơn chưa liên kết với phiếu xuất kho, hãy xem ngày của hóa đơn: trong năm nay và hóa đơn gồm toàn bộ số hàng đã bán thì không thiếu gì; sau đó thì doanh thu nằm ở năm sau. Nếu còn phần hàng đã bán cần lập hóa đơn, hãy hỏi ngay kế toán về ngày lập hóa đơn, ngày giao hàng và thuế GTGT trước khi lập hóa đơn. Nếu đã quá hạn, hãy lập hóa đơn ngay theo ngày thực tế lập hóa đơn, đừng ghi lùi ngày. Hàng cho, tặng hoặc gửi đại lý bán hộ thì xử lý khác. Trừ khi không thiếu gì, hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Jeśli jest faktura niepowiązana z wydaniem, sprawdź jej datę: z tego roku – niczego nie brakuje, jeśli obejmuje całą sprzedaż; późniejsza – przychód jest w następnym roku. Jeśli choć część sprzedaży wymaga jeszcze faktury, zapytaj teraz księgowego o daty i VAT, zanim ją wystawisz. Jeśli termin już minął, wystaw fakturę niezwłocznie z rzeczywistą datą wystawienia, bez cofania daty. Towar podarowany albo oddany do sklepu, który sprzedaje go za Ciebie, wymaga czegoś innego. Jeśli czegoś brakuje, zapytaj księgowego, zanim zamkniesz rok.',
  },
  notInvoicedYet: {
    en: 'First look whether these goods are invoiced already, on an invoice that isn’t linked to the shipment. If it has all of them and is dated in this year, there is nothing to do, though they stay on this list: don’t make a second invoice. If any part of a sale still needs an invoice, check when it’s due. If you’ve already filed the VAT return for that period or changed VAT methods, ask your accountant before invoicing. When due, invoice only the missing part from the shipment. If overdue, do it promptly with the actual issue date.',
    vi: 'Trước hết hãy xem số hàng này đã có hóa đơn nào chưa liên kết với phiếu xuất kho hay không. Nếu hóa đơn đó đã gồm toàn bộ số hàng và ghi ngày trong năm nay thì không cần làm gì, dù hàng vẫn còn trong danh sách này: đừng lập hóa đơn thứ hai. Nếu còn phần hàng đã bán cần lập hóa đơn, hãy kiểm tra thời điểm phải lập hóa đơn. Nếu đã nộp tờ khai thuế GTGT của kỳ đó hoặc đã đổi phương pháp tính thuế GTGT, hãy hỏi kế toán trước khi lập hóa đơn. Đến hạn, hãy lập hóa đơn từ phiếu xuất kho chỉ cho phần còn thiếu. Nếu đã quá hạn, hãy lập ngay theo ngày thực tế lập hóa đơn.',
    pl: 'Najpierw sprawdź, czy ten towar nie jest już na fakturze niepowiązanej z wydaniem. Jeśli obejmuje cały towar i ma datę z tego roku, nie trzeba nic robić, choć towar zostaje na tej liście: nie wystawiaj drugiej faktury. Jeśli choć część sprzedaży wymaga jeszcze faktury, sprawdź termin jej wystawienia. Jeśli deklaracja VAT za ten okres została już złożona lub zmieniła się metoda rozliczania VAT, zapytaj księgowego przed wystawieniem faktury. W terminie wystaw fakturę na podstawie wydania tylko na brakującą część. Jeśli termin już minął, zrób to niezwłocznie z rzeczywistą datą wystawienia.',
  },
  /** On the shipments' list: the same customer and item is on the other. */
  sameAsInvoiced: {
    en: 'For {same} of these, there is an invoice without a shipment that has the same customer and the same goods; the list names it beside each. If it is the same sale, make no second invoice and no second shipment.',
    vi: 'Với {same} phiếu trong số này, có hóa đơn chưa có phiếu xuất kho của cùng khách hàng và cùng loại hàng; danh sách ghi số hóa đơn đó bên cạnh từng phiếu. Nếu là cùng một lần bán, đừng lập thêm hóa đơn hay phiếu xuất kho.',
    pl: 'Dla {same} z nich jest faktura bez wydania, z tym samym klientem i tym samym towarem; lista podaje ją przy każdym. Jeśli to ta sama sprzedaż, nie wystawiaj drugiej faktury ani drugiego wydania.',
  },
  shippedLater: {
    en: 'Invoiced by {date} and shipped after it: {count}. Their revenue, {revenue} before tax, is in this year. Their cost, {cost}, is in the next. So this year’s profit, and the income tax on it, are too high.\nIf the goods really left by {date}, the shipment has the wrong day. If not, leave the dates as they are. Ask your accountant before you close the year.',
    vi: 'Đã lập hóa đơn đến ngày {date} nhưng xuất giao sau ngày đó: {count}. Doanh thu {revenue} chưa thuế nằm trong năm nay, còn giá vốn {cost} nằm ở năm sau. Vì vậy lợi nhuận năm nay và thuế thu nhập tính trên đó cao hơn thực tế.\nNếu hàng thực sự đã rời kho chậm nhất ngày {date} thì ngày trên phiếu xuất kho bị sai. Nếu không, hãy giữ nguyên các ngày. Hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Zafakturowane do {date}, a wydane później: {count}. Przychód, {revenue} bez podatku, jest w tym roku, a koszt, {cost}, w następnym. Dlatego zysk tego roku i podatek dochodowy od niego są za wysokie.\nJeśli towar naprawdę wyszedł najpóźniej {date}, wydanie ma złą datę. Jeśli nie, zostaw daty bez zmian. Zapytaj księgowego, zanim zamkniesz rok.',
  },
  notShipped: {
    en: 'Invoiced by {date}, and Pacioli finds no shipment for some or all of it: {count}. Their revenue, {revenue} before tax, is in this year, without a cost.',
    vi: 'Đã lập hóa đơn đến ngày {date} nhưng Pacioli không tìm thấy phiếu xuất kho cho một phần hoặc toàn bộ số hàng: {count}. Doanh thu {revenue} chưa thuế nằm trong năm nay mà chưa có giá vốn.',
    pl: 'Zafakturowane do {date}, a Pacioli nie znajduje wydania na część lub całość: {count}. Przychód, {revenue} bez podatku, jest w tym roku, bez kosztu.',
  },
  notShippedOver: {
    en: 'If there is a shipment that isn’t linked to the invoice, look at its day: in this year, nothing is missing, and don’t enter a second one; later, its cost is in the next year, so ask your accountant. If there is none and the goods left by {date}, enter the shipment with the day they really left. If they haven’t left yet, for example because you invoiced in advance, leave the dates as they are and ask your accountant before you close the year.',
    vi: 'Nếu có phiếu xuất kho chưa liên kết với hóa đơn, hãy xem ngày của phiếu: trong năm nay thì không thiếu gì, và đừng lập phiếu thứ hai; sau đó thì giá vốn nằm ở năm sau, hãy hỏi kế toán. Nếu chưa có phiếu mà hàng đã rời kho chậm nhất ngày {date}, hãy lập phiếu xuất kho với đúng ngày hàng rời kho. Nếu hàng chưa giao, ví dụ vì lập hóa đơn trước, hãy giữ nguyên các ngày và hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Jeśli jest wydanie niepowiązane z fakturą, sprawdź jego dzień: z tego roku – niczego nie brakuje i nie wprowadzaj drugiego; późniejsze – koszt jest w następnym roku, więc zapytaj księgowego. Jeśli wydania nie ma, a towar wyszedł najpóźniej {date}, wprowadź je z dniem, w którym naprawdę wyszedł. Jeśli jeszcze nie wyszedł, na przykład dlatego, że faktura jest z góry, zostaw daty bez zmian i zapytaj księgowego, zanim zamkniesz rok.',
  },
  notShippedYet: {
    en: 'First look whether there is a shipment of these goods already that isn’t linked to the invoice. If it has all of them and is dated in this year, there is nothing to do, though they stay on this list: don’t enter a second one. If there is none: goods that leave by {date} have their cost in this year too, so enter the shipment with the day they really leave. If they will leave later, leave the dates as they are and ask your accountant before you close the year.',
    vi: 'Trước hết hãy xem số hàng này đã có phiếu xuất kho nào chưa liên kết với hóa đơn hay không. Nếu phiếu đó đã gồm toàn bộ số hàng và ghi ngày trong năm nay thì không cần làm gì, dù hàng vẫn còn trong danh sách này: đừng lập phiếu thứ hai. Nếu chưa có phiếu: hàng rời kho chậm nhất ngày {date} thì giá vốn cũng nằm trong năm nay, nên hãy lập phiếu xuất kho với đúng ngày hàng rời kho. Nếu hàng sẽ giao sau đó, hãy giữ nguyên các ngày và hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Najpierw sprawdź, czy nie ma już wydania tego towaru niepowiązanego z fakturą. Jeśli obejmuje cały towar i ma datę z tego roku, nie trzeba nic robić, choć towar zostaje na tej liście: nie wprowadzaj drugiego. Jeśli go nie ma: towar, który wyjdzie najpóźniej {date}, ma koszt też w tym roku, więc wprowadź wydanie z dniem, w którym naprawdę wychodzi. Jeśli wyjdzie później, zostaw daty bez zmian i zapytaj księgowego, zanim zamkniesz rok.',
  },
  /** On the invoices' list. */
  sameAsShipped: {
    en: 'For {same} of these, there is a shipment without an invoice that has the same customer and the same goods; the list names it beside each. If it is the same sale, make no second invoice and no second shipment.',
    vi: 'Với {same} hóa đơn trong số này, có phiếu xuất kho chưa có hóa đơn của cùng khách hàng và cùng loại hàng; danh sách ghi số phiếu đó bên cạnh từng hóa đơn. Nếu là cùng một lần bán, đừng lập thêm hóa đơn hay phiếu xuất kho.',
    pl: 'Dla {same} z nich jest wydanie bez faktury, z tym samym klientem i tym samym towarem; lista podaje je przy każdej. Jeśli to ta sama sprzedaż, nie wystawiaj drugiej faktury ani drugiego wydania.',
  },
  moreShipped: {
    en: '{item}, {customer}: {shipped} left, {invoiced} are on invoices without a shipment. So even if it is the same sale, at least {rest} have no invoice on this list. Look for it first. Check whether those {rest} still need an invoice and follow the advice below before invoicing.',
    vi: '{item}, {customer}: đã xuất {shipped}, có {invoiced} nằm trên hóa đơn chưa có phiếu xuất kho. Vì vậy, dù là cùng một lần bán, ít nhất {rest} chưa có hóa đơn trong danh sách này. Trước hết hãy tìm hóa đơn đó. Hãy kiểm tra xem có cần lập hóa đơn cho {rest} đơn vị đó nữa không và làm theo hướng dẫn ở dưới trước khi lập hóa đơn.',
    pl: '{item}, {customer}: wydano {shipped}, a {invoiced} jest na fakturach bez wydania. Nawet jeśli to ta sama sprzedaż, co najmniej {rest} nie ma faktury na tej liście. Najpierw jej poszukaj. Sprawdź, czy te {rest} szt. nadal wymagają faktury. Przed jej wystawieniem postępuj zgodnie z zaleceniami poniżej.',
  },
  moreInvoiced: {
    en: '{item}, {customer}: {invoiced} are invoiced, {shipped} are on shipments without an invoice. So even if it is the same sale, at least {rest} have no shipment on this list. Look for it first. If they have left, enter a shipment for only those {rest}, with the day they left. If they haven’t, leave it.',
    vi: '{item}, {customer}: đã lập hóa đơn {invoiced}, có {shipped} nằm trên phiếu xuất kho chưa có hóa đơn. Vì vậy, dù là cùng một lần bán, ít nhất {rest} chưa có phiếu xuất kho trong danh sách này. Trước hết hãy tìm phiếu đó. Nếu hàng đã rời kho, chỉ lập phiếu cho {rest} này, với đúng ngày hàng rời kho. Nếu chưa, hãy để nguyên.',
    pl: '{item}, {customer}: zafakturowano {invoiced}, a {shipped} jest na wydaniach bez faktury. Nawet jeśli to ta sama sprzedaż, co najmniej {rest} nie ma wydania na tej liście. Najpierw go poszukaj. Jeśli towar wyszedł, wprowadź wydanie tylko na te {rest}, z dniem, w którym wyszedł. Jeśli nie, zostaw to.',
  },
  moreDiffer: {
    en: "The quantities of other goods don't match either: {more}. Compare them before you decide.",
    vi: 'Còn mặt hàng khác có số lượng không khớp: {more}. Hãy so sánh trước khi quyết định.',
    pl: 'Ilości różnią się też przy innych towarach: {more}. Porównaj je, zanim zdecydujesz.',
  },
};
