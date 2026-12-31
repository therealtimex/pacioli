/**
 * What the VAT return and the tax calendar say of the returns that the owner
 * recorded as filed (issue 403). `say` has the sentences for the page in its
 * languages, `message` is the English for the agent.
 */
import { least } from '../contractorTaxPaid';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import type {
  BoughtBeforeDeduction,
  SalesAcross,
  SalesAcrossPeriods,
} from '../viewTypes';
import { HeldPlace, lineOf } from './filedAnswers';
import {
  Cause,
  countedFor,
  FiledLater,
  Higher,
  isNoDocument,
  LateItem,
  InCredit,
  LaterHas,
  OpenFigure,
  ROUNDING,
} from './filedLater';
import type { Gone, GoneItem, GonePart } from './filedGone';
import { High, highSaid, netSaid, openSaid } from './filedHigh';
import {
  filedDifference,
  FiledReturn,
  FiledReturns,
  lineOr0,
} from './filedReturns';
import type { FiledBelow, NamedVat } from './filedBelow';
import type { LateBeforeChange } from './lateBeforeChange';
import type { NamedLine } from './namedLines';
import type { Unclear22, UnclearVat } from './unclearBelow';
import {
  NOT_DEDUCTIBLE,
  REST,
  restSaid,
  Said,
  saidInEnglish,
} from './importVatReturn';

type Words = Said['words'];
const money = (x: Units) => formatUnits(x);

/** What recording such a return again ends: said before it is done. */
const RECORDED_AGAIN = {
  en: 'Before that, compare the lists of sales and purchases of that period with those the return was made from. Write down what was entered or cancelled after it was filed, and which later return has it in [37] or [38], if any. Show it to your accountant: what is on no return yet can need a supplementary return, and interest runs for each day if more tax was due. Once the return is recorded again, Pacioli takes all of this as filed and doesn’t name it any more.',
  vi: 'Trước khi ghi lại, hãy đối chiếu bảng kê bán ra và mua vào của kỳ đó với bảng kê đã dùng để lập tờ khai. Hãy ghi ra những gì được nhập hoặc hủy sau khi nộp tờ khai, và tờ khai nào sau đó đã khai khoản này ở chỉ tiêu [37] hoặc [38], nếu có. Hãy đưa cho kế toán xem: khoản chưa có trên tờ khai nào có thể phải khai bổ sung, và nếu làm tăng số thuế phải nộp thì tiền chậm nộp tính theo từng ngày. Khi tờ khai đã được ghi lại, Pacioli coi tất cả các khoản này là đã khai và không nêu nữa.',
  pl: 'Najpierw porównaj rejestry sprzedaży i zakupów za ten okres z tymi, z których sporządzono deklarację. Zapisz, co wpisano lub anulowano po jej złożeniu i która późniejsza deklaracja ma to w polu [37] lub [38], jeśli jakaś ma. Pokaż to księgowemu: to, czego nie ma jeszcze w żadnej deklaracji, może wymagać korekty, a jeśli podatek był wyższy, odsetki rosną z każdym dniem. Gdy deklaracja zostanie zapisana ponownie, Pacioli uzna to wszystko za zadeklarowane i nie będzie tego więcej wymieniać.',
};

