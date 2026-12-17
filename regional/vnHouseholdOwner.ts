/**
 * Pacioli (issue 138, VN-5, task vn9): a Vietnamese household owner's own
 * money, the rule and the words. Decree 68/2026/NĐ-CP Art. 6(2), read in
 * the signed text (Công báo No. 152, 19/03/2026, pp. 7–8): costs that can't
 * be deducted include (a) those not related to the business; (c) pay to
 * the owner and household members, except compulsory insurance ("trừ các
 * khoản đóng góp bảo hiểm bắt buộc"); (g) personal and family spending,
 * tracked apart. A preview: the accountant's questions are VN-Q5.
 */
import { HOUSEHOLD_GAZETTE } from './vnHousehold';
import type { HouseholdWords } from './vnHouseholdTax';

export const HOUSEHOLD_OWNER_SOURCE = {
  basis: 'Decree 68/2026/NĐ-CP Art. 6(2)',
  url: HOUSEHOLD_GAZETTE.nd68,
};

/** Why each withdrawal isn't in S2c-HKD's costs, by the rule's point. */
export const OWNER_MONEY_RULE_WORDS: Record<'a' | 'c' | 'g', HouseholdWords> = {
  a: {
    en: 'Cash the owner took out isn’t a cost of the business (Decree 68/2026 Art. 6(2)(a)).',
    vi: 'Tiền chủ hộ rút ra không phải chi phí kinh doanh (Nghị định 68/2026 Điều 6 khoản 2 điểm a).',
    pl: 'Gotówka wypłacona przez właściciela nie jest kosztem działalności (dekret 68/2026 art. 6 ust. 2 lit. a).',
  },
  c: {
    en: 'Pay to the owner or household members can’t be deducted; their compulsory insurance can (Decree 68/2026 Art. 6(2)(c)).',
    vi: 'Tiền lương, tiền công của chủ hộ và thành viên hộ không được trừ; bảo hiểm bắt buộc của họ thì được trừ (Nghị định 68/2026 Điều 6 khoản 2 điểm c).',
    pl: 'Wynagrodzenia właściciela i członków gospodarstwa nie można odliczyć; ich obowiązkowe ubezpieczenie można (dekret 68/2026 art. 6 ust. 2 lit. c).',
  },
  g: {
    en: 'Personal and family spending can’t be deducted and is kept apart (Decree 68/2026 Art. 6(2)(g)).',
    vi: 'Chi tiêu cá nhân, gia đình không được trừ và phải theo dõi riêng (Nghị định 68/2026 Điều 6 khoản 2 điểm g).',
    pl: 'Wydatków osobistych i rodzinnych nie można odliczyć; prowadzi się je osobno (dekret 68/2026 art. 6 ust. 2 lit. g).',
  },
};

export const HOUSEHOLD_OWNER_WORDS: Record<
  | 'title'
  | 'putIn'
  | 'takenOut'
  | 'unstated'
  | 'fromProfit'
  | 'toCheckCosts'
  | 'toCheckRevenue'
  | 'effect'
  | 'effectOne'
  | 'noEffect'
  | 'noEffectOne'
  | 'effectNotWorked'
  | 'limit'
  | 'settlement'
  | 'settlementOne'
  | 'settlementOpen'
  | 'settlementAnswered'
  | 'preview',
  HouseholdWords
