/**
 * Issue 455: [22] of a return comes from the books as long as no return before
 * it is recorded as filed, and what the owner stated for [37] or [38] of an
 * earlier one is on no account. The figure stays, as the books can have the
 * amount already; that it isn't in there is said, on the page and in the tax
 * calendar. (Finance-architect's decision 1.)
 */
import { formatUnits, Units, ZERO } from '../decimal';
import { Said, saidInEnglish } from './importVatReturn';
import { statedFor, StatedLines } from './statedLines';

type Words = Said['words'];

export interface StatedBefore {
  period: string;
  '37': Units;
  '38': Units;
  /** [37] less [38]: by it, the tax of the later return can be too low. */
  net: Units;
}

/** Stated for these periods, and in no figure of this return. */
export function statedBefore(
  stated: Map<string, StatedLines>,
  /**
   * It ends before this return, is one the company files, and has no record;
   * or it is of the same days, and no period that the company files now.
   */
  isAsked: (period: string) => boolean,
  /** Of its [37], a car's part: [22] is without that already (issue 381). */
  carIn37: (period: string) => Units
): StatedBefore[] {
  return [...stated].flatMap(([period, x]) => {
    if (!isAsked(period)) return [];
    const [down, up] = [statedFor(x, '37'), statedFor(x, '38')];
    // Not stated: then the car's part isn't in it either.
    const net = (down === null ? ZERO : down - carIn37(period)) - (up ?? ZERO);
    if (net === ZERO) return [];
    return [{ period, '37': down ?? ZERO, '38': up ?? ZERO, net }];
  });
}

const AMOUNTS = {
  '37': {
    en: '{in37} in [37]',
    vi: '{in37} ở chỉ tiêu [37]',
    pl: '{in37} w polu [37]',
  },
  '38': {
    en: '{in38} in [38]',
    vi: '{in38} ở chỉ tiêu [38]',
    pl: '{in38} w polu [38]',
  },
};
const amountsOf = (x: StatedBefore, lang: keyof Words, and: string) =>
  (['37', '38'] as const)
    .filter((l) => x[l] !== ZERO)
    .map((l) => AMOUNTS[l][lang])
    .join(and);
const wordsFor = (x: StatedBefore): Words => {
  const isLow = x.net > ZERO;
  return {
    en: `For {period} you stated ${amountsOf(
      x,
      'en',
      ' and '
    )}. [22] here comes from the books and doesn’t have that. Once that return is filed, record it as it was filed: then [22] goes on from its [43]. Until then, the tax to pay here can be too ${
      isLow ? 'low' : 'high'
    }.`,
    vi: `Với kỳ {period}, bạn đã ghi ${amountsOf(
      x,
      'vi',
      ' và '
    )}. Chỉ tiêu [22] ở đây lấy từ sổ sách nên chưa có khoản đó. Khi đã nộp tờ khai kỳ đó, hãy ghi nhận đúng như đã nộp: khi ấy [22] sẽ tiếp nối [43] của tờ khai đó. Cho đến lúc đó, thuế phải nộp ở đây có thể quá ${
      isLow ? 'thấp' : 'cao'
    }.`,
    pl: `Za {period} podano ${amountsOf(
      x,
      'pl',
      ' i '
    )}. Pole [22] pochodzi tu z ksiąg i tego nie obejmuje. Gdy tamta deklaracja będzie złożona, zapisz ją tak, jak ją złożono: wtedy [22] przejmie jej [43]. Do tego czasu podatek do zapłaty może tu być za ${
      isLow ? 'niski' : 'wysoki'
    }.`,
  };
};

/** Stated while the company filed by other periods: it counts nowhere. */
const otherWordsFor = (x: StatedBefore): Words => ({
  en: `For {period} you stated ${amountsOf(
    x,
    'en',
    ' and '
  )}. The company files by other periods now, so this return doesn’t have that. If it belongs here, state it for this return.`,
  vi: `Với kỳ {period}, bạn đã ghi ${amountsOf(
    x,
    'vi',
    ' và '
  )}. Nay công ty kê khai theo kỳ khác nên tờ khai này chưa có khoản đó. Nếu khoản đó thuộc tờ khai này, hãy ghi cho tờ khai này.`,
  pl: `Za {period} podano ${amountsOf(
    x,
    'pl',
    ' i '
  )}. Firma rozlicza się teraz za inne okresy, więc ta deklaracja tego nie obejmuje. Jeśli kwota należy tutaj, podaj ją dla tej deklaracji.`,
});

const saidOf = (x: StatedBefore, words = wordsFor(x)): Said => ({
  words,
  names: { period: x.period },
  amounts: {
    ...(x['37'] !== ZERO ? { in37: formatUnits(x['37']) } : {}),
    ...(x['38'] !== ZERO ? { in38: formatUnits(x['38']) } : {}),
  },
  apart: true,
});

/** Beside the calendar's amount. */
export const statedBeforeAsks = (its: StatedBefore[]): string[] =>
  its.map((x) => saidInEnglish([saidOf(x)]));

const issueOf = (code: string, its: StatedBefore[], say: Said[]) =>
  its.length
    ? [
        {
          code,
          periods: its.map((x) => ({
            period: x.period,
            in37: formatUnits(x['37']),
            in38: formatUnits(x['38']),
          })),
          say,
          message: saidInEnglish(say),
        },
      ]
    : [];
/** On the return's page. */
export const statedBeforeIssues = (its: StatedBefore[]) =>
  issueOf(
    'STATED_NOT_IN_22',
    its,
    its.map((x) => saidOf(x))
  );
/** On the page of the return that holds those months, or that quarter. */
export const statedOtherIssues = (its: StatedBefore[]) =>
  issueOf(
    'STATED_FOR_OTHER_PERIOD',
    its,
    its.map((x) => saidOf(x, otherWordsFor(x)))
  );
