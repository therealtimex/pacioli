/**
 * Task lp1 (Refs #179, #180): a till session's unposted returns of sales that
 * redeemed points, recorded before the till refused them; and (issue 192)
 * those that gave back more than was paid; and (issue 222) those paid back
 * before an earlier return of the same sale in the session posted. None can
 * post, so
 * the close, the discard and the session's page all ask here which there are,
 * what was paid back, and whether one can be discarded now.
 *
 * Issue 261: also its sales on a purchase tax, rung up before the till refused
 * them. They can't post either, and go the same way out.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Money } from 'pesa';
import {
  draftShipmentsOf,
  expectedPerMethod,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { wrongSideOf } from 'models/baseModels/Tax/wrongSide';
import { taxSideOf } from 'models/baseModels/Tax/taxSide';
import { eventsOf, refusalOf } from '../approvalEvents';
import { approverToken, uncheckable } from '../approvals';
import type { SignatureCheck } from '../approvals';
import { batchSignatureCheck, describeBatch, getBatch } from '../batches';
import { discardCovers, freedByLapse } from '../lapse';
import type { DiscardCovers } from '../lapse';
import { dateToISO, moneyToString } from '../money';
import { overReturnOf, staleReturnOf } from '../overReturn';
import { pointsReturnOf } from '../redeemedReturn';
import type { PointsReturn } from '../redeemedReturn';
import {
  APPROVER_BROWSER_ENDED,
  APPROVER_CONFIRMATION_ENDED,
  APPROVER_KEY_ENDED,
  APPROVED_WITHOUT_BROWSER,
  APPROVER_REVOKED,
  APPROVER_SIGN_IN_UNVERIFIED,
  lapseNow,
} from '../signInEnd';

/**
 * What the session's payments put against one of its documents; with `only`,
 * what was paid by the payment methods it takes (null: none was named).
 */
export async function paidFor(
  fyo: Fyo,
  session: string,
  name: string,
  only?: (method: string | null) => boolean
) {
  const payments = (
    (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['name', 'paymentMethod'],
      filters: { tillSession: session, cancelled: false },
    })) as { name: string; paymentMethod?: string | null }[]
  ).filter((p) => !only || only(p.paymentMethod || null));
  if (!payments.length) {
    return fyo.pesa(0);
  }
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['amount'],
    filters: {
      parent: ['in', payments.map((p) => p.name)],
      referenceName: name,
    },
  })) as { amount: unknown }[];
  return rows.reduce(
    (a, r) => a.add(fyo.pesa((r.amount as string) ?? 0)),
    fyo.pesa(0)
  );
}

/** The session's such returns, by name. */
export async function heldPointsReturns(
  fyo: Fyo,
  session: string
): Promise<PointsReturn[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { tillSession: session, submitted: false, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; returnAgainst?: string | null }[];
  const out: PointsReturn[] = [];
  // The first is the drawer's.
  let methods: { method: string }[] | null = null;
  const status = String(
    (await fyo.getValue(ModelNameEnum.TillSession, session, 'status')) ?? ''
  );
  for (const { name, returnAgainst } of rows) {
    if (!returnAgainst) continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
      skipDocumentCache: true,
    });
    const paid = await paidFor(fyo, session, name);
    const r =
      (await pointsReturnOf(fyo, doc, paid)) ??
      (await staleReturnOf(doc, paid, status)) ??
      (await overReturnOf(doc, paid));
    if (!r) continue;
    methods ??= await expectedPerMethod(fyo, session);
    const outsideDrawer = [];
    let inCash = fyo.pesa(r.paidBack);
    for (const m of methods.slice(1)) {
      const amount = await paidFor(fyo, session, name, (p) => p === m.method);
      if (amount.isZero()) continue;
      outsideDrawer.push({ method: m.method, amount: moneyToString(amount) });
      inCash = inCash.sub(amount);
    }
    out.push({
      ...r,
      inCash: moneyToString(inCash),
      ...(outsideDrawer.length ? { outsideDrawer } : {}),
    });
  }
  return out;
}

