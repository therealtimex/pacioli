/**
 * Pacioli (#109 part 1, agent r181, preview): `get_vat_return`, Vietnam's
 * VAT return 01/GTGT (deduction method) as a read-only summary for a month
 * or a quarter. Pacioli never files or submits it.
 *
 * The form: Circular 89/2026/TT-BTC, Appendix II, Mẫu số 01/GTGT, read in
 * the signed text (pp. 241–243). It replaced Circular 80/2021 from
 * 2026-07-01; returns for periods before then keep the old forms (Art.
 * 100.1), which were not read from a primary source, so those periods are
 * refused (BUSINESS_RULE_VIOLATION, reason VAT_RETURN_FORM_NOT_VERIFIED). The indicator map and the
 * sources: docs/statutory-forms.md, "Vietnam: VAT return 01/GTGT".
 *
 * Figures:
 * - from the VAT lists (get_vat_invoice_list, by posting date): sales by
 *   category onto [26] (KCT), [29] (0%), [30]/[31] (5%), [32]/[33] (10%,
 *   and 8%: see below), [32a] (KKKNT); purchases (every category) onto
 *   [23]/[24], and [25] = [24], because the books carry input VAT on 1331
 *   only when it is deducted;
 * - 8%: the form has no line for it. Secondary practitioner guidance says
 *   8% sales go on [32]/[33] with the reduced tax, with the reduction
 *   decree's appendix; that is done here and marked `basis: "secondary"`,
 *   with the 10% and 8% parts apart;
 * - [22]: as stated (`carriedForwardIn`, the last return's [43]), else
 *   from the ledger: 1331's balance less 33311's on the day before the
 *   period, when more than zero;
 * - [37], [38], [39a], [40b], [42], [23a]/[24a], [32b], [34a]: the books
 *   don't tell them. The caller may state [37], [38], [39a], [40b], [42];
 *   the rest are left out, and `notFilled` says so;
 * - the formulas as printed: [27]=[29]+[30]+[32]+[32a]-[32b];
 *   [28]=[31]+[33]; [34]=[26]+[27]+[34a]; [35]=[28]; [36]=[35]-[25];
 *   [40a]=([36]-[22]+[37]-[38]-[39a]) when ≥ 0, else [41] (given as a
 *   positive amount); [40]=[40a]-[40b]; [43]=[41]-[42].
 *
 * The ledger tie: the period's 33311 and 1331 movements against [28] and
 * [24]. Entries that only settle VAT (Dr 33311 against 1331, the offset, or
 * against a bank or cash account, the payment) are left out and listed;
 * any other entry on either account is a difference, named.
 *
 * agent r186 (lead's answer B(i), secondary): `fctContractors` names the
 * foreign contractors the company withholds for. Their VAT withheld
 * (get_fct_return's (9) on (7)) goes into [23]/[24]/[25] in the month
 * withheld, and their entries' 33311 is left out of the [28] tie: it is
 * declared on 01/NTNN. Circular 89/2026's notes on it are unread.
 */
import { returnDeadline } from '../returnDeadline';
import { vatNotByBank } from '../notByBank';
import type { Fyo } from 'fyo';
import { MICRO_GROUPS } from 'regional/vnMicro';
import { ModelNameEnum } from 'models/types';
import { dayBefore, vatMethodOn, whoCannotDeductOn } from 'models/vatMethod';
import { microSpans } from '../books/microSpans';
import {
  OwnTaxpayer,
  taxpayerDays,
  TaxpayerDays,
  theirInputVatBefore,
  TheirInvoices,
  withoutTheirs,
} from '../ownDeclaration';
import { outputVatAccounts } from 'models/baseModels/Tax/outputVatAccounts';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import {
  heldBesides,
  heldBothWays,
  HeldTaxRow,
  heldTaxRows,
} from 'models/baseModels/Invoice/heldTaxRows';
import { accountSideOf } from 'models/baseModels/Tax/taxSide';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { companyTodaySync } from 'models/companyTimeZone';
import {
  getVatInvoiceList,
  VatListResult,
  VatVndMissingError,
} from 'reports/vn/vatInvoiceList';
import { INPUT_VAT_ACCOUNT, OUTPUT_VAT_ACCOUNT } from 'regional/vn';
import { boughtBeforeDeduction } from '../boughtBeforeDeduction';
import { taxDaysOf } from '../contractorTaxDays';
import { contractorTaxSaid } from '../contractorTaxSaid';
import { above, least, TaxPart } from '../contractorTaxPaid';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { addDays, ledgerDateToISO } from '../money';
import { vatMethodNotSaved } from '../vatMethod';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { LEFTOVER_NOTE, leftoversInReport } from '../leftoverDiscounts';
import { NO_VAT_POSTED_NOTE, noVatPosted } from '../noVatPosted';
import { receivedNotBilled, salesAcrossPeriods } from '../salesAcrossPeriods';
import { VAT_CUT_LISTED_NOTE, vatCutListed } from '../vatCut';
import {
  EARLIER_PERIOD_CHANGED,
  EARLIER_PERIOD_CHANGED_WORDS,
  changedFigures,
  contractorChangeWords,
  contractorSetupWords,
  countedBefore,
  earlierPeriodChanged,
  earlierSplitAnew,
  salesSplitAnew,
  taxPutBack,
  shownBeforeUntil,
  unnamedVatWords,
  VAT_CARRIED_RULES,
  VAT_ON_1331_RULES,
  VAT_CONTRACTOR_RULES,
  VAT_NOT_PAID_RULES,
  VAT_SPLIT_RULES,
  VAT_WAITS_BEFORE,
  VAT_UNPAID_BEFORE,
  VAT_UNPAID_RULES,
  VAT_WAITS_RULES,
  countsSince,
  billsPriceAnew,
  vatReturnChanges,
  withRecord,
  VAT_CARRIED_BEFORE,
  VAT_ON_1331_BEFORE,
  Was22Reason,
  was22Why,
  was22Words,
} from '../vatReturnChanges';
import {
  namedDocuments,
  salesVatElsewhere,
  unreadTaxAccounts,
  vatSideIssues,
} from '../vatReturnSides';
import { carLimitAnswers, carLimitHistory, inForce } from '../carLimitAnswers';
import { carEntryNames, carLimitEntries } from '../carLimitEntries';
import { withCarEntry } from '../carLimitDraft';
import { PeriodVat, stillUnpaid } from '../vatUnpaid';
import {
  carLimitIssues,
  carLimitsOn,
  PeriodCars,
  Span,
} from '../carLimitReturn';
import { AssetBill, assetBills, carBills, carBillsIssue } from '../vatCarBills';
import {
  carriedInIssues,
  contractorsIn22,
  refundIn22,
  WithheldDeducted,
} from '../vatCarriedIn';
import { contractorVatBooked } from '../contractorVatBooked';
import { importVatOf } from '../vat/importVat';
import {
  BY_CREDIT_BEFORE,
  OWNER_GIVES_NUMBER,
  vatNumbersGiven,
  isFirstReturn,
} from '../vat/numbersGiven';
import type { NetFigures, RecordedBeside } from '../vat/recordedAs';
import { recordedAs } from '../vat/recordedAs';
import { billedOf, customsOf } from '../vat/customs';
import { customsIssues } from '../vat/customsIssues';
import { filedImportsLeft, importVatBefore } from '../vat/importVatBefore';
import { salesBelow33311, vatBelow } from '../vat/below33311';
import { oldBelowPeriods } from '../vat/oldBelow';
import { creditByReturns } from '../vat/creditByReturns';
import type { CreditByReturns, ReturnToRecord } from '../vat/creditByReturns';
import {
  carriedIssues,
  countedIssues,
  differsIssue,
  treatedOf,
  goneSaid,
  higherIssues,
  laterIssues,
  unclearIssues,
  leftOutIssues,
  lateSaid,
} from '../vat/filedIssues';
import {
  filedLater,
  importsFiled,
  higherOf,
  stillOpen,
  importsPartly,
  twiceBeforeBooks,
  LateItem,
  inCreditOf,
  laterHasOf,
  ratesElsewhere,
  ratesHad,
  ratesOnBoxes,
  laterOf,
  ReturnRead,
  salesToSay,
} from '../vat/filedLater';
import {
  RateChange,
  entryStates,
  EntryState,
  rateItems,
  ratesAtMonthEnd,
  ratesBefore,
  ratesInCalendar,
  ratesChanged,
  ratesOnRecord,
  ratesOwn,
} from '../vat/filedRates';
import { withBeforeChange } from '../vat/lateBeforeChange';
import { Gone, goneSince } from '../vat/filedGone';
import { filedBelowOf, NamedVat } from '../vat/filedBelow';
import { maybeLate, unclearBelow } from '../vat/unclearBelow';
import { namedInFiled } from '../vat/filedNamed';
import {
  filedAmount,
  filedDifference,
  FiledReturn,
  FiledReturns,
  recordsOf,
  filedReturns,
  filedSaid,
  lineOr0,
  NONE_FILED,
} from '../vat/filedReturns';
import {
  dayOf,
  NamedFor,
  NamedLine,
  namedLines,
  notNamedIn,
  sinceStated,
  statePage,
  sumFor,
} from '../vat/namedLines';
import {
  StatedBefore,
  statedBefore,
  statedBeforeIssues,
  statedOtherIssues,
} from '../vat/statedBefore';
import { statedFor, StatedLines, statedLines } from '../vat/statedLines';
import {
  importVatIssues,
  importVatTakenBack,
  openingHasInputVat,
  Said,
  saidInEnglish,
} from '../vat/importVatReturn';
import { cashSetsOf } from '../finance/tax/cashSets';
import {
  exchangeLinesOf,
  ledgerDocs,
  onlyExchange,
  payPartWith,
} from '../finance/tax/common';
import { heldTaxLines, vatEntriesOf } from '../finance/tax/vatEntries';
import type { OwnLines, Unpaid22 } from '../vatUnpaidIn22';
import { unpaidIn22, unpaidProved } from '../vatUnpaidIn22';
import {
  contractorVatOff1331,
  maybeBooked,
  unnamedVatIssues,
} from '../contractorVatOff1331';
import {
  bankListWithout,
  billsLeftOut,
  contractorBills,
  ContractorsInUse,
  contractorsInUse,
  contractorsNotNamed,
  contractorVatBefore,
  savedContractorsInUse,
  withoutBills,
} from '../vatContractorBills';
import {
  DocRef,
  DocumentVnd,
  MissingVnd,
  refKey,
  vndRateMoments,
} from 'models/regionalModels/vn/vndFigures';
import {
  contractorSpec,
  FCT_CIT_RATES,
  FCT_VAT_RATES,
  readFctReturn,
  rateOn,
} from './fctReturn';
import { filingPeriods, savedFiling } from 'models/taxFilingChoices';
import {
  contractorsBy,
  FctSetup,
  fctSetups,
  FctTerms,
  setupChange,
} from '../fctSetup';
import {
  contractorDocuments,
  contractorVat,
  filingPeriodStart,
  ownVatEntries,
} from '../contractorTax';

// agent r186: in taxPeriod.ts, so get_fct_return can be read from here
// without an import cycle (fctReturn → pitReturn → vatReturn).
export { VAT_RETURN_PREVIEW_NOTE, vatPeriod } from './taxPeriod';
import { VAT_RETURN_PREVIEW_NOTE, vatPeriod } from './taxPeriod';

/** When [22] from the ledger isn't the last return's [43] (r182). */
export const LEDGER_22_CAVEAT =
  "From the ledger: 1331 less 33311 on the day before the period. It equals the [43] of the return for the period just before only when that return's VAT was settled before this period starts. Cases where it does not, so state carriedForwardIn: a refund asked for on an earlier return ([42]) and not booked by the end of the period (1331 still holds it, so this figure is too high by it); an earlier payable still unpaid while a later period ended in credit (33311 still holds it, so this figure is too low by it); VAT paid to the tax office beyond what was due (33311 holds it as a debit, so this figure is too high by it); VAT that an entry put on 1331 and no return had (this figure is too high by it).";

/** agent r186 (lead's answer B(i)): how FCT VAT reaches [23]/[24]/[25]. */
export const FCT_INPUT_READ =
  "Not read in Circular 89/2026: its notes to 01/GTGT (pp. 241–243) weren't read for VAT withheld for a foreign contractor. Secondary practitioner guidance (on Circular 80/2021 and 89/2026), not the signed text, says [23]/[24] include the tax payment vouchers (chứng từ nộp thuế), and 109q read the deduction in Circular 69/2025 Art. 6. So [23] takes get_fct_return's (7) and [24]/[25] its (9), in the month withheld.";
export const FCT_INPUT_CAVEAT =
  'Deductible only with the voucher for paying that VAT to the state: a withholding not yet paid may belong in a later return. An accountant confirms the period, and the lines, against Circular 89/2026’s notes.';

/** The first period the Circular 89/2026 form applies to. */
export const VAT_RETURN_FORM_FROM = '2026-07-01';

export const VAT_RETURN_SOURCE = {
  form: 'Mẫu số 01/GTGT, Circular 89/2026/TT-BTC (30/06/2026), Appendix II',
  inForceFrom: VAT_RETURN_FORM_FROM,
  read: 'the signed text, pp. 241–243 (form and notes), Art. 99–100 (in force 01/07/2026; periods before keep the old forms), Art. 19.1 (monthly or quarterly)',
  eightPercent:
    'secondary: practitioner guidance, not the signed text: 8% sales on [32]/[33] with the reduced tax, and the reduction decree’s appendix; not confirmed from a primary text',
};

const money = (u: Units) => formatUnits(u, 2);
const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;

const amount = (what: string) =>
  s.optional(
    s.string({
      isAmount: true,
      max: 40,
      description: `${what} As a decimal string in đồng, 0 or more.`,
    })
  );

const vatReturnInput = s.object({
  period: s.string({
    max: 7,
    description:
      'The tax period declared: a month "YYYY-MM" (monthly declarers, the default under Circular 89/2026 Art. 19.1) or a quarter "YYYY-Qn" (a company whose revenue the year before was 50 billion đồng or less may declare quarterly). From 2026-07 (the Circular 89/2026 form).',
  }),
  carriedForwardIn: amount(
    '[22]: the deductible VAT carried forward: [43] of the return for the period just before this one, as first filed. Default: from the ledger: 1331 less 33311 on the day before the period, without foreign contractors’ VAT that no return deducts, and with what was withheld for them, deducted by a return and not on 1331; less a refund booked in the period; when more than zero.'
  ),
  adjustmentDown: amount(
    '[37]: decrease of deductible VAT of earlier periods (the form’s note 5), the whole line, for this call only. Default: as the owner stated it on the VAT return page (`choices.adjustmentDown`), else 0, said in notFilled.'
  ),
  adjustmentUp: amount(
    '[38]: increase of deductible VAT of earlier periods (note 5), the whole line, for this call only. Default: as the owner stated it on the VAT return page (`choices.adjustmentUp`), else 0, said in notFilled.'
  ),
  takenOver: amount(
    '[39a]: deductible VAT taken over this period (an investment project, a closed branch, a division or merger; note 6). Default 0, said in notFilled.'
  ),
  investmentOffset: amount(
    '[40b]: input VAT of an investment project offset against [40a] (from form 02/GTGT; note 7), at most [40a]. Default 0, said in notFilled.'
  ),
  refundRequested: amount(
    '[42]: the VAT refund asked for, at most [41]. Default 0.'
  ),
  fctContractors: s.optional(
    s.array(contractorSpec, {
      max: 200,
      description:
        'agent r186 (#109): the foreign contractors the company withholds VAT for (direct method), as get_fct_return’s `contractors`. Their VAT withheld (get_fct_return’s (9), on (7)) goes into [23]/[24]/[25] in the month withheld (basis "secondary": Circular 89/2026’s notes to 01/GTGT on it are unread; the deduction needs the tax payment voucher), and their entries’ 33311 is left out of the [28] tie (declared on 01/NTNN). Unnamed, a withholding stays a ledger difference. #128 (task fc1): not passed, the list the owner saved on the VAT return page (for the year, or carried from the nearest earlier year saved); an empty list passed: none.',
    })
  ),
});
type VatReturnArgs = InferShape<typeof vatReturnInput.shape>;
type FctContractor = NonNullable<VatReturnArgs['fctContractors']>[number];

export const VAT_FCT_CHOICES_NOTE =
  'fctContractors passed in the call wins (an empty list: none); otherwise the list the owner saved on the VAT return page for the period’s year, or the nearest earlier year saved; neither: none. Once any contractor is in use, every party marked as a foreign contractor is in too, with its stored terms (as get_fct_return).';
const FCT_TERMS = [
  ['vatGroup', 'VAT rate'],
  ['citLine', 'CIT rate'],
  ['priceIncludesTax', 'contract price'],
] as const;

function stated(name: string, value: string | undefined): Units | null {
  if (value === undefined) return null;
  const v = parseUnits(value);
  if (v === null || v < ZERO)
    throw fieldError(name, `"${value}" is not an amount of 0 or more`);
  return v;
}

/** Issue 289: what the return counts from the company's own sales templates. */
function countedOwnTemplates(
  sales: VatListResult,
  format: (v: Units) => string
) {
  const found = new Map<
    string,
    { rate: string; documents: string[]; net: Units; vat: Units }
  >();
  for (const r of sales.rows) {
    if (!r.ownTemplate) continue;
    const at = found.get(r.ownTemplate) ?? {
      rate: r.rate,
      documents: [],
      net: ZERO,
      vat: ZERO,
    };
    at.documents.push(r.invoice);
    at.net += u(r.net);
    at.vat += u(r.vat);
    found.set(r.ownTemplate, at);
  }
  return [...found].map(([template, { rate, documents, net, vat }]) => ({
    template,
    rate,
    lines: rate === '5' ? ['30', '31'] : ['32', '33'],
    documents,
    net: format(net),
    vat: format(vat),
  }));
}

/** The list's total VAT and net for some categories. */
function sum(list: VatListResult, rates: string[]) {
  let net = ZERO;
  let vat = ZERO;
  let invoices = 0;
  for (const r of list.byRate)
    if (rates.includes(r.rate)) {
      net += u(r.net);
      vat += u(r.vat);
      invoices += r.invoices;
    }
  return { net, vat, invoices };
}

/**
 * Issue 287: the list's VAT that can be deducted: on 133, or held until the
 * bill is paid. Less what is in the cost.
 */
const deductibleVat = (list: VatListResult) =>
  u(list.total.vat) - (list.vatInCost ? u(list.vatInCost.vat) : ZERO);

/** The lines worked out from the two lists and what was stated. */
function returnFigures(
  purchases: VatListResult,
  sales: VatListResult,
  st: Record<
    | 'v22'
    | 'v37'
    | 'v38'
    | 'v39a'
    | 'v40b'
    | 'v42'
    | 'fctBase'
    | 'fctVat'
    | 'contractorVat'
    | 'carLimit'
    | 'importVat'
    | 'importValue'
    | 'importsBilled',
    Units
  >
) {
  const bought = sum(
    purchases,
    purchases.byRate.map((r) => r.rate)
  );
  // Issue 403: a declared import counts by its customs papers, not by its bill.
  const v23 = bought.net + st.fctBase - st.importsBilled + st.importValue;
  // Issue 287: VAT that is in the cost can't be deducted.
  // Issue 298: a contractor's is deducted as withheld, not as billed too.
  const v24 =
    deductibleVat(purchases) - st.contractorVat + st.fctVat + st.importVat;
  // Issue 381: a car's VAT over the limit is in [24] only.
  const v25 = v24 - st.carLimit;
  const tenAndEight = sum(sales, ['10', '8']);
  const five = sum(sales, ['5']);
  const v26 = sum(sales, ['KCT']).net;
  const v29 = sum(sales, ['0']).net;
  const v30 = five.net;
  const v31 = five.vat;
  const v32 = tenAndEight.net;
  const v33 = tenAndEight.vat;
  const v32a = sum(sales, ['KKKNT']).net;
  // [32b] and [34a] aren't in the books.
  const v27 = v29 + v30 + v32 + v32a;
  const v28 = v31 + v33;
  const v34 = v26 + v27;
  const v35 = v28;
  const v36 = v35 - v25;
  const x = v36 - st.v22 + st.v37 - st.v38 - st.v39a;
  const v40a = x >= ZERO ? x : ZERO;
  const v40 = v40a - st.v40b;
  const v41 = x < ZERO ? -x : ZERO;
  const v43 = v41 - st.v42;
  return {
    v22: st.v22,
    ...{ v23, v24, v25, v26, v27, v28, v29, v30, v31, v32, v32a, v33, v34 },
    ...{ v35, v36, v40a, v40, v41, v43 },
  };
}

/** "1332" of "1332 - Thuế …". */
const codeOfName = (name: string) => name.split(' - ')[0].trim();

interface LedgerRow {
  account: string;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

export async function balanceBefore(
  fyo: Fyo,
  account: string | string[],
  fromDate: string
): Promise<Units> {
  let b = ZERO;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date'],
    filters: {
      account: typeof account === 'string' ? account : ['in', account],
      reverted: false,
    } as never,
  })) as unknown as LedgerRow[]) {
    if ((ledgerDateToISO(r.date) ?? '') >= fromDate) continue;
    b += u(r.debit) - u(r.credit);
  }
  return b;
}

/** Input VAT not yet set off before a day: the accounts' and the held rows'. */
export async function inputVatBefore(
  fyo: Fyo,
  inputs: string[],
  held: HeldTaxRow[],
  fromDate: string
): Promise<Units> {
  let b = ZERO;
  for (const account of inputs)
    b += await balanceBefore(fyo, account, fromDate);
  for (const r of held) if (r.date < fromDate) b += u(r.amount);
  return b;
}

/** Of [22]'s figure: the accounts besides 1331, or 33311, that hold part of it. */
async function otherAccountsBefore(
  fyo: Fyo,
  others: string[],
  held: HeldTaxRow[],
  fromDate: string
): Promise<string[]> {
  const found = new Set<string>();
  for (const account of others)
    if ((await balanceBefore(fyo, account, fromDate)) !== ZERO)
      found.add(account);
  const holding = new Map<string, Units>();
  for (const r of held)
    if (r.date < fromDate)
      holding.set(r.holding, (holding.get(r.holding) ?? ZERO) + u(r.amount));
  for (const [account, amount] of holding)
    if (amount !== ZERO) found.add(account);
  return [...found].sort();
}

/** Notices that [22] from the books was another figure in earlier versions. */
const WAS_IN_22 = new Set([
  'VAT_ON_1331_WAS_IN_22',
  'CONTRACTOR_TAX_WAS_IN_22',
]);

/**
 * The chart's input VAT accounts, 1331 first: 1332 (fixed assets) and any
 * account below them too (issue 291).
 */
export async function inputVatAccounts(
  fyo: Fyo,
  inp: string
): Promise<string[]> {
  const leaves = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Asset' },
  })) as { name: string }[];
  const others: string[] = [];
  for (const { name } of leaves)
    if (name !== inp && (await accountSideOf(fyo, name)) === 'purchase')
      others.push(name);
  return [inp, ...others.sort()];
}

/**
 * The period's 33311 / 1331 movements, invoices apart from other entries.
 * `inputs` are the input VAT accounts, 1331 first. `held` are the tax rows
 * that hold input VAT until payment (issue 291): a bill's counts on its date,
 * and what a settlement moves from there is no difference.
 */
