/**
 * Issue 258: `billedTwice` beside a draft sale when the customer may be billed
 * twice for one period of a recurring sale: once by its own draft, and once by
 * a sale entered by hand. That is how it goes at the end of the 8 % VAT rate:
 * January's period is refused at 8 %, is entered by hand for what was
 * delivered in December, and stays due; after the template's tax is changed,
 * it is drafted as well.
 *
 * Said on whichever of the two is still a draft, or on both. A sale counts as
 * the period's when it has an item of the recurring sale and is dated from the
 * period's day until the next one's, or says it was delivered since the
 * period before. In Vietnam, for the one period between whose days the 8 % rate
 * ended, so does a sale at 8 % dated since the period before: whoever
 * delivered by the last day often dates the sale then, too. It may be another
 * sale all the same, so this only asks to look. Read live, for display only: not in contentHash, the snapshot or the
 * signature, and it refuses nothing.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { DateTime } from 'luxon';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  deliveredOnOf,
  isVatCutTemplate,
  vatCutOn,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { storedCalendarDate } from 'utils/dates';
import { joinWords } from './lateBills';
import {
  nextAfter,
  periodsThrough,
  storedSchedule,
} from './recurring/schedule';
import type { BilledTwiceView } from './viewTypes';

const RUN: HouseholdWords = {
  en: 'This may bill {party} twice. It is the recurring sale for {period}, and {other} of {date} ({state}) has {items} too.',
  vi: 'Có thể bạn đang tính tiền {party} hai lần. Đây là hóa đơn định kỳ của kỳ {period}, và {other} ngày {date} ({state}) cũng có {items}.',
  pl: 'Możliwe, że {party} zapłaci dwa razy. To sprzedaż cykliczna za {period}, a {other} z {date} ({state}) też zawiera {items}.',
};
const BY_HAND: HouseholdWords = {
  en: 'This may bill {party} twice. {other} ({state}), the recurring sale for {period}, has {items} too.',
  vi: 'Có thể bạn đang tính tiền {party} hai lần. {other} ({state}), hóa đơn định kỳ của kỳ {period}, cũng có {items}.',
  pl: 'Możliwe, że {party} zapłaci dwa razy. {other} ({state}), sprzedaż cykliczna za {period}, też zawiera {items}.',
};
const POSTED: HouseholdWords = {
  en: 'already posted',
  vi: 'đã ghi sổ',
  pl: 'już zaksięgowana',
};
const DRAFT: HouseholdWords = {
  en: 'still a draft',
  vi: 'vẫn là bản nháp',
  pl: 'nadal szkic',
};
const REJECT_THIS: HouseholdWords = {
  en: 'If both are for the same delivery or service, reject this one and have your agent discard the draft.',
  vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối hóa đơn này rồi bảo agent của bạn bỏ bản nháp.',
  pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, odrzuć tę sprzedaż i poproś agenta o usunięcie szkicu.',
};
const REJECT_ONE: HouseholdWords = {
  en: 'If both are for the same delivery or service, approve only the right one. Reject the other and have your agent discard its draft.',
  vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, chỉ duyệt hóa đơn đúng. Hãy từ chối hóa đơn còn lại rồi bảo agent của bạn bỏ bản nháp đó.',
  pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, zatwierdź tylko właściwą. Drugą odrzuć i poproś agenta o usunięcie jej szkicu.',
};
/** On the draft itself, where nothing can be rejected. */
const DISCARD_THIS: HouseholdWords = {
  en: 'If both are for the same delivery or service, ask your agent to discard this draft.',
  vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy bảo agent của bạn bỏ bản nháp này.',
  pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, poproś agenta o usunięcie tego szkicu.',
};
/** As DISCARD_THIS, when the other is a draft too. */
const DISCARD_ONE: HouseholdWords = {
  en: 'If both are for the same delivery or service, only one may stay: ask your agent to discard the draft that is too much.',
  vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, chỉ được giữ một: hãy bảo agent của bạn bỏ bản nháp thừa.',
  pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, może zostać tylko jedna: poproś agenta o usunięcie zbędnego szkicu.',
};
/** Its request waits: a draft in one can’t be discarded. */
const REQUEST_FIRST: HouseholdWords = {
  en: 'If both are for the same delivery or service, reject {request} first, then ask your agent to discard this draft.',
  vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, trước hết hãy từ chối yêu cầu {request}, rồi bảo agent của bạn bỏ bản nháp này.',
  pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, najpierw odrzuć prośbę {request}, a potem poproś agenta o usunięcie tego szkicu.',
};
/** As REQUEST_FIRST, when the other is a draft too. */
const REQUEST_ONE: HouseholdWords = {
  en: 'If both are for the same delivery or service, only one may stay. To discard this draft, reject {request} first, then ask your agent.',
  vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, chỉ được giữ một. Nếu bỏ bản nháp này, trước hết hãy từ chối yêu cầu {request}, rồi bảo agent của bạn bỏ.',
  pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, może zostać tylko jedna. Aby usunąć ten szkic, najpierw odrzuć prośbę {request}, a potem poproś o to agenta.',
};
/** Approved, not posted: only a new request, rejected, frees it (lapse.ts). */
const APPROVED: HouseholdWords = {
  en: 'This draft is already approved ({request}) and can post. If both are for the same delivery or service, ask your agent not to post it, and to send it to you once more so that you can reject it. Then the draft can be discarded.',
  vi: 'Bản nháp này đã được duyệt ({request}) và có thể được ghi sổ. Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy bảo agent của bạn không ghi sổ và gửi lại yêu cầu để bạn từ chối. Sau đó mới bỏ được bản nháp.',
  pl: 'Ten szkic jest już zatwierdzony ({request}) i może zostać zaksięgowany. Jeśli obie dotyczą tej samej dostawy lub usługi, poproś agenta, aby go nie księgował i przysłał ponowną prośbę do odrzucenia. Potem szkic można usunąć.',
};
/** Reject sends a whole batch back, so none of it can be approved alone. */
const REJECT_BATCH: HouseholdWords = {
  en: 'If the sales named here are for the same delivery or service, reject this batch. Then have your agent discard the draft that is too much and ask again with only the right one.',
  vi: 'Nếu các hóa đơn nêu ở đây cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối lô này. Sau đó bảo agent của bạn bỏ bản nháp thừa và gửi lại yêu cầu chỉ có hóa đơn đúng.',
  pl: 'Jeśli wymienione tu sprzedaże dotyczą tej samej dostawy lub usługi, odrzuć tę partię. Potem poproś agenta o usunięcie zbędnego szkicu i ponowną prośbę tylko z właściwą sprzedażą.',
};
/** Two drafts at two VAT rates: which one is right. */
const RIGHT_RATE: HouseholdWords = {
  en: 'The right one has the VAT rate that applied when it was delivered.',
  vi: 'Hóa đơn đúng là hóa đơn có thuế suất GTGT áp dụng tại thời điểm giao hàng hoặc cung cấp dịch vụ.',
  pl: 'Właściwa jest ta ze stawką VAT z dnia dostawy lub wykonania usługi.',
};
/** What the period of the recurring one still needs once it is discarded. */
const CLOSES: HouseholdWords = {
  en: 'Home then lists {period} as not billed: choose “Entered another way” there.',
  vi: 'Khi đó trang Tổng quan sẽ nêu kỳ {period} là chưa xuất hóa đơn: hãy chọn “Đã lập bằng cách khác”.',
  pl: 'Strona Start wymieni wtedy {period} jako okres bez faktury: wybierz tam „Wprowadzono inaczej”.',
};

