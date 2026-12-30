/**
 * Pacioli (#109 part 2, agent r182, preview): `get_cit_quarters`, Vietnam's
 * provisional corporate income tax by quarter for a year: what each
 * quarter set aside on 3334, what was paid for it and when, against the
 * year's estimate, with the warning when the four quarters fall short of
 * the share the rules require. Read-only; 03/TNDN (the annual
 * finalisation) is not produced.
 *
 * Read in Circular 89/2026/TT-BTC's signed text:
 * - Art. 21.1(a) (p. 42): CIT is paid provisionally by quarter and
 *   finalised yearly; the general case files no quarterly return (Art.
 *   21.4 c.1.1 etc. say "không phải nộp hồ sơ khai thuế quý"), so this is a
 *   payment schedule, not a form;
 * - Art. 21.3 (p. 45): (a) provisional payment follows Art. 24 of Decree
 *   252/2026/NĐ-CP; (b) each quarter's amount from the quarter's results;
 *   (c) what was paid provisionally is set against the year's finalised
 *   tax.
 *
 * Read in Decree 252/2026/NĐ-CP's signed text (Official Gazette No. 401, p.
 * 49; issue 109 F, task vn11; regional/vnTaxDeadlines.ts): Art. 24(2), each
 * quarter is paid by the last day of the next quarter's first month; Art.
 * 24(3)(a), the four quarters' payments must reach 80% of the year's
 * finalised tax; Art. 24(3)(b), late-payment interest on what is short, from
 * the day after the fourth quarter's last day until it is paid. So the 80% is
 * measured on that day; a later payment isn't dropped, it is what has been
 * paid of the shortfall since (`paidLate`, `stillShort`). A quarter that ended before 1 July 2026 has no date: the
 * decree it fell under wasn't read.
 *
 * From the ledger, 3334 in the year, and payments to the end of the next:
 * - set aside: 3334 credited against 821 (agent r186: only 821), by the
 *   entry's quarter; debited against an expense, a reduction;
 * - paid: 3334 debited with money leaving bank or cash, whatever else is in
 *   the entry (issue 400, cit/citPayments.ts). Payments settle the
 *   oldest amount first (the opening balance, an earlier year's tax booked
 *   in Q1 when stated, then Q1, Q2 …), so each quarter shows what was paid
 *   and what not yet; a payment after 31 December settles only this year's
 *   open amounts, named `paidAfterYearEnd`;
 * - money that comes back on 3334 takes back what was paid;
 * - anything else on 3334 is a difference, named with its reason (`ties`
 *   false when it is dated in the year).
 *
 * An earlier year's finalisation shortfall is usually booked Dr 821 /
 * Cr 3334 in Q1 (r183, verifier r137 S3-2): it isn't this year's
 * provisional tax, and paying it would meet the 80% for the year. Stated
 * as `priorYearInQ1`, it is taken out of Q1 and the 80%; unstated, the 80%
 * line carries a caveat and Q1's set-aside entries are named.
 *
 * #130 (task set2b): not passed, `priorYearInQ1` is the owner's amount
 * saved for the year on the CIT return page, as get_cit_return reads it;
 * `choices` says which. The saved amounts are read from the model, not
 * agent-tools/citReturnChoices.ts, which imports `amountArg` from here.
 */
