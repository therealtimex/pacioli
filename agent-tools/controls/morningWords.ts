/**
 * Issue 308: the morning's message, as the owner reads it. One language, whole
 * sentences, every figure from the books; the agent adds nothing to it.
 *
 * A supplier's name or a bill's number is typed text, or came with a file: one
 * line, cut to a length, and nothing in it becomes a link, also not one that
 * a chat makes of "name.com".
 */
import type { LastReport } from '../ownerNotices';
import { amountWords, dateWords } from '../packs/lines';
import { DUPLICATE_BILL, Finding } from './duplicates';
import { maybePartsWords } from './maybePartsWords';
import { LINE, PaidTogether, TellLanguage, Told, Worse } from './morning';
import type { WhichCopy } from './whichCopy';

type Words = Record<TellLanguage, string>;
const list = (names: string[], lang: TellLanguage) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} ${lang === 'vi' ? 'và' : 'and'} ${
        names[names.length - 1]
      }`;

/** Typed text for a message: see above. */
export function typed(text: unknown, most = 60): string {
  const line = String(text ?? '')
    .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S*/gi, '…')
    // eslint-disable-next-line no-control-regex
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g,
      ' '
    )
    .replace(/[[\]<>`*_|]/g, '')
    .replace(/(?<=[\p{L}\d])\.(?=\p{L}{2,})/gu, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  const letters = [...line];
  return letters.length > most
    ? `${letters
        .slice(0, most - 1)
        .join('')
        .trimEnd()}…`
    : line;
}

export interface Bank {
  matched: number;
  of: number;
}
export interface Facts {
  /** The supplier's own number of the bill; '' without one. */
  number: string;
  which: WhichCopy | null;
  bank: Bank | null;
  /** The bill's VAT or GST period is over: its return's name, and the period. */
  taxReturn: { name: 'VAT' | 'GST'; from: string; to: string } | null;
  /**
   * What the supplier has from the company and no bill is matched to, when it
   * is as much as the posted copy: the bill may be paid twice.
   */
  onAccount: { amount: string; currency: string } | null;
}

const monthWords = (month: string, lang: TellLanguage) =>
  lang === 'vi'
    ? `tháng ${month.slice(5)}/${month.slice(0, 4)}`
    : dateWords(`${month}-01`, 'en').replace(/^1 /, '');

function periodWords(from: string, to: string, lang: TellLanguage): string {
  if (from === to) return monthWords(from, lang);
  const first = +from.slice(5);
  const isQuarter =
    from.slice(0, 4) === to.slice(0, 4) &&
    first % 3 === 1 &&
    +to.slice(5) === first + 2;
  if (isQuarter && lang === 'vi')
    return `quý ${(first + 2) / 3}/${from.slice(0, 4)}`;
  return lang === 'vi'
    ? `${monthWords(from, lang)} đến ${monthWords(to, lang)}`
    : `${monthWords(from, lang)} to ${monthWords(to, lang)}`;
}

const ONLY_IT_HAS: Record<
  NonNullable<Extract<WhichCopy, { ask: string }>['has']>,
  Words
> = {
  invoiceNumber: { en: "the supplier's number", vi: 'số hóa đơn' },
  invoiceDate: { en: "the supplier's date", vi: 'ngày hóa đơn' },
  sourceFile: { en: 'this file of the bill', vi: 'tệp hóa đơn này' },
  tax: { en: 'the tax', vi: 'thuế' },
  terms: { en: 'a note', vi: 'ghi chú' },
  costCenter: { en: 'a cost centre', vi: 'trung tâm chi phí' },
  project: { en: 'a project', vi: 'dự án' },
  donorRestriction: {
    en: "a donor's restriction",
    vi: 'hạn chế của nhà tài trợ',
  },
  description: { en: 'a description of its lines', vi: 'diễn giải dòng hàng' },
};

