/**
 * Issue 327: a coupon with no use left, in the page's language: at the till,
 * before payment, and for the owner when a till session's sales need more
 * uses than the coupon has. The server sends the facts
 * (agent-tools/till/couponUses.ts); the agent reads its English there.
 */
import type { PricedCart } from './till';
import type { Batch } from './view';

type Params = Record<string, string | number>;
export interface Words {
  t: (key: string, params?: Params) => string;
  tn: (key: string, count: number, params?: Params) => string;
}
export type CouponShort = NonNullable<Batch['couponsShort']>[number];

/** The till's warning beside the total: the coupon wasn't applied, and why. */
export function couponNotAppliedWords(
  coupon: NonNullable<PricedCart['coupon']>,
  { t, tn }: Words
): string {
  const { code, limit: c } = coupon;
  if (!c)
    return t('till.couponNotApplied', { code, message: coupon.message ?? '' });
  const allows = tn('till.couponLimit.allows', c.limit, { code });
  const used = c.used ? tn('till.couponLimit.used', c.used) : '';
  const held = c.held ? tn('till.couponLimit.held', c.held) : '';
  return used && held
    ? t('till.couponLimit.usedAndHeld', { allows, used, held })
    : t('till.couponLimit.usedOrHeld', { allows, part: used || held });
}

/** For the owner: how many uses are missing, and the way out. */
export function couponShortWords(c: CouponShort, { t, tn }: Words): string {
  const names = `${c.sales.slice(0, 5).join(', ')}${
    c.sales.length > 5 ? ', …' : ''
  }`;
  const out = [tn('couponShort.allows', c.limit, { code: c.code })];
  out.push(
    c.used
      ? t('couponShort.usedAndHere', {
          used: tn('couponShort.used', c.used),
          here: tn('couponShort.more', c.sales.length, { names }),
        })
      : tn('couponShort.here', c.sales.length, { names })
  );
  if (c.elsewhere) out.push(tn('couponShort.elsewhere', c.elsewhere));
  out.push(
    c.approved
      ? t('couponShort.postAgain', {
          limit: c.raiseTo,
          button: t('own.postNow'),
        })
      : t('couponShort.approve', {
          limit: c.raiseTo,
          // The button's own words, so the two can't differ.
          button: t('till.session.requestAgain'),
        })
  );
  return out.join(' ');
}

/** The same from a refusal (its details), or null for any other. */
export function couponShortRefusal(
  details: unknown,
  words: Words
): string | null {
  const short = (details as { couponsShort?: CouponShort[] } | null | undefined)
    ?.couponsShort;
  return Array.isArray(short) && short.length
    ? short.map((c) => couponShortWords(c, words)).join(' ')
    : null;
}
