/**
 * Pacioli (issue 265, task co1 round 2 step 5): the fiscal years that
 * already have a distribution, and which of them an owner's answer about
 * the split reaches.
 *
 * - An answer about one year alone (its tax, basis, list, whether it can be
 *   separated, the fund's interest) is refused once that year's distribution
 *   is posted, or is the accountant's entry the owner named.
 * - What a line was for, and a member's agreement, are always recorded, as
 *   another year may need them (a return follows its sale into the next
 *   year). The answer then names the years it reaches.
 *
 * Nothing here says to cancel a posted distribution: once members were
 * paid, the books would then say that they owe the cooperative.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { agreementOn, Agreements } from 'models/cooperative/agreements';
import {
  distributionYear,
  distributionYearOf,
} from 'models/cooperative/distribution';
import { entryParties } from 'models/cooperative/entryIncome';
import { marksInForce } from 'models/cooperative/linePurposes';
import { ShipmentSales } from 'models/cooperative/shipmentSales';
import { namedDistributions } from 'models/cooperative/yearStatements';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

export interface YearDistribution {
  fiscalYear: string;
  /** `named`: the accountant's entry the owner named; `draft`: Pacioli's. */
  state: 'posted' | 'named' | 'draft';
  entry: string;
}

type Dated = YearDistribution & { fromDate: string; toDate: string };
type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? '');
const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** The years with a distribution, one entry each: a posted one first. */
export async function yearDistributions(
  fyo: Fyo,
  fiscalYear?: string
): Promise<YearDistribution[]> {
  const found = new Map<string, YearDistribution>();
  const put = (d: YearDistribution) => {
    if (fiscalYear !== undefined && d.fiscalYear !== fiscalYear) return;
    if (!found.has(d.fiscalYear)) found.set(d.fiscalYear, d);
  };
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'referenceNumber', 'submitted'],
      filters: {
        referenceNumber: ['like', 'Income distribution %'],
        cancelled: false,
      } as never,
      orderBy: 'name',
      order: 'asc',
    })) as Row[]
  ).flatMap((r) => {
    const year = distributionYearOf(r as unknown as Doc);
    return year ? [{ year, entry: text(r.name), posted: !!r.submitted }] : [];
  });
  for (const { year, entry, posted } of rows)
    if (posted) put({ fiscalYear: year, state: 'posted', entry });
  for (const n of await namedDistributions(fyo, fiscalYear))
    if (!n.lapsed)
      put({ fiscalYear: n.fiscalYear, state: 'named', entry: n.entry });
  for (const { year, entry, posted } of rows)
    if (!posted) put({ fiscalYear: year, state: 'draft', entry });
  return [...found.values()].sort((a, b) =>
    a.fiscalYear.localeCompare(b.fiscalYear)
  );
}

const withDates = async (fyo: Fyo, years: YearDistribution[]) => {
  const out: Dated[] = [];
  for (const y of years)
    out.push({ ...y, ...(await distributionYear(fyo, y.fiscalYear)) });
  return out;
};

const holding = (years: readonly Dated[], date: string) =>
  years.filter((y) => y.fromDate <= date && date <= y.toDate);

const undated = ({ fiscalYear, state, entry }: Dated): YearDistribution => ({
  fiscalYear,
  state,
  entry,
});

export interface MarkedDocument {
  documentType: string;
  document: string;
}