/** What follows the first sentence of the same bill: remedy or question. */
function sameBill(which: WhichCopy, lang: TellLanguage): string {
  const vi = lang === 'vi';
  const { copy = '' } = which;
  if (which.ask === null)
    return which.isDraft
      ? vi
        ? 'Tôi xóa bản nháp nhé?'
        : 'Shall I discard the draft?'
      : vi
      ? `${copy} được nhập sau, chưa có thanh toán hay hàng hóa gắn với bản này. Tôi gửi yêu cầu để bạn duyệt hủy nhé?`
      : `${copy} was entered later and has no payment or goods linked to it. Shall I ask for your approval to cancel it?`;
  const stay = vi ? 'Nên giữ lại bản nào?' : 'Which one should stay?';
  const { isDraft } = which;
  switch (which.ask) {
    case 'copyHasMore': {
      const has = ONLY_IT_HAS[which.has!][lang];
      return isDraft
        ? vi
          ? `Chỉ bản nháp ${copy} có ${has}. ${stay}`
          : `The draft ${copy} is the only one with ${has}. ${stay}`
        : vi
        ? `${copy} được nhập sau, nhưng chỉ bản này có ${has}. ${stay}`
        : `${copy} was entered later, but only it has ${has}. ${stay}`;
    }
    case 'waitsForApproval':
      if (isDraft && which.postsNothing)
        return vi
          ? `Bản nháp ${copy} đã được duyệt, nhưng phê duyệt đó không còn hiệu lực để ghi sổ. Nếu đây là cùng một hóa đơn, hãy cho tôi biết: tôi sẽ gửi lại yêu cầu duyệt để bạn từ chối.`
          : `The draft ${copy} was approved, but nothing posts under that approval any more. If it is the same bill, tell me: I'll ask for its approval once more, and you reject that request.`;
      if (isDraft)
        return which.isApproved
          ? // An approved draft can't be discarded: asked for again, and
            // rejected, it can (agent-tools/lapse.ts, wayToFree).
            vi
            ? `Bản nháp ${copy} đã được duyệt, nên có thể được ghi sổ bất cứ lúc nào. Nếu đây là cùng một hóa đơn, hãy cho tôi biết: tôi sẽ gửi lại yêu cầu duyệt để bạn từ chối.`
            : `The draft ${copy} has been approved, so it can be posted at any time. If it is the same bill, tell me: I'll ask for its approval once more, and you reject that request.`
          : vi
          ? `Bản nháp ${copy} đang chờ bạn duyệt. Nếu đây là cùng một hóa đơn, hãy từ chối bản nháp đó.`
          : `The draft ${copy} waits for your approval. If it is the same bill, reject it.`;
      return which.isApproved
        ? vi
          ? `Yêu cầu hủy ${copy} đã được duyệt nhưng chưa thực hiện.`
          : `The request to cancel ${copy} is approved and not carried out yet.`
        : vi
        ? `Yêu cầu hủy ${copy} đang chờ bạn duyệt.`
        : `The request to cancel ${copy} waits for your approval.`;
    case 'somethingHangsOnIt':
      return isDraft
        ? vi
          ? `Đã có chứng từ khác gắn với bản nháp ${copy}. ${stay}`
          : `Another record already goes with the draft ${copy}. ${stay}`
        : vi
        ? `${copy} được nhập sau, nhưng đã có chứng từ khác gắn với bản này. ${stay}`
        : `${copy} was entered later, but another record already goes with it. ${stay}`;
    case 'periodClosed':
      return vi
        ? `Kỳ của ${copy} đã khóa sổ nên không thể hủy ngay. Đừng thanh toán hóa đơn này và hãy hỏi kế toán cách điều chỉnh.`
        : `The books are closed for the date of ${copy}, so it can't simply be cancelled. Don't pay it, and ask your accountant how to correct it.`;
    case 'twoSuppliers':
      return vi
        ? 'Hai bản thuộc hai hồ sơ nhà cung cấp có cùng mã số thuế. Có phải là cùng một nhà cung cấp không?'
        : 'They are under two supplier records with the same tax code. Is it one supplier?';
    default:
      return stay;
  }
}

type Live = Finding['subject'][number];
/** One number on two bills that differ: maybe the supplier began again at 1. */
function sameNumber(
  live: Live[],
  which: WhichCopy,
  supplier: string,
  number: string,
  lang: TellLanguage
): string {
  const vi = lang === 'vi';
  const [a, b] = [...live].sort(
    (x, y) => Number(y.name === which.stays) - Number(x.name === which.stays)
  );
  const one = (s: Live) =>
    `${s.name} ${vi ? 'ngày' : 'of'} ${dateWords(s.date, lang)}, ${amountWords(
      s.amount,
      lang
    )} ${s.currency}`;
  const but =
    a.date === b.date && a.amount === b.amount && a.currency === b.currency
      ? vi
        ? ' Các dòng hàng hoặc thuế khác nhau.'
        : ' Their lines or tax differ.'
      : '';
  return vi
    ? `Hai hóa đơn của ${supplier} có cùng số${number}: ${one(a)}, và ${one(
        b
      )}.${but} Có phải là cùng một hóa đơn không?`
    : `Two bills from ${supplier} have the ${
        number ? `number${number}` : 'same number'
      }: ${one(a)}, and ${one(b)}.${but} Is this the same bill?`;
}

