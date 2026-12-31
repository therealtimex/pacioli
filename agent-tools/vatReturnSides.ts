/**
 * Issue 261 (and 289, 291): the posted invoices whose VAT the return 01/GTGT
 * misses or puts on the wrong lines, because of their tax template. The
 * return isn't changed: each document is named with what it does to the lines.
 *
 * - Bills whose VAT is on the output VAT account (33311): it is in [23] as
 *   goods and not in [24].
 * - Bills that hold their VAT until they are paid (1388): counted in the bill's
 *   month, and named while any of it is held, as it may be held for a reason
 *   that isn't the payment (issue 291). VAT on 1332 is counted like 1331's.
 *   One that is paid, whose payments moved something else than its VAT (issue
 *   353), has a code of its own: it doesn't wait for a payment.
 * - Bills with VAT the company owes itself (rows on both sides, a reverse
 *   charge): in [24], not in [28] (issue 297).
 * - Bills whose VAT is deducted, with tax that the supplier isn't paid on an
 *   account without a number (issue 423): VAT the company owes itself, or tax
 *   it withholds. Nothing tells which, so it is asked.
 * - Bills with tax on an account that can be VAT, though its number doesn't
 *   say so (issue 419): in [23] as goods and not in [24]. Contractors' too.
 *   Those the company owes itself, on such accounts, have a code of their own:
 *   [23] has only what the supplier is paid of it.
 * - Sales whose VAT is on an input VAT account.
 * - Sales on the company's own template, when its rate or account doesn't make
 *   the line clear: in no line. The others are counted (issue 289,
 *   models/regionalModels/vn/ownSalesTax.ts). One at 8% dated after that rate
 *   ended has a code of its own (issue 258): its VAT may be too low.
 *
 * A note is taken off its invoice only within the same return: in a later one
 * it is named by itself, with what it does there. Left out: bills at 0% (they
 * post nothing), and the foreign contractors, whom the return handles by
 * themselves (except for VAT the company owes itself). Their bills' own VAT
 * has codes of its own (issue 298, vatContractorBills.ts): what the return
 * leaves out, and what it keeps for those without VAT withheld.
 */
import type { Fyo } from 'fyo';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  accountSideOf,
  IMPORT_VAT_ACCOUNT,
  isVatByNumber,
  isUnderCode,
  mayBeSalesVat,
  mayBeVat,
  taxSideOf,
  wrongAccountOf,
} from 'models/baseModels/Tax/taxSide';
import { calendarDateString } from 'models/posting/postingContent';
import { ownCutTemplates } from 'models/regionalModels/vn/ownSalesTax';
import { vatCutDay, vatCutSpans } from 'models/regionalModels/vn/vatCut';
import { refKey } from 'models/regionalModels/vn/vndFigures';
import { parseVatTemplateName } from 'regional/vn';
import {
  getVatInvoiceList,
  vatPartsOf,
  VatListResult,
  VatVndMissingError,
} from 'reports/vn/vatInvoiceList';
import { toCalendarDate } from 'utils/dates';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { heldTaxWrong } from './heldTaxWrong';
import { ContractorBill, isVietnamVatInvoice } from './vatContractorBills';

export { mayBeSalesVat, mayBeVat };

export type VatSideCode =
  | 'BILLS_ON_SALES_VAT'
  | 'BILLS_VAT_HELD'
  | 'BILLS_VAT_MOVED_WRONG'
  | 'BILLS_OWE_VAT'
  | 'BILLS_MAY_OWE_VAT'
  | 'BILLS_ON_UNKNOWN_ACCOUNT'
  | 'BILLS_OWE_UNKNOWN_VAT'
  | 'CONTRACTOR_BILL_VAT'
  | 'CONTRACTOR_VAT_INVOICE'
  | 'CONTRACTOR_OWN_VAT'
  | 'SALES_ON_PURCHASE_VAT'
  | 'SALES_ON_PURCHASE_VAT_COUNTED'
  | 'SALES_ON_OWN_TEMPLATE'
  | 'SALES_ON_OWN_CUT_TEMPLATE'
  | 'SALES_ON_UNKNOWN_TEMPLATE'
  | 'SALES_ON_UNKNOWN_ACCOUNT'
  | 'SALES_WITH_CHARGE'
  | 'SALES_BESIDE_HELD_VAT';

export type VatSideIssue = {
  code: VatSideCode;
  /** The account the VAT is on (absent: on several, or none). */
  account?: string;
  documents: string[];
  /** Before tax; sales left out only. */
  net?: string;
  /** The VAT concerned, above zero; absent for a charge that isn't VAT. */
  vat?: string;
  /**
   * Instead of `vat` (issue 299): SALES_WITH_CHARGE, a charge that isn't VAT;
   * SALES_BESIDE_HELD_VAT and SALES_ON_UNKNOWN_ACCOUNT, a tax or charge that
   * may be VAT or not.
   */
  charge?: string;
  /** SALES_ON_UNKNOWN_ACCOUNT: what of `charge` is VAT, and its account. */
  known?: string;
  vatAccount?: string;
  /** One of these sales was made at the till, which can't be cancelled. */
  till?: true;
  /** These are notes whose invoices are in another return: the reverse. */
  notes?: true;
  /** Issue 258: they have the company's own 8% after this, its last day. */
  through?: string;
  message: string;
};

