/**
 * Pacioli (#116 round 116-5, agent r193): a micro-enterprise's status on a
 * day, for an agent: the regime of that day's fiscal year (TT132 before a
 * fiscal year starting 2026-07-01, TT58 from then: Q-116-2), the tax group
 * in force and its books (tools r145's microBooksOn), which of #109's
 * returns follow from the group's tax methods and whether Pacioli gives
 * them, and the eligibility note (Decree 80/2021, never a refusal) with
 * Decree 141's CIT exemption note, both on last fiscal year's figures.
 *
 * B01/B02-DNSN (groups 2 and 4, Art. 10; core-dev-2's 116-4) are named in
 * `statements`, read with get_statutory_form.
 */
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import { companyToday } from 'models/companyTimeZone';
import { calendarDateString } from 'models/posting/postingContent';
import { fiscalYearStartOn, organizationTypeOn } from 'models/organizationType';
import {
  MICRO_CIT_EXEMPTION,
  MICRO_SECTORS,
  MicroCitMethod,
  MicroSector,
  MicroVatMethod,
  microEligibility,
  microGroupOf,
} from 'regional/vnMicro';
import { booksStartDate } from 'reports/statements/ledger';
import { revenueVouchers } from '../books/revenue';
import { microBooksOn, microTaxGroupOn } from '../micro';
import { addDays, moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { ledgerRows } from './statements';

export interface MicroReturn {
  /** The tax and the method the group pays it by. */
  tax: 'VAT' | 'CIT';
  method: MicroVatMethod | MicroCitMethod;
  /** The return, as the plan names it; null where no form is settled. */
  form: string | null;
  /** The Pacioli read that gives it; null when none does yet. */
  tools: string[];
  /** Whether Pacioli gives it for a micro-enterprise today. */
  available: boolean;
  note: string;
}

/**
 * The returns the group's tax methods lead to (plan-116-micro row 116-5:
 * group 4 = 01/GTGT + 03/TNDN). Only what Pacioli gives is named as given;
 * the %-of-revenue methods' returns are not built and no form is guessed.
 */
export function microReturns(
  vat: MicroVatMethod,
  cit: MicroCitMethod
): MicroReturn[] {
  const out: MicroReturn[] = [];
  out.push(
    vat === 'deduction'
      ? {
          tax: 'VAT',
          method: vat,
          form: '01/GTGT',
          tools: ['get_vat_return', 'get_vat_invoice_list'],
          available: true,
          note: 'VAT by deduction: the monthly or quarterly 01/GTGT and its invoice lists (#109), read from the ledger as for any company.',
        }
      : {
          tax: 'VAT',
          method: vat,
          form: null,
          tools: [],
          available: false,
          note: 'VAT as a % of revenue: Pacioli has no return for this method yet, and which form it is under Circular 89/2026 is for an accountant. The revenue books (S1-DNSN, S2a-DNSN) show the revenue by business line.',
        }
  );
  out.push(
    cit === 'taxableIncome'
      ? {
          tax: 'CIT',
          method: cit,
          form: '03/TNDN',
          tools: ['get_cit_quarters'],
          available: false,
          note: 'CIT on taxable income: the annual 03/TNDN. get_cit_return reads line 50 of B02-DNN, which a micro-enterprise does not keep, so it refuses one until B02-DNSN is built (round 116-4); get_cit_quarters (the quarters’ provisional payments on 3334) reads the ledger and is given.',
        }
      : {
          tax: 'CIT',
          method: cit,
          form: null,
          tools: [],
          available: false,
          note: 'CIT as a % of revenue: Pacioli has no return for this method yet, and which form is for an accountant. S1-DNSN and S3a-DNSN show the revenue the tax is worked on.',
        }
  );
  return out;
}

/**
 * B01/B02-DNSN (Circular 58 Art. 10): groups 2 and 4 prepare and submit
 * them within `dueDays` of the year end; groups 1 and 3 submit none. Read
 * with get_statutory_form, whose answer carries `filing`.
 */
export function microStatementsOf(
  inForce: { vat: MicroVatMethod; cit: MicroCitMethod } | null
) {
  if (!inForce)
    return {
      due: null,
      forms: [],
      dueDays: null,
      tool: null,
      note: 'No tax group set: which statements are due follows from the group.',
    };
  const row = microGroupOf(inForce.vat, inForce.cit);
  return row.statements
    ? {
        due: true,
        forms: [...row.statements.forms],
        dueDays: row.statements.dueDays,
        tool: 'get_statutory_form',
        note: `Group ${row.group}: B01-DNSN and B02-DNSN, prepared and submitted within ${row.statements.dueDays} days of the fiscal year's end (Circular 58 Art. 10(1)(a)). Read each with get_statutory_form (form VN-B01-DNSN, VN-B02-DNSN); its \`filing\` says when they are due.`,
      }
    : {
        due: false,
        forms: [],
        dueDays: null,
        tool: null,
        note: `Group ${row.group}: no financial statements to submit (Circular 58 Art. 10(1)(b)).`,
      };
}

const input = s.object({
  operatedAllYear: s.optional(
    s.boolean(
      "The owner's answer to lastFiscalYear.question (agent r195): true if the company operated from the first day of last fiscal year, false if it was founded during it. Only read when the books start after that day and setup's fiscal year started by then."
    )
  ),
  asOf: s.optional(
    s.date('The day (default the company’s today): its type, group and regime.')
  ),
  sector: s.optional(
    s.enum(
      MICRO_SECTORS,
      'For the eligibility note: the main registered business line’s sector (Decree 80/2021 Điều 6). Pacioli keeps no sector; give it, or the note says it is missing.'
    )
  ),
  insuredHeadcount: s.optional(
    s.quantity(
      'For the eligibility note: the average insured employees over last year’s months (Điều 7), as the owner states it (a non-negative number; an average may have decimals).'
    )
  ),
});
type Input = InferShape<typeof input.shape>;

/** The last calendar quarter end strictly before `day`. */
export function quarterEndBefore(day: string): string {
  const y = Number(day.slice(0, 4));
  const ends = [
    `${y - 1}-12-31`,
    `${y}-03-31`,
    `${y}-06-30`,
    `${y}-09-30`,
    `${y}-12-31`,
  ];
  return ends.filter((e) => e < day).pop()!;
}

/**
 * Last fiscal year's figures for the notes, from the ledger. Revenue (511)
 * and capital are net, as the ledger holds them: not B02's gross line 01,
 * nor grossed up as B01 shows a balance on the other side.
 *
 * A full year (the books started by last fiscal year's first day): its 511
 * revenue, or none when it is zero (Điều 9(2): no revenue yet, capital
 * alone), and the capital at its end. Under a year (tools-dev's S3s on
 * r193): no revenue, and the capital at the last quarter end before asOf
 * (Điều 8(2)), or none when the books hadn't started by then.
 */
async function lastYearFigures(
  fyo: Fyo,
  asOf: string,
  operatedAllYear?: boolean
) {
  const start = await fiscalYearStartOn(fyo, asOf);
  const prevStart = `${Number(start.slice(0, 4)) - 1}${start.slice(4)}`;
  const prevEnd = addDays(start, -1);
  const sum = (vs: { net: Money }[]) =>
    vs.reduce((a, v) => a.add(v.net), fyo.pesa(0));
  // Điều 9: revenue from goods and services (511); Decree 141: the total
  // (511, 515 financial income, 711 other income). Closing entries left out.
  const revenue = sum(await revenueVouchers(fyo, prevStart, prevEnd));
  const totalRevenue = sum(
    await revenueVouchers(fyo, prevStart, prevEnd, ['511', '515', '711'])
  );
  const booksStart = await booksStartDate(fyo);
  // A full year when the books start by its first day. When they start
  // later but setup's fiscal year started by then, Pacioli can't tell a
  // company that operated all year (and posted from, say, June) from one
  // founded mid-year: AccountingSettings.fiscalYearStart is the year it
  // was set up in, never the founding (verifier-2 r127 S3-2, agent r195).
  // Then fullYear is null with a question for the owner, unless the agent
  // passes the owner's answer (operatedAllYear). Never a guess.
  const setupStart = calendarDateString(
    await fyo.getValue('AccountingSettings', 'fiscalYearStart')
  );
  const onlySetup =
    booksStart !== null &&
    booksStart > prevStart &&
    booksStart <= prevEnd &&
    setupStart !== null &&
    setupStart <= prevStart;
  const fullYearBasis: 'booksStart' | 'owner' | null =
    booksStart !== null && booksStart <= prevStart
      ? 'booksStart'
      : onlySetup && operatedAllYear === true
      ? 'owner'
      : null;
  const fullYear: boolean | null =
    fullYearBasis !== null
      ? true
      : onlySetup && operatedAllYear === undefined
      ? null
      : false;
  const capitalAsOf =
    fullYear === null ? null : fullYear ? prevEnd : quarterEndBefore(asOf);
  // Điều 8: total capital (nguồn vốn), read as the total of the assets it
  // equals on balanced books.
  const roots = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'rootType'],
      })) as Record<string, unknown>[]
    ).map((a) => [String(a.name), String(a.rootType)])
  );
  let capital: Money | null = null;
  if (
    capitalAsOf !== null &&
    booksStart !== null &&
    booksStart <= capitalAsOf
  ) {
    capital = fyo.pesa(0);
    for (const e of await ledgerRows(fyo, {}, undefined, capitalAsOf))
      if (roots.get(e.account) === 'Asset')
        capital = capital.add(e.debit ?? 0).sub(e.credit ?? 0);
  }
  const posted = (await ledgerRows(fyo, {}, prevStart, prevEnd)).length > 0;
  return {
    prevStart,
    prevEnd,
    posted,
    fullYear,
    fullYearBasis,
    setupStart,
    booksStart,
    question:
      fullYear === null
        ? {
            id: 'OPERATED_ALL_YEAR' as const,
            ask: {
              en: `Did the company operate from ${prevStart}, the first day of last fiscal year (set up in Pacioli then, first posting ${booksStart}), or was it founded during that year?`,
              vi: `Doanh nghiệp có hoạt động từ ngày ${prevStart}, ngày đầu năm tài chính trước (thiết lập trong Pacioli từ đó, bút toán đầu tiên ngày ${booksStart}), hay được thành lập trong năm đó?`,
            },
            why: 'Decree 80/2021 Điều 9(2): a company under a year old is judged by capital alone. Pacioli knows the year the books were set up in, not when the company was founded.',
            answerWith:
              'operatedAllYear: true (operated all year) or false (founded during the year)',
          }
        : null,
    revenue,
    totalRevenue,
    // The figures the note is worked on.
    eligibilityRevenue: fullYear === true && !revenue.isZero() ? revenue : null,
    capital,
    capitalAsOf,
  };
}