const liveOf = (f: Finding) =>
  f.subject.filter((s) => s.state === 'draft' || s.state === 'posted');

/** A dearer item: against the usual price, else the year's first. */
function priceWords(f: Finding, lang: TellLanguage): string {
  const vi = lang === 'vi';
  const [bill] = f.subject;
  const [r] = f.facts.reasons as {
    baseline: string;
    since?: { date: string };
    risePercent: string;
    impact: string;
  }[];
  const money = (v: unknown) =>
    `${amountWords(String(v), lang)} ${bill.currency}`;
  const item = typed(f.facts.item);
  const supplier = typed(bill.party);
  const percent = amountWords(r.risePercent, lang);
  const on = dateWords(bill.date, lang);
  const than = r.since
    ? vi
      ? `giá ${money(r.baseline)} ngày ${dateWords(r.since.date, lang)}`
      : `the ${money(r.baseline)} of ${dateWords(r.since.date, lang)}`
    : vi
    ? `giá thường lệ ${money(r.baseline)}`
    : `the usual ${money(r.baseline)}`;
  const isBefore = f.facts.invoiceDiscountNotSpread;
  return vi
    ? `Trên hóa đơn ${
        bill.name
      } ngày ${on}, ${item} của ${supplier} có đơn giá ${money(
        f.facts.price
      )}, cao hơn ${percent}% so với ${than}; dòng này tốn thêm ${money(
        r.impact
      )}${
        isBefore ? ', chưa trừ chiết khấu của cả hóa đơn' : ''
      }. Giá này đã được thỏa thuận chưa?`
    : `On ${bill.name} of ${on}, ${item} from ${supplier} costs ${money(
        f.facts.price
      )} a unit, ${percent}% more than ${than}; ${money(
        r.impact
      )} more on this line${
        isBefore ? ', before the discount on the whole bill' : ''
      }. Was this agreed?`;
}

/** A manual entry with nothing behind it, or of an unusual account pair. */
function entryWords(
  f: Finding,
  isUnsupported: boolean,
  lang: TellLanguage
): string {
  const vi = lang === 'vi';
  const [entry] = f.subject;
  const money = `${amountWords(entry.amount, lang)} ${entry.currency}`;
  const said = vi
    ? `Bút toán thủ công ${entry.name} ngày ${dateWords(
        entry.date,
        lang
      )}, ${money},`
    : `The manual entry ${entry.name} of ${dateWords(
        entry.date,
        lang
      )}, ${money},`;
  if (isUnsupported) {
    const isMissing = Number(f.facts.sourceFilesMissing ?? 0) > 0;
    return vi
      ? `${said} không có chứng từ kèm theo${
          isMissing ? ': tệp chứng từ của bút toán bị thiếu' : ''
        }. Bút toán này dựa trên chứng từ nào?`
      : `${said} has nothing to back it${
          isMissing ? ': its source file is missing' : ''
        }. What is behind it?`;
  }
  const pairs = f.facts.pairs as { debit: string; credit: string }[];
  const [{ debit, credit }] = pairs;
  const more = pairs.length - 1;
  return vi
    ? `${said} ghi Nợ ${typed(debit)} và ghi Có ${typed(credit)}${
        more ? ` (và ${more} cặp khác)` : ''
      }: một năm qua chưa chứng từ nào dùng cặp tài khoản này. Như vậy có đúng không?`
    : `${said} debits ${typed(debit)} and credits ${typed(credit)}${
        more ? ` (and ${more} more pair${more === 1 ? '' : 's'})` : ''
      }, a pair of accounts no document used in the past year. Is this right?`;
}