interface Row {
  code: VatSideCode;
  account?: string;
  document: string;
  /** The invoice itself, or the one a note returns. */
  of: string;
  net: Units;
  vat: Units;
  known?: Units;
  vatAccount?: string;
  till: boolean;
  through?: string;
}

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const NAMED = 20;
/** The documents in a sentence: the first ones, and how many more. */
export const namedDocuments = (names: string[]): string =>
  names.length > NAMED
    ? `${names.slice(0, NAMED).join(', ')} and ${names.length - NAMED} more`
    : names.join(', ');

const FIX_BILL =
  "Have any goods on one of these bills been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, and this return isn't filed yet, have each one cancelled and recorded again with a purchase tax. If one is paid, its payments are cancelled first and recorded again after. If the return is filed or the month is closed, ask your accountant before changing anything.";
const FIX_CONTRACTOR =
  "First ask the Human whether one of them is a Vietnamese VAT invoice. Such a bill keeps its VAT; it lacks the invoice's series and number. If this period isn't filed yet: a bill that isn't paid is cancelled and recorded again without the VAT. For a paid bill, its payment is cancelled first, with an approval of its own, then the bill, and both are recorded again: the tax withheld changes too, as it was worked out on the price with that VAT. If the period is filed, or the tax withheld is already paid to the tax office, ask the accountant before anything is cancelled.";
const FIX_SALE =
  "If it isn't filed yet and no e-invoice was issued for them, have them cancelled and recorded again with a sales tax. If one is paid, its payments are cancelled first and recorded again after. If the return is filed, the month is closed or an e-invoice was issued, ask your accountant before you file or change anything.";
/** What follows when the accountant adds sales by hand. */
const RECORD =
  'Then the Human records the return as they filed it on the VAT return page, so that the next one starts from its [43].';
/** A till's sale can't be cancelled, and its return is dated today. */
const AT_TILL =
  "A sale made at the till can't be cancelled. If its period isn't over, return it at the till and ring it up again. If it is over, ask your accountant.";
const NOTES =
  'They return invoices of another period with the same tax, so ask your accountant before changing anything.';

const FOR_ONE: Record<string, string> = {
  ...{ use: 'uses', put: 'puts', take: 'takes', have: 'has' },
  ...{ hold: 'holds', carry: 'carries' },
};

/** The sentence, in English (the page has it in the session's language). */
export function vatSideMessage(i: Omit<VatSideIssue, 'message'>): string {
  const message = messageForMany(i);
  const [one, ...more] = i.documents;
  if (more.length || !one || !message.startsWith(`${one} `)) return message;
  const [verb] = message.slice(one.length + 1).split(' ', 1);
  return FOR_ONE[verb]
    ? `${one} ${FOR_ONE[verb]}${message.slice(one.length + 1 + verb.length)}`
    : message;
}

