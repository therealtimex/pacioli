/**
 * Issue 201: what a return of a sale partly paid with loyalty points gives
 * back, for the agent's answers, the approval pages and the document page:
 * the points, what they were worth on the sale, their last day, and what the
 * customer can do with them now.
 *
 * On an approval: approvalPointsBack.ts.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { postedLoyaltyValueOf } from 'models/baseModels/Invoice/Invoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  makesSaleWhole,
  pointsStaying,
} from 'models/baseModels/Invoice/returnedPoints';
import { companyToday } from 'models/companyTimeZone';
import {
  getAddedLPWithGrandTotal,
  returnedPointsLastDay,
} from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { moneyToString } from './money';
import type { PointsBack, PointsUse } from './viewTypes';

export async function pointsBackOf(
  fyo: Fyo,
  ret: Doc,
  /** On an approval: the points it signs. */
  signedPoints?: number
): Promise<PointsBack | null> {
  const invoice = ret as Invoice;
  if (
    ret.schemaName !== ModelNameEnum.SalesInvoice ||
    !invoice.isReturn ||
    !invoice.redeemsPoints ||
    invoice.redeemedReturnRefusal()
  )
    return null;
  const points = signedPoints ?? Number(invoice.loyaltyPoints ?? 0);
  const lastDay = points ? await returnedPointsLastDay(invoice) : null;
  const stays = await pointsStaying(invoice);
  return {
    sale: invoice.returnAgainst as string,
    money: moneyToString((invoice.grandTotal ?? fyo.pesa(0)).abs()),
    program: invoice.loyaltyProgram as string,
    points,
    value: moneyToString(await worthOf(invoice)),
    ...(stays
      ? { stays: { points: stays.points, value: moneyToString(stays.value) } }
      : {}),
    lastDay,
    today: points ? await pointsToday(fyo, invoice, points, lastDay) : null,
  };
}

/**
 * Issue 273: a stored draft's is what it was saved with, as its money and its
 * points are; else what they are worth now.
 */
async function worthOf(ret: Invoice): Promise<Money> {
  const kept =
    ret.inserted && !ret.submitted
      ? postedLoyaltyValueOf(ret.fyo, ret.postedLoyaltyValue)
      : undefined;
  return kept ?? (await ret.loyaltyValue());
}

async function pointsToday(
  fyo: Fyo,
  ret: Invoice,
  points: number,
  lastDay: string | null
) {
  const program = ((await fyo.getValue(
    ModelNameEnum.Party,
    ret.party as string,
    'loyaltyProgram'
  )) || null) as string | null;
  // Before the rest: no program makes them usable again, or worth anything.
  if (lastDay && lastDay < (await companyToday(fyo)))
    return { program, use: 'expired' as const, worth: null };
  if (!program) return { program, use: 'none' as const, worth: null };
  const sale = (await fyo.doc.getDoc(
    ret.schemaName,
    ret.returnAgainst
  )) as Invoice;
  const worthOf = async (n: number): Promise<Money> =>
    await getAddedLPWithGrandTotal(fyo, program, n);
  const changed = !(await worthOf(Number(sale.loyaltyPoints ?? 0))).eq(
    await sale.loyaltyValue()
  );
  return {
    program,
    use: await useOf(fyo, ret, program),
    worth: changed ? moneyToString(await worthOf(points)) : null,
  };
}

async function useOf(fyo: Fyo, ret: Invoice, name: string): Promise<PointsUse> {
  const [p] = (await fyo.db.getAll(ModelNameEnum.LoyaltyProgram, {
    fields: ['toDate', 'maximumUse', 'used', 'isEnabled', 'disabledByUsage'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!p || (!p.isEnabled && !p.disabledByUsage)) return 'off';
  const toDate = storedCalendarDate(p.toDate as Date | string);
  if (toDate && toDate < (await companyToday(fyo))) return 'ended';
  const limit = Number(p.maximumUse ?? 0);
  // Posting a draft that returns the whole sale takes its use off the count.
  const less =
    !ret.submitted && name === ret.loyaltyProgram && (await makesSaleWhole(ret))
      ? 1
      : 0;
  if (limit > 0 && Number(p.used ?? 0) - less >= limit) return 'usedUp';
  return p.isEnabled || less ? 'ok' : 'usedUp';
}
