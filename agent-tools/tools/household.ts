/**
 * #112 part 1 (task 112): a Vietnamese household business's threshold and
 * tax status, for agents (read-only). The owner sets the tax status on the
 * approver surface; no agent tool does (agent-tools/household.ts).
 */
import { companyToday } from 'models/companyTimeZone';
import {
  householdThreshold,
  householdTaxStatusOn,
  HOUSEHOLD_TAX_STATUS_WORDS,
  requireHousehold,
} from '../household';
import {
  householdTax,
  inTaxTable,
  parseQuarter,
  quarterOf,
} from '../householdTax';
import { fieldError } from '../errors';
import {
  HOUSEHOLD_TAX_CHECKED,
  HOUSEHOLD_TAX_WORDS,
} from 'regional/vnHouseholdTax';
import {
  HOUSEHOLD_PAYMENT_ACCOUNT,
  householdPaymentAccounts,
  householdReturn,
  householdReturnsCalendar,
  setHouseholdPaymentAccount,
} from '../householdReturns';
import { householdIncomeSettlement } from '../householdIncomeTax';
import { householdTaxMethods } from '../householdTaxMethods';
import { householdOpeningList } from '../householdOpeningList';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const asOfInput = s.object({
  asOf: s.optional(
    s.date("The day (YYYY-MM-DD); default: the company's today.")
  ),
});
type AsOfArgs = InferShape<typeof asOfInput.shape>;

export const getHouseholdThresholdTool: ReadTool = {
  name: 'get_household_threshold',
  kind: 'read',
  description:
    "A Vietnamese household business's (organizationType household, #112) revenue for the calendar year to date (`asOf`, default today) against the revenue threshold: `revenueToDate` (the revenue accounts' 511 credits − debits, a return reducing it), `threshold` (in force on the day, with its basis and source: 1 billion đồng, Decree 141/2026 Art. 1(1), from 1 January 2026) and the dated `table` (500 million, Decree 68/2026 as issued, replaced), `remaining`, `percentOfThreshold`, `status`: under; near (from `nearAt`, 80 % of it: Pacioli's own warning, said in `rule`); crossed (`crossedOn`: the first day the cumulative revenue was over it, strictly); overAllYear (last year's revenue, `priorYear`, was over it). `duty`: whether the e-invoice duty applies (crossed or overAllYear), in words (en, vi, pl): coded e-invoices or e-invoices from a connected cash register, the location's code, and registering within 30 days after the tax period in which it passed (Decree 141 Art. 1(2); no date worked out: the tax period is Decree 68/2026's, not read). `months`: revenue and its running total by month. A year the table is not checked for (only 2026 and 2027 are) is refused; so is a company that is not a household. Read-only preview: no tax amounts here (get_household_tax gives the VAT and PIT preview, #134).",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    return householdThreshold(
      ctx.fyo,
      args.asOf ?? (await companyToday(ctx.fyo))
    );
  },
};

