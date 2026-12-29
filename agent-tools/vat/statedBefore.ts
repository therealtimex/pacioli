/**
 * Issue 455: [22] of a return comes from the books as long as no return before
 * it is recorded as filed, and what the owner stated for [37] or [38] of an
 * earlier one is on no account. What Pacioli names for a line comes from
 * documents, so the books have that already, and the figure stays. Only where
 * the return would be another one with the earlier return's [43] as its [22],
 * that is said, on the page and in the tax calendar. (Finance-architect.)
 */
import { formatUnits, Units, ZERO } from '../decimal';
import { Said, saidInEnglish } from './importVatReturn';
import { statedFor, StatedLines } from './statedLines';

type Words = Said['words'];

export interface StatedBefore {
  period: string;
  /** null: the line isn't stated; 0 is an answer too. */
  '37': Units | null;
  '38': Units | null;
  /** Too low, or too high: the later return's tax to pay. */
  isLow: boolean;
}

/** Stated for these periods, and in no figure of this return. */
export function statedBefore(
  stated: Map<string, StatedLines>,
  /**
   * It ends before this return, is one the company files, and has no record;
   * or it is of the same days, and no period that the company files now.
   */
  isAsked: (period: string) => boolean
): StatedBefore[] {
  return [...stated].flatMap(([period, x]) => {
    if (!isAsked(period)) return [];
    const [down, up] = [statedFor(x, '37'), statedFor(x, '38')];
    if (down === null && up === null) return [];
    return [{ period, '37': down, '38': up, isLow: true }];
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
    .filter((l) => x[l] !== null)
    .map((l) => AMOUNTS[l][lang])
    .join(and);
const wordsFor = (x: StatedBefore): Words => {
  const { isLow } = x;
  return {
    en: `For {period} you stated ${amountsOf(
      x,
      'en',
      ' and '
    )}. [22] here comes from the books and doesn’t have exactly that. Once that return is filed, record it as it was filed: then [22] goes on from its [43]. Until then, the tax to pay here can be too ${
      isLow ? 'low' : 'high'
    }.`,
    vi: `Với kỳ {period}, bạn đã ghi ${amountsOf(
      x,
      'vi',
      ' và '
    )}. Chỉ tiêu [22] ở đây lấy từ sổ sách nên không có đúng khoản đó. Khi đã nộp tờ khai kỳ đó, hãy ghi nhận đúng như đã nộp: khi ấy [22] sẽ tiếp nối [43] của tờ khai đó. Cho đến lúc đó, thuế phải nộp ở đây có thể quá ${
      isLow ? 'thấp' : 'cao'
    }.`,
    pl: `Za {period} podano ${amountsOf(
      x,
      'pl',
      ' i '
    )}. Pole [22] pochodzi tu z ksiąg i nie obejmuje dokładnie tej kwoty. Gdy tamta deklaracja będzie złożona, zapisz ją tak, jak ją złożono: wtedy [22] przejmie jej [43]. Do tego czasu podatek do zapłaty może tu być za ${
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

/** By line, without one that isn't stated. */
const stated = (x: StatedBefore) => ({
  ...(x['37'] !== null ? { in37: formatUnits(x['37']) } : {}),
  ...(x['38'] !== null ? { in38: formatUnits(x['38']) } : {}),
});

const saidOf = (x: StatedBefore, words = wordsFor(x)): Said => ({
  words,
  names: { period: x.period },
  amounts: {
    ...stated(x),
  },
  apart: true,
});

const issueOf = (code: string, its: StatedBefore[], say: Said[]) =>
  its.length
    ? [
        {
          code,
          periods: its.map((x) => ({
            period: x.period,
            ...stated(x),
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
export const statedOtherIssues = (all: StatedBefore[]) => {
  // A stated 0 changes nothing where it counts nowhere.
  const its = all.filter((x) => x['37'] || x['38']);
  return issueOf(
    'STATED_FOR_OTHER_PERIOD',
    its,
    its.map((x) => saidOf(x, otherWordsFor(x)))
  );
};