/** A sale the session holds whose line is on a purchase tax (issue 261). */
export interface HeldTaxSale {
  invoice: string;
  line: number;
  item: string;
  tax: string;
  /** What to set the item's tax to; null: `fits` has the choice. */
  takes: string | null;
  fits: string[];
  /** The refusal's sentence, which its submit's record has too. */
  taxSide: string;
  /** What the customer paid, by method; the first is the drawer's. */
  paid: { method: string; amount: string; cash: boolean }[];
  /** Its day, kept when it is rung up again (soldAt). */
  soldOn: string;
  /**
   * Where the count over by its cash and the next one short by it post to
   * two accounts (Vietnam's 3381 and 1381): the entry that clears them.
   */
  clears?: { debit: string; credit: string };
}

/** Null where one account takes both, so the two cancel there. */
function clearingOf(fyo: Fyo): HeldTaxSale['clears'] | null {
  const pos = fyo.singles.POSSettings;
  const debit = pos?.cashSurplusAccount as string | undefined;
  const credit = pos?.cashShortageAccount as string | undefined;
  return debit && credit && debit !== credit ? { debit, credit } : null;
}

/** How such a sale is rung up again, and what the counts then show. */
export function ringAgainWords(
  { paid, soldOn, clears }: HeldTaxSale,
  counted: boolean
): string {
  const same = `with the same lines and payments, and its own day: soldAt ${soldOn}`;
  if (!counted) return `ring it up again here ${same}`;
  const cash = paid.find((p) => p.cash)?.amount;
  return `The till has been counted, so ring the sale up again in the next session, ${same}.${
    cash
      ? ` This count is then over by ${cash}, and the next one short by it.${
          clears
            ? ` Once both have posted, clear them with an entry for ${cash}: debit ${clears.debit}, credit ${clears.credit}.`
            : ''
        }`
      : ''
  }`;
}

/** The session's such sales, by name. */
export async function heldTaxSales(
  fyo: Fyo,
  session: string
): Promise<HeldTaxSale[]> {
  const sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name'],
      filters: { tillSession: session, submitted: false, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!sales.length) return [];
  const clears = clearingOf(fyo);
  const lines = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['parent', 'tax'],
    filters: { parent: ['in', sales] },
  })) as { parent: string; tax?: string | null }[];
  const purchase = new Set<string>();
  for (const tax of new Set(lines.map((l) => l.tax)))
    if (tax && (await taxSideOf(fyo, tax)) === 'purchase') purchase.add(tax);
  const out: HeldTaxSale[] = [];
  for (const invoice of sales) {
    if (!lines.some((l) => l.parent === invoice && purchase.has(l.tax ?? '')))
      continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice, {
      skipDocumentCache: true,
    });
    const wrong = await wrongSideOf(doc);
    if (!wrong) continue;
    const paid = [];
    for (const [i, { method }] of (
      await expectedPerMethod(fyo, session)
    ).entries()) {
      const amount = await paidFor(fyo, session, invoice, (m) =>
        i ? m === method : !m || m === method
      );
      if (!amount.isZero())
        paid.push({ method, amount: moneyToString(amount), cash: !i });
    }
    const { line, item, tax, takes, fits, sentence } = wrong;
    out.push({
      invoice,
      line,
      item,
      tax,
      takes,
      fits,
      taxSide: sentence,
      paid,
      soldOn: dateToISO(doc.date) ?? '',
      ...(clears && paid.some((p) => p.cash) ? { clears } : {}),
    });
  }
  return out;
}

/** What the way out needs to know of a draft the session can't post. */
export type HeldDraft = {
  invoice: string;
  returnAgainst?: string;
  overSale?: boolean;
  taxSide?: string;
};

/**
 * Both kinds in the batch's order (requestTillSessionBatch): sales before
 * returns, by number within a series.
 */
export const inOrder = (...held: HeldDraft[][]): HeldDraft[] =>
  held
    .flat()
    .sort(
      (a, b) =>
        Number(!!a.returnAgainst) - Number(!!b.returnAgainst) ||
        a.invoice.localeCompare(b.invoice, undefined, { numeric: true })
    );

/**
 * The session's approved batch as the discard of `held` would lapse it, by
 * lapse.ts's rule as it stands: its submit of it was refused, and recorded.
 * An empty list when the batch has lapsed already, by the discard of another
 * one: it covers nothing any more. Null while the batch still covers the
 * draft, or anything else does: not to be discarded.
 *
 * Issue 261: a sale's refusal must be the one for its tax. One refused for
 * something else would post once that is put right.
 */