export const getHouseholdTaxStatusTool: ReadTool = {
  name: 'get_household_tax_status',
  kind: 'read',
  description:
    "A Vietnamese household business's tax status (#112) on a day (`asOf`, default today): `status` (notSubject: no VAT or PIT, book S1a-HKD; revenuePercent: VAT and PIT as a % of revenue, S2a-HKD; taxableIncome: VAT as a % of revenue and PIT on taxable income, S2b-HKD, S2c-HKD, S2d-HKD and S2e-HKD; null: not set; a household with other taxes keeps S3a-HKD too, whatever its status), from `effectiveFrom`, with its words and books, and `history`: every row the owner recorded (status, effectiveFrom, approverId, reason, actionId), none overwritten; a change mid-year takes effect from its own date, and a date that already has a row keeps its status (a second one is refused, STATUS_DATE_TAKEN) unless the owner corrects that row on the day it was recorded (a row from 2027-01-01: through 2027-04-30, while no 2027 return has been filed with it, which Pacioli can’t see, #189). Only the owner sets it, on the approver surface (POST /api/approvals/settings householdTaxStatus); no agent tool does. #134: `quarter` is the calendar quarter of `asOf`'s VAT and PIT as a % of revenue, a PREVIEW (get_household_tax's answer for that quarter: by sector group, the allowance, notes, the due date); for a day outside the 2026–2027 rate table `quarter` is null with `quarterRefused` (YEAR_NOT_IN_TABLE). Nothing is filed, and Pacioli never prepares personal returns. Refused for a company that is not a household.",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    await requireHousehold(ctx.fyo);
    const asOf = args.asOf ?? (await companyToday(ctx.fyo));
    const { inForce, history } = await householdTaxStatusOn(ctx.fyo, asOf);
    // #134: the quarter's VAT and PIT, a preview; refused outside the table.
    const q = quarterOf(asOf);
    const year = asOf.slice(0, 4);
    return {
      asOf,
      status: inForce?.status ?? null,
      effectiveFrom: inForce?.effectiveFrom ?? null,
      words: inForce ? HOUSEHOLD_TAX_STATUS_WORDS[inForce.status] : null,
      history,
      ...(inTaxTable(q.from, q.to)
        ? { quarter: await householdTax(ctx.fyo, q.from, q.to, 'asOf') }
        : {
            quarter: null,
            quarterRefused: {
              reason: 'YEAR_NOT_IN_TABLE',
              checked: HOUSEHOLD_TAX_CHECKED,
              words: Object.fromEntries(
                Object.entries(HOUSEHOLD_TAX_WORDS.yearNotInTable).map(
                  ([k, v]) => [k, v.replace('{year}', year)]
                )
              ),
            },
          }),
    };
  },
};

const taxInput = s.object({
  quarter: s.optional(
    s.string({
      max: 7,
      description:
        'A calendar quarter, "2026-Q3". Or give fromDate and toDate.',
    })
  ),
  fromDate: s.optional(s.date('The first day (YYYY-MM-DD).')),
  toDate: s.optional(s.date('The last day (YYYY-MM-DD).')),
});
type TaxArgs = InferShape<typeof taxInput.shape>;

