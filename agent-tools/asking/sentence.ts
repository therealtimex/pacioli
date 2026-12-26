/**
 * Issue 310: the question in a message. Everything else in it is Pacioli's
 * own fields. There are two kinds:
 *
 * - **ready ones**, in Pacioli's words. Customers and suppliers get only
 *   these: no list of words keeps a request to pay out of free text;
 * - **the agent's own sentence**, only to people of the owner's own company,
 *   and checked here. A wrong refusal costs one more try, so in doubt it is
 *   refused; it is never changed. What no list can catch (a hint, a nickname)
 *   is in docs/asking-people.md, and the owner can read every message.
 *
 * Pure: what the message names, and whose names are in the books, are given.
 */
import type { DocumentKind } from './message';
import type { AskLanguage } from './viewTypes';

export const SENTENCE_AT_MOST = 200;
/** More short numbers than this in one sentence spell out a long one. */
const SHORT_NUMBERS_AT_MOST = 3;

export type SentenceFault =
  | 'length'
  | 'oneLine'
  | 'question'
  | 'letters'
  | 'marks'
  | 'link'
  | 'number'
  | 'money'
  | 'name'
  | 'bankText'
  | 'debt'
  | 'secret'
  | 'paying';

export interface SentenceContext {
  language: AskLanguage;
  /** Numbers that the message itself names, as they are written there. */
  numbers: string[];
  /** The day it names, YYYY-MM-DD. */
  day: string;
  /** This person's own name, their company's and ours. */
  own: string[];
  /** Everybody else in the books. */
  others: string[];
  /** A bank line's text and the other side on it, never repeated. */
  bankText?: { description: string; counterparty: string };
}

/** `found`: the piece of the agent's own sentence, where there is one. */
export interface SentenceRefusal {
  fault: SentenceFault;
  found: string | null;
}

/**
 * The letters of the three languages and of Western Europe, and no other that
 * only looks like one: "а" from Russian, "ı", "Ⅴ", full-width letters.
 */
const LETTERS = 'A-Za-zÀ-ÖØ-öø-ÿĄąĆćĘęŁłŃńŚśŹźŻżĂăĐđĨĩŨũƠơƯưẠ-ỹ';
const LETTER = `[${LETTERS}]`;
const NOT_ALLOWED = new RegExp(`[^${LETTERS}0-9 .,;:?!'"()/%&’‘“”„–-]`, 'u');
/** Signs that only money and links have: said as what they are. */
const MONEY_SIGN = /\p{Sc}/u;
const LINK = new RegExp(
  `://|@|(?<!${LETTER})(www|https?)(?!${LETTER})|${LETTER}\\.${LETTER}`,
  'iu'
);

const lower = (s: string) => s.toLowerCase();
const WITHOUT_PARTS: Record<string, string> = {
  đ: 'd',
  ð: 'd',
  ł: 'l',
  ø: 'o',
};
/** Without accents and capitals. */
export const fold = (s: string) =>
  lower(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đðłø]/g, (c) => WITHOUT_PARTS[c]);
const wordsOf = (s: string) =>
  s.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** A row of words, somewhere in another one. */
const hasRow = (all: string[], row: string[]) =>
  row.length > 0 && all.some((_, i) => row.every((w, j) => all[i + j] === w));

/* ---- the lists: whole words ---- */

