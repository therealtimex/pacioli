/**
 * Pacioli (#53, lead core-task r50/r52/r55): purchase order sign-off above
 * a threshold.
 *
 * - **The threshold** is `AccountingSettings.purchaseOrderApprovalAbove`, in
 *   the company currency. Nothing stored: never. A stored amount, 0
 *   included: a purchase order whose `companyTotal` is above it needs a
 *   Human's approval (action `confirm`) to be confirmed. So 0 means every
 *   purchase order with a positive total (lead r55 3). It is set on the
 *   approver surface only (lead r52 change A); clearing it deletes the
 *   stored value (a Single keeps its row on set(null)).
 * - **`companyTotal`**: the grand total at the order's own rate (r52 D1),
 *   signed in the approval's content (orderContent). A foreign purchase
 *   order needs a rate while a threshold is set (RATE_REQUIRED).
 * - **Sales orders** never need one (r52 D5).
 * - **Amending a confirmed purchase order** (r52 change B): one confirmed
 *   with an approval may only be reduced: quantities lowered, no new line,
 *   no rate raised, no tax changed, the rate it was signed at, and a
 *   `companyTotal` not above the approved one. One confirmed without may be
 *   amended up to the threshold. Anything else is AMEND_NEEDS_SIGNOFF; the
 *   way out is a second purchase order.
 *
 * The approval itself is the approval core's (agent-tools); the core asks
 * the registered gate (models/posting/gate.ts checkConfirmGate) and reads
 * the approved content of the approval its confirm used, named in the
 * OrderConfirmed audit record.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { ruleAsksSignOff } from 'models/posting/gate';
import { moneyString, orderCompanyTotal } from 'models/posting/postingContent';
import type { Money } from 'pesa';
import type { Order } from './Order';
import { OrderError } from './orderDocuments';

export const THRESHOLD_FIELD = 'purchaseOrderApprovalAbove';

/**
 * The sign-off threshold, or null when nothing is stored (never). Read
 * from the stored value, not the cached settings document.
 */
export async function signOffThreshold(fyo: Fyo): Promise<Money | null> {
  const rows = await fyo.db.getSingleValues({
    fieldname: THRESHOLD_FIELD,
    parent: ModelNameEnum.AccountingSettings,
  });
  const value = rows[0]?.value;
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return fyo.pesa(String(value));
}

export interface SignOffRequirement {
  /** Whether confirming it needs an approval now. */
  required: boolean;
  /** The threshold now, as a decimal string; null when none is set. */
  threshold: string | null;
  /** The order's grand total in the company currency; null without a rate. */
  companyTotal: string | null;
}

/**
 * Whether confirming `order` needs a sign-off, with the setting as it is
 * now (r52 D4). Throws RATE_REQUIRED for a foreign purchase order with no
 * rate while a threshold is set.
 */
export async function signOffRequirement(
  order: Order
): Promise<SignOffRequirement> {
  const companyTotal = orderCompanyTotal(order);
  if (order.schemaName !== ModelNameEnum.PurchaseOrder) {
    return { required: false, threshold: null, companyTotal };
  }
  const threshold = await signOffThreshold(order.fyo);
  if (!threshold) {
    return { required: false, threshold: null, companyTotal };
  }
  if (companyTotal === null) {
    const rateField =
      order.currency === 'VND' && order.companyCurrency !== 'VND'
        ? 'vndRate'
        : 'exchangeRate';
    throw new OrderError(
      'RATE_REQUIRED',
      order.fyo.t`Purchase order ${order.name!} is in ${
        order.currency ?? ''
      } and has no exchange rate: set the order's rate (${rateField}) so its total can be compared with the sign-off threshold (${moneyString(
        threshold
      )} ${order.companyCurrency}).`,
      rateField
    );
  }
  return {
    required: order.fyo.pesa(companyTotal).gt(threshold),
    threshold: moneyString(threshold),
    companyTotal,
  };
}

/** The approval the order's confirm used, from its OrderConfirmed record. */
export async function confirmApprovalOf(
  fyo: Fyo,
  order: Order
): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['note'],
    filters: {
      kind: 'OrderConfirmed',
      targetType: order.schemaName,
      targetName: order.name!,
    },
    orderBy: 'created',
    order: 'desc',
  })) as { note?: string }[];
  for (const row of rows) {
    try {
      const note = JSON.parse(row.note ?? '{}') as { approval?: unknown };
      if (typeof note.approval === 'string' && note.approval) {
        return note.approval;
      }
    } catch {
      continue;
    }
  }
  return null;
}

interface SignedLine {
  item: string | null;
  quantity: string | null;
  rate: string | null;
  tax?: string | null;
}