export async function lapsingBatch(
  fyo: Fyo,
  batch: string,
  draft: HeldDraft
): Promise<DiscardCovers['lapsing'] | null> {
  const { invoice, taxSide } = draft;
  const covers = await discardCovers(fyo, ModelNameEnum.SalesInvoice, invoice);
  const inOther =
    covers.approvals.length || covers.batches.some((b) => b.id !== batch);
  // The Human allowed the replaced key for returns of points sales only.
  // Issue 365: a named approver's too, which has lapsed with their sign-in.
  const check = inOther ? null : await uncheckedLapse(fyo, batch, draft);
  if (check)
    return check === 'earlierKey' &&
      !staysLocked(draft) &&
      (await asApproved(fyo, batch))
      ? [KEY_REPLACED_LAPSE(batch)]
      : null;
  // The same for the owner's, which hasn't lapsed.
  if (covers.approvals.length || covers.batches.length)
    return staysLocked(draft)
      ? null
      : await replacedKeyLapse(fyo, batch, invoice);
  const lapsing = covers.lapsing.filter(
    (l) => l.id === batch && l.kind === 'batch' && !l.closing
  );
  if (taxSide && lapsing.length) {
    const refusal = await refusalOf(
      fyo,
      batch,
      ModelNameEnum.SalesInvoice,
      invoice
    );
    if (!refusal?.message?.includes(taxSide)) return null;
  }
  if (lapsing.length) return lapsing;
  // Issue 365: also by its approver's revoke, which nobody wrote down yet.
  // Issue 408: not by a sign-in that the owner's key hasn't signed.
  const approved = await getBatch(fyo, batch);
  if (!approved || !(await freedByLapse(fyo, approved))) return null;
  // Its approver revoked and the key replaced: the refusal is written down as
  // its end all the same, or the draft after this one would stay locked.
  const token = approverToken();
  const refused =
    token && uncheckable(batchSignatureCheck(token, approved))
      ? await ownRefusal(fyo, batch, draft)
      : null;
  return refused ? [{ id: batch, kind: 'batch', code: refused.code }] : [];
}

/**
 * Task lp1 (#182; the Human's decision of 2026-12-16, for these returns
 * only): the session's approved batch was signed with an approver key
 * replaced since, so today's key can't check it and it posts nothing. Its
 * approval then counts as ended: the discard of the return lapses it, and
 * it stays so even with the old key back. Only `earlierKey`: one that names
 * no key, or was changed, stays locked as before. Null otherwise.
 */
async function replacedKeyLapse(
  fyo: Fyo,
  id: string,
  invoice: string
): Promise<DiscardCovers['lapsing'] | null> {
  const covers = await discardCovers(fyo, ModelNameEnum.SalesInvoice, invoice);
  if (
    covers.approvals.length ||
    covers.batches.length !== 1 ||
    covers.batches[0].id !== id ||
    covers.batches[0].status !== 'approved'
  )
    return null;
  const token = approverToken();
  const batch = await getBatch(fyo, id);
  if (!token || !batch) return null;
  if (batchSignatureCheck(token, batch) !== 'earlierKey') return null;
  // Intact and as it was approved, apart from the key.
  const shown = await describeBatch(fyo, batch, { checkCurrent: true });
  if (shown.effectiveStatus !== 'unverifiable') return null;
  return [KEY_REPLACED_LAPSE(id)];
}

const KEY_REPLACED_LAPSE = (id: string) => ({
  id,
  kind: 'batch' as const,
  code: 'APPROVER_KEY_REPLACED',
  earlierKey: true as const,
});

/** A lapsed batch that is intact, and its drafts as they were approved. */
async function asApproved(fyo: Fyo, id: string): Promise<boolean> {
  const batch = await getBatch(fyo, id);
  if (!batch) return false;
  const shown = await describeBatch(fyo, batch, { checkCurrent: true });
  return shown.effectiveStatus === 'lapsed' && !shown.notCurrent?.length;
}

/**
 * Whether posting itself let go of the draft: the batch stopped at it, for
 * what it holds, or ended when another draft it had stopped at was discarded.
 * That is no matter of the key, and no key replaced since takes it back: the
 * session couldn't be finished otherwise.
 */
