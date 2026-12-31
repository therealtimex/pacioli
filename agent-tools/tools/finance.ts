/**
 * Issue 232 (FP&A phase 1): read-only key figures and a rolling cash
 * forecast. The engine is agent-tools/finance/; these are the tools. Also
 * at POST /api/agent-tools/finance/kpis and /finance/cash-forecast; issue
 * 236's get_payment_behaviour and get_chase_list at /finance/payment-behaviour
 * and /finance/chase-list; issue 235's tax calendar at /finance/tax-calendar;
 * issue 239's get_cash_bridge at /finance/cash-bridge.
 */
import {
  behaviourOut,
  LOOKBACK_MAX,
  LOOKBACK_MIN,
  paymentBehaviour,
  supplierOut,
  supplierTiming,
} from '../finance/behaviour';
import { fieldError } from '../errors';
import {
  chaseList,
  chaseOut,
  HORIZON_MAX,
  HORIZON_MIN,
  LIMIT_MAX,
  LIMIT_MIN,
} from '../finance/chase';
import { cashBridge } from '../finance/bridge';
import {
  BASES,
  DEFAULT_TOP,
  DIMENSIONS,
  explainChange,
  MAX_TOP,
} from '../finance/drivers';
import { cashForecast } from '../finance/forecast';
import { taxCalendar } from '../finance/taxCalendar';
import { DEFAULT_MONTHS, financeKpis, MAX_MONTHS } from '../finance/kpis';
import { balancesInDoubt } from '../openAmountsList';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const kpiInput = s.object({
  asOf: s.date(
    'The day to read at. The window is the whole calendar months ending at the last month-end on or before it.'
  ),
  months: s.optional(
    s.int({
      min: 1,
      max: MAX_MONTHS,
      description: `How many whole months the window holds (${DEFAULT_MONTHS} unless given).`,
    })
  ),
  fasterCollectionDays: s.optional(
    s.int({
      min: 1,
      max: 365,
      description:
        'Issue 236: add cashFreedIllustration, "collecting this many days faster frees about that many × daily sales" (an illustration from the window\'s average, not a forecast).',
    })
  ),
});

export const getFinanceKpisTool: ReadTool = {
  name: 'get_finance_kpis',
  kind: 'read',
  description: `Issue 232: the company's key figures over a window of whole calendar months (\`months\`, ${DEFAULT_MONTHS} unless given, 1–${MAX_MONTHS}, ending at the last month-end on or before asOf), each with its formula in words and the parts it is made of, so it can be checked by hand. Read-only: nothing is written. Amounts are exact decimal strings in the company currency (foreign balances at book value). \`burn\`: per month (\`months\`) and in total, \`grossBurn\` = cash paid out of the cash accounts (get_cash_flow_statement's), by the entries that moved it, split by section (\`paidOut\`: operating, investing, financing, unclassified, read from the accounts on each entry's other side; an income or expense account is operating); an entry pays out, or receives, only the cash it moved: what its other side settled without cash (equipment bought partly on a loan, a loan repaid out of a sale's proceeds, a fee set off) is given per month in \`nonCash\` with its \`label\`, and in total; \`netBurn\` = gross burn − cash received, leaving out financing inflows (new loans, owners' money, given as \`financingInflows\`) so a raise or a loan never lengthens the runway; each month net burn − financing inflows = the fall in cash (\`cashMoved\` negated); money moved between cash accounts (\`transfersBetweenCashAccounts\`) and the revaluation of foreign cash are no burn; each month \`ties\` when the cash the entries moved + \`revaluationOfCash\` = the cash accounts' movement. \`runway\`: cash at the window's end ÷ the average monthly net burn, in months to one decimal with \`exact\`; \`status\` "burning", "notBurning" (average net burn 0 or less: no number) or "noCash". \`operatingMargin\`: operating profit ÷ net revenue (\`value\` to 4 places, \`percent\`); Vietnam (TT133, TT99): the B02 form's line 30 ÷ line 10 (line 30 includes financial income and costs, by Vietnamese rules); elsewhere net revenue = income less what is under an "Indirect Income" group, operating profit = net revenue − every expense but income tax (account type Tax), with \`leftOut\`; \`reason\` NO_REVENUE when net revenue is 0 or less. \`workingCapital\`: current assets − current liabilities at the window's end; Vietnam: B01-DN 100 − 310 (TT99), B01b-DNN 100 − 410 (TT133), every balance on its short-term line (Pacioli keeps no term); elsewhere the accounts under the chart's "Current Assets" and "Current Liabilities" groups; a chart without them (US nonprofit, HOA) gets \`value\` null, \`reason\` NO_CURRENT_GROUPS. \`dso\` / \`dpo\`: trade receivables (payables: accounts of type Receivable, Payable) at the window's end ÷ sales (purchases) invoiced in the window, tax included, returns netted, × the window's days; \`reason\` NO_SALES / NO_PURCHASES when there were none; \`textbook\` gives net revenue and cost of sales for the version on those. Refused (BUSINESS_RULE_VIOLATION): NO_FISCAL_YEAR (no fiscal year set), TOO_FEW_MONTHS (the books start after the window's first day: \`booksStart\`, \`wholeMonths\` in the books; ask for fewer), AFTER_LAST_ENTRY (the last entry, \`lastEntryDate\`, is before the window's first day). \`window.entries\` counts the entries in the window; one with none, though the books go on after it, says so in \`window.note\`.`,
  input: kpiInput,
  async run(ctx, args: InferShape<typeof kpiInput.shape>) {
    return financeKpis(ctx, args);
  },
};