/** The content the approval signed: { action: 'confirm', document }. */
async function signedContentOf(
  fyo: Fyo,
  approval: string
): Promise<Record<string, unknown> | null> {
  const row = (
    (await fyo.db.getAllRaw('AgentApproval', {
      fields: ['snapshot'],
      filters: { name: approval },
    })) as { snapshot?: string }[]
  )[0];
  try {
    const snapshot = JSON.parse(row?.snapshot ?? 'null') as {
      document?: Record<string, unknown>;
    } | null;
    return snapshot?.document ?? null;
  } catch {
    return null;
  }
}

/**
 * Refuses (AMEND_NEEDS_SIGNOFF) a purchase order's amendment, applied to
 * `order` in memory (formulas run), that its sign-off doesn't cover (lead
 * r52 change B). `before` is each line's quantity, rate and tax as stored
 * before the amendment, by line name.
 */
export async function assertAmendCovered(
  order: Order,
  before: Map<string, { quantity: number; rate: Money; tax: string | null }>
): Promise<void> {
  if (order.schemaName !== ModelNameEnum.PurchaseOrder) {
    return;
  }
  const fyo = order.fyo;
  const total = orderCompanyTotal(order);
  const label = order.name!;
  const approval = await confirmApprovalOf(fyo, order);
  if (!approval) {
    // Issue 359: nor above what an approval rule lets through.
    if (await ruleAsksSignOff(order)) {
      throw new OrderError(
        'AMEND_NEEDS_SIGNOFF',
        fyo.t`Purchase order ${label} was confirmed without an approval; amended, the company's approval rules ask for one. Nothing was changed; order the rest on a second purchase order.`
      );
    }
    const threshold = await signOffThreshold(fyo);
    if (!threshold) {
      return;
    }
    if (total === null || fyo.pesa(total).gt(threshold)) {
      throw new OrderError(
        'AMEND_NEEDS_SIGNOFF',
        fyo.t`Purchase order ${label} was confirmed without a sign-off; amended, its total (${
          total ?? 'unknown: no rate'
        } ${
          order.companyCurrency
        }) would be above the sign-off threshold (${moneyString(
          threshold
        )}). Nothing was changed; order the rest on a second purchase order.`
      );
    }
    return;
  }

  const signed = await signedContentOf(fyo, approval);
  const approvedTotal = (signed?.companyTotal as string | null) ?? null;
  const changes: string[] = [];
  const signedLines = (signed?.items as SignedLine[] | undefined) ?? [];
  for (const line of order.items ?? []) {
    const was = line.name ? before.get(line.name) : undefined;
    if (!was) {
      changes.push(fyo.t`a new line (${line.item ?? ''})`);
      continue;
    }
    if ((line.quantity ?? 0) > was.quantity) {
      changes.push(
        fyo.t`${line.item ?? ''} quantity raised (${was.quantity} → ${
          line.quantity ?? 0
        })`
      );
    }
    if (line.rate && line.rate.gt(was.rate)) {
      changes.push(
        fyo.t`${line.item ?? ''} rate raised (${was.rate.store} → ${
          line.rate.store
        })`
      );
    }
    if ((line.tax || null) !== was.tax) {
      changes.push(
        fyo.t`${line.item ?? ''} tax changed (${was.tax ?? 'none'} → ${
          line.tax || 'none'
        })`
      );
    }
  }
  if (order.items && order.items.length < signedLines.length) {
    // Lines can't be removed (amendOrder); a shorter order isn't what was
    // signed either way, so name it.
    changes.push(fyo.t`lines removed`);
  }
  // A backstop (verifier-2 r37 note 2): amendOrder takes no rate and a
  // confirmed order refuses any other save (Order.validate), so the rate
  // can't change through it today. Kept so a future path that changes the
  // rate still meets the signed one.
  const signedRate = (signed?.exchangeRate as string | undefined) ?? null;
  const rateNow = order.exchangeRate ? String(order.exchangeRate) : null;
  if (signedRate !== rateNow) {
    changes.push(
      fyo.t`exchange rate ${signedRate ?? 'none'} → ${rateNow ?? 'none'}`
    );
  }
  if (
    approvedTotal === null ||
    total === null ||
    fyo.pesa(total).gt(fyo.pesa(approvedTotal))
  ) {
    changes.push(
      fyo.t`total ${total ?? 'unknown'} above the approved ${
        approvedTotal ?? 'unknown'
      } ${order.companyCurrency}`
    );
  }
  if (changes.length) {
    throw new OrderError(
      'AMEND_NEEDS_SIGNOFF',
      fyo.t`Purchase order ${label} was confirmed with sign-off ${approval}, which covers only reductions: ${changes.join(
        '; '
      )}. Approved total ${approvedTotal ?? 'unknown'}, amended total ${
        total ?? 'unknown'
      } ${
        order.companyCurrency
      }. Nothing was changed; order the extra on a second purchase order.`
    );
  }
}