async function endedByRefusal(
  fyo: Fyo,
  id: string,
  draft: HeldDraft
): Promise<boolean> {
  if (await ownRefusal(fyo, id, draft)) return true;
  return (await eventsOf(fyo, id)).some(
    (e) => e.kind === 'lapsed' && !NOT_BY_POSTING.includes(String(e.code))
  );
}
/** The batch's posting stopped at this draft, for what it holds. */
async function ownRefusal(
  fyo: Fyo,
  id: string,
  { invoice, taxSide }: HeldDraft
) {
  const refusal = await refusalOf(fyo, id, ModelNameEnum.SalesInvoice, invoice);
  return refusal && (!taxSide || refusal.message?.includes(taxSide))
    ? refusal
    : null;
}
/** What ends a batch for its approval's sake, not for a draft's. */
const NOT_BY_POSTING: readonly string[] = [
  'APPROVER_KEY_REPLACED',
  APPROVER_BROWSER_ENDED,
  APPROVER_CONFIRMATION_ENDED,
  APPROVER_KEY_ENDED,
  APPROVED_WITHOUT_BROWSER,
  APPROVER_REVOKED,
  APPROVER_SIGN_IN_UNVERIFIED,
];

/** What the Human's decision of 2026-12-16 keeps locked (issues 192, 261). */
const staysLocked = (h: HeldDraft): boolean => !!(h.overSale || h.taxSide);

/**
 * Issue 365: another approver key ends the named approvers' sign-ins too, so
 * a session's batch that one of them approved has lapsed, where the owner's
 * reads unverifiable. The Human's decision above holds for both alike: a
 * draft stays locked by it, but for a return of a points sale. Answers why
 * today's key can't check the batch; null when it can.
 *
 * Issue 192: no lapse opens what stays locked. Not the approver's revoke, nor
 * the discard of a points return beside it. For a return of a points sale a
 * batch that ended so has ended: null.
 *
 * So one whose approver was revoked before the key was replaced is locked
 * again after it. That is meant: today's key can't check that revoke either
 * (`signInEndOf` takes `revokedAt` as the row says it).
 */
async function uncheckedLapse(
  fyo: Fyo,
  id: string,
  draft: HeldDraft
): Promise<SignatureCheck | null> {
  const batch = await getBatch(fyo, id);
  const token = approverToken();
  if (batch?.status !== 'approved' || !token) return null;
  const signed = batchSignatureCheck(token, batch);
  const check = uncheckable(signed) ? signed : null;
  if (!check || (await endedByRefusal(fyo, id, draft))) return null;
  if (staysLocked(draft)) return check;
  const lapse = await lapseNow(fyo, batch);
  if (lapse?.code !== APPROVER_SIGN_IN_UNVERIFIED) return null;
  return (await freedByLapse(fyo, batch)) ? null : check;
}

/**
 * The next step for a return the session holds, said alike by its page, the
 * close and the discard:
 * - `discard`: now (`endsApproval`: that ends the session's approval;
 *   `keyReplaced`: one given with an approver key replaced since;
 *   `leavesLocked`: the session still can't be finished, because of that one);
 * - `reject` the waiting batch first;
 * - `post` the approved batch first: it stops at the return;
 * - `after`: another held return (`first`) goes first: the batch stops at the
 *   first one it comes to;
 * - `keyReplaced`: none. Today's key can't check the approval, and the batch
 *   doesn't name the key it was signed with, so it isn't known to be replaced;
 * - `signIn` (issue 408): the owner revokes the sign-in of `signIn`, whose
 *   approval this is, as their key hasn't signed it. Asking again isn't a way:
 *   a session that holds such a draft can't be closed.
 */
export type HeldWayOut = {
  step: 'discard' | 'reject' | 'post' | 'after' | 'keyReplaced' | 'signIn';
  signIn?: string;
  first?: string;
  endsApproval?: true;
  keyReplaced?: true;
  /** Issue 192: with `discard`: a draft that this doesn't open. */
  leavesLocked?: string;
};