/** Issue 235: the tax calendar's per-call facts (get_tax_calendar, and get_cash_forecast's taxFacts). */
const taxFactFields = {
  vatFrequency: s.optional(
    s.enum(
      ['monthly', 'quarterly'] as const,
      'Vietnam: how the company files VAT, for this answer only; it wins over what the owner saved on the VAT return page (choices.vatFrequency says which). With neither, VAT is unknown.'
    )
  ),
  annualEstimate: s.optional(
    s.string({
      max: 30,
      isAmount: true,
      description:
        "Vietnam: the year's CIT as estimated (đồng), for the CIT year in choices.citYear: the 80% line's target while the year runs, and the final remainder when get_cit_return can't give one.",
    })
  ),
  annualFinalised: s.optional(
    s.string({
      max: 30,
      isAmount: true,
      description:
        "Vietnam: the year's CIT as finalised (đồng), for choices.citYear; wins over get_cit_return's E1 and annualEstimate for the 80% line.",
    })
  ),
  insuranceAccounts: s.optional(
    s.object({
      bhxh: s.optional(
        s.string({ max: 20, description: 'BHXH account code; default 3383.' })
      ),
      bhyt: s.optional(
        s.string({ max: 20, description: 'BHYT account code; default 3384.' })
      ),
      bhtn: s.optional(
        s.string({
          max: 20,
          description:
            'BHTN account code; default 3386 on Circular 99, 3385 otherwise.',
        })
      ),
    })
  ),
  stated: s.optional(
    s.array(
      s.object({
        label: s.string({ min: 1, max: 140, description: 'What it is.' }),
        amount: s.string({
          max: 30,
          isAmount: true,
          description: 'The amount owed, company currency.',
        }),
        dueDate: s.optional(s.date('The day it is due; none: undated.')),
        layer: s.int({
          min: 1,
          max: 3,
          description: '1 collected on trade, 2 payroll, 3 tax on profit.',
        }),
        account: s.optional(
          s.string({
            max: 140,
            description:
              'Its liability account (code or name). Refused when the calendar already reads it (STATED_ACCOUNT_COVERED).',
          })
        ),
      }),
      {
        max: 50,
        description:
          'Obligations the books do not hold, for this answer only (never saved).',
      }
    )
  ),
  depositSchedule: s.optional(
    s.enum(
      ['monthly', 'semiweekly'] as const,
      "United States: the Form 941 deposit schedule, for a year whose lookback the books don't cover (get_deposit_schedule's stated). Without it those deposits are unknown."
    )
  ),
  salesTax: s.optional(
    s.array(
      s.object({
        account: s.string({
          max: 140,
          description: 'The sales tax liability account (name or code).',
        }),
        frequency: s.enum(
          ['monthly', 'quarterly', 'annual'] as const,
          'How the state has the company file it (calendar periods).'
        ),
        dueDay: s.string({
          max: 4,
          pattern: /^([1-9]|[12][0-9]|3[01]|last)$/,
          patternHint: 'must be a day 1 to 31, or "last"',
          description:
            'The day of the month after the period it is due (a shorter month: its last day), or "last".',
        }),
      }),
      {
        max: 50,
        description:
          'United States: each sales tax account’s filing frequency and due day, for this answer only. Without it the account is owed, undated.',
      }
    )
  ),
  corporateTax: s.optional(
    s.object({
      annualEstimate: s.optional(
        s.string({
          max: 30,
          isAmount: true,
          description:
            "United States, a C corporation: the tax year's estimated income tax; a quarter is due on the 15th of the 4th, 6th, 9th and 12th months (Publication 542).",
        })
      ),
      balanceDue: s.optional(
        s.object({
          amount: s.string({
            max: 30,
            isAmount: true,
            description: 'The amount.',
          }),
          dueDate: s.date('The day it is due.'),
        })
      ),
    })
  ),
  gstPeriodMonths: s.optional(
    s.int({
      min: 1,
      max: 6,
      description:
        "Singapore: the GST accounting period's length in months (1, 3 or 6), aligned to the financial year's end, for this answer only; it wins over what the owner saved on the GST F5 page. With neither, GST is unknown.",
    })
  ),
  sgCit: s.optional(
    s.object({
      noticeDate: s.optional(
        s.date(
          "Singapore: the date of IRAS's notice of assessment (tax due one month after it)."
        )
      ),
      giro: s.optional(
        s.array(
          s.object({
            date: s.date('The instalment’s deduction date.'),
            amount: s.string({
              max: 30,
              isAmount: true,
              description: 'The instalment.',
            }),
          }),
          { max: 12, description: 'Singapore: the GIRO instalment plan.' }
        )
      ),
    })
  ),
};

