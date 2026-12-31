/**
 * Issue 482: what the VAT return's page names beside its figures, said beside
 * the tax calendar's amount too. The amount is the return's [40] or [43] and
 * stays as it is: these are documents that an accountant has to look at, not
 * corrections, and a document's VAT needn't be the change in [40].
 *
 * - goods billed after a change to the deduction method (issue 450);
 * - sales delivered before a change of method, invoiced after it (issue 336);
 * - sales that the return leaves out, as their tax template doesn't show their
 *   line or has another charge (issue 299);
 * - [37] or [38] stated for a period the company no longer files (issue 455).
 *
 * Near a change of method, also what the return can't see. Words by
 * finance-architect. They name no line where the books don't show which.
 */
import type { Fyo } from 'fyo';
import { methodChangeDays } from 'models/regionalModels/vn/deliveryDay';
import { booksFromDay } from 'models/microTaxGroup';
import { whoCannotDeductOn } from 'models/vatMethod';
import { Units, ZERO } from '../../decimal';
import { amountWords, dateWords } from '../../packs/lines';
import { addDays, ASKED_DAYS } from '../../salesAcrossPeriods';
import { SALES_LEFT_OUT, VatSideIssue } from '../../vatReturnSides';
import type {
  BoughtBeforeDeduction,
  SalesAcrossPeriods,
} from '../../viewTypes';
import { dayBefore, u } from './common';

export interface Said3 {
  en: string;
  vi: string;
  pl: string;
}

/** What is said beside one VAT line of the calendar. */
export interface ReturnNotices {
  /** The return names something, or one before it that its [22] goes by. */
  flags: boolean;
  /** It names nothing itself: only that return does. */
  onlyBefore?: string;
  /** The documents that these sentences name. */
  documents: string[];
  sentences: Said3[];
  /** By how much less and more VAT can be right, by the documents alone. */
  less: Units;
  more: Units;
  /** What of them the books have, so a [22] that is from the books too. */
  lessInBooks: Units;
  moreInBooks: Units;
}

/** The parts of get_vat_return's answer that are read here. */
export interface ReturnRead {
  boughtBefore?: BoughtBeforeDeduction;
  salesAcross?: SalesAcrossPeriods;
  issues?: { code: string }[];
}

type Lang = keyof Said3;
const NAMED = 5;
const above = (x: Units) => (x > ZERO ? x : ZERO);
/** More than any credit, for VAT that isn't in the currency of the return. */
const UNSIZED = u('1000000000000000000');
const sizeOf = (x: { vat: string; currency: string }) =>
  x.currency === 'VND' ? u(x.vat) : UNSIZED;

/** An exact amount with its currency, as each language writes it. */
function sumIn(v: unknown, currency: string, lang: Lang): string {
  const words =
    lang === 'pl'
      ? amountWords(String(v), 'vi').replace(/\./g, '\u00a0')
      : amountWords(String(v), lang);
  return `${words} ${currency === 'VND' ? 'đồng' : currency}`;
}
const dayIn = (day: string, lang: Lang) =>
  lang === 'pl'
    ? day.split('-').reverse().join('.')
    : dateWords(day, lang, { year: true });
const AND_MORE: Record<Lang, (n: number) => string> = {
  en: (n) => ` and ${n} more`,
  vi: (n) => ` và ${n} chứng từ khác`,
  pl: (n) => ` i jeszcze ${n}`,
};
const namesIn = (names: string[], count: number, lang: Lang) =>
  names.slice(0, NAMED).join(', ') +
  (count > NAMED ? AND_MORE[lang](count - NAMED) : '');
const inAll = (say: (lang: Lang) => string): Said3 => ({
  en: say('en'),
  vi: say('vi'),
  pl: say('pl'),
});

interface Named {
  count: number;
  vat: string;
  currency: string;
}
type Line = {
  said: Said3;
  documents: string[];
  less?: Units;
  more?: Units;
  /** The books have this VAT, only the return leaves it out. */
  inBooks?: true;
};