/** English and Polish are compared without marks; `*`: whatever follows. */
const listed = (lists: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(${lists
      .trim()
      .split(/\s*[,\n]\s*/)
      .filter(Boolean)
      .map((w) =>
        w.replace(/ +/g, '[^\\p{L}\\p{N}]+').replace(/\*/g, '\\p{L}*')
      )
      .join('|')})(?![\\p{L}\\p{N}])`,
    'u'
  );

const DEBT = listed(`
  owe, owes, owed, owing, debt, debts, debtor, overdue, outstanding, arrears,
  unpaid, balance, balances, due(?! to), still open, left to pay, have to pay,
  has to pay, late fee, late fees, late payment, late payments, behind with,
  remind, reminder, reminders,
  dlug, dlugu, dlugi, dlugow, dlugiem, zadluz*, zaleg*, nieoplacon*,
  niezaplacon*, winien, winni, winna, dluzn*, przetermin*, po terminie,
  termin* platnosci, termin* zaplaty, do zaplaty, saldo, salda, saldem,
  naleznos*, wierzyt*, windyk*, naliczono odsetk*, odsetk* za zwlok*,
  odsetk* za opozn*, odsetk* karn*`);
const DEBT_VI = `
  nợ, quá hạn, trễ hạn, chậm trả, chưa trả !lời, chưa thanh toán,
  phải trả !lời|hàng, phải thanh toán, phải chuyển, phải nộp,
  cần trả !lời|hàng, cần thanh toán, cần chuyển, cần nộp,
  thiếu tiền, còn thiếu bao nhiêu, số dư, đến hạn, tới hạn, hạn thanh toán,
  hạn trả, hạn chót, trả chậm, trả trễ, trả muộn, bị phạt`;

const SECRET = listed(`
  password, passwords, passcode, pin, otp, cvv, cvc, iban, swift, login,
  account number, account numbers, account no, bank details, card number,
  verification code, security code, one time code, username, user name,
  credentials, passport*, id card, id number, identity card, date of birth,
  bic, routing number, sort code, qr, new account, new bank,
  changed (?:our |the |my |your )?bank,
  haslo, hasla, haslem, numer* konta, nr konta, numer* rachunku, nr rachunku,
  numer* karty, kod* sms, kod* weryfikac*, kod* autoryzac*, dane do logowania,
  now* kont*, now* rachun*, zmian* kont*, zmian* rachun*, blik*, pesel*,
  dowod* osobist*, paszport*, dat* urodzenia,
  stk`);
const SECRET_VI = `
  mật khẩu, mã xác thực, mã xác nhận, mã đăng nhập, mã bảo mật,
  số tài khoản, số thẻ, tài khoản mới, tài khoản khác, căn cước, cccd, cmnd,
  hộ chiếu, ngày sinh, tên đăng nhập, quét mã, đổi tài khoản, thay tài khoản,
  cập nhật tài khoản, lưu tài khoản`;

const MONEY = listed(`
  hundred, hundreds, thousand, thousands, million, millions, billion, billions,
  grand, bucks, quid,
  dwiescie, trzysta, czterysta, piecset, szescset, siedemset, osiemset,
  dziewiecset, tysiac*, tysiec*, milion*, miliard*, tys, mln, mld,
  vnd, usd, eur, pln, sgd, gbp, inr, aud, jpy, cny,
  dollar, dollars, euro, euros, cent, cents, zl, zlot*, grosz*`);
/** "Tỷ giá" is an exchange rate, "tỷ lệ" a proportion. */
const MONEY_VI = `
  trăm, triệu, nghìn, ngàn, tỷ !giá|lệ|trọng, tỉ !giá|lệ|trọng, đô la`;
/** "500k", "5tr", "20 đ", "5 củ". */
const NUMBER_AND_UNIT = /\d\s*(k|tr|m|b|d|đ|đồng|zł|củ|đô)(?![\p{L}\p{N}])/iu;

/**
 * Any word for paying, harmless ones too: the message has already said that
 * money moved, and how a language asks for some can't be listed.
 */
const PAYS = listed(`
  pay, pays, paid, paying, payable, payment, payments, prepay, repay,
  transfer, transfers, transferred, transferring, settle, remit, wire,
  deposit, deposits, money, cash, funds, reimburse, lend, charge, the rest,
  send* (?:us |me )?(?:the |your |a )?(?:rest|amount), send \\p{L}+ over,
  venmo, paypal, zelle, revolut, cash app, which account,
  clear (?:the |this |your |it), top (?:it |this )?up,
  your card, your account, our account,
  zaplac*, plac(?!ow)*, przela*, przelej*, przelew*, wplac*, wplat*, wyplac*,
  oplac*, splac*, doplac*, doplat*, zaplat*, platnos*, uregulow*, uregulu*,
  pieniad*, pienied*, uisc*, zwroc*, reszt*, kart*, obciaz*, konto, gotowk*`);
/** "Trả lời" is to answer, "trả hàng" to give goods back. */
const PAYS_VI = `
  chuyển, chuyển tiền, trả !lời|hàng|lại hàng, thanh toán, gửi tiền,
  gửi lại tiền, nộp, đóng tiền, hoàn tiền, tất toán, tiền này, tiền về,
  về tiền, nhận tiền, nhận được tiền, bắn tiền, khoản tiền, mượn tiền,
  momo, zalopay, viettelpay,
  đặt cọc, ứng thêm, phần còn lại, nốt, tài khoản bên, tài khoản của,
  bank qua,
  ck`;
/** "Per cent" and "freight" have a word of these lists in them. */
const HARMLESS = /phần trăm|vận chuyển/giu;

/** These are other words without their marks: "or", "company", "to look up". */
const OTHER_WORDS = new Set(['hay', 'ty', 'ti', 'nho', 'tra']);

/**
 * A Vietnamese list: `word !next|next`: not before those. With `bare`, a word
 * may also stand without its marks, as somebody types in a hurry.
 */
function vietnamese(list: string, bare: boolean): RegExp {
  const gap = '[^\\p{L}\\p{N}]+';
  const row = (words: string) =>
    words
      .trim()
      .split(' ')
      .map((w, _, all) =>
        bare && fold(w) !== w && !(all.length === 1 && OTHER_WORDS.has(fold(w)))
          ? `(?:${w}|${fold(w)})`
          : w
      )
      .join(gap);
  const each = list
    .split(',')
    .map((entry) => entry.trim().split('!'))
    .map(([word, not]) =>
      not
        ? `${row(word)}(?!${gap}(?:${not.split('|').map(row).join('|')}))`
        : row(word)
    );
  return new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${each.join('|')})(?![\\p{L}\\p{N}])`,
    'u'
  );
}

