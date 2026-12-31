/**
 * What the VAT return says of VAT on imports (issue 403). No figure of the
 * return changes by it:
 *
 * No amount to add or take off is named before [43] is given as it was filed,
 * unless it is of this period's own imports alone (`alone` in importVat.ts):
 * else it hangs together with [22], and only [43] parts them.
 *
 * - IMPORT_VAT_NOT_ON_RETURN: the VAT that belongs on this return and isn't in
 *   [24] and [25], and what customs hasn't been paid yet.
 * - IMPORT_VAT_IN_22: [22] comes from the books, so it holds such VAT that
 *   Pacioli's earlier returns left out.
 * - IMPORT_VAT_ON_SUPPLIER: posted bills that owe it to the supplier.
 *
 * `say` has the sentences for the page, in its languages, with their amounts
 * apart; `message` is the English for the agent.
 */
import type { NamedOn } from './namedLines';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { highSaid } from './filedHigh';
import type { Higher } from './filedLater';
import { BeforeReturn, takenBackIn } from './importVatBefore';
import {
  ImportVat,
  importVatAccounts,
  ImportVatPart,
  importVatIn,
  importVatOf,
} from './importVat';
import { importVatEffectOf } from 'models/baseModels/Tax/importVat';
import { abs, formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { dongFigures } from '../finance/tax/dong';
import { above, least } from '../contractorTaxPaid';
import { dayBefore } from 'models/vatMethod';
import { dateToISO } from '../money';

export type Words = { en: string; vi: string; pl: string };
export interface Said {
  words: Words;
  /** The amounts in {braces}, in đồng, as decimals. */
  amounts: Record<string, string>;
  /** Names in {braces}. */
  names?: Record<string, string>;
  /** Rates in {braces}, as recorded: written as the language does. */
  rates?: Record<string, string>;
  /** It starts a paragraph of its own on the page. */
  apart?: true;
  /** Issue 455: it names this for [37] or [38] of the return being made. */
  on?: NamedOn;
}
/** What an earlier return was told and has only a part of (issue 403). */
export const REST: Record<'favour' | 'against', Words> = {
  favour: {
    en: 'Pacioli named {all} for [38] of the return for {period}, and {had} of it was filed there. Look at the returns you filed before you file the other {rest}. If your accountant left it out because it can’t be deducted, leave it out here too.',
    vi: 'Pacioli đã nêu {all} cho chỉ tiêu [38] của tờ khai kỳ {period}, và tờ khai đã nộp có {had} trong số đó. Hãy xem lại các tờ khai đã nộp trước khi khai phần còn lại {rest}. Nếu kế toán đã bỏ ra vì không được khấu trừ thì ở đây cũng không ghi.',
    pl: 'Pacioli podał {all} dla pola [38] deklaracji za {period}, a złożono tam z tego {had}. Zanim wykażesz pozostałe {rest}, sprawdź złożone deklaracje. Jeśli księgowy pominął tę kwotę, bo nie podlega odliczeniu, pomiń ją także tutaj.',
  },
  against: {
    en: 'Pacioli named {all} for [37] of the return for {period}, and {had} of it was filed there. Look at the returns you filed before you file the other {rest}. Ask your accountant soon.',
    vi: 'Pacioli đã nêu {all} cho chỉ tiêu [37] của tờ khai kỳ {period}, và tờ khai đã nộp có {had} trong số đó. Hãy xem lại các tờ khai đã nộp trước khi khai phần còn lại {rest}. Hãy sớm hỏi kế toán.',
    pl: 'Pacioli podał {all} dla pola [37] deklaracji za {period}, a złożono tam z tego {had}. Zanim wykażesz pozostałe {rest}, sprawdź złożone deklaracje. Jak najszybciej zapytaj księgowego.',
  },
};
/** The same, where a filed return can have the rest already (filedHigh.ts). */
const REST_OF: typeof REST = {
  favour: {
    en: 'Pacioli named {all} for [38] of the return for {period}, and {had} of it was filed there. That leaves {rest}.',
    vi: 'Pacioli đã nêu {all} cho chỉ tiêu [38] của tờ khai kỳ {period}, và tờ khai đã nộp có {had} trong số đó. Còn lại {rest}.',
    pl: 'Pacioli podał {all} dla pola [38] deklaracji za {period}, a złożono tam z tego {had}. Pozostaje {rest}.',
  },
  against: {
    en: 'Pacioli named {all} for [37] of the return for {period}, and {had} of it was filed there. That leaves {rest}.',
    vi: 'Pacioli đã nêu {all} cho chỉ tiêu [37] của tờ khai kỳ {period}, và tờ khai đã nộp có {had} trong số đó. Còn lại {rest}.',
    pl: 'Pacioli podał {all} dla pola [37] deklaracji za {period}, a złożono tam z tego {had}. Pozostaje {rest}.',
  },
};
export const NOT_DEDUCTIBLE: Words = {
  en: 'If your accountant left it out because it can’t be deducted, leave it out here too.',
  vi: 'Nếu kế toán đã bỏ ra vì không được khấu trừ thì ở đây cũng không ghi.',
  pl: 'Jeśli księgowy pominął tę kwotę, bo nie podlega odliczeniu, pomiń ją także tutaj.',
};
export const restSaid = (
  way: 'favour' | 'against',
  x: { period: string; all: Units; had: Units; open: Units }
): Said[] => [
  {
    words: REST_OF[way],
    amounts: {
      all: formatUnits(x.all),
      had: formatUnits(x.had),
      rest: formatUnits(x.open),
    },
    names: { period: x.period },
    // Issue 455: a filed return can have it already, so no amount.
    on: { line: way === 'favour' ? '38' : '37' },
  },
];
/** The part that a filed return was told, and what it has of it. */
export type Partly = { period: string; all: Units; had: Units } | null;

export interface ImportVatIssue {
  code:
    | 'IMPORT_VAT_NOT_ON_RETURN'
    | 'IMPORT_VAT_IN_22'
    | 'IMPORT_VAT_ON_SUPPLIER';
  entries?: string[];
  documents?: string[];
  [amount: string]: unknown;
  say: Said[];
  message: string;
}

const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
const money = (x: Units) => formatUnits(x);

export const saidInEnglish = (say: Said[]): string =>
  say
    .map(({ words, amounts, names, rates }) =>
      words.en.replace(
        /\{(\w+)\}/g,
        (all, key: string) =>
          amounts[key] ?? rates?.[key] ?? names?.[key] ?? all
      )
    )
    .join(' ');

const W: Record<string, Words> = {
  missing: {
    en: '{amount} of VAT paid at customs (33312) is in the books and not on this return: [24] and [25] are too low by it.',
    vi: 'Sổ sách có {amount} thuế GTGT đã nộp ở khâu nhập khẩu (33312), nhưng tờ khai này không có: chỉ tiêu [24] và [25] thiếu số đó.',
    pl: 'W księgach jest {amount} VAT zapłaconego przy imporcie (33312), którego nie ma w tej deklaracji: pola [24] i [25] są o tyle za niskie.',
  },
  toPay: {
    en: '[40] is too high by up to {high}.',
    vi: 'Chỉ tiêu [40] có thể cao hơn số đúng, nhiều nhất là {high}.',
    pl: 'Pole [40] jest za wysokie, najwyżej o {high}.',
  },
  toCarry: {
    en: '[41] and [43] are too low by up to {low}.',
    vi: 'Chỉ tiêu [41] và [43] có thể thấp hơn số đúng, nhiều nhất là {low}.',
    pl: 'Pola [41] i [43] są za niskie, najwyżej o {low}.',
  },
  add: {
    en: 'Before you file, have your accountant add it to [24] and [24a], what of it can be deducted to [25], and the value on the customs declaration to [23] and [23a]. You need the slip that shows it was paid.',
    vi: 'Trước khi nộp tờ khai, hãy nhờ kế toán cộng số này vào [24] và [24a], phần được khấu trừ vào [25], và giá trị trên tờ khai hải quan vào [23] và [23a]. Bạn cần có chứng từ nộp thuế.',
    pl: 'Przed złożeniem deklaracji poproś księgowego o dodanie tej kwoty do pól [24] i [24a], części podlegającej odliczeniu do pola [25], a wartości ze zgłoszenia celnego do pól [23] i [23a]. Potrzebny jest dowód zapłaty.',
  },
  ask43: {
    en: 'VAT on imports (33312) is in the books and not on this return. How much to add or take off depends on [43] of the return you filed for the period before. Give it to your agent, also when it is 0 (it is 0 if you have never filed one); then Pacioli names the amount. Don’t file this return before that.',
    vi: 'Sổ sách có thuế GTGT hàng nhập khẩu (33312) mà tờ khai này không có. Cần cộng thêm hay trừ đi bao nhiêu còn tùy chỉ tiêu [43] trên tờ khai bạn đã nộp cho kỳ trước. Hãy cho agent biết số đó, kể cả khi bằng 0 (nếu chưa từng nộp tờ khai nào thì là 0); khi đó Pacioli sẽ nêu số tiền. Đừng nộp tờ khai này trước khi làm việc đó.',
    pl: 'W księgach jest VAT od importu (33312), którego nie ma w tej deklaracji. Ile trzeba dodać lub odjąć, zależy od pola [43] deklaracji złożonej za poprzedni okres. Podaj je agentowi, także gdy wynosi 0 (jeśli żadnej jeszcze nie złożono, to 0); wtedy Pacioli poda kwotę. Nie składaj tej deklaracji wcześniej.',
  },
  doubt: {
    en: '{doubt} of VAT on imports was taken back in this period, and Pacioli took it off an import that customs isn’t paid for. If it was for one that is paid, have your accountant take it off this amount.',
    vi: 'Trong kỳ này có {doubt} thuế GTGT hàng nhập khẩu được ghi giảm, và Pacioli đã trừ vào lô hàng chưa nộp thuế cho hải quan. Nếu khoản ghi giảm là của lô hàng đã nộp thuế, hãy nhờ kế toán trừ khỏi số tiền này.',
    pl: 'W tym okresie wycofano {doubt} VAT od importu, a Pacioli odjęło to od importu, za który nie zapłacono urzędowi celnemu. Jeśli dotyczyło to importu już opłaconego, poproś księgowego o odjęcie tego od tej kwoty.',
  },
  doubtOnly: {
    en: '{doubt} of VAT on imports was taken back in this period, and Pacioli took it off an import that customs isn’t paid for. If it was for one that is paid, and a return you filed has that VAT, ask your accountant whether it has to come off [24], [24a] and [25] of this return.',
    vi: 'Trong kỳ này có {doubt} thuế GTGT hàng nhập khẩu được ghi giảm, và Pacioli đã trừ vào lô hàng chưa nộp thuế cho hải quan. Nếu khoản ghi giảm là của lô hàng đã nộp thuế, và một tờ khai đã nộp có số thuế đó, hãy hỏi kế toán xem có phải trừ khỏi chỉ tiêu [24], [24a] và [25] của tờ khai này không.',
    pl: 'W tym okresie wycofano {doubt} VAT od importu, a Pacioli odjęło to od importu, za który nie zapłacono urzędowi celnemu. Jeśli dotyczyło to importu już opłaconego, a złożona deklaracja ma ten VAT, zapytaj księgowego, czy trzeba go odjąć od pól [24], [24a] i [25] tej deklaracji.',
  },
  back: {
    en: '{amount} of VAT paid at customs (33312) was taken back in this period, and this return doesn’t have it. If it was added to an earlier return and hasn’t been taken off since, have your accountant take it off [24], [24a] and [25] of this one.',
    vi: 'Trong kỳ này có {amount} thuế GTGT khâu nhập khẩu (33312) được ghi giảm, và tờ khai này không có số đó. Nếu số này đã được cộng vào một tờ khai trước và từ đó đến nay chưa được trừ ra, hãy nhờ kế toán trừ khỏi [24], [24a] và [25] của tờ khai này.',
    pl: 'W tym okresie wycofano {amount} VAT zapłaconego przy imporcie (33312), a ta deklaracja tego nie uwzględnia. Jeśli dodano go do wcześniejszej deklaracji i od tego czasu go nie odjęto, poproś księgowego o odjęcie go od pól [24], [24a] i [25] tej deklaracji.',
  },
  unpaid: {
    en: 'By the books, {unpaid} of this period’s VAT on imports (33312) hasn’t been paid to customs yet; a payment counts for the oldest import first. It belongs on the return of the month or quarter in which it is paid.',
    vi: 'Theo sổ sách, {unpaid} thuế GTGT hàng nhập khẩu (33312) của kỳ này chưa được nộp; tiền nộp được tính cho lô nhập khẩu cũ nhất trước. Số này thuộc tờ khai của tháng hoặc quý nộp thuế.',
    pl: 'Według ksiąg {unpaid} VAT od importu (33312) z tego okresu nie zapłacono jeszcze; wpłata zalicza się najpierw na najstarszy import. Należy do deklaracji za miesiąc lub kwartał zapłaty.',
  },
  allOfTie: {
    en: 'This is the difference between the VAT accounts (1331, 1332) and [24]: don’t look for another.',
    vi: 'Đây chính là chênh lệch giữa tài khoản 133 và chỉ tiêu [24], không có chênh lệch nào khác.',
    pl: 'To jest cała różnica między kontami VAT (1331, 1332) a polem [24]; innej nie ma.',
  },
  partOfTie: {
    en: '{tie} of the difference between the VAT accounts (1331, 1332) and [24] is this.',
    vi: 'Trong chênh lệch giữa tài khoản 133 và chỉ tiêu [24], {tie} là do khoản này.',
    pl: 'Z różnicy między kontami VAT (1331, 1332) a polem [24] przypada na to {tie}.',
  },
  noRate: {
    en: 'The đồng of {entries} aren’t known, so their VAT is in no amount here: record the rate.',
    vi: 'Chưa biết số tiền đồng của {entries}, nên các số trên không gồm khoản đó. Hãy ghi tỷ giá.',
    pl: 'Nie są znane kwoty w dongach dla {entries}, więc nie ma ich w tych kwotach. Zapisz kurs.',
  },
  in22: {
    en: '[22] has VAT paid at customs (33312) that Pacioli’s earlier returns don’t have in [24].',
    vi: 'Chỉ tiêu [22] có thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà các tờ khai trước của Pacioli không có ở chỉ tiêu [24].',
    pl: 'Pole [22] zawiera VAT zapłacony przy imporcie (33312), którego wcześniejsze deklaracje z Pacioli nie mają w polu [24].',
  },
  cantTell: {
    en: '[22] can have VAT paid at customs (33312) that Pacioli’s earlier returns don’t have in [24]. How much can’t be told, because Pacioli can’t work out its return for {period}.',
    vi: 'Chỉ tiêu [22] có thể có thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà các tờ khai trước của Pacioli không có ở chỉ tiêu [24]. Không xác định được là bao nhiêu, vì Pacioli không lập được tờ khai cho kỳ {period}.',
    pl: 'Pole [22] może zawierać VAT zapłacony przy imporcie (33312), którego wcześniejsze deklaracje z Pacioli nie mają w polu [24]. Nie da się ustalić ile, bo Pacioli nie może wyliczyć deklaracji za {period}.',
  },
  give43: {
    en: 'Give your agent [43] of the return you filed for the period before, also when it is 0 (it is 0 if you have never filed one): that is the right [22].',
    vi: 'Hãy cho agent biết chỉ tiêu [43] trên tờ khai bạn đã nộp cho kỳ trước, kể cả khi bằng 0 (nếu chưa từng nộp tờ khai nào thì là 0): đó là số đúng cho chỉ tiêu [22].',
    pl: 'Podaj agentowi pole [43] deklaracji złożonej za poprzedni okres, także gdy wynosi 0 (jeśli żadnej jeszcze nie złożono, to 0): to jest właściwe [22].',
  },
  inBooks: {
    en: 'The books have {all} of VAT paid at customs (33312) that Pacioli’s earlier returns don’t have in [24].',
    vi: 'Sổ sách có {all} thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà các tờ khai trước của Pacioli không có ở chỉ tiêu [24].',
    pl: 'W księgach jest {all} VAT zapłaconego przy imporcie (33312), którego wcześniejsze deklaracje z Pacioli nie mają w polu [24].',
  },
  whether: {
    en: 'Ask your accountant whether the returns you filed have all the VAT paid at customs that can be deducted. What none of them has belongs in [38].',
    vi: 'Hãy hỏi kế toán xem các tờ khai đã nộp có đủ số thuế GTGT đã nộp ở khâu nhập khẩu được khấu trừ hay không. Phần chưa có trong tờ khai nào thì ghi vào chỉ tiêu [38].',
    pl: 'Zapytaj księgowego, czy złożone deklaracje mają cały VAT zapłacony przy imporcie, który można odliczyć. To, czego nie ma w żadnej z nich, wpisuje się w polu [38].',
  },
  in38: {
    en: 'If no return you filed has this VAT, neither in [24] nor in [22], ask your accountant to put what of it can be deducted, {all} at most, in [38] of the return for the month or quarter in which you found that out.',
    vi: 'Nếu không có tờ khai nào đã nộp ghi số thuế này, ở chỉ tiêu [24] hay [22], hãy nhờ kế toán ghi phần được khấu trừ, nhiều nhất là {all}, vào chỉ tiêu [38] của tờ khai cho kỳ phát hiện ra việc này.',
    pl: 'Jeśli żadna złożona deklaracja nie ma tego VAT ani w polu [24], ani w polu [22], poproś księgowego o wpisanie części podlegającej odliczeniu, najwyżej {all}, w polu [38] deklaracji za okres, w którym to wykryto.',
  },
  tooSoon: {
    en: '[22] has VAT on imports (33312) from earlier months that customs isn’t paid for by the books. It can’t be deducted yet.',
    vi: 'Chỉ tiêu [22] có thuế GTGT hàng nhập khẩu (33312) của các tháng trước mà theo sổ sách chưa được nộp cho hải quan. Số này chưa được khấu trừ.',
    pl: 'Pole [22] zawiera VAT od importu (33312) z wcześniejszych miesięcy, którego według ksiąg nie zapłacono urzędowi celnemu. Nie można go jeszcze odliczyć.',
  },
  over: {
    en: 'The returns you filed have {over} more of VAT paid at customs (33312) than the books allow: it was taken back, or customs isn’t paid for it. Ask your accountant whether it belongs in [37] of this return or on a supplementary one.',
    vi: 'Các tờ khai đã nộp có thuế GTGT khâu nhập khẩu (33312) nhiều hơn mức sổ sách cho phép {over}: số này đã được ghi giảm, hoặc chưa nộp cho hải quan. Hãy hỏi kế toán xem cần ghi vào chỉ tiêu [37] của tờ khai này hay nộp tờ khai bổ sung.',
    pl: 'Złożone deklaracje mają o {over} więcej VAT zapłaconego przy imporcie (33312), niż pozwalają księgi: wycofano go albo nie zapłacono go jeszcze urzędowi celnemu. Zapytaj księgowego, czy należy do pola [37] tej deklaracji, czy do korekty.',
  },
  maybeSettled: {
    en: 'Check first whether that is settled already: not every earlier return is recorded in Pacioli, or one of them took [22] from the books.',
    vi: 'Trước hết hãy kiểm tra xem khoản này đã được xử lý chưa: có tờ khai kỳ trước chưa được ghi nhận trong Pacioli, hoặc có tờ khai lấy chỉ tiêu [22] theo sổ sách.',
    pl: 'Najpierw sprawdź, czy nie jest to już rozliczone: nie każda wcześniejsza deklaracja jest zapisana w Pacioli albo w jednej z nich pole [22] pochodzi z ksiąg.',
  },
  notFiledHigh: {
    en: 'The books have {all} of VAT paid at customs (33312) that Pacioli finds on no filed return.',
    vi: 'Sổ sách có {all} thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà Pacioli không thấy trên tờ khai đã nộp nào.',
    pl: 'W księgach jest {all} VAT zapłaconego przy imporcie (33312), którego Pacioli nie znajduje w żadnej złożonej deklaracji.',
  },
  overHigh: {
    en: 'The returns you filed have {over} more of VAT paid at customs (33312) than the books allow: it was taken back, or customs isn’t paid for it.',
    vi: 'Các tờ khai đã nộp có thuế GTGT khâu nhập khẩu (33312) nhiều hơn mức sổ sách cho phép {over}: số này đã được ghi giảm, hoặc chưa nộp cho hải quan.',
    pl: 'Złożone deklaracje mają o {over} więcej VAT zapłaconego przy imporcie (33312), niż pozwalają księgi: wycofano go albo nie zapłacono go jeszcze urzędowi celnemu.',
  },
  notFiled: {
    en: 'The books have {all} of VAT paid at customs (33312) that Pacioli finds on no filed return. Look at the returns you filed before you file it. Ask your accountant to put what of it can be deducted, {all} at most, in [38] of this return.',
    vi: 'Sổ sách có {all} thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà Pacioli không thấy trên tờ khai đã nộp nào. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy nhờ kế toán ghi phần được khấu trừ, nhiều nhất là {all}, vào chỉ tiêu [38] của tờ khai này.',
    pl: 'W księgach jest {all} VAT zapłaconego przy imporcie (33312), którego Pacioli nie znajduje w żadnej złożonej deklaracji. Zanim to wykażesz, sprawdź złożone deklaracje. Poproś księgowego o wpisanie części podlegającej odliczeniu, najwyżej {all}, w polu [38] tej deklaracji.',
  },
  record: {
    en: 'Pacioli has no record of the return for {period}, so it can’t tell. The owner can record the returns from that one on, on the VAT return page.',
    vi: 'Pacioli chưa có ghi nhận về tờ khai kỳ {period} nên không xác định được. Chủ doanh nghiệp có thể ghi nhận các tờ khai đã nộp từ kỳ đó trở đi trên trang tờ khai thuế GTGT.',
    pl: 'Pacioli nie ma zapisu deklaracji za {period}, więc nie może tego ustalić. Właściciel może zapisać deklaracje od tej począwszy na stronie deklaracji VAT.',
  },
  onSupplier: {
    en: '{bill} has {vat} of VAT on imports (33312) in what you owe the supplier, and [23] is too high by it. Check it before you pay.',
    vi: 'Hóa đơn {bill} có {vat} thuế GTGT hàng nhập khẩu (33312) nằm trong số phải trả nhà cung cấp, nên chỉ tiêu [23] cao hơn thực tế đúng số đó. Hãy kiểm tra trước khi thanh toán.',
    pl: 'Faktura {bill} ma {vat} VAT od importu (33312) w kwocie należnej dostawcy, a pole [23] jest o tyle za wysokie. Sprawdź ją przed zapłatą.',
  },
  offSupplier: {
    en: '{bill} takes {vat} of VAT on imports (33312) off what you owe the supplier. Check it before you pay.',
    vi: 'Hóa đơn {bill} trừ {vat} thuế GTGT hàng nhập khẩu (33312) khỏi số phải trả nhà cung cấp. Hãy kiểm tra trước khi thanh toán.',
    pl: 'Faktura {bill} odejmuje {vat} VAT od importu (33312) od kwoty należnej dostawcy. Sprawdź ją przed zapłatą.',
  },
  correct: {
    en: 'Have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. To correct a bill, cancel it and enter it again without that tax. If the bill is paid, or its month is closed or filed, ask your accountant first.',
    vi: 'Từ khi ghi sổ hóa đơn này, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Để sửa hóa đơn, hãy hủy và nhập lại không có mẫu thuế đó. Nếu hóa đơn đã thanh toán, hoặc tháng của hóa đơn đã khóa sổ hay đã nộp tờ khai, hãy hỏi kế toán trước.',
    pl: 'Czy od zaksięgowania tej faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Aby poprawić fakturę, anuluj ją i wprowadź ponownie bez tego podatku. Jeśli faktura jest zapłacona albo jej miesiąc zamknięto lub rozliczono, najpierw zapytaj księgowego.',
  },
  entry: {
    en: 'Then book the VAT with an entry: debit 1331, credit 33312.',
    vi: 'Sau đó ghi thuế GTGT bằng một bút toán: Nợ 1331, Có 33312.',
    pl: 'Następnie zaksięguj VAT zapisem: Wn 1331, Ma 33312.',
  },
};

export interface ReturnPeriod {
  from: string;
  to: string;
  /** Its own figures, in đồng. */
  v22: Units;
  v40: Units;
  /** [22] is from the books. */
  from22: boolean;
  /** 1331 and [24] differ by this, in the books' currency. */
  tie: Units;
  foreign: boolean;
  inputs: string[];
  /** [38] is given on the call. */
  given38: boolean;
  /** What [22] went down by for such VAT taken back in the period. */
  off22: Units;
  /** The owner recorded this very return as filed: what of the VAT it has. */
  filed: { claimed: Units } | null;
  /** Its [22] is from the record of the return before it. */
  after: boolean;
  /** [43] of the period before is known, given or recorded: no guess. */
  given43: boolean;
  /** A return that was filed for a period before has such VAT. */
  claimed: boolean;
  /**
   * What the filed returns have of such VAT booked since a day isn't known: a
   * period has no record (the first one), or a recorded [22] came from the
   * books, which have all of it (null). False: all are recorded. Without a
   * day: since the first record.
   */
  notKnown: (since?: string) => { period: string | null } | false;
  /** What a filed return can have of such VAT already (filedHigh.ts). */
  higher: Higher;
  /** Gets what no filed return has, and what they have too much. */
  older?: (x: { left: Units; over: Units }) => void;
  /** The last filed return that has only a part of what it was told. */
  partly: { in38: Partly; in37: Partly } | null;
  /** Of such VAT booked before: what is in [22], and in no figure so far. */
  before: (
    vat: ImportVat,
    inDong: Awaited<ReturnType<typeof dongOf>>
  ) => Promise<BeforeReturn>;
}

export async function importVatIssues(
  fyo: Fyo,
  p: ReturnPeriod
): Promise<ImportVatIssue[]> {
  const issues: ImportVatIssue[] = [];
  const put = (
    code: ImportVatIssue['code'],
    say: Said[],
    more: Record<string, unknown>
  ) => issues.push({ code, ...more, say, message: saidInEnglish(say) });
  const vat = await importVatOf(fyo, p.to);
  if (vat) {
    const inDong = await dongOf(fyo, vat.booked, p.foreign ? p.inputs : null);
    const here = (x: ImportVatPart) => x.date >= p.from && x.date <= p.to;
    const now = vat.deductible.filter(here);
    const open = vat.unpaidOn(p.to);
    // [22] first: VAT that was booked before and is paid now can be in it.
    const older = await vatBefore(p, vat, inDong);
    if (!older.unknown) p.older?.({ left: older.left, over: older.over });
    const early = least(
      older.in22,
      inDong.sum(open.filter((x) => x.date < p.from))
    );
    // An amount is right without [43] only if nothing before the period has a
    // part in it: else [43] as filed comes first.
    const asks43 = !p.given43 && !p.filed && !vat.alone(p.from, p.to);
    const own = inDong.sum(now);
    // On a return that is filed there is nothing to add any more: what it
    // leaves out is named on the next one.
    const amount = !p.filed
      ? own
      : own < ZERO
      ? least(own - least(p.filed.claimed, ZERO), ZERO)
      : ZERO;
    // What is taken back comes off once: here, and what this month's own can't
    // take, off what is left of before. The two together are never more than
    // what is paid at customs and still in the books.
    const left = least(
      above(older.left - above(-amount)),
      above(inDong.sum(vat.deductible) - above(amount))
    );
    // It can have been for an import that is paid (`careful`). Once customs'
    // repayment is in the books, the amount is right.
    const doubt = p.foreign
      ? ZERO
      : least(
          above(amount - inDong.sum(vat.careful.deductible.filter(here))),
          vat.notRepaid(p.from, p.to)
        );
    const openHere = open.filter((x) => x.date >= p.from);
    const unpaid = inDong.sum(openHere);
    const names = [
      ...new Set([
        ...importVatIn(now, p.from, p.to).entries,
        ...openHere.map((x) => x.entry),
      ]),
    ].sort();
    const unknown = names.filter((x) => inDong.unknown.has(x));
    const said43 = asks43 && names.length > 0;
    if (said43)
      put('IMPORT_VAT_NOT_ON_RETURN', [{ words: W.ask43, amounts: {} }], {
        entries: [
          ...new Set([
            ...names,
            ...importVatIn(vat.booked, p.from, p.to).entries,
          ]),
        ].sort(),
        asks43: true,
      });
    else if (
      amount !== ZERO ||
      unpaid > ZERO ||
      unknown.length ||
      (doubt > ZERO && !p.filed)
    ) {
      const high = least(above(amount), above(p.v40));
      const booked = importVatIn(vat.booked, p.from, p.to).amount;
      const say: Said[] = [];
      const add = (
        words: Words,
        amounts: Record<string, Units> = {},
        given?: Record<string, string>
      ) =>
        say.push({
          words,
          amounts: Object.fromEntries(
            Object.entries(amounts).map(([k, x]) => [k, money(x)])
          ),
          ...(given ? { names: given } : {}),
        });
      if (amount > ZERO) {
        add(W.missing, { amount });
        if (high > ZERO) add(W.toPay, { high });
        if (amount > high) add(W.toCarry, { low: amount - high });
        add(W.add);
        if (doubt > ZERO) add(W.doubt, { doubt });
      } else {
        if (amount < ZERO) add(W.back, { amount: -amount });
        if (doubt > ZERO && !p.filed) add(W.doubtOnly, { doubt });
      }
      if (unpaid > ZERO) add(W.unpaid, { unpaid });
      if (unknown.length) add(W.noRate, {}, { entries: unknown.join(', ') });
      // Compared in the books' currency, and said only where that is đồng.
      if (!p.foreign && booked !== ZERO && p.tie !== ZERO)
        if (booked === p.tie) add(W.allOfTie);
        else add(W.partOfTie, { tie: booked });
      put('IMPORT_VAT_NOT_ON_RETURN', say, {
        // With nothing to add, the entries that took it back.
        entries: names.length
          ? names
          : [...new Set(importVatIn(vat.booked, p.from, p.to).entries)].sort(),
        amount: money(amount),
        ...(unpaid > ZERO ? { unpaid: money(unpaid) } : {}),
      });
    }
    // [38] for what no return has: said only once [43] is given.
    const all = { all: money(left) };
    const say: Said[] = [];
    const add = (
      words: Words,
      amounts = {},
      names?: Said['names'],
      on?: NamedOn
    ) =>
      say.push({
        words,
        amounts,
        ...(names ? { names } : {}),
        ...(on ? { on } : {}),
      });
    const in38 = p.given43 && !p.filed && !p.given38 && left > ZERO;
    // Said as a fact only where every return since the first of it is known.
    const since = vat.booked.reduce(
      (day, x) => (x.date < day ? x.date : day),
      p.from
    );
    const over = p.given43 && older.over > ZERO && !p.filed;
    const doubtful =
      p.after && (in38 || over) ? p.notKnown(in38 ? since : undefined) : false;
    let asked38 = ZERO;
    const higher = (way: 'favour' | 'against', amount: Units) => {
      // What the books don't have any more has no day.
      const day = way === 'favour' ? since : '';
      const high = p.higher(way, { from: day, to: day }, amount);
      if (high && way === 'favour') asked38 += high.fits;
      return high;
    };
    /** Says what is left of an earlier return's part; gives what isn't. */
    const addRest = (way: 'favour' | 'against', open: Units) => {
      const part = way === 'favour' ? p.partly?.in38 : p.partly?.in37;
      const rest = part ? least(open, part.all - part.had) : ZERO;
      const high = part && higher(way, rest);
      if (part && high)
        say.push(
          ...restSaid(way, { ...part, open: rest }),
          ...highSaid(high, way === 'favour' ? 'then38' : 'thenAsk'),
          ...(way === 'favour' ? [{ words: NOT_DEDUCTIBLE, amounts: {} }] : [])
        );
      else if (part && rest > ZERO)
        add(
          REST[way],
          { all: money(part.all), had: money(part.had), rest: money(rest) },
          { period: part.period },
          {
            line: way === 'favour' ? '38' : '37',
            ...{ period: part.period, amount: money(rest) },
          }
        );
      return open - rest;
    };
    if (in38) {
      if (older.unknown) add(W.whether, {}, undefined, { line: '38' });
      else if (p.after && !doubtful) {
        const more = addRest('favour', left);
        const high = higher('favour', more);
        if (high) {
          add(W.notFiledHigh, { all: money(more) });
          say.push(...highSaid(high, 'then38'));
        } else if (more > ZERO)
          add(W.notFiled, { all: money(more) }, undefined, { line: '38' });
      } else {
        add(W.inBooks, all);
        add(W.in38, all, undefined, { line: '38' });
        if (doubtful && doubtful.period)
          add(W.record, {}, { period: doubtful.period });
      }
    } else if (p.given43 || p.filed) {
      // Nothing is left to say, or to add to a return that is filed.
    } else if (older.in22 > ZERO) {
      if (older.in22 <= early) add(W.tooSoon);
      else if (older.unknown) add(W.cantTell, {}, { period: older.unknown });
      else add(W.in22);
      // Asked for once: the period's own imports can have asked already.
      if (!said43) add(W.give43);
      // Also where [22] is 0 since the tax was paid as a return showed it.
    } else if (!p.given38 && left > ZERO && !said43) add(W.ask43);
    if (over) {
      const more = doubtful ? older.over : addRest('against', older.over);
      // Where it is doubtful, that is said already.
      const high = doubtful ? undefined : higher('against', more);
      if (high) {
        add(W.overHigh, { over: money(more) });
        say.push(...highSaid(high, 'then37'));
      } else if (more > ZERO)
        add(W.over, { over: money(more) }, undefined, { line: '37' });
      if (doubtful) add(W.maybeSettled);
    }
    if (say.length)
      put('IMPORT_VAT_IN_22', say, {
        entries: older.entries(older.in22 > left ? older.in22 : left),
        ...(p.given43 || p.filed ? {} : { asks43: true }),
        // At the most, not known: so not given as if it were.
        ...(older.unknown
          ? { cannotTell: older.unknown }
          : p.given43
          ? {
              ...(older.over > ZERO
                ? { [doubtful ? 'overAtMost' : 'over']: money(older.over) }
                : {}),
              ...(p.after && in38
                ? { [doubtful ? 'in38AtMost' : 'in38']: money(left) }
                : {}),
              ...(asked38 > ZERO ? { in38High: money(asked38) } : {}),
              amount: money(
                left + inDong.sum(open.filter((x) => x.date < p.from))
              ),
            }
          : {}),
      });
  }
  const bills = await billsOnSupplier(fyo, p.from, p.to);
  if (bills.length)
    put(
      'IMPORT_VAT_ON_SUPPLIER',
      [
        ...bills.map((b) => ({
          words: b.vat > ZERO ? W.onSupplier : W.offSupplier,
          amounts: { vat: money(abs(b.vat)) },
          names: { bill: b.name },
        })),
        { words: W.correct, amounts: {} },
        { words: W.entry, amounts: {} },
      ],
      { documents: bills.map((b) => b.name) }
    );
  return issues;
}

/**
 * Of VAT booked before the period: what [22] has of it, what was in no return
 * when the period began, and the entries that an amount of it is from.
 */
async function vatBefore(
  p: ReturnPeriod,
  vat: ImportVat,
  inDong: Awaited<ReturnType<typeof dongOf>>
) {
  // On books in another currency [22] is 0 unless it is given, or filed.
  if (
    (p.foreign && !p.after) ||
    // Filed with it, and its entries are cancelled since: that is said too.
    !(p.claimed || vat.booked.some((x) => x.date < p.from))
  )
    return {
      in22: ZERO,
      left: ZERO,
      over: ZERO,
      unknown: null as string | null,
      entries: (): string[] => [],
    };
  const { in22, left, unknown, over } = await p.before(vat, inDong);
  // Of each import what is still in the books, paid or not.
  const still = new Map<string, Units>();
  for (const x of [...vat.deductible, ...vat.unpaidOn(p.to)])
    still.set(x.entry, (still.get(x.entry) ?? ZERO) + inDong.one(x));
  return {
    over,
    in22: p.from22 ? least(above(in22 - p.off22), above(p.v22)) : ZERO,
    left,
    unknown,
    entries(of: Units) {
      const found = new Set<string>();
      let rest = of;
      // The newest first: the older ones went into a return, if any did.
      for (const x of vat.booked
        .filter((y) => y.date < p.from && y.amount > ZERO)
        .sort((a, b) => b.date.localeCompare(a.date))) {
        const its = still.get(x.entry) ?? ZERO;
        if (rest <= ZERO) break;
        if (its <= ZERO) continue;
        found.add(x.entry);
        rest -= its;
      }
      return [...found].sort();
    },
  };
}

/** The opening has input VAT, which can be of imports as well. */
export async function openingHasInputVat(fyo: Fyo, inputs: string[]) {
  const openings = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { entryType: 'Opening Entry' },
  })) as { name: string }[];
  if (!openings.length) return false;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      account: ['in', inputs],
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', openings.map((x) => x.name)],
      reverted: false,
    } as never,
  })) as { debit: unknown; credit: unknown }[];
  return rows.some((r) => u(r.debit) !== u(r.credit));
}