const W: Record<string, Words> = {
  mismatch: {
    en:
      'A record of the filed return for {period} doesn’t match what the owner saved, so it is left out. Ask the owner to record that return again on the VAT return page. ' +
      RECORDED_AGAIN.en,
    vi:
      'Bản ghi tờ khai đã nộp của kỳ {period} không khớp với những gì chủ doanh nghiệp đã lưu, nên không được dùng. Hãy nhờ chủ doanh nghiệp ghi lại tờ khai đó ở trang tờ khai thuế GTGT. ' +
      RECORDED_AGAIN.vi,
    pl:
      'Zapis złożonej deklaracji za {period} nie zgadza się z tym, co zapisał właściciel, więc go pominięto. Poproś właściciela o ponowne zapisanie tej deklaracji na stronie deklaracji VAT. ' +
      RECORDED_AGAIN.pl,
  },
  earlierKey: {
    en:
      'The record of the filed return for {period} was saved with an earlier approver key, so it can’t be checked and is left out. Ask the owner to record that return again on the VAT return page. ' +
      RECORDED_AGAIN.en,
    vi:
      'Bản ghi tờ khai đã nộp của kỳ {period} được lưu bằng khóa phê duyệt cũ nên không kiểm tra được và không được dùng. Hãy nhờ chủ doanh nghiệp ghi lại tờ khai đó ở trang tờ khai thuế GTGT. ' +
      RECORDED_AGAIN.vi,
    pl:
      'Zapis złożonej deklaracji za {period} zapisano wcześniejszym kluczem zatwierdzającego, więc nie można go sprawdzić i pominięto go. Poproś właściciela o ponowne zapisanie tej deklaracji na stronie deklaracji VAT. ' +
      RECORDED_AGAIN.pl,
  },
  given: {
    en: '[22] here is the {given} given for this reading. The return filed for {period} has {filed} in [43].',
    vi: 'Chỉ tiêu [22] ở đây là số {given} được nhập cho lần xem này. Tờ khai đã nộp của kỳ {period} có chỉ tiêu [43] là {filed}.',
    pl: 'Pole [22] ma tutaj {given}, kwotę podaną do tego odczytu. Deklaracja złożona za {period} ma w polu [43] {filed}.',
  },
  books: {
    en: '[22] is [43] of the return filed for {period}: {filed}. The books have {books}. The difference is what the notices here name, VAT not paid yet or paid beyond what was due, an amount in [37] or [38] that Pacioli hadn’t named, or an entry that is on no return: if none of these is clear, ask your accountant.',
    vi: 'Chỉ tiêu [22] lấy từ chỉ tiêu [43] của tờ khai đã nộp cho kỳ {period}: {filed}. Sổ sách có {books}. Chênh lệch là các khoản nêu trong những thông báo ở đây, thuế GTGT chưa nộp hoặc nộp thừa, số ở chỉ tiêu [37] hoặc [38] mà Pacioli chưa nêu, hoặc bút toán không có trên tờ khai nào. Nếu chưa rõ là khoản nào, hãy hỏi kế toán.',
    pl: 'Pole [22] to pole [43] deklaracji złożonej za {period}: {filed}. W księgach jest {books}. Różnica to kwoty z powiadomień poniżej, VAT jeszcze niezapłacony lub nadpłacony, kwota w polu [37] lub [38], której Pacioli nie podał, albo zapis, którego nie ma w żadnej deklaracji. Jeśli nie wiadomo co, zapytaj księgowego.',
  },
  booksLeftOut: {
    en: '[22] is [43] of the return filed for {period}: {filed}. The books have {books}. The difference is the {vat} of VAT on sales on accounts below 33311, which isn’t in what you filed. [22] stays as it is, as you filed that return. Don’t take this VAT off [22]: ask your accountant soon, before you file this return, about a supplementary return for the period it belongs to. What it changes in the credit goes into [37] of the return for the period in which you found it, once only.',
    vi: 'Chỉ tiêu [22] lấy từ chỉ tiêu [43] của tờ khai đã nộp cho kỳ {period}: {filed}. Sổ sách có {books}. Chênh lệch chính là {vat} thuế GTGT đầu ra trên các tài khoản cấp dưới của 33311, khoản không có trong tờ khai đã nộp. Chỉ tiêu [22] giữ nguyên theo tờ khai đã nộp. Đừng trừ khoản này vào [22]: hãy sớm hỏi kế toán, trước khi nộp tờ khai này, về tờ khai bổ sung cho kỳ có khoản thuế đó. Phần làm giảm số thuế còn được khấu trừ kê vào chỉ tiêu [37] của tờ khai kỳ phát hiện sai sót, chỉ một lần.',
    pl: 'Pole [22] to pole [43] deklaracji złożonej za {period}: {filed}. W księgach jest {books}. Różnica to {vat} VAT od sprzedaży na kontach poniżej 33311, którego nie ma w złożonej deklaracji. Pole [22] pozostaje bez zmian, zgodnie ze złożoną deklaracją. Nie odejmuj tego VAT od pola [22]: zapytaj wkrótce księgowego, zanim złożysz tę deklarację, o korektę za okres, do którego on należy. To, o ile zmienia on nadwyżkę, wpisuje się w pole [37] deklaracji za okres, w którym to wykryto, tylko raz.',
  },
  booksNamed: {
    en: '[22] is [43] of the return filed for {period}: {filed}. The books have {books}. The difference is the {vat} of VAT on sales on {accounts}, which was in what you filed and which Pacioli names and doesn’t count. So nothing is left to do.',
    vi: 'Chỉ tiêu [22] lấy từ chỉ tiêu [43] của tờ khai đã nộp cho kỳ {period}: {filed}. Sổ sách có {books}. Chênh lệch chính là {vat} thuế GTGT đầu ra trên tài khoản {accounts}, khoản đã có trong tờ khai đã nộp mà Pacioli chỉ nêu chứ không tính. Vậy không cần làm gì thêm.',
    pl: 'Pole [22] to pole [43] deklaracji złożonej za {period}: {filed}. W księgach jest {books}. Różnica to {vat} VAT od sprzedaży na koncie {accounts}, który był w złożonej deklaracji, a Pacioli go wskazuje, ale nie liczy. Nic więcej nie trzeba robić.',
  },
  missing: {
    en: 'No filed return is recorded for {period}, so [22] comes from the books. Ask the owner to record it on the VAT return page.',
    vi: 'Chưa ghi nhận tờ khai đã nộp của kỳ {period}, nên chỉ tiêu [22] lấy theo sổ sách. Hãy nhờ chủ doanh nghiệp ghi nhận ở trang tờ khai thuế GTGT.',
    pl: 'Nie zapisano złożonej deklaracji za {period}, więc pole [22] pochodzi z ksiąg. Poproś właściciela o zapisanie jej na stronie deklaracji VAT.',
  },
  supplementary: {
    en: 'A supplementary return for {period} has {last} in [43]. [22] stays [43] of the first one, {filed}. What the supplementary return changed there is named here for [37] or [38], until a filed return has it. This is a preview: ask your accountant.',
    vi: 'Tờ khai bổ sung của kỳ {period} có chỉ tiêu [43] là {last}. Chỉ tiêu [22] vẫn lấy chỉ tiêu [43] của tờ khai lần đầu, {filed}. Phần thay đổi do khai bổ sung được nêu ở đây cho chỉ tiêu [37] hoặc [38], cho đến khi có tờ khai đã nộp ghi khoản này. Đây là bản xem trước, hãy hỏi kế toán.',
    pl: 'Korekta za {period} ma w polu [43] {last}. Pole [22] pozostaje polem [43] pierwszej deklaracji, {filed}. To, co korekta tam zmieniła, podano tutaj dla pola [37] lub [38], dopóki nie znajdzie się w złożonej deklaracji. To podgląd: zapytaj księgowego.',
  },
  raised: {
    en: 'The supplementary return for {period} raised the credit in [43] by {amount}. Look at the returns you filed before you file that amount. Ask your accountant about [38] of the return being made. This is a preview.',
    vi: 'Tờ khai bổ sung của kỳ {period} làm tăng số thuế chuyển kỳ sau ở chỉ tiêu [43] thêm {amount}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập. Đây là bản xem trước.',
    pl: 'Korekta za {period} podniosła nadwyżkę w polu [43] o {amount}. Zanim to wykażesz, sprawdź złożone deklaracje. Zapytaj księgowego o pole [38] sporządzanej deklaracji. To podgląd.',
  },
  lowered: {
    en: 'The supplementary return for {period} lowered the credit in [43] by {amount}. Look at the returns you filed before you file that amount. Ask your accountant soon about [37] of the return being made. This is a preview.',
    vi: 'Tờ khai bổ sung của kỳ {period} làm giảm số thuế chuyển kỳ sau ở chỉ tiêu [43] đi {amount}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy sớm hỏi kế toán về chỉ tiêu [37] của tờ khai đang lập. Đây là bản xem trước.',
    pl: 'Korekta za {period} obniżyła nadwyżkę w polu [43] o {amount}. Zanim to wykażesz, sprawdź złożone deklaracje. Jak najszybciej zapytaj księgowego o pole [37] sporządzanej deklaracji. To podgląd.',
  },
  booksTooLow: {
    en: '[22] of the return filed for {record} came from the books. By the return recorded for {period} after that, it was {amount} too low. Look at the returns you filed before you file that amount. Ask your accountant about [38] of the return being made. This is a preview.',
    vi: 'Chỉ tiêu [22] của tờ khai đã nộp kỳ {record} lấy theo sổ sách. Theo tờ khai kỳ {period} được ghi nhận sau đó, số này thiếu {amount}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập. Đây là bản xem trước.',
    pl: 'Pole [22] deklaracji złożonej za {record} pochodziło z ksiąg. Według deklaracji za {period} zapisanej później było o {amount} za niskie. Zanim to wykażesz, sprawdź złożone deklaracje. Zapytaj księgowego o pole [38] sporządzanej deklaracji. To podgląd.',
  },
  booksTooHigh: {
    en: '[22] of the return filed for {record} came from the books. By the return recorded for {period} after that, it was {amount} too high. Look at the returns you filed before you file that amount. Ask your accountant soon about [37] of the return being made. This is a preview.',
    vi: 'Chỉ tiêu [22] của tờ khai đã nộp kỳ {record} lấy theo sổ sách. Theo tờ khai kỳ {period} được ghi nhận sau đó, số này thừa {amount}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy sớm hỏi kế toán về chỉ tiêu [37] của tờ khai đang lập. Đây là bản xem trước.',
    pl: 'Pole [22] deklaracji złożonej za {record} pochodziło z ksiąg. Według deklaracji za {period} zapisanej później było o {amount} za wysokie. Zanim to wykażesz, sprawdź złożone deklaracje. Jak najszybciej zapytaj księgowego o pole [37] sporządzanej deklaracji. To podgląd.',
  },
  tooMuchCredit: {
    en: 'Entered after the return for {period} was filed: {against} more VAT to pay for that period. Look at the returns you filed before you file it. The credit on the return for {period} was too high by that amount: ask your accountant soon about a supplementary return for {period} and [37] of the return being made.',
    vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó tăng {against}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Số thuế chuyển kỳ sau trên tờ khai kỳ {period} cao hơn thực tế đúng số này: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {period} và chỉ tiêu [37] của tờ khai đang lập.',
    pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {against} więcej VAT do zapłaty za ten okres. Zanim to wykażesz, sprawdź złożone deklaracje. Nadwyżka w deklaracji za {period} była o tyle za wysoka: jak najszybciej zapytaj księgowego o korektę za {period} i pole [37] sporządzanej deklaracji.',
  },
  askFavour: {
    en: 'Entered for {period} after the return for {record} was recorded: {favour} less VAT to pay. No return is recorded for {period}. Was it on the return you filed then? If not, ask your accountant about [38] of the return being made.',
    vi: 'Được ghi cho kỳ {period} sau khi ghi nhận tờ khai kỳ {record}: thuế GTGT phải nộp giảm {favour}. Chưa ghi nhận tờ khai nào của kỳ {period}. Tờ khai đã nộp khi đó có khoản này chưa? Nếu chưa, hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
    pl: 'Wprowadzono za {period} po zapisaniu deklaracji za {record}: o {favour} mniej VAT do zapłaty. Za {period} nie zapisano żadnej deklaracji. Czy było to w deklaracji złożonej wtedy? Jeśli nie, zapytaj księgowego o pole [38] sporządzanej deklaracji.',
  },
  askAgainst: {
    en: 'Entered for {period} after the return for {record} was recorded: {against} more VAT to pay. No return is recorded for {period}. Was it on the return you filed then? If not, ask your accountant soon about a supplementary return for {period}.',
    vi: 'Được ghi cho kỳ {period} sau khi ghi nhận tờ khai kỳ {record}: thuế GTGT phải nộp tăng {against}. Chưa ghi nhận tờ khai nào của kỳ {period}. Tờ khai đã nộp khi đó có khoản này chưa? Nếu chưa, hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {period}.',
    pl: 'Wprowadzono za {period} po zapisaniu deklaracji za {record}: o {against} więcej VAT do zapłaty. Za {period} nie zapisano żadnej deklaracji. Czy było to w deklaracji złożonej wtedy? Jeśli nie, jak najszybciej zapytaj księgowego o korektę za {period}.',
  },
  goneFrom38: {
    en: '[38] of the return filed for {record} has {amount} for {period} that the books don’t have any more.',
    vi: 'Chỉ tiêu [38] của tờ khai đã nộp kỳ {record} có {amount} của kỳ {period} mà sổ sách không còn nữa.',
    pl: 'Pole [38] deklaracji złożonej za {record} ma {amount} za {period}, czego w księgach już nie ma.',
  },
  recordTooLow: {
    en: 'That return was too low: ask your accountant soon about a supplementary return for {record}, with interest for late payment.',
    vi: 'Tờ khai đó đã khai thiếu: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {record}, kèm tiền chậm nộp.',
    pl: 'Tamta deklaracja była za niska: jak najszybciej zapytaj księgowego o korektę za {record} i odsetki za zwłokę.',
  },
  recordCredit: {
    en: 'The credit on that return was too high by it: ask your accountant soon about a supplementary return for {record} and [37] of the return being made.',
    vi: 'Số thuế chuyển kỳ sau trên tờ khai đó cao hơn thực tế đúng số này: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {record} và chỉ tiêu [37] của tờ khai đang lập.',
    pl: 'Nadwyżka w tamtej deklaracji była o tyle za wysoka: jak najszybciej zapytaj księgowego o korektę za {record} i pole [37] sporządzanej deklaracji.',
  },
  goneFrom37: {
    en: '[37] of the return filed for {record} has {amount} for {period} that the books don’t have any more. Ask your accountant about [38] of the return being made.',
    vi: 'Chỉ tiêu [37] của tờ khai đã nộp kỳ {record} có {amount} của kỳ {period} mà sổ sách không còn nữa. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
    pl: 'Pole [37] deklaracji złożonej za {record} ma {amount} za {period}, czego w księgach już nie ma. Zapytaj księgowego o pole [38] sporządzanej deklaracji.',
  },
  twice38: {
    en: '{amount} for {period} was deducted twice: in [38] of the return filed for {record}, and in the return recorded for {period} after that.',
    vi: '{amount} của kỳ {period} đã được khấu trừ hai lần: ở chỉ tiêu [38] của tờ khai đã nộp kỳ {record}, và trong tờ khai kỳ {period} được ghi nhận sau đó.',
    pl: '{amount} za {period} odliczono dwa razy: w polu [38] deklaracji złożonej za {record} i w deklaracji za {period} zapisanej później.',
  },
  twice37: {
    en: '{amount} for {period} was given back twice: in [37] of the return filed for {record}, and in the return recorded for {period} after that. Ask your accountant about [38] of the return being made.',
    vi: '{amount} của kỳ {period} đã bị điều chỉnh giảm hai lần: ở chỉ tiêu [37] của tờ khai đã nộp kỳ {record}, và trong tờ khai kỳ {period} được ghi nhận sau đó. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
    pl: '{amount} za {period} oddano dwa razy: w polu [37] deklaracji złożonej za {record} i w deklaracji za {period} zapisanej później. Zapytaj księgowego o pole [38] sporządzanej deklaracji.',
  },
  counted: {
    en: '{line} of the return for {period} is exactly what Pacioli had named, so Pacioli takes its {amount} to be for {documents}, and doesn’t name them again. If it was for something else, change it on the VAT return page.',
    vi: 'Chỉ tiêu {line} của tờ khai kỳ {period} đúng bằng số Pacioli đã nêu, nên {amount} này được tính cho {documents}, và Pacioli không nêu lại nữa. Nếu thực ra là khoản khác, hãy sửa trên trang tờ khai thuế GTGT.',
    pl: 'Pole {line} deklaracji za {period} ma dokładnie tę kwotę, którą podał Pacioli, więc {amount} zaliczono na {documents} i Pacioli nie wymieni ich ponownie. Jeśli chodziło o coś innego, zmień to na stronie deklaracji VAT.',
  },
  countedAll: {
    en: '{line} of the return for {period} is exactly what Pacioli had named, so Pacioli takes its {amount} to be for all that it had named, and doesn’t name it again. If it was for something else, change it on the VAT return page.',
    vi: 'Chỉ tiêu {line} của tờ khai kỳ {period} đúng bằng số Pacioli đã nêu, nên {amount} này được tính cho tất cả các khoản đã nêu, và Pacioli không nêu lại nữa. Nếu thực ra là khoản khác, hãy sửa trên trang tờ khai thuế GTGT.',
    pl: 'Pole {line} deklaracji za {period} ma dokładnie tę kwotę, którą podał Pacioli, więc {amount} zaliczono na wszystko, co podał, i nie wymieni tego ponownie. Jeśli chodziło o coś innego, zmień to na stronie deklaracji VAT.',
  },
  notThere: {
    en: 'By the figures that you recorded, the return for {period} doesn’t have {document}. Look at the return once more.',
    vi: 'Theo số liệu bạn đã ghi nhận, tờ khai kỳ {period} không có {document}. Hãy xem lại tờ khai.',
    pl: 'Według zapisanych kwot w deklaracji za {period} nie ma {document}. Sprawdź deklarację jeszcze raz.',
  },
  // Only the answer is wrong; and with more tax to pay, that return as well.
  change38: {
    en: 'If it isn’t there, change your answer.',
    vi: 'Nếu không có, hãy sửa câu trả lời.',
    pl: 'Jeśli tego tam nie ma, zmień odpowiedź.',
  },
  change37: {
    en: 'If it isn’t there, change your answer and ask your accountant soon.',
    vi: 'Nếu không có, hãy sửa câu trả lời và sớm hỏi kế toán.',
    pl: 'Jeśli tego tam nie ma, zmień odpowiedź i jak najszybciej zapytaj księgowego.',
  },
  settled38: {
    en: 'By your answers, another {settled} is on another return already, or can’t be deducted.',
    vi: 'Theo câu trả lời của bạn, {settled} nữa đã có trên một tờ khai khác hoặc không được khấu trừ.',
    pl: 'Według Twoich odpowiedzi kolejne {settled} jest już w innej deklaracji albo nie podlega odliczeniu.',
  },
  settled37: {
    en: 'By your answers, another {settled} is on another return already.',
    vi: 'Theo câu trả lời của bạn, {settled} nữa đã có trên một tờ khai khác.',
    pl: 'Według Twoich odpowiedzi kolejne {settled} jest już w innej deklaracji.',
  },
  both38: {
    en: '{amount} for {period} was deducted twice: {document} is on the return for {first} and again on the return for {record}.',
    vi: '{amount} của kỳ {period} đã được khấu trừ hai lần: {document} có trên tờ khai kỳ {first} và lại có trên tờ khai kỳ {record}.',
    pl: '{amount} za {period} odliczono dwa razy: {document} jest w deklaracji za {first} i ponownie w deklaracji za {record}.',
  },
  both37: {
    en: '{amount} for {period} was declared twice: {document} is on the return for {first} and again on the return for {record}.',
    vi: '{amount} của kỳ {period} đã được khai hai lần: {document} có trên tờ khai kỳ {first} và lại có trên tờ khai kỳ {record}.',
    pl: '{amount} za {period} wykazano dwa razy: {document} jest w deklaracji za {first} i ponownie w deklaracji za {record}.',
  },
  both37Then: {
    en: 'Ask your accountant about [38] of the return being made.',
    vi: 'Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
    pl: 'Zapytaj księgowego o pole [38] sporządzanej deklaracji.',
  },
  lookAtBoth: {
    en: 'Look at both returns first: if one of them doesn’t have it, change your answer on the VAT return page.',
    vi: 'Trước hết hãy xem lại cả hai tờ khai: nếu một tờ khai không có khoản này, hãy sửa câu trả lời trên trang tờ khai thuế GTGT.',
    pl: 'Najpierw sprawdź obie deklaracje: jeśli w jednej z nich tego nie ma, zmień odpowiedź na stronie deklaracji VAT.',
  },
  recordUnknown: {
    en: 'That return was too low, or its credit too high: ask your accountant soon.',
    vi: 'Tờ khai đó đã khai thiếu, hoặc số thuế chuyển kỳ sau cao hơn thực tế: hãy sớm hỏi kế toán.',
    pl: 'Tamta deklaracja była za niska albo jej nadwyżka za wysoka: jak najszybciej zapytaj księgowego.',
  },
  noDong: {
    en: 'The VAT of {documents} for {period} isn’t known in đồng, so it is in no amount here. Ask your accountant which return it belongs on.',
    vi: 'Chưa biết số thuế GTGT bằng đồng của {documents} (kỳ {period}), nên các số ở đây không gồm khoản này. Hãy hỏi kế toán khoản này thuộc tờ khai nào.',
    pl: 'Nie wiadomo, ile w dongach wynosi VAT z {documents} za {period}, więc nie ma go w żadnej kwocie tutaj. Zapytaj księgowego, do której deklaracji należy.',
  },
  favour: {
    en: 'Entered after the return for {period} was filed: {favour} less VAT to pay for that period. Look at the returns you filed before you file it. Ask your accountant about [38] of the return being made.',
    vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó giảm {favour}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
    pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {favour} mniej VAT do zapłaty za ten okres. Zanim to wykażesz, sprawdź złożone deklaracje. Zapytaj księgowego o pole [38] sporządzanej deklaracji.',
  },
  against: {
    en: 'Entered after the return for {period} was filed: {against} more VAT to pay for that period. Look at the returns you filed before you file it. The return for {period} was too low: ask your accountant soon about a supplementary return for {period}, with interest for late payment.',
    vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó tăng {against}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Tờ khai kỳ {period} đã khai thiếu: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {period}, kèm tiền chậm nộp.',
    pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {against} więcej VAT do zapłaty za ten okres. Zanim to wykażesz, sprawdź złożone deklaracje. Deklaracja za {period} była za niska: jak najszybciej zapytaj księgowego o korektę za {period} i odsetki za zwłokę.',
  },
  theirs: {
    en: '{theirs} of it is VAT withheld for a foreign contractor. You can deduct it only with the voucher for paying it to the state. If you haven’t declared and paid it yet, do that first: it can be overdue.',
    vi: 'Trong đó {theirs} là thuế GTGT nộp thay nhà thầu nước ngoài. Chỉ được khấu trừ khi có chứng từ đã nộp số thuế này vào ngân sách. Nếu chưa khai và nộp, hãy làm việc đó trước: khoản này có thể đã quá hạn.',
    pl: 'Z tego {theirs} to VAT zagranicznego wykonawcy. Można go odliczyć tylko z dowodem jego wpłaty do budżetu państwa. Jeśli nie został jeszcze zadeklarowany i wpłacony, zrób to najpierw: może być po terminie.',
  },
  below: {
    en: 'The return filed for {period} is without {vat} of VAT on sales on accounts below 33311, such as 33311-01. Older versions of Pacioli left that out. If you filed it with that VAT, correct the record.',
    vi: 'Tờ khai đã nộp kỳ {period} không có {vat} thuế GTGT đầu ra trên các tài khoản cấp dưới của 33311, như 33311-01. Các phiên bản Pacioli cũ đã bỏ sót khoản này. Nếu tờ khai bạn đã nộp có khoản đó, hãy sửa bản ghi.',
    pl: 'Deklaracja złożona za {period} jest bez {vat} VAT od sprzedaży na kontach poniżej 33311, takich jak 33311-01. Starsze wersje Pacioli go pomijały. Jeśli złożono ją z tym VAT, popraw zapis.',
  },
  /** With sales and credit notes in one period: `vat` is on no document. */
  belowMixed: {
    en: 'The return filed for {period} is without {vat} of VAT on sales, after credit notes, on accounts below 33311, such as 33311-01. Older versions of Pacioli left that out. If you filed it with that VAT, correct the record.',
    vi: 'Tờ khai đã nộp kỳ {period} không có {vat} thuế GTGT đầu ra, sau khi trừ các hóa đơn điều chỉnh giảm, trên các tài khoản cấp dưới của 33311, như 33311-01. Các phiên bản Pacioli cũ đã bỏ sót khoản này. Nếu tờ khai bạn đã nộp có khoản đó, hãy sửa bản ghi.',
    pl: 'Deklaracja złożona za {period} jest bez {vat} VAT od sprzedaży, po odjęciu faktur korygujących, na kontach poniżej 33311, takich jak 33311-01. Starsze wersje Pacioli go pomijały. Jeśli złożono ją z tym VAT, popraw zapis.',
  },
  belowPay: {
    en: 'If not, it was too low: {toPay} more is to pay for {period}, with interest for late payment, on a supplementary return for {period}. Ask your accountant soon.',
    vi: 'Nếu không, tờ khai đó đã khai thiếu: còn phải nộp thêm {toPay} cho kỳ {period}, kèm tiền chậm nộp, bằng tờ khai bổ sung cho kỳ {period}. Hãy sớm hỏi kế toán.',
    pl: 'Jeśli nie, była za niska: do zapłaty jest jeszcze {toPay} za {period}, z odsetkami za zwłokę, na podstawie korekty za {period}. Jak najszybciej zapytaj księgowego.',
  },
  below37: {
    en: 'Its credit was {in37} too high. Ask your accountant soon about a supplementary return for {period} and [37] of the return for the period in which you found it: {in37} there, on one return only.',
    vi: 'Số thuế chuyển kỳ sau của tờ khai đó cao hơn thực tế {in37}. Hãy sớm hỏi kế toán về tờ khai bổ sung cho kỳ {period} và chỉ tiêu [37] của tờ khai kỳ phát hiện sai sót: ghi {in37} vào đó, chỉ trên một tờ khai.',
    pl: 'Jej nadwyżka była za wysoka o {in37}. Jak najszybciej zapytaj księgowego o korektę za {period} i pole [37] deklaracji za okres, w którym to wykryto: {in37} tam, tylko w jednej deklaracji.',
  },
  belowLess: {
    en: 'The return filed for {period} is without credit notes on accounts below 33311, such as 33311-01: with them it has {vat} less VAT on sales. Older versions of Pacioli left that out. If you filed it with them, correct the record.',
    vi: 'Tờ khai đã nộp kỳ {period} không có các hóa đơn điều chỉnh giảm trên các tài khoản cấp dưới của 33311, như 33311-01: nếu tính cả các hóa đơn đó, thuế GTGT đầu ra giảm {vat}. Các phiên bản Pacioli cũ đã bỏ sót khoản này. Nếu tờ khai bạn đã nộp có các hóa đơn đó, hãy sửa bản ghi.',
    pl: 'Deklaracja złożona za {period} jest bez faktur korygujących na kontach poniżej 33311, takich jak 33311-01: z nimi VAT od sprzedaży jest o {vat} niższy. Starsze wersje Pacioli je pomijały. Jeśli złożono ją z nimi, popraw zapis.',
  },
  belowLessMixed: {
    en: 'The return filed for {period} is without sales and credit notes on accounts below 33311, such as 33311-01: with them it has {vat} less VAT on sales. Older versions of Pacioli left that out. If you filed it with them, correct the record.',
    vi: 'Tờ khai đã nộp kỳ {period} không có các hóa đơn bán hàng và hóa đơn điều chỉnh giảm trên các tài khoản cấp dưới của 33311, như 33311-01: nếu tính cả các hóa đơn đó, thuế GTGT đầu ra giảm {vat}. Các phiên bản Pacioli cũ đã bỏ sót khoản này. Nếu tờ khai bạn đã nộp có các hóa đơn đó, hãy sửa bản ghi.',
    pl: 'Deklaracja złożona za {period} jest bez sprzedaży i faktur korygujących na kontach poniżej 33311, takich jak 33311-01: z nimi VAT od sprzedaży jest o {vat} niższy. Starsze wersje Pacioli to pomijały. Jeśli złożono ją z nimi, popraw zapis.',
  },
  belowLessPay: {
    en: 'If not, {lessToPay} too much was declared as payable for {period}. That goes into no line of a later return: ask your accountant about a supplementary return for {period}. If it is paid, it can be set off or refunded.',
    vi: 'Nếu không, số thuế phải nộp đã khai cho kỳ {period} thừa {lessToPay}. Số này không kê vào chỉ tiêu nào của tờ khai sau: hãy hỏi kế toán về tờ khai bổ sung cho kỳ {period}. Nếu đã nộp, số thừa có thể được bù trừ hoặc hoàn trả.',
    pl: 'Jeśli nie, za {period} zadeklarowano o {lessToPay} za dużo do zapłaty. Tej kwoty nie wpisuje się w żadne pole późniejszej deklaracji: zapytaj księgowego o korektę za {period}. Jeśli jest zapłacona, można ją zaliczyć na inny podatek lub odzyskać.',
  },
  below38: {
    en: 'Its credit was {in38} too low. Ask your accountant about a supplementary return for {period} and [38] of the return for the period in which you found it: {in38} there, on one return only.',
    vi: 'Số thuế chuyển kỳ sau của tờ khai đó thấp hơn thực tế {in38}. Hãy hỏi kế toán về tờ khai bổ sung cho kỳ {period} và chỉ tiêu [38] của tờ khai kỳ phát hiện sai sót: ghi {in38} vào đó, chỉ trên một tờ khai.',
    pl: 'Jej nadwyżka była za niska o {in38}. Zapytaj księgowego o korektę za {period} i pole [38] deklaracji za okres, w którym to wykryto: {in38} tam, tylko w jednej deklaracji.',
  },
  /** Issue 427. */
  by22: {
    en: '{by22} of the difference is there because Pacioli showed another figure in [22] than the return before had in [43].',
    vi: 'Trong chênh lệch này, {by22} là do khi đó số Pacioli hiển thị ở chỉ tiêu [22] khác với chỉ tiêu [43] của tờ khai kỳ trước.',
    pl: '{by22} tej różnicy wynika stąd, że Pacioli pokazywało wtedy w [22] inną kwotę niż poprzednia deklaracja miała w [43].',
  },
  /** Issue 427: nobody can tell whether it was on the return (unclearBelow.ts). */
  unclearVat: {
    en: 'The books have {vat} of VAT on sales for {period} on accounts below 33311, such as 33311-01. Pacioli can’t tell whether it was on the return you filed. Compare that return with the list of sales. If it isn’t on it, show your accountant before you file the next return: if tax is missing, interest runs for each day.',
    vi: 'Sổ kế toán có {vat} thuế GTGT đầu ra của kỳ {period} trên các tài khoản chi tiết của 33311, như 33311-01. Pacioli không biết số thuế này đã có trong tờ khai đã nộp hay chưa. Hãy đối chiếu tờ khai đó với bảng kê bán ra. Nếu chưa có, hãy báo kế toán trước khi nộp tờ khai tiếp theo: nếu còn thiếu thuế, tiền chậm nộp tính theo từng ngày.',
    pl: 'W księgach jest {vat} VAT od sprzedaży za {period} na kontach poniżej 33311, np. 33311-01. Pacioli nie wie, czy ta kwota była w złożonej deklaracji. Porównaj deklarację z ewidencją sprzedaży. Jeśli jej tam nie ma, powiedz o tym księgowemu przed złożeniem następnej: od brakującego podatku odsetki rosną każdego dnia.',
  },
  unclearPapers: {
    en: 'The books have sales or credit notes for {period} on accounts below 33311, such as 33311-01, and some may have been cancelled since: {documents}. Pacioli can’t tell which of them were on the return you filed. Compare the sales and the VAT on that return with the totals of the list of sales, which no longer has cancelled ones. If they differ, show both to your accountant before you file the next return. One of these can be missing on the return, or was on it and has been cancelled since. Then too little or too much tax may have been paid, and interest on missing tax runs for each day.',
    vi: 'Kỳ {period} có hóa đơn bán ra hoặc hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, như 33311-01, có thể có hóa đơn đã bị hủy sau đó: {documents}. Pacioli không biết hóa đơn nào đã có trong tờ khai đã nộp. Hãy đối chiếu doanh thu và thuế GTGT trên tờ khai đó với số tổng của bảng kê bán ra; bảng kê không còn các hóa đơn đã hủy. Nếu khác nhau, hãy đưa cả hai cho kế toán xem trước khi nộp tờ khai tiếp theo. Có thể tờ khai thiếu một trong các hóa đơn này, hoặc có một hóa đơn đã được khai rồi mới bị hủy. Khi đó có thể đã nộp thiếu hoặc nộp thừa thuế; với số thuế còn thiếu, tiền chậm nộp tính theo từng ngày.',
    pl: 'Za {period} są faktury sprzedaży lub korekty na kontach poniżej 33311, np. 33311-01, a niektóre mogły zostać później anulowane: {documents}. Pacioli nie wie, które z nich były w złożonej deklaracji. Porównaj sprzedaż i VAT w tej deklaracji z sumami ewidencji sprzedaży, w której nie ma już anulowanych. Jeśli się różnią, pokaż jedno i drugie księgowemu przed złożeniem następnej. Którejś z nich może brakować w deklaracji albo była w niej i została później anulowana. Wtedy podatek mógł zostać zapłacony w za małej lub za dużej kwocie, a od brakującego odsetki rosną każdego dnia.',
  },
  unclearCancelled: {
    en: 'Since the return for {period} was recorded, sales or credit notes on accounts below 33311, such as 33311-01, have been cancelled, and others may have been entered, also the same ones again. Pacioli can’t tell which of these papers were on the return you filed: {documents}. Compare the sales and the VAT on that return with the totals of the list of sales, which no longer has cancelled ones. If they differ, show both to your accountant before you file the next return. One of these can be missing on the return, or was on it and has been cancelled since. Then too little or too much tax may have been paid, and interest on missing tax runs for each day.',
    vi: 'Sau khi ghi nhận tờ khai kỳ {period}, đã có hóa đơn bán ra hoặc hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, như 33311-01, bị hủy, và có thể có hóa đơn khác được nhập, kể cả nhập lại chính hóa đơn đó. Pacioli không biết những hóa đơn nào sau đây đã có trong tờ khai đã nộp: {documents}. Hãy đối chiếu doanh thu và thuế GTGT trên tờ khai đó với số tổng của bảng kê bán ra; bảng kê không còn các hóa đơn đã hủy. Nếu khác nhau, hãy đưa cả hai cho kế toán xem trước khi nộp tờ khai tiếp theo. Có thể tờ khai thiếu một trong các hóa đơn này, hoặc có một hóa đơn đã được khai rồi mới bị hủy. Khi đó có thể đã nộp thiếu hoặc nộp thừa thuế; với số thuế còn thiếu, tiền chậm nộp tính theo từng ngày.',
    pl: 'Od zapisania deklaracji za {period} anulowano faktury sprzedaży lub korekty na kontach poniżej 33311, np. 33311-01, a inne mogły zostać wprowadzone, także te same ponownie. Pacioli nie wie, które z tych dokumentów były w złożonej deklaracji: {documents}. Porównaj sprzedaż i VAT w tej deklaracji z sumami ewidencji sprzedaży, w której nie ma już anulowanych. Jeśli się różnią, pokaż jedno i drugie księgowemu przed złożeniem następnej. Którejś z nich może brakować w deklaracji albo była w niej i została później anulowana. Wtedy podatek mógł zostać zapłacony w za małej lub za dużej kwocie, a od brakującego odsetki rosną każdego dnia.',
  },
  unclearBills: {
    en: 'Bills or debit notes for {period} were entered or cancelled after the first return for it was recorded: {bills}. Pacioli can’t tell whether the corrected return takes them into account. So compare the purchases and the VAT on it, including [25], with the totals of the list of purchases. If they differ, show both to your accountant before you file the next return. If a bill is missing on the return, you may still be able to deduct its VAT. If a cancelled bill is still on it, or a debit note is missing, too much was deducted: then tax can be missing, and interest runs for each day.',
    vi: 'Sau khi tờ khai đầu tiên của kỳ {period} được ghi nhận, có hóa đơn mua vào hoặc hóa đơn điều chỉnh giảm mua vào của kỳ này được nhập hoặc bị hủy: {bills}. Pacioli không biết tờ khai bổ sung đã tính các hóa đơn đó hay chưa. Vì vậy hãy đối chiếu giá trị mua vào và thuế GTGT trên tờ khai đó, kể cả chỉ tiêu [25], với số tổng của bảng kê mua vào. Nếu khác nhau, hãy đưa cả hai cho kế toán xem trước khi nộp tờ khai tiếp theo. Nếu tờ khai còn thiếu một hóa đơn mua vào, có thể bạn vẫn được khấu trừ số thuế đó. Nếu tờ khai vẫn còn hóa đơn đã hủy, hoặc thiếu hóa đơn điều chỉnh giảm mua vào, thì đã khấu trừ thừa: khi đó có thể còn thiếu thuế, và tiền chậm nộp tính theo từng ngày.',
    pl: 'Po zapisaniu pierwszej deklaracji za {period} wprowadzono lub anulowano faktury zakupu lub korekty zakupu z tego okresu: {bills}. Pacioli nie wie, czy uwzględnia je deklaracja skorygowana. Porównaj więc zakupy i VAT w tej deklaracji, w tym pole [25], z sumami ewidencji zakupów. Jeśli się różnią, pokaż jedno i drugie księgowemu przed złożeniem następnej. Jeśli w deklaracji brakuje faktury zakupu, być może nadal możesz odliczyć jej VAT. Jeśli nadal jest w niej anulowana faktura albo brakuje korekty zakupu, odliczono za dużo: wtedy może brakować podatku, a odsetki rosną każdego dnia.',
  },
  unclearBillsEnd: {
    en: 'Is there a question from Pacioli about your VAT returns that you haven’t answered, or a return in between that isn’t recorded? Do that first: then Pacioli can work out the amount itself.',
    vi: 'Pacioli còn câu hỏi nào về các tờ khai thuế GTGT mà bạn chưa trả lời, hoặc còn tờ khai nào ở giữa chưa được ghi nhận? Hãy làm việc đó trước: khi đó Pacioli có thể tự tính số tiền.',
    pl: 'Czy Pacioli pyta o coś w sprawie deklaracji VAT, na co jeszcze nie ma odpowiedzi, albo jakaś deklaracja pomiędzy nie jest zapisana? Zrób to najpierw: wtedy Pacioli może samo obliczyć kwotę.',
  },
  maybeLate: {
    en: 'The first return for {period} didn’t agree with the books, and neither did the corrected one when it was recorded. After the first one was recorded, these were entered or cancelled: {documents}. The corrected return may not have all of them. Pacioli can’t tell which of them it has.',
    vi: 'Tờ khai đầu tiên của kỳ {period} không khớp với sổ kế toán, và tờ khai bổ sung khi được ghi nhận cũng không khớp. Sau khi tờ khai đầu tiên được ghi nhận, có hóa đơn được nhập hoặc bị hủy: {documents}. Tờ khai bổ sung có thể chưa tính đủ các hóa đơn đó. Pacioli không biết tờ khai đó đã tính những hóa đơn nào.',
    pl: 'Pierwsza deklaracja za {period} nie zgadzała się z księgami a skorygowana w chwili zapisania też się nie zgadzała. Po zapisaniu pierwszej wprowadzono lub anulowano: {documents}. Skorygowana deklaracja może nie uwzględniać ich wszystkich. Pacioli nie wie, które z nich uwzględnia.',
  },
  lateEven: {
    en: 'The last return recorded for {period} has as much VAT to pay as the books. So by the books the tax adds up, but Pacioli can’t tell whether the papers do: one of these may be on no return, or a cancelled one still on one. Compare them with the lists of sales and purchases, and show your accountant if one doesn’t fit.',
    vi: 'Tờ khai cuối cùng đã ghi nhận của kỳ {period} có số thuế phải nộp bằng với sổ kế toán. Vậy theo sổ kế toán, số thuế đã khớp, nhưng Pacioli không biết từng hóa đơn có khớp hay không: có thể một hóa đơn trong số này chưa có trên tờ khai nào, hoặc một hóa đơn đã hủy vẫn còn trên tờ khai. Hãy đối chiếu với bảng kê bán ra và bảng kê mua vào, và báo kế toán nếu có hóa đơn không khớp.',
    pl: 'Ostatnia zapisana deklaracja za {period} ma tyle samo VAT do zapłaty co księgi. Według ksiąg podatek się więc zgadza, ale Pacioli nie wie, czy zgadzają się dokumenty: jednego z nich może nie być w żadnej deklaracji, albo anulowany nadal w jakiejś jest. Porównaj je z ewidencjami sprzedaży i zakupów i powiedz księgowemu, jeśli któryś nie pasuje.',
  },
  lateEvenLater: {
    en: 'The last return recorded for {period}, with what later returns have for it in [37] and [38], has as much VAT to pay as the books. So by the books the tax adds up, but Pacioli can’t tell whether the papers do: one of these may be on no return, or a cancelled one still on one. Compare them with the lists of sales and purchases, and show your accountant if one doesn’t fit.',
    vi: 'Tờ khai cuối cùng đã ghi nhận của kỳ {period}, cùng với phần của kỳ này trong chỉ tiêu [37] và [38] của các tờ khai sau, có số thuế phải nộp bằng với sổ kế toán. Vậy theo sổ kế toán, số thuế đã khớp, nhưng Pacioli không biết từng hóa đơn có khớp hay không: có thể một hóa đơn trong số này chưa có trên tờ khai nào, hoặc một hóa đơn đã hủy vẫn còn trên tờ khai. Hãy đối chiếu với bảng kê bán ra và bảng kê mua vào, và báo kế toán nếu có hóa đơn không khớp.',
    pl: 'Ostatnia zapisana deklaracja za {period}, razem z tym, co mają za ten okres pola [37] i [38] późniejszych deklaracji, ma tyle samo VAT do zapłaty co księgi. Według ksiąg podatek się więc zgadza, ale Pacioli nie wie, czy zgadzają się dokumenty: jednego z nich może nie być w żadnej deklaracji, albo anulowany nadal w jakiejś jest. Porównaj je z ewidencjami sprzedaży i zakupów i powiedz księgowemu, jeśli któryś nie pasuje.',
  },
  lateEvenEnd: {
    en: 'If they all fit, there is nothing to file, and this notice can stay. Don’t file or record a return only to end it.',
    vi: 'Nếu tất cả đều khớp, bạn không phải nộp gì thêm, và thông báo này có thể vẫn còn. Đừng nộp hoặc ghi nhận một tờ khai chỉ để thông báo này hết.',
    pl: 'Jeśli wszystkie pasują, nie trzeba nic składać, a powiadomienie może pozostać. Nie składaj ani nie zapisuj deklaracji tylko po to, żeby zniknęło.',
  },
  lateCounted: {
    en: 'What was entered after that return is named with its own amount as well. It is already counted in the difference above.',
    vi: 'Hóa đơn được nhập sau tờ khai đó cũng được nêu riêng kèm số tiền. Số tiền đó đã nằm trong phần chênh lệch nêu trên.',
    pl: 'To, co wprowadzono po tej deklaracji, jest też podane osobno z kwotą. Ta kwota jest już uwzględniona w powyższej różnicy.',
  },
  lateBelow: {
    en: 'What that return lacks on accounts below 33311 is named with its own amount as well. It is already counted in the difference above.',
    vi: 'Phần còn thiếu trên tờ khai đó ở các tài khoản cấp dưới của 33311 cũng được nêu riêng kèm số tiền. Số tiền đó đã nằm trong phần chênh lệch nêu trên.',
    pl: 'To, czego w tej deklaracji brakuje z kont poniżej 33311, jest też podane osobno z kwotą. Ta kwota jest już uwzględniona w powyższej różnicy.',
  },
  late22: {
    en: 'That return also has a different figure in [22] than Pacioli shows. That isn’t in the difference above. Show your accountant that, too.',
    vi: 'Tờ khai đó còn có chỉ tiêu [22] khác với số Pacioli hiển thị. Phần này không nằm trong phần chênh lệch nêu trên. Hãy cho kế toán xem cả phần này.',
    pl: 'W tej deklaracji pole [22] ma też inną kwotę, niż pokazuje Pacioli. Nie jest ona ujęta w powyższej różnicy. Pokaż to też księgowemu.',
  },
  evenCounted: {
    en: 'What was entered after that return is named with its own amount as well. The VAT to pay by the books has that amount already: show your accountant both before you file it.',
    vi: 'Hóa đơn được nhập sau tờ khai đó cũng được nêu riêng kèm số tiền. Thuế GTGT phải nộp theo sổ sách đã gồm số tiền đó: hãy cho kế toán xem cả hai trước khi kê khai số đó.',
    pl: 'To, co wprowadzono po tej deklaracji, jest też podane osobno z kwotą. VAT do zapłaty według ksiąg już ją obejmuje: pokaż obie informacje księgowemu, zanim ją wykażesz.',
  },
  evenBelow: {
    en: 'What that return lacks on accounts below 33311 is named with its own amount as well. The VAT to pay by the books has that amount already: show your accountant both before you file it.',
    vi: 'Phần còn thiếu trên tờ khai đó ở các tài khoản cấp dưới của 33311 cũng được nêu riêng kèm số tiền. Thuế GTGT phải nộp theo sổ sách đã gồm số tiền đó: hãy cho kế toán xem cả hai trước khi kê khai số đó.',
    pl: 'To, czego w tej deklaracji brakuje z kont poniżej 33311, jest też podane osobno z kwotą. VAT do zapłaty według ksiąg już ją obejmuje: pokaż obie informacje księgowemu, zanim ją wykażesz.',
  },
  even22: {
    en: 'But that return has a different figure in [22] than Pacioli shows, and only without that is the VAT to pay the same. Show your accountant that, too.',
    vi: 'Nhưng tờ khai đó có chỉ tiêu [22] khác với số Pacioli hiển thị, và chỉ khi không tính phần này thì thuế GTGT phải nộp mới bằng nhau. Hãy cho kế toán xem cả phần này.',
    pl: 'W tej deklaracji pole [22] ma jednak inną kwotę, niż pokazuje Pacioli, i tylko bez tej różnicy VAT do zapłaty jest taki sam. Pokaż to też księgowemu.',
  },
  lateOpen: {
    en: 'The return for {later} has {amount} in {line}, and nobody has said for which period. Answer that first: then Pacioli can say how much is left for {period}.',
    vi: 'Tờ khai {later} có {amount} ở chỉ tiêu {line}, và chưa ai cho biết số đó là của kỳ nào. Hãy trả lời câu hỏi đó trước: khi đó Pacioli có thể cho biết còn lại bao nhiêu cho kỳ {period}.',
    pl: 'Deklaracja za {later} ma {amount} w polu {line} i nikt nie powiedział, za który okres. Odpowiedz na to najpierw: wtedy Pacioli może powiedzieć, ile zostało za {period}.',
  },
  lessThan: {
    en: 'So {rest} less VAT was filed than Pacioli shows.',
    vi: 'Vậy số thuế GTGT đã khai ít hơn số Pacioli hiển thị {rest}.',
    pl: 'Zadeklarowano więc o {rest} mniej VAT, niż pokazuje Pacioli.',
  },
  moreThan: {
    en: 'So {rest} more VAT was filed than Pacioli shows.',
    vi: 'Vậy số thuế GTGT đã khai nhiều hơn số Pacioli hiển thị {rest}.',
    pl: 'Zadeklarowano więc o {rest} więcej VAT, niż pokazuje Pacioli.',
  },
  laterHas: {
    en: '{amount} of it is in {line} of the return for {later}.',
    vi: 'Trong đó {amount} đã có ở chỉ tiêu {line} của tờ khai {later}.',
    pl: '{amount} z tego jest w polu {line} deklaracji za {later}.',
  },
  laterHasAll: {
    en: 'Nothing of it is left to correct.',
    vi: 'Không còn phần nào phải điều chỉnh.',
    pl: 'Nie zostało nic do skorygowania.',
  },
  lessLeft: {
    en: 'That leaves {rest} less than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the record needs correcting.',
    vi: 'Còn lại {rest} ít hơn số Pacioli hiển thị, và không có gì được ghi nhận ở đây cho biết lý do. Nếu có số bị nhập sai, cần sửa bản ghi.',
    pl: 'Zostaje {rest} mniej, niż pokazuje Pacioli, i nic, co tu zapisano, nie mówi dlaczego. Jeśli jakaś kwota została błędnie wpisana, zapis wymaga poprawy.',
  },
  moreLeft: {
    en: 'That leaves {rest} more than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the record needs correcting.',
    vi: 'Còn lại {rest} nhiều hơn số Pacioli hiển thị, và không có gì được ghi nhận ở đây cho biết lý do. Nếu có số bị nhập sai, cần sửa bản ghi.',
    pl: 'Zostaje {rest} więcej, niż pokazuje Pacioli, i nic, co tu zapisano, nie mówi dlaczego. Jeśli jakaś kwota została błędnie wpisana, zapis wymaga poprawy.',
  },
  maybeLateDo: {
    en: 'Compare the sales, the purchases and their VAT on the corrected return with the totals of the lists of sales and purchases, and show the difference to your accountant before you file the next return.',
    vi: 'Hãy đối chiếu doanh thu bán ra, giá trị mua vào và thuế GTGT trên tờ khai bổ sung với số tổng của bảng kê bán ra và bảng kê mua vào, rồi đưa phần chênh lệch cho kế toán xem trước khi nộp tờ khai tiếp theo.',
    pl: 'Porównaj sprzedaż, zakupy i ich VAT w skorygowanej deklaracji z sumami ewidencji sprzedaży i zakupów i pokaż różnicę księgowemu przed złożeniem następnej deklaracji.',
  },
  maybeLateRisk: {
    en: 'If a sale isn’t on the return, or a cancelled bill still is, tax can be missing, and interest runs for each day. If a bill isn’t on it, you may still be able to deduct its VAT. If a cancelled sale is still on it, you may have paid too much tax.',
    vi: 'Nếu tờ khai thiếu một hóa đơn bán ra, hoặc vẫn còn một hóa đơn mua vào đã hủy, có thể đã nộp thiếu thuế; với số thuế còn thiếu, tiền chậm nộp tính theo từng ngày. Nếu tờ khai thiếu một hóa đơn mua vào, bạn có thể vẫn được khấu trừ thuế của hóa đơn đó. Nếu tờ khai vẫn còn một hóa đơn bán ra đã hủy, có thể đã nộp thừa thuế.',
    pl: 'Jeśli w deklaracji brakuje sprzedaży albo nadal jest w niej anulowana faktura zakupu, może brakować podatku, a odsetki są naliczane za każdy dzień. Jeśli brakuje faktury zakupu, być może nadal możesz odliczyć jej VAT. Jeśli nadal jest w niej anulowana sprzedaż, podatku mogło zostać zapłacone za dużo.',
  },
  maybeLateEnd: {
    en: 'This notice ends when a further supplementary return for {period} that agrees with the books is recorded, or, if only bills are missing, when a later return has all of their VAT in [38]. Your accountant decides which. Was the corrected return right, and the books weren’t? Then correct the books. There is nothing more to file for this, and the notice can stay. Don’t file or record a return only to end it.',
    vi: 'Thông báo này hết khi có thêm một tờ khai bổ sung của kỳ {period} khớp với sổ kế toán được ghi nhận, hoặc, nếu chỉ thiếu hóa đơn mua vào, khi một tờ khai sau có toàn bộ thuế GTGT của các hóa đơn đó ở chỉ tiêu [38]. Kế toán quyết định chọn cách nào. Nếu tờ khai bổ sung đã đúng, còn sổ kế toán chưa đúng, hãy sửa sổ kế toán. Khi đó bạn không phải nộp thêm tờ khai nào cho việc này, và thông báo có thể vẫn còn. Đừng nộp hoặc ghi nhận một tờ khai chỉ để thông báo này hết.',
    pl: 'To powiadomienie zniknie, gdy zostanie zapisana kolejna korekta za {period}, która zgadza się z księgami, albo, jeśli brakuje tylko faktur zakupu, gdy późniejsza deklaracja będzie miała cały ich VAT w polu [38]. O sposobie decyduje księgowy. Czy skorygowana deklaracja była prawidłowa, a księgi nie? Popraw wtedy księgi. Nie trzeba już nic składać w tej sprawie, a powiadomienie może pozostać. Nie składaj ani nie zapisuj deklaracji tylko po to, żeby zniknęło.',
  },
  unclearPapersBefore: {
    en: 'Up to {period} the books have sales or credit notes on accounts below 33311, such as 33311-01, which older versions of Pacioli left out, and some may have been cancelled since: {documents}. Of returns that early Pacioli keeps only [43], so it can’t tell whether they were on them. Show them to your accountant before you file the next return: too little or too much tax may have been paid, and interest on missing tax runs for each day.',
    vi: 'Đến hết kỳ {period}, sổ kế toán có hóa đơn bán ra hoặc hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, như 33311-01, mà các phiên bản cũ của Pacioli đã bỏ sót, có thể có hóa đơn đã bị hủy sau đó: {documents}. Với các tờ khai của thời gian đó, Pacioli chỉ lưu chỉ tiêu [43], nên không biết chúng đã được khai hay chưa. Hãy đưa cho kế toán xem trước khi nộp tờ khai tiếp theo: có thể đã nộp thiếu hoặc nộp thừa thuế; với số thuế còn thiếu, tiền chậm nộp tính theo từng ngày.',
    pl: 'Do końca okresu {period} w księgach są faktury sprzedaży lub korekty na kontach poniżej 33311, np. 33311-01, które starsze wersje Pacioli pomijały, a niektóre mogły zostać później anulowane: {documents}. Z tak wczesnych deklaracji Pacioli przechowuje tylko pole [43], więc nie wie, czy w nich były. Pokaż je księgowemu przed złożeniem następnej deklaracji: podatek mógł zostać zapłacony w za małej lub za dużej kwocie, a od brakującego odsetki rosną każdego dnia.',
  },
  unclearStays: {
    en: 'This notice stays, as Pacioli can’t tell whether this is settled. If the totals agree, or the difference has been corrected, nothing is left to do about these papers. But if another sale or credit note of this period is cancelled or entered later, compare again: Pacioli only adds it here, without an amount.',
    vi: 'Thông báo này không tự hết, vì Pacioli không biết việc này đã xong hay chưa. Nếu số tổng khớp nhau, hoặc phần chênh lệch đã được khai điều chỉnh, bạn không cần làm gì thêm về các hóa đơn này. Nhưng nếu sau đó có thêm hóa đơn bán ra hoặc hóa đơn điều chỉnh giảm của kỳ này bị hủy hoặc được nhập, hãy đối chiếu lại: Pacioli chỉ thêm hóa đơn đó vào đây, không kèm số tiền.',
    pl: 'To powiadomienie pozostaje, bo Pacioli nie wie, czy sprawa jest załatwiona. Jeśli sumy się zgadzają albo różnicę skorygowano, z tymi fakturami nic więcej nie trzeba robić. Jeśli jednak później zostanie anulowana lub wprowadzona kolejna faktura sprzedaży lub korekta z tego okresu, porównaj ponownie: Pacioli tylko doda ją tutaj, bez kwoty.',
  },
  unclearGap: {
    en: 'The return for {period} was corrected, and that can have changed the VAT on accounts below 33311, such as 33311-01. The return for {record} isn’t recorded, so Pacioli can’t tell what that changes in the returns after it. Record the return for {record} as you filed it.',
    vi: 'Tờ khai kỳ {period} đã được khai bổ sung, và điều đó có thể đã làm thay đổi thuế GTGT trên các tài khoản chi tiết của 33311, như 33311-01. Tờ khai kỳ {record} chưa được ghi nhận, nên Pacioli không biết các tờ khai sau thay đổi thế nào. Hãy ghi nhận tờ khai kỳ {record} đúng như đã nộp.',
    pl: 'Deklaracja za {period} została skorygowana, a to mogło zmienić VAT na kontach poniżej 33311, np. 33311-01. Deklaracja za {record} nie jest zapisana, więc Pacioli nie wie, co to zmienia w późniejszych. Zapisz deklarację za {record} tak, jak ją złożono.',
  },
  unclearNotes: {
    en: 'Credit notes on accounts below 33311, such as 33311-01, take {vat} off the VAT on sales for {period}. Pacioli can’t tell whether that was on the return you filed. Compare that return with the list of sales. If it isn’t on it, show your accountant before you file the next return: too much tax may have been paid.',
    vi: 'Các hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, như 33311-01, làm giảm {vat} thuế GTGT đầu ra của kỳ {period}. Pacioli không biết khoản giảm này đã có trong tờ khai đã nộp hay chưa. Hãy đối chiếu tờ khai đó với bảng kê bán ra. Nếu chưa có, hãy báo kế toán trước khi nộp tờ khai tiếp theo: có thể đã nộp thừa thuế.',
    pl: 'Korekty na kontach poniżej 33311, np. 33311-01, zmniejszają VAT od sprzedaży za {period} o {vat}. Pacioli nie wie, czy było to w złożonej deklaracji. Porównaj deklarację z ewidencją sprzedaży. Jeśli tego tam nie ma, powiedz o tym księgowemu przed złożeniem następnej: możliwe, że zapłacono za dużo podatku.',
  },
  unclearRecord: {
    en: 'Then record the return for {period} as you filed it.',
    vi: 'Sau đó hãy ghi nhận tờ khai kỳ {period} đúng như đã nộp.',
    pl: 'Następnie zapisz deklarację za {period} tak, jak ją złożono.',
  },
  unclearSay: {
    en: 'Then say of each sale whether it was on it, and this notice ends.',
    vi: 'Sau đó hãy cho biết từng hóa đơn đã có trong tờ khai đó hay chưa, thông báo này sẽ hết.',
    pl: 'Następnie wskaż dla każdej sprzedaży, czy była w tej deklaracji, a to powiadomienie zniknie.',
  },
  unclearSayPapers: {
    en: 'Then say of each of them whether it was on the return, also of cancelled ones.',
    vi: 'Sau đó hãy cho biết từng hóa đơn này đã có trong tờ khai đó hay chưa, kể cả hóa đơn đã hủy.',
    pl: 'Następnie wskaż dla każdej z nich, czy była w tej deklaracji, także dla anulowanych.',
  },
  unclearSaid: {
    en: 'By your answer, {vat} of VAT on sales on accounts below 33311 isn’t on the return for {period}. Show your accountant soon: if tax is missing, interest runs for each day.',
    vi: 'Theo câu trả lời của bạn, tờ khai kỳ {period} chưa có {vat} thuế GTGT đầu ra trên các tài khoản chi tiết của 33311. Hãy sớm báo kế toán: nếu còn thiếu thuế, tiền chậm nộp tính theo từng ngày.',
    pl: 'Zgodnie z Twoją odpowiedzią w deklaracji za {period} nie ma {vat} VAT od sprzedaży na kontach poniżej 33311. Jak najszybciej powiedz o tym księgowemu: od brakującego podatku odsetki rosną każdego dnia.',
  },
  unclearSaidNotes: {
    en: 'By your answer, the return for {period} is without credit notes on accounts below 33311 that take {vat} off its VAT on sales. Show your accountant: too much tax may have been paid.',
    vi: 'Theo câu trả lời của bạn, tờ khai kỳ {period} chưa có các hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, làm giảm {vat} thuế GTGT đầu ra. Hãy báo kế toán: có thể đã nộp thừa thuế.',
    pl: 'Zgodnie z Twoją odpowiedzią w deklaracji za {period} nie ma korekt na kontach poniżej 33311, które zmniejszają VAT od sprzedaży o {vat}. Powiedz o tym księgowemu: możliwe, że zapłacono za dużo podatku.',
  },
  unclearSince: {
    en: 'Is it on a supplementary return since? Record that one, then say of each sale once more whether it was on it.',
    vi: 'Nếu sau đó đã có trong tờ khai bổ sung, hãy ghi nhận tờ khai đó rồi cho biết lại từng hóa đơn đã có trong đó hay chưa.',
    pl: 'Czy jest już w korekcie deklaracji? Zapisz ją i ponownie wskaż dla każdej sprzedaży, czy w niej była.',
  },
  unclearSinceNotes: {
    en: 'Are they on a supplementary return since? Record that one, then say of each credit note once more whether it was on it.',
    vi: 'Nếu sau đó đã có trong tờ khai bổ sung, hãy ghi nhận tờ khai đó rồi cho biết lại từng hóa đơn điều chỉnh giảm đã có trong đó hay chưa.',
    pl: 'Czy są już w korekcie deklaracji? Zapisz ją i ponownie wskaż dla każdej korekty sprzedaży, czy w niej była.',
  },
  unclearAgain: {
    en: 'Do you want Pacioli to work out what is missing? Take the record for {period} back and save it again right away, with the same figures and the same day as on the return you filed, not with those that Pacioli shows now. Where the page asks for [22], enter the one on that return. Until you have saved it, [22] of the later returns is empty.',
    vi: 'Bạn muốn Pacioli tính số còn thiếu? Hãy hủy bản ghi của kỳ {period} rồi lưu lại ngay, với đúng các số liệu và ngày nộp trên tờ khai đã nộp, không dùng số Pacioli đang hiển thị. Nếu trang hỏi chỉ tiêu [22], hãy nhập số trên tờ khai đó. Cho đến khi bạn lưu lại, chỉ tiêu [22] của các tờ khai sau sẽ để trống.',
    pl: 'Chcesz, aby Pacioli wyliczyło brakującą kwotę? Cofnij zapis za {period} i od razu zapisz go ponownie, z tymi samymi kwotami i datą co w złożonej deklaracji, a nie z tymi, które Pacioli pokazuje teraz. Jeśli strona pyta o [22], wpisz kwotę z tej deklaracji. Dopóki go nie zapiszesz, [22] w późniejszych deklaracjach pozostaje puste.',
  },
  unclearBefore: {
    en: 'Up to {period} the books have {vat} of VAT on sales on accounts below 33311, such as 33311-01, which older versions of Pacioli left out. Of returns that early Pacioli keeps only [43], so it can’t tell whether this VAT was on them. Show these sales to your accountant before you file the next return: if tax is missing, interest runs for each day.',
    vi: 'Đến hết kỳ {period}, sổ kế toán có {vat} thuế GTGT đầu ra trên các tài khoản chi tiết của 33311, như 33311-01, mà các phiên bản cũ của Pacioli đã bỏ sót. Với các tờ khai của thời gian đó, Pacioli chỉ lưu chỉ tiêu [43], nên không biết số thuế này đã được khai hay chưa. Hãy đưa các hóa đơn này cho kế toán xem trước khi nộp tờ khai tiếp theo: nếu còn thiếu thuế, tiền chậm nộp tính theo từng ngày.',
    pl: 'Do końca okresu {period} w księgach jest {vat} VAT od sprzedaży na kontach poniżej 33311, np. 33311-01, który starsze wersje Pacioli pomijały. Z tak wczesnych deklaracji Pacioli przechowuje tylko pole [43], więc nie wie, czy ten VAT w nich był. Pokaż te faktury księgowemu przed złożeniem następnej deklaracji: od brakującego podatku odsetki rosną każdego dnia.',
  },
  unclearBeforeNotes: {
    en: 'Up to {period}, credit notes on accounts below 33311, such as 33311-01, take {vat} off the VAT on sales. Older versions of Pacioli left them out. Of returns that early Pacioli keeps only [43], so it can’t tell whether they were on them. Show them to your accountant: too much tax may have been paid.',
    vi: 'Đến hết kỳ {period}, các hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, như 33311-01, làm giảm {vat} thuế GTGT đầu ra. Các phiên bản cũ của Pacioli đã bỏ sót chúng. Với các tờ khai của thời gian đó, Pacioli chỉ lưu chỉ tiêu [43], nên không biết chúng đã được khai hay chưa. Hãy đưa cho kế toán xem: có thể đã nộp thừa thuế.',
    pl: 'Do końca okresu {period} korekty na kontach poniżej 33311, np. 33311-01, zmniejszają VAT od sprzedaży o {vat}. Starsze wersje Pacioli je pomijały. Z tak wczesnych deklaracji Pacioli przechowuje tylko pole [43], więc nie wie, czy w nich były. Pokaż je księgowemu: możliwe, że zapłacono za dużo podatku.',
  },
  in22Asks: {
    en: 'When you recorded the return for {period}, Pacioli showed {shown} in [22]. The return before it ended with {filed} in [43]. Look at [22] on the return you filed. If it has {filed}, all is right: say so on the VAT return page. If it has {shown}, [22] was wrong: don’t change the record, and show both returns to your accountant before you file the next one.',
    vi: 'Khi bạn ghi nhận tờ khai kỳ {period}, Pacioli hiển thị {shown} ở chỉ tiêu [22]. Tờ khai kỳ trước đó có {filed} ở chỉ tiêu [43]. Hãy xem chỉ tiêu [22] trên tờ khai đã nộp. Nếu là {filed} thì đã đúng: hãy xác nhận ở trang tờ khai thuế GTGT. Nếu là {shown} thì chỉ tiêu [22] đã sai: đừng sửa bản ghi nhận, và hãy đưa cả hai tờ khai cho kế toán xem trước khi nộp tờ khai tiếp theo.',
    pl: 'Gdy zapisywano deklarację za {period}, Pacioli pokazywało w [22] kwotę {shown}. Poprzednia deklaracja kończyła się kwotą {filed} w [43]. Sprawdź [22] w złożonej deklaracji. Jeśli jest tam {filed}, wszystko się zgadza: potwierdź to na stronie deklaracji VAT. Jeśli jest {shown}, [22] było błędne: nie zmieniaj zapisu i pokaż obie deklaracje księgowemu przed złożeniem następnej.',
  },
  in22Wrong: {
    en: 'The return for {period} was filed with {shown} in [22], but the return before it ended with {filed} in [43]. So its [22] was wrong by {gap}. Don’t change the record: show both returns to your accountant before you file the next one.',
    vi: 'Tờ khai kỳ {period} đã nộp với {shown} ở chỉ tiêu [22], nhưng tờ khai kỳ trước đó có {filed} ở chỉ tiêu [43]. Như vậy chỉ tiêu [22] đã sai {gap}. Đừng sửa bản ghi nhận: hãy đưa cả hai tờ khai cho kế toán xem trước khi nộp tờ khai tiếp theo.',
    pl: 'Deklarację za {period} złożono z kwotą {shown} w [22], ale poprzednia kończyła się kwotą {filed} w [43]. [22] było więc błędne o {gap}. Nie zmieniaj zapisu: pokaż obie deklaracje księgowemu przed złożeniem następnej.',
  },
  in22Line: {
    en: 'This notice ends when a later return is recorded with that amount in {line}. If {line} has more than that, say there what the rest was for.',
    vi: 'Thông báo này sẽ hết khi một tờ khai sau được ghi nhận với số tiền đó ở chỉ tiêu {line}. Nếu chỉ tiêu {line} có số lớn hơn, hãy cho biết ở đó phần còn lại là gì.',
    pl: 'To powiadomienie zniknie, gdy zostanie zapisana późniejsza deklaracja z tą kwotą w polu {line}. Jeśli w polu {line} jest więcej, wskaż tam, czego dotyczy reszta.',
  },
  in22Stays: {
    en: 'A sale or credit note of {period} was cancelled since, so Pacioli can’t tell how much of this changes the tax for {period} and how much only the credit. Your accountant has to divide it: what changes the tax goes on a supplementary return for {period}, only the rest into {line} of a later return. Interest on missing tax runs for each day. Don’t put the whole amount into {line} only to end this notice. It can stay when all is corrected: then nothing is left to do about it.',
    vi: 'Sau đó có hóa đơn của kỳ {period} đã bị hủy, nên Pacioli không biết trong số này bao nhiêu làm thay đổi số thuế phải nộp của kỳ {period} và bao nhiêu chỉ làm thay đổi số thuế còn được khấu trừ. Kế toán cần tách số này: phần làm thay đổi số thuế phải nộp kê trên tờ khai bổ sung của kỳ {period}, chỉ phần còn lại ghi vào chỉ tiêu {line} của tờ khai sau. Với số thuế còn thiếu, tiền chậm nộp tính theo từng ngày. Đừng ghi toàn bộ số này vào chỉ tiêu {line} chỉ để thông báo này hết. Thông báo có thể vẫn còn khi mọi việc đã được điều chỉnh: khi đó bạn không cần làm gì thêm về việc này.',
    pl: 'Później anulowano fakturę lub korektę z okresu {period}, więc Pacioli nie wie, jaka część tej kwoty zmienia podatek za {period}, a jaka tylko nadwyżkę do przeniesienia. Musi to podzielić księgowy: to, co zmienia podatek, należy do korekty deklaracji za {period}, a tylko reszta do pola {line} późniejszej. Od brakującego podatku odsetki rosną każdego dnia. Nie wpisuj całej kwoty w polu {line} tylko po to, by to powiadomienie zniknęło. Może ono pozostać, gdy wszystko jest już skorygowane: wtedy w tej sprawie nic więcej nie trzeba robić.',
  },
  in22Pay: {
    en: 'With the right [22], {toPay} more is to pay for {period}. That goes on a supplementary return for {period}, not into [37] of a later one. Show your accountant soon: interest runs for each day.',
    vi: 'Với chỉ tiêu [22] đúng, kỳ {period} còn phải nộp thêm {toPay}. Số này kê trên tờ khai bổ sung của kỳ {period}, không ghi vào chỉ tiêu [37] của tờ khai sau. Hãy sớm báo kế toán: tiền chậm nộp tính theo từng ngày.',
    pl: 'Z prawidłowym [22] do zapłaty za {period} jest o {toPay} więcej. To należy do korekty deklaracji za {period}, a nie do pola [37] późniejszej. Powiedz o tym wkrótce księgowemu: odsetki rosną każdego dnia.',
  },
  in22PayLess: {
    en: 'With the right [22], {toPay} less is to pay for {period}. That goes on a supplementary return for {period}, not into [38] of a later one.',
    vi: 'Với chỉ tiêu [22] đúng, số thuế phải nộp của kỳ {period} giảm {toPay}. Số này kê trên tờ khai bổ sung của kỳ {period}, không ghi vào chỉ tiêu [38] của tờ khai sau.',
    pl: 'Z prawidłowym [22] do zapłaty za {period} jest o {toPay} mniej. To należy do korekty deklaracji za {period}, a nie do pola [38] późniejszej.',
  },
  in22PayEnds: {
    en: 'This notice ends when that return is recorded.',
    vi: 'Thông báo này sẽ hết khi tờ khai bổ sung đó được ghi nhận.',
    pl: 'To powiadomienie zniknie po zapisaniu tej korekty.',
  },
  in22Rest: {
    en: 'The other {inLine} goes into {line} of the return being made.',
    vi: '{inLine} còn lại ghi vào chỉ tiêu {line} của tờ khai đang lập.',
    pl: 'Pozostałe {inLine} należy wpisać w polu {line} przygotowywanej deklaracji.',
  },
  unclearLess: {
    en: 'For {period}, {rest} less VAT was filed than Pacioli showed when you recorded it. That can be VAT on sales on accounts below 33311, such as 33311-01, of this period or an earlier one: older versions left it out. Pacioli can’t tell. Compare the record with the return you filed. If they are the same, don’t change the record: show the return to your accountant.',
    vi: 'Kỳ {period}, số thuế GTGT đã khai ít hơn {rest} so với số Pacioli hiển thị khi bạn ghi nhận tờ khai. Đó có thể là thuế GTGT đầu ra trên các tài khoản chi tiết của 33311, như 33311-01, của kỳ này hoặc kỳ trước: các phiên bản cũ đã bỏ sót số này. Pacioli không xác định được. Hãy đối chiếu bản ghi nhận với tờ khai đã nộp. Nếu giống nhau, đừng sửa bản ghi nhận: hãy đưa tờ khai cho kế toán xem.',
    pl: 'Za {period} zadeklarowano o {rest} mniej VAT, niż Pacioli pokazywało przy zapisywaniu deklaracji. Może to być VAT od sprzedaży na kontach poniżej 33311, np. 33311-01, z tego lub wcześniejszego okresu: starsze wersje go pomijały. Pacioli nie może tego rozstrzygnąć. Porównaj zapis ze złożoną deklaracją. Jeśli są zgodne, nie zmieniaj zapisu i pokaż deklarację księgowemu.',
  },
  unclearMore: {
    en: 'For {period}, {rest} more VAT was filed than Pacioli showed when you recorded it. That can be VAT on sales on accounts below 33311, such as 33311-01, of this period or an earlier one: older versions left it out. Pacioli can’t tell. Compare the record with the return you filed. If they are the same, don’t change the record: show the return to your accountant.',
    vi: 'Kỳ {period}, số thuế GTGT đã khai nhiều hơn {rest} so với số Pacioli hiển thị khi bạn ghi nhận tờ khai. Đó có thể là thuế GTGT đầu ra trên các tài khoản chi tiết của 33311, như 33311-01, của kỳ này hoặc kỳ trước: các phiên bản cũ đã bỏ sót số này. Pacioli không xác định được. Hãy đối chiếu bản ghi nhận với tờ khai đã nộp. Nếu giống nhau, đừng sửa bản ghi nhận: hãy đưa tờ khai cho kế toán xem.',
    pl: 'Za {period} zadeklarowano o {rest} więcej VAT, niż Pacioli pokazywało przy zapisywaniu deklaracji. Może to być VAT od sprzedaży na kontach poniżej 33311, np. 33311-01, z tego lub wcześniejszego okresu: starsze wersje go pomijały. Pacioli nie może tego rozstrzygnąć. Porównaj zapis ze złożoną deklaracją. Jeśli są zgodne, nie zmieniaj zapisu i pokaż deklarację księgowemu.',
  },
  belowPaidLater: {
    en: 'Is it on a later return already? Then don’t pay it again: show both to your accountant.',
    vi: 'Nếu số này đã có trong một tờ khai sau đó thì đừng nộp lần nữa: hãy đưa cả hai tờ khai cho kế toán xem.',
    pl: 'Jeśli jest już w późniejszej deklaracji, nie płać tego drugi raz: pokaż obie księgowemu.',
  },
  /** Issue 427: the record tells nothing exact, so the owner has to. */
  belowAsks: {
    en: 'The return you recorded for {period} differs from Pacioli’s by {without} without, and by {with} with, the {vat} of VAT on sales on accounts below 33311, such as 33311-01. So Pacioli can’t tell which of these sales and credit notes were on it. Look at the return as you filed it. Is a figure in the record not as you filed it? Correct the record, but don’t enter there what the return should have had. If the record is right, say for each of them on the VAT return page whether it was on that return. Do it before you file the next one: if tax is missing, interest runs for each day.',
    vi: 'Tờ khai kỳ {period} đã ghi nhận lệch {without} so với số liệu của Pacioli khi không tính, và lệch {with} khi tính cả {vat} thuế GTGT đầu ra trên các tài khoản chi tiết của 33311, như 33311-01. Vì vậy Pacioli không biết những hóa đơn bán hàng và hóa đơn điều chỉnh giảm nào đã có trong tờ khai đó. Hãy xem lại tờ khai đúng như đã nộp. Nếu số đã ghi nhận khác với tờ khai đã nộp, hãy sửa bản ghi nhận, nhưng đừng nhập số mà lẽ ra tờ khai phải có. Nếu bản ghi nhận đúng, hãy cho biết ở trang tờ khai thuế GTGT từng hóa đơn đã có trong tờ khai đó hay chưa. Hãy làm trước khi nộp tờ khai tiếp theo: nếu còn thiếu thuế, tiền chậm nộp tính theo từng ngày.',
    pl: 'Zapisana deklaracja za {period} różni się od wyliczenia Pacioli o {without} bez kwoty {vat} VAT od sprzedaży na kontach poniżej 33311, np. 33311-01, a o {with} z tą kwotą. Pacioli nie wie więc, które z tych faktur sprzedaży i korekt w niej były. Sprawdź deklarację w takiej postaci, w jakiej ją złożono. Jeśli zapis się z nią nie zgadza, popraw go, ale nie wpisuj tego, co powinno było w niej być. Jeśli zapis jest prawidłowy, wskaż na stronie deklaracji VAT dla każdej z tych pozycji, czy była w tej deklaracji. Zrób to przed złożeniem następnej: od brakującego podatku odsetki rosną każdego dnia.',
  },
  belowOpen: {
    en: 'So far {open} of {of} have no answer.',
    vi: 'Còn {open} trên {of} hóa đơn chưa có câu trả lời.',
    pl: 'Bez odpowiedzi: {open} z {of}.',
  },
  belowTold: {
    en: 'As you said, the return filed for {period} is without {vat} of VAT on sales on accounts below 33311, such as 33311-01.',
    vi: 'Theo câu trả lời của bạn, tờ khai đã nộp kỳ {period} chưa có {vat} thuế GTGT đầu ra trên các tài khoản chi tiết của 33311, như 33311-01.',
    pl: 'Zgodnie z Twoją odpowiedzią w deklaracji złożonej za {period} nie ma {vat} VAT od sprzedaży na kontach poniżej 33311, np. 33311-01.',
  },
  belowToldLess: {
    en: 'As you said, the return filed for {period} is without credit notes on accounts below 33311, such as 33311-01: with them it has {vat} less VAT on sales.',
    vi: 'Theo câu trả lời của bạn, tờ khai đã nộp kỳ {period} chưa có các hóa đơn điều chỉnh giảm trên các tài khoản chi tiết của 33311, như 33311-01: nếu tính cả thì thuế GTGT đầu ra giảm {vat}.',
    pl: 'Zgodnie z Twoją odpowiedzią w deklaracji złożonej za {period} nie ma korekt na kontach poniżej 33311, np. 33311-01: z nimi VAT od sprzedaży jest o {vat} niższy.',
  },
  takenOn: {
    en: 'The difference is just the {vat} of VAT on sales on accounts below 33311, so Pacioli takes it that it was on the return. If it wasn’t, say so for each of these sales on the VAT return page.',
    vi: 'Chênh lệch đúng bằng {vat} thuế GTGT đầu ra trên các tài khoản chi tiết của 33311, nên Pacioli coi như khoản này đã có trong tờ khai. Nếu không phải vậy, hãy cho biết từng hóa đơn ở trang tờ khai thuế GTGT.',
    pl: 'Różnica to dokładnie {vat} VAT od sprzedaży na kontach poniżej 33311, więc Pacioli przyjmuje, że był on w deklaracji. Jeśli nie, wskaż to dla każdej z tych sprzedaży na stronie deklaracji VAT.',
  },
  toldOn: {
    en: 'Of the difference, {vat} is the VAT on sales on accounts below 33311 that was on the return, as you said.',
    vi: 'Trong chênh lệch này, {vat} là thuế GTGT đầu ra trên các tài khoản chi tiết của 33311 đã có trong tờ khai, theo câu trả lời của bạn.',
    pl: 'Z tej różnicy {vat} to VAT od sprzedaży na kontach poniżej 33311, który zgodnie z Twoją odpowiedzią był w deklaracji.',
  },
  belowIfNote: {
    en: 'This holds if the credit note is for goods returned or a discount given afterwards. If it only corrects a wrong invoice, it normally belongs to the period of that invoice, and these amounts don’t apply: ask your accountant.',
    vi: 'Điều này đúng nếu hóa đơn điều chỉnh giảm là do trả lại hàng hoặc chiết khấu sau khi bán. Nếu hóa đơn đó chỉ sửa một hóa đơn lập sai thì thường thuộc về kỳ của hóa đơn sai, và các số tiền này không áp dụng: hãy hỏi kế toán.',
    pl: 'Dotyczy to faktury korygującej za zwrot towaru lub rabat udzielony później. Jeśli tylko poprawia ona błędną fakturę, należy zwykle do okresu tamtej faktury, a te kwoty nie mają zastosowania: zapytaj księgowego.',
  },
  documents: {
    en: 'Entered or cancelled since: {documents}.',
    vi: 'Chứng từ ghi sổ hoặc hủy từ đó đến nay: {documents}.',
    pl: 'Wprowadzone lub anulowane od tego czasu: {documents}.',
  },
  partKeptMore: {
    en: 'Not in the amounts here: the first return for {period} already had {part} more VAT than Pacioli, for a reason it doesn’t know, and the one filed last still has that.',
    vi: 'Chưa tính trong các số tiền ở đây: tờ khai lần đầu của kỳ {period} đã có thuế GTGT nhiều hơn Pacioli {part}, vì lý do Pacioli không biết, và tờ khai nộp gần nhất vẫn còn phần đó.',
    pl: 'Nie ma tego w kwotach tutaj: już pierwsza deklaracja za {period} miała o {part} VAT więcej niż Pacioli, z powodu, którego Pacioli nie zna, i ostatnio złożona nadal to ma.',
  },
  partFirstMore: {
    en: 'Not in the amounts here: the return for {period} already had {part} more VAT than Pacioli, for a reason it doesn’t know.',
    vi: 'Chưa tính trong các số tiền ở đây: tờ khai của kỳ {period} đã có thuế GTGT nhiều hơn Pacioli {part}, vì lý do Pacioli không biết.',
    pl: 'Nie ma tego w kwotach tutaj: już deklaracja za {period} miała o {part} VAT więcej niż Pacioli, z powodu, którego Pacioli nie zna.',
  },
  partAloneMore: {
    en: 'The return filed last for {period} has {part} more VAT than Pacioli, for a reason it doesn’t know. The first one was off the same way already.',
    vi: 'Tờ khai nộp gần nhất của kỳ {period} có thuế GTGT nhiều hơn Pacioli {part}, vì lý do Pacioli không biết. Tờ khai lần đầu cũng đã lệch theo hướng đó.',
    pl: 'Ostatnio złożona deklaracja za {period} ma o {part} VAT więcej niż Pacioli, z powodu, którego Pacioli nie zna. Już pierwsza różniła się w tę samą stronę.',
  },
  leftMore: {
    en: 'Counting it, {left} less VAT is to pay for {period} than was filed, as the books are today.',
    vi: 'Tính cả phần này, theo sổ sách hôm nay, thuế GTGT phải nộp của kỳ {period} ít hơn số đã kê khai {left}.',
    pl: 'Razem z tym do zapłaty za {period} jest o {left} VAT mniej, niż zadeklarowano, według ksiąg na dziś.',
  },
  leftLess: {
    en: 'Counting it, {left} more VAT is to pay for {period} than was filed, as the books are today.',
    vi: 'Tính cả phần này, theo sổ sách hôm nay, thuế GTGT phải nộp của kỳ {period} nhiều hơn số đã kê khai {left}.',
    pl: 'Razem z tym do zapłaty za {period} jest o {left} VAT więcej, niż zadeklarowano, według ksiąg na dziś.',
  },
  leftNone: {
    en: 'Counting it, nothing is left to put right for {period}, as the books are today.',
    vi: 'Tính cả phần này, theo sổ sách hôm nay, kỳ {period} không còn gì phải điều chỉnh.',
    pl: 'Razem z tym za {period} nie zostało nic do poprawienia, według ksiąg na dziś.',
  },
  /** Issue 444: first of all, where an amount after it goes the other way. */
  totalMore: {
    en: 'Today’s books show {left} less VAT payable for {period} than you declared.',
    vi: 'Theo sổ sách hôm nay, tổng số thuế GTGT phải nộp của kỳ {period} ít hơn số đã kê khai {left}.',
    pl: 'Według ksiąg na dziś do zapłaty za {period} jest w sumie o {left} VAT mniej, niż zadeklarowano.',
  },
  totalLess: {
    en: 'Today’s books show {left} more VAT payable for {period} than you declared.',
    vi: 'Theo sổ sách hôm nay, tổng số thuế GTGT phải nộp của kỳ {period} nhiều hơn số đã kê khai {left}.',
    pl: 'Według ksiąg na dziś do zapłaty za {period} jest w sumie o {left} VAT więcej, niż zadeklarowano.',
  },
  totalNone: {
    en: 'The total VAT declared for {period} matches today’s books.',
    vi: 'Theo sổ sách hôm nay, tổng số thuế GTGT đã kê khai của kỳ {period} là khớp.',
    pl: 'Według ksiąg na dziś VAT zadeklarowany za {period} w sumie się zgadza.',
  },
  totalCheck: {
    en: 'Compare the documents and amounts below with the returns you filed for {period}. Show your accountant the total and the details before putting any of these amounts on a return.',
    vi: 'Hãy đối chiếu các chứng từ và số tiền dưới đây với các tờ khai đã nộp cho kỳ {period}. Hãy cho kế toán xem số tổng cộng và từng khoản trước khi kê khai bất kỳ khoản nào trong số này.',
    pl: 'Porównaj poniższe dokumenty i kwoty ze złożonymi deklaracjami za {period}. Zanim wykażesz którąkolwiek z tych kwot w deklaracji, pokaż księgowemu łączny wynik i szczegóły.',
  },
  /** Not for VAT below 33311: the owner has said what the return has of it. */
  totalMayHave: {
    en: 'The latest return for this period may already reflect a late entry or cancellation.',
    vi: 'Tờ khai nộp gần nhất cho kỳ này có thể đã phản ánh việc ghi sổ hoặc hủy chứng từ muộn.',
    pl: 'Ostatnia deklaracja za ten okres może już uwzględniać późniejsze wprowadzenie lub anulowanie dokumentu.',
  },
  /** After the total: it counts already, so nobody adds it once more. */
  totalKeptMore: {
    en: 'The first return for {period} showed {part} more VAT than the books showed then. Pacioli can’t tell why. The latest return may already have corrected part of that difference. Don’t add it to the total above.',
    vi: 'Số thuế GTGT trên tờ khai lần đầu của kỳ {period} cao hơn số trên sổ sách lúc đó {part}. Pacioli không xác định được lý do. Tờ khai gần nhất có thể đã điều chỉnh một phần chênh lệch này. Đừng cộng khoản chênh lệch này vào số tổng cộng ở trên.',
    pl: 'W pierwszej deklaracji za {period} wykazano o {part} VAT więcej niż wtedy w księgach. Pacioli nie zna przyczyny. Ostatnia deklaracja mogła już skorygować część tej różnicy. Nie doliczaj jej do wyniku powyżej.',
  },
  totalFirstMore: {
    en: 'The return for {period} showed {part} more VAT than the books showed then. Pacioli can’t tell why. Don’t add it to the total above.',
    vi: 'Số thuế GTGT trên tờ khai của kỳ {period} cao hơn số trên sổ sách lúc đó {part}. Pacioli không xác định được lý do. Đừng cộng khoản chênh lệch này vào số tổng cộng ở trên.',
    pl: 'W deklaracji za {period} wykazano o {part} VAT więcej niż wtedy w księgach. Pacioli nie zna przyczyny. Nie doliczaj jej do wyniku powyżej.',
  },
  totalKeptLess: {
    en: 'The first return for {period} showed {part} less VAT than the books showed then. Pacioli can’t tell why. The latest return may already have corrected part of that difference. Don’t add it to the total above.',
    vi: 'Số thuế GTGT trên tờ khai lần đầu của kỳ {period} thấp hơn số trên sổ sách lúc đó {part}. Pacioli không xác định được lý do. Tờ khai gần nhất có thể đã điều chỉnh một phần chênh lệch này. Đừng cộng khoản chênh lệch này vào số tổng cộng ở trên.',
    pl: 'W pierwszej deklaracji za {period} wykazano o {part} VAT mniej niż wtedy w księgach. Pacioli nie zna przyczyny. Ostatnia deklaracja mogła już skorygować część tej różnicy. Nie doliczaj jej do wyniku powyżej.',
  },
  totalFirstLess: {
    en: 'The return for {period} showed {part} less VAT than the books showed then. Pacioli can’t tell why. Don’t add it to the total above.',
    vi: 'Số thuế GTGT trên tờ khai của kỳ {period} thấp hơn số trên sổ sách lúc đó {part}. Pacioli không xác định được lý do. Đừng cộng khoản chênh lệch này vào số tổng cộng ở trên.',
    pl: 'W deklaracji za {period} wykazano o {part} VAT mniej niż wtedy w księgach. Pacioli nie zna przyczyny. Nie doliczaj jej do wyniku powyżej.',
  },
  /** In the place of that total (issue 336). */
  leftDepends: {
    en: 'How much is to pay in all for {period} depends on what your accountant says about the documents from before {since}.',
    vi: 'Tổng số thuế phải nộp cho kỳ {period} tùy thuộc vào ý kiến của kế toán về các chứng từ của hàng giao, nhận trước ngày {since}.',
    pl: 'Ile razem jest do zapłaty za {period}, zależy od tego, co księgowy powie o dokumentach sprzed {since}.',
  },
  partCompare: {
    en: 'Compare the return filed last with the lists of sales and purchases, and show your accountant the difference before you put any of it on a return.',
    vi: 'Hãy đối chiếu tờ khai nộp gần nhất với bảng kê bán ra và mua vào, rồi cho kế toán của bạn xem chênh lệch trước khi đưa phần nào vào tờ khai.',
    pl: 'Porównaj ostatnio złożoną z rejestrami sprzedaży i zakupów i pokaż różnicę swojemu księgowemu, zanim wpiszesz cokolwiek z tego do deklaracji.',
  },
  partInterest: {
    en: 'Show it soon: if tax was missing, interest runs for each day.',
    vi: 'Hãy cho kế toán xem sớm: nếu còn thiếu thuế, tiền chậm nộp được tính theo từng ngày.',
    pl: 'Pokaż to szybko: jeśli brakowało podatku, odsetki rosną z każdym dniem.',
  },
  partOthers: {
    en: '{line} of the return for {later} has {amount} for something that isn’t in Pacioli. If that was for this, that much is done: don’t file it a second time. If not, show your accountant the difference.',
    vi: '{line} của tờ khai kỳ {later} có {amount} cho việc khác không có trong Pacioli. Nếu số đó là cho phần này thì phần đó đã xong: đừng kê khai lần thứ hai. Nếu không phải, hãy cho kế toán của bạn xem chênh lệch.',
    pl: '{line} deklaracji za {later} ma {amount} na coś, czego nie ma w Pacioli. Jeśli dotyczyło to tej różnicy, ta część jest załatwiona: nie wykazuj jej drugi raz. Jeśli nie, pokaż różnicę swojemu księgowemu.',
  },
  partSame: {
    en: 'The same amount can be for one of these periods only.',
    vi: 'Cùng một số tiền chỉ có thể là cho một trong các kỳ này.',
    pl: 'Ta sama kwota może dotyczyć tylko jednego z tych okresów.',
  },
  partKeptLess: {
    en: 'Not in the amounts here: the first return for {period} already had {part} less VAT than Pacioli, for a reason it doesn’t know, and the one filed last still has that.',
    vi: 'Chưa tính trong các số tiền ở đây: tờ khai lần đầu của kỳ {period} đã có thuế GTGT ít hơn Pacioli {part}, vì lý do Pacioli không biết, và tờ khai nộp gần nhất vẫn còn phần đó.',
    pl: 'Nie ma tego w kwotach tutaj: już pierwsza deklaracja za {period} miała o {part} VAT mniej niż Pacioli, z powodu, którego Pacioli nie zna, i ostatnio złożona nadal to ma.',
  },
  partFirstLess: {
    en: 'Not in the amounts here: the return for {period} already had {part} less VAT than Pacioli, for a reason it doesn’t know.',
    vi: 'Chưa tính trong các số tiền ở đây: tờ khai của kỳ {period} đã có thuế GTGT ít hơn Pacioli {part}, vì lý do Pacioli không biết.',
    pl: 'Nie ma tego w kwotach tutaj: już deklaracja za {period} miała o {part} VAT mniej niż Pacioli, z powodu, którego Pacioli nie zna.',
  },
  partAloneLess: {
    en: 'The return filed last for {period} has {part} less VAT than Pacioli, for a reason it doesn’t know. The first one was off the same way already.',
    vi: 'Tờ khai nộp gần nhất của kỳ {period} có thuế GTGT ít hơn Pacioli {part}, vì lý do Pacioli không biết. Tờ khai lần đầu cũng đã lệch theo hướng đó.',
    pl: 'Ostatnio złożona deklaracja za {period} ma o {part} VAT mniej niż Pacioli, z powodu, którego Pacioli nie zna. Już pierwsza różniła się w tę samą stronę.',
  },
  other: {
    en: 'Pacioli’s return for {period} reads otherwise than when the filed one was recorded, by {other} of VAT that no document entered since explains, such as after an update, a changed setting or an answer given since. That alone is no reason to correct a filed return: ask your accountant which is right.',
    vi: 'Tờ khai của Pacioli cho kỳ {period} khác với lúc ghi nhận tờ khai đã nộp, chênh {other} thuế GTGT mà không chứng từ nào ghi sau đó giải thích được, chẳng hạn do cập nhật phần mềm, đổi cài đặt hoặc một câu trả lời được lưu sau đó. Riêng điều này chưa phải lý do để khai bổ sung: hãy hỏi kế toán số nào đúng.',
    pl: 'Deklaracja z Pacioli za {period} wygląda inaczej niż przy zapisie złożonej, o {other} VAT, czego nie wyjaśnia żaden dokument wprowadzony od tego czasu, na przykład po aktualizacji, zmianie ustawienia lub odpowiedzi zapisanej później. Samo to nie jest powodem do korekty: zapytaj księgowego, która kwota jest właściwa.',
  },
  lines: {
    en: 'The return for {period} reads otherwise on {lines} since it was recorded as filed, with the same VAT. Ask your accountant whether it needs a supplementary return.',
    vi: 'Từ khi ghi nhận tờ khai đã nộp, tờ khai kỳ {period} đã khác ở chỉ tiêu {lines}, nhưng số thuế GTGT không đổi. Hãy hỏi kế toán xem có cần khai bổ sung không.',
    pl: 'Od zapisania złożonej deklaracji deklaracja za {period} różni się w polach {lines}, przy tym samym VAT. Zapytaj księgowego, czy potrzebna jest korekta.',
  },
  unread: {
    en: 'Something was entered for {period} after its return was filed, and Pacioli can’t work out that return now. Open the return for {period} to see why.',
    vi: 'Có chứng từ được ghi cho kỳ {period} sau khi nộp tờ khai, và hiện Pacioli không lập được tờ khai đó. Hãy mở tờ khai kỳ {period} để xem lý do.',
    pl: 'Po złożeniu deklaracji za {period} coś wprowadzono w tym okresie, a Pacioli nie może teraz sporządzić tej deklaracji. Otwórz deklarację za {period}, aby zobaczyć dlaczego.',
  },
  asFiled: {
    en: 'Filed for {period}: [40] {v40}, [43] {v43}. Pacioli’s own return had [40] {own40}, [43] {own43} when that was recorded.',
    vi: 'Đã nộp cho kỳ {period}: chỉ tiêu [40] {v40}, [43] {v43}. Lúc ghi nhận, tờ khai của Pacioli có chỉ tiêu [40] {own40}, [43] {own43}.',
    pl: 'Złożono za {period}: pole [40] {v40}, pole [43] {v43}. Przy zapisie deklaracja z Pacioli miała w polu [40] {own40}, w polu [43] {own43}.',
  },
  byImports: {
    en: 'The difference is the {imports} of VAT paid at customs in the filed [24a].',
    vi: 'Chênh lệch chính là {imports} thuế GTGT khâu nhập khẩu ở chỉ tiêu [24a] đã nộp.',
    pl: 'Różnica to {imports} VAT zapłaconego przy imporcie w złożonym polu [24a].',
  },
  partImports: {
    en: 'The filed [24a] has {imports} of VAT paid at customs. That doesn’t explain all of it.',
    vi: 'Chỉ tiêu [24a] đã nộp có {imports} thuế GTGT khâu nhập khẩu. Khoản này không giải thích hết chênh lệch.',
    pl: 'Złożone pole [24a] ma {imports} VAT zapłaconego przy imporcie. To nie wyjaśnia wszystkiego.',
  },
  importsDiffer: {
    en: 'Of VAT paid at customs, the filed [24a] has {filed}, and Pacioli’s own return had {own}.',
    vi: 'Về thuế GTGT khâu nhập khẩu, chỉ tiêu [24a] đã nộp là {filed}, còn tờ khai của Pacioli có {own}.',
    pl: 'VAT zapłacony przy imporcie: złożone pole [24a] ma {filed}, a deklaracja z Pacioli miała {own}.',
  },
  thatIsAll: {
    en: 'That is the whole difference.',
    vi: 'Đó là toàn bộ chênh lệch.',
    pl: 'To cała różnica.',
  },
  notAll: {
    en: 'That doesn’t explain all of it.',
    vi: 'Khoản này không giải thích hết chênh lệch.',
    pl: 'To nie wyjaśnia wszystkiego.',
  },
  lessBeyond: {
    en: 'Apart from that, {rest} less VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the record needs correcting.',
    vi: 'Ngoài khoản đó, số thuế đã khai ít hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số thì cần sửa lại bản ghi.',
    pl: 'Poza tym złożono o {rest} mniej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, zapis trzeba poprawić.',
  },
  moreBeyond: {
    en: 'Apart from that, {rest} more VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the record needs correcting.',
    vi: 'Ngoài khoản đó, số thuế đã khai nhiều hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số thì cần sửa lại bản ghi.',
    pl: 'Poza tym złożono o {rest} więcej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, zapis trzeba poprawić.',
  },
  named: {
    en: 'The difference is the {vat} of VAT on sales on {accounts}, which Pacioli named and didn’t count when that was recorded. So nothing is missing.',
    vi: 'Chênh lệch chính là {vat} thuế GTGT đầu ra trên tài khoản {accounts}, khoản mà lúc ghi nhận Pacioli đã nêu nhưng không tính. Vậy không thiếu khoản nào.',
    pl: 'Różnica to {vat} VAT od sprzedaży na koncie {accounts}, który Pacioli przy zapisie wskazało, ale go nie liczyło. Niczego więc nie brakuje.',
  },
  namedNotes: {
    en: 'What is left of the difference is the {vat} of VAT that credit notes take back on {accounts}, which Pacioli named and didn’t count when that was recorded. So nothing is missing.',
    vi: 'Phần chênh lệch còn lại chính là {vat} thuế GTGT giảm theo các hóa đơn điều chỉnh giảm trên tài khoản {accounts}, khoản mà lúc ghi nhận Pacioli đã nêu nhưng không tính. Vậy không thiếu khoản nào.',
    pl: 'Pozostała różnica to {vat} VAT z korekt sprzedaży na koncie {accounts}, który Pacioli przy zapisie wskazało, ale go nie liczyło. Niczego więc nie brakuje.',
  },
  namedBeyond: {
    en: 'The rest is the {vat} of VAT on sales on {accounts}, which Pacioli named and didn’t count when that was recorded. So nothing is missing.',
    vi: 'Phần còn lại chính là {vat} thuế GTGT đầu ra trên tài khoản {accounts}, khoản mà lúc ghi nhận Pacioli đã nêu nhưng không tính. Vậy không thiếu khoản nào.',
    pl: 'Reszta to {vat} VAT od sprzedaży na koncie {accounts}, który Pacioli przy zapisie wskazało, ale go nie liczyło. Niczego więc nie brakuje.',
  },
  countedNow: {
    en: 'Since the update, this return counts {vat} of VAT on sales on accounts below 33311, which older versions of Pacioli left out. Did you file it before the update? Then record it as you filed it. Not filed yet? File it with this VAT.',
    vi: 'Từ lần cập nhật, tờ khai này tính cả {vat} thuế GTGT đầu ra trên các tài khoản cấp dưới của 33311, khoản mà các phiên bản Pacioli cũ bỏ ra ngoài. Bạn đã nộp tờ khai này trước khi cập nhật? Vậy hãy ghi nhận đúng như đã nộp. Chưa nộp? Hãy nộp tờ khai có khoản thuế này.',
    pl: 'Od aktualizacji ta deklaracja liczy {vat} VAT od sprzedaży na kontach poniżej 33311, który starsze wersje Pacioli pomijały. Złożono ją przed aktualizacją? Zapisz ją tak, jak została złożona. Jeszcze nie złożono? Złóż ją z tym VAT.',
  },
  countedBefore: {
    en: 'Since the update, the return for {period} counts {vat} of VAT on sales on accounts below 33311, which older versions of Pacioli left out, and [22] here goes by it. Did you file it before the update? Then record it as you filed it: its [43] is [22] here.',
    vi: 'Từ lần cập nhật, tờ khai kỳ {period} tính cả {vat} thuế GTGT đầu ra trên các tài khoản cấp dưới của 33311, khoản mà các phiên bản Pacioli cũ bỏ ra ngoài, và chỉ tiêu [22] ở đây tính theo đó. Bạn đã nộp tờ khai đó trước khi cập nhật? Vậy hãy ghi nhận đúng như đã nộp: chỉ tiêu [43] của tờ khai đó là chỉ tiêu [22] ở đây.',
    pl: 'Od aktualizacji deklaracja za {period} liczy {vat} VAT od sprzedaży na kontach poniżej 33311, który starsze wersje Pacioli pomijały, i od niej zależy tutaj pole [22]. Złożono ją przed aktualizacją? Zapisz ją tak, jak została złożona: jej pole [43] to tutaj pole [22].',
  },
  // Issue 465.
  billsCompare: {
    en: 'Compare these bills with the supplier’s invoice and what you’ve already declared. Ask your accountant what, if anything, still needs reporting.',
    vi: 'Hãy đối chiếu các hóa đơn này với hóa đơn của nhà cung cấp và phần bạn đã kê khai. Hãy hỏi kế toán xem còn gì phải khai báo không.',
    pl: 'Porównaj te faktury z fakturą dostawcy i z tym, co już zadeklarowano. Zapytaj księgowego, czy trzeba jeszcze coś wykazać.',
  },
  lessFiled: {
    en: 'So {rest} less VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the record needs correcting.',
    vi: 'Như vậy số thuế đã khai ít hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số thì cần sửa lại bản ghi.',
    pl: 'Złożono więc o {rest} mniej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, zapis trzeba poprawić.',
  },
  moreFiled: {
    en: 'So {rest} more VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the record needs correcting.',
    vi: 'Như vậy số thuế đã khai nhiều hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số thì cần sửa lại bản ghi.',
    pl: 'Złożono więc o {rest} więcej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, zapis trzeba poprawić.',
  },
  inCredit: {
    en: 'For {amount} of this, no tax is missing and none was paid too much: it is in the credit only. The return for {later} took [22] from the books, not from this return’s [43]. So don’t put it into [37] or [38]. This return still has another credit than the books: ask your accountant whether to correct it.',
    vi: 'Trong đó, {amount} không làm thiếu hay thừa tiền thuế, vì chỉ nằm ở số thuế còn được khấu trừ. Tờ khai kỳ {later} lấy chỉ tiêu [22] theo sổ sách, không theo chỉ tiêu [43] của tờ khai này. Vì vậy đừng ghi số này vào chỉ tiêu [37] hay [38]. Số thuế còn được khấu trừ trên tờ khai này vẫn khác sổ sách: hãy hỏi kế toán xem có cần khai bổ sung không.',
    pl: 'Dla {amount} z tego nie brakuje podatku ani nie zapłacono go za dużo: ta kwota jest tylko w nadwyżce. W deklaracji za {later} pole [22] pochodzi z ksiąg, a nie z pola [43] tej deklaracji. Nie wpisuj więc tej kwoty w pole [37] ani [38]. Nadwyżka w tej deklaracji nadal różni się od ksiąg: zapytaj księgowego, czy ją skorygować.',
  },
  inCreditSame: {
    en: 'The return for {later} differs from the books by {amount} too. If its [22] was {credit}, it is the same difference: correct it once.',
    vi: 'Tờ khai kỳ {later} cũng chênh lệch {amount} so với sổ sách. Nếu chỉ tiêu [22] của tờ khai đó là {credit} thì đó là cùng một chênh lệch: chỉ sửa một lần.',
    pl: 'Deklaracja za {later} też różni się od ksiąg o {amount}. Jeśli jej pole [22] wynosiło {credit}, to jest ta sama różnica: skoryguj ją raz.',
  },
};

