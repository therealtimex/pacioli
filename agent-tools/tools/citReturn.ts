/**
 * Pacioli (#109 part 3, agent r184, preview): `get_cit_return`, Vietnam's
 * annual corporate income tax finalisation, 03/TNDN, by the form's
 * indicators, from the books. Read-only; Pacioli never files it.
 *
 * Read in Circular 89/2026/TT-BTC's signed text (PDF sha256 497962ba…216d):
 * - the form 03/TNDN, pp. 270–273 ("Áp dụng đối với phương pháp doanh thu -
 *   chi phí"): A1; B1 = B2+…+B7; B8 = B9+…+B12; B13 = A1+B1−B8 = B14+B15;
 *   C1 = B14 … C4 = C1−C2−C3, C6 = C4−C5 = C7+C8, C9 = C7×C7a + C8×C8a,
 *   C17 = C9−C10−C14−C15−C16; D (real estate); E = E1+E2+E5; G = G1+…+G5;
 *   H1 = E1+E5−G2; I1 = E1+E5−G1−G2;
 * - its note 3 (p. 273): G2 is the CIT paid provisionally for the year up to
 *   the finalisation's filing deadline ("from 01/01/2026 to 31/3/2027" for
 *   2026);
 * - the appendices, pp. 274–299: 03-2 (losses), 03-3A/3C/3D (incentives),
 *   03-4 (tax paid abroad), 03-5 (real estate), 03-6 (the science fund),
 *   03-8/8A/8B/8C (provinces), 03-9 (provisional tax on real estate
 *   collected by progress, p. 298). None is filled from the books: each is
 *   named in `notFilled`.
 *
 * The rates: Decree 320/2025 Art. 11, read (citRateCheck.ts). 20% is the
 * general rate (C7a); a rate stated otherwise (15% or 17% by the year
 * before's revenue) goes to C8/C8a, "thuế suất không ưu đãi khác", by the
 * label's reading.
 *
 * From the books:
 * - A1: B02-DNN line 50, profit before tax (closing entries left out);
 * - B4: the year's net expense on the accounts the caller names as
 *   non-deductible (`nonDeductibleAccounts`; the chart marks none);
 * - G1: an overpayment on 3334 at 1 January; G2: get_cit_quarters' payments
 *   that settle the year's own amounts, dated by 31 March of the next year.
 */
import { taxDeadline } from 'regional/vnTaxDeadlines';
import { parseUnits, roundHalfAwayFromZero, Units, ZERO } from '../decimal';
import { firstYearsIssue } from '../firstYears';
import { earlierLosses, LOSSES_IF_EXEMPT } from '../earlierLosses';
import {
  earlierEntryOf,
  earlierLossesTaken,
  resultOf,
} from '../earlierReturns';
import { savedEarlierReturns } from '../earlierReturnsEntry';
import { earlierStopWords } from '../earlierReturnsWords';
import { costNotByBank } from '../notByBank';
import { AgentToolError } from '../errors';
import { joinWords, lateBills } from '../lateBills';
import { wrongAmountList } from '../wrongAmounts';
import { dateToISO } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { requireVietnam } from './payroll';
import { TAX_RETURN_PREVIEW_NOTE } from './pitReturn';
import {
  checkNonDeductibleCode,
  citRateOf,
  citReturnChoicesFor,
  sayingSavedChoice,
} from '../citReturnChoices';
import { vatMethodNotSaved } from '../vatMethod';

/**
 * agent r188 (ui r144): a G2 payment's document type, so a page can link it.
 * Null when the payment row has none (agent r189, verify2 r121 S4 2), never
 * "undefined".
 */
export function g2SchemaName(payment: unknown): string | null {
  const v = (payment as { schemaName?: unknown } | null)?.schemaName;
  return typeof v === 'string' && v ? v : null;
}
import { findForm } from 'regional/forms';
import { organizationTypeOn } from 'models/organizationType';
import { assertFormForCompany, readStatutoryForm } from './forms';
import { getTrialBalance } from './trialBalance';
import {
  assertMicroCitReturnYear,
  citIncomeForm,
  operatingProfit,
  TbAccountRow,
  vndStatementForm,
} from '../cit/incomeStatement';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import {
  prepareCitVnd,
  citVndIncomeStatement,
  citVndIssues,
} from '../cit/vndFigures';
import { readCitQuarters } from './citQuarters';
import { taxMoney as money } from './taxLedger';
import { CIT_RATE_SOURCE, citRateCheck } from './citRateCheck';
import { hasRelatedParty, interestCapBlock } from './interestCap';
import { filingsOf } from 'models/regionalModels/vn/profitRemittance';

/** Issue 400: money that came back, by the entry. */
type CameBack = { name: string; date: string; amount: string };
/** The quarter reader fields consumed by annual finalisation. */
interface QuarterPayment {
  schemaName?: unknown;
  name: string;
  date: string;
  settles?: Record<string, string>;
}
interface QuarterRead {
  ledger: Record<string, unknown> & { payments: QuarterPayment[] };
  vndLedger?: Record<string, unknown> & { payments: QuarterPayment[] };
  openingOwed: { overpaid?: string; takenBack?: CameBack[] };
  cameBackLater?: CameBack[];
  quarters: { setAside: string }[];
  exemption?: {
    priorYear: number;
    priorYearRevenue: { total: string } | null;
    sourceIncomplete: boolean;
  } | null;
  issues: { code: string; [key: string]: unknown }[];
  yearTotals: { requiredShare: unknown; meetsShare: boolean | null };
}

export const CIT_RETURN_SOURCE = {
  read: 'Circular 89/2026/TT-BTC, the signed text: form 03/TNDN pp. 270–273 (indicators and formulas; note 3 on G2), appendices pp. 274–299',
  rates: CIT_RATE_SOURCE.text,
};