function messageForMany(i: Omit<VatSideIssue, 'message'>): string {
  const who = namedDocuments(i.documents);
  const { account = '', net = '', vat = '', charge = '', notes } = i;
  const last = (i.through ?? '').split('-').reverse().join('/');
  const [low, high] = notes ? ['high', 'low'] : ['low', 'high'];
  // [25] is [24], and it sets the tax to pay.
  const lines = `[24] and [25] are ${vat} too ${low} and [23] ${vat} too ${high}`;
  const fixSale = i.till ? `${FIX_SALE} ${AT_TILL}` : FIX_SALE;
  const left = `this return leaves them out: ${
    notes ? 'minus ' : ''
  }${net} before tax and ${notes ? 'minus ' : ''}${vat} VAT`;
  const add =
    'Ask your accountant which lines they belong on, and add them before you file.';
  switch (i.code) {
    case 'BILLS_ON_SALES_VAT':
      return `${who} put purchase VAT on ${account}, so ${lines}. ${
        notes ? NOTES : FIX_BILL
      }`;
    case 'BILLS_VAT_HELD':
      return `${who} hold purchase VAT on ${account} until it is paid: ${vat}. This return counts it in [24] and [25] in the bill's month, because a purchase on credit can be deducted before it is paid. If a payment is past its due date, or the VAT is held for another reason, ask your accountant before you file.`;
    case 'BILLS_VAT_MOVED_WRONG':
      return `${who} are paid, but their payments moved another amount than their VAT from ${account}: ${vat} is right. This return counts that in [24] and [25] in the bill's month, so its lines are right. The books aren't: the month's check (get_period_close_check) names each bill and says how to put it right.`;
    case 'BILLS_OWE_VAT':
      return notes
        ? `${who} take back VAT that the company has to pay to the tax office itself. ${vat} of it is taken off [24] and [25] but not off [28]. They return bills of another period, so ask the accountant before changing anything.`
        : `${who} carry VAT that the company has to pay to the tax office itself, such as on a service from abroad. This return already deducts ${vat} of it, in [24] and [25], but none of that VAT is in [28]. It can be deducted only if the company has declared and paid it. Ask the accountant before the return is filed.`;
    case 'BILLS_MAY_OWE_VAT':
      return notes
        ? `${who} take back tax on ${account} that the supplier wasn't paid: ${vat}. If it is VAT that the company owes itself, this return takes it off [24] and [25], but not off [28]. They return bills of another period, so ask your accountant before changing anything.`
        : `${who} have tax on ${account} that the supplier isn't paid: ${vat}. The account has no number that says what it is for. If it is VAT that the company owes itself, as on a service from abroad, this return deducts it in [24] and [25], but it isn't in [28], and it can be deducted only if the company has declared and paid it. If it is tax withheld from the supplier, it changes nothing in this return. Ask the accountant before the return is filed. If they change [24] or [25], the Human records the return as they filed it on the VAT return page, so that the next one starts from its [43].`;
    case 'BILLS_ON_UNKNOWN_ACCOUNT':
      return notes
        ? `${who} take back tax on ${account}, and this return doesn't read VAT from there: ${vat}. It is taken off [23] as part of the price, and nothing is taken off [24] and [25]. They return bills of another period: if the VAT of those bills was deducted, this has to be taken off [24] and [25]. Ask your accountant before changing anything.`
        : `${who} have tax on ${account}, and this return doesn't read VAT from there: ${vat}. It is in [23] as part of the price, and not in [24] or [25]. Ask your accountant whether it is VAT that can be deducted. If it is, take it off [23] and add it to [24] and [25] before you file. The Human then records the return as they filed it on the VAT return page, so that the next one starts from its [43].`;
    case 'BILLS_OWE_UNKNOWN_VAT':
      return notes
        ? `${who} take back tax on ${account}: ${vat}. The company had to pay such tax to the tax office itself, and this return doesn't read VAT from its accounts. Nothing is taken off [24], [25] or [28] for it, and [23] is lowered by what the supplier gives back. They return bills of another period, so ask your accountant before changing anything.`
        : `${who} have tax on ${account}: ${vat}. The company has to pay such tax, or a part of it, to the tax office itself, as on a service from abroad, and this return doesn't read VAT from its accounts. None of it is in [24], [25] or [28]. [23] is what the supplier is paid, so take tax off [23] only as far as the supplier was paid it: often that is none. If it is VAT, it can be deducted only if the company has declared and paid it. Ask your accountant before the return is filed. If they add it to [24] and [25], the Human records the return as they filed it on the VAT return page, so that the next one starts from its [43].`;
    case 'CONTRACTOR_BILL_VAT':
      return notes
        ? `${who} take back VAT on bills of foreign contractors: ${vat}. Pacioli leaves the VAT of those bills out of the return, so it isn't taken off [24] or [25] either. They return bills of another period: if that period's return is filed and deducted it, ask the accountant.`
        : `${who} are bills of foreign contractors that carry VAT that can't be deducted: ${vat}. It isn't in [24] or [25]. What can be deducted is the VAT withheld and paid for them; Pacioli counts it in the month it is withheld. ${FIX_CONTRACTOR}`;
    case 'CONTRACTOR_VAT_INVOICE':
      return `${who} are bills of foreign contractors that have a Vietnamese VAT invoice, but the company withholds VAT for the same contractors: ${vat}. It isn't in [24] or [25] yet. Ask the accountant before the return is filed. If no VAT should be withheld for a contractor, set their vatGroup to notSubject (set_party_foreign_contractor): the VAT on all their bills then counts.`;
    case 'CONTRACTOR_OWN_VAT':
      return notes
        ? `${who} take back VAT on bills of foreign contractors for whom no VAT is withheld: ${vat}. It is taken off [24] and [25]. That is right only if the bills' VAT was deducted, with a Vietnamese VAT invoice from them. Ask the accountant if that isn't sure.`
        : `No VAT is withheld for the foreign contractors on ${who}, but the bills carry VAT: ${vat}. It is in [24] and [25]. It can be deducted only if they gave the company a Vietnamese VAT invoice. Ask the Human for it, and the accountant if that isn't sure.`;
    case 'SALES_ON_PURCHASE_VAT':
      return `${who} put sales VAT on ${account}, so ${left}. ${
        notes ? NOTES : fixSale
      }`;
    case 'SALES_ON_PURCHASE_VAT_COUNTED':
      return `${who} put sales VAT on ${account}, so [28] is ${vat} too ${low}, and the sales before tax, [30] or [32], ${vat} too ${high}. ${
        notes ? NOTES : fixSale
      }`;
    case 'SALES_ON_OWN_TEMPLATE':
      return `${who} use a tax template of the company's own that doesn't show which line they belong on, so ${left}. A template is clear only with one row whose VAT goes to 33311, at once or when the invoice is paid, at 10%, 8% or 5%, and 8% only on days when it applied. They are right in the books, so don't cancel them. ${
        notes
          ? add
          : `${add.slice(0, -1)}, and work out [40] and [43] again. ${RECORD}`
      }`;
    case 'SALES_ON_OWN_CUT_TEMPLATE':
      return notes
        ? `${who} are credit notes that use the company's own 8% tax template and are dated after ${last}, the last day of that rate, so this return doesn't take them off: ${net} before tax and ${vat} VAT. For a sale made while 8% applied, 8% is right. Ask your accountant which line they lower before you file.`
        : `${who} use the company's own 8% tax template and are dated after ${last}, the last day of that rate, so this return leaves them out: ${net} before tax and ${vat} VAT. If the goods or service were delivered by ${last}, 8% may be right. If not, the invoice has to be corrected and the company owes the difference. Ask your accountant which it is, and add them before you file.`;
    case 'SALES_ON_UNKNOWN_TEMPLATE':
      return `${who} use a tax template this return doesn't know, so ${left}. ${add}`;
    case 'SALES_ON_UNKNOWN_ACCOUNT':
      return `${who} have a tax or charge on ${account}, and Pacioli can't tell how much of it is VAT. This return ${
        notes ? "doesn't take those lines off" : 'leaves those lines out'
      }: ${net}, and ${charge} of tax or charge.${
        i.known
          ? ` Of that, ${i.known} is on ${String(
              i.vatAccount
            )}, an account for VAT.`
          : ''
      }${
        i.through
          ? ` These ${
              notes ? 'credit notes' : 'sales'
            } also have the company's own 8% VAT and are dated after ${last}, the last day of that rate. ${
              notes
                ? 'For a sale made while 8% applied, 8% is right.'
                : `If the goods or service were delivered by ${last}, 8% may be right. If not, the invoice has to be corrected and the company owes the difference.`
            }`
          : ''
      } Ask the accountant before the return is filed how much of it is VAT, and which lines of the return ${
        notes ? 'to take them off' : 'they belong on'
      }.`;
    case 'SALES_WITH_CHARGE':
      return `${who} have a charge that isn't VAT, so this return ${
        notes ? "doesn't take those lines off" : 'leaves those lines out'
      }: ${net}, and ${charge} of charge. Ask the accountant which lines they belong on. Money collected for others isn't part of the price, but a surcharge of the company's own is, and it can need VAT.`;
    case 'SALES_BESIDE_HELD_VAT':
      return `${who} have a tax or charge on ${account}, where the company also holds VAT, so Pacioli can't tell whether it is VAT. This return ${
        notes ? "doesn't take those lines off" : 'leaves those lines out'
      }: ${net}, and ${charge} on that account. Ask the accountant before the return is filed whether it is VAT, and which lines ${
        notes ? 'to take them off' : 'they belong on'
      }.`;
  }
}