export interface FiledIssue {
  code:
    | 'FILED_RECORD_LEFT_OUT'
    | 'FILED_43_NOT_USED'
    | 'FILED_22_NOT_BOOKS'
    | 'FILED_RETURN_MISSING'
    | 'FILED_SUPPLEMENTARY'
    | 'FILED_LATER'
    | 'FILED_HIGHER'
    | 'FILED_COUNTED_FOR'
    | 'FILED_DIFFERS'
    | 'FILED_22_NOT_CARRIED'
    | 'SALES_VAT_MAYBE_NOT_FILED'
    | 'SALES_VAT_COUNTED_SINCE';
  say: Said[];
  message: string;
  [more: string]: unknown;
}

/**
 * Issue 444: the difference that is left for a period as a whole. A return in
 * credit has more or less of that, not VAT to pay.
 */
const lateLeft = (by: {
  isLess: boolean;
  isCredit: boolean;
  hasLater: boolean;
}): Words => {
  const { isLess, isCredit, hasLater } = by;
  const more = isCredit ? isLess : !isLess;
  const later = (en: string, vi: string, pl: string) =>
    hasLater ? { en, vi, pl } : { en: '', vi: '', pl: '' };
  const its = later(
    ', with what later returns have for it in [37] and [38],',
    ', cùng với phần của kỳ này trong chỉ tiêu [37] và [38] của các tờ khai sau,',
    ', razem z tym, co mają za ten okres pola [37] i [38] późniejszych deklaracji,'
  );
  return {
    en: `The last return recorded for {period}${its.en} has {amount} ${
      more ? 'more' : 'less'
    } ${
      isCredit ? 'credit' : 'VAT to pay'
    } than the books. Compare it with the lists of sales and purchases before you file anything, and show your accountant the difference.`,
    vi: `Tờ khai cuối cùng đã ghi nhận của kỳ {period}${its.vi} có số thuế ${
      isCredit ? 'còn được khấu trừ' : 'phải nộp'
    } ${
      more ? 'nhiều' : 'ít'
    } hơn sổ kế toán {amount}. Hãy đối chiếu với bảng kê bán ra và bảng kê mua vào trước khi nộp bất cứ tờ khai nào, và đưa phần chênh lệch cho kế toán xem.`,
    pl: `Ostatnia zapisana deklaracja za {period}${its.pl} ma ${
      isCredit ? 'nadwyżkę' : 'VAT do zapłaty'
    } o {amount} ${
      more
        ? isCredit
          ? 'większą'
          : 'większy'
        : isCredit
        ? 'mniejszą'
        : 'mniejszy'
    } niż w księgach. Zanim cokolwiek złożysz, porównaj ją z ewidencjami sprzedaży i zakupów i pokaż różnicę księgowemu.`,
  };
};