/** The general rate, C7a: Decree 320/2025 Art. 11(1). */
export const CIT_GENERAL_RATE = { percent: 20, basis: 'read' };

/**
 * #235 (finance-architect via the lead): 03/TNDN's I1 = E1 + E5 − G1 − G2
 * (the form's own formula). E5 is 0 while the books don't tell it; the tax
 * calendar uses this too, with G2 cut at its as-at day.
 */
export function citI1(p: {
  e1: Units;
  e5: Units;
  g1: Units;
  g2: Units;
}): Units {
  return p.e1 + p.e5 - p.g1 - p.g2;
}

/**
 * Task co1 (finance-architect's reading of Decree 441/2026): Pacioli adds
 * no purchase paid in cash, so [B4] can be too low. Said with [B4] always;
 * issue 293 names the ones it finds beside it.
 */
export const CIT_CASH_NOT_CHECKED =
  "Purchases of 5 million đồng or more paid in cash may not be deductible (Decree 320/2025 Art. 9(1), amended by Decree 441/2026). Pacioli names those it finds and doesn't add them. It can't see cash paid into the supplier's own bank account, or a purchase entered only as a journal entry. Ask your accountant.";

/**
 * Issue 270: income a cooperative puts into its indivisible fund is exempt.
 * How much is the accountant's to say (VN-Q33), so no figure.
 */
export const C2_COOPERATIVE_NOTE =
  'Income put into the indivisible fund is exempt (Decree 320/2025, Art. 4(12)). Pacioli doesn’t fill it in. Ask your accountant.';

const NOT_FILLED: { id: string; label: string; why: string }[] = [
  [
    'B2',
    'Các khoản điều chỉnh tăng doanh thu',
    'revenue adjustments for tax: not marked in the books',
  ],
  [
    'B3',
    'Chi phí của phần doanh thu điều chỉnh giảm',
    'not marked in the books',
  ],
  [
    'B5',
    'Thuế thu nhập đã nộp cho phần thu nhập nhận được ở nước ngoài',
    'tax paid abroad (03-4): not in the books',
  ],
  [
    'B6',
    'Điều chỉnh tăng lợi nhuận do xác định giá thị trường đối với giao dịch liên kết',
    'related-party pricing: not in the books',
  ],
  [
    'B7',
    'Các khoản điều chỉnh làm tăng lợi nhuận trước thuế khác',
    'not marked in the books',
  ],
  [
    'B9',
    'Giảm trừ các khoản doanh thu đã tính thuế năm trước',
    'not marked in the books',
  ],
  [
    'B10',
    'Chi phí của phần doanh thu điều chỉnh tăng',
    'not marked in the books',
  ],
  [
    'B11',
    'Chi phí lãi vay không được trừ kỳ trước được chuyển sang kỳ này',
    'related-party interest cap: not in the books',
  ],
  [
    'B12',
    'Các khoản điều chỉnh làm giảm lợi nhuận trước thuế khác (B12a: nghiên cứu và phát triển)',
    'not marked in the books',
  ],
  [
    'B15',
    'Thu nhập chịu thuế từ hoạt động chuyển nhượng BĐS',
    'real estate apart (03-5): the books don’t tell it; all taxable income is in B14',
  ],
  ['C2', 'Thu nhập miễn thuế', 'exempt income: not marked in the books'],
  [
    'C3',
    'Chuyển lỗ và bù trừ lãi, lỗ (C3a, C3b)',
    'losses carried forward (03-2): from earlier years’ finalisations, not the books',
  ],
  [
    'C5',
    'Trích lập quỹ khoa học công nghệ',
    'the science and technology fund (03-6)',
  ],
  ['C10', 'Thuế TNDN được ưu đãi (C11, C12, C13)', 'incentives (03-3A/3C/3D)'],
  ['C14', 'Thuế TNDN được miễn, giảm theo Hiệp định thuế', 'tax treaties'],
  ['C15', 'Thuế TNDN được miễn, giảm theo từng thời kỳ', 'not in the books'],
  [
    'C16',
    'Thuế TNDN đã nộp đối với thu nhập ở nước ngoài được trừ',
    'tax paid abroad (03-4)',
  ],
  [
    'D',
    'Thuế TNDN phải nộp từ hoạt động chuyển nhượng BĐS (D1–D8)',
    'real estate (03-5)',
  ],
  [
    'E2',
    'Thuế TNDN từ hoạt động chuyển nhượng BĐS (E3, E4)',
    'real estate (03-5, 03-9)',
  ],
  ['E5', 'Thuế TNDN phải nộp khác (E6)', 'not in the books'],
  [
    'G3',
    'Thuế TNDN nộp thừa kỳ trước của hoạt động chuyển nhượng BĐS',
    'real estate',
  ],
  [
    'G4',
    'Thuế TNDN đã tạm nộp trong năm của hoạt động chuyển nhượng BĐS',
    'real estate',
  ],
  [
    'G5',
    'Thuế TNDN đã tạm nộp … chuyển nhượng cơ sở hạ tầng, nhà có thu tiền theo tiến độ',
    'real estate by progress (03-9)',
  ],
].map(([id, label, why]) => ({ id, label, why }));

export const CIT_RETURN_APPENDICES = [
  '03-2/TNDN losses carried forward (p. 274)',
  '03-3A, 03-3C, 03-3D/TNDN incentives',
  '03-4/TNDN tax paid abroad',
  '03-5/TNDN real-estate transfers',
  '03-6/TNDN the science and technology fund',
  '03-8, 03-8A, 03-8B, 03-8C/TNDN allocation to provinces',
  '03-9/TNDN provisional tax on real estate collected by progress (p. 298)',
].map((form) => ({
  form,
  filled: false,
  why: 'The books don’t tell it: an accountant prepares it where it applies.',
}));

