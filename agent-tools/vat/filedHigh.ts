/**
 * What a filed return has in [37] or [38] above all that Pacioli had named for
 * it (issue 403), such as a bill that isn't in the books yet. Once it is
 * entered, it reads as on no filed return: filed again, it would be deducted or
 * paid twice. Nobody but the owner knows what it was for, so each sentence that
 * asks for the same line names it first, for as long as it is open.
 */
import { formatUnits, Units, ZERO } from '../decimal';
import type { Said } from './importVatReturn';

type Words = Said['words'];
export type HighWay = 'favour' | 'against';

/** What an amount that is asked for can be on already. */
export interface High {
  way: HighWay;
  records: { period: string; amount: Units }[];
  /** As much of the amount as fits, and what is left of it. */
  fits: Units;
  rest: Units;
  /** Named for another amount already, in the same reading. */
  again: boolean;
  /**
   * Nothing else was entered since this one was recorded: recorded again, it
   * is told of the amount, and has it.
   */
  end?: string;
}

const W: Record<
  | 'higher38'
  | 'higher37'
  | 'whole'
  | 'part'
  | 'again'
  | 'end'
  | 'then38'
  | 'then37'
  | 'thenCredit'
  | 'thenTooLow'
  | 'thenOwn'
  | 'thenAsk',
  Words
