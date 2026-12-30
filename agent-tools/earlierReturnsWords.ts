/**
 * Pacioli (issue 277, part 1b): the words for why a return takes nothing off
 * for earlier losses, for the agent's answer and the page alike: the page
 * says them while the owner types, before anything is saved.
 * finance-architect's. Never that Pacioli corrects a return that was filed.
 */
import type { EarlierQuestion, EarlierStop } from './earlierReturns';

type Words = { en: string; vi: string; pl: string };

const OTHER_RULES: Partial<Record<EarlierQuestion, Words>> = {
  realEstate: {
    en: 'real estate, projects or minerals',
    vi: 'bất động sản, dự án hoặc khoáng sản',
    pl: 'nieruchomości, projekty lub kopaliny',
  },
  incentive: {
    en: 'a tax incentive',
    vi: 'ưu đãi thuế',
    pl: 'ulga podatkowa',
  },
  abroad: {
    en: 'a project abroad',
    vi: 'dự án ở nước ngoài',
    pl: 'projekt za granicą',
  },
  reorganised: {
    en: 'a conversion, merger, split or change of owner',
    vi: 'chuyển đổi, sáp nhập, hợp nhất, chia, tách hoặc đổi chủ sở hữu',
    pl: 'przekształcenie, połączenie, podział lub zmiana właściciela',
  },
  otherPeriod: {
    en: 'a return for something other than one calendar year',
    vi: 'tờ khai không phải cho một năm dương lịch',
    pl: 'deklaracja za okres inny niż rok kalendarzowy',
  },
};
const YES: Words = {
  en: 'There are other rules for this: {what}. Your accountant works out what can be taken off.',
  vi: 'Trường hợp này có quy định riêng: {what}. Kế toán sẽ tính số lỗ được chuyển.',
  pl: 'Obowiązują tu inne zasady: {what}. Księgowy obliczy, ile można odliczyć.',
};
const EXEMPT_NOW: Words = {
  en: 'Pacioli can’t work with exempt income yet, so [C3a] would be wrong. Your accountant fills it in.',
  vi: 'Pacioli chưa tính được thu nhập miễn thuế, nên [C3a] sẽ sai. Kế toán sẽ điền chỉ tiêu này.',
  pl: 'Pacioli nie uwzględnia jeszcze dochodu zwolnionego z podatku, więc [C3a] byłoby błędne. Wypełni je księgowy.',
};
const UNKNOWN: Words = {
  en: 'Pacioli needs your answer on this first: {what}.',
  vi: 'Pacioli cần bạn trả lời trước về: {what}.',
  pl: 'Pacioli potrzebuje najpierw odpowiedzi w sprawie: {what}.',
};
const EXEMPT_NOW_WHAT: Words = {
  en: 'whether this year’s income is exempt',
  vi: 'thu nhập năm nay có được miễn thuế không',
  pl: 'czy tegoroczny dochód jest zwolniony z podatku',
};
const BY_YEAR: Record<Exclude<EarlierStop['why'], 'question'>, Words> = {
  missing: {
    en: 'The return for {year} is missing here. Enter it, or ask your accountant for it.',
    vi: 'Còn thiếu tờ khai năm {year}. Hãy nhập, hoặc hỏi kế toán.',
    pl: 'Brakuje tu deklaracji za {year} rok. Wpisz ją albo poproś o nią księgowego.',
  },
  existedBefore: {
    en: 'You entered a return for a year before {year}, so the company existed then. Enter the return for {year}, or ask your accountant for it.',
    vi: 'Bạn đã nhập tờ khai của một năm trước {year}, nên khi đó công ty đã tồn tại. Hãy nhập tờ khai năm {year}, hoặc hỏi kế toán.',
    pl: 'Wpisano deklarację za rok przed {year}, więc firma już istniała. Wpisz deklarację za {year} rok albo poproś o nią księgowego.',
  },
  exemptAfterLoss: {
    en: '{year} was exempt. Whether an exempt year uses up a loss isn’t settled: ask your accountant.',
    vi: 'Năm {year} được miễn thuế. Chưa rõ năm được miễn thuế có làm hết số lỗ được chuyển hay không: hãy hỏi kế toán.',
    pl: 'Rok {year} był zwolniony z podatku. Nie jest rozstrzygnięte, czy taki rok zużywa stratę: zapytaj księgowego.',
  },
  exemptWithLoss: {
    en: '{year} was exempt and had a loss. Whether that loss can be used isn’t settled: ask your accountant.',
    vi: 'Năm {year} được miễn thuế và bị lỗ. Chưa rõ khoản lỗ đó có được chuyển hay không: hãy hỏi kế toán.',
    pl: 'Rok {year} był zwolniony z podatku i zakończył się stratą. Nie jest rozstrzygnięte, czy tę stratę można odliczyć: zapytaj księgowego.',
  },
  tookLess: {
    en: 'Your {year} return could have taken off {amount} more. Ask your accountant about correcting it before you file this one. If it is corrected, enter its new figures here. If it can’t be corrected, your accountant fills in [C3a].',
    vi: 'Tờ khai năm {year} chuyển thiếu {amount} so với mức được chuyển. Hãy hỏi kế toán về việc khai bổ sung trước khi nộp tờ khai này. Nếu đã khai bổ sung, hãy nhập số liệu mới vào đây. Nếu không khai bổ sung được, kế toán sẽ điền [C3a].',
    pl: 'W deklaracji za {year} rok można było odliczyć o {amount} więcej. Zanim złożysz tę deklarację, zapytaj księgowego o korektę tamtej. Po korekcie wpisz tu nowe kwoty. Jeśli korekta nie jest możliwa, [C3a] wypełni księgowy.',
  },
  tookMore: {
    en: 'Your {year} return took off {amount} more than it could. Ask your accountant about correcting it before you file this one. If it is corrected, enter its new figures here.',
    vi: 'Tờ khai năm {year} chuyển vượt {amount} so với mức được chuyển. Hãy hỏi kế toán về việc khai bổ sung trước khi nộp tờ khai này. Nếu đã khai bổ sung, hãy nhập số liệu mới vào đây.',
    pl: 'W deklaracji za {year} rok odliczono o {amount} za dużo. Zanim złożysz tę deklarację, zapytaj księgowego o korektę tamtej. Po korekcie wpisz tu nowe kwoty.',
  },
};

/** Why nothing is taken off, in three languages; `money` writes an amount. */
export function earlierStopWords(
  stop: EarlierStop,
  money: (units: bigint, lang: keyof Words) => string
): Words {
  const fill = (
    w: Words,
    vars: (lang: keyof Words) => Record<string, string>
  ) => {
    const of = (lang: keyof Words) =>
      w[lang].replace(/\{(\w+)\}/g, (all, k: string) => vars(lang)[k] ?? all);
    return { en: of('en'), vi: of('vi'), pl: of('pl') };
  };
  if (stop.why !== 'question')
    return fill(BY_YEAR[stop.why], (lang) => ({
      year: String(stop.year),
      ...('amount' in stop ? { amount: money(stop.amount, lang) } : {}),
    }));
  const what = OTHER_RULES[stop.question] ?? EXEMPT_NOW_WHAT;
  if (stop.answer === 'unknown')
    return fill(UNKNOWN, (lang) => ({ what: what[lang] }));
  return stop.question === 'exemptIncome'
    ? EXEMPT_NOW
    : fill(YES, (lang) => ({ what: what[lang] }));
}