export async function microStatus(fyo: Fyo, args: Input) {
  const asOf = args.asOf ?? (await companyToday(fyo));
  const organizationType = await organizationTypeOn(fyo, asOf);
  const micro = organizationType === 'micro';
  const year = await lastYearFigures(fyo, asOf, args.operatedAllYear);
  const n = (m: Money) => Number(moneyToString(m));
  const eligibility = microEligibility({
    sector: args.sector ?? null,
    insuredHeadcount: args.insuredHeadcount ?? null,
    revenue: year.eligibilityRevenue ? n(year.eligibilityRevenue) : null,
    capital: year.capital ? n(year.capital) : null,
  });
  const exemptByFigures = year.posted
    ? year.totalRevenue.lte(fyo.pesa(MICRO_CIT_EXEMPTION.maxRevenue))
    : null;
  const books = micro ? await microBooksOn(fyo, asOf) : null;
  const inForce = micro ? (await microTaxGroupOn(fyo, asOf)).inForce : null;
  return {
    asOf,
    organizationType,
    micro,
    // The regime, group and books: only on a day the company is micro.
    ...(books
      ? {
          regime: books.regime,
          fiscalYearStart: books.fiscalYearStart,
          regimeNote: books.regimeNote,
          group: books.group,
          groupWords: books.groupWords,
          vat: inForce?.vat ?? null,
          cit: inForce?.cit ?? null,
          books: books.books,
          optionalBooks: books.optionalBooks,
          ...('missing' in books ? { missing: books.missing } : {}),
          // agent r196 (tools r147b): before the first day a group may
          // apply, that day and the group set from it (null: none yet, and
          // `missing` asks for one).
          ...('earliestFrom' in books && books.earliestFrom
            ? { earliestFrom: books.earliestFrom, next: books.next ?? null }
            : {}),
          returns: inForce ? microReturns(inForce.vat, inForce.cit) : [],
          // agent r194 (verifier-2 r126 S3 5; 116-4 merged): the statements
          // the group prepares and submits (Circular 58 Art. 10).
          statements: microStatementsOf(inForce),
        }
      : {}),
    lastFiscalYear: {
      fromDate: year.prevStart,
      toDate: year.prevEnd,
      posted: year.posted,
      // True: the books start by its first day, or the owner says it
      // operated all year; false: under a year; null: not known (only
      // setup's fiscal year says so), with `question`.
      fullYear: year.fullYear,
      // 'booksStart', 'owner' (operatedAllYear: true) or null.
      fullYearBasis: year.fullYearBasis,
      booksStart: year.booksStart,
      setupFiscalYearStart: year.setupStart,
      ...(year.question ? { question: year.question } : {}),
      revenue: moneyToString(year.revenue),
      totalRevenue: moneyToString(year.totalRevenue),
    },
    eligibility: {
      ...eligibility,
      // tools-dev's Decree 80 reading is from a reproduction and from
      // memory (lead, r193): the note stays a preview.
      status: 'preview' as const,
      inputs: {
        sector: args.sector ?? null,
        insuredHeadcount: args.insuredHeadcount ?? null,
        // Null: no revenue for the note (zero 511, or under a year:
        // Điều 9(2), capital alone).
        revenue: year.eligibilityRevenue
          ? moneyToString(year.eligibilityRevenue)
          : null,
        // Null: the books hadn't started by capitalAsOf, or fullYear is
        // not known (its question first).
        capital: year.capital ? moneyToString(year.capital) : null,
        // Last fiscal year's end for a full year, else the last quarter
        // end before asOf (Điều 8(2)); null while fullYear is not known.
        capitalAsOf: year.capitalAsOf,
      },
    },
    citExemption: {
      maxRevenue: String(MICRO_CIT_EXEMPTION.maxRevenue),
      from: MICRO_CIT_EXEMPTION.from,
      basis: MICRO_CIT_EXEMPTION.basis,
      note: MICRO_CIT_EXEMPTION.note,
      lastYearTotalRevenue: moneyToString(year.totalRevenue),
      // A note only (Q-116-5): a subsidiary or linked company is excluded,
      // which only the owner knows.
      atMostByFigures: exemptByFigures,
    },
  };
}