/**
 * The accounts that tax templates post to and that can be VAT, though nothing
 * says so by number, or are below 33311 with another number, such as 01. Not
 * those in `read`.
 */
export async function otherTaxAccounts(
  fyo: Fyo,
  read: Set<string>
): Promise<string[]> {
  const details = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['account', 'payment_account', 'rate'],
  })) as { account: string; payment_account?: string | null; rate: unknown }[];
  const others = new Set<string>();
  for (const { account, payment_account: later, rate } of details) {
    // One that is held until payment is read where it moves to.
    if (
      Number(rate) > 0 &&
      account &&
      !read.has(account) &&
      !read.has(later ?? '') &&
      (await mayBeVat(fyo, account))
    )
      others.add(account);
    // Also what the company owes itself there (below zero), and what a payment
    // moves there.
    for (const at of Number(rate) ? [account, later] : [])
      if (at && !read.has(at) && (await accountSideOf(fyo, at)) === 'sales')
        others.add(at);
  }
  return [...others].sort();
}

/**
 * Those with money on them at the end of `asOf` (debit less credit). What waits
 * on an account for a payment (`held`) counts where it goes then, and not there,
 * unless nothing looks at where it goes. What waits on one of `read` is counted
 * there until the payment.
 */
export async function unreadTaxAccounts(
  fyo: Fyo,
  asOf: string,
  read: Set<string>,
  held: HeldTaxRow[] = []
): Promise<{ account: string; balance: Units }[]> {
  const out: { account: string; balance: Units }[] = [];
  const others = await otherTaxAccounts(fyo, read);
  const seen = new Set([...read, ...others]);
  for (const account of others) {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit'],
      filters: { account, reverted: false },
    })) as { date: string; debit: unknown; credit: unknown }[];
    const balance = rows
      .filter((r) => (calendarDateString(r.date) ?? '') <= asOf)
      .reduce((n, r) => n + u(r.debit) - u(r.credit), ZERO);
    const waiting = held
      .filter((r) => r.date <= asOf)
      .reduce(
        (n, r) =>
          n +
          (r.releasedTo === account && !read.has(r.holding)
            ? u(r.amount)
            : ZERO) -
          (r.holding === account && seen.has(r.releasedTo)
            ? u(r.amount)
            : ZERO),
        ZERO
      );
    if (balance + waiting !== ZERO)
      out.push({ account, balance: balance + waiting });
  }
  return out;
}

/**
 * Issue 427: the VAT on sales of a period that is on such accounts, by account:
 * a return filed as Pacioli showed it is without it; below zero for more on
 * credit notes. None where a document has no VND figures: that period's own
 * return says so.
 */