import { taxDeadline } from 'regional/vnTaxDeadlines';
import type { TaxDeadline } from 'regional/vnTaxDeadlines';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { savedCitReturnChoices } from 'models/regionalModels/vn/citReturnChoices';
import { savedFctChoices } from 'models/regionalModels/vn/fctReturnChoices';
import { parseUnits, Units, WHOLE, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { vatMethodNotSaved } from '../vatMethod';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import { CitVndFigures, prepareCitVnd, citVndIssues } from '../cit/vndFigures';
import {
  Back,
  LeftOut,
  leftOutWords,
  linkedEntries,
  maybeContractors,
  mayPay,
  moneyBackIn,
  Paid,
  paymentIn,
  PaymentRead,
  takeBack,
} from '../cit/citPayments';
import { requireVietnam } from './payroll';
import { TAX_RETURN_PREVIEW_NOTE } from './pitReturn';
import { citExemptionCheck } from './citExemption';
import { assertMicroCitReturnYear } from '../cit/incomeStatement';
import { organizationTypeOn } from 'models/organizationType';
import { FIRST_YEARS_CODE, firstYearsIssue } from '../firstYears';
import {
  accountKinds,
  docRow,
  inDayOrder,
  moneyOut,
  onlyAgainst,
  owedBefore,
  TaxDoc,
  taxDocs,
  taxMoney as money,
} from './taxLedger';

export const CIT_ACCOUNT = '3334';
/** Decree 252/2026/NĐ-CP Art. 24(3)(a), the signed text. */
export const CIT_PROVISIONAL_SHARE = { percent: 80, basis: 'read' };

export const CIT_QUARTERS_SOURCE = {
  read: 'Circular 89/2026/TT-BTC, the signed text: Art. 21.1(a) p. 42 (provisional by quarter, finalised yearly); Art. 21.3 p. 45 (provisional payment per Art. 24 of Decree 252/2026/NĐ-CP; the quarter’s amount from its results; paid amounts set against the finalisation). Decree 252/2026/NĐ-CP, the signed text (Official Gazette No. 401, p. 49): Art. 24(2), each quarter paid by the last day of the next quarter’s first month; Art. 24(3)(a), the four quarters must reach 80% of the finalised tax; Art. 24(3)(b), late-payment interest on the shortfall from the day after the fourth quarter’s last day.',
  notRead:
    'The rule for quarters that ended before 1 July 2026 (Decree 126/2020/NĐ-CP): they are given no date.',
};

/** The first year this reads (Circular 89/2026). */
const FIRST_YEAR = 2026;
type PaidRow = { name: string; date: string; amount: string };
const pos = (v: Units) => (v > ZERO ? v : ZERO);
const sumOf = (xs: Units[]) => xs.reduce((a, b) => a + b, ZERO);
/** Money that came back after the year, by entry: off the year, or off later. */
interface BacksRead {
  own: Map<string, Units>;
  next: Map<string, Units>;
}

/** r183 (S3-2): the caveat on the 80% line. */
export const CIT_PRIOR_YEAR_CAVEAT =
  'An amount set aside on 3334 against 821 early in the year may be an earlier year’s tax: the finalisation shortfall is usually booked in Q1, before that year’s finalisation is due. It isn’t this year’s provisional tax, and its payment would count toward this year’s 80%. State it as priorYearInQ1 to leave it out.';

const cit = s.object({
  year: s.int({
    min: FIRST_YEAR,
    max: 2100,
    description:
      'The tax year (calendar). From 2026, the first year finalised under Circular 89/2026.',
  }),
  annualEstimate: s.optional(
    s.string({
      max: 40,
      isAmount: true,
      description:
        'The year’s estimated CIT, in đồng (0 or more): the 80% check is measured against it. Optional (agent r186): without it, or annualFinalised, the quarters are read and the 80% isn’t measured.',
    })
  ),
  annualFinalised: s.optional(
    s.string({
      max: 40,
      isAmount: true,
      description:
        'The year’s CIT as finalised (03/TNDN), once known: the 80% check uses it instead of the estimate.',
    })
  ),
  priorYearInQ1: s.optional(
    s.string({
      max: 40,
      isAmount: true,
      description:
        'r183: the part of Q1’s set-aside that is an earlier year’s tax (a finalisation shortfall booked in Q1), in đồng: left out of Q1 and the 80%, and settled before Q1.',
    })
  ),
  citAccount: s.optional(
    s.string({ max: 40, description: 'The CIT payable account; default 3334.' })
  ),
  fctPayments: s.optional(
    s.array(s.string({ min: 1, max: 140 }), {
      max: 500,
      description:
        "agent r186 (#109): the payments from 3334 (Dr 3334 against bank or cash, by document name, e.g. a journal entry's) that pay a foreign contractor's CIT withheld, not the company's own: left out of the quarters, the 80% and 03/TNDN's G2, and listed. An empty list says there are none. Unstated while the year withholds CIT for a party on 3334: issue CIT_FCT_PAYMENTS_UNSTATED. #128 (task fc1): not passed, the payments the owner saved for the year on the CIT quarters page.",
    })
  ),
});
type CitArgs = InferShape<typeof cit.shape>;

export const CIT_QUARTERS_CHOICES_NOTE =
  'priorYearInQ1 passed in the call wins; otherwise it is the owner’s amount saved for the year on the CIT return page; neither: none. Pass "0" for none over a saved amount. fctPayments likewise: passed wins (an empty list: none); otherwise the payments the owner saved for the year on the CIT quarters page; neither: none.';

/**
 * #128 (task fc1): a payment that may pay a foreign contractor's CIT: it
 * debits 3334 with money leaving bank or cash, whatever else is in the entry
 * (issue 400): the contractor's VAT is often paid with it, and a contractor
 * can be settled in one voucher (verify2 r119 M1). The read and the owner's
 * save check the same way.
 */
export function paysFctOf(kinds: { money: Set<string> }) {
  return (doc: TaxDoc) =>
    doc.owed < ZERO && !doc.opening && moneyOut(doc, kinds.money) > ZERO;
}

/**
 * #128 (task fc1): the payments from the CIT account that may pay a
 * contractor's CIT for `year` (dated in it, or after it up to the read's
 * limit), from the books, so the owner's save can check its names in any
 * books currency.
 */
export async function fctPaymentCandidates(
  fyo: ToolContext['fyo'],
  year: number,
  code = CIT_ACCOUNT
): Promise<TaxDoc[] | null> {
  const account = await getAccountByCode(fyo, code);
  if (!account) return null;
  const kinds = await accountKinds(fyo);
  const docs = await taxDocs(
    fyo,
    account.name,
    `${year}-01-01`,
    `${year + 1}-12-31`,
    kinds.payable
  );
  return docs.filter(paysFctOf(kinds));
}

export function amountArg(
  field: string,
  value: string | undefined
): Units | null {
  if (value === undefined) return null;
  const v = parseUnits(value);
  if (v === null || v < ZERO)
    throw fieldError(field, `"${value}" is not an amount of 0 or more`);
  return v;
}

/** Up to the next whole đồng (amounts here are 0 or more). */
const ceilWhole = (v: Units): Units =>
  v % WHOLE === ZERO ? v : (v / WHOLE + (v > ZERO ? 1n : 0n)) * WHOLE;

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) =>
  `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

/** Quarter q of year y: its dates, and its payment's last day. */
function quarter(y: number, q: number) {
  const first = (q - 1) * 3 + 1;
  const toDate = lastDay(y, first + 2);
  return {
    quarter: q,
    fromDate: `${y}-${pad(first)}-01`,
    toDate,
    deadline: taxDeadline('citProvisional', toDate),
  };
}

export const getCitQuartersTool: ReadTool = {
  name: 'get_cit_quarters',
  kind: 'read',
  description:
    'Vietnam (#109, preview): provisional corporate income tax by quarter for a `year` (from 2026), read-only, from 3334. Circular 89/2026 Art. 21: CIT is paid provisionally by quarter (no quarterly return) and finalised yearly. Per quarter: `setAside` (3334 credited against 821 in the quarter), `paid`, `paidAfterYearEnd` and `unpaid` (payments, Dr 3334 with money leaving bank or cash, whatever else is in the entry, settle the oldest amount first: the opening balance, `priorYearInQ1` when given, then Q1 …; one after 31 December settles only this year’s open amounts, and first the next year’s quarter that its links name; #235: one whose issue-231 links name a quarter’s set-aside entry settles that quarter first, `linkedTo` on its row). Each quarter’s `dueOn` is its payment’s last day (Decree 252/2026 Art. 24(2); null for a quarter that ended before 1 July 2026); `deadline.date` is the fourth quarter’s, and `deadline.note` says what it leaves out (public holidays). `yearTotals`: the provisional payments against `annualEstimate` (and `annualFinalised` when given; with neither, the 80% isn’t measured: `requiredShare` and `meetsShare` null), with issue CIT_PROVISIONAL_SHORT when they are below 80% of it (Decree 252/2026 Art. 24(3): interest on the shortfall from the day after `deadline.date`; `shortfall` is what was short on that day, `paidLate` what was paid after it and `stillShort` what is left, null with `otherPaid` while a payment of the next year may be for the rest of this year’s tax: the next year’s saved `priorYearInQ1` settles that, and is given as `restOfYear`; `meetsShare` is as of that day; with an exemption issue it names it, `exemptionIssue`, since an exempt company owes no provisional tax). An earlier year’s finalisation shortfall booked in Q1 isn’t this year’s: state it as `priorYearInQ1` to leave it out of the 80%; otherwise the 80% line carries a `caveat` and issue CIT_Q1_MAY_INCLUDE_PRIOR_YEAR names Q1’s set-asides. `ledger` ties 3334 for the year: opening + set aside + FCT withheld − paid in the year − FCT paid = closing, naming any other entry (`ties` false, issue LEDGER_DIFFERS; an entry against an expense other than 821 is one). Issue 400: `ledger.differences` gives what isn’t counted, an entry or a `part` of one, with its `reason` and `why`: opening, reduced (it also lowers 821), notFromBank, moneyIn, against (what stands against other `accounts` than money), contractors, nothingToTakeBack, notSetAside; one dated after the year (`afterYearEnd`) while tax of the year is open. Such a debit may still be a payment: before the Human pays what shows as unpaid, have them look at the payment slip. CIT_PAYMENT_CHECK: a payment is counted, and a part of its entry stands against another account, so ask whether the tax was paid. Money that comes back on 3334 (`ledger.broughtBack`) takes back what was paid: an overpaid opening first (`openingOwed.takenBack`), then the payment its links name, then the latest (`takenBack` on its row). When it was a payment of the year before, that tax is owed again: `openingOwed.reopened`, with what is left of it in `unpaid` (`ofEarlierYear` on the row: its links name an earlier year’s payment, so it is off no payment of this one; when that year is two or more back, it is only named, nothingToTakeBack, and the tax it had paid is owed again: tell the Human). On books in another currency a payment is the đồng that left, shared over the entry’s taxes by their amounts in the books: CIT_PAYMENT_SHARED, so take the amount for the return from the payment slip. agent r186: CIT withheld for a party (3334 credited in a document with a party’s payable and no 821 line: a foreign contractor’s tax, 01/NTNN) is listed in `ledger.fct.withheld`, never set aside; its payments to the state look like the company’s own, so `fctPayments` names them, each a debit to 3334 with money leaving bank or cash (left out of the quarters, the 80% and G2, listed in `ledger.fct.payments`; one first settles what the opening balance holds of the contractors’ tax of the year before, `ofOpening` and `openingOwed.contractors`; the company’s own overpayment by then is `openingOwed.overpaid`; the list saved for either year counts). While the year withholds and `fctPayments` is unstated, issue CIT_FCT_PAYMENTS_UNSTATED; and while 3334 holds tax that isn’t against 821 and nobody has said which payments are the contractors’ (or the owner’s list was saved before the entry), an entry with lines besides money isn’t counted (`reason` contractors): ask the owner to say it on the CIT quarters page, also when there is none. `annualFinalisation`: what 03/TNDN would need from the books (not produced). `exemption`: Decree 141/2026 Art. 2 (basis "reproduction"): the prior year’s total revenue (B02-DNN lines 10 + 21 + 31; that year’s own form: B02-DN 10 + 22 + 31 on Circular 99, B02-DNSN line 01 for a micro-enterprise, #116) against 1 billion đồng, issue CIT_MAY_BE_EXEMPT at or below it (CIT_EXEMPTION_CHECK when the prior year has nothing booked; CIT_EXEMPTION_PRIOR_TT132, with `priorYearRevenue` null and `priorTt132` the years, for a micro-enterprise whose prior year is a fiscal year on Circular 132, which has no B02-DNSN: take its revenue from the statements filed for it); never applied to the figures, since a subsidiary or linked company of a non-exempt one is excluded and only the owner knows. `preview` in every answer. #130 (task set2b): `priorYearInQ1` not passed is the owner’s amount saved for the year on the CIT return page (as get_cit_return reads it; "0" passed: none); `choices.priorYearInQ1` gives its value and `from`: argument, saved (with savedOn and actionId) or none. A saved amount above Q1’s set-aside is refused with details.savedChoice and savedValue. Vietnamese companies: form and tax-payment allocations remain VND. Foreign books use each source document’s VND figures; ledger.currency identifies the separate books-currency ledger check. Missing rates refuse together and histories are in vndFrom. #128 (task fc1): `fctPayments` not passed is the list the owner saved for the year on the CIT quarters page (an empty list passed: none); `choices.fctPayments` says which (argument, saved with savedOn and actionId, or none), a saved payment no longer one is left out with issue FCT_SAVED_PAYMENT_GONE (its `payments` and the CIT `account`), and `ledger.fct.candidates` lists the payments that could be one. #116 piece 5: a micro-enterprise’s quarters are given for the years its CIT return is (get_cit_return’s refusals, the same details.reason: CIT_RETURN_TYPE_CHANGED, CIT_RETURN_TT132_YEAR, CIT_RETURN_NO_TAX_GROUP, CIT_RETURN_TAX_GROUP_CHANGED, CIT_RETURN_CIT_ON_REVENUE, CIT_RETURN_FOREIGN_BOOKS). vatMethodNotSaved: the owner hasn\'t saved the VAT method, so VAT that belongs in the cost may be missing from it: ask them once, as its message says.',
  input: cit,
  async run(ctx, args: CitArgs) {
    // #116 piece 5 (Product/UX S2-3): a micro-enterprise's quarters, for
    // the years its CIT return is given (get_cit_return's refusals).
    if (
      Number.isInteger(args.year) &&
      args.year >= 2026 &&
      (await organizationTypeOn(ctx.fyo, `${args.year}-12-31`)) === 'micro'
    )
      await assertMicroCitReturnYear(
        ctx.fyo,
        args.year,
        TAX_RETURN_PREVIEW_NOTE,
        'provisional CIT by quarter'
      );
    return readCitQuarters(ctx, args);
  },
};

export async function readCitQuarters(
  ctx: ToolContext,
  args: CitArgs,
  opts: {
    figures?: CitVndFigures;
    books?: boolean;
    /**
     * #235 (the tax calendar): read as at this day. Entries dated after it
     * are left out of the quarters, the payments and the ledger; the owner's
     * saved fctPayments are still checked against the whole read, so one
     * made after this day isn't named gone. The tool never passes it.
     */
    asOf?: string;
    /**
     * Issue 400 (the annual return): money that came back after this day, the
     * last one to file, changes nothing. What it would have taken off the
     * year is in `cameBackLater`.
     */
    backsUntil?: string;
    /** Issue 400: filled for the next year's reading (`yearBefore`). */
    tellBacks?: BacksRead;
  } = {}
): Promise<Record<string, unknown>> {
  const { fyo } = ctx;
  await requireVietnam(fyo, 'The provisional CIT by quarter', true);
  const foreign = booksCurrency(fyo) !== 'VND' && !opts.books;
  const estimate = amountArg('annualEstimate', args.annualEstimate);
  const finalised = amountArg('annualFinalised', args.annualFinalised);
  const code = args.citAccount ?? CIT_ACCOUNT;
  const account = await getAccountByCode(fyo, code);
  if (!account)
    throw new AgentToolError(
      'NOT_FOUND',
      `no account ${code} in this company's chart`,
      { field: 'citAccount', preview: TAX_RETURN_PREVIEW_NOTE }
    );
  const y = args.year;
  // #130 (task set2b): an argument wins; else the owner's saved amount
  // for the year; else none.
  const saved =
    args.priorYearInQ1 === undefined
      ? (await savedCitReturnChoices(fyo, y)).priorYearInQ1
      : null;
  const prior = amountArg('priorYearInQ1', args.priorYearInQ1 ?? saved?.value);
  const choices: Record<string, unknown> = {
    note: CIT_QUARTERS_CHOICES_NOTE,
    priorYearInQ1:
      args.priorYearInQ1 !== undefined
        ? { value: args.priorYearInQ1, from: 'argument' }
        : saved
        ? {
            value: saved.value,
            from: 'saved',
            savedOn: saved.savedOn,
            actionId: saved.actionId,
          }
        : { value: null, from: 'none' },
  };
  const qs = [1, 2, 3, 4].map((q) => quarter(y, q));
  const yearFrom = `${y}-01-01`;
  const yearTo = `${y}-12-31`;
  // Payments after the year may settle its open amounts.
  const readTo = `${y + 1}-12-31`;

  const kinds = await accountKinds(fyo);
  const figures = foreign
    ? opts.figures ?? (await prepareCitVnd(ctx, y, { citAccount: code }))
    : null;
  const opening = figures
    ? figures.opening(yearFrom)
    : await owedBefore(fyo, account.name, yearFrom);
  const allDocs = figures
    ? figures.taxDocuments(yearFrom, readTo)
    : await taxDocs(fyo, account.name, yearFrom, readTo, kinds.payable);
  const asOf = opts.asOf;
  const docs = asOf ? allDocs.filter((d) => d.date <= asOf) : allDocs;
  // agent r186: the payments the caller says pay a contractor's CIT.
  const paysFct = paysFctOf(kinds);
  for (const [i, n] of (args.fctPayments ?? []).entries()) {
    const doc = allDocs.find((d) => d.name === n);
    if (!doc || !paysFct(doc))
      throw fieldError(
        `fctPayments[${i}]`,
        `${n} is not a payment from ${code} dated ${yearFrom} to ${readTo} (debited, with money leaving bank or cash)`
      );
  }
  // #128 (task fc1): not passed, the payments the owner saved for the
  // year. One no longer a payment from 3334 in the year (cancelled, or
  // changed) is left out and named: it excludes nothing.
  const savedFct =
    args.fctPayments === undefined
      ? (await savedFctChoices(fyo, y)).fctPayments
      : null;
  const fctCandidates = docs.filter(paysFct);
  const fctGone = savedFct
    ? savedFct.value.filter(
        (n) => !allDocs.filter(paysFct).some((d) => d.name === n)
      )
    : [];
  const fctList =
    args.fctPayments ??
    (savedFct ? savedFct.value.filter((n) => !fctGone.includes(n)) : undefined);
  const fctNames = new Set(fctList ?? []);
  choices.fctPayments =
    args.fctPayments !== undefined
      ? { value: args.fctPayments, from: 'argument' }
      : savedFct
      ? {
          value: savedFct.value,
          from: 'saved',
          savedOn: savedFct.savedOn,
          actionId: savedFct.actionId,
          ...(fctGone.length ? { gone: fctGone } : {}),
        }
      : { value: null, from: 'none' };
  // verify2 r119 M1: withheld for a party only when 3334 is credited, the
  // document has a party's payable, and nothing in it is 821 (the
  // company's own CIT). The payable is usually debited: tax withheld on
  // paying the contractor (Dr 331 / Cr bank, 33311, 3334).
  const withheldForParty = (doc: TaxDoc) =>
    doc.owed > ZERO &&
    doc.payableParties.size > 0 &&
    [...doc.other.entries()].every(
      ([a, v]) => v === ZERO || !kinds.citExpense.has(a)
    );

  // Issue 400: tax on the account that may be a contractor's, and nobody has
  // said which payments are the contractors'. A list the owner saved before
  // the entry doesn't speak of it (`mayPay` has the months).
  const early = figures
    ? figures.taxDocuments(`${y - 1}-10-01`, `${y - 1}-12-31`)
    : await taxDocs(
        fyo,
        account.name,
        `${y - 1}-10-01`,
        `${y - 1}-12-31`,
        kinds.payable
      );
  const theirs = [...early, ...docs].filter((d) => maybeContractors(d, kinds));
  // The list of the payment's own year speaks of it, and so does that of the
  // year before: each year's page offers the payments of the next one too.
  const savedOf = async (year: number, mine: (d: TaxDoc) => boolean) =>
    args.fctPayments === undefined && docs.some(mine)
      ? {
          list: (await savedFctChoices(fyo, year)).fctPayments,
          docs: docs.filter(mine),
        }
      : null;
  const savedLists = [
    ...(savedFct ? [{ list: savedFct, docs }] : []),
    await savedOf(y - 1, (d) => d.date <= yearTo),
    await savedOf(y + 1, (d) => d.date > yearTo),
  ];
  // A list can name an entry that is no payment any more: not one of theirs.
  const isPayment = (d: TaxDoc) =>
    d.owed < ZERO && moneyOut(d, kinds.money) > ZERO;
  for (const x of savedLists)
    for (const d of x?.docs ?? [])
      if (isPayment(d) && x?.list?.value.includes(d.name)) fctNames.add(d.name);
  const saidOf = (d: TaxDoc) =>
    args.fctPayments !== undefined ||
    savedLists.some(
      (x) =>
        !!x?.list?.savedOn && d.date <= x.list.savedOn && x.docs.includes(d)
    );
  // What the opening balance holds of the contractors' tax: booked in the last
  // quarter of the year before, less what was paid of it then. A payment named
  // as theirs settles that first, so it leaves no hole that the company's own
  // payments would fill. The company's own tax can be overpaid in the same
  // balance, which then shows less than was overpaid, or less than is owed to
  // them. That much is known by its payment: one named as theirs, for which
  // they had no tax booked in this year.
  const namedBefore = new Set(
    (
      await Promise.all([y - 1, y - 2].map((x) => savedFctChoices(fyo, x)))
    ).flatMap((x) => x.fctPayments?.value ?? [])
  );
  let booked = ZERO;
  for (const d of [...early].sort(inDayOrder)) {
    if (maybeContractors(d, kinds) || (isPayment(d) && namedBefore.has(d.name)))
      booked += d.owed;
    if (booked < ZERO) booked = ZERO;
  }
  const inBalance = booked < pos(opening) ? booked : pos(opening);
  let hidden = ZERO;
  let theirsPaid = ZERO;
  const ofOpening = new Map<string, Units>();
  const itsDocs = docs.filter((d) => d.date <= yearTo).sort(inDayOrder);
  let thisYears = ZERO;
  for (const d of itsDocs) {
    if (!isPayment(d) || !fctNames.has(d.name)) continue;
    let left = -d.owed;
    const take = (most: Units) => {
      const x = left < pos(most) ? left : pos(most);
      left -= x;
      return x;
    };
    const first = take(inBalance + hidden - theirsPaid);
    thisYears += take(
      sumOf(
        itsDocs
          .filter((x) => x.date <= d.date && maybeContractors(x, kinds))
          .map((x) => x.owed)
      ) - thisYears
    );
    const more = take(booked - inBalance - hidden);
    hidden += more;
    theirsPaid += first + more;
    if (first + more > ZERO) ofOpening.set(d.name, first + more);
  }
  const theirsBefore = inBalance + hidden;
  const overpaidBefore = pos(-opening) + hidden;
  const heldBack = (d: TaxDoc) =>
    !saidOf(d) && theirs.some((x) => mayPay(d.date, x.date));

  const setAside = qs.map(() => ZERO);
  const entries: Record<string, unknown>[] = [];
  const payments: {
    date: string;
    amount: Units;
    after: boolean;
    within: Units;
    row: Record<string, unknown>;
  }[] = [];
  const differences: Record<string, unknown>[] = [];
  // Issue 400: left out after the year; named while the year has tax open.
  const leftOutLater: Record<string, unknown>[] = [];
  const backs: (Back & { inYear: boolean })[] = [];
  const toCheck: { doc: TaxDoc; read: PaymentRead }[] = [];
  const leaveOut = (
    doc: TaxDoc,
    reason: LeftOut,
    amount: Units,
    accounts: string[] = [],
    why = leftOutWords(reason, accounts, code)
  ) =>
    (doc.date <= yearTo ? differences : leftOutLater).push(
      docRow(doc, {
        amount: money(amount),
        reason,
        why,
        ...(accounts.length ? { accounts } : {}),
        ...(amount === (doc.owed < ZERO ? -doc.owed : doc.owed)
          ? {}
          : { part: true }),
        ...(doc.date > yearTo ? { afterYearEnd: true } : {}),
      })
    );
  // agent r186 (109q reading S3-3): CIT withheld for a party (a foreign
  // contractor's, on its payable) and the payments named as paying it.
  const fctWithheld: Record<string, unknown>[] = [];
  const fctPaid: Record<string, unknown>[] = [];
  let fctWithheldTotal = ZERO;
  let fctPaidInYear = ZERO;
  let closing = opening;
  for (const doc of docs) {
    const inYear = doc.date <= yearTo;
    if (inYear) closing += doc.owed;
    if (inYear && withheldForParty(doc)) {
      fctWithheldTotal += doc.owed;
      fctWithheld.push(
        docRow(doc, {
          kind: 'withheldForParty',
          parties: [...doc.payableParties].sort(),
        })
      );
    } else if (fctNames.has(doc.name)) {
      if (inYear) fctPaidInYear += -doc.owed;
      const before = ofOpening.get(doc.name);
      fctPaid.push(
        docRow(doc, {
          kind: 'fctPayment',
          afterYearEnd: !inYear,
          ...(before ? { ofOpening: money(before) } : {}),
        })
      );
    } else if (
      inYear &&
      onlyAgainst(doc, kinds.citExpense) &&
      doc.owed !== ZERO
    ) {
      const qi = Math.floor((Number(doc.date.slice(5, 7)) - 1) / 3);
      setAside[qi] += doc.owed;
      entries.push(
        docRow(doc, {
          quarter: qi + 1,
          kind: doc.owed > ZERO ? 'setAside' : 'reduced',
        })
      );
    } else if (doc.owed < ZERO && !onlyAgainst(doc, kinds.citExpense)) {
      // After the year too, but for tax reduced then: that is the next year's.
      const read = paymentIn(doc, kinds, heldBack(doc));
      if (read.paid > ZERO)
        payments.push({
          date: doc.date,
          amount: read.paid,
          after: !inYear,
          within: doc.within ?? ZERO,
          row: docRow(doc, {
            kind: 'payment',
            amount: money(read.paid),
            ...(doc.within ? { within: money(doc.within) } : {}),
          }),
        });
      if (read.rest > ZERO)
        leaveOut(doc, read.reason as LeftOut, read.rest, read.accounts);
      else if (read.against > ZERO) toCheck.push({ doc, read });
    } else if (moneyBackIn(doc, kinds) > ZERO) {
      const back = moneyBackIn(doc, kinds);
      if (heldBack(doc)) leaveOut(doc, 'contractors', doc.owed);
      else {
        backs.push({
          name: doc.name,
          date: doc.date,
          amount: back,
          links:
            doc.schemaName === 'JournalEntry'
              ? await linkedEntries(fyo, doc.name)
              : [],
          inYear,
        });
        if (doc.owed > back) leaveOut(doc, 'notSetAside', doc.owed - back);
      }
    } else if (inYear && doc.owed !== ZERO)
      leaveOut(
        doc,
        'notSetAside',
        doc.owed,
        [],
        `on ${code} but neither a CIT amount set aside or reduced (against 821) nor a payment (money leaving bank or cash)${
          onlyAgainst(doc, kinds.expense)
            ? ': against an expense other than 821, which may be a foreign contractor’s CIT the company bears (put the contractor’s payable on the entry) or a misposting'
            : doc.payableParties.size
            ? `: with a party's payable (${[...doc.payableParties].join(
                ', '
              )}); the company's own CIT or its payment belongs in an entry of its own, and a payment of a foreign contractor's CIT with the contractor's payable is named in fctPayments`
            : ''
        }`
      );
    // After 31 December only payments count (for this year's open
    // amounts); anything else there belongs to the next year.
  }
  const paidInYear =
    payments.filter((x) => !x.after).reduce((n, x) => n + x.amount, ZERO) -
    backs.filter((x) => x.inYear).reduce((n, x) => n + x.amount, ZERO);
  // Issue 400: what came back, off the payments it takes back.
  const paidRows = payments.map((p) => ({
    name: p.row.name as string,
    date: p.date,
    amount: p.amount,
  }));
  const names = new Set(paidRows.map((p) => p.name));
  // The year before has the last word on money that came back in this one and
  // whose entry names one of its payments. Its own reading says how much is
  // off its payments (`own`) and off this year's (`next`). Both name the same
  // payment, as its list has every payment up to the end of this year, and so
  // each one before the money came back. It asks the year
  // before it in turn, back to the first; each year goes by the choices saved
  // for it and by every entry, so neither `fctPayments` nor `backsUntil` is
  // passed on.
  let asked: BacksRead | null = null;
  const yearBefore = async (why: { name: string }[]) => {
    if (asked) return asked;
    const got: BacksRead = { own: new Map(), next: new Map() };
    try {
      await readCitQuarters(
        ctx,
        { year: y - 1, citAccount: args.citAccount, priorYearInQ1: '0' },
        { books: opts.books, asOf, tellBacks: got }
      );
    } catch (e) {
      if (!(e instanceof AgentToolError)) throw e;
      throw new AgentToolError(
        e.code,
        `For ${y - 1}, read because money came back in ${y} (${why
          .map((x) => x.name)
          .join(', ')}): ${e.message}`,
        { ...e.details, year: y - 1 }
      );
    }
    return (asked = got);
  };
  const elsewhere = backs.filter(
    (b) => b.links.length && !b.links.some((l) => names.has(l))
  );
  const earlierPays = elsewhere.length
    ? new Set(
        (
          await taxDocs(
            fyo,
            account.name,
            '2000-01-01',
            `${y - 1}-12-31`,
            kinds.payable
          )
        )
          .filter(isPayment)
          .map((d) => d.name)
      )
    : null;
  for (const b of elsewhere)
    if (b.links.some((l) => earlierPays?.has(l)))
      b.earlier =
        b.inYear && y > FIRST_YEAR
          ? b.amount - ((await yearBefore([b])).next.get(b.name) ?? ZERO)
          : b.amount;
  const tooLate = (x: { date: string }) =>
    !!opts.backsUntil && x.date > opts.backsUntil;
  const after = takeBack(
    paidRows,
    backs.filter((x) => !tooLate(x)),
    overpaidBefore
  );
  const inAll = backs.some(tooLate)
    ? takeBack(paidRows, backs, overpaidBefore)
    : after;
  if (opts.tellBacks) {
    const add = (to: Map<string, Units>, rows: Paid[] = []) =>
      rows
        .filter((x) => x.date > yearTo)
        .forEach((x) => to.set(x.name, (to.get(x.name) ?? ZERO) + x.amount));
    add(opts.tellBacks.own, after.opening);
    for (const p of payments)
      add(
        p.after ? opts.tellBacks.next : opts.tellBacks.own,
        after.by.get(p.row.name as string)
      );
  }
  const rowsOf = (all: Paid[]) =>
    all.map((x) => ({ ...x, amount: money(x.amount) }));
  const cameBackLater = [
    ...inAll.opening,
    ...payments
      .filter((p) => !p.after)
      .flatMap((p) => inAll.by.get(p.row.name as string) ?? []),
  ].filter(tooLate);
  for (const p of payments) {
    const by = after.by.get(p.row.name as string);
    if (!by) continue;
    p.amount = after.left.get(p.row.name as string) ?? ZERO;
    p.row.takenBack = rowsOf(by);
  }
  // A payment of the year before that came back in this one: its tax is owed
  // again on top of the opening balance, as that year's own reading has it.
  // What came off a balance overpaid on 1 January is that year's money too.
  const reopened: Paid[] = [];
  const beyond = after.beyond.filter((x) => x.date <= yearTo);
  if (beyond.length && y > FIRST_YEAR) {
    let left =
      sumOf([...(await yearBefore(beyond)).own.values()]) -
      sumOf(after.opening.map((x) => x.amount));
    for (const x of beyond) {
      const amount = left < x.amount ? left : x.amount;
      if (amount <= ZERO) break;
      reopened.push({ ...x, amount });
      x.amount -= amount;
      left -= amount;
    }
  }
  const owedAgain = reopened.reduce((n, x) => n + x.amount, ZERO);
  for (const x of after.beyond)
    if (x.amount > ZERO)
      leaveOut(
        docs.find((d) => d.name === x.name) as TaxDoc,
        'nothingToTakeBack',
        x.amount
      );
  if (prior !== null && prior > pos(setAside[0]))
    throw fieldError(
      'priorYearInQ1',
      `${money(prior)}${
        figures ? ' VND' : ''
      } is more than Q1's set-aside, ${money(setAside[0])}${
        figures ? ' VND' : ''
      }${
        saved
          ? ' (the owner’s saved choice on the CIT page; pass priorYearInQ1 to use another amount, "0" for none, or ask the owner to save a new one)'
          : ''
      }`,
      'VALIDATION_ERROR',
      // #130 (task set2b): a saved amount the ledger has since outgrown.
      {
        ...(saved
          ? { savedChoice: 'priorYearInQ1', savedValue: saved.value }
          : {}),
        ...(figures
          ? { q1SetAsideVnd: money(setAside[0]), currency: 'VND' }
          : {}),
      }
    );
  const priorYear = prior ?? ZERO;

  // Payments settle the oldest amount first.
  const labels = ['opening', 'priorYearInQ1', 'Q1', 'Q2', 'Q3', 'Q4'];
  const owed = [
    pos(opening) + hidden + owedAgain,
    priorYear,
    ...setAside.map((v, i) => pos(i === 0 ? v - priorYear : v)),
  ];
  const paid = owed.map((_, i) => (i === 0 ? theirsPaid : ZERO));
  // Q4's last day (a year from 2026 always has one): the 80% is measured
  // on it, and interest runs on what is short then (Art. 24(3)).
  const q4Due = qs[3].deadline as TaxDeadline;
  const paidLateOf = owed.map(() => ZERO);
  const paidAfter = owed.map(() => ZERO);
  // The rest of the year's tax, booked in the next year's first quarter (the
  // usual case, CIT_PRIOR_YEAR_CAVEAT): known once the owner saved it as that
  // year's `priorYearInQ1`. Payments after the year settle it after this
  // year's open amounts, less what was already paid ahead.
  const savedRest = opts.books
    ? null
    : (await savedCitReturnChoices(fyo, y + 1)).priorYearInQ1;
  const rest = amountArg('priorYearInQ1', savedRest?.value);
  let restPaidInTime = ZERO;
  let restPaidLate = ZERO;
  // Paid after the year for something the books can't name from here.
  let otherPaid = ZERO;
  let ahead = ZERO;
  const paymentRows: Record<string, unknown>[] = [];
  // #235 (K3): a payment whose issue-231 links name the entry that set a
  // quarter aside pays that quarter first, then the oldest as usual.
  const quarterOfEntry = new Map<string, number>();
  for (const e of entries)
    if (e.kind === 'setAside' && e.schemaName === 'JournalEntry')
      quarterOfEntry.set(e.name as string, (e.quarter as number) + 1);
  // One of the next year whose links name a quarter of that year pays that
  // quarter first, there and here. Its first quarter is less this year's rest.
  const nextQuarterOf = new Map<string, number>();
  const nextOpen = [-(rest ?? ZERO), ZERO, ZERO, ZERO];
  for (const d of docs)
    if (d.date > yearTo && onlyAgainst(d, kinds.citExpense)) {
      const i = Math.floor((Number(d.date.slice(5, 7)) - 1) / 3);
      nextOpen[i] += d.owed;
      if (d.owed > ZERO) nextQuarterOf.set(d.name, i);
    }
  const linkedSlots = async (
    row: Record<string, unknown>,
    quarterOf: Map<string, number>
  ) => {
    if (row.schemaName !== 'JournalEntry' || !quarterOf.size) return [];
    const slots = (await linkedEntries(fyo, row.name as string))
      .map((n) => quarterOf.get(n))
      .filter((i): i is number => i !== undefined);
    return [...new Set(slots)].sort((x, z) => x - z);
  };
  for (const pay of payments) {
    let left = pay.amount;
    const applied: Record<string, string> = {};
    const linked = await linkedSlots(pay.row, quarterOfEntry);
    let ofNextYear = ZERO;
    if (pay.after)
      for (const i of await linkedSlots(pay.row, nextQuarterOf)) {
        const open = pos(nextOpen[i]);
        const take = open < left ? open : left;
        nextOpen[i] -= take;
        ofNextYear += take;
        left -= take;
      }
    if (linked.length) pay.row.linkedTo = linked.map((i) => labels[i]);
    const order = [
      ...linked,
      ...owed.map((_, i) => i).filter((i) => !linked.includes(i)),
    ];
    for (const i of order) {
      if (left <= ZERO) break;
      const open = owed[i] - paid[i];
      if (open <= ZERO) continue;
      // Issue 393: what books in another currency can't tell apart is
      // neither open nor paid beyond.
      const apart = open - left;
      const close = apart <= pay.within && -apart <= pay.within;
      const take = close || open < left ? open : left;
      if (close) left = take;
      paid[i] += take;
      if (pay.after) paidAfter[i] += take;
      if (pay.date > q4Due.dueOn) paidLateOf[i] += take;
      applied[labels[i]] = money(take);
      left -= take;
    }
    const late = pay.date > q4Due.dueOn;
    if (pay.after && left > ZERO && rest !== null) {
      const open = pos(rest - ahead) - restPaidInTime - restPaidLate;
      const take = open < left ? pos(open) : left;
      if (take > ZERO) {
        if (late) restPaidLate += take;
        else restPaidInTime += take;
        applied.restOfYear = money(take);
        left -= take;
      }
    }
    const settlesThisYear = Object.keys(applied).length > 0;
    if (pay.after && left + ofNextYear > ZERO)
      applied.notThisYear = money(left + ofNextYear);
    if (left > ZERO) {
      if (pay.after) otherPaid += left;
      else {
        ahead += left;
        applied.ahead = money(left);
      }
    }
    pay.row.settles = applied;
    pay.row.afterYearEnd = pay.after;
    pay.row.late = late;
    // After the year, only a payment that settles some of it is listed.
    if (!pay.after || settlesThisYear) paymentRows.push(pay.row);
  }

  const quarters = qs.map((q, i) => ({
    quarter: `${y}-Q${q.quarter}`,
    fromDate: q.fromDate,
    toDate: q.toDate,
    dueOn: q.deadline?.dueOn ?? null,
    onHoliday: q.deadline?.onHoliday ?? false,
    setAside: money(setAside[i]),
    ...(i === 0 && prior !== null
      ? { ofWhichPriorYear: money(priorYear) }
      : {}),
    paid: money(paid[i + 2]),
    paidAfterYearEnd: money(paidAfter[i + 2]),
    unpaid: money(owed[i + 2] - paid[i + 2]),
  }));

  // The year against the estimate and the 80% share.
  const sum = (xs: Units[]) => xs.reduce((a, b) => a + b, ZERO);
  const setAsidePaidLate = sum(paidLateOf.slice(2));
  const paidLate = setAsidePaidLate + restPaidLate;
  const paidForYear = sum(paid.slice(2)) + ahead;
  // By the fourth quarter's last day, where the 80% is measured.
  const paidByDeadline = paidForYear - setAsidePaidLate + restPaidInTime;
  const paidAfterForYear = sum(paidAfter.slice(2));
  const paidAfterInTime = paidAfterForYear - setAsidePaidLate + restPaidInTime;
  const paidInYearForYear = paidForYear - paidAfterForYear;
  // agent r186: with neither annualEstimate nor annualFinalised, the 80%
  // isn't measured (required null: no shortfall, no share issue).
  const base = finalised ?? estimate;
  // agent r186 (Product/UX on ui r144): the 80% is rounded up to whole
  // đồng (76,965.6 → 76,966), so a payment of it meets the share.
  const required =
    base === null
      ? null
      : ceilWhole((base * BigInt(CIT_PROVISIONAL_SHARE.percent)) / 100n);
  const short = required === null ? ZERO : required - paidByDeadline;
  // Not known (null) while another payment of the next year may be for the rest
  // of this year's tax: then no figure is given, rather than a wrong one.
  const left80 = pos(short - paidLate);
  const stillShort =
    left80 > ZERO && rest === null && otherPaid > ZERO ? null : left80;
  const percentOf = (v: Units) =>
    base === null || base === ZERO ? null : Number((v * 10000n) / base) / 100;
  const issues: Record<string, unknown>[] = [];
  // Lead r185 item 3: Decree 141/2026 Art. 2, a note only (citExemption.ts).
  const exemptionCheck = opts.books
    ? null
    : await citExemptionCheck(ctx, y, figures ?? undefined);
  if (exemptionCheck?.issue) issues.push(exemptionCheck.issue);
  // agent r186 (verify r140 S4-1): Decree 141/2026 Art. 2 point c and
  // Art. 4.2: an exempt company owes no provisional CIT, so the shortfall
  // names the exemption note when there is one.
  const exemptionCode = exemptionCheck?.issue?.code;
  // Asked only where there is tax to pay or set aside; a cooperative isn't a
  // company under the law on small and medium companies.
  const asksFirstYears =
    !opts.books &&
    (setAside.some((v) => v > ZERO) ||
      (required !== null && required > ZERO)) &&
    (await organizationTypeOn(ctx.fyo, `${y}-12-31`)) !== 'cooperative';
  if (asksFirstYears) issues.push(firstYearsIssue(y));
  if (required !== null && short > ZERO)
    issues.push({
      code: 'CIT_PROVISIONAL_SHORT',
      basis: 'read',
      ...(exemptionCode ? { exemptionIssue: exemptionCode } : {}),
      against: finalised === null ? 'annualEstimate' : 'annualFinalised',
      paid: money(paidByDeadline),
      required: money(required),
      shortfall: money(short),
      dueOn: q4Due.dueOn,
      paidLate: money(paidLate),
      stillShort: stillShort === null ? null : money(stillShort),
      ...(stillShort === null ? { otherPaid: money(otherPaid) } : {}),
      message: `The four quarters' provisional payments by ${
        q4Due.dueOn
      }, the last day to pay for the fourth quarter, ${money(paidByDeadline)}${
        paidAfterInTime > ZERO
          ? ` (${money(paidAfterInTime)} of it after 31 December)`
          : ''
      }, are below 80% of the year's ${
        finalised === null ? 'estimated' : 'finalised'
      } CIT (${money(required)} of ${money(base ?? ZERO)}): short by ${money(
        short
      )}. ${
        paidLate > ZERO
          ? stillShort === null
            ? `Since then ${money(
                paidLate
              )} was paid for what was set aside in ${y}. `
            : stillShort > ZERO
            ? `Since then ${money(paidLate)} was paid, which leaves ${money(
                stillShort
              )} of it short. `
            : `Since then ${money(
                paidLate
              )} was paid, so nothing is still short; interest may have run until it was paid. `
          : ''
      }${
        stillShort === null
          ? `Another ${money(otherPaid)} was paid on ${code} in ${
              y + 1
            }. If any of it was for the rest of ${y}'s tax, booked in ${
              y + 1
            }, it isn't counted here: what is still short isn't known until the owner saves that tax as ${
              y + 1
            }'s priorYearInQ1 on the CIT return page. `
          : ''
      }Decree 252/2026/NĐ-CP Art. 24(3)(a) requires the four quarters to reach 80% of the finalised tax, and Art. 24(3)(b) charges late-payment interest on the shortfall from the day after that day until it is paid. ${
        finalised === null
          ? 'Measured against the estimate: the rule is on the finalised tax.'
          : ''
      }${
        exemptionCode
          ? ` If the company is exempt under Decree 141/2026 Art. 2 (see ${exemptionCode}), no provisional payment is due for the year, so this shortfall isn't owed (Art. 4.2: a provisional payment already made is offset or refunded).`
          : ''
      }${
        asksFirstYears
          ? ` ${
              exemptionCode
                ? 'The same goes'
                : 'The shortfall isn’t owed either'
            } if the company is exempt for its first three years (see ${FIRST_YEARS_CODE}).`
          : ''
      }`
        .replace(/\s+/g, ' ')
        .trim(),
    });
  const q1Entries = entries.filter(
    (e) => e.quarter === 1 && e.kind === 'setAside'
  );
  if (prior === null && q1Entries.length)
    issues.push({
      code: 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR',
      entries: q1Entries.map((e) => e.name),
      message: `Q1 sets aside ${money(setAside[0])} (${q1Entries
        .map((e) => `${String(e.name)}, ${String(e.date)}`)
        .join(
          '; '
        )}). If any of it is an earlier year's finalisation shortfall, it isn't this year's provisional tax and its payment counts toward this year's 80% here: state it as priorYearInQ1.`,
    });
  const ties = differences.length === 0;
  // A payment for the fourth quarter is made in January.
  if (owed.some((v, i) => v > paid[i])) differences.push(...leftOutLater);
  if (differences.length)
    issues.push({
      code: 'LEDGER_DIFFERS',
      entries: [...new Set(differences.map((d) => d.name as string))],
      message: `The quarters leave out what ${differences
        .map(
          (d) =>
            `${String(d.name)} (${String(d.date)}) ${
              d.side === 'debit' ? 'takes off' : 'puts on'
            } ${code}, ${String(d.amount)}${d.part ? ' of it' : ''}: ${String(
              d.why
            )}`
        )
        .join('; ')}.`,
    });
  if (toCheck.length)
    issues.push({
      code: 'CIT_PAYMENT_CHECK',
      entries: toCheck.map((x) => x.doc.name),
      checks: toCheck.map(({ doc, read }) => ({
        name: doc.name,
        date: doc.date,
        amount: money(read.against),
        accounts: read.accounts,
      })),
      message: toCheck
        .map(
          ({ doc, read }) =>
            `${doc.name} (${
              doc.date
            }) is counted as a payment of tax, and ${money(
              read.against
            )} of the entry stands against ${read.accounts.join(
              ', '
            )}: check that the tax was paid.`
        )
        .join(' '),
    });
  const shared = figures
    ? payments.flatMap((p) => {
        const w = docs.find((d) => d.name === p.row.name)?.sharedWith;
        return w?.length ? [{ name: p.row.name as string, with: w }] : [];
      })
    : [];
  if (shared.length)
    issues.push({
      code: 'CIT_PAYMENT_SHARED',
      entries: shared.map((x) => x.name),
      shared,
      message: shared
        .map(
          (x) =>
            `The đồng of ${x.name} are shared out between ${[
              account.name,
              ...x.with,
            ].join(
              ' and '
            )} by the books' amounts. Take the amount for the return from the payment slip.`
        )
        .join(' '),
    });
  // agent r186 (lead's answer A(a)): a contractor's CIT payment looks
  // like the company's own, so ask when the year withholds and nothing
  // is said.
  if (fctGone.length)
    issues.push({
      code: 'FCT_SAVED_PAYMENT_GONE',
      payments: fctGone,
      // Task w1215b (fc1 FU 8): the CIT account, for the page's words.
      account: code,
      message: `${fctGone.join(', ')} ${
        fctGone.length === 1 ? 'is' : 'are'
      } saved by the owner as paying a foreign contractor's CIT for ${y}, but ${
        fctGone.length === 1 ? 'is' : 'are'
      } no longer a payment from ${code} for the year (cancelled or changed): left out of the list used. The owner can save the list again on the CIT quarters page.`,
    });
  if (fctWithheld.length && fctList === undefined)
    issues.push({
      code: 'CIT_FCT_PAYMENTS_UNSTATED',
      entries: fctWithheld.map((e) => e.name),
      withheld: money(fctWithheldTotal),
      message: `${fctWithheld
        .map((e) => `${String(e.name)} (${String(e.date)})`)
        .join(', ')} withh${
        fctWithheld.length === 1 ? 'olds' : 'old'
      } CIT on ${code} for a party (a foreign contractor's tax), ${money(
        fctWithheldTotal
      )} in the year, left out of the quarters. Paying it to the state is debited to ${code} against bank like the company's own CIT, so the payments here may include it and count toward the 80% (and 03/TNDN's G2). Name those payments in fctPayments, or give an empty list if none of the payments here is one; the owner can save them for the year on the CIT quarters page.`,
    });
  const totalSetAside = sum(setAside);
  const thisYearSetAside = totalSetAside - priorYear;

  const exemption = exemptionCheck
    ? (({ issue, ...rest }) => (void issue, rest))(exemptionCheck)
    : null;
  if (figures) issues.push(...citVndIssues(figures));
  const sourceLedger = {
    ...(figures
      ? {
          currency: 'VND',
          basis:
            'Individual source documents in VND; tax-year payment allocations and owner choices stay in VND.',
        }
      : {}),
    account: code,
    ties,
    opening: money(opening),
    setAside: money(totalSetAside),
    paidInYear: money(paidInYear),
    fctWithheld: money(fctWithheldTotal),
    fctPaidInYear: money(fctPaidInYear),
    closing: money(closing),
    check:
      'opening + setAside + fctWithheld − paidInYear − fctPaidInYear = closing, when ties',
    entries,
    payments: paymentRows,
    // Issue 400: money that came back on the account, taken off payments.
    broughtBack: backs.map((x) => ({
      name: x.name,
      date: x.date,
      amount: money(x.amount),
      links: x.links,
      ...(x.earlier ? { ofEarlierYear: money(x.earlier) } : {}),
    })),
    // agent r186: a party's CIT withheld, and its payments as named.
    fct: {
      withheld: fctWithheld,
      payments: fctPaid,
      stated: fctList !== undefined,
      // #128 (task fc1): the payments that could be one (the owner's
      // picker), each saying whether it is named.
      candidates: fctCandidates.map((d) =>
        docRow(d, {
          parties: [...d.payableParties].sort(),
          afterYearEnd: d.date > yearTo,
          named: fctNames.has(d.name),
        })
      ),
      note: 'CIT withheld on 3334 for a party (on its payable) is a foreign contractor’s tax, declared on 01/NTNN (get_fct_return), not this company’s: left out of the quarters. Its payments are left out only when named in fctPayments, or saved by the owner for the year (choices.fctPayments).',
    },
    differences,
  };
  const book = figures
    ? await readCitQuarters(
        ctx,
        {
          ...args,
          priorYearInQ1: '0',
          annualEstimate: undefined,
          annualFinalised: undefined,
        },
        { books: true }
      )
    : null;
  return {
    preview: TAX_RETURN_PREVIEW_NOTE,
    year: y,
    source: CIT_QUARTERS_SOURCE,
    // #130 (task set2b): where priorYearInQ1 came from.
    choices,
    exemption,
    currency: 'VND',
    // issue 109 F: the fourth quarter's, the one the 80% is measured at.
    deadline: {
      confirmed: true,
      date: q4Due.dueOn,
      lawDay: q4Due.lawDay,
      source: q4Due.source,
      note: q4Due.note,
    },
    quarters,
    openingOwed: {
      amount: money(opening),
      paid: money(paid[0] - hidden),
      // The company's own tax overpaid by then: G1, before what came back.
      ...(overpaidBefore > ZERO ? { overpaid: money(overpaidBefore) } : {}),
      note: 'Owed on 1 January (an earlier year): payments settle it first.',
      // Issue 400: what came back of a balance overpaid on 1 January.
      ...(after.opening.length ? { takenBack: rowsOf(after.opening) } : {}),
      // And tax paid in an earlier year, owed again as the payment came back.
      ...(reopened.length
        ? { reopened: rowsOf(reopened), unpaid: money(owed[0] - paid[0]) }
        : {}),
      // Of the amount, the contractors' tax of the year before.
      ...(theirsBefore > ZERO
        ? {
            contractors: {
              amount: money(theirsBefore),
              paid: money(theirsPaid),
              entries: early
                .filter((d) => maybeContractors(d, kinds))
                .map((d) => docRow(d, {})),
            },
          }
        : {}),
    },
    ...(cameBackLater.length ? { cameBackLater: rowsOf(cameBackLater) } : {}),
    priorYearInQ1:
      prior === null
        ? null
        : {
            amount: money(priorYear),
            paid: money(paid[1]),
            unpaid: money(priorYear - paid[1]),
            note: 'Stated as an earlier year’s tax booked in Q1: settled after the opening balance and before Q1, and left out of the 80%.',
          },
    yearTotals: {
      annualEstimate: estimate === null ? null : money(estimate),
      annualFinalised: finalised === null ? null : money(finalised),
      setAside: money(thisYearSetAside),
      setAsidePercentOfEstimate: percentOf(thisYearSetAside),
      provisionalPaid: money(paidForYear),
      paidInYear: money(paidInYearForYear),
      paidAfterYearEnd: money(paidAfterForYear),
      paidByDeadline: money(paidByDeadline),
      paidLate: money(paidLate),
      paidAhead: money(ahead),
      provisionalPaidPercent: percentOf(paidForYear),
      requiredShare:
        required === null
          ? null
          : {
              ...CIT_PROVISIONAL_SHARE,
              of: finalised === null ? 'annualEstimate' : 'annualFinalised',
              amount: money(required),
              cite: 'Decree 252/2026/NĐ-CP Art. 24.3(a), referred to by Circular 89/2026 Art. 21.3(a)',
              priorYearLeftOut: money(priorYear),
              caveat: CIT_PRIOR_YEAR_CAVEAT,
            },
      // As of the last day to pay for Q4; paid in full since: 0.00. null: not
      // known (see the issue's otherPaid).
      meetsShare: required === null ? null : short <= ZERO,
      stillShort:
        required === null || stillShort === null ? null : money(stillShort),
      // Counted above: the next year's priorYearInQ1, as the owner saved it.
      restOfYear:
        rest === null
          ? null
          : {
              amount: money(rest),
              paidByDeadline: money(restPaidInTime),
              paidLate: money(restPaidLate),
            },
      ...(required === null
        ? {
            shareNotMeasured:
              'Neither annualEstimate nor annualFinalised was given, so the 80% share isn’t measured (Decree 252/2026/NĐ-CP Art. 24.3(a)). Give one to check it.',
          }
        : {}),
      perQuarter:
        'No fixed share per quarter: each quarter’s amount comes from its results (Circular 89/2026 Art. 21.3(b)).',
    },
    ledger: figures
      ? {
          ...(book?.ledger as Record<string, unknown>),
          currency: booksCurrency(fyo),
          basis:
            'Amounts as posted in the books currency; quarter allocation and owner choices above remain in VND.',
          payments: (
            (book?.ledger as { payments?: Record<string, unknown>[] })
              ?.payments ?? []
          ).map((row) =>
            Object.fromEntries(
              Object.entries(row).filter(([key]) => key !== 'settles')
            )
          ),
        }
      : sourceLedger,
    ...(figures ? { vndLedger: sourceLedger, vndFrom: figures.summary() } : {}),
    annualFinalisation: {
      produced: false,
      // r184: get_cit_return gives 03/TNDN from the books.
      tool: 'get_cit_return',
      form: '03/TNDN, Circular 89/2026 pp. 270–273 (read in r184)',
      dossier:
        'Appendix I point 6.2(b), pp. 205–207 (read): 03/TNDN with 03-2/TNDN losses carried forward; 03-3A/3C/3D incentives; 03-4 tax paid abroad; 03-5 real-estate transfers; 03-6 the science and technology fund; 03-8/8A/8B/8C allocation to provinces; 03-9 the provisional tax on real estate collected by progress (p. 298, corrected in r184); plus the year’s financial statements.',
      fromTheBooks: [
        'the year’s accounting profit before tax (the income statement, B02)',
        'the adjustments to taxable income: non-deductible expenses and exempt income, which the books don’t mark yet',
        '03-2: each earlier year’s loss and what is left of it',
        'G2 on the form itself: the provisional payments for the year up to the filing deadline (this tool’s payments; the form’s note 3)',
        '03-4, 03-5, 03-8: tax paid abroad, real-estate income apart, and the split by province, where they apply',
      ],
    },
    issues,
    // Issue 287: VAT that belongs in the cost makes the profit too high.
    ...(await vatMethodNotSaved(fyo, `${y}-01-01`, `${y}-12-31`)),
    note: `From 3334 in the ledger for ${y}, and payments to 31 December ${
      y + 1
    } for its open amounts. ${TAX_RETURN_PREVIEW_NOTE}`,
  };
}
