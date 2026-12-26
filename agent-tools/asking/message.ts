/**
 * Issue 310: the message to a person. Pacioli writes it from named fields and
 * the agent chooses the question, so what a message can name is a list, the
 * same that the owner was shown when they approved the person.
 */
import { getCurrencyMinorUnit } from 'utils/currency';
import { READY } from './sentence';
import type { AskedField, AskLanguage } from './viewTypes';

export type DocumentKind =
  | 'theirInvoice'
  | 'ourInvoice'
  | 'theirCreditNote'
  | 'ourCreditNote'
  | 'theirPayment'
  | 'ourPayment';

export interface AboutDocument {
  documentKind: DocumentKind;
  /** The number the other side knows; null: none, or nothing like one. */
  theirNumber: string | null;
  /** Pacioli's own, to tie the answer; null: nothing like a number. */
  ownNumber: string | null;
  documentDate: string;
  /** Null on a draft: its amount may be the agent's guess. */
  amount: { value: string; currency: string } | null;
  sentence: string;
}
export interface AboutLine {
  lineDate: string;
  lineAmount: { value: string; currency: string };
  direction: 'in' | 'out';
  /** Null: the owner gave no digits for this account. */
  accountEnd: string | null;
  sentence: string;
}
export interface MessageParts {
  personName: string;
  companyName: string;
  messageNumber: number;
  /** A reminder: the day of the message before, YYYY-MM-DD. */
  askedOn?: string | null;
  about: AboutDocument[] | AboutLine[];
}

const ALWAYS: AskedField[] = ['personName', 'companyName'];
/** Everything a message can name, by whom it goes to. */
export const FIELDS_OF: Record<'party' | 'company', AskedField[]> = {
  party: [
    ...ALWAYS,
    'documentKind',
    'theirNumber',
    'ownNumber',
    'documentDate',
    'amount',
    'readyQuestion',
    'askedOn',
    'messageNumber',
  ],
  company: [
    ...ALWAYS,
    'lineDate',
    'lineAmount',
    'direction',
    'accountEnd',
    'sentence',
    'askedOn',
    'messageNumber',
  ],
};

interface Words {
  hello: (person: string) => string;
  from: (company: string) => string;
  kind: Record<DocumentKind, string>;
  of: (day: string) => string;
  ours: (number: string) => string;
  line: Record<'in' | 'out', (amount: string, day: string) => string>;
  account: (end: string) => string;
  /** Never "remind": beside an invoice that reads as asking for payment. */
  asked: (day: string) => string;
  answer: string;
  closing: string;
  number: (n: number) => string;
  group: string;
  decimal: string;
  day: (y: string, m: string, d: string) => string;
}

const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' '
  );

const WORDS: Record<AskLanguage, Words> = {
  en: {
    hello: (p) => `Hello ${p},`,
    from: (c) =>
      `This is the automated bookkeeping assistant of ${c}. We have a question about:`,
    kind: {
      theirInvoice: 'Your invoice',
      ourInvoice: 'Our invoice',
      theirCreditNote: 'Your credit note',
      ourCreditNote: 'Our credit note',
      theirPayment: 'Your payment to us',
      ourPayment: 'Our payment to you',
    },
    of: (d) => `of ${d}`,
    ours: (n) => `our number ${n}`,
    line: {
      in: (a, d) => `${a} received on ${d}`,
      out: (a, d) => `${a} paid out on ${d}`,
    },
    account: (e) => `our account ending in ${e}`,
    asked: (d) =>
      `We asked you about this on ${d} and may have missed your answer.`,
    answer: 'Please answer in this conversation.',
    closing:
      "This is not a request to pay and doesn't confirm what anyone owes. Your answer approves nothing.",
    number: (n) => `Message ${n}`,
    group: ',',
    decimal: '.',
    day: (y, m, d) => `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`,
  },
  vi: {
    hello: (p) => `Kính gửi anh/chị ${p},`,
    from: (c) =>
      `Đây là trợ lý kế toán tự động của ${c}. Chúng tôi muốn hỏi về:`,
    kind: {
      theirInvoice: 'Hóa đơn của bên anh/chị',
      ourInvoice: 'Hóa đơn của chúng tôi',
      theirCreditNote: 'Hóa đơn điều chỉnh giảm của bên anh/chị',
      ourCreditNote: 'Hóa đơn điều chỉnh giảm của chúng tôi',
      theirPayment: 'Khoản bên anh/chị trả cho chúng tôi',
      ourPayment: 'Khoản chúng tôi trả cho bên anh/chị',
    },
    of: (d) => `ngày ${d}`,
    ours: (n) => `số của chúng tôi: ${n}`,
    line: {
      in: (a, d) => `${a} nhận ngày ${d}`,
      out: (a, d) => `${a} chi ngày ${d}`,
    },
    account: (e) => `tài khoản của chúng tôi có số cuối ${e}`,
    asked: (d) =>
      `Chúng tôi đã hỏi anh/chị về việc này ngày ${d} và có thể đã bỏ sót câu trả lời.`,
    answer: 'Vui lòng trả lời ngay trong cuộc trò chuyện này.',
    closing:
      'Đây không phải là yêu cầu thanh toán và không xác nhận công nợ của bên nào. Trả lời của anh/chị không phải là phê duyệt.',
    number: (n) => `Tin nhắn số ${n}`,
    group: '.',
    decimal: ',',
    day: (y, m, d) => `${d}/${m}/${y}`,
  },
  pl: {
    hello: (p) => `Dzień dobry, ${p}!`,
    from: (c) =>
      `Tu automatyczny asystent księgowy firmy ${c}. Mamy pytanie w sprawie:`,
    kind: {
      theirInvoice: 'Państwa faktura',
      ourInvoice: 'Nasza faktura',
      theirCreditNote: 'Państwa faktura korygująca',
      ourCreditNote: 'Nasza faktura korygująca',
      theirPayment: 'Państwa wpłata do nas',
      ourPayment: 'Nasza płatność do Państwa',
    },
    of: (d) => `z ${d}`,
    ours: (n) => `nasz numer ${n}`,
    line: {
      in: (a, d) => `wpływ ${a} z ${d}`,
      out: (a, d) => `wydatek ${a} z ${d}`,
    },
    account: (e) => `nasze konto o końcówce ${e}`,
    asked: (d) => `Pytaliśmy o to ${d} i mogliśmy przeoczyć Państwa odpowiedź.`,
    answer: 'Prosimy o odpowiedź w tej rozmowie.',
    closing:
      'To nie jest wezwanie do zapłaty i nie potwierdza niczyjego długu. Państwa odpowiedź niczego nie zatwierdza.',
    number: (n) => `Wiadomość nr ${n}`,
    group: '\u00a0',
    decimal: ',',
    day: (y, m, d) => `${d}.${m}.${y}`,
  },
};

