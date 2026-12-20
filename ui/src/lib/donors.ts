/**
 * #91 (preview): the Donors page's shapes and helpers. The view
 * (`/api/view/donors`, `/api/view/donor-check`) is get_donor_contributions
 * and get_donor_acknowledgment_check; the two writes are the approver's
 * POSTs (`/api/approvals/contribution-value`, `/api/approvals/donor-letter`),
 * which post nothing and touch no approval. No Vue here.
 */

export interface DonorLine {
  row: string;
  account: string;
  amount: string;
  value: string;
  description: string | null;
}

export interface DonorContribution {
  schemaName: string;
  name: string;
  date: string;
  kind: 'Cash' | 'In-kind';
  amount: string;
  valueInReturn: string;
  description: string | null;
  deductible: string;
  quidProQuo: boolean;
  lines: DonorLine[];
  acknowledged: boolean;
  acknowledgment: string | null;
  /** v2: credit notes against this gift, netted into amount. */
  returns?: DonorReturn[];
  /** v2 addendum: a gift by invoice counts only for what was paid. */
  invoiceDate?: string | null;
  invoiced?: string;
  pledged?: string;
  /** Issue 219: how much of `amount` was written off, not paid in. */
  writtenOff?: string;
  /** issue 220: known amount excludes unknown and forgiven settlements. */
  unresolved?: string;
  settlementReviews?: DonorSettlementReview[];
  /** v3: the whole value in return, across the years it is paid in. */
  valueInReturnTotal?: string;
  /**
   * 91b (Product/UX v2 S4 3): the latest letter that listed this gift at
   * another amount or value, when none covers it as it is now.
   */
  madeFor?: { acknowledgment: string; amount: string } | null;
}

export interface DonorSettlementReview {
  sourceType: 'Payment' | 'JournalEntry';
  sourceName: string;
  date: string;
  sourceRow: string;
  invoice: string;
  /** The allocated amount for this gift, not the whole settlement. */
  amount: string;
  purpose: 'processor_fee' | 'forgiven' | 'unknown';
  evidence: string | null;
  setBy: string | null;
  setAt: string | null;
}

export interface DonorReturn {
  schemaName: string;
  name: string;
  date: string;
  amount: string;
}

export interface Donor {
  party: string;
  contributions: DonorContribution[];
  inKind: (DonorContribution & { note: string })[];
  /** v2: refunds not tied to one gift (inLetter false), and gifts
   *  returned in full by credit notes against them. */
  adjustments: {
    schemaName: string;
    name: string;
    date: string;
    kind: string;
    amount: string;
    inLetter: false;
    returnedInFull: boolean;
    returns?: DonorReturn[];
    /** 91b v2: a credit note in a later year than its gift. */
    laterYear?: { gift: string; giftYear: number; creditNotes: DonorReturn[] };
  }[];
  /** 91b v3: the letter's totals (the contributions, no adjustments). */
  letter?: { total: string; valueInReturn: string; deductible: string };
  total: string;
  valueInReturn: string;
  deductible: string;
  /** v2 addendum: invoiced but not yet paid at the year's end. */
  pledged?: string;
  pledges?: {
    schemaName: string;
    name: string;
    date: string;
    kind: string;
    invoiced: string;
    pledged: string;
  }[];
  /** 91b v2: total, what the letter said was received. */
  lastAcknowledgment: { name: string; date: string; total?: string } | null;
}

export interface DonorsView {
  year: number;
  currency: string;
  status: 'preview';
  contributionAccounts: { account: string; kind: string }[];
  donors: Donor[];
  unattributed: {
    count: number;
    total: string;
    note: string;
    /** 91b (Product/UX S3 6): the entries, to open and correct. */
    entries?: {
      schemaName: string;
      name: string;
      date: string;
      amount: string;
    }[];
  };
  /** 91b (Product/UX S3 8): what the letter needs and the company lacks. */
  letterMissing?: ('address' | 'ein')[];
  note: string;
}

export interface DonorCheckItem {
  party: string;
  schemaName: string;
  name: string;
  date: string;
  amount: string;
  valueInReturn: string;
  reason: string;
}