export const getHouseholdTaxTool: ReadTool = {
  name: 'get_household_tax',
  kind: 'read',
  description:
    "#134: a Vietnamese household business's VAT and PIT as a % of revenue for a period (`quarter` \"2026-Q3\", or `fromDate`..`toDate` within one year; default: the quarter of the company's today), as a PREVIEW read from Law 48/2024 Art. 12(2), Law 109/2025 Art. 7(3), Circular 69/2025 Appendix I and Decree 68/2026 Art. 3–4 (`reading`): once the year's revenue is over 1 billion đồng VAT is on all of it, PIT on the part above the 1-billion allowance. Worked out cumulatively over the calendar year (the quarter revenue passes 1 billion carries the year's VAT so far). `groups`: per sector group (goods 1 %/0.5 %, services 5 %/2 %, leasing 5 %/5 %, agents VAT unconfirmed/5 %, production 3 %/1.5 %, digital 5 %/5 %, other 2 %/1 %) its business lines, revenue, VAT, PIT, the allowance used, the bases; `unassigned`: business lines with no sector group (no figure; `totals.complete` false); `allowance.chosen`: false when the owner has not chosen a spread (Pacioli's default, highest PIT rate first, Decree 68 Art. 4(3)); `notes` in en/vi/pl; `due` for a quarter (Decree 68 Art. 8(3)(a)). The owner sets the sector groups and spread on the approver surface (POST /api/approvals/settings householdTaxSetup); no agent tool does. #136: under the taxableIncome status, PIT is the provisional payment (Decree 68/2026 Art. 10(2)(b), Pacioli's reading VN-Q2: each group's PIT rate on revenue × its revenue, no allowance, from the period the year passes 1 billion; `pitSpan` the days it covers, from 1 January in the crossing period); the year's PIT is settled on 02/CNKD-TNCN-QTT (get_household_income_settlement). `reduction`: Decree 398/2026's 30 % off the PIT on both methods (tax years 2026–2027, the year's revenue up to 10 billion): `amount`, `net`, `applies`; in the period the year passes 10 billion `payBack` (form 03) and `lostOn`. `mustSwitch`: last year's revenue over the year's limit (3 billion for 2026; 10 billion from 2027, Law 33/2026) and the status still PIT on revenue (Decree 68/2026 Art. 4(5)(d)). From 2027, between 3 and 10 billion, `flags.methodUnsure` and the methodUnsure note: Law 33/2026's signed text hasn't been read, so don't tell the owner which method to use or to change it; point to their accountant (#189); a methodTakeBack note says a change from 2027-01-01 can be taken back by the owner until 2027-04-30. VAT is at the full rate unless the owner entered revenue invoiced with the temporary cut: the vatCut note (2026 only) says up to a fifth may not be owed, for eligible sales whose invoice shows the cut (Decree 174/2025), which Pacioli can't mark or issue (#188); always pass it on with a 2026 VAT figure. `vatCut` (2026, else null): `full`, `cut` and `net` (`totals.vat` is the net; a group's `vatFull` and `vatCut` likewise), `lines` (what the owner entered per return period and group, Form 01's revenue × 20 % of the rate), `missing` (periods with nothing entered), `dropped` (more than the books show now: back to the full rate, `cut` is what that added), `partDates`, `otherKind`. Only the owner enters it (POST /api/approvals/settings householdVatCut); never say a sale can have the cut. `cutReturned` (null: none): goods sold in 2026 with the cut came back in a later period, so only the reduced VAT comes off, `amount` less than at the full rate; a group's `vatCutBack` likewise. `net` (`totals.vat`) is `full`, the VAT at the full rate, less any cut entered for this period, plus `amount`. The notes cutReturned, cutReturnMayBeLow, cutReturnNoSale, cutReturn2025, returnOfYearWithoutVat and returnsKeepUnder name such returns, and what isn't certain: always pass them on, before anybody files. A year outside the table (2026 and 2027) is refused (YEAR_NOT_IN_TABLE); so is a company that is not a household. Nothing is posted or filed, and Pacioli never prepares personal returns.",
  input: taxInput,
  async run(ctx, args: TaxArgs) {
    if (args.quarter) {
      const q = parseQuarter(args.quarter);
      if (!q)
        throw fieldError(
          'quarter',
          `"${args.quarter}" is not a quarter; write it as 2026-Q3.`
        );
      return householdTax(ctx.fyo, q.from, q.to, 'quarter');
    }
    if (args.fromDate || args.toDate) {
      if (!args.fromDate || !args.toDate)
        throw fieldError(
          args.fromDate ? 'toDate' : 'fromDate',
          'Give both fromDate and toDate, or a quarter.'
        );
      return householdTax(ctx.fyo, args.fromDate, args.toDate);
    }
    const q = quarterOf(await companyToday(ctx.fyo));
    return householdTax(ctx.fyo, q.from, q.to, 'quarter');
  },
};

/* ------------------------------------------------------------------ */
/* #135 (task hh3): the returns' figures and the bank list              */
/* ------------------------------------------------------------------ */

const returnInput = s.object({
  year: s.optional(
    s.int({
      description:
        'A calendar year (2026): the yearly revenue notice, 01/TKN-CNKD.',
    })
  ),
  quarter: s.optional(
    s.string({ max: 7, description: 'A quarter, "2026-Q3": its 01/CNKD.' })
  ),
  month: s.optional(
    s.string({
      max: 7,
      description: 'A month, "2026-07": its 01/CNKD (monthly filers).',
    })
  ),
});
type ReturnArgs = InferShape<typeof returnInput.shape>;