export async function ledgerTie(
  fyo: Fyo,
  out: string[],
  inputs: string[],
  fromDate: string,
  toDate: string,
  declared: { output: Units; input: Units },
  // agent r186: the named foreign contractors (parties).
  fctParties: Set<string> = new Set(),
  // issue 111 (task vn11), books in another currency: the entries whose VAT
  // withheld is in [24]. What they credit 33311 is expected on 1331, as the
  // VND books' [24] already expects it.
  fctInReturn: Set<string> | null = null,
  held: HeldTaxRow[] = [],
  // Issue 381: the entries that move a car's VAT over the limit.
  cars: Set<string> = new Set(),
  // Issue 403: declared imports, whose VAT is on the return of its slip.
  imports: { onBooks: Map<string, Units>; onReturn: Units } | null = null
) {
  const [inp] = inputs;
  const isInput = new Set(inputs);
  const rows = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
        'date',
      ],
      filters: {
        account: ['in', [...out, ...inputs]],
        reverted: false,
      } as never,
    })) as unknown as LedgerRow[]
  ).filter((r) => {
    const d = ledgerDateToISO(r.date) ?? '';
    return d >= fromDate && d <= toDate;
  });
  const moneyAccounts = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const payables = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Payable' } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const costs = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Expense' } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const otherDues = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as { name: string; accountNumber?: string | null }[]
    )
      .filter(
        (a) =>
          !out.includes(a.name) &&
          !isInput.has(a.name) &&
          /^(333|338[2-6])/.test(a.accountNumber ?? '')
      )
      .map((a) => a.name)
  );
  const isInvoice = (t: string) =>
    t === 'SalesInvoice' || t === 'PurchaseInvoice';
  let outputLedger = ZERO;
  let inputLedger = ZERO;
  const byDoc = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    if (out.includes(r.account)) outputLedger += u(r.credit) - u(r.debit);
    else inputLedger += u(r.debit) - u(r.credit);
    if (isInvoice(r.referenceType)) continue;
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    byDoc.set(key, [...(byDoc.get(key) ?? []), r]);
  }
  // The held rows: a bill's VAT comes in, a settlement's goes out again.
  const released = new Map<string, Units>();
  const heldIn = held.filter((r) => r.date >= fromDate && r.date <= toDate);
  const releasedOut = new Map<string, Units>();
  for (const r of heldIn) {
    // Issue 296: a sale's VAT held for 33311, credit less debit.
    const output = out.includes(r.releasedTo);
    if (output) outputLedger -= u(r.amount);
    else inputLedger += u(r.amount);
    if (isInvoice(r.schemaName)) continue;
    const key = `${r.schemaName}\u0000${r.name}`;
    const of = output ? releasedOut : released;
    of.set(key, (of.get(key) ?? ZERO) + u(r.amount));
  }
  let ownVat: Promise<Set<string>> | null = null;
  const settlements: Record<string, unknown>[] = [];
  const differences: Record<string, unknown>[] = [];
  const fct: Record<string, unknown>[] = [];
  const carLimit: Record<string, unknown>[] = [];
  let fctInputLedger = ZERO;
  let fctExpected = ZERO;
  let importsOnBooks = ZERO;
  for (const [key, docRows] of byDoc) {
    const [schemaName, name] = key.split('\u0000');
    let outNet = ZERO; // credit − debit on 33311
    let inNet = ZERO; // debit − credit on 1331
    for (const r of docRows) {
      if (out.includes(r.account)) outNet += u(r.credit) - u(r.debit);
      else inNet += u(r.debit) - u(r.credit);
    }
    // Issue 403: what a customs declaration has of it is explained by it.
    const declaredHere =
      schemaName === ModelNameEnum.JournalEntry
        ? imports?.onBooks.get(name)
        : undefined;
    if (declaredHere !== undefined) {
      const its = companyCurrency(fyo) === 'VND' ? declaredHere : inNet;
      importsOnBooks += its;
      inNet -= its;
      if (inNet === ZERO && outNet === ZERO) continue;
    }
    // Issue 291: what it moved from the held rows is in both.
    inNet += released.get(key) ?? ZERO;
    outNet -= releasedOut.get(key) ?? ZERO;
    if (
      (released.has(key) || releasedOut.has(key)) &&
      inNet === ZERO &&
      outNet === ZERO
    )
      continue;
    if (schemaName === ModelNameEnum.JournalEntry && cars.has(name)) {
      carLimit.push({
        name,
        outputVat: money(outNet),
        inputVat: money(inNet),
      });
      outputLedger -= outNet;
      inputLedger -= inNet;
      continue;
    }
    // agent r186: the parties on the document's payable lines.
    const parties = new Set(
      (
        (await fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['account', 'party'],
          filters: {
            referenceType: schemaName,
            referenceName: name,
            reverted: false,
          },
        })) as { account: string; party?: string | null }[]
      )
        .filter((r) => r.party && payables.has(r.account))
        .map((r) => r.party as string)
    );
    const named = [...parties].filter((x) => fctParties.has(x));
    // Issue 390: not what an opening entry or a sale adds to 33311.
    if (
      named.length &&
      !(
        schemaName === 'JournalEntry' &&
        (await (ownVat ??= ownVatEntries(fyo, out))).has(name)
      )
    ) {
      // A named contractor's entry: its 33311 is VAT withheld for it
      // (01/NTNN), left out of [28]; its 1331 is the deduction, kept
      // against [24], which holds the FCT VAT.
      fct.push({
        schemaName,
        name,
        parties: named,
        vatWithheld: money(outNet),
        inputVat: money(inNet),
      });
      outputLedger -= outNet;
      fctInputLedger += inNet;
      if (
        fctInReturn?.has(
          refKey({ referenceType: schemaName, referenceName: name })
        )
      )
        fctExpected += outNet;
      continue;
    }
    // Settles VAT: 33311 debited, 1331 only credited (the offset), the rest
    // of the entry on bank or cash (the payment); or (r182, verifier r136
    // S3-1) 1331 credited against bank or cash debits alone (a refund
    // received). On a payment, Pacioli's own exchange difference goes with the
    // money, as the tax calendar reads it (#393).
    const refund = outNet === ZERO && inNet < ZERO;
    let settles = outNet < ZERO || refund;
    if (settles) {
      const all = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: {
          referenceType: schemaName,
          referenceName: name,
          reverted: false,
        },
      })) as unknown as LedgerRow[];
      const exchange = onlyExchange(
        all.map((r) => ({
          account: r.account,
          debit: u(r.debit),
          credit: u(r.credit),
        })),
        refund ? undefined : (await exchangeLinesOf(fyo, [name])).get(name)
      );
      let paid = ZERO;
      let received = ZERO;
      let cost = ZERO;
      for (const r of all) {
        if (out.includes(r.account) || isInput.has(r.account)) continue;
        if (exchange.has(r.account)) {
          paid += u(r.credit) - u(r.debit);
          continue;
        }
        // Issue 410: another tax, or insurance, paid in the same transfer.
        if (!refund && u(r.debit) > ZERO && otherDues.has(r.account)) {
          paid -= u(r.debit);
          continue;
        }
        // So are a bank fee and interest for paying late.
        if (!refund && u(r.debit) > ZERO && costs.has(r.account)) {
          paid -= u(r.debit);
          cost += u(r.debit);
          continue;
        }
        if (!moneyAccounts.has(r.account)) settles = false;
        if (refund ? u(r.credit) > ZERO : u(r.debit) > ZERO) settles = false;
        paid += u(r.credit);
        received += u(r.debit);
      }
      if (refund) {
        if (settles && received !== -inNet) settles = false;
      } else if (settles && (paid < ZERO || -outNet !== -inNet + paid))
        // Below zero: input VAT "paid" another tax, which it can't.
        settles = false;
      // A purchase with its VAT on 33311 by mistake looks the same, but there
      // the cost is ten times the VAT or more: it stays a difference.
      if (cost >= -outNet && cost > ZERO) settles = false;
      // On 1331 beside it, only the VAT of such a cost (see below).
      if (inNet > ZERO && inNet > cost) settles = false;
    }
    const row = {
      schemaName,
      name,
      outputVat: money(outNet),
      inputVat: money(inNet),
      ...(parties.size ? { payableParties: [...parties] } : {}),
    };
    if (settles) {
      // The VAT of a fee is on no return without the fee's bill: that part, and
      // only that, is a difference.
      const ofFee = inNet > ZERO ? inNet : ZERO;
      if (ofFee > ZERO) differences.push({ ...row, outputVat: money(ZERO) });
      settlements.push({
        ...row,
        inputVat: money(inNet - ofFee),
        kind: refund ? 'refund' : inNet < ZERO ? 'offset' : 'payment',
      });
      outputLedger -= outNet;
      inputLedger -= inNet - ofFee;
      // What only moves from one of these accounts to another is no difference.
    } else if (outNet !== ZERO || inNet !== ZERO) differences.push(row);
  }
  const others = [
    ...new Set([
      ...rows.map((r) => r.account).filter((a) => a !== inp && isInput.has(a)),
      ...heldIn
        .filter((r) => !out.includes(r.releasedTo))
        .map((r) => r.holding),
    ]),
  ].sort();
  const heldOutput = [
    ...new Set([
      ...rows
        .map((r) => r.account)
        .filter((a) => a !== out[0] && out.includes(a)),
      ...heldIn.filter((r) => out.includes(r.releasedTo)).map((r) => r.holding),
    ]),
  ].sort();
  const outDiff = outputLedger - declared.output;
  const input = declared.input + fctExpected;
  // Booked in one period, and on the return of another one by its slip.
  const importsApart = imports ? importsOnBooks - imports.onReturn : ZERO;
  const inDiff = inputLedger - input - importsApart;
  return {
    ties: outDiff === ZERO && inDiff === ZERO,
    outputVat: {
      account: out[0],
      ...(heldOutput.length ? { otherAccounts: heldOutput } : {}),
      ledger: money(outputLedger),
      declared28: money(declared.output),
      difference: money(outDiff),
    },
    inputVat: {
      account: inp,
      // Issue 291: the others that moved, and those that hold it.
      ...(others.length ? { otherAccounts: others } : {}),
      ledger: money(inputLedger),
      declared24: money(input),
      difference: money(inDiff),
      ...(importsApart !== ZERO ? { importsApart: money(importsApart) } : {}),
    },
    differences,
    settlementsLeftOut: settlements,
    fct: { entries: fct, inputVat: money(fctInputLedger) },
    // Left out: [24] has the VAT that can't be deducted, and [25] hasn't.
    ...(carLimit.length ? { carLimit } : {}),
  };
}

/**
 * Task vn12 (#116 piece 3): the days of a period a micro-enterprise spends
 * in a group paying VAT as a % of revenue (1 and 2). `whole` is the
 * refusal's details when no day of the period is by deduction: 01/GTGT is
 * then not its return. With other days in the period (by deduction, no
 * group set, not micro) the return is still given, as those days need one.
 * Issue 287: a household business and an individual landlord never use the
 * deduction method (Law 48/2024, Art. 11(2) and 12), and another company
 * doesn't on the days its owner saved the direct method for (`direct`).
 */
async function daysNotByDeduction(fyo: Fyo, fromDate: string, toDate: string) {
  const micro = await microSpans(fyo, fromDate, toDate);
  const taxpayers = await taxpayerDays(fyo, fromDate, toDate);
  // Micro stretches don't end where a household becomes another company.
  const all = micro.flatMap((s) =>
    taxpayers
      .filter((t) => t.fromDate <= s.toDate && t.toDate >= s.fromDate)
      .map((t) => ({
        ...s,
        fromDate: t.fromDate > s.fromDate ? t.fromDate : s.fromDate,
        toDate: t.toDate < s.toDate ? t.toDate : s.toDate,
        type: t.type,
        percent: s.group !== null && PERCENT_VAT_GROUPS.has(s.group),
      }))
  );
  const spans = all
    .filter((s) => s.percent)
    .map(({ fromDate, toDate, group }) => ({ fromDate, toDate, group }));
  const direct: { fromDate: string; toDate: string }[] = [];
  let open = false;
  for (const s of all.filter((x) => !x.percent && !x.type)) {
    const { history } = await vatMethodOn(fyo, s.toDate);
    const starts = history
      .map((h) => h.effectiveFrom)
      .filter((d) => d > s.fromDate && d <= s.toDate);
    const days = [...new Set([s.fromDate, ...starts])].sort();
    for (const [i, day] of days.entries()) {
      const to = i + 1 < days.length ? addDays(days[i + 1], -1) : s.toDate;
      const { inForce } = await vatMethodOn(fyo, day);
      if (inForce?.method !== 'direct') open = true;
      else if (direct.length && addDays(direct.at(-1)!.toDate, 1) === day)
        direct.at(-1)!.toDate = to;
      else direct.push({ fromDate: day, toDate: to });
    }
  }
  const at = taxpayers.findIndex((t, i) => !t.type && taxpayers[i - 1]?.type);
  return {
    spans,
    direct,
    /** The days of a household or a landlord, who are other taxpayers. */
    own: taxpayers.flatMap(({ type, ...days }) =>
      type ? [{ ...days, organizationType: type }] : []
    ),
    /** Where one became a company: two taxpayers declare the period. */
    became: at < 0 ? null : { before: taxpayers[at - 1], from: taxpayers[at] },
    whole: open ? null : all,
  };
}

/** The refusal of a period in which a household or a landlord became a company. */
function twoTaxpayers(
  period: string,
  { before, from }: { before: TaxpayerDays; from: TaxpayerDays }
): AgentToolError {
  const day = from.fromDate;
  const [changedFrom, who] =
    before.type === 'landlord'
      ? ['individual landlord', 'landlord']
      : ['household business', 'household'];
  const days = (t: TaxpayerDays) => ({
    fromDate: t.fromDate,
    toDate: t.toDate,
  });
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `On ${day} the type was changed here from ${changedFrom} to company. The company is a taxpayer of its own, with its own tax code, from the day on its registration certificate, also if that is another day. The ${who} declares the days before it, and the company files its own VAT return for the days from it. Pacioli can't work out part of a period, so it gives no figures for ${period}. Ask your accountant for both declarations before the filing day.`,
    {
      field: 'period',
      reason: 'VAT_RETURN_TWO_TAXPAYERS',
      organizationType: before.type,
      day,
      daysBefore: days(before),
      daysFrom: days(from),
      preview: VAT_RETURN_PREVIEW_NOTE,
    }
  );
}

/** What isn't the company's: a household or a landlord declares it. */
/** Named in the message; `invoices` has them all. */
const NAMED = 20;

function ownDeclaration(
  days: { fromDate: string; toDate: string; organizationType: OwnTaxpayer }[],
  invoices: Record<
    | 'purchases'
    | 'purchasesBack'
    | 'purchasesWithVat'
    | 'sales'
    | 'salesWithVat',
    TheirInvoices | null
  > & { purchasesIn22: Omit<TheirInvoices, 'net'> | null }
) {
  const {
    purchases,
    purchasesBack,
    purchasesIn22,
    purchasesWithVat,
    sales,
    salesWithVat,
  } = invoices;
  if (!days.length && !Object.values(invoices).some(Boolean)) return {};
  const names = ({ invoices }: Pick<TheirInvoices, 'invoices'>) =>
    invoices.length > NAMED
      ? `${invoices.slice(0, NAMED).join(', ')} and ${
          invoices.length - NAMED
        } more`
      : invoices.join(', ');
  const said = [
    ...days.map(
      (d) =>
        `From ${d.fromDate} to ${d.toDate} this was ${
          d.organizationType === 'landlord'
            ? 'an individual landlord'
            : 'a household business'
        }, another taxpayer with a declaration of its own.`
    ),
    ...(purchases
      ? [
          `What was bought as a household or a landlord isn't in [23], nor are later returns of it: ${names(
            purchases
          )} (${
            purchases.net
          } without VAT). Its VAT was never deducted, so no tax changes.`,
        ]
      : []),
    ...(purchasesIn22
      ? [
          `[22] comes from the books and can hold up to ${
            purchasesIn22.vat
          } of VAT on purchases made as a household or a landlord, which v0.4.44 or earlier posted to account 1331: ${names(
            purchasesIn22
          )}. The company can't deduct it: with it, the VAT to pay is too low. Give 0 for [22] in the company's first return, and in each later one [43] of the return before, as first filed. If a return with that VAT in [22] has been filed already, ask your accountant whether to correct it.`,
        ]
      : []),
    ...(purchasesBack
      ? [
          `What was bought as a household or a landlord and went back is still in [23], [24] and [25], as v0.4.44 or earlier posted its VAT to account 1331: ${names(
            purchasesBack
          )} (${purchasesBack.vat.replace(
            '-',
            ''
          )} VAT), and makes them lower. The company never deducted that VAT, so the VAT to pay is too high. Ask your accountant before you file, and don't book anything for it before.`,
        ]
      : []),
    ...(purchasesWithVat
      ? [
          `What was bought as a household or a landlord is still in [23], [24] and [25], as v0.4.44 or earlier posted its VAT to account 1331: ${names(
            purchasesWithVat
          )} (${
            purchasesWithVat.vat
          } VAT). The company can't deduct it, so the VAT to pay is too low. Ask your accountant before you file.`,
        ]
      : []),
    ...(sales
      ? [
          `What was sold as a household or a landlord isn't in this return, nor are later returns of it: ${names(
            sales
          )} (${sales.net}).`,
        ]
      : []),
    ...(salesWithVat
      ? [
          `What was sold as a household or a landlord with VAT is still in this return's figures: ${names(
            salesWithVat
          )} (${
            salesWithVat.vat
          } VAT). It isn't the company's. Ask your accountant before you file.`,
        ]
      : []),
    'Ask your accountant how those are declared.',
  ];
  return {
    ownDeclaration: {
      ...(days.length ? { days } : {}),
      ...(purchases ? { purchases } : {}),
      ...(purchasesIn22 ? { purchasesIn22 } : {}),
      ...(purchasesBack ? { purchasesBack } : {}),
      ...(purchasesWithVat ? { purchasesWithVat } : {}),
      ...(sales ? { sales } : {}),
      ...(salesWithVat ? { salesWithVat } : {}),
      message: said.join(' '),
    },
  };
}

/**
 * Whether the return of a day, up to `eve`, deducts what is withheld for a
 * contractor on it: by this form, on a day the company deducts VAT, for one in
 * use that year whose terms are known. Nothing of before a stretch by another
 * method, or as a household or a landlord, comes back after it: what the last return before the change hadn't
 * deducted goes into cost (Decree 181/2025, Article 23.11). [22] from the books
 * and the tax calendar both go by it.
 */
export async function withheldIsDeducted(
  fyo: Fyo,
  eve: string,
  inUseBy: Map<string, ContractorsInUse | null>,
  vatGroups: Map<string, string | null | undefined>
): Promise<WithheldDeducted> {
  const other =
    eve < VAT_RETURN_FORM_FROM
      ? { spans: [], direct: [], own: [] }
      : await daysNotByDeduction(fyo, VAT_RETURN_FORM_FROM, eve);
  const from = [...other.spans, ...other.direct, ...other.own]
    .map((s) => addDays(s.toDate, 1))
    .reduce((a, b) => (b > a ? b : a), VAT_RETURN_FORM_FROM);
  return {
    from,
    afterMethod: from > VAT_RETURN_FORM_FROM,
    deducts: (party, day) => {
      const by = inUseBy.get(day.slice(0, 4));
      return day >= from && !!vatGroups.get(party) && !!by?.parties.has(party);
    },
  };
}
const PERCENT_VAT_GROUPS: ReadonlySet<number> = new Set(
  MICRO_GROUPS.filter((g) => g.vat === 'revenuePercent').map((g) => g.group)
);

/** The VAT withheld for these contractors, from get_fct_return by month. */
async function readWithheld(
  ctx: ToolContext,
  p: { fromDate: string; toDate: string },
  contractors: FctContractor[],
  then?: FctSetup
): Promise<{ answers: Map<string, FctAnswer>; missing: MissingVnd[] }> {
  const answers = new Map<string, FctAnswer>();
  const missing: MissingVnd[] = [];
  if (!contractors.length) return { answers, missing };
  const [first, last] = [p.fromDate, p.toDate].map((d) =>
    Number(d.slice(5, 7))
  );
  const months = Array.from(
    { length: last - first + 1 },
    (_, i) => `${p.fromDate.slice(0, 4)}-${String(first + i).padStart(2, '0')}`
  );
  const reads = await Promise.allSettled(
    months.map((period) =>
      // A reinsurer's VAT too: 01/NTNN leaves them out, this return doesn't.
      readFctReturn(
        ctx,
        { period, contractors },
        {
          allForms: true,
          contractorsAt: then?.terms,
          goodsAnswers: then?.goods,
        }
      )
    )
  );
  for (const [i, r] of reads.entries()) {
    if (r.status === 'fulfilled') answers.set(months[i], r.value as FctAnswer);
    else if (
      r.reason instanceof AgentToolError &&
      r.reason.details?.reason === 'VND_RATE_MISSING'
    )
      missing.push(...(r.reason.details?.documents as MissingVnd[]));
    else throw r.reason;
  }
  return { answers, missing };
}

interface FctAnswer {
  contractors: {
    party: string;
    vatGroup: string;
    columns: Record<string, unknown>;
    withholdings: Record<string, unknown>[];
    payments: Record<string, unknown>[];
  }[];
  undecided: {
    party: string;
    missing: string[];
    payments: Record<string, unknown>[];
    withholdings: Record<string, unknown>[];
  }[];
  vndFrom?: { documents: DocumentVnd[] };
}

/** What these answers bring to [23] and [24], and who is in them. */
function withheldIn(
  contractors: FctContractor[],
  answers: Map<string, FctAnswer>
) {
  const rows: Record<string, unknown>[] = [];
  const undecided: Record<string, unknown>[] = [];
  const sources = new Map<string, DocumentVnd>();
  const usedRefs = new Set<string>();
  const named = new Set(contractors.map((c) => c.party));
  let base = ZERO;
  let vat = ZERO;
  const use = (c: {
    payments?: Record<string, unknown>[];
    withholdings?: Record<string, unknown>[];
  }) => {
    for (const d of [...(c.payments ?? []), ...(c.withholdings ?? [])])
      usedRefs.add(
        refKey({
          referenceType: String(d.schemaName),
          referenceName: String(d.name),
        })
      );
  };
  for (const [month, fct] of answers) {
    for (const d of fct.vndFrom?.documents ?? []) sources.set(refKey(d), d);
    for (const c of fct.contractors) {
      named.add(c.party);
      use(c);
      const its = u(c.columns['9']);
      if (its === ZERO) continue;
      base += u(c.columns['7']);
      vat += its;
      rows.push({
        month,
        party: c.party,
        vatGroup: c.vatGroup,
        base: money(u(c.columns['7'])),
        vat: money(its),
        withholdings: c.withholdings,
      });
    }
    for (const x of fct.undecided) {
      named.add(x.party);
      use(x);
      undecided.push({ month, party: x.party, missing: x.missing });
    }
  }
  return { rows, undecided, sources, usedRefs, named, base, vat };
}

/** What one call has read of the periods' returns, each worked out once. */
interface PeriodsRead {
  toPay: Map<string, Promise<Units | null>>;
  /** [22] from the books, below zero where they had tax to pay. */
  net22: Map<string, Units>;
  /** The company's own VAT payments, by the day the parts are read to. */
  paid: Map<string, Promise<OwnVatPaid>>;
  /** The filed returns that the owner recorded (issue 403). */
  filed?: Promise<FiledReturns>;
  /** Issue 455: [37] and [38] as the owner stated them. */
  stated?: Promise<Map<string, StatedLines>>;
  /** By the books alone: no line is there because it was stated or filed. */
  isByBooks?: true;
  /** The same call as if nothing were stated. */
  bare?: ToolContext;
  /** And without the proof of [22] that issue 435 needs, for `openNow`. */
  light?: ToolContext;
  /** This is one of these two; it is made for this one. */
  bareFor?: ToolContext;
  /** The periods' returns with nothing given but the period, as answered. */
  pages: Map<string, Promise<VatReturnAnswer>>;
  /** Issue 427: the old periods with entries below 33311, by kind. */
  oldBelow: Map<string, Promise<string[]>>;
  /** And [22] of the periods after them, by kind and first day. */
  byReturns: Map<string, Promise<CreditByReturns | ReturnToRecord>>;
  /** Issue 435: the periods as an earlier version showed them. */
  asBefore?: (period: string) => Promise<OwnLines | null>;
  /** This is such a reading: unpaid VAT is only named. */
  unpaidIsNamed?: true;
}
const periodsRead = new WeakMap<ToolContext, PeriodsRead>();