type Row = Record<string, unknown>;
interface Sale {
  name: string;
  date: string;
  posted: boolean;
  /** Its items, each with the taxes its lines have. */
  items: Map<string, Set<string>>;
  /** The days its lines say they were delivered on. */
  delivered: string[];
}
interface Period {
  day: string;
  /** The scheduled day before it, and the one after. */
  before: string;
  next: string;
  /** The 8 % rate ended since the day before. */
  cutEnded: boolean;
}

/** How far back and ahead a sale can be from its period: a year and more. */
const REACH = { days: 400 };
const day = (v: unknown) => storedCalendarDate(v as Date | string | null) ?? '';
const moved = (iso: string, days: number) =>
  DateTime.fromISO(iso).plus({ days }).toISODate();
const between = (a: string, b: string) =>
  DateTime.fromISO(b).diff(DateTime.fromISO(a), 'days').days;

/** The period of a run, with its neighbours; null when its template is gone. */
async function periodOf(fyo: Fyo, run: Row): Promise<Period | null> {
  const [row] = (await fyo.db.getAllRaw('RecurringTemplate', {
    fields: [
      'frequency',
      'interval',
      'dayOfMonth',
      'startDate',
      'endDate',
      'count',
    ],
    filters: { name: String(run.parent) },
  })) as Row[];
  if (!row) return null;
  const at = day(run.period);
  const s = storedSchedule(row);
  const past = periodsThrough(s, at).filter((d) => d < at);
  const before = past.length ? past[past.length - 1] : null;
  // The first period has none before it, the last none after: as long as the
  // one beside it, or a month when it is the only one.
  const next =
    nextAfter(s, at) ?? moved(at, before === null ? 31 : between(before, at));
  const since = before ?? moved(at, -between(at, next));
  const cut = isVietnamCompany(fyo) ? await vatCutOn(fyo, at) : null;
  return {
    day: at,
    before: since,
    next,
    cutEnded: Boolean(cut?.ended && cut.through >= since),
  };
}

