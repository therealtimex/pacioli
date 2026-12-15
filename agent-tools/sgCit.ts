/**
 * Singapore corporate income tax (issue 120, preview): the IRAS sources,
 * item labels, year-of-assessment rule, revenue thresholds, owner
 * questions and default words that `get_sg_form_cs_headline`
 * (tools/sgFormCsHeadline.ts) and `get_sg_form_cs_tax_adjustments`
 * (tools/sgFormCsTaxAdjustments.ts) return, kept apart so later Singapore
 * tax work (capital allowances, a page) can reuse them.
 *
 * Pacioli prepares figures and a preview only: nothing here files,
 * submits or sends anything, and no tax figure (rate, chargeable income,
 * exemption, rebate, tax payable) is computed by this tool.
 *
 * Quotes: the exact words of IRAS's Explanatory Notes to Form C-S (YA
 * 2026), its FAQs on filing Form C-S and its user guide for filing Form
 * C-S (PDFs, read 14 Dec 2026), and of four IRAS web pages, the overview
 * of Form C-S/ Form C-S (Lite)/ Form C, Dormant Companies, Preparing a Tax
 * Computation and Unutilised Items, each re-read by hand. Form C-S
 * (Lite)'s own field list (in IRAS's user guide, pages 25 to 40, as
 * screenshots) is not read, so nothing here claims it.
 *
 * Every string an answer returns is in the owner's words, with no
 * internal work names or codes. The one exception is by design: each
 * assumed default in `defaults` is labelled with the number of the
 * accountant's question it answers (CIT-1, CIT-2, ...), so the accountant
 * can find it.
 */

/** A source: the IRAS page and, where read in its PDF, its exact words. */
export interface SgCitSource {
  page: string;
  url?: string;
  quotes?: string[];
  /** A second page the same answer rests on. */
  also?: SgCitSource[];
}

/** IRAS Explanatory Notes to Form C-S (YA 2026), a PDF. */
const NOTES = 'IRAS, Explanatory Notes to Form C-S for YA 2026';
/** IRAS FAQs on filing Form C-S/ Form C-S (Lite), a PDF. */
const FAQS = 'IRAS, FAQs on Filing of Form C-S/ Form C-S (Lite)';

/** IRAS overview of Form C-S/ Form C-S (Lite)/ Form C, a web page. */
const OVERVIEW = 'IRAS, Overview of Form C-S/ Form C-S (Lite)/ Form C';
const OVERVIEW_URL =
  'https://www.iras.gov.sg/taxes/corporate-income-tax/form-c-s-form-c-s-(lite)-form-c-filing/overview-of-form-c-s-form-c-s-(lite)-form-c';
const DORMANT_URL =
  'https://www.iras.gov.sg/taxes/corporate-income-tax/dormant-companies-or-companies-closing-down/dormant-companies';
/** IRAS user guide for filing Form C-S/ Form C-S (Lite), a PDF. */
const GUIDE = 'IRAS, User Guide (Company): File Form C-S/ Form C-S (Lite)';
/** IRAS web page, Preparing a Tax Computation (updated 7 Sep 2026). */
const COMPUTATION = 'IRAS, Preparing a Tax Computation';
const COMPUTATION_URL =
  'https://www.iras.gov.sg/taxes/corporate-income-tax/form-c-s-form-c-s-(lite)-form-c-filing/preparing-a-tax-computation';
/** IRAS web page, Unutilised Items (updated 14 Aug 2026). */
const UNUTILISED =
  'IRAS, Unutilised Items (Capital Allowances, Trade Losses & Donations)';
const UNUTILISED_URL =
  'https://www.iras.gov.sg/taxes/corporate-income-tax/income-deductions-for-companies/unutilised-items-(capital-allowances-trade-losses-donations)';

/** The pages the answer rests on, with their edition or date. */
export const SG_CIT_SOURCE = {
  notes: {
    title:
      'Explanatory Notes to Form C-S for Year of Assessment (YA) 2026 (IRAS, PDF, 13 pages)',
    url: 'https://www.iras.gov.sg/docs/default-source/uploadedfiles/pdf/explanatory-notes-to-ya-2026-form-c-s.pdf?sfvrsn=1d2386c1_20',
    usedFor:
      'The financial period and year of assessment, what revenue is, and the labels of items 1 and 24 to 32.',
  },
  faqs: {
    title:
      'FAQs on Filing of Form C-S/ Form C-S (Lite) (IRAS, PDF, updated 15 May 2026)',
    url: 'https://www.iras.gov.sg/docs/default-source/uploadedfiles/pdf/faqs---file-form-c-s.pdf?sfvrsn=7b435b8f_52',
    usedFor:
      'Who can file Form C-S or Form C-S (Lite), the revenue limits, the one-year concession above $5 million, and the 30 November due date.',
  },
  guide: {
    title: 'User Guide (Company): File Form C-S/ Form C-S (Lite) (IRAS, PDF)',
    url: 'https://www.iras.gov.sg/docs/default-source/uploadedfiles/pdf/user-guide-(tp)_file-form-c-sfb87cf1c-ae51-4063-802b-e57454d68147.pdf?sfvrsn=bf08a50e_32',
    usedFor:
      "Form C-S (Lite)'s own fields are not read from it yet, so this answer lists Form C-S's items only.",
  },
  overview: {
    title: 'Overview of Form C-S/ Form C-S (Lite)/ Form C (IRAS web page)',
    url: OVERVIEW_URL,
    usedFor: 'The forms a dormant company can file.',
  },
  dormant: {
    title: 'Dormant Companies (IRAS web page)',
    url: DORMANT_URL,
    usedFor: 'What a dormant company is.',
  },
};