const forecastInput = s.object({
  asOf: s.date(
    'The day the forecast starts from: cash and open items as at its end.'
  ),
  horizon: s.enum(
    ['13weeks', '12months'] as const,
    "13 weeks (Monday to Sunday, the first holding asOf) or 12 calendar months (the first being asOf's month)."
  ),
  overdue: s.optional(
    s.enum(
      ['separate', 'firstPeriod'] as const,
      'Items due before asOf: their own row, out of the running balance (separate, default), or assumed settled in the first row (firstPeriod).'
    )
  ),
  runRate: s.optional(
    s.boolean(
      'Add, in every row, the average cash a month moved over the last whole months (up to 3) by journal entries between cash and income or expense accounts and payments on account, labelled "run rate (assumed)". Off unless asked.'
    )
  ),
  timing: s.optional(
    s.enum(
      ['dueDate', 'behaviour'] as const,
      "Issue 236: dueDate (default) dates every open invoice on its due date. behaviour dates each open sales invoice on its expected date (its due date + the customer's usual delay, as get_payment_behaviour gives it, never before asOf), or with the overdue items when it is already later than usual; each such item carries its dueDate and delay. Payables, credit notes and till sales stay on their due dates."
    )
  ),
  tax: s.optional(
    s.boolean(
      'Issue 235 (preview): add the tax payments get_tax_calendar finds at the same asOf. Off (the default): the answer is as without it, byte for byte.'
    )
  ),
  taxFacts: s.optional(
    s.object(
      taxFactFields,
      "With tax: the tax calendar's per-call facts (as get_tax_calendar takes them), for this answer only."
    )
  ),
});

export const getCashForecastTool: ReadTool = {
  name: 'get_cash_forecast',
  kind: 'read',
  description: `Issue 232: a rolling cash forecast of what Pacioli already knows, in 13 weeks or 12 months from asOf. Read-only: nothing is written. Amounts are exact decimal strings in the company currency. \`openingCash\` is the cash accounts' balance at the end of asOf (get_cash_flow_statement's). Each row gives \`openingCash\`, \`receipts\` and \`payments\` (\`total\`, \`bySource\`, \`items\` with the document, party, date and \`expected\` date), \`closingCash\`, and \`nonCash\` (shown, never in cash). Sources: open receivables and payables as at asOf (get_party_statement's ageing: posted invoices and notes, outstanding after the allocations dated on or before asOf, company currency at the booked rate), each in the row holding its due date; each future run of an enabled recurring template not run yet (an invoice: the grand total and due date of the draft it would make, built in memory as create_draft_sales_invoice / create_draft_purchase_invoice builds it, pricing rules and tax rounding included, never saved; a journal entry: its lines on cash accounts, on its run date); with \`runRate\`, the average cash a month over the last whole months (up to 3) moved by journal entries between cash and income or expense accounts and by the unallocated part of payments, in every row (weeks: × 12 ÷ 52), its \`label\` saying what it holds, with \`parts\` (journalEntries, advances: payments' unallocated part) and every entry counted in \`entries\`; never capital, loans, transfers or revaluations. \`nonCash\`: prepaid and deferred allocations and depreciation, in the row holding each month end. Overdue items (due before asOf): \`overdue\` with \`mode\` "separate" (default: not in the running balance; \`closingCashIfOverdueSettledNow\` counts them) or "firstPeriod". \`beyondHorizon\` holds items due after the last row. \`ties\` per side: open items + payments on account + rows with no party = the control accounts' balance at asOf, with the \`difference\`; \`tiesToOpenItems\` when both tie. \`recurring\`: \`counted\` runs in the rows (a run due after the last row is in \`beyondHorizon\`), and the templates \`behind\` (a past run not drafted: counted nowhere), \`disabled\`, \`wouldNotDraft\` (a run the draft tool would refuse, with its code and message: counted nowhere) and \`noCash\`. \`drafts\`: documents not posted, listed and counted nowhere. \`cannotKnow\` and \`assumptions\` are on every answer: say them when you give the forecast. With \`tax: true\` (issue 235, preview), the tax payments get_tax_calendar finds at the same asOf (its per-call facts in \`taxFacts\`): each dated, unpaid obligation is a payment item (\`source\` tax: \`tax: true\`, \`obligation\`, \`kind\`, \`period\`, \`basis\`, \`method\`, \`rule\`, \`ask\` as get_tax_calendar gives it) in the row holding its date, with the overdue payments when its date is past, or beyond the horizon; \`bySource\` gains \`tax\`; a recurring journal template's cash to accounts the calendar reads is taken out (only that cash; the whole template when every other line is one), listed in \`recurring.replacedByTaxCalendar\`; \`tax\` gives the \`check\` (rows + overdue + beyond the horizon = every dated obligation's unpaid amount, \`ofWhichInLayers\` and \`ofWhichNotInLayers\`), the \`undated\` and \`unknown\` items, \`spendable\` and \`choices\`; \`cannotKnow\` says so. On a Vietnamese company's books in another currency, tax in đồng is in no row but in \`tax.inVnd\` (issue 393): say its \`note\`. Without \`tax\` the answer is as before, byte for byte. Refused (BUSINESS_RULE_VIOLATION): NO_FISCAL_YEAR.`,
  input: forecastInput,
  async run(ctx, args: InferShape<typeof forecastInput.shape>) {
    return cashForecast(ctx, args);
  },
};

/* Issue 236 round 1: how customers pay, and whom to chase this week. */

const behaviourInput = s.object({
  asOf: s.date(
    'The day to read at: settlements dated on or before it, outstanding as at its end.'
  ),
  party: s.optional(
    s.string({
      max: 200,
      description:
        'One customer (one supplier, with side "payable"): its figures, and each of its settlement events (date, settling document, due date, days and weight) to check by hand.',
    })
  ),
  side: s.optional(
    s.enum(
      ['receivable', 'payable'] as const,
      'receivable (default): how customers pay us; payable: how we pay our suppliers, with the bills due.'
    )
  ),
  horizonDays: s.optional(
    s.int({
      min: HORIZON_MIN,
      max: HORIZON_MAX,
      description:
        'Side "payable" only: list the bills due in asOf..asOf + horizonDays − 1 (7 unless given).',
    })
  ),
  lookbackDays: s.optional(
    s.int({
      min: LOOKBACK_MIN,
      max: LOOKBACK_MAX,
    })
  ),
});