const citReturn = s.object({
  year: s.int({
    min: 2000,
    max: 2100,
    description:
      'The tax year (calendar). From 2026: the first year finalised on Circular 89/2026’s 03/TNDN; earlier years are refused.',
  }),
  rate: s.optional(
    s.string({
      // #130: "" is the general 20% for this answer, over a saved rate.
      min: 0,
      max: 6,
      description:
        'The CIT rate in percent when it isn’t the general 20% (e.g. "15" or "17" by the year before’s revenue, Decree 320/2025 Art. 11). Goes to C8/C8a. An empty string: the general 20% for this answer, over the owner’s saved rate.',
    })
  ),
  nonDeductibleAccounts: s.optional(
    s.array(s.string({ max: 40 }), {
      max: 50,
      description:
        'Expense account codes whose year’s amounts are non-deductible (B4), e.g. a sub-account of 811 for fines. A code takes its sub-accounts; an account under two codes (811 and 8111) counts once. The chart marks none by itself. 821 (the CIT expense) or a code taking it in is refused: [A1] is the profit before tax, so 821 never reduced it.',
    })
  ),
  // #111 P3 (core2 r184): the related-party interest cap's accounts.
  interestAccounts: s.optional(
    s.array(s.string({ max: 40 }), {
      max: 50,
      description:
        'The 635 sub-accounts that hold loan interest, for the interest cap (#111 P3; Decree 255/2026 Art. 16(3)). A code takes its sub-accounts. A code not under 635 is refused.',
    })
  ),
  interestIncomeAccounts: s.optional(
    s.array(s.string({ max: 40 }), {
      max: 50,
      description:
        'The 515 sub-accounts that hold interest on deposits and loans, netted against interestAccounts. None named: nothing is netted (515 also holds exchange gains and dividends). A code not under 515 is refused.',
    })
  ),
  priorYearInQ1: s.optional(
    s.string({
      max: 40,
      isAmount: true,
      description:
        'As get_cit_quarters: an earlier year’s tax booked in Q1, left out of G2.',
    })
  ),
  citAccount: s.optional(
    s.string({ max: 40, description: 'The CIT payable account; default 3334.' })
  ),
  fctPayments: s.optional(
    s.array(s.string({ min: 1, max: 140 }), {
      max: 500,
      description:
        'As get_cit_quarters (agent r186): the payments from 3334 that pay a foreign contractor’s CIT withheld, left out of G2; an empty list says there are none. Not passed: the payments the owner saved for the year on the CIT quarters page (#128, choices.fctPayments).',
    })
  ),
});
type CitReturnArgs = InferShape<typeof citReturn.shape>;

const u = (v: unknown): Units => parseUnits(v) ?? ZERO;
const pos = (v: Units) => (v > ZERO ? v : ZERO);

function ind(
  id: string,
  label: string,
  value: Units | string | number | null,
  extra: Record<string, unknown> = {}
) {
  return {
    id,
    label,
    value:
      typeof value === 'bigint' ? money(value) : value === null ? null : value,
    ...extra,
  };
}

export async function fiscalYearStartsJanuary(
  ctx: ToolContext
): Promise<boolean> {
  // The stored calendar date, as budgets.ts reads it (a Date made in one
  // time zone reads as the day before in another).
  const [stored] = await ctx.fyo.db.getSingleValues({
    fieldname: 'fiscalYearStart',
    parent: 'AccountingSettings',
  });
  const start = dateToISO(stored?.value);
  return !start || start.slice(5) === '01-01';
}

/** The first year finalised on Circular 89/2026's 03/TNDN. */
export const CIT_RETURN_FROM_YEAR = 2026;

/** Issue 277: [C3a] is from what the owner entered, not from the books. */
const EARLIER_BASIS = {
  basis: 'stated',
  from: 'the earlier returns as the owner entered them (appendix 03-2)',
};