/** IRAS's exact words, each from the page named beside it. */
export const SG_CIT_QUOTES = {
  /** IRAS FAQs on filing Form C-S, FAQ 1. */
  csRevenue: 'Has an annual revenue of $5 million or below',
  /** IRAS FAQs on filing Form C-S, FAQ 1. */
  liteRevenue:
    'From YA 2020, companies that meet the above conditions and have an annual revenue of $200,000 or below have the option to file Form C-S (Lite)',
  /** IRAS FAQs on filing Form C-S, FAQ 1: condition (iii). */
  onlyNormalIncome:
    'Only derives income taxable at the prevailing Corporate Income Tax rate of 17%',
  /** IRAS FAQs on filing Form C-S, FAQ 1: condition (iv), the four claims. */
  claims: [
    'Carry-back of Current Year Capital Allowances/ Losses',
    'Group Relief',
    'Investment Allowance',
    'Foreign Tax Credit and Tax Deducted at Source',
  ],
  /** IRAS FAQs on filing Form C-S, FAQ 1. */
  formC:
    'All companies that do not meet the above qualifying conditions are required to file Form C.',
  /** IRAS FAQs on filing Form C-S, FAQ 5. */
  dueDate:
    'The annual filing due date for Form C-S/ Form C-S (Lite)/ Form C is 30 Nov.',
  /** IRAS FAQs on filing Form C-S, FAQ 6. */
  liteChoice:
    'Companies that qualify to file Form C-S (Lite) can still choose to file Form C-S or Form C.',
  /** IRAS Explanatory Notes to Form C-S (YA 2026), Part A. */
  basis:
    'the basis period for any YA is the financial year ending in the year preceding the YA',
  /** IRAS Explanatory Notes to Form C-S (YA 2026), Part A, qualifying condition 1. */
  revenue:
    'Revenue is the gross amount of income derived by a company from its principal activities in the basis period for that YA, excluding separate source income such as interest.',
  /** IRAS Explanatory Notes to Form C-S (YA 2026), Part A, qualifying condition 1. */
  investmentHolding:
    'For an investment holding company, revenue refers to its investment income',
  /** IRAS Explanatory Notes to Form C-S (YA 2026), note 1 (newly incorporated companies). */
  twelveMonths: 'the basis period for each YA should not exceed 12 months',
  /** IRAS Explanatory Notes to Form C-S (YA 2026), Part C. */
  asInFinancialStatements:
    'Enter the amounts as shown in the Audited/ Unaudited Financial Statements for the financial period',
  /** IRAS overview page, "Dormant Companies with Related Party Transactions". */
  dormantForms:
    'Therefore, dormant companies can file Form C-S or Form for Dormant Company instead.',
  /** IRAS web page, Dormant Companies. */
  dormantDefinition:
    'A dormant company is one that does not carry on business and has no income for the whole of the basis period.',
  /** IRAS FAQs on filing Form C-S, FAQ 4. */
  concession:
    'This is an administrative concession given so that companies need not switch from one Form to the other in the event of temporary fluctuations in their annual revenue.',
  /** IRAS Explanatory Notes to Form C-S (YA 2026), Part C, item 28. */
  medicalCap:
    'Deductible medical expenses (including cash allowance in lieu of medical expenses and medical insurance) are capped at 1% of total employees’ remuneration.',

  // The tax adjustments (Part B), from the Explanatory Notes to Form C-S
  // (YA 2026), Part B, unless marked.
  /** Item 1. */
  item1:
    'This refers to Total Income less Total Expenses. It can be extracted from the Statement of Comprehensive Income (or commonly known as Profit & Loss Statement).',
  /** Item 2. */
  item2:
    "This refers to total income other than that from the company's principal activity or trade.",
  /** Item 2. */
  item2Examples:
    'Examples are rent from real property, fixed deposit interest and other non-trade taxable income. Details of such income must also be entered in Items 14a, 15 and 16, where applicable.',
  /** Item 3. */
  item3:
    'Examples are exempt one-tier dividend income, Section 13(8) exempt income, gain on disposal of fixed assets and receipts that are specifically exempted such as the Jobs Support Scheme payout and Enterprise Innovation Scheme (EIS) cash payout.',
  /** Item 4: what a non-tax deductible expense is. */
  item4: [
    'Non-tax deductible expenses refer to expenses that are:',
    'not wholly and exclusively incurred in the production of income; or',
    'not revenue in nature; or',
    'prohibited under the Income Tax Act 1947.',
  ],
  /** Item 4. */
  item4Examples:
    'Examples are depreciation, donations, fines and penalties, private expenses, S-plate car expenses, expenses incurred to produce separate source income and non-taxable income and interest expenses attributable to non-income producing assets.',
  /** The annex's worked computation, reference i. */
  donations:
    'Donations made to both approved Institutions of Public Characters (IPCs) and non-IPCs are not tax deductible expenses and must be added back.',
  /** Item 5. */
  item5: 'Computed as: Item 1 – Item 2 – Item 3 + Item 4',
  /** Item 9. */
  item9: 'Computed as: Item 5 – Item 6 – Item 7 - Item 8',
  /** Items 11 and 13. */
  broughtForward:
    "Pre-filling is based on the amount carried forward in IRAS' record for the preceding YA, where available. This is for your reference. You may declare a different amount if your records differ.",
  /** Item 14c. */
  item14c: 'If net rental income is negative, ‘0’ will be shown.',
  /** Item 15. */
  item15:
    'Enter ‘0’ if amount is negative as expenses in excess of interest income will be disregarded.',
  /** Item 16. */
  item16:
    'Enter ‘0’ if amount is negative as expenses in excess of other income will be disregarded.',
  /** Item 17. */
  item17:
    'Computed as: Total of Items 9 and 10 – Total of Items 11 to 13 + Total of Items 14c to 16',
  /** Item 18. */
  item18:
    "Pre-filling is based on the amount carried forward in IRAS' record for YA 2025, less any donations from YA 2020 that has expired.",
  /** Item 19b. */
  item19b:
    'If the total amount of tax deduction exceeds 40% of the company’s statutory income, enter the amount capped at 40% of the statutory income.',
  /** Item 20. */
  item20: 'Computed as: Item 17 - Item 18 - Item 19',
  /** Note 2, investment holding companies. */
  investmentIncome:
    'For investment holding company or company that derives only rental and/or interest income, declare the investment income by completing Items 14a to 16 of Part B.',
  /** IRAS user guide for filing Form C-S, Part B. */
  prefilledZero:
    'All amount fields in Part B of Form C-S are pre-filled with ‘0’. Please enter the correct amount if it is not ‘0’.',
  /** IRAS user guide for filing Form C-S, Part B: the lines myTax computes. */
  computedAutomatically: [
    'The following line items will be computed automatically:',
    'Adjusted Profit/ Loss before Other Deductions (for a period of more than 12 months)',
    'Adjusted Profit/ Loss before Capital Allowances',
    'Net Rental Income',
    'Total Income/ Losses (before Donations)',
    'Total Income/ Losses (after Donations)',
    'Unutilised Capital Allowances carried forward',
    'Unutilised Losses carried forward',
    'Unutilised Donations carried forward',
  ],
  /** IRAS FAQs on filing Form C-S, FAQ 18: the fields IRAS pre-fills. */
  prefilledFields:
    'What are the fields that will be pre-filled with effect from YA 2018?',
  prefilledCa: 'i. Unutilised Capital Allowances brought forward',
  prefilledLosses: 'ii. Unutilised Losses brought forward',
  prefilledDonations: 'iii. Unutilised Donations brought forward',
  prefilledApproved: 'iv. Current year Approved Donations',
  /** IRAS FAQs on filing Form C-S, FAQ 9: a first year over 12 months. */
  attribute:
    'Attribute the company’s adjusted profit/ losses before other deductions to the two relevant YAs*',
  /** IRAS web page, Preparing a Tax Computation. */
  taxComputation:
    'A tax computation is a statement showing the tax adjustments to the accounting profit to arrive at the income that is chargeable to tax. Tax adjustments include non-deductible expenses, non-taxable receipts, further deductions and capital allowances.',
  /** IRAS web page, Preparing a Tax Computation. */
  deductInvestmentIncome:
    'Deduct investment income (e.g. interest, dividend and rental) which is to be assessed separately as non-trade income',
  /** IRAS web page, Preparing a Tax Computation. */
  addInvestmentExpenses:
    'Add direct expenses relating to the investment income (to be allowed against the respective investment income taxed as non-trade income)',
  /** IRAS web page, Preparing a Tax Computation. */
  functionalCurrency:
    'Companies that prepare their financial statements in non-Singapore Dollars (S$) functional currencies are to prepare their tax computations in the same non-S$ functional currency. However, all amounts declared in the Corporate Income Tax Return must be in S$.',
  /** IRAS web page, Preparing a Tax Computation: the part the warning quotes. */
  declaredInSgd:
    'all amounts declared in the Corporate Income Tax Return must be in S$',
  /** IRAS web page, Unutilised Items. */
  unutilisedCa:
    'Unutilised capital allowances for a particular YA arise when the capital allowances claimed in that YA cannot be fully utilised due to insufficiency of income or business losses incurred during that YA.',
  /** IRAS web page, Unutilised Items. */
  unutilisedDonations:
    'Unutilised donations for a particular YA arise when allowable donations made during the YA are more than the income for that YA.',
  /** IRAS web page, Unutilised Items. */
  setOffOrder:
    'When claiming, the amounts must be deducted against the current year income in the following order:',
} as const;

