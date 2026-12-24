/**
 * What the owner reads about receipts whose books have a bill's VAT or
 * discount in the wrong place (models/inventory/wrongAmounts.ts). Each page
 * names what is wrong in its own period: the cost of its financial year, and
 * the stock and "goods received, not yet invoiced" (3389) on its last day. So
 * a line ends by itself once those are right. Pacioli posts, drafts and stops
 * nothing for it. Read-only.
 */
import type { Fyo } from 'fyo';
import { fiscalYearOf } from 'models/fiscalYear';
import type { GonePart } from 'models/inventory/goneGoods';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { valuationMethodOf } from 'models/inventory/valuation';
import { ValuationMethod } from 'models/inventory/types';
import { keptVat } from 'models/inventory/keptVat';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import {
  costYearStart,
  hasMixedReturn,
  wrongAmounts,
} from 'models/inventory/wrongAmounts';
import type { CantTell, WrongAmounts } from 'models/inventory/wrongAmounts';
import {
  correctedBy,
  entriesOnOpenGoods,
} from 'models/inventory/wrongAmountsCorrected';
import type { Correction } from 'models/inventory/wrongAmountsCorrected';
import { ModelNameEnum } from 'models/types';
import { filingsOf } from 'models/regionalModels/vn/profitRemittance';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, ddmmyyyy, joinWords } from './lateBills';
import { moneyToString } from './money';

export type WrongAmountState =
  /** The amounts, for the accountant. */
  | 'open'
  /** An entry of the accountant's takes them back. */
  | 'corrected'
  /** The same, dated after this period: it stays wrong here. */
  | 'correctedLater'
  /** This year's cost has the entry that corrects an earlier year. */
  | 'correctsEarlier'
  /** Its bill was cancelled, and a sale kept its part of it. */
  | 'cancelled'
  /** The bill is at another price than the receipt. */
  | 'price'
  /** The books are wrong, and the right amount isn't certain. */
  | 'amountUnknown'
  /** Pacioli can't work it out. */
  | 'cantTell';

export interface WrongAmountLine {
  state: WrongAmountState;
  receipts: string[];
  /** Their posted bills and debit notes; those cancelled for `cancelled`. */
  documents: string[];
  /** This year's: more than 0 is too much. */
  cost: { account: string; amount: string }[];
  /** On the last day: what is left, its value in the books and the right one. */
  stock: {
    item: string;
    location: string;
    batch?: string;
    units: number;
    booked: string;
    right: string;
    /** When they don't all cost the same: by cost, the oldest first. */
    lots?: { units: number; right: string }[];
  }[];
  /** On 3389 on the last day: more than 0 is too much on its debit side. */
  open: { receipt: string; amount: string }[];
  /** Why there are no amounts. */
  reason?: CantTell;
  /**
   * The accountant's entries, or those that may be one. With `open` and no
   * amounts: together they don't clear 3389.
   */
  entries: { name: string; date: string }[];
  possible: { name: string; date: string }[];
  words: HouseholdWords;
}

export interface WrongAmountList {
  /** Without those that are corrected on the last day. */
  count: number;
  lines: WrongAmountLine[];
  /** Said once, under the lines; null when all are corrected. */
  advice: HouseholdWords | null;
  /** The same by subject, for a page: a paragraph each. */
  steps: HouseholdWords[];
}

