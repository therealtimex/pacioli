/**
 * Issues 289 and 291: what a period's return 01/GTGT was by the rules of
 * earlier versions, beside what it is now, and what to do about it
 * (finance-architect, 2026-12-22).
 *
 * "Before" is worked out by the old rule from today's books, never a record of
 * what was filed. The two directions differ: too little declared is corrected
 * by a supplementary return for that period (Decree 252/2026 Art. 12(6)(a)),
 * missed input VAT is normally declared in the period it is found (Decree
 * 181/2025 Art. 23(6)(b)).
 */
import type { Fyo } from 'fyo';
import { LINES_PUT_BACK } from 'models/baseModels/Invoice/approvedLines';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import { taxSideOf } from 'models/baseModels/Tax/taxSide';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { calendarDateString } from 'models/posting/postingContent';
import { ownSalesCategories } from 'models/regionalModels/vn/ownSalesTax';
import { ModelNameEnum } from 'models/types';
import { dayBefore } from 'models/vatMethod';
import { parseVatTemplateName } from 'regional/vn';
import type {
  RecountedWhy,
  SplitAnew,
  VatListResult,
} from 'reports/vn/vatInvoiceList';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { returnPossibleSince } from './vat/numbersGiven';
import { RecordedBeside, recordedWords } from './vat/recordedAs';
import { namedDocuments } from './vatReturnSides';
import { postedAt } from 'models/inventory/receiptBilling';

/**
 * The last published version that shows the return by the old rules (0.4.43
 * has them too, and was never published). Only named to the owner.
 */
export const VAT_RULES_BEFORE = '0.4.42';

/** The patch whose run is the moment a file began to count by these rules. */
export const VAT_RETURN_RULES = 'vatReturnRules289';

/** And by issue 299's: each line of a sale has its own template's tax. */
export const VAT_SPLIT_RULES = 'vatReturnRules299';

/** And by issue 298's: a foreign contractor's bill adds no VAT to [24]. */
export const VAT_CONTRACTOR_RULES = 'vatReturnRules298';

/** And by issue 390's: [22] keeps what was withheld for contractors out. */
export const VAT_CARRIED_RULES = 'vatReturnRules390';
/** The last version that took it off [22]. Only named to the owner. */
export const VAT_CARRIED_BEFORE = '0.4.58';

/** And by the count of contractors' VAT on 1331, with refunds (issue 391). */
export const VAT_ON_1331_RULES = 'vatReturnRules391';
/** The last version without it. Only named to the owner. */
export const VAT_ON_1331_BEFORE = '0.4.62';

/** And by issue 423's: tax the supplier isn't paid doesn't lower [23]. */
export const VAT_NOT_PAID_RULES = 'vatReturnRules423';

/** And by this: VAT that waits on an account read with 1331 counts once. */
export const VAT_WAITS_RULES = 'vatReturnWaits';
/** The last version that had it twice in [22]. Only named to the owner. */
export const VAT_WAITS_BEFORE = '0.4.77';

/** And by this (issue 435): unpaid VAT takes nothing off [22]. */
export const VAT_UNPAID_RULES = 'vatUnpaidCarried';
/** The last version where it did. Only named to the owner. */
export const VAT_UNPAID_BEFORE = '0.4.81';

/** And by this: VAT on sales on accounts below 33311 counts (issue 427). */
export const VAT_BELOW_RULES = 'vatBelow33311';

export const EARLIER_PERIOD_CHANGED = 'EARLIER_PERIOD_CHANGED';
export const EARLIER_PERIOD_CHANGED_WORDS =
  'An earlier period has changed. In [22], use [43] of the return for the period just before this one, as first filed (carriedForwardIn), not the figure from the books. Otherwise the same VAT can be counted twice, here and in [37] or [38]. Ask the owner whether a supplementary return has been filed since. If so, the accountant decides [22], [37] and [38] first.';

export interface VatReturnChangeCause {
  /** `besideCharge`: issue 299's sales, when none of the others says it. */
  why: RecountedWhy | 'besideCharge';
  documents: string[];
  net?: string;
  vat?: string;
}

