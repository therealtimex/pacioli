/**
 * Issue 197: the loyalty points a sale earned that later sales have used, when
 * that sale is cancelled or its goods come back: which sales, how many points,
 * and what they took off each. For the agent's answers, the approval pages and
 * the document's page.
 *
 * Read live, for display only: not in contentHash, the snapshot, the posting
 * or the signature. It never refuses: a sale made by mistake must stay
 * possible to cancel.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { postedLoyaltyValueOf } from 'models/baseModels/Invoice/Invoice';
import type { SpentEarnedPoints } from 'models/helpers';
import {
  earnedPointsSpent,
  earnedPointsSpentInOrder,
  roundedMoney,
} from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { PointsSpent } from './viewTypes';

/**
 * Of a credit note (a draft's, or posted) and of a cancelled sale. A posted
 * sale has it only on a request to cancel it (`cancels`).
 */
export async function pointsSpentOf(
  fyo: Fyo,
  doc: Doc,
  cancels = false
): Promise<PointsSpent | null> {
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice ||
    (doc.isReturn ? cancels : !cancels && !doc.cancelled)
  )
    return null;
  return valued(fyo, await earnedPointsSpent(doc as Invoice));
}

/** With what the points took off each sale. */
async function valued(
  fyo: Fyo,
  spent: SpentEarnedPoints | null
): Promise<PointsSpent | null> {
  if (!spent) return null;
  return {
    sale: spent.sale,
    done: spent.done,
    usedOn: await Promise.all(
      spent.usedOn.map(async ({ sale, points }) => ({
        sale,
        points,
        value: await spentPointsValue(fyo, sale, points),
      }))
    ),
  };
}

/** What `points` of those `sale` redeemed took off it; null when not known. */
export async function spentPointsValue(
  fyo: Fyo,
  sale: string,
  points: number
): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['loyaltyPoints', 'postedLoyaltyValue'],
    filters: { name: sale },
  })) as { loyaltyPoints?: unknown; postedLoyaltyValue?: unknown }[];
  const all = Number(row?.loyaltyPoints ?? 0);
  const value = postedLoyaltyValueOf(fyo, row?.postedLoyaltyValue);
  if (!value || all <= 0) return null;
  return moneyToString(
    points >= all ? value : roundedMoney(fyo, value.mul(points).div(all))
  );
}

/** `{ pointsSpent }` for an approval's answer, where it may still happen or has. */
export async function withPointsSpent(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    action?: string;
    status?: string;
  }
): Promise<{ pointsSpent?: PointsSpent }> {
  const { schemaName, name, action, status } = approval;
  if (
    schemaName !== ModelNameEnum.SalesInvoice ||
    status === 'rejected' ||
    status === 'superseded'
  )
    return {};
  // A plain sale's submit takes nothing: it isn't opened for this.
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['returnAgainst', 'cancelled'],
    filters: { name },
  })) as { returnAgainst?: unknown; cancelled?: unknown }[];
  if (!row || (action !== 'cancel' && !row.returnAgainst)) return {};
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  const spent = await pointsSpentOf(fyo, doc, action === 'cancel');
  return spent ? { pointsSpent: spent } : {};
}

/**
 * The same for a batch's agent: each credit note in it that has any. A
 * batch is judged in the order it posts (`items` as getBatchItems gives
 * them, by position, as postApprovedBatch posts them): each draft after the
 * points the drafts before it earn, use or take back.
 */
export async function batchPointsSpent(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
): Promise<{ pointsSpent?: ({ name: string } & PointsSpent)[] }> {
  const spent = await batchPointsSpentByName(fyo, items, status);
  const out = items
    .filter((i) => spent.has(i.name))
    .map((i) => ({ name: i.name, ...spent.get(i.name)! }));
  return out.length ? { pointsSpent: out } : {};
}

/** Per credit note of a batch, in posting order; posted ones as they are. */
export async function batchPointsSpentByName(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
): Promise<Map<string, PointsSpent>> {
  const out = new Map<string, PointsSpent>();
  if (status === 'rejected' || status === 'superseded') return out;
  const drafts = new Map<string, Invoice[]>();
  for (const i of items) {
    if (i.schemaName !== ModelNameEnum.SalesInvoice) continue;
    // A draft discarded since (verdict v17): nothing of it to say, and the
    // batch still opens, as withPointsSpent does for a single approval.
    if (!(await fyo.db.exists(i.schemaName, i.name))) continue;
    const doc = (await fyo.doc.getDoc(i.schemaName, i.name, {
      skipDocumentCache: true,
    })) as Invoice;
    if (doc.submitted || doc.cancelled) {
      // Posted: what it did, as its own page says it.
      const spent = doc.isReturn ? await pointsSpentOf(fyo, doc) : null;
      if (spent) out.set(i.name, spent);
    } else if (doc.party) {
      drafts.set(doc.party, [...(drafts.get(doc.party) ?? []), doc]);
    }
  }
  for (const [party, docs] of drafts)
    for (const [name, spent] of await earnedPointsSpentInOrder(
      fyo,
      party,
      docs
    )) {
      const v = await valued(fyo, spent);
      if (v) out.set(name, v);
    }
  return out;
}
