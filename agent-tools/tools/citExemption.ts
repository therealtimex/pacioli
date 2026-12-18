/**
 * Pacioli #109 (agent r185, lead item 3): Decree 141/2026/NĐ-CP Art. 2, the
 * CIT exemption for an enterprise whose prior year's total revenue was at
 * most 1 billion đồng, as a note on get_cit_quarters and get_cit_return.
 *
 * Source: Decree 141/2026/NĐ-CP (29 April 2026), Art. 2, which adds clause
 * 15 to Art. 4 of Decree 320/2025/NĐ-CP; Art. 4.3: from the 2026 tax
 * period. Read in the Vietnamese text as reproduced on expertis.vn, not the
 * gazette (team/tools-dev/sources-wave3.md), so `basis: 'reproduction'`.
 * - point a: "tổng doanh thu năm" is revenue from goods and services net of
 *   deductions, financial revenue and other income, from the immediately
 *   preceding tax period's CIT finalisation (business results);
 * - point b: a preceding period shorter than 12 months is annualised;
 * - point c: a new enterprise goes by its expected revenue;
 * - point d: not for a subsidiary or linked company ("công ty con hoặc
 *   công ty có quan hệ liên kết") whose linked enterprise doesn't qualify.
 *
 * The tax is never zeroed here. Point d is a fact only the owner knows,
 * and points b and c need facts the books don't hold, so the tools say
 * what the books show and leave the exemption to the company and its
 * accountant.
 */
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { ToolContext } from '../types';
import { citIncomeForm, vndStatementForm } from '../cit/incomeStatement';
import { tt132YearsIn } from '../micro';
import { readStatutoryForm } from './forms';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import {
  CitVndFigures,
  prepareCitVnd,
  citVndIncomeStatement,
} from '../cit/vndFigures';

export const CIT_EXEMPTION_THRESHOLD = '1000000000';
export const CIT_EXEMPTION_SOURCE = {
  text: 'Decree 141/2026/NĐ-CP, Art. 2 (adds clause 15 to Art. 4 of Decree 320/2025/NĐ-CP), from the 2026 tax period (Art. 4.3)',
  basis: 'reproduction',
  note: 'Read in the Vietnamese text as reproduced on a private site (expertis.vn), not the official gazette.',
};

const money = (u: Units) => formatUnits(u, 0);

/**
 * What the books say about the exemption for `year`, from the prior year's
 * B02-DNN: lines 10 (net revenue), 21 (financial revenue) and 31 (other
 * income). Null before 2026.
 */