export interface VatReturnChanges {
  /** "Before" is what this version would have shown. */
  version: string;
  period: string;
  lines: { id: string; before: string; now: string }[];
  causes: VatReturnChangeCause[];
  /**
   * What it means if the period is filed: [40] went up; went down, by input
   * VAT or by sales alone (a credit note); only [43] changed; or sales and
   * input VAT both did. `selfPaid`: some of the input VAT is owed by the
   * company itself, so whether it can be deducted comes first. Null: [40] and
   * [43] are as they were.
   */
  effect:
    | 'tooLittle'
    | 'tooMuch'
    | 'tooMuchSales'
    | 'carried'
    | 'both'
    | 'selfPaid'
    | null;
  /** How much [40] changed; for `selfPaid`, how much VAT that is. */
  amount?: string;
  /** With `selfPaid`: sales, or other input VAT, changed too. */
  otherChanges?: true;
  /**
   * A sale whose VAT was held is counted now: it may have been declared by
   * hand in the month of the payment (issue 296).
   */
  paidMonthToo?: true;
  /** [43] by this period's own change, when only that changed. */
  carried?: { before: string; now: string };
  /** It is recorded as filed, with other figures than now. */
  recorded?: RecordedBeside;
  /** [22] differs too: an earlier period's change, left out of `effect`. */
  carriedForwardChanged?: true;
  message: string;
}

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

const causeWords = (c: VatReturnChangeCause): string => {
  const who = namedDocuments(c.documents);
  switch (c.why) {
    case 'ownTemplate':
      return `sales on the company's own tax templates, ${String(
        c.net
      )} before tax and ${String(c.vat)} VAT (${who})`;
    case 'inputVat':
      return `purchase VAT on 1332 or held until payment, ${String(
        c.vat
      )} (${who})`;
    case 'reverseCharge':
      return `bills with VAT that isn't paid to the supplier, whose value in [23] is now what the supplier is paid (${who})`;
    case 'notPaid':
      return `bills with tax that the supplier isn't paid, whose value in [23] is now the price before tax (${who})`;
    case 'contractorVat':
      return `bills of foreign contractors with VAT on 1332, or with VAT held until payment, whose value in [23] is now without that VAT (${who})`;
    case 'mixedSale':
      return `sales with a line on a tax for purchases, whose other lines now keep their own VAT (${who})`;
    case 'besideCharge':
      return `sales with more than one tax template, each line of which now has its own value and VAT (${who})`;
  }
};

/** Recorded with other figures than either: no amount can be said. */
const ASK_WHAT_TO_CORRECT =
  'Compare these invoices with the return that was filed, and ask the accountant soon what has to be corrected, before the tax office announces an inspection.';

/** The comparison's words for the agent; the page has its own. */
function changesMessage(c: Omit<VatReturnChanges, 'message'>): string {
  const { period, version, amount, recorded } = c;
  const causes = c.causes.map(causeWords).join('; ');
  const what = recorded
    ? `${recordedWords(
        recorded
      )} It counts invoices that earlier versions left out or put on other lines, which can be why: ${causes}.`
    : `This version counts invoices that earlier versions left out or put on other lines, so ${period} has changed: ${causes}. "Before" is what version ${version} would have shown. It isn't a record of what was filed.`;
  const first = recorded
    ? ''
    : "If this return isn't filed yet, use the new figures. If it is, compare them with the return that was filed: if these invoices were added by hand then, there may be nothing left to correct.";
  const then = {
    tooLittle: `If they were missing, ${String(
      amount
    )} too little VAT was declared for ${period}. Ask the accountant soon about a supplementary return for that period. The extra tax is paid with late-payment interest, and it matters that this is done before the tax office announces an inspection.`,
    tooMuch: `If this VAT was missing, ${String(
      amount
    )} too much was declared as payable for ${period}. Don't file that period again before asking the accountant. Missed purchase VAT is normally declared in the return of the period when it is found, in [38], and before the tax office announces an inspection.`,
    tooMuchSales: `If they were missing, ${String(
      amount
    )} too much VAT was declared for ${period}. Ask the accountant about a supplementary return for that period, and about the tax paid too much.`,
    selfPaid: `${String(
      amount
    )} of this is VAT that the company has to pay to the tax office itself on a purchase, such as a service from abroad. It isn't in [28]. It can be deducted only if the company has declared and paid it. Ask the accountant before deducting it, or correcting a return that was filed.`,
    carried: `The tax to pay for ${period} doesn't change, only the VAT carried forward: ${String(
      c.carried?.before
    )} before, ${String(
      c.carried?.now
    )} now. If this return is filed, ask the accountant. The difference is normally declared in the return of the period when it is found: [38] if the VAT carried forward goes up, [37] if it goes down.`,
    both: 'This period has changes in both sales and purchase VAT, and they may have to be corrected in different returns. If it is filed, ask the accountant how to correct each.',
  };
  const earlier = `[22] from the books has changed too, because of an earlier period: see ${EARLIER_PERIOD_CHANGED}. What follows is about ${period} alone.`;
  const other = recorded?.as === 'other';
  return [
    what,
    ...(first ? [first] : []),
    ...(c.carriedForwardChanged ? [earlier] : []),
    ...(other ? [ASK_WHAT_TO_CORRECT] : c.effect ? [then[c.effect]] : []),
    ...(c.otherChanges
      ? [
          'This period has other changes too, and each may have to be corrected in a different return. If it is filed, ask the accountant soon.',
        ]
      : []),
    ...(c.paidMonthToo
      ? [
          'If the company declared the VAT of these sales in the month when the customer paid, that return has to be corrected too. Otherwise the tax is paid twice.',
        ]
      : []),
  ].join(' ');
}