const INTRO: HouseholdWords = {
  en: 'Goods of {receipts}: part of the VAT or discount on {documents} is in the wrong place in the books.',
  vi: 'Hàng của {receipts}: một phần thuế GTGT hoặc chiết khấu trên {documents} đang ghi sai chỗ trong sổ.',
  pl: 'Towar z {receipts}: część VAT lub rabatu z {documents} jest w księgach w niewłaściwym miejscu.',
};
const COST_HIGH: HouseholdWords = {
  en: 'In {year}, {account} is {amount} too high.',
  vi: 'Trong {year}, {account} cao hơn số đúng {amount}.',
  pl: 'W okresie {year} konto {account} jest za wysokie o {amount}.',
};
const COST_LOW: HouseholdWords = {
  en: 'In {year}, {account} is {amount} too low.',
  vi: 'Trong {year}, {account} thấp hơn số đúng {amount}.',
  pl: 'W okresie {year} konto {account} jest za niskie o {amount}.',
};
const STOCK: HouseholdWords = {
  en: '{item} in {location}: {units} left on {date}, worth {booked} in the books; {right} is right.',
  vi: '{item} tại {location}: còn {units} vào ngày {date}, giá trị trên sổ {booked}; số đúng là {right}.',
  pl: '{item} w {location}: {date} zostało {units}, w księgach {booked}; prawidłowo {right}.',
};
const COUNTED: HouseholdWords = {
  en: 'These amounts count the entries that move part of {documents} to another year, whether or not they are posted.',
  vi: 'Các số trên đã tính cả các bút toán chuyển một phần của {documents} sang năm khác, dù đã ghi sổ hay chưa.',
  pl: 'Powyższe kwoty uwzględniają zapisy przenoszące część {documents} na inny rok, niezależnie od tego, czy są już zaksięgowane.',
};
const LOTS: HouseholdWords = {
  en: 'What is right by cost, the oldest first: {list}.',
  vi: 'Số đúng theo từng mức giá vốn, lô cũ nhất trước: {list}.',
  pl: 'Prawidłowa wartość według kosztu, od najstarszej partii: {list}.',
};
const LOT: HouseholdWords = {
  en: '{units} worth {amount}',
  vi: '{units} trị giá {amount}',
  pl: '{units} o wartości {amount}',
};
const OPEN_MORE: HouseholdWords = {
  en: 'Goods received, not yet invoiced (3389) has {amount} too much on its debit side for {receipt}.',
  vi: 'Hàng đã nhận, chưa có hóa đơn (3389) thừa {amount} bên Nợ đối với {receipt}.',
  pl: 'Towary otrzymane, jeszcze niezafakturowane (3389) mają o {amount} za dużo po stronie Wn dla {receipt}.',
};
const OPEN_LESS: HouseholdWords = {
  en: 'Goods received, not yet invoiced (3389) has {amount} too little on its debit side for {receipt}.',
  vi: 'Hàng đã nhận, chưa có hóa đơn (3389) thiếu {amount} bên Nợ đối với {receipt}.',
  pl: 'Towary otrzymane, jeszcze niezafakturowane (3389) mają o {amount} za mało po stronie Wn dla {receipt}.',
};
// Issue 357: this year's list doesn't name an earlier year's cost.
const EARLIER_COST: HouseholdWords = {
  en: 'The goods were sold or used in an earlier year. Cost account: {accounts}.',
  vi: 'Hàng đã được bán hoặc sử dụng trong năm trước. Tài khoản chi phí: {accounts}.',
  pl: 'Towar sprzedano lub zużyto we wcześniejszym roku. Konto kosztów: {accounts}.',
};
const OPEN_NOT_TODAY: HouseholdWords = {
  en: "3389 isn't off by this amount today, so make no entry for it here. The list for today says what is still wrong, if anything.",
  vi: 'Hiện 3389 không còn lệch số tiền này nên không lập bút toán cho số tiền này. Danh sách của ngày hôm nay cho biết còn sai gì không.',
  pl: 'Dziś 3389 nie różni się już o tę kwotę, więc nie rób tu dla niej zapisu. Lista na dziś pokazuje, czy coś jest jeszcze błędne.',
};
const CORRECTED: HouseholdWords = {
  en: 'Goods of {receipts}: part of the VAT or discount on {documents} was in the wrong place in the books, and {entries} has corrected it.',
  vi: 'Hàng của {receipts}: một phần thuế GTGT hoặc chiết khấu trên {documents} từng ghi sai chỗ trong sổ, đã được sửa bằng {entries}.',
  pl: 'Towar z {receipts}: część VAT lub rabatu z {documents} była w księgach w niewłaściwym miejscu, co skorygowano przez {entries}.',
};
const CORRECTED_LATER: HouseholdWords = {
  en: 'It is corrected after this period, by {entries}, so it stays wrong here.',
  vi: 'Số này được sửa sau kỳ này, bằng {entries}, nên trong kỳ này vẫn sai.',
  pl: 'Skorygowano to po tym okresie przez {entries}, więc tutaj pozostaje błąd.',
};
// Its entries don't clear 3389: the line's own amounts would be wrong to name.
const ENTRIES_OFF: HouseholdWords = {
  en: "Entries that name {named} move 3389: {entries}. Counting them, 3389 is off by {amount}. Ask your accountant to check them: an entry may be in twice or be for something else, or an entry that takes another back may lack the receipt's number. Make no further entry on 3389 for this receipt before that.",
  vi: 'Các bút toán có ghi {named} làm thay đổi 3389: {entries}. Tính cả các bút toán này, 3389 đang lệch {amount}. Hãy nhờ kế toán kiểm tra: có thể một bút toán bị ghi hai lần hoặc ghi cho việc khác, hoặc bút toán đảo thiếu số phiếu nhập. Trước khi kiểm tra xong, đừng lập thêm bút toán trên 3389 cho phiếu nhập này.',
  pl: 'Zapisy, które podają {named}, zmieniają 3389: {entries}. Po ich uwzględnieniu 3389 różni się od prawidłowej kwoty o {amount}. Poproś księgowego o ich sprawdzenie: zapis może być podwójny lub dotyczyć czegoś innego albo zapis cofający inny może nie mieć numeru przyjęcia. Do tego czasu nie rób kolejnych zapisów na 3389 dla tego przyjęcia.',
};
const CORRECTS_EARLIER: HouseholdWords = {
  en: 'Goods of {receipts}: {entries} corrects an earlier year.',
  vi: 'Hàng của {receipts}: {entries} sửa số của năm trước.',
  pl: 'Towar z {receipts}: {entries} koryguje wcześniejszy rok.',
};
const EVENED: HouseholdWords = {
  en: 'An earlier year is off by the same amount the other way round, and the stock and 3389 are right now.',
  vi: 'Một năm trước sai cùng số tiền theo chiều ngược lại, còn hàng tồn kho và 3389 hiện đã đúng.',
  pl: 'Wcześniejszy rok ma tę samą kwotę z przeciwnym znakiem, a zapas i konto 3389 są już prawidłowe.',
};
const POSSIBLE: HouseholdWords = {
  en: '{entries} has the same amount, but not the number of the receipt, the bill or the debit note. If it is the correction, nothing is left to do.',
  vi: '{entries} có cùng số tiền nhưng không ghi số phiếu nhập, hóa đơn hoặc chứng từ trả lại hàng mua. Nếu đó là bút toán sửa thì không cần làm gì thêm.',
  pl: '{entries} ma tę samą kwotę, ale bez numeru przyjęcia, faktury lub noty. Jeśli to korekta, nie trzeba nic więcej robić.',
};
const CANCELLED: HouseholdWords = {
  en: "{documents} was cancelled, but part of its VAT or discount is still in the books. If the supplier's bill stands, have your agent enter it again from {receipts}, at the same price, and this is put right. If it doesn't, ask your accountant.",
  vi: '{documents} đã hủy, nhưng một phần thuế GTGT hoặc chiết khấu của hóa đơn vẫn còn trong sổ. Nếu hóa đơn của nhà cung cấp vẫn có hiệu lực, hãy nhờ agent của bạn nhập lại từ {receipts}, với cùng giá, thì sổ sẽ đúng. Nếu không, hãy hỏi kế toán.',
  pl: '{documents} anulowano, ale część VAT lub rabatu z tej faktury jest nadal w księgach. Jeśli faktura dostawcy obowiązuje, poproś agenta o ponowne wprowadzenie jej z {receipts}, po tej samej cenie, a księgi będą prawidłowe. Jeśli nie, zapytaj księgowego.',
};
const ONLY_TOGETHER: HouseholdWords = {
  en: 'Correct one year only together with the other.',
  vi: 'Chỉ sửa một năm nếu sửa cả năm kia.',
  pl: 'Koryguj jeden rok tylko razem z drugim.',
};
const POSSIBLE_LATER: HouseholdWords = {
  en: '{entries} has the same amount, but not the number of the receipt, the bill or the debit note. If it is the correction, it stays wrong here, because it is dated after this period.',
  vi: '{entries} có cùng số tiền nhưng không ghi số phiếu nhập, hóa đơn hoặc chứng từ trả lại hàng mua. Nếu đó là bút toán sửa thì trong kỳ này vẫn sai, vì bút toán có ngày sau kỳ này.',
  pl: '{entries} ma tę samą kwotę, ale bez numeru przyjęcia, faktury lub noty. Jeśli to korekta, tutaj pozostaje błąd, bo ma datę po tym okresie.',
};
const STOCK_RIGHT_LATER: HouseholdWords = {
  en: 'The stock is right again today, so it needs no correction any more. In this period it stays wrong.',
  vi: 'Hàng tồn kho hiện đã đúng nên không cần sửa nữa. Trong kỳ này vẫn sai.',
  pl: 'Zapas jest już prawidłowy i nie wymaga korekty. W tym okresie błąd pozostaje.',
};
const CANCELLED_MIXED: HouseholdWords = {
  en: "{documents} was cancelled, but part of its VAT or discount is still in the books. Don't have the bill entered again before you ask your accountant: Pacioli can't put these goods right that way, and that part can count twice.",
  vi: '{documents} đã hủy, nhưng một phần thuế GTGT hoặc chiết khấu của hóa đơn vẫn còn trong sổ. Đừng nhập lại hóa đơn trước khi hỏi kế toán: với số hàng này, Pacioli không tự sửa được bằng cách đó, và phần đó có thể bị tính hai lần.',
  pl: '{documents} anulowano, ale część VAT lub rabatu z tej faktury jest nadal w księgach. Nie wprowadzaj faktury ponownie, zanim zapytasz księgowego: dla tego towaru Pacioli nie naprawi tego w ten sposób, a ta część może zostać policzona dwa razy.',
};
const WITHOUT: HouseholdWords = {
  en: 'Without this bill, these amounts are wrong:',
  vi: 'Nếu không có hóa đơn này, các số sau đang sai:',
  pl: 'Bez tej faktury błędne są te kwoty:',
};
const AS_IN_BOOKS: HouseholdWords = {
  en: 'This return takes the costs as they are in the books.',
  vi: 'Tờ khai này lấy chi phí đúng như đang ghi trong sổ.',
  pl: 'To zeznanie bierze koszty tak, jak są w księgach.',
};
const PRICE: HouseholdWords = {
  en: "{documents} is at another price than {receipts}, and {amount} is open on goods received, not yet invoiced (3389). Pacioli can't check these goods.",
  vi: '{documents} có giá khác với {receipts}, và {amount} còn treo ở hàng đã nhận, chưa có hóa đơn (3389). Pacioli không kiểm tra được số hàng này.',
  pl: '{documents} ma inną cenę niż {receipts}, a {amount} pozostaje na koncie towarów otrzymanych, jeszcze niezafakturowanych (3389). Pacioli nie może sprawdzić tego towaru.',
};
const AMOUNT_UNKNOWN: HouseholdWords = {
  en: "Goods of {receipts}: the VAT or discount on {documents} isn't all in the right place in the books, and Pacioli can't tell the amount.",
  vi: 'Hàng của {receipts}: thuế GTGT hoặc chiết khấu trên {documents} chưa nằm hết đúng chỗ trong sổ, và Pacioli không xác định được số tiền.',
  pl: 'Towar z {receipts}: VAT lub rabat z {documents} nie jest w całości we właściwym miejscu w księgach, a Pacioli nie może ustalić kwoty.',
};
const CANT_TELL: HouseholdWords = {
  en: "Pacioli can't check whether the VAT or discount is in the right place for the goods of: {list}.",
  vi: 'Pacioli không kiểm tra được thuế GTGT hoặc chiết khấu có nằm đúng chỗ hay không đối với hàng của: {list}.',
  pl: 'Pacioli nie może sprawdzić, czy VAT lub rabat jest we właściwym miejscu dla towaru z: {list}.',
};
const ASK: HouseholdWords = {
  en: 'Ask your accountant. If they have corrected it within this period already, nothing is left to do.',
  vi: 'Hãy hỏi kế toán. Nếu kế toán đã sửa ngay trong kỳ này rồi thì không cần làm gì thêm.',
  pl: 'Zapytaj księgowego. Jeśli już to skorygował w tym okresie, nie trzeba nic więcej robić.',
};
const ASK_STOCK: HouseholdWords = {
  en: "To correct the stock, the goods go out and in again on one day, in at the right value. The other account is the cost account named above, or 632 if none is named. A journal entry on the stock account doesn't change what they cost when they are sold.",
  vi: 'Để sửa hàng tồn kho, hãy xuất rồi nhập lại số hàng đó trong cùng một ngày, nhập theo giá trị đúng. Tài khoản đối ứng là tài khoản chi phí nêu trên, hoặc 632 nếu không nêu tài khoản nào. Bút toán trên tài khoản hàng tồn kho không làm thay đổi giá vốn khi bán.',
  pl: 'Aby skorygować zapas, towar wydaje się i przyjmuje ponownie tego samego dnia, po prawidłowej wartości. Konto przeciwstawne to konto kosztów podane wyżej albo 632, jeśli żadnego nie podano. Zapis na koncie zapasów nie zmienia kosztu przy sprzedaży.',
};
// Issue 357: 3389, after the stock, or by itself.
const ASK_OPEN_AFTER: HouseholdWords = {
  en: 'To correct 3389, make a journal entry between the same cost account and 3389, after the stock and on the same day, for the amount given for 3389.',
  vi: 'Để sửa 3389, hãy lập một bút toán giữa chính tài khoản chi phí đó và 3389, sau khi sửa hàng tồn kho và trong cùng ngày, theo số tiền nêu cho 3389.',
  pl: 'Aby skorygować 3389, zrób zapis między tym samym kontem kosztów a 3389, po korekcie zapasu i tego samego dnia, na kwotę podaną dla 3389.',
};
const ASK_OPEN_ALONE: HouseholdWords = {
  en: 'To correct 3389, make a journal entry between the cost account named above (632 if none is named) and 3389, for the amount given for 3389.',
  vi: 'Để sửa 3389, hãy lập một bút toán giữa tài khoản chi phí nêu trên (632 nếu không nêu tài khoản nào) và 3389, theo số tiền nêu cho 3389.',
  pl: 'Aby skorygować 3389, zrób zapis między kontem kosztów podanym wyżej (632, jeśli żadnego nie podano) a 3389, na kwotę podaną dla 3389.',
};
const ASK_OPEN: HouseholdWords = {
  en: "If it has too much on its debit side, credit 3389; if too little, debit it. Put the number of the goods receipt in the entry's reference, and make one entry for each receipt. If two cost accounts are named, your accountant shares the amount between them in that one entry. The line ends when that one entry gives each account its right amount. If 3389 is corrected already with another split, the line stays: don't make the entry again. Your accountant only checks what each cost account got.",
  vi: 'Nếu thừa bên Nợ thì ghi Có 3389; nếu thiếu thì ghi Nợ 3389. Ghi số phiếu nhập vào phần tham chiếu của bút toán, mỗi phiếu nhập một bút toán. Nếu có hai tài khoản chi phí được nêu, kế toán phân bổ số tiền giữa hai tài khoản đó ngay trong một bút toán này. Dòng này hết khi một bút toán đó ghi đúng số tiền cho từng tài khoản. Nếu 3389 đã được sửa rồi nhưng phân bổ khác, thì dòng này vẫn còn: đừng lập lại bút toán. Kế toán chỉ kiểm tra số tiền đã ghi cho từng tài khoản chi phí.',
  pl: 'Jeśli po stronie Wn jest za dużo, uznaj 3389; jeśli za mało, obciąż je. W polu referencji zapisu podaj numer przyjęcia i zrób osobny zapis dla każdego przyjęcia. Jeśli podano dwa konta kosztów, księgowy rozdziela kwotę między nie w tym jednym zapisie. Pozycja znika, gdy ten jeden zapis przypisuje każdemu kontu prawidłową kwotę. Jeśli 3389 jest już skorygowane, ale w innym podziale, pozycja pozostaje: nie rób tego zapisu ponownie. Księgowy sprawdza tylko, ile trafiło na każde konto kosztów.',
};
const ASK_OPEN_ALL: HouseholdWords = {
  en: 'The line changes only when all the entries are in.',
  vi: 'Dòng này chỉ thay đổi khi đã có đủ các bút toán.',
  pl: 'Pozycja zmieni się dopiero, gdy będą wszystkie zapisy.',
};
const ASK_LOTS: HouseholdWords = {
  en: 'Goods of different cost go in on lines of their own, the oldest first, each at its own right cost. Together they make the right amount above.',
  vi: 'Hàng có giá vốn khác nhau phải nhập lại trên các dòng riêng, lô cũ nhất trước, mỗi dòng theo đúng giá vốn của lô đó. Cộng lại phải bằng số đúng nêu trên.',
  pl: 'Towar o różnym koszcie przyjmuje się w osobnych wierszach, od najstarszego, każdy po jego prawidłowym koszcie. Razem daje to prawidłową kwotę podaną wyżej.',
};
const ASK_NONE_LEFT: HouseholdWords = {
  en: "Where none are left, the simplest way is to cancel the bill dated after the goods left and enter it again from its receipt, with the same date, number and price. Do this only if the bill isn't paid. If it is paid, or Pacioli refuses the cancel, don't cancel any sales for it: one unit comes in at 0 and goes out again on the same day, both on the cost account named above. That takes the amount out of the stock; a journal entry on the stock account would leave it in the stock's list. No goods move, so keep a note with both papers that says so and names the receipt. Goods with serial numbers need a new number for it.",
  vi: 'Ở nơi không còn hàng, cách đơn giản nhất là hủy hóa đơn có ngày sau ngày xuất hàng, rồi nhập lại hóa đơn đó từ phiếu nhập với cùng ngày, số và giá. Chỉ làm vậy nếu hóa đơn chưa thanh toán. Nếu đã thanh toán, hoặc Pacioli từ chối hủy, đừng hủy chứng từ bán hàng nào: hãy nhập một đơn vị với giá trị 0 rồi xuất lại ngay trong ngày, cả hai đều ghi vào tài khoản chi phí nêu trên. Như vậy số tiền còn sót được đưa ra khỏi hàng tồn kho; bút toán trên tài khoản hàng tồn kho sẽ để số tiền đó lại trong danh sách hàng tồn kho. Không có hàng thực nhập hay thực xuất, nên hãy lưu kèm hai phiếu một bản giải trình nêu rõ điều đó và số phiếu nhập gốc. Hàng có số sê-ri thì cần một số mới cho việc này.',
  pl: 'Gdzie nic nie zostało, najprościej jest anulować fakturę z datą późniejszą niż wydanie towaru i wprowadzić ją ponownie z jej przyjęcia, z tą samą datą, numerem i ceną. Tylko wtedy, gdy faktura nie jest zapłacona. Jeśli jest zapłacona albo Pacioli odmawia anulowania, nie anuluj z tego powodu żadnej sprzedaży: przyjmuje się jedną sztukę po wartości 0 i wydaje ją tego samego dnia, oba razy na konto kosztów wymienione wyżej. To usuwa kwotę z zapasu; zapis na koncie zapasów zostawiłby ją na liście zapasów. Towar się nie przemieszcza, więc do obu dokumentów dołącz notatkę, która to wyjaśnia i podaje numer przyjęcia. Towar z numerami seryjnymi wymaga do tego nowego numeru.',
};
const ASK_SHARED: HouseholdWords = {
  en: "If the bill can't be entered again, share the units in the proportion of the amounts above: for 30,000 and 10,000, 4 come in at 0, 3 go out on the first account and 1 on the second.",
  vi: 'Nếu không nhập lại được hóa đơn, hãy chia số đơn vị theo tỷ lệ các số tiền nêu trên: ví dụ với 30.000 và 10.000 thì nhập 4 đơn vị giá trị 0, xuất 3 vào tài khoản thứ nhất và 1 vào tài khoản thứ hai.',
  pl: 'Jeśli faktury nie można wprowadzić ponownie, podziel sztuki proporcjonalnie do kwot powyżej: przy 30 000 i 10 000 przyjmuje się 4 sztuki po wartości 0, a wydaje 3 na pierwsze konto i 1 na drugie.',
};
const FILED: HouseholdWords = {
  en: '03/TNDN for {year} is recorded as filed on {date}. Ask your accountant before anything is changed.',
  vi: 'Tờ khai 03/TNDN của {year} được ghi nhận đã nộp ngày {date}. Hãy hỏi kế toán trước khi thay đổi.',
  pl: '03/TNDN za {year} jest zapisane jako złożone {date}. Zapytaj księgowego, zanim cokolwiek zmienisz.',
};
const MAYBE_FILED: HouseholdWords = {
  en: 'If a return for {year} is filed already, ask your accountant before anything is changed.',
  vi: 'Nếu đã nộp tờ khai của {year}, hãy hỏi kế toán trước khi thay đổi.',
  pl: 'Jeśli zeznanie za {year} jest już złożone, zapytaj księgowego, zanim cokolwiek zmienisz.',
};
const AVERAGE: HouseholdWords = {
  en: "At average cost, a difference that only comes from sharing a bill's VAT by day isn't named here (issue 305).",
  vi: 'Với phương pháp bình quân, chênh lệch chỉ do phân bổ thuế GTGT của hóa đơn theo ngày không được nêu ở đây (issue 305).',
  pl: 'Przy średnim koszcie nie wymienia się tu różnicy, która wynika tylko z podziału VAT z faktury według dni (issue 305).',
};