export const getHouseholdReturnTool: ReadTool = {
  name: 'get_household_return',
  kind: 'read',
  description:
    "#135: a Vietnamese household business's return for a period, a PREVIEW laid out as the form (`year` 2026, `quarter` \"2026-Q3\" or `month` \"2026-07\"; exactly one). `form`: 01/TKN-CNKD (Circular 89/2026 Appendix I) for a year whose revenue is 1 billion đồng or less (revenue only, by sector group (1)–(6), agents on I.3 [10]; `givenBack` when the year was over 1 billion in some period and ended at or under it: the 01/CNKD that gives the declared tax back (`by`, negative figures, VN-1's reading) and what it gives back; the notice asks nothing back again (section E empty); `givenBack.offset` (task vn8): the taxes given back that are 50,000 đồng or less, each tax on its own (Pacioli's reading), which are offset against the next period's tax, not refunded (Decree 252/2026 Art. 29(4)(b), `basis`, `url`), else null); 01/CNKD (Circular 50/2026) for each quarter (or month, when last year's revenue was over 50 billion: `filing`, Decree 68/2026 Art. 10(1), Pacioli's reading) from the one the year passes 1 billion; `form: null` with `reason`: under (no return yet: the yearly notice, `notice`), beforeCrossing (`crossing`: that period's 01/CNKD covers the year from 1 January), over (a year above 1 billion has no notice). 01/CNKD's `rows`: per form row 1.1–1.6 (goods, services, leasing other than real estate, production, digital, other) the cells [11] revenue, [12] not subject, [13] 0 %, [14] VAT, [15] taxable revenue, [16] the allowance deducted, [17] PIT, from get_household_tax's figures (#136: under the income method [15] = [11], [16] 0, [17] the provisional PIT; `reduction` under the totals: Decree 398/2026's 30 %, its form 01, or form 03's pay-back) (the same as the tax card and S2a-HKD); `vatCut` (#188; null with nothing entered): [14] is the VAT after the temporary cut the owner entered, and `rows` are Form 01 of Decree 174/2025's Appendix III, a preview by sector group (the form asks for each product or service); in the crossing period [11] and [15] run from 1 January (`span`); `totals` [18]/[19]/[20]; `allowanceLeft`; agents have no row (the paying organization files, Decree 68 Art. 8(7)); revenue with no sector group is `unplaced` (`complete` false). `header`: the taxpayer, the tax code (MST), the PIT method. `due` (Decree 68 Art. 8(1)(a), 8(3)(a)/(b)), `checks`, `notes` (en, vi, pl; what Pacioli doesn't work out is named). Sources: each entry has its own `kind`; 01/CNKD and 01/BK-STK are read on the signed texts in the Official Gazette, 01/TKN-CNKD (Circular 89/2026) on a reproduction (`sources.kind` mixed, `sources.notFound` says which). Refused for a year outside the table (only 2026 and 2027), a period not started, and a company that is not a household. Nothing is posted or filed; no personal returns.",
  input: returnInput,
  async run(ctx, args: ReturnArgs) {
    const given = (['year', 'quarter', 'month'] as const).filter(
      (k) => args[k] !== undefined
    );
    if (given.length !== 1)
      throw fieldError(
        given[1] ?? 'year',
        'Give exactly one of year, quarter or month.'
      );
    return householdReturn(ctx.fyo, args);
  },
};

const returnsInput = s.object({
  year: s.optional(
    s.int({
      description: "The calendar year (default: the company's today's).",
    })
  ),
});

export const getHouseholdReturnsTool: ReadTool = {
  name: 'get_household_returns',
  kind: 'read',
  description:
    "#135: the returns a Vietnamese household business's year needs so far, a preview: 01/TKN-CNKD (due 31/01 of the next year) when the year's revenue is 1 billion đồng or less, else 01/CNKD for each quarter (or month) from the one it passed 1 billion (due the last day of the month after the quarter, or the 20th of the next month), and 01/BK-STK (31/07/2026 at 1 billion or less, Circular 50/2026 Art. 4(2); else with the year's first return); #136: 02/CNKD-TNCN-QTT (key 2026-qtt, due 31/03 of the next year, Decree 68/2026 Art. 8(3)(c)) for a year whose status on 31/12 is PIT on taxable income (get_household_income_settlement). Each `entries` row: key, form, period, due, dueWords, `when` (past; next: the earliest due date from today, every return due that day; later); the 01/BK-STK row also `accounts` and `missing` (Bank accounts without details). Pacioli doesn't know what was filed: it never says filed or late. Refused outside the table (only 2026 and 2027) and for a company that is not a household.",
  input: returnsInput,
  async run(ctx, args: InferShape<typeof returnsInput.shape>) {
    const year = args.year ?? Number((await companyToday(ctx.fyo)).slice(0, 4));
    return householdReturnsCalendar(ctx.fyo, year);
  },
};