/** The items' labels, as the IRAS Explanatory Notes to Form C-S (YA 2026) give them in Parts B and C. */
export const SG_FORM_CS_LABELS: Record<number, string> = {
  1: 'Net Profit/ Loss before Tax as per Financial Statements',
  24: 'Revenue',
  25: 'Gross Profit/ Loss',
  26: 'Directors’ Fees and Remuneration',
  27: 'Total Remuneration excluding Directors’ Fees',
  28: 'Medical Expenses',
  29: 'Transport/ Travelling Expenses',
  30: 'Entertainment Expenses',
  31: 'Inventories',
  32: 'Trade Receivables',
};

/**
 * Part B's items, keyed "1" to "20" with "14a" to "14c", "19a" and "19b", and
 * their labels as the IRAS Explanatory Notes to Form C-S (YA 2026) give
 * them in Part B, apostrophes as printed.
 */
export const SG_FORM_CS_PART_B_LABELS: Record<string, string> = {
  1: SG_FORM_CS_LABELS[1],
  2: 'Separate Source Income',
  3: 'Non-Taxable Income',
  4: 'Non-Tax Deductible Expenses',
  5: 'Adjusted Profit/Loss before Other Deductions',
  6: 'Deduction for Renovation or Refurbishment Works under Section 14N',
  7: 'Enhanced Deductions under Enterprise Innovation Scheme (EIS)',
  8: 'Further Deductions/ Other Deductions',
  9: 'Adjusted Profit/Loss before Capital Allowances',
  10: 'Balancing Charge',
  11: 'Unutilised Capital Allowances brought forward (IRAS’ record)',
  12: 'Current Year Capital Allowances',
  13: 'Unutilised Losses brought forward (IRAS’ record)',
  '14a': 'Gross Rental Income',
  '14b': 'Less: Deductible Expenses',
  '14c': 'Net Rental Income',
  15: 'Interest Income',
  16: 'Other Taxable Income',
  17: 'Total Income/ Losses (before Donations)',
  18: "Unutilised Donations brought forward (IRAS' record)",
  '19a': "Current Year Donations (IRAS' record)",
  '19b': 'Current Year Overseas Donations (IRAS’ record)',
  20: 'Total Income/ Losses (after Donations)',
};