const dayIn = (w: Words, iso: string) => {
  const [y, m, d] = iso.split('-');
  return w.day(y, m, d);
};

/** "1250000.00" VND → "1.250.000 VND" in Vietnamese; never rounded. */
function amountIn(w: Words, a: { value: string; currency: string }): string {
  const decimals = getCurrencyMinorUnit(a.currency)?.decimals ?? 0;
  const [whole, fraction = ''] = a.value.replace(/^-/, '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, w.group);
  const kept = fraction.replace(/0+$/, '').padEnd(decimals, '0');
  return `${grouped}${kept ? `${w.decimal}${kept}` : ''} ${a.currency}`;
}

/** The same, for whoever checks what a sentence repeats of it. */
export const amountText = (
  lang: AskLanguage,
  a: { value: string; currency: string }
) => amountIn(WORDS[lang], a);

const isLine = (a: AboutDocument | AboutLine): a is AboutLine =>
  'lineDate' in a;

function aboutIn(w: Words, a: AboutDocument | AboutLine): string {
  if (isLine(a)) {
    const moved = w.line[a.direction](
      amountIn(w, a.lineAmount),
      dayIn(w, a.lineDate)
    );
    return a.accountEnd ? `${moved}, ${w.account(a.accountEnd)}` : moved;
  }
  const known = [w.kind[a.documentKind], a.theirNumber].filter(Boolean);
  return [
    `${known.join(' ')} ${w.of(dayIn(w, a.documentDate))}`,
    ...(a.amount ? [amountIn(w, a.amount)] : []),
    // Theirs is enough where it is the same.
    ...(!a.ownNumber || a.ownNumber === a.theirNumber
      ? []
      : [w.ours(a.ownNumber)]),
  ].join(', ');
}

/** The whole text, in the person's language. */
export function messageText(lang: AskLanguage, m: MessageParts): string {
  const w = WORDS[lang];
  const items = [...m.about] as (AboutDocument | AboutLine)[];
  const several = items.length > 1;
  return [
    w.hello(m.personName),
    w.from(m.companyName),
    ...items.map(
      (a, i) => `${several ? `${i + 1}. ` : ''}${aboutIn(w, a)}\n${a.sentence}`
    ),
    ...(m.askedOn ? [w.asked(dayIn(w, m.askedOn))] : []),
    w.answer,
    w.closing,
    w.number(m.messageNumber),
  ].join('\n\n');
}

/**
 * A made-up message with everything that one to this person can name.
 * `ends`: the digits the owner gave for the accounts, if any.
 */
export function exampleMessage(
  lang: AskLanguage,
  who: {
    personName: string;
    companyName: string;
    of: 'party' | 'company';
    /** They buy from the company, so they know its own invoices. */
    buys?: boolean;
    ends: string[];
    currency: string;
    /** YYYY-MM-DD. */
    day: string;
  }
): string {
  // About their own invoice nobody is asked what it was for.
  const sentence = READY[who.buys ? 'anythingWrong' : 'whatFor'][lang];
  // An everyday sum: 1,250,000 đồng, but 1,250.00 dollars.
  const cents = getCurrencyMinorUnit(who.currency)?.decimals ?? 0;
  const amount = {
    value: cents ? '1250' : '1250000',
    currency: who.currency,
  };
  return messageText(lang, {
    personName: who.personName,
    companyName: who.companyName,
    messageNumber: 1,
    about:
      who.of === 'party'
        ? [
            {
              documentKind: who.buys ? 'ourInvoice' : 'theirInvoice',
              theirNumber: 'ABC-123',
              ownNumber: who.buys ? 'SINV-0000' : 'PINV-0000',
              documentDate: who.day,
              amount,
              sentence,
            },
          ]
        : (who.ends.length ? who.ends : [null]).map((accountEnd) => ({
            lineDate: who.day,
            lineAmount: amount,
            direction: 'out' as const,
            accountEnd,
            sentence,
          })),
  });
}