function boughtLines(x: BoughtBeforeDeduction | undefined): Line[] {
  const out: Line[] = [];
  const of = (its: Named, lang: Lang) => sumIn(its.vat, its.currency, lang);
  if (x?.here) {
    const { here, since } = x;
    const documents = here.sales.map((s) => s.name);
    out.push({
      documents,
      more: sizeOf(here),
      said: inAll((l) => {
        const names = namesIn(documents, here.count, l);
        const vat = of(here, l);
        const day = dayIn(since, l);
        return {
          en: `${names}: the return counts ${vat} of VAT for goods that came before the change to the deduction method on ${day}. The accountant says whether it can be deducted.`,
          vi: `${names}: tờ khai đang tính ${vat} thuế GTGT của hàng về trước ngày ${day}, ngày chuyển sang phương pháp khấu trừ. Kế toán cho biết khoản này có được khấu trừ hay không.`,
          pl: `${names}: deklaracja uwzględnia ${vat} VAT od towarów, które przyszły przed przejściem na metodę odliczeń ${day}. Księgowy mówi, czy można go odliczyć.`,
        }[l];
      }),
    });
  }
  if (x?.maybe) {
    const { maybe, since } = x;
    const documents = maybe.bills.map((b) => b.name);
    out.push({
      documents,
      more: sizeOf(maybe),
      said: inAll((l) => {
        const names = namesIn(documents, maybe.count, l);
        const vat = of(maybe, l);
        const day = dayIn(since, l);
        return {
          en: `${names} · VAT ${vat}. The invoice date is shortly after the switch to the deduction method on ${day}. The books don’t show when the goods arrived or the services were completed. Check the delivery or service records.`,
          vi: `${names} · Thuế GTGT ${vat}. Hóa đơn được lập không lâu sau khi chuyển sang phương pháp khấu trừ vào ngày ${day}. Sổ sách không cho biết ngày nhận hàng hoặc ngày hoàn thành dịch vụ. Hãy kiểm tra chứng từ giao nhận hàng hoặc biên bản nghiệm thu dịch vụ.`,
          pl: `${names} · VAT ${vat}. Data faktury przypada krótko po przejściu na metodę odliczeń (${day}). Z ksiąg nie wynika, kiedy otrzymano towary lub wykonano usługi. Sprawdź dokumenty dostawy lub wykonania usługi.`,
        }[l];
      }),
    });
  }
  return out;
}

function acrossLines(x: SalesAcrossPeriods | undefined): Line[] {
  const out: Line[] = [];
  const add = (
    its: SalesAcrossPeriods['beforeDirect'],
    way: 'less' | 'more',
    say: (names: string, vat: string) => Said3
  ) => {
    if (!its) return;
    const documents = its.sales.map((s) => s.name);
    out.push({
      documents,
      [way]: sizeOf(its),
      said: inAll(
        (l) =>
          say(
            namesIn(documents, its.count, l),
            sumIn(its.vat, its.currency, l)
          )[l]
      ),
    });
  };
  add(x?.beforeDirect, 'more', (names, vat) => ({
    en: `${names}: ${vat} of VAT isn’t on this return. The sale was delivered before the change to the direct method and invoiced after it.`,
    vi: `${names}: ${vat} thuế GTGT không có trên tờ khai này. Hàng đã giao trước ngày chuyển sang phương pháp trực tiếp, còn hóa đơn lập sau đó.`,
    pl: `${names}: ${vat} VAT nie ma w tej deklaracji. Dostawa była przed przejściem na metodę bezpośrednią, a faktura po nim.`,
  }));
  add(x?.maybeBeforeDirect, 'more', (names, vat) => ({
    en: `${names}: ${vat} of VAT, invoiced soon after the change to the direct method, and the books don’t say when it was delivered. Look at the delivery papers.`,
    vi: `${names}: ${vat} thuế GTGT, lập hóa đơn ngay sau ngày chuyển sang phương pháp trực tiếp, và sổ sách không cho biết đã giao ngày nào. Hãy xem chứng từ giao hàng.`,
    pl: `${names}: ${vat} VAT, z fakturą wkrótce po przejściu na metodę bezpośrednią, a księgi nie mówią, kiedy była dostawa. Sprawdź dokumenty dostawy.`,
  }));
  add(x?.beforeDeduction, 'less', (names, vat) => ({
    en: `${names}: ${vat} of VAT is on this return, but the sale was delivered while the company was on the direct method. The accountant checks this return together with the earlier 04/GTGT, where the percentage of revenue applies.`,
    vi: `${names}: ${vat} thuế GTGT có trên tờ khai này, nhưng hàng đã giao khi công ty còn theo phương pháp trực tiếp. Kế toán xem tờ khai này cùng với tờ khai 04/GTGT trước đó, nơi áp dụng tỷ lệ phần trăm trên doanh thu.`,
    pl: `${names}: ${vat} VAT jest w tej deklaracji, ale dostawa była, gdy firma stosowała metodę bezpośrednią. Księgowy sprawdza tę deklarację razem z wcześniejszą 04/GTGT, gdzie obowiązuje procent od przychodu.`,
  }));
  return out;
}