export const getPaymentBehaviourTool: ReadTool = {
  name: 'get_payment_behaviour',
  kind: 'read',
  description:
    'Issue 236: how each customer actually pays, from the settlements Pacioli holds. Read-only: nothing is written; the same books and asOf give the same answer. A settlement event is a posted document taking something off a posted sales invoice (returns and till sales are never subjects): each Receive payment row naming it, weighted by its amount × (the payment amount − its write-off) ÷ the payment amount; each journal entry crediting it (lines netted per invoice), weighted up to the cash the entry moved on the cash accounts, pro rata when it moved less (an allocation of an advance, an offset or a write-off by journal moves none: `settledWithoutCash`, invoices and amount). Credit notes, loyalty points, revaluations and Pay payments are no cash. Its date is the later of the document\'s date and the invoice\'s; `days` = that date − the due date (the invoice date when it has none). Per customer (`customers`) and for the company (`company`), over the lookback window (asOf − lookbackDays, asOf], 365 days unless given: `paidLateDays` = Σ weight × days ÷ Σ weight, to one decimal half away from zero, with `exact`; `n` = invoices with a cash event; `weight`; `onTimeShare` (the weight paid on or before due, percent); `latestEvent`; `delayUsed` {days, basis, n}: the whole number nearest the unrounded figure, the customer\'s when its n is 3 or more, else the company\'s when its n is 3 or more, else 0 with basis none. `open`: each open invoice as at asOf with its outstanding (company currency; `foreign` too for a foreign invoice), days overdue and `expected` = due date + the delay used, never before asOf, or null with `laterThanUsual` when it is already more days overdue than the delay (or than 0): no date is invented. `stretch`: the last 90 days against the rest of the window, "warn" when the recent n is 2 or more, the prior n 3 or more and the recent figure 15 days or more later, else "noWarning" or "notEnoughHistory". With `party`, `events` lists that customer\'s events (date, invoice, document, due date, days, amount, weight, and `noCash` with its reason when it weighs nothing), so each figure can be checked by hand. `formula`, `defaults` (the named constants) and `basis` are on every answer. Refused: an unknown party NOT_FOUND; a supplier, and lookbackDays outside 30–1095, VALIDATION_ERROR.',
  input: behaviourInput,
  async run(ctx, args: InferShape<typeof behaviourInput.shape>) {
    if (args.side === 'payable') {
      const t = await supplierTiming(ctx.fyo, args);
      return {
        ...supplierOut(ctx.fyo, t, args.party),
        ...(await balancesInDoubt(ctx.fyo, args.asOf, args.party, 'payable')),
      };
    }
    if (args.horizonDays !== undefined)
      throw fieldError(
        'horizonDays',
        'horizonDays lists the bills due on side "payable"; for customers, get_chase_list takes its own horizonDays'
      );
    const b = await paymentBehaviour(ctx.fyo, args);
    return {
      ...behaviourOut(ctx.fyo, b, args.party),
      ...(await balancesInDoubt(ctx.fyo, args.asOf, args.party, 'receivable')),
    };
  },
};

const chaseInput = s.object({
  asOf: s.date('The day to read at: open invoices as at its end.'),
  limit: s.optional(s.int({ min: LIMIT_MIN, max: LIMIT_MAX })),
  horizonDays: s.optional(s.int({ min: HORIZON_MIN, max: HORIZON_MAX })),
});

export const getChaseListTool: ReadTool = {
  name: 'get_chase_list',
  kind: 'read',
  description:
    "Issue 236: the invoices most worth a call this week, each with its reason as data, in a fixed order you can check by hand (no score). Read-only: it lists only; sending a reminder is outside Pacioli. Built on get_payment_behaviour's figures as at asOf. Groups, in this order: A, later than usual (more days overdue than the customer's delay used, or than 0); B, overdue within the customer's usual delay; C, due in asOf..asOf + horizonDays − 1 (7 days unless given) from a customer whose delay used is 7 days or more. Within a group: outstanding, largest first; then days overdue, most first; then the invoice name. Set apart first, under `apart`: `beingRecorded`, an invoice a draft payment, journal entry or credit note names (the drafts as they stand now, not as at asOf, with `by`); then `useCreditFirst`, per customer in chase order, an invoice its credit on account (get_party_statement's onAccount) covers, company-currency invoices only; one only partly covered stays in the list with `creditLeft`. `list` holds the first `limit` (3 unless given, 1–20), `more` how many were cut off, `groups` the count and outstanding of each group. Each item: party, invoice, date, due date, days overdue, outstanding (company currency, `foreign` too), `delay` {days, basis, n}, `group`, `expected` or `laterThanUsual`. `stretch.warnings`: customers paying 15 days or more later in the last 90 days than before, with their open and overdue totals; `stretch.notEnoughHistory` the customers without the sample. Write the owner's sentence from these fields, e.g. A: \"usually pays on time; this one is 22 days late\". `formula` and `defaults` are on every answer.",
  input: chaseInput,
  async run(ctx, args: InferShape<typeof chaseInput.shape>) {
    return {
      ...chaseOut(ctx.fyo, await chaseList(ctx.fyo, args)),
      // Issues 413, 416: whom not to call yet.
      ...(await balancesInDoubt(ctx.fyo, args.asOf, undefined, 'receivable')),
    };
  },
};