type Figures = Record<string, Units>;
/** The form's order. */
const LINES = [
  ...[
    '22',
    '23',
    '24',
    '25',
    '26',
    '27',
    '28',
    '29',
    '30',
    '31',
    '32',
    '33',
    '32a',
  ],
  ...['34', '35', '36', '40a', '40', '41', '43'],
];

/** The lines that differ, in the form's order. */
export const changedFigures = (
  before: Figures,
  now: Figures,
  money: (v: Units) => string
) =>
  LINES.filter((id) => before[`v${id}`] !== now[`v${id}`]).map((id) => ({
    id,
    before: money(before[`v${id}`]),
    now: money(now[`v${id}`]),
  }));

/** Issue 298: said beside the bills in a period an earlier version showed. */
export const contractorChangeWords = (
  period: string,
  lines: { id: string; before: string; now: string }[]
) =>
  `Earlier versions of Pacioli counted the VAT on all bills and debit notes of the contractors whose VAT the company withholds, so ${period} has changed: ${lines
    .map((l) => `[${l.id}] ${l.before} before, ${l.now} now`)
    .join(
      '; '
    )}. "Before" isn't a record of what was filed, so ask the owner. If the return was filed with that VAT counted, what was declared or carried forward may be wrong by it: ask the accountant soon whether it needs a supplementary return, before the tax office announces an inspection.`;

/** Why [22] from the books was another figure in earlier versions. */
export interface Was22Reason {
  why:
    | 'unpaid'
    | 'unpaidOwn'
    | 'paid'
    | 'notBooked'
    | 'notDeducted'
    | 'refund'
    | 'twice'
    | 'twiceOff';
  amount: Units;
}

/** Why, as the versions of then had it. */
export const was22Why = (why: string, x: string): string => {
  switch (why) {
    case 'unpaid':
      return `They took off ${x} of VAT withheld for foreign contractors and not yet paid.`;
    case 'unpaidOwn':
      return `They took off ${x} of VAT of an earlier period that was still unpaid.`;
    case 'notBooked':
      return `They left out ${x} of VAT withheld for foreign contractors that a return deducts and that wasn't on 1331 when this period began.`;
    case 'paid':
      return `They counted ${x} of VAT paid for foreign contractors, beyond what was withheld by then, as the company's own.`;
    case 'notDeducted':
      return `They kept ${x} of foreign contractors' VAT on 1331 that no return deducts, such as from their bills.`;
    case 'refund':
      return `They kept ${x} of a refund booked in this period.`;
    case 'twice':
      return `They counted ${x} of VAT on unpaid bills twice: it waits for the payment on an account that counts in [22] itself, such as 1331-01.`;
    case 'twiceOff':
      return `They took off ${x} of VAT on suppliers' credit notes twice: until the supplier pays the company back, it waits on an account that counts in [22] itself, such as 1331-01.`;
  }
  return '';
};