export const getHouseholdBankAccountsNoticeTool: ReadTool = {
  name: 'get_household_bank_accounts_notice',
  kind: 'read',
  description:
    "#135: 01/BK-STK, a Vietnamese household business's bank accounts and e-wallets used for the business (Decree 68/2026 Art. 13(4); Circular 18/2026 Art. 4(1)(d)), a preview on a day (`asOf`): one row per Bank-type ledger account (not a group; a disabled one once it has details), with the details last recorded by set_household_payment_account (kind, the number as its last four only, holder, institution, closedOn), who set them and when, `missing` when none, and [09] `status`: first (never notified), changed (details differ from those last notified), closed (closedOn, or the ledger account disabled), notified (`notifiedOn`, the owner's statement). `toNotify`: the rows the next notice carries. Nothing is signed or sent. Refused for a company that is not a household.",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    return householdPaymentAccounts(ctx.fyo, args.asOf);
  },
};

const paymentAccountInput = s.object({
  ...writeFields,
  account: s.string({
    max: 200,
    description:
      'The Bank-type ledger account, by name or account number (e.g. 1121).',
  }),
  kind: s.enum(['bank', 'eWallet'] as const, 'A bank account or an e-wallet.'),
  number: s.string({
    max: 64,
    description:
      'The account number or e-wallet ID (spaces dropped). A secret: kept masked in the tool-call log; answers give its last four.',
  }),
  holder: s.string({
    max: 140,
    description: 'The account holder, as the bank has it.',
  }),
  institution: s.string({
    max: 140,
    description: 'The bank, or the payment intermediary for an e-wallet.',
  }),
  notifiedOn: s.optional(
    s.nullable(
      s.date(
        'The day the owner says they sent 01/BK-STK with these details (their statement; Pacioli sends nothing).'
      )
    )
  ),
  closedOn: s.optional(s.nullable(s.date('The day the account was closed.'))),
});

export const setHouseholdPaymentAccountTool: WriteTool = {
  name: 'set_household_payment_account',
  kind: 'write',
  description:
    "#135: record a Vietnamese household business's bank account or e-wallet details for 01/BK-STK, on its Bank-type ledger account: kind, number, holder, institution, and optionally notifiedOn (the owner's statement that they sent the notice) and closedOn. Each call adds a row; earlier rows stay as history, and the page shows who set each and when. The number is a secret input: the tool-call log keeps it masked and the answer gives its last four. Master data: nothing posts, nothing is signed or sent, no approval. Refused for an account that isn't a Bank ledger account or is a group (NOT_BANK_ACCOUNT), empty details, a date after today, closedOn before notifiedOn, and a company that is not a household. Returns the account's row as get_household_bank_accounts_notice gives it.",
  input: paymentAccountInput,
  secretInputs: ['number'],
  async run(ctx, input: InferShape<typeof paymentAccountInput.shape>, call) {
    if (call.reference?.schemaName === HOUSEHOLD_PAYMENT_ACCOUNT) {
      const list = await householdPaymentAccounts(ctx.fyo);
      const raw = (await ctx.fyo.db.getAllRaw(HOUSEHOLD_PAYMENT_ACCOUNT, {
        fields: ['account'],
        filters: { name: call.reference.name },
      })) as { account: string }[];
      return {
        result: {
          saved: call.reference.name,
          account: list.rows.find((r) => r.account === raw[0]?.account) ?? null,
          toNotify: list.toNotify,
          resumed: true,
        },
        reference: call.reference,
      };
    }
    const out = await setHouseholdPaymentAccount(ctx.fyo, input, {
      agentId: input.agentId,
      reason: input.reason,
      toolCall: call.key,
    });
    await call.attach(HOUSEHOLD_PAYMENT_ACCOUNT, out.saved);
    return {
      result: out,
      reference: { schemaName: HOUSEHOLD_PAYMENT_ACCOUNT, name: out.saved },
    };
  },
};

const openingListInput = s.object({
  asOf: s.optional(
    s.date(
      "The day the list is as at (YYYY-MM-DD); default 2025-12-31, the form's, or the day before a later switch to PIT on taxable income."
    )
  ),
});

