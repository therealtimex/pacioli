/**
 * Issue 327: how many uses of a coupon are taken, counted in one place for
 * the till, the agent's drafts and the core's own check.
 *
 * Taken: the posted ones (`CouponCode.used`, as posting keeps it), and each
 * sale waiting in a till session, whichever session it is: its customer has
 * paid the price with the coupon. Other drafts take none: nobody has paid on
 * them, and one can lie for weeks.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from './types';

export interface CouponUses {
  code: string;
  /** `maximumUse`; 0 is no limit. */
  limit: number;
  used: number;
  /** The sales waiting at a till with it, by number. Empty without a limit. */
  waiting: { name: string; session: string }[];
}

/** Null when there is no such coupon. `except`: a sale not to count. */
export async function couponUsesOf(
  fyo: Fyo,
  code: string,
  except?: string
): Promise<CouponUses | null> {
  const [coupon] = (await fyo.db.getAllRaw(ModelNameEnum.CouponCode, {
    fields: ['maximumUse', 'used'],
    filters: { name: code },
  })) as { maximumUse: number | null; used: number | null }[];
  if (!coupon) return null;
  const uses: CouponUses = {
    code,
    limit: Number(coupon.maximumUse ?? 0),
    used: Number(coupon.used ?? 0),
    waiting: [],
  };
  if (uses.limit <= 0) return { ...uses, limit: 0 };
  const sessions = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: ['name', 'tillSession', 'returnAgainst'],
        filters: { submitted: false, cancelled: false },
      })) as {
        name: string;
        tillSession: string | null;
        returnAgainst: string | null;
      }[]
    )
      .filter((r) => r.tillSession && !r.returnAgainst && r.name !== except)
      .map((r) => [r.name, String(r.tillSession)])
  );
  if (!sessions.size) return uses;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AppliedCouponCodes, {
    fields: ['parent'],
    filters: {
      coupons: code,
      parentSchemaName: ModelNameEnum.SalesInvoice,
      parent: ['in', [...sessions.keys()]],
    },
  })) as { parent: string }[];
  uses.waiting = [...new Set(rows.map((r) => r.parent))]
    .sort()
    .map((name) => ({ name, session: sessions.get(name)! }));
  return uses;
}

/** Whether one more sale could still take it. */
export const hasUseLeft = (u: CouponUses): boolean =>
  !u.limit || u.used + u.waiting.length < u.limit;