const taxCalendarInput = s.object({
  asOf: s.date(
    'The day to read at: everything as at its end (payments dated on or before it).'
  ),
  horizon: s.enum(
    ['13weeks', '12months'] as const,
    'As get_cash_forecast: 13 weeks (Monday to Sunday, the first holding asOf) or 12 calendar months. Obligations dated in it are marked inHorizon.'
  ),
  ...taxFactFields,
});

export const getTaxCalendarTool: ReadTool = {
  name: 'get_tax_calendar',
  kind: 'read',
  description: `Issue 235 (preview): the company's tax and contribution payments as at asOf, read-only (nothing is posted, drafted, saved, filed or paid). Each obligation: \`kind\`, \`period\`, \`accounts\`, \`amount\` (in its \`currency\`) with \`basis\` (owed: the period has ended; accruing: still running, "so far"; estimated; stated) and \`method\` (returnTool, ledgerMovement, stated, or filedReturn: the owner recorded that VAT return as filed), \`source\`, \`date\` {used: the last day it can be paid without a charge, basis rule/stated/none, source, lawDay, onWeekend, note, reason}, \`paid\` and \`payments\` (oldest amount first; VAT may show an \`offset\` of 1331 set off in the same entry), \`corrections\`, \`ask\` (questions for the owner that the amount depends on: say them whenever you give the amount), \`unpaid\`, \`status\` (paid, partlyPaid, unpaid, overdue with overdueSince, or toCheck: nothing is left to pay of the amount, or it is a credit, but the VAT return asks about an amount for [37] or [38] that isn't in it; never call it paid, tell the owner \`toCheck.words\` and give them \`toCheck.page\`), \`toReview\` (whatever the status: what the VAT return's page flags beside this amount, in no figure here; tell the owner \`toReview.words\` with the amount and give them \`toReview.page\`) and \`inHorizon\`. \`credits\` (a VAT carried forward), \`unknown\` (with \`reason\` and the \`fact\` that would size or date it: ask the owner for it, never guess), \`ties\` per queue (the accounts' balance against Σ unpaid, \`difference\`; \`contractorVat\`, Vietnam: VAT on foreign contractors’ bills that is on 1331 but that no return deducts, less VAT withheld for them that a return deducts and no entry has put on 1331, so it can be below zero; \`importVat\`, Vietnam: VAT paid at customs that is on 1331 and in no amount here; both already allowed for), \`lateCharges\` (rates and sources; amounts are never computed), \`choices\` (where each fact came from), \`issues\` (CAR_LIMIT_NOT_COUNTED { documents, amount, period }: an owner's answer about a passenger car can't be counted in the VAT here, so the VAT shown can be too low by up to \`amount\`: say so when you give it, and read get_vat_return for its \`period\`, which says what to ask the owner), \`assumptions\` and \`cannotKnow\`: say them. Issue 293, Vietnam: \`notByBank\` { periods, note } names, by VAT period, purchases of 5 million đồng or more not paid by bank; no amount counts them: tell the Human its \`note\`, and for the running period \`inTime\` { late, soon, total, payBy }, the bills a bank payment still saves and the first day to pay by (get_vat_return lists them). Each queue lists the periods ending in the 12 months before asOf's month and the running one (\`listedFrom\`); older balances are an "owed before" item. Vietnam: VAT (get_vat_return [40]; running period from the ledger; dated by the frequency the owner saved on the VAT return page, each stretch from its month, or by vatFrequency for this answer; months before the first saved stretch are in the opening item, said in assumptions; issue 403: VAT paid at customs is left out by the return, so \`amount\` is the return’s and \`importVat\` { byTheReturn, withIt, without, paidAs, entries } names the others, with a sentence in \`ask\`: say it before anyone pays; an exact payment settles the month as \`added\`, \`shown\` or \`without\`; a period whose return the owner recorded as filed, on the VAT return page, owes that (\`method\` filedReturn, the record in \`filed\`), and the next one starts from its [43]: \`ties\` has what that differs from the books by in \`filed\`, and REFUND_NOT_ON_RECORD { period, amount } a refund that no recorded return asks for; FILED_RETURN_NOT_RECORDED { period }: the last return due has no record, so the next [22] comes from the books: tell the owner when you give the VAT), FCT withheld (due as get_fct_return dates it; a 33311 payment counts as the contractor's VAT when its entry is on the contractor's payable or links the voucher that withheld it; else by what was due: the company's own VAT first, then the contractors': FCT_VAT_PAYMENT_UNNAMED, whose \`countedAs\` says which; before telling the owner to pay what it shows as unpaid, ask what the tax payment slip says; an entry that took VAT off 1331 while a contractor's bill was still there, without naming the contractor or the bill, or put VAT on 1331 that can be what was withheld for one: CONTRACTOR_VAT_ENTRY_UNNAMED, with \`countedAs\` too: ask the owner whose VAT it was; the credit has VAT withheld for contractors that nobody has booked on 1331: CONTRACTOR_VAT_IN_CREDIT, right only if those months' returns were filed with it in [24]: ask the owner), CIT provisional (get_cit_quarters as at asOf; issue 400: a payment counts whatever else is in its entry; what isn't counted stands in \`ask\` beside the oldest open amount and in CIT_ENTRIES_NOT_COUNTED, with the reason: say it before anyone pays that amount), the CIT final remainder (get_cit_return's I1 with the provisional tax paid by asOf, less the unpaid quarters) ; the owner's 31 December true-up (saved on the CIT return page, \`choices.yearEndTrueUp\`) moves that much, at most Q4's amount, from Q4 to the remainder (\`extra.trueUpMoved\`, \`extra.trueUp\`), and \`citEightyPercent\` (target 80% of annualFinalised, else E1 after the year, else annualEstimate; \`toReach\` is advice), PIT withheld (3335 by quarter, as get_pit_return's tie), insurance (BHXH, BHYT, BHTN by payroll month, due the last day of the next month; a weekend move is not confirmed) and the trade-union fee (3382, undated). Issue 410: tax withheld on 3335 in an entry without 334 is an item of its own (vn-pit-profit-… against 421, else vn-pit-other-…), due with the VAT return; money received for staff on 338x is vn-insurance-received or vn-trade-union-received, not owed to the insurer or the union. A payment counts for one of them by its link, as the only thing open, or by its amount (\`counted\`). Else it is in TAX_PAYMENT_NOT_PLACED { queue, entries, amount }: each item shows in full, with the question in \`ask\` and the lower amount in \`unpaidAtLeast\`; \`countedElsewhere\` is left out of every sum. A payment at most 31 days before its entry, of its amount (insurance: 3 in 100 either way), is counted, with a sentence in \`ask\` and the higher amount in \`unpaidAtMost\`. What was paid too much is taken off the next item, with a sentence and \`unpaidAtMost\` too; where it can have been a benefit for staff it isn't, and \`ask\` names it beside the next item. Where all insurance is paid on 3383, a payment that isn’t about a month’s amount still counts as insurance, the oldest first: if \`ask\` says so, ask the owner whether it was sick or maternity pay, and give \`unpaidAtMost\` too. What was owed when the books began is one item, 'owed before' that day (…-opening). One question per payment, asked once: ask about each of \`entries\`, not for each item that names it. Until the owner has answered, give \`unpaid\` and \`unpaidAtLeast\` together, with the question, before they pay again. Once they have answered (in this conversation, or in what you keep between them), don’t ask again: give what is left by their answer, as \`ask\` says it. The answer can’t be saved here, and a posted entry can’t get a link later; the next such payment names the entry that booked the tax in \`links\` of create_draft_journal_entry. Never add up items yourself: use \`totals\`. TAX_ACCOUNTS_NOT_LISTED { accounts }: taxes with a balance that this calendar doesn't list. TAX_ACCOUNTS_NOT_FOUND { accounts }: the chart has no account with these numbers; TAX_ON_OTHER_ACCOUNTS { accounts }: invoices put tax on accounts that this calendar doesn't read. Tell the Human both. VAT_PAID_FOR_WHICH_PERIOD { amount }: the VAT accounts got their numbers late, and what they show to pay differs from the periods listed by this amount (more on the accounts: above 0): tell the Human its message. TAX_ACCOUNT_DIFFERS { queue, balance, listed }: the list and the account don't agree; the accountant has to look before anyone pays. A sub-tool's refusal is an unknown item naming its code, never a refusal of the answer. United States: Form 941 deposits (get_deposit_schedule's dues, each with its own status; \`depositSchedule\` per call where the books lack the lookback; a year Pacioli has no payroll rates for: accruing, undated), FUTA (get_form_940's quarters; a carried quarter is the issue FUTA_CARRIED), sales tax per liability account (get_sales_tax_liability, with \`byJurisdiction\`; dated by \`salesTax\` [{account, frequency, dueDay}] per call, else owed and undated), state and local payroll (undated), and for a C corporation \`corporateTax\` {annualEstimate: a quarter on the 15th of the 4th, 6th, 9th and 12th months; balanceDue}. Singapore (the SG chart's accounts by name; a missing one is unknown, ACCOUNT_NOT_IN_CHART): GST by the accounting period the owner saved on the GST F5 page, or \`gstPeriodMonths\` for this answer (1, 3 or 6, aligned to the year end; get_gst_f5_return's Box 8, due a month after the period), CPF (the month's Accr-CPF credits, pay-by the 14th of the next month moved past a weekend; the legal day in the note), CIT (Income Tax Payable's balance, all YAs, estimated; dated by \`sgCit\` {noticeDate} or its GIRO plan) and \`filingDates\` (ECI, Form C-S/C). \`held\`: tax a template holds until payment, per holding account with its documents: Vietnam's is already in the VAT return ([40]/[24], \`inReturn\`); the United States' and Singapore's become payable when the customer pays and are then that period's sales tax or GST (\`heldReleased\`); a release is never a tax payment. \`spendable\` (§4.5): \`cash\` (the forecast's opening cash at asOf) less three \`layers\` (1 collected or withheld on trade, 2 payroll, 3 tax on profit; each its obligations' unpaid amounts with an amount, by name), \`total\`, \`spendable\` (may be negative), \`dueWithin30\` (amount, until, obligations), \`undated\` (in their layer, with no date), \`credits\` and \`unknown\` (never in a layer), \`notInLayers\` (a future period's tax, e.g. US estimated instalments for the year running) and the owner's \`sentence\` {en, vi, parts}: say it. On books of a Vietnamese company in another currency (issue 393) each amount names its \`currency\`: what a return gives (VAT of an ended period from 2026-07, CIT) is in đồng, what only the ledger gives (the running period, VAT from before, FCT, PIT, insurance) and \`stated\` amounts are in the books' currency; never add the two or convert one. A payment counts at the đồng of its own entry: as they left a đồng account, or at the rate recorded for it (set_vnd_rates: the đồng on the payment slip ÷ the amount that left the account); with neither, that tax's open amounts are unknown (TAX_PAYMENT_WITHOUT_VND, \`owed\`): ask for the slip. With other lines in the entry, less than half a cent of the books can't be told apart: such đồng count as neither open nor paid beyond, and the payment's \`note\` says so. \`totals\` and \`spendable.total\` have the books' currency only, \`totals.inVnd\` and \`spendable.inVnd\` the đồng; \`spendable.spendable\` is null (\`why\` TAX_IN_VND, or TAX_NOT_KNOWN) while tax in đồng is open or not known: say the \`sentence\`. \`coveredAccounts\`: the accounts the calendar reads. Another country: its liability tax accounts' balances, undated. Refused: NO_FISCAL_YEAR; an asOf that isn't a date; a stated obligation on an account the calendar reads (STATED_ACCOUNT_COVERED).`,
  input: taxCalendarInput,
  async run(ctx, args: InferShape<typeof taxCalendarInput.shape>) {
    return taxCalendar(ctx, args as never);
  },
};