const said = (
  words: Words,
  names: Record<string, string>,
  amounts: Record<string, Units> = {}
): Said => ({
  words,
  names,
  amounts: Object.fromEntries(
    Object.entries(amounts).map(([k, x]) => [k, money(x)])
  ),
});
/** Issue 455: the sentence names this for a line; no amount: not decided. */
const on = (
  one: Said,
  line: NamedLine,
  period?: string,
  amount?: Units
): Said => ({
  ...one,
  on: {
    line,
    ...(period ? { period } : {}),
    ...(amount === undefined ? {} : { amount: money(amount) }),
  },
});
const issue = (
  code: FiledIssue['code'],
  say: Said[],
  more: Record<string, unknown> = {}
): FiledIssue => ({ code, ...more, say, message: saidInEnglish(say) });

export const leftOutIssues = (leftOut: FiledReturns['leftOut']): FiledIssue[] =>
  leftOut.length
    ? [
        issue(
          'FILED_RECORD_LEFT_OUT',
          leftOut.map(({ period, why }) => said(W[why], { period })),
          { periods: leftOut }
        ),
      ]
    : [];

/** The same where a filed return has more on that line than it was told. */
const H: Record<string, Words> = {
  favour: {
    en: 'Entered after the return for {period} was filed: {amount} less VAT to pay for that period.',
    vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó giảm {amount}.',
    pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {amount} mniej VAT do zapłaty za ten okres.',
  },
  against: {
    en: 'Entered after the return for {period} was filed: {amount} more VAT to pay for that period.',
    vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó tăng {amount}.',
    pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {amount} więcej VAT do zapłaty za ten okres.',
  },
  askFavour: {
    en: 'Entered for {period} after the return for {record} was recorded: {amount} less VAT to pay. No return is recorded for {period}: if the one you filed then has it, it is on a return already.',
    vi: 'Được ghi cho kỳ {period} sau khi ghi nhận tờ khai kỳ {record}: thuế GTGT phải nộp giảm {amount}. Chưa ghi nhận tờ khai nào của kỳ {period}: nếu tờ khai đã nộp khi đó có khoản này thì khoản này đã có trên tờ khai rồi.',
    pl: 'Wprowadzono za {period} po zapisaniu deklaracji za {record}: o {amount} mniej VAT do zapłaty. Za {period} nie zapisano żadnej deklaracji: jeśli ma to deklaracja złożona wtedy, jest to już w deklaracji.',
  },
  askAgainst: {
    en: 'Entered for {period} after the return for {record} was recorded: {amount} more VAT to pay. No return is recorded for {period}: if the one you filed then has it, it is on a return already.',
    vi: 'Được ghi cho kỳ {period} sau khi ghi nhận tờ khai kỳ {record}: thuế GTGT phải nộp tăng {amount}. Chưa ghi nhận tờ khai nào của kỳ {period}: nếu tờ khai đã nộp khi đó có khoản này thì khoản này đã có trên tờ khai rồi.',
    pl: 'Wprowadzono za {period} po zapisaniu deklaracji za {record}: o {amount} więcej VAT do zapłaty. Za {period} nie zapisano żadnej deklaracji: jeśli ma to deklaracja złożona wtedy, jest to już w deklaracji.',
  },
  raised: {
    en: 'The supplementary return for {period} raised the credit in [43] by {amount}. This is a preview.',
    vi: 'Tờ khai bổ sung của kỳ {period} làm tăng số thuế chuyển kỳ sau ở chỉ tiêu [43] thêm {amount}. Đây là bản xem trước.',
    pl: 'Korekta za {period} podniosła nadwyżkę w polu [43] o {amount}. To podgląd.',
  },
  lowered: {
    en: 'The supplementary return for {period} lowered the credit in [43] by {amount}. This is a preview.',
    vi: 'Tờ khai bổ sung của kỳ {period} làm giảm số thuế chuyển kỳ sau ở chỉ tiêu [43] đi {amount}. Đây là bản xem trước.',
    pl: 'Korekta za {period} obniżyła nadwyżkę w polu [43] o {amount}. To podgląd.',
  },
  booksTooLow: {
    en: '[22] of the return filed for {record} came from the books. By the return recorded for {period} after that, it was {amount} too low. This is a preview.',
    vi: 'Chỉ tiêu [22] của tờ khai đã nộp kỳ {record} lấy theo sổ sách. Theo tờ khai kỳ {period} được ghi nhận sau đó, số này thiếu {amount}. Đây là bản xem trước.',
    pl: 'Pole [22] deklaracji złożonej za {record} pochodziło z ksiąg. Według deklaracji za {period} zapisanej później było o {amount} za niskie. To podgląd.',
  },
  booksTooHigh: {
    en: '[22] of the return filed for {record} came from the books. By the return recorded for {period} after that, it was {amount} too high. This is a preview.',
    vi: 'Chỉ tiêu [22] của tờ khai đã nộp kỳ {record} lấy theo sổ sách. Theo tờ khai kỳ {period} được ghi nhận sau đó, số này thừa {amount}. Đây là bản xem trước.',
    pl: 'Pole [22] deklaracji złożonej za {record} pochodziło z ksiąg. Według deklaracji za {period} zapisanej później było o {amount} za wysokie. To podgląd.',
  },
  goneFrom37: {
    en: '[37] of the return filed for {record} has {amount} for {period} that the books don’t have any more.',
    vi: 'Chỉ tiêu [37] của tờ khai đã nộp kỳ {record} có {amount} của kỳ {period} mà sổ sách không còn nữa.',
    pl: 'Pole [37] deklaracji złożonej za {record} ma {amount} za {period}, czego w księgach już nie ma.',
  },
  twice37: {
    en: '{amount} for {period} was given back twice: in [37] of the return filed for {record}, and in the return recorded for {period} after that.',
    vi: '{amount} của kỳ {period} đã bị điều chỉnh giảm hai lần: ở chỉ tiêu [37] của tờ khai đã nộp kỳ {record}, và trong tờ khai kỳ {period} được ghi nhận sau đó.',
    pl: '{amount} za {period} oddano dwa razy: w polu [37] deklaracji złożonej za {record} i w deklaracji za {period} zapisanej później.',
  },
};