/** The years in which these documents, or what follows them, count. */
async function yearsOfDocuments(
  fyo: Fyo,
  years: readonly Dated[],
  documents: readonly MarkedDocument[]
): Promise<YearDistribution[]> {
  const reached = new Set<Dated>();
  const add = (date: string) =>
    holding(years, date).forEach((y) => reached.add(y));
  const byType = new Map<string, Set<string>>();
  for (const { documentType, document } of documents)
    byType.set(
      documentType,
      (byType.get(documentType) ?? new Set()).add(document)
    );
  for (const [type, names] of byType) {
    const returns = !!fyo.getField(type, 'returnAgainst');
    const heads = (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date', ...(returns ? ['returnAgainst'] : [])],
      filters: { submitted: true, cancelled: false },
    })) as Row[];
    for (const h of heads)
      if (names.has(text(h.name)) || names.has(text(h.returnAgainst)))
        add(day(h.date));
  }
  // The cost of goods shipped is on the side of their sale.
  const sales = byType.get(ModelNameEnum.SalesInvoice);
  if (sales && fyo.schemaMap[ModelNameEnum.Shipment]) {
    const shipped = new ShipmentSales(fyo);
    const heads = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
      fields: ['name', 'date'],
      filters: { submitted: true, cancelled: false },
    })) as Row[];
    for (const h of heads) {
      const date = day(h.date);
      // Only one that could name a year not named yet.
      if (!holding(years, date).some((y) => !reached.has(y))) continue;
      const sold = await shipped.soldOn(text(h.name));
      if (sold.some((u) => u.invoice && sales.has(u.invoice))) add(date);
    }
  }
  return years.filter((y) => reached.has(y)).map(undated);
}

/** The years with a distribution that a mark on these documents reaches. */
export async function yearsMarksReach(
  fyo: Fyo,
  documents: readonly MarkedDocument[]
): Promise<YearDistribution[]> {
  const years = await withDates(fyo, await yearDistributions(fyo));
  return years.length ? yearsOfDocuments(fyo, years, documents) : [];
}

/**
 * The years with a distribution in which a member has business that an
 * agreement recorded or taken back changes. By the day the agreement is
 * looked up on: a return's is its original's.
 */
export async function yearsAgreementReaches(
  fyo: Fyo,
  party: string,
  before: Agreements,
  after: Agreements
): Promise<YearDistribution[]> {
  const years = await withDates(fyo, await yearDistributions(fyo));
  if (!years.length) return [];
  const changes = (date: string) =>
    agreementOn(before, party, date) !== agreementOn(after, party, date);
  const documents: MarkedDocument[] = [];
  for (const type of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ])
    for (const h of (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date', 'returnAgainst'],
      filters: { party, submitted: true, cancelled: false },
    })) as Row[])
      if (!h.returnAgainst && changes(day(h.date)))
        documents.push({ documentType: type, document: text(h.name) });
  for (const [name, entry] of await entryParties(fyo))
    if (
      [...entry.debit, ...entry.credit].includes(party) &&
      changes(entry.date)
    )
      documents.push({
        documentType: ModelNameEnum.JournalEntry,
        document: name,
      });
  // Named by the owner: a household's sale, or an entry's income.
  for (const m of await marksInForce(fyo)) {
    if (m.member !== party) continue;
    const date = day(await fyo.getValue(m.documentType, m.document, 'date'));
    if (changes(date)) documents.push(m);
  }
  return yearsOfDocuments(fyo, years, documents);
}

/** What the answer to a write adds about the years it reaches. */
export const yearsReachedWords = (years: readonly YearDistribution[]) =>
  years
    .map(({ fiscalYear, state, entry }) =>
      state === 'draft'
        ? ` If ${fiscalYear}'s draft ${entry} no longer matches, Pacioli refuses to post it, and the Income distribution page says how to clear it.`
        : ` It also counts in ${fiscalYear}, whose distribution is already posted (${entry}). That entry stays as it is. Ask the accountant whether it needs a correction, above all if members were already paid.`
    )
    .join('');

/** Why an answer about one year alone can't change, or null when it can. */
export const yearClosedWords = ({
  fiscalYear,
  state,
  entry,
}: YearDistribution): string | null =>
  state === 'posted'
    ? `${fiscalYear}'s distribution is already posted (${entry}), so this answer can't change. The entry stays as it is. If the answer was wrong, ask the accountant what to do, above all if members were already paid.`
    : state === 'named'
    ? `The owner named ${entry} as ${fiscalYear}'s distribution, so this answer can't change. If the answer was wrong, ask the accountant what to do. Withdraw the name only if ${entry} wasn't the distribution: otherwise Pacioli could draft another, and members would be credited twice.`
    : null;