/* Issue 239 round 1: from profit to the change in cash. */

const bridgeInput = s.object({
  fromDate: s.date('First day of the range (inclusive).'),
  toDate: s.date('Last day of the range (inclusive).'),
  view: s.optional(
    s.enum(
      ['statement', 'b03'] as const,
      "statement (default): the cash flow statement's lines. b03 (Vietnam): add the filed B03 form's own lines (VN-B03-DNN on Circular 133, VN-B03-DN on Circular 99), each with its trace."
    )
  ),
});

export const getCashBridgeTool: ReadTool = {
  name: 'get_cash_bridge',
  kind: 'read',
  description:
    'Issue 239: why profit and cash differ over fromDate..toDate, step by step. Read-only: nothing is written. Every figure is get_cash_flow_statement\'s for the same dates (periodicity "none"), under the company\'s own classification, never recomputed: `start` (operating.netProfit), then `steps` in the statement\'s order: each adjustment line, each working capital line, the operating subtotal (kind "subtotal"), each investing line, each financing line, `unclassified` (the movement of accounts no rule classifies, never folded into another step) and `exchangeEffect` (each only when not 0); `end` (netChange). Each step has the statement\'s `line` key, label, `amount` and `accounts`, as cash effects (credit − debit: positive adds cash; receivables up 110 is −110). `cash`: opening, openingBalances (cash brought in by an opening entry inside the range; null when 0), closing. `ties`: start + every step but the subtotal = end (`steps`), opening + openingBalances + end = closing (`cash`, with the `difference`); `reconciles` and `tiesOut` are the statement\'s, never forced. `startDiffers` (else null): when the books start inside the range with an opening entry that brings in income or expense, the start leaves it out (as the statement does) while get_profit_and_loss counts it: the entries, both figures and the words. `sentence`: en and vi, for the owner: the start and the end, the 4 largest steps (no subtotal; ties by order) in fixed words per line key and sign ("customers owe X more", "equipment bought X"; a line a company setting or reporting pack labels its own way is said as "label: −X") and the other steps together, so it adds up; when the statement does not tie out, it says so first; `parts` gives each figure and word key. view "b03" (Vietnam) adds `b03`: the form\'s lines 01 to 70 (check lines left out) from get_statutory_form for the same dates, each with its code, labels, amount and `trace` (accounts in cashFlowTerms[].parts; entries moved between lines in `moved`), its `checks`, the ties 50 = netCashFromActivities, 50 + 61 = netChange, 60 = openingCash + openingBalances, 70 = 50 + 60 + 61, the form\'s `status` (preview) and `statusNote` (say it is a preview, not the filed form), and `differences` (B03 starts from profit before tax and puts CIT paid on its own line). Refused: view "b03" for a company not in Vietnam, BUSINESS_RULE_VIOLATION reason NOT_VN; for an organization type with no B03 form (household, micro), reason NO_B03_FORM with formReason FORM_NOT_FOR_ORGANIZATION_TYPE; dates as get_cash_flow_statement.',
  input: bridgeInput,
  async run(ctx, args: InferShape<typeof bridgeInput.shape>) {
    return cashBridge(ctx, args);
  },
};

