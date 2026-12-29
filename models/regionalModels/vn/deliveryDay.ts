/**
 * Pacioli (issue 321, task dm1): the day of a sale, and what a company in
 * Vietnam pays VAT by on it.
 *
 * VAT goes by the day the goods were delivered or the service completed, and
 * the invoice can come later. Around a change between the deduction method
 * and VAT as a percentage of revenue (models/vatMethod.ts) the two days can
 * disagree about whether the sale has VAT at all.
 *
 * - `saleDay`: the one rule for the day. A posted shipment's, else a stated
 *   one, else the invoice's date. What is recorded on a line
 *   (vatCut.ts `stateDeliveredOn`), the refusal of a line without a tax, the
 *   note on a draft and the list of posted sales all ask it.
 * - `saleVatOn`: whether a VAT line is owed, isn't, or is a question for the
 *   accountant.
 * - `onRevenueSince`: the day the company began to pay VAT on revenue, while
 *   an invoice for goods delivered before it can still come.
 *
 * Read-only.
 */
import type { Fyo } from 'fyo';
import { booksFromDay, microTaxGroupHistory } from 'models/microTaxGroup';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import {
  dayBefore,
  vatMethodHistory,
  whoCannotDeductOn,
} from 'models/vatMethod';

export interface SaleDay {
  day: string;
  /** What `day` is the date of. */
  of: 'shipment' | 'stated' | 'invoice';
}

export function saleDay(input: {
  invoiceDate: string;
  shipmentDate?: string | null;
  deliveredOn?: string | null;
}): SaleDay {
  const { invoiceDate, shipmentDate, deliveredOn } = input;
  if (shipmentDate) return { day: shipmentDate, of: 'shipment' };
  // A day after the invoice's own can't have been a delivery.
  return deliveredOn && deliveredOn <= invoiceDate
    ? { day: deliveredOn, of: 'stated' }
    : { day: invoiceDate, of: 'invoice' };
}

const onRevenue = async (fyo: Fyo, day: string) =>
  (await whoCannotDeductOn(fyo, day)) !== null;
/** A household business and a landlord are the person; a company isn't. */
const isPerson = async (fyo: Fyo, day: string) =>
  ['household', 'landlord'].includes(
    (await organizationTypeOn(fyo, day)) ?? ''
  );

/** Whether VAT is on revenue on one of the days and not on the other. */
export async function paidAnotherWay(
  fyo: Fyo,
  a: string,
  b: string
): Promise<boolean> {
  return a !== b && (await onRevenue(fyo, a)) !== (await onRevenue(fyo, b));
}

/**
 * What a VAT line is on a sale of `day`, invoiced on `date`
 * (finance-architect, issue 321):
 *
 * - `owed`: the company deducted VAT on the day, so it is right;
 * - `notOwed`: VAT was a percentage of revenue on both days;
 * - `askMethod`: it was on the day, and no longer on the invoice's date. The
 *   law doesn't say which one counts, so the accountant does;
 * - `askTaxpayer`: between the two a company became a household business or a
 *   landlord, or the other way round. They are two taxpayers.
 */
export type SaleVat = 'owed' | 'notOwed' | 'askMethod' | 'askTaxpayer';

export async function saleVatOn(
  fyo: Fyo,
  day: string,
  date: string
): Promise<SaleVat> {
  const then = await onRevenue(fyo, day);
  if (day === date || then === (await onRevenue(fyo, date)))
    return then ? 'notOwed' : 'owed';
  if ((await isPerson(fyo, day)) !== (await isPerson(fyo, date)))
    return 'askTaxpayer';
  return then ? 'askMethod' : 'owed';
}

/** The days from which VAT may be paid another way, the first one first. */
export async function methodChangeDays(fyo: Fyo): Promise<string[]> {
  const days = [
    ...(await vatMethodHistory(fyo)).map((r) => r.effectiveFrom),
    ...(await organizationTypeHistory(fyo)).map((r) => r.effectiveFrom),
    ...(await microTaxGroupHistory(fyo)).map((r) => r.appliesFrom),
  ];
  return [...new Set(days)].sort();
}

/** How long after a change an invoice for goods delivered before it may come. */
const STILL_INVOICED_DAYS = 366;

export interface OnRevenueSince {
  day: string;
  /** The company became a household business or a landlord on it. */
  taxpayer: boolean;
}

/**
 * The day the company began to pay VAT on revenue, when that is within a year
 * before `date`; null when it is longer ago, when `date` isn't on revenue, or
 * when the books only begin on it.
 */
export async function onRevenueSince(
  fyo: Fyo,
  date: string
): Promise<OnRevenueSince | null> {
  if (!(await onRevenue(fyo, date))) return null;
  const from = new Date(`${date}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - STILL_INVOICED_DAYS);
  const oldest = from.toISOString().slice(0, 10);
  const changes = (await methodChangeDays(fyo)).filter(
    (day) => day <= date && day >= oldest
  );
  for (const day of changes.reverse()) {
    const before = dayBefore(day);
    if (await onRevenue(fyo, before)) continue;
    if (day <= (await booksFromDay(fyo))) return null;
    return {
      day,
      taxpayer: (await isPerson(fyo, before)) !== (await isPerson(fyo, day)),
    };
  }
  return null;
}

/** Those of these tax templates that put VAT on 3331 (output VAT). */
export async function outputVatTaxes(
  fyo: Fyo,
  taxes: unknown[]
): Promise<Set<string>> {
  const names = [...new Set(taxes.filter(Boolean).map(String))];
  if (!names.length) return new Set();
  const details = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'rate'],
    filters: { parent: ['in', names] },
  })) as Record<string, unknown>[];
  const accounts = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber'],
        filters: {
          name: ['in', [...new Set(details.map((d) => String(d.account)))]],
        },
      })) as Record<string, unknown>[]
    )
      .filter((a) => String(a.accountNumber ?? '').startsWith('3331'))
      .map((a) => String(a.name))
  );
  return new Set(
    details
      .filter((d) => Number(d.rate ?? 0) > 0 && accounts.has(String(d.account)))
      .map((d) => String(d.parent))
  );
}