export const SG_CIT_SOURCES = {
  financialYear: {
    page: `${NOTES}, Part A`,
    quotes: [SG_CIT_QUOTES.basis],
  } as SgCitSource,
  twelveMonths: {
    page: `${NOTES}, note 1`,
    quotes: [SG_CIT_QUOTES.twelveMonths],
  } as SgCitSource,
  dueDate: {
    page: `${FAQS}, question 5`,
    quotes: [SG_CIT_QUOTES.dueDate],
  } as SgCitSource,
  eligibility: {
    page: `${FAQS}, questions 1 and 6`,
    quotes: [
      SG_CIT_QUOTES.csRevenue,
      SG_CIT_QUOTES.liteRevenue,
      SG_CIT_QUOTES.formC,
      SG_CIT_QUOTES.liteChoice,
    ],
  } as SgCitSource,
  revenue: {
    page: `${NOTES}, Part A and Part C`,
    quotes: [SG_CIT_QUOTES.revenue, SG_CIT_QUOTES.asInFinancialStatements],
  } as SgCitSource,
  partB: { page: `${NOTES}, Part B` } as SgCitSource,
  partC: {
    page: `${NOTES}, Part C`,
    quotes: [SG_CIT_QUOTES.asInFinancialStatements],
  } as SgCitSource,
  medicalCap: {
    page: `${NOTES}, Part C, item 28`,
    quotes: [SG_CIT_QUOTES.medicalCap],
  } as SgCitSource,
  /** A first year over 12 months, for the tax adjustments: note 1 and FAQ 9. */
  twelveMonthsPartB: {
    page: `${NOTES}, note 1`,
    quotes: [SG_CIT_QUOTES.twelveMonths],
    also: [{ page: `${FAQS}, question 9`, quotes: [SG_CIT_QUOTES.attribute] }],
  } as SgCitSource,
  booksNotSgd: {
    page: COMPUTATION,
    url: COMPUTATION_URL,
    quotes: [SG_CIT_QUOTES.functionalCurrency],
  } as SgCitSource,
  setOff: {
    page: UNUTILISED,
    url: UNUTILISED_URL,
    quotes: [
      SG_CIT_QUOTES.unutilisedCa,
      SG_CIT_QUOTES.unutilisedDonations,
      SG_CIT_QUOTES.setOffOrder,
    ],
  } as SgCitSource,
  separateSourceComesBack: {
    page: `${NOTES}, Part B, item 2`,
    quotes: [SG_CIT_QUOTES.item2Examples],
  } as SgCitSource,
  notFilled: {
    page: `${GUIDE}, Part B`,
    quotes: [SG_CIT_QUOTES.prefilledZero],
  } as SgCitSource,
};