> = {
  higher38: {
    en: '[38] of the return filed for {record} was {over} higher than what Pacioli named then.',
    vi: 'Chỉ tiêu [38] của tờ khai đã nộp kỳ {record} cao hơn số Pacioli đã nêu lúc đó {over}.',
    pl: 'Pole [38] deklaracji złożonej za {record} było o {over} wyższe niż kwota, którą Pacioli wtedy podał.',
  },
  higher37: {
    en: '[37] of the return filed for {record} was {over} higher than what Pacioli named then.',
    vi: 'Chỉ tiêu [37] của tờ khai đã nộp kỳ {record} cao hơn số Pacioli đã nêu lúc đó {over}.',
    pl: 'Pole [37] deklaracji złożonej za {record} było o {over} wyższe niż kwota, którą Pacioli wtedy podał.',
  },
  whole: {
    en: 'Was that for this? Then it is on a return already: enter 0 for it, and don’t file it a second time.',
    vi: 'Có phải số đó là cho khoản này không? Nếu đúng, khoản này đã có trên tờ khai rồi: hãy ghi 0 cho khoản này và không khai lần thứ hai.',
    pl: 'Czy chodziło o tę kwotę? Jeśli tak, jest już w deklaracji: wpisz za nią 0 i nie wykazuj jej w deklaracji drugi raz.',
  },
  part: {
    en: 'Was that for this? Then {fits} of it is on a return already: don’t file that a second time. Look at the returns you filed before you file the other {rest}.',
    vi: 'Có phải số đó là cho khoản này không? Nếu đúng, {fits} của khoản này đã có trên tờ khai rồi: không khai lần thứ hai. Hãy xem lại các tờ khai đã nộp trước khi khai phần còn lại {rest}.',
    pl: 'Czy chodziło o tę kwotę? Jeśli tak, {fits} z niej jest już w deklaracji: nie wykazuj tego w deklaracji drugi raz. Zanim wykażesz pozostałe {rest}, sprawdź złożone deklaracje.',
  },
  again: {
    en: 'The same amount is named here for something else as well: count it only once.',
    vi: 'Số đó cũng được nêu ở đây cho một khoản khác: chỉ tính một lần.',
    pl: 'Tę samą kwotę podano tu także przy czymś innym: licz ją tylko raz.',
  },
  end: {
    en: 'If it was for this, the owner can take the record of the return for {record} back and record it again with the same figures: nothing else dated up to the end of {record} was entered since, and Pacioli then counts it as filed.',
    vi: 'Nếu số đó là cho khoản này, chủ doanh nghiệp có thể hủy bản ghi tờ khai kỳ {record} rồi ghi nhận lại với đúng các số cũ: từ đó đến nay không ghi sổ khoản nào khác có ngày đến hết kỳ {record}, và Pacioli sẽ tính khoản này là đã khai.',
    pl: 'Jeśli chodziło o tę kwotę, właściciel może wycofać zapis deklaracji za {record} i zapisać ją ponownie z tymi samymi kwotami: od tego czasu nie wprowadzono nic innego z datą do końca okresu {record}, a Pacioli uzna ją za złożoną.',
  },
  then38: {
    en: 'For what no filed return has, ask your accountant about [38] of the return being made.',
    vi: 'Với phần chưa có trên tờ khai đã nộp nào, hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
    pl: 'O to, czego nie ma w żadnej złożonej deklaracji, zapytaj księgowego: chodzi o pole [38] sporządzanej deklaracji.',
  },
  then37: {
    en: 'For what no filed return has, ask your accountant soon about [37] of the return being made.',
    vi: 'Với phần chưa có trên tờ khai đã nộp nào, hãy sớm hỏi kế toán về chỉ tiêu [37] của tờ khai đang lập.',
    pl: 'O to, czego nie ma w żadnej złożonej deklaracji, jak najszybciej zapytaj księgowego: chodzi o pole [37] sporządzanej deklaracji.',
  },
  thenCredit: {
    en: 'By what no filed return has, the credit on the return for {of} was too high: ask your accountant soon about a supplementary return for {of} and [37] of the return being made.',
    vi: 'Phần chưa có trên tờ khai đã nộp nào làm số thuế chuyển kỳ sau trên tờ khai kỳ {of} cao hơn thực tế: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {of} và chỉ tiêu [37] của tờ khai đang lập.',
    pl: 'O kwotę, której nie ma w żadnej złożonej deklaracji, nadwyżka w deklaracji za {of} była za wysoka: jak najszybciej zapytaj księgowego o korektę za {of} i pole [37] sporządzanej deklaracji.',
  },
  thenTooLow: {
    en: 'In either case the return for {of} was too low: ask your accountant soon about interest for late payment and, for what no filed return has, about a supplementary return for {of}.',
    vi: 'Dù thế nào thì tờ khai kỳ {of} cũng đã khai thiếu: hãy sớm hỏi kế toán về tiền chậm nộp và, với phần chưa có trên tờ khai đã nộp nào, về việc khai bổ sung cho kỳ {of}.',
    pl: 'W obu przypadkach deklaracja za {of} była za niska: jak najszybciej zapytaj księgowego o odsetki za zwłokę, a co do kwoty, której nie ma w żadnej złożonej deklaracji, o korektę za {of}.',
  },
  thenAsk: {
    en: 'For what no filed return has, ask your accountant soon.',
    vi: 'Với phần chưa có trên tờ khai đã nộp nào, hãy sớm hỏi kế toán.',
    pl: 'O to, czego nie ma w żadnej złożonej deklaracji, jak najszybciej zapytaj księgowego.',
  },
  thenOwn: {
    en: 'For what no filed return has, ask your accountant soon about a supplementary return for {of}.',
    vi: 'Với phần chưa có trên tờ khai đã nộp nào, hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {of}.',
    pl: 'O to, czego nie ma w żadnej złożonej deklaracji, jak najszybciej zapytaj księgowego: chodzi o korektę za {of}.',
  },
};

export type HighThen =
  | 'then38'
  | 'then37'
  | 'thenCredit'
  | 'thenTooLow'
  | 'thenOwn'
  | 'thenAsk';

/** After what the amount is: where it can be already, and what to do else. */
export function highSaid(high: High, then: HighThen, of = ''): Said[] {
  const words = high.way === 'favour' ? W.higher38 : W.higher37;
  return [
    ...high.records.map(({ period, amount }) => ({
      words,
      amounts: { over: formatUnits(amount) },
      names: { record: period },
    })),
    high.rest === ZERO
      ? { words: W.whole, amounts: {} }
      : {
          words: W.part,
          amounts: {
            fits: formatUnits(high.fits),
            rest: formatUnits(high.rest),
          },
        },
    ...(high.again ? [{ words: W.again, amounts: {} }] : []),
    { words: W[then], amounts: {}, names: { of } },
    ...(high.end
      ? [{ words: W.end, amounts: {}, names: { record: high.end } }]
      : []),
  ];
}