const BY_TEMPLATE = [
  'SALES_ON_OWN_TEMPLATE',
  'SALES_ON_UNKNOWN_TEMPLATE',
  'SALES_WITH_CHARGE',
];
const SEE_PAGE: Said3 = {
  en: 'The VAT return’s page says why.',
  vi: 'Trang tờ khai GTGT cho biết lý do.',
  pl: 'Strona deklaracji VAT podaje powód.',
};
const templateWords = (isNote: boolean): Said3 => ({
  en: `The tax template doesn’t show which line ${
    isNote ? 'the credit note lowers' : 'the sale belongs on'
  }.`,
  vi: `Mẫu thuế không cho biết ${
    isNote ? 'hóa đơn điều chỉnh giảm' : 'khoản bán ra'
  } thuộc chỉ tiêu nào.`,
  pl: `Szablon podatku nie pokazuje, ${
    isNote ? 'które pole zmniejsza korekta' : 'do którego pola należy sprzedaż'
  }.`,
});
/** Sales, or their credit notes, that are on no line of the return. */
function leftOutLines(issues: { code: string }[], currency: string): Line[] {
  return issues
    .filter((i) => (SALES_LEFT_OUT as string[]).includes(i.code))
    .map((i) => {
      const x = i as VatSideIssue;
      const tax = x.vat ?? x.charge ?? '0';
      const why = BY_TEMPLATE.includes(x.code)
        ? templateWords(!!x.notes)
        : SEE_PAGE;
      const what: Said3 = x.vat
        ? { en: 'of VAT', vi: 'thuế GTGT', pl: 'VAT' }
        : {
            en: 'of tax or charge',
            vi: 'thuế hoặc phụ thu',
            pl: 'podatku lub opłaty',
          };
      return {
        documents: x.documents,
        [x.notes ? 'less' : 'more']: above(u(tax)),
        inBooks: true as const,
        said: inAll((l) => {
          const names = namesIn(x.documents, x.documents.length, l);
          const sum = `${sumIn(tax, currency, l)} ${what[l]}`;
          return {
            en: `${names}: ${sum} isn’t on this return. ${why.en}`,
            vi: `${names}: ${sum} không có trên tờ khai này. ${why.vi}`,
            pl: `${names}: ${sum} nie ma w tej deklaracji. ${why.pl}`,
          }[l];
        }),
      };
    });
}

function statedLines(issues: { code: string }[]): Line[] {
  return issues
    .filter((i) => i.code === 'STATED_FOR_OTHER_PERIOD')
    .flatMap(
      (i) =>
        (
          i as unknown as {
            periods: { period: string; in37?: string; in38?: string }[];
          }
        ).periods
    )
    .flatMap(({ period, in37, in38 }) =>
      (
        [
          ['37', in37, 'more'],
          ['38', in38, 'less'],
        ] as const
      ).flatMap(([line, stated, way]) =>
        stated && u(stated) !== ZERO
          ? [
              {
                documents: [],
                [way]: above(u(stated)),
                said: inAll((l) => {
                  const sum = sumIn(stated, 'VND', l);
                  return {
                    en: `${sum} was stated in [${line}] for ${period}. It isn’t in [${line}] of this return.`,
                    vi: `${sum} đã được ghi ở chỉ tiêu [${line}] cho kỳ ${period}. Khoản này không có trong chỉ tiêu [${line}] của tờ khai này.`,
                    pl: `${sum} podano w polu [${line}] za ${period}. Nie ma tej kwoty w polu [${line}] tej deklaracji.`,
                  }[l];
                }),
              },
            ]
          : []
      )
    );
}

const OPENING = (period: string): Said3 => ({
  en: `Check this estimate before filing or paying. The VAT return for ${period} flags items that could make the estimate too low or too high. Review them with your accountant.`,
  vi: `Hãy kiểm tra số ước tính này trước khi nộp tờ khai hoặc nộp thuế. Tờ khai GTGT kỳ ${period} nêu những khoản có thể làm số này quá thấp hoặc quá cao. Hãy xem lại các khoản đó cùng kế toán.`,
  pl: `Sprawdź ten szacunek przed złożeniem deklaracji lub zapłatą. Deklaracja VAT za ${period} wskazuje pozycje, przez które szacunek może być za niski albo za wysoki. Przejrzyj je z księgowym.`,
});
const CLOSING: Said3 = {
  en: 'These amounts are shown for checking. They may differ from the change in [40]. The calendar hasn’t adjusted its estimate for them.',
  vi: 'Các số tiền này chỉ để kiểm tra. Chúng có thể khác với mức thay đổi của chỉ tiêu [40]. Lịch thuế chưa điều chỉnh số ước tính theo các khoản này.',
  pl: 'Te kwoty służą do sprawdzenia. Mogą się różnić od zmiany w polu [40]. Kalendarz nie zmienił według nich swojego szacunku.',
};
/** [22] goes by a return that flags something itself. */
const CARRIED = (before: string): Said3 => ({
  en: `The VAT return for ${before} flags items that could change the credit brought into this period ([22]). Review that return first.`,
  vi: `Tờ khai GTGT kỳ ${before} nêu những khoản có thể làm thay đổi số thuế được khấu trừ chuyển sang kỳ này ([22]). Hãy xem lại tờ khai đó trước.`,
  pl: `Deklaracja VAT za ${before} wskazuje pozycje, które mogą zmienić nadwyżkę przeniesioną na ten okres ([22]). Najpierw przejrzyj tamtą deklarację.`,
});
const BLIND = (day: string): Said3 =>
  inAll((l) => {
    const on = dayIn(day, l);
    return {
      en: `The VAT method changed on ${on}. Check till sales and sales without VAT around that date yourself. The return can miss them.`,
      vi: `Phương pháp tính thuế GTGT thay đổi từ ngày ${on}. Hãy tự kiểm tra các khoản bán tại quầy và các khoản bán không có thuế GTGT quanh ngày đó. Tờ khai có thể bỏ sót các khoản này.`,
      pl: `Metoda rozliczania VAT zmieniła się ${on}. Sprawdź samodzielnie sprzedaż z kasy i sprzedaż bez VAT z okolic tej daty. Deklaracja może ich nie wykazać.`,
    }[l];
  });