/**
 * What entries of a period took off 1331 against 33312: no refund, for which
 * [22] goes down (vatCarriedIn.ts), as far as there is a credit. What was
 * booked and undone in the period was never in it (`takenBackIn`).
 */
export async function importVatTakenBack(
  fyo: Fyo,
  p: { from: string; to: string; inputs: string[] },
  credit: Units
): Promise<{ entries: Map<string, Units>; off: Units }> {
  const entries = new Map<string, Units>();
  const booked = (await importVatOf(fyo, p.to))?.booked ?? [];
  for (const x of booked)
    if (x.date >= p.from && x.amount < ZERO)
      entries.set(x.entry, (entries.get(x.entry) ?? ZERO) - x.amount);
  if (!entries.size) return { entries, off: ZERO };
  const opening = await openingHasInputVat(fyo, p.inputs);
  const back = takenBackIn(booked, p.from, p.to, opening);
  return { entries, off: least(back, above(credit)) };
}

/**
 * Parts of entries in đồng. On books in another currency by the entry's own
 * đồng, or its saved rate; one with neither is named, and in no amount.
 */
export async function dongOf(
  fyo: Fyo,
  booked: ImportVatPart[],
  /** The input VAT accounts, on books in another currency; else null. */
  inputs: string[] | null
) {
  const unknown = new Set<string>();
  const of = new Map<string, { vnd: Units; amount: Units }>();
  if (inputs && booked.length) {
    const docs = booked.map((x) => ({
      schemaName: ModelNameEnum.JournalEntry as string,
      name: x.entry,
    }));
    const figures = await dongFigures(fyo, docs);
    for (const [k, x] of booked.entries()) {
      const amount = abs(x.amount);
      const dong = await figures.part(docs[k], inputs, amount);
      if (dong) of.set(x.entry, { vnd: dong.vnd, amount });
      else unknown.add(x.entry);
    }
  }
  const one = (x: ImportVatPart): Units => {
    if (!inputs) return x.amount;
    const its = of.get(x.entry);
    return its && its.amount !== ZERO
      ? (x.amount * its.vnd) / its.amount
      : ZERO;
  };
  return {
    unknown,
    one,
    sum: (parts: ImportVatPart[]) => parts.reduce((n, x) => n + one(x), ZERO),
  };
}