/** The documents of a cause; empty where one has none, or can't be told. */
function documentsOf(x: FiledLater, c: Cause): string {
  const its = x.items.filter((i) => i.way === c.way);
  if (x.causes.some((o) => o !== c && o.way === c.way)) return '';
  return its.some((i) => isNoDocument(i.of))
    ? ''
    : its.map((i) => nameOf(i.of)).join(', ');
}
/**
 * The recorded [40] and [43] are Pacioli's own without a document that the
 * owner says is on that return: then it isn't there.
 */
export function speaksAgainst(period: string, places: HeldPlace[]) {
  return places.map(({ of, way, vat, at }) => {
    const say = [
      said(W.notThere, { period, document: nameOf(of) }),
      said(way === 'against' ? W.change37 : W.change38, {}),
    ];
    return { of, way, vat, at, say, message: saidInEnglish(say) };
  });
}
/** `PINV-0001` of `PurchaseInvoice/PINV-0001`. */
const nameOf = (of: string) => of.slice(of.indexOf('/') + 1);

/** What the amount is, and then what a filed return can have of it already. */
function causeWithHigh(x: FiledLater, c: Cause, high: High): Said[] {
  const { period } = x;
  const { amount } = c;
  const record = c.record ?? '';
  const up = c.way === 'favour';
  const then = up ? 'then38' : 'then37';
  const documents = documentsOf(x, c);
  switch (c.kind) {
    case 'both':
      return [...bothSaid(x, c), ...highSaid(high, 'thenAsk')];
    case 'rest':
      return [
        ...withSettled(
          restSaid(c.way, {
            period: record,
            all: c.all ?? ZERO,
            had: c.had ?? ZERO,
            open: amount,
          }),
          c
        ),
        ...highSaid(high, up ? then : 'thenAsk', '', documents),
        ...(up ? [said(NOT_DEDUCTIBLE, {})] : []),
      ];
    case 'gone':
    case 'twice': {
      const by =
        c.kind === 'gone'
          ? [H.goneFrom37, W.goneFrom38]
          : [H.twice37, W.twice38];
      const credit = (c.credit ?? ZERO) >= amount;
      return [
        said(up ? by[0] : by[1], { period, record }, { amount }),
        ...highSaid(
          high,
          up ? then : credit ? 'thenCredit' : 'thenTooLow',
          record,
          documents
        ),
      ];
    }
    case 'supplementary':
      return [
        c.record
          ? said(
              up ? H.booksTooLow : H.booksTooHigh,
              { period, record },
              { amount }
            )
          : said(up ? H.raised : H.lowered, { period }, { amount }),
        ...highSaid(high, then, '', documents),
      ];
    case 'entered':
      return x.unrecorded
        ? [
            said(
              up ? H.askFavour : H.askAgainst,
              { period, record: x.unrecorded },
              { amount }
            ),
            ...highSaid(high, up ? then : 'thenOwn', period, documents),
          ]
        : [
            said(byReturn(H[c.way], x), { period }, { amount }),
            ...highSaid(
              high,
              up ? then : x.v43.last >= amount ? 'thenCredit' : 'thenTooLow',
              period,
              documents
            ),
          ];
  }
}