const itemsOf = (lines: { item?: unknown; tax?: unknown }[]) => {
  const items = new Map<string, Set<string>>();
  for (const l of lines) {
    const taxes = items.get(String(l.item)) ?? new Set();
    items.set(String(l.item), taxes.add(String(l.tax ?? '')));
  }
  return items;
};

/** The items a sale by hand has of a recurring one, when it is its period's. */
function sharedItems(run: Sale, hand: Sale, p: Period): string[] {
  const both = [...run.items.keys()].filter((x) => hand.items.has(x));
  if (hand.date >= p.day)
    return hand.date < p.next ||
      hand.delivered.some((d) => d > p.before && d <= p.day)
      ? both
      : [];
  return p.cutEnded && hand.date > p.before
    ? both.filter((x) => [...hand.items.get(x)!].some(isVatCutTemplate))
    : [];
}

/** SQLite takes some 32,000 values in one query: a list is asked in parts. */
const PART = 500;
async function inParts(
  names: string[],
  ask: (part: string[]) => Promise<Row[]>
): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < names.length; i += PART)
    out.push(...(await ask(names.slice(i, i + PART))));
  return out;
}

/**
 * Live sales of the party, no returns, with their lines. `of`: only these, set
 * apart here, as there can be more of them than a query takes.
 */
async function salesOf(
  fyo: Fyo,
  filters: { party: string; date: string[] },
  of?: { has: (name: string) => boolean }
): Promise<Sale[]> {
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'date', 'submitted', 'cancelled', 'returnAgainst'],
      filters: filters as never,
    })) as Row[]
  ).filter(
    (r) =>
      !Number(r.cancelled) &&
      !r.returnAgainst &&
      (!of || of.has(String(r.name)))
  );
  if (!rows.length) return [];
  const lines = new Map<string, Row[]>();
  for (const l of await inParts(
    rows.map((r) => String(r.name)),
    (part) =>
      fyo.db.getAllRaw('SalesInvoiceItem', {
        fields: ['parent', 'item', 'tax', 'description'],
        filters: { parent: ['in', part] },
      }) as Promise<Row[]>
  ))
    lines.set(String(l.parent), [...(lines.get(String(l.parent)) ?? []), l]);
  return rows
    .map((r) => {
      const its = lines.get(String(r.name)) ?? [];
      return {
        name: String(r.name),
        date: day(r.date),
        posted: Boolean(Number(r.submitted)),
        items: itemsOf(its),
        delivered: its.flatMap((l) => deliveredOnOf(l.description) ?? []),
      };
    })
    .sort((a, b) => (a.date + a.name < b.date + b.name ? -1 : 1));
}