/** Each Part B item's source: IRAS's notes for it, with their words. */
const partB = (item: string, quotes: string[] = [], also?: SgCitSource[]) =>
  ({
    page: `${NOTES}, Part B, item ${item}`,
    ...(quotes.length ? { quotes } : {}),
    ...(also ? { also } : {}),
  } as SgCitSource);
const computedByMyTax: SgCitSource = {
  page: `${GUIDE}, Part B`,
  quotes: [...SG_CIT_QUOTES.computedAutomatically],
};
const faq18 = (line: string): SgCitSource => ({
  page: `${FAQS}, question 18`,
  quotes: [SG_CIT_QUOTES.prefilledFields, line],
});
const Q = SG_CIT_QUOTES;
export const SG_FORM_CS_PART_B_SOURCES: Record<string, SgCitSource> = {
  1: partB('1', [Q.item1]),
  2: partB(
    '2',
    [Q.item2, Q.item2Examples],
    [
      { page: `${NOTES}, note 2`, quotes: [Q.investmentIncome] },
      {
        page: COMPUTATION,
        url: COMPUTATION_URL,
        quotes: [Q.deductInvestmentIncome],
      },
    ]
  ),
  3: partB('3', [Q.item3]),
  4: partB(
    '4',
    [...Q.item4, Q.item4Examples],
    [
      {
        page: `${NOTES}, the annex's computation, reference i`,
        quotes: [Q.donations],
      },
      {
        page: COMPUTATION,
        url: COMPUTATION_URL,
        quotes: [Q.addInvestmentExpenses],
      },
    ]
  ),
  5: partB('5', [Q.item5], [computedByMyTax]),
  6: partB('6'),
  7: partB('7'),
  8: partB('8'),
  9: partB('9', [Q.item9], [computedByMyTax]),
  10: partB('10'),
  11: partB('11', [Q.broughtForward], [faq18(Q.prefilledCa)]),
  12: partB('12'),
  13: partB('13', [Q.broughtForward], [faq18(Q.prefilledLosses)]),
  '14a': partB('14a'),
  '14b': partB('14b'),
  '14c': partB('14c', [Q.item14c], [computedByMyTax]),
  15: partB(
    '15',
    [Q.item15],
    [{ page: `${NOTES}, note 2`, quotes: [Q.investmentIncome] }]
  ),
  16: partB('16', [Q.item16]),
  17: partB('17', [Q.item17], [computedByMyTax]),
  18: partB('18', [Q.item18], [faq18(Q.prefilledDonations)]),
  '19a': partB('19a', [], [faq18(Q.prefilledApproved)]),
  '19b': partB('19b', [Q.item19b]),
  20: partB('20', [Q.item20], [computedByMyTax]),
};

/** The pages the tax adjustments rest on, with their edition or date. */
export const SG_CIT_ADJUSTMENTS_SOURCE = {
  notes: {
    title: SG_CIT_SOURCE.notes.title,
    url: SG_CIT_SOURCE.notes.url,
    usedFor:
      'The financial period and year of assessment, and the labels and meaning of items 1 to 20.',
  },
  faqs: {
    title: SG_CIT_SOURCE.faqs.title,
    url: SG_CIT_SOURCE.faqs.url,
    usedFor:
      'The 30 November due date, the amounts IRAS pre-fills, and a first financial year longer than 12 months.',
  },
  guide: {
    title: SG_CIT_SOURCE.guide.title,
    url: SG_CIT_SOURCE.guide.url,
    usedFor:
      'That myTax shows 0 in every Part B field until an amount is entered, and the items it works out itself.',
  },
  computation: {
    title:
      'Preparing a Tax Computation (IRAS web page, updated 7 September 2026)',
    url: COMPUTATION_URL,
    usedFor:
      'What a tax computation adjusts, income taxed separately and its expenses, and books kept in another currency.',
  },
  unutilised: {
    title:
      'Unutilised Items (Capital Allowances, Trade Losses & Donations) (IRAS web page, updated 14 August 2026)',
    url: UNUTILISED_URL,
    usedFor:
      'Amounts set off that are more than the income: IRAS carries them forward.',
  },
};

