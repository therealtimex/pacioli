/**
 * Pacioli (#109 part 4, task 109q, preview): `get_fct_return`, Vietnam's
 * foreign contractor tax return, Mẫu số 01/NTNN Part I: the VAT and CIT the
 * Vietnamese party withholds and pays for a foreign contractor (the direct
 * method), for a month, from the payments to the contractors the caller
 * names, tied to 3331 and 3334. Read-only; Pacioli never files or submits it.
 *
 * The form and the procedure: Circular 89/2026/TT-BTC (in force 1 July
 * 2026), read in the signed text:
 * - Art. 30.2(a), pp. 72–73: under the direct method the Vietnamese party
 *   withholds and declares on each payment, or by month when it pays a
 *   contractor several times in a month;
 * - Appendix I point 15.2 (p. 229): the dossier is 01/NTNN;
 * - 01/NTNN, pp. 475–477: [01a] a payment or [01b] a month; Part I columns
 *   (1)–(14), one row per contractor and business line (note (*));
 * - Art. 99.3(b), p. 197: Circular 103/2014 (the old FCT circular, with its
 *   rate tables) is repealed.
 *
 * The rates, read in reproductions of the texts (the Công báo copy of
 * Circular 69/2025 on vnuf.edu.vn; Decree 320/2025 on luatnguyen.vn;
 * Circular 20/2026 on expertis.vn), not the gazette itself:
 * - VAT % on revenue: Circular 69/2025/TT-BTC Art. 9.6(a) → VAT Law Art.
 *   12.2(b) and Appendix I: groups 1% / 5% / 3% / 2%;
 * - CIT % on revenue: Decree 320/2025/NĐ-CP Art. 12.3 (a)–(k), applied by
 *   Circular 20/2026/TT-BTC Art. 7.5;
 * - the base: the whole revenue before the taxes (Circular 69 Art. 9.4(a);
 *   Circular 20 Art. 7.3), so both taxes have one base. A price that
 *   excludes the taxes is grossed up once: base = net / (1 − VAT% − CIT%),
 *   the one amount that satisfies Circular 69 Art. 9.5(a) and Circular 20
 *   Art. 7.4(a) together.
 *
 * The books can't tell who is a foreign contractor, its business line,
 * whether its price includes the taxes, or a treaty relief, so the caller
 * names each contractor with them; a contractor missing any is listed in
 * `undecided` with no figures, and an unnamed supplier in a foreign
 * currency that was paid in the month in `possibleContractors`.
 *
 * Per contractor, from the posted documents dated in the month that debit
 * its payable (a line with the contractor as party on a Payable account):
 * - a payment: the document also credits bank or cash; (5) is the money
 *   paid, (6) its date;
 * - a withholding: the document credits 3331 (and sub-accounts) or 3334;
 *   that credit is the contractor's tax in the ledger.
 * The base is the payable settled (payments and withholdings) for a price
 * that includes the taxes, and the money paid, grossed up, for one that
 * excludes them.
 *
 * #111 P4 (task p111): a party's stored defaults (`foreignContractor` and
 * its fct* fields on the Vietnamese Party, models/regionalModels/vn/
 * fctParty.ts). Every party with `foreignContractor` on is in the return
 * even when `contractors` leaves it out, and a default the call leaves out
 * is read from the party; a value given in the call wins. A document that
 * settles one contractor's foreign-currency payable (its payable rows carry
 * a foreign amount) adds back its exchange difference (Dr the exchange loss
 * account, less Cr the exchange gain account, AccountingSettings): the core
 * posts the payable at the invoice's book value, while the tax was
 * withheld on the đồng at the payment's rate (create_draft_payment's
 * voucher, ../fct/fctVoucher.ts). VND documents are unchanged.
 */