/** Another draft of the session that the discard of `invoice` leaves locked. */
async function firstLocked(
  fyo: Fyo,
  batch: string,
  invoice: string,
  held: HeldDraft[]
): Promise<string | undefined> {
  for (const h of held)
    if (
      h.invoice !== invoice &&
      staysLocked(h) &&
      (await uncheckedLapse(fyo, batch, h))
    )
      return h.invoice;
  return undefined;
}

export async function heldWayOut(
  fyo: Fyo,
  s: { status: string; batch: string | null },
  invoice: string,
  /** Every draft the session can't post, in the batch's order (inOrder). */
  held: HeldDraft[]
): Promise<HeldWayOut> {
  if (s.status === 'closingRequested') return { step: 'reject' };
  if (s.status !== 'approved' || !s.batch) return { step: 'discard' };
  const own: HeldDraft = held.find((h) => h.invoice === invoice) ?? { invoice };
  const lapsing = await lapsingBatch(fyo, s.batch, own);
  if (lapsing) {
    // Ended by a refusal, it holds the others no more either.
    const locked = lapsing.some((l) => !l.earlierKey)
      ? undefined
      : await firstLocked(fyo, s.batch, invoice, held);
    return {
      step: 'discard',
      ...(locked ? { leavesLocked: locked } : {}),
      ...(lapsing.length ? { endsApproval: true as const } : {}),
      ...(lapsing.some((l) => l.earlierKey)
        ? { keyReplaced: true as const }
        : {}),
    };
  }
  // Where posting stopped at another one, that one's discard opens this too.
  for (const h of held)
    if (
      h.invoice !== invoice &&
      (await lapsingBatch(fyo, s.batch, h))?.some((l) => !l.earlierKey)
    )
      return { step: 'after', first: h.invoice };
  const batch = await getBatch(fyo, s.batch);
  const shown = batch ? await describeBatch(fyo, batch) : null;
  if (
    shown?.effectiveStatus === 'unverifiable' ||
    (await uncheckedLapse(fyo, s.batch, own))
  )
    return { step: 'keyReplaced' };
  if (
    batch &&
    (await lapseNow(fyo, batch))?.code === APPROVER_SIGN_IN_UNVERIFIED &&
    !(await freedByLapse(fyo, batch))
  )
    return { step: 'signIn', signIn: String(batch.approverId) };
  return held[0].invoice === invoice
    ? { step: 'post' }
    : { step: 'after', first: held[0].invoice };
}

/** The session's other drafts: what a discard leaves for a new approval. */
export async function waitingSales(
  fyo: Fyo,
  session: string,
  held: HeldDraft[]
): Promise<string[]> {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name'],
      filters: { tillSession: session, submitted: false, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => !held.some((h) => h.invoice === n));
}

/**
 * Such sales discarded once the till was counted, from the discards' records:
 * why this count is over, for whoever counted it.
 */
export async function countedTaxSales(
  fyo: Fyo,
  session: string
): Promise<HeldTaxSale[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['note'],
    filters: {
      targetType: ModelNameEnum.TillSession,
      targetName: session,
      kind: 'TillSaleDiscarded',
    },
    orderBy: 'created',
    order: 'asc',
  })) as { note?: string | null }[];
  return rows
    .map(
      (r) =>
        JSON.parse(r.note ?? '{}') as {
          taxSale?: HeldTaxSale & { counted: boolean };
        }
    )
    .flatMap(({ taxSale }) => (taxSale?.counted ? [taxSale] : []));
}

/**
 * The session's drafts that go with its held ones when those are discarded:
 * the returns and sales, their payments and their goods.
 */
export async function heldDocuments(
  fyo: Fyo,
  session: string,
  held: HeldDraft[]
): Promise<Set<string>> {
  const out = new Set(held.map((h) => h.invoice));
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name'],
    filters: { tillSession: session, submitted: false, cancelled: false },
  })) as { name: string }[];
  const rows = payments.length
    ? ((await fyo.db.getAllRaw('PaymentFor', {
        fields: ['parent', 'referenceName'],
        filters: { parent: ['in', payments.map((p) => p.name)] },
      })) as { parent: string; referenceName: string }[])
    : [];
  const names = held.map((h) => h.invoice);
  for (const { name } of payments) {
    const paid = rows.filter((r) => r.parent === name);
    if (paid.length && paid.every((r) => names.includes(r.referenceName)))
      out.add(name);
  }
  for (const h of held)
    for (const s of await draftShipmentsOf(
      fyo,
      session,
      h.invoice,
      h.returnAgainst ?? ''
    ))
      out.add(s);
  return out;
}

