/**
 * Credit notes (Spike 03 / WP2.1): create_draft_credit_note.
 *
 * A credit note is the core's return document: a SalesInvoice or
 * PurchaseInvoice with `returnAgainst` set and negative quantities. The core
 * (WP1.1 aa9e46a6, WP1.3 387a09de) posts it in the reversed direction as
 * magnitudes, its discount to the discount account, and applies it to the
 * invoice it returns (the invoice's outstanding drops).
 *
 * Like every draft, it posts nothing. It goes through request_approval and
 * submit_document, so the posting gate checks it like any other posting.
 *
 * The note is the core's own return document (`invoice.getReturnDoc()`),
 * cut down to the lines and quantities asked for. Each line keeps the invoice
 * line's rate, tax, account and item discount: a percentage, or (task rd2,
 * #133) an amount off each unit, which the core takes per unit returned
 * (rd1). The tool never sets a rate.
 * Returns are counted per invoice line by the core
 * (Invoice.getReturnableByLine, #42 lead r122: posted credit notes, and open
 * drafts, are taken off the lines with the same item, rate, cost centre and
 * project first, then the same item and rate, then the same item), so two
 * drafts cannot both return the same goods, and a note for one centre's line
 * leaves the other centre's line as it was. The tool keeps no copy of that
 * allocation.
 *
 * The core (lead decisions 2 and 3, 62de75cb / 1c524d39):
 * - makes the note that returns everything still unreturned exact: it takes
 *   the invoice's remaining line amounts, tax and discount, so the invoice
 *   and its notes net to 0 (`creditNote.exact`);
 * - refuses an over-return when the note is submitted (per line and rate),
 *   with its own message; submit_document passes it on.
 *
 * Refused, with the reason:
 * - a line with a discount amount below zero (a surcharge, posted before
 *   task rd2): the note would credit more than was charged;
 * - A line's discount amount is per unit, so a partial return takes its
 *   share (task rd2). The core also shares an invoice discount amount.
 * - goods a pricing rule gave for free (issue 304). (Stock-tracked items were refused until
 *   #61 part 2: the note moves no stock; draft_stock_return_for_note drafts
 *   its goods' returns once it is posted.)
 *
 * A foreign-currency invoice (#5) is returned in its currency at its rate,
 * only while nothing has settled it (core: Invoice/foreignInvoice.ts).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { recordNumberSeriesDiscard } from 'models/numberSeriesDiscard';
import { Money } from 'pesa';
import { hasNoTaxItShould } from '../afterTaxDiscount';
import { AgentToolError, FieldIssue, fieldError, toAgentToolError, validationError } from '../errors';
import { RestrictionError } from 'models/baseModels/DonorRestriction/restrictions';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { moneyUnits } from 'models/baseModels/Invoice/taxBase';
import { allTogether } from 'models/baseModels/Invoice/returnLimit';
import { assertLinesAsApproved, chargedFor, MovedLinesError, movedLinesFirst, ReturnNotExactError, returnReasonCode } from 'models/baseModels/Invoice/returnOfMoved';
import { ModelNameEnum } from 'models/types';
import { isSingaporeCompany } from 'regional/sg';
import {
  PURCHASE_INVOICE,
  SALES_INVOICE,
  conflict,
  loadDoc,
  loadRaw,
  roundLine,
  serializeInvoice,
} from '../helpers';
import { linkedSchedulesNote } from '../linkedSchedules';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { goodsBackAsks } from '../goodsBackAsks';
import type { GoodsBackAsks } from '../goodsBackAsks';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { AGENT_TOOL_CALL } from '../store';
import { undoesNote } from '../undoesRejected';

type InvoiceSchema = typeof SALES_INVOICE | typeof PURCHASE_INVOICE;

const EPS = 1e-9;

const creditNoteInput = s.object({
  ...writeFields,
  invoiceType: s.enum(
    [SALES_INVOICE, PURCHASE_INVOICE] as const,
    'SalesInvoice: a credit note to a customer (reduces the receivable). PurchaseInvoice: a debit note from a supplier (reduces the payable).'
  ),
  invoice: s.string({ max: 200, description: 'The submitted invoice being returned, e.g. "SINV-1001".' }),
  date: s.date('Credit note date, YYYY-MM-DD, on or after the invoice date. Required.'),
  // task rsn: IRAS (SG GST guide 5.5.2) and Vietnam (Circular 91/2026)
  // ask a note to state why it is given; the core refuses a new one without.
  // Not `reason`: that is every write's own audit reason (writeFields).
  returnReason: s.string({
    max: 500,
    description:
      'Why the credit (or, for a supplier, the debit) is given, in the owner\'s words, e.g. "2 units returned damaged" or "price agreed lower after delivery". Required. It prints on the note under the invoice it returns, and it is part of what is approved.',
  }),
  lines: s.optional(
    s.array(
      s.object({
        item: s.string({ max: 200, description: 'An item on the invoice.' }),
        quantity: s.quantity('Quantity returned, > 0, at most what is still returnable on that invoice line. The last units of a line take what rounding left of its discount, so they can come to a little more or less than the others.'),
        line: s.optional(
          s.int({
            min: 1,
            max: 10000,
            description:
              'Invoice line number (1 = first line). Required only when the item is on more than one line of the invoice.',
          })
        ),
        // #90 (agent r220; verifier-2's core2 r169d S3, the lead; Product/UX
        // words-r220 A).
        donorRestriction: s.optional(
          s.nullable(
            s.string({
              max: 140,
              description:
                "#90, a US nonprofit pack company only: the donor restriction this returned part takes from. Leave it out unless a refusal's way out says to set it, or what's left of the restriction can't take the return (list_donor_restrictions). Omitted: the invoice line's own. null: none, so the refund comes from net assets without donor restrictions. Matched whatever its case. For a line without a restriction, leave it out. To take only part of it from the restriction, give restrictedAmount.",
            })
          )
        ),
        // #90 (agent r220; the lead's call, words-r220 D).
        restrictedAmount: s.optional(
          s.money({
            positive: true,
            description:
              "#90: when what's left of the line's donor restriction can't take this line's whole return, the part of the return that takes from the restriction, before tax: the amount a refusal's way out names (\"Take at most 100.00 from it on this line\" → \"100.00\"). The tool splits the line in two: that amount takes from the restriction, exactly, and the rest of the line's return comes from net assets without donor restrictions. Only on a line with a restriction, and less than this line's return (quantity × rate).",
          })
        ),
      }),
      {
        min: 1,
        max: 200,
        description:
          'Return by line: the items and quantities returned. Omit to return everything still returnable on every line. Each line takes its rate, tax, account and discount (a percentage, or an amount off each unit) from the invoice line.',
      }
    )
  ),
});

type CreditNoteInput = InferShape<typeof creditNoteInput.shape>;

const nonZero = (v: unknown) => !!v && !(v as Money).isZero();

/** Task rd2 (#133): a line's discount per unit when it is given as an amount, or null. */
const perUnitDiscount = (row: Doc): Money | null =>
  row.setItemDiscountAmount && nonZero(row.itemDiscountAmount) ? (row.itemDiscountAmount as Money) : null;

