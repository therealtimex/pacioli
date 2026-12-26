/**
 * Issue 319: whether a Vietnamese company's VAT or income tax is a percentage
 * of its revenue on a day. Those taxes are worked out from account 511, so
 * income put on 3387 is missing from the month whose tax it belongs to.
 *
 * - VAT: a household business, a landlord, a micro-enterprise by its tax
 *   group, any other company by the VAT method its owner saved.
 * - Income tax: a micro-enterprise by its tax group, a cooperative by the
 *   owner's answer for that year; a household business's or a landlord's own
 *   income tax goes by its revenue of the year, so it is null here.
 * - What nobody has answered yet is in `unknown`: never taken for a no.
 *
 * Reads only. Outside Vietnam nothing here applies.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import { microTaxGroupOn } from 'models/microTaxGroup';
import { organizationTypeOn } from 'models/organizationType';
import { vatMethodOn } from 'models/vatMethod';
import { savedCoopRevenueChoice } from './cooperativeRevenueTax';

export type TaxQuestion = 'vatMethod' | 'microTaxGroup' | 'cooperativeChoice';

export interface TaxOnRevenue {
  /** null: not answered (`unknown`). */
  vat: boolean | null;
  /** null: not answered, or a household's or landlord's. */
  income: boolean | null;
  unknown: TaxQuestion[];
}

export async function taxOnRevenueOn(
  fyo: Fyo,
  day: string
): Promise<TaxOnRevenue> {
  if (!isVietnamCompany(fyo)) return { vat: false, income: false, unknown: [] };
  const type = await organizationTypeOn(fyo, day);
  if (type === 'household' || type === 'landlord')
    return { vat: true, income: null, unknown: [] };
  if (type === 'micro') {
    const { inForce } = await microTaxGroupOn(fyo, day);
    if (!inForce)
      return { vat: null, income: null, unknown: ['microTaxGroup'] };
    return {
      vat: inForce.vat !== 'deduction',
      income: inForce.cit !== 'taxableIncome',
      unknown: [],
    };
  }
  const unknown: TaxQuestion[] = [];
  const method = (await vatMethodOn(fyo, day)).inForce?.method ?? null;
  if (!method) unknown.push('vatMethod');
  let income: boolean | null = false;
  if (type === COOPERATIVE) {
    const saved = await savedCoopRevenueChoice(fyo, Number(day.slice(0, 4)));
    income = saved?.eligible ?? null;
    if (income === null) unknown.push('cooperativeChoice');
  }
  return { vat: method && method === 'direct', income, unknown };
}