/**
 * The context of one call: whoever comes first makes it, such as the tax
 * calendar, and every return it reads goes on with it.
 */
export function oneReading(ctx: ToolContext): ToolContext {
  if (periodsRead.has(ctx)) return ctx;
  const inner = { ...ctx };
  periodsRead.set(inner, {
    toPay: new Map(),
    pages: new Map(),
    net22: new Map(),
    paid: new Map(),
    oldBelow: new Map(),
    byReturns: new Map(),
  });
  return inner;
}
const readOf = (ctx: ToolContext) => periodsRead.get(ctx) as PeriodsRead;

/** Issue 427: `oldBelowPeriods` of this file, read once in a call. */
export const oldBelowOf = (
  ctx: ToolContext,
  kind: 'month' | 'quarter'
): Promise<string[]> => {
  const read = readOf(ctx);
  const known = read.oldBelow.get(kind);
  if (known) return known;
  const now = (async () => {
    const { fyo } = ctx;
    const main = await getAccountByCode(fyo, OUTPUT_VAT_ACCOUNT);
    const outputs = main ? await outputVatAccounts(fyo, main.name) : [];
    if (outputs.length < 2) return [];
    return await oldBelowPeriods(
      fyo,
      outputs,
      await heldTaxRows(fyo),
      filingPeriodStart((await savedFiling(fyo)).stretches, kind)
    );
  })();
  read.oldBelow.set(kind, now);
  return now;
};

/**
 * Issue 427: [22] of a period after an old one, where the return right before
 * isn't recorded: worked out from earlier records, or which one to record.
 */
export function creditAfterOld(
  ctx: ToolContext,
  kind: 'month' | 'quarter',
  before: string
): Promise<CreditByReturns | ReturnToRecord> {
  const { byReturns } = readOf(ctx);
  const id = `${kind} ${before}`;
  const known = byReturns.get(id);
  if (known) return known;
  const { fyo } = ctx;
  const read = async (filed: FiledReturns, args: Record<string, string>) => {
    try {
      return (await getVatReturnTool.run(
        readingWith(ctx, filed),
        args as never
      )) as ReturnRead & {
        ledger: { settlementsLeftOut: { kind: string }[] };
      };
    } catch (e) {
      if (e instanceof AgentToolError) return null;
      throw e;
    }
  };
  const lineOf = (ret: ReturnRead | null, id: string) => {
    const value = ret?.indicators.find((x) => x.id === id)?.value;
    return value === undefined || value === null ? null : u(value);
  };
  const now = (async () => {
    const filed = await filedIn(ctx);
    return await creditByReturns(
      (await oldBelowOf(ctx, kind)).filter((from) => from < before),
      before,
      filed.all.filter((x) => x.to < before),
      filingPeriodStart((await savedFiling(fyo)).stretches, kind),
      {
        own36: async (period) => lineOf(await returnNow(ctx, period), '36'),
        booksInto: async (period) =>
          lineOf(await read(NONE_FILED, { period }), '22'),
        made: async (period, credit) => {
          const ret = await read(filed, {
            period,
            carriedForwardIn: money(credit),
          });
          const refunded = ret?.ledger.settlementsLeftOut.some(
            (x) => x.kind === 'refund'
          );
          return refunded ? null : lineOf(ret, '43');
        },
        isWithoutReturn: async ({ to }) => !!(await whoCannotDeductOn(fyo, to)),
      },
      VAT_RETURN_FORM_FROM
    );
  })();
  byReturns.set(id, now);
  return now;
}

/** The filed returns by which this call reads, each looked up once. */
export const filedIn = (ctx: ToolContext): Promise<FiledReturns> => {
  const read = readOf(ctx);
  read.filed ??= filedReturns(ctx.fyo);
  return read.filed;
};

/** What the owner stated for [37] and [38], each looked up once. */
export const statedIn = (
  ctx: ToolContext
): Promise<Map<string, StatedLines>> => {
  const read = readOf(ctx);
  read.stated ??= statedLines(ctx.fyo);
  return read.stated;
};
/** A call that reads as if the owner had stated nothing. */
export function withoutStated({ fyo, store }: ToolContext): ToolContext {
  const inner = oneReading({ fyo, store });
  Object.assign(readOf(inner), {
    stated: Promise.resolve(new Map()),
    isByBooks: true,
  });
  return inner;
}
/** What a record has that the books don't. */
const OWN_LINES = ['37', '38', '40b', '42'] as const;
const isOwnLine = (id: string): id is typeof OWN_LINES[number] =>
  (OWN_LINES as readonly string[]).includes(id);
/** This return has lines from the owner: [37] or [38] stated, or as filed. */
async function hasOwnLines(ctx: ToolContext, period: string): Promise<boolean> {
  if ((await statedIn(ctx)).has(period)) return true;
  const its = (await filedIn(ctx)).all.find((x) => x.period === period);
  return !!its && OWN_LINES.some((l) => lineOr0(its.last, l));
}
/** One such call for all that this one asks: it goes through many periods. */
function bareOf(ctx: ToolContext): ToolContext {
  const read = readOf(ctx);
  if (!read.bare) {
    read.bare = withoutStated(ctx);
    readOf(read.bare).bareFor = ctx;
  }
  return read.bare;
}

/**
 * How the tax calendar reads the return of a period that still ran on its day
 * and is recorded by now: that record doesn't count yet, so what the owner
 * stated for the period does (issue 455).
 */
export async function readingAsOf(
  ctx: ToolContext,
  /** The records that count on that day. */
  filed: FiledReturns
): Promise<ToolContext> {
  const { all } = await filedIn(ctx);
  const later = all.filter(
    (x) => !filed.all.some((f) => f.period === x.period)
  );
  const own = await Promise.all(later.map((x) => hasOwnLines(ctx, x.period)));
  if (!own.includes(true)) return ctx;
  const inner = oneReading({ fyo: ctx.fyo, store: ctx.store });
  Object.assign(readOf(inner), {
    filed: Promise.resolve(filed),
    stated: statedIn(ctx),
  });
  return inner;
}
/** For a recorded period: its return by the books, without [37] and [38]. */
export const besideFiled = async (
  ctx: ToolContext,
  period: string
): Promise<ToolContext> =>
  (await hasOwnLines(ctx, period)) ? bareOf(ctx) : ctx;

type VatReturnAnswer = Awaited<ReturnType<typeof getVatReturnTool.run>>;

/**
 * A period's return as its page has it, worked out once in a call: the tax
 * calendar, tax unpaid before a period and what is stated all go by it.
 */
export function pageNow(
  ctx: ToolContext,
  period: string
): Promise<VatReturnAnswer> {
  const { pages } = readOf(ctx);
  let its = pages.get(period);
  if (!its) {
    its = getVatReturnTool.run(ctx, { period });
    pages.set(period, its);
  }
  return its;
}

/**
 * The same without what the owner stated for the period. Only that makes its
 * lines another figure, so a period with nothing stated is read once for both.
 */
async function bareNow(
  ctx: ToolContext,
  period: string
): Promise<VatReturnAnswer> {
  const caller = callerOf(ctx);
  const isOwn = await hasOwnLines(caller, period);
  return pageNow(isOwn ? bareOf(caller) : caller, period);
}

/** Whom a call that reads as if nothing were stated is made for. */
const callerOf = (ctx: ToolContext): ToolContext => readOf(ctx).bareFor ?? ctx;

/** Issue 455: such a call, for the lines of open returns, and not for [22]. */
function lightOf(caller: ToolContext): ToolContext {
  const read = readOf(caller);
  if (!read.light) {
    read.light = withoutStated(caller);
    Object.assign(readOf(read.light), {
      bareFor: caller,
      filed: filedIn(caller),
      unpaidIsNamed: true,
    });
  }
  return read.light;
}
/** An open return without what is stated; its [22] only where that is asked. */
async function openNow(
  caller: ToolContext,
  period: string,
  with22: boolean
): Promise<VatReturnAnswer> {
  const isOwn = await hasOwnLines(caller, period);
  const isKnown = readOf(isOwn ? bareOf(caller) : caller).pages.has(period);
  return with22 || isKnown
    ? bareNow(caller, period)
    : pageNow(lightOf(caller), period);
}

/**
 * Issue 455: for which of these amounts the later return would be another one,
 * if it went on from the [43] of the returns before it. The books have what
 * Pacioli names, so the same returns with that instead are what it is set
 * beside. The books' own [22] can be another one for other reasons too, such
 * as a refund that was booked since.
 *
 * [22], [37] and [38] are only added to a return's other lines, so each return
 * is worked out once, and the rest is arithmetic.
 */
async function statedMissing(
  ctx: ToolContext,
  its: StatedBefore[],
  /** The open periods up to the later return, in order. */
  before: string[],
  carIn: (period: string) => Units
): Promise<StatedBefore[]> {
  const caller = callerOf(ctx);
  const stated = await statedIn(caller);
  interface Open {
    period: string;
    /** To pay without [22], [37] and [38]; below zero a credit. */
    own: Units;
    /** [37] less [38]: as it counts, and with what is named instead. */
    stated: Units;
    named: Units;
  }
  const all: Open[] = [];
  let in22 = ZERO;
  // An open amount is named on each return until it is on one: it counts once.
  const seen: NamedFor[] = [];
  try {
    for (const period of before) {
      const { indicators, namedFor = [] } = (await openNow(
        caller,
        period,
        !all.length
      )) as {
        indicators: { id: string; value: unknown }[];
        namedFor?: NamedFor[];
      };
      const of = (id: string) => u(indicators.find((x) => x.id === id)?.value);
      if (!all.length) in22 = of('22');
      const now = notNamedIn(namedFor, seen);
      seen.push(...namedFor);
      const lines = stated.get(period);
      const car = carIn(period);
      const [down, up] = [statedFor(lines, '37'), statedFor(lines, '38')];
      const asNamed = (line: '37' | '38', its: Units | null) => {
        const sum = sumFor(line, now);
        // What has no amount yet can be the rest of what the owner stated.
        const isOpen = namedFor.some((x) => x.line === line && x.undecided);
        return isOpen && its !== null && its > sum ? its : sum;
      };
      const down37 = asNamed('37', down);
      all.push({
        period,
        own: of('40') - of('43') + of('22') - of('37') + of('38'),
        stated: (down ?? car) - (up ?? ZERO),
        named: (down37 > car ? down37 : car) - asNamed('38', up),
      });
    }
  } catch (e) {
    // A period between them has no return: it can't be told.
    if (e instanceof AgentToolError) return [];
    throw e;
  }
  /** What goes on to the later return; for these periods, as it is named. */
  const credit = (isNamed: (period: string) => boolean) =>
    all.reduce((n, x) => {
      const toPay = x.own - n + (isNamed(x.period) ? x.named : x.stated);
      return toPay < ZERO ? -toPay : ZERO;
    }, in22);
  const now = credit(() => false);
  const asBooks = credit(() => true);
  if (now === asBooks) return [];
  // Of several, only those that change something.
  return its
    .filter((x) => credit((period) => period === x.period) !== now)
    .map((x) => ({ ...x, isLow: now < asBooks }));
}

/** What the page says of it, for the tax calendar. */
export async function statedBeforeOn(
  ctx: ToolContext,
  period: string
): Promise<string[]> {
  if (![...(await statedIn(ctx)).keys()].some((x) => x !== period)) return [];
  try {
    const { issues } = (await pageNow(lightOf(ctx), period)) as {
      issues: { code: string; say?: Said[] }[];
    };
    const its = issues.find((x) => x.code === 'STATED_NOT_IN_22');
    return (its?.say ?? []).map((x) => saidInEnglish([x]));
  } catch (e) {
    if (e instanceof AgentToolError) return [];
    throw e;
  }
}

/**
 * What Pacioli names for [37] and [38] of a return as if nothing were stated:
 * for "named then" and "named now" alike, by the rule of the return's page.
 */
export async function namedNow(
  ctx: ToolContext,
  period: string
): Promise<NamedFor[]> {
  const { namedFor } = (await openNow(callerOf(ctx), period, false)) as {
    namedFor?: NamedFor[];
  };
  return namedFor ?? [];
}

/**
 * A call that goes by these filed returns and no others. What it says is set
 * beside a filed return or the books, so nothing stated is in it (issue 455).
 */
export function readingWith(
  { fyo, store }: ToolContext,
  filed: FiledReturns
): ToolContext {
  const inner = withoutStated({ fyo, store });
  readOf(inner).filed = Promise.resolve(filed);
  return inner;
}

/** A period's return by today's books alone: what a filed one is set beside. */
export async function returnNow(
  ctx: ToolContext,
  period: string
): Promise<ReturnRead | null> {
  try {
    return (await getVatReturnTool.run(
      readingWith(ctx, NONE_FILED),
      // [22] is no part of what is compared, and takes long to work out.
      { period, carriedForwardIn: '0' }
    )) as ReturnRead;
  } catch (e) {
    if (e instanceof AgentToolError) return null;
    throw e;
  }
}

/**
 * Issue 470: by document of these days, the recorded VAT return that it is on
 * and the VND rate it had then: a new rate changes what Pacioli has for it.
 */
export async function ratesFiled(
  fyo: Fyo,
  from: string,
  to: string,
  /** Only of these documents; else of all. */
  refs?: DocRef[]
) {
  const { all } = await filedReturns(fyo);
  const its = all.filter((x) => x.from <= to && x.to >= from);
  const books = its.length ? await rateBooks(fyo) : null;
  return books
    ? ratesOnRecord(fyo, its, books, await vndRateMoments(fyo, refs))
    : new Map<string, { period: string; rate: string }>();
}

/** Issue 470: Month end, by the returns recorded up to the end of it. */
export async function ratesAfterReturn(fyo: Fyo, toDate: string) {
  const { all } = await filedReturns(fyo);
  const its = all.filter((x) => x.from <= toDate);
  const books = its.length ? await rateBooks(fyo) : null;
  if (!books) return [];
  const moments = await vndRateMoments(fyo);
  const said = its.map(async (one) =>
    ratesAtMonthEnd(
      one.period,
      await ratesChanged(
        fyo,
        one,
        books,
        ratesHad(all, one),
        ratesOnBoxes(all, one),
        moments
      )
    )
  );
  return (await Promise.all(said)).flat();
}

/**
 * Issue 470: of a recorded return, the journal entries that the owner is asked
 * about, and those answered for.
 */
export async function entriesOnRecord(
  fyo: Fyo,
  all: FiledReturn[],
  one: FiledReturn
) {
  const books = await rateBooks(fyo);
  if (!books) return [];
  const moments = await vndRateMoments(fyo);
  const had = ratesHad(all, one);
  const boxes = ratesOnBoxes(all, one);
  const changes = await ratesChanged(fyo, one, books, had, boxes, moments);
  return entryStates(one, all, changes);
}

/** The VAT accounts by which a changed rate is seen; null: books in đồng. */
async function rateBooks(fyo: Fyo) {
  if (companyCurrency(fyo) === 'VND') return null;
  const out = await getAccountByCode(fyo, OUTPUT_VAT_ACCOUNT);
  const inp = await getAccountByCode(fyo, INPUT_VAT_ACCOUNT);
  if (!out || !inp) return null;
  const output = await outputVatAccounts(fyo, out.name);
  const inputs = await inputVatAccounts(fyo, inp.name);
  const held = heldBesides(await heldTaxRows(fyo), [...output, ...inputs]);
  const isOut = (r: HeldTaxRow) => output.includes(r.releasedTo);
  return {
    output: [...output, ...held.filter(isOut).map((r) => r.holding)],
    inputs: [...inputs, ...held.filter((r) => !isOut(r)).map((r) => r.holding)],
    foreign: true,
  };
}

/** The return was filed with what an earlier version showed: that is why. */
const isFiledAsBefore = (i: Record<string, unknown>) =>
  (i.recorded as RecordedBeside | undefined)?.as === 'before';

/** What a recorded return says of its figures, unless a notice explains them. */
export async function differsOf(
  ctx: ToolContext,
  filed: FiledReturns,
  record: FiledReturn
): Promise<{ message: string }[]> {
  const isForeign = companyCurrency(ctx.fyo) !== 'VND';
  if (!isForeign && !filedDifference(record.last)) return [];
  try {
    const { issues } = (await getVatReturnTool.run(readingWith(ctx, filed), {
      period: record.period,
    })) as {
      issues: {
        code: string;
        message: string;
        periods?: { notNamed?: unknown }[];
        say?: Said[];
      }[];
    };
    // Issue 454: beside it, what of it is left with all that came since.
    return [
      ...issues.filter(
        (i) =>
          i.code === 'FILED_DIFFERS' ||
          (i.code === 'FILED_LATER' && i.periods?.some((x) => x.notNamed))
      ),
      // Issue 470: where to look, as its page has the documents.
      ...issues
        .filter((i) => i.code === 'VND_RATE_CHANGED')
        .flatMap((i) => ratesInCalendar(record.period, i)),
    ];
  } catch (e) {
    if (e instanceof AgentToolError) return differsIssue(record);
    throw e;
  }
}

interface Was22Issue {
  code: string;
  before: string;
  now: string;
  reasons: { why: string; amount: string }[];
  recorded?: RecordedBeside;
}

/**
 * Recorded returns one after the other, up to `last`, carry each other's [43].
 * Where the first of them was filed with the [22] that an earlier version
 * showed, all of them have that: it is named, with the reason, as the one to
 * put right first. Null: it wasn't.
 */
export async function filedWithOlder22(
  ctx: ToolContext,
  filed: FiledReturns,
  last: FiledReturn
) {
  let first = last;
  for (
    let its: FiledReturn | undefined = last;
    its;
    its = filed.all.find((x) => x.to === dayBefore(first.from))
  )
    first = its;
  const { period, from: its } = first;
  const untils = await Promise.all(
    [
      VAT_CARRIED_RULES,
      VAT_ON_1331_RULES,
      VAT_WAITS_RULES,
      VAT_UNPAID_RULES,
    ].map((rules) => shownBeforeUntil(ctx.fyo, period.includes('Q'), rules))
  );
  if (!untils.some((until) => until && its < until)) return null;
  let issues: Was22Issue[];
  try {
    ({ issues } = (await getVatReturnTool.run(readingWith(ctx, filed), {
      period,
    })) as { issues: Was22Issue[] });
  } catch (e) {
    if (e instanceof AgentToolError) return null;
    throw e;
  }
  const was = issues.find(
    (i) =>
      (WAS_IN_22.has(i.code) || i.code === 'UNPAID_VAT_NOT_IN_22') &&
      i.recorded?.as === 'before'
  );
  if (!was) return null;
  const { before, now, reasons } = was;
  return {
    code: 'FILED_WITH_OLDER_22',
    period,
    before,
    now,
    reasons,
    message: `The difference between the filed returns and the books begins with the return for ${period}: it was filed with ${before} in [22], as earlier versions of Pacioli showed it, and it is ${now} now. ${reasons
      .map((r) => was22Why(r.why, r.amount))
      .join(
        ' '
      )} Look at the return for ${period} first, and ask the accountant whether it needs a supplementary return. The [22] of a later return stays [43] of the return before it, as first filed.`,
  };
}

/** Issue 435: each period's own return, with unpaid VAT only named. */
function shownBefore(
  ctx: ToolContext,
  filed: FiledReturns,
  updated: Date | null
) {
  const read = readOf(callerOf(ctx));
  if (read.asBefore) return read.asBefore;
  // A return recorded since the update gave no earlier version its [22].
  const known = ({ rows: [{ snapshot }] }: FiledReturn) =>
    !updated || !snapshot || new Date(snapshot.at) < updated;
  const inner = readingWith(ctx, { ...filed, all: filed.all.filter(known) });
  readOf(inner).unpaidIsNamed = true;
  const each = new Map<string, Promise<OwnLines | null>>();
  const linesOf = async (period: string): Promise<OwnLines | null> => {
    try {
      const { indicators, issues } = (await getVatReturnTool.run(inner, {
        period,
      })) as ReturnRead & { issues: { code: string; amount?: unknown }[] };
      const of = (id: string) => u(indicators.find((x) => x.id === id)?.value);
      const low = issues.find((x) => x.code === 'UNPAID_VAT_IN_22')?.amount;
      return { net: of('25') - of('35') - of('37') + of('38'), low: u(low) };
    } catch (e) {
      if (e instanceof AgentToolError) return null;
      throw e;
    }
  };
  read.asBefore = (period) => {
    const its = each.get(period) ?? linesOf(period);
    each.set(period, its);
    return its;
  };
  return read.asBefore;
}

interface OwnVatPaid {
  payments: { date: string; amount: Units }[];
  corrections: { date: string; amount: Units }[];
}

/** As the tax calendar reads them: one reader for both (vatEntries.ts). */
async function ownVatPaid(
  fyo: Fyo,
  books: { output: string[]; inputs: string[] },
  parts: { own: TaxPart[]; theirs: TaxPart[] },
  documents: ReturnType<typeof contractorDocuments>
): Promise<OwnVatPaid> {
  const today = companyTodaySync(fyo);
  const entries = await vatEntriesOf(
    await ledgerDocs(fyo, books.output, VAT_RETURN_FORM_FROM, today),
    {
      out: books.output,
      inputs: books.inputs,
      parts,
      isFct: async (doc) => (await documents.of(doc)) !== null,
      isHeld: async (doc) =>
        doc.schemaName === ModelNameEnum.JournalEntry &&
        (await heldTaxLines(fyo, doc.name, books.output)),
      // What differs in the cash accounts is the calendar's to say.
      payPart: payPartWith(await cashSetsOf(fyo, today), []),
    }
  );
  const of = (what: 'pay' | 'correction') =>
    entries
      .map((e) => ({ date: e.doc.date, amount: e.own[what] }))
      .filter((x) => x.amount > ZERO);
  return { payments: of('pay'), corrections: of('correction') };
}

/** A car's part of a period's [37], by the owner's answers (issue 381). */
const carIn37 = (
  answers: Awaited<ReturnType<typeof carLimitAnswers>>,
  period: string
): Units =>
  [...answers.values()]
    .flatMap((a) => a.counts)
    .filter((c) => c.line === '37' && (c.enteredIn ?? c.period) === period)
    .reduce((n, c) => n + u(c.amount), ZERO);

/** What each period's return has to pay, below zero to carry forward. */
function periodToPay(
  ctx: ToolContext,
  answers: Awaited<ReturnType<typeof carLimitAnswers>>
) {
  const read = readOf(ctx).toPay;
  return (period: string) => {
    const known = read.get(period);
    if (known) return known;
    const now = (async () => {
      let lines: { id: string; value: unknown }[];
      let issues: { code: string; amount?: unknown }[];
      // What the owner stated is on no account, so it isn't unpaid there (issue
      // 455): the same as without it.
      try {
        ({ indicators: lines, issues } = (await bareNow(ctx, period)) as {
          indicators: typeof lines;
          issues: typeof issues;
        });
      } catch (e) {
        // Another method then, or a rate that is missing: it can't be told.
        if (e instanceof AgentToolError) return null;
        throw e;
      }
      const of = (id: string) => u(lines.find((x) => x.id === id)?.value);
      // [37] isn't in the books: what the owner's answers say belongs there.
      const in37 = carIn37(answers, period);
      // Its [22] can be too low by older VAT that was still unpaid: that isn't
      // this period's tax, and would count as unpaid twice.
      const older = u(
        issues.find((x) => x.code === 'UNPAID_VAT_IN_22')?.amount
      );
      return of('40') - of('41') + in37 - older;
    })();
    read.set(period, now);
    return now;
  };
}

/**
 * Issue 381: what is unpaid of a period's [40] on a day. The periods before it
 * are paid first, back to the form's first month. It reads their returns, and
 * a return reads only earlier ones; nothing of the tax calendar.
 */