const changeInput = s.object({
  subject: s.string({
    max: 200,
    description:
      'An account (name or code; a group takes its subtree), "totalIncome", "totalExpense", "netProfit", or a cash bridge step as "step:<line>" (e.g. "step:receivables").',
  }),
  fromDate: s.date('First day of the range (inclusive).'),
  toDate: s.date('Last day of the range (inclusive).'),
  base: s.optional(
    s.enum(
      BASES,
      'previousPeriod (default), previousYear, or budget (whole months only).'
    )
  ),
  budget: s.optional(
    s.string({
      max: 60,
      description:
        'With base "budget": the budget by name; leave it out for the budget in force covering fromDate\'s month.',
    })
  ),
  dimension: s.optional(
    s.enum(
      DIMENSIONS,
      'account (default), party, costCenter, project, document or item (from invoice lines, stock moves or shipments; an income subject also splits each item into price and volume).'
    )
  ),
  top: s.optional(
    s.int({
      min: 1,
      max: MAX_TOP,
      description: `How many drivers to list before the rest. Default ${DEFAULT_TOP}.`,
    })
  ),
  party: s.optional(
    s.string({
      max: 140,
      description:
        "Only this party's rows (e.g. a customer's documents behind its driver). Not with a step or base budget.",
    })
  ),
});

