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
  /** v3: the whole value in return, across the years it is paid in. */
  valueInReturnTotal?: string;
  /**
   * 91b (Product/UX v2 S4 3): the latest letter that listed this gift at
   * another amount or value, when none covers it as it is now.
   */
  madeFor?: { acknowledgment: string; amount: string } | null;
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
  }[];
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
  lastAcknowledgment: { name: string; date: string } | null;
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
    entries?: { schemaName: string; name: string; date: string; amount: string }[];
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
  inKindNotChecked: DonorCheckItem[];
  ok: boolean;
}

export interface DonorLetterOut {
  fileName: string;
  pdfBase64: string;
  sha256: string;
  acknowledgment: string;
}

/** The year in the address, or this year: four digits only. */
export function donorYear(raw: unknown, today: string): string {
  return typeof raw === 'string' && /^\d{4}$/.test(raw.trim())
    ? raw.trim()
    : today.slice(0, 4);
}

/** A donor still owing a letter: any of its contributions in the check. */
export function needsLetter(check: DonorCheck | null, party: string): boolean {
  if (!check) return false;
  return [...check.missingAcknowledgments, ...check.missingDisclosures].some(
    (x) => x.party === party
  );
}

/** A value the form may send: a decimal of 0 or more, at most 2 places. */
export const validValue = (v: string) => /^\d+(\.\d{1,2})?$/.test(v.trim());
