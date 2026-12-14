/** Document-rate disclosure and a separate books-currency check (Refs #128). */
import type { TaxLedgerRow } from './pitReturn';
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
  fct?: { withheld: TaxLedgerRow[]; payments: TaxLedgerRow[]; stated: boolean };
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
