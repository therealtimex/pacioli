/**
 * Pacioli (#111 P2, core2 r181; task vn11): related parties under Decree
 * 255/2026/NĐ-CP Art. 5(2), read in the signed text (Official Gazette No.
 * 410, 18 July 2026), for Appendix I of the CIT finalization. It applies
 * from the 2026 CIT period and replaces Decrees 132/2020 and 20/2025, whose
 * letters mean the same. A preview: an accountant confirms our wording
 * (H-111-6). (k) is the law's catch-all.
 *
 * `Party.relatedParty` (schemas/regional/vn/Party.json) holds the letter of
 * the relationship; `relatedSince`/`relatedUntil` bound it. The summary is
 * read from ledger rows, so each figure ties to them:
 * - sales to the party / purchases from it: per sales or purchase invoice
 *   (returns included, with their own sign), its receivable or payable row
 *   less its rows on Tax accounts: the amount before VAT;
 * - borrowed from it: credits on 341 rows with the party;
 * - lent to it: debits on 128 rows with the party;
 * - an opening entry's 341/128 lines are left out (balances carried in).
 * Only rows dated within the period and within the party's related days
 * count. Cancelled documents drop out (reverted rows). A read-only preview:
 * the re-priced value, difference and method are an accountant's.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';

/** The Art. 5(2) points an owner picks from, in the Decree's order. */
export const RELATED_PARTY_CHOICES = [
  'a',
  'b',
  'c',
  'd',
  'dd',
  'e',
  'g',
  'h',
  'i',
  'k',
  'l',
  'm',
] as const;
/**
 * Every value a party may hold: the choices, and 'de', the (đ) and (e) the
 * list once gave as one. It stays valid and keeps its meaning, and can't be
 * picked again (task vn11, the lead's call).
 */
export const RELATED_PARTY_LETTERS = [...RELATED_PARTY_CHOICES, 'de'] as const;
export type RelatedPartyLetter = typeof RELATED_PARTY_LETTERS[number];

/** The letter as Appendix I prints it ('de': one of the two). */
export const letterOf = (v: RelatedPartyLetter) =>
  v === 'dd' ? 'đ' : v === 'de' ? 'đ/e' : v;

const day = (v: unknown) =>
  storedCalendarDate(v as Date | string | null | undefined) ?? '';

/**
 * issue 111 A: the other relationships of one party (`Party.relatedAlso`),
 * as letters in the Decree's order: Appendix I ticks every one that applies.
 * `relatedParty` stays the main one and keeps its meaning.
 */