/**
 * Issues 390 and 391: what earlier versions had in [22] from the books. A file
 * can come from versions without either change, and then both can be the reason:
 * each is named with its amount, those that made it too low first.
 */
export const was22Words = (
  /** The last version that showed it. */
  version: string,
  before: string,
  now: string,
  higher: boolean,
  reasons: Was22Reason[],
  money: (v: Units) => string,
  recorded?: RecordedBeside
) => {
  const said = reasons.map((r) => was22Why(r.why, money(r.amount)));
  const what = `Versions ${version} and earlier of Pacioli showed another [22] from the books: ${before} before, ${now} now. ${said.join(
    ' '
  )}`;
  if (recorded)
    return `${what} ${recordedWords(
      recorded
    )} Ask the accountant soon whether it needs a supplementary return, the first such period first. If one has been filed since, record that too.`;
  return `${what} "Before" isn't a record of what was filed, so ask the owner. If this period was filed with the ${
    higher
      ? 'higher figure, too little VAT may have been paid, or too much carried forward: ask the accountant soon'
      : 'lower figure, too much VAT may have been paid, or too little carried forward: ask the accountant'
  } whether it needs a supplementary return, the first such period first. In any return still to be filed, [22] is [43] of the return for the period just before it, as first filed (carriedForwardIn), not this figure. If a supplementary return has been filed since, the accountant decides [22], [37] and [38] first: otherwise the same VAT can be counted twice.`;
};

/** Issue 390: which tax it was is decided by what was due. */
export const unnamedVatWords = (entries: string[], amount: string) =>
  `${namedDocuments(
    entries
  )} took VAT off 33311 without naming a contractor. Going by what was due, ${amount} of it is counted as VAT withheld for foreign contractors. Ask the owner what was paid: the tax payment slip says which tax it was. If it was the contractors' VAT, [22] from the books is right. If all of it was the company's own VAT, [22] is too low by up to ${amount}: ask the owner for [43] of the return for the period just before this one, as first filed, and give it as carriedForwardIn. The entries themselves don't need to change. For the next payment of a contractor's VAT, link the voucher that withheld it (the entry's links).`;

/** Issue 298: the contractors, or their terms, changed after the deadline. */
export const contractorSetupWords = (
  day: string,
  change: { added: string[]; takenOff: string[]; otherTerms: string[] },
  lines: { id: string; before: string; now: string }[]
) =>
  `The foreign contractors of this return, or their terms, changed after its filing deadline (${day}): ${(
    [
      ['added', change.added],
      ['taken off', change.takenOff],
      ['other terms', change.otherTerms],
    ] as const
  )
    .filter(([, names]) => names.length)
    .map(([what, names]) => `${what}: ${names.join(', ')}`)
    .join(
      '; '
    )}. With the contractors as they were on that day, and as they are now: ${lines
    .map((l) => `[${l.id}] ${l.before} then, ${l.now} now`)
    .join(
      '; '
    )}. Pacioli doesn't know what was filed, so ask the owner. If it was filed as it was on that day, ask the accountant soon whether it needs a supplementary return. If it was filed as it is now, nothing is left to do.`;