> = {
  title: {
    en: 'The owner’s money',
    vi: 'Tiền của chủ hộ',
    pl: 'Pieniądze właściciela',
  },
  putIn: { en: 'Put in', vi: 'Chủ hộ góp vào', pl: 'Wpłacone' },
  takenOut: { en: 'Taken out', vi: 'Chủ hộ rút ra', pl: 'Wypłacone' },
  unstated: {
    en: 'Taken out straight on the owner’s account, with no record of what for. It isn’t in costs.',
    vi: 'Ghi thẳng vào tài khoản vốn của chủ hộ, chưa ghi rút để làm gì. Khoản này không nằm trong chi phí.',
    pl: 'Wypłacone bezpośrednio z konta właściciela, bez zapisu na jaki cel. Nie ma tego w kosztach.',
  },
  fromProfit: {
    en: 'Paid out of the profit, with no record of what for. It isn’t in costs.',
    vi: 'Chi thẳng từ lợi nhuận, chưa ghi rút để làm gì. Khoản này không nằm trong chi phí.',
    pl: 'Wypłacone prosto z zysku, bez zapisu na jaki cel. Nie ma tego w kosztach.',
  },
  toCheckCosts: {
    en: 'Are these the owner’s own money? Their descriptions suggest they may be, and they’re booked as costs. If one is, cancel it and record it as the owner’s. If not, leave it.',
    vi: 'Đây có phải tiền riêng của chủ hộ không? Theo diễn giải thì có thể đúng, mà các khoản này đang ghi vào chi phí. Nếu đúng, hãy hủy bút toán và ghi lại là tiền của chủ hộ. Nếu không, hãy giữ nguyên.',
    pl: 'Czy to prywatne pieniądze właściciela? Sugerują to opisy, a zapisano je w kosztach. Jeśli tak, anuluj zapis i ujmij go jako pieniądze właściciela. Jeśli nie, zostaw.',
  },
  toCheckRevenue: {
    en: 'Are these the owner’s own money? Their descriptions suggest they may be, and they’re booked as revenue or income. If one is, cancel it and record it as money the owner put in. If not, leave it.',
    vi: 'Đây có phải tiền riêng của chủ hộ không? Theo diễn giải thì có thể đúng, mà các khoản này đang ghi vào doanh thu, thu nhập. Nếu đúng, hãy hủy bút toán và ghi lại là tiền chủ hộ góp vào. Nếu không, hãy giữ nguyên.',
    pl: 'Czy to prywatne pieniądze właściciela? Sugerują to opisy, a zapisano je w przychodach. Jeśli tak, anuluj zapis i ujmij go jako wpłatę właściciela. Jeśli nie, zostaw.',
  },
  // Product/UX ask 1 Q4: the number, since a long list shows ten at first.
  effect: {
    en: 'PIT for these dates is {now} as booked. If all {count} are the owner’s, it would be {then}. This is for all of them together: it shows what checking is worth, not tax you owe.',
    vi: 'Thuế TNCN của khoảng ngày này theo sổ hiện tại là {now}. Nếu cả {count} bút toán đều là tiền của chủ hộ thì là {then}. Con số này tính chung cho tất cả, để biết việc kiểm tra quan trọng đến đâu, không phải số thuế phải nộp.',
    pl: 'PIT za te dni według ksiąg wynosi {now}. Gdyby wszystkie zapisy ({count}) dotyczyły właściciela, wyniósłby {then}. To kwota dla wszystkich łącznie: pokazuje, ile znaczy sprawdzenie, a nie podatek do zapłaty.',
  },
  effectOne: {
    en: 'PIT for these dates is {now} as booked. If this entry is the owner’s, it would be {then}. It shows what checking is worth, not tax you owe.',
    vi: 'Thuế TNCN của khoảng ngày này theo sổ hiện tại là {now}. Nếu bút toán này là tiền của chủ hộ thì là {then}. Con số này để biết việc kiểm tra quan trọng đến đâu, không phải số thuế phải nộp.',
    pl: 'PIT za te dni według ksiąg wynosi {now}. Gdyby ten zapis dotyczył właściciela, wyniósłby {then}. To pokazuje, ile znaczy sprawdzenie, a nie podatek do zapłaty.',
  },
  noEffect: {
    en: 'PIT for these dates is {now} either way, even if all {count} are the owner’s.',
    vi: 'Thuế TNCN của khoảng ngày này vẫn là {now}, kể cả khi cả {count} bút toán đều là tiền của chủ hộ.',
    pl: 'PIT za te dni wynosi {now} w obu przypadkach, nawet gdyby wszystkie zapisy ({count}) dotyczyły właściciela.',
  },
  noEffectOne: {
    en: 'PIT for these dates is {now} either way, even if this entry is the owner’s.',
    vi: 'Thuế TNCN của khoảng ngày này vẫn là {now}, kể cả khi bút toán này là tiền của chủ hộ.',
    pl: 'PIT za te dni wynosi {now} w obu przypadkach, nawet gdyby ten zapis dotyczył właściciela.',
  },
  effectNotWorked: {
    en: 'The PIT effect isn’t worked out here: it’s for PIT on taxable income, within one year of Pacioli’s rate table.',
    vi: 'Ở đây không tính ảnh hưởng đến thuế TNCN: chỉ tính khi hộ nộp thuế TNCN theo thu nhập tính thuế, trong phạm vi một năm có trong bảng thuế suất của Pacioli.',
    pl: 'Wpływu na PIT tu nie policzono: dotyczy on PIT od dochodu, w ramach jednego roku z tabeli stawek Pacioli.',
  },
  limit: {
    en: 'Pacioli only finds entries whose description says so.',
    vi: 'Pacioli chỉ tìm được các bút toán có diễn giải nêu rõ điều này.',
    pl: 'Pacioli znajduje tylko zapisy, których opis na to wskazuje.',
  },
  settlement: {
    en: '{count} entries in costs or revenue may be the owner’s own money ({amount} in all). They’re counted as booked until you correct them. Check them before you file.',
    vi: 'Có {count} bút toán trong chi phí hoặc doanh thu có thể là tiền riêng của chủ hộ (tổng {amount}). Số liệu vẫn tính theo sổ cho đến khi bạn sửa. Hãy kiểm tra trước khi nộp tờ khai.',
    pl: 'Zapisy w kosztach lub przychodach, które mogą dotyczyć prywatnych pieniędzy właściciela: {count} (łącznie {amount}). Do czasu poprawienia liczą się tak, jak zapisano. Sprawdź je przed złożeniem deklaracji.',
  },
  /** After the note, when some of the entries are answered "the owner's". */
  settlementOpen: {
    en: '{open} still to answer.',
    vi: 'Còn {open} bút toán chưa trả lời.',
    pl: 'Bez odpowiedzi: {open}.',
  },
  settlementAnswered: {
    en: 'Answered: the owner’s money. The agent still has to make the correction.',
    vi: 'Đã trả lời: tiền của chủ hộ. Agent còn phải sửa.',
    pl: 'Odpowiedź: pieniądze właściciela. Agent musi to jeszcze poprawić.',
  },
  settlementOne: {
    en: '1 entry in costs or revenue may be the owner’s own money ({amount}). It’s counted as booked until you correct it. Check it before you file.',
    vi: 'Có 1 bút toán trong chi phí hoặc doanh thu có thể là tiền riêng của chủ hộ ({amount}). Số liệu vẫn tính theo sổ cho đến khi bạn sửa. Hãy kiểm tra trước khi nộp tờ khai.',
    pl: 'Jeden zapis w kosztach lub przychodach może dotyczyć prywatnych pieniędzy właściciela ({amount}). Do czasu poprawienia liczy się tak, jak zapisano. Sprawdź go przed złożeniem deklaracji.',
  },
  preview: {
    en: 'Preview: how Pacioli reads the rules, not yet checked by an accountant.',
    vi: 'Bản xem trước: cách Pacioli đọc quy định, chưa được kế toán kiểm tra.',
    pl: 'Podgląd: tak Pacioli odczytuje przepisy; księgowy jeszcze tego nie sprawdził.',
  },
};