/** Runs of recurring sales that were drafted, by the filters given. */
const runsOf = async (fyo: Fyo, filters: Record<string, unknown>) =>
  (await fyo.db.getAllRaw('RecurringRun', {
    fields: ['parent', 'period', 'document'],
    filters: {
      referenceType: ModelNameEnum.SalesInvoice,
      outcome: 'drafted',
      ...filters,
    } as never,
  })) as Row[];

const NO_REQUESTS = { requests: [] as string[], isPending: false };

/** The requests that keep a draft from being discarded: pending ones first. */
async function requestsOf(doc: Doc): Promise<typeof NO_REQUESTS> {
  // In use only here: lapse.ts reads approvals.ts, which reads this file.
  const { discardCovers } = await import('./lapse');
  const covers = await discardCovers(doc.fyo, doc.schemaName, doc.name!);
  const all = [...covers.approvals, ...covers.batches];
  const pending = all.filter((x) => x.status === 'pending');
  return {
    requests: (pending.length ? pending : all).map((x) => x.id),
    isPending: pending.length > 0,
  };
}

/**
 * Sales entered by hand that may be the ones of these periods of a recurring
 * sale: as in `billedTwice`, by its party and items, for periods without a
 * draft. It may be another sale, so a person decides.
 */
export async function salesByHand(
  fyo: Fyo,
  template: { name: string; body: Record<string, unknown> },
  periods: string[]
): Promise<Map<string, { name: string; date: string; posted: boolean }[]>> {
  const out = new Map<
    string,
    { name: string; date: string; posted: boolean }[]
  >();
  const its = (template.body.items ?? []) as {
    item?: unknown;
    tax?: unknown;
  }[];
  const of: Period[] = [];
  for (const period of periods) {
    const p = await periodOf(fyo, { parent: template.name, period });
    if (p) of.push(p);
  }
  if (!of.length || !its.length) return out;
  const sales = await salesOf(fyo, {
    party: String(template.body.party ?? ''),
    date: [
      '>=',
      of.map((p) => p.before).sort()[0],
      '<=',
      moved(of.map((p) => p.day).sort()[of.length - 1], REACH.days),
    ],
  });
  if (!sales.length) return out;
  const runs = await inParts(
    sales.map((s) => s.name),
    (part) => runsOf(fyo, { document: ['in', part] })
  );
  const recurring = new Set(runs.map((r) => String(r.document)));
  const run = { items: itemsOf(its) } as Sale;
  for (const p of of) {
    const hand = sales.filter(
      (s) => !recurring.has(s.name) && sharedItems(run, s, p).length
    );
    if (hand.length)
      out.set(
        p.day,
        hand.map(({ name, date, posted }) => ({ name, date, posted }))
      );
  }
  return out;
}

