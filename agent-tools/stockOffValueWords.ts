/**
 * Pacioli (issues 208 and 404): what stockOffValue.ts says, in
 * finance-architect's words. A journal entry alone never puts a value in the
 * stock right; whether to, and at what price, is the accountant's to say.
 */

type Said =
  | 'noGoods'
  | 'noGoodsBelow'
  | 'belowNothing'
  | 'fewerThanNone'
  | 'wayOut'
  | 'wayOutClosed'
  | 'differ'
  | 'differNone'
  | 'issues'
  | 'receipts'
  | 'closedFirst'
  | 'left'
  | 'unexplained';

export const STOCK_OFF_WORDS: Record<
  Said,
  { en: string; vi: string; pl: string }
> = {
  noGoods: {
    en: 'No goods left, but still a value: {amount} in all (lines: {count}). Stock is too high by it and so is the profit, unless part of it belongs to the same goods in another warehouse.',
    vi: 'Đã hết hàng nhưng vẫn còn giá trị: tổng cộng {amount} (số dòng: {count}). Hàng tồn kho và lợi nhuận đang cao hơn thực tế đúng bằng số đó, trừ khi một phần thuộc về cùng mặt hàng ở kho khác.',
    pl: 'Towaru już nie ma, a wartość została: razem {amount} (pozycje: {count}). O tyle za wysokie są zapasy i zysk, chyba że część należy do tego samego towaru w innym magazynie.',
  },
  noGoodsBelow: {
    en: 'No goods left, but a value below zero: {amount} in all (lines: {count}). Stock is too low by it and so is the profit, unless part of it belongs to the same goods in another warehouse.',
    vi: 'Đã hết hàng nhưng còn giá trị âm: tổng cộng {amount} (số dòng: {count}). Hàng tồn kho và lợi nhuận đang thấp hơn thực tế đúng bằng số đó, trừ khi một phần thuộc về cùng mặt hàng ở kho khác.',
    pl: 'Towaru już nie ma, a została wartość poniżej zera: razem {amount} (pozycje: {count}). O tyle za niskie są zapasy i zysk, chyba że część należy do tego samego towaru w innym magazynie.',
  },
  belowNothing: {
    en: 'Goods in stock with a value below zero: {amount} in all (lines: {count}). Stock is too low by more than that, as the goods are worth something, and too much was booked as cost.',
    vi: 'Hàng còn trong kho nhưng giá trị âm: tổng cộng {amount} (số dòng: {count}). Hàng tồn kho đang thấp hơn thực tế nhiều hơn số đó, vì hàng vẫn có giá trị, và giá vốn đã ghi quá cao.',
    pl: 'Towar na stanie o wartości poniżej zera: razem {amount} (pozycje: {count}). Zapasy są za niskie o więcej niż ta kwota, bo towar jest coś wart, a w koszty wpisano za dużo.',
  },
  fewerThanNone: {
    en: 'More goods went out than had come in by {date}: {count}. A receipt is missing, or has a later date. Show it to your accountant before you close the year.',
    vi: 'Đến ngày {date}, hàng xuất ra nhiều hơn hàng đã nhập vào: {count}. Có thể thiếu phiếu nhập, hoặc phiếu nhập ghi ngày muộn hơn. Hãy cho kế toán xem trước khi khóa sổ năm.',
    pl: 'Do {date} wydano więcej towaru, niż przyjęto: {count}. Brakuje przyjęcia albo ma ono późniejszą datę. Pokaż to księgowemu, zanim zamkniesz rok.',
  },
  wayOut: {
    en: 'Ask your accountant before you close the year whether to put it right this year, and at what price. Then your agent drafts a material receipt and a material issue of the same goods in the same warehouse, against the cost account, and you approve both. A journal entry alone isn’t enough: the stock would keep the wrong value, and it would count as cost again later. If it is left, it evens out only when the same goods are bought there again and sold.',
    vi: 'Trước khi khóa sổ năm, hãy hỏi kế toán có cần điều chỉnh trong năm nay không, và theo giá nào. Nếu có, agent soạn một phiếu nhập và một phiếu xuất vật tư cho cùng mặt hàng ở cùng kho, đối ứng với tài khoản giá vốn, và bạn duyệt cả hai. Chỉ ghi một bút toán thì không đủ: kho vẫn giữ giá trị sai và sau này lại tính vào giá vốn lần nữa. Nếu để nguyên, số này chỉ tự hết khi mua lại cùng mặt hàng vào kho đó rồi bán đi.',
    pl: 'Zanim zamkniesz rok, zapytaj księgowego, czy poprawić to jeszcze w tym roku i po jakiej cenie. Wtedy agent przygotowuje przyjęcie i wydanie wewnętrzne tego samego towaru w tym samym magazynie, w korespondencji z kontem kosztów, a Ty zatwierdzasz oba. Sam zapis w dzienniku nie wystarczy: magazyn zachowa błędną wartość i później trafi ona w koszty drugi raz. Jeśli to zostawić, wyrówna się dopiero, gdy ten sam towar zostanie tam znów kupiony i sprzedany.',
  },
  wayOutClosed: {
    en: 'This year is closed: nothing is dated back into it. Ask your accountant whether to put it right in the open year, and at what price. Then your agent drafts a material receipt and a material issue of the same goods in the same warehouse, against the account your accountant names, and you approve both. A journal entry alone isn’t enough: the stock would keep the wrong value, and it would count as cost again later.',
    vi: 'Năm này đã khóa sổ: không ghi lùi ngày vào năm đó. Hãy hỏi kế toán có cần điều chỉnh trong năm đang mở không, và theo giá nào. Nếu có, agent soạn một phiếu nhập và một phiếu xuất vật tư cho cùng mặt hàng ở cùng kho, đối ứng với tài khoản do kế toán chỉ định, và bạn duyệt cả hai. Chỉ ghi một bút toán thì không đủ: kho vẫn giữ giá trị sai và sau này lại tính vào giá vốn lần nữa.',
    pl: 'Ten rok jest zamknięty: niczego nie datuje się w nim wstecz. Zapytaj księgowego, czy poprawić to w otwartym roku i po jakiej cenie. Wtedy agent przygotowuje przyjęcie i wydanie wewnętrzne tego samego towaru w tym samym magazynie, w korespondencji z kontem, które wskaże księgowy, a Ty zatwierdzasz oba. Sam zapis w dzienniku nie wystarczy: magazyn zachowa błędną wartość i później trafi ona w koszty drugi raz.',
  },
  differ: {
    en: 'Stock and the stock account differ by {difference} on {date}.',
    vi: 'Ngày {date}, giá trị kho và tài khoản hàng tồn kho chênh nhau {difference}.',
    pl: 'Na {date} wartość magazynu i konto zapasów różnią się o {difference}.',
  },
  differNone: {
    en: 'On {date}, stock and the stock account agree only because movements of two kinds cancel each other out. The accounts on their other side are still off.',
    vi: 'Ngày {date}, giá trị kho và tài khoản hàng tồn kho khớp nhau chỉ vì hai loại phiếu bù trừ cho nhau. Các tài khoản đối ứng của chúng vẫn sai.',
    pl: 'Na {date} magazyn i konto zapasów zgadzają się tylko dlatego, że ruchy dwóch rodzajów się znoszą. Konta po ich drugiej stronie nadal się nie zgadzają.',
  },
  issues: {
    en: 'These movements took goods to another warehouse, but the accounts booked them as used: {names}. Did the goods really go there, even if they were sold from there since? Then your accountant corrects the stock account with a journal entry. Were they used up instead? Then have your agent cancel the movement and enter the issue again without a “To” location.',
    vi: 'Các phiếu này chuyển hàng sang kho khác, nhưng sổ kế toán lại ghi như đã xuất dùng: {names}. Hàng có thật sự được chuyển đến đó không, kể cả khi sau đó đã bán từ kho đó? Nếu có, kế toán điều chỉnh tài khoản hàng tồn kho bằng một bút toán. Nếu thực ra hàng đã dùng hết, hãy yêu cầu agent hủy phiếu và lập lại phiếu xuất không có kho đến.',
    pl: 'Te ruchy przeniosły towar do innego magazynu, a w księgach ujęto go jako zużyty: {names}. Czy towar naprawdę tam trafił, nawet jeśli potem go stamtąd sprzedano? Wtedy księgowy poprawia konto zapasów zapisem w dzienniku. A jeśli go zużyto? Wtedy poproś agenta o anulowanie ruchu i ponowne wprowadzenie wydania bez magazynu docelowego.',
  },
  receipts: {
    en: 'These movements took goods from another warehouse, but the accounts booked them as new goods: {names}. Did the goods really come from there? Then your accountant corrects the stock account with a journal entry. Were they new goods instead? Then have your agent cancel the movement and enter the receipt again without a “From” location.',
    vi: 'Các phiếu này lấy hàng từ kho khác, nhưng sổ kế toán lại ghi như hàng mới nhập: {names}. Hàng có thật sự được chuyển từ kho đó không? Nếu có, kế toán điều chỉnh tài khoản hàng tồn kho bằng một bút toán. Nếu thực ra là hàng mới, hãy yêu cầu agent hủy phiếu và lập lại phiếu nhập không có kho đi.',
    pl: 'Te ruchy zabrały towar z innego magazynu, a w księgach ujęto go jako nowy: {names}. Czy towar naprawdę stamtąd przyszedł? Wtedy księgowy poprawia konto zapasów zapisem w dzienniku. A jeśli był to nowy towar? Wtedy poproś agenta o anulowanie ruchu i ponowne wprowadzenie przyjęcia bez magazynu źródłowego.',
  },
  closedFirst: {
    en: 'If its month is closed or its year is filed, ask your accountant first.',
    vi: 'Nếu tháng đó đã khóa sổ hoặc năm đó đã quyết toán, hãy hỏi kế toán trước.',
    pl: 'Jeśli miesiąc jest zamknięty albo rok rozliczony, najpierw zapytaj księgowego.',
  },
  left: {
    en: 'They don’t explain all of it: {left} is left. It can be on purpose, if you keep goods in the accounts without counting units. If not, it is often an entry made straight on a stock account: show it to your accountant.',
    vi: 'Các phiếu này không giải thích hết phần chênh: còn lại {left}. Có thể đây là chủ ý, nếu bạn theo dõi hàng trên sổ kế toán mà không theo số lượng. Nếu không, thường là do một bút toán ghi thẳng vào tài khoản hàng tồn kho: hãy cho kế toán xem.',
    pl: 'Nie wyjaśniają one całej różnicy: zostaje {left}. Może to być celowe, jeśli część towaru prowadzisz w księgach bez ilości. Jeśli nie, zwykle jest to zapis wprost na koncie zapasów: pokaż go księgowemu.',
  },
  unexplained: {
    en: 'Pacioli finds no movement that explains it. It can be on purpose, if you keep goods in the accounts without counting units, or if another account was set as the stock account. If not, it is often an entry made straight on a stock account: show it to your accountant before you close the year.',
    vi: 'Pacioli không tìm thấy phiếu kho nào giải thích phần chênh này. Có thể đây là chủ ý, nếu bạn theo dõi hàng trên sổ kế toán mà không theo số lượng, hoặc nếu tài khoản hàng tồn kho đã được đổi sang tài khoản khác. Nếu không, thường là do một bút toán ghi thẳng vào tài khoản hàng tồn kho: hãy cho kế toán xem trước khi khóa sổ năm.',
    pl: 'Pacioli nie znajduje ruchu, który to wyjaśnia. Może to być celowe, jeśli część towaru prowadzisz w księgach bez ilości albo jeśli jako konto zapasów ustawiono inne konto. Jeśli nie, zwykle jest to zapis wprost na koncie zapasów: pokaż go księgowemu, zanim zamkniesz rok.',
  },
};