const RETURNED: HouseholdWords = {
  en: "First in, first out: a difference that only comes from how Pacioli values goods a customer sent back isn't named here.",
  vi: 'Với phương pháp nhập trước, xuất trước, chênh lệch chỉ do cách Pacioli tính giá hàng khách trả lại không được nêu ở đây.',
  pl: 'Przy metodzie FIFO nie wymienia się tu różnicy, która wynika tylko z tego, jak Pacioli wycenia towar zwrócony przez klienta.',
};

/** The financial year, by its number or, not from January, by its first day. */
function yearWords(yearStart: string): HouseholdWords {
  const y = yearStart.slice(0, 4);
  if (yearStart.endsWith('-01-01')) return { en: y, vi: `năm ${y}`, pl: y };
  const from = ddmmyyyy(yearStart);
  return {
    en: `the year from ${from}`,
    vi: `năm tài chính từ ${from}`,
    pl: `rok od ${from}`,
  };
}

const nameAndDate = (entries: Pick<Correction, 'name' | 'date'>[]) =>
  entries.map(({ name, date }) => ({ name, date }));
const named = (entries: Pick<Correction, 'name' | 'date'>[]) =>
  entries.map((e) => `${e.name} (${ddmmyyyy(e.date)})`).join(', ');

/** The words of the amounts of one line. */
function amountWords(
  fyo: Fyo,
  line: Pick<WrongAmounts, 'stock' | 'open' | 'moved'>,
  cost: { account: string; amount: Money }[],
  yearStart: string,
  toDate: string,
  /** The cost accounts of earlier years that `cost` doesn't name. */
  earlier: string[] = []
): HouseholdWords[] {
  const year = yearWords(yearStart);
  const text = (m: Money) => amountIn(fyo, m.abs());
  const moved = line.moved
    .filter((m) => m.yearStart === null || m.yearStart === yearStart)
    .map((m) => m.document);
  return [
    ...cost.map((c) =>
      fillReturnWords(c.amount.isNegative() ? COST_LOW : COST_HIGH, {
        year,
        account: c.account,
        amount: text(c.amount),
      })
    ),
    ...line.stock.flatMap((s) => [
      fillReturnWords(STOCK, {
        item: s.batch ? `${s.item} (${s.batch})` : s.item,
        location: s.location,
        units: String(s.units),
        date: ddmmyyyy(toDate),
        booked: amountIn(fyo, s.booked),
        right: amountIn(fyo, s.right),
      }),
      ...(s.lots.length
        ? [fillReturnWords(LOTS, { list: lotWords(fyo, s.lots) })]
        : []),
    ]),
    ...(earlier.length
      ? [fillReturnWords(EARLIER_COST, { accounts: earlier.join(', ') })]
      : []),
    ...line.open.map((o) =>
      fillReturnWords(o.amount.isNegative() ? OPEN_LESS : OPEN_MORE, {
        amount: text(o.amount),
        receipt: o.receipt,
      })
    ),
    ...(moved.length
      ? [
          fillReturnWords(COUNTED, {
            documents: [...new Set(moved)].sort().join(', '),
          }),
        ]
      : []),
  ];
}