/** Posted bills of a period whose tax puts this VAT on the supplier. */
async function billsOnSupplier(fyo: Fyo, from: string, to: string) {
  const accounts = await importVatAccounts(fyo);
  if (!accounts.size) return [];
  const net = new Map<string, Units>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: {
      account: ['in', [...accounts]],
      referenceType: ModelNameEnum.PurchaseInvoice,
      reverted: false,
    } as never,
  })) as Record<string, unknown>[]) {
    const name = String(r.referenceName);
    net.set(name, (net.get(name) ?? ZERO) + u(r.debit) - u(r.credit));
  }
  if (!net.size) return [];
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'returnAgainst'],
    filters: { name: ['in', [...net.keys()]] },
  })) as { name: string; date: unknown; returnAgainst?: string | null }[];
  // What a debit note took back is owed no more.
  for (const b of bills)
    if (b.returnAgainst && net.has(b.returnAgainst))
      net.set(
        b.returnAgainst,
        (net.get(b.returnAgainst) as Units) + (net.get(b.name) as Units)
      );
  const effects = new Map<string, boolean>();
  const found: { name: string; vat: Units }[] = [];
  for (const b of bills) {
    const date = dateToISO(b.date) ?? '';
    const vat = net.get(b.name) as Units;
    if (b.returnAgainst || date < from || date > to || vat === ZERO) continue;
    for (const { tax } of (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: ['tax'],
      filters: { parent: b.name },
    })) as { tax?: string | null }[]) {
      if (!tax) continue;
      if (!effects.has(tax))
        effects.set(tax, (await importVatEffectOf(fyo, tax)) !== null);
      if (!effects.get(tax)) continue;
      found.push({ name: b.name, vat });
      break;
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}