/** What of the two lists is in the sentence, as it stands there. */
function find(
  s: string,
  c: SentenceContext,
  plain: RegExp,
  vi: string
): string | null {
  const read = s.replace(HARMLESS, (x) => '.'.repeat(x.length));
  // Folding keeps the number of letters, so the places are the same.
  const m =
    plain.exec(fold(read)) ??
    vietnamese(vi, c.language === 'vi').exec(lower(read));
  return m && s.slice(m.index, m.index + m[0].length);
}

/* ---- numbers ---- */

const runsIn = (s: string): string[] => s.match(/\d+/g) ?? [];
const short = (r: string) => r.replace(/^0+(?=\d)/, '');

function numberFault(s: string, c: SentenceContext): string | null {
  const named = new Set(c.numbers.map((n) => runsIn(n).join('')));
  const [y, m, d] = c.day.split('-').map(short);
  const days = new Set(
    [
      [d, m],
      [m, d],
      [d, m, y],
      [m, d, y],
      [y, m, d],
    ].map((p) => p.join('/'))
  );
  let few = 0;
  // Numbers with only signs or spaces between them are one: "0123 4567".
  for (const [group] of s.matchAll(/\d+(?:[^\p{L}\d]+\d+)*/gu)) {
    const runs = runsIn(group);
    if (named.has(runs.join(''))) continue;
    if (days.has(runs.map(short).join('/'))) continue;
    const month = (r: string) => r.length <= 2 && +r >= 1 && +r <= 12;
    const year = (r: string) => /^20\d\d$/.test(r);
    const fine =
      runs.length === 1
        ? runs[0].length <= 2 || year(runs[0])
        : runs.length === 2 && month(runs[0]) && year(runs[1]);
    if (!fine || ++few > SHORT_NUMBERS_AT_MOST) return group;
  }
  return null;
}

/* ---- names ---- */

/** What only says which kind of company it is, before the name or after it. */
const LEGAL = `
  cong ty, tnhh, co phan, cp, mtv, mot thanh vien, dntn,
  doanh nghiep tu nhan, ho kinh doanh, hkd, chi nhanh, ltd, limited, inc, llc,
  llp, corp, corporation, company, co, pte, plc, gmbh, sp z o o, sp k, sp j,
  spolka z o o, spolka, s a, s c`
  .split(',')
  .map((x) => x.trim().split(' '));

/** The words of a name, without that. */
function nameWords(name: string): string[] {
  let words = wordsOf(name);
  for (let again = true; again; ) {
    again = false;
    const folded = words.map(fold);
    for (const row of LEGAL) {
      if (row.length >= words.length) continue;
      const end = words.length - row.length;
      const first = row.every((w, i) => folded[i] === w);
      if (!first && !row.every((w, i) => folded[end + i] === w)) continue;
      words = first ? words.slice(row.length) : words.slice(0, end);
      again = true;
      break;
    }
  }
  return words;
}