function firstWords(t: Told, facts: Facts, lang: TellLanguage): string {
  const vi = lang === 'vi';
  const f = t.finding;
  const live = liveOf(f);
  const names = live.map((s) => s.name);
  const all = list(names, lang);
  const supplier = typed(live[0]?.party);
  const money = (s: { amount: string; currency: string }) =>
    `${amountWords(s.amount, lang)} ${s.currency}`;
  const number = facts.number ? ` ${facts.number}` : '';
  switch (t.line) {
    case LINE.sameBillBothPaid:
      return vi
        ? `Hóa đơn${number} của ${supplier} được ghi sổ nhiều lần và đã thanh toán nhiều hơn một lần: ${all}. Có phải tiền đã chi hai lần không?`
        : `${supplier}'s bill${number} is in the books more than once, and more than one is paid: ${all}. Did the money go out twice?`;
    case LINE.paymentsAlike: {
      const { matched, of } = facts.bank!;
      const bank =
        matched === of
          ? vi
            ? of === 2
              ? 'Sao kê ngân hàng có cả hai khoản.'
              : 'Sao kê ngân hàng có tất cả các khoản này.'
            : of === 2
            ? 'The bank shows both.'
            : 'The bank shows all of them.'
          : matched
          ? vi
            ? `Sao kê ngân hàng mới có ${matched} khoản.`
            : `The bank shows ${matched === 1 ? 'one' : matched} so far.`
          : vi
          ? 'Chưa có dòng sao kê nào khớp với các khoản này.'
          : 'No bank line is matched to any of them yet.';
      const dates = list(
        live.map((s) => dateWords(s.date, lang)),
        lang
      );
      return vi
        ? `Có ${live.length} khoản thanh toán ${money(
            live[0]
          )} cho ${supplier}, ngày ${dates}: ${all}. ${bank} Có phải đã chi hai lần không?`
        : `${live.length === 2 ? 'Two' : live.length} payments of ${money(
            live[0]
          )} to ${supplier}, on ${dates}: ${all}. ${bank} Did this go out twice?`;
    }
    case LINE.sameBillPosted:
    case LINE.sameBillDraft: {
      const which = facts.which!;
      if (which.ask === 'notTheSame')
        return sameNumber(live, which, supplier, number, lang);
      if (which.ask === 'maybeParts' && which.parts?.together) {
        const its = maybePartsWords(
          which.parts,
          `${supplier}: ${all}`,
          `${supplier}: ${all}`
        );
        return vi ? its.vi : its.en;
      }
      const first = live.find((s) => s.name === which.stays) ?? live[0];
      const on = dateWords(first.date, lang);
      const both = which.copy
        ? which.isDraft
          ? vi
            ? `${which.stays!} và bản nháp ${which.copy}`
            : `${which.stays!} and the draft ${which.copy}`
          : vi
          ? `${which.stays!} và ${which.copy}`
          : `${which.stays!} and ${which.copy}`
        : all;
      const isPosted = t.line === LINE.sameBillPosted;
      const twice = live.length === 2;
      const said = vi
        ? `Hóa đơn${number} ngày ${on} của ${supplier}, ${money(first)}, được ${
            isPosted ? 'ghi sổ' : 'nhập'
          } ${twice ? 'hai' : live.length} lần: ${both}.`
        : `${supplier}'s bill${number} of ${on}, ${money(first)}, is ${
            isPosted ? 'in the books' : 'entered'
          } ${twice ? 'twice' : `${live.length} times`}: ${both}.`;
      // Kept, the later one, the earlier is the one that is cancelled.
      const isEither = which.ask === 'copyHasMore';
      const r =
        (which.ask === null || isEither) && !which.isDraft
          ? facts.taxReturn
          : null;
      const ask = !r
        ? ''
        : vi
        ? ` Nếu tờ khai thuế GTGT của ${periodWords(
            r.from,
            r.to,
            lang
          )} đã nộp, hãy hỏi kế toán trước khi hủy${
            isEither ? ' một trong hai bản' : ''
          }.`
        : ` If the ${r.name} return for ${periodWords(
            r.from,
            r.to,
            lang
          )} is filed, ask your accountant before ${
            isEither ? 'one of them is cancelled' : 'you cancel it'
          }.`;
      const had = which.ask === null ? facts.onAccount : null;
      const paid = !had
        ? ''
        : vi
        ? ` Ngoài ra, ${supplier} đang giữ ${money(
            had
          )} của bạn chưa khớp với hóa đơn nào: hãy kiểm tra xem hóa đơn này có bị thanh toán hai lần không.`
        : ` ${supplier} also has ${money(
            had
          )} from you that is matched to no bill: check whether this bill was paid twice.`;
      return `${said} ${sameBill(which, lang)}${ask}${paid}`;
    }
    case LINE.billsAlikePosted:
    case LINE.billsAlikeDraft:
      return vi
        ? `${
            live.length === 2 ? 'Hai' : live.length
          } hóa đơn của ${supplier} có cùng số tiền ${money(
            live[0]
          )} và ngày gần nhau: ${all}. Có phải là cùng một hóa đơn không?`
        : `${
            live.length === 2 ? 'Two' : live.length
          } bills from ${supplier} have the same amount, ${money(
            live[0]
          )}, and dates close together: ${all}. Is this the same bill?`;
    case LINE.priceRise:
      return priceWords(f, lang);
    default:
      return entryWords(f, t.line === LINE.noSupport, lang);
  }
}