function unpaidVat(
  ctx: ToolContext,
  answers: Awaited<ReturnType<typeof carLimitAnswers>>,
  books: {
    output: string[];
    inputs: string[];
    held: HeldTaxRow[];
    fctParties: Set<string>;
    /** Of the payments, what is VAT withheld for foreign contractors. */
    theirs: { name: string; amount: Units }[];
  }
) {
  const { fyo } = ctx;
  const toPay = periodToPay(ctx, answers);
  return async (period: string, day: string): Promise<Units | null> => {
    const due = await toPay(period);
    if (due === null || due <= ZERO) return due === null ? null : ZERO;
    const { stretches } = await savedFiling(fyo);
    const name = (p: { from: string; months: number }) =>
      p.months === 1
        ? p.from
        : `${p.from.slice(0, 4)}-Q${Math.ceil(Number(p.from.slice(5)) / 3)}`;
    const periods = filingPeriods(
      stretches,
      VAT_RETURN_FORM_FROM.slice(0, 7),
      vatPeriod(period).toDate.slice(0, 7)
    ).map(name);
    if (periods[periods.length - 1] !== period) return null;
    const { settlementsLeftOut } = await ledgerTie(
      fyo,
      books.output,
      books.inputs,
      VAT_RETURN_FORM_FROM,
      day,
      { output: ZERO, input: ZERO },
      books.fctParties,
      null,
      books.held
    );
    const paid = settlementsLeftOut
      .filter((x) => x.kind === 'payment')
      .reduce((n, x) => {
        const theirs = books.theirs.find((t) => t.name === x.name);
        return n - u(x.outputVat) + u(x.inputVat) - (theirs?.amount ?? ZERO);
      }, ZERO);
    // Issue 403: VAT paid at customs is on 1331 and on no return, so in the
    // books it covers the tax as a payment does. Taken back in a later period,
    // it lowers that one's credit, and this one's tax stays covered.
    const { toDate } = vatPeriod(period);
    const imports = await importVatOf(fyo, day);
    const covered = (imports?.booked ?? [])
      .filter(
        (x) =>
          x.date >= VAT_RETURN_FORM_FROM &&
          (x.amount > ZERO || x.date <= toDate)
      )
      .reduce((n, x) => n + x.amount, paid);
    if (covered <= ZERO) return due;
    const opening =
      (await inputVatBefore(
        fyo,
        books.inputs,
        books.held,
        VAT_RETURN_FORM_FROM
      )) + (await balanceBefore(fyo, books.output, VAT_RETURN_FORM_FROM));
    const all: PeriodVat[] = [{ key: '', amount: -opening }];
    for (const key of periods) {
      const amount = await toPay(key);
      if (amount === null) return null;
      all.push({ key, amount });
    }
    return stillUnpaid(all, covered).get(period) ?? null;
  };
}

/** The filing periods from the form's first month to a day, by their names. */
function periodsBefore(day: string, startOf: (date: string) => string) {
  const from: string[] = [];
  for (let d = VAT_RETURN_FORM_FROM; d < day; d = addDays(d, 28)) {
    const start = startOf(d);
    if (start >= VAT_RETURN_FORM_FROM && start < day && !from.includes(start))
      from.push(start);
  }
  return from.map((x, k) => {
    const to = dayBefore(from[k + 1] ?? day);
    return { key: periodKey(x, to), from: x, to };
  });
}

/** "2026-08", or "2026-Q3" where the period is longer than a month. */
const periodKey = (from: string, to: string) =>
  to.slice(0, 7) === from.slice(0, 7)
    ? from.slice(0, 7)
    : `${from.slice(0, 4)}-Q${Math.ceil(Number(from.slice(5, 7)) / 3)}`;

/** What an entry on 1331 says of whose VAT it is (FCT_VAT_NOT_ON_1331). */
const NAMES_NOBODY = ' without naming a contractor or a bill';
const LINKED_ELSEWHERE = ', but its link names another document';