function lotWords(
  fyo: Fyo,
  lots: WrongAmounts['stock'][number]['lots']
): HouseholdWords {
  const all = lots.map((l) =>
    fillReturnWords(LOT, {
      units: String(l.units),
      amount: amountIn(fyo, l.right),
    })
  );
  const list = (of: keyof HouseholdWords) => all.map((w) => w[of]).join(', ');
  return { en: list('en'), vi: list('vi'), pl: list('pl') };
}

/**
 * Whether entering the cancelled bill again from its receipt, at the
 * receipt's price, puts the books right: issue 330's own answer for such a
 * bill, made here and never saved.
 */
async function isRepairable(fyo: Fyo, receipts: string[]): Promise<boolean> {
  for (const name of receipts) {
    const receipt = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseReceipt,
      name
    )) as StockTransfer;
    const bill = await receipt.getInvoice();
    const kept = bill && (await keptVat(fyo, name, bill));
    if (!kept || kept.unknown.length || !kept.at.size) return false;
  }
  return true;
}

export interface WrongAmountOptions {
  /** On a return: what the return takes is said too. */
  isReturn?: boolean;
  /** A return on the year's result: only what changes the year's costs. */
  costOnly?: boolean;
  /** `allGoneParts`, when it was read already. */
  gone?: GonePart[];
}

