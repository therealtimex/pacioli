/**
 * issue 116 (task vn12): what the owner of a micro-enterprise is told from
 * its own books, as the server gives it: the entries no required book takes
 * (`micro-untaken`) and its size against Decree 80's limits (`micro-size`).
 */
export interface MicroUntakenEntry {
  date: string;
  referenceType: string;
  referenceName: string;
  accounts: string[];
  amount: string;
  party: string | null;
  optional: string[];
}
export interface MicroUntaken {
  fromDate: string;
  toDate: string;
  spans: { fromDate: string; toDate: string; group: number | null }[];
  total: number;
  byOptionalBook: { book: string; count: number }[];
  inNoBook: number;
  entries: MicroUntakenEntry[];
  nextOffset: number | null;
}

export interface MicroSizeFigures {
  fromDate: string;
  toDate: string;
  /** Null: no full year's revenue to judge by, capital alone. */
  revenue: string | null;
  capital: string;
  capitalAsOf: string;
  /** Over for every sector; false: for the one with the lower limits. */
  anySector: boolean;
}
export interface MicroSize {
  asOf: string;
  lastYear: MicroSizeFigures | null;
  thisYear: MicroSizeFigures | null;
  keepsUntil: string;
  changeFrom: string;
  limits: {
    sector: string;
    revenue: string;
    capital: string;
    headcount: number;
  }[];
}

/** Some day of the period has a tax group, so books to leave entries out of. */
export const hasGroupDays = (u: Pick<MicroUntaken, 'spans'>) =>
  u.spans.some((s) => s.group !== null);
/** Every day has one. */
export const allGroupDays = (u: Pick<MicroUntaken, 'spans'>) =>
  u.spans.every((s) => s.group !== null);

/** An account's number ("1121 - Tiền Việt Nam" → "1121"), else its name. */
export const accountNumberOf = (name: string) => /^\d+/.exec(name)?.[0] ?? name;

/** Over for every kind of business, by either year's figures. */
export const overAnySector = (s: Pick<MicroSize, 'lastYear' | 'thisYear'>) =>
  !!(s.lastYear?.anySector || s.thisYear?.anySector);

/**
 * Over for every line, and only by last year's capital: there was no full
 * year's revenue to judge by, so nothing may say the revenue is over.
 */
export const overByCapitalAlone = (
  s: Pick<MicroSize, 'lastYear' | 'thisYear'>
) =>
  !s.thisYear?.anySector &&
  !!s.lastYear?.anySector &&
  s.lastYear.revenue === null;
