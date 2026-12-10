/**
 * Pacioli (#101 part 1, tools r152; plan-101-scorp.md §2, §5): the
 * read-only `get_shareholders`, an S corporation's shareholders on a day
 * and, over a fiscal year, each one's share-days and percentage (the K-1's
 * item G basis: per share, per day).
 *
 * No amounts (the lead's plan decision 3): K-1 box 1 comes with the Form
 * 1120-S summary, from page 1 line 22 in the books (part 2). The
 * allocation engine is models/sCorp/shareholding.ts `allocateByShareDays`.
 *
 * Shareholders are written by the owner on the approver surface
 * (POST /api/approvals/settings `shareholding`); an agent never writes
 * them, and may only say what to record.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  companyCountryCode,
  fiscalYearStartOn,
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { storedCalendarDate } from 'utils/dates';
import {
  holdingsOn,
  shareDaysOver,
  shareholdingHistory,
  shareholdingView,
} from 'models/sCorp/shareholding';
import { S_CORP, sCorpFromOnOrAfter, typeWords } from '../shareholding';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { fiscalYearRange } from './us990';

export const SHAREHOLDERS_RULE = {
  text: 'Items are allocated to a shareholder on a daily basis, by the shares held on each day; a shareholder who disposes of stock is a shareholder for the day of the disposition, so a buyer counts from the next day.',
  source:
    'Instructions for Form 1120-S (2025), "Shareholder’s Pro Rata Share Items", General Rule (https://www.irs.gov/instructions/i1120s); IRC §1377(a).',
};

export const SHAREHOLDERS_NOTE =
  'A preview for a US preparer to check. Pacioli files nothing. Shares and share-days only: the K-1 amounts come with the Form 1120-S summary.';

const input = s.object({
  asOf: s.optional(
    s.date(
      'The day to read the shareholders on (default: the company’s today).'
    )
  ),
  fiscalYear: s.optional(
    s.string({
      pattern: /^\d{4}$/,
      patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
      description:
        'A fiscal year, by the calendar year it begins in: each shareholder’s share-days and percentage over it. The company must be an S corporation on every day of it.',
    })
  ),
});
type Input = InferShape<typeof input.shape>;

/**
 * The first day of the fiscal year the company was set up in (the stored
 * fiscalYearStart, as a calendar day): the books begin there.
 */
