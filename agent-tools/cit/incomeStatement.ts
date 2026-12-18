/**
 * #116 piece 5 (task vn12): which income statement a year's CIT figures
 * come from. A1 (profit before tax) and the year's total revenue are read
 * from the company's own statement for that year:
 * - Circular 99 (tt99): B02-DN, profit line 50; revenue 10 + 22 + 31;
 * - Circular 133: B02-DNN, profit line 50; revenue 10 + 21 + 31;
 * - a micro-enterprise at the year's end (Circular 58): B02-DNSN, profit
 *   line 03; revenue line 01 (511, 515 and 711 together).
 * Circular 99 goes by the stored type, as before; a micro-enterprise by the
 * type at the year's end, since a company moves between Circular 133 and
 * 58. Books kept in another currency read the VND income statement, which
 * has B02-DNN's codes whatever the type.
 */
import type { Fyo } from 'fyo';
import {
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';
import { MICRO_GROUPS } from 'regional/vnMicro';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import { parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { microTaxGroupHistory, microTaxGroupOn, tt132YearsIn } from '../micro';

export interface CitIncomeForm {
  /** VN-B02-DN, VN-B02-DNN or VN-B02-DNSN. */
  form: string;
  /** B02-DN, B02-DNN or B02-DNSN. */
  name: string;
  micro: boolean;
  /** The line holding profit before tax (A1). */
  profitLine: string;
  /** The lines that add up to the year's total revenue. */
  revenueLines: string[];
  /** Those lines, in words, for the answer's `from`. */
  revenueFrom: string;
}

const DN: CitIncomeForm = {
  form: 'VN-B02-DN',
  name: 'B02-DN',
  micro: false,
  profitLine: '50',
  revenueLines: ['10', '22', '31'],
  revenueFrom:
    'lines 10 + 22 + 31 (goods and services net of deductions, financial revenue, other income)',
};
const DNN: CitIncomeForm = {
  form: 'VN-B02-DNN',
  name: 'B02-DNN',
  micro: false,
  profitLine: '50',
  revenueLines: ['10', '21', '31'],
  revenueFrom:
    'lines 10 + 21 + 31 (goods and services net of deductions, financial revenue, other income)',
};
const DNSN: CitIncomeForm = {
  form: 'VN-B02-DNSN',
  name: 'B02-DNSN',
  micro: true,
  profitLine: '03',
  revenueLines: ['01'],
  revenueFrom:
    'line 01 (net revenue and income: goods and services net of deductions, financial revenue and other income together)',
};

/** The company's own income statement for the calendar year `year`. */
export async function citIncomeForm(
  fyo: Fyo,
  year: number
): Promise<CitIncomeForm> {
  if ((await storedOrganizationType(fyo)) === 'tt99') return DN;
  if ((await organizationTypeOn(fyo, `${year}-12-31`)) === 'micro') return DNSN;
  return DNN;
}

/**
 * The VND income statement for books kept in another currency carries
 * B02-DNN's codes, whatever the type: read it by those.
 */
export function vndStatementForm(form: CitIncomeForm): CitIncomeForm {
  return form.micro ? { ...DNN, name: `${DNSN.name} (in VND)` } : form;
}

const refuse = (
  reason: string,
  message: string,
  more: Record<string, unknown> = {}
): never => {
  throw new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field: 'year',
    reason,
    ...more,
  });
};

/**
 * A micro-enterprise's year gets a 03/TNDN only when the books can give
 * A1 on the form for it: the whole year micro, on Circular 58 (not a year
 * still on Circular 132), in tax groups that pay CIT on taxable income
 * (2 or 4; a year may move between them, since only VAT differs). Groups 1 and 3 pay CIT as a % of revenue: which return they
 * file isn't known yet (Q-116-16), so none is given, and the CIT on
 * revenue is on the Tax on revenue page. Otherwise refused, saying why.
 */