/** Revenue limits, tested on the exact amount to the cent ("or below"). */
export const SG_FORM_CS_LITE_THRESHOLD = '200000.00';
export const SG_FORM_CS_THRESHOLD = '5000000.00';

/**
 * The years of assessment answered: 2026, whose notes were read, and
 * 2027, answered on the 2026 notes with a warning, because IRAS hasn't
 * published 2027's yet. Other years are refused.
 */
export const SG_CIT_YA_FIRST = 2026;
export const SG_CIT_YA_LAST = 2027;
export const SG_CIT_YA_NOTES_READ = 2026;

/**
 * The year of assessment of a financial year ending on `fyEnd`: the year
 * after the one it ends in (IRAS Explanatory Notes to Form C-S (YA 2026), Part A: "the basis period for any YA is the
 * financial year ending in the year preceding the YA").
 */
export const yearOfAssessment = (fyEnd: string) =>
  Number(fyEnd.slice(0, 4)) + 1;

/** IRAS's due date for a year of assessment: 30 November of that year. */
export const dueDateOf = (ya: number) => `${ya}-11-30`;

/**
 * What the revenue alone points to; the owner's answers decide the rest.
 * 'not-sgd': the books aren't in Singapore dollars, so the revenue isn't
 * compared with the limits, which are in Singapore dollars (issue 120).
 */
export type SgFormCsSummary =
  | 'lite-or-cs-if'
  | 'cs-if'
  | 'form-c-unless-concession'
  | 'not-sgd';

/** The words for 'not-sgd', naming the books' currency ('' when unset). */
export const sgFormCsNotSgdWords = (currency: string) =>
  `The books are kept in ${
    currency || 'another currency'
  }, not Singapore dollars, so Pacioli can't tell which form the revenue points to: IRAS's revenue limits are in Singapore dollars (S$200,000 or below for Form C-S (Lite), S$5 million or below for Form C-S). Convert the year's revenue to Singapore dollars to check it against them. If it is above S$5 million, the question below about filing Form C-S the year before applies.`;

export const SG_FORM_CS_WORDS: Record<
  Exclude<SgFormCsSummary, 'not-sgd'>,
  string
> = {
  'lite-or-cs-if':
    "Revenue is $200,000 or below, so the company can file Form C-S (Lite) or Form C-S if the owner's answers to the questions below allow it; otherwise it files Form C. A company that can file Form C-S (Lite) may still choose Form C-S or Form C.",
  'cs-if':
    "Revenue is above $200,000 and $5 million or below, so the company can file Form C-S if the owner's answers to the questions below allow it; otherwise it files Form C.",
  'form-c-unless-concession':
    "Revenue is above $5 million, so the company files Form C, unless it filed Form C-S for the year of assessment before this one and the owner's answers to the questions below allow it to keep Form C-S under IRAS's concession for temporary changes in revenue. The concession is for one year only: if revenue is above $5 million again the next year, the company files Form C.",
};

/** A question only the owner can answer; never answered from the books. */
export interface SgOwnerQuestion {
  id: string;
  question: string;
  why: string;
  source: SgCitSource;
}

