/**
 * Issue 290: the owner corrects the points of a posted sale in another
 * currency that a version up to 0.4.43 counted on its own amount
 * (POST /api/approvals/loyalty-points-correction). The owner's key, as a
 * Human: not a Delegate, a named approver, a cashier or the agent.
 *
 * - No number to type: only to the program's rule, less the points posted
 *   sales have used. `points` is the number the owner was shown; when it is
 *   another one by now, nothing is written.
 * - Points never post, so neither does this: point entries and one
 *   ApproverAction, in one transaction.
 */
import type { Fyo } from 'fyo';
import { correctForeignSale } from 'models/baseModels/LoyaltyProgram/foreignSalePoints';
import { withDbTransaction } from 'models/dbTransaction';
import { AgentToolError } from './errors';
import { assertDeciderName, recordApproverAction } from './selfApproval';

export const CORRECT_LOYALTY_POINTS = 'correct_loyalty_points';

export interface LoyaltyCorrectionInput {
  sale: string;
  points: number;
  /** For a sale that earned none: the owner says its currency was why. */
  currencyWasWhy?: boolean;
  reason: string;
  approverId: string;
  approverKind: 'human' | 'delegate';
}

const refuse = (
  code: ConstructorParameters<typeof AgentToolError>[0],
  message: string,
  details: Record<string, unknown>
): never => {
  throw new AgentToolError(code, `${message} Nothing was changed.`, details);
};

export async function correctLoyaltyPoints(
  fyo: Fyo,
  input: LoyaltyCorrectionInput
) {
  if (input.approverKind === 'delegate')
    refuse(
      'OWNER_ONLY',
      "Only the owner corrects a customer's points, with the owner's approver key as a Human; a Delegate can't.",
      { field: 'approverKind', route: 'loyalty-points-correction' }
    );
  await assertDeciderName(fyo, 'owner', input);
  const reason = input.reason.trim();
  if (!reason)
    refuse('VALIDATION_ERROR', 'reason: say why.', {
      field: 'reason',
      issues: [{ field: 'reason', message: 'must not be empty' }],
    });
  return await withDbTransaction(fyo, async () => {
    const done = await correctForeignSale(fyo, input.sale, input.points);
    if (!done)
      return refuse(
        'CONFLICT',
        `The points of ${input.sale} aren't as shown any more, or there is nothing to correct. Read the customer's points again.`,
        { field: 'points', reason: 'POINTS_CHANGED', sale: input.sale }
      );
    if (done.earnedNone && !input.currencyWasWhy)
      refuse(
        'VALIDATION_ERROR',
        `${input.sale} earned no points, maybe for another reason than its currency, such as the program being off then. Confirm first that its currency was why.`,
        {
          field: 'currencyWasWhy',
          reason: 'CONFIRM_WHY',
          issues: [{ field: 'currencyWasWhy', message: 'must be true' }],
        }
      );
    const { points, entries } = done.correction;
    const of = entries.map(({ invoice, points }) => ({ invoice, points }));
    const detail = {
      party: done.party,
      sale: done.sale,
      points,
      entries,
      before: done.points,
      used: done.used.points,
      ...(done.earnedNone ? { currencyWasWhy: true } : {}),
    };
    const actionId = await recordApproverAction(
      fyo,
      {
        action: CORRECT_LOYALTY_POINTS,
        approverId: input.approverId,
        approverKind: input.approverKind,
        reason,
        detail,
      },
      undefined,
      // An entry's name is a new one each time it is written.
      { ...detail, entries: of }
    );
    return {
      party: done.party,
      sale: done.sale,
      points,
      left: done.points + points,
      entries: of,
      actionId,
    };
  });
}

export interface PointsCorrection {
  sale: string;
  total: number;
  by: string;
  reason: string;
}

/** Per point entry of a correction (its name): which one it is part of. */
export async function pointsCorrectionsOf(
  fyo: Fyo,
  party: string
): Promise<Map<string, PointsCorrection>> {
  const rows = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['approverId', 'reason', 'detail'],
    filters: { action: CORRECT_LOYALTY_POINTS },
  })) as { approverId: string; reason: string; detail: string }[];
  const of = new Map<string, PointsCorrection>();
  for (const { approverId, reason, detail } of rows) {
    const d = JSON.parse(detail) as {
      party: string;
      sale: string;
      points: number;
      entries: { name: string }[];
    };
    if (d.party !== party) continue;
    for (const { name } of d.entries)
      of.set(name, { sale: d.sale, total: d.points, by: approverId, reason });
  }
  return of;
}
