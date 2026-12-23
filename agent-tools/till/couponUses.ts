/**
 * Issue 327: what is said when a coupon has no use left for a till sale, for
 * a till session's batch, and for an agent's draft. The count is the core's
 * (models/couponUses.ts); these are the facts and the English words. The
 * pages word the facts in their own language (ui/src/lib/couponUses.ts).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { CouponUses, couponUsesOf, hasUseLeft } from 'models/couponUses';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from '../errors';

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "SINV-1001, SINV-1002", five at most. */
const some = (names: string[]) =>
  `${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}`;

/** Why the till didn't apply a coupon: no use of it is left. */
export type CouponLimit = { limit: number; used: number; held: number };

export const couponLimitOf = (u: CouponUses): CouponLimit => ({
  limit: u.limit,
  used: u.used,
  held: u.waiting.length,
});

/** "it allows 3 uses; 2 have been used, and 1 is held by …". */
export function couponLimitWords(c: CouponLimit): string {
  const parts = [
    ...(c.used ? [`${c.used} ${c.used === 1 ? 'has' : 'have'} been used`] : []),
    ...(c.held
      ? [
          c.held === 1
            ? '1 is held by a sale waiting at a till'
            : `${c.held} are held by sales waiting at a till`,
        ]
      : []),
  ];
  return `it allows ${count(c.limit, 'use')}; ${parts.join(
    ', and '
  )}. The price is without it.`;
}

/** A coupon with fewer uses left than a till session's waiting sales need. */
export interface CouponShort {
  code: string;
  limit: number;
  /** Posted, this session's own posted sales among them. */
  used: number;
  /** The session's sales with it that aren't posted. */
  sales: string[];
  /** Sales waiting with it in other till sessions. */
  elsewhere: number;
  /** The limit with which all of them can post. */
  raiseTo: number;
  /** The batch is approved already: post it again, not approve it. */
  approved?: true;
}

/** The session's coupons that posting would refuse one of its sales for. */
export async function couponsShortOf(
  fyo: Fyo,
  session: string,
  approved = false
): Promise<CouponShort[]> {
  const sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'returnAgainst'],
      filters: { tillSession: session, submitted: false, cancelled: false },
    })) as { name: string; returnAgainst: string | null }[]
  )
    .filter((r) => !r.returnAgainst)
    .map((r) => r.name);
  if (!sales.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AppliedCouponCodes, {
    fields: ['coupons'],
    filters: {
      parentSchemaName: ModelNameEnum.SalesInvoice,
      parent: ['in', sales],
    },
  })) as { coupons: string | null }[];
  const out: CouponShort[] = [];
  for (const code of [...new Set(rows.map((r) => r.coupons))].sort()) {
    const u = code ? await couponUsesOf(fyo, code) : null;
    if (!u?.limit) continue;
    const here = u.waiting.filter((w) => w.session === session);
    if (u.used + here.length <= u.limit) continue;
    out.push({
      code: u.code,
      limit: u.limit,
      used: u.used,
      sales: here.map((w) => w.name),
      elsewhere: u.waiting.length - here.length,
      raiseTo: u.used + u.waiting.length,
      ...(approved ? { approved: true as const } : {}),
    });
  }
  return out;
}

/** The till page's button, by its own words (till.session.requestAgain). */
export const ASK_AGAIN = 'Ask for approval again';
/** The batch page's button (own.postNow): only a person posts it. */
export const POST_IT = 'Post it';

/** For the agent: it raises a limit only when the owner asks for it. */
export function couponShortWords(c: CouponShort): string {
  const n = c.sales.length;
  const uses = `Coupon ${c.code} allows ${count(c.limit, 'use')}.`;
  const taken = c.used
    ? `It has been used ${count(c.used, 'time')}, and this batch has ${count(
        n,
        'more sale'
      )} with it (${some(c.sales)}).`
    : `This batch has ${count(n, 'sale')} with it (${some(c.sales)}).`;
  const elsewhere = c.elsewhere
    ? ` ${count(c.elsewhere, 'sale')} with it ${
        c.elsewhere === 1
          ? 'is waiting in another till session'
          : 'are waiting in other till sessions'
      }.`
    : '';
  const then = c.approved
    ? `then someone posts the batch again, with '${POST_IT}' on its page (submit_batch refuses a till session's batch).`
    : `then the batch can be approved. If it was rejected already, someone chooses '${ASK_AGAIN}' on the session's page.`;
  return `${uses} ${taken}${elsewhere} Tell the owner. Raise its limit to ${c.raiseTo} with update_coupon_code only when they ask for it; ${then}`;
}

/**
 * An agent's draft with a coupon whose last uses are held by sales waiting at
 * a till. One with no use left at all is refused as used up, as before.
 */
export async function assertCouponNotHeld(
  fyo: Fyo,
  doc: Doc,
  codes: string[]
): Promise<void> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return;
  for (const [i, code] of codes.entries()) {
    const u = await couponUsesOf(fyo, code, doc.name);
    if (!u || hasUseLeft(u) || !u.waiting.length || u.used >= u.limit) continue;
    const left = u.limit - u.used;
    const sessions = [...new Set(u.waiting.map((w) => w.session))].sort();
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `coupons[${i}]: coupon ${code} has no use left: its ${
        left === 1
          ? `${u.used ? 'last' : '1'} use is`
          : `${u.used ? 'last ' : ''}${left} uses are`
      } held by ${some(u.waiting.map((w) => w.name))}, waiting at a till (${
        sessions.length === 1 ? 'session' : 'sessions'
      } ${some(
        sessions
      )}). Draft the sale without the coupon, or tell the owner: raise its limit with update_coupon_code only when they ask for it. Nothing was saved.`,
      {
        field: `coupons[${i}]`,
        reason: 'COUPON_HELD_BY_TILL',
        coreCode: 'COUPON_HELD_BY_TILL',
        coupon: code,
        limit: u.limit,
        used: u.used,
        waiting: u.waiting,
      }
    );
  }
}