export async function citExemptionCheck(
  ctx: ToolContext,
  year: number,
  supplied?: CitVndFigures
) {
  if (year < 2026) return null;
  const prior = year - 1;
  // agent r187: a Circular 99 company (tt99) reads its own B02-DN, where
  // financial income is line 22 (21 is investment property); #116 piece 5:
  // a micro-enterprise at the prior year's end its B02-DNSN, line 01.
  const own = await citIncomeForm(ctx.fyo, prior);
  const source =
    booksCurrency(ctx.fyo) !== 'VND'
      ? supplied ?? (await prepareCitVnd(ctx, year))
      : null;
  const b02 = (
    source
      ? await citVndIncomeStatement(
          ctx,
          `${prior}-01-01`,
          `${prior}-12-31`,
          source
        )
      : await readStatutoryForm(ctx, {
          form: own.form,
          fromDate: `${prior}-01-01`,
          toDate: `${prior}-12-31`,
        })
  ) as {
    out: { lines: { code: string; amounts?: { current?: unknown } }[] };
  };
  const line = (code: string): Units =>
    parseUnits(b02.out.lines.find((l) => l.code === code)?.amounts?.current) ??
    ZERO;
  const form = source ? vndStatementForm(own) : own;
  const parts = form.revenueLines.map(line);
  const total = parts.reduce((a, b) => a + b, ZERO);
  const threshold = parseUnits(CIT_EXEMPTION_THRESHOLD) as Units;
  const incomplete = !!source?.priorExcluded.length;
  const nothingBooked = total === ZERO && line(form.profitLine) === ZERO;
  const within = total <= threshold;
  const caveat =
    'Not for a subsidiary or a linked company whose linked enterprise doesn’t qualify itself (point d), which only the owner knows; a prior year shorter than 12 months is annualised (point b) and a company new this year goes by its expected revenue (point c), which the books don’t tell. The tax here is not changed: the company and its accountant decide.';
  // #116 piece 5 (lead): a micro-enterprise's prior year still on Circular
  // 132 (begun before 2026-07-01) has no B02-DNSN: its revenue isn't read
  // as one. Said, with the years; nothing booked there is said as before.
  const tt132 = own.micro
    ? await tt132YearsIn(ctx.fyo, `${prior}-01-01`, `${prior}-12-31`)
    : [];
  if (tt132.length && !nothingBooked)
    return {
      source: CIT_EXEMPTION_SOURCE,
      priorYear: prior,
      priorYearRevenue: null,
      threshold: CIT_EXEMPTION_THRESHOLD,
      withinThreshold: null,
      sourceIncomplete: false,
      priorTt132: tt132,
      caveat,
      issue: {
        code: 'CIT_EXEMPTION_PRIOR_TT132',
        basis: 'read',
        years: tt132,
        message: `${prior} is in a fiscal year that began before 2026-07-01 (${tt132
          .map((y) => `${y.fiscalYearStart}..${y.fiscalYearEnd}`)
          .join(
            ', '
          )}), still on Circular 132: Pacioli keeps no B02-DNSN for it, so ${prior}'s revenue isn't read here. Take it from the statements filed for ${prior} to check the exemption (Decree 141/2026 Art. 2, at most 1 billion đồng) and the 15% or 17% rate. No exemption is applied and the tax here is not changed.`,
      },
    };
  return {
    source: CIT_EXEMPTION_SOURCE,
    priorYear: prior,
    priorYearRevenue: {
      // B02-DNSN gives the three together, on line 01.
      ...(parts.length === 3
        ? {
            netRevenue: money(parts[0]),
            financialRevenue: money(parts[1]),
            otherIncome: money(parts[2]),
          }
        : {}),
      total: money(total),
      from: tt132.length
        ? `the books for ${prior} (a fiscal year on Circular 132, with no B02-DNSN): nothing booked`
        : `${form.name} ${prior}, ${form.revenueFrom.replace(
            /\(/,
            '(point a: '
          )}`,
    },
    threshold: CIT_EXEMPTION_THRESHOLD,
    withinThreshold: nothingBooked || incomplete ? null : within,
    sourceIncomplete: incomplete,
    caveat,
    issue: incomplete
      ? {
          code: 'CIT_EXEMPTION_SOURCE_INCOMPLETE',
          basis: 'perDocument',
          message:
            'Prior-year revenue leaves out generated exchange differences. An accountant must confirm the exemption; no exemption is applied here.',
        }
      : nothingBooked
      ? {
          code: 'CIT_EXEMPTION_CHECK',
          basis: 'reproduction',
          message: `The books show no revenue or result for ${prior}. If the company was set up in ${year}, Decree 141/2026 Art. 2 point c goes by its expected revenue: at most 1 billion đồng in the year exempts it from CIT, unless it is a subsidiary or linked company of one that doesn't qualify. The tax here is not changed.`,
        }
      : within
      ? {
          code: 'CIT_MAY_BE_EXEMPT',
          basis: 'reproduction',
          message: `${prior}'s total revenue on the books is ${money(
            total
          )} đồng, at most 1 billion: under Decree 141/2026 Art. 2 the company's ${year} income may be exempt from CIT, unless it is a subsidiary or a linked company of an enterprise that doesn't qualify (only the owner knows). The tax here is not changed: confirm with an accountant.`,
        }
      : null,
  };
}
