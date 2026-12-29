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
   * Returns with an amount on the same line that the owner hasn't said the use
   * of: it can be all of this. For [38] the amount waits for the answer.
   */
  open: Unanswered[];
}
/** A filed [37] or [38] that the owner hasn't said the use of. */
export interface Unanswered {
  line: '37' | '38';
  period: string;
  amount: Units;
}

const W: Record<
  | 'higher38'
  | 'higher37'
  | 'whole'
  | 'part'
  | 'again'
  | 'open'
  | 'ifOpen'
  | 'ifOpenThis'
  | 'net'
  | 'netThis'
  | 'waits'
  | 'waitsThis'
  | 'elseTooLow'
  | 'elseCredit'
  | 'elseOwn'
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
  open: {
    en: '[{line}] of the return for {record} has {amount}, and you haven’t said what it was for.',
    vi: 'Chỉ tiêu [{line}] của tờ khai kỳ {record} có {amount}, và bạn chưa cho biết số này là của khoản nào.',
    pl: 'Pole [{line}] deklaracji za {record} ma {amount}, a nie podano, czego dotyczy ta kwota.',
  },
  ifOpen: {
    en: 'If it was for {documents}, or a part of it, don’t file that again: say so on the VAT return page.',
    vi: 'Nếu là của {documents}, hoặc một phần của khoản đó, thì đừng khai lại: hãy cho biết điều này trên trang tờ khai thuế GTGT.',
    pl: 'Jeśli dotyczy {documents} lub części tej kwoty, nie wykazuj tego ponownie: zaznacz to na stronie deklaracji VAT.',
  },
  ifOpenThis: {
    en: 'If it was for this, or a part of it, don’t file that again: say so on the VAT return page.',
    vi: 'Nếu là của khoản này, hoặc một phần của khoản này, thì đừng khai lại: hãy cho biết điều này trên trang tờ khai thuế GTGT.',
    pl: 'Jeśli dotyczy tego lub części tej kwoty, nie wykazuj tego ponownie: zaznacz to na stronie deklaracji VAT.',
  },
  net: {
    en: 'If that figure already has {documents} taken off, or a part of it, don’t file that again: say so on the VAT return page.',
    vi: 'Nếu số này đã trừ {documents}, hoặc một phần của khoản đó, thì đừng khai lại: hãy cho biết điều này trên trang tờ khai thuế GTGT.',
    pl: 'Jeśli w tej kwocie odjęto już {documents} lub część tego, nie wykazuj tego ponownie: zaznacz to na stronie deklaracji VAT.',
  },
  netThis: {
    en: 'If that figure already has this taken off, or a part of it, don’t file that again: say so on the VAT return page.',
    vi: 'Nếu số này đã trừ khoản này, hoặc một phần của khoản này, thì đừng khai lại: hãy cho biết điều này trên trang tờ khai thuế GTGT.',
    pl: 'Jeśli w tej kwocie odjęto już to lub część tego, nie wykazuj tego ponownie: zaznacz to na stronie deklaracji VAT.',
  },
  waits: {
    en: 'It can be for {documents}, or for a part of it. Say that first, on the VAT return page. Until then, don’t file {documents} in [38] again.',
    vi: 'Số này có thể là của {documents}, hoặc một phần của khoản đó. Trước hết hãy cho biết điều đó trên trang tờ khai thuế GTGT. Cho đến lúc đó, đừng khai lại {documents} vào chỉ tiêu [38].',
    pl: 'Może dotyczyć {documents} lub części tego. Najpierw podaj to na stronie deklaracji VAT. Do tego czasu nie wykazuj {documents} ponownie w polu [38].',
  },
  waitsThis: {
    en: 'It can be for this, or for a part of it. Say that first, on the VAT return page. Until then, don’t file this in [38] again.',
    vi: 'Số này có thể là của khoản này, hoặc một phần của khoản này. Trước hết hãy cho biết điều đó trên trang tờ khai thuế GTGT. Cho đến lúc đó, đừng khai lại khoản này vào chỉ tiêu [38].',
    pl: 'Może dotyczyć tego lub części tego. Najpierw podaj to na stronie deklaracji VAT. Do tego czasu nie wykazuj tego ponownie w polu [38].',
  },
  elseTooLow: {
    en: 'If it wasn’t, and no other return you filed has it, the return for {of} was too low: ask your accountant soon about a supplementary return for {of}, with interest for late payment.',
    vi: 'Nếu không phải, và không tờ khai nào khác đã nộp có khoản này, thì tờ khai kỳ {of} đã khai thiếu: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {of}, kèm tiền chậm nộp.',
    pl: 'Jeśli nie, i nie ma tego w żadnej innej złożonej deklaracji, deklaracja za {of} była za niska: jak najszybciej zapytaj księgowego o korektę za {of} i odsetki za zwłokę.',
  },
  elseCredit: {
    en: 'If it wasn’t, and no other return you filed has it, the credit on the return for {of} was too high by that amount: ask your accountant soon about a supplementary return for {of} and [37] of the return being made.',
    vi: 'Nếu không phải, và không tờ khai nào khác đã nộp có khoản này, thì số thuế chuyển kỳ sau trên tờ khai kỳ {of} cao hơn thực tế đúng số này: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {of} và chỉ tiêu [37] của tờ khai đang lập.',
    pl: 'Jeśli nie, i nie ma tego w żadnej innej złożonej deklaracji, nadwyżka w deklaracji za {of} była o tyle za wysoka: jak najszybciej zapytaj księgowego o korektę za {of} i pole [37] sporządzanej deklaracji.',
  },
  elseOwn: {
    en: 'Was it on the return you filed then? If not, ask your accountant soon about a supplementary return for {of}.',
    vi: 'Khoản này có trên tờ khai bạn đã nộp khi đó không? Nếu không, hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {of}.',
    pl: 'Czy było to w deklaracji złożonej wtedy? Jeśli nie, jak najszybciej zapytaj księgowego o korektę za {of}.',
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

/** Each return with an amount that has no answer. */
export const openSaid = (open: Unanswered[]): Said[] =>
  open.map(({ line, period, amount }) => ({
    words: W.open,
    amounts: { amount: formatUnits(amount) },
    names: { line, record: period },
  }));
/**
 * The other line's document, such as a bill beside [37]: that figure was never
 * for it, but it can have been taken off there, as it was filed net.
 */
export const netSaid = (open: Unanswered[], documents: string): Said[] => [
  ...openSaid(open),
  {
    words: documents ? W.net : W.netThis,
    amounts: {},
    names: { documents },
  },
];
/** Where the sale's own return was too low, in the words for an open [37]. */
const ELSE: Partial<Record<HighThen, Words>> = {
  thenTooLow: W.elseTooLow,
  thenCredit: W.elseCredit,
  thenOwn: W.elseOwn,
};

/** After what the amount is: where it can be already, and what to do else. */
export function highSaid(
  high: High,
  then: HighThen,
  of = '',
  /** The amount's documents, where they are known. */
  documents = ''
): Said[] {
  const words = high.way === 'favour' ? W.higher38 : W.higher37;
  // Issue 455: what no filed return has is for this line, and nobody knows yet.
  const line =
    then === 'then38'
      ? ('38' as const)
      : then === 'then37' || then === 'thenCredit'
      ? ('37' as const)
      : undefined;
  const names = { documents };
  if (high.open.length && high.way === 'favour')
    return [
      ...openSaid(high.open),
      {
        words: documents ? W.waits : W.waitsThis,
        ...{ amounts: {}, names, on: { line: '38' as const } },
      },
    ];
  const known: Said[] = high.records.length
    ? [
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
      ]
    : [];
  return [
    ...known,
    ...(high.open.length
      ? [
          ...openSaid(high.open),
          {
            words: documents ? W.ifOpen : W.ifOpenThis,
            amounts: {},
            names,
          },
        ]
      : []),
    {
      words: (high.open.length && ELSE[then]) || W[then],
      amounts: {},
      names: { of },
      ...(line ? { on: { line } } : {}),
    },
  ];
}