export const SG_OWNER_QUESTIONS: Record<string, SgOwnerQuestion> = {
  incorporated: {
    id: 'incorporated-in-singapore',
    question: 'Is the company incorporated in Singapore?',
    why: 'Form C-S and Form C-S (Lite) are only for companies incorporated in Singapore. The books record where the company does business, not where it was incorporated.',
    source: { page: `${FAQS}, question 1` },
  },
  normalIncome: {
    id: 'only-normally-taxed-income',
    question: `Does the company meet this condition: “${SG_CIT_QUOTES.onlyNormalIncome}”?`,
    why: 'Income that is exempt from tax or taxed at a concessionary rate rules Form C-S out, except one-tier exempt Singapore dividends and foreign-sourced income exempted under Section 13(8). The books don’t say how each kind of income is taxed.',
    source: {
      page: `${FAQS}, question 1`,
      quotes: [SG_CIT_QUOTES.onlyNormalIncome],
      // The exceptions in `why` (one-tier dividends, Section 13(8)) are
      // the notes' Part A, qualifying condition 2.
      also: [
        {
          page: `${NOTES}, Part A, qualifying condition 2`,
          url: SG_CIT_SOURCE.notes.url,
        },
      ],
    },
  },
  claims: {
    id: 'no-excluded-claims',
    question:
      'Is the company claiming none of these: carry-back of current year capital allowances or losses, group relief, investment allowance, or foreign tax credit and tax deducted at source?',
    why: 'A company claiming any of them files Form C. These are claims made in the tax return, not entries in the books.',
    source: {
      page: `${FAQS}, question 1`,
      quotes: [...SG_CIT_QUOTES.claims],
    },
  },
  investmentHolding: {
    id: 'investment-holding',
    question: 'Is the company an investment holding company?',
    why: 'For an investment holding company, revenue is its investment income, such as dividends and interest, so the revenue below and the form it points to would need the accountant to read them again.',
    source: {
      page: `${NOTES}, Part A`,
      quotes: [SG_CIT_QUOTES.investmentHolding],
    },
  },
  dormant: {
    id: 'dormant',
    question:
      'Was the company dormant for this financial year: did it carry on no business and have no income for the whole year?',
    why: 'Only the owner can say: a quiet year in the books isn’t proof either way. IRAS lets a dormant company file Form C-S or its Form for Dormant Company, so the accountant confirms which applies.',
    source: {
      page: `${OVERVIEW}, Dormant Companies with Related Party Transactions`,
      url: OVERVIEW_URL,
      quotes: [SG_CIT_QUOTES.dormantForms],
      also: [
        {
          page: 'IRAS, Dormant Companies',
          url: DORMANT_URL,
          quotes: [SG_CIT_QUOTES.dormantDefinition],
        },
      ],
    },
  },
  concession: {
    id: 'filed-form-cs-last-year',
    question:
      'Did the company file Form C-S for the year of assessment before this one, and does it meet Form C-S’s other conditions?',
    why: 'IRAS lets a company that filed Form C-S keep filing it for one more year when its revenue goes above $5 million. If revenue is still above $5 million the year after, it files Form C.',
    source: {
      page: `${FAQS}, question 4`,
      quotes: [SG_CIT_QUOTES.concession],
    },
  },
};

/**
 * The defaults this answer may use, each the assumed answer to the
 * Singapore accountant's question of that number, in the owner's words,
 * until the accountant answers it. CIT-15 only when the books aren't in SGD; CIT-16 is
 * the refusal of a first year over 12 months.
 */
export const SG_CIT_DEFAULTS: Record<string, string> = {
  'CIT-1':
    'Revenue (item 24) is the accounts under Direct Income (Sales Income and Management Income). Other income, such as interest, grants, service charges and other income, is left out and listed.',
  'CIT-2':
    'Net profit before tax (item 1) is the profit for the year with the accounts under Tax Expenses added back, on the view that they hold income tax and nothing else.',
  'CIT-3':
    'Non-tax deductible expenses (item 4) always include depreciation, Donations and Loss on Disposal of FA, each account once, and the owner can add accounts but not take these out. Depreciation is the accounts under Depreciation, any other expense account of the Depreciation type, and the depreciation expense account of each fixed asset in the register, even one outside the Depreciation group. An account under Tax Expenses is added back in item 1 only, never in item 4, even when it is under Depreciation, of the Depreciation type, a fixed asset’s depreciation expense account, Donations or Loss on Disposal of FA. IRAS’s notes name depreciation and donations; they don’t name a loss on disposing of a fixed asset, which is added back as not revenue in nature.',
  'CIT-4':
    'Government grants stay in the profit as booked: no adjustment is made unless the owner names their account as non-taxable or separate-source income.',
  'CIT-5':
    'Currency exchange differences stay in the profit as booked: no adjustment is made for an unrealised or capital part unless the owner names the account.',
  'CIT-6':
    'Directors’ fees (item 26) are the Directors Fees account only: directors’ salaries or CPF booked in the shared Salaries or CPF accounts count in item 27 instead, so item 26 may be too low. Item 27 is Salaries, Bonuses, CPF, Incentives and Staff Commission Paid; SDF, FWL and Staff Welfare are left out.',
  'CIT-7':
    'Medical expenses (item 28) are the Medical Expenses account as in the financial statements, with no cap applied: any limit on what is deductible belongs to the tax computation, not this figure. Transport (item 29) is Travel Expenses plus Staff Transport. Entertainment (item 30) is Entertainment Expenses, without Staff Meals.',
  'CIT-8':
    'Inventories and trade receivables (items 31 and 32) are the ledger balances at the end of the period read, on the Stock and Receivable accounts, as booked (the chart has no provision account). Card receivables are left out and listed.',
  'CIT-14':
    'The figures to enter are in whole dollars, rounded half away from zero; the exact amounts to the cent are beside them.',
  'CIT-15':
    'The figures are in the books’ currency, not converted to Singapore dollars. The books’ currency is taken to be the company’s functional currency, the one IRAS has the tax computation prepared in; the amounts declared in the return are in Singapore dollars, which the accountant works out.',
  'CIT-16':
    'A first financial year longer than 12 months isn’t attributed to two years of assessment here: the accountant attributes it.',
  'CIT-17':
    'Gross profit (item 25) is revenue less the accounts under Expenses-Direct (Cost of Goods Sold, Cost of Sales, Expenses Included in Valuation and Stock Adjustment).',
  'CIT-18':
    'The accounts under Interest Income (current account and fixed deposit interest) are separate-source income, taken out in item 2 and entered gross in item 15, with no expenses set against them and never below 0. An account the owner names as non-taxable moves to item 3 instead.',
  'CIT-19':
    'Other Income and Service Charges stay in the trade profit unless the owner names them as separate-source or non-taxable income.',
  'CIT-20':
    'When the amounts set off are more than the income they are set against (items 11 to 13 against the income before them, or items 18 and 19 against item 17), Pacioli gives no figure for item 17 or item 20: IRAS carries the part not used forward, and the accountant enters these items.',
  'CIT-21':
    'Items worked out from others (5, 9, 14c, 17 and 20) are worked out from the whole-dollar figures to enter of the items they use, as myTax does from the amounts entered. Their exact amounts are the same sums to the cent, so the two can differ by a dollar.',
};