/** `seen` (issue 381): the bills with cars, for the owner's answer. */
export const getVatReturnTool: ReadTool & {
  run(
    ctx: ToolContext,
    input: VatReturnArgs,
    seen?: (cars: PeriodCars) => void
  ): Promise<unknown>;
} = {
  name: 'get_vat_return',
  kind: 'read',
  description:
    "Vietnam (#109, preview): the VAT return 01/GTGT (deduction method, Circular 89/2026/TT-BTC form, periods from 2026-07) for a month (\"YYYY-MM\") or a quarter (\"YYYY-Qn\"), read-only, from the VAT lists (get_vat_invoice_list) and the ledger. Refused (VAT_RETURN_NOT_BY_DEDUCTION) when a micro-enterprise is in tax group 1 or 2 all period: it pays VAT as a % of revenue and files 04/GTGT; and for a household business or an individual landlord (details.organizationType), who never use the deduction method; and for another company on the direct method all period (details.vatMethod). Refused too (BUSINESS_RULE_VIOLATION, details.reason VAT_RETURN_TWO_TAXPAYERS) when a household or a landlord became a company inside the period: two taxpayers declare it (`daysBefore`, `daysFrom`), and Pacioli gives no figures. Tell the owner its message; both declarations are due, so never tell them that one is enough, and never work out a part yourself. `day` is when the type was changed in Settings, not the certificate's: ask the owner for the day on the registration certificate, which counts. Bills dated between the two have their VAT in the cost though they are the company's: that is for the accountant. When only part of the period is in group 1 or 2, the return is given and `percentOfRevenueDays` names those days: the figures include them, so say so and send the owner to an accountant. `ownDeclaration`: `days` as a household business or a landlord in a period that began as a company, `purchases` of such days, or later returns of them, that aren't in [23], `sales` without VAT that are in no line, and `salesWithVat` that still are in the lines, as 33311 has them, so ask the accountant before filing (each { invoices: all of them, count, net, vat }; the message names the first 20). `purchasesIn22` { invoices, count, vat }, `purchasesWithVat` and `purchasesBack`: purchases of such days whose VAT v0.4.44 or earlier posted to 1331, so it is still in [22] from the books (`vat` at most, as an entry may have taken some off), or in [23] to [25] (`purchasesBack`: what went back, below zero); no figure is changed for it. For the first, ask the owner or the accountant whether this is the company's first return, and pass carriedForwardIn: \"0\" for that one; for each later one ask for [43] of the return before, as first filed, never taken from this tool; for the other two, the owner asks the accountant before filing, and nothing is booked for it before. Tell the owner its message. `directMethodDays` names a company's days on the direct method in the same way. `vatMethodNotSaved`: the owner hasn't saved the VAT method, so the return is made as if the company deducts VAT: ask them once, as its message says; no figure changes. `salesAcross` (issue 258): sales `invoicedLater` (delivered in this period and invoiced after it: their VAT is on the later return) or `deliveredEarlier` (invoiced in it and delivered before: their VAT is on this one), with count, VAT and names, and goods `notInvoiced`; the accountant says on which one return the VAT belongs, so tell the owner its message before they file; no figure changes. `boughtBefore` (issue 450): bills for goods that came before `since`, the first day on the deduction method, whose VAT by our reading can't be deducted: `here` on this return, `still` billed earlier, with what [22] can have of their VAT, `maybe` where the books don't say when it came; tell the owner its message before they file, no figure changes. `indicators` by the form's numbers, each with its Vietnamese label and value: [21] nothing bought or sold; [22] carried forward in (carriedForwardIn, else the ledger: 1331, 1332 and held input VAT less the company’s own part of 33311 the day before, without foreign contractors’ VAT that no return deducts, with what one deducts and nobody booked on 1331, less a refund booked in the period; when more than zero); [23]/[24] purchases and their VAT (every purchase invoice; the VAT is what was posted to 1331 or 1332, and what a bill holds until it is paid, such as on 1388, in the bill's month: issue 291); `vatInCost` { invoices, net, vat, message }: purchases dated on a day the company couldn't deduct, whose VAT is in their cost, also VAT that a deducting company would hold until payment: in [23] without the VAT, not in [24]; [25] deductible = [24] (the books carry input VAT on 1331 and 1332 only when deducted); [26] KCT sales; [29] 0%; [30]/[31] 5%; [32]/[33] 10% and 8% (8% with its reduced tax: the form has no 8% line; basis \"secondary\", parts apart in `reducedRate`); [32a] KKKNT; [27], [28], [34], [35], [36] by the printed formulas; [37], [38], [39a], [40b], [42] as stated, else 0; [40a]/[40] payable or [41]/[43] to carry forward. `notByBank` (issue 293) names purchases of 5 million đồng or more, VAT included, not paid by bank, and changes no figure: `off` { rows, total } VAT that may not be deductible, `back` VAT that can be deducted again, `toCheck` what the books can't tell, never added up, `namesNoBill` cash to such a supplier that names no bill (`unclear`: from an account that doesn't say cash or bank), and, in the running period only, `inTime` { rows, late, soon, total, payBy } the unpaid bills a bank payment still saves: past due in the period (pay by its last day) or due soon (pay by the due date), each with `payBy`, the `drafts` that pay it (`amount`, `date`; `part`: less than is open; `late`: dated after `payBy`; `posted`: a payment posted with a later date, so don't pay it again), `drafted` when bank payments entered already pay all of it in time, and `maybePaid` when the supplier was paid for no bill, so check that before anything is paid twice; remind the Human of these before `payBy`; `answered` the bills that go by an answer a person or a Delegate gave on the return's page (due by contract, or how a payment was made), with who gave it, wherever that changes a list; about `restInCash`: cash on no list, because the bills in `settled` were set off or paid by a third party before it, and less than 5 million was left to pay (the answer that allows it stands right before it). No agent tool gives one, so ask the Human to answer there, but not about a row `withCash` (an entry partly in cash: it has to be split first); give the Human the list and its `note`. `notFilled` names what the books don't tell ([23a]/[24a] imports, when no customs declaration is entered; [32b], [34a], and any of [37]/[38]/[39a]/[40b] not stated). `namedFor` (issue 455), only where a notice names something for [37] or [38] that isn't stated: by line the `amounts` with their period, none of them in any figure here, so [40], [41] and [43] are without them; `undecided`: something for the line has no amount yet, `issues` say what. Tell the owner, who shows it to the accountant and states the whole line on the VAT return page; `statePage`, once the period is over, opens it with the amounts filled in that no one stated yet, and saves nothing; it is a path, to put after the address where the owner opens Pacioli: give it unchanged, never build one. With `since` it is there too, to look at the line again. No tool states them. `stateAs` is the input for a “what if” in one call: the page and the tax calendar don’t have such a figure. Never add or subtract it yourself. `choices.adjustmentDown` ([37]) and `choices.adjustmentUp` ([38]), only where the owner stated the line: `from` saved (in the figures here, on the page and in the calendar; `savedOn`, `by`, `reason`, `namedThen`, `namedNow`), argument (this call gave another one; `saved` is the owner’s), none (`unchecked`: today’s approver key can’t check it, so no figure has it; the owner states it again), or beforeFiled (history: only the filed record counts). A saved figure is the whole line, a car’s part in it: never add a named amount or anything else to it, and don’t pass it on again. Give the owner its `says`. `since`: what is named otherwise than when they stated it, by period (`more`, `new`, `less`, `gone`): for the owner to look at again on the page, never to work out a new figure from. `ledger` ties [28] to 33311 and [24] to 1331 over the period, leaving out entries that only settle VAT (offset with 1331, payment from bank or cash; listed) and naming each other entry as a difference (`ties` false). `fctContractors` (agent r186, optional, as get_fct_return’s `contractors`): their VAT withheld goes into [23] (get_fct_return’s (7)) and [24]/[25] ((9)) in the month withheld, `ofWhichFct` on those lines and `fctInput` (basis \"secondary\": Circular 89/2026’s notes on it are unread; deductible with the payment voucher), and their entries’ 33311 is left out of the [28] tie (`ledger.fct`); `fctInput.taxDays` (issue 226) says when that VAT was paid to the State: `unpaid`, on this return without a payment in the books, with the figures `without` it; `later`, on this return and paid after its period; `earlier`, on an earlier return and paid in this period: ask whether that return was filed with it, and never add it here yourself; tell the owner its message, no figure changes; not given in books kept in another currency; FCT_VAT_NOT_ON_1331 when what is on 1331 for it isn’t that VAT, by their entries and by `entries` of their own linked to the payment or the bill (JOURNAL_RECIPES section 7b), or when `against33311` names one that credits 33311, which is wrong; more means booked twice; `maybe` names an entry without a link that has the amount withheld: it may be the deduction, so ask before you book another, or with `twice` the same VAT booked again (`linked`: its link names another document; together they can be more than what isn’t booked, so not all are it); `notCounted` names linked ones with money, another tax or another party on them, so check these before you book another, FCT_UNDECIDED for a contractor not yet decided. An import with its customs declaration and payment slip entered (issue 403) is on the return: [23a]/[24a] are then lines, inside [23]/[24], in the period of the slip or, if later, the declaration; `ledger.importsApart` is such VAT booked in one period and on the return of another, no difference. What of it is on no return yet, `issues` names by `declarations`, each amount once: IMPORT_WAITS_FOR_ENTRY (no entry has it on 1331), IMPORT_WAITS_FOR_SLIP (not paid yet), IMPORT_RETURN_NOT_RECORDED (the owner records what they filed for `period`), IMPORT_VAT_LEFT_OUT (what no filed return has yet: for the accountant, [38]), IMPORT_VAT_WHICH_RETURN (only the owner can say which slips the return for `period` had: never pick them yourself), IMPORT_VAT_NOT_SAID (its record has no [24a]: the owner corrects it). IMPORT_BILL_CANCELLED: a declaration names a cancelled bill, so [23] can have the goods twice. IMPORT_NOT_APPROVED: papers in the file that no person approved as they are, on no return: draft them again. IMPORT_NOT_CHECKED: papers on this return whose approval can’t be checked any more, as the approver key was replaced since: the owner compares them with the customs papers before filing. IMPORT_DEDUCTED_IN_FULL: [25] has all of it: ask the owner whether a part can’t be deducted (a passenger car over 1.6 billion, goods for sales without VAT), then the accountant takes that off. Never add these by hand to [24] or [24a]. VAT paid at customs without a declaration entered is on no bill, so on no line, and only for it are the next codes: with `asks43`, the amount depends on [43] of the return filed for the period before: ask for it, also when it is 0 (it is 0 if they never filed one), pass it as carriedForwardIn, and never work an amount out yourself. IMPORT_VAT_NOT_ON_RETURN gives the `amount` the accountant adds by hand to [24], [24a] and, what of it can be deducted, [25], and what customs isn’t paid for yet (`unpaid`, not to be added); IMPORT_VAT_IN_22: [22] from the books has such VAT though no earlier return did, and, once [43] is given, what no return filed has, neither in [24] nor in [22] (`amount`), which the accountant puts in [38] (`in38AtMost`: a filed return without a record may have it, so ask first); with `cannotTell`, a period whose return can’t be worked out, it has no amounts: don’t work one out; IMPORT_VAT_ON_SUPPLIER, posted bills that have it in what the supplier is owed (`documents`). Tell the Human the messages. The owner records on the VAT return page what was filed (`filed`; no tool does it): then [22] is [43] of the return recorded for the period before, and nothing asks for it. FILED_LATER: what no filed return has of an earlier period, `favour` for [38] of this return, `against` for a supplementary return or [37] soon; with `recordedAfter`, ask the owner first whether that period’s own return had it; with `filedHigher`, whether what a filed return has more on that line than Pacioli named was for it, as filed again it counts twice; `waiting` is not for [38] yet: the owner first says on the VAT return page what a filed [37] or [38] was for, which you cannot do for them; `lateDocuments`: what is left of each document, and which return counts it; `notNamed` of a period (issue 454): `difference`, by how much its first return was off already and the last one still is, above zero too much VAT filed, for a reason Pacioli doesn’t know, so it is in no other amount here, and `left`, with all that is named here: above zero so much less is to pay for the period than was filed (none where a supplementary return changed [43], or beside `beforeChange`: then don’t add the amounts up yourself); `others`: a later [37] or [38] for something that isn’t in Pacioli, so it can be settled already: ask before anything is filed again. Tell the owner both, and put neither on a return before the accountant has seen it; FILED_HIGHER: [37] or [38] of the last filed return, or of one that a supplementary return changed, is higher than what Pacioli named for it: ask the owner what it was for, and put it in no return by yourself; `gone`: it can have had this, which is on another return or cancelled since; FILED_DIFFERS: a filed figure that nothing here explains, such as a typing mistake; FILED_RETURN_MISSING, FILED_RECORD_LEFT_OUT: ask the owner to record that return; FILED_43_NOT_USED, FILED_22_NOT_BOOKS and FILED_SUPPLEMENTARY say where [22] is from. `issues`: sales with no VAT category (left out of every line); and, by document, the invoices whose tax template puts them on the wrong lines or on none (issue 261; the figures aren’t changed, so tell the owner): BILLS_ON_SALES_VAT (VAT on 33311: too much in [23], none in [24]), BILLS_ON_UNKNOWN_ACCOUNT (issue 419: tax on an account that may be for VAT though its number doesn’t say so: in [23], not in [24]; ask the accountant whether it is VAT), BILLS_OWE_UNKNOWN_VAT (the same for tax the company owes itself: not in [24] or [28], and in [23] only as far as the supplier is paid it), BILLS_VAT_HELD (held until paid, such as on 1388: counted, but it may be held for another reason), BILLS_OWE_VAT (VAT the company owes itself, such as on a service from abroad: in [24], not in [28], deductible only once declared and paid; `vat` is the part this return deducts; it takes the place of LEDGER_DIFFERS when it is all of the difference, and `ledger.ties` stays false), BILLS_MAY_OWE_VAT (issue 423: tax on `account`, one without a number, that the supplier isn’t paid: VAT the company owes itself, or tax it withholds; only the accountant can say which), SALES_ON_PURCHASE_VAT and SALES_ON_PURCHASE_VAT_COUNTED (on 1331), SALES_ON_OWN_TEMPLATE and SALES_ON_UNKNOWN_TEMPLATE (in no line; don’t cancel a sale that is right in the books), SALES_ON_UNKNOWN_ACCOUNT (`net` and a `charge` on `account`, of which nobody but the accountant can tell how much is VAT, but for `known` on `vatAccount`; in no line, so never add it to the VAT), SALES_ON_OWN_CUT_TEMPLATE (issue 258: the company’s own 8% template after `through`, the rate’s last day; in no line; the VAT may be too low, so ask the accountant), SALES_WITH_CHARGE (`net` and a `charge` that isn’t VAT, in no line; never add the charge to the VAT), SALES_BESIDE_HELD_VAT (the same, on an account where the company also holds VAT: nobody but the accountant can tell whether the `charge` is VAT, so don’t add it either). CONTRACTOR_BILL_VAT (issue 298): bills of the contractors in use, that is those you name and every party marked `foreignContractor`, whose own VAT isn’t in [24], as the VAT withheld for them is what can be deducted; VAT on imports (33312) stays in. Their bills aren’t in `notByBank`’s `off`, `back` or `toCheck` either, but for one whose own period’s return was due before they were named: it stays in `off` or `toCheck` with `deductedIn`, that period. If the return for it is corrected and leaves the VAT out, the VAT doesn’t come off here as well. Ask the owner whether it is being corrected before you take that VAT off. `notes`: debit notes; `earlier.lines`: what earlier versions showed, for a period that began before this file was updated, so ask the owner what they filed. CONTRACTOR_VAT_INVOICE: the same, but the bill has the series and number of a Vietnamese VAT invoice (the kind digit in front, if any, 1 or 8): for one bill either they charge the VAT or the company withholds it, so ask the accountant before the return is filed. Setting `vatGroup` to `notSubject` counts the VAT on all of that contractor’s bills, so one who really has both kinds is entered as two suppliers. CONTRACTOR_OWN_VAT: the same for a contractor for whom no VAT is withheld: it stays in [24], and needs their Vietnamese VAT invoice. CONTRACTOR_NOT_NAMED: bills of parties marked `foreignContractor` while none is chosen for this return, so their VAT is in [24]; `vat` is what is left after debit notes of the same period. `contractorChanges`: the contractors saved by the owner, or their terms (also whether goods and services are priced separately), changed after this return’s last day to file (`day`; a public holiday doesn’t move it here): `added`, `takenOff`, `otherTerms`, and the `lines` with the contractors of that day (`before`) and now. Ask the owner what they filed. A change between the filing and that day isn’t seen, nor one made outside Pacioli, and with fctContractors passed nothing is compared. CONTRACTOR_VAT_IN_22: [22] from the books can still hold such VAT from bills of before July 2026, up to `vat`. SALES_VAT_NOT_IN_22 (issue 427): [22] from the books doesn't count the tax that stood on `account`, such as 33311-01, before the period; it can be too high by up to `vat`. SALES_VAT_NOT_IN_FILED { account, period, vat }: [22] is the [43] of the return recorded for `period`, which may be without that VAT: ask. [22] from the books (issue 391) names what it did: CONTRACTOR_VAT_ADDED_TO_22 { amount, contractors }: VAT withheld for contractors, by `months`, that wasn't on 1331 when the period began and that is added, which is right only if the returns of those months were filed with it in [24]: ask the owner, and if one wasn’t, pass [43] of the return for the period just before this one, as first filed, as carriedForwardIn. CONTRACTOR_VAT_NOT_IN_22: the same, withheld before `from`, not added; with `afterMethod` it was withheld before the company changed its VAT method, so it belongs in cost: ask the accountant. VAT_OFF_1331_IN_PERIOD { entries, amount, ownRefund, takenOff22, beyond22 }: a refund booked in the period, which an earlier return asked for, is off [22], but for as much as this return’s own [42] (refundRequested); with `asks42`, ask the owner whether this return itself asks for it, and if so pass refundRequested. `beyond22`: more than [22] has, so an earlier return may need a correction. CONTRACTOR_VAT_ENTRY_UNNAMED: `entries` took VAT off 1331 (`on`: put it on) and don’t say whose; `countedAs` says what they count as, so ask the owner whose VAT it was. UNPAID_VAT_IN_22 { amount }: VAT of an earlier period was unpaid when this one began, though a later one ended in credit, so [22] can be too low by up to `amount`: ask for [43] of the return for the period just before this one, as first filed, and pass it as carriedForwardIn. With `period` and `by`, an earlier version showed that period’s [22] too low by `by`: the owner records the return filed just before this one. UNPAID_VAT_NOT_IN_22 { amount, before, now } (issue 435): the same VAT where the returns prove the whole credit, so it is in [22] already (`before`: without it): never add it again; ask whether a return was filed with a lower [22], which the accountant looks at, and whether the VAT was paid, as the books have no payment. VAT_REFUND_NOT_BOOKED: from 300 million đồng in [22]: ask the owner whether a refund was asked for on an earlier return and isn’t booked on 1331 yet, as it is still in the figure. VAT_ON_1331_WAS_IN_22 { before, now }, only for a period that began before this file got these rules: ask the owner what they filed. `contractorVatNotDeducted` on [22] is how much of 1331 no return deducts. VAT withheld for foreign contractors and still on 33311 isn’t taken off [22] from the books (issue 390): `contractorVatLeftOut` on [22] is how much that is. CONTRACTOR_TAX_WAS_IN_22 { before, now }, only for a period that began before this file got that correction: earlier versions took it off (`now` is higher), or counted VAT paid for contractors, beyond what was withheld by then, as the company’s own (`now` is lower), so ask the owner what they filed. CONTRACTOR_TAX_PAYMENT_UNNAMED { entries, amount }: `entries` took VAT off 33311 and name no contractor (no payable line with them, no link to the voucher); by what was due, `amount` counts as contractors’ VAT. Ask the owner what the tax payment slip says; if it was the company’s own VAT, [22] is too low by up to `amount`: ask for [43] of the return for the period just before this one, as first filed, and pass it as carriedForwardIn. Never cancel the entries for this. BILLS_PRICE_ANEW (issue 423), only for a period that began before this file got that correction: bills with tax that the supplier isn’t paid, for which earlier versions showed [23] too low by `net` (`notes`: too high); the tax doesn’t change, so nothing is filed again before the accountant has said so. SALES_BESIDE_CHARGE (issue 299), only for a period that began before this file got that correction: sales whose lines earlier versions gave another value or VAT, with `netBefore`, `vatBefore`, `net` and `vat` of their lines in this return (`linesOnly`: the totals are the same, on other lines); ask the owner what they filed. `changes` (issues 289 and 291), only for a period that began before this file was updated from version 0.4.42 or earlier, when it differs from what that version showed: the `lines` before and now, the `causes` with their documents, `effect` (tooLittle, tooMuch, tooMuchSales, carried, both, selfPaid: VAT the company owes itself, deductible only once declared and paid; `otherChanges` when the period has others beside it; `paidMonthToo` when a sale’s VAT was held, so the month it was paid may need correcting too) and a `message` with what to do; it is never a record of what was filed, so ask the owner what they filed. `ownTemplates`: the sales on the company’s own templates that are on a line, by template, with their documents. `otherAccounts`, on [22] and on `ledger.inputVat`: the accounts besides 1331 that are in the figure (1332, or the one that holds VAT until payment). A sale whose VAT is held until the customer pays (issue 296, such as on 3388) counts in its own month in the same way: `heldOutputAccounts` on [22] and `otherAccounts` on `ledger.outputVat` name that account. `issues` also has EARLIER_PERIOD_CHANGED ([22] from the books can hold VAT that an earlier filed return left out: pass the filed [43] as carriedForwardIn). Passenger cars over 1.6 billion đồng (issue 381): BILLS_CAR_LIMIT names the bills to ask about. Only the owner answers, on the VAT return page; send them there before the return is filed, also when they tell you the answer, that a return is filed or that a refund was asked for. Never suggest an answer, a price, a number of cars or a split. Don't promise that an answer can be changed or taken back: once its period is over, the page first asks whether a filed return has it, and if one has, it can't be lowered or taken back. `carLimit` is there once an answer moves something on this return: by bill, `amount` that can't be deducted, `counts` (the return and the line, [25] or [37]; `late` on a [25]: the filed return doesn’t have it, so only a supplementary one can), `open` what the accountant still has to place, `off25` and `off22` what is off [25] and [22] here (null: Pacioli can't tell); `period` the bill’s return, `here` whether that is this one, `cars` the prices, `filed` whether the bill’s own return was filed when the owner answered; `answeredBy` and `answeredAt`; `askAgain` and `ended` (billGone: the bill is cancelled, takenBack: by the owner): the answer no longer counts; `notes`, debit notes since then { documents, left on each car, back on [25], most it can be }; `entries` that took it off 1331 or 1332, `unclear` ones that may be for it, `toMove` what an entry still has to take off, `tooMuch` what they took beyond the answer. `ofWhich` isn't given: [25] then has the formula \"[24] less carLimit\". CAR_LIMIT_APPLIED: off [25] already, so never in [37] too; `filed: true`: the return was filed with that VAT, so it needs a supplementary return: the owner asks the accountant, never suggest or prepare one. CAR_LIMIT_IN_37: the bill’s return was filed with it, so it normally goes in [37] of this one; Pacioli doesn’t enter it. The owner states the whole figure of [37] as it will be filed on the VAT return page (`stated37`: what counts here, from the page or from this call, or null); never add the amount yourself. CAR_LIMIT_ELSEWHERE: this return was filed with it and stays so. Both have `period`, the return whose [37] it is for, and `entered`: whether the owner said that it is in it. CAR_LIMIT_37_BEFORE: it belonged in an earlier return’s [37]. CAR_LIMIT_IN_22 (`higher`: the other way) and CAR_LIMIT_22_UNKNOWN: what it does to [22] from the books; for the second, ask the owner for [43] of the return for the period just before this one, as first filed, never take it from this tool. CAR_LIMIT_UNDECIDED: no figure moves until the accountant has shared the amount. CAR_LIMIT_ASK_AGAIN { lines }: the bill changed, the answer no longer counts. CAR_LIMIT_NOTE_ASK and CAR_LIMIT_NOTE: a later debit note on such a bill. CAR_LIMIT_ENTRY_UNCLEAR and CAR_LIMIT_ENTRY_TOO_MUCH: an entry for it. `carLimitEntry` is the entry that takes the amount off 1331 or 1332, ready to pass on unchanged to its `tool`: only when the owner asks for it; tell them its `note` first, and a person approves it as always. Each of the issues on wrong lines has `documents`, `vat`, `net` where left out, and `notes: true` for credit or debit notes of another period’s invoices, where the difference is the other way. `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files or submits. Vietnamese TT133 companies only (BUSINESS_RULE_VIOLATION, details.reason VAT_RETURN_NOT_VIETNAM_TT133, otherwise); on foreign-currency books the form reads each invoice in VND (as entered or at its recorded VND rate), ledger ties in the books currency, and [22] defaults to 0 unless carriedForwardIn is stated in VND. Missing document rates: VALIDATION_ERROR, reason VND_RATE_MISSING; record them with set_vnd_rates; changed rates and sources are in vndFrom.documents; a period before 2026-07: BUSINESS_RULE_VIOLATION, details.reason VAT_RETURN_FORM_NOT_VERIFIED. #128 (task fc1): `fctContractors` not passed is the owner’s list saved on the VAT return page (for the period’s year, or the nearest earlier year saved); `choices.fctContractors` says which (argument, saved with savedFor, savedOn and actionId, or none); a saved party since deleted is left out with issue FCT_SAVED_CONTRACTOR_GONE; `fctCandidates` lists the parties marked as foreign contractors, those with VAT withheld on their payable in the period and those in use, with their stored terms (`notDecided` names the missing ones).",
  input: vatReturnInput,
  async run(
    caller: ToolContext,
    args: VatReturnArgs,
    seen?: (cars: PeriodCars) => void
  ) {
    const ctx = oneReading(caller);
    const { fyo } = ctx;
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    const outAccount = await getAccountByCode(fyo, OUTPUT_VAT_ACCOUNT);
    const inAccount = await getAccountByCode(fyo, INPUT_VAT_ACCOUNT);
    if (country !== 'Vietnam' || !outAccount || !inAccount)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The VAT return 01/GTGT is for a Vietnamese company whose chart has 1331 and 33311 (Circular 133 or Circular 99); this company is in ${
          country ?? 'an unknown country'
        }${outAccount && inAccount ? '' : ' without those accounts'}.${
          country === 'Vietnam' ? ` ${OWNER_GIVES_NUMBER}` : ''
        }`,
        {
          field: 'period',
          reason: 'VAT_RETURN_NOT_VIETNAM_TT133',
          // Issue 419: the page then has the owner's way to give them.
          ...(country === 'Vietnam' ? { numbersMissing: true } : {}),
          preview: VAT_RETURN_PREVIEW_NOTE,
        }
      );
    const currency = companyCurrency(fyo);
    const foreignBooks = currency !== 'VND';
    const p = vatPeriod(args.period);
    if (p.fromDate < VAT_RETURN_FORM_FROM)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${args.period} is before 2026-07: its return uses the forms in force before Circular 89/2026 (Art. 100.1), which Pacioli has not checked against their text, so it gives no return for it. Periods from 2026-07 use the Circular 89/2026 form.`,
        {
          field: 'period',
          reason: 'VAT_RETURN_FORM_NOT_VERIFIED',
          preview: VAT_RETURN_PREVIEW_NOTE,
        }
      );
    const percent = await daysNotByDeduction(fyo, p.fromDate, p.toDate);
    if (percent.became) throw twoTaxpayers(args.period, percent.became);
    if (percent.whole) {
      const last = percent.whole[percent.whole.length - 1];
      const groups = percent.spans.map((s) => s.group);
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        percent.direct.length && !percent.spans.length && !last.type
          ? `In ${args.period} this company is on the direct VAT method, as its owner saved it in Settings, so 01/GTGT, the deduction method's return, isn't its return and none was worked out. Its form is 04/GTGT (the name is for an accountant to confirm), which Pacioli doesn't prepare yet.`
          : last.type
          ? `${
              last.type === 'household'
                ? 'A household business'
                : 'An individual landlord'
            } pays VAT as a % of revenue and can't use the deduction method (Law 48/2024, Art. 11 and 12), so 01/GTGT, that method's return, isn't its return and none was worked out. ${
              last.type === 'household'
                ? 'Its form is 01/CNKD (the name is for an accountant to confirm)'
                : 'Its form for rent is 01/BĐS (the name is for an accountant to confirm)'
            }.`
          : `In ${
              args.period
            } this micro-enterprise is in tax group ${groups.join(
              ' then '
            )}, which pays VAT as a % of revenue (Circular 58/2026 Art. 4), so 01/GTGT, the deduction method's return, isn't its return and none was worked out. Its form is 04/GTGT (the name is for an accountant to confirm), which Pacioli doesn't prepare yet; the revenue books (S1-DNSN, S2a-DNSN) show its revenue by business line.`,
        {
          field: 'period',
          reason: 'VAT_RETURN_NOT_BY_DEDUCTION',
          ...(last.type
            ? { organizationType: last.type }
            : { group: last.group }),
          ...(percent.spans.length ? { spans: percent.spans } : {}),
          ...(percent.direct.length
            ? { vatMethod: 'direct', directMethodDays: percent.direct }
            : {}),
          preview: VAT_RETURN_PREVIEW_NOTE,
        }
      );
    }
    const st = {
      22: stated('carriedForwardIn', args.carriedForwardIn),
      37: stated('adjustmentDown', args.adjustmentDown),
      38: stated('adjustmentUp', args.adjustmentUp),
      '39a': stated('takenOver', args.takenOver),
      '40b': stated('investmentOffset', args.investmentOffset),
      42: stated('refundRequested', args.refundRequested),
    };
    // Issue 403: [43] of the return filed right before this one, where the
    // owner recorded it. From here on it is as if it was stated.
    const filed = await filedIn(ctx);
    const given22 = st[22];
    const filedBefore =
      filed.all.find((x) => x.to === dayBefore(p.fromDate)) ?? null;
    const ownRecord = filed.all.find((x) => x.period === args.period) ?? null;
    // Issue 455: as the owner stated them on the page; a figure in this call
    // goes before it, for this call only. A filed return has its own.
    const saved = (await statedIn(ctx)).get(args.period);
    const nowNamed =
      saved && !ownRecord ? await namedNow(ctx, args.period) : [];
    const lineFrom = (line: NamedLine) => {
      const isGiven = st[line] !== null;
      const own = statedFor(saved, line);
      if (!saved || (own === null && !saved.unchecked)) return null;
      const on = saved.savedOn ? ` on ${dayOf(saved.savedOn)}` : '';
      const kept = {
        value: own === null ? null : money(own),
        savedOn: saved.savedOn,
        actionId: saved.actionId,
        by: saved.by,
        reason: saved.reason,
        namedThen: saved.namedThen.filter((x) => x.line === line),
        namedNow: nowNamed.filter((x) => x.line === line),
        ...(saved.unchecked
          ? { unchecked: true }
          : {
              since: sinceStated(line, money(own!), saved.namedThen, nowNamed),
            }),
      };
      // Said before the return was recorded: now it has the line as filed.
      if (ownRecord) {
        if (own === null) return null;
        const { savedOn, actionId, by, reason, namedThen } = kept;
        const value = money(own);
        const recorded = money(lineOr0(ownRecord.last, line));
        return {
          ...{ value, savedOn, actionId, by, reason, namedThen },
          from: 'beforeFiled',
          recorded,
          says: `[${line}] is ${recorded} đồng, as on the return that is recorded as filed on ${dayOf(
            ownRecord.last.filedOn
          )}. The owner stated ${value} for it${on}, before the return was recorded.`,
        };
      }
      if (isGiven)
        return {
          value: money(st[line]!),
          from: 'argument',
          saved: kept,
          says: `[${line}] here is ${money(
            st[line]!
          )} đồng as given in this question.${
            own === null
              ? ''
              : ` The VAT return page and the tax calendar have ${money(
                  own
                )}, as the owner stated it${on}.`
          }`,
        };
      st[line] = own;
      return {
        ...kept,
        from: own === null ? 'none' : 'saved',
        says:
          own === null
            ? `What the owner stated for [${line}]${on} can't be checked with today's approver key, so no figure has it. State it again on the VAT return page.`
            : `[${line}] is ${money(
                own
              )} đồng, the whole line, as the owner stated it on the VAT return page${on}.`,
      };
    };
    const [from37, from38] = [lineFrom('37'), lineFrom('38')];
    /**
     * Issue 455: a recorded return has these lines as filed, whether they were
     * stated here before or not. Only its lines show it: a record is compared
     * with the books, and those don't have it.
     */
    const asFiled =
      ownRecord &&
      !readOf(ctx).isByBooks &&
      (await hasOwnLines(ctx, args.period))
        ? {
            // A figure in this call goes before it, as before what is stated.
            v37: st[37] ?? lineOr0(ownRecord.last, '37'),
            v38: st[38] ?? lineOr0(ownRecord.last, '38'),
            v40b: st['40b'] ?? lineOr0(ownRecord.last, '40b'),
            v42: st[42] ?? lineOr0(ownRecord.last, '42'),
          }
        : null;
    /** Named otherwise since: the owner looks at it again on the page. */
    const isChanged = [from37, from38].some(
      (x) => x?.from === 'saved' && 'since' in x && !!x.since
    );
    if (filedBefore) st[22] ??= lineOr0(filedBefore.first, '43');
    // Issue 419: from the books it would be wrong here, and nobody would see it.
    const numbers =
      st[22] === null && !foreignBooks ? await vatNumbersGiven(fyo) : null;
    // Issue 427: nor where a return filed before the update may lack VAT that
    // the books have below 33311.
    const isOldBelow =
      st[22] === null &&
      !foreignBooks &&
      !numbers &&
      (await oldBelowOf(ctx, p.kind)).some((from) => from < p.fromDate);
    // This return's own record has it, where the owner gave it there.
    const own = (ownRecord ?? filed.own)?.first.snapshot;
    // Recorded before the update, it kept the [22] of then.
    const own22 =
      own?.given.carriedForwardIn ?? (isOldBelow ? own?.lines['22'] : null);
    const isFirst = !!numbers && isFirstReturn(numbers, p.fromDate, filed.all);
    const afterOld =
      isOldBelow && !own22
        ? await creditAfterOld(ctx, p.kind, p.fromDate)
        : null;
    const toRecord = afterOld && 'ask' in afterOld ? afterOld : null;
    const byReturns = afterOld && 'credit' in afterOld ? afterOld : null;
    const creditNotKnown = !!toRecord || (!!numbers && !isFirst && !own22);
    // No return before it that could be recorded: the direct method then.
    const nothingBefore =
      creditNotKnown && !!(await whoCannotDeductOn(fyo, dayBefore(p.fromDate)));
    if (numbers || isOldBelow)
      st[22] = own22 ? u(own22) : byReturns?.credit ?? ZERO;
    if (creditNotKnown)
      for (const [id, key] of [
        ['40b', 'investmentOffset'],
        [42, 'refundRequested'],
      ] as const)
        if (st[id])
          throw fieldError(
            'carriedForwardIn',
            `${key} can't be checked without [22]. State it too: [43] of the return for the period just before this one, as first filed.`,
            'BUSINESS_RULE_VIOLATION',
            { reason: 'CREDIT_BEFORE_NOT_KNOWN' }
          );

    // #128 (task fc1): the contractors in use: the argument, else the
    // owner's saved list for the year (carried from an earlier year when
    // this one has none), else none. A saved party since deleted is left
    // out and named.
    const setups = fctSetups(fyo);
    const setup = await setups.at(p.fromDate.slice(0, 4));
    const savedContractors =
      args.fctContractors === undefined ? setup.saved : null;
    const contractorsGone = (savedContractors?.value ?? []).filter(
      (party) => !setup.terms.has(party)
    );
    const fctList: FctContractor[] =
      args.fctContractors ??
      (savedContractors?.value ?? [])
        .filter((party) => !contractorsGone.includes(party))
        .map((party) => ({ party }));
    const fctChoice =
      args.fctContractors !== undefined
        ? { value: args.fctContractors.map((c) => c.party), from: 'argument' }
        : savedContractors
        ? {
            value: savedContractors.value,
            from: 'saved',
            savedFor: savedContractors.year,
            savedOn: savedContractors.savedOn,
            actionId: savedContractors.actionId,
            ...(contractorsGone.length ? { gone: contractorsGone } : {}),
          }
        : { value: null, from: 'none' };

    const range = { fromDate: p.fromDate, toDate: p.toDate };
    const readList = (kind: 'sales' | 'purchase', books = false) =>
      getVatInvoiceList(fyo, { kind, ...range, books });
    // FCT is optional, as on VND books. Preflight all its months alongside
    // invoices so one refusal names every rate needed for this return.
    if (args.fctContractors?.length) {
      // Named under this tool's field, not get_fct_return's.
      const seenParty = new Set<string>();
      for (const [i, c] of args.fctContractors.entries()) {
        if (seenParty.has(c.party))
          throw fieldError(
            `fctContractors[${i}].party`,
            `${c.party} is named twice`
          );
        seenParty.add(c.party);
        if (!(await fyo.db.exists('Party', c.party)))
          throw fieldError(
            `fctContractors[${i}].party`,
            `no party "${c.party}"`
          );
      }
    }
    const now = await readWithheld(ctx, p, fctList);
    // Read both sides before refusing: one correction must complete the return.
    const lists = await Promise.allSettled([
      readList('sales'),
      readList('purchase'),
    ]);
    const invoiceMissing = lists.flatMap((result) =>
      result.status === 'rejected' &&
      result.reason instanceof VatVndMissingError
        ? result.reason.documents
        : []
    );
    // Preserve unrelated failures rather than presenting an incomplete diagnosis.
    for (const result of lists) {
      if (
        result.status === 'rejected' &&
        !(result.reason instanceof VatVndMissingError)
      )
        throw result.reason;
    }
    const missing = [
      ...new Map(
        [...invoiceMissing, ...now.missing].map((d) => [refKey(d), d])
      ).values(),
    ];
    if (missing.length) {
      const error = new VatVndMissingError(missing);
      throw new AgentToolError('VALIDATION_ERROR', error.message, {
        reason: 'VND_RATE_MISSING',
        documents: missing,
        count: missing.length,
      });
    }
    const [sold, bought] = lists.map((result) => {
      if (result.status === 'rejected') throw result.reason;
      return result.value;
    });
    // Issue 411: what a household or a landlord declares itself.
    const [theirSales, theirBills] = await Promise.all(
      [sold, bought].map((list) => withoutTheirs(fyo, list))
    );
    const sales = theirSales.list;
    const purchases = theirBills.list;
    const bookSales = foreignBooks ? await readList('sales', true) : sales;
    const bookPurchases = foreignBooks
      ? await readList('purchase', true)
      : purchases;

    // Issue 291: the input VAT accounts, and the tax rows held for them.
    const inputs = await inputVatAccounts(fyo, inAccount.name);
    // 33311 first, and the accounts below it, such as 33311-01 (issue 427).
    const outputs = await outputVatAccounts(fyo, outAccount.name);
    const allHeld = await heldTaxRows(fyo);
    const besides = heldBesides(allHeld, [...outputs, ...inputs]);
    // Up to 0.4.77, what waits on one of these accounts was added to it.
    const read = new Set([outAccount.name, ...inputs]);
    const waited = allHeld.filter(
      (r) =>
        read.has(r.releasedTo) && read.has(r.holding) && r.date < p.fromDate
    );
    const twice22 = waited.reduce((n, r) => n + u(r.amount), ZERO);
    const held = besides.filter((r) => !outputs.includes(r.releasedTo));
    // Issue 296: and the sales' VAT held for 33311.
    const heldOut = besides.filter((r) => outputs.includes(r.releasedTo));

    // Issue 390: what is withheld for contractors isn't the company's own.
    const named = contractorsInUse(
      setup.terms,
      new Set(fctList.map((c) => c.party)),
      fctList
    );
    const tomorrow = addDays(companyTodaySync(fyo), 1);
    const periodStart = filingPeriodStart(
      (await savedFiling(fyo)).stretches,
      p.kind
    );
    // Issue 403: imports with their customs papers.
    const customs = await customsOf(fyo, {
      periodStart,
      filed: filed.all,
      today: companyTodaySync(fyo),
    });
    const imported = customs?.on(p.fromDate, p.toDate) ?? null;
    const importsBilled = customs
      ? await billedOf(fyo, customs, purchases)
      : ZERO;

    // [22]: what the books have, but declared VAT only once a return had it.
    const carriedImports = customs?.carried(p.fromDate) ?? ZERO;
    const net22 =
      (await inputVatBefore(fyo, inputs, [...held, ...heldOut], p.fromDate)) +
      (await balanceBefore(fyo, outputs, p.fromDate)) +
      carriedImports;
    const documents = contractorDocuments(
      fyo,
      {
        parties: new Set([...(await setups.ever()), ...named.parties]),
        noVat: new Set([
          ...named.noVat,
          ...[...setup.terms]
            .filter(
              ([party, d]) =>
                d.vatGroup === 'notSubject' && !named.parties.has(party)
            )
            .map(([party]) => party),
        ]),
      },
      outputs
    );
    const partsTo = p.fromDate > tomorrow ? p.fromDate : tomorrow;
    const theirVat = foreignBooks
      ? null
      : await contractorVat(
          fyo,
          { output: outputs, inputs, held: [...held, ...heldOut] },
          documents,
          periodStart,
          partsTo,
          (day) => billsLeftOut(fyo, setups, VAT_RETURN_FORM_FROM, day)
        );
    const theirs22 = theirVat?.before(p.fromDate) ?? ZERO;
    const added22 = theirs22 - (theirVat?.parts.paidTwice(p.fromDate) ?? ZERO);
    const without22 = foreignBooks ? ZERO : above(net22 + twice22);
    // The contractors' VAT that is on 1331 and in no return, or in one and not
    // on 1331; then what a refund booked in the period takes off.
    const accounts = { output: outputs, inputs };
    const eve = dayBefore(p.fromDate);
    // With one named in the call, every marked one is in use, as below; and for
    // the earlier periods too, as there is nothing else to go by.
    const stated22 = named.parties.size
      ? contractorsInUse(
          setup.terms,
          new Set([
            ...named.parties,
            ...[...setup.terms]
              .filter(([, d]) => d.foreignContractor)
              .map(([party]) => party),
          ]),
          fctList
        )
      : null;
    const contractorsIn = async (year: string) =>
      args.fctContractors === undefined
        ? await savedContractorsInUse(setups, year)
        : stated22;
    const contractorBillsTo = foreignBooks
      ? []
      : await billsLeftOut(fyo, contractorsIn, VAT_RETURN_FORM_FROM, p.toDate);
    const allContractors = new Set([
      ...(await setups.ever()),
      ...named.parties,
    ]);
    const inUseBy = new Map<string, ContractorsInUse | null>();
    for (let y = 2026; y <= Number(p.toDate.slice(0, 4)); y++)
      inUseBy.set(String(y), await contractorsIn(String(y)));
    const groups = new Map<string, string | null | undefined>([
      ...[...setup.terms].map(([k, d]) => [k, d.vatGroup] as const),
      ...fctList.flatMap((c) =>
        c.vatGroup ? [[c.party, c.vatGroup] as const] : []
      ),
    ]);
    const in22 = foreignBooks
      ? null
      : await contractorsIn22(
          fyo,
          accounts,
          contractorBillsTo,
          { eve, end: p.toDate },
          new Set(
            [...allContractors].filter((x) => groups.get(x) !== 'notSubject')
          ),
          await withheldIsDeducted(fyo, eve, inUseBy, groups)
        );
    // What is set off from 1331 stays in `notDeducted`, so the VAT paid beside
    // it (`paidTwice`) is off already.
    const adjusted22 = in22
      ? theirs22 -
        in22.notDeducted +
        in22.added.reduce((n, x) => n + x.amount, ZERO)
      : ZERO;
    // agent r186 (lead's answer B(i)): the VAT withheld for the named
    // foreign contractors, from get_fct_return, month by month.
    const {
      rows: fctRows,
      undecided: fctUndecided,
      sources: fctSources,
      usedRefs: fctUsedRefs,
      named: fctNamed,
      base: fctBase,
      vat: fctVat,
    } = withheldIn(fctList, now.answers);

    // Issue 298: the contractors' bills add no VAT of their own.
    const inUse = contractorsInUse(setup.terms, fctNamed, fctList);
    const theirs = contractorBills(purchases, inUse);
    const billVatLeftOut = [...inUse.parties]
      .filter((x) => !inUse.noVat.has(x))
      .sort();
    // Issue 381: by the owner's answers; nothing is read without one.
    const carHistory = await carLimitHistory(fyo);
    const carEntries = await carLimitEntries(
      fyo,
      accounts,
      carHistory,
      foreignBooks
    );
    const carsRead = new Map<string, PeriodCars>();
    const readCars = async (at: Span): Promise<PeriodCars> => {
      const key = `${at.fromDate} ${at.toDate}`;
      const known = carsRead.get(key);
      if (known) return known;
      const same = at.fromDate === p.fromDate && at.toDate === p.toDate;
      const list = same
        ? purchases
        : await getVatInvoiceList(fyo, {
            kind: 'purchase',
            fromDate: at.fromDate,
            toDate: at.toDate,
          });
      const cars: PeriodCars = {
        documents: await assetBills(
          fyo,
          list,
          same ? theirs.left : contractorBills(list, inUse).left
        ),
        rateOf: (bill) => {
          const d = list.vndFrom?.documents.find(
            (x) =>
              x.referenceType === ModelNameEnum.PurchaseInvoice &&
              x.referenceName === bill
          );
          return d ? { rate: d.rate, source: d.source ?? d.basis } : null;
        },
      };
      carsRead.set(key, cars);
      return cars;
    };
    if (seen) seen(await readCars(p));
    const carLimits = carHistory.length
      ? await carLimitsOn(p, carHistory, readCars, {
          entries: carEntries,
          unpaid:
            foreignBooks || st[22] !== null
              ? null
              : unpaidVat(ctx, inForce(carHistory), {
                  ...accounts,
                  held: [...held, ...heldOut],
                  fctParties: new Set(fctNamed),
                  theirs: theirVat?.parts.theirs ?? [],
                }),
        })
      : null;
    const carOff22 = carLimits?.off22 ?? ZERO;
    const booked22 = net22 + adjusted22 - carOff22;
    if (given22 === null) readOf(ctx).net22.set(args.period, booked22);
    const importsBackOf = async (from: Units) =>
      foreignBooks
        ? null
        : importVatTakenBack(
            fyo,
            { from: p.fromDate, to: p.toDate, inputs },
            from
          );
    const refundOff = (
      from: Units,
      back: Awaited<ReturnType<typeof importVatTakenBack>>
    ) =>
      refundIn22(
        fyo,
        accounts,
        allContractors,
        contractorBillsTo,
        p,
        from,
        st[42] ?? ZERO,
        back
      );
    /** What VAT of earlier periods, still unpaid, takes off [22]. */
    const earlier22 = periodsBefore(p.fromDate, periodStart);
    const withoutPaid =
      // Also beside a record: what the books have is compared with it.
      theirVat && in22 && given22 === null && !numbers && !isOldBelow
        ? [...earlier22.map((x) => x.from), p.fromDate].map(
            (day) =>
              theirVat.withoutPayments(day) +
              in22.asDeducted(day) +
              // Issue 403: on 1331, and on no return by that day.
              (customs?.carried(day) ?? ZERO) -
              // Issue 381: a car's part that no return deducted was no credit.
              (carLimits?.leftOutBefore(day) ?? ZERO)
          )
        : [];
    const unpaid22 = unpaidIn22(withoutPaid, booked22);
    // Issue 435: that is no less credit. Added only where the returns prove it,
    // and not where another rule since changed [22] too: that has its notices.
    const isOther22 = async () => {
      if ([twice22, added22, adjusted22].some((n) => n !== ZERO)) return true;
      const back = await importsBackOf(booked22);
      const refund = back && (await refundOff(booked22, back));
      return !!refund && refund.off > ZERO;
    };
    const canBeProved =
      unpaid22 > ZERO &&
      !readOf(ctx).unpaidIsNamed &&
      !customs &&
      !theirVat?.entriesOwe(p.fromDate) &&
      !(
        p.fromDate <
          ((await shownBeforeUntil(
            fyo,
            args.period.includes('Q'),
            VAT_WAITS_RULES
          )) ?? '') && (await isOther22())
      );
    const updated435 = canBeProved
      ? await countsSince(fyo, VAT_UNPAID_RULES)
      : null;
    const proved22: Unpaid22 = canBeProved
      ? await unpaidProved({
          periods: earlier22,
          withoutPayments: withoutPaid,
          filed: filed.all,
          since: updated435?.day ?? null,
          linesOf: shownBefore(ctx, filed, updated435?.at ?? null),
        })
      : 'notProved';
    // Below zero, the books take off more than the credit: all of it comes back.
    const whole22 = proved22 === 'proved' ? unpaid22 + above(-booked22) : ZERO;
    const importsBack = await importsBackOf(booked22 + whole22);
    const refund22 = importsBack
      ? await refundOff(booked22 + whole22, importsBack)
      : null;
    /** [22] by today's rules, from what the books have on 1331 and 33311. */
    const by22 = (net: Units, carOff = carOff22) =>
      foreignBooks
        ? ZERO
        : above(above(net + adjusted22 - carOff) - (refund22?.off ?? ZERO));
    /** By the rules of 0.4.59 to 0.4.62 (issue 390 alone). */
    const by390 = foreignBooks ? ZERO : above(net22 + twice22 + added22);
    const fromLedger22 = by22(net22 + whole22);
    const v22 = st[22] ?? fromLedger22;
    // Issue 381: as [22] is without a car's VAT, which has words of its own.
    const plain22 = st[22] ?? by22(net22, ZERO);
    // Issue 435: and with the unpaid VAT that is added.
    const all22 = st[22] ?? by22(net22 + whole22, ZERO);
    const others22 =
      foreignBooks || st[22] !== null
        ? []
        : await otherAccountsBefore(fyo, inputs.slice(1), held, p.fromDate);
    const heldOut22 =
      foreignBooks || st[22] !== null
        ? []
        : await otherAccountsBefore(fyo, outputs.slice(1), heldOut, p.fromDate);
    // What earlier versions had here: 1331 alone, nothing held.
    const old22 =
      (await inputVatBefore(fyo, inputs.slice(0, 1), [], p.fromDate)) +
      (await balanceBefore(fyo, outputs, p.fromDate)) +
      carriedImports;
    // Without the contractors' VAT too, as `changes` is about invoices: what
    // that changed has a notice of its own.
    const before22 = st[22] ?? by22(old22 + whole22);

    const stated0 = {
      v22,
      v37: st[37] ?? ZERO,
      v38: st[38] ?? ZERO,
      v39a: st['39a'] ?? ZERO,
      v40b: st['40b'] ?? ZERO,
      v42: st[42] ?? ZERO,
      fctBase,
      fctVat,
      contractorVat: theirs.total,
      carLimit: carLimits?.off ?? ZERO,
      importVat: imported?.vat ?? ZERO,
      importValue: imported?.value ?? ZERO,
      importsBilled,
    };
    const figures = returnFigures(purchases, sales, stated0);
    const { v23, v24, v25 } = figures;
    /**
     * Beside other figures of an earlier version: this return as the owner
     * recorded it. Undefined: filed with what is here now, so there is nothing
     * to say; null: no record tells the two apart. `nothingToDo`: other lines
     * alone, and nothing to do about them, are no news of a return as filed.
     */
    const besideRecord = (
      before: NetFigures,
      nothingToDo = false
    ): RecordedBeside | null | undefined => {
      const as =
        ownRecord && recordedAs(ownRecord.last, before, figures, stated0.v39a);
      if (!ownRecord || !as) return null;
      if (as === 'now' || (as === 'same' && nothingToDo)) return undefined;
      if (as === 'same') return null;
      const filed = (line: '40' | '43') => money(lineOr0(ownRecord.last, line));
      return {
        as,
        filed: { 40: filed('40'), 43: filed('43') },
        now: { 40: money(figures.v40), 43: money(figures.v43) },
      };
    };
    // And with the contractors as they were when this return was due.
    const due =
      args.fctContractors === undefined
        ? await setups.whenDue(p.kind, p)
        : null;
    const changed = due && setupChange(due.setup, setup);
    let contractorChanges: Record<string, unknown> | null = null;
    if (due && changed) {
      const { terms } = due.setup;
      const list = [...contractorsBy(due.setup)].map((party) => ({ party }));
      const then = await readWithheld(ctx, p, list, due.setup);
      // Without a rate that it needed, no such return was shown that day.
      if (!then.missing.length) {
        const { named, base, vat } = withheldIn(list, then.answers);
        const thenFigures = returnFigures(purchases, sales, {
          ...stated0,
          fctBase: base,
          fctVat: vat,
          contractorVat: contractorBills(
            purchases,
            contractorsInUse(terms, named, [])
          ).total,
        });
        const lines = changedFigures(thenFigures, figures, money);
        if (lines.length && besideRecord(thenFigures) !== undefined)
          contractorChanges = {
            day: due.day,
            ...changed,
            lines,
            message: contractorSetupWords(due.day, changed, lines),
          };
      }
    }
    // Issues 289 and 291: what earlier versions showed, where it differs.
    const until = await shownBeforeUntil(fyo, args.period.includes('Q'));
    const before =
      until && p.fromDate < until && (sales.recounted || purchases.recounted)
        ? {
            purchases: (
              await withoutTheirs(
                fyo,
                await getVatInvoiceList(fyo, {
                  kind: 'purchase',
                  ...range,
                  asBefore: true,
                })
              )
            ).list,
            sales: (
              await withoutTheirs(
                fyo,
                await getVatInvoiceList(fyo, {
                  kind: 'sales',
                  ...range,
                  asBefore: true,
                })
              )
            ).list,
          }
        : null;
    const beforeFigures =
      before &&
      returnFigures(before.purchases, before.sales, {
        ...stated0,
        v22: before22,
        contractorVat: contractorBills(before.purchases, inUse).total,
      });
    const changed289 = beforeFigures
      ? vatReturnChanges(
          args.period,
          beforeFigures,
          // This period's own change: with the [22] shown before.
          returnFigures(purchases, sales, { ...stated0, v22: before22 }),
          figures,
          {
            purchases: withoutBills(purchases, theirs.left, before.purchases),
            sales,
          },
          money
        )
      : null;
    const changedBeside =
      beforeFigures &&
      changed289 &&
      besideRecord(beforeFigures, !changed289.effect);
    const changes =
      changed289 && changedBeside !== undefined
        ? withRecord(changed289, changedBeside)
        : null;
    const withoutVat = purchases.byRate
      .filter((r) => u(r.vat) === ZERO)
      .map((r) => ({
        rate: r.rate,
        invoices: r.invoices,
        net: money(u(r.net)),
      }));

    const ten = sum(sales, ['10']);
    const eight = sum(sales, ['8']);
    const none = sum(sales, ['none']);
    const { v26, v27, v28, v29, v30, v31, v32, v32a, v33, v34 } = figures;
    const { v35, v36, v40a, v40, v41, v43 } = figures;
    const { v37, v38, v39a, v40b, v42 } = stated0;
    if (v40b > v40a)
      throw fieldError(
        'investmentOffset',
        `[40b] ${money(v40b)} is more than [40a] ${money(
          v40a
        )} (the form: [40b] ≤ [40a])`
      );
    if (v42 > v41)
      throw fieldError(
        'refundRequested',
        `[42] ${money(v42)} is more than [41] ${money(
          v41
        )} (the form: [42] ≤ [41])`
      );
    // Issue 226: when the contractors' VAT was paid; no figure changes.
    const taxDays =
      theirVat && fctList.length
        ? contractorTaxSaid(
            taxDaysOf(theirVat.withheld(), {
              entries: new Set(
                fctRows
                  .flatMap((r) => r.withholdings as Record<string, unknown>[])
                  .map((w) => String(w.name))
              ),
              vat: fctVat,
              parties: new Set(fctList.map((c) => c.party)),
              ...{ fromDate: p.fromDate, toDate: p.toDate, dong: u(1) },
            }),
            { v24: figures.v24, v25: figures.v25, v40a, v40, v41, v43 },
            [...new Set(fctRows.map((r) => String(r.party)))].sort()
          )
        : null;
    // Issue 258: named, never recomputed.
    const across = await salesAcrossPeriods(fyo, p.fromDate, p.toDate);
    // Issue 450: the same of bills, after the change to the deduction method.
    const boughtBefore = await boughtBeforeDeduction(fyo, p, {
      accounts: new Set(inputs),
      not: inUse.parties,
      outputs,
      credit:
        given22 === null && !filedBefore && !foreignBooks ? above(v22) : ZERO,
    });
    // Goods that left in the period were sold, and goods received in it were
    // bought, also without an invoice yet (issue 336).
    const v21 =
      !across?.invoicedLater &&
      !across?.beforeDirect &&
      !across?.notInvoiced &&
      sales.rows.length === 0 &&
      purchases.rows.length === 0 &&
      fctBase === ZERO &&
      !imported?.value &&
      !(await receivedNotBilled(fyo, p.fromDate, p.toDate));

    const line = (
      id: string,
      label: string,
      value: Units | boolean,
      extra: Record<string, unknown> = {}
    ) => ({
      id,
      label,
      value:
        creditNotKnown && BY_CREDIT_BEFORE.includes(id)
          ? null
          : typeof value === 'boolean'
          ? value
          : money(value),
      ...extra,
    });
    /** The return whose [43] is [22] here. */
    const lastPeriodKey = periodKey(
      periodStart(dayBefore(p.fromDate)),
      dayBefore(p.fromDate)
    );
    // agent r186: a line holding FCT VAT says so, and its basis.
    const fctPart = (v: Units) =>
      fctRows.length
        ? { ofWhichFct: money(v), basis: 'secondary' as const }
        : {};
    const statedOr = (key: keyof typeof st) =>
      st[key] === null ? { source: 'not stated: 0' } : { source: 'stated' };
    const indicators = [
      line('21', 'Không phát sinh hoạt động mua, bán trong kỳ', v21),
      line('22', 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang', v22, {
        source:
          st[22] === null
            ? foreignBooks
              ? 'not stated: 0'
              : 'ledger'
            : creditNotKnown
            ? 'not known'
            : isFirst
            ? 'first return'
            : byReturns
            ? 'returns'
            : given22 === null && !own22
            ? 'filed'
            : 'stated',
        ...(filedBefore && given22 === null
          ? {
              filedReturn: {
                period: filedBefore.period,
                filedOn: filedBefore.first.filedOn,
              },
            }
          : {}),
        // Issue 427: by the records up to one, and what Pacioli makes of the
        // returns since then. Filed otherwise, the last of them changes it.
        ...(byReturns
          ? { byReturns: { since: byReturns.since, made: lastPeriodKey } }
          : {}),
        ...(!foreignBooks && st[22] !== null
          ? { fromLedger: money(fromLedger22) }
          : {}),
        // r182 (verifier r136 S3-2): when the ledger's figure isn't the last
        // return's [43].
        ...(!foreignBooks && st[22] === null
          ? {
              caveat: LEDGER_22_CAVEAT,
              ...(theirs22 !== ZERO
                ? { contractorVatLeftOut: money(theirs22) }
                : {}),
              ...(in22 && in22.notDeducted !== ZERO
                ? { contractorVatNotDeducted: money(in22.notDeducted) }
                : {}),
              ...(others22.length ? { otherAccounts: others22 } : {}),
              ...(heldOut22.length ? { heldOutputAccounts: heldOut22 } : {}),
            }
          : {}),
      }),
      line('23', 'Giá trị hàng hóa, dịch vụ mua vào', v23, fctPart(fctBase)),
      // Issue 403: by the customs declarations and the slips.
      ...(imported
        ? [line('23a', 'Trong đó: hàng hóa nhập khẩu', imported.value)]
        : []),
      line(
        '24',
        'Thuế GTGT của hàng hóa, dịch vụ mua vào',
        v24,
        fctPart(fctVat)
      ),
      ...(imported
        ? [line('24a', 'Trong đó: hàng hóa nhập khẩu', imported.vat)]
        : []),
      line(
        '25',
        'Thuế GTGT của hàng hóa, dịch vụ mua vào được khấu trừ kỳ này',
        v25,
        {
          ...fctPart(fctVat),
          ...(carLimits?.off
            ? { formula: '[24] less carLimit', carLimit: money(carLimits.off) }
            : {}),
        }
      ),
      line('26', 'Hàng hóa, dịch vụ bán ra không chịu thuế GTGT', v26),
      line('27', 'Hàng hóa, dịch vụ bán ra chịu thuế GTGT', v27, {
        formula: '[29]+[30]+[32]+[32a]-[32b]',
      }),
      line('28', 'Thuế GTGT của hàng hóa, dịch vụ bán ra chịu thuế', v28, {
        formula: '[31]+[33]',
      }),
      line('29', 'Hàng hóa, dịch vụ bán ra chịu thuế suất 0%', v29),
      line('30', 'Hàng hóa, dịch vụ bán ra chịu thuế suất 5%', v30),
      line('31', 'Thuế GTGT, thuế suất 5%', v31),
      line('32', 'Hàng hóa, dịch vụ bán ra chịu thuế suất 10%', v32, {
        basis: eight.invoices ? 'secondary' : 'form',
      }),
      line('33', 'Thuế GTGT, thuế suất 10%', v33, {
        basis: eight.invoices ? 'secondary' : 'form',
      }),
      line('32a', 'Hàng hóa, dịch vụ bán ra không kê khai tính nộp thuế', v32a),
      line('34', 'Tổng doanh thu hàng hóa, dịch vụ bán ra', v34, {
        formula: '[26]+[27]+[34a]',
      }),
      line('35', 'Tổng thuế GTGT của hàng hóa, dịch vụ bán ra', v35, {
        formula: '[28]',
      }),
      line('36', 'Thuế GTGT phát sinh trong kỳ', v36, { formula: '[35]-[25]' }),
      line('37', 'Điều chỉnh giảm', v37, statedOr(37)),
      line('38', 'Điều chỉnh tăng', v38, statedOr(38)),
      line(
        '39a',
        'Thuế GTGT nhận bàn giao được khấu trừ trong kỳ',
        v39a,
        statedOr('39a')
      ),
      line(
        '40a',
        'Thuế GTGT phải nộp của hoạt động sản xuất kinh doanh trong kỳ',
        v40a,
        {
          formula: '([36]-[22]+[37]-[38]-[39a]) ≥ 0',
        }
      ),
      line(
        '40b',
        'Thuế GTGT mua vào của dự án đầu tư được bù trừ với thuế GTGT còn phải nộp',
        v40b,
        statedOr('40b')
      ),
      line('40', 'Thuế GTGT còn phải nộp trong kỳ', v40, {
        formula: '[40a]-[40b]',
      }),
      line('41', 'Thuế GTGT chưa khấu trừ hết kỳ này', v41, {
        formula: '([36]-[22]+[37]-[38]-[39a]) ≤ 0, given as a positive amount',
      }),
      line('42', 'Thuế GTGT đề nghị hoàn', v42, statedOr(42)),
      line('43', 'Thuế GTGT còn được khấu trừ chuyển kỳ sau', v43, {
        formula: '[41]-[42]',
      }),
    ];

    const shown = asFiled
      ? returnFigures(purchases, sales, { ...stated0, ...asFiled })
      : null;
    const shownLines =
      shown && asFiled
        ? indicators.map((x) => {
            const its = { ...shown, ...asFiled }[`v${x.id}` as 'v37'];
            return x.value === null || typeof x.value === 'boolean'
              ? x
              : isOwnLine(x.id)
              ? {
                  ...x,
                  value: money(its),
                  ...(st[x.id] === null ? { source: 'recorded' } : {}),
                }
              : ['40a', '40', '41', '43'].includes(x.id)
              ? // The books can have less by now than was taken off then.
                { ...x, value: money(its > ZERO ? its : ZERO) }
              : x;
          })
        : indicators;

    const notFilled = [
      ...(creditNotKnown
        ? [
            {
              ids: BY_CREDIT_BEFORE,
              ...(nothingBefore ? { nothingBefore } : {}),
              ...(isOldBelow
                ? {
                    below33311: true,
                    period: toRecord?.ask ?? lastPeriodKey,
                    ...(toRecord?.old ? { more: toRecord.more } : {}),
                  }
                : {}),
              why: nothingBefore
                ? `${
                    isOldBelow
                      ? 'The books have VAT on accounts below 33311 from before this version, which counts it'
                      : 'The accounts for VAT got their numbers late'
                  }, and the company wasn't on the deduction method in the period before this one, so there is no 01/GTGT return for it. [22] is a question for the accountant: usually it is 0. State it (carriedForwardIn).`
                : `${
                    isOldBelow
                      ? "The books have VAT on accounts below 33311, such as 33311-01, from before this version, which counts it. They don't say whether the returns filed then had it, and the credit goes by that."
                      : "The accounts for VAT got their numbers late, so the books don't say what the last return had in [43]."
                  } ${
                    toRecord?.old
                      ? `The owner records the return for ${
                          toRecord.ask
                        } as filed on the VAT return page${
                          toRecord.more
                            ? `, then ${toRecord.more} more that this page names one after the other`
                            : ''
                        }. Where these returns were filed without that VAT, the page then asks for the one for ${lastPeriodKey}. Its [43] can also be stated (carriedForwardIn).`
                      : `These lines stay empty until the return for ${lastPeriodKey} is recorded as filed on the VAT return page, or its [43] is stated (carriedForwardIn).`
                  } A return that is recorded when it is filed is never asked for.`,
            },
          ]
        : []),
      ...(foreignBooks && !fctList.length
        ? [
            {
              ids: ['23', '24'],
              why: 'Foreign contractor VAT is not included: no foreign contractors are chosen. The owner chooses them on the VAT return page (saved for later periods), or pass fctContractors.',
            },
          ]
        : []),
      ...(foreignBooks && st[22] === null
        ? [
            {
              ids: ['22'],
              why: 'Not read from the foreign-currency ledger: 0 until carriedForwardIn is stated in VND: [43] of the return for the period just before this one, as first filed.',
            },
          ]
        : []),
      ...(imported
        ? []
        : [
            {
              ids: ['23a', '24a'],
              why: 'Imports (Trong đó: hàng hóa nhập khẩu): the books don’t mark an imported purchase; VAT paid at customs (33312) is not on a purchase invoice, so it shows as a ledger difference on 1331.',
            },
          ]),
      {
        ids: ['32b'],
        why: 'Sales not counted in the VAT taxable price (note 3): the books don’t tell them apart; 0 in [27].',
      },
      {
        ids: ['34a'],
        why: 'Sales outside the scope of VAT law (note 4, Decree 181/2025 Art. 40.2): the books don’t tell them apart; 0 in [34].',
      },
      ...(
        [
          ['37', 'adjustmentDown'],
          ['38', 'adjustmentUp'],
          ['39a', 'takenOver'],
          ['40b', 'investmentOffset'],
        ] as const
      )
        .filter(
          ([id]) =>
            st[id as keyof typeof st] === null && !(asFiled && isOwnLine(id))
        )
        .map(([id, field]) => ({
          ids: [id],
          why: `Not in the books: 0 unless stated (${field}).`,
        })),
    ];

    const ownTemplates = countedOwnTemplates(sales, money);

    const issues: Record<string, unknown>[] = [];
    /** Recorded with what Pacioli has now, and not with what it had. */
    let isFiledAsNow = false;
    // Issue 299: the same for the sales that versions before it split wrongly.
    const splitUntil = await shownBeforeUntil(
      fyo,
      args.period.includes('Q'),
      VAT_SPLIT_RULES
    );
    if (
      !foreignBooks &&
      (st[22] === null || byReturns) &&
      ((until &&
        (await earlierPeriodChanged(
          fyo,
          p.fromDate < until ? p.fromDate : until,
          inputs.slice(1),
          [...held, ...heldOut],
          outputs
        ))) ||
        (splitUntil &&
          (await earlierSplitAnew(
            fyo,
            p.fromDate < splitUntil ? p.fromDate : splitUntil
          ))))
    )
      issues.push({
        code: EARLIER_PERIOD_CHANGED,
        message: EARLIER_PERIOD_CHANGED_WORDS,
      });
    if (none.invoices)
      issues.push({
        code: 'SALES_WITHOUT_VAT_CATEGORY',
        invoices: sales.rows
          .filter((r) => r.rate === 'none')
          .map((r) => r.invoice),
        net: money(none.net),
        message: `${
          none.invoices
        } sales invoice(s) with lines that have no VAT template (${money(
          none.net
        )}): left out of every line; give them their category (VAT-…-OUT) or say which line they belong on.`,
      });

    const split =
      splitUntil && p.fromDate < splitUntil
        ? salesSplitAnew(
            await countedBefore(fyo, sales.splitAnew),
            changed289,
            money
          )
        : null;
    if (
      split &&
      besideRecord({
        v22: figures.v22,
        v36: figures.v36 - u(split.vat) + u(split.vatBefore),
      }) !== undefined
    )
      issues.push(split);

    // Issue 423: the same for the bills with tax that the supplier isn't paid.
    const priceUntil =
      purchases.notPaid &&
      (await shownBeforeUntil(
        fyo,
        args.period.includes('Q'),
        VAT_NOT_PAID_RULES
      ));
    const price =
      priceUntil && p.fromDate < priceUntil
        ? await billsPriceAnew(fyo, purchases.notPaid, changed289, money)
        : null;
    if (price) issues.push(price);

    // Issue 384: taxes the owner put back to what was approved.
    const putBack = await taxPutBack(fyo, p);
    if (putBack) issues.push(putBack);

    // Issue 388: a discount from Frappe Books that was never charged.
    for (const [schemaName, code] of [
      ['SalesInvoice', 'LEFTOVER_DISCOUNT'],
      ['PurchaseInvoice', 'BILLS_LEFTOVER_DISCOUNT'],
    ] as const) {
      const leftover = await leftoversInReport(fyo, p, [schemaName]);
      if (leftover.length)
        issues.push({
          code,
          invoices: leftover,
          message: `${namedDocuments(leftover)}: ${LEFTOVER_NOTE}`,
        });
    }

    // Issue 133: a rate on the lines and no VAT in the books. Named only.
    for (const [list, code] of [
      [sales, 'SALES_NO_VAT_POSTED'],
      [purchases, 'BILLS_NO_VAT_POSTED'],
    ] as const) {
      const documents = await noVatPosted(fyo, list.kind, list.rows);
      if (documents.length)
        issues.push({
          code,
          documents,
          message: `${namedDocuments(documents)}: ${
            NO_VAT_POSTED_NOTE[list.kind]
          }`,
        });
    }

    // Issue 261 (289, 291): invoices whose tax template puts them on the wrong
    // lines, or on none. Named, never recomputed.
    issues.push(
      ...(await vatSideIssues(
        fyo,
        { purchases, sales },
        money,
        fctNamed,
        allHeld.filter((r) => inputs.includes(r.releasedTo)),
        theirs
      ))
    );
    // Issue 381: asked, never recomputed.
    const answered = new Set(
      carLimits?.bills.filter((b) => !b.askAgain && !b.ended).map((b) => b.bill)
    );
    const cars = carBillsIssue(
      (await carBills(fyo, purchases, theirs.left, money)).filter(
        (b) => !answered.has(b.invoice)
      )
    );
    if (cars) issues.push({ ...cars });
    if (carLimits)
      issues.push(
        ...carLimitIssues(
          carLimits,
          p,
          v24,
          st[37],
          foreignBooks || st[22] !== null,
          money
        )
      );
    // Issue 298: and what earlier versions showed with that VAT deducted.
    const ofContractors = issues.filter((i) =>
      ['CONTRACTOR_BILL_VAT', 'CONTRACTOR_VAT_INVOICE'].includes(String(i.code))
    );
    // Once, for all of them: on one of bills where there is one.
    const contractorIssue =
      ofContractors.find((i) => !i.notes) ?? ofContractors[0];
    const contractorUntil = await shownBeforeUntil(
      fyo,
      args.period.includes('Q'),
      VAT_CONTRACTOR_RULES
    );
    if (contractorIssue && contractorUntil && p.fromDate < contractorUntil) {
      const allBills = returnFigures(purchases, sales, {
        ...stated0,
        contractorVat: ZERO,
      });
      const earlier = changedFigures(allBills, figures, money);
      if (earlier.length && besideRecord(allBills) !== undefined)
        Object.assign(contractorIssue, {
          earlier: { lines: earlier },
          message: `${String(contractorIssue.message)} ${contractorChangeWords(
            args.period,
            earlier
          )}`,
        });
    }
    const notNamed =
      args.fctContractors === undefined && !inUse.parties.size
        ? await contractorsNotNamed(fyo, purchases, setup.terms)
        : null;
    if (notNamed)
      issues.push({
        code: 'CONTRACTOR_NOT_NAMED',
        documents: notNamed.documents,
        vat: money(notNamed.vat),
        message: `${namedDocuments(
          notNamed.documents
        )} are bills from suppliers marked as foreign contractors: ${money(
          notNamed.vat
        )}. Their VAT is in [24] and [25], because no foreign contractor is chosen on the VAT return page. If the company withholds VAT for these suppliers, the VAT on their bills can't be deducted: ask the owner to tick "Put foreign contractors' VAT in [23] and [24]" there. That works for the whole year and later ones, so earlier periods can then show contractorChanges. If the owner says that they gave the company a Vietnamese VAT invoice and no VAT is withheld, set their vatGroup to notSubject (set_party_foreign_contractor). If that isn't sure, or the period is filed already, ask the accountant first.`,
      });
    if (theirVat && st[22] === null) {
      const carriedUntil = await shownBeforeUntil(
        fyo,
        args.period.includes('Q'),
        VAT_CARRIED_RULES
      );
      const byBooksUntil = await shownBeforeUntil(
        fyo,
        args.period.includes('Q'),
        VAT_ON_1331_RULES
      );
      // Up to 0.4.58, and then up to 0.4.62, by the rules of each: which of
      // them this file ever ran is what the two moments say.
      const older = carriedUntil && p.fromDate < carriedUntil;
      const only390 = by390 !== without22;
      // What each rule changed; without the clip at zero they add up.
      const waits = heldBothWays(waited);
      const total = (all: unknown[]) =>
        all.reduce<Units>((n, x) => n + u(x), ZERO);
      const byTwice: Was22Reason[] = [
        { why: 'twice', amount: waits ? total(waits.above) : twice22 },
        { why: 'twiceOff', amount: waits ? total(waits.below) : -twice22 },
      ];
      const reasons391: Was22Reason[] = [
        {
          why: 'notBooked',
          amount: (in22?.added ?? []).reduce((n, x) => n + x.amount, ZERO),
        },
        {
          why: 'notDeducted',
          amount: (in22?.notDeducted ?? ZERO) - (theirs22 - added22),
        },
        { why: 'refund', amount: refund22?.off ?? ZERO },
        ...byTwice,
      ];
      const was22 = (
        code: string,
        before: Units,
        version: string,
        all: Was22Reason[]
      ) => {
        const recorded = besideRecord({
          // What unpaid VAT adds since (issue 435) was in none of them.
          v22: figures.v22 - all22 + before,
          v36: figures.v36,
        });
        if (recorded === undefined) {
          isFiledAsNow = true;
          return [];
        }
        const higher = plain22 < before;
        const reasons = all.filter((r) => r.amount > ZERO);
        const issue = {
          code,
          before: money(before),
          now: money(plain22),
          ...(higher ? { higher } : {}),
          reasons: reasons.map((r) => ({ ...r, amount: money(r.amount) })),
          message: was22Words(
            version,
            money(before),
            money(plain22),
            higher,
            reasons,
            money,
            recorded ?? undefined
          ),
          ...(recorded ? { recorded } : {}),
        };
        return [issue];
      };
      if (
        by390 !== plain22 &&
        byBooksUntil &&
        p.fromDate < byBooksUntil &&
        (!only390 || !carriedUntil || byBooksUntil > carriedUntil)
      )
        issues.push(
          ...was22(
            'VAT_ON_1331_WAS_IN_22',
            by390,
            VAT_ON_1331_BEFORE,
            reasons391
          )
        );
      if (only390 && plain22 !== without22 && older)
        issues.push(
          ...was22('CONTRACTOR_TAX_WAS_IN_22', without22, VAT_CARRIED_BEFORE, [
            { why: 'unpaid', amount: added22 },
            { why: 'paid', amount: -added22 },
            ...reasons391,
          ])
        );
      // Neither of the two: the file had both rules, and this one not yet.
      // A refund came off the [22] of then, so more of it could.
      const booked = booked22 + twice22;
      const refundThen =
        refund22 && twice22 !== ZERO
          ? await refundOff(
              booked,
              await importVatTakenBack(
                fyo,
                { from: p.fromDate, to: p.toDate, inputs },
                booked
              )
            )
          : refund22;
      const byWaits = foreignBooks
        ? ZERO
        : above(
            above(net22 + twice22 + adjusted22) - (refundThen?.off ?? ZERO)
          );
      const waitsUntil =
        byWaits !== plain22 &&
        !issues.some((i) => WAS_IN_22.has(String(i.code)))
          ? await shownBeforeUntil(
              fyo,
              args.period.includes('Q'),
              VAT_WAITS_RULES
            )
          : null;
      if (waitsUntil && p.fromDate < waitsUntil)
        issues.push(
          ...was22('VAT_ON_1331_WAS_IN_22', byWaits, VAT_WAITS_BEFORE, byTwice)
        );
      // Undefined: recorded as filed with the whole credit, so nothing is said.
      const beside435 =
        whole22 > ZERO
          ? besideRecord({ v22: by22(net22), v36: figures.v36 })
          : null;
      if (beside435 === undefined) isFiledAsNow = true;
      issues.push(
        ...unnamedVatIssues(in22?.asks ?? [], money, '22'),
        ...carriedInIssues(
          in22,
          refund22,
          st[42] ?? ZERO,
          v22,
          {
            amount:
              beside435 === undefined
                ? ZERO
                : whole22 > ZERO
                ? whole22
                : unpaid22,
            was: whole22 > ZERO && beside435 !== undefined ? by22(net22) : null,
            // Another figure can be from what was entered since.
            recorded: beside435?.as === 'before' ? beside435 : null,
            shownLow: typeof proved22 === 'string' ? null : proved22,
          },
          money
        )
      );
      // What [22] would be with all of it as the company's own.
      const parts = theirVat.parts.theirs.filter((x) => x.date < p.fromDate);
      const most =
        net22 + adjusted22 + parts.reduce((n, x) => n + x.amount, ZERO);
      if (parts.length && most > all22) {
        const entries = parts.map((x) => x.name);
        const amount = money(most - all22);
        issues.push({
          code: 'CONTRACTOR_TAX_PAYMENT_UNNAMED',
          entries,
          amount,
          message: unnamedVatWords(entries, amount),
        });
      }
    }
    // Bills of before the form: no count goes by them. Their VAT stays on 1331
    // until the bill is corrected, so [22] can hold it.
    if (!foreignBooks && st[22] === null && all22 > ZERO) {
      const most = await contractorVatBefore(
        fyo,
        inUse,
        { inputs, output: outputs },
        held,
        VAT_RETURN_FORM_FROM
      );
      if (most > ZERO)
        issues.push({
          code: 'CONTRACTOR_VAT_IN_22',
          vat: money(most < all22 ? most : all22),
          message: `[22] comes from the books. It can still hold VAT from bills of foreign contractors of before July 2026, which the return leaves out of [24]: up to ${money(
            most < all22 ? most : all22
          )}. If the return for the period just before this one is filed, use its [43], as first filed (carriedForwardIn).`,
        });
    }
    // The page leaves numbers out for an owner; here the number is the point.
    const numberOf = async (account: string) => {
      const number = await fyo.getValue('Account', account, 'accountNumber');
      return number ? { accountNumber: String(number) } : {};
    };
    // Issue 427: what stood on an account that this return doesn't read, such
    // as 01 below 33311, wasn't taken off the credit.
    if (!foreignBooks && st[22] === null && v22 > ZERO)
      for (const { account, balance } of await unreadTaxAccounts(
        fyo,
        dayBefore(p.fromDate),
        new Set([...outputs, ...inputs]),
        allHeld
      )) {
        if (balance >= ZERO) continue;
        const most = money(-balance < v22 ? -balance : v22);
        issues.push({
          code: 'SALES_VAT_NOT_IN_22',
          account,
          ...(await numberOf(account)),
          vat: most,
          message: `[22] comes from the books, and this return doesn't read ${account}. If the tax that stood there before this period is VAT on sales, [22] is too high by up to ${most}. If the return for the period just before this one is filed with that VAT in it, use its [43], as first filed (carriedForwardIn), also if it is 0. If it is filed without that VAT, its [43] is too high and tax can be missing there: ask the accountant soon, and before this return is filed. If it isn't filed yet, do that one first.`,
        });
      }
    // And a return recorded as filed can be without it: its [43] is [22] here.
    const below33311 =
      outputs.length > 1 && !foreignBooks
        ? filedBelowOf(fyo, {
            ...{ filed, outputs, inputs, held: allHeld },
            isOld: async (one) =>
              (
                await oldBelowOf(
                  ctx,
                  one.period.includes('Q') ? 'quarter' : 'month'
                )
              ).includes(one.from),
          })
        : undefined;
    const belowIn = async (record: FiledReturn | null) =>
      (record && (await below33311?.(record, record.last))) ?? null;
    const namedIn = async (record: FiledReturn) =>
      namedInFiled(fyo, record, await belowIn(record), { outputs, inputs });
    const notCounted: NamedVat[] = [];
    if (filedBefore && given22 === null) {
      const had = await namedIn(filedBefore);
      for (const one of filed.all)
        if (one.to < p.fromDate)
          notCounted.push(
            ...(one === filedBefore ? had : await namedIn(one)).filter(
              (x) => !x.counted
            )
          );
      for (const { account, vat: all } of await salesVatElsewhere(
        fyo,
        filedBefore,
        new Set([...outputs, ...inputs])
      )) {
        // Not again what the filed figures have (finding CN).
        const vat = all - (had.find((x) => x.account === account)?.vat ?? ZERO);
        if (vat <= ZERO) continue;
        issues.push({
          code: 'SALES_VAT_NOT_IN_FILED',
          account,
          ...(await numberOf(account)),
          period: filedBefore.period,
          vat: money(vat),
          message: `The return that the Human recorded for ${
            filedBefore.period
          } may be without ${money(
            vat
          )} of VAT on sales, which is on ${account}. Ask whether it was in what they filed. If it was, there is nothing to do. If not, its [43], which is [22] here, is too high, or tax is missing there: ask the accountant soon, and before this return is filed.`,
        });
      }
    }

    const booksLeftOut = foreignBooks
      ? contractorBills(bookPurchases, inUse).total
      : theirs.total;
    const tie = await ledgerTie(
      fyo,
      outputs,
      inputs,
      p.fromDate,
      p.toDate,
      {
        output: foreignBooks ? sum(bookSales, ['5', '10', '8']).vat : v28,
        input: foreignBooks ? deductibleVat(bookPurchases) - booksLeftOut : v24,
      },
      fctNamed,
      foreignBooks
        ? new Set(
            fctRows
              .flatMap((r) => r.withholdings as Record<string, unknown>[])
              .map((w) =>
                refKey({
                  referenceType: String(w.schemaName),
                  referenceName: String(w.name),
                })
              )
          )
        : null,
      [...held, ...heldOut],
      carEntryNames(carEntries),
      customs && {
        onBooks: customs.onBooks(p.fromDate, p.toDate),
        onReturn: foreignBooks ? ZERO : imported?.vat ?? ZERO,
      }
    );
    // agent r186: a withholding for an unnamed party looks like a foreign
    // contractor's VAT; say how to name it.
    const partyWithheld = tie.differences.filter(
      (d) => d.payableParties && u(d.outputVat) > ZERO
    );
    // Issue 297: said already when VAT the company owes itself is all of it.
    const owing = new Set(
      issues
        .filter((i) => i.code === 'BILLS_OWE_VAT')
        .flatMap((i) => i.documents as string[])
    );
    // Issue 298: or when a contractor's VAT that is left out is, or both are.
    const leftOut = new Set(theirs.left.map((b) => b.invoice));
    const selfOwed = (purchases.selfOwed ?? []).filter(
      (o) => owing.has(o.invoice) || leftOut.has(o.invoice)
    );
    const allOwed =
      !!(selfOwed.length || leftOut.size) &&
      // One that owes more than it deducts: its note has only that part.
      !selfOwed.some((o) => o.partly && !leftOut.has(o.invoice)) &&
      !tie.differences.length &&
      u(tie.inputVat.difference) === booksLeftOut &&
      u(tie.outputVat.difference) ===
        selfOwed.reduce((n, o) => n + u(o.credited), ZERO);
    if (!tie.ties && !allOwed)
      issues.push({
        code: 'LEDGER_DIFFERS',
        message: `The ledger differs from the return: ${[
          '33311',
          ...(tie.outputVat.otherAccounts ?? []).map(codeOfName),
        ].join(' + ')} ${tie.outputVat.ledger} against [28] ${
          tie.outputVat.declared28
        }, ${[
          '1331',
          ...(tie.inputVat.otherAccounts ?? []).map(codeOfName),
        ].join(' + ')} ${tie.inputVat.ledger} against [24] ${
          tie.inputVat.declared24
        }; the entries in ledger.differences are on those accounts but not on an invoice in the VAT lists.${
          partyWithheld.length
            ? ` ${partyWithheld
                .map((d) => String(d.name))
                .join(
                  ', '
                )} credit 33311 in an entry on a party's payable: if it is a foreign contractor's VAT withheld (01/NTNN, get_fct_return), name the contractor in fctContractors (or the owner saves it on the VAT return page), so it is left out of [28] and its VAT goes to [23]/[24].`
            : ''
        }`,
      });
    const declaredIn = (period: string) => customs?.inFiled(period) ?? ZERO;
    const undeclaredFiled = (x: FiledReturn) =>
      importsFiled(x, filed) - declaredIn(x.period);
    // What the filed returns have in [37] and [38] that Pacioli didn't name.
    // Issue 403: what the owner recorded as filed, beside the books.
    const rates = new Map<string, Promise<RateChange[]>>();
    let moments: ReturnType<typeof vndRateMoments> | null = null;
    const vatBooks = {
      output: [...outputs, ...heldOut.map((r) => r.holding)],
      inputs: [...inputs, ...held.map((r) => r.holding)],
      foreign: foreignBooks,
      billVatLeftOut,
      periodStart,
      declaredIn,
      higher: undefined as ReturnType<typeof higherOf> | undefined,
      late: [] as LateItem[],
      ...(below33311 ? { below33311 } : {}),
      ratesChanged: (one: FiledReturn) => {
        const known = rates.get(one.period);
        if (known) return known;
        const its = (moments ??= vndRateMoments(fyo)).then((x) =>
          ratesChanged(
            fyo,
            one,
            vatBooks,
            ratesHad(filed.all, one),
            ratesOnBoxes(filed.all, one),
            x
          )
        );
        rates.set(one.period, its);
        return its;
      },
      ...(foreignBooks
        ? { ratesHad: (one: FiledReturn) => ratesHad(filed.all, one) }
        : {}),
    };
    // Issue 454: by the same rule as the amounts beside it.
    const higher = higherOf(filed, await stillOpen(fyo, filed, vatBooks));
    vatBooks.higher = higher;
    let importsLeft: { left: Units; over: Units } | null = null;
    // Issue 403: VAT paid at customs, which no line of this return has.
    if (customs)
      issues.push(
        ...customsIssues(customs, {
          from: p.fromDate,
          to: p.toDate,
          recorded: !!ownRecord,
          higher,
        }).map((x) => ({ ...x }))
      );
    issues.push(
      ...(await importVatIssues(fyo, {
        from: p.fromDate,
        to: p.toDate,
        v22,
        v40,
        from22: !foreignBooks && st[22] === null,
        given43: st[22] !== null,
        tie: u(tie.inputVat.difference),
        foreign: foreignBooks,
        inputs,
        given38: st[38] !== null,
        off22:
          st[22] === null
            ? least(importsBack?.off ?? ZERO, refund22?.off ?? ZERO)
            : ZERO,
        filed: ownRecord && { claimed: undeclaredFiled(ownRecord) },
        after: !!filedBefore && given22 === null,
        claimed: filed.all.some(
          (x) => x.to < p.fromDate && undeclaredFiled(x) !== ZERO
        ),
        notKnown: (since = filed.all[0]?.from ?? '') => {
          const missing = periodsBefore(p.fromDate, periodStart).find(
            (x) => x.to >= since && !filed.all.some((f) => f.period === x.key)
          );
          if (missing) return { period: missing.key };
          return filed.all.some(
            (f) =>
              f.from > since && f.to < p.fromDate && !!f.first.snapshot?.booksAt
          )
            ? { period: null }
            : false;
        },
        higher,
        older: (x) => (importsLeft = x),
        partly: importsPartly(filed.all, p.fromDate),
        before: async (vat, inDong) => {
          if (foreignBooks)
            return filedImportsLeft(
              vat,
              filed.all.filter((x) => x.from >= VAT_RETURN_FORM_FROM),
              p.fromDate,
              undeclaredFiled,
              inDong.one
            );
          const read = readOf(ctx);
          const paid =
            read.paid.get(partsTo) ??
            ownVatPaid(
              fyo,
              accounts,
              theirVat?.parts ?? { own: [], theirs: [] },
              documents
            );
          read.paid.set(partsTo, paid);
          const toPay = periodToPay(ctx, inForce(carHistory));
          const its = await importVatBefore(vat, {
            periods: periodsBefore(p.fromDate, periodStart).map((x) => {
              const its = filed.all.find((f) => f.period === x.key);
              return {
                ...x,
                filed: its && {
                  amount: filedAmount(its),
                  claimed: undeclaredFiled(its),
                },
                after: filed.all.some((f) => f.to === dayBefore(x.from)),
              };
            }),
            read: async (key) => {
              const amount = await toPay(key);
              const net = read.net22.get(key);
              return amount === null || net === undefined
                ? null
                : { amount, net22: net };
            },
            from: p.fromDate,
            net22: booked22,
            ...(await paid),
            opening: await openingHasInputVat(fyo, inputs),
          });
          const net =
            its.left -
            its.over +
            (await twiceBeforeBooks(
              fyo,
              filed,
              p.fromDate,
              undeclaredFiled,
              vatBooks
            ));
          return {
            ...its,
            left: net > ZERO ? net : ZERO,
            over: net < ZERO ? -net : ZERO,
          };
        },
      }))
    );
    // [22] from the books has what was entered late already.
    const chained = foreignBooks || st[22] !== null;
    const lastPeriod = periodStart(dayBefore(p.fromDate));
    // Issue 455: what the owner stated for the returns before, since the last
    // one that is recorded: only a record brings it into [22].
    const statedNotIn22 = async () => {
      if (chained) return [];
      // The light call says it for the tax calendar; the bare one doesn't.
      const caller = callerOf(ctx);
      const isLight = readOf(caller).light === ctx;
      const its = statedBefore(
        await statedIn(isLight ? caller : ctx),
        (key) => {
          const { toDate } = vatPeriod(key);
          return (
            toDate < p.fromDate &&
            periodKey(periodStart(toDate), toDate) === key &&
            !filed.all.some((x) => x.to >= toDate && x.to < p.fromDate)
          );
        }
      ).sort((a, b) =>
        vatPeriod(a.period).toDate < vatPeriod(b.period).toDate ? -1 : 1
      );
      if (!its.length) return [];
      // From the last recorded return on, as the calendar goes; or else from
      // the first of these.
      const start = [...filed.all]
        .map((x) => x.to)
        .filter((to) => to < p.fromDate)
        .sort()
        .pop();
      const before = periodsBefore(p.fromDate, periodStart)
        .filter((x) =>
          start ? x.from > start : x.from >= vatPeriod(its[0].period).fromDate
        )
        .map((x) => x.key);
      return statedMissing(ctx, its, before, (key) =>
        carIn37(inForce(carHistory), key)
      );
    };
    const nextOpen = (period: string) =>
      periodsBefore(periodStart(companyTodaySync(fyo)), periodStart).find(
        (x) =>
          x.from > vatPeriod(period).toDate &&
          !filed.all.some((f) => f.to >= x.from && f.from <= x.to)
      )?.key;
    const later =
      chained && !ownRecord
        ? await withBeforeChange(
            fyo,
            await filedLater(fyo, filed, p.fromDate, vatBooks, (x) =>
              returnNow(ctx, x.period)
            ),
            { accounts: new Set(inputs), not: inUse.parties, nextOpen }
          )
        : [];
    // Issue 470: another VND rate since a return was recorded as filed.
    const ratesOf = foreignBooks
      ? filed.all.filter((x) => x.to < p.fromDate)
      : [];
    const rateChanges = ownRecord
      ? []
      : await Promise.all(ratesOf.map(vatBooks.ratesChanged));
    const lateRates = rateChanges.flatMap((its, i) =>
      rateItems(ratesOf[i].period, its)
    );
    vatBooks.late.push(...lateRates);
    // Issue 403: what a figure without an answer can have had, gone since.
    const gone: Gone[] = [];
    const isAsked = filed.all.some(
      (x) => x.to < p.fromDate && higher.isOpen(x.period)
    );
    // Also where [22] is from the books: that says nothing of an earlier [38].
    const lateBooks = { ...vatBooks, higher: undefined, late: vatBooks.late };
    let unread = later.filter((x) => x.unread);
    if (!chained && !ownRecord && isAsked) {
      lateBooks.late = [];
      unread = (
        await filedLater(fyo, filed, p.fromDate, lateBooks, (x) =>
          returnNow(ctx, x.period)
        )
      ).filter((x) => x.unread);
      lateBooks.late.push(...lateRates);
    }
    const goneFrom = (one: FiledReturn) =>
      goneSince(
        fyo,
        filed,
        one,
        lateBooks,
        unread.map((x) => x.period),
        (upTo) =>
          importsLeft && {
            ...importsLeft,
            left:
              importsLeft.left +
              (customs?.slips ?? [])
                .filter((s) => s.day <= upTo && !('on' in s.place))
                .reduce(
                  (n, s) => n + s.vat - s.had.reduce((m, h) => m + h.vat, ZERO),
                  ZERO
                ),
          }
      );
    if (!ownRecord)
      for (const one of filed.all)
        if (one.to < p.fromDate && higher.isOpen(one.period))
          gone.push(await goneFrom(one));
    const goneOwn = chained && filed.own ? await goneFrom(filed.own) : null;
    const unclear = below33311
      ? await unclearBelow(
          fyo,
          {
            ...{ filed, outputs, held: allHeld, periodStart },
            inputs: vatBooks.inputs,
            old: await oldBelowOf(ctx, p.kind),
            formFrom: VAT_RETURN_FORM_FROM,
            below33311,
          },
          // With its own record, what that can't tell is named here as well.
          ownRecord ? addDays(p.toDate, 1) : p.fromDate,
          p.fromDate
        )
      : { vat: [], in22: [] };
    unclear.vat.push(
      ...(await maybeLate(
        fyo,
        { filed, ...vatBooks, below33311 },
        ownRecord ? addDays(p.toDate, 1) : p.fromDate
      ))
    );
    unclear.vat.sort((a, b) => a.period.localeCompare(b.period));
    if (filed.own) vatBooks.late.push(...salesToSay(await belowIn(filed.own)));
    // Where the books differ from what was filed: the return it begins with.
    if (
      !ownRecord &&
      !numbers &&
      filedBefore &&
      given22 === null &&
      !foreignBooks &&
      // With VAT unpaid, the books are as low as what was filed (issue 435).
      (unpaid22 > ZERO || fromLedger22 !== lineOr0(filedBefore.first, '43'))
    ) {
      const older = await filedWithOlder22(ctx, filed, filedBefore);
      if (older) issues.unshift(older);
    }
    issues.push(...unclearIssues(unclear));
    if (!ownRecord)
      issues.push(
        ...statedBeforeIssues(await statedNotIn22()),
        ...(saved
          ? []
          : statedOtherIssues(
              statedBefore(await statedIn(ctx), (key) => {
                const { fromDate, toDate } = vatPeriod(key);
                return fromDate <= p.toDate && toDate >= p.fromDate;
              })
            ))
      );
    if (filed.all.length || filed.own || filed.leftOut.length)
      issues.push(
        ...leftOutIssues(filed.leftOut),
        ...(ownRecord
          ? isFiledAsNow || issues.some(isFiledAsBefore)
            ? []
            : differsIssue(
                ownRecord,
                await namedIn(ownRecord),
                await belowIn(ownRecord),
                foreignBooks
                  ? ratesElsewhere(filed.all, ownRecord)
                  : await laterHasOf(fyo, filed, ownRecord, vatBooks),
                foreignBooks
                  ? null
                  : await inCreditOf(fyo, filed, ownRecord, {
                      ...vatBooks,
                      below33311,
                    }),
                foreignBooks ? undefined : treatedOf(across, boughtBefore)
              )
          : [
              // Issue 419: there [22] isn't from the books; notFilled says it.
              ...(numbers || isOldBelow
                ? []
                : carriedIssues(filed, {
                    from: p.fromDate,
                    before: periodKey(lastPeriod, dayBefore(p.fromDate)),
                    record: filedBefore,
                    given: given22,
                    books: foreignBooks ? null : fromLedger22,
                    // Of each return before: it goes on from one [43] to the next.
                    leftOut: later.reduce(
                      (n, { below: x }) =>
                        !x ? n : x.way === 'against' ? n + x.left : n - x.left,
                      ZERO
                    ),
                    named: notCounted,
                  })),
              ...laterIssues(later),
              ...countedIssues(filed, p.fromDate),
              ...higherIssues(
                filed,
                p.fromDate,
                higher,
                later,
                gone,
                foreignBooks
              ),
            ])
      );
    const sinceOwn =
      ownRecord &&
      (await laterOf(
        fyo,
        filed,
        ownRecord,
        vatBooks,
        () =>
          Promise.resolve({
            indicators,
            fctInput: {
              ...{ vat24: money(fctVat), billVatLeftOut },
              rows: fctRows,
            },
          }),
        true
      ));
    // Issue 470: what the owner answered on entries that would be asked about.
    let entriesSaid: EntryState[] = [];
    if (foreignBooks && ownRecord) {
      const changes = await vatBooks.ratesChanged(ownRecord);
      issues.push(...ratesOwn(ownRecord.period, changes));
      entriesSaid = entryStates(ownRecord, recordsOf(filed), changes).filter(
        (x) => x.answer
      );
    } else
      issues.push(
        ...ratesBefore(
          ratesOf.map(({ period }, i) => ({
            period,
            all: rateChanges[i] ?? [],
          }))
        )
      );
    // As on the next return: what is from before the change to deduction.
    if (sinceOwn)
      issues.push(
        ...laterIssues(
          await withBeforeChange(fyo, [sinceOwn], {
            accounts: new Set(inputs),
            not: inUse.parties,
            nextOpen,
          })
        )
      );
    if (fctUndecided.length)
      issues.push({
        code: 'FCT_UNDECIDED',
        parties: [...new Set(fctUndecided.map((x) => x.party))],
        message: `Not in [23]/[24] until the accountant decides (as get_fct_return): ${fctUndecided
          .map(
            (x) =>
              `${String(x.party)} in ${String(x.month)} (${(
                x.missing as string[]
              ).join(', ')})`
          )
          .join('; ')}.`,
      });
    if (contractorsGone.length)
      issues.push({
        code: 'FCT_SAVED_CONTRACTOR_GONE',
        parties: contractorsGone,
        message: `${contractorsGone.join(', ')} ${
          contractorsGone.length === 1 ? 'is' : 'are'
        } on the owner's saved list of foreign contractors but no longer a party: left out. The owner can save the list again on the VAT return page.`,
      });
    // #128 (task fc1): the owner's picker: every party marked as a foreign
    // contractor, every party with VAT withheld on its payable in the
    // period, and the list in use, each with its stored terms.
    const withheldHere = new Set<string>([
      ...tie.differences
        .filter((d) => d.payableParties && u(d.outputVat) > ZERO)
        .flatMap((d) => d.payableParties as string[]),
      ...tie.fct.entries
        .filter((e) => u(e.vatWithheld) > ZERO)
        .flatMap((e) => e.parties as string[]),
    ]);
    const stored = setup.terms;
    const candidateNames = [
      ...new Set([
        ...[...stored].filter(([, d]) => d.foreignContractor).map(([n]) => n),
        ...withheldHere,
        ...fctList.map((c) => c.party),
      ]),
    ].sort((a, b) => a.localeCompare(b));
    const fctCandidates = candidateNames.map((party) => {
      const d = stored.get(party);
      return {
        party,
        marked: Boolean(d?.foreignContractor),
        terms: d
          ? {
              vatGroup: d.vatGroup,
              // The percents in force on the period's last day.
              vatPercent:
                (d.vatGroup &&
                  FCT_VAT_RATES[d.vatGroup] &&
                  rateOn(FCT_VAT_RATES[d.vatGroup], p.toDate)?.percent) ??
                null,
              citLine: d.citLine,
              citPercent:
                (d.citLine &&
                  FCT_CIT_RATES[d.citLine] &&
                  rateOn(FCT_CIT_RATES[d.citLine], p.toDate)?.percent) ??
                null,
              priceIncludesTax: d.priceIncludesTax,
              treatyCitReliefPercent: d.treatyCitReliefPercent,
            }
          : null,
        notDecided: FCT_TERMS.filter(
          ([k]) => d?.[k] === null || d?.[k] === undefined
        ).map(([, words]) => words),
        withheldInPeriod: withheldHere.has(party),
        inUse: fctNamed.has(party),
      };
    });
    // An entry of its own can have booked it, by its links.
    const apart =
      fctVat > ZERO
        ? await contractorVatBooked(
            fyo,
            accounts,
            allContractors,
            tie.fct.entries
              .filter((e) => u(e.vatWithheld) > ZERO)
              .map((e) => String(e.name)),
            tie.fct.entries
              .filter((e) => e.schemaName === 'JournalEntry')
              .map((e) => String(e.name))
          )
        : null;
    // What names them on a payable line, but for those counted by their links.
    const onTheirs = tie.fct.entries
      .filter(
        (e) =>
          !(
            e.schemaName === 'JournalEntry' && apart?.byLink.has(String(e.name))
          )
      )
      .map((e) => ({
        vat: u(e.inputVat),
        // On books in another currency, read in đồng with its own rate.
        inDong:
          foreignBooks &&
          fctUsedRefs.has(
            refKey({
              referenceType: String(e.schemaName),
              referenceName: String(e.name),
            })
          ),
      }));
    const fctInput = foreignBooks
      ? [...fctSources.values()]
          .filter((d) => fctUsedRefs.has(refKey(d)))
          .reduce((n, d) => n + u(d.byAccount[inAccount.name]), ZERO)
      : ZERO;
    const inBooks = onTheirs
      .filter((e) => !e.inDong)
      .reduce((n, e) => n + e.vat, apart?.booked ?? ZERO);
    const bookedApart =
      foreignBooks && apart && apart.withheld > ZERO
        ? // Withheld in đồng, booked in the books' currency: the same part.
          roundHalfAwayFromZero((inBooks * fctVat) / apart.withheld)
        : inBooks;
    const on1331 = fctInput + bookedApart;
    // Issue 402 (BU): one without a link that may be it, by its amount.
    const lastDay = dayBefore(p.fromDate > tomorrow ? p.fromDate : tomorrow);
    const maybe =
      apart && theirVat && on1331 <= fctVat
        ? maybeBooked(
            await contractorVatOff1331(
              fyo,
              accounts,
              await billsLeftOut(
                fyo,
                setups,
                VAT_RETURN_FORM_FROM,
                addDays(lastDay, 1)
              ),
              lastDay,
              new Set(
                [...allContractors].filter(
                  (x) => groups.get(x) !== 'notSubject'
                )
              ),
              (
                await withheldIsDeducted(fyo, eve, inUseBy, groups)
              ).deducts
            ),
            new Set(withheldHere),
            p.fromDate,
            fctVat - on1331
          )
        : [];
    if (
      apart &&
      (on1331 !== fctVat || apart.against33311.length || maybe.length)
    )
      issues.push({
        code: 'FCT_VAT_NOT_ON_1331',
        basis: 'secondary',
        inReturn: money(fctVat),
        on1331: money(on1331),
        ...(apart.entries.length ? { entries: apart.entries } : {}),
        ...(apart.against33311.length
          ? { against33311: apart.against33311 }
          : {}),
        ...(apart.notCounted.length ? { notCounted: apart.notCounted } : {}),
        ...(maybe.length
          ? { maybe: maybe.map((x) => ({ ...x, amount: money(x.amount) })) }
          : {}),
        message: [
          `[24] holds ${money(
            fctVat
          )} of VAT withheld for foreign contractors. On 1331 or 1332 for it is ${money(
            on1331
          )}, by their entries and by those linked to the payment or the bill${
            apart.entries.length ? ` (${apart.entries.join(', ')})` : ''
          }.`,
          on1331 === fctVat
            ? "That is all of it: don't book another."
            : on1331 > fctVat
            ? "More than was withheld: look for a deduction booked twice, and don't book another."
            : maybe.length
            ? "The rest isn't booked by such an entry. Until it is, [22] of later periods from the books adds it (CONTRACTOR_VAT_ADDED_TO_22)."
            : "The rest isn't booked: look first for an entry without such a link, then book it as JOURNAL_RECIPES section 7b says. Until then [22] of later periods from the books adds it (CONTRACTOR_VAT_ADDED_TO_22).",
          ...maybe.map(({ entry, amount, twice, linked }) =>
            twice
              ? `${entry} put ${money(amount)} on 1331${
                  linked ? LINKED_ELSEWHERE : NAMES_NOBODY
                }, the same amount: it may be the same VAT booked twice, or VAT withheld later and booked in advance. Ask the owner; if it is there twice, have one of the two cancelled: ${entry}, as the other says what it is for.`
              : `${entry} put ${money(amount)} on 1331${
                  linked ? LINKED_ELSEWHERE : NAMES_NOBODY
                }: it may be that deduction. Ask the owner first. If it is, don't book another: cancel ${entry} and draft it again with a link to the entry that withheld the tax; each step needs approval.`
          ),
          ...(fctVat > on1331 &&
          maybe.reduce((n, x) => n + x.amount, ZERO) > fctVat - on1331
            ? [
                "Not all of these can be it: together they are more than what isn't booked. Another may be the same VAT booked twice, or the company's own.",
              ]
            : []),
          ...(apart.against33311.length
            ? [
                `${apart.against33311.join(
                  ', '
                )} debits 1331 against 33311, which owes the same VAT twice: it should credit the account that holds the VAT as a cost. Have it cancelled before you book another.`,
              ]
            : []),
          ...(apart.notCounted.length
            ? [
                `${apart.notCounted.join(
                  ', '
                )} is linked and debits 1331 or 1332, but also has money, another tax or another party on it, so it isn't counted: check it before you book another.`,
              ]
            : []),
        ].join(' '),
      });

    const afterCut = [
      ...(await vatCutListed(fyo, 'sales', sales.rows)),
      ...(await vatCutListed(fyo, 'purchase', purchases.rows)),
    ];

    // Issue 455: named for [37] or [38], and in no figure until it is stated.
    // A return that is filed has its own.
    const namedFor = ownRecord
      ? []
      : namedLines(issues).filter((x) => st[x.line] === null);

    return {
      preview: VAT_RETURN_PREVIEW_NOTE,
      form: '01/GTGT',
      source: VAT_RETURN_SOURCE,
      period: args.period,
      declares: p.kind === 'month' ? 'monthly' : 'quarterly',
      periodLabel: p.label,
      fromDate: p.fromDate,
      toDate: p.toDate,
      // issue 109 F: the form and the tax, the same day.
      deadline: await returnDeadline(ctx.fyo, p.kind, p.toDate),
      // Task vn12 (#116): the days in tax group 1 or 2, which the figures
      // include though they pay VAT as a % of revenue.
      ...(percent.spans.length ? { percentOfRevenueDays: percent.spans } : {}),
      // Issue 287: the days on the direct method, in the figures too.
      ...(percent.direct.length ? { directMethodDays: percent.direct } : {}),
      ...ownDeclaration(percent.own, {
        purchases: theirBills.theirs,
        // Not when [22] is stated, or the books have no credit to take in.
        purchasesIn22:
          foreignBooks || st[22] !== null || fromLedger22 <= ZERO
            ? null
            : await theirInputVatBefore(fyo, inputs, p.fromDate, money),
        purchasesBack: theirBills.keptBack,
        purchasesWithVat: theirBills.kept,
        sales: theirSales.theirs,
        salesWithVat: theirSales.kept,
      }),
      ...(await vatMethodNotSaved(ctx.fyo, p.fromDate, p.toDate)),
      currency: sales.currency,
      indicators: shownLines,
      // Issue 403: this return as the owner recorded it. No line above has it,
      // but [37] and [38], which the books don't have (issue 455).
      ...(ownRecord ? { filed: filedSaid(ownRecord) } : {}),
      ...(entriesSaid.length
        ? {
            entriesAnswered: entriesSaid.map(({ of, period, on, answer }) => ({
              ...{ of, period, on, answer },
            })),
          }
        : {}),
      ...(vatBooks.late.length || goneOwn?.items.length
        ? {
            lateDocuments: [
              ...vatBooks.late.map(lateSaid),
              ...(goneOwn?.items ?? []).map(goneSaid),
            ],
          }
        : {}),
      // Issue 427: how much of [28] is on accounts below 33311.
      ...(vatBooks.below33311
        ? {
            below33311: {
              accounts: outputs.slice(1),
              // From before it counted: its return can have been without.
              ...(!ownRecord &&
              (await oldBelowOf(ctx, p.kind)).includes(p.fromDate)
                ? { old: true }
                : {}),
              vat: money(
                vatBelow(
                  (
                    await salesBelow33311(
                      fyo,
                      { from: p.fromDate, to: p.toDate },
                      Infinity,
                      outputs,
                      allHeld
                    )
                  ).still
                )
              ),
            },
          }
        : {}),
      // #128 (task fc1): where fctContractors came from, and the picker.
      choices: {
        note: VAT_FCT_CHOICES_NOTE,
        fctContractors: fctChoice,
        ...(from37 ? { adjustmentDown: from37 } : {}),
        ...(from38 ? { adjustmentUp: from38 } : {}),
      },
      fctCandidates,
      reducedRate: {
        rate: '8',
        basis: 'secondary',
        invoices: eight.invoices,
        net: money(eight.net),
        vat: money(eight.vat),
        tenPercent: {
          invoices: ten.invoices,
          net: money(ten.net),
          vat: money(ten.vat),
        },
        note: 'The form has no 8% line; these are in [32]/[33] with their reduced tax (a secondary source; the reduction decree’s appendix is not produced here).',
      },
      ...(afterCut.length
        ? { vatCut: { note: VAT_CUT_LISTED_NOTE, invoices: afterCut } }
        : {}),
      // Issue 258: on which of two returns their VAT belongs is asked.
      ...(across ? { salesAcross: across } : {}),
      ...(boughtBefore ? { boughtBefore } : {}),
      // Issue 289: the company's own sales templates, counted by their rate.
      ...(ownTemplates.length ? { ownTemplates } : {}),
      // Issue 381: the owner's answers about cars on this return's bills.
      ...(carLimits?.bills.length
        ? {
            carLimit: await withCarEntry(
              fyo,
              carLimits.bills,
              readCars,
              foreignBooks
            ),
          }
        : {}),
      ...(changes ? { changes } : {}),
      // Issue 298: named, taken off or on other terms since it was due.
      ...(contractorChanges ? { contractorChanges } : {}),
      purchasesWithoutVat: withoutVat,
      // Issue 293: named only; no figure above counts it.
      // Issue 298: nor the VAT that a contractor's bill doesn't deduct.
      notByBank: await bankListWithout(
        await vatNotByBank(fyo, args.period),
        inUse,
        args.fctContractors === undefined ? setups : null,
        p.kind
      ),
      ...(purchases.vatInCost
        ? {
            vatInCost: {
              ...purchases.vatInCost,
              message: `${purchases.vatInCost.invoices} purchase invoice(s) dated on a day the company couldn't deduct VAT: their VAT (${purchases.vatInCost.vat}) is in the cost and not in [24] or [25]; their value without VAT (${purchases.vatInCost.net}) is in [23].`,
            },
          }
        : {}),
      // agent r186 (lead's answer B(i)): FCT VAT as input, secondary.
      fctInput: fctList.length
        ? {
            basis: 'secondary',
            base23: money(fctBase),
            vat24: money(fctVat),
            billVatLeftOut,
            rows: fctRows,
            undecided: fctUndecided,
            ...(taxDays ? { taxDays } : {}),
            read: FCT_INPUT_READ,
            caveat: FCT_INPUT_CAVEAT,
          }
        : null,
      // Issue 455: "not in the books: 0" isn't true beside a named amount.
      notFilled: notFilled.filter(
        ({ ids }) => !namedFor.some((x) => ids[0] === x.line)
      ),
      ledger: {
        ...tie,
        ...(foreignBooks
          ? {
              currency,
              basis:
                'invoice VAT as posted in the books currency; the form is in VND',
            }
          : {}),
      },
      ...(foreignBooks
        ? {
            vndFrom: {
              asEntered:
                (sales.vndFrom?.asEntered ?? 0) +
                (purchases.vndFrom?.asEntered ?? 0) +
                [...fctSources.values()].filter((d) => d.basis === 'asEntered')
                  .length,
              converted:
                (sales.vndFrom?.converted ?? 0) +
                (purchases.vndFrom?.converted ?? 0) +
                [...fctSources.values()].filter((d) => d.basis !== 'asEntered')
                  .length,
              documents: [
                ...(sales.vndFrom?.documents ?? []),
                ...(purchases.vndFrom?.documents ?? []),
                ...fctSources.values(),
              ],
            },
          }
        : {}),
      ...(namedFor.length ? { namedFor } : {}),
      ...((namedFor.length || isChanged) && companyTodaySync(fyo) > p.toDate
        ? { statePage: statePage(args.period, namedFor) }
        : {}),
      issues,
      note: `Read from the VAT lists (get_vat_invoice_list, by posting date) and the ledger. ${VAT_RETURN_PREVIEW_NOTE}`,
    };
  },
};
