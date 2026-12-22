/**
 * Issue 201: `pointsBack` on an approval's answer, beside what is signed: what
 * a return gives back in loyalty points (pointsBack.ts).
 *
 * The points and their value are the signed ones; the rest is read live, for
 * display only: not in contentHash, the snapshot, the posting or the
 * signature.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { documentContentOf, loadProjected, planReturn } from './approvals';
import { moneyToString } from './money';
import { pointsBackOf } from './pointsBack';
import { withPointsSpent } from './pointsSpent';
import type { PointsBack, PointsSpent, ReturnGives } from './viewTypes';

/** What an approval does to loyalty points: `pointsBack`, `pointsSpent`. */
export async function withLoyaltyPoints(
  fyo: Fyo,
  approval: Parameters<typeof withPointsBack>[1] &
    Parameters<typeof withPointsSpent>[1]
): Promise<{ pointsBack?: PointsBack; pointsSpent?: PointsSpent }> {
  return {
    ...(await withPointsBack(fyo, approval)),
    ...(await withPointsSpent(fyo, approval)),
  };
}

/**
 * `{ pointsBack }` for an approval's answer; nothing on any other.
 *
 * Issue 273: beside what is signed, the draft's own figures where the request
 * worked them out otherwise (`drafted`), or, once they moved again, what it
 * would give back now (`now`).
 */
export async function withPointsBack(
  fyo: Fyo,
  approval: Asked
): Promise<{ pointsBack?: PointsBack }> {
  return await pointsBackAfter(fyo, approval);
}

interface Asked {
  schemaName: string;
  name: string;
  snapshot?: Record<string, unknown> | null;
  status?: string;
}

/**
 * The same for each return of a batch, by name: each after those the batch
 * posts before it, as it was signed. `items` in the order it posts them.
 */
export async function batchPointsBackByName(
  fyo: Fyo,
  items: Asked[],
  status?: string,
  /** Filled with its returns, in that order (plannedBefore). */
  planned: Invoice[] = []
): Promise<Map<string, PointsBack>> {
  const out = new Map<string, PointsBack>();
  for (const i of items) {
    const { pointsBack } = await pointsBackAfter(
      fyo,
      { ...i, status },
      planned
    );
    if (pointsBack) out.set(i.name, pointsBack);
  }
  return out;
}

/** Those of a batch's planned returns it posts before `name`. */
export function plannedBefore(planned: Invoice[], name: string): Invoice[] {
  const at = planned.findIndex((r) => r.name === name);
  return at < 0 ? [] : planned.slice(0, at);
}

/** And for a batch's agent: one entry for each such return. */
export async function batchPointsBack(
  fyo: Fyo,
  items: Asked[],
  status?: string
): Promise<{ pointsBack?: ({ name: string } & PointsBack)[] }> {
  const back = await batchPointsBackByName(fyo, items, status);
  return back.size
    ? { pointsBack: [...back].map(([name, b]) => ({ name, ...b })) }
    : {};
}

/** Adds the return to `planned`, for the batch's later ones. */
async function pointsBackAfter(
  fyo: Fyo,
  approval: Asked,
  planned?: Invoice[]
): Promise<{ pointsBack?: PointsBack }> {
  const { schemaName, name, status } = approval;
  const content = documentContentOf(approval.snapshot ?? {}) ?? {};
  // Signed only by a return that gives points back (postingContent.ts).
  const value = content.returnedPointsValue;
  if (
    schemaName !== ModelNameEnum.SalesInvoice ||
    typeof value !== 'string' ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const gives = (money: unknown, points: unknown, worth: unknown) => ({
    money: moneyToString(fyo.pesa(String(money ?? 0)).abs()),
    points: Number(points ?? 0),
    value: moneyToString(fyo.pesa(String(worth ?? 0)).abs()),
  });
  const signed = gives(content.grandTotal, content.loyaltyPoints, value);
  const doc = await loadProjected(fyo, schemaName, name, 'name', planned);
  if (planned) planReturn(planned, doc);
  const live = await pointsBackOf(fyo, doc, signed.points);
  if (!live) return {};
  const now = { ...signed, ...(await givesNow(fyo, doc)) };
  const moved = !same(now, signed);
  // Posted, but not as this one asked: another approval's, or its own page.
  if (moved && doc.submitted) return {};
  const { stays, ...rest } = live;
  const closed = status === 'rejected' || status === 'superseded';
  if (moved)
    return {
      pointsBack: { ...rest, ...signed, ...(closed ? {} : { now }) },
    };
  const back: PointsBack = { ...rest, ...(stays ? { stays } : {}), ...signed };
  if (doc.submitted) return { pointsBack: back };
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['grandTotal', 'loyaltyPoints', 'postedLoyaltyValue'],
    filters: { name },
  })) as Record<string, unknown>[];
  const kept = row?.postedLoyaltyValue;
  if (typeof kept !== 'string' || !Number.isFinite(Number(kept || NaN)))
    return { pointsBack: back };
  const drafted = gives(row.grandTotal, row.loyaltyPoints, kept);
  return {
    pointsBack: same(drafted, signed) ? back : { ...back, drafted },
  };
}

/** What `ret` gives back as it stands, worked out. */
async function givesNow(fyo: Fyo, ret: Doc): Promise<Partial<ReturnGives>> {
  const back = await pointsBackOf(fyo, ret);
  return back
    ? { money: back.money, points: back.points, value: back.value }
    : {};
}

const same = (a: ReturnGives, b: ReturnGives) =>
  a.money === b.money && a.points === b.points && a.value === b.value;