/**
 * Issue 304: a rule's price or discount is on the sale's lines, and the return
 * repeats those (no rule prices a return). Goods given free by a rule are
 * another matter: which of them comes back with a part isn't known.
 */
function freeGoodsRefusal(invoice: Doc): string | null {
  const free = ((invoice.items as Doc[]) ?? []).filter((r) => r.isFreeItem).map((r) => `${String(r.item)} × ${shownQuantity(Number(r.quantity))}`);
  if (!free.length) return null;
  return `${invoice.name!} has goods that a pricing rule gave for free (${free.join(', ')}), and your agent can’t return such a sale yet. Ask the accountant how to record what is given back`;
}

/** Why `invoice` cannot be returned by agent tools, or null. */
function refusalFor(invoice: Doc): string | null {
  const name = invoice.name!;
  if (invoice.returnAgainst) return `${name} is itself a credit note`;
  // Task rd2 (#133, the lead's call (a)): a line posted with a negative
  // discount amount (a surcharge, possible before rd2); the core refuses the
  // note too, which would credit more than was charged.
  const rows = (invoice.items as Doc[]) ?? [];
  const surcharge = rows.findIndex((r) => r.setItemDiscountAmount && (r.itemDiscountAmount as Money | undefined)?.isNegative());
  if (surcharge !== -1) {
    const row = rows[surcharge];
    return `line ${surcharge + 1} of ${name} (item "${String(row.item)}") has a discount amount below zero (${moneyToString(row.itemDiscountAmount)}), a surcharge; a credit note can't return it, since it would credit more than was charged. Cancel ${name} if nothing has been filed on it; otherwise make an adjusting entry with the accountant. get_line_discount_audit lists such invoices`;
  }
  // Issue 201 (part 2, 679531cc; lead, from the v0.4.31 release check): a
  // till sale is returned at the till, in an open session, its loyalty
  // points too. A note made here would name the sale's own session, which
  // has posted (a till sale is submitted only then), and the core refuses
  // it ("counted for closing"): these words say where to go instead. Not to a
  // till that refuses it too: points in Singapore (task cl1).
  if (invoice.tillSession) {
    if (invoice.redeemLoyaltyPoints && isSingaporeCompany(invoice.fyo))
      return `${name} was partly paid with loyalty points, and returns of such sales in Singapore are not supported yet, here or at the till. Ask the accountant how to record what is given back`;
    return `${name} was sold at a till (session ${String(invoice.tillSession)}); return it at the till, in an open session (Till > Sell, Return)${
      invoice.redeemLoyaltyPoints ? ', where its loyalty points go back with the money' : ''
    }`;
  }
  // Issue 201: its points go back with the money, where what they were worth
  // is known. Not in Singapore yet (Invoice.redeemedReturnRefusal).
  if (invoice.redeemLoyaltyPoints) {
    if (isSingaporeCompany(invoice.fyo)) return `${name} was partly paid with loyalty points, and returns of such sales in Singapore are not supported yet. Ask the accountant how to record what is given back`;
    if (!(invoice as Invoice).keptLoyaltyValue()) return `it isn't known what the loyalty points on ${name} were worth when it posted, so its return can't be worked out. Ask the accountant how to record what is given back`;
  }
  return freeGoodsRefusal(invoice);
}

type Returnable = Doc & {
  getReturnableByLine(opts?: { includeDrafts?: boolean; exclude?: string }): Promise<number[]>;
};

/**
 * What is still returnable on each invoice line: the core's count
 * (getReturnableByLine) of posted credit notes and, with `includeDrafts`,
 * open drafts; `exclude` (a note) left out of both.
 */
async function remainingByLine(invoice: Doc, opts: { includeDrafts: boolean; exclude?: string }) {
  return (invoice as Returnable).getReturnableByLine(opts);
}

/**
 * #90 (agent r220): a returnable quantity as the tool takes quantities (6
 * decimals): a split's restricted part is amount ÷ rate, unrounded, so the
 * core's sum can read 0.49999999999999994.
 */
const shownQuantity = (q: number) => Math.max(Number(q.toFixed(6)), 0);

/** A line's cost centre, project or batch: '' and null are none. */
const dim = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** "line 2 (batch L1, cost centre North, project P1)": which line it is. */
function lineWithDimensions(row: Doc, index: number): string {
  const parts = [
    dim(row.batch) && `batch ${String(row.batch)}`,
    dim(row.costCenter) && `cost centre ${String(row.costCenter)}`,
    dim(row.project) && `project ${String(row.project)}`,
  ].filter(Boolean);
  return parts.length ? `${index + 1} (${parts.join(', ')})` : String(index + 1);
}