function namedWords(t: Told, lang: TellLanguage): string {
  const all = list(
    liveOf(t.finding).map((s) => s.name),
    lang
  );
  const vi = lang === 'vi';
  switch (t.line) {
    case LINE.sameBillBothPaid:
      return vi
        ? `${all} có vẻ là cùng một hóa đơn và đều đã thanh toán.`
        : `${all} look like the same bill, and more than one is paid.`;
    case LINE.paymentsAlike:
      return vi
        ? `${all} có vẻ là một khoản thanh toán bị chi hai lần.`
        : `${all} look like one payment made twice.`;
    case LINE.sameBillPosted:
      return vi
        ? `${all} có vẻ là cùng một hóa đơn.`
        : `${all} look like the same bill.`;
    default:
      return vi
        ? `${all} có thể là cùng một hóa đơn.`
        : `${all} may be the same bill.`;
  }
}

/** What changed since the owner heard of it: "B-2 is posted now; …". */
/** The bills that are all paid now, and what went out on them together. */
function paidWords(
  bills: string[],
  { sum, tooMuch, currency }: PaidTogether,
  lang: TellLanguage
): string {
  const vi = lang === 'vi';
  const isTwo = bills.length === 2;
  const names = list(bills, lang);
  const together = `${amountWords(sum, lang)} ${currency}`;
  const over = `${amountWords(tooMuch, lang)} ${currency}`;
  const isOver = tooMuch !== '0';
  if (vi)
    return `${
      isTwo ? `cả hai hóa đơn ${names} nay` : `${names} nay đều`
    } đã được thanh toán, toàn bộ hoặc một phần: tổng cộng ${together}${
      isOver
        ? `. Nếu là cùng một hóa đơn thì đã trả thừa ${over}`
        : ', không quá số tiền của một hóa đơn'
    }`;
  return `${names} are ${
    isTwo ? 'both' : 'all'
  } paid now, in full or in part: ${together} together${
    isOver
      ? `. If it is one bill, ${over} too much was paid`
      : ', no more than the one bill'
  }`;
}

type Changed = Worse & { together?: PaidTogether | null };

export function changeWords(w: Changed, lang: TellLanguage): string {
  const vi = lang === 'vi';
  const out: string[] = [];
  if (w.sameNumber.length)
    out.push(
      vi
        ? `${list(w.sameNumber, lang)} nay có cùng số hóa đơn`
        : `${list(w.sameNumber, lang)} have the same bill number now`
    );
  if (w.posted.length)
    out.push(
      vi
        ? `${list(w.posted, lang)} đã được ghi sổ`
        : `${list(w.posted, lang)} ${
            w.posted.length > 1 ? 'are' : 'is'
          } posted now`
    );
  if (w.paid.length)
    out.push(
      w.together
        ? paidWords(w.paid, w.together, lang)
        : vi
        ? `${list(
            w.paid,
            lang
          )} đều đã được thanh toán hoặc bù trừ, toàn bộ hoặc một phần`
        : `${list(
            w.paid,
            lang
          )} are each paid or settled now, in full or in part`
    );
  return out.join('; ');
}