export const getHouseholdOpeningListTool: ReadTool = {
  name: 'get_household_opening_list',
  kind: 'read',
  description:
    "#137: 01/BK-HTK (Circular 18/2026), a Vietnamese household business's list of the stock, machinery and equipment it held on a day, a PREVIEW from the books: by default 31/12/2025 (the form's day: households with 2025 revenue of 3 billion đồng or more, or paying PIT on taxable income from 2026, keep it as the base for deductible costs, Decree 68/2026 Art. 18(4)), or the day before a later switch to PIT on taxable income (`switchedOn`, Pacioli's reading), or `asOf`. `sections`: I stock (the stock ledger on the day, one row per item, stores and batches summed: [04] item, [05] unit, [06] quantity, [07] value; totals [08]/[09]) and II machinery and equipment (the fixed-asset register: each asset in service and not disposed, quantity 1, [07] the remaining value, cost less depreciation to the day, with `cost` and `accumulated` beside it (VN-Q11, Pacioli's reading); totals [10]/[11]); `total` [12]/[13]; `notInService` (registered, left out); `header` [01] taxpayer, [02] tax code; `applies` (required when the status the day after is taxableIncome or the year's revenue to the day is 3 billion or more; else the list is still given, with words); `checks` (section I = the stock accounts' balance; the register = its accounts, with `unregisteredAccounts`: each fixed asset or depreciation account with a balance and no asset in the register, with `words` in en, vi and pl to repeat to the owner); `notes` (en, vi, pl). Sources are the signed texts in the Official Gazette (`sources.kind` primary). Refused for a company that isn't a household the day after. Nothing is posted, stored or sent.",
  input: openingListInput,
  async run(ctx, args: InferShape<typeof openingListInput.shape>) {
    return householdOpeningList(ctx.fyo, args.asOf);
  },
};

/* ------------------------------------------------------------------ */
/* #136 (task hh4): the income method's yearly PIT settlement           */
/* ------------------------------------------------------------------ */

const settlementInput = s.object({
  year: s.optional(
    s.int({
      description: "The calendar year (default: the company's today's).",
    })
  ),
});

export const getHouseholdIncomeSettlementTool: ReadTool = {
  name: 'get_household_income_settlement',
  kind: 'read',
  description:
    "#136: a Vietnamese household business's yearly PIT settlement under the income method, a PREVIEW laid out as form 02/CNKD-TNCN-QTT (Circular 89/2026), due 31/03 of the next year (Decree 68/2026 Art. 8(3)(c)). Read by Pacioli pending an accountant (VN-Q2): taxable income = revenue − costs with no 1 billion allowance, one rate for the year by its revenue (15 % up to 3 billion, 17 % to 50 billion, 20 % above; Law 109/2025 Art. 7(2)); no PIT at 1 billion or less (Art. 4(1)). `lines` Section A by code: [09] revenue (S2c-HKD line 1; [09b]/[09c] platforms not covered, 0), [10a]–[10e] S2c-HKD's six cost kinds, [11] = [09] − [10], [12] the rate, [13] = [11] × [12], [14] 0 (withholding not covered), [15] the provisional PIT Pacioli worked out for the year's quarters after the 30 % (not what was paid), [16] 0, [17]–[20] by the form's formulas ([18] when [17] ≤ 50,000; `exempt`: its basis, Decree 252/2026 Art. 32(2)(b), with `url` to the signed text, also on [18]'s line); [21]–[24] the owner's. `offset` (task vn8): the year overpaid by 50,000 đồng or less (after the 30 % when that block shows an overpayment, `on` 'reduction', else [20], `on` '20') is offset against the next period's tax, not refunded (Decree 252/2026 Art. 29(4)(b); `template`: its note's words with {amount} for a page to fill); null otherwise. `reduction`: Decree 398/2026's 30 % off [13] (revenue up to 10 billion) and what is still due or overpaid after it. `sectionB`: each stock item's opening, in, out and closing values over the year; for 2026 the opening ties to 01/BK-HTK. `checks` (S2c-HKD's ties, [09] = the year's revenue, [13] = S2c-HKD line 4, B's flow, the opening list), `notes` (en, vi, pl; `costsNotPaid`, `costsLetOff` and `costsNotPaidBack` say what payments closed for less put into [10] or took off it, issue 272: repeat them to the owner; the figures stay, and their accountant says whether it is deductible or revenue; `lateBills`, issue 301: suppliers' bills with a part in one year's costs that belongs to a later year's, and what to do: draft_late_bill_entries, before the settlement is filed; `wrongAmounts`, issue 312: goods whose bill is in the wrong place in the books, for the accountant, as get_period_close_check explains). `notByBank` (issue 293): the year's and the year before's purchases of 5 million đồng or more, a supplier's of one day together, paid in cash: `off` rows with `cost` may not be deductible, `toCheck` isn't added up (`householdRule`: a bill from before 5 March 2026, and the decree doesn't say whether its rule counts for the whole year), `namesNoBill` cash that names no bill, `answered` what goes by a person's or a Delegate's answer on the page, also cash that such an answer allows (about `restInCash`; no agent tool gives one: ask the Human); no figure of the form changes: tell the Human its `note` and give the list to their accountant. A year whose status on 31/12 isn't taxableIncome: `form` null, said. Refused outside the table (only 2026 and 2027), for a year not started and for a company that isn't a household. Nothing is posted or filed; no personal returns (#132).",
  input: settlementInput,
  async run(ctx, args: InferShape<typeof settlementInput.shape>) {
    const year = args.year ?? Number((await companyToday(ctx.fyo)).slice(0, 4));
    return householdIncomeSettlement(ctx.fyo, year);
  },
};