/** `on`: where it is said, as only a request can be rejected. */
export async function billedTwiceNote(
  doc: Doc,
  on: 'approval' | 'batch' | 'draft'
): Promise<BilledTwiceView | null> {
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice ||
    !doc.name ||
    doc.submitted ||
    doc.cancelled ||
    doc.returnAgainst
  )
    return null;
  const { fyo } = doc;
  const party = String(doc.party ?? '');
  const lines = (doc.items as Doc[] | undefined) ?? [];
  const mine: Sale = {
    name: doc.name,
    date: day(doc.date),
    posted: false,
    items: itemsOf(lines.map(({ item, tax }) => ({ item, tax }))),
    delivered: lines.flatMap((l) => deliveredOnOf(l.description) ?? []),
  };
  const [own] = await runsOf(fyo, { document: doc.name });
  const found: { sale: Sale; period: string; items: string[] }[] = [];
  if (own) {
    const p = await periodOf(fyo, own);
    if (!p) return null;
    const sales = (
      await salesOf(fyo, {
        party,
        date: ['>=', p.before, '<=', moved(p.day, REACH.days)],
      })
    ).flatMap((sale) => {
      const items = sale.name === doc.name ? [] : sharedItems(mine, sale, p);
      return items.length ? [{ sale, period: p.day, items }] : [];
    });
    if (!sales.length) return null;
    // Another template's sale is a sale of its own.
    const runs = await inParts(
      sales.map((x) => x.sale.name),
      (part) => runsOf(fyo, { document: ['in', part] })
    );
    const recurring = new Set(runs.map((r) => String(r.document)));
    found.push(...sales.filter((x) => !recurring.has(x.sale.name)));
  } else {
    // The next period can be the one the 8 % rate ended before.
    const around = [
      '>=',
      moved(mine.date, -REACH.days),
      '<=',
      moved(mine.date, REACH.days),
    ];
    const runs = new Map(
      (await runsOf(fyo, { period: around })).map((r) => [
        String(r.document),
        r,
      ])
    );
    if (!runs.size) return null;
    for (const sale of await salesOf(fyo, { party, date: around }, runs)) {
      const run = runs.get(sale.name)!;
      const p = await periodOf(fyo, run);
      const items = p ? sharedItems(sale, mine, p) : [];
      if (p && items.length) found.push({ sale, period: p.day, items });
    }
  }
  const others = found.map(({ sale, period, items }) => ({
    name: sale.name,
    date: sale.date,
    posted: sale.posted,
    period,
    items,
  }));
  if (!others.length) return null;
  const taxes = (sale: Sale, item: string) =>
    [...(sale.items.get(item) ?? [])].sort().join();
  const isTwoRates = found.some(
    ({ sale, items }) =>
      !sale.posted && items.some((x) => taxes(sale, x) !== taxes(mine, x))
  );
  const isPosted = others.every((o) => o.posted);
  const open = on === 'draft' ? await requestsOf(doc) : NO_REQUESTS;
  const what =
    on === 'batch'
      ? REJECT_BATCH
      : on === 'approval'
      ? isPosted
        ? REJECT_THIS
        : REJECT_ONE
      : !open.requests.length
      ? isPosted
        ? DISCARD_THIS
        : DISCARD_ONE
      : fillReturnWords(
          !open.isPending ? APPROVED : isPosted ? REQUEST_FIRST : REQUEST_ONE,
          { request: open.requests.join(', ') }
        );
  return {
    recurring: Boolean(own),
    others,
    words: joinWords([
      ...others.map((o) =>
        fillReturnWords(own ? RUN : BY_HAND, {
          other: o.name,
          date: o.date,
          period: o.period,
          items: o.items.join(', '),
          party,
          state: o.posted ? POSTED : DRAFT,
        })
      ),
      // A batch says what to do once, for all of it: the rate goes here.
      ...(on === 'batch' && isTwoRates ? [RIGHT_RATE] : []),
    ]),
    todo: joinWords([
      what,
      ...(on !== 'batch' && !isPosted && isTwoRates ? [RIGHT_RATE] : []),
      ...(on !== 'batch' && isPosted && own
        ? [fillReturnWords(CLOSES, { period: others[0].period })]
        : []),
    ]),
    ...(open.requests.length ? { requests: open.requests } : {}),
  };
}

/** `{ billedTwice }` for an answer, only when it may bill twice. */
export async function billedTwiceField(
  doc: Doc
): Promise<{ billedTwice?: BilledTwiceView }> {
  const note = await billedTwiceNote(doc, 'draft');
  return note ? { billedTwice: note } : {};
}
