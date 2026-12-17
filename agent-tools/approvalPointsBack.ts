/**
 * Issue 201: `pointsBack` on an approval's answer, beside what is signed: what
 * a return gives back in loyalty points (pointsBack.ts).
 *
 * The points and their value are the signed ones; the rest is read live, for
 * display only: not in contentHash, the snapshot, the posting or the
 * signature.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { documentContentOf } from './approvals';
import { moneyToString } from './money';
import { pointsBackOf } from './pointsBack';
import type { PointsBack } from './viewTypes';

/** `{ pointsBack }` for an approval's answer; nothing on any other. */
export async function withPointsBack(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    snapshot?: Record<string, unknown> | null;
  }
): Promise<{ pointsBack?: PointsBack }> {
  const { schemaName, name } = approval;
  const signed = documentContentOf(approval.snapshot ?? {}) ?? {};
  // Signed only by a return that gives points back (postingContent.ts).
  const value = signed.returnedPointsValue;
  if (
    schemaName !== ModelNameEnum.SalesInvoice ||
    typeof value !== 'string' ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  const live = await pointsBackOf(fyo, doc);
  const points = Number(signed.loyaltyPoints ?? 0);
  if (!live || live.points !== points) return {};
  return {
    pointsBack: { ...live, value: moneyToString(fyo.pesa(value)) },
  };
}
