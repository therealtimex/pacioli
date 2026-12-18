/**
 * Pacioli #109 (task vn11): which CIT rate the year before points to, as a
 * warning on get_cit_return. It never sets the rate: the tax is at 20% until
 * the owner gives one.
 *
 * Source: Decree 320/2025/NĐ-CP, Art. 11, in the consolidated text 19/VBHN-BTC,
 * Official Gazette No. 338, 19 June 2026, pp. 69–70, read as printed:
 * - (1) 20%, except (2), (3), (5) and the incentives of Art. 19;
 * - (2) 15% for total revenue of at most 3 billion đồng a year; (3) 17% above
 *   3 and up to 50 billion;
 * - (4) measured on the year before: sales less deductions, financial revenue
 *   and other income; (a) a year before shorter than 12 months is divided by
 *   its months in operation and multiplied by 12; (b) a company new this year
 *   goes by this year's revenue, expected, then actual; (c) neither rate is
 *   for a subsidiary or a related company whose related enterprise doesn't
 *   meet (2) or (3) itself.
 *
 * A cooperative: Art. 2(1) (pp. 29–30) calls every taxpayer it lists "doanh
 * nghiệp" for the whole decree, cooperatives and their unions among them (d),
 * so (2) and (3) are open to it on the same test. One in farming, forestry,
 * fishery or salt has rules of its own: income from growing, raising and
 * processing, and from salt, is exempt (Art. 4(1)), all its income is in a
 * disadvantaged area (Art. 4(2), pp. 37–38), and elsewhere the rest is at 10%
 * (Art. 19(2)(d), p. 89). The books don't tell the field or the area.
 *
 * Before this the warning read this year's net revenue alone, which the law
 * doesn't use. When the books hold nothing, or only some months, of the year
 * before, it says it can't tell.
 */
import { Fyo } from 'fyo';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import { storedCalendarDate } from 'utils/dates';
import { parseUnits, Units, ZERO } from '../decimal';

export const CIT_RATE_SOURCE = {
  text: 'Decree 320/2025/NĐ-CP, Art. 11 (consolidated text 19/VBHN-BTC, Official Gazette No. 338, 19 June 2026, pp. 69–70)',
  basis: 'read',
};
export const CIT_RATE_15_LIMIT = '3000000000';
export const CIT_RATE_17_LIMIT = '50000000000';

type Rate = 15 | 17 | 20;
/** Why the year before doesn't say. */
export type CitRateUnknown =
  | 'nothingBooked'
  | 'someMonths'
  | 'leftOut'
  | 'tt132';

const u = (v: string): Units => parseUnits(v) ?? ZERO;
const rateFor = (total: Units): Rate =>
  total <= u(CIT_RATE_15_LIMIT) ? 15 : total <= u(CIT_RATE_17_LIMIT) ? 17 : 20;

/** The year's months with something posted, openings and closings apart. */
async function bookedMonths(fyo: Fyo, year: number): Promise<string[]> {
  const apart = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: {
          entryType: ['in', [OPENING_ENTRY_TYPE, CLOSING_ENTRY_TYPE]],
        },
      })) as { name: string }[]
    ).map((j) => String(j.name))
  );
  const months = new Set<string>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'referenceType', 'referenceName'],
    filters: { reverted: false },
  })) as Record<string, unknown>[]) {
    const date = storedCalendarDate(r.date as string) ?? '';
    if (!date.startsWith(`${year}-`)) continue;
    if (
      r.referenceType === ModelNameEnum.JournalEntry &&
      apart.has(String(r.referenceName))
    )
      continue;
    months.add(date.slice(0, 7));
  }
  return [...months].sort();
}

/**
 * The warnings for `year` at the owner's `stated` rate (null: the general
 * 20%). `prior`: the year before's total revenue as citExemptionCheck reads
 * it (B02 lines 10 + 21 or 22 + 31).
 */