/* ------------------------------------------------------------------ */
/* #112 (task vn12): the income tax by each method, side by side        */
/* ------------------------------------------------------------------ */

const methodsInput = s.object({
  year: s.optional(
    s.int({
      description: "The calendar year (default: the company's today's).",
    })
  ),
});

export const getHouseholdTaxMethodsTool: ReadTool = {
  name: 'get_household_tax_methods',
  kind: 'read',
  description:
    "#112: a Vietnamese household business's income tax for a calendar year (to today while it runs) by each of its two methods, side by side, from the same books: a PREVIEW for the owner's own choice. NEVER recommend a method, say which is cheaper or give the difference: give both, with what each needs. `onRevenue.figures`: revenue − the 1 billion allowance (`takenOff`), each sector group's rate (Law 109/2025 Art. 7(3)), `pit`, Decree 398/2026's `reduction`, `result`; the same as get_household_tax. `onIncome`: revenue − the costs in the books (S2c-HKD) at 15, 17 or 20 % by the year's revenue (Art. 7(2)), in two `readings`, because whether the 1 billion also comes off here is NOT confirmed (VN-Q2a): `noAllowance` (Pacioli's reading, the settlement's) and `allowance`. Always give both with that said, unless `same`. No figure, with `missing`: `noGroup` (lines in `noGroup`, or revenue with no business line, `noLine`) or `noCosts` (the books hold no costs, so the tax would be on all the revenue). `costs` is what the books hold: Pacioli can't tell whether each has its invoice or receipt; `monthsWithoutCosts` names whole months with none, as missing costs give too much tax. `under`: 1 billion or less so far, no income tax by either method; while `inProgress` that changes once the year passes it. `vat` is the same by both (null when some revenue has no group or no confirmed rate). `choice`: what the owner may choose for `choice.year`, the first year whose first return (01/CNKD, which has a box for the method) isn't due yet; `rule`: `choice`; `incomeOnly` (revenue over `limit` the year before); `locked` (PIT on income stays 2 years in a row, until `freeFrom`; Decree 68/2026 Art. 4(5)(d)); `unsure` (2027, 3 to 10 billion: Law 33/2026's signed text hasn't been read; point to an accountant); `notInTable`. `choice.revenueSoFar`: the year before still runs, so `rule` is on `revenueBefore` to today and can still change: for 2027, over 3 billion by 31 December 2026 makes `choice` `unsure`, and over 10 billion makes it `incomeOnly`. Say so; never give it as settled. We found no separate notice or deadline for the choice in Decree 68/2026 or Circulars 18 and 50/2026: say to ask the tax office. Nothing is set (the owner does, on the approver surface), posted or filed. Refused outside the table (2026 and 2027), for a year not started and for a company that isn't a household.",
  input: methodsInput,
  async run(ctx, args: InferShape<typeof methodsInput.shape>) {
    const year = args.year ?? Number((await companyToday(ctx.fyo)).slice(0, 4));
    return householdTaxMethods(ctx.fyo, year);
  },
};