/**
 * The words that make an entry worth asking about: as shown, matched with
 * capitals and accents folded, on whole words. Each is a phrase, never a
 * single common word: "cá nhân" alone is a customer's or the income tax's.
 * `strong` ones name the owner, and alone count for money coming in and
 * for a party's name ("gia đình" is in many shops' names).
 */
export const OWNER_MONEY_PHRASES: {
  text: string;
  strong?: boolean;
  /** Not when it is only the start of these words. */
  unless?: string;
}[] = [
  { text: 'chủ hộ', strong: true },
  { text: 'thành viên hộ', strong: true },
  { text: 'thành viên gia đình', strong: true },
  { text: 'tiền riêng' },
  { text: 'gia đình' },
  { text: 'sinh hoạt' },
  { text: 'tiền học', unless: 'tiền học liệu' },
  { text: 'học phí' },
  { text: 'chi tiêu cá nhân' },
  { text: 'tiêu dùng cá nhân' },
  { text: 'chi cá nhân' },
  { text: 'việc cá nhân' },
  { text: 'chi tiêu riêng' },
  { text: 'tiêu vặt' },
  { text: 'owner', strong: true },
  { text: 'owners', strong: true },
  { text: 'personal spending' },
  { text: 'personal expense' },
  { text: 'family' },
  { text: 'tuition' },
];

/**
 * Compulsory insurance, the owner's too, is a cost (point c's exception):
 * a text that says so is not asked about, unless it names pay as well.
 */
export const OWNER_INSURANCE_PHRASES = [
  'bhxh',
  'bhyt',
  'bhtn',
  'bảo hiểm xã hội',
  'bảo hiểm y tế',
  'bảo hiểm thất nghiệp',
  'bảo hiểm bắt buộc',
  'compulsory insurance',
  'social insurance',
];
export const OWNER_PAY_PHRASES = ['lương', 'tiền công', 'wage', 'salary'];