interface PlannedLine {
  index: number;
  item: string;
  quantity: number;
  rate: Money;
  tax: string | null;
  account: string;
  description: string | null;
  itemDiscountPercent: number;
  /** Task rd2 (#133): the invoice line's discount per unit, when it is given as an amount. */
  itemDiscountAmount: Money | null;
  /** #42: the invoice line's cost centre and project, which the note keeps. */
  costCenter: string | null;
  project: string | null;
  /** #90 (core2 r169b): and its donor restriction (agent r220: the part's). */
  donorRestriction: string | null;
  /** #90 (agent r220): the input line this part is (lines[at]), or null. */
  at: number | null;
  /** #90 (agent r220): a split's restricted part: exactly this amount. */
  amount?: Money;
}

/** What its invoice line has left, for a line that returns its last units. */
interface Rest {
  discount: Money;
  amount: Money;
}

/**
 * Issues 386 and 395: what is left of a line's own discount and of its amount,
 * by invoice line, for each that this note returns the last units of: the
 * line's less what its posted notes took. The core gives such a line exactly
 * that (Invoice.takeLineDiscountsLeft, lineRest.ts): worked out again it could
 * be a cent, or a dong, off.
 */
async function restsLeft(invoice: Invoice, lines: PlannedLine[]): Promise<Map<number, Rest>> {
  const remaining = await remainingByLine(invoice, { includeDrafts: false });
  const left = new Map<number, Rest>();
  for (const l of lines) {
    const row = invoice.items![l.index];
    if (Math.abs(l.quantity - remaining[l.index]) <= EPS) left.set(l.index, { discount: invoice.getDiscountAmount(row).abs(), amount: (row.amount as Money).abs() });
  }
  const before: Invoice[] = [];
  for (const note of await invoice.getSubmittedReturns()) {
    const takes = await note.getReturnTakes(invoice, [...before]);
    takes.forEach((list, j) => {
      const row = note.items![j];
      const off = note.getDiscountAmount(row).abs();
      for (const { line, quantity } of list) {
        const own = left.get(line);
        if (!own) continue;
        const part = (all: Money) => all.mul(quantity).div(Math.abs(Number(row.quantity)));
        left.set(line, { discount: own.discount.sub(part(off)), amount: own.amount.sub(part((row.amount as Money).abs())) });
      }
    });
    before.push(note);
  }
  return left;
}

/**
 * Issue 395: a percentage off the whole invoice is an amount on a note that
 * returns a line's last units: that percentage of the note's own lines, but
 * for what the invoice's notes can have rounded.
 */
async function percentageKept(doc: Invoice, invoice: Invoice, left: Map<number, Rest>): Promise<boolean> {
  if (!left.size && !(invoice.discountAfterTax && invoice.sharesDiscountByLine)) return false;
  if (doc.returnDiscountSplit !== 'ByLine' || !doc.setDiscountAmount) return false;
  // Issue 133: after tax beside discounts of the lines' own, the core's share.
  if (invoice.discountAfterTax && invoice.sharesDiscountByLine) {
    const share = (await doc.returnDiscountShares(invoice)).reduce((sum, u) => sum + u, 0n);
    const its = moneyUnits((doc.discountAmount ?? doc.fyo.pesa(0)).abs(), doc.taxBaseDecimals);
    const apart = share > its ? share - its : its - share;
    return apart <= BigInt(3 * doc.items!.length);
  }
  const notes = (await invoice.getSubmittedReturns()).length + 1;
  const own = doc.percentOfLines(Number(invoice.discountPercent ?? 0)).abs();
  return (doc.discountAmount ?? doc.fyo.pesa(0)).abs().sub(own).abs().lte(doc.minorUnit.mul(notes * doc.items!.length));
}

/**
 * Differences between the built note and the plan. `exact`: the core made it
 * the completing note (getReturnCompletion), whose amounts and discount are
 * the invoice's remaining ones, so those are not recomputed here.
 */
