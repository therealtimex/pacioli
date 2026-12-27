/**
 * Issue 308: recurring documents that weren't entered, in the morning's
 * message. One line for each template, with the number of its open periods and
 * why the oldest is open; the page on Home has the rest and what to do. The
 * agent is the one who speaks.
 */
import type { TellLanguage } from '../controls/morning';
import { typed } from '../controls/morningWords';
import type { Notice, NoticePlace, NoticeThing } from '../ownerNotices';
import { dateWords } from '../packs/lines';
import type { RecurringOpenPeriod, RecurringOpenTemplate } from '../viewTypes';

type Words = Record<TellLanguage, string>;
export const RECURRING_OPEN = 'recurring-open';
export const RECURRING_ENDED = 'recurring-ended';
/** How many templates are named; the others are a number. */
const NAMED = 5;
/** The oldest is older: say why it comes only now. */
const OLD_DAYS = 14;

const REASON: Record<
  | Exclude<RecurringOpenPeriod['why'], 'skipped'>
  | NonNullable<RecurringOpenPeriod['cause']>['is'],
  Words
> = {
  closed: {
    en: 'the books are closed up to {day}',
    vi: 'sổ đã khóa đến {day}',
  },
  again: {
    en: 'the books were closed when it was due, and are open again now',
    vi: 'khi đến hạn sổ đang khóa, nay đã mở lại',
  },
  account: {
    en: 'account {about} is switched off',
    vi: 'tài khoản {about} đã bị tắt',
  },
  party: {
    en: '{about} isn’t in your books under this name any more',
    vi: 'trong sổ không còn {about} với tên này',
  },
  vatCut: {
    en: 'the template has 8% VAT, which ended on {day}',
    vi: 'mẫu dùng thuế suất 8%, đã hết hiệu lực sau ngày {day}',
  },
  taxSide: {
    en: 'the template’s tax doesn’t fit this document',
    vi: 'thuế của mẫu không phù hợp với loại chứng từ này',
  },
  exempt: {
    en: '{about} is marked as exempt from sales tax, and the template doesn’t fit that',
    vi: '{about} được đánh dấu là miễn thuế bán hàng, và mẫu không khớp với điều đó',
  },
  other: {
    en: 'Pacioli couldn’t draft it ("{about}")',
    vi: 'Pacioli không lập được chứng từ ("{about}")',
  },
  notRun: { en: 'I haven’t drafted it', vi: 'tôi chưa lập chứng từ' },
  discarded: {
    en: 'its draft was discarded',
    vi: 'bản nháp đã bị bỏ',
  },
  notAsked: {
    en: 'a draft is ready, but no request to approve it is waiting',
    vi: 'đã có bản nháp nhưng không có yêu cầu duyệt nào đang chờ',
  },
  declined: {
    en: 'the draft was rejected, and nothing came after it',
    vi: 'bản nháp đã bị từ chối và sau đó chưa có gì thay thế',
  },
  notPosted: {
    en: 'the draft is approved, but I haven’t posted it',
    vi: 'bản nháp đã được duyệt nhưng tôi chưa ghi sổ',
  },
};

const LINE: Record<
  RecurringOpenTemplate['documentType'],
  { one: Words; many: Words }