export async function salesVatElsewhere(
  fyo: Fyo,
  period: { from: string; to: string },
  read: Set<string>,
  /** Without what was posted after this ledger row. */
  upTo = Infinity
): Promise<{ account: string; vat: Units }[]> {
  if (!(await otherTaxAccounts(fyo, read)).length) return [];
  const sums = new Map<string, Units>();
  try {
    const { unread = [] } = await getVatInvoiceList(fyo, {
      kind: 'sales',
      fromDate: period.from,
      toDate: period.to,
      mayBeVat: (account) => mayBeSalesVat(fyo, account),
    });
    const later = new Set<string>();
    const names = [...new Set(unread.map((r) => r.invoice))];
    // At most so many names in one question to the database.
    for (let i = 0; upTo !== Infinity && i < names.length; i += 500)
      for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name', 'referenceName'],
        filters: {
          referenceType: 'SalesInvoice',
          referenceName: ['in', names.slice(i, i + 500)],
        },
      })) as { name: string; referenceName: string }[])
        if (Number(r.name) > upTo) later.add(r.referenceName);
    for (const r of unread)
      if (!later.has(r.invoice))
        sums.set(r.account, (sums.get(r.account) ?? ZERO) + u(r.vat));
  } catch (error) {
    if (!(error instanceof VatVndMissingError)) throw error;
  }
  return [...sums]
    .filter(([, vat]) => vat !== ZERO)
    .map(([account, vat]) => ({ account, vat }));
}

/** What a template does to the return on this side of the books; null: fine. */
interface Effect {
  code: VatSideCode;
  account?: string;
  /** The accounts its VAT was posted to. */
  on: string[];
  /** Others of them that are or can be for VAT, and the list doesn't read. */
  unread?: string[];
  /** SALES_ON_UNKNOWN_ACCOUNT: those that are for VAT by their number. */
  known?: string[];
}

async function effectOf(
  fyo: Fyo,
  tax: string,
  sales: boolean,
  /** The accounts of Pacioli's own templates on this side. */
  vatAccounts: string[]
): Promise<Effect[]> {
  const pack = parseVatTemplateName(tax);
  const side = await taxSideOf(fyo, tax);
  const rows = (
    (await fyo.db.getAllRaw('TaxDetail', {
      fields: ['account', 'payment_account', 'rate'],
      filters: { parent: tax },
    })) as { account: string; payment_account?: string | null; rate: unknown }[]
  ).filter((r) => Number(r.rate));
  const on = [...new Set(rows.map((r) => r.account))];
  if (side && side !== (sales ? 'sales' : 'purchase')) {
    const account =
      (await wrongAccountOf(fyo, tax, sales ? 'sales' : 'purchase')) ??
      undefined;
    if (!sales)
      return on.length ? [{ code: 'BILLS_ON_SALES_VAT', account, on }] : [];
    if (!pack) return [{ code: 'SALES_ON_PURCHASE_VAT', account, on }];
    return on.length
      ? [{ code: 'SALES_ON_PURCHASE_VAT_COUNTED', account, on }]
      : [];
  }
  if (sales) {
    if (pack) return [];
    const own = side === 'sales' || !rows.length;
    // Issue 299: with one that can be for a charge as well, beside 33311 or
    // not, nobody can say how much is VAT. What is known not to be stays out.
    const by = new Map<string, boolean | null>();
    for (const { account, payment_account: later } of rows) {
      // Held until payment, it is VAT by where it goes then.
      const goes = later ? await isVatByNumber(fyo, later) : false;
      const here = goes || (await isVatByNumber(fyo, account));
      const isVat = here || (goes === null ? null : here);
      // Two rows on one account: one that nobody can place decides.
      if (by.get(account) !== null)
        by.set(account, isVat === null ? null : isVat || !!by.get(account));
    }
    const open = [...by].filter(([, x]) => x !== false).map(([x]) => x);
    const maybe: Effect | null = [...by.values()].includes(null)
      ? {
          code: 'SALES_ON_UNKNOWN_ACCOUNT',
          account: open.join(', '),
          on,
          unread: open.filter((x) => !vatAccounts.includes(x)),
          known: open.filter((x) => by.get(x)),
        }
      : null;
    if (own) {
      const unread: string[] = [];
      const isUnread = async (account: string) =>
        !vatAccounts.includes(account) && (await mayBeSalesVat(fyo, account));
      // Held until payment, it is VAT by where it goes then.
      for (const { account, payment_account: later } of rows)
        if (
          !unread.includes(account) &&
          ((await isUnread(account)) || (later && (await isUnread(later))))
        )
          unread.push(account);
      if (maybe) return [maybe];
      return [{ code: 'SALES_ON_OWN_TEMPLATE', on, unread }];
    }
    if (maybe) return [maybe];
    if (open.length) return [{ code: 'SALES_ON_UNKNOWN_TEMPLATE', on }];
    // A sale of the period holds its VAT there until it is paid.
    return on.some((account) => vatAccounts.includes(account))
      ? [{ code: 'SALES_BESIDE_HELD_VAT', account: on.join(', '), on }]
      : [{ code: 'SALES_WITH_CHARGE', on }];
  }
  const out: Effect[] = [];
  // Issue 419: tax the company owes itself, on such an account as well.
  let owes = false;
  for (const { account, rate } of rows)
    if (
      Number(rate) < 0 &&
      (await mayBeVat(fyo, account)) &&
      // The list has this one back in the amount before tax.
      !(await isUnderCode(fyo, account, IMPORT_VAT_ACCOUNT))
    )
      owes = true;
  const code = owes ? 'BILLS_OWE_UNKNOWN_VAT' : 'BILLS_ON_UNKNOWN_ACCOUNT';
  for (const { account, payment_account: later, rate } of rows)
    if (
      Number(rate) > 0 &&
      !out.some((e) => e.account === account) &&
      // VAT held until payment is read by where it goes then.
      !(later && (await accountSideOf(fyo, later))) &&
      (await mayBeVat(fyo, account))
    )
      out.push({ code, account, on: [account] });
  return out;
}