/** One document on two returns, and what is wrong with the later one. */
function bothSaid(x: FiledLater, c: Cause): Said[] {
  const record = c.record ?? '';
  const names = {
    period: x.period,
    document: nameOf(c.document ?? ''),
    first: c.first ?? '',
    record,
  };
  const { amount } = c;
  return c.way === 'favour'
    ? [
        said(W.both37, names, { amount }),
        said(W.lookAtBoth, {}),
        said(W.both37Then, {}),
      ]
    : [
        said(W.both38, names, { amount }),
        said(W.lookAtBoth, {}),
        c.credit === undefined
          ? said(W.recordUnknown, {})
          : said(c.credit >= amount ? W.recordCredit : W.recordTooLow, {
              record,
            }),
      ];
}

/**
 * What was named, less what was filed of it, is more than what is left where
 * the owner said that some is on another return: then that is said as well.
 */
function withSettled([first, ...more]: Said[], c: Cause) {
  const gap = (c.all ?? ZERO) - (c.had ?? ZERO) - c.amount;
  const settled = least(gap, c.elsewhere ?? ZERO);
  if (settled <= ZERO) return [first, ...more];
  const add = c.way === 'favour' ? W.settled38 : W.settled37;
  // Right after the first sentence, which has the two amounts.
  const into = (lang: 'en' | 'vi' | 'pl') =>
    first.words[lang].replace('. ', `. ${add[lang]} `);
  const one: Said = {
    ...first,
    words: { en: into('en'), vi: into('vi'), pl: into('pl') },
    amounts: { ...first.amounts, settled: money(settled) },
  };
  return [one, ...more];
}

/** Issue 454: "entered after" is untrue where nothing was entered. */
const ENTERED: Words = {
  en: 'Entered after the return for {period} was filed: ',
  vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: ',
  pl: 'Wprowadzono po złożeniu deklaracji za {period}: ',
};
/** After it comes what is to be put right. */
const BY_RETURN: Record<NonNullable<FiledLater['byReturn']>, Words> = {
  changed: {
    en: 'The supplementary return for {period} is further from the books than the first one was. To put right what that added: ',
    vi: 'Tờ khai bổ sung của kỳ {period} lệch so với sổ sách nhiều hơn tờ khai lần đầu. Để điều chỉnh phần lệch thêm này: ',
    pl: 'Korekta za {period} odbiega od ksiąg bardziej niż pierwsza deklaracja. Aby wyrównać to, co doszło: ',
  },
  has: {
    en: 'The supplementary return for {period} doesn’t agree with the books. To put that right: ',
    vi: 'Tờ khai bổ sung của kỳ {period} không khớp với sổ sách. Để điều chỉnh: ',
    pl: 'Korekta za {period} nie zgadza się z księgami. Aby to poprawić: ',
  },
  both: {
    en: 'For {period}, from what was entered since and from the supplementary return: ',
    vi: 'Kỳ {period}, do các chứng từ ghi sổ sau đó và do tờ khai bổ sung: ',
    pl: 'Za {period}, z dokumentów wprowadzonych później i z korekty: ',
  },
};
function byReturn(words: Words, { byReturn: how }: FiledLater): Words {
  if (!how) return words;
  const by = BY_RETURN[how];
  const its = (lang: 'en' | 'vi' | 'pl') =>
    words[lang].replace(ENTERED[lang], by[lang]);
  return { en: its('en'), vi: its('vi'), pl: its('pl') };
}

/** Why an amount is named, in its own sentence. */
function causeSaid(x: FiledLater, c: Cause): Said[] {
  const say = causeWords(x, c);
  const line = causeLine(x, c);
  // Beside a higher figure its last sentence has the line, but for this one.
  if (!line || (c.high && c.kind !== 'both')) return say;
  const [first, ...more] = say;
  // Beside an open amount on the other line it can have been filed net.
  return c.high || c.net || x.unrecorded
    ? [on(first, line), ...more]
    : [on(first, line, x.period, c.amount), ...more];
}

/** The amount that a cause's sentence has for its line, if it has one. */
const namedBy = (x: FiledLater, c: Cause): Units =>
  c.high || c.net || x.unrecorded || !causeLine(x, c) ? ZERO : c.amount;

/**
 * The line of the return being made that its sentence speaks of. Too little
 * tax to pay goes on a supplementary return: then there is none.
 */
function causeLine(x: FiledLater, c: Cause): NamedLine | null {
  if (c.way === 'favour') return '38';
  switch (c.kind) {
    case 'entered':
      return !x.unrecorded && x.v43.last >= c.amount ? '37' : null;
    case 'gone':
    case 'twice':
    case 'both':
      return (c.credit ?? ZERO) >= c.amount ? '37' : null;
    default:
      return '37';
  }
}

function causeWords(x: FiledLater, c: Cause): Said[] {
  if (c.high) return causeWithHigh(x, c, c.high);
  const { period } = x;
  const { amount, way } = c;
  const record = c.record ?? '';
  const up = way === 'favour';
  switch (c.kind) {
    case 'both':
      return bothSaid(x, c);
    case 'rest':
      return withSettled(
        [
          said(
            REST[way],
            { period: record },
            { all: c.all ?? ZERO, had: c.had ?? ZERO, rest: amount }
          ),
        ],
        c
      );
    case 'gone':
    case 'twice': {
      const by =
        c.kind === 'gone'
          ? [W.goneFrom37, W.goneFrom38]
          : [W.twice37, W.twice38];
      const what = said(up ? by[0] : by[1], { period, record }, { amount });
      if (up) return [what];
      // Too much in its [38]: its credit was too high by it, or its tax too low.
      const credit = (c.credit ?? ZERO) >= amount;
      return [what, said(credit ? W.recordCredit : W.recordTooLow, { record })];
    }
    case 'supplementary':
      return [
        c.record
          ? said(
              up ? W.booksTooLow : W.booksTooHigh,
              { period, record },
              { amount }
            )
          : said(up ? W.raised : W.lowered, { period }, { amount }),
      ];
    case 'entered':
      return [
        x.unrecorded
          ? said(
              up ? W.askFavour : W.askAgainst,
              { period, record: x.unrecorded },
              { [way]: amount }
            )
          : said(
              byReturn(
                up
                  ? W.favour
                  : x.v43.last >= amount
                  ? W.tooMuchCredit
                  : W.against,
                x
              ),
              { period },
              { [way]: amount }
            ),
      ];
  }
}

/** For the agent: what can have an amount of a period already. */
const higherIn = (x: FiledLater) => {
  const all = x.causes.flatMap(({ high }) =>
    (high?.records ?? []).map((r) => ({
      line: high?.way === 'favour' ? '38' : '37',
      period: r.period,
      amount: money(r.amount),
    }))
  );
  const open = new Map(
    x.causes
      .flatMap(({ high, net }) => [...(high?.open ?? []), ...(net ?? [])])
      .map((o) => [`${o.line}/${o.period}`, { ...o, amount: money(o.amount) }])
  );
  const unanswered = open.size ? { unanswered: [...open.values()] } : {};
  if (!all.length && !open.size) return {};
  const askedOf = (way: 'favour' | 'against') => {
    const asked = x.causes.reduce(
      // What waits isn't in `favour`.
      (n, { high }) =>
        high?.way === way && !(way === 'favour' && high.open.length)
          ? n + high.fits
          : n,
      ZERO
    );
    return asked > ZERO ? { [`${way}High`]: money(asked) } : {};
  };
  return {
    ...(all.length ? { filedHigher: all } : {}),
    ...unanswered,
    ...askedOf('favour'),
    ...askedOf('against'),
  };
};

/**
 * A document entered late for a period before, for [38] (`favour`) or [37]:
 * what of it no filed return has, and the returns that it counts on.
 */
export const lateSaid = ({
  of,
  period,
  way,
  vat,
  left,
  on,
  none,
  beside,
  in22,
  asks,
}: LateItem) => ({
  of,
  period,
  way,
  vat: money(vat),
  left: money(left),
  on: on.map((x) => ({
    period: x.period,
    ...(x.at ? { at: x.at } : { line: lineOf(x.way) }),
    vat: money(x.vat),
  })),
  ...(none ? { none } : {}),
  ...(beside ? { beside } : {}),
  ...(asks ? { asks } : {}),
  ...(in22
    ? { in22: { shown: money(in22.shown), filed: money(in22.filed) } }
    : {}),
});

/** What is gone since a return was filed, for the same list. */
export const goneSaid = ({ of, period, way, vat, why }: GoneItem) => ({
  ...{ of, period, way, vat: money(vat), left: money(ZERO) },
  on: why === 'own' ? [{ period, line: lineOf(way), vat: money(vat) }] : [],
  gone: true as const,
});

/** For documents from before the change to deduction (lateBeforeChange.ts). */
export const BEFORE_CHANGE = {
  favour: {
    all: {
      en: '{vat} of this VAT is on bills for goods or services that came before {since}, while you were on the direct method: {documents}.',
      vi: 'Trong đó, {vat} thuế GTGT thuộc các hóa đơn của hàng hóa, dịch vụ nhận trước ngày {since}, khi bạn còn theo phương pháp trực tiếp: {documents}.',
      pl: '{vat} tego VAT jest na fakturach za towary lub usługi otrzymane przed {since}, gdy obowiązywała Cię metoda bezpośrednia: {documents}.',
    },
    some: {
      en: 'Some of this VAT is on bills for goods or services that came before {since}, while you were on the direct method: {documents}.',
      vi: 'Một phần số thuế này thuộc các hóa đơn của hàng hóa, dịch vụ nhận trước ngày {since}, khi bạn còn theo phương pháp trực tiếp: {documents}.',
      pl: 'Część tego VAT jest na fakturach za towary lub usługi otrzymane przed {since}, gdy obowiązywała Cię metoda bezpośrednia: {documents}.',
    },
    law: {
      en: 'As we read the law, it can’t be deducted on any return.',
      vi: 'Theo cách chúng tôi hiểu luật, số thuế này không được khấu trừ trên bất kỳ tờ khai nào.',
      pl: 'Tak jak rozumiemy przepisy, nie można go odliczyć w żadnej deklaracji.',
    },
  },
  against: {
    all: {
      en: '{vat} of this VAT is on sales delivered before {since}, while you were on the direct method: {documents}.',
      vi: 'Trong đó, {vat} thuế GTGT thuộc các hóa đơn bán hàng đã giao trước ngày {since}, khi bạn còn theo phương pháp trực tiếp: {documents}.',
      pl: '{vat} tego VAT jest na sprzedaży dostarczonej przed {since}, gdy obowiązywała Cię metoda bezpośrednia: {documents}.',
    },
    some: {
      en: 'Some of this VAT is on sales delivered before {since}, while you were on the direct method: {documents}.',
      vi: 'Một phần số thuế này thuộc các hóa đơn bán hàng đã giao trước ngày {since}, khi bạn còn theo phương pháp trực tiếp: {documents}.',
      pl: 'Część tego VAT jest na sprzedaży dostarczonej przed {since}, gdy obowiązywała Cię metoda bezpośrednia: {documents}.',
    },
    law: {
      en: 'As we read the law, these sales belong on your last 04/GTGT, by the percentage of revenue.',
      vi: 'Theo cách chúng tôi hiểu luật, chúng thuộc tờ khai 04/GTGT cuối cùng của bạn, tính theo tỷ lệ % trên doanh thu.',
      pl: 'Tak jak rozumiemy przepisy, należy ona do Twojej ostatniej deklaracji 04/GTGT, według procentu od przychodu.',
    },
  },
  onLine: {
    en: 'Ask your accountant before you put it in [{line}].',
    vi: 'Hãy hỏi kế toán trước khi ghi vào [{line}].',
    pl: 'Zapytaj księgowego, zanim wpiszesz go w [{line}].',
  },
  onNone: {
    en: 'Ask your accountant before you declare it.',
    vi: 'Hãy hỏi kế toán trước khi kê khai số thuế này.',
    pl: 'Zapytaj księgowego, zanim go zadeklarujesz.',
  },
  /** With the page's own words for that answer (`vatFiled.place.cannot`). */
  twoSteps: {
    en: 'If they say that it can’t be deducted, two things are to do: choose “Its VAT can’t be deducted” for these bills on the VAT return page, and ask them where it goes in the books.',
    vi: 'Nếu kế toán cho biết số thuế này không được khấu trừ, cần làm hai việc: chọn “Thuế GTGT này không được khấu trừ” cho các hóa đơn này trên trang tờ khai thuế GTGT, và hỏi kế toán hạch toán số thuế này vào đâu.',
    pl: 'Jeśli powie, że nie można go odliczyć, trzeba zrobić dwie rzeczy: wybrać „Tego VAT nie można odliczyć” przy tych fakturach na stronie deklaracji VAT i zapytać, gdzie ująć go w księgach.',
  },
  /** The month's own page doesn't list the bills, and the next open one does. */
  twoStepsOn: {
    en: 'If they say that it can’t be deducted, two things are to do: choose “Its VAT can’t be deducted” for these bills on the page of the VAT return for {next}, and ask them where it goes in the books.',
    vi: 'Nếu kế toán cho biết số thuế này không được khấu trừ, cần làm hai việc: chọn “Thuế GTGT này không được khấu trừ” cho các hóa đơn này trên trang tờ khai thuế GTGT kỳ {next}, và hỏi kế toán hạch toán số thuế này vào đâu.',
    pl: 'Jeśli powie, że nie można go odliczyć, trzeba zrobić dwie rzeczy: wybrać „Tego VAT nie można odliczyć” przy tych fakturach na stronie deklaracji VAT za {next} i zapytać, gdzie ująć go w księgach.',
  },
  /** By itself: an owner's page leaves out sentences with account numbers. */
  on1331: {
    en: 'If an entry has taken it off 1331 already, only the first of the two is left to do.',
    vi: 'Nếu đã có bút toán đưa số thuế này ra khỏi tài khoản 1331, bạn chỉ còn phải làm việc thứ nhất.',
    pl: 'Jeśli zapis zdjął go już z konta 1331, zostaje tylko pierwsza z nich.',
  },
  whichReturn: {
    en: 'Ask your accountant soon which return is to be corrected: the one for {period}, or your last 04/GTGT. Change nothing yourself before that: these invoices have VAT on them, and your customers can deduct it.',
    vi: 'Hãy sớm hỏi kế toán cần khai bổ sung tờ khai nào: tờ khai kỳ {period} hay tờ khai 04/GTGT cuối cùng của bạn. Trước đó đừng tự thay đổi gì: các hóa đơn này có ghi thuế GTGT và khách hàng của bạn có thể khấu trừ số thuế đó.',
    pl: 'Zapytaj wkrótce księgowego, którą deklarację trzeba skorygować: tę za {period} czy Twoją ostatnią 04/GTGT. Do tego czasu nic sam(a) nie zmieniaj: na tych fakturach jest VAT, a Twoi klienci mogą go odliczyć.',
  },
};
function beforeChangeSaid(
  { way, since, documents, vat, asksOn }: LateBeforeChange,
  period: string,
  /** The line that the sentence before it names, if it names one. */
  line: NamedLine | null
): Said[] {
  const words = BEFORE_CHANGE[way];
  return [
    said(
      vat === undefined ? words.some : words.all,
      { since, documents: documents.join(', ') },
      vat === undefined ? {} : { vat }
    ),
    said(words.law, {}),
    // Left out until the answer, a bill does no harm; a sale does.
    ...(way === 'against'
      ? [said(BEFORE_CHANGE.whichReturn, { period })]
      : [
          line
            ? said(BEFORE_CHANGE.onLine, { line })
            : said(BEFORE_CHANGE.onNone, {}),
          asksOn
            ? said(BEFORE_CHANGE.twoStepsOn, { next: asksOn })
            : said(BEFORE_CHANGE.twoSteps, {}),
          said(BEFORE_CHANGE.on1331, {}),
        ]),
  ];
}

/** Right after "correct the record" it has to say that it is the other case. */
function ifNot(words: Words, before: unknown[]): Words {
  if (before.length > 1) return words;
  const small = (x: string) => x[0].toLowerCase() + x.slice(1);
  return {
    en: `If not, ${small(words.en)}`,
    vi: `Nếu không, ${small(words.vi)}`,
    pl: `Jeśli nie, ${small(words.pl)}`,
  };
}

/** And after the owner's answer there is no other case. */
const noIf = ({ en, vi, pl }: Words): Words => {
  const big = (x: string) => x[0].toUpperCase() + x.slice(1);
  return {
    en: big(en.replace(/^If not, /, '')),
    vi: big(vi.replace(/^Nếu không(?: phải vậy)?(?: thì)?,? /, '')),
    pl: big(pl.replace(/^Jeśli nie, /, '')),
  };
};

/**
 * Issue 454: what is left of a month in all; not said where a paper in it is
 * from before the change to deduction (issue 336): as we read the law that one
 * doesn't count, and without it the total can be the other way round.
 */
const leftSaid = ({ part, beforeChange }: FiledLater): Units | undefined =>
  beforeChange?.length ? undefined : part?.left;

/** The least and the most that can be left, by whether such papers count. */
function leftBetween({ part, beforeChange = [] }: FiledLater): {
  low: Units;
  high: Units;
  isSure: boolean;
} {
  const all = part?.left ?? part?.amount ?? ZERO;
  const of = (way: Cause['way']) =>
    beforeChange.reduce(
      (n, b) => (b.way === way ? n + (b.vat ?? ZERO) : n),
      ZERO
    );
  return {
    low: all - of('favour'),
    high: all + of('against'),
    // Nor where a further return changed [43]: then there is no total at all.
    isSure:
      !beforeChange.length ||
      (part?.left !== undefined &&
        beforeChange.every((b) => b.vat !== undefined)),
  };
}

/**
 * Issue 444: the total goes first where an amount named for a document goes the
 * other way, or where nothing is left. Not while the owner is still asked.
 */
function isTotalFirst(x: FiledLater): boolean {
  const left = leftSaid(x);
  if (left === undefined || x.asks) return false;
  const ways = [...x.causes, ...(x.below ? [x.below] : [])].map((c) => c.way);
  return ways.some((way) => (way === 'favour' ? left <= ZERO : left >= ZERO));
}

