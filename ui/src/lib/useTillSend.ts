/**
 * #21 §4: a till page's sends. A send that gets no answer blocks the page
 * (components/till/NotRecorded.vue) until "Try again" gets one: the same
 * body under the same key (lib/till.ts onceSender). The caller's await
 * resolves once it is recorded, or rejects when the server refuses it.
 */
import { reactive } from 'vue';
import { ApiError } from './api';
import {
  customerRefusalText,
  failureKind,
  onceSender,
  TILL_REFUSAL_DETAIL,
  tillKey,
  tillRefusalKey,
  whyNotRecorded,
} from './till';
import { tillWaitOf } from './tillWait';
import { listNames } from './companies';
import { amt } from './format';
import { pack } from '../locales';
import type { OnceSender, WhyNotRecorded } from './till';
import { couponNotAppliedWords } from './couponUses';
import type { PricedCart } from './till';
import { session, t, tn } from './session';

/** Issue 408: the same words as on the session's page (HeldSignIn.vue). */
const SIGN_IN_STEPS = [
  'till.held.signIn',
  'till.held.signInFirst',
  'till.held.signInCost',
  'till.held.signInThen',
  'till.held.signInNew',
];

type Coupon = NonNullable<PricedCart['coupon']>;

/** TILL_CUSTOMER_ACCOUNTING's items (details.items), or null. */
function customerAccountingItems(err: ApiError): string[] | null {
  if (err.code !== 'TILL_CUSTOMER_ACCOUNTING') return null;
  const items = (err.details as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  const names = items.filter(
    (i): i is string => typeof i === 'string' && i.trim() !== ''
  );
  return names.length ? names : null;
}

/** The items of a sale that don't exist, worded for who asks, or null. */
function unknownItems(err: ApiError): string | null {
  if (err.code !== 'ITEM_UNKNOWN') return null;
  const all = (err.details as { items?: unknown } | null)?.items;
  const items = (Array.isArray(all) ? all : []).filter(
    (i): i is string => typeof i === 'string' && i.trim() !== ''
  );
  if (!items.length) return null;
  return t(
    `till.refusal.itemUnknown${session.role === 'cashier' ? '' : 'Owner'}`,
    {
      items: listNames(
        items.map((item) => t('till.refusal.itemQuoted', { item })),
        pack(session.lang).locale
      ),
    }
  );
}

/** Issue 261: the items a till can't sell yet, and what to set instead. */
function itemTaxSide(err: ApiError): string | null {
  if (err.code !== 'TILL_ITEM_TAX_SIDE') return null;
  const all = (err.details as { items?: unknown } | null)?.items;
  const items = (Array.isArray(all) ? all : []) as {
    item?: unknown;
    tax?: unknown;
    takes?: unknown;
  }[];
  if (!items.length || items.some((i) => typeof i.item !== 'string'))
    return null;
  const { locale } = pack(session.lang);
  const names = listNames(
    items.map((i) => t('till.refusal.itemQuoted', { item: String(i.item) })),
    locale
  );
  if (session.role === 'cashier')
    return t('till.refusal.TILL_ITEM_TAX_SIDE', { items: names });
  const fixes = items.map((i) =>
    t(`till.refusal.itemTaxSideFix${i.takes ? '' : 'None'}`, {
      item: String(i.item),
      tax: String(i.tax ?? ''),
      takes: String(i.takes ?? ''),
    })
  );
  return t('till.refusal.itemTaxSideOwner', {
    items: names,
    fixes: fixes.join('; '),
  });
}

/**
 * Task w1215 item 1c: DRAFT_TOTAL_CHANGED's particulars (a draft that works
 * out at another total than it was saved and paid at), or null.
 */
function draftTotalChanged(err: ApiError): Record<string, string> | null {
  if (err.code !== 'DRAFT_TOTAL_CHANGED') return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const { document, saved, now, paid } = d;
  if (![document, saved, now, paid].every((v) => typeof v === 'string'))
    return null;
  const abs = (v: unknown) => amt(String(v).replace(/^-/, ''));
  return {
    kind: `${d.isReturn ? 'Refund' : 'Sale'}${d.counted ? 'Counted' : ''}`,
    // Task lp1 (issue 178): paid with loyalty points, which can be why.
    points: d.points ? 'yes' : '',
    document: document as string,
    saved: abs(saved),
    // A sale's can be below zero: its points worth more than it came to.
    now: d.isReturn ? abs(now) : amt(now as string),
    paid: abs(paid),
  };
}

/** Task lp1 (issue 180): the close's refusal, by the session's status. */
function heldPointsReturn(err: ApiError): string | null {
  if (err.code !== 'SESSION_HOLDS_POINTS_RETURN') return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const { invoice, returnAgainst, paidBack, tooMuch, step: way, first } = d;
  const ended = d.keyReplaced === true;
  if (
    ![invoice, returnAgainst, paidBack, tooMuch].every(
      (v) => typeof v === 'string'
    )
  )
    return null;
  const step =
    way === 'reject'
      ? 'till.held.reject'
      : way === 'post'
      ? 'till.held.post'
      : way === 'after'
      ? 'till.held.after'
      : way === 'keyReplaced'
      ? d.overSale
        ? 'till.held.overKeyReplaced'
        : 'till.held.keyReplaced'
      : way === 'signIn'
      ? 'till.held.signIn'
      : typeof d.leavesLocked === 'string'
      ? 'till.held.discardLeavesLocked'
      : ended
      ? 'till.held.discardKeyReplaced'
      : 'till.held.discard';
  return [
    t(
      d.stale
        ? 'till.held.whatStale'
        : d.positive
        ? 'till.held.whatPositive'
        : d.overSale
        ? 'till.held.whatOver'
        : 'till.held.what',
      {
        invoice: invoice as string,
        sale: returnAgainst as string,
        paid: amt(paidBack as string),
        over: amt(tooMuch as string),
        now: amt(
          String((d.stale as { now?: unknown } | undefined)?.now ?? '0')
        ),
      }
    ),
    ...(step === 'till.held.signIn' ? SIGN_IN_STEPS : [step]).map((key) =>
      t(key, {
        invoice: invoice as string,
        first: String(first ?? ''),
        other: String(d.leavesLocked ?? ''),
        name: String(d.signIn ?? ''),
      })
    ),
  ].join(' ');
}

/**
 * Issue 192: a return refused because an earlier one of the same sale gave
 * back more than was paid; which, and the figures. Null for anything else.
 */
function earlierOverReturn(err: unknown) {
  if (!(err instanceof ApiError) || err.code !== 'RETURN_OVER_SALE')
    return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const { earlier, returnAgainst, gave, paid, most } = d;
  if (
    ![earlier, returnAgainst, gave, paid, most].every(
      (v) => typeof v === 'string'
    )
  )
    return null;
  return {
    earlier: earlier as string,
    sale: returnAgainst as string,
    gave: amt(gave as string),
    paid: amt(paid as string),
    most: amt(most as string),
  };
}

export type TillWhat = 'sale' | 'open' | 'close' | 'discard' | 'return';

function detailOf(err: unknown): string {
  if (err instanceof ApiError)
    return err.status === 0
      ? t('app.unreachable')
      : `${err.code}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * A refusal the till routes name (lib/till.ts TILL_REFUSAL_CODES) in words
 * (ui r141, Product/UX on r140: without "(CODE)", as handleError's); where the server's message names the particulars (which
 * payment, which document, how much), that too. null for anything else
 * (the page's usual handling then). `tillDefault`: the till's own default
 * customer, where the page knows it (lead r132).
 */
export function tillRefusalText(
  err: unknown,
  tillDefault?: string | null
): string | null {
  if (!(err instanceof ApiError)) return null;
  // #65 P2: keyed on details.reason first (a view's FORBIDDEN carries it).
  // #79 (Product/UX r111 S3): its words only, without the code; a wait.
  const wait = tillWaitOf(err);
  if (wait) return wait.words;
  // #80 (lead r161): a customer refusal, worded for who asks.
  // #95: a viewer never reaches the till: the approver's words otherwise.
  const customer = customerRefusalText(
    err,
    session.role === 'cashier' ? 'cashier' : 'approver',
    tillDefault
  );
  if (customer) return customer;
  const k = tillRefusalKey(err.code);
  if (!k) return null;
  const held = heldPointsReturn(err);
  if (held) return held;
  if (err.code === 'RETURN_OVER_SALE') {
    const d = (err.details ?? {}) as Record<string, unknown>;
    const { after, returnAgainst, most } = d;
    if (Array.isArray(after) && typeof most === 'string')
      return t(
        `till.refusal.returnOver${
          !Number(most)
            ? 'None'
            : session.role === 'cashier'
            ? 'All'
            : 'AllOwner'
        }`,
        {
          sale: String(returnAgainst),
          most: amt(most),
        }
      );
  }
  // Issue 384: a sale whose lines the owner can't put back either.
  if (
    err.code === 'RETURN_LINES_CHANGED' &&
    (err.details as { canPutBack?: boolean } | null)?.canPutBack === false
  )
    return t('till.refusal.returnLinesStay');
  if (err.code === 'SESSION_RETURN_WAITS') {
    const d = (err.details ?? {}) as Record<string, unknown>;
    return t(k, {
      invoice: String(d.invoice ?? ''),
      sale: String(d.returnAgainst ?? ''),
    });
  }
  const earlier = earlierOverReturn(err);
  if (earlier) return t('till.refusal.returnOverEarlier', earlier);
  if (err.code === 'RETURN_REDEEMED_POINTS' && session.role !== 'cashier')
    return t('till.refusal.returnRedeemedPointsOwner');
  const changed = draftTotalChanged(err);
  if (changed)
    return [
      t(`till.refusal.draftTotalChanged${changed.kind}`, changed),
      changed.points ? t('till.refusal.draftTotalChangedPoints') : '',
    ]
      .filter(Boolean)
      .join(' ');
  const unknown = unknownItems(err);
  if (unknown) return unknown;
  const taxSide = itemTaxSide(err);
  if (taxSide) return taxSide;
  // Issue 120 (sg L17 verifier S3-1): the SRCA-S items by name, in the
  // owner's language, not the server's English after the words.
  const items = customerAccountingItems(err);
  if (items)
    return t('till.refusal.customerAccountingItems', {
      items: listNames(
        items.map((i) => t('till.refusal.itemQuoted', { item: i })),
        pack(session.lang).locale
      ),
    });
  // Issue 327: the coupon's last use was taken since the price was shown.
  const coupon = (err.details as { coupon?: Coupon } | null)?.coupon;
  if (coupon?.limit)
    return `${t(k)} ${couponNotAppliedWords(coupon, { t, tn })}`;
  const detail =
    TILL_REFUSAL_DETAIL.includes(err.code) && err.message
      ? ` ${t('till.refusal.detail', { message: err.message })}`
      : '';
  return `${t(k)}${detail}`;
}

export function useTillSend() {
  const blocked = reactive({
    open: false,
    what: 'sale' as TillWhat,
    why: 'noAnswer' as WhyNotRecorded,
    trying: false,
    detail: '',
    key: null as string | null,
  });
  let again: (() => Promise<void>) | null = null;

  /** One sender per kind of request: its key is new for each first send. */
  function sender<B extends object, R>(
    prefix: string,
    send: (body: B & { idempotencyKey: string }) => Promise<R>
  ): OnceSender<B, R> {
    return onceSender<B, R>(send, () => tillKey(prefix));
  }

  async function run<B extends object, R>(
    s: OnceSender<B, R>,
    body: B,
    what: TillWhat
  ): Promise<R> {
    try {
      return await s.send(body);
    } catch (err) {
      if (failureKind(err) !== 'notRecorded') throw err;
      return new Promise<R>((resolve, reject) => {
        blocked.open = true;
        blocked.what = what;
        blocked.why = whyNotRecorded(err);
        blocked.detail = detailOf(err);
        blocked.key = s.key;
        again = async () => {
          blocked.trying = true;
          try {
            const out = await s.retry();
            blocked.open = false;
            again = null;
            resolve(out);
          } catch (e) {
            if (failureKind(e) === 'notRecorded') {
              blocked.why = whyNotRecorded(e);
              blocked.detail = detailOf(e);
            } else {
              blocked.open = false;
              again = null;
              reject(e);
            }
          } finally {
            blocked.trying = false;
          }
        };
      });
    }
  }

  return {
    blocked,
    sender,
    run,
    retry: () => void again?.(),
  };
}
