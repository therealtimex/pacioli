/**
 * What the VAT return and the tax calendar say of the returns that the owner
 * recorded as filed (issue 403). `say` has the sentences for the page in its
 * languages, `message` is the English for the agent.
 */
import { least } from '../contractorTaxPaid';
import { formatUnits, Units, ZERO } from '../decimal';
import { HeldPlace, lineOf } from './filedAnswers';
import {
  Cause,
  countedFor,
  FiledLater,
  Higher,
  isNoDocument,
  LateItem,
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
  documents: {
    en: 'Entered or cancelled since: {documents}.',
    vi: 'Chứng từ ghi sổ hoặc hủy từ đó đến nay: {documents}.',
    pl: 'Wprowadzone lub anulowane od tego czasu: {documents}.',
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
    en: 'Apart from that, {rest} less VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the owner corrects the record.',
    vi: 'Ngoài khoản đó, số thuế đã khai ít hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số, chủ doanh nghiệp sửa lại bản ghi.',
    pl: 'Poza tym złożono o {rest} mniej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, właściciel poprawia zapis.',
  },
  moreBeyond: {
    en: 'Apart from that, {rest} more VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the owner corrects the record.',
    vi: 'Ngoài khoản đó, số thuế đã khai nhiều hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số, chủ doanh nghiệp sửa lại bản ghi.',
    pl: 'Poza tym złożono o {rest} więcej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, właściciel poprawia zapis.',
  },
  lessFiled: {
    en: 'So {rest} less VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the owner corrects the record.',
    vi: 'Như vậy số thuế đã khai ít hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số, chủ doanh nghiệp sửa lại bản ghi.',
    pl: 'Złożono więc o {rest} mniej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, właściciel poprawia zapis.',
  },
  moreFiled: {
    en: 'So {rest} more VAT was filed than Pacioli shows, and nothing recorded here says why. If a figure was mistyped, the owner corrects the record.',
    vi: 'Như vậy số thuế đã khai nhiều hơn {rest} so với Pacioli, và không có ghi nhận nào ở đây giải thích. Nếu nhập nhầm số, chủ doanh nghiệp sửa lại bản ghi.',
    pl: 'Złożono więc o {rest} więcej VAT, niż pokazuje Pacioli, i nic tu zapisanego nie mówi dlaczego. Jeśli wpisano błędną kwotę, właściciel poprawia zapis.',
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
    | 'FILED_DIFFERS';
  say: Said[];
  message: string;
  [more: string]: unknown;
}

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
            said(H[c.way], { period }, { amount }),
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

/** Why an amount is named, in its own sentence. */
function causeSaid(x: FiledLater, c: Cause): Said[] {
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
              up
                ? W.favour
                : x.v43.last >= amount
                ? W.tooMuchCredit
                : W.against,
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
});

/** What is gone since a return was filed, for the same list. */
export const goneSaid = ({ of, period, way, vat, why }: GoneItem) => ({
  ...{ of, period, way, vat: money(vat), left: money(ZERO) },
  on: why === 'own' ? [{ period, line: lineOf(way), vat: money(vat) }] : [],
  gone: true as const,
});

/** What no filed return has, each period in its own sentences. */
export function laterIssues(later: FiledLater[]): FiledIssue[] {
  if (!later.length) return [];
  const say = later.flatMap((x): Said[] => {
    const { period } = x;
    if (x.unread) return [{ ...said(W.unread, { period }), apart: true }];
    const out = x.causes.flatMap((c) => {
      const [first, ...more] = causeSaid(x, c);
      if (c.net) more.push(...netSaid(c.net, documentsOf(x, c)));
      if (c.theirs) more.push(said(W.theirs, {}, { theirs: c.theirs }));
      return [{ ...first, apart: true as const }, ...more];
    });
    if (out.length && x.documents.length) {
      const names = said(W.documents, { documents: x.documents.join(', ') });
      // Beside one reason they are its own, else those of all of them.
      out.push(x.causes.length > 1 ? { ...names, apart: true } : names);
    }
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
  return [
    issue('FILED_LATER', say, {
      periods: later.map((x) => ({
        period: x.period,
        favour: money(x.favour),
        against: money(x.against),
        ...(x.waiting > ZERO ? { waiting: money(x.waiting) } : {}),
        other: money(x.other),
        documents: x.documents,
        items: x.items.map(({ of, way, vat, left }) => ({
          of,
          way,
          vat: money(left),
          ...(vat === left ? {} : { all: money(vat) }),
        })),
        lines: x.lines,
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
        ...(once ? [said(HIGHER.can, {})] : []),
        ...goneWords(parts),
        ...(parts.length ? [said(GONE.say, {})] : []),
        said(then, { line: `[${line}]` }, { amount, part }),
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
  return [
    ...(books !== null && books !== v43
      ? [
          issue(
            'FILED_22_NOT_BOOKS',
            [said(W.books, { period }, { filed: v43, books })],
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

/** The typed figures beside Pacioli's of that day, where they differ. */
export function differsIssue(record: FiledReturn): FiledIssue[] {
  const { period, last } = record;
  const d = filedDifference(last);
  if (!d) return [];
  const { rest, imports, own24a } = d;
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
        ...(rest === ZERO
          ? []
          : [
              said(
                rest < ZERO
                  ? imports === ZERO
                    ? W.lessFiled
                    : W.lessBeyond
                  : imports === ZERO
                  ? W.moreFiled
                  : W.moreBeyond,
                {},
                { rest: rest < ZERO ? -rest : rest }
              ),
            ]),
      ],
      {
        period,
        difference: money(d.net),
        byImports: money(imports),
        unexplained: money(rest),
      }
    ),
  ];
}