/** Bills on the list that still hold their VAT, with what they posted there. */
function heldRowsOf(
  list: VatListResult,
  held: HeldTaxRow[],
  leaveOut: Set<string>,
  /** Issue 353: paid in full by the end of the period, and still not right. */
  paidWrong: Set<string>
): Row[] {
  const left = new Map<string, Units>();
  for (const r of held)
    if (r.invoice)
      left.set(r.invoice, (left.get(r.invoice) ?? ZERO) + u(r.amount));
  const party = new Map(list.rows.map((r) => [r.invoice, r]));
  // VAT the company owes itself has advice of its own.
  const selfOwed = new Map((list.selfOwed ?? []).map((o) => [o.invoice, o]));
  // What it holds besides that is named as on any other bill.
  const vatOf = (o: { invoice: string; account: string; vat: string }) =>
    u(selfOwed.get(o.invoice)?.heldElse?.[o.account] ?? o.vat);
  return (list.otherInputVat ?? [])
    .filter((o) => {
      const row = party.get(o.invoice);
      // A debit note takes its VAT off in its own month: nothing to ask.
      return (
        o.held &&
        row &&
        !row.isReturn &&
        vatOf(o) !== ZERO &&
        !leaveOut.has(row.party) &&
        left.get(o.invoice)
      );
    })
    .map((o) => ({
      code: paidWrong.has(o.invoice)
        ? 'BILLS_VAT_MOVED_WRONG'
        : 'BILLS_VAT_HELD',
      account: o.account,
      document: o.invoice,
      of: o.invoice,
      net: ZERO,
      vat: vatOf(o),
      till: false,
    }));
}

/**
 * Issue 297: bills with VAT the company owes itself, as in [24]. A foreign
 * contractor's too: the return handles the VAT withheld from them, not what
 * the bill's template puts in [24]. Issue 423: with an account, what may be it.
 */
async function selfOwedRowsOf(
  fyo: Fyo,
  list: VatListResult,
  /** Issue 298: what the return leaves out is said as that. */
  leftOut: Set<string>
): Promise<Row[]> {
  const row = new Map(list.rows.map((r) => [r.invoice, r]));
  const out: Row[] = [];
  for (const { invoice, vat, account } of [
    ...(list.selfOwed ?? []).map((o) => ({ ...o, account: undefined })),
    ...(list.mayOwe ?? []),
  ]) {
    const listed = row.get(invoice);
    if (!listed || leftOut.has(invoice)) continue;
    const of = listed.isReturn
      ? await fyo.getValue('PurchaseInvoice', invoice, 'returnAgainst')
      : null;
    out.push({
      code: account ? 'BILLS_MAY_OWE_VAT' : 'BILLS_OWE_VAT',
      account,
      document: invoice,
      of: (of as string) || invoice,
      net: ZERO,
      vat: u(vat),
      till: false,
    });
  }
  return out;
}

/** Issue 298: the contractors' bills, by what the return does with their VAT. */
async function contractorRowsOf(
  fyo: Fyo,
  code: VatSideCode,
  bills: ContractorBill[]
): Promise<Row[]> {
  const out: Row[] = [];
  const here = new Set(bills.map((b) => b.invoice));
  const valueOf = async (name: string, field: string) =>
    ((await fyo.getValue('PurchaseInvoice', name, field)) ?? null) as
      | string
      | null;
  for (const { invoice, isReturn, vat } of bills) {
    const of =
      (isReturn && (await valueOf(invoice, 'returnAgainst'))) || invoice;
    // With its bill in the period, a debit note goes with it. Alone, its own
    // words hold for either kind.
    const invoiced =
      code === 'CONTRACTOR_BILL_VAT' &&
      (!isReturn || here.has(of)) &&
      isVietnamVatInvoice(
        await valueOf(of, 'invoiceSeries'),
        await valueOf(of, 'invoiceNumber')
      );
    out.push({
      code: invoiced ? 'CONTRACTOR_VAT_INVOICE' : code,
      document: invoice,
      of,
      net: ZERO,
      vat,
      till: false,
    });
  }
  return out;
}

const refKeyOf = (invoice: string, tax: string) =>
  JSON.stringify([invoice, tax]);

/** Issue 419: for tax on an account that the return doesn't read. */
const UNKNOWN: VatSideCode[] = [
  'BILLS_ON_UNKNOWN_ACCOUNT',
  'BILLS_OWE_UNKNOWN_VAT',
];