export const getCitReturnTool: ReadTool = {
  name: 'get_cit_return',
  kind: 'read',
  description:
    'Vietnam (#109 part 3, preview): the annual corporate income tax finalisation, 03/TNDN (Circular 89/2026/TT-BTC form, pp. 270–273), for a calendar `year` from 2026, read-only, by the form’s indicators with their Vietnamese labels. From the books: A1 the accounting profit before tax (B02-DNN line 50); B4 the non-deductible expenses on the accounts named in `nonDeductibleAccounts` (the chart marks none), with `notChecked`: purchases of 5 million đồng or more paid in cash, which Pacioli doesn’t check and which may not be deductible (tell the Human to ask an accountant); B13 = A1 + B1 − B8, all in B14; C4 taxable income (a loss is 0, with `loss` for 03-2 in later years); C7/C7a at the general 20%, or C8/C8a at a stated `rate` (Decree 320/2025 Art. 11); C9 = C17 = E1 = E the tax; G1 an overpayment on 3334 at 1 January; G2 the provisional payments for the year (get_cit_quarters’ payments settling the year’s own amounts, dated by 31 March of the next year: the form’s note 3); I1 = E1 + E5 − G1 − G2, `result` payable or overpaid. `notFilled` names every indicator the books don’t tell (for a cooperative C2 has a `note`, #270: income put into the indivisible fund is exempt, Decree 320/2025 Art. 4(12); tell the Human to ask an accountant for the amount), `appendices` the 03-2 … 03-9 appendices (none filled). `provisional`: get_cit_quarters’ 80% check against E (CIT_PROVISIONAL_SHORT, secondary). Issues: CIT_RATE_CHECK, by the year before’s total revenue (B02 10 + 21 or 22 + 31; Decree 320/2025 Art. 11: 15% up to 3 billion đồng, 17% up to 50): `why` lower (a lower rate may apply), differs (a stated 15 or 17 isn’t the one it points to), nothingBooked, someMonths or leftOut (it can’t be told); CIT_RATE_RELATED_COMPANY with a related party in the year: neither rate applies unless that company is within the limits too, so ask the owner (Art. 11(4)(c)); CIT_RATE_COOPERATIVE for a cooperative: the same two rates, but farming, forestry, fishery or salt may be exempt or at 10% (Art. 4, 19(2)(d)); `rateCheck` has the figures, and the tax stays at 20% until a rate is stated; CIT_EARLIER_LOSSES in a year with a profit when the books show a loss of earlier years (`balance` on 421 when the year or the books begin, `years` with a loss, or both, which can be the same loss): the return takes none of it off, so tell the Human its message before they pay (`words` has the first part in en, vi and pl, `rules` the rest: the law leaves no choice of amount, the last return for the oldest year, a year that took off less than it could), and never work out the amount yourself: only the owner, signed in, can enter on the return’s page what the returns of the five years before showed; then `earlierReturns` has the entry, `taken` ([C3a]) and the `lines` of 03-2, or `stops`, and CIT_EARLIER_LOSSES_NOT_TAKEN says why nothing is taken off: tell the Human. Until then C4, E and I1 stay as before any loss, and the accountant says what to pay; CIT_MAY_BE_EXEMPT when the prior year’s total revenue (B02-DNN 10 + 21 + 31) is at most 1 billion đồng (Decree 141/2026 Art. 2, `exemption`, basis "reproduction"): the tax is not changed, since a subsidiary or linked company of a non-exempt one is excluded and only the owner knows. `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files. #111 P3 (core2 r184): a company with a related party (#111 P2) also gets `interestCap`, the interest cap of Decree 255/2026 Art. 16(3) as a preview block: from `interestAccounts` (635) and `interestIncomeAccounts` (515), B02 line 30 and the year’s 214 credits, the base, the cap (30%; 0 when the base is 0 or below), `over` and a note; until interestAccounts is given, a `prompt`. No figure on the form moves: where the excess goes is the accountant’s. Task fx111: exchange differences Pacioli posted itself on the named accounts (a foreign-currency entry’s generated exchange line, a revaluation’s lines) are left out of the interest, shown as their own rows (interestAccountsTotal, exchangeLosses, interestIncomeAccountsTotal, exchangeGains) with exchangeDifferences { losses, gains, entries } and exchangeNote; one entered by hand still counts. #130: a choice not passed (nonDeductibleAccounts, interestAccounts, interestIncomeAccounts, rate, priorYearInQ1) is the owner’s saved one from the CIT page (the accounts per company, the rate and the Q1 amount per year); a passed one wins, for this answer only (an empty list: none; an empty rate: the general 20%, unstated). A refusal at a saved list says so (details.savedChoice). `choices` names each one’s value and `from`: argument, saved (with savedOn and actionId) or none. Vietnamese companies: form figures, saved choices and payment allocations remain VND. Foreign books use per-document VND figures, with source histories in vndFrom and a separate books-currency ledger check. Missing source rates refuse together; exchange differences are listed separately and omitted pending accountant confirmation; a company on Circular 99 (organization type tt99, #110; agent r187): A1 and the net revenue are its own B02-DN’s lines 50 and 10, and the exemption check reads B02-DN 10 + 22 + 31; #116 (task vn12): a micro-enterprise at the year’s end (Circular 58): A1 is its B02-DNSN line 03, the prior year’s revenue for the rate and exemption checks its line 01 (511, 515 and 711 together; for a prior year that wasn’t micro, that year’s own form), a prior year on Circular 132 is not read (CIT_EXEMPTION_PRIOR_TT132 from get_cit_quarters, CIT_RATE_CHECK why tt132), and the interest cap’s profit B02-DNN line 30’s accounts (511, 515 less 632, 635, 642) from the trial balance; it is given only for a year that is micro all year, on Circular 58 and in tax groups paying CIT on taxable income (2 or 4, or moving between them), else BUSINESS_RULE_VIOLATION with details.reason CIT_RETURN_TYPE_CHANGED (became micro during the year), CIT_RETURN_TT132_YEAR (a fiscal year begun before 2026-07-01), CIT_RETURN_NO_TAX_GROUP (none for part of the year), CIT_RETURN_TAX_GROUP_CHANGED (CIT as a % of revenue for part of the year; `groups`) or CIT_RETURN_CIT_ON_REVENUE (groups 1 and 3: which return they file isn’t known; their CIT is on get_micro_revenue_tax) or CIT_RETURN_FOREIGN_BOOKS (books kept in another currency: no B02-DNSN in VND); a year before 2026: BUSINESS_RULE_VIOLATION, details.reason CIT_RETURN_FORM_NOT_VERIFIED; a fiscal year not starting 1 January: CIT_RETURN_CALENDAR_YEAR_ONLY. #128 (task fc1): `fctPayments` not passed is the owner’s list saved for the year on the CIT quarters page, in `choices.fctPayments`; CIT_FCT_PAYMENTS_UNSTATED and FCT_SAVED_PAYMENT_GONE come from get_cit_quarters. vatMethodNotSaved: the owner hasn\'t saved the VAT method, so VAT that belongs in the cost may be missing from it: ask them once, as its message says.',
  input: citReturn,
  async run(ctx, args: CitReturnArgs) {
    const { fyo } = ctx;
    await requireVietnam(fyo, 'The CIT return (03/TNDN)', true);
    // agent r187: A1 is the profit line of the company's own income
    // statement: B02-DNN (Circular 133), B02-DN for a Circular 99 company
    // (tt99, core2 r123), or (#116 piece 5) B02-DNSN for a micro-enterprise
    // at the year's end. Any other type is refused, as get_statutory_form
    // refuses it the form.
    const incomeForm = await citIncomeForm(fyo, args.year);
    const b02Form = incomeForm.form;
    const b02def = findForm(b02Form);
    if (b02def)
      await assertFormForCompany(
        fyo,
        b02def,
        `get_cit_return (A1 is ${incomeForm.name} line ${incomeForm.profitLine})`,
        // task 112b v2: the type in force at the year's end.
        `${args.year}-12-31`
      );
    const y = args.year;
    if (y < CIT_RETURN_FROM_YEAR)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${y} is before 2026: its finalisation was due before Circular 89/2026 took effect and uses the earlier form, which Pacioli has not checked against its text, so it gives no return for it.`,
        {
          field: 'year',
          reason: 'CIT_RETURN_FORM_NOT_VERIFIED',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );
    if (!(await fiscalYearStartsJanuary(ctx)))
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        'The company’s fiscal year doesn’t start on 1 January: get_cit_return reads calendar years only, as get_cit_quarters does.',
        {
          field: 'year',
          reason: 'CIT_RETURN_CALENDAR_YEAR_ONLY',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );
    // #116 piece 5: a micro-enterprise's year, only in a group that pays
    // CIT on taxable income and on Circular 58 all year.
    if (incomeForm.micro)
      await assertMicroCitReturnYear(fyo, y, TAX_RETURN_PREVIEW_NOTE);
    // #130 (task set2): a choice not passed is the owner's saved one.
    const chosen = await citReturnChoicesFor(fyo, y, args);
    // #130: none, or "" passed over a saved rate: the general 20%, unstated.
    const ratePct =
      chosen.rate === undefined || chosen.rate === ''
        ? null
        : citRateOf(chosen.rate);
    const from = `${y}-01-01`;
    const to = `${y}-12-31`;

    const figures =
      booksCurrency(fyo) !== 'VND'
        ? await prepareCitVnd(ctx, y, {
            annual: true,
            citAccount: args.citAccount,
          })
        : null;
    // A1: the profit line of the year's own income statement.
    const read = figures ? vndStatementForm(incomeForm) : incomeForm;
    const b02 = (
      figures
        ? await citVndIncomeStatement(ctx, from, to, figures)
        : await readStatutoryForm(ctx, {
            form: b02Form,
            fromDate: from,
            toDate: to,
          })
    ) as {
      out: { lines: { code: string; amounts?: { current?: unknown } }[] };
    };
    const line = (code: string) =>
      u(b02.out.lines.find((l) => l.code === code)?.amounts?.current);
    const b02Name = read.name;
    const a1 = line(read.profitLine);

    const [cashInYear, cashYearBefore] = await costNotByBank(fyo, [
      { fromDate: from, toDate: to },
      { fromDate: `${y - 1}-01-01`, toDate: `${y - 1}-12-31` },
    ]);

    // B4: the named accounts' net expense in the year (no closing entries).
    const named = [...new Set(chosen.nonDeductibleAccounts ?? [])];
    const b4Rows: Record<string, unknown>[] = [];
    let b4 = ZERO;
    const counted = new Set<string>();
    if (named.length) {
      const tb = (
        figures
          ? { accounts: figures.tb(from, to) }
          : await getTrialBalance.run(ctx, {
              bookStartOpening: false,
              fromDate: from,
              toDate: to,
              excludeClosingEntries: true,
              closingAccounts: ['911'],
            })
      ) as {
        accounts: {
          accountNumber?: unknown;
          debit?: unknown;
          credit?: unknown;
        }[];
      };
      for (const [i, code] of named.entries()) {
        await sayingSavedChoice(chosen.report, () =>
          checkNonDeductibleCode(fyo, code, `nonDeductibleAccounts[${i}]`)
        );
        // verify r139 S2-1: a parent and its sub-account (811 and 8111)
        // both match 8111; each account counts once, under the first code
        // that names it, whatever the order.
        const rows = tb.accounts
          .map((r) => ({ ...r, number: String(r.accountNumber ?? '') }))
          .filter((r) => r.number && r.number.startsWith(code));
        const fresh = rows.filter((r) => !counted.has(r.number));
        const already = rows
          .filter((r) => counted.has(r.number))
          .map((r) => r.number);
        for (const r of fresh) counted.add(r.number);
        const amount = fresh.reduce(
          (a, r) => a + u(r.debit) - u(r.credit),
          ZERO
        );
        b4 += amount;
        b4Rows.push({
          code,
          amount: money(amount),
          accounts: fresh.map((r) => r.number),
          ...(already.length
            ? {
                alreadyCounted: already,
                note: `${already.join(
                  ', '
                )} already counted under an earlier code: once in B4.`,
              }
            : {}),
        });
      }
    }

    // #111 P3 (core2 r184): the interest cap, a block beside the form; no
    // figure on the form moves (H-111-2).
    const related = await hasRelatedParty(fyo, from, to);
    const interestCap = !related
      ? null
      : await sayingSavedChoice(chosen.report, async () =>
          interestCapBlock(fyo, {
            tb: (
              (figures
                ? { accounts: figures.tb(from, to) }
                : await getTrialBalance.run(ctx, {
                    bookStartOpening: false,
                    fromDate: from,
                    toDate: to,
                    excludeClosingEntries: true,
                    closingAccounts: ['911'],
                  })) as {
                accounts: {
                  accountNumber?: unknown;
                  debit?: unknown;
                  credit?: unknown;
                }[];
              }
            ).accounts,
            // #116 piece 5: B02-DNSN has no operating-profit line; 30 is
            // B02-DNN's 20 + 21 − 22 − 24 (511, 515 less 632, 635, 642),
            // worked out from the year's trial balance the same way.
            profit:
              read.form === 'VN-B02-DNSN'
                ? operatingProfit(
                    figures
                      ? figures.tb(from, to)
                      : (
                          (await getTrialBalance.run(ctx, {
                            bookStartOpening: false,
                            fromDate: from,
                            toDate: to,
                            excludeClosingEntries: true,
                            closingAccounts: ['911'],
                          })) as { accounts: TbAccountRow[] }
                        ).accounts
                  )
                : line('30'),
            year: { from, to },
            ...(!figures ? { from, to } : {}),
            interestAccounts: chosen.interestAccounts,
            interestIncomeAccounts: chosen.interestIncomeAccounts,
          })
        );

    const b1 = b4;
    const b8 = ZERO;
    const b13 = a1 + b1 - b8;
    const b14 = b13;
    const c1 = b14;
    // Issue 277: the losses of the five years before, from what the owner
    // says those returns showed. Without an entry nothing is taken off.
    const earlier = await savedEarlierReturns(fyo, y);
    const earlierEntry = earlier && earlierEntryOf(earlier.entry);
    const taking =
      earlierEntry && c1 > ZERO
        ? earlierLossesTaken(y, c1, earlierEntry)
        : null;
    const c3a = taking?.taken ?? ZERO;
    /** [C3a] and appendix 03-2 are filled, also with 0. */
    const isC3Filled = !!taking && !taking.stops.length;
    const c4 = pos(c1 - c3a);
    const c6 = c4;
    const general = ratePct === null || ratePct === CIT_GENERAL_RATE.percent;
    const pct = ratePct ?? CIT_GENERAL_RATE.percent;
    const basisPoints = BigInt(Math.round(pct * 100));
    const c9 = roundHalfAwayFromZero((c6 * basisPoints) / 10000n, 0);
    const c17 = c9;
    const e1 = c17;
    const e = e1;

    // G: get_cit_quarters for the year, its 80% against E. What came back
    // after the last day to file doesn't change the return.
    const cutoff = `${y + 1}-03-31`;
    const quarters = (await readCitQuarters(
      ctx,
      {
        year: y,
        annualEstimate: money(e),
        annualFinalised: money(e),
        // task set2b: passed only when the caller passed it; otherwise the
        // quarters read the same saved amount themselves (and a refusal at
        // it says it is the saved one).
        ...(args.priorYearInQ1 !== undefined
          ? { priorYearInQ1: args.priorYearInQ1 }
          : {}),
        ...(args.citAccount !== undefined
          ? { citAccount: args.citAccount }
          : {}),
        ...(args.fctPayments !== undefined
          ? { fctPayments: args.fctPayments }
          : {}),
      },
      { ...(figures ? { figures } : {}), backsUntil: cutoff }
    )) as unknown as QuarterRead;
    const sourceLedger = quarters.vndLedger ?? quarters.ledger;
    const g1Back = quarters.openingOwed.takenBack ?? [];
    const g1 =
      u(quarters.openingOwed.overpaid ?? '0') -
      g1Back.reduce((n, x) => n + u(x.amount), ZERO);
    const own = ['Q1', 'Q2', 'Q3', 'Q4', 'ahead'];
    const g2Rows: Record<string, unknown>[] = [];
    const lateRows: Record<string, unknown>[] = [];
    let g2 = ZERO;
    for (const p of sourceLedger.payments) {
      const forYear = Object.entries(p.settles ?? {})
        .filter(([k]) => own.includes(k))
        .reduce((a, [, v]) => a + u(v), ZERO);
      if (forYear === ZERO) continue;
      const row = {
        schemaName: g2SchemaName(p),
        name: p.name,
        date: p.date,
        forYear: money(forYear),
      };
      if (p.date <= cutoff) {
        g2 += forYear;
        g2Rows.push(row);
      } else lateRows.push(row);
    }
    const g = g1 + g2;
    const h1 = e1 - g2;
    // E5 (other CIT payable, E6 on the form) isn't in the books: 0, listed
    // in notFilled. I1 still adds it, as the form's I1 = E1 + E5 − G1 − G2.
    const e5 = ZERO;
    const i1 = citI1({ e1, e5, g1, g2 });

    // Task vn11: the rate the year before points to, a warning only
    // (citRateCheck.ts).
    const cooperative =
      (await organizationTypeOn(fyo, `${y}-12-31`)) === 'cooperative';
    const rateCheck = quarters.exemption
      ? await citRateCheck(fyo, y, {
          stated: ratePct,
          related,
          cooperative,
          prior: quarters.exemption,
        })
      : null;
    const issues: Record<string, unknown>[] = [...(rateCheck?.issues ?? [])];
    if (lateRows.length)
      issues.push({
        code: 'CIT_PAID_AFTER_FILING_DEADLINE',
        entries: lateRows.map((r) => r.name),
        message: `Paid for ${y} after ${cutoff}, so not in G2 (the form’s note 3): ${lateRows
          .map(
            (r) => `${String(r.name)} (${String(r.date)}, ${String(r.forYear)})`
          )
          .join('; ')}.`,
      });
    const backLater = quarters.cameBackLater ?? [];
    if (backLater.length)
      issues.push({
        code: 'CIT_BACK_AFTER_FILING_DEADLINE',
        entries: [...new Set(backLater.map((x) => x.name))],
        rows: backLater,
        message: `Came back after ${cutoff}, the last day to file, so G1 and G2 still count it: ${backLater
          .map((x) => `${x.amount} on ${x.date} (${x.name})`)
          .join(
            '; '
          )}. The next year's figures have it. If the tax never reached the tax office, ask your accountant whether this return needs a correction.`,
      });
    // Issue 277: beside the losses wherever the return asks whether the year is
    // exempt: a company always (its first three years), a cooperative with the
    // warning on last year's revenue. Not once the owner has said that it isn't.
    const ifExempt =
      earlierEntry?.answers.exemptIncome !== 'no' &&
      (!cooperative ||
        (quarters as { issues: Record<string, unknown>[] }).issues.some((x) =>
          /^CIT_(MAY_BE_EXEMPT|EXEMPTION_)/.test(String(x.code))
        ))
        ? [LOSSES_IF_EXEMPT]
        : [];
    // Always: an exempt year also matters for the losses.
    if (!cooperative) issues.push(firstYearsIssue(y));
    if (b13 < ZERO)
      issues.push({
        code: 'CIT_LOSS_YEAR',
        loss: money(-b13),
        rules: ifExempt,
        message: `The year’s taxable result is a loss of ${money(
          -b13
        )} đồng: no tax (C4 = 0); the loss goes to 03-2 in the following years, five at most. Exempt income of the year ([C2]) is counted as taxable, as the books don’t tell it: with some, the loss to carry is larger. ${ifExempt
          .map((w) => w.en)
          .join('')}`.trim(),
      });
    // Issue 277: the books show losses of earlier years; none is taken off.
    // Once the owner has entered the earlier returns, those count, unless they
    // show no loss at all while the books do.
    const enteredLoss = earlierEntry?.returns.some((x) => resultOf(x) < ZERO);
    const losses =
      b13 > ZERO && !taking?.stops.length && !enteredLoss
        ? await earlierLosses(fyo, y)
        : null;
    if (taking?.stops.length)
      issues.push({
        code: 'CIT_EARLIER_LOSSES_NOT_TAKEN',
        reasons: taking.stops.map((x) => x.why),
        message: `Nothing is taken off yet for losses of earlier years ([C3a]). ${taking.stops
          .map((x) => earlierStopWords(x, (v) => `${money(v)} đồng`).en)
          .join(' ')}`,
      });
    if (losses)
      issues.push({
        code: 'CIT_EARLIER_LOSSES',
        ...losses,
        rules: [...losses.rules, ...ifExempt],
        message: [losses.words, ...losses.rules, ...ifExempt]
          .map((w) => w.en)
          .join(' '),
      });
    // From get_cit_quarters: the ledger's, Q1's and (lead r185 item 3)
    // Decree 141/2026's, a note only.
    const fromQuarters = new Set([
      'LEDGER_DIFFERS',
      // Issue 400: what G2 counts and a person should check.
      'CIT_PAYMENT_CHECK',
      'CIT_PAYMENT_SHARED',
      'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR',
      'CIT_MAY_BE_EXEMPT',
      'CIT_EXEMPTION_CHECK',
      // #116 piece 5: a micro-enterprise's prior year on Circular 132.
      'CIT_EXEMPTION_PRIOR_TT132',
      // Dollar books: the prior year leaves out generated differences.
      'CIT_EXEMPTION_SOURCE_INCOMPLETE',
      // #128 (task fc1): G2 may hold a contractor's CIT payment.
      'CIT_FCT_PAYMENTS_UNSTATED',
      'FCT_SAVED_PAYMENT_GONE',
    ]);
    for (const i of (quarters as { issues: Record<string, unknown>[] }).issues)
      if (fromQuarters.has(String(i.code)))
        issues.push({ ...i, from: 'get_cit_quarters' });

    // Issue 301: bills whose part for goods is in another year's costs.
    const late = await lateBills(fyo, from, to);
    if (late.length)
      issues.push({
        code: 'LATE_BILL_OTHER_YEAR',
        bills: late,
        message: joinWords(late.map((x) => x.words)).en,
      });

    // Issue 312: the year's costs have a bill's part that isn't theirs.
    const wrong = await wrongAmountList(fyo, to, {
      isReturn: true,
      costOnly: true,
    });
    if (wrong)
      issues.push({
        code: 'WRONG_AMOUNTS_ON_GOODS',
        ...wrong,
        message: joinWords([
          ...wrong.lines.map((x) => x.words),
          ...(wrong.advice ? [wrong.advice] : []),
        ]).en,
      });

    if (figures) issues.push(...citVndIssues(figures));
    const books = { basis: figures ? 'documentsVND' : 'books' };
    return {
      // #130 (task set2): each choice's value and where it came from.
      // #128 (task fc1): and fctPayments, as the quarters read it.
      choices: {
        ...chosen.report,
        fctPayments: (quarters as { choices?: Record<string, unknown> }).choices
          ?.fctPayments ?? { value: null, from: 'none' },
      },
      ...(interestCap ? { interestCap } : {}),
      // #111 P5 (core2 r185): the year's filings as the owner recorded them
      // (settings annualFiling); a missing one is absent.
      filings: await filingsOf(fyo, String(y)),
      preview: TAX_RETURN_PREVIEW_NOTE,
      form: '03/TNDN',
      year: y,
      period: { from, to },
      // issue 109 F: the form and the tax still to pay, the same day.
      deadline: taxDeadline('finalisation', to),
      source: CIT_RETURN_SOURCE,
      exemption: quarters.exemption ?? null,
      rateCheck: rateCheck
        ? (({ issues: said, ...rest }) => (void said, rest))(rateCheck)
        : null,
      currency: 'VND',
      ...(figures
        ? {
            vndFrom: figures.summary(),
            ledger: quarters.ledger,
            q1SetAside: quarters.quarters[0]?.setAside ?? '0',
          }
        : {}),
      indicators: [
        ind(
          'A1',
          'Tổng lợi nhuận kế toán trước thuế thu nhập doanh nghiệp',
          a1,
          {
            ...books,
            from: `${b02Name} line ${read.profitLine}`,
          }
        ),
        ind(
          'B1',
          'Điều chỉnh tăng tổng lợi nhuận trước thuế thu nhập doanh nghiệp (B1 = B2+B3+B4+B5+B6+B7)',
          b1,
          books
        ),
        ind(
          'B4',
          'Các khoản chi không được trừ khi xác định thu nhập chịu thuế',
          b4,
          {
            ...books,
            accounts: b4Rows,
            ...(named.length
              ? {}
              : { note: 'No accounts named in nonDeductibleAccounts: 0.' }),
            notChecked: CIT_CASH_NOT_CHECKED,
            // Issue 293: named beside it, in no figure. The year before
            // too: goods bought then may be a cost of this year.
            notByBank: cashInYear,
            notByBankYearBefore: cashYearBefore,
          }
        ),
        ind(
          'B8',
          'Điều chỉnh giảm tổng lợi nhuận trước thuế thu nhập doanh nghiệp (B8 = B9+B10+B11+B12)',
          b8,
          books
        ),
        ind('B13', 'Tổng thu nhập chịu thuế (B13 = A1 + B1 − B8)', b13, books),
        ind(
          'B14',
          'Thu nhập chịu thuế từ hoạt động sản xuất kinh doanh',
          b14,
          books
        ),
        ind('C1', 'Thu nhập chịu thuế (C1 = B14)', c1, books),
        ...(isC3Filled
          ? [
              ind(
                'C3',
                'Chuyển lỗ và bù trừ lãi, lỗ (C3 = C3a + C3b)',
                c3a,
                EARLIER_BASIS
              ),
              ind(
                'C3a',
                'Lỗ từ hoạt động SXKD được chuyển trong kỳ',
                c3a,
                EARLIER_BASIS
              ),
            ]
          : []),
        ind('C4', 'Thu nhập tính thuế (TNTT) (C4 = C1 − C2 − C3)', c4, books),
        ind(
          'C6',
          'TNTT sau khi đã trích lập quỹ khoa học công nghệ (C6 = C4 − C5 = C7 + C8)',
          c6,
          books
        ),
        ind(
          'C7',
          'Thu nhập tính thuế áp dụng thuế suất phổ thông',
          general ? c6 : ZERO,
          books
        ),
        ind('C7a', 'Thuế suất phổ thông (%)', CIT_GENERAL_RATE.percent, {
          basis: CIT_GENERAL_RATE.basis,
        }),
        ind(
          'C8',
          'Thu nhập tính thuế tính theo thuế suất không ưu đãi khác',
          general ? ZERO : c6,
          books
        ),
        ind('C8a', 'Thuế suất không ưu đãi khác (%)', general ? null : pct, {
          basis: general ? 'books' : 'stated',
        }),
        ind(
          'C9',
          'Thuế TNDN từ hoạt động SXKD tính theo thuế suất không ưu đãi (C9 = C7 × C7a + C8 × C8a)',
          c9,
          books
        ),
        ind(
          'C17',
          'Thuế TNDN phải nộp của hoạt động sản xuất kinh doanh (C17 = C9 − C10 − C14 − C15 − C16)',
          c17,
          books
        ),
        ind(
          'E',
          'Số thuế TNDN phải nộp quyết toán trong kỳ (E = E1 + E2 + E5)',
          e,
          books
        ),
        ind('E1', 'Thuế TNDN của hoạt động sản xuất kinh doanh', e1, books),
        ind(
          'G',
          'Số thuế TNDN đã tạm nộp (G = G1 + G2 + G3 + G4 + G5)',
          g,
          books
        ),
        ind('G1', 'Thuế TNDN nộp thừa kỳ trước chuyển sang kỳ này', g1, {
          ...books,
          from: 'an overpayment on 3334 at 1 January',
          ...(g1Back.length ? { takenBack: g1Back } : {}),
        }),
        ind('G2', 'Thuế TNDN đã tạm nộp trong năm', g2, {
          ...books,
          payments: g2Rows,
          window: {
            from,
            to: cutoff,
            note: 'Circular 89/2026 form 03/TNDN note 3',
          },
        }),
        ind(
          'H',
          'Chênh lệch giữa số thuế phải nộp và số thuế đã tạm nộp',
          h1,
          books
        ),
        ind(
          'H1',
          'Chênh lệch … của hoạt động sản xuất kinh doanh (H1 = E1 + E5 − G2)',
          h1,
          books
        ),
        ind(
          'I',
          'Số thuế TNDN còn phải nộp đến thời hạn nộp hồ sơ khai quyết toán thuế (I = E − G = I1 + I2)',
          i1,
          books
        ),
        ind(
          'I1',
          'Thuế TNDN còn phải nộp của hoạt động sản xuất kinh doanh (I1 = E1 + E5 − G1 − G2)',
          i1,
          books
        ),
      ],
      result:
        i1 > ZERO
          ? { kind: 'payable', amount: money(i1) }
          : i1 < ZERO
          ? { kind: 'overpaid', amount: money(-i1) }
          : { kind: 'settled', amount: money(ZERO) },
      loss: b13 < ZERO ? money(-b13) : null,
      ...(earlier
        ? {
            earlierReturns: {
              entry: earlier.entry,
              savedOn: earlier.savedOn,
              savedBy: earlier.savedBy,
              actionId: earlier.actionId,
              taken: isC3Filled ? money(c3a) : null,
              lines: (taking?.lines ?? []).map((l) => ({
                year: l.year,
                loss: money(l.loss),
                before: money(l.before),
                now: money(l.now),
                left: money(l.left),
                lastYear: l.lastYear,
                ends: money(l.ends),
              })),
              stops: (taking?.stops ?? []).map((x) => ({
                ...x,
                ...('amount' in x ? { amount: money(x.amount) } : {}),
              })),
            },
          }
        : {}),
      notFilled: NOT_FILLED.filter((n) => !(isC3Filled && n.id === 'C3')).map(
        (n) => ({
          ...n,
          value: null,
          ...(cooperative && n.id === 'C2'
            ? { note: C2_COOPERATIVE_NOTE }
            : {}),
        })
      ),
      appendices: CIT_RETURN_APPENDICES.filter(
        (a) => !(isC3Filled && a.form.startsWith('03-2/'))
      ),
      provisional: {
        share: quarters.yearTotals.requiredShare,
        meetsShare: quarters.yearTotals.meetsShare,
        issues: quarters.issues.filter((i) =>
          ['CIT_PROVISIONAL_SHORT', 'CIT_FCT_PAYMENTS_UNSTATED'].includes(
            i.code
          )
        ),
      },
      issues,
      ...(await vatMethodNotSaved(fyo, from, to)),
      note: `From the books for ${y}: ${b02Name}, 3334 and the accounts named. ${TAX_RETURN_PREVIEW_NOTE}`,
    };
  },
};