/** Issue 454: what the first return was off by, and what is left with it. */
function partSaid(of: FiledLater, isAlone: boolean): Said[] {
  const { period, part } = of;
  if (!part) return [];
  const { amount, isKept, others } = part;
  const left = leftSaid(of);
  const { low, high, isSure } = leftBetween(of);
  const size = (n: Units) => (n < ZERO ? -n : n);
  const way = (n: Units) => (n > ZERO ? 'More' : n < ZERO ? 'Less' : 'None');
  const what = isAlone ? 'Alone' : isKept ? 'Kept' : 'First';
  return [
    {
      ...said(
        W[`${isTotalFirst(of) ? 'total' : 'part'}${what}${way(amount)}`],
        { period },
        { part: size(amount) }
      ),
      apart: true,
    },
    ...(!isAlone && part.left !== undefined && of.beforeChange?.length
      ? [said(W.leftDepends, { period, since: of.beforeChange[0].since })]
      : []),
    ...(isAlone || left === undefined || isTotalFirst(of)
      ? []
      : [
          said(
            W[`left${way(left)}`],
            { period },
            left === ZERO ? {} : { left: size(left) }
          ),
        ]),
    ...(others.length
      ? others.map(({ period: later, line, amount }) =>
          said(W.partOthers, { later, line: `[${line}]` }, { amount })
        )
      : []),
    // With less than what is left, the rest is still to be looked for.
    ...(!isSure ||
    [low, high].some(
      (n) => others.reduce((sum, x) => sum + x.amount, ZERO) < size(n)
    )
      ? [said(W.partCompare, {})]
      : []),
    ...(!isSure || low < ZERO ? [said(W.partInterest, {})] : []),
  ];
}

/**
 * Issue 465: what the bills of one VAT invoice come to is one amount, for or
 * against. The bills are named beside it, and nothing about which is for which
 * part: the books don't say that. No amount is to be declared by itself.
 */
function billsSaid({ period, bills = [] }: FiledLater): Said[] {
  if (!bills.length) return [];
  const say = bills.map(({ invoice, cancelled, entered, all }) => {
    const names: Record<string, string> = { invoice, period };
    const amounts: Record<string, Units> = {};
    const list = (its: typeof entered, key: string) => {
      its.forEach((x, k) => {
        names[`${key}${k}`] = x.name;
        amounts[`${key}Vat${k}`] = x.vat;
      });
      return (vat: string, and: string) => {
        const each = its.map(
          (_, k) => `{${key}${k}} (${vat.replace('#', `{${key}Vat${k}}`)})`
        );
        const last = each.pop()!;
        return each.length ? `${each.join(', ')} ${and} ${last}` : last;
      };
    };
    const gone = list(cancelled, 'gone');
    const now = list(entered, 'now');
    const vatOf = (its: typeof entered) =>
      its.reduce((n, x) => n + x.vat, ZERO);
    const net = vatOf(entered) - vatOf(cancelled);
    if (all) amounts.net = net < ZERO ? -net : net;
    const some = (its: typeof entered, one: string, more: string) =>
      its.length > 1 ? more : one;
    const bill = (its: typeof entered) => some(its, 'bill', 'bills');
    const faktura = (its: typeof entered) => some(its, 'fakturę', 'faktury');
    const en = `you cancelled ${bill(cancelled)} ${gone(
      '# of VAT',
      'and'
    )} and entered ${bill(entered)} ${now('# of VAT', 'and')}`;
    const vi = `bạn đã hủy hóa đơn mua ${gone(
      '# thuế GTGT',
      'và'
    )} và ghi hóa đơn mua ${now('# thuế GTGT', 'và')}`;
    const pl = `anulowano ${faktura(cancelled)} ${gone(
      '# VAT',
      'i'
    )} i wprowadzono ${faktura(entered)} ${now('# VAT', 'i')}`;
    return said(
      all
        ? {
            en: `For VAT invoice {invoice}, the {net} above is the net change in VAT recorded in Pacioli since the return for {period} was filed: ${en}.`,
            vi: `Với hóa đơn GTGT {invoice}, số {net} nêu trên là chênh lệch ròng của thuế GTGT đã ghi sổ trong Pacioli từ khi nộp tờ khai kỳ {period}: ${vi}.`,
            pl: `W przypadku faktury VAT {invoice} podana wyżej kwota {net} to zmiana netto VAT zapisanego w Pacioli od złożenia deklaracji za {period}: ${pl}.`,
          }
        : {
            en: `Since the return for {period} was filed, for VAT invoice {invoice} ${en}.`,
            vi: `Từ khi nộp tờ khai kỳ {period}, với hóa đơn GTGT {invoice}, ${vi}.`,
            pl: `Od złożenia deklaracji za {period} w przypadku faktury VAT {invoice} ${pl}.`,
          },
      names,
      amounts
    );
  });
  return [...say, said(W.billsCompare, {})];
}

/** What no filed return has, each period in its own sentences. */
export function laterIssues(later: FiledLater[]): FiledIssue[] {
  if (!later.length) return [];
  const say = later.flatMap((x): Said[] => {
    const { period } = x;
    if (x.unread) return [{ ...said(W.unread, { period }), apart: true }];
    const { below } = x;
    // Where a filed [37] can have it, the question comes first.
    const isOpen = x.causes.some((c) => c.high && c.way === below?.way);
    /** Said by itself: it was entered before, and counts since the update. */
    let apart = below && !isOpen ? below.left : ZERO;
    const causes = x.causes.flatMap((c) => {
      if (c.way !== below?.way || c.kind !== 'entered' || apart === ZERO)
        return [c];
      const its = apart < c.amount ? apart : c.amount;
      apart -= its;
      return its === c.amount ? [] : [{ ...c, amount: c.amount - its }];
    });
    // Issue 455: what is left of it there, another cause's sentence has too.
    const inBoth = least(
      apart,
      causes.reduce(
        (n, c) => (c.way === below?.way ? n + namedBy(x, c) : n),
        ZERO
      )
    );
    // Once for each way: after its last cause, or else beside what is below.
    const change = new Map((x.beforeChange ?? []).map((b) => [b.way, b]));
    const changeOf = (way: Cause['way'], line: NamedLine | null = null) => {
      const its = change.get(way);
      change.delete(way);
      return its ? beforeChangeSaid(its, period, line) : [];
    };
    const out = causes.flatMap((c, i) => {
      const [first, ...more] = causeSaid(x, c);
      if (c.net) more.push(...netSaid(c.net, documentsOf(x, c)));
      if (c.theirs) more.push(said(W.theirs, {}, { theirs: c.theirs }));
      if (!causes.slice(i + 1).some((o) => o.way === c.way)) {
        const its = causes.filter((o) => o.way === c.way);
        const named = its.find((o) => namedBy(x, o) > ZERO);
        more.push(...changeOf(c.way, named ? causeLine(x, named) : null));
      }
      return [{ ...first, apart: true as const }, ...more];
    });
    if (out.length && x.documents.length) {
      const names = said(W.documents, { documents: x.documents.join(', ') });
      // Beside one reason they are its own, else those of all of them.
      out.push(x.causes.length > 1 ? { ...names, apart: true } : names);
    }
    if (out.length) out.push(...billsSaid(x));
    if (below) {
      const isMixed = below.hasNote && below.hasSale;
      const its = [
        said(
          below.isTold
            ? below.way === 'against'
              ? W.belowTold
              : W.belowToldLess
            : below.way === 'against'
            ? isMixed
              ? W.belowMixed
              : W.below
            : isMixed
            ? W.belowLessMixed
            : W.belowLess,
          { period },
          { vat: below.vat }
        ),
      ];
      const { isTold } = below;
      const or = (words: Words) => (isTold ? noIf(words) : words);
      const first = (words: Words) => (isTold ? words : ifNot(words, its));
      if (!isOpen && below.toPay > ZERO)
        its.push(
          said(or(W.belowPay), { period }, { toPay: below.toPay }),
          ...(below.maybeLater ? [said(W.belowPaidLater, {})] : [])
        );
      if (!isOpen && below.in37 > ZERO) {
        const its37 = said(first(W.below37), { period }, { in37: below.in37 });
        const more = below.in37 - inBoth;
        its.push(more > ZERO ? on(its37, '37', period, more) : its37);
      }
      const { lessToPay, in38 } = below;
      if (!isOpen && lessToPay > ZERO)
        its.push(said(or(W.belowLessPay), { period }, { lessToPay }));
      if (!isOpen && in38 > ZERO) {
        const its38 = said(first(W.below38), { period }, { in38 });
        const more = in38 - inBoth;
        its.push(more > ZERO ? on(its38, '38', period, more) : its38);
      }
      if (!isOpen && below.hasNote) its.push(said(W.belowIfNote, {}, {}));
      const line = below.in37 > ZERO ? '37' : below.in38 > ZERO ? '38' : null;
      its.push(...changeOf(below.way, isOpen ? null : line));
      out.unshift({ ...its[0], apart: true }, ...its.slice(1));
    }
    if (x.asks) {
      const { vat, without, with: beside, open, of } = x.asks;
      const size = (n: Units) => (n < ZERO ? -n : n);
      out.unshift(
        {
          ...said(
            W.belowAsks,
            { period },
            { vat: size(vat), without: size(without), with: size(beside) }
          ),
          apart: true,
        },
        ...(open < of
          ? [said(W.belowOpen, { open: String(open), of: String(of) })]
          : [])
      );
    }
    out.push(...changeOf('favour'), ...changeOf('against'));
    if (x.noDong)
      out.push({
        ...said(W.noDong, { period, documents: x.noDong.join(', ') }),
        apart: true,
      });
    if (x.other !== ZERO)
      out.push({
        ...said(
          W.other,
          { period },
          { other: x.other > ZERO ? x.other : -x.other }
        ),
        apart: true,
      });
    const isTotal = !!out.length && isTotalFirst(x);
    out.push(...partSaid(x, !out.length));
    const left = leftSaid(x) ?? ZERO;
    if (isTotal)
      out.unshift(
        {
          ...(left === ZERO
            ? said(W.totalNone, { period })
            : left > ZERO
            ? said(W.totalMore, { period }, { left })
            : said(W.totalLess, { period }, { left: -left })),
          apart: true,
        },
        said(W.totalCheck, { period }),
        ...(x.causes.length ? [said(W.totalMayHave, {})] : [])
      );
    return out.length
      ? out
      : [
          {
            ...said(W.lines, {
              period,
              lines: x.lines.map((l) => `[${l}]`).join(', '),
            }),
            apart: true,
          },
        ];
  });
  const others = later.flatMap((x) => x.part?.others ?? []);
  const keys = others.map((x) => `${x.period} ${x.line}`);
  if (new Set(keys).size < keys.length)
    say.push({ ...said(W.partSame, {}), apart: true });
  return [
    issue('FILED_LATER', say, {
      periods: later.map((x) => ({
        period: x.period,
        favour: money(x.favour),
        against: money(x.against),
        ...(x.waiting > ZERO ? { waiting: money(x.waiting) } : {}),
        other: money(x.other),
        documents: x.documents,
        ...(x.beforeChange
          ? {
              beforeChange: x.beforeChange.map((b) => ({
                ...{ way: b.way, since: b.since, documents: b.documents },
                ...(b.vat === undefined ? {} : { vat: money(b.vat) }),
              })),
            }
          : {}),
        items: x.items.map(({ of, way, vat, left }) => ({
          of,
          way,
          vat: money(left),
          ...(vat === left ? {} : { all: money(vat) }),
        })),
        lines: x.lines,
        ...(x.below
          ? {
              below33311: {
                vat: money(x.below.vat),
                left: money(x.below.left),
                toPay: money(x.below.toPay),
                in37: money(x.below.in37),
                ...(x.below.way === 'favour'
                  ? {
                      lessToPay: money(x.below.lessToPay),
                      in38: money(x.below.in38),
                    }
                  : {}),
              },
            }
          : {}),
        ...(x.asks
          ? {
              asks33311: {
                vat: money(x.asks.vat),
                without: money(x.asks.without),
                with: money(x.asks.with),
                open: x.asks.open,
                of: x.asks.of,
              },
            }
          : {}),
        ...(x.part
          ? {
              notNamed: {
                difference: money(x.part.amount),
                ...(leftSaid(x) === undefined
                  ? {}
                  : { left: money(leftSaid(x)!) }),
                ...(x.part.others.length
                  ? {
                      others: x.part.others.map((o) => ({
                        ...o,
                        amount: money(o.amount),
                      })),
                    }
                  : {}),
              },
            }
          : {}),
        ...(x.unread ? { unread: true } : {}),
        ...(x.unrecorded ? { recordedAfter: x.unrecorded } : {}),
        ...(x.noDong ? { noDong: x.noDong } : {}),
        ...higherIn(x),
      })),
    }),
  ];
}

const HIGHER: Record<
  'beside' | 'can' | 'then37' | 'then38' | 'thenBoth' | 'changed' | 'part',
  Words
> = {
  beside: {
    en: '{line} of the return filed for {period} is {amount} higher than what Pacioli named for it, beside what is asked about above.',
    vi: 'Chỉ tiêu {line} của tờ khai đã nộp kỳ {period} cao hơn số Pacioli đã nêu {amount}, chưa kể khoản được hỏi ở trên.',
    pl: 'Pole {line} deklaracji złożonej za {period} jest o {amount} wyższe niż kwota, którą Pacioli dla niego podał, oprócz tego, o co pytamy wyżej.',
  },
  can: {
    en: 'If that was for something that isn’t in Pacioli, it can be right. If you enter that later, don’t file it a second time.',
    vi: 'Nếu đó là khoản chưa có trong Pacioli thì có thể đúng. Nếu sau này bạn ghi khoản đó vào sổ, đừng khai lại lần nữa.',
    pl: 'Jeśli chodziło o coś, czego nie ma w Pacioli, może to być prawidłowe. Jeśli wprowadzisz to później, nie wykazuj tego w deklaracji drugi raz.',
  },
  then37: {
    en: 'If you don’t know what it was for, ask your accountant: you may have paid too much. Don’t change the return being made for it by yourself.',
    vi: 'Nếu không rõ đó là khoản nào, hãy hỏi kế toán: có thể bạn đã nộp thừa. Đừng tự sửa tờ khai đang lập vì khoản này.',
    pl: 'Jeśli nie wiesz, o co chodziło, zapytaj księgowego: być może zapłacono za dużo. Nie zmieniaj z tego powodu samodzielnie sporządzanej deklaracji.',
  },
  then38: {
    en: 'If you don’t know what it was for, ask your accountant soon: that return may have been too low, and then it needs a supplementary return, with interest if tax was due. Don’t change the return being made for it by yourself.',
    vi: 'Nếu không rõ đó là khoản nào, hãy sớm hỏi kế toán: tờ khai đó có thể đã khai thiếu, khi đó cần khai bổ sung, kèm tiền chậm nộp nếu có thuế phải nộp. Đừng tự sửa tờ khai đang lập vì khoản này.',
    pl: 'Jeśli nie wiesz, o co chodziło, jak najszybciej zapytaj księgowego: tamta deklaracja mogła być za niska, a wtedy potrzebna jest korekta, z odsetkami, jeśli był podatek do zapłaty. Nie zmieniaj z tego powodu samodzielnie sporządzanej deklaracji.',
  },
  thenBoth: {
    en: 'If you don’t know what it was for, ask your accountant soon: that return may have been too high or too low. If it was too low, it needs a supplementary return, with interest if tax was due. Don’t change the return being made for it by yourself.',
    vi: 'Nếu không rõ đó là khoản nào, hãy sớm hỏi kế toán: tờ khai đó có thể đã khai thừa hoặc khai thiếu. Nếu khai thiếu thì phải khai bổ sung, kèm tiền chậm nộp nếu có thuế phải nộp. Đừng tự sửa tờ khai đang lập vì khoản này.',
    pl: 'Jeśli nie wiesz, o co chodziło, jak najszybciej zapytaj księgowego: ta deklaracja mogła być za wysoka albo za niska. Jeśli była za niska, wymaga korekty, z odsetkami, jeśli należał się podatek. Nie zmieniaj z tego powodu samodzielnie sporządzanej deklaracji.',
  },
  changed: {
    en: 'The same amount is in what the supplementary return changed in [43], named here as well. If you don’t know what it was for, ask your accountant before it goes into {line} of the return being made.',
    vi: 'Số này cũng nằm trong phần tờ khai bổ sung đã thay đổi ở chỉ tiêu [43], cũng được nêu ở đây. Nếu không rõ đó là khoản nào, hãy hỏi kế toán trước khi ghi vào chỉ tiêu {line} của tờ khai đang lập.',
    pl: 'Ta sama kwota jest w tym, co korekta zmieniła w polu [43]; podano to także tutaj. Jeśli nie wiesz, o co chodziło, zapytaj księgowego, zanim trafi do pola {line} sporządzanej deklaracji.',
  },
  part: {
    en: '{part} of it is in what the supplementary return changed in [43], named here as well. If you don’t know what the {amount} was for, ask your accountant before any of it goes into {line} of the return being made.',
    vi: 'Trong đó, {part} nằm trong phần tờ khai bổ sung đã thay đổi ở chỉ tiêu [43], cũng được nêu ở đây. Nếu không rõ {amount} là khoản nào, hãy hỏi kế toán trước khi ghi bất kỳ phần nào vào chỉ tiêu {line} của tờ khai đang lập.',
    pl: 'Z tego {part} jest w tym, co korekta zmieniła w polu [43]; podano to także tutaj. Jeśli nie wiesz, czego dotyczyło {amount}, zapytaj księgowego, zanim jakakolwiek część trafi do pola {line} sporządzanej deklaracji.',
  },
};
const GONE: Record<
  'own38' | 'own37' | 'cancelled' | 'other' | 'imports' | 'net' | 'say',
  Words
> = {
  own38: {
    en: 'The return for {period} was recorded after that, so Pacioli takes {documents} ({amount}) to be on it. If that is right, and it or a part of it was in this [38] as well, it was deducted twice.',
    vi: 'Tờ khai kỳ {period} được ghi nhận sau đó, nên Pacioli coi như tờ khai này đã có {documents} ({amount}). Nếu đúng vậy, và khoản này hoặc một phần của nó cũng nằm trong chỉ tiêu [38] này, thì đã được khấu trừ hai lần.',
    pl: 'Deklarację za {period} zapisano później, więc Pacioli przyjmuje, że obejmuje {documents} ({amount}). Jeśli tak jest i to lub część tego było także w tym polu [38], odliczono to dwa razy.',
  },
  own37: {
    en: 'The return for {period} was recorded after that, so Pacioli takes {documents} ({amount}) to be on it. If that is right, and it or a part of it was in this [37] as well, it was given back twice.',
    vi: 'Tờ khai kỳ {period} được ghi nhận sau đó, nên Pacioli coi như tờ khai này đã có {documents} ({amount}). Nếu đúng vậy, và khoản này hoặc một phần của nó cũng nằm trong chỉ tiêu [37] này, thì đã bị điều chỉnh giảm hai lần.',
    pl: 'Deklarację za {period} zapisano później, więc Pacioli przyjmuje, że obejmuje {documents} ({amount}). Jeśli tak jest i to lub część tego było także w tym polu [37], oddano to dwa razy.',
  },
  cancelled: {
    en: 'Cancelled since then: {documents} ({amount}). If that or a part of it was in this {line}, the figure was too high by it.',
    vi: 'Đã hủy sau đó: {documents} ({amount}). Nếu khoản này hoặc một phần của nó nằm trong chỉ tiêu {line} này thì số đã khai cao hơn thực tế đúng phần đó.',
    pl: 'Anulowano od tego czasu: {documents} ({amount}). Jeśli to lub część tego było w tym polu {line}, kwota była o tyle za wysoka.',
  },
  other: {
    en: 'Of what Pacioli named for {period} then, {amount} no longer has to go on a return: another one has it, or it was taken back in the books. If that or a part of it was in this {line}, the figure was too high by it.',
    vi: 'Trong số Pacioli đã nêu cho kỳ {period} lúc đó, {amount} không còn để khai nữa: tờ khai khác đã có khoản này, hoặc khoản này đã bị hủy hay điều chỉnh giảm trong sổ sách. Nếu khoản này hoặc một phần của nó nằm trong chỉ tiêu {line} này thì số đã khai cao hơn thực tế đúng phần đó.',
    pl: 'Z tego, co Pacioli podał wtedy za {period}, {amount} nie jest już do wykazania: ma to inna deklaracja albo cofnięto to w księgach. Jeśli to lub część tego było w tym polu {line}, kwota była o tyle za wysoka.',
  },
  imports: {
    en: 'Of the VAT on imports that Pacioli named then, {amount} no longer has to go on a return: another one has it, or it was taken back in the books. If that or a part of it was in this {line}, the figure was too high by it.',
    vi: 'Trong số thuế GTGT hàng nhập khẩu Pacioli đã nêu lúc đó, {amount} không còn để khai nữa: tờ khai khác đã có khoản này, hoặc khoản này đã bị hủy hay điều chỉnh giảm trong sổ sách. Nếu khoản này hoặc một phần của nó nằm trong chỉ tiêu {line} này thì số đã khai cao hơn thực tế đúng phần đó.',
    pl: 'Z VAT od importu, który Pacioli podał wtedy, {amount} nie jest już do wykazania: ma to inna deklaracja albo cofnięto to w księgach. Jeśli to lub część tego było w tym polu {line}, kwota była o tyle za wysoka.',
  },
  net: {
    en: 'If {documents} ({amount}) or a part of it was taken off this [37], the figure was too low by it: Pacioli takes it to be on another return, or it was taken back in the books.',
    vi: 'Nếu chỉ tiêu [37] này đã trừ {documents} ({amount}) hoặc một phần của khoản đó thì số đã khai thấp hơn thực tế đúng phần đó: Pacioli coi như tờ khai khác đã có khoản này, hoặc khoản này đã bị hủy hay điều chỉnh giảm trong sổ sách.',
    pl: 'Jeśli od tego pola [37] odjęto {documents} ({amount}) lub część tego, kwota była o tyle za niska: Pacioli przyjmuje, że ma to inna deklaracja, albo cofnięto to w księgach.',
  },
  say: {
    en: 'Say on the VAT return page what the figure was for.',
    vi: 'Hãy cho biết số này là của khoản nào trên trang tờ khai thuế GTGT.',
    pl: 'Zaznacz na stronie deklaracji VAT, czego dotyczyła ta kwota.',
  },
};
/** A [37] that a bill was taken off can have been too low, not only too high. */
const thenOf = (line: '37' | '38', parts: GonePart[]) => {
  const net = parts.some((x) => x.why === 'net');
  if (line === '37' && net && parts.some((x) => x.why !== 'net'))
    return HIGHER.thenBoth;
  return line === '38' || net ? HIGHER.then38 : HIGHER.then37;
};
/** What the figure can have had, and that is gone since: each with its why. */
const goneWords = (parts: GonePart[]): Said[] =>
  parts.map(({ line, why, period, amount, of }) =>
    said(
      GONE[why === 'own' ? (`own${line}` as const) : why],
      {
        line: `[${line}]`,
        period,
        documents: of.map(nameOf).join(', '),
      },
      { amount }
    )
  );

