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
 *   year). The answer then names the years it reaches, and the page names
 *   them before one is taken back.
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

const undated = ({ fiscalYear, state, entry }: Dated): YearDistribution => ({
  fiscalYear,
  state,
  entry,
});

export interface MarkedDocument {
  documentType: string;
  document: string;
}

/**
 * The years with a distribution that marks and agreements reach. It reads
 * each table once, so make one for each request. `closedOnly`: only years
 * whose distribution is posted or named.
 */
export class YearReach {
  private readonly kept = new Map<string, Promise<unknown>>();

  constructor(private readonly fyo: Fyo, private readonly closedOnly = false) {}

  private once<T>(key: string, read: () => Promise<T>): Promise<T> {
    const kept = (this.kept.get(key) as Promise<T> | undefined) ?? read();
    this.kept.set(key, kept);
    return kept;
  }

  private years = () =>
    this.once('years', async () => {
      const out: Dated[] = [];
      for (const y of await yearDistributions(this.fyo))
        if (!this.closedOnly || y.state !== 'draft')
          out.push({
            ...y,
            ...(await distributionYear(this.fyo, y.fiscalYear)),
          });
      return out;
    });

  /** The posted documents of a type. */
  private heads = (type: string) =>
    this.once(`heads\n${type}`, async () => {
      const more = ['party', 'returnAgainst'].filter((f) =>
        this.fyo.getField(type, f)
      );
      return (await this.fyo.db.getAllRaw(type, {
        fields: ['name', 'date', ...more],
        filters: { submitted: true, cancelled: false },
      })) as Row[];
    });

  private dates = (type: string) =>
    this.once(
      `dates\n${type}`,
      async () =>
        new Map(
          (await this.heads(type)).map((h) => [text(h.name), day(h.date)])
        )
    );

  /** By document of a type, the years in which it, or its return, counts. */
  private counted = (type: string) =>
    this.once(`counted\n${type}`, async () => {
      const years = await this.years();
      const out = new Map<string, Set<Dated>>();
      const holding = (date: string) =>
        years.filter((y) => y.fromDate <= date && date <= y.toDate);
      const add = (document: string, date: string) => {
        for (const y of holding(date))
          out.set(document, (out.get(document) ?? new Set()).add(y));
      };
      for (const h of await this.heads(type)) {
        add(text(h.name), day(h.date));
        if (h.returnAgainst) add(text(h.returnAgainst), day(h.date));
      }
      // The cost of goods shipped is on the side of their sale.
      if (
        type === (ModelNameEnum.SalesInvoice as string) &&
        this.fyo.schemaMap[ModelNameEnum.Shipment]
      ) {
        const shipped = new ShipmentSales(this.fyo);
        for (const h of await this.heads(ModelNameEnum.Shipment)) {
          if (!holding(day(h.date)).length) continue;
          for (const { invoice } of await shipped.soldOn(text(h.name)))
            if (invoice) add(invoice, day(h.date));
        }
      }
      return out;
    });

  /** The years that a mark on these documents reaches. */
  async documents(
    documents: readonly MarkedDocument[]
  ): Promise<YearDistribution[]> {
    const years = await this.years();
    if (!years.length) return [];
    const reached = new Set<Dated>();
    for (const { documentType, document } of documents)
      for (const y of (await this.counted(documentType)).get(document) ?? [])
        reached.add(y);
    return years.filter((y) => reached.has(y)).map(undated);
  }

  /**
   * Each party's business that an agreement decides, by the day it is looked
   * up on: a return's is its original's, so returns aren't listed.
   */
  private business = () =>
    this.once('business', async () => {
      const out = new Map<string, (MarkedDocument & { date: string })[]>();
      const add = (
        party: string,
        documentType: string,
        document: string,
        date: string
      ) => {
        const theirs = out.get(party) ?? [];
        out.set(party, theirs);
        theirs.push({ documentType, document, date });
      };
      for (const type of [
        ModelNameEnum.SalesInvoice,
        ModelNameEnum.PurchaseInvoice,
      ])
        for (const h of await this.heads(type))
          if (!h.returnAgainst)
            add(text(h.party), type, text(h.name), day(h.date));
      for (const [name, e] of await entryParties(this.fyo))
        for (const party of new Set([...e.debit, ...e.credit]))
          add(party, ModelNameEnum.JournalEntry, name, e.date);
      // Named by the owner: a household's sale, or an entry's income.
      for (const { member, documentType, document } of await marksInForce(
        this.fyo
      )) {
        if (!member) continue;
        const date = (await this.dates(documentType)).get(document);
        if (date) add(member, documentType, document, date);
      }
      return out;
    });

  /** The years with a member's business that a change of agreements changes. */
  async agreement(
    party: string,
    before: Agreements,
    after: Agreements
  ): Promise<YearDistribution[]> {
    if (!(await this.years()).length) return [];
    const theirs = (await this.business()).get(party) ?? [];
    return this.documents(
      theirs.filter(
        ({ date }) =>
          agreementOn(before, party, date) !== agreementOn(after, party, date)
      )
    );
  }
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