export async function setupYearStart(fyo: Fyo): Promise<string | null> {
  const [stored] = await fyo.db.getSingleValues({
    fieldname: 'fiscalYearStart',
    parent: 'AccountingSettings',
  });
  const v = stored?.value;
  const iso =
    v instanceof Date
      ? storedCalendarDate(v) ?? ''
      : String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

function notAnSCorp(
  day: string,
  type: string | null,
  country: string,
  extra = '',
  sCorporationFrom: string | null = null
) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Shareholders are kept for a US S corporation (organization type "${S_CORP}"); this company ${
      country === 'us'
        ? // r152b (S3): the type in words; the id stays in details.
          `is ${typeWords(type)} on ${day}`
        : 'is not a US company'
    }.${extra} The owner sets the type in Settings (organizationType); an S corporation keeps the Standard chart.`,
    {
      reason: 'SHAREHOLDERS_NOT_AN_S_CORP',
      organizationType: type,
      countryCode: country,
      day,
      ...(sCorporationFrom ? { sCorporationFrom } : {}),
    }
  );
}

export const getShareholders: ReadTool = {
  name: 'get_shareholders',
  kind: 'read',
  description: `United States S corporations (#101, preview): the shareholders, as the owner recorded them (POST /api/approvals/settings shareholding; an agent never writes them, and may say what to record). Only for a US company of organization type "${S_CORP}" (BUSINESS_RULE_VIOLATION, details.reason SHAREHOLDERS_NOT_AN_S_CORP, otherwise). \`shareholders\`: each party's shares on \`asOf\` (default today) and percent of all shares, \`totalShares\`. With \`fiscalYear\` (the company must be an S corporation on every day of it), \`year\`: each shareholder's \`shareDays\` (Σ shares × days held) and \`percent\` of the year's items, per share, per day (each day's share of that day's shares, summed over the year: when the number of shares changes in the year, percent is not shareDays over the total share-days) (4 decimals; they add up to 100.0000 when every day has shareholders, else to the share of the days that had), with \`stretches\` (the days with the same holdings and their total shares) and \`daysWithoutShares\`. The day rule (\`rule\`, with its source): a seller is a shareholder on the day of the sale, so a buyer counts from the next day. \`history\`: every recorded change (party, shares from effectiveFrom, kind issued/transferred/correction, its changeDate, who recorded it and why; r152b: a change the owner withdrew stays, marked withdrawn, with who and why, and is no longer read). No amounts: the K-1 figures come with the Form 1120-S summary. ${SHAREHOLDERS_NOTE}`,
  input,
  async run(ctx, args: Input) {
    const fyo = ctx.fyo;
    const country = await companyCountryCode(fyo);
    const asOf = args.asOf ?? (await companyToday(fyo));
    const type = await organizationTypeOn(fyo, asOf);
    if (country !== 'us' || (type !== S_CORP && !args.fiscalYear)) {
      // tools r153 (Product/UX r152b S4-2): a held election, said with the
      // year to ask for.
      const sFrom =
        country === 'us' ? await sCorpFromOnOrAfter(fyo, asOf) : null;
      throw notAnSCorp(
        asOf,
        type,
        country,
        sFrom
          ? ` It becomes an S corporation on ${sFrom}; ask from that day (fiscalYear ${(
              await fiscalYearStartOn(fyo, sFrom)
            ).slice(0, 4)}, or asOf ${sFrom} or later).`
          : '',
        sFrom
      );
    }

    let range: { fromDate: string; toDate: string } | null = null;
    if (args.fiscalYear) {
      range = await fiscalYearRange(fyo, Number(args.fiscalYear));
      // tools r153 (verifier-2 r152 S4-2): a year before the books begin
      // isn't read as the company's (its type there is only the setup's).
      const booksFrom = await setupYearStart(fyo);
      if (booksFrom && range.toDate < booksFrom)
        throw fieldError(
          'fiscalYear',
          `Fiscal year ${args.fiscalYear} ended (${range.toDate}) before this company's books begin, on ${booksFrom}: Pacioli has no shareholders or type for it.`,
          'VALIDATION_ERROR',
          { reason: 'SHAREHOLDERS_BEFORE_THE_BOOKS', booksFrom }
        );
      // S corporation on every day: at the start, and after every change
      // of type inside the year.
      const days = [
        range.fromDate,
        ...(await organizationTypeHistory(fyo))
          .map((h) => h.effectiveFrom)
          .filter((d) => d > range!.fromDate && d <= range!.toDate),
      ];
      for (const d of days) {
        const t = await organizationTypeOn(fyo, d);
        if (t !== S_CORP)
          throw notAnSCorp(
            d,
            t,
            country,
            ` Fiscal year ${args.fiscalYear} runs ${range.fromDate} to ${range.toDate}, and share-days are counted over a year the company is an S corporation throughout (a year it elected in has two short tax years: the preparer's).`
          );
      }
    }

    const rows = await shareholdingHistory(fyo);
    const held = holdingsOn(rows, asOf);
    const total = [...held.values()].reduce((x, v) => x + v, 0);
    const year = range
      ? shareDaysOver(rows, range.fromDate, range.toDate)
      : null;
    return {
      asOf,
      shareholders: [...held].map(([party, shares]) => ({
        party,
        shares,
        percent: total ? ((shares * 100) / total).toFixed(4) : '0.0000',
      })),
      totalShares: total,
      ...(year
        ? {
            year: {
              fiscalYear: args.fiscalYear,
              ...year,
              shareholders: year.shareholders.map((x) => ({
                party: x.party,
                shareDays: x.shareDays,
                percent: x.percent,
              })),
            },
          }
        : {}),
      // r152b: withdrawn rows too, marked (they are no longer read).
      history: (await shareholdingHistory(fyo, true)).map(shareholdingView),
      rule: SHAREHOLDERS_RULE,
      note: SHAREHOLDERS_NOTE,
    };
  },
};