/** Items the answer doesn't fill, with why. */
export const SG_FORM_CS_NOT_FILLED = [
  {
    items: Array.from({ length: 19 }, (_, i) => i + 2),
    about: 'The tax adjustments in Part B (items 2 to 20).',
    why: 'They need the accountant’s tax computation and amounts IRAS holds, such as those brought forward from earlier years. This answer gives the figures from the financial statements only.',
  },
  {
    items: [21, 22, 23],
    about: 'Items 21 to 23.',
    why: 'IRAS’s user guide lists the unutilised capital allowances, losses and donations carried forward among the lines myTax computes; Pacioli doesn’t work them out.',
  },
  {
    items: Array.from({ length: 16 }, (_, i) => i + 33),
    about: 'The other items in Part C (items 33 to 48).',
    why: 'They ask about the company’s activities, shareholders and claims, which only the owner or the accountant can answer.',
  },
];

/** The Part B items the owner or the accountant states: none is read from the books. */
export const SG_FORM_CS_STATED_ITEMS = [
  '6',
  '7',
  '8',
  '10',
  '11',
  '12',
  '13',
  '14a',
  '14b',
  '16',
  '18',
  '19a',
  '19b',
] as const;
export type SgFormCsStatedItem = typeof SG_FORM_CS_STATED_ITEMS[number];

/** Where each stated item comes from, in the owner's words. */
export const SG_FORM_CS_WHERE: Record<SgFormCsStatedItem | '15', string> = {
  6: 'The accountant: the renovation or refurbishment costs the company claims under section 14N.',
  7: 'The accountant: the enhanced deductions the company claims under the Enterprise Innovation Scheme.',
  8: 'The accountant: further and other deductions, such as qualifying research and development, approved trade fairs or costs before the business started.',
  10: 'The accountant’s capital allowance schedule: a balancing charge on a fixed asset sold or no longer used.',
  11: 'IRAS’s pre-filled amount on myTax (unutilised capital allowances brought forward), or the company’s own record if it differs.',
  12: 'The accountant’s capital allowance schedule for this year.',
  13: 'IRAS’s pre-filled amount on myTax (unutilised losses brought forward), or the company’s own record if it differs.',
  '14a': 'The accountant: the total rent the company earned in the year.',
  '14b': 'The accountant: the expenses incurred directly to earn that rent.',
  16: 'The accountant: other taxable income outside the company’s trade that isn’t rent or interest.',
  18: 'IRAS’s pre-filled amount on myTax (unutilised donations brought forward), or the company’s own record if it differs.',
  '19a':
    'IRAS’s pre-filled amount on myTax and its View Donations service: this year’s approved donations, as the deduction IRAS allows.',
  '19b':
    'IRAS’s View Donations service and the accountant: the deduction for this year’s overseas donations under IRAS’s schemes.',
  15: 'The accountant: the interest income under Interest Income, gross, in Singapore dollars.',
};

/** The note on the owner's account lists in each answer. */
export const SG_CIT_CHOICES_NOTE =
  'A list passed in the call is used for this answer; a list not passed is the owner’s saved one; a list neither passed nor saved is none, and items 2 to 4 then use the defaults only. Only the owner saves the lists; the agent can’t.';

/** What the tax adjustments leave out, and why. */
export const SG_FORM_CS_NOT_IN_ADJUSTMENTS = [
  {
    about:
      'The tax itself: the exempt amount, the tax on the income, the rebate and what is payable.',
    why: 'This answer stops at item 20 and works out no tax.',
  },
  {
    about: 'Items 21 to 23.',
    why: 'IRAS’s user guide lists the unutilised capital allowances, losses and donations carried forward among the lines myTax computes; Pacioli doesn’t work them out.',
  },
  {
    about: 'Part C (items 24 to 48).',
    why: 'Items 1 and 24 to 32 are in Pacioli’s Form C-S headline figures; the rest only the owner or the accountant can answer.',
  },
];
