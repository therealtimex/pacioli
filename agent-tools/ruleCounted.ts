/**
 * Issue 359: what the approval rules count of a document, and which kinds of
 * document a rule covers (agent-tools/ruleJudgement.ts says why it is counted
 * so).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { RuleKind } from './approvalRuleShape';
import type { ApprovalAction, ApprovalRecord } from './approvals';
import { documentContentOf } from './approvals';
import { formatUnits, parseUnits, ZERO } from './decimal';
import type { PostingLine } from './postingPreview';
import type { Moved } from './ruleMoney';
import { movedFor, movesFor, paymentWay } from './ruleMoney';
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

/** Can't be counted, so above every limit, as `together` counts it. */
export const UNKNOWN = [{ debit: '?' }] as unknown as PostingLine[];

/** A stored request, as it was asked for. */
export const judgedApproval = (a: ApprovalRecord): Judged => ({
  schemaName: a.schemaName,
  name: a.name,
  action: a.action,
  content: a.snapshot,
  posting: () => a.posting ?? UNKNOWN,
  asked: { at: a.requestedAt ?? '', id: a.id },
});

export const INVOICES: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

export const typeOf = (paymentType: unknown) =>
  String(paymentType).toLowerCase();

/** Issue 375: an invoice that is a credit or debit note, as `covers` reads it. */
export const RETURN = 'return';

/**
 * What `covers` is told of a document besides its kind: a payment's way
 * (pay, receive) or a note's `return`; nothing for the rest.
 */
export const wayOf = (content: Record<string, unknown>) =>
  content.paymentType
    ? typeOf(content.paymentType)
    : content.isReturn
    ? RETURN
    : '';
/**
 * Whether a kind covers a document. `moved`: what a journal entry moves on
 * bank and cash accounts (ruleMoney.ts, issue 375); a payment kind covers
 * the entry when it moves money its way.
 */
export const covers = (
  k: RuleKind,
  d: Pick<Judged, 'schemaName' | 'action'>,
  paymentType: unknown,
  moved: Moved | null = null
) =>
  (k.action === d.action &&
    (k.schemaName === d.schemaName ||
      // `any` is of what posts: never a budget's or an order's confirm.
      (k.schemaName === 'any' && d.action !== 'confirm')) &&
    (!k.paymentType ||
      // Neither in nor out: covered by both.
      !['pay', 'receive'].includes(typeOf(paymentType)) ||
      k.paymentType === typeOf(paymentType)) &&
    // Issue 375: a note's kind covers notes only.
    (!k.isReturn || typeOf(paymentType) === RETURN)) ||
  (moved !== null && movesMoney(d) && movesFor(k, moved));

/** Issue 375: the documents a payment kind covers by their money. */
export const movesMoney = (d: Pick<Judged, 'schemaName' | 'action'>) =>
  MONEY_MOVERS.includes(d.schemaName) && d.action === 'submit';

/** The only documents that ever post to a bank or cash account (the census). */
export const MONEY_MOVERS: readonly string[] = [
  ModelNameEnum.JournalEntry,
  ModelNameEnum.Payment,
];

/**
 * What one kind counts of a document: by its own kind as before, by the
 * money it moves (issue 375), and the larger of the two when both cover it.
 * Null when the kind doesn't cover it.
 */
export function countedUnder(
  k: RuleKind,
  d: Pick<Judged, 'schemaName' | 'action'>,
  paymentType: unknown,
  own: Counted,
  moved: Moved | null
): Counted | null {
  const byKind = covers(k, d, paymentType);
  if (!moved || !movesMoney(d) || !movesFor(k, moved))
    return byKind ? own : null;
  const units = movedFor(k, moved);
  const inward =
    paymentWay(k) === 'in' ||
    (paymentWay(k) === 'both' &&
      moved.out !== null &&
      (moved.in === null || moved.in > moved.out));
  const money: Counted = {
    what: inward ? 'moneyIn' : 'moneyOut',
    amount: units === null ? null : formatUnits(units),
    ...(!inward && moved.beyond
      ? { why: 'MORE_THAN_HELD' as const, beyond: moved.beyond }
      : moved.why?.[inward ? 'in' : 'out']),
  };
  return byKind ? largestCounted([own, money])! : money;
}

/** -1, 0 or 1; an amount that can't be read is the largest. */
function compare(a: string | null, b: string | null): number {
  const ua = a === null ? null : parseUnits(a);
  const ub = b === null ? null : parseUnits(b);
  if (ua === null || ub === null)
    return ua === null && ub === null ? 0 : ua === null ? 1 : -1;
  return ua === ub ? 0 : ua > ub ? 1 : -1;
}

/** The largest of several counts (the first of equal ones), or null. */
export function largestCounted(all: readonly Counted[]): Counted | null {
  let best: Counted | null = null;
  for (const c of all)
    if (!best || compare(c.amount, best.amount) > 0) best = c;
  return best;
}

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