/** Where it stands in the sentence, as [first word, one past the last]. */
function places(words: string[], name: string[]): [number, number][] {
  // One word may be any word: that only as it is written in the books.
  const spell = name.length === 1 ? (w: string) => w : fold;
  return words.flatMap((_, i): [number, number][] =>
    name.length && name.every((w, j) => spell(words[i + j] ?? '') === spell(w))
      ? [[i, i + name.length]]
      : []
  );
}

/** Somebody else's name, as it stands there; whoever is asked, and we, may be named. */
function otherName(s: string, c: SentenceContext): string | null {
  const words = wordsOf(s);
  const own = c.own.flatMap((name) => places(words, nameWords(name)));
  // "Minh An Phát" is somebody else than our "Minh An" within it.
  for (const name of c.others)
    for (const [from, to] of places(words, nameWords(name)))
      if (!own.some(([a, b]) => a <= from && to <= b))
        return words.slice(from, to).join(' ');
  return null;
}

/** Three words in a row of a bank line's text. */
function fromTheBank(s: string, c: SentenceContext): string | null {
  if (!c.bankText) return null;
  const words = wordsOf(s);
  const folded = words.map(fold);
  const text = wordsOf(c.bankText.description).map(fold);
  for (let i = 0; i + 3 <= words.length; i++)
    if (hasRow(text, folded.slice(i, i + 3)))
      return words.slice(i, i + 3).join(' ');
  return null;
}

/* ---- a document's number ---- */

const NUMBER_AT_MOST = 40;
const NUMBER_SIGNS = new RegExp(`^[${LETTERS}0-9 /._#()-]+$`, 'u');
/** "No. 12", "số 12": the first of them is "debt" without its marks. */
const NUMBER_LABEL = /(?<![\p{L}\p{N}])(?:no|nr|num|số|so)(?![\p{L}\p{N}])/giu;
const WORDS_IN_NUMBER = 3;
/**
 * Of a Vietnamese invoice: `1C26TAA`, `C26TAA` (models/einvoice/symbol.ts).
 * Stored without spaces, so no list of words finds anything in it.
 */
const SERIES = /^[1-9]?[CK]\d\d[A-Z]{3}$/;
/** `HD1PAYNOW`: written as one, no list of words finds it. */
const GLUED =
  /pay|transfer|wire|bank|money|chuyen|thanhtoan|trano|quahan|conno|taikhoan|przel|zaplac|wplac|konto|rachun|http|www/;

/** `HD1REMIT`: a word is hidden there; `1C26TAA` and `104B` have three at most. */
const WORD_AFTER_DIGIT = /\d\p{L}{4}/u;

export const looksLikeSeries = (s: string) => SERIES.test(s);