function checkMatches(
  doc: Doc,
  invoice: Doc,
  date: string,
  lines: PlannedLine[],
  exact: boolean,
  reason: string,
  left: Map<number, Rest>,
  percentKept: boolean
): string[] {
  const problems: string[] = [];
  if (doc.returnReason !== reason) problems.push(`returnReason is ${JSON.stringify(doc.returnReason ?? null)}`);
  const rows = (doc.items as Doc[]) ?? [];
  if (rows.length !== lines.length) problems.push(`expected ${lines.length} lines, document has ${rows.length}`);
  lines.forEach((line, i) => {
    const row = rows[i];
    if (!row) return;
    if (row.item !== line.item) problems.push(`items[${i}].item is ${String(row.item)}`);
    if (Math.abs(Number(row.quantity) + line.quantity) > EPS) problems.push(`items[${i}].quantity is ${String(row.quantity)}`);
    if (!(row.rate as Money)?.eq(line.rate)) problems.push(`items[${i}].rate is ${moneyToString(row.rate)}`);
    const expected = roundLine(doc, line.rate.mul(-line.quantity));
    // Issue 395: or, at a line's last units, exactly what that line has left.
    const its = left.get(line.index);
    const lasts = !!its && (row.amount as Money)?.eq(roundLine(doc, its.amount.neg()));
    if (!exact && !line.amount && !lasts && !(row.amount as Money)?.eq(expected)) problems.push(`items[${i}].amount is ${moneyToString(row.amount)}, expected ${moneyToString(expected)}`);
    // #90 (agent r220): a split's restricted part is exactly the amount given.
    if (line.amount && !(row.amount as Money)?.eq(line.amount.neg())) problems.push(`items[${i}].amount is ${moneyToString(row.amount)}, expected ${moneyToString(line.amount.neg())}`);
    if ((row.tax || null) !== line.tax) problems.push(`items[${i}].tax is ${String(row.tax || null)}`);
    if (row.account !== line.account) problems.push(`items[${i}].account is ${String(row.account)}`);
    // Issue 192: what is left of a line's percentage, on the last note, is an
    // amount off each unit (Invoice.applyReturnCompletion).
    // Issue 386: so it is on the note that returns a line's last units, but
    // then it is exactly what the line has left.
    const rest = !!its && (doc as Invoice).getDiscountAmount(row as InvoiceItem).abs().eq(roundLine(doc, its.discount));
    const moved = (exact || rest) && !!row.setItemDiscountAmount && !Number(row.itemDiscountPercent ?? 0);
    if (!moved && Number(row.itemDiscountPercent ?? 0) !== line.itemDiscountPercent) problems.push(`items[${i}].itemDiscountPercent is ${String(row.itemDiscountPercent)}`);
    if (dim(row.costCenter) !== line.costCenter) problems.push(`items[${i}].costCenter is ${String(dim(row.costCenter))}`);
    if (dim(row.project) !== line.project) problems.push(`items[${i}].project is ${String(dim(row.project))}`);
    if (dim(row.donorRestriction) !== line.donorRestriction) problems.push(`items[${i}].donorRestriction is ${String(dim(row.donorRestriction))}`);
    // Task rd2 (#133): a per-unit discount amount is the invoice line's own.
    const perUnit = perUnitDiscount(row);
    const same = perUnit && line.itemDiscountAmount ? perUnit.eq(line.itemDiscountAmount) : perUnit === line.itemDiscountAmount;
    if (!exact && !same && !moved) {
      problems.push(`items[${i}].itemDiscountAmount is ${perUnit ? moneyToString(perUnit) : 'not set'}`);
    }
  });
  if (doc.returnAgainst !== invoice.name) problems.push(`returnAgainst is ${String(doc.returnAgainst)}`);
  if (dateToISO(doc.date) !== date) problems.push(`date is ${String(dateToISO(doc.date))}`);
  if (doc.party !== invoice.party) problems.push(`party is ${String(doc.party)}`);
  if (doc.account !== invoice.account) problems.push(`account is ${String(doc.account)}`);
  if (doc.makeAutoPayment) problems.push('makeAutoPayment is enabled');
  if (doc.makeAutoStockTransfer) problems.push('makeAutoStockTransfer is enabled');
  if (!exact && !percentKept && Number(doc.discountPercent ?? 0) !== Number(invoice.discountPercent ?? 0)) problems.push(`discountPercent is ${String(doc.discountPercent)}`);
  if (!!doc.discountAfterTax !== !!invoice.discountAfterTax) problems.push('the credit note takes its discount on another side of the tax than the invoice');
  if (((doc.pricingRuleDetail as Doc[]) ?? []).length) problems.push('a pricing rule was applied');
  // Issue 201: a sale paid wholly in points pays back no money.
  const noMoney = !!doc.redeemLoyaltyPoints && !!(doc.grandTotal as Money)?.isZero();
  if (!noMoney && !(doc.grandTotal as Money)?.isNegative()) problems.push(`grandTotal is ${moneyToString(doc.grandTotal)}, expected a negative total`);
  return problems;
}

