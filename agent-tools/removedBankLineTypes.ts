/** Issue 497: on its own, as the page reads it too. */
export interface RemovedBankLine {
  name: string;
  account: string;
  date: string;
  amount: string;
  currency: string;
  foreignAmount: string | null;
  description: string | null;
  removedAt: string | null;
  removedBy: string;
  reason: string;
  auditRecord: string;
}