export const getMicroStatusTool: ReadTool = {
  name: 'get_micro_status',
  kind: 'read',
  description:
    "Vietnam (#116, agent r193, preview): a company's micro-enterprise status on a day (`asOf`, default today). Always: `organizationType` and `micro` on that day; `lastFiscalYear` (the fiscal year before asOf's: revenue 511 and totalRevenue 511 + 515 + 711, net as the ledger holds them (not B02's gross line 01), closing entries left out; `posted`; `fullYear`: true when the books started by its first day, or the owner says it operated all year (`operatedAllYear`); null when only setup's fiscal year says so (it can't tell a company founded mid-year), with `question` OPERATED_ALL_YEAR for the owner and no figures guessed; with `fullYearBasis` (booksStart, owner), `booksStart` and `setupFiscalYearStart`); `eligibility` (status preview), Decree 80/2021's micro criteria (sector, insured headcount, revenue or capital; `verdict` meets, doesNotMeet or unknown, with reasons and words in en, vi and pl) as a note, never a refusal: the company declares its own size (Điều 10). Its `inputs`: revenue is last year's 511, or null when it is zero or the company is under a year old (Điều 9(2): capital alone); capital is the total assets (net, which the total sources equal on balanced books, not grossed up as B01 shows) at `capitalAsOf`: last fiscal year's end for a full year, else the last quarter end before asOf (Điều 8(2)), null when the books hadn't started by then or while fullYear is unknown (verdict unknown). Pacioli keeps no sector or headcount: give `sector` and `insuredHeadcount`, or the note says they are missing. `citExemption`: Decree 141/2026's CIT exemption at a last-year total revenue of at most 1 billion đồng, a note only (Q-116-5). On a day the company is micro, also: `regime` (TT132 for a fiscal year that began before 2026-07-01, with `regimeNote`: Pacioli has no Circular 132 books; TT58 after), `group` (1–4, null with `missing` words when none is set; before the first day a group may apply, `earliestFrom` and `next`, the group set from then, agent r196) with `groupWords`, `vat` and `cit` methods, `books` (the group's DNSN books) and `optionalBooks`, and `returns`: for each tax, the return its method leads to and whether Pacioli gives it (`available`, `tools`): VAT by deduction 01/GTGT (get_vat_return); CIT on taxable income 03/TNDN, refused by get_cit_return until B02-DNSN is built (get_cit_quarters is given); a % of revenue method has no return in Pacioli and no form is named. `statements` (agent r194): for groups 2 and 4, B01-DNSN and B02-DNSN due within 90 days of the year end, read with get_statutory_form (its `filing` says when); groups 1 and 3 submit none (Art. 10). Only the owner sets the type and the group (POST /api/approvals/settings).",
  input,
  async run(ctx, args: Input) {
    return microStatus(ctx.fyo, args);
  },
};
