/**
 * Issue 359: what the approval rules count of a document, and which kinds of
 * document a rule covers (agent-tools/ruleJudgement.ts says why it is counted
 * so).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { RuleKind } from './approvalRuleShape';
import type { ApprovalAction } from './approvals';
import { documentContentOf } from './approvals';
import { formatUnits, parseUnits, ZERO } from './decimal';
import type { PostingLine } from './postingPreview';
import type { Counted } from './viewTypes';

/** When an approval was asked for; two of one moment stand by their ids. */
export interface Asked {
  at: string;
  id: string;
}

/** A document as it is asked for, decided or posted. */
export interface Judged {
  schemaName: string;
  name: string;
  action: ApprovalAction;
  /** Its approval content (`approvalContent`). */
  content: Record<string, unknown>;
  /** What it posts; read only if a rule's amount needs it. */
  posting: () => Promise<PostingLine[]> | PostingLine[];
  /** The request it is judged for; null while it is only being asked for. */
  asked: Asked | null;
}

export const INVOICES: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

export const typeOf = (paymentType: unknown) =>
  String(paymentType).toLowerCase();
export const covers = (
  k: RuleKind,
  d: Pick<Judged, 'schemaName' | 'action'>,
  paymentType: unknown
) =>
  k.action === d.action &&
  (k.schemaName === d.schemaName ||
    // `any` is of what posts: never a budget's or an order's confirm.
    (k.schemaName === 'any' && d.action !== 'confirm')) &&
  (!k.paymentType ||
    // Neither in nor out: covered by both.
    !['pay', 'receive'].includes(typeOf(paymentType)) ||
    k.paymentType === typeOf(paymentType));

/** Money as text, without its sign. */
export const positive = (v: unknown) => {
  const units = typeof v === 'string' ? parseUnits(v) : null;
  return units === null ? null : formatUnits(units < ZERO ? -units : units);
};

export const debitsOf = (rows: { debit: unknown }[]) => {
  let sum = ZERO;
  for (const { debit } of rows) {
    const units = parseUnits(debit ?? '0');
    if (units === null) return null;
    sum += units;
  }
  return formatUnits(sum);
};

/** The debit rows a posted document wrote. */
async function postedDebits(fyo: Fyo, d: Judged): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'reverts'],
    filters: { referenceType: d.schemaName, referenceName: d.name },
  })) as { debit: unknown; reverts: unknown }[];
  return debitsOf(rows.filter((r) => !r.reverts));
}

export async function countedOf(fyo: Fyo, d: Judged): Promise<Counted> {
  const content = documentContentOf(d.content);
  if (d.action === 'confirm')
    return { what: 'orderTotal', amount: positive(content.companyTotal) };
  if (INVOICES.includes(d.schemaName))
    return { what: 'total', amount: positive(content.baseGrandTotal) };
  if (d.schemaName === ModelNameEnum.Payment)
    return { what: 'payment', amount: positive(content.amount) };
  return {
    what: 'debits',
    amount:
      d.action === 'cancel'
        ? await postedDebits(fyo, d)
        : debitsOf(await d.posting()),
  };
}