export interface DonorCheck {
  year: number;
  currency: string;
  thresholds: { acknowledgment: string; disclosure: string };
  missingAcknowledgments: DonorCheckItem[];
  missingDisclosures: DonorCheckItem[];
  /** Issue 219: a letter made lists it at another amount or value. */
  lettersToCorrect?: (DonorCheckItem & {
    letter: string;
    letterAmount: string;
    letterValueInReturn: string;
    /** Fully forgiven after an earlier letter: correction is manual. */
    manualCorrection?: boolean;
  })[];
  unresolvedSettlements?: {
    party: string;
    gift: string;
    date: string;
    sourceType: 'Payment' | 'JournalEntry';
    settlement: string;
    sourceRow: string;
    amount: string;
  }[];
  inKindNotChecked: DonorCheckItem[];
  ok: boolean;
}

export interface DonorLetterOut {
  fileName: string;
  pdfBase64: string;
  sha256: string;
  acknowledgment: string;
}

/**
 * 91b (Product/UX S3 4): Donors is a US company's page (IRS Publication
 * 1771), as the GST register is India's.
 */
export const isUs = (country: string | null | undefined) =>
  country === 'United States';

/**
 * 91b (Product/UX S4 1): the check's rows, one per contribution: a letter,
 * a disclosure, or a letter with a disclosure.
 */
export function checkRows(check: DonorCheck | null): (DonorCheckItem & {
  what: 'ack' | 'disclosure' | 'ack-disclosure' | 'correct' | 'manual';
  letterAmount?: string;
  letter?: string;
})[] {
  if (!check) return [];
  const key = (x: DonorCheckItem) => `${x.schemaName}\u0000${x.name}`;
  const disclosures = new Map(check.missingDisclosures.map((x) => [key(x), x]));
  // Issue 219 (Product/UX S2): a letter to correct, whatever the amount;
  // its new letter carries the acknowledgment and the disclosure too.
  const correct = new Map(
    (check.lettersToCorrect ?? []).map((x) => [key(x), x])
  );
  const out: (DonorCheckItem & {
    what: 'ack' | 'disclosure' | 'ack-disclosure' | 'correct' | 'manual';
    letterAmount?: string;
    letter?: string;
  })[] = check.missingAcknowledgments
    .filter((x) => !correct.has(key(x)))
    .map((x) => ({
      ...x,
      what: disclosures.has(key(x)) ? 'ack-disclosure' : 'ack',
    }));
  const acks = new Set(check.missingAcknowledgments.map(key));
  for (const x of check.missingDisclosures)
    if (!acks.has(key(x)) && !correct.has(key(x)))
      out.push({ ...x, what: 'disclosure' });
  for (const x of correct.values())
    out.push({ ...x, what: x.manualCorrection ? 'manual' : 'correct', letterAmount: x.letterAmount });
  // Product/UX (issue 219, S4): by donor, as the cards are; a donor's own
  // rows keep their order. The same order as the cards (code points).
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) =>
      a.x.party < b.x.party ? -1 : a.x.party > b.x.party ? 1 : a.i - b.i
    )
    .map(({ x }) => x);
}

/** 91b (Product/UX S4 5): a value in return above its line's amount. */
export const overGift = (value: string, amount: string) =>
  validValue(value) && Number(value) > Number(amount);

/** The year in the address, or this year: four digits only. */
export function donorYear(raw: unknown, today: string): string {
  return typeof raw === 'string' && /^\d{4}$/.test(raw.trim())
    ? raw.trim()
    : today.slice(0, 4);
}

/** A donor still owing a letter: any of its contributions in the check. */
export function needsLetter(check: DonorCheck | null, party: string): boolean {
  if (!check) return false;
  return [
    ...check.missingAcknowledgments,
    ...check.missingDisclosures,
    ...(check.lettersToCorrect ?? []),
  ].some((x) => x.party === party);
}

/** Issue 219: a donor with a letter made that no longer matches. */
export const letterToCorrect = (check: DonorCheck | null, party: string) =>
  !!check?.lettersToCorrect?.some((x) => x.party === party);

/** A value the form may send: a decimal of 0 or more, at most 2 places. */
export const validValue = (v: string) => /^\d+(\.\d{1,2})?$/.test(v.trim());