export async function assertMicroCitReturnYear(
  fyo: Fyo,
  year: number,
  preview: string,
  /** What is refused: the return, or (get_cit_quarters) its quarters. */
  what = '03/TNDN'
): Promise<{ group: number }> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  // Verifier v33 S2-1, the lead's (b): Pacioli has no B02-DNSN in VND from
  // books kept in another currency, so a micro-enterprise's figures can't
  // be read for the tax; said plainly, before any read.
  const currency = booksCurrency(fyo);
  if (currency !== 'VND')
    refuse(
      'CIT_RETURN_FOREIGN_BOOKS',
      `This micro-enterprise keeps its books in ${currency}. Its ${what} needs figures from its income statement in đồng (B02-DNSN), and Pacioli doesn't work one out from books kept in another currency, so it gives no ${what} for ${year}. Ask the company's accountant to prepare it from the books in đồng or the statements in VND.`,
      { preview, currency }
    );
  if ((await organizationTypeOn(fyo, from)) !== 'micro')
    refuse(
      'CIT_RETURN_TYPE_CHANGED',
      `The company became a micro-enterprise during ${year}: its books for that year are partly on another circular, so Pacioli gives no ${what} for ${year}. Its accountant prepares that year's figures.`,
      { preview }
    );
  if ((await tt132YearsIn(fyo, from, to)).length)
    refuse(
      'CIT_RETURN_TT132_YEAR',
      `${year} is still on Circular 132 for a micro-enterprise (its fiscal year began before 1 July 2026, the first year on Circular 58), and Pacioli doesn't keep Circular 132's statements, so it gives no ${what} for ${year}. From ${
        year + 1
      }, it is read from the company's own Circular 58 books (B02-DNSN).`,
      { preview }
    );
  const history = await microTaxGroupHistory(fyo);
  const days = [
    from,
    ...history.map((h) => h.appliesFrom).filter((d) => d > from && d <= to),
  ];
  const groups = new Set<number | null>();
  for (const day of days)
    groups.add((await microTaxGroupOn(fyo, day)).group?.group ?? null);
  if (groups.has(null))
    refuse(
      'CIT_RETURN_NO_TAX_GROUP',
      `No tax group is set for all of ${year}. Set the company's group (its VAT and CIT methods) from 1 January ${year} (the owner sets it in Settings); ${what} follows it.`,
      { preview }
    );
  // Groups 2 and 4 both pay CIT on taxable income (only VAT differs):
  // a year moving between them has one CIT method and one B02-DNSN.
  const onRevenue = (g: number | null) =>
    MICRO_GROUPS.find((r) => r.group === g)?.cit === 'revenuePercent';
  const all = [...groups].sort() as number[];
  if (all.some(onRevenue)) {
    if (all.length > 1)
      refuse(
        'CIT_RETURN_TAX_GROUP_CHANGED',
        `The company's tax group changed during ${year} (groups ${all.join(
          ' and '
        )}): for part of the year it paid CIT as a % of revenue, so ${what} wouldn't cover the whole year and Pacioli gives none for ${year}. Its accountant prepares it.`,
        { preview, groups: all }
      );
    refuse(
      'CIT_RETURN_CIT_ON_REVENUE',
      `In tax group ${all[0]} the company pays CIT as a % of revenue, not on taxable income, so ${what} doesn't apply. Which return such a company files isn't known yet (a question for the accountant), so Pacioli gives none. The CIT on revenue is on the Tax on revenue page.`,
      { preview, group: all[0] }
    );
  }
  return { group: all[all.length - 1] };
}

export type TbAccountRow = {
  accountNumber?: unknown;
  debit?: unknown;
  credit?: unknown;
};

/**
 * #116 piece 5: profit from business activities for a micro-enterprise,
 * whose B02-DNSN has no such line: B02-DNN line 30's accounts (511 and 515
 * credits less debits, less 632, 635 and 642 debits less credits).
 */
export function operatingProfit(rows: TbAccountRow[]): Units {
  let out = ZERO;
  for (const r of rows) {
    const n = String(r.accountNumber ?? '');
    const net = (parseUnits(r.credit) ?? ZERO) - (parseUnits(r.debit) ?? ZERO);
    if (/^51[15]/.test(n)) out += net;
    else if (/^(632|635|642)/.test(n)) out += net;
  }
  return out;
}