export const explainChangeTool: ReadTool = {
  name: 'explain_change',
  kind: 'read',
  description:
    'Issue 239: why a figure changed, and what drove it. Read-only: nothing is written. `subject`: an account (name or code; a group takes its subtree), "totalIncome", "totalExpense" or "netProfit", or a cash bridge step as "step:<line>" (get_cash_bridge\'s step line keys, e.g. "step:receivables"; not the operating subtotal or the exchange effect). `base`: previousPeriod (default) or previousYear, the ranges get_profit_and_loss compares with (comparisonFor: a whole fiscal year against the one before; `noComparison` passed through, with no drivers; overlapping ranges refused), or budget (the budget in force for those months, as get_budget_variance chooses it, or `budget` by name). Amounts: an income or expense subject is get_profit_and_loss\'s for the same dates (closing entries left out, each in its own direction; netProfit = income − expense); a balance-sheet account is its balance at toDate against its balance at the base\'s end (so against previousPeriod the change is the period\'s movement); against the budget, get_budget_variance\'s actual, budget and variance for the same budget, account, months and cost centre or project. A step is its own amount in get_cash_bridge (a cash effect), compared with nothing: its keys are the period\'s rows on its accounts (closing, book-start opening and revaluation entries left out), plus the key `statementMoves`: what the statement moved between lines, so the keys sum to the step. `dimension`: account (default), party (key null "no party"), costCenter or project (key null "unassigned"; income and expense only), or document (referenceType and referenceName; an income or expense subject reads both ranges: flag new, gone or both, base-range documents counting negative; a balance-sheet account the documents posting after the base\'s end). Every key is in `drivers` (the top `top`, default 5, at most 20, ranked by the size of its change, then label and key by code point) or in `rest` (amount, count, ups, downs); `ups` and `downs` over all keys; `ties` says top + rest = change and ups + downs = change, exactly. Each driver: current, base, change, percent (one decimal, null on a base of 0), favourable (income up, expense down; null for balance-sheet and step subjects), flag new or gone. `worthExplaining`: value, percentTest (|percent| at least 10, or a base of 0; null for a step), amountTest (|change| at least `thresholds.amount`: the larger of 1% of this period\'s income or expense and a floor, VND 1,000,000 or 100 in any other currency), the thresholds and the rule in words (`sentence`). It flags only; drivers are never filtered. `sentence`: en and vi, for the owner: the change, its percent and whether favourable, against what, the 3 largest drivers with their flags and the rest; a change not worth explaining gets the rule instead ("moved 450 (5.6%), under the 10% test, so it is not explained"). `parts` gives each figure. `party` (optional): only that party\'s rows, said with the subject in the sentence ("Revenue from Q fell …"; not with a step or the budget). Refused, first match: dates and the overlap; base other than previousPeriod for a step, reason STEP_NEEDS_PREVIOUS_PERIOD; base budget over part of a month, BUDGET_NEEDS_WHOLE_MONTHS with `accepts` (the nearest whole months), then get_budget_variance\'s own (SEVERAL_BUDGETS_IN_FORCE, NOT_FOUND); party, document or item with the budget, BUDGET_HAS_NO_DIMENSION; costCenter or project on a balance-sheet account or step, DIMENSION_NOT_ON_BALANCE_SHEET; item on a subject with nothing to read items from (a bridge step, a balance-sheet account other than the stock account, an account no invoice line posts to), NO_ITEM_SOURCE; item on the stock account with a party, VALIDATION_ERROR on party (a stock move carries none). Issue 239 round 3, dimension item: an income or expense account reads the posted sales and purchase invoice lines on it, each at the amount it posted in company currency (a Vietnamese line discount already off, a foreign row rounded as posted; returns negative; cancelled invoices left out); the stock account every stock move (its value at each end); cost of sales the Shipment stock moves. Each item driver gives `quantity` {current, base} in stock units. What no item line or stock move explains (journal entries, loyalty, round-off) is its own key, `notFromItemLines` or `notFromStockMoves`, so the keys still sum to the change; `items` gives the sources and both remainders. An income subject\'s item drivers each give `priceVolume` {case, volume, price, new, gone, reason}: case 1 no base quantity but a base amount (all price, reason NO_BASE_QUANTITY), 2 new, 3 gone, 4 volume = (Q now − Q base) × A base ÷ Q base, rounded once at the currency\'s minor unit, and price = change − volume; `items.priceVolume` totals them over every item with `notFromItemLines` (they sum to the change) and states the convention (volume at the base price, price on the current volume, no separate mix effect). The sentence says each item\'s volume and price in words ("2,000 from more sold, 1,100 from a higher price").',
  input: changeInput,
  async run(ctx, args: InferShape<typeof changeInput.shape>) {
    return explainChange(ctx, args);
  },
};
