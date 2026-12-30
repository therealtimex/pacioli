import { h } from 'vue';
import GoodsBackNotice from '../../src/components/GoodsBackNotice.vue';
import type { GoodsBack } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const RECEIPT = { schemaName: 'PurchaseReceipt', name: 'PREC-1001' };
const line = { item: 'Hàng 1', location: 'Kho 1', came: 5 };
const goes: GoodsBack = {
  kind: 'return',
  source: RECEIPT,
  goods: [
    { ...line, line: 'a', rate: '100000.00', goes: 2, notReturned: 3 },
    { ...line, line: 'b', rate: '120000.00', goes: 1, notReturned: 4 },
  ],
  returns: [],
};
/** As agent-tools/goodsBackNote.ts words them. */
const kept: GoodsBack = {
  kind: 'bill',
  source: RECEIPT,
  goods: [{ item: 'Hàng 1', back: 2, included: 0 }],
  returns: [{ name: 'PREC-1002', date: '2026-12-10' }],
  words: {
    en: "Went back from PREC-1001: 2 × Hàng 1 (PREC-1002, 10 December 2026). This bill doesn't include them.",
    vi: 'Đã trả lại từ PREC-1001: 2 × Hàng 1 (PREC-1002, 10/12/2026). Hóa đơn này không tính số hàng đó.',
    pl: 'Zwrócono z PREC-1001: 2 × Hàng 1 (PREC-1002, 10.12.2026). Ta faktura ich nie obejmuje.',
  },
};
const has: GoodsBack = {
  ...kept,
  goods: [{ item: 'Hàng 1', back: 2, included: 2 }],
  words: {
    en: "Went back from PREC-1001: 2 × Hàng 1 (PREC-1002, 10 December 2026). This bill still includes 2 × Hàng 1 that went back. If the supplier's bill is for them too, ask the supplier to correct it. A credit is entered as a debit note. If they send a new bill for the goods you kept, cancel this one and enter the new one. If the supplier's bill is only for the goods you kept, correct the quantity here first.",
    vi: 'Đã trả lại từ PREC-1001: 2 × Hàng 1 (PREC-1002, 10/12/2026). Hóa đơn này vẫn tính 2 × Hàng 1 đã trả lại. Nếu hóa đơn của nhà cung cấp có cả số hàng này, hãy yêu cầu họ xử lý hóa đơn. Nếu họ điều chỉnh giảm, nhập chứng từ trả lại hàng mua. Nếu họ gửi hóa đơn thay thế cho số hàng bạn giữ lại, hủy hóa đơn này và nhập hóa đơn mới. Nếu hóa đơn của nhà cung cấp chỉ tính số hàng bạn giữ lại, hãy sửa số lượng ở đây trước.',
    pl: 'Zwrócono z PREC-1001: 2 × Hàng 1 (PREC-1002, 10.12.2026). Ta faktura nadal obejmuje zwrócony towar: 2 × Hàng 1. Jeśli faktura dostawcy też je obejmuje, poproś dostawcę o korektę. Fakturę korygującą wprowadza się jako korektę zakupu. Jeśli dostawca przyśle nową fakturę tylko za zatrzymany towar, anuluj tę i wprowadź nową. Jeśli faktura dostawcy obejmuje tylko zatrzymany towar, najpierw popraw tutaj ilość.',
  },
  above: {
    en: 'This bill still includes 2 × Hàng 1 that went back.',
    vi: 'Hóa đơn này vẫn tính 2 × Hàng 1 đã trả lại.',
    pl: 'Ta faktura nadal obejmuje zwrócony towar: 2 × Hàng 1.',
  },
};
/** Issue 379: as agent-tools/otherGoodsBack.ts words them. */
const noteAsks: GoodsBack = {
  kind: 'note',
  source: RECEIPT,
  goods: [],
  returns: [{ name: 'PREC-1002', date: '2026-12-10' }],
  steps: [
    {
      en: 'Have your agent cancel SHPM-1001, SHPM-1002, the last one entered first.',
      vi: 'Yêu cầu agent hủy SHPM-1001, SHPM-1002, chứng từ nhập sau cùng thì hủy trước.',
      pl: 'Poproś agenta o anulowanie: SHPM-1001, SHPM-1002, zaczynając od wprowadzonego jako ostatni.',
    },
    {
      en: 'Have it cancel PREC-1002.',
      vi: 'Yêu cầu agent hủy PREC-1002.',
      pl: 'Poproś o anulowanie PREC-1002.',
    },
    {
      en: 'Approve this debit note, and have it posted.',
      vi: 'Duyệt chứng từ này và yêu cầu ghi sổ.',
      pl: 'Zatwierdź tę fakturę korygującą i poproś o jej zaksięgowanie.',
    },
    {
      en: 'Have the goods return entered again, on the day that PREC-1002 had: 1 for this debit note, and the rest as it went back.',
      vi: 'Yêu cầu nhập lại phiếu trả hàng, đúng ngày của PREC-1002: 1 cho chứng từ này, phần còn lại đúng như đã trả.',
      pl: 'Poproś o ponowne wprowadzenie zwrotu towaru z datą PREC-1002: 1 do tej faktury, a resztę tak, jak wróciła.',
    },
    {
      en: 'Have the documents from step 1 entered again, in the old order, each on its old date.',
      vi: 'Yêu cầu nhập lại các chứng từ ở bước 1, theo thứ tự cũ, đúng ngày cũ của từng chứng từ.',
      pl: 'Poproś o ponowne wprowadzenie dokumentów z kroku 1 w dawnej kolejności, każdy z jego dawną datą.',
    },
  ],
  since: [
    { schemaName: 'Shipment', name: 'SHPM-1001' },
    { schemaName: 'Shipment', name: 'SHPM-1002' },
  ],
  words: {
    en: '2 of Hàng 1 went back at 120,000 ₫ (PREC-1002), and no bill was for them. This debit note is for 1 at 100,000 ₫. Look at the price on the supplier’s credit note for this debit note. If there is none, don’t approve this.\nIf it says 120,000 ₫, don’t approve this: have your agent correct the draft.\nIf 100,000 ₫ is right and it is the same goods, don’t approve this yet. PREC-1002 has to be cancelled and entered again, and goods of Hàng 1 left the stock after it (SHPM-1001, SHPM-1002).\nLook at those before anything is cancelled. If there are many, or one has an invoice, or a month is closed, cancel nothing yet: ask your accountant whether the difference matters. It is 20,000 ₫ at most, in the stock and the cost of goods sold. Otherwise, follow the repair steps.\nIf it is for other goods, you can approve it: it waits until they go back.',
    vi: '2 Hàng 1 đã trả lại theo giá 120.000 ₫ (PREC-1002), và chưa có hóa đơn nào cho số hàng đó. Chứng từ này là cho 1 Hàng 1 theo giá 100.000 ₫. Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp cho chứng từ này. Nếu chưa có, đừng duyệt.\nNếu là 120.000 ₫, đừng duyệt: hãy yêu cầu agent sửa bản nháp.\nNếu 100.000 ₫ là đúng và đó chính là cùng một số hàng, đừng vội duyệt chứng từ này. Cần hủy PREC-1002 và nhập lại, nhưng sau phiếu đó Hàng 1 còn được xuất kho (SHPM-1001, SHPM-1002).\nHãy xem các chứng từ này trước khi hủy bất kỳ chứng từ nào. Nếu có nhiều, hoặc có chứng từ đã lập hóa đơn, hoặc có tháng đã khóa sổ, thì chưa hủy gì cả: hãy hỏi kế toán xem khoản chênh lệch có đáng kể không. Khoản đó nhiều nhất là 20.000 ₫, ở giá trị tồn kho và giá vốn. Nếu không thuộc các trường hợp này, hãy làm theo các bước sửa.\nNếu là hàng khác, bạn có thể duyệt: chứng từ sẽ chờ đến khi hàng đó được trả lại.',
    pl: 'Hàng 1, 2: wróciło po 120 000 ₫ (PREC-1002), a żadna faktura tego nie obejmowała. Ta faktura korygująca dotyczy ilości 1 po 100 000 ₫. Sprawdź cenę na korekcie od dostawcy do tej faktury korygującej. Jeśli jej nie ma, nie zatwierdzaj tego.\nJeśli jest tam 120 000 ₫, nie zatwierdzaj: poproś agenta o poprawienie szkicu.\nJeśli 100 000 ₫ jest właściwe i to ten sam towar, jeszcze nie zatwierdzaj. Trzeba anulować PREC-1002 i wprowadzić go ponownie, a towar Hàng 1 wychodził potem jeszcze z magazynu (SHPM-1001, SHPM-1002).\nSprawdź te dokumenty, zanim cokolwiek anulujesz. Jeśli jest ich dużo, do któregoś wystawiono fakturę albo któryś miesiąc jest zamknięty, nie anuluj jeszcze niczego: zapytaj księgowego, czy różnica ma znaczenie. To najwyżej 20 000 ₫ w wartości zapasu i w koszcie własnym sprzedaży. W pozostałych przypadkach wykonaj kroki naprawy.\nJeśli to inny towar, możesz zatwierdzić: faktura będzie czekać na jego zwrot.',
  },
  above: {
    en: 'Goods at another price went back already (PREC-1002). Check the price on the supplier’s credit note before you approve. If it is for the same goods, don’t approve this yet.',
    vi: 'Hàng theo giá khác đã được trả lại (PREC-1002). Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp trước khi duyệt. Nếu đó chính là cùng một số hàng, đừng vội duyệt chứng từ này.',
    pl: 'Towar po innej cenie już wrócił (PREC-1002). Przed zatwierdzeniem sprawdź cenę na korekcie od dostawcy. Jeśli to ten sam towar, jeszcze nie zatwierdzaj.',
  },
};
/** The other one is a draft, too. */
const draftAsks: GoodsBack = {
  kind: 'note',
  source: RECEIPT,
  goods: [],
  returns: [{ name: 'PREC-1002', date: '2026-12-10' }],
  drafts: ['PREC-1002'],
  words: {
    en: 'A goods return of 2 of Hàng 1 at 120,000 ₫ is drafted and not posted yet (PREC-1002), and no bill was for them. This debit note is for 1 at 100,000 ₫. Are they the same goods? Then only one of the two is right. Look at the price on the supplier’s credit note.\nIf it says 120,000 ₫, don’t approve this debit note: have your agent correct it. You can approve PREC-1002.\nIf it says 100,000 ₫, reject PREC-1002 and have your agent discard it. Approve this debit note. After it is posted, have its goods return entered, on the day the goods went back.\nIf more went back than the debit note is for, have the rest entered again as it went back.\nDid you approve PREC-1002 already? Then your agent asks you about it once more, so that you can reject it.\nIf they are other goods, you can approve both: this debit note waits until its own goods go back.',
    vi: 'Có một phiếu trả hàng nháp, chưa ghi sổ, cho 2 Hàng 1 theo giá 120.000 ₫ (PREC-1002), và chưa có hóa đơn nào cho số hàng đó. Chứng từ này là cho 1 Hàng 1 theo giá 100.000 ₫. Đó có phải là cùng một số hàng không? Nếu phải, chỉ một trong hai chứng từ là đúng. Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp.\nNếu là 120.000 ₫, đừng duyệt chứng từ này: hãy yêu cầu agent sửa nó. Bạn có thể duyệt PREC-1002.\nNếu là 100.000 ₫, hãy từ chối PREC-1002 và yêu cầu agent bỏ bản nháp đó. Duyệt chứng từ này. Sau khi đã ghi sổ, yêu cầu nhập phiếu trả hàng của chứng từ này, đúng ngày hàng được trả lại.\nNếu số hàng đã trả lại nhiều hơn số trên chứng từ trả lại hàng mua, hãy yêu cầu nhập lại phần còn lại đúng như đã trả.\nBạn đã duyệt PREC-1002 rồi? Khi đó agent sẽ hỏi lại bạn một lần nữa về chứng từ này để bạn từ chối.\nNếu là hàng khác, bạn có thể duyệt cả hai: chứng từ này sẽ chờ đến khi hàng của nó được trả lại.',
    pl: 'Jest szkic zwrotu towaru Hàng 1, 2 po 120 000 ₫ (PREC-1002), jeszcze niezaksięgowany, a żadna faktura tego nie obejmowała. Ta faktura korygująca dotyczy ilości 1 po 100 000 ₫. Czy to ten sam towar? Wtedy właściwy jest tylko jeden z tych dokumentów. Sprawdź cenę na korekcie od dostawcy.\nJeśli jest tam 120 000 ₫, nie zatwierdzaj tej faktury korygującej: poproś agenta o jej poprawienie. PREC-1002 można zatwierdzić.\nJeśli jest tam 100 000 ₫, odrzuć PREC-1002 i poproś agenta o usunięcie tego szkicu. Zatwierdź tę fakturę korygującą. Po jej zaksięgowaniu poproś o wprowadzenie zwrotu do niej, z dniem, w którym towar wrócił.\nJeśli wróciło więcej, niż obejmuje faktura korygująca, poproś o ponowne wprowadzenie reszty tak, jak wróciła.\nPREC-1002 jest już zatwierdzone? Wtedy agent zapyta o nie jeszcze raz, aby można było je odrzucić.\nJeśli to inny towar, możesz zatwierdzić oba: ta faktura będzie czekać na zwrot swojego towaru.',
  },
  above: {
    en: 'A goods return at another price is drafted (PREC-1002). If it is for the same goods, only one of the two is right. Read what to do before you approve.',
    vi: 'Có một phiếu trả hàng nháp theo giá khác (PREC-1002). Nếu đó chính là cùng một số hàng, chỉ một trong hai chứng từ là đúng. Hãy đọc cách xử lý trước khi duyệt.',
    pl: 'Jest szkic zwrotu towaru po innej cenie (PREC-1002). Jeśli to ten sam towar, właściwy jest tylko jeden z tych dokumentów. Przed zatwierdzeniem przeczytaj, co zrobić.',
  },
};
const returnAsks: GoodsBack = {
  ...goes,
  goods: [{ ...goes.goods[1], goes: 2, notReturned: 3 }],
  waiting: {
    notes: ['PINV-1003'],
    words: {
      en: 'No bill was for 2 of Hàng 1 at 120,000 ₫. Debit note PINV-1003, for 1 at 100,000 ₫, still waits for its goods.\nAre they the same goods? Then don’t approve this return: have your agent enter the goods return of PINV-1003 instead. 1 more went back? Then a goods return of their own for these.\nIf they are other goods, you can approve this return.',
      vi: 'Chưa có hóa đơn nào cho 2 Hàng 1 theo giá 120.000 ₫. Chứng từ trả lại hàng mua PINV-1003, cho 1 Hàng 1 theo giá 100.000 ₫, vẫn đang chờ hàng được trả lại.\nNếu đó chính là cùng một số hàng, đừng duyệt phiếu này: hãy yêu cầu agent nhập phiếu trả lại hàng của PINV-1003. Nếu còn 1 khác đã trả lại, nhập một phiếu trả hàng riêng cho số đó.\nNếu là hàng khác, bạn có thể duyệt phiếu này.',
      pl: 'Hàng 1, 2 po 120 000 ₫: żadna faktura tego nie obejmowała. Faktura korygująca PINV-1003, na ilość 1 po 100 000 ₫, nadal czeka na zwrot swojego towaru.\nCzy to ten sam towar? Wtedy nie zatwierdzaj tego zwrotu: poproś agenta o wprowadzenie zwrotu do PINV-1003. Wróciło jeszcze 1? Wtedy osobny zwrot na tę resztę.\nJeśli to inny towar, możesz zatwierdzić ten zwrot.',
    },
  },
};
/** Issue 380: as agent-tools/worthAlone.ts words it. */
const staysAlone: GoodsBack = {
  ...goes,
  goods: [{ ...goes.goods[0], goes: 2, notReturned: 0 }],
  stays: [
    {
      kind: 'stock',
      item: 'Hàng 1',
      location: 'Kho 1',
      amount: '10000.00',
      words: {
        en: "After this return, no Hàng 1 is left in Kho 1, but 10,000 ₫ of its value stays on account 1561 - Giá mua hàng hóa. Pacioli found no way around it. Show it to your accountant before more Hàng 1 comes in and before your fiscal year ends. A journal entry alone doesn't put it right. What does: a material receipt of 1 Hàng 1 and then a material issue of it, on the same day, at the same price, both against account 632 - Giá vốn hàng bán.",
        vi: 'Sau phiếu trả hàng này, Kho 1 không còn Hàng 1, nhưng tài khoản 1561 - Giá mua hàng hóa vẫn còn giá trị 10.000 ₫. Pacioli không tìm được cách nào tránh được việc này. Hãy cho kế toán của bạn xem trước khi nhập thêm Hàng 1 và trước khi kết thúc năm tài chính. Chỉ một bút toán thì không sửa được. Cách sửa: nhập kho 1 Hàng 1 rồi xuất kho chính đơn vị đó, cùng ngày, cùng giá, cả hai đối ứng với tài khoản 632 - Giá vốn hàng bán.',
        pl: 'Po tym zwrocie w magazynie Kho 1 nie ma już towaru Hàng 1, ale na koncie 1561 - Giá mua hàng hóa zostaje jego wartość 10 000 ₫. Pacioli nie znalazło sposobu, żeby tego uniknąć. Pokaż to księgowemu, zanim przyjdzie więcej tego towaru i zanim skończy się rok obrotowy. Samo księgowanie w dzienniku tego nie naprawi. Naprawia to przyjęcie 1 sztuki Hàng 1, a potem jej wydanie: tego samego dnia, po tej samej cenie, oba na konto 632 - Giá vốn hàng bán.',
      },
    },
  ],
};
/** Issue 426: as agent-tools/worthAlone.ts words it. */
const placesUnsure: GoodsBack = {
  ...goes,
  goods: [goes.goods[0]],
  unsure: {
    en: "The goods of PREC-1001 were in several storage places at different prices, and Pacioli can't tell from the papers which place these came from at which price. The stock is right in total, but the value in each place can be off. If you need it for each place, ask your accountant to compare before the year is closed.",
    vi: 'Hàng của PREC-1001 đã nằm ở nhiều kho với giá khác nhau, và Pacioli không biết được từ chứng từ là số hàng này lấy từ kho nào với giá nào. Tổng giá trị hàng tồn kho vẫn đúng, nhưng giá trị ở từng kho có thể bị lệch. Nếu bạn cần giá trị của từng kho, hãy nhờ kế toán đối chiếu trước khi khóa sổ năm.',
    pl: 'Towary z PREC-1001 były w kilku magazynach w różnych cenach, a z dokumentów nie wynika, z którego magazynu i w jakiej cenie pochodzą te towary. Wartość zapasów jest prawidłowa łącznie, ale w poszczególnych magazynach może się różnić od rzeczywistej. Jeśli potrzebujesz wartości dla każdego magazynu, poproś księgowego o porównanie przed zamknięciem roku.',
  },
};
/** Issue 380: as agent-tools/enteredAgain.ts words them. */
const enteredLate: GoodsBack = {
  ...goes,
  goods: [{ ...goes.goods[0], goes: 4, notReturned: 1 }],
  stays: [
    {
      kind: 'account',
      amount: '-71129.00',
      words: {
        en: "After this return, 71,129 đồng is left on account 3389 - Phải trả, phải nộp khác, and the cost is too high by the same amount. Have your accountant book it on 13 Dec 2026: debit 3389 - Phải trả, phải nộp khác, credit 632 - Giá vốn hàng bán. Put the number of the goods receipt, PREC-1001, in the entry's description: Month end then knows it is done, and names the amount until then.",
        vi: 'Sau phiếu trả hàng này, tài khoản 3389 - Phải trả, phải nộp khác còn 71.129 đồng, và chi phí cao hơn đúng số đó. Hãy nhờ kế toán ghi vào ngày 13/12/2026: Nợ 3389 - Phải trả, phải nộp khác, Có 632 - Giá vốn hàng bán. Hãy ghi số phiếu nhập kho PREC-1001 vào diễn giải của bút toán, để trang Khóa sổ cuối kỳ biết là đã xử lý; trang đó sẽ nhắc cho đến khi đã ghi.',
        pl: 'Po tym zwrocie na koncie 3389 - Phải trả, phải nộp khác zostaje 71 129 đồng, a koszt jest o tyle samo za wysoki. Poproś księgowego o zaksięgowanie z datą 13.12.2026: Wn 3389 - Phải trả, phải nộp khác, Ma 632 - Giá vốn hàng bán. Wpisz w opisie księgowania numer przyjęcia towaru PREC-1001: strona „Zamknięcie miesiąca” pozna po nim, że to załatwione, a do tego czasu przypomina o tej kwocie.',
      },
    },
    {
      kind: 'untilSold',
      item: 'Hàng 1',
      amount: '30000.00',
      words: {
        en: 'Until the rest of Hàng 1 is sold, its value in stock can be too high or too low by up to 30,000 đồng, and the cost of goods sold the other way round. If your fiscal year ends before that, show this to your accountant.',
        vi: 'Cho đến khi bán hết số Hàng 1 còn lại, giá trị tồn kho có thể cao hơn hoặc thấp hơn tối đa 30.000 đồng, và giá vốn lệch ngược lại. Nếu năm tài chính kết thúc trước đó, hãy cho kế toán của bạn xem.',
        pl: 'Dopóki reszta towaru Hàng 1 nie zostanie sprzedana, jego wartość w magazynie może być za wysoka lub za niska o najwyżej 30 000 đồng, a koszt sprzedanych towarów odwrotnie. Jeśli rok obrotowy skończy się wcześniej, pokaż to księgowemu.',
      },
    },
  ],
};
const cancelAsks: GoodsBack = {
  kind: 'cancel',
  source: RECEIPT,
  goods: [],
  returns: [{ name: 'PREC-1002', date: '2026-12-06' }],
  since: [
    { schemaName: 'Shipment', name: 'SHPM-1001' },
    { schemaName: 'Shipment', name: 'SHPM-1002' },
  ],
  words: {
    en: "Did the goods go back, and are the goods and the price on this return right? Then don't cancel it.\nThe same goods left the stock after it: SHPM-1001, SHPM-1002 (2 in all). If you cancel this return and enter it again, up to 40,000 đồng can end in the wrong place.\nAs the books are now, it can be entered again with the date 11 Dec 2026. Do that before more of these goods leave the stock. The approval of the new return says what stays.",
    vi: 'Hàng đã được trả lại, và hàng hóa cùng đơn giá trên phiếu này đều đúng? Vậy thì đừng hủy phiếu này.\nSau phiếu này, cùng loại hàng đã xuất kho: SHPM-1001, SHPM-1002 (tổng cộng 2). Nếu bạn hủy phiếu này rồi nhập lại, tối đa 40.000 đồng có thể nằm sai chỗ.\nTheo sổ hiện nay, có thể nhập lại phiếu này với ngày 11/12/2026. Hãy nhập lại trước khi xuất thêm loại hàng này. Trang duyệt của phiếu mới sẽ cho biết số còn lại.',
    pl: 'Czy towar wrócił do dostawcy, a towar i cena na tym zwrocie są właściwe? Wtedy go nie anuluj.\nPo nim ten sam towar wychodził z magazynu: SHPM-1001, SHPM-1002 (razem 2). Jeśli anulujesz ten zwrot i wprowadzisz go ponownie, w złym miejscu może zostać najwyżej 40 000 đồng.\nWedług obecnych ksiąg można go wprowadzić ponownie z datą 11.12.2026. Zrób to, zanim wyjdzie więcej tego towaru. Strona zatwierdzenia nowego zwrotu powie, co zostaje.',
  },
  above: {
    en: 'If these goods did go back and the return is right, don’t cancel it: entering it again can leave up to 40,000 đồng in the wrong place.',
    vi: 'Nếu số hàng này đã được trả lại và phiếu đúng, đừng hủy: nhập lại có thể để tối đa 40.000 đồng nằm sai chỗ.',
    pl: 'Jeśli ten towar wrócił do dostawcy i zwrot jest właściwy, nie anuluj go: po ponownym wprowadzeniu najwyżej 40 000 đồng może zostać w złym miejscu.',
  },
};
const note = (notes: GoodsBack[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(GoodsBackNotice, { notes }));

export default defineEntry({
  id: 'goods-back-notice',
  title: 'Goods that go back before they are billed',
  group: 'Document',
  source: 'GoodsBackNotice.vue',
  about:
    'Issue 364. On a goods return: its receipt or shipment, what goes back now, and what isn’t returned after it, by line. On a bill or invoice: what went back before, and whether it has those goods all the same. On the approval, the document’s own page, and in a batch once per document. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A return, from a receipt with two prices',
      render: () => note([goes]),
    },
    {
      id: 'customer',
      kind: 'other',
      label: 'A customer’s goods',
      render: () =>
        note([
          {
            ...goes,
            source: { schemaName: 'Shipment', name: 'SHPM-1004' },
            goods: [goes.goods[0]],
          },
        ]),
    },
    {
      id: 'kept',
      kind: 'other',
      label: 'A bill for the goods kept',
      render: () => note([kept]),
    },
    {
      id: 'has',
      kind: 'other',
      label: 'A bill that has the goods that went back',
      render: () => note([has]),
    },
    {
      id: 'note-asks',
      kind: 'other',
      label: 'A debit note: others went back, at another price',
      render: () => note([noteAsks]),
    },
    {
      id: 'entered-late',
      kind: 'other',
      label: 'A return entered after a sale: what stays',
      render: () => note([enteredLate]),
    },
    {
      id: 'cancel-asks',
      kind: 'other',
      label: 'The cancel of a return',
      render: () => note([cancelAsks]),
    },
    {
      id: 'cancel-asks-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => note([cancelAsks], 'vi'),
    },
    {
      id: 'value-alone',
      kind: 'other',
      label: 'A return: a value stays with none of the goods',
      render: () => note([staysAlone]),
    },
    {
      id: 'value-alone-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => note([staysAlone], 'vi'),
    },
    {
      id: 'places-unsure',
      kind: 'other',
      label: 'A return: no paper says which place the goods came from',
      render: () => note([placesUnsure]),
    },
    {
      id: 'places-unsure-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => note([placesUnsure], 'vi'),
    },
    {
      id: 'draft-asks',
      kind: 'other',
      label: 'A debit note: the return at another price is a draft',
      render: () => note([draftAsks]),
    },
    {
      id: 'draft-asks-vi',
      kind: 'long',
      label: 'The same, in Vietnamese',
      render: () => note([draftAsks], 'vi'),
    },
    {
      id: 'return-asks',
      kind: 'other',
      label: 'A return: a debit note waits, at another price',
      render: () => note([returnAsks]),
    },
    {
      id: 'asks-vi',
      kind: 'long',
      label: 'Both questions, in Vietnamese',
      render: () => note([noteAsks, returnAsks], 'vi'),
    },
    {
      id: 'asks-pl',
      kind: 'long',
      label: 'Both questions, in Polish',
      render: () => note([noteAsks, returnAsks], 'pl'),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: a return and a bill',
      render: () =>
        note([
          { ...goes, schemaName: 'PurchaseReceipt', name: 'PREC-1005' },
          { ...has, schemaName: 'PurchaseInvoice', name: 'PINV-1003' },
        ]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => note([goes, has], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => note([goes, has], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and its control have the app’s own focus ring.',
    disabled: 'Its control can always be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
