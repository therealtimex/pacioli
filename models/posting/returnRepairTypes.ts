/**
 * Pacioli (Spike 03 / WP1.2): types of the return-posting repair, shared by
 * models/posting/returnRepair.ts (planning) and
 * backend/patches/repairReturnPostings.ts (writing). No model imports here:
 * the backend is bundled into the Electron main process without the models.
 */
import { ModelNameEnum } from '../types';

/** Return types whose ledger rows the repair may rewrite. */
export const RETURN_REPAIR_SCHEMAS: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
];

export type LedgerRow = Record<string, unknown> & {
  name: string;
  account: string;
  debit: string;
  credit: string;
  reverted: unknown;
  reverts?: string | null;
};

export type LedgerChange =
  | {
      kind: 'LedgerEntryChanged';
      referenceType: string;
      referenceName: string;
      before: LedgerRow;
      after: LedgerRow;
    }
  | {
      kind: 'LedgerEntryAdded';
      referenceType: string;
      referenceName: string;
      after: LedgerRow;
    }
  | {
      kind: 'LedgerEntryRemoved';
      referenceType: string;
      referenceName: string;
      before: LedgerRow;
    };

export interface OutstandingChange {
  schemaName: string;
  name: string;
  before: string;
  after: string;
}

/** Issue 413: a note's total, put right (see models/posting/noteTotal.ts). */
export interface TotalChange {
  schemaName: string;
  name: string;
  account: string;
  before: { grandTotal: string; baseGrandTotal: string };
  after: { grandTotal: string; baseGrandTotal: string };
}

export interface RepairedDocument {
  schemaName: string;
  name: string;
  cancelled: boolean;
}

export interface ReturnRepairPlan {
  repaired: RepairedDocument[];
  totals: TotalChange[];
  ledger: LedgerChange[];
  outstanding: OutstandingChange[];
  notRepaired: { schemaName: string; name: string; reason: string }[];
}

export function isEmptyPlan(plan: ReturnRepairPlan): boolean {
  return (
    !plan.ledger.length && !plan.outstanding.length && !plan.notRepaired.length
  );
}
