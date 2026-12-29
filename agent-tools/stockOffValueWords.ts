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
  | 'ask'
  | 'askMonth'
  | 'askClosed'
  | 'notEntryAlone'
  | 'leftSince'
  | 'leftNothing'
  | 'otherLines'
  | 'wayOut'
  | 'wayOutClosed'
  | 'differ'
  | 'differLess'
  | 'differNone'
  | 'issues'
  | 'issuesSteps'
  | 'receipts'
  | 'receiptsSteps'
  | 'closedFirst'
  | 'corrected'
  | 'left'
  | 'leftSteps'
  | 'unexplained'
  | 'returnsSteps'
  | 'unexplainedSteps';

export const STOCK_OFF_WORDS: Record<
  Said,
  { en: string; vi: string; pl: string }
> = {
  noGoods: {
    en: 'No goods left, but still a value: {amount} in all (lines: {count}). Stock is too high by it and so is the profit of the year in which it came about, unless part of it belongs to the same goods in another warehouse.',
    vi: 'Đã hết hàng nhưng vẫn còn giá trị: tổng cộng {amount} (số dòng: {count}). Hàng tồn kho và lợi nhuận của năm phát sinh đang cao hơn thực tế đúng bằng số đó, trừ khi một phần thuộc về cùng mặt hàng ở kho khác.',
    pl: 'Towaru już nie ma, a wartość została: razem {amount} (pozycje: {count}). O tyle za wysokie są zapasy i zysk roku, w którym to powstało, chyba że część należy do tego samego towaru w innym magazynie.',
  },
  noGoodsBelow: {
    en: 'No goods left, but a value below zero: {amount} in all (lines: {count}). Stock is too low by it and so is the profit of the year in which it came about, unless part of it belongs to the same goods in another warehouse.',
    vi: 'Đã hết hàng nhưng còn giá trị âm: tổng cộng {amount} (số dòng: {count}). Hàng tồn kho và lợi nhuận của năm phát sinh đang thấp hơn thực tế đúng bằng số đó, trừ khi một phần thuộc về cùng mặt hàng ở kho khác.',
    pl: 'Towaru już nie ma, a została wartość poniżej zera: razem {amount} (pozycje: {count}). O tyle za niskie są zapasy i zysk roku, w którym to powstało, chyba że część należy do tego samego towaru w innym magazynie.',
  },
  belowNothing: {
    en: 'Goods in stock with a value below zero: {amount} in all (lines: {count}). Stock is too low by more than that, as the goods are worth something, and too much was booked as cost.',
    vi: 'Hàng còn trong kho nhưng giá trị âm: tổng cộng {amount} (số dòng: {count}). Hàng tồn kho đang thấp hơn thực tế nhiều hơn số đó, vì hàng vẫn có giá trị, và giá vốn đã ghi quá cao.',
    pl: 'Towar na stanie o wartości poniżej zera: razem {amount} (pozycje: {count}). Zapasy są za niskie o więcej niż ta kwota, bo towar jest coś wart, a w koszty wpisano za dużo.',
  },
  fewerThanNone: {
    en: 'More goods went out than had come in by {date} (lines: {count}). A receipt is missing or has a later date, or they went out from another warehouse. Show it to your accountant.',
    vi: 'Đến ngày {date}, hàng xuất ra nhiều hơn hàng đã nhập vào (số dòng: {count}). Có thể thiếu phiếu nhập, phiếu nhập ghi ngày muộn hơn, hoặc hàng được xuất từ kho khác. Hãy cho kế toán xem.',
    pl: 'Do {date} wydano więcej towaru, niż przyjęto (pozycje: {count}). Brakuje przyjęcia, ma ono późniejszą datę albo towar wydano z innego magazynu. Pokaż to księgowemu.',
  },
  ask: {
    en: 'Ask your accountant before you close the year.',
    vi: 'Hãy hỏi kế toán trước khi khóa sổ năm.',
    pl: 'Zapytaj księgowego, zanim zamkniesz rok.',
  },
  askMonth: {
    en: 'Ask your accountant before you close this period.',
    vi: 'Hãy hỏi kế toán trước khi khóa sổ kỳ này.',
    pl: 'Zapytaj księgowego, zanim zamkniesz ten okres.',
  },
  askClosed: {
    en: 'This period is closed: nothing is dated back into it. Ask your accountant.',
    vi: 'Kỳ này đã khóa sổ: không ghi lùi ngày vào kỳ này. Hãy hỏi kế toán.',
    pl: 'Ten okres jest zamknięty: niczego nie datuje się w nim wstecz. Zapytaj księgowego.',
  },
  notEntryAlone: {
    en: 'A journal entry alone doesn’t put a value in the stock right.',
    vi: 'Chỉ ghi một bút toán thì không sửa được giá trị trong kho.',
    pl: 'Sam zapis w dzienniku nie poprawi wartości w magazynie.',
  },
  leftSince: {
    en: 'After {date}, some of these goods left their warehouse: sold, used, sent back or moved. All or part of the wrong value may have gone with them, mostly into the cost. Enter nothing for those lines, and show your accountant both balances: the one of that day and today’s.',
    vi: 'Sau ngày {date}, một số mặt hàng này đã rời kho: bán, xuất dùng, trả lại hoặc chuyển kho. Toàn bộ hoặc một phần giá trị sai có thể đã đi theo, phần lớn vào giá vốn. Đừng ghi gì cho các dòng đó, và hãy cho kế toán xem cả hai số dư: của ngày đó và của hôm nay.',
    pl: 'Po {date} część tego towaru opuściła swój magazyn: sprzedana, zużyta, zwrócona lub przeniesiona. Całość albo część błędnej wartości mogła odejść razem z nią, zwykle w koszty. Dla tych pozycji niczego nie wprowadzaj i pokaż księgowemu oba stany: z tamtego dnia i dzisiejszy.',
  },
  leftNothing: {
    en: 'Is the value there 0 today? Then nothing wrong is left in stock.',
    vi: 'Hôm nay giá trị ở đó đã bằng 0? Vậy trong kho không còn giá trị sai nữa.',
    pl: 'Dzisiejsza wartość wynosi tam 0? Wtedy w magazynie nie została już błędna wartość.',
  },
  otherLines: {
    en: 'For the other lines:',
    vi: 'Với các dòng còn lại:',
    pl: 'Dla pozostałych pozycji:',
  },
  wayOut: {
    en: 'Your accountant says whether to put it right this year, and at what price. Then your agent drafts a material receipt and a material issue of the same goods in the same warehouse, against the cost account, or the account your accountant names if it is from an earlier year, and you approve both. A journal entry alone isn’t enough: the stock would keep the wrong value, and it would count as cost again later. If it is left, it evens out only when the same goods are bought there again and sold.',
    vi: 'Kế toán cho biết có cần điều chỉnh trong năm nay không, và theo giá nào. Nếu có, agent soạn một phiếu nhập và một phiếu xuất vật tư cho cùng mặt hàng ở cùng kho, đối ứng với tài khoản giá vốn, hoặc tài khoản do kế toán chỉ định nếu số này có từ năm trước, và bạn duyệt cả hai. Chỉ ghi một bút toán thì không đủ: kho vẫn giữ giá trị sai và sau này lại tính vào giá vốn lần nữa. Nếu để nguyên, số này chỉ tự hết khi mua lại cùng mặt hàng vào kho đó rồi bán đi.',
    pl: 'Księgowy mówi, czy poprawić to jeszcze w tym roku i po jakiej cenie. Wtedy agent przygotowuje przyjęcie i wydanie wewnętrzne tego samego towaru w tym samym magazynie, w korespondencji z kontem kosztów, albo z kontem, które wskaże księgowy, jeśli pochodzi to z wcześniejszego roku, a Ty zatwierdzasz oba. Sam zapis w dzienniku nie wystarczy: magazyn zachowa błędną wartość i później trafi ona w koszty drugi raz. Jeśli to zostawić, wyrówna się dopiero, gdy ten sam towar zostanie tam znów kupiony i sprzedany.',
  },
  wayOutClosed: {
    en: 'Your accountant says whether to put it right in the open year, and at what price. Then your agent drafts a material receipt and a material issue of the same goods in the same warehouse, against the account your accountant names, and you approve both. A journal entry alone isn’t enough: the stock would keep the wrong value, and it would count as cost again later.',
    vi: 'Kế toán cho biết có cần điều chỉnh trong năm đang mở không, và theo giá nào. Nếu có, agent soạn một phiếu nhập và một phiếu xuất vật tư cho cùng mặt hàng ở cùng kho, đối ứng với tài khoản do kế toán chỉ định, và bạn duyệt cả hai. Chỉ ghi một bút toán thì không đủ: kho vẫn giữ giá trị sai và sau này lại tính vào giá vốn lần nữa.',
    pl: 'Księgowy mówi, czy poprawić to w otwartym roku i po jakiej cenie. Wtedy agent przygotowuje przyjęcie i wydanie wewnętrzne tego samego towaru w tym samym magazynie, w korespondencji z kontem, które wskaże księgowy, a Ty zatwierdzasz oba. Sam zapis w dzienniku nie wystarczy: magazyn zachowa błędną wartość i później trafi ona w koszty drugi raz.',
  },
  differ: {
    en: 'On {date}, the stock is worth {difference} more than the stock account says.',
    vi: 'Ngày {date}, giá trị kho cao hơn số dư tài khoản hàng tồn kho {difference}.',
    pl: 'Na {date} wartość magazynu jest o {difference} wyższa niż saldo konta zapasów.',
  },
  differLess: {
    en: 'On {date}, the stock is worth {difference} less than the stock account says.',
    vi: 'Ngày {date}, giá trị kho thấp hơn số dư tài khoản hàng tồn kho {difference}.',
    pl: 'Na {date} wartość magazynu jest o {difference} niższa niż saldo konta zapasów.',
  },
  differNone: {
    en: 'On {date}, stock and the stock account agree only because movements of two kinds cancel each other out. Unless they were corrected, the accounts on their other side are still off.',
    vi: 'Ngày {date}, giá trị kho và tài khoản hàng tồn kho khớp nhau chỉ vì hai loại phiếu bù trừ cho nhau. Nếu chưa được điều chỉnh, các tài khoản đối ứng của chúng vẫn sai.',
    pl: 'Na {date} magazyn i konto zapasów zgadzają się tylko dlatego, że ruchy dwóch rodzajów się znoszą. Jeśli ich nie poprawiono, konta po ich drugiej stronie nadal się nie zgadzają.',
  },
  issues: {
    en: 'These movements took goods to another warehouse, but the accounts booked them as used: {names}.',
    vi: 'Các phiếu này chuyển hàng sang kho khác, nhưng sổ kế toán lại ghi như đã xuất dùng: {names}.',
    pl: 'Te ruchy przeniosły towar do innego magazynu, a w księgach ujęto go jako zużyty: {names}.',
  },
  issuesSteps: {
    en: 'Did the goods really go there, even if they were sold from there since? Then your accountant corrects the stock account with a journal entry. Were they used up instead? Then have your agent cancel the movement and enter the issue again without a “To” location.',
    vi: 'Hàng có thật sự được chuyển đến đó không, kể cả khi sau đó đã bán từ kho đó? Nếu có, kế toán điều chỉnh tài khoản hàng tồn kho bằng một bút toán. Nếu thực ra hàng đã dùng hết, hãy yêu cầu agent hủy phiếu và lập lại phiếu xuất không có kho đến.',
    pl: 'Czy towar naprawdę tam trafił, nawet jeśli potem go stamtąd sprzedano? Wtedy księgowy poprawia konto zapasów zapisem w dzienniku. A jeśli go zużyto? Wtedy poproś agenta o anulowanie ruchu i ponowne wprowadzenie wydania bez magazynu docelowego.',
  },
  receipts: {
    en: 'These movements took goods from another warehouse, but the accounts booked them as new goods: {names}.',
    vi: 'Các phiếu này lấy hàng từ kho khác, nhưng sổ kế toán lại ghi như hàng mới nhập: {names}.',
    pl: 'Te ruchy zabrały towar z innego magazynu, a w księgach ujęto go jako nowy: {names}.',
  },
  receiptsSteps: {
    en: 'Did the goods really come from there? Then your accountant corrects the stock account with a journal entry. Were they new goods instead? Then have your agent cancel the movement and enter the receipt again without a “From” location.',
    vi: 'Hàng có thật sự được chuyển từ kho đó không? Nếu có, kế toán điều chỉnh tài khoản hàng tồn kho bằng một bút toán. Nếu thực ra là hàng mới, hãy yêu cầu agent hủy phiếu và lập lại phiếu nhập không có kho đi.',
    pl: 'Czy towar naprawdę stamtąd przyszedł? Wtedy księgowy poprawia konto zapasów zapisem w dzienniku. A jeśli był to nowy towar? Wtedy poproś agenta o anulowanie ruchu i ponowne wprowadzenie przyjęcia bez magazynu źródłowego.',
  },
  closedFirst: {
    en: 'If its month is closed or its year is filed, ask your accountant first.',
    vi: 'Nếu tháng đó đã khóa sổ hoặc năm đó đã quyết toán, hãy hỏi kế toán trước.',
    pl: 'Jeśli miesiąc jest zamknięty albo rok rozliczony, najpierw zapytaj księgowego.',
  },
  corrected: {
    en: 'If your accountant has corrected them already, there is nothing more to do.',
    vi: 'Nếu kế toán đã điều chỉnh các phiếu này rồi thì không cần làm gì thêm.',
    pl: 'Jeśli księgowy już je poprawił, nie trzeba nic więcej robić.',
  },
  left: {
    en: 'They don’t explain all of it: {left} is left.',
    vi: 'Các phiếu này không giải thích hết phần chênh: còn lại {left}.',
    pl: 'Nie wyjaśniają one całej różnicy: zostaje {left}.',
  },
  leftSteps: {
    en: 'What is left can be on purpose, if you keep goods in the accounts without counting units. If not, it is often an entry made straight on a stock account: show it to your accountant.',
    vi: 'Phần còn lại có thể là chủ ý, nếu bạn theo dõi hàng trên sổ kế toán mà không theo số lượng. Nếu không, thường là do một bút toán ghi thẳng vào tài khoản hàng tồn kho: hãy cho kế toán xem.',
    pl: 'To, co zostaje, może być celowe, jeśli część towaru prowadzisz w księgach bez ilości. Jeśli nie, zwykle jest to zapis wprost na koncie zapasów: pokaż go księgowemu.',
  },
  unexplained: {
    en: 'Pacioli finds no movement that explains it. It can be on purpose.',
    vi: 'Pacioli không tìm thấy phiếu kho nào giải thích phần chênh này. Có thể đây là chủ ý.',
    pl: 'Pacioli nie znajduje ruchu, który to wyjaśnia. Może to być celowe.',
  },
  /** Issue 451: with the title as Month end has it (`returnsWrongWay.title`). */
  returnsSteps: {
    en: 'The customer\'s returns named on this page explain all of it: see "The stock account is off after a customer\'s return". Correct it in one of the two ways given there, not both.',
    vi: 'Các phiếu khách trả hàng nêu trên trang này giải thích toàn bộ phần chênh: xem “Tài khoản hàng tồn kho bị lệch sau khi khách trả hàng”. Hãy điều chỉnh theo một trong hai cách nêu ở đó, không làm cả hai.',
    pl: 'Wyjaśniają ją w całości zwroty od klientów wymienione na tej stronie: zobacz „Konto zapasów jest niedokładne po zwrocie od klienta”. Popraw to jednym z dwóch podanych tam sposobów, nie oboma.',
  },
  unexplainedSteps: {
    en: 'The difference can be on purpose, if you keep goods in the accounts without counting units, or if another account was set as the stock account. If not, it is often an entry made straight on a stock account: show it to your accountant.',
    vi: 'Phần chênh có thể là chủ ý, nếu bạn theo dõi hàng trên sổ kế toán mà không theo số lượng, hoặc nếu tài khoản hàng tồn kho đã được đổi sang tài khoản khác. Nếu không, thường là do một bút toán ghi thẳng vào tài khoản hàng tồn kho: hãy cho kế toán xem.',
    pl: 'Różnica może być celowa, jeśli część towaru prowadzisz w księgach bez ilości albo jeśli jako konto zapasów ustawiono inne konto. Jeśli nie, zwykle jest to zapis wprost na koncie zapasów: pokaż go księgowemu.',
  },
};