/** The period's figures by both rules; null when nothing differs. */
export function vatReturnChanges(
  period: string,
  before: Figures,
  /** The new rules with the [22] shown before: this period's own change. */
  own: Figures,
  now: Figures,
  lists: { purchases: VatListResult; sales: VatListResult },
  money: (v: Units) => string
): VatReturnChanges | null {
  if (LINES.every((id) => before[`v${id}`] === own[`v${id}`])) return null;
  const lines = changedFigures(before, now, money);

  const causes: VatReturnChangeCause[] = [];
  for (const { invoice, why } of [
    ...(lists.sales.recounted ?? []),
    ...(lists.purchases.recounted ?? []),
  ]) {
    const at = causes.find((c) => c.why === why);
    if (at) at.documents.push(invoice);
    else causes.push({ why, documents: [invoice] });
  }
  const told = new Set(lists.sales.recounted?.map((r) => r.invoice));
  const split = (lists.sales.splitAnew ?? []).filter(
    (s) => !told.has(s.invoice)
  );
  if (split.length)
    causes.push({
      why: 'besideCharge',
      documents: split.map((s) => s.invoice),
    });
  const ownSales = lists.sales.rows.filter((r) => r.ownTemplate);
  const total = (rows: object[], key: string) =>
    money(rows.reduce((n, r) => n + u((r as Figures)[key]), ZERO));
  for (const c of causes) {
    if (c.why === 'ownTemplate')
      Object.assign(c, {
        net: total(ownSales, 'net'),
        vat: total(ownSales, 'vat'),
      });
    if (c.why === 'inputVat')
      c.vat = total(lists.purchases.otherInputVat ?? [], 'vat');
  }

  const has = (...whys: VatReturnChangeCause['why'][]) =>
    causes.some((c) => whys.includes(c.why));
  const salesToo = has('ownTemplate', 'mixedSale', 'besideCharge');
  const payable = own.v40 - before.v40;
  const moved = payable !== ZERO || own.v43 !== before.v43;
  // Never netted, also when the two come to the same.
  const selfPaid = u(lists.purchases.selfPaid);
  const inputVat = (lists.purchases.otherInputVat ?? []).reduce(
    (n, r) => n + u(r.vat),
    ZERO
  );
  const effect: VatReturnChanges['effect'] =
    selfPaid !== ZERO
      ? 'selfPaid'
      : salesToo && has('inputVat')
      ? 'both'
      : !moved
      ? null
      : payable > ZERO
      ? 'tooLittle'
      : payable < ZERO
      ? has('inputVat')
        ? 'tooMuch'
        : 'tooMuchSales'
      : 'carried';
  const otherChanges =
    effect === 'selfPaid' && (salesToo || inputVat !== selfPaid);
  const earlier = now.v22 !== before.v22;
  const out = {
    version: VAT_RULES_BEFORE,
    period,
    lines,
    causes,
    effect: effect,
    ...(earlier ? { carriedForwardChanged: true as const } : {}),
    ...(otherChanges ? { otherChanges } : {}),
    ...((effect === 'tooLittle' || effect === 'both' || otherChanges) &&
    lists.sales.recounted?.some((r) => r.held)
      ? { paidMonthToo: true as const }
      : {}),
    ...(effect === 'selfPaid'
      ? { amount: money(selfPaid < ZERO ? -selfPaid : selfPaid) }
      : effect === 'tooLittle' ||
        effect === 'tooMuch' ||
        effect === 'tooMuchSales'
      ? { amount: money(payable < ZERO ? -payable : payable) }
      : {}),
    ...(effect === 'carried'
      ? { carried: { before: money(before.v43), now: money(own.v43) } }
      : {}),
  };
  return { ...out, message: changesMessage(out) };
}

/** The same for a period recorded as filed, in its own words. */
export function withRecord(
  { message, ...changes }: VatReturnChanges,
  recorded: RecordedBeside | null
): VatReturnChanges {
  if (!recorded) return { ...changes, message };
  const out = { ...changes, recorded };
  return { ...out, message: changesMessage(out) };
}

/** The moment this file began to count by `rules`, or null. */
export async function updatedTo(fyo: Fyo, rules: string): Promise<Date | null> {
  const [run] = (await fyo.db.getAllRaw(ModelNameEnum.PatchRun, {
    fields: ['created'],
    filters: { name: rules },
  })) as { created?: string }[];
  const updated = run?.created ? new Date(run.created) : null;
  return updated && !Number.isNaN(updated.getTime()) ? updated : null;
}

/**
 * The first day after the periods an earlier version can have shown: those
 * that began before `updated`, by months or by quarters.
 */
export function shownUntil(
  updated: Date,
  timeZone: string,
  quarterly: boolean
): string {
  const [y, m] = dateIn(updated, timeZone).split('-').map(Number);
  const next = quarterly ? Math.floor((m - 1) / 3) * 3 + 4 : m + 1;
  return next > 12
    ? `${y + 1}-01-01`
    : `${y}-${String(next).padStart(2, '0')}-01`;
}