export function higherIssues(
  filed: FiledReturns,
  before: string,
  higher: Higher,
  /** What is named beside it. */
  later: FiledLater[],
  /** What such a figure can have had: asked on every return until it is said. */
  gone: Gone[] = [],
  /** Books in another currency: only what is gone is asked about. */
  onlyGone = false
): FiledIssue[] {
  const earlier = filed.all.filter((x) => x.to < before && x.last.snapshot);
  const last = filed.all[filed.all.length - 1];
  return earlier.flatMap((x) => {
    // On the first record Pacioli couldn't have named anything.
    if (x.last.snapshot?.booksAt) return [];
    const { period } = x;
    // Named by what its supplementary return changed, for as long as that is.
    const causes = later
      .filter((y) => y.period === period)
      .flatMap((y) => y.causes)
      .filter((c) => c.kind === 'supplementary' && !c.record);
    const open = higher.unasked(period);
    const its = (['37', '38'] as const).flatMap((line) => {
      const way = line === '38' ? 'favour' : 'against';
      const parts =
        gone
          .find((y) => y.period === period)
          ?.parts.filter((y) => y.line === line) ?? [];
      const one = onlyGone ? undefined : open.find((y) => y.way === way);
      const figure = higher
        .net(way === 'favour' ? 'against' : 'favour', { from: '', to: '' })
        .find((y) => y.period === period)?.amount;
      const asked = {
        ...{ line, amount: figure ?? ZERO, beside: false, part: ZERO },
        ...{ then: thenOf(line, parts), parts, once: false },
      };
      if (!one) return parts.length ? [asked] : [];
      const { amount, beside } = one;
      const part = causes.some((c) => c.way === way && c.amount >= one.changed)
        ? one.changed
        : ZERO;
      const changed = part >= ROUNDING;
      if (!changed && x !== last) return parts.length ? [asked] : [];
      const then = !changed
        ? thenOf(line, parts)
        : part < amount
        ? HIGHER.part
        : HIGHER.changed;
      return [
        parts.length
          ? { ...asked, part, then, once: true }
          : { ...asked, amount, beside, part, then, once: true },
      ];
    });
    if (!its.length) return [];
    const say = its.flatMap((y) => {
      const { line, amount, beside, part, then, parts, once } = y;
      const [first] = beside
        ? [said(HIGHER.beside, { line: `[${line}]`, period }, { amount })]
        : openSaid([{ line, period, amount }]);
      return [
        { ...first, apart: true as const },
        // With what is gone it stands after that.
        ...(beside || parts.length ? [] : [said(GONE.say, {})]),
        ...(once ? [said(HIGHER.can, {})] : []),
        ...goneWords(parts),
        ...(parts.length ? [said(GONE.say, {})] : []),
        // Where it can be in what is named for that line, it isn't decided.
        then === HIGHER.changed || then === HIGHER.part
          ? on(said(then, { line: `[${line}]` }, { amount, part }), line)
          : said(then, { line: `[${line}]` }, { amount, part }),
      ];
    });
    return [
      issue('FILED_HIGHER', say, {
        period,
        higher: its.map(({ line, amount, parts }) => ({
          line,
          amount: money(amount),
          ...(parts.length
            ? {
                gone: parts.map(({ why, period, amount, of }) => ({
                  ...{ why, ...(period ? { period } : {}) },
                  ...{ amount: money(amount), documents: of.map(nameOf) },
                })),
              }
            : {}),
        })),
      }),
    ];
  });
}

/**
 * A figure that was exactly what Pacioli had named counts without a question.
 * By chance it can have been for something else, and only the owner can see
 * that: so the next return says once what it counts for.
 */
export function countedIssues(
  filed: FiledReturns,
  before: string
): FiledIssue[] {
  const last = filed.all[filed.all.length - 1];
  if (!last || last.to >= before) return [];
  return countedFor(last).flatMap(({ line, amount, said: by, open, parts }) => {
    if (by || open > ZERO || !parts.length) return [];
    const documents = parts.filter((x) => x.of.includes('/'));
    // Beside others, what has no document has no name in the sentence.
    const all =
      documents.length === parts.length &&
      !documents.some((x) => isNoDocument(x.of));
    const names = {
      line: `[${line}]`,
      period: last.period,
      documents: documents.map((x) => nameOf(x.of)).join(', '),
    };
    const say = [said(all ? W.counted : W.countedAll, names, { amount })];
    return [
      issue('FILED_COUNTED_FOR', say, {
        period: last.period,
        line,
        parts,
      }),
    ];
  });
}

/** So many by name, and how many more. */
const NAMED = 10;
const someNames = (all: string[]) =>
  [
    ...all.slice(0, NAMED),
    ...(all.length > NAMED ? [`+${all.length - NAMED}`] : []),
  ].join(', ');

/** What can't be told of old returns: what to do, and no amount to pay. */
export function unclearIssues({
  vat: all,
  in22,
}: {
  vat: UnclearVat[];
  in22: Unclear22[];
}): FiledIssue[] {
  const size = (n: Units) => (n < ZERO ? -n : n);
  const apart = ([first, ...more]: Said[]): Said[] => [
    { ...first, apart: true },
    ...more,
  ];
  const billsSaid = ({ period, bills, why }: UnclearVat) =>
    bills?.length
      ? [
          said(W.unclearBills, { period, bills: someNames(bills) }),
          // Nothing can be answered there.
          ...(why === 'cancelled' || why === 'before'
            ? []
            : [said(W.unclearBillsEnd, {})]),
        ]
      : [];
  /** The month's difference, or what stands in its way; else what to compare. */
  const lateSaid = ({ period, late }: UnclearVat): Said[] => {
    const ends = [
      said(W.maybeLateRisk, {}),
      on(said(W.maybeLateEnd, { period }), '38'),
    ];
    if (late?.open.length)
      return [
        ...late.open.map(({ period: later, line, amount }) =>
          said(W.lateOpen, { period, later, line: `[${line}]` }, { amount })
        ),
        said(W.maybeLateDo, {}),
        ...ends,
      ];
    const left = late?.left ?? null;
    if (!late || left === null) return [said(W.maybeLateDo, {}), ...ends];
    const hasLater = late.later !== ZERO;
    const isLess = left > ZERO;
    const { isCredit } = late;
    const isCounted = late.isCounted || !!late.hasBelow;
    // Where it adds up, no difference stands above.
    const isEven = size(left) < ROUNDING;
    const counted = [
      ...(late.isCounted
        ? [said(isEven ? W.evenCounted : W.lateCounted, {})]
        : []),
      ...(late.hasBelow ? [said(isEven ? W.evenBelow : W.lateBelow, {})] : []),
      ...(late.has22 ? [said(isEven ? W.even22 : W.late22, {})] : []),
    ];
    // The tax adds up: only the papers need a look, or what has an amount.
    if (isEven)
      return [
        said(hasLater ? W.lateEvenLater : W.lateEven, { period }),
        ...counted,
        ...(isCounted || late.has22 ? [] : [said(W.lateEvenEnd, {})]),
      ];
    return [
      said(
        lateLeft({ isLess, isCredit, hasLater }),
        { period },
        { amount: size(left) }
      ),
      ...counted,
      ...ends,
    ];
  };
  const vatSaid = (x: UnclearVat): Said[] => {
    const { period, vat = ZERO, documents, record = '', why } = x;
    if (why === 'bills') return [];
    const isLess = vat < ZERO;
    if (why === 'cancelled')
      return [
        said(W.unclearCancelled, {
          period,
          documents: someNames(documents ?? []),
        }),
        ...billsSaid(x),
        said(W.unclearStays, {}),
      ];
    if (why === 'late')
      return [
        said(W.maybeLate, { period, documents: someNames(documents ?? []) }),
        ...lateSaid(x),
      ];
    if (why === 'gap') return [said(W.unclearGap, { period, record })];
    const one = (sale: Words, note: Words) =>
      documents
        ? said(why === 'before' ? W.unclearPapersBefore : W.unclearPapers, {
            period,
            documents: someNames(documents),
          })
        : said(isLess ? note : sale, { period }, { vat: size(vat) });
    if (why === 'before') return [one(W.unclearBefore, W.unclearBeforeNotes)];
    const again = said(W.unclearAgain, { period });
    if (why === 'said')
      return [
        one(W.unclearSaid, W.unclearSaidNotes),
        said(isLess ? W.unclearSinceNotes : W.unclearSince, {}),
        again,
      ];
    return [
      one(W.unclearVat, W.unclearNotes),
      ...(why === 'unrecorded'
        ? [said(W.unclearRecord, { period })]
        : [said(documents ? W.unclearSayPapers : W.unclearSay, {}), again]),
    ];
  };
  const said22 = (x: Unclear22): Said[] => {
    const { period, shown, filed, isWrong, toPay = ZERO, inLine = ZERO } = x;
    const isMore = shown > filed;
    const its = isMore ? '37' : '38';
    if (!isWrong)
      return [on(said(W.in22Asks, { period }, { shown, filed }), its)];
    const line = `[${its}]`;
    const gap = size(shown - filed);
    if (x.isCancelled)
      return [
        said(W.in22Wrong, { period }, { shown, filed, gap }),
        on(said(W.in22Stays, { period, line }), its),
      ];
    return [
      said(W.in22Wrong, { period }, { shown, filed, gap }),
      ...(toPay === ZERO
        ? [on(said(W.in22Line, { line }), its, period, gap)]
        : [
            said(isMore ? W.in22Pay : W.in22PayLess, { period }, { toPay }),
            ...(inLine > ZERO
              ? [
                  on(
                    said(W.in22Rest, { line }, { inLine }),
                    ...([its, period, inLine] as const)
                  ),
                ]
              : []),
            said(W.in22PayEnds, {}),
          ]),
    ];
  };
  return [
    ...(all.length
      ? [
          issue(
            'SALES_VAT_MAYBE_NOT_FILED',
            all.flatMap((x) =>
              apart([
                ...vatSaid(x),
                ...(x.why === 'cancelled' ? [] : billsSaid(x)),
              ])
            ),
            {
              periods: all.map(({ vat, late, ...x }) => ({
                ...x,
                ...(late && late.left !== null && !late.open.length
                  ? { left: money(late.left) }
                  : {}),
                ...(vat === undefined ? {} : { vat: money(vat) }),
              })),
            }
          ),
        ]
      : []),
    ...(in22.length
      ? [
          issue(
            'FILED_22_NOT_CARRIED',
            in22.flatMap((x) => apart(said22(x))),
            {
              periods: in22.map((x) => ({
                ...{ period: x.period, shown: money(x.shown) },
                filed: money(x.filed),
                ...(x.isWrong
                  ? {
                      wrong: true,
                      // Not known is never 0.
                      ...(x.isCancelled
                        ? {}
                        : {
                            toPay: money(x.toPay ?? ZERO),
                            inLine: money(x.inLine ?? ZERO),
                          }),
                    }
                  : {}),
              })),
            }
          ),
        ]
      : []),
  ];
}

/** [22] and the record of the return right before this one. */
export function carriedIssues(
  filed: FiledReturns,
  p: {
    from: string;
    /** The filing period right before, and its record. */
    before: string;
    record: FiledReturn | null;
    /** [22] given for this reading, or null. */
    given: Units | null;
    /** From the books in đồng; null: they aren't in đồng. */
    books: Units | null;
    /** VAT that filed returns before have and Pacioli doesn't count. */
    named?: { account: string; vat: Units }[];
    /** VAT below 33311 that the return before is without. */
    leftOut?: Units;
  }
): FiledIssue[] {
  const { record, given, books } = p;
  if (!record) {
    const any = filed.all.some((x) => x.to < p.from);
    const told = filed.leftOut.some((x) => x.period === p.before);
    return any && !told && given === null
      ? [
          issue(
            'FILED_RETURN_MISSING',
            [said(W.missing, { period: p.before })],
            { period: p.before }
          ),
        ]
      : [];
  }
  const { period, first, last } = record;
  const v43 = lineOr0(first, '43');
  if (given !== null)
    return given === v43
      ? []
      : [
          issue(
            'FILED_43_NOT_USED',
            [said(W.given, { period }, { given, filed: v43 })],
            { period, filed: money(v43) }
          ),
        ];
  const second = lineOr0(last, '43');
  const named = p.named ?? [];
  const vat = sumOfVat(named);
  const isNamed = vat !== ZERO && books !== null && books - v43 === vat;
  const leftOut = p.leftOut ?? ZERO;
  const isLeftOut = leftOut > ZERO && books !== null && v43 - books === leftOut;
  const accounts = [...new Set(named.map((x) => x.account))].join(', ');
  return [
    ...(books !== null && books !== v43
      ? [
          issue(
            'FILED_22_NOT_BOOKS',
            [
              isNamed
                ? said(
                    W.booksNamed,
                    { period, accounts },
                    { filed: v43, books, vat: vat < ZERO ? -vat : vat }
                  )
                : said(
                    isLeftOut ? W.booksLeftOut : W.books,
                    { period },
                    {
                      filed: v43,
                      books,
                      ...(isLeftOut ? { vat: leftOut } : {}),
                    }
                  ),
            ],
            { period, filed: money(v43), books: money(books) }
          ),
        ]
      : []),
    ...(last !== first && second !== v43
      ? [
          issue(
            'FILED_SUPPLEMENTARY',
            [said(W.supplementary, { period }, { last: second, filed: v43 })],
            { period, filed: money(v43), supplementary: money(second) }
          ),
        ]
      : []),
  ];
}

const sumOfVat = (all: { vat: Units }[]) =>
  all.reduce((n, x) => n + x.vat, ZERO);

/**
 * Issue 427: over before the update that counts its VAT below 33311, and to be
 * filed after it: it can have been filed without. On its own page, and on the
 * next one.
 */
export const countedSinceIssue = (
  period: string,
  vat: Units,
  isOwn: boolean
): FiledIssue =>
  issue(
    'SALES_VAT_COUNTED_SINCE',
    [said(isOwn ? W.countedNow : W.countedBefore, { period }, { vat })],
    { period, vat: money(vat) }
  );

/**
 * Documents whose VAT an accountant can have treated otherwise than Pacioli
 * does (issues 450, 336), so that less or more VAT was filed, up to `vat`.
 */
export type Treated = Record<
  'less' | 'more',
  { documents: string[]; vat: Units }
>;

/** A reason to check, and no finding: the difference stays open. */
const treatedWords = (isLess: boolean, isMany: boolean): Words => ({
  en: `So {rest} ${
    isLess ? 'less' : 'more'
  } VAT was filed than Pacioli shows. Your accountant may have treated {documents} differently. Compare the figures recorded here with the return you filed and check ${
    isMany
      ? 'how the listed documents were treated'
      : 'how that document was treated'
  }. Correct the record only if it differs from the filed return.`,
  vi: `Như vậy số thuế đã khai ${
    isLess ? 'ít' : 'nhiều'
  } hơn {rest} so với Pacioli. Có thể kế toán đã xử lý {documents} theo cách khác. Hãy đối chiếu số liệu ghi nhận ở đây với tờ khai đã nộp và xem ${
    isMany
      ? 'cách xử lý các chứng từ được nêu'
      : 'chứng từ đó đã được xử lý thế nào'
  }. Chỉ sửa bản ghi nếu nó khác với tờ khai đã nộp.`,
  pl: `Złożono więc o {rest} ${
    isLess ? 'mniej' : 'więcej'
  } VAT, niż pokazuje Pacioli. Księgowy mógł inaczej potraktować {documents}. Porównaj zapisane tu kwoty ze złożoną deklaracją i sprawdź, ${
    isMany
      ? 'jak uwzględniono wskazane dokumenty'
      : 'jak potraktowano ten dokument'
  }. Popraw zapis tylko wtedy, gdy różni się od złożonej deklaracji.`,
});

/** From what the return's page names. */
export function treatedOf(
  sales: SalesAcrossPeriods | null,
  bills: BoughtBeforeDeduction | null
): Treated {
  const of = (
    its: ({ vat: string; documents: string[] } | null | undefined)[]
  ) => ({
    documents: its.flatMap((x) => x?.documents ?? []),
    vat: its.reduce((n, x) => n + (parseUnits(x?.vat ?? '0') ?? ZERO), ZERO),
  });
  const names = (x?: SalesAcross) =>
    x && { vat: x.vat, documents: x.sales.map((s) => s.name) };
  const { maybe } = bills ?? {};
  return {
    less: of([names(sales?.beforeDeduction)]),
    more: of([
      names(sales?.beforeDirect),
      names(sales?.maybeBeforeDirect),
      names(bills?.here),
      maybe && { vat: maybe.vat, documents: maybe.bills.map((b) => b.name) },
    ]),
  };
}

/** What the rest of a difference is, as far as it is known. */
function differenceSaid(
  rest: Units,
  isAll: boolean,
  named: NamedVat[],
  below: FiledBelow | null,
  by?: LaterHas & { period: string },
  treated?: Treated
): Said[] {
  const size = (n: Units) => (n < ZERO ? -n : n);
  /** Issue 444: what later returns have of it, or may have. */
  const withLater = (rest: Units): Said[] | null => {
    const isLess = rest < ZERO;
    const fits = (x: OpenFigure) => x.line === (isLess ? '37' : '38');
    const had = by?.had.filter(fits) ?? [];
    const open = by?.open.filter(fits) ?? [];
    if (!by || !(had.length || open.length)) return null;
    const sum = had.reduce((n, x) => n + x.amount, ZERO);
    const left = isLess ? rest + sum : rest - sum;
    return [
      said(isLess ? W.lessThan : W.moreThan, {}, { rest: size(rest) }),
      ...had.map(({ period: later, line, amount }) =>
        said(W.laterHas, { later, line: `[${line}]` }, { amount })
      ),
      ...(size(left) < ROUNDING
        ? by.isChanged
          ? []
          : [said(W.laterHasAll, {})]
        : open.length
        ? open.map(({ period: later, line, amount }) =>
            said(
              W.lateOpen,
              { period: by.period, later, line: `[${line}]` },
              { amount }
            )
          )
        : [
            said(
              left < ZERO ? W.lessLeft : W.moreLeft,
              {},
              { rest: size(left) }
            ),
          ]),
    ];
  };
  /** Issues 450, 336: VAT that the page names can be the reason. */
  const byTreated = (rest: Units): Said[] | null => {
    const its = isAll ? treated?.[rest < ZERO ? 'less' : 'more'] : undefined;
    if (!its?.documents.length || size(rest) > its.vat) return null;
    const { documents } = its;
    const more = documents.length - 5;
    return [
      said(
        treatedWords(rest < ZERO, documents.length > 1),
        {
          documents:
            documents.slice(0, 5).join(', ') + (more > 0 ? ` (+${more})` : ''),
        },
        { rest: size(rest) }
      ),
    ];
  };
  const unknown = (rest: Units) =>
    rest === ZERO
      ? []
      : withLater(rest) ??
        byTreated(rest) ?? [
          said(
            rest < ZERO
              ? isAll
                ? W.lessFiled
                : W.lessBeyond
              : isAll
              ? W.moreFiled
              : W.moreBeyond,
            {},
            { rest: size(rest) }
          ),
        ];
  const counted = sumOfVat(named.filter((x) => x.counted));
  // FILED_LATER asks about it, with the same figures.
  if (below?.rule === 'ask') return [];
  if (below?.rule === 'told')
    return [
      ...(counted !== ZERO ? [said(W.toldOn, {}, { vat: size(counted) })] : []),
      ...unknown(below.unexplained),
    ];
  if (below?.rule === 'on' && counted !== ZERO && !below.unexplained)
    return [said(W.takenOn, {}, { vat: size(counted) })];
  if (rest === ZERO) return [];
  if (!named.length) return unknown(rest);
  return [
    said(
      rest < ZERO ? W.namedNotes : isAll ? W.named : W.namedBeyond,
      { accounts: [...new Set(named.map((x) => x.account))].join(', ') },
      { vat: size(rest) }
    ),
  ];
}

const creditSaid = (
  { first }: FiledReturn,
  { later, amount: its, isSame }: InCredit
): Said => {
  const amount = its < ZERO ? -its : its;
  return isSame
    ? said(W.inCreditSame, { later }, { amount, credit: lineOr0(first, '43') })
    : said(W.inCredit, { later }, { amount });
};

/** The typed figures beside Pacioli's of that day, where they differ. */
export function differsIssue(
  record: FiledReturn,
  /** What of it is VAT that was named and not counted (filedNamed.ts). */
  named: NamedVat[] = [],
  /** What it has of the VAT below 33311 (filedBelow.ts). */
  below: FiledBelow | null = null,
  /** What later returns have of it (issue 444). */
  later?: LaterHas,
  /** What of it is in the credit only (issue 454). */
  inCredit?: InCredit | null,
  /** What the page names and leaves to the accountant. */
  treated?: Treated
): FiledIssue[] {
  // All of it is this return's own: FILED_LATER says it, with what to do.
  if (below?.isCounted && below.rule === 'without' && !below.unexplained)
    return [];
  const { period, last } = record;
  const d = filedDifference(last);
  if (!d) return [];
  const { imports, own24a } = d;
  const by22 = below?.by22 ?? ZERO;
  /** What another [22] than Pacioli showed isn't. */
  const rest = d.rest - by22;
  const more = {
    ...{ period, difference: money(d.net) },
    ...{ byImports: money(imports), unexplained: money(rest) },
  };
  if (
    (below?.rule === 'unclear' || below?.rule === 'cancelled') &&
    rest !== ZERO
  )
    return [
      issue(
        'FILED_DIFFERS',
        [
          said(
            rest < ZERO ? W.unclearLess : W.unclearMore,
            { period },
            { rest: rest < ZERO ? -rest : rest }
          ),
        ],
        more
      ),
    ];
  const byImports =
    imports === ZERO
      ? []
      : own24a === ZERO
      ? [
          said(
            rest === ZERO ? W.byImports : W.partImports,
            {},
            { imports: -imports }
          ),
        ]
      : [
          said(W.importsDiffer, {}, { filed: own24a - imports, own: own24a }),
          said(rest === ZERO ? W.thatIsAll : W.notAll, {}, {}),
        ];
  return [
    issue(
      'FILED_DIFFERS',
      [
        said(
          W.asFiled,
          { period },
          {
            v40: lineOr0(last, '40'),
            v43: lineOr0(last, '43'),
            own40: d.v40,
            own43: d.v43,
          }
        ),
        ...byImports,
        ...(by22 === ZERO
          ? []
          : [
              said(W.by22, {}, { by22: by22 < ZERO ? -by22 : by22 }),
              ...(rest === ZERO && imports === ZERO
                ? [said(W.thatIsAll, {}, {})]
                : []),
            ]),
        ...differenceSaid(
          ...([rest, imports === ZERO, named, below] as const),
          later && { ...later, period },
          treated
        ),
        ...(inCredit ? [creditSaid(record, inCredit)] : []),
      ],
      more
    ),
  ];
}
