/**
 * Singapore corporate income tax (issue 120, preview): the IRAS sources,
 * item labels, year-of-assessment rule, revenue thresholds, owner
 * questions and default words that `get_sg_form_cs_headline`
 * (tools/sgFormCsHeadline.ts) returns, kept apart so later Singapore tax
 * work (the tax computation, capital allowances, a page) can reuse them.
 *
 * Pacioli prepares figures and a preview only: nothing here files,
 * submits or sends anything, and no tax figure (rate, chargeable income,
 * exemption, rebate, tax payable) is computed by this tool.
 *
 * Quotes: the exact words of IRAS's Explanatory Notes to Form C-S (YA
 * 2026) and its FAQs on filing Form C-S (both PDFs, read 14 Dec 2026),
 * and of two IRAS web pages, the overview of Form C-S/ Form C-S (Lite)/
 * Form C and Dormant Companies, each re-read by hand. Form C-S (Lite)'s
 * own field list (in IRAS's user guide, pages 25 to 40, as screenshots)
 * is not read, so nothing here claims it.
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

/** What the revenue alone points to; the owner's answers decide the rest. */
export type SgFormCsSummary =
  | 'lite-or-cs-if'
  | 'cs-if'
  | 'form-c-unless-concession';

export const SG_FORM_CS_WORDS: Record<SgFormCsSummary, string> = {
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
  'CIT-6':
    'Directors’ fees (item 26) are the Directors Fees account only: directors’ salaries or CPF booked in the shared Salaries or CPF accounts count in item 27 instead, so item 26 may be too low. Item 27 is Salaries, Bonuses, CPF, Incentives and Staff Commission Paid; SDF, FWL and Staff Welfare are left out.',
  'CIT-7':
    'Medical expenses (item 28) are the Medical Expenses account as in the financial statements, with no cap applied: any limit on what is deductible belongs to the tax computation, not this figure. Transport (item 29) is Travel Expenses plus Staff Transport. Entertainment (item 30) is Entertainment Expenses, without Staff Meals.',
  'CIT-8':
    'Inventories and trade receivables (items 31 and 32) are the ledger balances at the end of the period read, on the Stock and Receivable accounts, as booked (the chart has no provision account). Card receivables are left out and listed.',
  'CIT-14':
    'The figures to enter are in whole dollars, rounded half away from zero; the exact amounts to the cent are beside them.',
  'CIT-15':
    'The figures are in the books’ currency, not converted to Singapore dollars.',
  'CIT-16':
    'A first financial year longer than 12 months isn’t attributed to two years of assessment here: the accountant attributes it.',
  'CIT-17':
    'Gross profit (item 25) is revenue less the accounts under Expenses-Direct (Cost of Goods Sold, Cost of Sales, Expenses Included in Valuation and Stock Adjustment).',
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
    why: 'IRAS’s notes for YA 2026 don’t describe them, so Pacioli doesn’t know what they ask; the accountant fills them from the form.',
  },
  {
    items: Array.from({ length: 16 }, (_, i) => i + 33),
    about: 'The other items in Part C (items 33 to 48).',
    why: 'They ask about the company’s activities, shareholders and claims, which only the owner or the accountant can answer.',
  },
];