/** On no line of the return. */
export const SALES_LEFT_OUT: VatSideCode[] = [
  'SALES_ON_PURCHASE_VAT',
  'SALES_ON_OWN_TEMPLATE',
  'SALES_ON_OWN_CUT_TEMPLATE',
  'SALES_ON_UNKNOWN_TEMPLATE',
  'SALES_ON_UNKNOWN_ACCOUNT',
  'SALES_WITH_CHARGE',
  'SALES_BESIDE_HELD_VAT',
];
/** Their amount isn't called VAT. */
const CHARGES: VatSideCode[] = [
  'SALES_ON_UNKNOWN_ACCOUNT',
  'SALES_WITH_CHARGE',
  'SALES_BESIDE_HELD_VAT',
];

/** One list's documents with a template that has such an effect. */
async function rowsOf(
  fyo: Fyo,
  list: VatListResult,
  leaveOut: Set<string>
): Promise<Row[]> {
  const sales = list.kind === 'sales';
  const schemaName = sales ? 'SalesInvoice' : 'PurchaseInvoice';
  const names = [...new Set(list.rows.map((r) => r.invoice))];
  const theirs = new Set(
    list.rows.filter((r) => leaveOut.has(r.party)).map((r) => r.invoice)
  );
  if (!names.length) return [];
  const taxesOf = new Map<string, Set<string>>();
  for (const { parent, tax } of (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['parent', 'tax'],
    filters: { parent: ['in', names] },
  })) as { parent: string; tax?: string | null }[])
    if (tax) taxesOf.set(parent, (taxesOf.get(parent) ?? new Set()).add(tax));
  // What the list counted by its rate has nothing to name.
  const counted289 = new Set(
    list.rows
      .filter((r) => r.ownTemplate)
      .map((r) => refKeyOf(r.invoice, r.ownTemplate as string))
  );
  const effects = new Map<string, Effect[]>();
  for (const tax of new Set([...taxesOf.values()].flatMap((t) => [...t])))
    effects.set(tax, await effectOf(fyo, tax, sales, list.vatAccounts));
  // Issue 258: 8% on a day after that rate ended, not an unclear template.
  const at8 = sales ? await ownCutTemplates(fyo, [...effects.keys()]) : null;
  const spans = at8?.size ? await vatCutSpans(fyo) : [];

  const vnd = new Map(
    (list.vndFrom?.documents ?? []).map((d) => [refKey(d), d])
  );
  const out: Row[] = [];
  for (const document of names) {
    const own = [...(taxesOf.get(document) ?? [])]
      .filter((tax) => !counted289.has(refKeyOf(document, tax)))
      .flatMap((tax) => (effects.get(tax) ?? []).map((e) => ({ ...e, tax })))
      // A contractor's is handled by itself, but its [23] is as any bill's.
      .filter((e) => !theirs.has(document) || UNKNOWN.includes(e.code));
    if (!own.length) continue;
    const invoice = (await fyo.doc.getDoc(schemaName, document)) as Invoice;
    const of = (invoice.returnAgainst as string) || document;
    // A credit note goes by the day of its sale, as on the list.
    const cut = own.some((e) => at8?.has(e.tax))
      ? vatCutDay(
          spans,
          toCalendarDate(
            (of === document
              ? invoice.date
              : await fyo.getValue(schemaName, of, 'date')) as Date
          ) ?? ''
        )
      : null;
    const figure = vnd.get(
      refKey({ referenceType: schemaName, referenceName: document })
    );
    const parts = own.some((e) => SALES_LEFT_OUT.includes(e.code))
      ? await vatPartsOf(fyo, invoice, figure?.rate)
      : [];
    const posted = new Map<string, Units>();
    if (figure)
      for (const [account, v] of Object.entries(figure.byAccount))
        posted.set(account, u(v));
    else
      for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: {
          referenceType: schemaName,
          referenceName: document,
          reverted: false,
        },
      })) as { account: string; debit: unknown; credit: unknown }[])
        posted.set(
          r.account,
          (posted.get(r.account) ?? ZERO) + u(r.debit) - u(r.credit)
        );
    const till = sales && !!invoice.tillSession;
    const counted = new Set<string>();
    // Beside other tax on the same account: named once, for all of it.
    const owed = own.filter((e) => e.code === 'BILLS_OWE_UNKNOWN_VAT');
    for (const effect of own) {
      const { tax, account, on, unread = [], known = [] } = effect;
      const found =
        UNKNOWN.includes(effect.code) && owed.some((e) => e.account === account)
          ? 'BILLS_OWE_UNKNOWN_VAT'
          : effect.code;
      // Issue 299: also where nobody can say how much of it is VAT.
      const isOpen = found === 'SALES_ON_UNKNOWN_ACCOUNT';
      const late =
        (found === 'SALES_ON_OWN_TEMPLATE' || isOpen) &&
        cut?.ended &&
        at8?.has(tax);
      const code = late && !isOpen ? 'SALES_ON_OWN_CUT_TEMPLATE' : found;
      if (SALES_LEFT_OUT.includes(code)) {
        // The return adds up the lists' rows by rate: it leaves out this one.
        // With tax on an account that the list doesn't read, that is VAT too:
        // a charge isn't, also where the list reads all that can be VAT.
        const part = (
          unread.length || isOpen
            ? await vatPartsOf(
                fyo,
                invoice,
                figure?.rate,
                new Set([...list.vatAccounts, ...unread])
              )
            : parts
        ).find((p) => p.rate === tax);
        const sure = known.length
          ? (await vatPartsOf(fyo, invoice, figure?.rate, new Set(known))).find(
              (p) => p.rate === tax
            )
          : undefined;
        // Its only template and account: the VAT as posted.
        const [only] = on;
        const alone = on.length === 1 && taxesOf.get(document)?.size === 1;
        // One with a charge that isn't VAT too: the VAT as the list has it.
        const listed =
          found === 'SALES_ON_OWN_TEMPLATE' && !unread.length
            ? list.rows.find((r) => r.invoice === document && r.rate === tax)
            : undefined;
        out.push({
          code,
          account,
          document,
          of,
          net: u(listed?.net ?? part?.net),
          vat: listed
            ? u(listed.vat)
            : alone
            ? -(posted.get(only) ?? ZERO)
            : u(part?.vat),
          till,
          ...(sure ? { known: u(sure.vat), vatAccount: known.join(', ') } : {}),
          ...(late ? { through: cut.through } : {}),
        });
        continue;
      }
      for (const a of on) {
        // Two templates on one account: its VAT once.
        if (counted.has(`${code} ${a}`)) continue;
        counted.add(`${code} ${a}`);
        const vat = posted.get(a) ?? ZERO;
        out.push({
          code,
          account,
          document,
          of,
          net: ZERO,
          vat: sales ? -vat : vat,
          till,
        });
      }
    }
  }
  return out;
}

