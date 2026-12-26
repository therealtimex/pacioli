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
 * period before. It may be another sale all the same, so this only asks to
 * look. Read live, for display only: not in contentHash, the snapshot or the
 * signature, and it refuses nothing.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { DateTime } from 'luxon';
import { deliveredOnOf } from 'models/regionalModels/vn/vatCut';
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
  en: 'This may bill {party} twice. It is the recurring sale for {period}, and {other} of {date} has {items} too ({state}).',
  vi: 'Có thể tính tiền {party} hai lần. Đây là hóa đơn định kỳ của kỳ {period}, và {other} ngày {date} cũng có {items} ({state}).',
  pl: 'Możliwe, że {party} zapłaci dwa razy. To sprzedaż cykliczna za {period}, a {other} z {date} też zawiera {items} ({state}).',
};
const BY_HAND: HouseholdWords = {
  en: 'This may bill {party} twice. {other}, the recurring sale for {period}, has {items} too ({state}).',
  vi: 'Có thể tính tiền {party} hai lần. {other}, hóa đơn định kỳ của kỳ {period}, cũng có {items} ({state}).',
  pl: 'Możliwe, że {party} zapłaci dwa razy. {other}, sprzedaż cykliczna za {period}, też zawiera {items} ({state}).',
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
  en: 'If both are for the same delivery, reject this one and have your agent discard the draft.',
  vi: 'Nếu cả hai là cho cùng một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối hóa đơn này rồi bảo agent của bạn bỏ bản nháp.',
  pl: 'Jeśli obie dotyczą tej samej dostawy, odrzuć tę i poproś agenta o usunięcie szkicu.',
};
const REJECT_ONE: HouseholdWords = {
  en: 'If both are for the same delivery, approve only the right one. Reject the other and have your agent discard its draft.',
  vi: 'Nếu cả hai là cho cùng một lần giao hàng hoặc cung cấp dịch vụ, chỉ duyệt hóa đơn đúng. Hãy từ chối hóa đơn còn lại rồi bảo agent của bạn bỏ bản nháp đó.',
  pl: 'Jeśli obie dotyczą tej samej dostawy, zatwierdź tylko właściwą. Drugą odrzuć i poproś agenta o usunięcie jej szkicu.',
};
/** Why the recurring one can go: discarding it closes its period. */
const CLOSES: HouseholdWords = {
  en: 'The recurring sale for {period} then counts as done.',
  vi: 'Khi đó kỳ {period} của hóa đơn định kỳ được coi là đã xong.',
  pl: 'Sprzedaż cykliczna za {period} liczy się wtedy jako wykonana.',
};

type Row = Record<string, unknown>;
interface Sale {
  name: string;
  date: string;
  posted: boolean;
  items: Set<string>;
  /** The days its lines say they were delivered on. */
  delivered: string[];
}
interface Period {
  day: string;
  /** The scheduled day before it, and the one after. */
  before: string;
  next: string;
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
  return { day: at, before: before ?? moved(at, -between(at, next)), next };
}

const isOfPeriod = (sale: Sale, p: Period) =>
  sale.date >= p.day &&
  (sale.date < p.next ||
    sale.delivered.some((d) => d > p.before && d <= p.day));

/** Live sales of the party, no returns, with their lines. */
async function salesOf(
  fyo: Fyo,
  filters: Record<string, unknown>
): Promise<Sale[]> {
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'date', 'submitted', 'cancelled', 'returnAgainst'],
      filters: filters as never,
    })) as Row[]
  ).filter((r) => !Number(r.cancelled) && !r.returnAgainst);
  if (!rows.length) return [];
  const lines = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['parent', 'item', 'description'],
    filters: { parent: ['in', rows.map((r) => String(r.name))] },
  })) as Row[];
  return rows
    .map((r) => {
      const its = lines.filter((l) => l.parent === r.name);
      return {
        name: String(r.name),
        date: day(r.date),
        posted: Boolean(Number(r.submitted)),
        items: new Set(its.map((l) => String(l.item))),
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

export async function billedTwiceNote(
  doc: Doc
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
    items: new Set(lines.map((l) => String(l.item))),
    delivered: lines.flatMap((l) => deliveredOnOf(l.description) ?? []),
  };
  const [own] = await runsOf(fyo, { document: doc.name });
  const found: { sale: Sale; period: string }[] = [];
  if (own) {
    const p = await periodOf(fyo, own);
    if (!p) return null;
    const sales = (
      await salesOf(fyo, {
        party,
        date: ['>=', p.day, '<=', moved(p.day, REACH.days)],
      })
    ).filter((x) => x.name !== doc.name && isOfPeriod(x, p));
    if (!sales.length) return null;
    // Another template's sale is a sale of its own.
    const runs = await runsOf(fyo, {
      document: ['in', sales.map((x) => x.name)],
    });
    const recurring = new Set(runs.map((r) => String(r.document)));
    for (const sale of sales)
      if (!recurring.has(sale.name)) found.push({ sale, period: p.day });
  } else {
    const runs = await runsOf(fyo, {
      period: ['>=', moved(mine.date, -REACH.days), '<=', mine.date],
    });
    if (!runs.length) return null;
    const sales = await salesOf(fyo, {
      party,
      name: ['in', runs.map((r) => String(r.document))],
    });
    for (const sale of sales) {
      const run = runs.find((r) => r.document === sale.name)!;
      const p = await periodOf(fyo, run);
      if (p && isOfPeriod(mine, p)) found.push({ sale, period: p.day });
    }
  }
  const others = found.flatMap(({ sale, period }) => {
    const items = [...mine.items].filter((i) => sale.items.has(i));
    return items.length
      ? [
          {
            name: sale.name,
            date: sale.date,
            posted: sale.posted,
            period,
            items,
          },
        ]
      : [];
  });
  if (!others.length) return null;
  return {
    recurring: Boolean(own),
    others,
    words: joinWords(
      others.flatMap((o) => {
        const vars = {
          other: o.name,
          date: o.date,
          period: o.period,
          items: o.items.join(', '),
          party,
          state: o.posted ? POSTED : DRAFT,
        };
        return [
          fillReturnWords(own ? RUN : BY_HAND, vars),
          o.posted ? REJECT_THIS : REJECT_ONE,
          ...(own && o.posted ? [fillReturnWords(CLOSES, vars)] : []),
        ];
      })
    ),
  };
}

/** `{ billedTwice }` for an answer, only when it may bill twice. */
export async function billedTwiceField(
  doc: Doc
): Promise<{ billedTwice?: BilledTwiceView }> {
  const note = await billedTwiceNote(doc);
  return note ? { billedTwice: note } : {};
}