/** An account's or a telephone's: counted across what stands between them. */
const DIGITS_IN_A_ROW = 8;
function longDigits(s: string): boolean {
  // "2026-06-0045": the year isn't part of it.
  const rest = s.replace(/(?<!\d)20[23]\d(?!\d)/g, '');
  const joined = rest.replace(/[ /._#()-]/g, '');
  return new RegExp(`\\d{${DIGITS_IN_A_ROW + 1}}`).test(joined);
}

/**
 * Whether what somebody typed as a document's number looks like one. It goes
 * to outsiders word for word, and an agent may have typed it, so in doubt the
 * message goes without it. `1C26TAA 00001234`, `INV/2026/12-0007 (rev. 2)`.
 */
export function looksLikeNumber(
  s: string,
  c: Pick<SentenceContext, 'own' | 'others'>
): boolean {
  if ([...s].length > NUMBER_AT_MOST || !NUMBER_SIGNS.test(s)) return false;
  if (!/\d/.test(s) || longDigits(s)) return false;
  if (WORD_AFTER_DIGIT.test(s)) return false;
  if (GLUED.test(fold(s).replace(/[^a-z]/g, ''))) return false;
  // In every language, and without marks: whoever typed it chose neither.
  const any: SentenceContext = { ...c, language: 'vi', numbers: [], day: '' };
  const rest = s.replace(NUMBER_LABEL, (x) => '.'.repeat(x.length));
  if ((rest.match(/\p{L}{2,}/gu) ?? []).length > WORDS_IN_NUMBER) return false;
  // "104B" is a number, "chuyen 5tr" isn't.
  const units = /^[\p{L}\d]+$/u.test(s) ? null : NUMBER_AND_UNIT.exec(s);
  return !(
    LINK.test(s) ||
    units ||
    find(rest, any, MONEY, MONEY_VI) ||
    find(rest, any, SECRET, SECRET_VI) ||
    find(rest, any, DEBT, DEBT_VI) ||
    find(rest, any, PAYS, PAYS_VI) ||
    otherName(s, any)
  );
}

/* ---- all of it ---- */

/** In one spelling: letters with their marks are one sign each. */
export const written = (typed: string) => typed.normalize('NFC').trim();

/** Null: it may go out. `s`: as `written` has it. */
export function sentenceRefusal(
  s: string,
  c: SentenceContext
): SentenceRefusal | null {
  const no = (fault: SentenceFault, found: string | null = null) => ({
    fault,
    found,
  });
  // Pacioli's own words: "cho công ty" may well be in the bank's text too.
  if (Object.values(READY).some((words) => words[c.language] === s))
    return null;
  if (/[\n\r\u2028\u2029\t]/.test(s)) return no('oneLine');
  if (!s || [...s].length > SENTENCE_AT_MOST) return no('length');
  const link = LINK.exec(s);
  if (link) return no('link', link[0]);
  const sign = MONEY_SIGN.exec(s);
  if (sign) return no('money', sign[0]);
  const other = NOT_ALLOWED.exec(s);
  if (other) return no('letters', other[0]);
  if (!s.endsWith('?')) return no('question');
  // Without its marks a Vietnamese word can be several, a listed one too.
  if (c.language === 'vi' && wordsOf(s).length > 2 && fold(s) === lower(s))
    return no('marks');

  const unit = NUMBER_AND_UNIT.exec(s);
  if (unit) return no('money', unit[0]);
  const money = find(s, c, MONEY, MONEY_VI);
  if (money) return no('money', money);
  const number = numberFault(s, c);
  if (number) return no('number', number);
  const secret = find(s, c, SECRET, SECRET_VI);
  if (secret) return no('secret', secret);
  const debt = find(s, c, DEBT, DEBT_VI);
  if (debt) return no('debt', debt);
  const pays = find(s, c, PAYS, PAYS_VI);
  if (pays) return no('paying', pays);
  const them = c.bankText?.counterparty;
  const name = otherName(s, them ? { ...c, others: [...c.others, them] } : c);
  if (name) return no('name', name);
  const bank = fromTheBank(s, c);
  return bank ? no('bankText', bank) : null;
}

export const FAULT_WORDS: Record<SentenceFault, string> = {
  length: `1 to ${SENTENCE_AT_MOST} characters`,
  oneLine: 'one line, without a line break or a tab',
  question: 'a question: it ends with "?"',
  letters:
    'only Latin letters, 0 to 9, spaces and ordinary punctuation, no emoji and no other sign',
  marks: 'Vietnamese with its marks',
  link: "no link and no address; leave a space after a full stop, and write a company's name without its Ltd., Co. or sp. z o.o.",
  number:
    'no number that the message does not name itself: Pacioli has already written the number, the day and the amount above your sentence. A year may stand, and at most three numbers of 1 or 2 digits',
  money: 'no amount, also not in words or in short',
  name: "nobody else's name from these books",
  bankText: "nothing from the bank's own text, which is not yours to pass on",
  debt: 'nothing about what anybody owes',
  secret: 'no password, code, account number or new bank details',
  paying:
    'no word for paying, sending or receiving money, not even a harmless one: Pacioli has already written what moved, so say "this"',
};

/* ---- ready ones ---- */

export type ReadyQuestion =
  | 'whatFor'
  | 'whichInvoices'
  | 'depositOrInvoice'
  | 'whichContract'
  | 'anyInvoice'
  | 'privateOrCompany'
  | 'whoWith'
  | 'whichMonth'
  | 'received'
  | 'anythingWrong'
  | 'ownTransfer'
  | 'whoPaid';

/** About the company's own doings, or about somebody else. */
const OWN_PEOPLE_ONLY: ReadyQuestion[] = [
  'privateOrCompany',
  'whoWith',
  'ownTransfer',
  'whoPaid',
];

/** The ready questions for this person, in their language. */
export const readyFor = (p: { language: AskLanguage; party: string | null }) =>
  Object.fromEntries(
    (Object.keys(READY) as ReadyQuestion[])
      .filter((id) => p.party === null || !OWN_PEOPLE_ONLY.includes(id))
      .map((id) => [id, READY[id][p.language]])
  ) as Partial<Record<ReadyQuestion, string>>;

/**
 * To a customer or supplier, by what the message is about. "Which invoices is
 * this payment for?" about an invoice that nobody paid says that it was paid.
 */
export const READY_ABOUT: Record<DocumentKind, ReadyQuestion[]> = {
  theirPayment: [
    'whatFor',
    'whichInvoices',
    'depositOrInvoice',
    'whichContract',
    'whichMonth',
  ],
  ourPayment: [
    'whatFor',
    'whichInvoices',
    'depositOrInvoice',
    'whichContract',
    'whichMonth',
    'anyInvoice',
    'received',
  ],
  theirInvoice: [
    'whatFor',
    'whichContract',
    'whichMonth',
    'received',
    'anythingWrong',
  ],
  theirCreditNote: ['whatFor', 'whichContract', 'whichMonth', 'anythingWrong'],
  ourInvoice: ['whichContract', 'whichMonth', 'received', 'anythingWrong'],
  ourCreditNote: ['whichContract', 'anythingWrong'],
};

/** The agent takes one of these if it fits. */
export const READY: Record<ReadyQuestion, Record<AskLanguage, string>> = {
  whatFor: {
    en: 'What was this for?',
    vi: 'Khoản này là gì?',
    pl: 'Czego to dotyczyło?',
  },
  whichInvoices: {
    en: 'Which invoices is this payment for?',
    vi: 'Khoản này thanh toán cho những hóa đơn nào?',
    pl: 'Których faktur dotyczy ta płatność?',
  },
  depositOrInvoice: {
    en: 'Is it a deposit, or payment for an invoice?',
    vi: 'Đây là tiền đặt cọc hay thanh toán cho hóa đơn?',
    pl: 'Czy to zaliczka, czy zapłata za fakturę?',
  },
  whichContract: {
    en: 'Which contract or order does it belong to?',
    vi: 'Khoản này thuộc hợp đồng hoặc đơn hàng nào?',
    pl: 'Do której umowy lub zamówienia to należy?',
  },
  anyInvoice: {
    en: 'Is there an invoice for it, and could we have a copy?',
    vi: 'Khoản này có hóa đơn không, và chúng tôi xin bản sao được không?',
    pl: 'Czy jest do tego faktura i czy możemy dostać jej kopię?',
  },
  privateOrCompany: {
    en: 'Was it private or for the company?',
    vi: 'Khoản này là chi riêng hay chi cho công ty?',
    pl: 'Czy to był wydatek prywatny, czy firmowy?',
  },
  whoWith: {
    en: 'Who was on the other side of it?',
    vi: 'Giao dịch này là với ai?',
    pl: 'Kto był drugą stroną tej transakcji?',
  },
  whichMonth: {
    en: 'Which month or period is it for?',
    vi: 'Khoản này là của tháng nào hoặc kỳ nào?',
    pl: 'Którego miesiąca lub okresu to dotyczy?',
  },
  received: {
    en: 'Have the goods or services been delivered?',
    vi: 'Hàng hóa hoặc dịch vụ đã được giao chưa?',
    pl: 'Czy towar lub usługa zostały dostarczone?',
  },
  anythingWrong: {
    en: 'Is anything on it wrong or missing?',
    vi: 'Thông tin ở đây có gì sai hoặc chưa đủ không?',
    pl: 'Czy coś się tu nie zgadza lub czegoś brakuje?',
  },
  ownTransfer: {
    en: "Is it a transfer between the company's own accounts?",
    vi: 'Đây có phải là chuyển tiền giữa các tài khoản của công ty không?',
    pl: 'Czy to przelew między kontami firmy?',
  },
  whoPaid: {
    en: 'Who paid this?',
    vi: 'Ai đã trả khoản này?',
    pl: 'Kto to zapłacił?',
  },
};