/** How many of each kind, in the owner's words; one and several. */
const KINDS: { is: (t: Told) => boolean; en: [string, string]; vi: string }[] =
  [
    {
      is: (t) => t.finding.rule === DUPLICATE_BILL,
      en: ['bill that may be entered twice', 'bills that may be entered twice'],
      vi: 'hóa đơn có thể bị nhập hai lần',
    },
    {
      is: (t) => t.line === LINE.paymentsAlike,
      en: ['payment that may be made twice', 'payments that may be made twice'],
      vi: 'khoản thanh toán có thể đã chi hai lần',
    },
    {
      is: (t) => t.line === LINE.priceRise,
      en: ['price rise', 'price rises'],
      vi: 'lần nhà cung cấp tăng giá',
    },
    {
      is: (t) => t.line === LINE.noSupport,
      en: ['entry without support', 'entries without support'],
      vi: 'bút toán không có chứng từ kèm theo',
    },
    {
      is: (t) => t.line === LINE.unusualPair,
      en: ['unusual pair of accounts', 'unusual pairs of accounts'],
      vi: 'cặp tài khoản ít gặp',
    },
  ];

export function messageOf(
  report: {
    /** None is new: null, and `recurring` is why there is a message. */
    first: Told | null;
    facts: Facts | null;
    named: Told[];
    counted: Told[];
    /** Recurring documents that weren't entered (recurring/openWords.ts). */
    recurring: string | null;
    last: LastReport | null;
    /** Something here was in the last report, which nobody confirmed. */
    isAgain: boolean;
    /** Told by name before, and worse since `day`; null: it is new. */
    since: (t: Told) => (Changed & { day: string }) | null;
  },
  lang: TellLanguage
): string {
  const vi = lang === 'vi';
  const { first, facts } = report;
  const out = first && facts ? [firstWords(first, facts, lang)] : [];
  const why = first && report.since(first);
  if (why)
    out.unshift(
      vi
        ? `Báo lại vì có thay đổi từ ngày ${dateWords(
            why.day,
            lang
          )}: ${changeWords(why, lang)}.`
        : `Told again, because something has changed since ${dateWords(
            why.day,
            lang
          )}: ${changeWords(why, lang)}.`
    );
  const named = (t: Told) => {
    const w = report.since(t);
    return w
      ? `${namedWords(t, lang)} ${
          vi
            ? `Thay đổi từ ngày ${dateWords(w.day, lang)}`
            : `Changed since ${dateWords(w.day, lang)}`
        }: ${changeWords(w, lang)}.`
      : namedWords(t, lang);
  };
  if (report.named.length)
    out.push(
      `${vi ? 'Ngoài ra' : 'Also'}: ${report.named.map(named).join(' ')}`
    );
  const more = report.counted.length;
  if (more) {
    const kinds = KINDS.map((k) => ({
      k,
      n: report.counted.filter(k.is).length,
    }))
      .filter(({ n }) => n)
      .map(({ k, n }) => `${n} ${vi ? k.vi : k.en[n === 1 ? 0 : 1]}`);
    out.push(
      vi
        ? `Thêm ${more} phát hiện mới: ${kinds.join(', ')}.`
        : `${more} more new finding${more === 1 ? '' : 's'}: ${kinds.join(
            ', '
          )}.`
    );
  }
  if (report.recurring) out.push(report.recurring);
  const { last } = report;
  // One that named only recurring documents had no findings to count.
  if (last && (last.things || report.isAgain)) {
    const day = dateWords(last.day, lang);
    out.push(
      last.confirmed || !report.isAgain
        ? vi
          ? `Báo cáo trước: ${day}, ${last.things} phát hiện.`
          : `Last report: ${day}, ${last.things} finding${
              last.things === 1 ? '' : 's'
            }.`
        : vi
        ? `Có thể bạn đã nhận một phần nội dung này ngày ${day}.`
        : `You may have had part of this on ${day}.`
    );
  }
  if (first)
    out.push(
      vi
        ? 'Xem tất cả: Khóa sổ cuối kỳ, Phát hiện kiểm soát.'
        : 'See all: Month end, Control findings.'
    );
  return out.join('\n');
}

export const NOT_CHECKED: Words = {
  en: "This morning's check of the books for double payments and other findings didn't run, so nothing is known about new ones. Open Month end, Control findings to see them.",
  vi: 'Sáng nay chưa kiểm tra được sổ sách để tìm khoản chi trùng và các phát hiện khác, nên chưa biết có gì mới. Hãy mở Khóa sổ cuối kỳ, Phát hiện kiểm soát để xem.',
};