import { parseUnits, roundHalfAwayFromZero, Units, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import type { FctTerms } from '../fctSetup';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { requireVietnam } from './payroll';
import { TAX_RETURN_PREVIEW_NOTE } from './pitReturn';
import { accountKinds, taxMoney as money } from './taxLedger';
import { vatPeriod } from './taxPeriod';
import { addDays, afterWeekend } from 'regional/vnTaxDeadlines';
import { companyCurrency } from '../helpers';
import { ledgerDateToISO } from '../money';
import { fctVndDocuments } from '../fct/vndFigures';
import { GOODS_APART_RATES, partTax } from '../fct/goodsApart';
import { GoodsPaid, goodsOfLines, goodsPaid } from '../fct/goodsPaid';
import { getPeriodLock } from 'models/closing/periodLock';
import { vndToBooks, unitDecimals } from '../payroll/vndPosting';
import {
  fctDefaultsOf,
  FCT_PARTY_FIELDS,
  hasFctFields,
  SECURITIES_KINDS,
  SECURITIES_LINE,
} from 'models/regionalModels/vn/fctParty';
import {
  declaredByMonth,
  docKey,
  GoodsApart,
  savedDeclareByMonth,
  savedTaxLinks,
  TaxLink,
} from 'models/regionalModels/vn/fctReturnChoices';
import { linkLimit } from '../fctTaxForPayment';

export const FCT_RETURN_FORM_FROM = '2026-07-01';

/** A dated rate: `from` the first day it applies. */
export interface Rate {
  from: string;
  percent: number;
  source: string;
  read: string;
}

const VAT_READ =
  'read in the Công báo copy of Circular 69/2025/TT-BTC (Số 923+924, 18 July 2025), a reproduction on a private host (vnuf.edu.vn), not the gazette; in force 1 July 2025 (Art. 10.1)';
const CIT_READ =
  'read in a reproduction of Decree 320/2025/NĐ-CP (15 December 2025) on a private host (luatnguyen.vn), not the gazette; it applies from the 2025 CIT period (Art. 24.1); Circular 20/2026/TT-BTC Art. 7.5(a) (expertis.vn reproduction) applies it to foreign contractors';

/**
 * The lead, 2026-12-16 (H-111-11): Decree 174/2025 Art. 1(2)(b) cuts a
 * percentage-of-revenue VAT by 20% until 31 December 2026 "when issuing an
 * invoice", and doesn't mention foreign contractors. Said for periods in
 * 2026 only; the figures stay at the full rate until an accountant answers.
 */
export const FCT_VAT_CUT_NOTE =
  "The VAT here is at the full rate. Until 31 December 2026 some goods and services have a temporary VAT cut (Decree 174/2025). Whether it reaches a foreign contractor whose tax is withheld isn't settled: ask your accountant.";

/**
 * Circular 69/2025 Appendix I: the groups of VAT Law Art. 12.2(b), and the
 * case where VAT under this tax doesn't apply (Art. 9.2), for the
 * accountant to choose.
 */
export const FCT_VAT_RATES: Record<string, Rate[]> = {
  goods: [
    {
      from: '2025-07-01',
      percent: 1,
      source: 'Circular 69/2025/TT-BTC, Appendix I, group 1',
      read: VAT_READ,
    },
  ],
  services: [
    {
      from: '2025-07-01',
      percent: 5,
      source: 'Circular 69/2025/TT-BTC, Appendix I, group 2',
      read: VAT_READ,
    },
  ],
  productionTransportConstructionWithMaterials: [
    {
      from: '2025-07-01',
      percent: 3,
      source:
        'Circular 69/2025/TT-BTC, Appendix I, group 3 (and Art. 9.6(b)–(c): an unsplit construction or machinery-with-service contract is 3%)',
      read: VAT_READ,
    },
  ],
  other: [
    {
      from: '2025-07-01',
      percent: 2,
      source: 'Circular 69/2025/TT-BTC, Appendix I, group 4',
      read: VAT_READ,
    },
  ],
  notSubject: [
    {
      from: '2025-07-01',
      percent: 0,
      source:
        'Circular 69/2025/TT-BTC, Art. 9.2 (cases outside this VAT) or a VAT-exempt supply: the accountant’s reading',
      read: VAT_READ,
    },
  ],
};

const cit = (percent: number, point: string, what: string): Rate[] => [
  {
    from: '2025-01-01',
    percent,
    source: `Decree 320/2025/NĐ-CP, Art. 12.3(${point}): ${what}`,
    read: CIT_READ,
  },
];

/** Decree 320/2025 Art. 12.3, (a)–(k). */
export const FCT_CIT_RATES: Record<string, Rate[]> = {
  services: cit(5, 'a', 'services'),
  hotelRestaurantCasinoManagement: cit(
    10,
    'a',
    'management of restaurants, hotels, casinos'
  ),
  servicesWithGoodsUnsplit: cit(
    2,
    'a',
    'services with goods, the values not split'
  ),
  goods: cit(
    1,
    'b',
    'goods supplied and distributed in Vietnam (on-the-spot import or export, Incoterms)'
  ),
  royalties: cit(10, 'c', 'royalties'),
  aircraftShipLease: cit(
    2,
    'd',
    'leasing aircraft, helicopters, gliders (engines, parts), ships'
  ),
  machineryLease: cit(
    5,
    'đ',
    'leasing drilling rigs, machinery, equipment, vehicles'
  ),
  interest: cit(5, 'e', 'loan interest'),
  securitiesReinsurance: cit(
    0.1,
    'g',
    'securities transfers; reinsurance ceded abroad'
  ),
  derivatives: cit(2, 'h', 'derivative financial services'),
  capitalTransfer: cit(2, 'i', 'capital transfers'),
  constructionTransportOther: cit(
    2,
    'k',
    'construction, transport and other activities'
  ),
  notSubject: cit(
    0,
    'a–k',
    'none: income outside this CIT (Decree 320/2025 Art. 2), the accountant’s reading'
  ),
};

export const rateOn = (table: Rate[], date: string) => {
  let found: Rate | undefined;
  for (const r of table) if (r.from <= date) found = r;
  return found;
};

export const FCT_VAT_GROUPS = Object.keys(FCT_VAT_RATES) as [
  string,
  ...string[]
];
export const FCT_CIT_LINES = Object.keys(FCT_CIT_RATES) as [
  string,
  ...string[]
];

/* ---- when it's due ---- */

/** The 10th day from the day after the payment (Decree 252/2026 Art. 10(1)). */
export const paymentDueOn = (date: string) => afterWeekend(addDays(date, 10));
/** Declared by month: the 20th of the next (Art. 10(2)). */
export const monthDueOn = (lastDay: string) =>
  afterWeekend(`${addDays(lastDay, 1).slice(0, 8)}20`);
export const FCT_DUE_NOTE =
  'The return for a payment is due on the 10th day counted from the day after it; for a company registered to declare by month, on the 20th of the next month (Circular 89/2026 Art. 30.2(a); Decree 252/2026 Art. 10(1)-(2)). The tax is due the same day (Law 108/2025 Art. 14(1)(a)). A Saturday or Sunday is already moved to Monday here; public holidays are not, and one moves the day too (Decree 252/2026 Art. 3(7)).';
/** Reinsurance: Circular 89/2026 Art. 30.2(đ), Appendix I 15.6. */
const REINSURANCE_FORM = '01/TBH';

export const contractorSpec = s.object({
  party: s.string({
    min: 1,
    max: 140,
    description:
      'The foreign contractor: an existing Party, by its exact name.',
  }),
  vatGroup: s.optional(
    s.enum(
      FCT_VAT_GROUPS,
      'The VAT group of what it supplies (Circular 69/2025 Appendix I): goods 1%, services 5%, productionTransportConstructionWithMaterials 3%, other 2%; notSubject when VAT under this tax doesn’t apply (Art. 9.2) or the supply is exempt. A contract whose activities aren’t split takes the highest (Art. 9.6(b)). Missing: undecided.'
    )
  ),
  citLine: s.optional(
    s.enum(
      FCT_CIT_LINES,
      'The CIT line (Decree 320/2025 Art. 12.3): services 5%, hotelRestaurantCasinoManagement 10%, servicesWithGoodsUnsplit 2%, goods 1%, royalties 10%, aircraftShipLease 2%, machineryLease 5%, interest 5%, securitiesReinsurance 0.1%, derivatives 2%, capitalTransfer 2%, constructionTransportOther 2%; notSubject when none applies. Missing: undecided.'
    )
  ),
  securitiesKind: s.optional(
    s.enum(
      SECURITIES_KINDS,
      'Only with citLine securitiesReinsurance: reinsurance (declared on 01/TBH by quarter, so left out here and named in `otherForm`) or securitiesTransfer. Missing: counted, with the issue FCT_MAYBE_REINSURANCE.'
    )
  ),
  priceIncludesTax: s.optional(
    s.boolean(
      'Whether the contract price includes the Vietnamese taxes (the contractor bears them), or not (the company bears them, so the price is grossed up). Missing: undecided.'
    )
  ),
  treatyCitReliefPercent: s.optional(
    s.int({
      min: 0,
      max: 100,
      description:
        'The share of the CIT relieved under a double tax treaty (0 for none; 100 for a full exemption), as notified on 01/HTQT (Circular 89/2026 Art. 62 ff.). Missing: undecided.',
    })
  ),
});

const input = s.object({
  period: s.string({
    max: 7,
    description:
      'The month declared, "YYYY-MM" (the form’s [01b]), or the month of `payment`. From 2026-07.',
  }),
  payment: s.optional(
    s.object({
      schemaName: s.enum(
        ['Payment', 'JournalEntry'],
        'The posted document that pays the contractor.'
      ),
      name: s.string({ min: 1, max: 140 }),
    })
  ),
  contractors: s.optional(
    s.array(contractorSpec, {
      min: 0,
      max: 200,
      description:
        'The foreign contractors the company withholds for, with what the books can’t decide. Optional (#111 P4): every party marked as a foreign contractor is included with its stored defaults; a value given here wins over the stored one.',
    })
  ),
  vatAccount: s.optional(
    s.string({
      max: 40,
      description:
        'The VAT withheld: this account and its sub-accounts by code; default 3331.',
    })
  ),
  citAccount: s.optional(
    s.string({
      max: 40,
      description: 'The CIT withheld: default 3334.',
    })
  ),
});
type Args = InferShape<typeof input.shape>;
type Contractor = NonNullable<Args['contractors']>[number];
const DECIDED = [
  'vatGroup',
  'citLine',
  'priceIncludesTax',
  'treatyCitReliefPercent',
] as const;

/** What the taxes on a payment also go by, once decided. */
interface FctDecided {
  priceIncludesTax: boolean;
  treatyCitReliefPercent: number;
}
export const UNSPLIT_LINE = 'servicesWithGoodsUnsplit';

const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
/** #111 P4: the Party form's labels (Product/UX R1). */
const FIELD_WORDS: Record<typeof DECIDED[number], string> = {
  vatGroup: 'VAT rate',
  citLine: 'CIT rate',
  priceIncludesTax: 'contract price',
  treatyCitReliefPercent: 'treaty relief',
};
const CALL_NOTE = 'As given in this request.';
/** A percent as parts per million (0.1% → 1,000). */
const ppm = (percent: number) => BigInt(Math.round(percent * 10_000));
/** v × percent, to whole đồng, half away from zero. */
export const pct = (v: Units, percent: number) =>
  roundHalfAwayFromZero((v * ppm(percent)) / 1_000_000n);
/** v / (1 − percent), to whole đồng, half away from zero. */
export const grossUp = (v: Units, percent: number) =>
  roundHalfAwayFromZero((v * 1_000_000n) / ppm(100 - percent));
const WHOLE_DONG = parseUnits('1')!;
/** Down to whole đồng (a share of a shared entry; v2). */
export const wholeDown = (v: Units) => v - (v % WHOLE_DONG);

interface Ale {
  account: string;
  party: string | null;
  debit: unknown;
  credit: unknown;
  foreignDebit?: unknown;
  foreignCredit?: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

/** A saved link that holds, with each entry's date. */
export interface HeldLink extends TaxLink {
  paymentDate: string;
  withholdingDate: string;
}
/** A saved link that no longer holds, and why (FCT_LINK_STALE). */
export interface StaleLink {
  link: TaxLink;
  why: string;
  /** For the page's own words (vn11 screens). */
  reason:
    | 'withholdingGone'
    | 'paymentGone'
    | 'notOnlyTax'
    | 'notPaying'
    | 'dates';
  paymentDate: string | null;
  withholdingDate: string | null;
}

/**
 * vn11: which saved links still hold, from the posted entries around the
 * month: the entry withholds only that contractor's tax and pays nothing,
 * the payment pays them, from July 2026, and the entry is dated from the
 * payment's day to the end of the month after it (as fctTaxForPayment.ts
 * checks when saving). An entry cancelled or changed since is named, never
 * used.
 */
function heldLinks(
  links: TaxLink[],
  around: Map<string, { date: string; rows: Ale[] }>,
  acc: { payables: Set<string>; money: Set<string>; tax: Set<string> }
): { held: HeldLink[]; stale: StaleLink[] } {
  const shape = (d: { rows: Ale[] }) => {
    const net = (set: Set<string>) =>
      d.rows
        .filter((r) => set.has(r.account))
        .reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
    return {
      parties: [
        ...new Set(
          d.rows
            .filter(
              (r) =>
                r.party &&
                acc.payables.has(r.account) &&
                u(r.debit) > u(r.credit)
            )
            .map((r) => r.party as string)
        ),
      ],
      money: net(acc.money),
      tax: net(acc.tax),
    };
  };
  const held: HeldLink[] = [];
  const stale: StaleLink[] = [];
  for (const link of links) {
    const w = around.get(docKey(link.withholding));
    const pay = around.get(docKey(link.payment));
    if (!w && !pay) continue;
    const dates = {
      paymentDate: pay?.date ?? null,
      withholdingDate: w?.date ?? null,
    };
    const no = (why: string, reason: StaleLink['reason']) =>
      stale.push({ link, why, reason, ...dates });
    if (!w) {
      no(
        `${link.withholding.name} is no longer posted in the month of ${link.payment.name} or the next`,
        'withholdingGone'
      );
      continue;
    }
    if (!pay) {
      no(
        `${link.payment.name} is no longer posted, or not within a month before ${link.withholding.name}`,
        'paymentGone'
      );
      continue;
    }
    const ws = shape(w);
    const ps = shape(pay);
    if (
      ws.parties.length !== 1 ||
      ws.parties[0] !== link.party ||
      ws.money !== ZERO ||
      ws.tax <= ZERO
    )
      no(
        `${link.withholding.name} no longer only withholds ${link.party}'s tax`,
        'notOnlyTax'
      );
    else if (!ps.parties.includes(link.party) || ps.money <= ZERO)
      no(`${link.payment.name} no longer pays ${link.party}`, 'notPaying');
    else if (
      pay.date < FCT_RETURN_FORM_FROM ||
      w.date < pay.date ||
      w.date > linkLimit(pay.date)
    )
      no(
        `${link.withholding.name} (${w.date}) is no longer dated from ${link.payment.name}'s day (${pay.date}) to the end of the month after it`,
        'dates'
      );
    else held.push({ ...link, paymentDate: pay.date, withholdingDate: w.date });
  }
  return { held, stale };
}

/** get_fct_return's read, and the VAT return's (tools/vatReturn.ts). */
export const getFctReturnTool: ReadTool = {
  name: 'get_fct_return',
  kind: 'read',
  description:
    'Vietnam (#109, preview): the foreign contractor tax return, 01/NTNN Part I (Circular 89/2026/TT-BTC form): the VAT and CIT the company withholds and pays for foreign contractors under the direct method, for a month "YYYY-MM" from 2026-07 (the form’s [01b]; one payment row is [01a]). `payment` {schemaName, name} (optional) asks for one payment’s return instead ([01a], the rule: the form is declared for each payment), a document in `period`: the same columns for the contractors it pays, `declared` "payment". Its tax is what its own entry holds, when that is exactly its tax; or, when the contractor has no other payment in the month and the month’s withholding entries name only them, the month’s. When neither holds the payment is in `unlinked` with no figures, the entries involved and what to do (FCT_PAYMENT_UNLINKED): never a guessed split. The owner can say which payment an entry that only withholds a contractor’s tax is for (saved on the payment’s page, not by you; one entry, one payment): `taxLinks` lists the links that touch the month, `payment.linkedTax` the payment’s, `payment.linkQuestion` per contractor the entries that can be linked, each with the payments saving accepts (`choices`, this payment first) and its `linkedTo`, and each linked withholding row has `linkedTo` and `linkedOn`. The linked tax is that payment’s; an entry posted in the month after its payment counts in the payment’s month (`postedIn` on its row; `taxLinks.linkedIn` here, `linkedOut` in its own month), and both months say "Changed by a link saved on …" (FCT_LINK_MOVED): a return filed before then has other figures. The VAT return reads no link: a moved entry’s VAT stays on 01/GTGT in the month withheld (`vatStaysIn` on its `taxLinks` row, null when it withholds no VAT), and FCT_LINK_MOVED says the two returns show that VAT in different months. A link that no longer holds (an entry cancelled, or not dated from the payment’s day to the end of the month after it) isn’t used and is named (FCT_LINK_STALE; `taxLinks.stale`, its `why` and `reason`). Each payment row has its `dueOn`, and the answer the month’s `dueOn` with `dueNote`. `declareByMonth`: what the owner saved on the return’s page, its stretches in `periods` {from, stop: the first month for each payment again}, `inForce` when this month is in one: every payment’s `dueOn` is then the month’s (not yours to save; by default each payment is declared). `otherForm`: a contractor whose securitiesKind is reinsurance is declared on 01/TBH by quarter, so it isn’t in the figures (FCT_OTHER_FORM); one on that CIT line not decided stays in them (FCT_MAYBE_REINSURANCE). Read-only, from the posted documents in the month that debit each named contractor’s payable: payments (crediting bank or cash; (5) paid, (6) date) and withholdings (crediting 3331 or 3334). `contractors` (input) names each foreign party with what the books can’t decide: `vatGroup` (Circular 69/2025 Appendix I), `citLine` (Decree 320/2025 Art. 12.3), `priceIncludesTax`, `treatyCitReliefPercent`; one missing any is in `undecided` with no figures (issue FCT_UNDECIDED). Per contractor the form’s columns (5), (7) VAT base, (8) VAT %, (9) VAT, (10) CIT base, (11) CIT %, (12) treaty relief, (13) CIT, (14) total, with each rate’s `source` and how it was `read` (reproductions of the texts, named). Both taxes have one base, the revenue before them; a price that excludes them is grossed up once, net / (1 − VAT% − CIT%) (`grossUp`). A contractor whose goods and services have prices of their own (the owner’s answer, never a guess) has two rows: `columns` are then the services at the saved rates, and `goods.columns` the goods at VAT 0% and CIT 1%; each payment is split by the bill it names (`goods` on its row). What can’t be split is taxed in full at the services’ rates and named: what a payment, or a part of one, pays without naming a bill (FCT_GOODS_NO_BILL), one linked to tax for another bill (FCT_GOODS_TWO_BILLS), the CIT line for unsplit values (FCT_GOODS_UNSPLIT_RATE). `totals` (9), (12), (13), (14). Every named contractor is listed, one with nothing in the month at zero (`movement` false). An entry settling several contractors shares its money and tax credits by their payable lines (whole đồng, the remainder to the last; `shared` on the row, issue FCT_SHARED_ENTRY). `possibleContractors`: unnamed suppliers in a foreign currency paid in the month (never guessed into the return). `ledger`: per contractor the credits on 3331 (with sub-accounts) and 3334 in documents on its payable, against (9) and (13) (LEDGER_DIFFERS); 3334 credits in the month in journal entries naming no contractor and not against 821 in `unattributed` (FCT_TAX_UNATTRIBUTED). `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files or submits. Vietnamese companies: the form stays VND. On foreign-currency books each settlement document supplies its own VND figures and rate, while the ledger comparison stays in the books currency. `vatCut` (periods in 2026 only): the VAT is at the full rate, and whether the temporary cut reaches a withheld contractor isn’t settled; tell the owner. Missing rates refuse together; vndFrom.documents includes source histories and changed rates are named. A quarter or year: BUSINESS_RULE_VIOLATION, details.reason FCT_RETURN_MONTHLY_ONLY; a month before 2026-07: FCT_RETURN_FORM_NOT_VERIFIED.',
  input,
  run: (ctx, args: Args) => readFctReturn(ctx, args),
};

/**
 * `allForms`: reinsurers stay in the figures. The VAT return (01/GTGT) adds
 * the VAT withheld for each contractor whatever form declares their tax.
 * `contractorsAt`: the parties' marks and terms, in place of those stored now;
 * the VAT return's alone, to say what it was on an earlier day (issue 298).
 * `goodsAnswers`: the same for goods priced separately (issue 382).
 */
export async function readFctReturn(
  ctx: ToolContext,
  args: Args,
  {
    allForms = false,
    contractorsAt,
    goodsAnswers,
  }: {
    allForms?: boolean;
    contractorsAt?: FctTerms;
    goodsAnswers?: GoodsApart[];
  } = {}
): Promise<unknown> {
  const { fyo } = ctx;
  await requireVietnam(fyo, 'The foreign contractor tax return 01/NTNN', true);
  const foreignBooks = companyCurrency(fyo) !== 'VND';
  if (/^\d{4}(-Q[1-4])?$/.test(args.period))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${
        args.period
      } is not a month: 01/NTNN declares a payment ([01a]) or, for a company paying a contractor several times in a month, the month ([01b]) (Circular 89/2026 Art. 30.2(a)). Ask for a month, e.g. ${args.period.slice(
        0,
        4
      )}-08.`,
      {
        field: 'period',
        reason: 'FCT_RETURN_MONTHLY_ONLY',
        preview: TAX_RETURN_PREVIEW_NOTE,
      }
    );
  const p = vatPeriod(args.period);
  if (p.kind !== 'month')
    throw fieldError('period', `${args.period} is not a month "YYYY-MM"`);
  if (p.fromDate < FCT_RETURN_FORM_FROM)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${args.period} is before 2026-07: its return uses the forms in force before Circular 89/2026 (Art. 100.1), with Circular 103/2014 (repealed by Art. 99.3(b)), which Pacioli has not checked against their text, so it gives no return for it.`,
      {
        field: 'period',
        reason: 'FCT_RETURN_FORM_NOT_VERIFIED',
        preview: TAX_RETURN_PREVIEW_NOTE,
      }
    );

  // When each is due: the owner's saved answer (fctDeclareByMonth.ts).
  const declares = await savedDeclareByMonth(fyo);
  const byMonth = declaredByMonth(declares.periods, args.period);
  const dueOf = (date: string) =>
    byMonth ? monthDueOn(p.toDate) : paymentDueOn(date);

  // The contractors, as named.
  const issues: FieldIssue[] = [];
  const named = new Map<string, Contractor>();
  const given = args.contractors ?? [];
  for (const [i, c] of given.entries()) {
    if (named.has(c.party)) {
      issues.push({
        field: `contractors[${i}].party`,
        message: `${c.party} is named twice; one contractor, one line (give the line of the contract’s main activity, or its highest rate when they aren’t split)`,
      });
      continue;
    }
    if (!(await fyo.db.exists('Party', c.party))) {
      issues.push({
        field: `contractors[${i}].party`,
        message: `no party "${c.party}"`,
      });
      continue;
    }
    named.set(c.party, c);
  }
  if (issues.length) throw validationError(issues);
  // #111 P4: the parties' stored defaults; the call's values win.
  const defaultsFrom = new Map<string, 'call' | 'party' | 'both'>();
  // Product/UX R5: where a row's values came from, in words.
  const defaultsNote = new Map<string, string>();
  if (hasFctFields(fyo)) {
    const stored =
      contractorsAt ??
      new Map(
        (
          (await fyo.db.getAllRaw('Party', {
            fields: ['name', ...FCT_PARTY_FIELDS],
          })) as Record<string, unknown>[]
        ).map((row) => [row.name as string, fctDefaultsOf(row)])
      );
    for (const [party, d] of stored) {
      const c = named.get(party);
      // Only a party marked as a foreign contractor has defaults.
      if (!d.foreignContractor) continue;
      const fromParty: Partial<Contractor> = {
        ...(d.vatGroup && FCT_VAT_RATES[d.vatGroup]
          ? { vatGroup: d.vatGroup }
          : {}),
        ...(d.citLine && FCT_CIT_RATES[d.citLine]
          ? { citLine: d.citLine }
          : {}),
        ...(d.securitiesKind ? { securitiesKind: d.securitiesKind } : {}),
        ...(d.priceIncludesTax !== null
          ? { priceIncludesTax: d.priceIncludesTax }
          : {}),
        treatyCitReliefPercent: d.treatyCitReliefPercent,
      };
      const merged = { party, ...fromParty } as Contractor;
      if (c)
        for (const k of DECIDED)
          if (c[k] !== undefined) (merged as Record<string, unknown>)[k] = c[k];
      if (c?.securitiesKind) merged.securitiesKind = c.securitiesKind;
      const usedParty = DECIDED.some(
        (k) => (!c || c[k] === undefined) && fromParty[k] !== undefined
      );
      const usedCall = !!c && DECIDED.some((k) => c[k] !== undefined);
      defaultsFrom.set(
        party,
        usedParty && usedCall ? 'both' : usedParty ? 'party' : 'call'
      );
      const fromCall = c ? DECIDED.filter((k) => c[k] !== undefined) : [];
      defaultsNote.set(
        party,
        usedParty && usedCall
          ? `Set on the party; ${fromCall
              .map((k) => FIELD_WORDS[k])
              .join(', ')} as given in this request.`
          : usedParty
          ? 'Set on the party.'
          : CALL_NOTE
      );
      named.set(party, merged);
    }
  }

  // The accounts.
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'rootType'],
  })) as {
    name: string;
    accountNumber?: string;
    accountType?: string;
    rootType?: string;
  }[];
  const vatCode = args.vatAccount ?? '3331';
  const citCode = args.citAccount ?? '3334';
  const byCode = (code: string, withSubs: boolean) =>
    new Set(
      accounts
        .filter((a) =>
          withSubs
            ? (a.accountNumber ?? '').startsWith(code)
            : a.accountNumber === code
        )
        .map((a) => a.name)
    );
  const vatAccounts = byCode(vatCode, true);
  const citAccounts = byCode(citCode, false);
  if (!vatAccounts.size)
    throw fieldError(
      'vatAccount',
      `no account ${vatCode} in this company's chart`,
      'NOT_FOUND'
    );
  if (!citAccounts.size)
    throw fieldError(
      'citAccount',
      `no account ${citCode} in this company's chart`,
      'NOT_FOUND'
    );
  const payables = new Set(
    accounts.filter((a) => a.accountType === 'Payable').map((a) => a.name)
  );
  const citExpense = byCode('821', true);
  const kinds = await accountKinds(fyo);
  // #111 P4: the exchange difference a foreign payable's settlement posts.
  const settings = fyo.singles.AccountingSettings;
  const fxLoss = (settings?.exchangeLossAccount as string) || null;
  const fxGain = (settings?.exchangeGainAccount as string) || null;
  const fxAccounts = [fxLoss, fxGain].filter((a): a is string => !!a);

  // The month's ledger, by document: only the accounts read here (v2,
  // agent-dev's S3-1): the payables, bank and cash, the two tax accounts
  // and 821.
  const wanted = [
    ...payables,
    ...kinds.money,
    ...vatAccounts,
    ...citAccounts,
    ...citExpense,
    ...fxAccounts,
  ];
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'party',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
      'foreignDebit',
      'foreignCredit',
    ],
    filters: { account: ['in', wanted], reverted: false } as never,
  })) as unknown as Ale[];
  // vn11 (LEAD-OK-tax-link.md): the owner's links of a tax entry to its
  // payment (../fctTaxForPayment.ts), on 01/NTNN only: the VAT return keeps
  // a contractor's VAT in the month withheld. A linked entry posted in the
  // month after its payment counts in the payment's month, so the months
  // around this one are read too.
  const savedLinks = allForms ? [] : await savedTaxLinks(fyo);
  const monthsFrom = (date: string, n: number) => {
    const k = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
    return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
  };
  // A payment's page also asks which payment a tax entry is for, from the
  // same months (linkQuestion).
  const wide = savedLinks.length > 0 || (!!args.payment && !allForms);
  const windowFrom = wide ? `${monthsFrom(p.fromDate, -1)}-01` : p.fromDate;
  const windowTo = wide ? linkLimit(p.fromDate) : p.toDate;
  const around = new Map<string, { date: string; rows: Ale[] }>();
  for (const r of rows) {
    const date = ledgerDateToISO(r.date) ?? '';
    if (date < windowFrom || date > windowTo) continue;
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    const d = around.get(key) ?? { date, rows: [] };
    d.rows.push(r);
    around.set(key, d);
  }
  const inMonth = (date: string) => date >= p.fromDate && date <= p.toDate;
  const { held, stale } = heldLinks(savedLinks, around, {
    payables,
    money: kinds.money,
    tax: new Set([...vatAccounts, ...citAccounts]),
  });
  /** Each linked entry's link, by its key. */
  const linkOf = new Map(held.map((l) => [docKey(l.withholding), l]));
  const docs = new Map<string, { date: string; rows: Ale[] }>();
  for (const [key, d] of around) {
    const l = linkOf.get(key);
    if (l ? inMonth(l.paymentDate) : inMonth(d.date)) docs.set(key, d);
  }
  // Named in this month: a link counting an entry here from another month,
  // or one sending this month's entry to its payment's month.
  const linkedIn = held.filter(
    (l) => inMonth(l.paymentDate) && !inMonth(l.withholdingDate)
  );
  const linkedOut = held.filter(
    (l) => inMonth(l.withholdingDate) && !inMonth(l.paymentDate)
  );
  /**
   * vn11 (the lead, 12-18): the month a moved entry's VAT stays in on
   * 01/GTGT, which reads no link; null when the entry withholds no VAT.
   */
  const vatStaysIn = (l: HeldLink): string | null => {
    const w = around.get(docKey(l.withholding));
    const vat = (w?.rows ?? [])
      .filter((r) => vatAccounts.has(r.account))
      .reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
    return vat > ZERO ? l.withholdingDate.slice(0, 7) : null;
  };
  /** The words for a moved entry's VAT, which stays where it was withheld. */
  const vatWords = (l: HeldLink) => {
    const m = vatStaysIn(l);
    return m
      ? ` Its VAT stays on 01/GTGT in ${m}, the month it was withheld (the VAT return reads no link), so the two returns show this VAT in different months.`
      : '';
  };
  const linkWords = (l: TaxLink & Partial<HeldLink>) => ({
    party: l.party,
    withholding: {
      ...l.withholding,
      ...(l.withholdingDate ? { date: l.withholdingDate } : {}),
    },
    payment: {
      ...l.payment,
      ...(l.paymentDate ? { date: l.paymentDate } : {}),
    },
    savedOn: l.savedOn,
    actionId: l.actionId,
  });
  /**
   * vn11 screens (PRODUCTUX-16 S2-1): on a payment's page, for each of its
   * contractors, the tax entries the owner can say are a payment's, each
   * with the payments saving accepts (fctTaxForPayment.ts), so the page
   * offers nothing that would be refused: an entry that withholds only that
   * contractor's tax and pays nothing, dated from this payment's day to the
   * end of the month after it; its choices, the contractor's payments from
   * July 2026 that it is dated from the day of to the end of the month
   * after, this payment first, then newest first. An entry linked to
   * another payment stays offered, with `linkedTo`.
   */
  const linkQuestion = (pay: Record<string, unknown> | null) => {
    if (!pay || allForms) return [];
    const key = docKey(pay as unknown as TaxLink['payment']);
    const net = (d: { rows: Ale[] }, set: Set<string>) =>
      d.rows
        .filter((r) => set.has(r.account))
        .reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
    const shapes = [...around].map(([k, d]) => {
      const [schemaName, name] = k.split('\u0000');
      return {
        k,
        ref: { schemaName, name },
        date: d.date,
        parties: [
          ...new Set(
            d.rows
              .filter(
                (r) =>
                  r.party && payables.has(r.account) && u(r.debit) > u(r.credit)
              )
              .map((r) => r.party as string)
          ),
        ],
        money: net(d, kinds.money),
        vat: net(d, vatAccounts),
        cit: net(d, citAccounts),
      };
    });
    const me = shapes.find((x) => x.k === key);
    if (!me) return [];
    return me.parties
      .filter((party) => named.has(party))
      .map((party) => {
        const pays = shapes.filter(
          (q) =>
            q.parties.includes(party) &&
            q.money > ZERO &&
            q.date >= FCT_RETURN_FORM_FROM
        );
        const entries = shapes
          .filter(
            (x) =>
              x.parties.length === 1 &&
              x.parties[0] === party &&
              x.money === ZERO &&
              x.vat + x.cit > ZERO &&
              x.date >= me.date &&
              x.date <= linkLimit(me.date)
          )
          .sort(
            (a, b) => a.date.localeCompare(b.date) || a.k.localeCompare(b.k)
          )
          .map((x) => ({
            withholding: { ...x.ref, date: x.date },
            vat: money(x.vat),
            cit: money(x.cit),
            linkedTo: linkOf.get(x.k)?.payment ?? null,
            choices: pays
              .filter((q) => q.date <= x.date && x.date <= linkLimit(q.date))
              .sort((a, b) =>
                a.k === key
                  ? -1
                  : b.k === key
                  ? 1
                  : b.date.localeCompare(a.date) || b.k.localeCompare(a.k)
              )
              .map((q) => ({ ...q.ref, date: q.date, paid: money(q.money) })),
          }));
        return { party, entries };
      })
      .filter((q) => q.entries.length);
  };
  const staleHere = stale.filter(
    (x) =>
      (x.withholdingDate && inMonth(x.withholdingDate)) ||
      (x.paymentDate && inMonth(x.paymentDate))
  );

  const vnd = foreignBooks
    ? await fctVndDocuments(fyo, docs, {
        named: new Set(named.keys()),
        payable: payables,
        cit: citAccounts,
        citExpense,
      })
    : null;

  interface Seen {
    payments: Record<string, unknown>[];
    withholdings: Record<string, unknown>[];
    settled: Units;
    paid: Units;
    vatLedger: Units;
    citLedger: Units;
    bookVat: Units;
    bookCit: Units;
    rated: { settled: Units; paid: Units; rate: string }[];
    /** Issue 382: of `settled` and `paid`, for goods with prices of their own. */
    goodsSettled: Units;
    goodsPaid: Units;
    /** Its documents that name no bill, or not for all of it. */
    noBill: string[];
    /** Its documents linked to one that names another bill. */
    twoBills: string[];
  }
  // Issue 382: null when the owner said it for nobody here.
  const priced = await goodsPaid(fyo, new Set(named.keys()), goodsAnswers);
  // One rate for goods and services together: the opposite of that answer.
  const isSplit = (party: string) =>
    !!priced?.parties.has(party) && named.get(party)?.citLine !== UNSPLIT_LINE;
  /** What of a document's amount for a party is for goods, of its payable. */
  const goodsOf = (
    g: GoodsPaid | undefined,
    rows: Ale[],
    party: string,
    amount: Units,
    /** Beside other parties, its amount has no exchange difference in it. */
    shared: boolean
  ) => {
    if (!g) return { goods: ZERO, rest: true };
    const lines =
      g.entry?.lines ??
      rows
        .filter((r) => r.party === party)
        .map((r) => ({
          account: r.account,
          debit: u(r.debit) - u(r.credit),
          foreign: u(r.foreignDebit) - u(r.foreignCredit),
        }));
    const { goods, rest } = goodsOfLines(
      g,
      lines.filter((l) => payables.has(l.account)),
      amount,
      shared ? ZERO : g.entry?.exchange
    );
    return { goods: wholeDown(goods), rest };
  };
  /** What these documents pay and withhold, by party. */
  const collect = (entries: [string, { date: string; rows: Ale[] }][]) => {
    const seen = new Map<string, Seen>();
    const at = (party: string) => {
      const s0: Seen = seen.get(party) ?? {
        payments: [],
        withholdings: [],
        settled: ZERO,
        paid: ZERO,
        vatLedger: ZERO,
        citLedger: ZERO,
        bookVat: ZERO,
        bookCit: ZERO,
        rated: [],
        goodsSettled: ZERO,
        goodsPaid: ZERO,
        noBill: [],
        twoBills: [],
      };
      seen.set(party, s0);
      return s0;
    };
    const unattributed: Record<string, unknown>[] = [];
    const sharedEntries: Record<string, unknown>[] = [];
    for (const [key, original] of entries) {
      const converted = vnd?.get(key);
      if (foreignBooks && !converted) continue;
      const doc = { ...original, rows: converted?.rows ?? original.rows };
      const bookNet = (accounts: Set<string>) =>
        original.rows
          .filter((r) => accounts.has(r.account))
          .reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
      const ref = doc.rows[0];
      const sum = (pred: (r: Ale) => boolean, side: 'debit' | 'credit') =>
        doc.rows
          .filter(pred)
          .reduce(
            (a, r) =>
              a +
              (side === 'credit'
                ? u(r.credit) - u(r.debit)
                : u(r.debit) - u(r.credit)),
            ZERO
          );
      const money_ = sum((r) => kinds.money.has(r.account), 'credit');
      const vat = sum((r) => vatAccounts.has(r.account), 'credit');
      const citC = sum((r) => citAccounts.has(r.account), 'credit');
      const parties = new Set(
        doc.rows
          .filter((r) => r.party && payables.has(r.account))
          .map((r) => r.party as string)
      );
      // v2 (the verifier's S3-1): an entry that settles several parties'
      // payables gives each its share of the money and the tax credits,
      // by its payable lines; whole đồng, the remainder to the last party.
      const settledBy = [...parties]
        .map((party) => ({
          party,
          settled: sum(
            (r) => r.party === party && payables.has(r.account),
            'debit'
          ),
        }))
        .filter((x) => x.settled > ZERO);
      const shared = settledBy.length > 1;
      // #111 P4: one contractor's foreign payable, settled at the payment's
      // rate: its book value plus the exchange difference posted with it.
      const foreignPayable = doc.rows.some(
        (r) =>
          payables.has(r.account) &&
          r.party &&
          (u(r.foreignDebit) !== ZERO || u(r.foreignCredit) !== ZERO)
      );
      if (!foreignBooks && !shared && settledBy.length && foreignPayable) {
        // One account for both (the settings allow it): its net debit, once
        // (verifier v1 S3-1).
        const fx =
          fxLoss && fxLoss === fxGain
            ? sum((r) => r.account === fxLoss, 'debit')
            : sum((r) => r.account === fxLoss, 'debit') -
              sum((r) => r.account === fxGain, 'credit');
        settledBy[0].settled += fx;
      }
      // On foreign books the payable's historical USD value is not its
      // payment-date VND base. Money paid plus taxes withheld supplies it;
      // currency-only exchange rows are not counted again.
      // #111 piece D (task vn11): not when the entry's rate is the one
      // given on it (its vndRate): its payable's đồng are exact, and its
      // tax lines in the books' currency are not.
      if (
        foreignBooks &&
        settledBy.length &&
        money_ + vat + citC > ZERO &&
        !converted?.source.given
      ) {
        const weights = settledBy.reduce((n, x) => n + x.settled, ZERO);
        const economic = money_ + vat + citC;
        let given = ZERO;
        for (const [i, x] of settledBy.entries()) {
          const share =
            i === settledBy.length - 1
              ? economic - given
              : wholeDown((economic * x.settled) / weights);
          x.settled = share;
          given += share;
        }
      }
      const totalSettled = settledBy.reduce((a, x) => a + x.settled, ZERO);
      const given = { money: ZERO, vat: ZERO, cit: ZERO };
      const bookGiven = { vat: ZERO, cit: ZERO };
      const shareOf = (
        x: Units,
        settled: Units,
        last: boolean,
        k: keyof typeof given
      ) => {
        const part = last
          ? x - given[k]
          : wholeDown((x * settled) / totalSettled);
        given[k] += part;
        return part;
      };
      for (const [i, { party, settled }] of settledBy.entries()) {
        const last = i === settledBy.length - 1;
        const paid = shareOf(money_, settled, last, 'money');
        const vatShare = shareOf(vat, settled, last, 'vat');
        const citShare = shareOf(citC, settled, last, 'cit');
        const booksShare = (amount: Units, k: keyof typeof bookGiven) => {
          const step = parseUnits('1')! / 10n ** BigInt(unitDecimals(fyo));
          const raw = last
            ? amount - bookGiven[k]
            : (amount * settled) / totalSettled;
          const value = last ? raw : raw - (raw % step);
          bookGiven[k] += value;
          return value;
        };
        const row = {
          schemaName: ref.referenceType,
          name: ref.referenceName,
          date: doc.date,
          settled: money(settled),
          ...(shared ? { shared: true } : {}),
        };
        const s0 = at(party);
        const g = isSplit(party)
          ? priced?.byDocument
              .get(`${ref.referenceType}\u0000${ref.referenceName}`)
              ?.get(party)
          : undefined;
        const { goods: goodsSettled, rest } = goodsOf(
          g,
          original.rows,
          party,
          settled,
          shared
        );
        const goodsMoney = goodsOf(g, original.rows, party, paid, shared).goods;
        if (isSplit(party) && (money_ > ZERO || vat > ZERO || citC > ZERO)) {
          if (g?.conflict) s0.twoBills.push(String(ref.referenceName));
          else if (rest) s0.noBill.push(String(ref.referenceName));
        }
        if (converted) {
          s0.bookVat += booksShare(bookNet(vatAccounts), 'vat');
          s0.bookCit += booksShare(bookNet(citAccounts), 'cit');
          if (money_ > ZERO || vat > ZERO || citC > ZERO)
            s0.rated.push({ settled, paid, rate: converted.source.rate });
        }
        if (money_ > ZERO) {
          s0.paid += paid;
          s0.settled += settled;
          s0.goodsPaid += goodsMoney;
          s0.goodsSettled += goodsSettled;
          s0.payments.push({
            ...row,
            paid: money(paid),
            ...(goodsSettled > ZERO
              ? {
                  goods: {
                    settled: money(goodsSettled),
                    paid: money(goodsMoney),
                  },
                }
              : {}),
            dueOn: dueOf(doc.date),
          });
        }
        if (vat > ZERO || citC > ZERO) {
          if (money_ <= ZERO) {
            s0.settled += settled;
            s0.goodsSettled += goodsSettled;
          }
          s0.vatLedger += vatShare;
          s0.citLedger += citShare;
          // vn11: an entry the owner linked to its payment says so, and
          // the month it was posted in when that isn't this one.
          const l = linkOf.get(
            `${ref.referenceType}\u0000${ref.referenceName}`
          );
          s0.withholdings.push({
            ...row,
            vat: money(vatShare),
            cit: money(citShare),
            ...(l
              ? {
                  linkedTo: l.payment,
                  linkedOn: l.savedOn,
                  ...(inMonth(doc.date)
                    ? {}
                    : { postedIn: doc.date.slice(0, 7) }),
                }
              : {}),
          });
        }
      }
      if (shared && (money_ > ZERO || vat > ZERO || citC > ZERO))
        sharedEntries.push({
          schemaName: ref.referenceType,
          name: ref.referenceName,
          date: doc.date,
          parties: settledBy.map((x) => x.party),
        });
      if (
        !parties.size &&
        citC > ZERO &&
        ref.referenceType === 'JournalEntry' &&
        !doc.rows.some((r) => citExpense.has(r.account))
      )
        unattributed.push({
          schemaName: ref.referenceType,
          name: ref.referenceName,
          date: doc.date,
          amount: money(foreignBooks ? bookNet(citAccounts) : citC),
          ...(foreignBooks ? { vndAmount: money(citC) } : {}),
          account: citCode,
        });
    }
    return { seen, unattributed, sharedEntries };
  };
  const sorted = [...docs.entries()].sort(
    ([ka, a], [kb, b]) => a.date.localeCompare(b.date) || ka.localeCompare(kb)
  );
  const month = collect(sorted);
  const { unattributed } = month;
  let { seen, sharedEntries } = month;
  const sameDoc = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    a.schemaName === b.schemaName && a.name === b.name;
  /**
   * Which tax is one payment's (the lead, 2026-12-17: never a guessed
   * split), from the contractor's month:
   * - its entry holds exactly its own tax: that, whatever else the month has;
   * - else the contractor's only payment, and nobody else on the month's
   *   withholding: the month's (`whole`);
   * - else its own, unless its entry holds more and another payment that
   *   month has none, or tax that nothing explains is in other entries.
   * `figures` false: the price includes the taxes, so the base is what was
   * paid with the tax, and the books don't say which tax (`apart`).
   */
  /** vn11: the entries the owner linked to this payment. */
  const linkedTo = (payment: Record<string, unknown>) =>
    held.filter(
      (l) =>
        l.payment.schemaName === payment.schemaName &&
        l.payment.name === payment.name
    );
  const isLinked = (d: Record<string, unknown>) =>
    linkOf.has(`${String(d.schemaName)}\u0000${String(d.name)}`);
  /** The taxes on what is paid, with those on the goods in it, if any. */
  const taxes = (
    c: FctDecided,
    rates: { vat: number; cit: number },
    whole: Units,
    ofGoods: Units
  ) => {
    const services = partTax(whole - ofGoods, rates, c);
    const goods =
      ofGoods > ZERO ? partTax(ofGoods, GOODS_APART_RATES, c) : null;
    return {
      services,
      goods,
      vat: services.vat + (goods?.vat ?? ZERO),
      cit: services.cit + (goods?.cit ?? ZERO),
    };
  };
  const taxOfPayment = (
    c: Contractor,
    all: Seen,
    payment: Record<string, unknown>
  ): {
    figures: boolean;
    whole: boolean;
    apart: Record<string, unknown>[];
    /** The month's other payments with no tax in their entry. */
    bare: Record<string, unknown>[];
  } => {
    const vatPercent = rateOn(FCT_VAT_RATES[c.vatGroup!], p.fromDate)!.percent;
    const citPercent = rateOn(FCT_CIT_RATES[c.citLine!], p.fromDate)!.percent;
    const relief = c.treatyCitReliefPercent!;
    const noTax =
      vatPercent === 0 &&
      (relief === 100 || (citPercent === 0 && all.goodsSettled === ZERO));
    // What an entry holds against its own payment's tax. On foreign books,
    // to the rounding of one amount in the books' currency.
    const holds = (
      d: Record<string, unknown>
    ): 'exact' | 'more' | 'less' | 'noPayment' => {
      const paidHere = all.payments.find((x) => sameDoc(x, d));
      if (!paidHere) return 'noPayment';
      const { vat, cit } = taxes(
        c as FctDecided,
        { vat: vatPercent, cit: citPercent },
        u(c.priceIncludesTax ? paidHere.settled : paidHere.paid),
        u(
          (paidHere.goods as Record<string, string> | undefined)?.[
            c.priceIncludesTax ? 'settled' : 'paid'
          ]
        )
      );
      const rate = vnd?.get(`${String(d.schemaName)}\u0000${String(d.name)}`);
      const slack = rate
        ? u(rate.source.rate) / 10n ** BigInt(unitDecimals(fyo))
        : ZERO;
      const near = (a: Units, b: Units) => (a > b ? a - b : b - a) <= slack;
      if (near(u(d.vat), vat) && near(u(d.cit), cit)) return 'exact';
      return u(d.vat) + u(d.cit) > vat + cit ? 'more' : 'less';
    };
    // vn11: the owner said which entries hold its tax.
    if (linkedTo(payment).length)
      return { figures: true, whole: false, apart: [], bare: [] };
    const own = all.withholdings.find((d) => sameDoc(d, payment));
    const ownHolds = own ? holds(own) : null;
    const whole =
      ownHolds !== 'exact' &&
      all.payments.length === 1 &&
      !all.withholdings.some((d) => d.shared);
    if (noTax || ownHolds === 'exact' || (whole && all.withholdings.length))
      return { figures: true, whole, apart: [], bare: [] };
    // A linked entry is another payment's tax: it explains nothing here.
    const others = all.withholdings.filter(
      (d) => !sameDoc(d, payment) && !isLinked(d) && holds(d) !== 'exact'
    );
    const bare = all.payments.filter(
      (x) =>
        !sameDoc(x, payment) &&
        !linkedTo(x).length &&
        !all.withholdings.some((d) => sameDoc(d, x))
    );
    const both =
      own && ownHolds === 'more' && bare.length ? [own, ...others] : others;
    if (own && !both.length)
      return { figures: true, whole, apart: [], bare: [] };
    return { figures: !c.priceIncludesTax, whole, apart: both, bare };
  };
  let paidBy: Record<string, unknown> | null = null;
  if (args.payment) {
    const one = args.payment;
    const is = (d: Record<string, unknown>) =>
      d.schemaName === one.schemaName && d.name === one.name;
    const key = `${one.schemaName}\u0000${one.name}`;
    // vn11: with the entries the owner linked to it.
    const own = collect(
      sorted.filter(
        ([k]) =>
          k === key || (linkOf.has(k) && docKey(linkOf.get(k)!.payment) === key)
      )
    );
    const paid = [...own.seen].filter(
      ([party, x]) => named.has(party) && x.payments.length
    );
    if (!paid.length) {
      // So a page links only to an entry that is there, such as a cancelled one.
      const found = !!(await fyo.db.exists(one.schemaName, one.name));
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${one.name} pays no foreign contractor in ${args.period}: give a posted payment of that month, from \`payments\` in the month's return.`,
        { field: 'payment', reason: 'FCT_PAYMENT_NOT_FOUND', found }
      );
    }
    const date = String(paid[0][1].payments[0].date);
    paidBy = { ...one, date, dueOn: dueOf(date) };
    seen = new Map();
    for (const [party, x] of paid) {
      const all = month.seen.get(party)!;
      const c = named.get(party)!;
      const whole =
        DECIDED.every((k) => c[k] !== undefined) &&
        taxOfPayment(c, all, x.payments[0]).whole;
      seen.set(party, whole ? all : x);
    }
    sharedEntries = sharedEntries.filter(
      (d) =>
        is(d) ||
        [...seen].some(([, x]) =>
          [...x.payments, ...x.withholdings].some((w) => w.name === d.name)
        )
    );
  }

  const lockDate = args.payment ? (await getPeriodLock(fyo)).lockDate : null;

  // The return, per contractor.
  const contractors: Record<string, unknown>[] = [];
  const undecided: Record<string, unknown>[] = [];
  const otherForm: Record<string, unknown>[] = [];
  const maybeReinsurers: string[] = [];
  const unlinked: Record<string, unknown>[] = [];
  const notRecorded: { party: string; entries: string[] }[] = [];
  const differs: string[] = [];
  /** Of those, more is withheld than is due with the owner's answer. */
  const tooMuch: string[] = [];
  const rounded: string[] = [];
  let t9 = ZERO;
  let t12 = ZERO;
  let t13 = ZERO;
  for (const c of named.values()) {
    // v2 (S4-1): a named contractor with nothing in the month is listed
    // at zero, not dropped.
    const movement = seen.has(c.party);
    if (args.payment && !movement) continue;
    const s0: Seen = seen.get(c.party) ?? {
      payments: [],
      withholdings: [],
      settled: ZERO,
      paid: ZERO,
      vatLedger: ZERO,
      citLedger: ZERO,
      bookVat: ZERO,
      bookCit: ZERO,
      rated: [],
      goodsSettled: ZERO,
      goodsPaid: ZERO,
      noBill: [],
      twoBills: [],
    };
    const eitherKind = c.citLine === SECURITIES_LINE;
    if (!allForms && eitherKind && c.securitiesKind === 'reinsurance') {
      otherForm.push({
        party: c.party,
        movement,
        kind: 'reinsurance',
        form: REINSURANCE_FORM,
        declared: 'quarter',
        paid: money(s0.paid),
        payments: s0.payments,
        withholdings: s0.withholdings,
      });
      continue;
    }
    const missing = DECIDED.filter((k) => c[k] === undefined);
    if (missing.length) {
      undecided.push({
        party: c.party,
        movement,
        defaultsFrom: defaultsFrom.get(c.party) ?? 'call',
        defaultsNote: defaultsNote.get(c.party) ?? CALL_NOTE,
        missing,
        paid: money(s0.paid),
        payments: s0.payments,
        withholdings: s0.withholdings,
      });
      continue;
    }
    const vatRate = rateOn(FCT_VAT_RATES[c.vatGroup!], p.fromDate)!;
    const citRate = rateOn(FCT_CIT_RATES[c.citLine!], p.fromDate)!;
    const {
      services,
      goods,
      vat,
      cit: citNet,
    } = taxes(
      c as FctDecided,
      { vat: vatRate.percent, cit: citRate.percent },
      c.priceIncludesTax ? s0.settled : s0.paid,
      c.priceIncludesTax ? s0.goodsSettled : s0.goodsPaid
    );
    const actualVat = foreignBooks ? s0.bookVat : s0.vatLedger;
    const actualCit = foreignBooks ? s0.bookCit : s0.citLedger;
    // Reconcile the exact monthly form amount. Rounding a tax for each
    // document first could invent or lose whole dong before conversion.
    const weights = s0.rated
      .map((d) => ({
        rate: d.rate,
        weight: c.priceIncludesTax ? d.settled : d.paid,
      }))
      .filter((d) => d.weight > ZERO);
    const totalWeight = weights.reduce((n, d) => n + d.weight, ZERO);
    const inBooks = (tax: Units) => {
      if (tax !== ZERO && totalWeight === ZERO)
        throw new Error('Nonzero FCT tax has no contributing payment document');
      let allocated = ZERO,
        result = ZERO;
      for (const [i, d] of weights.entries()) {
        const part =
          i === weights.length - 1
            ? tax - allocated
            : wholeDown((tax * d.weight) / totalWeight);
        allocated += part;
        result += vndToBooks(part, d.rate, unitDecimals(fyo));
      }
      return result;
    };
    const expectedVat = foreignBooks ? inBooks(vat) : vat;
    const expectedCit = foreignBooks ? inBooks(citNet) : citNet;
    const ties = actualVat === expectedVat && actualCit === expectedCit;

    const all = month.seen.get(c.party) ?? s0;
    const taxOf = (d: Record<string, unknown>) => taxOfPayment(c, all, d);
    const payments = s0.payments.map((d) => ({
      ...d,
      figures: taxOf(d).figures,
    }));
    const one = args.payment ? taxOf(s0.payments[0]) : null;
    if (one && !one.figures) {
      // The tax may be theirs too: named, so none is recorded twice.
      const others = one.apart.length ? one.bare : [];
      unlinked.push({
        party: c.party,
        reason: one.apart.length ? 'TAX_APART' : 'TAX_NOT_RECORDED',
        // Closed up to this day or later: reopened before either is cancelled.
        booksClosed: Boolean(
          lockDate &&
            [...s0.payments, ...one.apart, ...others].some(
              (d) => String(d.date) <= lockDate
            )
        ),
        paid: money(s0.paid),
        payments,
        withholdings: [
          ...s0.withholdings,
          ...one.apart.filter(
            (d) => !s0.withholdings.some((x) => sameDoc(x, d))
          ),
        ],
        otherPayments: others.map((d) => ({
          schemaName: d.schemaName,
          name: d.name,
          date: d.date,
        })),
      });
      continue;
    }
    const apart = one?.apart.length ? one.apart : undefined;
    // Paid, and no tax recorded for it in the month: the month's base is
    // only what was paid, so its tax may be too low.
    const bare = args.payment
      ? []
      : s0.payments.filter((d) => {
          const x = taxOf(d);
          return !x.figures && !x.apart.length;
        });
    if (bare.length)
      notRecorded.push({
        party: c.party,
        entries: bare.map((d) => String(d.name)),
      });
    // A price before tax needs no link for its figures, only to compare
    // them with the books.
    const compared = ties || !apart;
    t9 += vat;
    // Column 5, what they got: less each part's own tax where that is what was
    // withheld, else by the part's proportion of the payment.
    const goodsGot = !goods
      ? ZERO
      : c.priceIncludesTax && s0.paid === s0.settled - vat - citNet
      ? s0.goodsSettled - goods.vat - goods.cit
      : s0.goodsPaid;
    t12 += services.relief + (goods?.relief ?? ZERO);
    t13 += citNet;
    if (eitherKind && !c.securitiesKind && movement)
      maybeReinsurers.push(c.party);
    if (!ties && compared) {
      const parts: string[] = [];
      if (actualVat !== expectedVat)
        parts.push(
          `VAT credited ${money(actualVat)} against ${money(expectedVat)}${
            foreignBooks ? ' ' + companyCurrency(fyo) : ''
          }`
        );
      if (actualCit !== expectedCit)
        parts.push(
          `CIT credited ${money(actualCit)} against ${money(expectedCit)}${
            foreignBooks ? ' ' + companyCurrency(fyo) : ''
          }`
        );
      differs.push(`${c.party}: ${parts.join(', ')}`);
      // Issue 382: a yes after the payment, unless it's only that each entry's
      // taxes are rounded for themselves: two of the smallest amounts for
      // each, and for the month.
      if (goods) {
        const entries = new Set(
          [...s0.payments, ...s0.withholdings].map(
            (d) => `${String(d.schemaName)}\u0000${String(d.name)}`
          )
        ).size;
        const step =
          parseUnits('1')! /
          (foreignBooks ? 10n ** BigInt(unitDecimals(fyo)) : 1n);
        const rounding = step * 2n * BigInt(entries + 1);
        const [vatOver, citOver] = [
          actualVat - expectedVat,
          actualCit - expectedCit,
        ];
        if (vatOver > rounding || citOver > rounding) tooMuch.push(c.party);
        else if (vatOver >= -rounding && citOver >= -rounding)
          rounded.push(c.party);
      }
    }
    contractors.push({
      party: c.party,
      movement,
      defaultsFrom: defaultsFrom.get(c.party) ?? 'call',
      defaultsNote: defaultsNote.get(c.party) ?? CALL_NOTE,
      vatGroup: c.vatGroup,
      citLine: c.citLine,
      ...(eitherKind ? { securitiesKind: c.securitiesKind ?? null } : {}),
      priceIncludesTax: c.priceIncludesTax,
      grossUp: c.priceIncludesTax
        ? null
        : `net / (1 − ${vatRate.percent}% − ${citRate.percent}%)`,
      columns: {
        '5': money(s0.paid - goodsGot),
        '7': money(services.base),
        '8': vatRate.percent,
        '9': money(services.vat),
        '10': money(services.base),
        '11': citRate.percent,
        '12': money(services.relief),
        '13': money(services.cit),
        '14': money(services.vat + services.cit),
      },
      // Issue 382: goods with prices of their own, a second row of the form.
      ...(goods
        ? {
            goods: {
              columns: {
                '5': money(goodsGot),
                '7': money(goods.base),
                '8': GOODS_APART_RATES.vat,
                '9': money(goods.vat),
                '10': money(goods.base),
                '11': GOODS_APART_RATES.cit,
                '12': money(goods.relief),
                '13': money(goods.cit),
                '14': money(goods.vat + goods.cit),
              },
              citRate: rateOn(FCT_CIT_RATES.goods, p.fromDate)!,
            },
          }
        : {}),
      vatRate,
      citRate,
      payments,
      ...(bare.length ? { taxNotRecorded: bare.map((d) => d.name) } : {}),
      withholdings: s0.withholdings,
      ledger: {
        vat: money(actualVat),
        cit: money(actualCit),
        ...(foreignBooks
          ? {
              currency: companyCurrency(fyo),
              basis:
                'For this preview, allocate the monthly whole-VND form tax by each document’s VND settlement (net paid when the price excludes tax), give the whole-VND remainder to the last document, then convert each share at its own rate.',
              expectedVat: money(expectedVat),
              expectedCit: money(expectedCit),
              vndVat: money(s0.vatLedger),
              vndCit: money(s0.citLedger),
            }
          : {}),
        ties,
        ...(compared ? {} : { compared: false, elsewhere: apart }),
      },
    });
  }

  // Suppliers in a foreign currency, paid and not named.
  const possibleContractors: Record<string, unknown>[] = [];
  for (const [party, s0] of seen) {
    if (named.has(party) || s0.paid <= ZERO) continue;
    const currency = (await fyo.getValue('Party', party, 'currency')) as
      | string
      | undefined;
    if (currency && currency !== 'VND')
      possibleContractors.push({
        party,
        currency,
        paid: money(s0.paid),
        payments: s0.payments,
      });
  }

  const out: Record<string, unknown>[] = [];
  // For one payment, only the documents its figures come from.
  const used = new Set(
    [...seen.values()]
      .flatMap((x) => [...x.payments, ...x.withholdings])
      .map((d) => `${String(d.schemaName)}\u0000${String(d.name)}`)
  );
  const vndSources = vnd
    ? [...vnd]
        .filter(([key]) => !args.payment || used.has(key))
        .map(([, d]) => d.source)
    : null;
  if (vndSources) {
    const changed = vndSources.filter((d) => d.history.length > 1);
    if (changed.length)
      out.push({
        code: 'VND_RATE_CHANGED',
        entries: changed.map((d) => d.referenceName),
        message: changed
          .map(
            (d) =>
              `${d.referenceName}: the VND rate was ${d.history[0].rate} (${
                d.history[0].source
              }); it is now ${d.rate} (${d.source ?? d.basis}).`
          )
          .join(' '),
      });
  }
  if (undecided.length)
    out.push({
      code: 'FCT_UNDECIDED',
      parties: undecided.map((x) => x.party),
      message: `Not in the return until the accountant decides: ${undecided
        .map(
          (x) => `${String(x.party)} (${(x.missing as string[]).join(', ')})`
        )
        .join('; ')}.`,
    });
  const elsewhereForm = otherForm.filter((x) => x.movement);
  if (elsewhereForm.length)
    out.push({
      code: 'FCT_OTHER_FORM',
      parties: elsewhereForm.map((x) => x.party),
      message: `Reinsurance, so not in this return: ${elsewhereForm
        .map((x) => String(x.party))
        .join(
          ', '
        )}. It is declared on ${REINSURANCE_FORM}, by quarter (Circular 89/2026 Art. 30.2(đ)), which Pacioli doesn't prepare.`,
    });
  if (maybeReinsurers.length)
    out.push({
      code: 'FCT_MAYBE_REINSURANCE',
      parties: maybeReinsurers,
      message: `${maybeReinsurers.join(
        ', '
      )}: the CIT line takes in securities transfers and reinsurance, and which it is isn't decided (securitiesKind). It is counted here; reinsurance is declared on ${REINSURANCE_FORM}, by quarter, and then these totals are too high.`,
    });
  if (unlinked.length)
    out.push({
      code: 'FCT_PAYMENT_UNLINKED',
      parties: unlinked.map((x) => x.party),
      message: unlinked
        .map((x) => {
          const names = (x.withholdings as { name: string }[])
            .map((d) => d.name)
            .join(', ');
          const due = String((x.payments as { dueOn: string }[])[0].dueOn);
          // The month's return has its tax: nothing to ask, nothing to cancel.
          if (byMonth)
            return `${String(
              x.party
            )}: the books don't say which tax is this payment's, so it has no figures of its own. It needs none: the company declares by month, and the payment goes on the return for ${
              args.period
            }, due on ${due}.`;
          const others = (x.otherPayments as { name: string }[])
            .map((d) => d.name)
            .join(', ');
          // vn11: an entry that only withholds can be linked to its
          // payment; one that pays too, or holds several contractors' tax,
          // can't, so the entries are made again.
          const paying = new Set(
            (x.payments as { name: string }[]).map((d) => d.name)
          );
          const linkable = (
            x.withholdings as { name: string; shared?: boolean }[]
          ).filter((d) => !d.shared && !paying.has(d.name));
          const step2 = linkable.length
            ? ` To see the figures here, the owner says on this payment's page which payment the tax in ${linkable
                .map((d) => d.name)
                .join(
                  ', '
                )} is for: it posts nothing and changes no entry, and can change this month's figures.`
            : ` To see the figures here, then cancel the entries named here and record each payment with its own tax in one entry; each step needs approval, and a closed month must be reopened first.`;
          return x.reason === 'TAX_APART'
            ? `${String(
                x.party
              )}: the price includes the taxes, and the books don't say which payment the tax in ${names} is for, so this payment has no figures.${
                others
                  ? ` No tax is recorded for ${others} either, paid the same month.`
                  : ''
              } It is due on ${due}. To file on time, the owner asks the accountant which payment the tax is for; the form can be filled in from these entries.${step2}`
            : `${String(
                x.party
              )}: the price includes the taxes, and no tax is recorded for this payment in ${
                args.period
              }, so what it settled isn't known and it has no figures. It is due on ${due}. To file on time, the owner asks the accountant. If its tax is in an entry of its own, up to the end of the next month, the owner links that entry to this payment on its page; otherwise, to see the figures here, cancel the payment and record it with its tax in one entry; each step needs approval, and a closed month must be reopened first.`;
        })
        .join(' '),
    });
  const withGoods = [...seen].filter(([party]) => named.has(party));
  const noBill = withGoods.filter(([, x]) => x.noBill.length);
  if (noBill.length)
    out.push({
      code: 'FCT_GOODS_NO_BILL',
      parties: noBill.map(([party]) => party),
      entries: noBill.flatMap(([, x]) => x.noBill),
      message: `The owner said that goods and services have prices of their own, but these entries name no bill, or name one for a part only. What names none is taxed in full at the rates for services: ${noBill
        .map(([party, x]) => `${x.noBill.join(', ')} (${party})`)
        .join(
          '; '
        )}. A payment is split by the bill it names; an entry with only the tax can also be linked to its payment, on the payment's page.`,
    });
  const twoBills = withGoods.filter(([, x]) => x.twoBills.length);
  if (twoBills.length)
    out.push({
      code: 'FCT_GOODS_TWO_BILLS',
      parties: twoBills.map(([party]) => party),
      entries: twoBills.flatMap(([, x]) => x.twoBills),
      message: `A payment and the tax linked to it name different bills, so neither is split into goods and services, and both are taxed in full: ${twoBills
        .map(([party, x]) => `${x.twoBills.join(', ')} (${party})`)
        .join('; ')}. Ask the accountant which bill they are for.`,
    });
  const opposite = [...named.values()].filter(
    (c) => c.citLine === UNSPLIT_LINE && priced?.parties.has(c.party)
  );
  if (opposite.length)
    out.push({
      code: 'FCT_GOODS_UNSPLIT_RATE',
      parties: opposite.map((c) => c.party),
      message: `The CIT rate chosen is for goods and services whose values aren't split, but the owner said that they have prices of their own: ${opposite
        .map((c) => c.party)
        .join(
          ', '
        )}. Taxed in full at the chosen rate, until the owner changes one of the two.`,
    });
  if (notRecorded.length)
    out.push({
      code: 'FCT_TAX_NOT_RECORDED',
      parties: notRecorded.map((x) => x.party),
      entries: notRecorded.flatMap((x) => x.entries),
      message: `The price includes the taxes, and no tax is recorded in ${
        args.period
      } for ${notRecorded
        .map((x) => `${x.entries.join(', ')} (${x.party})`)
        .join(
          '; '
        )}: worked out on what was paid alone, so the tax here may be too low. It may be in another month's entry: if so, the owner links that entry to the payment on the payment's page.`,
    });
  // vn11 (the lead, 2026-12-18): a month a link changed says so, with the
  // day it was saved, since the owner may have filed it before.
  if (linkedIn.length || linkedOut.length)
    out.push({
      code: 'FCT_LINK_MOVED',
      entries: [...linkedIn, ...linkedOut].map((l) => l.withholding.name),
      message: [
        ...linkedIn.map(
          (l) =>
            `Changed by a link saved on ${l.savedOn ?? 'an unknown day'}: ${
              l.withholding.name
            }, posted on ${l.withholdingDate}, holds ${l.party}'s tax for ${
              l.payment.name
            }, paid on ${l.paymentDate}, so it counts here, in ${
              args.period
            }, and not in ${l.withholdingDate.slice(0, 7)}.${vatWords(l)}`
        ),
        ...linkedOut.map(
          (l) =>
            `Changed by a link saved on ${l.savedOn ?? 'an unknown day'}: ${
              l.withholding.name
            }, posted here on ${l.withholdingDate}, holds ${
              l.party
            }'s tax for ${l.payment.name}, paid on ${
              l.paymentDate
            }, so it counts in ${l.paymentDate.slice(
              0,
              7
            )}, and not here.${vatWords(l)}`
        ),
        'A return for this month filed before that day has other figures: ask the accountant whether it needs a supplementary return.',
      ].join(' '),
    });
  if (staleHere.length)
    out.push({
      code: 'FCT_LINK_STALE',
      entries: staleHere.map((x) => x.link.withholding.name),
      message: staleHere
        .map(
          (x) =>
            `The owner linked the tax in ${x.link.withholding.name} to ${
              x.link.payment.name
            } on ${x.link.savedOn ?? 'an unknown day'}, but ${
              x.why
            }: the link isn't used. Link it again, or take it away, on the payment's page.`
        )
        .join(' '),
    });
  if (differs.length)
    out.push({
      code: 'LEDGER_DIFFERS',
      message: [
        `The ledger differs from the return: ${differs.join('; ')}.`,
        ...(tooMuch.length
          ? [
              `For ${tooMuch.join(
                ', '
              )}, more is withheld than is due now that the owner said that goods and services have prices of their own. If the payment was entered before that answer: cancel it and enter it again with its old date; a correcting entry isn't enough. A price without the taxes: the same amount. A price with the taxes: what left the bank × the bill ÷ (the bill − its right tax), so that the bank's amount stays as it was. If the tax is already declared, the accountant corrects the contractors' return and the VAT return first. The steps: docs/statutory-forms.md, "Too much was already withheld".`,
            ]
          : []),
        ...(rounded.length
          ? [
              `For ${rounded.join(
                ', '
              )}, that is rounding: each entry's tax is rounded by itself. There is nothing to correct.`,
            ]
          : []),
      ].join(' '),
    });
  if (sharedEntries.length)
    out.push({
      code: 'FCT_SHARED_ENTRY',
      entries: sharedEntries.map((d) => d.name),
      message: `Settling several contractors in one entry, so its money and tax credits are shared by each one's payable line (whole đồng, the remainder to the last): ${sharedEntries
        .map(
          (d) =>
            `${String(d.name)} (${String(d.date)}: ${(
              d.parties as string[]
            ).join(', ')})`
        )
        .join('; ')}. One contractor per entry keeps each one's figures exact.`,
    });
  if (unattributed.length)
    out.push({
      code: 'FCT_TAX_UNATTRIBUTED',
      entries: unattributed.map((d) => d.name),
      message: `Credited to ${citCode} in ${
        args.period
      } with no contractor on the entry and not against 821: ${unattributed
        .map(
          (d) => `${String(d.name)} (${String(d.date)}, ${String(d.amount)})`
        )
        .join(
          '; '
        )}. If it is a contractor’s tax, put the contractor’s payable on the entry.`,
    });

  return {
    preview: TAX_RETURN_PREVIEW_NOTE,
    form: '01/NTNN',
    part: 'I',
    method: 'direct',
    source: {
      form: 'Mẫu số 01/NTNN, Circular 89/2026/TT-BTC (30/06/2026), Appendix II',
      inForceFrom: FCT_RETURN_FORM_FROM,
      read: 'the signed text: Art. 30.2(a) pp. 72–73 (direct method, per payment or by month); Appendix I point 15.2 p. 229; the form pp. 475–477; Art. 99.3(b) p. 197 (Circular 103/2014 repealed)',
      rates: `VAT: ${VAT_READ}. CIT: ${CIT_READ}.`,
    },
    period: args.period,
    declared: args.payment ? 'payment' : 'month',
    ...(args.payment
      ? {
          payment: paidBy && {
            ...paidBy,
            // vn11: the entries the owner said hold its tax.
            linkedTax: linkedTo(paidBy).map(linkWords),
            // vn11 screens: which payment each tax entry is for, asked.
            linkQuestion: linkQuestion(paidBy),
          },
        }
      : {}),
    // vn11: the owner's links that touch this month (fctTaxForPayment).
    taxLinks: {
      here: held.filter((l) => inMonth(l.paymentDate)).map(linkWords),
      linkedIn: linkedIn.map((l) => ({
        ...linkWords(l),
        vatStaysIn: vatStaysIn(l),
      })),
      linkedOut: linkedOut.map((l) => ({
        ...linkWords(l),
        vatStaysIn: vatStaysIn(l),
      })),
      stale: staleHere.map((x) => ({
        ...linkWords(x.link),
        why: x.why,
        reason: x.reason,
      })),
    },
    dueOn: monthDueOn(p.toDate),
    declareByMonth: {
      inForce: byMonth,
      periods: declares.periods,
      savedOn: declares.savedOn,
    },
    dueNote: FCT_DUE_NOTE,
    periodLabel: p.label,
    fromDate: p.fromDate,
    toDate: p.toDate,
    currency: 'VND',
    ...(vndSources
      ? {
          vndFrom: {
            documents: vndSources,
            note:
              'VND figures come from each settlement document. The ledger comparison remains in ' +
              companyCurrency(fyo) +
              '.',
          },
        }
      : {}),
    contractors,
    totals: {
      9: money(t9),
      12: money(t12),
      13: money(t13),
      14: money(t9 + t13),
    },
    undecided,
    otherForm,
    ...(args.payment ? { unlinked } : {}),
    possibleContractors,
    ledger: {
      ...(foreignBooks ? { currency: companyCurrency(fyo) } : {}),
      vatAccount: vatCode,
      citAccount: citCode,
      ties: !differs.length && !unattributed.length,
      unattributed,
      sharedEntries,
    },
    issues: out,
    ...(args.period.startsWith('2026') ? { vatCut: FCT_VAT_CUT_NOTE } : {}),
    note: `From the named contractors and the ledger. ${TAX_RETURN_PREVIEW_NOTE}`,
  };
}
