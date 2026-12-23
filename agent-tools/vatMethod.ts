/**
 * Pacioli (issue 287, part 2b): the VAT method of a Vietnamese company that
 * isn't a micro-enterprise, a household business or a landlord. What it means
 * and which row holds on a day: models/vatMethod.ts.
 *
 * - **The owner saves it,** an approver action (POST /api/approvals/settings
 *   `vatMethod`), recorded as `set_vat_method`. No agent tool sets it: an
 *   agent reads it with `get_purchase_vat_check`, and asks the owner.
 * - **From the first of a month, or the start of the books:** a method starts
 *   with a tax period (Decree 181/2025, Art. 23(10)).
 * - **Nothing posted changes.** A purchase recorded from then on follows it,
 *   by its own invoice's date.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { booksFromDay } from 'models/microTaxGroup';
import {
  organizationTypeOn,
  pendingOrganizationType,
} from 'models/organizationType';
import {
  VAT_METHOD,
  VAT_METHODS,
  vatMethodMissing,
  vatMethodOn,
  VatMethodRow,
  VatMethodValue,
} from 'models/vatMethod';
import { AgentToolError, fieldError } from './errors';
import {
  InputVatChange,
  inputVatChange,
  vatMethodPreview,
} from './purchaseVatCheck';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was changed.';

/** What an agent says while nothing is saved. */
export const VAT_METHOD_MISSING =
  "Pacioli doesn't know whether this company deducts the VAT on its purchases, and posts them as if it does. Ask the owner to choose the VAT method in Settings, under Tax (page /settings?focus=vat-method): their last VAT return shows it (form 01/GTGT is deduction, 04/GTGT is direct). On the direct method, that VAT belongs in the cost, and leaving it out can make the income tax too high. Only the owner saves it.";

/**
 * One line for the reports whose figures rest on the method: said while it
 * isn't saved for some of their days, and gone after. No figure changes.
 * `before`: one is saved from that day of the period, not for the days before.
 */
export async function vatMethodNotSaved(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ vatMethodNotSaved?: { message: string; before?: string } }> {
  const missing = await vatMethodMissing(fyo, fromDate, toDate);
  if (!missing) return {};
  const { before } = missing;
  if (!before) return { vatMethodNotSaved: { message: VAT_METHOD_MISSING } };
  return {
    vatMethodNotSaved: {
      message: `The VAT method isn't saved for the days before ${before}, and purchases dated then are posted as if their VAT is deducted. Ask the owner which method the company was on then: they save it in Settings, under Tax (page /settings?focus=vat-method), from the day it began. Only the owner saves it.`,
      before,
    },
  };
}

/** The first day a method may be saved from. */
async function earliestFrom(fyo: Fyo, stretchFrom: string | null) {
  const books = await booksFromDay(fyo);
  return stretchFrom !== null && stretchFrom > books ? stretchFrom : books;
}

/** The method and day as they can be saved, or the refusal that says why not. */
async function checked(
  fyo: Fyo,
  input: { method: string; effectiveFrom: string }
) {
  const { effectiveFrom } = input;
  const on = await vatMethodOn(fyo, effectiveFrom);
  if (!on.asks) {
    const type = await organizationTypeOn(fyo, effectiveFrom);
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The VAT method is saved for a Vietnamese company whose type or tax group doesn't decide it (organizationType on ${effectiveFrom}: ${
        type ?? 'none'
      }). ${NOTHING}`,
      { reason: 'VAT_METHOD_NOT_HERE', organizationType: type }
    );
  }
  if (!(VAT_METHODS as readonly string[]).includes(input.method))
    throw fieldError(
      'vatMethod.method',
      `"${input.method}" is not a VAT method (${VAT_METHODS.join(
        ', '
      )}). ${NOTHING}`
    );
  const earliest = await earliestFrom(fyo, on.stretchFrom);
  if (effectiveFrom < earliest)
    throw fieldError(
      'vatMethod.effectiveFrom',
      `The VAT method can be saved from ${earliest}, the start of the books${
        earliest === on.stretchFrom ? ' as this type of company' : ''
      }. ${NOTHING}`,
      'VALIDATION_ERROR',
      { earliestFrom: earliest }
    );
  if (effectiveFrom !== earliest && !effectiveFrom.endsWith('-01'))
    throw fieldError(
      'vatMethod.effectiveFrom',
      `A VAT method starts with a tax period: choose the first day of a month. ${NOTHING}`,
      'VALIDATION_ERROR',
      { earliestFrom: earliest }
    );
  return { method: input.method as VatMethodValue, inForce: on.inForce };
}

export async function setVatMethod(
  fyo: Fyo,
  input: {
    method: string;
    effectiveFrom: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  method: VatMethodValue;
  effectiveFrom: string;
  changed: boolean;
  actionId: string | null;
}> {
  const { effectiveFrom } = input;
  const { method, inForce } = await checked(fyo, input);
  if (inForce?.method === method && inForce.effectiveFrom === effectiveFrom)
    return { method, effectiveFrom, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_vat_method',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        method,
        effectiveFrom,
        before: inForce
          ? { method: inForce.method, effectiveFrom: inForce.effectiveFrom }
          : null,
      },
    });
    await fyo.doc
      .getNewDoc(VAT_METHOD, {
        method,
        effectiveFrom,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return { method, effectiveFrom, changed: true, actionId };
}

/**
 * The settings' answer: today's method, or from the day a change of type that
 * is waiting makes the company one that is asked. Nothing for any other.
 */
export async function vatMethodSettings(
  fyo: Fyo,
  today: string
): Promise<{
  vatMethod?: {
    asOf: string;
    earliestFrom: string;
    method: VatMethodValue | null;
    effectiveFrom: string | null;
    missing?: string;
    history: VatMethodRow[];
  };
  inputVatChange?: InputVatChange;
}> {
  const waiting = await pendingOrganizationType(fyo, today);
  let on = await vatMethodOn(fyo, today);
  if (!on.asks && waiting) on = await vatMethodOn(fyo, waiting.effectiveFrom);
  // For a tax group as well: what follows from the last stop or start.
  const last = await inputVatChange(fyo, today);
  const change = Object.keys(last).length ? { inputVatChange: last } : {};
  if (!on.asks) return change;
  return {
    vatMethod: {
      asOf: on.asOf,
      earliestFrom: await earliestFrom(fyo, on.stretchFrom),
      method: on.inForce?.method ?? null,
      effectiveFrom: on.inForce?.effectiveFrom ?? null,
      ...(on.inForce ? {} : { missing: VAT_METHOD_MISSING }),
      history: on.history,
    },
    ...change,
  };
}

/** What saving a proposed method would change; only when the query has one. */
export async function vatMethodPreviewOf(
  fyo: Fyo,
  query: Record<string, string | undefined> | null | undefined,
  today: string
) {
  const { vatMethod: method, vatMethodFrom: effectiveFrom } = query ?? {};
  if (!method || !effectiveFrom) return {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom))
    throw fieldError(
      'vatMethod.effectiveFrom',
      `"${effectiveFrom}" is not a day (YYYY-MM-DD). ${NOTHING}`
    );
  const input = await checked(fyo, { method, effectiveFrom });
  return {
    vatMethodPreview: await vatMethodPreview(
      fyo,
      input.method,
      effectiveFrom,
      today
    ),
  };
}
