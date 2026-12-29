/**
 * What the VAT return's page needs to ask what a filed [37] or [38] was for
 * (issue 403): each document as the owner knows it, by its number, party and
 * day, and which returns the owner can say it is on.
 */
import type { Fyo } from 'fyo';
import { filingPeriods, savedFiling } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { dateToISO } from '../money';
import { vatPeriod } from '../tools/taxPeriod';
import { PlaceAt } from './filedAnswers';
import { IN22_OF } from './filedBelow';
import { isNoDocument } from './filedLater';
import { FiledReturn } from './filedReturns';

const INVOICES = [ModelNameEnum.PurchaseInvoice, ModelNameEnum.SalesInvoice];
const AT_ONCE = 400;

export interface ListedPaper {
  /** The invoice's own number, or else Pacioli's. */
  no: string;
  party: string;
  day: string;
  /** A credit note, the customer's or the supplier's. */
  note?: true;
  /** It was cancelled: what is left of it goes the other way. */
  cancelled?: true;
}
export interface ListedPlaces {
  /** What the owner can say of it, but for taking an answer back. */
  can: PlaceAt[];
  /** Ended periods without a record that can have it: for `unrecorded`. */
  unrecorded: string[];
}

async function papersOf(fyo: Fyo, all: string[]) {
  const out = new Map<string, ListedPaper>();
  for (const type of INVOICES) {
    const names = all
      .filter((of) => of.startsWith(`${type}/`))
      .map((of) => of.slice(type.length + 1));
    for (let i = 0; i < names.length; i += AT_ONCE)
      for (const r of (await fyo.db.getAllRaw(type, {
        fields: [
          'name',
          'party',
          'date',
          'invoiceSeries',
          'invoiceNumber',
          'returnAgainst',
          'cancelled',
        ],
        filters: { name: ['in', names.slice(i, i + AT_ONCE)] },
      })) as Record<string, unknown>[]) {
        const no = String(r.invoiceNumber ?? '').trim();
        const series = String(r.invoiceSeries ?? '').trim();
        out.set(`${type}/${String(r.name)}`, {
          no: no ? [series, no].filter(Boolean).join(' ') : String(r.name),
          party: String(r.party ?? ''),
          day: dateToISO(r.date) ?? '',
          ...(r.returnAgainst ? { note: true as const } : {}),
          ...(Number(r.cancelled) ? { cancelled: true as const } : {}),
        });
      }
  }
  return out;
}

/** The company's own filing periods that are over, from a day on. */
async function endedPeriods(
  fyo: Fyo,
  from: string,
  today: string,
  kind: 'month' | 'quarter'
): Promise<string[]> {
  const { stretches } = await savedFiling(fyo);
  const [first, last] = [from.slice(0, 7), today.slice(0, 7)];
  const saved = filingPeriods(stretches, first, last).map((x) =>
    x.months === 3
      ? `${x.from.slice(0, 4)}-Q${Math.ceil(Number(x.from.slice(5)) / 3)}`
      : x.from
  );
  const own: string[] = [];
  for (let [y, m] = first.split('-').map(Number); !saved.length; ) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > last) break;
    const p = kind === 'month' ? month : `${y}-Q${Math.ceil(m / 3)}`;
    if (!own.includes(p)) own.push(p);
    [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
  }
  return (saved.length ? saved : own).filter(
    (p) => vatPeriod(p).toDate < today
  );
}

export async function listed<
  T extends { of: string; period: string; gone?: true; beside?: number }
>(
  fyo: Fyo,
  g: {
    period: string;
    today: string;
    kind: 'month' | 'quarter';
    records: FiledReturn[];
  },
  items: T[]
): Promise<(T & { paper?: ListedPaper; places?: ListedPlaces })[]> {
  const its = items.filter((x) => x.period && !isNoDocument(x.of));
  if (!its.length) return items;
  const papers = await papersOf(fyo, [...new Set(its.map((x) => x.of))]);
  const start = its
    .map((x) => vatPeriod(x.period).fromDate)
    .reduce((a, b) => (a < b ? a : b));
  const free = (await endedPeriods(fyo, start, g.today, g.kind)).filter((p) => {
    const { fromDate, toDate } = vatPeriod(p);
    return (
      p !== g.period &&
      !g.records.some((r) => r.from <= toDate && r.to >= fromDate)
    );
  });
  return items.map((x) => {
    if (!its.includes(x)) return x;
    // Issue 427: one of the two figures that a filed [22] can have had.
    if (x.of.startsWith(IN22_OF))
      return x.beside
        ? {
            ...x,
            places: { can: ['own', 'none'] as PlaceAt[], unrecorded: [] },
          }
        : x;
    const paper = papers.get(x.of);
    // What is gone is on no list of late documents: only a figure can have it.
    if (x.gone) return { ...x, ...(paper ? { paper } : {}) };
    const own = g.records.find((r) => r.period === x.period);
    const { fromDate } = vatPeriod(x.period);
    const unrecorded = free.filter((p) => vatPeriod(p).toDate >= fromDate);
    const can: PlaceAt[] = [
      ...(own ? (['own'] as const) : []),
      ...(own && own.first !== own.last ? (['supplementary'] as const) : []),
      ...(unrecorded.length ? (['unrecorded'] as const) : []),
      'none',
      ...(x.of.startsWith('PurchaseInvoice/') ? (['cannot'] as const) : []),
    ];
    return { ...x, ...(paper ? { paper } : {}), places: { can, unrecorded } };
  });
}