> = {
  SalesInvoice: {
    one: {
      en: '1 period not billed to {party}, {day}',
      vi: '1 kỳ chưa xuất hóa đơn cho {party}, ngày {day}',
    },
    many: {
      en: '{n} periods not billed to {party}, the oldest {day}',
      vi: '{n} kỳ chưa xuất hóa đơn cho {party}, kỳ cũ nhất là {day}',
    },
  },
  PurchaseInvoice: {
    one: {
      en: '1 period without a bill from {party}, {day}',
      vi: '1 kỳ chưa nhập hóa đơn của {party}, ngày {day}',
    },
    many: {
      en: '{n} periods without a bill from {party}, the oldest {day}',
      vi: '{n} kỳ chưa nhập hóa đơn của {party}, kỳ cũ nhất là {day}',
    },
  },
  JournalEntry: {
    one: {
      en: '1 period without this entry, {day}',
      vi: '1 kỳ chưa có bút toán này, ngày {day}',
    },
    many: {
      en: '{n} periods without this entry, the oldest {day}',
      vi: '{n} kỳ chưa có bút toán này, kỳ cũ nhất là {day}',
    },
  },
};
const ENDED: Record<'switchedOff' | 'endedEarlier', Words> = {
  switchedOff: {
    en: 'I switched this template off on {day}, so no documents come from it any more. Is that right?',
    vi: 'Tôi đã tắt mẫu này ngày {day}, nên mẫu không còn tạo chứng từ nữa. Như vậy có đúng không?',
  },
  endedEarlier: {
    en: 'I ended this template earlier on {day}. Is that right?',
    vi: 'Ngày {day} tôi đã cho mẫu này kết thúc sớm hơn. Như vậy có đúng không?',
  },
};
const TITLE: Words = {
  en: 'Recurring documents that weren’t entered',
  vi: 'Chứng từ định kỳ chưa được lập',
};
/** Nothing is missing, an agent only ended some; as Home has it. */
const TITLE_ENDED: Words = {
  en: 'Recurring documents that I ended',
  vi: 'Chứng từ định kỳ mà tôi đã cho kết thúc',
};
const FIRST: Words = {
  en: 'This is the first report that names these. Some periods are older; the oldest is {day}.',
  vi: 'Đây là báo cáo đầu tiên nêu các mục này. Có những kỳ đã cũ; kỳ cũ nhất là {day}.',
};
/** They answer "draft them all": they have to know to whom. */
const ANOTHER: Words = {
  en: 'This template is for {now} now, but was for {was} when some or all of these periods were due. A draft from it goes to {now}. Tell me whose they are before I draft them.',
  vi: 'Mẫu này hiện dành cho {now}, nhưng khi một số hoặc tất cả các kỳ này đến hạn thì dành cho {was}. Chứng từ lập từ mẫu sẽ là cho {now}. Hãy cho tôi biết các kỳ này là của ai trước khi tôi lập.',
};
/** They answer "draft them all" and never open the page (finance-architect). */
const OWED: Words = {
  en: 'It books wages, tax or insurance, so the tax calendar doesn’t show what is due for it.',
  vi: 'Bút toán này ghi lương, thuế hoặc bảo hiểm, nên lịch thuế không hiển thị số phải nộp của kỳ này.',
};
const FILED: Words = {
  en: 'If you have filed a tax return for that time already, ask your accountant before I draft it.',
  vi: 'Nếu bạn đã nộp tờ khai thuế của thời gian đó, hãy hỏi kế toán trước khi tôi lập chứng từ.',
};
const WHERE: Words = {
  en: 'What to do about each: Home, See the periods.',
  vi: 'Cách xử lý từng mục: Tổng quan, Xem các kỳ.',
};
const MORE: Words = { en: 'And {n} more.', vi: 'Và {n} mẫu khác.' };