/**
 * That day for this file. Null: none, as the file was made with these rules
 * (nothing was posted before they came), or its accounts for VAT got their
 * numbers later (issue 419).
 */
export async function shownBeforeUntil(
  fyo: Fyo,
  quarterly: boolean,
  rules = VAT_RETURN_RULES
): Promise<string | null> {
  const updated = await updatedWithBooks(fyo, rules);
  if (!updated) return null;
  const { timeZone } = await companyTimeZone(fyo);
  return shownUntil(updated, timeZone, quarterly);
}

/** When this file began to count by `rules`, and its day; null as above. */
export async function countsSince(
  fyo: Fyo,
  rules: string
): Promise<{ at: Date; day: string } | null> {
  const at = await updatedWithBooks(fyo, rules);
  if (!at) return null;
  const { timeZone } = await companyTimeZone(fyo);
  return { at, day: dateIn(at, timeZone) };
}

/** When it did, if anything was posted before. */
async function updatedWithBooks(fyo: Fyo, rules: string): Promise<Date | null> {
  const updated = await updatedTo(fyo, rules);
  if (!updated) return null;
  const [first] = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['created'],
    orderBy: 'created',
    order: 'asc',
    limit: 1,
  })) as { created?: string }[];
  if (!first?.created || !(new Date(first.created) < updated)) return null;
  // Nor had a version before a return to show, without the accounts for it.
  const possible = await returnPossibleSince(fyo);
  if (possible && possible >= updated) return null;
  return updated;
}

/**
 * Whether a document before `day` counts otherwise than by the old rules, so
 * [22] from the books can hold VAT that a filed return didn't have.
 */
export async function earlierPeriodChanged(
  fyo: Fyo,
  day: string,
  /** The input VAT accounts besides 1331, and the rows held for all. */
  otherInputs: string[],
  held: HeldTaxRow[],
  /** The account Pacioli's own sales templates post to. */
  output: string[]
): Promise<boolean> {
  if (held.some((r) => r.schemaName.endsWith('Invoice') && r.date < day))
    return true;
  const isBefore = (date: unknown) =>
    (calendarDateString(date as string) ?? '') < day;
  if (otherInputs.length) {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date'],
      filters: {
        account: ['in', otherInputs],
        referenceType: 'PurchaseInvoice',
        reverted: false,
      },
    })) as { date: unknown }[];
    if (rows.some((r) => isBefore(r.date))) return true;
  }

  const own: string[] = [];
  const wrong = new Set<string>();
  for (const { name } of (await fyo.db.getAllRaw('Tax', {
    fields: ['name'],
  })) as { name: string }[]) {
    if (parseVatTemplateName(name)?.side === 'OUT') continue;
    own.push(name);
    if ((await taxSideOf(fyo, name)) === 'purchase') wrong.add(name);
  }
  const lines = own.length
    ? ((await fyo.db.getAllRaw('SalesInvoiceItem', {
        fields: ['parent', 'tax'],
        filters: { tax: ['in', own] },
      })) as { parent: string; tax: string }[])
    : [];
  if (!lines.length) return false;
  const categoryOf = ownSalesCategories(fyo, new Set(output));
  for (const sale of (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name', 'date', 'returnAgainst'],
    filters: {
      name: ['in', [...new Set(lines.map((l) => l.parent))]],
      submitted: true,
      cancelled: false,
    },
  })) as { name: string; date: unknown; returnAgainst?: string | null }[]) {
    if (!isBefore(sale.date)) continue;
    const of = sale.returnAgainst
      ? await fyo.getValue('SalesInvoice', sale.returnAgainst, 'date')
      : sale.date;
    const mine = lines.filter((l) => l.parent === sale.name);
    for (const { tax } of mine)
      if (await categoryOf(tax, calendarDateString(of as string) ?? ''))
        return true;
    // A line on a tax for purchases beside another.
    if (mine.some((l) => wrong.has(l.tax))) {
      const all = (await fyo.db.getAllRaw('SalesInvoiceItem', {
        fields: ['tax'],
        filters: { parent: sale.name },
      })) as { tax?: string | null }[];
      if (new Set(all.map((l) => l.tax ?? '')).size > 1) return true;
    }
  }
  return false;
}