/** The issues for the return's documents, bills first. */
export async function vatSideIssues(
  fyo: Fyo,
  lists: { purchases: VatListResult; sales: VatListResult },
  money: (v: Units) => string = formatUnits,
  /** The named foreign contractors. */
  contractors: Set<string> = new Set(),
  held: HeldTaxRow[] = [],
  /** Issue 298: their bills' own VAT. */
  theirs: { left: ContractorBill[]; kept: ContractorBill[] } = {
    left: [],
    kept: [],
  }
): Promise<VatSideIssue[]> {
  const { toDate } = lists.purchases;
  const paidWrong = held.length
    ? (await heldTaxWrong(fyo, toDate)).filter(
        (w) => w.kind === 'paid' && w.settledBy.every((s) => s.date <= toDate)
      )
    : [];
  const rows = [
    ...(await rowsOf(fyo, lists.purchases, contractors)),
    ...heldRowsOf(
      lists.purchases,
      held,
      contractors,
      new Set(paidWrong.map((w) => w.name))
    ),
    ...(await selfOwedRowsOf(
      fyo,
      lists.purchases,
      new Set(theirs.left.map((b) => b.invoice))
    )),
    ...(await contractorRowsOf(fyo, 'CONTRACTOR_BILL_VAT', theirs.left)),
    ...(await contractorRowsOf(fyo, 'CONTRACTOR_OWN_VAT', theirs.kept)),
    ...(await rowsOf(fyo, lists.sales, new Set())),
  ];
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = JSON.stringify([
      r.code,
      r.account ?? null,
      r.through ?? null,
      r.vatAccount ?? null,
      r.of,
    ]);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const issues = new Map<string, { rows: Row[]; notes: boolean }>();
  for (const group of groups.values()) {
    const sum = (k: 'net' | 'vat') => group.reduce((n, r) => n + r[k], ZERO);
    const [net, vat] = [sum('net'), sum('vat')];
    // Returned whole within this return: nothing is left to correct.
    if (net === ZERO && vat === ZERO) continue;
    const notes = (net || vat) < ZERO;
    const [{ code, account, through, vatAccount }] = group;
    const key = JSON.stringify([
      code,
      account ?? null,
      through ?? null,
      vatAccount ?? null,
      notes,
    ]);
    const at = issues.get(key) ?? { rows: [], notes };
    at.rows.push(...group);
    issues.set(key, at);
  }
  return [...issues.values()].map(({ rows: named, notes }) => {
    const [{ code, account, through }] = named;
    const total = (k: 'net' | 'vat' | 'known') => {
      const n = named.reduce((sum, r) => sum + (r[k] ?? ZERO), ZERO);
      return money(notes ? -n : n);
    };
    const issue = {
      code,
      ...(account ? { account } : {}),
      documents: [...new Set(named.map((r) => r.document))],
      ...(SALES_LEFT_OUT.includes(code) ? { net: total('net') } : {}),
      [CHARGES.includes(code) ? 'charge' : 'vat']: total('vat'),
      ...(named[0].vatAccount
        ? { known: total('known'), vatAccount: named[0].vatAccount }
        : {}),
      ...(notes ? { notes: true as const } : {}),
      ...(through ? { through } : {}),
      ...(!notes &&
      code.startsWith('SALES_ON_PURCHASE_VAT') &&
      named.some((r) => r.till)
        ? { till: true as const }
        : {}),
    };
    return { ...issue, message: vatSideMessage(issue) };
  });
}