/** What is wrong in the financial year of `toDate`, up to that day, or null. */
export async function wrongAmountList(
  fyo: Fyo,
  toDate: string,
  options: WrongAmountOptions = {}
): Promise<WrongAmountList | null> {
  const found = await wrongAmounts(fyo, toDate, options.gone);
  if (!found.length) return null;
  const yearStart = await costYearStart(fyo, toDate);
  const year = yearWords(yearStart);
  const entries = await entriesOnOpenGoods(fyo, '9999-12-31');
  const open = found.some((f) => f.cant === 'price')
    ? (await receivedNotBilled(fyo, toDate)).receipts
    : [];
  const lines: WrongAmountLine[] = [];
  const cant: WrongAmounts[] = [];
  let isStock = false;
  let isLots = false;
  let isNoneLeft = false;
  let isShared = false;
  let isOpen = false;
  let isOpenMany = false;
  let isCostUnknown = false;
  // Stock that is wrong here can be right by now: it isn't corrected twice.
  let today: WrongAmounts[] | null = null;
  /** Goods can have come in since, and then go out and in themselves. */
  const unitsNow = (s: WrongAmounts['stock'][number]) =>
    today
      ?.flatMap((x) => x.stock)
      .find(
        (x) =>
          x.item === s.item && x.location === s.location && x.batch === s.batch
      )?.units ?? s.units;
  const itsToday = async (f: WrongAmounts) => {
    today ??= await wrongAmounts(fyo, undefined, options.gone);
    return today.filter((x) => x.receipts.some((r) => f.receipts.includes(r)));
  };
  const isRightToday = async (f: WrongAmounts) =>
    !(await itsToday(f)).some((x) => x.cant || x.stock.length);
  /**
   * Issue 357: whether 3389 is off by the same today. If not, an entry for
   * this period's amount would make it wrong.
   */
  const isOpenToday = async (f: WrongAmounts) => {
    const its = (await itsToday(f)).filter(
      (x) => !x.cant && !correctedBy(fyo, x, entries, today ?? []).done
    );
    return f.open.every((o) =>
      its.some((x) =>
        x.open.some((y) => y.receipt === o.receipt && y.amount.eq(o.amount))
      )
    );
  };

  for (const f of found) {
    const base = {
      receipts: f.receipts,
      documents: f.documents,
      cost: [],
      stock: [],
      open: [],
      entries: [],
      possible: [],
    };
    const fill = {
      receipts: f.receipts.join(', '),
      documents: f.documents.join(', '),
    };
    if (f.cant) {
      const isHere = f.years.includes(yearStart);
      if (!isHere && (options.costOnly || !f.left)) continue;
      if (f.cant === 'price') {
        const sum = open
          .filter((r) => f.receipts.includes(r.receipt))
          .reduce((a, r) => a.add(r.open), fyo.pesa(0));
        lines.push({
          ...base,
          state: 'price',
          reason: f.cant,
          words: fillReturnWords(PRICE, {
            ...fill,
            amount: amountIn(fyo, sum.abs()),
          }),
        });
      } else if (f.cant === 'twoAverages')
        lines.push({
          ...base,
          state: 'amountUnknown',
          reason: f.cant,
          words: fillReturnWords(AMOUNT_UNKNOWN, fill),
        });
      else cant.push(f);
      continue;
    }

    const cost = f.cost.filter((c) => c.yearStart === yearStart);
    const inTime = correctedBy(
      fyo,
      f,
      entries.filter((e) => e.date <= toDate),
      found
    );
    // All of it is taken back on the last day.
    if (inTime.done) {
      const here = inTime.entries.filter((e) => e.date >= yearStart);
      if (!here.length) continue;
      const by = new Map<string, Money>();
      for (const { account, amount } of here.flatMap((e) => e.cost))
        by.set(account, (by.get(account) ?? fyo.pesa(0)).add(amount));
      const its = [...by]
        .filter(([, amount]) => !amount.isZero())
        .map(([account, amount]) => ({ account, amount }));
      lines.push({
        ...base,
        state: cost.length ? 'corrected' : 'correctsEarlier',
        ...(cost.length
          ? {}
          : {
              cost: its.map((c) => ({
                account: c.account,
                amount: moneyToString(c.amount),
              })),
            }),
        entries: nameAndDate(here),
        words: cost.length
          ? fillReturnWords(CORRECTED, { ...fill, entries: named(here) })
          : joinWords([
              fillReturnWords(CORRECTS_EARLIER, {
                ...fill,
                entries: named(here),
              }),
              ...amountWords(
                fyo,
                { stock: [], open: [], moved: [] },
                its,
                yearStart,
                toDate
              ),
              ONLY_TOGETHER,
            ]),
      });
      continue;
    }
    const by = correctedBy(fyo, f, entries, found);
    if (by.off) {
      const isCost =
        cost.length > 0 ||
        by.entries.some((e) => e.date >= yearStart && e.date <= toDate);
      if (options.costOnly && !isCost) continue;
      isCostUnknown ||= isCost;
      lines.push({
        ...base,
        state: 'open',
        entries: nameAndDate(by.entries),
        words: fillReturnWords(ENTRIES_OFF, {
          named: by.off.documents.join(', '),
          entries: named(by.entries),
          amount: amountIn(fyo, by.off.amount),
        }),
      });
      continue;
    }
    if (!cost.length && (options.costOnly || !(f.stock.length + f.open.length)))
      continue;
    const isCancelled = f.cancelled.length > 0;
    const isAgain = isCancelled && (await isRepairable(fyo, f.unbilled));
    // The stock went out and in again this year: earlier ones are off by it.
    const isEvened =
      !f.stock.length &&
      !f.open.length &&
      f.cost.length > cost.length &&
      f.cost.reduce((a, c) => a.add(c.amount), fyo.pesa(0)).isZero();
    const state: WrongAmountState = by.done
      ? 'correctedLater'
      : isEvened
      ? 'correctsEarlier'
      : isCancelled
      ? 'cancelled'
      : 'open';
    const isStockRight =
      (state === 'open' || state === 'cancelled') &&
      f.stock.length > 0 &&
      (await isRightToday(f));
    if (state === 'open' && f.stock.length && !isStockRight) {
      for (const s of f.stock)
        if (s.units || unitsNow(s)) isStock = true;
        else if (!s.booked.isNegative()) {
          isNoneLeft = true;
          isShared ||= cost.length > 1;
        }
      isLots ||= f.stock.some((s) => s.lots.length);
    }
    const isOpenStill =
      state === 'open' && f.open.length > 0 && (await isOpenToday(f));
    isOpen ||= isOpenStill;
    isOpenMany ||= isOpenStill && f.open.length > 1;
    const earlier =
      state === 'open'
        ? f.cost
            .map((c) => c.account)
            .filter((a) => !cost.some((c) => c.account === a))
        : [];
    const [inPeriod, after] = [true, false].map((x) =>
      by.possible.filter((e) => e.date <= toDate === x)
    );
    const documents = isCancelled ? f.cancelled : f.documents;
    lines.push({
      state,
      receipts: f.receipts,
      documents,
      cost: cost.map((c) => ({
        account: c.account,
        amount: moneyToString(c.amount),
      })),
      stock: f.stock.map((s) => ({
        item: s.item,
        location: s.location,
        ...(s.batch ? { batch: s.batch } : {}),
        units: s.units,
        booked: moneyToString(s.booked),
        right: moneyToString(s.right),
        ...(s.lots.length
          ? {
              lots: s.lots.map((l) => ({
                units: l.units,
                right: moneyToString(l.right),
              })),
            }
          : {}),
      })),
      open: f.open.map((o) => ({
        receipt: o.receipt,
        amount: moneyToString(o.amount),
      })),
      entries: nameAndDate(by.entries),
      possible: nameAndDate(by.possible),
      words: joinWords([
        fillReturnWords(
          !isCancelled ? INTRO : isAgain ? CANCELLED : CANCELLED_MIXED,
          {
            receipts: (isCancelled ? f.unbilled : f.receipts).join(', '),
            documents: documents.join(', '),
          }
        ),
        ...(isCancelled ? [WITHOUT] : []),
        ...amountWords(fyo, f, cost, yearStart, toDate, [...new Set(earlier)]),
        ...(by.done
          ? [
              fillReturnWords(CORRECTED_LATER, {
                entries: named(by.entries.filter((e) => e.date > toDate)),
              }),
            ]
          : isEvened
          ? [EVENED, ONLY_TOGETHER]
          : [
              ...(isStockRight ? [STOCK_RIGHT_LATER] : []),
              ...(state === 'open' && f.open.length && !isOpenStill
                ? [OPEN_NOT_TODAY]
                : []),
              ...(inPeriod.length
                ? [fillReturnWords(POSSIBLE, { entries: named(inPeriod) })]
                : []),
              ...(after.length
                ? [fillReturnWords(POSSIBLE_LATER, { entries: named(after) })]
                : []),
            ]),
      ]),
    });
  }

  if (cant.length)
    lines.push({
      state: 'cantTell',
      receipts: cant.flatMap((f) => f.receipts),
      documents: cant.flatMap((f) => f.documents),
      cost: [],
      stock: [],
      open: [],
      entries: [],
      possible: [],
      words: fillReturnWords(CANT_TELL, {
        list: cant
          .map((f) =>
            f.documents.length
              ? `${f.receipts.join(', ')} (${f.documents.join(', ')})`
              : f.receipts.join(', ')
          )
          .join('; '),
      }),
    });
  if (!lines.length) return null;

  const toCheck = lines.filter(
    (x) => x.state !== 'corrected' && x.state !== 'correctsEarlier'
  );
  if (!toCheck.length) return { count: 0, lines, advice: null, steps: [] };
  // Filings are kept by the year the financial year ends in.
  const { end } = await fiscalYearOf(fyo, toDate);
  const filed = (await filingsOf(fyo, end.slice(0, 4))).citFinalization;
  const steps = [
    [
      ASK,
      ...(!isCostUnknown && !toCheck.some((x) => x.cost.length)
        ? []
        : filed
        ? [fillReturnWords(FILED, { year, date: ddmmyyyy(filed.filedOn) })]
        : [fillReturnWords(MAYBE_FILED, { year })]),
      ...(options.isReturn ? [AS_IN_BOOKS] : []),
    ],
    isStock ? [ASK_STOCK, ...(isLots ? [ASK_LOTS] : [])] : [],
    isNoneLeft ? [ASK_NONE_LEFT, ...(isShared ? [ASK_SHARED] : [])] : [],
    isOpen
      ? [
          isStock ? ASK_OPEN_AFTER : ASK_OPEN_ALONE,
          ASK_OPEN,
          ...(isOpenMany ? [ASK_OPEN_ALL] : []),
        ]
      : [],
    valuationMethodOf(fyo) === ValuationMethod.MovingAverage
      ? [AVERAGE]
      : (await hasMixedReturn(fyo, toDate))
      ? [RETURNED]
      : [],
  ]
    .filter((x) => x.length)
    .map(joinWords);
  return { count: toCheck.length, lines, advice: joinWords(steps), steps };
}