/**
 * The sales of `splitAnew` posted before this file was updated to issue 299's
 * rule: no earlier version counted one that was posted since.
 */
export async function countedBefore(
  fyo: Fyo,
  splitAnew: SplitAnew[] | undefined
): Promise<SplitAnew[]> {
  if (!splitAnew?.length) return [];
  const updated = await updatedTo(fyo, VAT_SPLIT_RULES);
  if (!updated) return [];
  const posted = await postedAt(
    fyo,
    splitAnew.map((s) => s.invoice)
  );
  return splitAnew.filter(
    (s) => new Date(posted.get(s.invoice) ?? '') < updated
  );
}

/**
 * Issue 299: the sales that versions before it counted wrongly in this return,
 * with what their lines in it were and are. Those that `changes` names are told
 * there: its lines hold their difference. Null: none, or their figures come to
 * the same on every line (a sale and its credit note).
 */
export function salesSplitAnew(
  /** By `countedBefore`. */
  before: SplitAnew[],
  changes: VatReturnChanges | null,
  money: (v: Units) => string = formatUnits
) {
  const told = new Set(changes?.causes.flatMap((c) => c.documents));
  const rows = before.filter((s) => !told.has(s.invoice));
  if (!movedLines(rows)) return null;
  const total = (key: 'netBefore' | 'vatBefore' | 'net' | 'vat') =>
    money(rows.flatMap((s) => s.lines).reduce((n, l) => n + u(l[key]), ZERO));
  const documents = rows.map((s) => s.invoice);
  const out = {
    code: 'SALES_BESIDE_CHARGE',
    documents,
    netBefore: total('netBefore'),
    vatBefore: total('vatBefore'),
    net: total('net'),
    vat: total('vat'),
  };
  if (out.netBefore === out.net && out.vatBefore === out.vat)
    return {
      ...out,
      linesOnly: true as const,
      message: `Earlier versions of Pacioli put part of ${namedDocuments(
        documents
      )} on the wrong lines of this return. The totals are the same: ${
        out.net
      } before tax and ${
        out.vat
      } VAT. If this period is filed, compare each line with the return that was filed, and ask the accountant whether to correct it.`,
    };
  return {
    ...out,
    message: `Earlier versions of Pacioli counted ${namedDocuments(
      documents
    )} wrongly in this return: ${out.netBefore} before tax and ${
      out.vatBefore
    } VAT. Now it is ${out.net} and ${
      out.vat
    }. If this period is filed, compare it with the return that was filed, and ask the accountant whether to correct it. If VAT was carried forward in [43], check the returns after it too.`,
  };
}

/**
 * Issue 423: the bills that versions before it showed with too low a price in
 * [23], posted before this file got that rule. Those that `changes` names are
 * told there. Null: none, or it comes to nothing (a bill and its debit note).
 */
export async function billsPriceAnew(
  fyo: Fyo,
  notPaid: VatListResult['notPaid'],
  changes: VatReturnChanges | null,
  money: (v: Units) => string = formatUnits
) {
  const told = new Set(
    changes?.causes
      .filter((c) => c.why === 'notPaid')
      .flatMap((c) => c.documents)
  );
  const left = (notPaid ?? []).filter((b) => !told.has(b.invoice));
  const updated = left.length ? await updatedTo(fyo, VAT_NOT_PAID_RULES) : null;
  if (!updated) return null;
  const posted = await postedAt(
    fyo,
    left.map((b) => b.invoice)
  );
  const rows = left.filter(
    (b) => new Date(posted.get(b.invoice) ?? '') < updated
  );
  const more = rows.reduce((n, b) => n + u(b.net), ZERO);
  if (more === ZERO) return null;
  const notes = more < ZERO;
  const documents = rows.map((b) => b.invoice);
  const net = money(notes ? -more : more);
  return {
    code: 'BILLS_PRICE_ANEW',
    documents,
    net,
    ...(notes ? { notes: true as const } : {}),
    message: `Earlier versions of Pacioli showed [23] ${net} too ${
      notes ? 'high' : 'low'
    } because of ${namedDocuments(
      documents
    )}: they counted tax that the supplier isn't paid as a lower price. [24], [25] and the tax to pay don't change by this. If the Human ${
      notes ? 'took it off' : 'added it to'
    } [23] by hand before filing, that return is right already. If not, and this period is filed, don't file it again for this before asking the accountant.`,
  };
}