/**
 * A draft of the session, paid at the total it was saved at, that works out
 * at another total now (task w1215 item 1c: refused at the close as
 * DRAFT_TOTAL_CHANGED). Issue 222: a return that counted an earlier return
 * of the same sale in the session becomes one when that is discarded.
 */
export type ChangedDraft = {
  invoice: string;
  isReturn: boolean;
  returnAgainst: string | null;
  saved: Money;
  now: Money;
  paid: Money;
  redeemsPoints: boolean;
  loyaltyPoints: unknown;
  /**
   * #201 part 2 (verdict v21 S2): a return of a sale paid with points whose
   * points back work out at another number now; its money may be the same.
   */
  points?: { saved: number; now: number };
};

/** The session's such drafts, by name. */
export async function changedDrafts(
  fyo: Fyo,
  session: string
): Promise<ChangedDraft[]> {
  const drafts = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'grandTotal', 'loyaltyPoints'],
    filters: { tillSession: session, submitted: false, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; grandTotal: unknown; loyaltyPoints?: unknown }[];
  const out: ChangedDraft[] = [];
  for (const row of drafts) {
    const saved = fyo.pesa((row.grandTotal as string) ?? 0);
    const paid = await paidFor(fyo, session, row.name);
    if (!paid.eq(saved.abs())) continue;
    const doc = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, row.name, {
      skipDocumentCache: true,
    })) as Invoice;
    await doc.runFormulas();
    const now = doc.grandTotal ?? fyo.pesa(0);
    // #201 part 2 (verdict v21 S2): a return of a points sale gives back
    // points as well; its receipt said the saved number.
    const points =
      doc.isReturn && doc.redeemLoyaltyPoints
        ? {
            saved: Number(row.loyaltyPoints ?? 0),
            now: Number(doc.loyaltyPoints ?? 0),
          }
        : null;
    const pointsMoved = !!points && points.saved !== points.now;
    if (now.eq(saved) && !pointsMoved) continue;
    out.push({
      invoice: row.name,
      isReturn: !!doc.isReturn,
      returnAgainst: (doc.returnAgainst as string) || null,
      saved,
      now,
      paid,
      redeemsPoints: !!doc.redeemsPoints,
      loyaltyPoints: doc.loyaltyPoints,
      ...(pointsMoved ? { points: points } : {}),
    });
  }
  return out;
}

/**
 * Issue 222: a changed return of an open session, recorded again in the same
 * session: what changes hands. The customer already has what was paid back.
 */
export function changedReturnCash(r: ChangedDraft) {
  const now = r.now.abs();
  return {
    now,
    more: now.gt(r.paid) ? now.sub(r.paid) : null,
    less: now.lt(r.paid) ? r.paid.sub(now) : null,
  };
}

/** The same, in words for an agent. */
export function changedReturnWords(r: ChangedDraft): string {
  const { now, more, less } = changedReturnCash(r);
  const points = r.points
    ? `${r.points.now} loyalty points, not the ${r.points.saved} its receipt says`
    : '';
  // #201 part 2 (verdict v21 S2): only its points moved.
  if (points && now.eq(r.paid))
    return `${r.invoice}, a return of ${String(
      r.returnAgainst
    )}, gives back ${points}; its money, ${moneyToString(
      r.paid
    )}, is the same. Discard it and record it again in this session before it closes, so its receipt and the customer's points agree: hand over nothing more.`;
  return `${r.invoice}, a return of ${String(
    r.returnAgainst
  )}, was paid back ${moneyToString(r.paid)} but gives back ${moneyToString(
    now
  )} now. Discard it and record it again in this session before it closes: ${
    more
      ? `the customer already has the ${moneyToString(
          r.paid
        )}, so hand over only ${moneyToString(more)}.`
      : `hand over nothing: the customer already has ${moneyToString(
          less ?? r.paid.sub(now)
        )} more than it gives back, so the count will be short by that.`
  }${points ? ` It also gives back ${points}.` : ''}`;
}