async function plan(fyo: Fyo, input: CreditNoteInput) {
  const schemaName = input.invoiceType;
  const invoice = await loadDoc(fyo, schemaName, input.invoice, 'invoice');
  if (invoice.cancelled || !invoice.submitted) {
    throw conflict(
      `invoice: ${schemaName} ${input.invoice} is ${invoice.cancelled ? 'cancelled' : 'a draft'}; only a submitted invoice can be returned`,
      { field: 'invoice', status: invoice.cancelled ? 'Cancelled' : 'Draft' }
    );
  }

  const refusal = refusalFor(invoice);
  if (refusal)
    throw fieldError(
      'invoice',
      refusal,
      'BUSINESS_RULE_VIOLATION',
      refusal === freeGoodsRefusal(invoice) ? { reason: 'RETURN_FREE_GOODS' } : undefined
    );
  if (await hasNoTaxItShould(invoice as Invoice))
    throw fieldError(
      'invoice',
      `${invoice.name!} has no tax though its lines have a rate. Later versions of Frappe Books made such invoices when "Apply Discount After Tax" was ticked. A return would give back tax that was never charged. Ask your accountant how much to give back and how to record it, and whether tax was due on the invoice itself`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'RETURN_UNTAXED_INVOICE' }
    );
  // Issue #5: a foreign invoice's credit note is in its currency at its rate
  // (the core copies both); the core refuses one after a settlement
  // (FOREIGN_RETURN_AFTER_SETTLEMENT).

  const issues: FieldIssue[] = [];
  const invoiceDate = dateToISO(invoice.date);
  if (invoiceDate && input.date < invoiceDate) {
    issues.push({ field: 'date', message: `${input.date} is before the invoice date ${invoiceDate}` });
  }

  // #61 part 2 (lead r99/r101): a stock item's note is allowed. The note
  // moves no stock, as its invoice didn't; its goods go back on the returns
  // draft_stock_return_for_note drafts once the note is posted.
  const rows = (invoice.items as Doc[]) ?? [];

  const remaining = await remainingByLine(invoice, { includeDrafts: true });
  // #90 (agent r220): a part of an invoice line, with the restriction it
  // takes from (undefined: the line's own) and the input line it is.
  let wanted: { index: number; quantity: number; restriction?: string | null; at: number | null; amount?: Money }[];
  const restrictionNames = input.lines?.some((l) => l.donorRestriction)
    ? ((await fyo.db.getAllRaw(ModelNameEnum.DonorRestriction, { fields: ['name'] })) as { name: string }[]).map((r) => r.name)
    : [];
  if (!input.lines) {
    wanted = remaining.map((q, index) => ({ index, quantity: q, at: null })).filter((w) => w.quantity > EPS);
    if (!wanted.length) {
      throw conflict(
        `invoice: everything on ${input.invoice} is already returned by credit notes (posted or drafted); nothing is left to return`,
        { field: 'invoice' }
      );
    }
  } else {
    wanted = [];
    const used = new Set<number>();
    input.lines.forEach((line, i) => {
      const path = `lines[${i}]`;
      const matches = rows.map((r, idx) => (r.item === line.item ? idx : -1)).filter((idx) => idx >= 0);
      let index: number;
      if (line.line !== undefined) {
        index = line.line - 1;
        if (rows[index]?.item !== line.item) {
          issues.push({ field: `${path}.line`, message: `line ${line.line} of ${input.invoice} is not item "${line.item}"` });
          return;
        }
      } else if (!matches.length) {
        issues.push({ field: `${path}.item`, message: `item "${line.item}" is not on ${input.invoice}` });
        return;
      } else if (matches.length > 1) {
        issues.push({
          field: `${path}.line`,
          message: `item "${line.item}" is on lines ${matches.map((m) => lineWithDimensions(rows[m], m)).join(', ')} of ${input.invoice}; say which with "line"`,
        });
        return;
      } else {
        index = matches[0];
      }
      // #90 (agent r220; words-r220 A, B1, B2): the restriction this part
      // takes from: the line's own (omitted), none (null), or the line's
      // own named in any case; another one is refused.
      const own = dim(rows[index].donorRestriction);
      let restriction: string | null | undefined = undefined;
      if (line.donorRestriction === null) restriction = null;
      else if (line.donorRestriction !== undefined) {
        const asked = line.donorRestriction.trim();
        const stored =
          restrictionNames.find((n) => n === asked) ?? restrictionNames.find((n) => n.toLowerCase() === asked.toLowerCase());
        if (!stored) {
          throw fieldError(
            `${path}.donorRestriction`,
            `there is no donor restriction "${asked}". See list_donor_restrictions for the names. Nothing was saved.`,
            'NOT_FOUND'
          );
        }
        if (stored !== own) {
          issues.push({
            field: `${path}.donorRestriction`,
            message: own
              ? `line ${index + 1} of ${input.invoice} is a gift with the donor restriction "${own}"; its return takes from that restriction or from none (null), not from "${stored}". Nothing was saved.`
              : `line ${index + 1} of ${input.invoice} names no restriction, so its return takes from none: leave donorRestriction out. Nothing was saved.`,
          });
          return;
        }
        restriction = stored;
      }
      if (used.has(index)) {
        issues.push({ field: path, message: `invoice line ${index + 1} is returned twice; combine the lines` });
        return;
      }
      used.add(index);
      if (line.quantity > remaining[index] + EPS) {
        issues.push({
          field: `${path}.quantity`,
          message: `${line.quantity} exceeds the ${shownQuantity(remaining[index])} of "${line.item}" still returnable on line ${index + 1} of ${input.invoice} (posted and draft credit notes already return the rest)`,
        });
        return;
      }
      // #90 (agent r220; the lead's call, words-r220 D): the most the
      // restriction can take, as an amount; the tool splits the line. The
      // restricted part is exact (its quantity is amount ÷ rate, unrounded);
      // any rounding lands on the part without a restriction.
      if (line.restrictedAmount !== undefined) {
        const field = `${path}.restrictedAmount`;
        const rate = rows[index].rate as Money;
        const whole = roundLine(invoice, rate.mul(line.quantity));
        const amount = fyo.pesa(line.restrictedAmount);
        const refuse = (message: string) => issues.push({ field, message: `${message} Nothing was saved.` });
        if (!own) {
          refuse(`line ${index + 1} of ${input.invoice} has no donor restriction, so there's nothing to split. Leave restrictedAmount out.`);
          return;
        }
        if (restriction === null) {
          refuse('with donorRestriction null, the whole return already comes from net assets without donor restrictions. Give restrictedAmount or donorRestriction null, not both.');
          return;
        }
        if (!amount.lt(whole)) {
          refuse(
            `${moneyToString(amount)} isn't less than this line's return, ${moneyToString(whole)} (${line.quantity} × ${moneyToString(
              rate
            )}). Leave restrictedAmount out to take it all from "${own}".`
          );
          return;
        }
        // 12 decimals: exact to the cent for a rate up to 10^9 (checkMatches
        // refuses a part that isn't), and the quantities read cleanly.
        const part = Number((amount.float / rate.float).toFixed(12));
        wanted.push({ index, quantity: part, restriction: own, at: i, amount });
        wanted.push({ index, quantity: Number((line.quantity - part).toFixed(12)), restriction: null, at: i });
        return;
      }
      wanted.push({ index, quantity: line.quantity, restriction, at: i });
    });
  }
  if (issues.length) throw validationError(issues);

  // #90 (agent r220): each invoice line's first part, in invoice order, on
  // the core's row; a split's other parts after them, as build appends them.
  const firsts = new Set<number>();
  const ordered = [...wanted].sort((a, b) => a.index - b.index || (a.at ?? 0) - (b.at ?? 0));
  const head = ordered.filter((w) => !firsts.has(w.index) && firsts.add(w.index));
  wanted = [...head, ...ordered.filter((w) => !head.includes(w))];
  const lines: PlannedLine[] = wanted.map((w) => {
    const row = rows[w.index];
    return {
      index: w.index,
      item: row.item as string,
      quantity: w.quantity,
      rate: row.rate as Money,
      tax: (row.tax as string) || null,
      account: row.account as string,
      description: (row.description as string) ?? null,
      itemDiscountPercent: Number(row.itemDiscountPercent ?? 0),
      itemDiscountAmount: perUnitDiscount(row),
      costCenter: dim(row.costCenter),
      project: dim(row.project),
      donorRestriction: w.restriction === undefined ? dim(row.donorRestriction) : w.restriction,
      at: w.at,
      ...(w.amount ? { amount: w.amount } : {}),
    };
  });

  // Does this note return everything that is left on every line?
  const left = [...remaining];
  for (const l of lines) left[l.index] -= l.quantity;
  const completes = left.every((q) => q <= EPS);
  return { invoice, lines, completes };
}