/** Whether the lines of these sales, added up by rate, are other than before. */
function movedLines(rows: SplitAnew[]): boolean {
  const off = new Map<string, [Units, Units]>();
  for (const l of rows.flatMap((s) => s.lines)) {
    const [net, vat] = off.get(l.rate) ?? [ZERO, ZERO];
    off.set(l.rate, [
      net + u(l.net) - u(l.netBefore),
      vat + u(l.vat) - u(l.vatBefore),
    ]);
  }
  return [...off.values()].some(([net, vat]) => vat !== ZERO || net !== ZERO);
}

/**
 * Whether such a sale before `day` has other VAT in the return now, so the
 * [43] that was filed isn't what the books give for [22].
 */
export async function earlierSplitAnew(
  fyo: Fyo,
  day: string
): Promise<boolean> {
  const own = (
    (await fyo.db.getAllRaw('Tax', { fields: ['name'] })) as { name: string }[]
  )
    .map((t) => t.name)
    .filter((name) => !parseVatTemplateName(name));
  if (!own.length) return false;
  const parents = (
    (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['parent'],
      filters: { tax: ['in', own] },
    })) as { parent: string }[]
  ).map((l) => l.parent);
  if (!parents.length) return false;
  const taxes = new Map<string, Set<string>>();
  const names = [...new Set(parents)];
  // In groups: SQLite takes a limited number of values in one query.
  for (let i = 0; i < names.length; i += 500)
    for (const l of (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['parent', 'tax'],
      filters: { parent: ['in', names.slice(i, i + 500)] },
    })) as { parent: string; tax?: string | null }[])
      taxes.set(
        l.parent,
        (taxes.get(l.parent) ?? new Set<string>()).add(l.tax ?? '')
      );
  const only = new Set(
    [...taxes].filter(([, of]) => of.size > 1).map(([name]) => name)
  );
  if (!only.size) return false;
  const { splitAnew = [] } = await getVatInvoiceList(fyo, {
    kind: 'sales',
    fromDate: '0001-01-01',
    toDate: dayBefore(day),
    only,
  });
  // Each by itself: a sale and its credit note can be in two returns.
  return (await countedBefore(fyo, splitAnew)).some(
    (s) =>
      s.lines.reduce((n, l) => n + u(l.vat) - u(l.vatBefore), ZERO) !== ZERO
  );
}

/**
 * Issue 384: this period's invoices whose tax the owner put back to what was
 * approved. Until then this return showed them with the tax that a version up
 * to 0.4.57 had put on their lines. By the records of that action.
 */
export async function taxPutBack(
  fyo: Fyo,
  period: { fromDate: string; toDate: string }
) {
  const records = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'targetType', 'targetName', 'after', 'created'],
    filters: { kind: LINES_PUT_BACK },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, string>[];
  const { timeZone } = await companyTimeZone(fyo);
  const documents: string[] = [];
  const audit: string[] = [];
  let on = '';
  for (const r of records) {
    const { lines } = JSON.parse(r.after) as { lines: { field: string }[] };
    if (!lines.some(({ field }) => field === 'tax')) continue;
    const date = calendarDateString(
      (await fyo.getValue(r.targetType, r.targetName, 'date')) as string
    );
    if (!date || date < period.fromDate || date > period.toDate) continue;
    if (!documents.includes(r.targetName)) documents.push(r.targetName);
    audit.push(r.name);
    on = dateIn(new Date(r.created), timeZone);
  }
  if (!documents.length) return null;
  return {
    code: 'TAX_PUT_BACK',
    documents,
    audit,
    on,
    message: `The owner put the tax on ${namedDocuments(
      documents
    )} back to what was approved (last on ${on}). Versions up to 0.4.57 had changed it after they posted, so this return and its lists showed other figures before. If this period is filed, compare it with the return that was filed, and ask the accountant whether to correct it. If VAT was carried forward in [43], check the returns after it too.`,
  };
}
