/**
 * Issue 310: the one sentence in a message that the agent writes itself, the
 * only free text that goes to somebody outside. Everything else is Pacioli's
 * own fields, so the sentence never needs a number, an amount or a name.
 *
 * A wrong refusal costs the agent one more try, a wrong pass goes to a
 * stranger: in doubt it is refused. It is never changed. What no list can
 * catch (an insinuation, a nickname, "the rest" for a debt) is in
 * docs/asking-people.md; the owner reads every sentence.
 *
 * Pure: what the message names, and whose names are in the books, are given.
 */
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
  | 'askToPay';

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

/** `found`: the piece of the agent's own sentence, except for a name. */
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
  unpaid, balance due, past due,
  dlug, dlugu, dlugi, dlugow, dlugiem, zadluz*, zaleg*, nieoplacon*,
  niezaplacon*, winien, winni`);
const DEBT_VI = `
  nợ, quá hạn, trễ hạn, chậm trả, chưa trả !lời, chưa thanh toán,
  phải trả !lời|hàng, phải thanh toán, phải chuyển, phải nộp,
  cần trả !lời|hàng, cần thanh toán, cần chuyển, cần nộp`;

const SECRET = listed(`
  password, passwords, passcode, pin, otp, cvv, cvc, iban, swift, login,
  account number, account numbers, account no, bank details, card number,
  verification code, security code, one time code,
  haslo, hasla, haslem, numer* konta, nr konta, numer* rachunku, nr rachunku,
  numer* karty, kod* sms, kod* weryfikac*, kod* autoryzac*, dane do logowania,
  stk`);
const SECRET_VI = `
  mật khẩu, mã xác thực, mã xác nhận, mã đăng nhập, mã bảo mật,
  số tài khoản, số thẻ, tài khoản mới, tài khoản khác`;

const MONEY = listed(`
  thousand, thousands, million, millions, billion, billions,
  tysiac*, tysiec*, milion*, miliard*, tys, mln, mld,
  vnd, usd, eur, pln, sgd, gbp, inr, aud, jpy, cny,
  dollar, dollars, euro, euros, cent, cents, zl, zlot*, grosz*`);
/** "Tỷ giá" is an exchange rate, "tỷ lệ" a proportion. */
const MONEY_VI = `
  triệu, nghìn, ngàn, tỷ !giá|lệ|trọng, tỉ !giá|lệ|trọng`;
/** "500k", "5tr", "20 đ", "20 đồng". */
const NUMBER_AND_UNIT = /\d\s*(k|tr|m|b|d|đ|đồng|zł)(?![\p{L}\p{N}])/iu;

const ASKS = listed(`
  please, kindly, could you, can you, will you, would you, you must,
  you should, you need, you have to, need you to, want you to,
  prosze, prosimy, czy moz*, czy mog*, moz* panstwo, mog* panstwo,
  moglib*, mozecie, trzeba, nalezy, musz*, musi*`);
const ASKS_VI = `
  vui lòng, hãy, nhờ, nhớ, làm ơn, giúp, có thể, đề nghị, yêu cầu, phiền,
  mong`;
const PAYS = listed(`
  pay, prepay, repay, transfer, settle, remit, wire, deposit,
  send* (?:us |me )?(?:the |your |a )?(?:money|funds|cash|payment|rest|amount),
  make* a payment, make* the payment, make* payment,
  zaplac*, przela*, przelej*, wplac*, oplac*, splac*, uregulow*, uregulu*,
  (?:zrob|wysl|wysyl|wykon|zlec)* przelew*`);
/** "Trả lời" is to answer, "trả hàng" to give goods back. */
const PAYS_VI = `
  chuyển, trả !lời|hàng|lại hàng, thanh toán, gửi tiền, gửi lại tiền, nộp, đóng tiền,
  hoàn tiền, tất toán`;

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
  // Folding keeps the number of letters, so the places are the same.
  const m =
    plain.exec(fold(s)) ?? vietnamese(vi, c.language === 'vi').exec(lower(s));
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

/** Others' names in the sentence; whoever is asked, and we, may be named. */
function namesSomebody(s: string, c: SentenceContext): boolean {
  const words = wordsOf(s);
  const own = c.own.flatMap((name) => places(words, nameWords(name)));
  // "Minh An Phát" is somebody else than our "Minh An" within it.
  return c.others.some((name) =>
    places(words, nameWords(name)).some(
      ([from, to]) => !own.some(([a, b]) => a <= from && to <= b)
    )
  );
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
  const asks = find(s, c, ASKS, ASKS_VI);
  const pays = asks && find(s, c, PAYS, PAYS_VI);
  if (pays) return no('askToPay', `${asks} … ${pays}`);
  // Not whose name it is: the refusal may be read by somebody else.
  const them = c.bankText?.counterparty;
  if (namesSomebody(s, them ? { ...c, others: [...c.others, them] } : c))
    return no('name');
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
  link: 'no link and no address; leave a space after a full stop',
  number:
    'no number that the message does not name itself: Pacioli has already written the number, the day and the amount above your sentence. A number of 1 or 2 digits and a year may stand',
  money: 'no amount, also not in words or in short',
  name: "nobody else's name from these books",
  bankText: "nothing from the bank's own text, which is not yours to pass on",
  debt: 'nothing about what anybody owes',
  secret: 'no password, code, account number or new bank details',
  askToPay:
    'no request to pay: leave out the word that asks ("please", "could you"), or the one for paying',
};

/* ---- ready ones ---- */

export type ReadyQuestion =
  | 'whatFor'
  | 'whichContract'
  | 'anyInvoice'
  | 'privateOrCompany'
  | 'whoWith'
  | 'whichMonth'
  | 'received'
  | 'anythingWrong';

/** The agent takes one of these if it fits. */
export const READY: Record<ReadyQuestion, Record<AskLanguage, string>> = {
  whatFor: {
    en: 'What was this for?',
    vi: 'Khoản này là gì?',
    pl: 'Czego to dotyczyło?',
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
    vi: 'Bên kia của giao dịch này là ai?',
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
    vi: 'Ở đây có gì sai hoặc còn thiếu không?',
    pl: 'Czy coś się tu nie zgadza lub czegoś brakuje?',
  },
};