type ReturnCapable = Doc & {
  getReturnDoc(): Promise<Doc | undefined>;
  getReturnCompletion?(): Promise<unknown>;
};

/**
 * The core's return document (`getReturnDoc`: one row per invoice line that
 * posted credit notes have not fully returned, in invoice order, at the
 * invoice line's rate, tax, account and discount), cut down to the planned
 * lines and quantities. A row's rate is never set: the core prices it from
 * the invoice line (9aaf5cb7), and its over-return check matches by rate.
 */
async function build(fyo: Fyo, invoice: Doc, date: string, lines: PlannedLine[]) {
  const doc = await (invoice as ReturnCapable).getReturnDoc();
  if (!doc) throw coreChanged(['the core built no return document'], 'before saving; nothing was saved');

  const coreRemaining = await remainingByLine(invoice, { includeDrafts: false });
  const indexes = coreRemaining.map((q, i) => (q > EPS ? i : -1)).filter((i) => i >= 0);
  const rows = [...((doc.items as Doc[]) ?? [])];
  const invoiceRows = (invoice.items as Doc[]) ?? [];
  const sameLine = (r: Doc, k: number) => {
    const line = invoiceRows[indexes[k]];
    return (
      !!line &&
      r.item === line.item &&
      dim(r.costCenter) === dim(line.costCenter) &&
      dim(r.project) === dim(line.project) &&
      dim(r.batch) === dim(line.batch)
    );
  };
  if (rows.length !== indexes.length || rows.some((r, k) => !sameLine(r, k))) {
    throw coreChanged(
      [`the core's return document has ${rows.length} lines for ${indexes.length} returnable invoice lines`],
      'before saving; nothing was saved'
    );
  }

  // #90 (agent r220): an invoice line's first part on the core's row; a
  // split's other parts are copies of that row, appended in plan order.
  const want = new Map<number, PlannedLine>();
  const extra: { k: number; line: PlannedLine }[] = [];
  for (const l of lines) {
    if (!want.has(l.index)) want.set(l.index, l);
    else extra.push({ k: indexes.indexOf(l.index), line: l });
  }
  const copies = extra.map(({ k, line }) => {
    const data = rows[k].getValidDict(true, true);
    for (const f of ['name', 'idx', 'parent', 'parentSchemaName', 'parentFieldname']) delete data[f];
    return { data, line };
  });
  for (let k = rows.length - 1; k >= 0; k--) {
    const line = want.get(indexes[k]);
    if (line === undefined) {
      await doc.remove('items', k);
      continue;
    }
    if (Math.abs(Number(rows[k].quantity) + line.quantity) > EPS) {
      await rows[k].set('quantity', -line.quantity);
    }
    if (dim(rows[k].donorRestriction) !== line.donorRestriction) await rows[k].set('donorRestriction', line.donorRestriction);
  }
  for (const { data, line } of copies) {
    await doc.append('items', data);
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('quantity', -line.quantity);
    if (dim(row.donorRestriction) !== line.donorRestriction) await row.set('donorRestriction', line.donorRestriction);
  }

  await doc.set('date', dateFromISO(date));
  await doc.set('makeAutoPayment', false);
  await doc.set('makeAutoStockTransfer', false);
  await doc.runFormulas();
  return doc;
}

/** Whether the core made `doc` the completing (exact) return of its invoice. */
async function isExact(doc: Doc) {
  const completion = await (doc as ReturnCapable).getReturnCompletion?.();
  if (completion !== null && completion !== undefined) return true;
  // Issue 384: all that is left of an invoice whose lines are changed, for
  // exactly what was charged: the lines say what was paid, not what the
  // invoice's changed ones say.
  const ret = doc as Invoice;
  if (!(await chargedFor(ret))) return false;
  const invoice = (await ret.fyo.doc.getDoc(ret.schemaName, ret.returnAgainst)) as Invoice;
  return !!(await allTogether(ret, invoice))?.exact;
}

function coreChanged(problems: string[], tail: string) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The core changed the requested credit note ${tail}: ${problems.join('; ')}.`,
    { problems }
  );
}

/** Issue 379: goods at another price, without a bill, went back before it. */
function warningsOf({ other }: GoodsBackAsks) {
  if (!other) return [];
  const { drafts, offBill } = other;
  const none = [...drafts, ...offBill];
  const names = other.names.filter((x) => !none.includes(x)).join(', ');
  const hasWay = other.names.some((x) => !offBill.includes(x));
  const steps = other.steps.map((s, i) => `${i + 1}. ${s.en}`).join('\n');
  const message = `Ask the Human: ${other.words.en}${
    steps && `\nRepair steps:\n${steps}`
  }\nFor you: ${
    offBill.length
      ? `${offBill.join(
          ', '
        )}: the debit note's bill doesn't have these goods. If the supplier's paper is for them, don't ask for this debit note's approval, cancel nothing, and draft no debit note for them at another price either, before the Human has the supplier's and the accountant's answer. `
      : ''
  }${
    names &&
    `when you enter such a return again, give it the date that ${names} had. `
  }${
    drafts.length
      ? `${drafts.join(
          ', '
        )}: not posted yet. If this debit note is for the same goods, have the Human reject it and discard it (discard_draft; if a request holds it, that says how), then post this debit note, and draft its goods return (draft_stock_return_for_note) with the date it had, and the rest, if more went back, again as it went back. `
      : ''
  }${
    hasWay
      ? "If the supplier's paper has the other price, discard this draft, and draft the debit note again for the bill's line at that price (lines: [{ item, line, quantity }]). If the bill has no line at that price, the accountant decides."
      : ''
  }`.trimEnd();
  return [
    {
      code: 'OTHER_GOODS_BACK' as const,
      returns: other.names,
      ...(drafts.length ? { drafts } : {}),
      ...(offBill.length ? { offBill } : {}),
      ...(other.since.length ? { since: other.since } : {}),
      message,
    },
  ];
}

/** Issue 452: goods at another price, that a bill was for, went back before it. */
function billedWarningsOf({ billed, both }: GoodsBackAsks) {
  if (both)
    return [
      {
        code: 'OTHER_GOODS_BACK_BILLED' as const,
        returns: both.names,
        message: `Tell the Human: ${both.words.en}\nFor you: cancel nothing, and don't ask for this debit note's approval, before the Human has the accountant's answer.`,
      },
    ];
  if (!billed) return [];
  const names = billed.names.join(', ');
  const message = `Ask the Human: ${billed.words.en}\nFor you: ask about each goods return apart, and never answer with the steps of OTHER_GOODS_BACK: here nothing has to be cancelled. Wait for the answer before you discard or enter anything. If they say the same goods: they can approve this one, and there is nothing more to enter; Month end asks once more, and the answer is the same. If they say other goods, a debit note for the goods of ${names} is missing, for the supplier's credit note about them. Has the supplier sent that one: discard this draft, enter it for the bill's line at the price those goods went back at (create_draft_credit_note), draft no goods return for it, and then draft this one again. Hasn't the supplier sent it: don't enter a goods return for this debit note until it is in, neither with draft_stock_return_for_note nor with draft_stock_return: the stock's value would be wrong. After it, draft one goods return, from this debit note. To cancel ${names} and draft it again from this debit note is the Human's choice, through its own approval.`;
  return [
    {
      code: 'OTHER_GOODS_BACK_BILLED' as const,
      returns: billed.names,
      message,
    },
  ];
}