export function relatedAlsoOf(v: unknown): RelatedPartyLetter[] {
  const given = String(v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return RELATED_PARTY_CHOICES.filter((c) => given.includes(c));
}
/** As stored: "c,dd", or null for none. */
export const relatedAlsoText = (letters: readonly string[]): string | null =>
  relatedAlsoOf(letters.join(',')).join(',') || null;

export interface RelatedPartyFields {
  relatedParty: string | null;
  relatedAlso?: unknown;
  relatedSince: unknown;
  relatedUntil: unknown;
}

/** Checked on every save (models/regionalModels/vn/Party.ts). */
export function assertRelatedParty(f: RelatedPartyFields) {
  const since = day(f.relatedSince);
  const until = day(f.relatedUntil);
  const also = String(f.relatedAlso ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!f.relatedParty) {
    if (also.length)
      throw new ValidationError(
        "Other relationships are set, but the party isn't marked as related. Choose the main relationship, or clear the others."
      );
    const set = since ? 'Related since' : until ? 'Related until' : '';
    if (set)
      throw new ValidationError(
        `${set} is set, but the party isn't marked as related. Choose the relationship, or clear the date.`
      );
    return;
  }
  if (!(RELATED_PARTY_LETTERS as readonly string[]).includes(f.relatedParty))
    throw new ValidationError(
      `"${f.relatedParty}" isn't a relationship under Decree 255/2026 Art. 5(2).`
    );
  for (const [i, letter] of also.entries()) {
    if (!(RELATED_PARTY_CHOICES as readonly string[]).includes(letter))
      throw new ValidationError(
        `Other relationships: "${letter}" isn't a relationship under Decree 255/2026 Art. 5(2).`
      );
    const shown = letterOf(letter as RelatedPartyLetter);
    if (letter === f.relatedParty)
      throw new ValidationError(
        `Other relationships: (${shown}) is already the main relationship. Leave it out of the others.`
      );
    if (also.indexOf(letter) !== i)
      throw new ValidationError(
        `Other relationships: (${shown}) is given twice. Give it once.`
      );
  }
  if (since && until && until < since)
    throw new ValidationError(
      `Related until (${until}) is before Related since (${since}). Correct one of them, or clear Related until.`
    );
}

/** Whether the dates (empty: no bound) share a day with from..to. */
export const relatedInPeriod = (
  p: { since: string | null; until: string | null },
  from: string,
  to: string
) => !(p.since && p.since > to) && !(p.until && p.until < from);

export interface RelatedPartyRow {
  party: string;
  taxId: string | null;
  relationship: RelatedPartyLetter;
  letter: string;
  relatedSince: string | null;
  relatedUntil: string | null;
  /**
   * Product/UX r181 Q3: the related days, under the party's name ("Related
   * from 2026-06-01", "Related until 2026-03-31", "Related 2026-01-15 –
   * 2026-09-30"); null when related throughout.
   */
  relatedDays: string | null;
  /** Before VAT; decimal strings in the company's currency. */
  salesTo: string;
  purchasesFrom: string;
  borrowedFrom: string;
  lentTo: string;
  /** The documents behind the figures, for a reader to tie out. */
  documents: { schemaName: string; name: string }[];
}

const INVOICE_KIND: Record<string, 'salesTo' | 'purchasesFrom'> = {
  [ModelNameEnum.SalesInvoice]: 'salesTo',
  [ModelNameEnum.PurchaseInvoice]: 'purchasesFrom',
};

/**
 * Each related party's recorded transactions from `fromDate` to `toDate`
 * (both inclusive): parties related on any day of the period, in name order.
 * Product/UX r181: "This company's amounts with each party, before VAT: what
 * it sold to it, bought from it, borrowed from it and lent to it." Each
 * figure ties to the party's ledger rows on related days.
 */
export async function relatedPartySummary(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<RelatedPartyRow[]> {
  const parties = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name', 'taxId', 'relatedParty', 'relatedSince', 'relatedUntil'],
    filters: { relatedParty: ['not in', ['']] },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  const related = new Map<
    string,
    { row: RelatedPartyRow; since: string; until: string; acc: Acc }
  >();
  for (const p of parties) {
    if (!p.relatedParty) continue;
    const since = day(p.relatedSince);
    const until = day(p.relatedUntil);
    if (!relatedInPeriod({ since, until }, fromDate, toDate)) continue;
    const letter = String(p.relatedParty) as RelatedPartyLetter;
    related.set(String(p.name), {
      since: since && since > fromDate ? since : fromDate,
      until: until && until < toDate ? until : toDate,
      acc: {
        salesTo: fyo.pesa(0),
        purchasesFrom: fyo.pesa(0),
        borrowedFrom: fyo.pesa(0),
        lentTo: fyo.pesa(0),
      },
      row: {
        party: String(p.name),
        taxId: (p.taxId as string) || null,
        relationship: letter,
        letter: letterOf(letter),
        relatedSince: since || null,
        relatedUntil: until || null,
        relatedDays:
          since && until
            ? `Related ${since} – ${until}`
            : since
            ? `Related from ${since}`
            : until
            ? `Related until ${until}`
            : null,
        salesTo: '0.00',
        purchasesFrom: '0.00',
        borrowedFrom: '0.00',
        lentTo: '0.00',
        documents: [],
      },
    });
  }
  if (!related.size) return [];

  const accounts = new Map<string, { type: string; number: string }>();
  for (const a of (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'accountNumber'],
  })) as Record<string, unknown>[])
    accounts.set(String(a.name), {
      type: String(a.accountType ?? ''),
      number: String(a.accountNumber ?? ''),
    });

  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'date',
      'party',
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false },
  })) as Record<string, unknown>[];

  // verify r181 S3-1 (core2 r184): an opening entry's 341/128 line is a
  // balance carried in, not a loan made in the year.
  const opening = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: 'Opening Entry' },
      })) as Record<string, unknown>[]
    ).map((j) => String(j.name))
  );

  // An invoice's tax rows carry no party: gather them by document first.
  const taxOf = new Map<string, ReturnType<Fyo['pesa']>>();
  for (const r of rows) {
    if (!INVOICE_KIND[String(r.referenceType)]) continue;
    if (accounts.get(String(r.account))?.type !== 'Tax') continue;
    const key = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    const net = fyo.pesa(r.debit as string).sub(r.credit as string);
    taxOf.set(key, (taxOf.get(key) ?? fyo.pesa(0)).add(net));
  }

  for (const r of rows) {
    const rel = related.get(String(r.party ?? ''));
    if (!rel) continue;
    const date = day(r.date);
    if (date < rel.since || date > rel.until) continue;
    const type = String(r.referenceType);
    const name = String(r.referenceName);
    const debit = fyo.pesa(r.debit as string);
    const credit = fyo.pesa(r.credit as string);
    const kind = INVOICE_KIND[type];
    const number = accounts.get(String(r.account))?.number ?? '';
    let counted = false;
    const accountType = accounts.get(String(r.account))?.type ?? '';
    if (kind) {
      // Every row of an invoice carries its party: count its receivable
      // (or payable) row only.
      if (accountType !== 'Receivable' && accountType !== 'Payable') continue;
      const tax = taxOf.get(`${type}\u0000${name}`) ?? fyo.pesa(0);
      // Sales: the receivable debit less output VAT (a tax credit, so its
      // net is negative). Purchases: the payable credit less input VAT.
      const amount =
        kind === 'salesTo'
          ? debit.sub(credit).add(tax)
          : credit.sub(debit).sub(tax);
      rel.acc[kind] = rel.acc[kind].add(amount);
      counted = true;
    } else if (type === ModelNameEnum.JournalEntry && opening.has(name)) {
      continue;
    } else if (number.startsWith('341') && credit.gt(0)) {
      rel.acc.borrowedFrom = rel.acc.borrowedFrom.add(credit);
      counted = true;
    } else if (number.startsWith('128') && debit.gt(0)) {
      rel.acc.lentTo = rel.acc.lentTo.add(debit);
      counted = true;
    }
    if (
      counted &&
      !rel.row.documents.some((d) => d.schemaName === type && d.name === name)
    )
      rel.row.documents.push({ schemaName: type, name });
  }

  return [...related.values()].map(({ row, acc }) => ({
    ...row,
    salesTo: acc.salesTo.round(2),
    purchasesFrom: acc.purchasesFrom.round(2),
    borrowedFrom: acc.borrowedFrom.round(2),
    lentTo: acc.lentTo.round(2),
  }));
}

interface Acc {
  salesTo: ReturnType<Fyo['pesa']>;
  purchasesFrom: ReturnType<Fyo['pesa']>;
  borrowedFrom: ReturnType<Fyo['pesa']>;
  lentTo: ReturnType<Fyo['pesa']>;
}