/** "A, B or C": each period is one's, not everybody's. */
const orList = (names: string[], or: string) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} ${or} ${names[names.length - 1]}`;

/** In one pass: a name with braces in it is only a name. */
const fill = (words: string, values: Record<string, string>) =>
  words.replace(/\{(\w+)\}/g, (all, k: string) => values[k] ?? all);

export interface RecurringThing extends NoticeThing {
  place: NoticePlace;
}
interface Basis {
  template: string;
  periods: string[];
}
const nameIn = (n: Notice) => (n.documents as Basis | null)?.periods ?? [];
const keyOf = (o: RecurringOpenTemplate) => `${RECURRING_OPEN}:${o.template}`;
const endKeyOf = (o: RecurringOpenTemplate) =>
  `${RECURRING_ENDED}:${o.stopped!.auditRecord}`;

/**
 * What the owner wasn't told of yet: a period that no confirmed report counted,
 * or an end that none named. A template is named with all its open periods.
 */
export function newRecurring(
  open: RecurringOpenTemplate[],
  notices: Map<string, Notice>
): { value: RecurringOpenTemplate; open: boolean; ended: boolean }[] {
  const toldOf = (key: string) => {
    const n = notices.get(key);
    return n?.state === 'told' ? n : null;
  };
  return open
    .map((value) => {
      const told = toldOf(keyOf(value));
      const known = new Set(told ? nameIn(told) : []);
      return {
        value,
        open: value.open.some((p) => !known.has(p.period)),
        ended: !!value.stopped && !toldOf(endKeyOf(value)),
      };
    })
    .filter((x) => x.open || x.ended);
}

/** What the report remembers of them. No place: they aren't findings. */
export function recurringThings(
  fresh: ReturnType<typeof newRecurring>
): RecurringThing[] {
  return fresh.flatMap(({ value, open, ended }) => [
    ...(open
      ? [
          {
            key: keyOf(value),
            rule: RECURRING_OPEN,
            documents: {
              template: value.template,
              periods: value.open.map((p) => p.period),
            },
            place: null,
          },
        ]
      : []),
    ...(ended
      ? [
          {
            key: endKeyOf(value),
            rule: RECURRING_ENDED,
            documents: { template: value.template, periods: [] },
            place: null,
          },
        ]
      : []),
  ]);
}

function reasonOf(p: RecurringOpenPeriod, lang: TellLanguage): string {
  const about = p.cause?.about ?? '';
  const is = p.why === 'skipped' ? p.cause?.is ?? 'other' : p.why;
  return fill(REASON[is][lang], {
    about: typed(about, is === 'other' ? 160 : 60).replace(/[.\s]+$/, ''),
    day: is === 'closed' || is === 'vatCut' ? dateWords(about, lang) : '',
  });
}

const OR: Words = { en: 'or', vi: 'hoặc' };
const either = (names: string[], lang: TellLanguage) =>
  orList(
    names.map((p) => typed(p)),
    OR[lang]
  );

/** Whom its undrafted periods were for, where a draft now goes to another. */
const drawnToAnother = (o: RecurringOpenTemplate) => [
  ...new Set(
    o.open.flatMap((p) =>
      p.party && p.party !== o.party && isUndrafted(p) ? p.party : []
    )
  ),
];
const isUndrafted = (p: RecurringOpenPeriod) =>
  !p.document || p.why === 'discarded';

function lineOf(
  { value, open, ended }: ReturnType<typeof newRecurring>[number],
  lang: TellLanguage
): string {
  const out: string[] = [];
  if (open) {
    const n = value.open.length;
    const [oldest] = value.open;
    const line = fill(
      LINE[value.documentType][n === 1 ? 'one' : 'many'][lang],
      {
        n: String(n),
        party: either(value.parties, lang),
        day: dateWords(oldest.period, lang),
      }
    );
    out.push(`${line}: ${reasonOf(oldest, lang)}.`);
    const was = drawnToAnother(value);
    if (was.length)
      out.push(
        fill(ANOTHER[lang], {
          was: either(was, lang),
          now: typed(value.party),
        })
      );
    if (value.isOwed) out.push(OWED[lang]);
  }
  if (ended)
    out.push(
      fill(ENDED[value.stopped!.how][lang], {
        day: dateWords(value.stopped!.day, lang),
      })
    );
  return `- ${typed(value.template)}: ${out.join(' ')}`;
}

/** The part of the message on them; none are new: null. */
export function recurringWords(
  fresh: ReturnType<typeof newRecurring>,
  notices: Map<string, Notice>,
  today: string,
  lang: TellLanguage
): string | null {
  if (!fresh.length) return null;
  const oldest = fresh
    .flatMap((x) => (x.open ? [x.value.open[0].period] : []))
    .sort()[0];
  const isFirst = ![...notices.values()].some(
    (n) => n.rule === RECURRING_OPEN && n.state === 'told'
  );
  // An invoice of an earlier month: its return may be filed.
  const isEarlier = fresh.some(
    ({ value, open }) =>
      open &&
      value.documentType !== 'JournalEntry' &&
      value.open[0].period.slice(0, 7) < today.slice(0, 7)
  );
  const days = oldest ? (Date.parse(today) - Date.parse(oldest)) / 864e5 : 0;
  return [
    `${(oldest ? TITLE : TITLE_ENDED)[lang]}:`,
    ...(isFirst && days > OLD_DAYS
      ? [fill(FIRST[lang], { day: dateWords(oldest, lang) })]
      : []),
    ...fresh.slice(0, NAMED).map((x) => lineOf(x, lang)),
    ...(fresh.length > NAMED
      ? [fill(MORE[lang], { n: String(fresh.length - NAMED) })]
      : []),
    ...(isEarlier ? [FILED[lang]] : []),
    WHERE[lang],
  ].join('\n');
}