/** The days on which the company began or stopped to deduct VAT. */
export async function deductionChanges(fyo: Fyo): Promise<string[]> {
  const start = await booksFromDay(fyo);
  const out: string[] = [];
  for (const day of await methodChangeDays(fyo)) {
    if (day <= start) continue;
    const before = !(await whoCannotDeductOn(fyo, dayBefore(day)));
    if (before !== !(await whoCannotDeductOn(fyo, day))) out.push(day);
  }
  return out;
}

/**
 * The change that a period's sales can be across: in it, on the day after it
 * (the last return before the direct method), or so shortly before that a sale
 * of before it can still be invoiced.
 */
export const changeNear = (
  p: { from: string; to: string },
  changes: string[]
) =>
  changes
    .filter((d) => d <= addDays(p.to, 1) && addDays(d, ASKED_DAYS) >= p.to)
    .pop();

export function returnNotices(
  p: { key: string; from: string; to: string },
  ret: ReturnRead,
  about: {
    /** Of the return's figures, and of the books for a period still running. */
    currency: string;
    changes: string[];
    carried: Carried | null;
  }
): ReturnNotices | null {
  const issues = ret.issues ?? [];
  const lines = [
    ...boughtLines(ret.boughtBefore),
    ...acrossLines(ret.salesAcross),
    ...leftOutLines(issues, about.currency),
    ...statedLines(issues),
  ];
  const change = changeNear(p, about.changes);
  const { carried } = about;
  if (!lines.length && !change && !carried) return null;
  const add = (way: 'less' | 'more') =>
    lines.reduce((a, x) => a + (x[way] ?? ZERO), carried?.[way] ?? ZERO);
  const booked = (way: 'less' | 'more') =>
    lines.reduce((a, x) => a + (x.inBooks ? x[way] ?? ZERO : ZERO), ZERO);
  return {
    flags: !!(lines.length || carried),
    ...(carried && !lines.length ? { onlyBefore: carried.period } : {}),
    documents: [...new Set(lines.flatMap((x) => x.documents))],
    sentences: [
      ...(lines.length
        ? [OPENING(p.key), ...lines.map((x) => x.said), CLOSING]
        : []),
      ...(carried ? [CARRIED(carried.period)] : []),
      ...(change ? [BLIND(change)] : []),
    ],
    less: add('less'),
    more: add('more'),
    lessInBooks: booked('less'),
    moreInBooks: booked('more'),
  };
}

/** What a return's notices can change in the credit after it. */
export interface Carried {
  period: string;
  less: Units;
  more: Units;
}
/**
 * `net` is the tax to pay, or below zero the credit. With less VAT there can be
 * more credit after it, so less to pay later, and the other way round. Null: no
 * credit either way. A [22] from the books, not `byReturns`, has the VAT of a
 * sale that the return leaves out.
 */
export function carriedOn(
  period: string,
  net: Units,
  x: ReturnNotices,
  byReturns: boolean
): Carried | null {
  const less = x.less - (byReturns ? ZERO : x.lessInBooks);
  const more = x.more - (byReturns ? ZERO : x.moreInBooks);
  const credit = above(-net);
  const out = {
    period,
    less: above(-(net - less)) - credit,
    more: credit - above(-(net + more)),
  };
  return out.less || out.more ? out : null;
}

export const reviewOf = (period: string, x: ReturnNotices) => ({
  flags: x.flags,
  ...(x.onlyBefore ? { onlyBefore: x.onlyBefore } : {}),
  period,
  page: `/#/vat-return?period=${period}`,
  documents: x.documents,
  words: {
    en: x.sentences.map((s) => s.en).join(' '),
    vi: x.sentences.map((s) => s.vi).join(' '),
    pl: x.sentences.map((s) => s.pl).join(' '),
  },
});
