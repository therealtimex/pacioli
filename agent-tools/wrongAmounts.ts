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
import { returnsOfMixedSales } from 'models/inventory/customerReturns';
import type { GonePart } from 'models/inventory/goneGoods';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import {
  asRightLine,
  namedThoughRight,
} from 'models/inventory/entriesThoughRight';
import { valuationMethodOf } from 'models/inventory/valuation';
import { ValuationMethod } from 'models/inventory/types';
import { keptVat } from 'models/inventory/keptVat';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { leftByDocuments } from 'models/inventory/openAfterBills';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { asLine } from 'models/inventory/openAfterReturns';
import { raisedByReturn } from 'models/inventory/raisedByReturn';
import {
  costYearStart,
  hasMixedReturn,
  wrongAmounts,
} from 'models/inventory/wrongAmounts';
import type { CantTell, WrongAmounts } from 'models/inventory/wrongAmounts';
import {
  correctedAll,
  entriesOnOpenGoods,
  withCostEntries,
} from 'models/inventory/wrongAmountsCorrected';
import type {
  Corrected,
  Correction,
  Entry,
  Offer,
} from 'models/inventory/wrongAmountsCorrected';
import { entriesFor, sharesOf } from 'models/inventory/wrongAmountsShares';
import type { Shares } from 'models/inventory/wrongAmountsShares';
import { ModelNameEnum } from 'models/types';
import { filingsOf } from 'models/regionalModels/vn/profitRemittance';
import type { Money } from 'pesa';
import { maybeReplaced } from 'models/inventory/replacedGoods';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, joinWords } from './lateBills';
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
  /**
   * On 3389 on the last day, with the entries that name the receipt: more than
   * 0 is too much on its debit side. `cost` counts those entries too.
   */
  open: { receipt: string; amount: string }[];
  /**
   * Why there are no amounts. `stockAndCost`: only 3389 could be checked, so
   * `cost` and `stock` are empty (issue 368).
   */
  reason?: CantTell | 'stockAndCost';
  /**
   * The accountant's entries. With `open` and no amounts on 3389 or the cost:
   * together they don't clear 3389, or it may be in twice.
   */
  entries: { name: string; date: string }[];
  /** Those that may be one: the same amount, and no number of the receipt. */
  possible: { name: string; date: string; text: string }[];
  /**
   * Issue 476: the same goods came again after some went back. If they were
   * replaced on the same bill, there may be nothing to correct: `words` ask
   * that before the amounts, and nobody corrects anything before the answer.
   */
  maybeReplaced?: { receipt: string; returns: string[]; came: string[] }[];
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
/** Entries between cost accounts, with the receipt's number. */
const COUNTED_BETWEEN: HouseholdWords = {
  en: 'The amounts of the cost accounts count {entries}.',
  vi: 'Số tiền của các tài khoản chi phí đã tính cả {entries}.',
  pl: 'Kwoty kont kosztów uwzględniają {entries}.',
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
// Issue 366: what an entry has to put right is each account over the years.
const TOGETHER: HouseholdWords = {
  en: 'Together with the earlier year: {accounts}.',
  vi: 'Tính chung với năm trước: {accounts}.',
  pl: 'Razem z wcześniejszym rokiem: {accounts}.',
};
const ITS_HIGH: HouseholdWords = {
  en: '{account} ({amount} too high)',
  vi: '{account} (cao hơn số đúng {amount})',
  pl: '{account} (za wysokie o {amount})',
};
const ITS_LOW: HouseholdWords = {
  en: '{account} ({amount} too low)',
  vi: '{account} (thấp hơn số đúng {amount})',
  pl: '{account} (za niskie o {amount})',
};
const OPEN_NOT_TODAY: HouseholdWords = {
  en: "3389 isn't off by this amount today, so make no entry for it here. The list for today says what is still wrong, if anything.",
  vi: 'Hiện 3389 không còn lệch số tiền này nên không lập bút toán cho số tiền này. Danh sách của ngày hôm nay cho biết còn sai gì không.',
  pl: 'Dziś 3389 nie różni się już o tę kwotę, więc nie rób tu dla niej zapisu. Lista na dziś pokazuje, czy coś jest jeszcze błędne.',
};
const CORRECTED: HouseholdWords = {
  en: 'Goods of {receipts}: part of the VAT or discount on {documents} was in the wrong place in the books. It is corrected by {entries}.',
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
  en: "Entries that name {named} move 3389: {entries}. Counting them, 3389 has {amount} too much on its {side} side. Ask your accountant to check them: an entry may be in twice or be for something else, or an entry that takes another back may lack the receipt's number. Make no further entry on 3389 for {receipts} before that.",
  vi: 'Các bút toán có ghi {named} làm thay đổi 3389: {entries}. Tính cả các bút toán này, 3389 đang thừa {amount} bên {side}. Hãy nhờ kế toán kiểm tra: có thể một bút toán bị ghi hai lần hoặc ghi cho việc khác, hoặc bút toán đảo thiếu số phiếu nhập. Trước khi kiểm tra xong, đừng lập thêm bút toán trên 3389 cho {receipts}.',
  pl: 'Zapisy, które podają {named}, zmieniają 3389: {entries}. Po ich uwzględnieniu 3389 ma o {amount} za dużo po stronie {side}. Poproś księgowego o ich sprawdzenie: zapis może być podwójny lub dotyczyć czegoś innego albo zapis cofający inny może nie mieć numeru przyjęcia. Do tego czasu nie rób kolejnych zapisów na 3389 dla {receipts}.',
};
/** Issue 368: the same, where the documents can have left an amount too. */
const OR_DOCUMENTS: HouseholdWords = {
  en: "If they are all right, the documents left this amount as well. Then one more entry for it puts 3389 right: against 632, with the receipt's number in its remark.",
  vi: 'Nếu các bút toán đó đều đúng thì số tiền này là do các chứng từ để lại. Khi đó, lập thêm một bút toán cho số tiền này thì 3389 sẽ đúng: đối ứng với 632, ghi số phiếu nhập vào phần diễn giải.',
  pl: 'Jeśli wszystkie są prawidłowe, tę kwotę zostawiły dokumenty. Wtedy 3389 poprawi jeszcze jeden zapis na tę kwotę: w korespondencji z kontem 632, z numerem przyjęcia w opisie.',
};
const DEBIT_SIDE: HouseholdWords = { en: 'debit', vi: 'Nợ', pl: 'Wn' };
const CREDIT_SIDE: HouseholdWords = { en: 'credit', vi: 'Có', pl: 'Ma' };
// Issue 366: one with the number, and one of the same amount without it.
const TWICE: HouseholdWords = {
  en: "Goods of {receipts}: the correction may be in twice. Counting {entries}, 3389 is right. {possible} has the same amount, but not the receipt's number. If it is a correction too, 3389 has {amount} too much on its {side} side, and one of them has to be taken back. If it is for something else, nothing is left to do. Ask your accountant, and make no further entry on 3389 for {receipts} before that. The line stays in this list also when it is for something else.",
  vi: 'Hàng của {receipts}: có thể bút toán sửa đã bị ghi hai lần. Tính cả {entries}, 3389 đã đúng. {possible} có cùng số tiền nhưng không ghi số phiếu nhập. Nếu đó cũng là bút toán sửa thì 3389 đang thừa {amount} bên {side} và phải hủy hoặc đảo một bút toán. Nếu bút toán đó dành cho việc khác thì không cần làm gì thêm. Hãy hỏi kế toán, và trước đó đừng lập thêm bút toán trên 3389 cho {receipts}. Dòng này vẫn còn trong danh sách kể cả khi bút toán đó dành cho việc khác.',
  pl: 'Towar z {receipts}: korekta może być zapisana dwa razy. Z uwzględnieniem {entries} 3389 jest prawidłowe. {possible} ma tę samą kwotę, ale bez numeru przyjęcia. Jeśli to też korekta, 3389 ma o {amount} za dużo po stronie {side} i jeden z zapisów trzeba cofnąć. Jeśli dotyczy czegoś innego, nie trzeba nic więcej robić. Zapytaj księgowego i do tego czasu nie rób kolejnych zapisów na 3389 dla {receipts}. Ten wiersz zostaje na liście także wtedy, gdy zapis dotyczy czegoś innego.',
};
/** One with the number, and later its exact opposite without it. */
const MAYBE_BACK: HouseholdWords = {
  en: "Goods of {receipts}: the correction may have been taken back. Counting {entries}, 3389 is right. {back} is the exact opposite of a correction, but doesn't have the receipt's number. If it takes the correction back, 3389 has {amount} too much on its {side} side, and {names} has to be cancelled, or taken back by an entry that gives the number {names} and not the receipt's. If it is for something else, nothing is left to do. Ask your accountant, and make no further entry on 3389 for {receipts} before that. The line stays in this list also when it is for something else.",
  vi: 'Hàng của {receipts}: có thể bút toán sửa đã bị đảo lại. Tính cả {entries}, 3389 đã đúng. {back} ngược hoàn toàn với một bút toán sửa nhưng không ghi số phiếu nhập. Nếu đó là bút toán đảo thì 3389 đang thừa {amount} bên {side} và phải hủy {names}, hoặc đảo bằng một bút toán ghi số {names} và không ghi số phiếu nhập. Nếu bút toán đó dành cho việc khác thì không cần làm gì thêm. Hãy hỏi kế toán, và trước đó đừng lập thêm bút toán trên 3389 cho {receipts}. Dòng này vẫn còn trong danh sách kể cả khi bút toán đó dành cho việc khác.',
  pl: 'Towar z {receipts}: korekta mogła zostać cofnięta. Z uwzględnieniem {entries} 3389 jest prawidłowe. {back} to dokładna odwrotność korekty, ale bez numeru przyjęcia. Jeśli cofa korektę, 3389 ma o {amount} za dużo po stronie {side} i trzeba anulować {names} albo cofnąć zapisem, który podaje numer {names}, a nie numer przyjęcia. Jeśli dotyczy czegoś innego, nie trzeba nic więcej robić. Zapytaj księgowego i do tego czasu nie rób kolejnych zapisów na 3389 dla {receipts}. Ten wiersz zostaje na liście także wtedy, gdy zapis dotyczy czegoś innego.',
};
/** After both TWICE and MAYBE_BACK, when their amounts add up to nothing. */
const BACK_AND_NEW: HouseholdWords = {
  en: "If {names} takes the correction back and {new} is the new one, 3389 is right: don't cancel only one of them, and make no entry between the cost accounts before your accountant has looked.",
  vi: 'Nếu {names} đảo bút toán sửa và {new} là bút toán sửa mới thì 3389 đã đúng: đừng chỉ hủy một trong hai, và đừng lập bút toán chuyển giữa các tài khoản chi phí trước khi kế toán kiểm tra.',
  pl: 'Jeśli {names} cofa korektę, a {new} jest nową korektą, 3389 jest prawidłowe: nie anuluj tylko jednego z tych zapisów i nie rób zapisu między kontami kosztów, zanim księgowy tego nie sprawdzi.',
};
/** After MAYBE and what follows from it. */
const OPPOSITE: HouseholdWords = {
  en: "But the exact opposite is in the books too, also without the receipt's number: {back}. An entry that was cancelled out this way hasn't corrected {receipts}. Only your accountant can tell.",
  vi: 'Tuy nhiên, trong sổ cũng có bút toán ngược hoàn toàn, cũng thiếu số phiếu nhập: {back}. Bút toán nào đã bị đảo như vậy thì chưa sửa 3389 cho {receipts}. Chỉ kế toán mới xác định được.',
  pl: 'Jednak w księgach jest też dokładna odwrotność, również bez numeru przyjęcia: {back}. Zapis, który został w ten sposób cofnięty, nie skorygował 3389 dla {receipts}. Może to ocenić tylko księgowy.',
};
/** After TWICE and OPEN_DONE_MAYBE. */
const TWICE_OPPOSITE: HouseholdWords = {
  en: "But the exact opposite is in the books too, also without the receipt's number: {back}. If the two cancel each other out, the correction isn't in twice and 3389 is right: don't cancel only one of them.",
  vi: 'Tuy nhiên, trong sổ cũng có bút toán ngược hoàn toàn, cũng thiếu số phiếu nhập: {back}. Nếu hai bút toán này triệt tiêu nhau thì bút toán sửa không bị ghi hai lần và 3389 đã đúng: đừng chỉ hủy một trong hai.',
  pl: 'Jednak w księgach jest też dokładna odwrotność, również bez numeru przyjęcia: {back}. Jeśli te dwa zapisy się znoszą, korekta nie jest zapisana dwa razy i 3389 jest prawidłowe: nie anuluj tylko jednego z nich.',
};
/** After CORRECTED_LATER: what is in doubt here was taken back since. */
const NOT_AS_WELL: HouseholdWords = {
  en: "Don't cancel {names} as well.",
  vi: 'Đừng hủy thêm {names}.',
  pl: 'Nie anuluj już {names}.',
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
// Issue 366: an entry of the amount without the number comes first in its line.
const MAYBE: HouseholdWords = {
  en: "{entries} may have corrected 3389 for {receipt} already: the amount is the same, but the receipt's number is missing. Make no further entry on 3389 for it before your accountant has looked.",
  vi: '{entries} có thể đã sửa 3389 cho {receipt}: số tiền giống nhau nhưng thiếu số phiếu nhập. Đừng lập thêm bút toán trên 3389 cho phiếu nhập này trước khi kế toán kiểm tra.',
  pl: '{entries}: możliwe, że 3389 dla {receipt} jest już tym skorygowane. Kwota jest ta sama, ale brakuje numeru przyjęcia. Nie rób kolejnych zapisów na 3389 dla tego przyjęcia, zanim księgowy tego nie sprawdzi.',
};
const IT_FITS: HouseholdWords = {
  en: '{entries} fits {receipts} and can be the correction for only one of them.',
  vi: '{entries} khớp với {receipts} nhưng chỉ có thể là bút toán sửa cho một phiếu nhập.',
  pl: '{entries} pasuje do {receipts}, a może być korektą tylko dla jednego z tych przyjęć.',
};
const ONLY_ONE: HouseholdWords = {
  en: 'If more than one of them is the correction, it is in twice, and one has to be taken back.',
  vi: 'Nếu có hơn một bút toán là bút toán sửa thì đã bị ghi hai lần và phải hủy hoặc đảo một bút toán.',
  pl: 'Jeśli więcej niż jeden z nich to korekta, jest ona zapisana dwa razy i jeden zapis trzeba cofnąć.',
};
const IF_IT_IS: HouseholdWords = {
  en: 'If it is the correction, nothing is left to do.',
  vi: 'Nếu đó là bút toán sửa thì không cần làm gì thêm.',
  pl: 'Jeśli to korekta, nie trzeba nic więcej robić.',
};
const IF_IT_IS_3389: HouseholdWords = {
  en: 'If it is the correction, nothing is left to do on 3389.',
  vi: 'Nếu đó là bút toán sửa thì không cần làm gì thêm trên 3389.',
  pl: 'Jeśli to korekta, na 3389 nie trzeba nic więcej robić.',
};
/** After it, when the entry is on other cost accounts. */
const THEN_STILL_OFF: HouseholdWords = {
  en: "But the cost accounts are then still off: {accounts}. An entry between them, without 3389 and with the receipt's number, puts that right.",
  vi: 'Nhưng khi đó các tài khoản chi phí vẫn sai: {accounts}. Một bút toán chuyển giữa các tài khoản này, không dùng 3389 và có ghi số phiếu nhập, sẽ sửa được.',
  pl: 'Konta kosztów są jednak wtedy nadal błędne: {accounts}. Naprawi to zapis między nimi, bez 3389 i z numerem przyjęcia.',
};
const IF_IT_IS_LATER: HouseholdWords = {
  en: 'If {entries} is the correction, it stays wrong here, because it is dated after this period.',
  vi: 'Nếu {entries} là bút toán sửa thì trong kỳ này vẫn sai, vì bút toán có ngày sau kỳ này.',
  pl: 'Jeśli {entries} to korekta, tutaj pozostaje błąd, bo ma datę po tym okresie.',
};
const IF_IT_ISNT: HouseholdWords = {
  en: "If it isn't, 3389 is still wrong: {do} against {accounts}, and put {receipt} in the entry's reference.",
  vi: 'Nếu không phải thì 3389 vẫn sai: {do}, đối ứng với {accounts}, và ghi {receipt} vào phần tham chiếu của bút toán.',
  pl: 'Jeśli nie, 3389 jest nadal błędne: {do} w korespondencji z {accounts} i podaj {receipt} w polu referencji zapisu.',
};
const CREDIT_3389: HouseholdWords = {
  en: 'credit 3389 for {amount}',
  vi: 'hãy ghi Có 3389 {amount}',
  pl: 'uznaj 3389 kwotą {amount}',
};
const DEBIT_3389: HouseholdWords = {
  en: 'debit 3389 for {amount}',
  vi: 'hãy ghi Nợ 3389 {amount}',
  pl: 'obciąż 3389 kwotą {amount}',
};
const SAME_AS_STOCK: HouseholdWords = {
  en: 'the same cost account as for the stock',
  vi: 'chính tài khoản chi phí dùng khi sửa hàng tồn kho',
  pl: 'tym samym kontem kosztów co przy zapasie',
};
const IF_IT_ISNT_BELOW: HouseholdWords = {
  en: "If it isn't, the rest of this says what to do.",
  vi: 'Nếu không phải thì phần còn lại của dòng này cho biết phải làm gì.',
  pl: 'Jeśli nie, dalsza część mówi, co zrobić.',
};
const NOT_COUNTED: HouseholdWords = {
  en: "What follows doesn't count {entries}.",
  vi: 'Phần sau đây chưa tính {entries}.',
  pl: 'To, co poniżej, nie uwzględnia {entries}.',
};
const NO_TEXT: HouseholdWords = {
  en: 'no reference or remark',
  vi: 'không có tham chiếu hay diễn giải',
  pl: 'bez referencji i uwag',
};
// Issue 366: 3389 is right with them, and something else isn't.
const OPEN_DONE: HouseholdWords = {
  en: '3389 is right for {receipts} with {entries}: make no further entry on it.',
  vi: '3389 đã đúng đối với {receipts} nhờ {entries}: đừng lập thêm bút toán trên 3389.',
  pl: '3389 jest już prawidłowe dla {receipts} dzięki {entries}: nie rób na nim kolejnych zapisów.',
};
/** The same, but one without the receipt's number may be in too. */
const OPEN_DONE_MAYBE: HouseholdWords = {
  en: "Make no further entry on 3389 for {receipts}: {entries} puts it right, but {possible} has the same amount without the receipt's number. If that is a correction too, 3389 has {amount} too much on its {side} side, and one of them has to be taken back. Ask your accountant.",
  vi: 'Đừng lập thêm bút toán trên 3389 cho {receipts}: {entries} đã làm cho 3389 đúng, nhưng {possible} có cùng số tiền mà không ghi số phiếu nhập. Nếu đó cũng là bút toán sửa thì 3389 đang thừa {amount} bên {side} và phải hủy hoặc đảo một bút toán. Hãy hỏi kế toán.',
  pl: 'Nie rób kolejnych zapisów na 3389 dla {receipts}: {entries} sprawia, że jest prawidłowe, ale {possible} ma tę samą kwotę bez numeru przyjęcia. Jeśli to też korekta, 3389 ma o {amount} za dużo po stronie {side} i jeden z zapisów trzeba cofnąć. Zapytaj księgowego.',
};
/** The same, but its exact opposite may have taken it back. */
const OPEN_DONE_BACK: HouseholdWords = {
  en: "Make no further entry on 3389 for {receipts}: {entries} puts it right, but {back} is the exact opposite of a correction, without the receipt's number. If it takes the correction back, 3389 has {amount} too much on its {side} side, and {names} has to be cancelled, or taken back by an entry that gives the number {names} and not the receipt's. Ask your accountant.",
  vi: 'Đừng lập thêm bút toán trên 3389 cho {receipts}: {entries} đã làm cho 3389 đúng, nhưng {back} ngược hoàn toàn với một bút toán sửa mà không ghi số phiếu nhập. Nếu đó là bút toán đảo thì 3389 đang thừa {amount} bên {side} và phải hủy {names}, hoặc đảo bằng một bút toán ghi số {names} và không ghi số phiếu nhập. Hãy hỏi kế toán.',
  pl: 'Nie rób kolejnych zapisów na 3389 dla {receipts}: {entries} sprawia, że jest prawidłowe, ale {back} to dokładna odwrotność korekty bez numeru przyjęcia. Jeśli cofa korektę, 3389 ma o {amount} za dużo po stronie {side} i trzeba anulować {names} albo cofnąć zapisem, który podaje numer {names}, a nie numer przyjęcia. Zapytaj księgowego.',
};
/** The year's result was right all along: a later year has no part in it. */
const SPLIT: HouseholdWords = {
  en: "The amount isn't divided between the cost accounts as the goods were sold or used. Ask your accountant: an entry from one cost account to the other, for the amounts given here, without 3389 and with the receipt's number, puts that right. It has to be dated in {year}. If {year} is closed, don't make it in a later year: that makes the later year wrong too.",
  vi: 'Số tiền chưa được phân bổ giữa các tài khoản chi phí đúng như hàng đã bán hoặc sử dụng. Hãy hỏi kế toán: một bút toán chuyển từ tài khoản chi phí này sang tài khoản kia, theo số tiền nêu ở đây, không dùng 3389 và có ghi số phiếu nhập, sẽ sửa được. Bút toán phải ghi ngày trong {year}. Nếu {year} đã khóa sổ, đừng lập bút toán này trong năm sau, vì như vậy năm sau cũng sai.',
  pl: 'Kwota nie jest rozdzielona między konta kosztów tak, jak towar sprzedano lub zużyto. Zapytaj księgowego: naprawi to zapis z jednego konta kosztów na drugie, na kwoty podane tutaj, bez 3389 i z numerem przyjęcia. Musi mieć datę z okresu {year}. Jeśli ten okres jest zamknięty, nie rób tego zapisu w późniejszym roku, bo wtedy i on będzie błędny.',
};
/** After `TOGETHER`: that one has the amounts. */
const SPLIT_TOGETHER: HouseholdWords = {
  en: "The amount isn't divided between the cost accounts as the goods were sold or used. Ask your accountant: an entry from one cost account to the other, for the amounts given together with the earlier year, without 3389 and with the receipt's number, puts that right. It has to be dated in {year}.",
  vi: 'Số tiền chưa được phân bổ giữa các tài khoản chi phí đúng như hàng đã bán hoặc sử dụng. Hãy hỏi kế toán: một bút toán chuyển từ tài khoản chi phí này sang tài khoản kia, theo số tiền tính chung với năm trước, không dùng 3389 và có ghi số phiếu nhập, sẽ sửa được. Bút toán phải ghi ngày trong {year}.',
  pl: 'Kwota nie jest rozdzielona między konta kosztów tak, jak towar sprzedano lub zużyto. Zapytaj księgowego: naprawi to zapis z jednego konta kosztów na drugie, na kwoty podane razem z wcześniejszym rokiem, bez 3389 i z numerem przyjęcia. Musi mieć datę z okresu {year}.',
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
// Issue 368: goods at several prices went back. On 3389 the documents count.
const LEFT_BACK: HouseholdWords = {
  en: "Some goods of {receipts} went back to the supplier. The documents left an amount on goods received, not yet invoiced (3389) that won't clear by itself: {documents}.",
  vi: 'Một phần hàng của {receipts} đã trả lại nhà cung cấp. Các chứng từ để lại trên tài khoản hàng đã nhận, chưa có hóa đơn (3389) một số tiền sẽ không tự hết: {documents}.',
  pl: 'Część towaru z {receipts} wróciła do dostawcy. Dokumenty zostawiły na koncie towarów otrzymanych, jeszcze niezafakturowanych (3389) kwotę, która nie zniknie sama: {documents}.',
};
const SHARE_BACK: HouseholdWords = {
  en: "Pacioli didn't check the stock and the cost accounts here, so your accountant decides how the other side of the entry is shared. Make the entry against 632 first. For goods that are still in stock, the goods then go out and in again on one day, in at their right value, against 632. For goods that were used, their part goes from 632 to the account they were used on.",
  vi: 'Ở đây Pacioli chưa kiểm tra hàng tồn kho và các tài khoản chi phí, nên kế toán quyết định cách phân bổ bên đối ứng của bút toán. Trước hết hãy lập bút toán đối ứng với 632. Nếu còn hàng trong kho, sau đó xuất rồi nhập lại hàng trong cùng một ngày, nhập theo giá trị đúng, đối ứng với 632. Nếu có hàng đã dùng, phần của số hàng đó được chuyển từ 632 sang tài khoản đã ghi khi dùng hàng.',
  pl: 'Pacioli nie sprawdziło tu zapasu ani kont kosztów, więc o podziale drugiej strony zapisu decyduje księgowy. Najpierw zrób zapis w korespondencji z kontem 632. Towar, który jest jeszcze w magazynie, trzeba potem wydać i przyjąć ponownie tego samego dnia, po prawidłowej wartości, w korespondencji z kontem 632. Część dotyczącą towaru zużytego przenosi się z 632 na konto, na które go zużyto.',
};
/** Before the entry: a note for free goods can clear 3389 by itself. */
const FREE_BACK: HouseholdWords = {
  en: 'If goods that went back were free and have no debit note yet, have one entered for them at price 0 first, and then look here again. 3389 can be right after that, and then it needs no entry.',
  vi: 'Nếu hàng trả lại có hàng miễn phí mà chưa có chứng từ trả lại hàng mua, trước hết hãy nhập chứng từ đó với giá 0 rồi xem lại ở đây. Có thể khi đó 3389 đã đúng và không cần lập bút toán.',
  pl: 'Jeśli wśród zwróconych towarów były bezpłatne i nie ma jeszcze na nie faktury korygującej, najpierw wprowadź ją z ceną 0, a potem sprawdź tu ponownie. 3389 może być wtedy prawidłowe i zapis nie będzie potrzebny.',
};
const RIGHT_3389: HouseholdWords = {
  en: '3389 is right for {receipts}.',
  vi: '3389 đã đúng đối với {receipts}.',
  pl: '3389 jest prawidłowe dla {receipts}.',
};
const REST_UNKNOWN: HouseholdWords = {
  en: "Pacioli can't tell whether the stock and the cost are. If your accountant has looked at them, nothing is left to do. The line can stay.",
  vi: 'Pacioli không xác định được hàng tồn kho và chi phí đã đúng chưa. Nếu kế toán đã kiểm tra thì không cần làm gì thêm. Dòng này có thể vẫn còn.',
  pl: 'Pacioli nie może stwierdzić, czy zapas i koszty też są prawidłowe. Jeśli księgowy je sprawdził, nie trzeba nic więcej robić. Ten wiersz może zostać.',
};
/** Where no entry is asked for. */
const REST_OFF: HouseholdWords = {
  en: "Pacioli can't tell whether the stock and the cost are right.",
  vi: 'Pacioli không xác định được hàng tồn kho và chi phí đã đúng chưa.',
  pl: 'Pacioli nie może stwierdzić, czy zapas i koszty są prawidłowe.',
};
const WAITS: HouseholdWords = {
  en: "Goods of {receipts} went back, and not everything is billed yet, the debit note isn't in yet, or the bill has other prices than the receipt. Until then Pacioli can't tell what is off on 3389: make no entry for it. Look here again after the debit note, or ask your accountant.",
  vi: 'Hàng của {receipts} đã trả lại nhà cung cấp, nhưng chưa có đủ hóa đơn, chưa có chứng từ trả lại hàng mua, hoặc hóa đơn có giá khác phiếu nhập. Khi chưa xong các việc đó, Pacioli không xác định được 3389 lệch bao nhiêu: đừng lập bút toán cho số tiền này. Hãy xem lại ở đây sau khi có chứng từ trả lại hàng mua, hoặc hỏi kế toán.',
  pl: 'Towar z {receipts} wrócił do dostawcy, ale nie wszystko jest jeszcze zafakturowane, nie ma jeszcze faktury korygującej albo faktura ma inne ceny niż przyjęcie. Do tego czasu Pacioli nie może stwierdzić, jaka kwota na 3389 jest błędna: nie rób dla niej zapisu. Sprawdź tu ponownie po fakturze korygującej albo zapytaj księgowego.',
};
/** Another receipt of the same goods waits: an amount here can be that one's. */
const WAITS_FOR: HouseholdWords = {
  en: "Pacioli can't tell yet whether 3389 is right for {receipts}. Some of the same goods went back to the supplier from {others}, and this isn't in yet: {missing}. Make no entry on 3389 for {receipts} before that. Then look here again.",
  vi: 'Pacioli chưa xác định được 3389 đã đúng đối với {receipts} hay chưa. Một phần hàng cùng loại của {others} đã trả lại nhà cung cấp, và còn thiếu: {missing}. Trước khi có đủ, đừng lập bút toán trên 3389 cho {receipts}. Sau đó hãy xem lại ở đây.',
  pl: 'Pacioli nie może jeszcze stwierdzić, czy 3389 jest prawidłowe dla {receipts}. Część takiego samego towaru z {others} wróciła do dostawcy, a brakuje jeszcze: {missing}. Do tego czasu nie rób zapisu na 3389 dla {receipts}. Potem sprawdź tu ponownie.',
};
const MISSING: Record<'bill' | 'note' | 'both', HouseholdWords> = {
  bill: {
    en: 'the bill for {receipt}',
    vi: 'hóa đơn mua hàng của {receipt}',
    pl: 'faktura do {receipt}',
  },
  note: {
    en: 'the debit note for {receipt}',
    vi: 'chứng từ trả lại hàng mua của {receipt}',
    pl: 'faktura korygująca do {receipt}',
  },
  both: {
    en: 'a bill or the debit note for {receipt}',
    vi: 'hóa đơn mua hàng hoặc chứng từ trả lại hàng mua của {receipt}',
    pl: 'faktura lub faktura korygująca do {receipt}',
  },
};
/** An entry for another receipt of the same goods, of another amount. */
const FOR_KIN: HouseholdWords = {
  en: '{entries} is for another goods receipt with the same goods, and may have corrected 3389 for {receipt} too. Make no further entry on 3389 for {receipt} before your accountant has looked.',
  vi: '{entries} được lập cho phiếu nhập khác có cùng loại hàng, và có thể đã sửa luôn 3389 cho {receipt}. Đừng lập thêm bút toán trên 3389 cho {receipt} trước khi kế toán xem lại.',
  pl: '{entries} dotyczy innego przyjęcia z takim samym towarem i mógł już skorygować 3389 także dla {receipt}. Nie rób kolejnych zapisów na 3389 dla {receipt}, zanim księgowy tego nie sprawdzi.',
};
/** After it, on a return. */
const COST_UNKNOWN: HouseholdWords = {
  en: "The cost of these goods in {year} couldn't be checked either.",
  vi: 'Chi phí của số hàng này trong {year} cũng chưa kiểm tra được.',
  pl: 'Nie udało się też sprawdzić kosztu tych towarów w okresie {year}.',
};
/** Issue 476: the documents don't say it, so the owner is asked. */
const REPLACED: HouseholdWords = {
  en: 'You returned goods from {receipt} to the supplier ({returns}). Other receipts from that supplier include the same item ({came}). Did the supplier replace any of the returned goods under the original bill without giving you credit or billing you again for those units?',
  vi: 'Bạn đã trả hàng thuộc phiếu nhập kho {receipt} cho nhà cung cấp ({returns}). Các phiếu nhập kho khác của nhà cung cấp này cũng có mặt hàng đó ({came}). Nhà cung cấp có giao hàng thay thế cho một phần hoặc toàn bộ số hàng đã trả theo hóa đơn ban đầu mà không ghi giảm tiền hàng hay lập thêm hóa đơn cho số hàng thay thế đó không?',
  pl: 'Towar z przyjęcia {receipt} zwrócono dostawcy ({returns}). Ten sam towar widnieje też na innych przyjęciach od tego dostawcy ({came}). Czy dostawca wymienił choć część zwróconego towaru w ramach pierwotnej faktury, bez obniżenia należności ani ponownego fakturowania tej części?',
};
const IF_REPLACED: HouseholdWords = {
  en: 'If yes or unsure, there may be nothing to correct. Ask your accountant before changing anything.',
  vi: 'Nếu có hoặc chưa rõ, có thể không cần điều chỉnh gì. Hãy hỏi kế toán trước khi thay đổi bất cứ điều gì.',
  pl: 'Jeśli tak lub jeśli nie masz pewności, korekta może być zbędna. Przed wprowadzeniem zmian zapytaj księgowego.',
};
const IF_REPLACED_ENTRIES: HouseholdWords = {
  en: 'If yes or unsure, ask your accountant to check the entries named here before changing anything. A correction may have been unnecessary.',
  vi: 'Nếu có hoặc chưa rõ, hãy nhờ kế toán kiểm tra các bút toán nêu ở đây trước khi thay đổi bất cứ điều gì. Có thể đã có bút toán điều chỉnh không cần thiết.',
  pl: 'Jeśli tak lub jeśli nie masz pewności, przed wprowadzeniem zmian poproś księgowego o sprawdzenie wymienionych tu zapisów. Korekta mogła być zbędna.',
};
const IF_NOT_REPLACED: HouseholdWords = {
  en: 'If none were replacements, check whether the supplier credited the return. If so, check the debit note against the original bill and ask your accountant about any missing credit. Check Month end again before acting on the amounts below.',
  vi: 'Nếu không có hàng thay thế, hãy kiểm tra xem nhà cung cấp đã ghi giảm tiền hàng trả lại chưa. Nếu có, hãy đối chiếu chứng từ trả lại hàng mua với hóa đơn ban đầu và hỏi kế toán về khoản ghi giảm còn thiếu. Kiểm tra lại mục Cuối tháng trước khi dùng các số tiền bên dưới.',
  pl: 'Jeśli nie było wymiany, sprawdź, czy dostawca obniżył należność za zwrócony towar. Jeśli tak, porównaj notę debetową z pierwotną fakturą i zapytaj księgowego o ewentualną brakującą kwotę. Sprawdź ponownie zestawienie na koniec miesiąca, zanim wykorzystasz poniższe kwoty.',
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
const ASK_STOCK_SHARED: HouseholdWords = {
  en: "If two cost accounts are named, use one of them for the stock, and don't share it by lines of the stock movement: the goods leave at their own values. This list then says what to move to the other account. Open it again after the stock, and use the amounts it then has.",
  vi: 'Nếu có hai tài khoản chi phí được nêu, hãy dùng một trong hai tài khoản khi sửa hàng tồn kho và đừng chia theo dòng của phiếu kho, vì hàng xuất theo giá trị riêng của từng lô. Sau đó danh sách này cho biết phải chuyển bao nhiêu sang tài khoản kia. Sau khi sửa hàng tồn kho, hãy mở lại danh sách và dùng các số tiền lúc đó.',
  pl: 'Jeśli podano dwa konta kosztów, użyj przy zapasie jednego z nich i nie dziel kwoty na wiersze ruchu magazynowego, bo towar wydaje się po jego własnej wartości. Ta lista pokaże potem, ile przenieść na drugie konto. Po korekcie zapasu otwórz ją ponownie i użyj kwot, które wtedy poda.',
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
  en: "If it has too much on its debit side, credit 3389; if too little, debit it. Put the number of the goods receipt in the entry's reference, and make one entry for each receipt. If two cost accounts are named, your accountant shares the amount between them in that one entry.",
  vi: 'Nếu thừa bên Nợ thì ghi Có 3389; nếu thiếu thì ghi Nợ 3389. Ghi số phiếu nhập vào phần tham chiếu của bút toán, mỗi phiếu nhập một bút toán. Nếu có hai tài khoản chi phí được nêu, kế toán phân bổ số tiền giữa hai tài khoản đó ngay trong một bút toán này.',
  pl: 'Jeśli po stronie Wn jest za dużo, uznaj 3389; jeśli za mało, obciąż je. W polu referencji zapisu podaj numer przyjęcia i zrób osobny zapis dla każdego przyjęcia. Jeśli podano dwa konta kosztów, księgowy rozdziela kwotę między nie w tym jednym zapisie.',
};
const ASK_LOTS: HouseholdWords = {
  en: 'Goods of different cost go in on lines of their own, the oldest first, each at its own right cost. Together they make the right amount above.',
  vi: 'Hàng có giá vốn khác nhau phải nhập lại trên các dòng riêng, lô cũ nhất trước, mỗi dòng theo đúng giá vốn của lô đó. Cộng lại phải bằng số đúng nêu trên.',
  pl: 'Towar o różnym koszcie przyjmuje się w osobnych wierszach, od najstarszego, każdy po jego prawidłowym koszcie. Razem daje to prawidłową kwotę podaną wyżej.',
};
const ASK_NONE_LEFT: HouseholdWords = {
  en: "Where none are left, look first at the bill dated after the goods left. Is it paid, or were any of its goods sold or used on or after its date? If neither, the simplest way is to cancel it and enter it again from its receipt, with the same date, number and price. Otherwise, or if Pacioli refuses the cancel, don't cancel any sales for it: one unit comes in at 0 and goes out again on the same day, both on the cost account named above. That takes the amount out of the stock; a journal entry on the stock account would leave it in the stock's list. No goods move, so keep a note with both papers that says so and names the receipt. Goods with serial numbers need a new number for it.",
  vi: 'Ở nơi không còn hàng, trước hết hãy xem hóa đơn có ngày sau ngày xuất hàng. Hóa đơn đó đã thanh toán chưa, hoặc có hàng nào trên hóa đơn được bán hoặc sử dụng từ ngày hóa đơn trở đi không? Nếu cả hai đều không, cách đơn giản nhất là hủy hóa đơn đó rồi nhập lại từ phiếu nhập với cùng ngày, số và giá. Nếu có, hoặc Pacioli từ chối hủy, đừng hủy chứng từ bán hàng nào: hãy nhập một đơn vị với giá trị 0 rồi xuất lại ngay trong ngày, cả hai đều ghi vào tài khoản chi phí nêu trên. Như vậy số tiền còn sót được đưa ra khỏi hàng tồn kho; bút toán trên tài khoản hàng tồn kho sẽ để số tiền đó lại trong danh sách hàng tồn kho. Không có hàng thực nhập hay thực xuất, nên hãy lưu kèm hai phiếu một bản giải trình nêu rõ điều đó và số phiếu nhập gốc. Hàng có số sê-ri thì cần một số mới cho việc này.',
  pl: 'Gdzie nic nie zostało, najpierw sprawdź fakturę z datą późniejszą niż wydanie towaru. Czy jest zapłacona albo czy choć część towaru z niej sprzedano lub zużyto w dniu tej faktury lub później? Jeśli nie, najprościej jest ją anulować i wprowadzić ponownie z jej przyjęcia, z tą samą datą, numerem i ceną. Jeśli tak albo jeśli Pacioli odmawia anulowania, nie anuluj z tego powodu żadnej sprzedaży: przyjmuje się jedną sztukę po wartości 0 i wydaje ją tego samego dnia, oba razy na konto kosztów wymienione wyżej. To usuwa kwotę z zapasu; zapis na koncie zapasów zostawiłby ją na liście zapasów. Towar się nie przemieszcza, więc do obu dokumentów dołącz notatkę, która to wyjaśnia i podaje numer przyjęcia. Towar z numerami seryjnymi wymaga do tego nowego numeru.',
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

/** Issue 344: two facts, not why an amount is off (customerReturns.ts). */
const SENT_BACK: HouseholdWords = {
  en: 'Customers sent goods back from sales that took goods of more than one receipt: {returns}. Before version 0.4.59, such goods could come in at a wrong cost.',
  vi: 'Khách đã trả lại hàng của những lần xuất bán lấy hàng từ nhiều phiếu nhập: {returns}. Trước phiên bản 0.4.59, hàng trả lại như vậy có thể đã được nhập lại kho với giá vốn sai.',
  pl: 'Klienci zwrócili towar ze sprzedaży, która objęła towar z więcej niż jednego przyjęcia: {returns}. Przed wersją 0.4.59 taki towar mógł wrócić do magazynu z błędnym kosztem.',
};
const RETURNED: HouseholdWords = {
  en: "First in, first out: goods a customer sent back can have two right values. If the books have either one, they aren't named here.",
  vi: 'Với phương pháp nhập trước, xuất trước, hàng khách trả lại có thể có hai giá trị đều đúng. Nếu sổ đang ghi một trong hai thì hàng đó không được nêu ở đây.',
  pl: 'Przy metodzie FIFO towar zwrócony przez klienta może mieć dwie prawidłowe wartości. Jeśli w księgach jest jedna z nich, nie wymienia się go tutaj.',
};

const ELSEWHERE: HouseholdWords = {
  en: "But an entry puts part of the amount on an account that isn't a cost. Ask your accountant what belongs there.",
  vi: 'Nhưng một bút toán ghi một phần số tiền vào tài khoản không phải chi phí. Hãy hỏi kế toán phần nào thuộc tài khoản đó.',
  pl: 'Jeden z zapisów przenosi jednak część kwoty na konto, które nie jest kontem kosztów. Zapytaj księgowego, co tam należy.',
};

/** A Vietnamese company's only: elsewhere 10/12/2026 may be read as 12 October. */
const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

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
const listOf = (all: HouseholdWords[]): HouseholdWords => ({
  en: all.map((w) => w.en).join(', '),
  vi: all.map((w) => w.vi).join(', '),
  pl: all.map((w) => w.pl).join(', '),
});

/** So that a person can tell what it is: its date, reference and remark. */
const TEXT_MAX = 60;
type Shown = Pick<Offer, 'name' | 'date' | 'text'>;
const offered = (offers: Shown[]): HouseholdWords =>
  listOf(
    offers.map((o) => {
      const [text, cut] = [o.text.replace(/\s+/g, ' '), TEXT_MAX];
      const shown = text.length > cut ? `${text.slice(0, cut).trim()}…` : text;
      const of = (words: string) =>
        `${o.name} (${ddmmyyyy(o.date)}; ${shown ? `“${shown}”` : words})`;
      return { en: of(NO_TEXT.en), vi: of(NO_TEXT.vi), pl: of(NO_TEXT.pl) };
    })
  );
const offersIn = (offers: Shown[]) => [
  ...new Map(
    offers.map(({ name, date, text }) => [name, { name, date, text }])
  ).values(),
];
const offersOnce = (offers: Offer[]) => [
  ...new Map(offers.map((o) => [o.name, o])).values(),
];
/** Which side of 3389 has too much, and by what. */
const sideOf = (fyo: Fyo, amount: Money) => ({
  amount: amountIn(fyo, amount.abs()),
  side: amount.isNegative() ? CREDIT_SIDE : DEBIT_SIDE,
});

const sumOf = (fyo: Fyo, all: { amount: Money }[]) =>
  all.reduce((sum, x) => sum.add(x.amount), fyo.pesa(0));
/** What MAYBE_BACK and OPEN_DONE_BACK say of the entries in doubt. */
const backWords = (fyo: Fyo, undone: Corrected['undone']) => ({
  back: offered(undone),
  names: namesOf(undone),
  ...sideOf(fyo, sumOf(fyo, undone)),
});
const namesOf = (all: { name: string }[]) =>
  [...new Set(all.map((x) => x.name))].join(', ');
const twiceOpposite = (c: Corrected): HouseholdWords[] =>
  c.againOpposite.length
    ? [fillReturnWords(TWICE_OPPOSITE, { back: named(c.againOpposite) })]
    : [];
const backAndNew = (
  fyo: Fyo,
  c: Pick<Corrected, 'again' | 'againBy' | 'undone'>
): HouseholdWords[] =>
  c.again.length &&
  c.undone.length &&
  sumOf(fyo, [...c.againBy, ...c.undone]).isZero()
    ? [
        fillReturnWords(BACK_AND_NEW, {
          names: namesOf(c.undone),
          new: namesOf(c.again),
        }),
      ]
    : [];

/** "632 (30,000 too high), 6422 (30,000 too low)". */
const accountsOff = (
  fyo: Fyo,
  all: { account: string; amount: Money }[]
): HouseholdWords =>
  listOf(
    all.map(({ account, amount }) =>
      fillReturnWords(amount.isNegative() ? ITS_LOW : ITS_HIGH, {
        account,
        amount: amountIn(fyo, amount.abs()),
      })
    )
  );
/** The same for each entry that leaves cost accounts off, by its name. */
const thenOff = (fyo: Fyo, offers: Offer[]): HouseholdWords[] => {
  const its = offers.filter((o) => o.then.length);
  if (!its.length) return [];
  const each = its.map((o) => {
    const words = accountsOff(fyo, o.then);
    const of = (w: string) => (offers.length > 1 ? `${o.name}: ${w}` : w);
    return { en: of(words.en), vi: of(words.vi), pl: of(words.pl) };
  });
  return [fillReturnWords(THEN_STILL_OFF, { accounts: listOf(each) })];
};

/**
 * Issue 366: the entries that may have corrected 3389 for one receipt, and
 * what to do if one is the correction and if none is: never only one of them.
 */
function maybeWords(
  fyo: Fyo,
  offers: Offer[],
  {
    amount,
    toDate,
    accounts,
    isStill,
  }: {
    amount: Money;
    toDate: string;
    /** The other side of the entry, or the stock's own. */
    accounts: string | HouseholdWords;
    /** 3389 is off by it today, and an entry is the way to put it right. */
    isStill: boolean;
  }
): HouseholdWords[] {
  const [{ receipt }] = offers;
  const here = offers.filter((o) => o.date <= toDate);
  const later = offers.filter((o) => o.date > toDate);
  const receipts = new Set(offers.flatMap((o) => o.also));
  const shared = offers.filter((o) => o.also.length);
  return [
    fillReturnWords(MAYBE, { entries: offered(offers), receipt }),
    ...shared.map((o) =>
      fillReturnWords(IT_FITS, {
        entries: o.name,
        receipts: [receipt, ...o.also].sort().join(', '),
      })
    ),
    ...(offers.length > receipts.size + 1 ? [ONLY_ONE] : []),
    ...(here.length
      ? [
          here.every((o) => o.exact) ? IF_IT_IS : IF_IT_IS_3389,
          ...thenOff(fyo, here),
        ]
      : []),
    ...(later.length
      ? [
          fillReturnWords(IF_IT_IS_LATER, {
            entries: later.map((o) => o.name).join(', '),
          }),
        ]
      : []),
    isStill
      ? fillReturnWords(IF_IT_ISNT, {
          do: fillReturnWords(amount.isNegative() ? DEBIT_3389 : CREDIT_3389, {
            amount: amountIn(fyo, amount.abs()),
          }),
          accounts,
          receipt,
        })
      : IF_IT_ISNT_BELOW,
  ];
}

/** This year's cost, with what its entries of this year did to each account. */
function costNow(
  fyo: Fyo,
  cost: WrongAmounts['cost'],
  entries: Correction[]
): { account: string; amount: Money }[] {
  const sum = new Map<string, Money>();
  for (const { account, amount } of [
    ...cost,
    ...entries.flatMap((e) => e.cost),
  ])
    sum.set(account, (sum.get(account) ?? fyo.pesa(0)).add(amount));
  return [...sum]
    .filter(([, amount]) => !amount.isZero())
    .map(([account, amount]) => ({ account, amount }));
}

/** The words of the amounts of one line. */
function amountWords(
  fyo: Fyo,
  line: Pick<WrongAmounts, 'stock' | 'open' | 'moved'>,
  cost: { account: string; amount: Money }[],
  yearStart: string,
  toDate: string,
  /** The cost of earlier years, or the total with it. */
  earlier: HouseholdWords[] = []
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
    ...earlier,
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
  /** Month end's one reading of goods received, not yet invoiced. */
  notBilled?: typeof receivedNotBilled;
  /** The receipts of `raisedByReturn`, when it was read already. */
  named?: string[];
  /**
   * Filled here: receipts of which `open` is all that the documents left on
   * 3389 (issue 368), so another price is in it too.
   */
  byDocuments?: Set<string>;
}

/** Whether it names one of `found`, another document too, and has no shares. */
const isForMore = (e: Entry, found: WrongAmounts[], shares: Shares) =>
  new Set(e.documents).size > 1 &&
  !shares.has(e.name) &&
  found.some(
    (f) =>
      f.open.length > 0 &&
      [...f.receipts, ...f.documents].some((d) => e.documents.includes(d))
  );

/**
 * Issue 476: puts the question before the words of each line with amounts or
 * entries. The amounts stay, for when none of the goods were replaced and the
 * supplier's credit for them has been checked.
 */
async function askIfReplaced(
  fyo: Fyo,
  lines: WrongAmountLine[],
  toDate: string
): Promise<void> {
  const its = lines.filter((l) => l.state !== 'cantTell' || l.open.length);
  const found = await maybeReplaced(
    fyo,
    its.flatMap((l) => l.receipts),
    toDate
  );
  for (const line of its) {
    const mine = found.filter((x) => line.receipts.includes(x.receipt));
    if (!mine.length) continue;
    line.maybeReplaced = mine;
    line.words = joinWords([
      ...mine.map((x) =>
        fillReturnWords(REPLACED, {
          receipt: x.receipt,
          returns: x.returns.join(', '),
          came: x.came.join(', '),
        })
      ),
      line.entries.length + line.possible.length
        ? IF_REPLACED_ENTRIES
        : IF_REPLACED,
      IF_NOT_REPLACED,
      line.words,
    ]);
  }
}

/** What is wrong in the financial year of `toDate`, up to that day, or null. */
export async function wrongAmountList(
  fyo: Fyo,
  toDate: string,
  options: WrongAmountOptions = {}
): Promise<WrongAmountList | null> {
  if (!isVietnamCompany(fyo)) return null;
  let found = await wrongAmounts(fyo, toDate, options.gone);
  let entries = await entriesOnOpenGoods(fyo, '9999-12-31');
  if (!found.length && !entries.length) return null;
  // Issue 369: one entry of its own puts these right, 3389 included. Month end
  // names it; a return only says that it couldn't check them.
  const raised =
    options.named ?? (await raisedByReturn(fyo, toDate)).map((x) => x.receipt);
  // Issue 467: `found` has counted a correction on a bill's goods already, but
  // not where only the documents say what is on 3389.
  const isCounted = (e: Entry) => !!e.corrects && e.date <= toDate;
  const isByDocuments = (line: WrongAmounts) =>
    line.isApart || line.isUnchecked;
  // Issue 366: an entry can name a receipt that is right without it.
  const though = await namedThoughRight(
    fyo,
    toDate,
    entries.filter((e) => !isCounted(e)),
    new Set([
      ...raised,
      ...found
        .filter(
          (f) =>
            !f.isReplaced && (f.cant || f.open.length || f.byDocuments.length)
        )
        .flatMap((f) => f.receipts),
    ]),
    new Set(found.filter((f) => f.isReplaced).flatMap((f) => f.receipts))
  );
  const forRight = new Map<WrongAmounts, string[]>();
  const added = new Set<WrongAmounts>();
  for (const x of though) {
    const names = x.entries.map((e) => e.name);
    // Only the entry makes it wrong.
    found = found.filter(
      (f) => !f.isReplaced || !f.receipts.some((r) => x.receipts.includes(r))
    );
    const its = found.filter((f) =>
      x.receipts.some((r) => f.receipts.includes(r))
    );
    if (!its.length) {
      const line = asRightLine(x);
      added.add(line);
      forRight.set(line, names);
      continue;
    }
    // Its cost or stock is wrong, and 3389 only by the entry.
    const [f] = its;
    if (its.length > 1 || !x.receipts.every((r) => f.receipts.includes(r)))
      continue;
    f.byDocuments = [...f.byDocuments, ...x.receipts];
    forRight.set(f, [...(forRight.get(f) ?? []), ...names]);
  }
  found.push(...added);
  if (!found.length) return null;
  const yearStart = await costYearStart(fyo, toDate);
  const year = yearWords(yearStart);
  let today: WrongAmounts[] | null = null;
  const readToday = async () =>
    (today ??= await wrongAmounts(fyo, undefined, options.gone));
  const shares = sharesOf(fyo, found, entries);
  // One of an entry's receipts can have come after this period.
  if (entries.some((e) => isForMore(e, found, shares)))
    for (const [name, its] of sharesOf(fyo, await readToday(), entries))
      if (!shares.has(name)) shares.set(name, its);
  const countedFor = (line: WrongAmounts, of: Entry[]) => {
    const names = forRight.get(line);
    return entriesFor(line, of, shares).filter(
      (e) =>
        (isByDocuments(line) || !isCounted(e)) &&
        (!names || !e.documents.length || names.includes(e.name))
    );
  };
  let withAll = correctedAll(fyo, found, entries, countedFor);
  // The others of these are in Month end's list of goods returns.
  found = found.filter((f) => {
    const { possible, again, kin, entries: its } = withAll.get(f)!;
    if (f.isReplaced) return its.length > 0 || possible.length > 0;
    return !f.isApart || [...possible, ...again, ...kin].some((o) => o.isKin);
  });
  // 3389 is right and a cost account isn't.
  const isSplitBy = (f: WrongAmounts, by: Corrected) =>
    !f.cant &&
    !f.isUnchecked &&
    !f.stock.length &&
    !by.open.length &&
    !by.off &&
    !f.cancelled.length &&
    by.total.length > 0;
  // Also where one was asked for: with two accounts, or if an entry without
  // the number is the correction.
  const split = found.filter((f) => {
    const by = withAll.get(f)!;
    if (f.cant || f.isUnchecked || f.cancelled.length || by.done) return false;
    const accounts = new Set(f.cost.map((c) => c.account));
    return isSplitBy(f, by) || by.possible.length > 0 || accounts.size > 1;
  });
  if (split.length) {
    const receipts = split.flatMap((f) => f.receipts);
    const also = split.flatMap((f) => withAll.get(f)!.elsewhere);
    entries = await withCostEntries(fyo, entries, receipts, also);
    withAll = correctedAll(fyo, found, entries, countedFor);
  }
  const withThese = correctedAll(
    fyo,
    found,
    entries.filter((e) => e.date <= toDate),
    countedFor
  );
  found = found.filter(
    (f) => !added.has(f) || (withThese.get(f)!.off && withAll.get(f)!.off)
  );
  for (const receipt of found.flatMap((f) => f.byDocuments))
    options.byDocuments?.add(receipt);
  const open = found.some((f) => f.cant === 'price')
    ? (await (options.notBilled ?? receivedNotBilled)(fyo, toDate)).receipts
    : [];
  const lines: WrongAmountLine[] = [];
  const cant: WrongAmounts[] = [];
  let isStock = false;
  let isStockShared = false;
  let isLots = false;
  let isNoneLeft = false;
  let isShared = false;
  let isOpen = false;
  let isCostUnknown = false;
  // Stock that is wrong here can be right by now: it isn't corrected twice.
  /** Goods can have come in since, and then go out and in themselves. */
  const unitsNow = (s: WrongAmounts['stock'][number]) =>
    today
      ?.flatMap((x) => x.stock)
      .find(
        (x) =>
          x.item === s.item && x.location === s.location && x.batch === s.batch
      )?.units ?? s.units;
  const itsToday = async (f: WrongAmounts) => {
    const all = await readToday();
    return all.filter((x) => x.receipts.some((r) => f.receipts.includes(r)));
  };
  const isRightToday = async (f: WrongAmounts) =>
    !(await itsToday(f)).some((x) => x.cant || x.stock.length);
  /**
   * Issue 357: whether 3389 is off by the same today. If not, an entry for
   * this period's amount would make it wrong.
   */
  let leftToday: Map<WrongAmounts, Corrected> | null = null;
  let documentsToday: WrongAmounts[] = [];
  const isOpenToday = async (f: WrongAmounts, open: WrongAmounts['open']) => {
    const its = (await itsToday(f)).filter((x) => !x.cant);
    if (!leftToday) {
      const all = today ?? [];
      // What the documents left, where the rest is right by now.
      const more = (await leftByDocuments(fyo, '9999-12-31'))
        .filter((x) => !all.some((l) => l.receipts.includes(x.receipt)))
        .flatMap((x) => (x.withGoods ? [asLine(x)] : []));
      documentsToday = more;
      const its = [...all, ...more];
      const then = sharesOf(fyo, its, entries);
      leftToday = correctedAll(fyo, its, entries, (line, of) =>
        entriesFor(line, of, then).filter(
          (e) => !all.includes(line) || isByDocuments(line) || !e.corrects
        )
      );
    }
    const more = documentsToday.filter((x) =>
      x.receipts.some((r) => f.receipts.includes(r))
    );
    const left = [...its, ...more].flatMap(
      (x) => leftToday!.get(x)?.open ?? []
    );
    return open.every((o) =>
      left.some((y) => y.receipt === o.receipt && y.amount.eq(o.amount))
    );
  };
  /** Which of the steps for the stock its line needs. */
  const askStock = ({ stock, cost: all }: WrongAmounts, costs: number) => {
    isStockShared ||= new Set(all.map((c) => c.account)).size > 1;
    for (const s of stock)
      if (s.units || unitsNow(s)) isStock = true;
      else if (!s.booked.isNegative()) {
        isNoneLeft = true;
        isShared ||= costs > 1;
      }
    isLots ||= stock.some((s) => s.lots.length);
  };
  const stockOf = (f: WrongAmounts): WrongAmountLine['stock'] =>
    f.stock.map((s) => ({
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
    }));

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
    const isNamed = f.receipts.some((r) => raised.includes(r));
    if (f.cant || isNamed) {
      const isHere = f.years.includes(yearStart);
      if (!isHere && (options.costOnly || !f.left)) continue;
      if (isNamed) {
        const isAll = f.receipts.every((r) => raised.includes(r));
        if (options.isReturn || !isAll) cant.push(f);
        continue;
      }
      if (f.cant === 'waits') {
        isCostUnknown ||= isHere;
        const isAgain =
          f.unbilled.length > 0 && (await isRepairable(fyo, f.unbilled));
        lines.push({
          ...base,
          state: 'cantTell',
          reason: f.cant,
          words: joinWords([
            ...(f.cancelled.length
              ? [
                  fillReturnWords(isAgain ? CANCELLED : CANCELLED_MIXED, {
                    receipts: f.unbilled.join(', '),
                    documents: f.cancelled.join(', '),
                  }),
                ]
              : []),
            f.waitsFor.length
              ? fillReturnWords(WAITS_FOR, {
                  receipts: fill.receipts,
                  others: f.waitsFor.map((x) => x.receipt).join(', '),
                  missing: listOf(
                    f.waitsFor.map(({ receipt, missing }) =>
                      fillReturnWords(MISSING[missing], { receipt })
                    )
                  ),
                })
              : fillReturnWords(WAITS, fill),
            ...(options.isReturn && isHere
              ? [fillReturnWords(COST_UNKNOWN, { year })]
              : []),
          ]),
        });
      } else if (f.cant === 'price') {
        const sum = open
          .filter((r) => r.receipts.some((name) => f.receipts.includes(name)))
          .reduce((a, r) => a.add(r.open), fyo.pesa(0));
        // Issue 371: "0 is open" says nothing.
        if (sum.isZero()) {
          cant.push(f);
          continue;
        }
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

    const inTime = withThese.get(f)!;
    const by = withAll.get(f)!;
    const isHere = (e: Correction) => e.date >= yearStart && e.date <= toDate;
    const ownCost = f.cost.filter((c) => c.yearStart === yearStart);
    /** Issue 368: this year's costs have its goods, and weren't checked. */
    const isCostOpen = f.isUnchecked && f.years.includes(yearStart);
    /** Its cost in this year is part of it, or one of the entries is. */
    const isOfYear = (of: Correction[]) =>
      ownCost.length > 0 || of.some(isHere);

    // Issue 366: with the number, and another without it that is the same or
    // takes it back. Never called corrected.
    const isDoubtful = (c: Corrected) => c.again.length + c.undone.length > 0;
    const doubtLine = (c: Corrected): WrongAmountLine => {
      // Taken back after this period.
      const since = isDoubtful(by)
        ? []
        : by.back.filter((e) => e.date > toDate);
      const its = { receipts: fill.receipts, entries: named(c.entries) };
      return {
        ...base,
        state: since.length ? 'correctedLater' : 'open',
        entries: nameAndDate([...c.entries, ...since]),
        possible: offersIn([...c.again, ...c.undone]),
        words: joinWords([
          ...(c.again.length
            ? [
                fillReturnWords(TWICE, {
                  ...its,
                  possible: offered(offersOnce(c.again)),
                  ...sideOf(fyo, sumOf(fyo, c.againBy)),
                }),
                ...twiceOpposite(c),
              ]
            : []),
          ...(c.undone.length
            ? [
                fillReturnWords(MAYBE_BACK, {
                  ...its,
                  ...backWords(fyo, c.undone),
                }),
              ]
            : []),
          ...backAndNew(fyo, c),
          ...(since.length
            ? [
                fillReturnWords(CORRECTED_LATER, { entries: named(since) }),
                fillReturnWords(NOT_AS_WELL, {
                  names: namesOf([...c.again, ...c.undone]),
                }),
              ]
            : []),
        ]),
      };
    };
    const doubt =
      inTime.done && isDoubtful(inTime)
        ? inTime
        : by.done && isDoubtful(by) && !inTime.done
        ? by
        : null;
    if (doubt) {
      const isCost = isOfYear([
        ...doubt.entries,
        ...doubt.again,
        ...doubt.undone,
      ]);
      if (options.costOnly && !isCost) continue;
      isCostUnknown ||= isCost;
      lines.push(doubtLine(doubt));
      continue;
    }
    // All of it is taken back on the last day.
    if (inTime.done) {
      const here = inTime.entries.filter((e) => e.date >= yearStart);
      if (!here.length) continue;
      const sum = new Map<string, Money>();
      for (const { account, amount } of here.flatMap((e) => e.cost))
        sum.set(account, (sum.get(account) ?? fyo.pesa(0)).add(amount));
      const its = [...sum]
        .filter(([, amount]) => !amount.isZero())
        .map(([account, amount]) => ({ account, amount }));
      lines.push({
        ...base,
        state: ownCost.length ? 'corrected' : 'correctsEarlier',
        ...(ownCost.length
          ? {}
          : {
              cost: its.map((c) => ({
                account: c.account,
                amount: moneyToString(c.amount),
              })),
            }),
        entries: nameAndDate(here),
        words: ownCost.length
          ? joinWords([
              fillReturnWords(CORRECTED, { ...fill, entries: named(here) }),
              // The stock went out and in this year for an earlier one.
              ...(!f.open.length && f.cost.length > ownCost.length
                ? [ONLY_TOGETHER]
                : []),
            ])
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
    if (by.off) {
      const isCost = isOfYear(by.entries) || isCostOpen;
      if (options.costOnly && !isCost) continue;
      isCostUnknown ||= isCost;
      // The stock has steps of its own.
      const isStockWrong = f.stock.length > 0 && !(await isRightToday(f));
      if (isStockWrong) askStock(f, ownCost.length);
      lines.push({
        ...base,
        state: 'open',
        stock: stockOf(f),
        entries: nameAndDate(by.entries),
        words: joinWords([
          ...(f.stock.length
            ? [
                fillReturnWords(INTRO, fill),
                ...amountWords(
                  fyo,
                  { stock: f.stock, open: [], moved: [] },
                  [],
                  yearStart,
                  toDate
                ),
                ...(isStockWrong ? [] : [STOCK_RIGHT_LATER]),
              ]
            : []),
          ...by.off.map((x) =>
            fillReturnWords(ENTRIES_OFF, {
              receipts: fill.receipts,
              named: x.documents.join(', '),
              entries: named(x.entries),
              ...sideOf(fyo, x.amount),
            })
          ),
          ...(f.isUnchecked
            ? [...(by.off.length > 1 ? [] : [OR_DOCUMENTS]), REST_OFF]
            : []),
        ]),
      });
      continue;
    }
    // Issue 366: what is off now, with the entries that name the receipt.
    const cost = f.isUnchecked
      ? []
      : costNow(
          fyo,
          ownCost,
          inTime.off && f.open.length > 1 ? [] : inTime.entries.filter(isHere)
        );
    const isSplit = isSplitBy(f, inTime);
    if (f.isUnchecked) {
      const isShown =
        isCostOpen ||
        (!options.costOnly &&
          (f.left || inTime.open.length > 0 || isDoubtful(inTime)));
      if (!isShown) continue;
      isCostUnknown ||= isCostOpen;
    } else if (
      !cost.length &&
      !(isSplit && inTime.entries.some(isHere)) &&
      // On a balance sheet account it is still wrong in the years after.
      (options.costOnly || !(isSplit && inTime.elsewhere.length > 0)) &&
      (options.costOnly || !(f.stock.length + inTime.open.length))
    ) {
      // 3389 may still be off in the years after, whatever the costs were.
      if (!options.costOnly && isDoubtful(inTime))
        lines.push(doubtLine(inTime));
      continue;
    }
    const isCancelled = f.cancelled.length > 0;
    const isAgain = isCancelled && (await isRepairable(fyo, f.unbilled));
    // The stock went out and in again this year: earlier ones are off by it.
    const isEvened =
      !f.stock.length &&
      !f.open.length &&
      f.cost.length > ownCost.length &&
      !inTime.total.length;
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
    if (state === 'open' && f.stock.length && !isStockRight)
      askStock(f, cost.length);
    const isOpenStill =
      state === 'open' &&
      inTime.open.length > 0 &&
      (await isOpenToday(f, inTime.open));
    // Nobody makes another entry where one may be in.
    const possible = by.possible.filter((o) =>
      inTime.open.some((x) => x.receipt === o.receipt)
    );
    const isMaybe = (receipt: string) =>
      possible.some((o) => o.receipt === receipt);
    const kin = by.kin.filter(
      (o) =>
        !isMaybe(o.receipt) && inTime.open.some((x) => x.receipt === o.receipt)
    );
    const isAsked =
      isOpenStill &&
      inTime.open.some(
        ({ receipt }) =>
          !isMaybe(receipt) && !kin.some((o) => o.receipt === receipt)
      );
    isOpen ||= isAsked;
    // An account that is off in two years needs one amount: both together.
    const before = f.cost.filter((c) => c.yearStart !== yearStart);
    const isTogether =
      before.length > 0 &&
      (isSplit ||
        before.some((c) => cost.some((x) => x.account === c.account)));
    const ofBefore = isTogether ? inTime.total : costNow(fyo, before, []);
    const earlier =
      state !== 'open' ||
      !ofBefore.length ||
      !(isAsked || f.stock.length || isSplit)
        ? []
        : [
            fillReturnWords(isTogether ? TOGETHER : EARLIER_COST, {
              accounts: accountsOff(fyo, ofBefore),
            }),
          ];
    const accounts = [
      ...new Set(
        (inTime.total.length ? inTime.total : f.cost).map((c) => c.account)
      ),
    ];
    // 3389 is right for these, some with another entry that may be one too.
    const right = inTime.entries.length
      ? f.open
          .map((o) => o.receipt)
          .filter((r) => !inTime.open.some((o) => o.receipt === r))
      : [];
    const again = by.again.filter((o) => right.includes(o.receipt));
    const inDoubt = right.filter((r) => again.some((o) => o.receipt === r));
    const isAnyRight = (x: { receipts: string[] }) =>
      x.receipts.some((r) => right.includes(r));
    const undone = by.undone.filter(isAnyRight);
    const maybeBack = right.filter((r) =>
      undone.some((u) => u.receipts.includes(r))
    );
    const inOrder = right.filter(
      (r) => !inDoubt.includes(r) && !maybeBack.includes(r)
    );
    // Between cost accounts alone, while 3389 still waits.
    const between =
      right.length || inTime.off ? [] : inTime.entries.filter(isHere);
    const documents = isCancelled ? f.cancelled : f.documents;
    // Issue 368: only 3389 was checked. Without an amount there, that is all.
    const isRightOnly =
      f.isUnchecked && !inTime.open.length && !again.length && !undone.length;
    const never = f.receipts.filter(
      (r) => !f.open.some((o) => o.receipt === r)
    );
    lines.push({
      state: isRightOnly ? 'cantTell' : state,
      ...(f.isUnchecked ? { reason: 'stockAndCost' as const } : {}),
      receipts: f.receipts,
      documents,
      cost: cost.map((c) => ({
        account: c.account,
        amount: moneyToString(c.amount),
      })),
      stock: stockOf(f),
      open: inTime.open.map((o) => ({
        receipt: o.receipt,
        amount: moneyToString(o.amount),
      })),
      entries: nameAndDate(by.entries),
      possible: offersIn([...possible, ...kin, ...again, ...undone]),
      words: joinWords([
        ...[...new Set(kin.map((o) => o.receipt))].map((receipt) =>
          fillReturnWords(FOR_KIN, {
            entries: offered(kin.filter((o) => o.receipt === receipt)),
            receipt,
          })
        ),
        ...inTime.open.flatMap(({ receipt, amount }) =>
          isMaybe(receipt)
            ? maybeWords(
                fyo,
                possible.filter((o) => o.receipt === receipt),
                {
                  amount,
                  toDate,
                  accounts: f.stock.length
                    ? SAME_AS_STOCK
                    : accounts.join(', ') || '632',
                  isStill: isOpenStill,
                }
              )
            : []
        ),
        ...(possible.length && by.opposite.length
          ? [
              fillReturnWords(OPPOSITE, {
                back: named(by.opposite),
                receipts: [...new Set(possible.map((o) => o.receipt))].join(
                  ', '
                ),
              }),
            ]
          : []),
        ...(possible.length
          ? [
              fillReturnWords(NOT_COUNTED, {
                entries: offersIn(possible)
                  .map((o) => o.name)
                  .join(', '),
              }),
            ]
          : []),
        ...(isCancelled || !f.isUnchecked
          ? [
              fillReturnWords(
                !isCancelled ? INTRO : isAgain ? CANCELLED : CANCELLED_MIXED,
                {
                  receipts: (isCancelled ? f.unbilled : f.receipts).join(', '),
                  documents: documents.join(', '),
                }
              ),
            ]
          : inTime.open.length
          ? [
              fillReturnWords(LEFT_BACK, {
                receipts: f.receipts.join(', '),
                documents: documents.join(', '),
              }),
            ]
          : []),
        ...(isCancelled && !isRightOnly ? [WITHOUT] : []),
        ...amountWords(
          fyo,
          { ...f, open: inTime.open },
          cost,
          yearStart,
          toDate,
          earlier
        ),
        ...(between.length && !by.done && !isEvened
          ? [
              fillReturnWords(COUNTED_BETWEEN, {
                entries: named(between),
              }),
            ]
          : []),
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
              ...(state === 'open' && inTime.open.length && !isOpenStill
                ? [OPEN_NOT_TODAY]
                : []),
              ...(inOrder.length
                ? [
                    fillReturnWords(OPEN_DONE, {
                      receipts: inOrder.join(', '),
                      entries: named(inTime.entries),
                    }),
                  ]
                : []),
              ...(inDoubt.length
                ? [
                    fillReturnWords(OPEN_DONE_MAYBE, {
                      receipts: inDoubt.join(', '),
                      entries: named(inTime.entries),
                      possible: offered(offersOnce(again)),
                      ...sideOf(fyo, sumOf(fyo, by.againBy.filter(isAnyRight))),
                    }),
                    ...twiceOpposite(by),
                  ]
                : []),
              ...(maybeBack.length
                ? [
                    fillReturnWords(OPEN_DONE_BACK, {
                      receipts: maybeBack.join(', '),
                      entries: named(inTime.entries),
                      ...backWords(fyo, undone),
                    }),
                  ]
                : []),
              ...backAndNew(fyo, {
                again,
                againBy: by.againBy.filter(isAnyRight),
                undone,
              }),
              ...(!isSplit
                ? []
                : inTime.elsewhere.length > 0
                ? [ELSEWHERE]
                : [
                    fillReturnWords(earlier.length ? SPLIT_TOGETHER : SPLIT, {
                      year,
                    }),
                  ]),
              ...(isAsked && f.hasFreeBack ? [FREE_BACK] : []),
              ...(!f.isUnchecked
                ? []
                : inTime.open.length
                ? [isAsked ? SHARE_BACK : REST_OFF]
                : [
                    ...(never.length
                      ? [
                          fillReturnWords(RIGHT_3389, {
                            receipts: never.join(', '),
                          }),
                        ]
                      : []),
                    REST_UNKNOWN,
                  ]),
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
  await askIfReplaced(fyo, lines, toDate);

  const toCheck = lines.filter(
    (x) => x.state !== 'corrected' && x.state !== 'correctsEarlier'
  );
  if (!toCheck.length) return { count: 0, lines, advice: null, steps: [] };
  // Filings are kept by the year the financial year ends in.
  const { end } = await fiscalYearOf(fyo, toDate);
  const filed = (await filingsOf(fyo, end.slice(0, 4))).citFinalization;
  const sentBack = await returnsOfMixedSales(
    fyo,
    [...new Set(toCheck.flatMap((x) => x.receipts))],
    toDate
  );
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
    isStock
      ? [
          ASK_STOCK,
          ...(isStockShared ? [ASK_STOCK_SHARED] : []),
          ...(isLots ? [ASK_LOTS] : []),
        ]
      : [],
    isNoneLeft ? [ASK_NONE_LEFT, ...(isShared ? [ASK_SHARED] : [])] : [],
    isOpen ? [isStock ? ASK_OPEN_AFTER : ASK_OPEN_ALONE, ASK_OPEN] : [],
    valuationMethodOf(fyo) === ValuationMethod.MovingAverage
      ? [AVERAGE]
      : (await hasMixedReturn(fyo, toDate))
      ? [RETURNED]
      : [],
    sentBack.length
      ? [
          fillReturnWords(SENT_BACK, {
            returns: `${sentBack.slice(0, 5).join(', ')}${
              sentBack.length > 5 ? ', …' : ''
            }`,
          }),
        ]
      : [],
  ]
    .filter((x) => x.length)
    .map(joinWords);
  return { count: toCheck.length, lines, advice: joinWords(steps), steps };
}
