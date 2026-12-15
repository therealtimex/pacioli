/** Document-rate disclosure and a separate books-currency check (issue 128). */
import type { TaxLedgerRow } from './pitReturn';
import type { FctPaymentCandidate } from './fctChoices';

export interface CitLedger {
  currency?: string;
  account: string;
  ties: boolean;
  opening: string;
  setAside: string;
  paidInYear: string;
  fctWithheld?: string;
  fctPaidInYear?: string;
  closing: string;
  entries: TaxLedgerRow[];
  payments: TaxLedgerRow[];
  differences: TaxLedgerRow[];
  fct?: {
    withheld: TaxLedgerRow[];
    payments: TaxLedgerRow[];
    stated: boolean;
    /** issue 128 (task fc1): the payments that could be one. */
    candidates?: FctPaymentCandidate[];
  };
}
export interface CitVndSource {
  asEntered: number;
  converted: number;
  documents: {
    referenceType: string;
    referenceName: string;
    date?: string;
    basis: string;
    rate: string;
    source: string | null;
    history: { rate: string; source: string }[];
  }[];
  excluded: {
    line?: string;
    schemaName: string;
    name: string;
    date: string;
    amount: string;
    kind: string;
  }[];
}