export async function citRateCheck(
  fyo: Fyo,
  year: number,
  o: {
    stated: number | null;
    related: boolean;
    cooperative: boolean;
    prior: {
      priorYear: number;
      // #116 piece 5: null for a micro-enterprise's Circular 132 year.
      priorYearRevenue: { total: string } | null;
      sourceIncomplete: boolean;
    };
  }
) {
  const { priorYear } = o.prior;
  const total = o.prior.priorYearRevenue?.total ?? '0';
  const knownTotal = o.prior.priorYearRevenue ? total : null;
  const months = await bookedMonths(fyo, priorYear);
  const booked = rateFor(u(total));
  // With months missing, the whole year was at least what is booked.
  const someMonths = months.length > 0 && months.length < 12;
  const unknown: CitRateUnknown | null = !o.prior.priorYearRevenue
    ? 'tt132'
    : !months.length
    ? 'nothingBooked'
    : o.prior.sourceIncomplete
    ? 'leftOut'
    : someMonths && booked !== 20
    ? 'someMonths'
    : null;
  const pointsTo: Rate | null = unknown ? null : booked;
  const lower = o.stated === 15 || o.stated === 17 ? o.stated : null;
  const tooLow =
    lower !== null &&
    (unknown === null || unknown === 'someMonths') &&
    booked > lower;

  const issues: Record<string, unknown>[] = [];
  const base = {
    basis: 'read',
    priorYear,
    priorYearTotal: knownTotal,
    months: months.length,
    pointsTo,
    stated: lower,
  };
  const at = lower
    ? `The tax here is at the ${lower}% given: check it before filing.`
    : 'The tax here is at the general 20%: state `rate` once the owner or an accountant confirms a lower one.';
  const revenue = `${priorYear}'s total revenue on the books (sales, financial revenue and other income) is ${total} đồng`;
  if (tooLow || (lower !== null && pointsTo !== null && pointsTo !== lower))
    issues.push({
      code: 'CIT_RATE_CHECK',
      why: 'differs',
      ...base,
      pointsTo: booked,
      message: `${revenue}${
        unknown ? ` in ${months.length} of 12 months` : ''
      }, which points to ${
        unknown ? 'at least ' : ''
      }${booked}%, not the ${String(
        lower
      )}% given (Decree 320/2025 Art. 11: 15% up to 3 billion, 17% up to 50 billion, measured on the year before). ${at}`,
    });
  else if (unknown && (o.stated === null || lower !== null))
    issues.push({
      code: 'CIT_RATE_CHECK',
      why: unknown,
      ...base,
      message: `${
        unknown === 'nothingBooked'
          ? `The books show nothing for ${priorYear}, so Pacioli can't tell whether 15% or 17% applies. A company that started in ${year} goes by its revenue in ${year}: at most 3 billion đồng for 15%, at most 50 billion for 17%.`
          : unknown === 'tt132'
          ? `${priorYear} is in a fiscal year still on Circular 132, for which Pacioli keeps no B02-DNSN, so it can't tell whether 15% or 17% applies: take ${priorYear}'s revenue from the statements filed for it.`
          : unknown === 'someMonths'
          ? `The books have entries in only ${months.length} of ${priorYear}'s 12 months (${total} đồng of revenue), so Pacioli can't tell whether 15% or 17% applies. A company that started during ${priorYear} divides its revenue by its months in operation and multiplies by 12; the month it was founded, converted, merged or split counts as a whole month (Art. 11(4)(a)).`
          : `${priorYear}'s revenue leaves out exchange differences Pacioli couldn't read in VND, so it can't tell whether 15% or 17% applies.`
      } ${at}`,
    });
  else if (o.stated === null && pointsTo !== null && pointsTo !== 20)
    issues.push({
      code: 'CIT_RATE_CHECK',
      why: 'lower',
      ...base,
      message: `${revenue}, so the ${pointsTo}% rate may apply (Decree 320/2025 Art. 11: 15% up to 3 billion, 17% up to 50 billion, measured on the year before). ${at}`,
    });
  if (o.related)
    issues.push({
      code: 'CIT_RATE_RELATED_COMPANY',
      basis: 'read',
      stated: lower,
      message: `A related party is marked for ${year}. 15% and 17% aren't for a subsidiary or a related company unless the company it is related to is within the same limits itself (Decree 320/2025 Art. 11(4)(c)). Ask the owner whether it is: the books can't tell. If it isn't, the rate is 20%. No figure here is changed.`,
    });
  // A rate such as 10% is the owner's own answer to this.
  if (o.cooperative && (lower !== null || [null, 20].includes(o.stated)))
    issues.push({
      code: 'CIT_RATE_COOPERATIVE',
      basis: 'read',
      stated: lower,
      message:
        "A cooperative has 15% and 17% on the same test as a company (Decree 320/2025 Art. 2(1)(d) and Art. 11). One in farming, forestry, fishery or salt may pay less: its income from growing, raising and processing produce and from salt may be exempt (Art. 4(1)), all its income may be exempt in a disadvantaged area (Art. 4(2)), and elsewhere the rest may be taxed at 10% (Art. 19(2)(d)). The books don't tell its field or area: ask an accountant. No figure here is changed.",
    });
  return {
    source: CIT_RATE_SOURCE,
    priorYear,
    priorYearTotal: knownTotal,
    monthsBooked: months,
    pointsTo,
    unknown,
    related: o.related,
    cooperative: o.cooperative,
    issues,
  };
}