async function describeNote(fyo: Fyo, saved: Doc, completes: boolean) {
  const asks = await goodsBackAsks(saved);
  const warnings = [...warningsOf(asks), ...billedWarningsOf(asks)];
  // Issue 319: a linked entry's schedule goes on: best stopped before this.
  const returnedMonths = await linkedSchedulesNote(saved);
  // Issue 133: a percentage after tax beside the lines' own discounts is of
  // the prices before those, so a part takes its share of what it came to.
  const invoice = await loadDoc(fyo, saved.schemaName as InvoiceSchema, saved.returnAgainst as string, 'invoice');
  const asAmount = !!invoice.discountAfterTax && !!invoice.discountPercent && !!saved.setDiscountAmount;
  return {
    ...(await serializeInvoice(fyo, saved)),
    ...(warnings.length ? { warnings } : {}),
    ...(returnedMonths ? { returnedMonths } : {}),
    ...(await undoesNote(fyo, saved)),
    creditNote: {
      completesReturn: completes,
      exact: completes && (await isExact(saved)),
      ...(asAmount ? { discountShare: `${String(invoice.discountPercent)}% on the invoice; this note takes its share as an amount.` } : {}),
    },
  };
}

export const createDraftCreditNote: WriteTool = {
  name: 'create_draft_credit_note',
  kind: 'write',
  description:
    'Create a DRAFT credit note (posts nothing) against a submitted invoice: invoiceType SalesInvoice for a customer credit note, PurchaseInvoice for a supplier debit note. Omit `lines` to return everything still returnable on every line, or list items and quantities to return part. Give `returnReason`, why the note is given (required; it prints on the note and is approved with it; `reason` stays the audit reason of the write). Each line repeats the invoice line (rate, tax, account, and its discount: a percentage, or an amount off each unit, taken for each unit returned), and an invoice discount % is repeated too. `warnings` (only when there are any) has OTHER_GOODS_BACK for a debit note when goods at another price, which no bill was for, went back before it or are drafted to (`drafts`): ask the Human the message\'s question before you ask approval. Its `since` names what took such goods out of the stock after that return: cancel nothing before the Human has settled that with you. `returnedMonths` (issue 319, only when there are any) [{ schedule, source, entry, words, first }]: a journal entry linked to the invoice moved its income or cost to an account in advance, and its schedule goes on after this note: tell the Human the `words` and `first.words`, what to do first, before you ask approval, and cancel the entry only when they ask and `first.by` is agent. When posted, it reverses those amounts and reduces the invoice outstanding. A note that returns everything that is left takes the invoice\'s remaining amounts exactly (`creditNote.exact`), so the invoice and its notes net to zero. A return of a sale partly paid with loyalty points gives its share of them back: `grandTotal` is the money, and `loyaltyReturned` says the points, what they were worth on the sale, their last day (`lastDay`, null: they don\'t expire) and whether the customer can use them now (`today.use`: ok, expired, none, off, ended or usedUp; `today.worth` when a point is worth something else now). `points` can be 0 though points paid for part of it: they go back whole, so tell the customer, and return the goods together where you can. A sale made with a coupon or a pricing rule is returned at the price that was paid; the coupon stays used: tell the owner. If they want its use back, they decide: raise the coupon\'s limit of uses (`maximumUse`) by one with update_coupon_code only when they ask for it (a coupon with no limit, `maximumUse` null, needs nothing); that is one more use for anyone who has the code, not only for this customer. Refused when a pricing rule gave goods for free (details.reason RETURN_FREE_GOODS). A return of a sale with points is refused for a till sale, in Singapore, and where what the points were worth isn\'t known. To post it: request_approval, wait for the approver, then submit_document. The core shares an invoice discount given as an amount among returned lines. Issue 133: a discount after tax is returned as the invoice took it, with its tax. Where the invoice has a percentage after tax beside discounts on its lines, `creditNote.discountShare` says that the note has its share as an amount; `afterTaxDiscount.tax` says what the discount does to the tax: less (it posts without the tax in it), full (the tax is on the price before the discount, as on invoices posted before v0.4.19 or brought from Frappe Books, and the note gives back that tax) or none. Refused for a sale or bill from Frappe Books that has no tax because "Apply Discount After Tax" was ticked in it, also without a discount (details.reason RETURN_UNTAXED_INVOICE): tell the owner to ask their accountant, and draft nothing else for it: the accountant says how to record it. Refused too, whatever its discount, where the amounts of an invoice from Frappe Books, or of a return of it, can\'t be worked out again as they were posted (details.reason RETURN_UNCLEAR_INVOICE): do the same, and try no other quantity. The till refuses it too. What a note takes off is netTotal + its taxes − grandTotal (with `less`, without the tax in it), as the approval\'s Amounts box shows. `afterTaxDiscount.rest`: the note takes what the notes before it left; `discount.amount`, `discount.percent` and `discount.applied` are then the invoice\'s, so don\'t name them as the note\'s. A part is refused (details.reason RETURN_LEFTOVER_DISCOUNT) where a line still says a discount that Frappe Books had taken off again or replaced by a percentage: tell the owner to ask their accountant, and try no other quantity; get_line_discount_audit says what was charged. Issue 384: refused for an invoice whose lines a version up to 0.4.57 changed after it posted. The words say whether the owner puts the lines back (then make the return again) or, where nobody can, to return all that is left (leave out `lines`); details.reason is RETURN_LINES_CHANGED, with returnAgainst and canPutBack, or RETURN_NOT_EXACT: a return before gave back a wrong amount that this one can\'t make up for. Its words name that return, what is still to be given back, and the way on: tell the owner exactly that, and cancel nothing before they, or their accountant, have decided. Only where the words name it, in Vietnam, that is the accountant\'s journal entry linked to the wrong return: draft it (create_draft_journal_entry `links`) only with the accounts, amount and date that the owner\'s accountant gives, and say in its request_approval reason that it corrects that VAT; this return then counts it. Call list_changed_invoices and tell the owner. Issue 389: if a person rejected cancelling the document that this takes back, only a person can approve it: `undoes` in the answer says so ([{ schemaName, name, rejected, at, by, reason, words }]: the document, and the request that was rejected); tell the Human first.',
  input: creditNoteInput,
  async run(ctx, input: CreditNoteInput, call) {
    const { fyo } = ctx;
    const schemaName = input.invoiceType;

    if (call.reference) {
      const existing = await loadRaw(fyo, schemaName, call.reference.name);
      if (existing) {
        const doc = await loadDoc(fyo, schemaName, call.reference.name, 'idempotencyKey');
        return { result: await serializeInvoice(fyo, doc), reference: call.reference };
      }
    }

    const { invoice, lines, completes } = await plan(fyo, input);
    const doc = await build(fyo, invoice, input.date, lines);
    await doc.set('returnReason', input.returnReason);
    const exact = await isExact(doc);
    // Issue 384: a changed line says neither what was charged nor what is left.
    const changed = await chargedFor(doc as Invoice);
    const left = changed ? new Map<number, Rest>() : await restsLeft(invoice as Invoice, lines);
    const kept = await percentageKept(doc as Invoice, invoice as Invoice, left);
    const before = checkMatches(doc, invoice, input.date, lines, exact, input.returnReason, left, kept);
    // Issue 384: an earlier version's changed lines, or a wrong return.
    const ofMoved = (err: unknown) => {
      if (!(err instanceof MovedLinesError || err instanceof ReturnNotExactError)) return;
      throw new AgentToolError('BUSINESS_RULE_VIOLATION', `${err.message} Nothing was saved.`, {
        returnAgainst: invoice.name,
        ...(err instanceof MovedLinesError
          ? { reason: 'RETURN_LINES_CHANGED', canPutBack: err.canPutBack }
          : { reason: returnReasonCode(err) }),
      });
    };
    if (before.length) {
      // Issue 384: its invoice's changed lines are why, or a wrong return
      // before one of all that is left: say that first.
      if (completes) await assertLinesAsApproved(doc as Invoice).catch(ofMoved);
      const words = completes ? null : await movedLinesFirst(doc as Invoice);
      if (words)
        throw new AgentToolError('BUSINESS_RULE_VIOLATION', `${words.message} Nothing was saved.`, {
          reason: 'RETURN_LINES_CHANGED',
          returnAgainst: invoice.name,
          canPutBack: words.canPutBack,
          problems: before,
        });
      // Issue 388: an amount that was never charged is why.
      if (!completes) await assertLinesAsApproved(doc as Invoice).catch(ofMoved);
      throw coreChanged(before, 'before saving; nothing was saved');
    }

    // #90 (agent r220): the core's restriction refusal at save, on the
    // input line it is (a split's parts are rows of their own).
    await doc.sync().catch((err: unknown) => {
      ofMoved(err);
      if (!(err instanceof RestrictionError) || err.line === undefined || !err.field) throw err;
      const at = lines[err.line]?.at;
      const mapped = toAgentToolError(err);
      throw new AgentToolError(mapped.code, mapped.message, {
        ...(mapped.details ?? {}),
        field: at === null || at === undefined ? `items[${err.line}].${err.field}` : `lines[${at}].${err.field}`,
      });
    });
    const name = doc.name as string;
    await call.attach(schemaName, name);

    const saved = await loadDoc(fyo, schemaName, name, 'idempotencyKey');
    const after = checkMatches(saved, invoice, input.date, lines, exact, input.returnReason, left, await percentageKept(saved as Invoice, invoice as Invoice, left));
    if (after.length) {
      await withDbTransaction(fyo, async () => {
        await recordNumberSeriesDiscard(saved, {
          by: input.agentId,
          reason: 'the core changed the draft after saving',
          source: 'core_changed',
          referenceType: AGENT_TOOL_CALL,
          referenceName: call.key,
        });
        await saved.delete();
      });
      await call.detach();
      throw coreChanged(after, 'while saving; the draft was deleted');
    }

    return { result: await describeNote(fyo, saved, completes), reference: { schemaName, name } };
  },
};
