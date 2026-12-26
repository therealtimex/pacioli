/**
 * Issue 325: sales of till sessions that aren't posted yet, made with a
 * version that kept no record of what they were priced with (before 0.4.59).
 * A price rule, coupon or loyalty program that changes now can still stop
 * their session (salePriced.ts), so it is said before anybody changes one, on
 * the till, and in the answer to an agent that did. A sale without any of
 * them never has a record, and nothing stops it: it isn't named. Read-only.
 */
import type { Fyo } from 'fyo';
import { SALE_PRICED_KIND } from 'models/inventory/Point of Sale/salePricedRecord';
import { ModelNameEnum } from 'models/types';

/** One session's, or every session's that isn't posted. */
export async function salesWithoutRecord(
  fyo: Fyo,
  session?: string
): Promise<{ invoice: string; session: string }[]> {
  const sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'tillSession', 'returnAgainst', 'redeemLoyaltyPoints'],
      filters: {
        submitted: false,
        tillSession: session ?? ['!=', ''],
      } as Record<string, unknown> as Record<string, string>,
      orderBy: 'name',
      order: 'asc',
    })) as {
      name: string;
      tillSession: string;
      returnAgainst: string | null;
      redeemLoyaltyPoints: number | null;
    }[]
  ).filter((s) => !s.returnAgainst);
  if (!sales.length) return [];
  const kept = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['referenceName'],
    filters: {
      kind: SALE_PRICED_KIND,
      targetType: ModelNameEnum.TillSession,
      targetName: ['in', [...new Set(sales.map((s) => s.tillSession))]],
    },
  })) as { referenceName: string }[];
  const names = new Set(kept.map((r) => r.referenceName));
  const without = sales.filter((s) => !names.has(s.name));
  if (!without.length) return [];
  // As `pricingDependent` asks of a sale's content (approvals.ts), of its rows.
  const having = async (schemaName: string, field: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', field],
        filters: {
          parentSchemaName: ModelNameEnum.SalesInvoice,
          parent: ['in', without.map((s) => s.name)],
        },
      })) as Record<string, string | null>[]
    )
      .filter((row) => row[field])
      .map((row) => row.parent);
  const priced = new Set([
    ...(await having(ModelNameEnum.PricingRuleDetail, 'referenceName')),
    ...(await having(ModelNameEnum.AppliedCouponCodes, 'coupons')),
  ]);
  return without
    .filter((s) => Boolean(s.redeemLoyaltyPoints) || priced.has(s.name))
    .map((s) => ({ invoice: s.name, session: s.tillSession }));
}

/** For the agent that changed something a price can depend on. */
export async function tillSalesNote(fyo: Fyo): Promise<{
  tillSalesWithoutRecord?: {
    sessions: string[];
    sales: number;
    message: string;
  };
}> {
  const all = await salesWithoutRecord(fyo);
  if (!all.length) return {};
  const sessions = [...new Set(all.map((s) => s.session))];
  const first = sessions.slice(0, 5).join(', ');
  const more = sessions.length > 5 ? ` and ${sessions.length - 5} more` : '';
  const isOne = sessions.length === 1;
  return {
    tillSalesWithoutRecord: {
      sessions,
      sales: all.length,
      message: `Till session${isOne ? '' : 's'} ${first}${more} ${
        isOne ? "isn't posted yet and has" : "aren't posted yet and have"
      } ${all.length} sale${
        all.length === 1 ? '' : 's'
      } from before Pacioli 0.4.59, without a record of the price. If this change touches their prices, it can stop ${
        isOne ? 'it' : 'one of them'
      } from being approved: then tell the owner now; they can have it put back as it was, approve and post the session, and then have it changed again. Put it back only when they ask for it.`,
    },
  };
}
