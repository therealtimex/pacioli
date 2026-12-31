/**
 * Pacioli (#258, task vt1): the end of Vietnam's 8 % VAT rate, on the tools'
 * and the approvals' side. The rule is the core's
 * (models/regionalModels/vn/vatCut.ts); here are its words and what each path
 * does with it:
 *
 * - a new sales draft on the 8 % template after the cut is refused
 *   (`assertSaleInCut`, VAT_CUT_ENDED), called on the saved draft inside its
 *   transaction, so nothing is kept. Never from validateContent: the cash
 *   forecast previews 2027 periods through it;
 * - a bill is kept as the supplier issued it, with a note;
 * - a sale on the company's own 8 % template is never refused: it gets a note
 *   too, as its goods may have been delivered in time;
 * - `vatCutNote` is that note, on a draft's answer and on the approval. It is
 *   display only: not hashed, not signed, and approving is still possible.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  outputVatTaxes,
  paidAnotherWay,
  saleVatOn,
} from 'models/regionalModels/vn/deliveryDay';
import {
  cutShippedLater,
  ownCutReading,
} from 'models/regionalModels/vn/ownSalesTax';
import {
  VatCutLine,
  VatCutReading,
  deliveredOnOf,
  saleLineDay,
  shipmentDay,
  shipmentDays,
  unitsLeftAtCut,
  usualTemplate,
  vatCutDay,
  vatCutReading,
  vatCutSpans,
  vatInvoiceDate,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { VN_VAT_CUT_CATEGORY } from 'regional/vnVatCut';
import { AgentToolError, FieldIssue, validationError } from './errors';
import { IF_ON_REVENUE, ON_REVENUE, WHEN_PASSED } from './invoicedBefore';
import { s } from './spec';
import { taxOnRevenueOn } from './taxOnRevenue';
import {
  CONFIRM_METHOD,
  methodChanged,
  METHOD_FIRST,
  ON_REVENUE_RECURRING,
  ON_REVENUE_SALE,
  PaysVat,
  methodParams,
  paysVatOn,
} from './vatCutMethod';

export const VAT_CUT_ENDED = 'VAT_CUT_ENDED';
const VAT_CUT_OUT = 'VAT-8-OUT';

export const deliveredOnInput = {
  deliveredOn: s.optional(
    s.date(
      "Issue 258, a company in Vietnam: the day the goods were delivered or the service completed, YYYY-MM-DD, never the day money was received, for a sale invoiced after the 8% VAT rate ended but delivered while it ran. Give it only when the Human or a document says so; never to get past a refusal. It is written into the 8% lines' descriptions, which the approver signs and the buyer sees. Not after the invoice's date. When the goods left on a posted shipment, its date is used and another is refused. Issue 321: it is written as well on a line with VAT when the company paid VAT another way on that day than on the invoice's date: as a percentage of revenue, or by deduction. It is recorded only where it decides; when it isn't, the answer says so (`deliveredOnNotKept`). When its VAT may belong on an earlier return, the answer says to ask the accountant (`deliveredOnReturn`): tell the Human its message. At 8% it only keeps a line that is on VAT-8-OUT: if the item has already moved to another rate, give that line's tax as VAT-8-OUT too (items[].tax, or lineTaxes). On update_draft_invoice give it again to keep it; without it, the day is taken off and the answer says so (`deliveredOnRemoved`)."
    )
  ),
};

/** 2026-12-31 → 31/12/2026, as Vietnamese papers write it. */
const dmy = (iso: string) => iso.split('-').reverse().join('/');

/** What is wrong with a stated delivery day, before anything is built. */
export async function deliveredOnIssues(
  fyo: Fyo,
  input: { schemaName: string; date?: string; deliveredOn?: string }
): Promise<FieldIssue[]> {
  const { deliveredOn, date } = input;
  if (deliveredOn === undefined) return [];
  const issue = (message: string) => [{ field: 'deliveredOn', message }];
  if (!isVietnamCompany(fyo))
    return issue(
      "is for a company in Vietnam, and this one isn't. Leave it out"
    );
  if (input.schemaName !== ModelNameEnum.SalesInvoice)
    return issue(
      "is for sales. A supplier's bill goes by its own invoice date: give invoiceDate"
    );
  if (date && deliveredOn > date)
    return issue(`${deliveredOn} is after the invoice date ${date}`);
  const [first] = await vatCutSpans(fyo);
  if (deliveredOn < first.from)
    return issue(
      `${deliveredOn} is before the 8% rate began on ${first.from} (${first.basis})`
    );
  return [];
}

/** The refusal's sentence for one line, in the agent's words. */
function refusalOf(
  r: VatCutReading,
  l: VatCutLine,
  options: {
    mayState: boolean;
    ofOrder: boolean;
    /** How the company pays VAT on the day that decides. */
    pays: PaysVat;
    /** The same on the cut's last day: on revenue, no 8 % then either. */
    before: PaysVat;
    /** And on the invoice's date. */
    now: PaysVat;
  }
): string {
  const head = `line ${l.line}, ${l.item}: the 8% VAT rate ended on ${l.through} (${l.basis}), and`;
  const { pays, before } = options;
  const noneBefore = before === 'onRevenue';
  const changed = methodChanged(r.cut.through, before, options.now);
  const first = pays === 'unknown' ? ` ${METHOD_FIRST}` : '';
  // An order's line can have left on several days, and `day` is the last:
  // the part that left in time still takes 8 %, invoiced by itself.
  if (l.of === 'shipment' && options.ofOrder) {
    const shipped = `${head} the last of its goods were shipped on ${l.day}.`;
    if (pays === 'onRevenue')
      return noneBefore
        ? `${shipped} ${ON_REVENUE_SALE}`
        : `${shipped} If part of the line left by ${r.cut.through}: ${changed} If they confirm 8% for that part, invoice it first, on its own invoice. For the rest: ${ON_REVENUE_SALE}`;
    const rest = l.usual
      ? `${l.usual}, the usual rate, or another template`
      : 'another template (get_company_context.taxTemplates)';
    if (noneBefore)
      return `${shipped}${first} If part of the line left by ${r.cut.through}, leave that quantity out: ${changed} The rest goes on its own invoice, with ${rest}. If none of it did, use that tax for the whole line.`;
    return `${shipped}${first} If part of the line left by ${r.cut.through}, invoice that quantity first, on its own invoice, at 8%; then the rest with ${rest}. If none of it did, use that tax for the whole line.`;
  }
  const day =
    l.of === 'shipment'
      ? `its goods were shipped on ${l.day}`
      : l.of === 'stated'
      ? `deliveredOn is ${l.day}`
      : `this sale is dated ${l.day}`;
  // Goods of 8 %'s time come before any template, where the method changed.
  const early =
    noneBefore && pays !== 'onRevenue' && l.of === 'invoice'
      ? `If the goods were delivered or the service completed by ${r.cut.through}: ${changed} Otherwise: `
      : '';
  const by = `${early}${
    first
      ? `${first.trim()} If it uses the deduction method, use`
      : early
      ? 'use'
      : 'Use'
  }`;
  const use =
    pays === 'onRevenue'
      ? ON_REVENUE_SALE
      : l.usual
      ? `${by} ${l.usual}, the usual rate, or another template.`
      : `${by} another template (get_company_context.taxTemplates).`;
  const state =
    options.mayState && l.of === 'invoice' && !noneBefore
      ? ` If the goods were delivered or the service completed by ${
          r.cut.through
        }${
          pays === 'onRevenue' ? `: ${changed} If they confirm 8%` : ''
        }, give deliveredOn (never the day money was received); for an invoice that replaces one of that time, the original's delivery day.`
      : '';
  return `${head} ${day}. ${use}${state}`;
}

/**
 * Refuses a sales draft with a line on the 8 % template after the cut, or a
 * stated delivery day that isn't its shipment's. Call it on the saved draft,
 * inside the transaction that made it.
 */
export async function assertSaleInCut(
  doc: Doc,
  options: {
    /** The input a line's tax is changed on. */
    field: (line: number) => string;
    deliveredOn?: string;
    /** Whether the tool takes deliveredOn. */
    mayState?: boolean;
    /** What the refusal left as it was. */
    kept?: string;
    /** The stated days of the draft that this change leaves out. */
    daysLeftOut?: string[];
  }
): Promise<void> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return;
  const { deliveredOn, mayState = true, kept = 'Nothing was saved.' } = options;
  const reading = await vatCutReading(doc);
  const shippedOn = (line: number, item: string, day: string, byWord = 0) => {
    const row = ((doc.items ?? []) as Doc[])[line - 1];
    const said = String(deliveredOn);
    return validationError([
      {
        field: 'deliveredOn',
        message: byWord
          ? `line ${line}, ${item}: only ${byWord} of its ${String(
              row.quantity
            )} units are on no posted shipment, so deliveredOn ${said} can be for no more than ${byWord}. The others left on a posted shipment, the last dated ${day}. Give this draft ${byWord} units with deliveredOn; the others go on an invoice of their own, without it; units that came back aren't billed. ${kept}`
          : `line ${line}, ${item}: its goods left on a posted shipment dated ${day}, so that day is used, not ${said}. Leave deliveredOn out; lines that need that day go on an invoice of their own. ${kept}`,
      },
    ]);
  };
  const other = reading?.lines.find(
    (l) => deliveredOn && l.of === 'shipment' && l.day !== deliveredOn
  );
  if (other) {
    const row = ((doc.items ?? []) as Doc[])[other.line - 1];
    const { byWord } = await shipmentDays(doc.fyo, doc, row, deliveredOn);
    throw shippedOn(other.line, other.item, other.day, byWord);
  }
  // Issue 321: the same around a change of how VAT is paid. There the units on
  // no shipment aren't counted, so no number of them is offered.
  if (deliveredOn)
    for (const { line, row, day } of await otherShipments(doc, deliveredOn))
      throw shippedOn(line, String(row.item ?? ''), day);
  if (!reading) return;
  const ended = reading.lines.filter((l) => l.ended);
  if (!ended.length) return assertUnitsLeft(doc, reading, options.field, kept);
  const before = await paysVatOn(doc.fyo, reading.cut.through);
  const noneBefore = before === 'onRevenue';
  const leftOut =
    deliveredOn || noneBefore
      ? ''
      : await dayLeftOut(doc, ended, options.daysLeftOut ?? []);
  const pays = await Promise.all(ended.map((l) => paysVatOn(doc.fyo, l.day)));
  const now = await paysVatOn(doc.fyo, reading.invoiceDate);
  const issues: FieldIssue[] = ended.map((l, i) => ({
    field: options.field(l.line),
    message: `${refusalOf(reading, l, {
      mayState,
      ofOrder: !doc.backReference,
      pays: pays[i],
      ...{ before, now },
    })}${i === ended.length - 1 ? `${leftOut} ${kept}` : ''}`,
    code: VAT_CUT_ENDED,
    params: {
      line: l.line,
      item: l.item,
      tax: l.tax,
      ...methodParams(pays[i], l.usual),
      ...(noneBefore ? { paidBefore: before } : {}),
      through: l.through,
      basis: l.basis,
      day: l.day,
      of: l.of,
    },
  }));
  throw cutEnded(issues);
}

/**
 * #458: the draft had a stated day and the change doesn't give it again. Only
 * where it could still be for units on no posted shipment. The agent asks the
 * Human: goods may have been shipped since the draft was made.
 */
async function dayLeftOut(
  doc: Doc,
  ended: VatCutLine[],
  days: string[]
): Promise<string> {
  const rows = (doc.items ?? []) as Doc[];
  for (const l of ended)
    for (const day of l.of === 'shipment' ? days : [])
      if ((await shipmentDays(doc.fyo, doc, rows[l.line - 1], day)).byWord)
        return ` The draft has a stated delivery day, ${day}, and this change leaves it out. It can only be for units that are on no posted shipment. Ask the Human whether those were delivered, and on which day, and give it as deliveredOn only when the Human or a document says so. Don't take it from the draft: goods may have been shipped since.`;
  return '';
}

/**
 * Lines with VAT whose posted shipment has another day than the stated one,
 * where one of the two could decide whether the sale has VAT.
 */
async function otherShipments(doc: Doc, deliveredOn: string) {
  if (!isVietnamCompany(doc.fyo) || (doc as Invoice).isReturn) return [];
  const rows = (doc.items ?? []) as Doc[];
  const date = vatInvoiceDate(doc);
  const withVat = await outputVatTaxes(
    doc.fyo,
    rows.map((row) => row.tax)
  );
  const out: { line: number; row: Doc; day: string }[] = [];
  for (const [i, row] of rows.entries()) {
    if (!withVat.has(String(row.tax ?? ''))) continue;
    const day = await shipmentDay(doc.fyo, doc, row);
    if (!day || day === deliveredOn) continue;
    if (
      (await paidAnotherWay(doc.fyo, deliveredOn, date)) ||
      (await paidAnotherWay(doc.fyo, deliveredOn, day))
    )
      out.push({ line: i + 1, row, day });
  }
  return out;
}

/** The days of delivery on a sale's lines, before an update replaces them. */
export const deliveredOnLines = (doc: Doc): (string | null)[] =>
  doc.schemaName === ModelNameEnum.SalesInvoice
    ? ((doc.items ?? []) as Doc[]).map((row) => deliveredOnOf(row.description))
    : [];

/**
 * Issue 321 (agent-dev): an update without `deliveredOn` takes the day off,
 * and the sale is then judged by the invoice's date. Said, and first in the
 * note's steps, so that nobody takes VAT off that is right.
 */
export function deliveredOnRemoved<
  T extends { vatOnDirectSale?: { steps: string[]; message: string } }
>(
  result: T,
  before: (string | null)[],
  doc: Doc,
  deliveredOn: string | undefined
): T & {
  deliveredOnRemoved?: { lines: number[]; days: string[]; message: string };
} {
  const now = new Set(deliveredOnLines(doc));
  const lines = before.flatMap((day, i) =>
    day && !now.has(day) ? [i + 1] : []
  );
  if (deliveredOn || !lines.length) return result;
  const days = [...new Set(lines.map((l) => String(before[l - 1])))];
  const message = `The day of delivery ${days.join(
    ', '
  )} was on this draft (line ${lines.join(
    ', '
  )}), and it can decide the VAT. It was taken off, because deliveredOn wasn't given again. If it still holds, call update_draft_invoice again with it before anything else.`;
  const note = result.vatOnDirectSale;
  return {
    ...result,
    ...(note
      ? {
          vatOnDirectSale: {
            ...note,
            message: `${message} ${note.message}`,
            steps: [message, ...note.steps],
          },
        }
      : {}),
    deliveredOnRemoved: { lines, days, message },
  };
}

/**
 * Issue 321: a stated day is never dropped without a word, and VAT of an
 * earlier period than the invoice's is never left out of both returns: also
 * when a posted shipment says the day, and none was given.
 */
export async function deliveredOnSaid(
  doc: Doc,
  deliveredOn: string | undefined
): Promise<{
  deliveredOnNotKept?: { lines: number[]; message: string };
  deliveredOnReturn?: string;
}> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return {};
  if (!isVietnamCompany(doc.fyo) || (doc as Invoice).isReturn) return {};
  const rows = (doc.items ?? []) as Doc[];
  const lines = rows.flatMap((row, i) =>
    !deliveredOn || deliveredOnOf(row.description) === deliveredOn
      ? []
      : [i + 1]
  );
  const where =
    lines.length === rows.length
      ? 'this invoice'
      : `line${lines.length > 1 ? 's' : ''} ${lines.join(', ')}`;
  const date = vatInvoiceDate(doc);
  const days = await earlierPeriodDays(doc, date);
  return {
    ...(lines.length
      ? {
          deliveredOnNotKept: {
            lines,
            message: `deliveredOn ${String(
              deliveredOn
            )} isn't written on ${where}. It is only kept on a line at 8% invoiced after that rate ended, and on a line with VAT when the company paid VAT another way on that day than on the invoice's date. If the customer should see the day, write it in the line's description.`,
          },
        }
      : {}),
    ...(days.length
      ? {
          deliveredOnReturn: `This VAT is right. Pacioli puts it in the period of the invoice's date (${date}), a period in which the company may no longer make the VAT return it is for. Tell the owner to ask their accountant whether it belongs on the return for the period of delivery (${days.join(
            ', '
          )}).`,
        }
      : {}),
  };
}

/**
 * The days a sale's lines with VAT were delivered on, by a posted shipment or
 * as stated, while the company still deducted VAT and no longer did on the
 * invoice's date.
 */
async function earlierPeriodDays(doc: Doc, date: string): Promise<string[]> {
  const rows = (doc.items ?? []) as Doc[];
  const withVat = await outputVatTaxes(
    doc.fyo,
    rows.map((row) => row.tax)
  );
  const days = new Set<string>();
  for (const row of rows)
    if (withVat.has(String(row.tax ?? '')))
      days.add((await saleLineDay(doc, row)).day);
  const out: string[] = [];
  for (const day of [...days].sort())
    if (
      (await paidAnotherWay(doc.fyo, day, date)) &&
      (await saleVatOn(doc.fyo, day, date)) === 'owed'
    )
      out.push(day);
  return out;
}

function cutEnded(issues: FieldIssue[]) {
  const err = validationError(issues);
  return new AgentToolError(err.code, err.message, {
    ...err.details,
    reason: VAT_CUT_ENDED,
    draftCode: VAT_CUT_ENDED,
  });
}

/**
 * Issue 264: each unit that left in time is billed at 8 % once. The day read
 * for a draft leaves out the drafts made after it, so what those already have
 * at 8 % is counted here, when it is saved.
 */
async function assertUnitsLeft(
  doc: Doc,
  reading: VatCutReading,
  field: (line: number) => string,
  kept: string
): Promise<void> {
  const rows = (doc.items ?? []) as Doc[];
  const spans = await vatCutSpans(doc.fyo);
  const asked = new Map<string, { line: VatCutLine; quantity: number }>();
  for (const line of reading.lines) {
    const row = rows[line.line - 1];
    if (line.of !== 'shipment' || !row.orderItem) continue;
    const key = String(row.orderItem);
    const quantity = Number(row.quantity) + (asked.get(key)?.quantity ?? 0);
    asked.set(key, { line: asked.get(key)?.line ?? line, quantity });
  }
  const issues: FieldIssue[] = [];
  for (const [orderItem, { line: l, quantity }] of asked) {
    const { through } = reading.cut;
    const left = await unitsLeftAtCut(doc, orderItem, through, spans, quantity);
    if (quantity <= left.units + 1e-6) continue;
    const pays = await paysVatOn(doc.fyo, reading.invoiceDate);
    const before = await paysVatOn(doc.fyo, through);
    const rest =
      pays === 'onRevenue' ? 'another tax' : l.usual ?? 'another template';
    const noneBefore = before === 'onRevenue';
    const { uncredited } = left;
    // Goods that left in time aren't sent to 10 % when a credit note is due.
    const enough = uncredited.units > 0 && quantity <= uncredited.after + 1e-6;
    const credit = uncredited.units
      ? ` Goods of this order line came back and have no credit note yet. If they are billed on ${uncredited.on.join(
          ', '
        )}, post the credit note for them there first (or lower it, while it is a draft)${
          enough
            ? ', then save this draft again at 8%.'
            : `: this draft can then have ${uncredited.after} at 8%.`
        }`
      : '';
    // The day that the shipments disprove is another draft's: that one first.
    const { overWord: over } = left;
    const theirs = over
      ? ` ${over.on.join(', ')} ${over.on.length > 1 ? 'have' : 'has'} ${
          over.units
        } at 8% by a stated delivery day, but only ${
          over.left
        } of this order line are on no shipment. Goods that left after ${through} can't be among them. ${
          over.posted
            ? 'It is posted, or one of them is: tell the Human that their accountant should look at it.'
            : `Lower ${over.on.length > 1 ? 'them' : 'that one'} to ${
                over.left
              } at 8% in all first. Then this draft can have ${over.after}.`
        }`
      : '';
    const later = enough
      ? ` Don't move units that left by ${through} to ${rest}.`
      : pays === 'onRevenue'
      ? `${
          noneBefore ? '' : ` ${methodChanged(through, before, pays)}`
        } Units that left later go on an invoice of their own; units that came back aren't billed. ${ON_REVENUE_SALE}`
      : pays === 'unknown'
      ? ` Units that came back aren't billed; units that left later go on an invoice of their own. ${METHOD_FIRST} If it uses the deduction method, give them ${rest}.`
      : ` Units that left later go on an invoice of their own with ${rest}; units that came back aren't billed.`;
    issues.push({
      field: field(l.line),
      message: `line ${l.line}, ${l.item}: ${
        left.shipped
      } units of this order line left by ${through}, the last day of the 8% rate, and didn't come back.${
        left.others.length
          ? ` Already billed at 8%, in whole or in part: ${left.others.join(
              ', '
            )}.`
          : ''
      } ${
        noneBefore
          ? `This draft has ${quantity} at 8%. ${
              pays === 'onRevenue'
                ? ON_REVENUE_SALE
                : methodChanged(through, before, pays)
            }`
          : `So this draft can have ${left.units} at 8%, not ${quantity}.${theirs}${credit}${later}`
      } ${kept}`,
      code: VAT_CUT_ENDED,
      params: {
        line: l.line,
        item: l.item,
        tax: l.tax,
        ...methodParams(noneBefore ? 'onRevenue' : pays, l.usual),
        through,
        units: left.units,
        others: left.others.join(', '),
        uncredited: uncredited.units,
        afterCredit: uncredited.after,
        creditFirst: uncredited.units ? uncredited.on.join(', ') : '',
      },
    });
  }
  if (issues.length) throw cutEnded(issues);
}

/**
 * The same refusal of a recurring document's draft: no delivery day can be
 * given there, and its period stays due. Null for another error.
 */
export function recurringCutRefusal(err: unknown): AgentToolError | null {
  if (!(err instanceof AgentToolError)) return null;
  if (err.details?.draftCode !== VAT_CUT_ENDED) return null;
  const issues = (err.details.issues ?? []) as FieldIssue[];
  const p = (issues[0]?.params ?? {}) as Record<string, string | null>;
  const lines = issues
    .map((i) => {
      const at = i.params as { line: number; item: string };
      return `line ${at.line}, ${at.item}`;
    })
    .join('; ');
  const change =
    p.paysVat === 'onRevenue'
      ? ON_REVENUE_RECURRING
      : `${
          p.paysVat
            ? `${METHOD_FIRST} If it uses the deduction method,`
            : 'Then'
        } change the body's tax ${
          p.usual ? `to ${p.usual}, the usual rate, or another template, ` : ''
        }with update_recurring_template`;
  const through = String(p.through);
  // Goods of 8 %'s time come before the template, where the method changed.
  const early =
    p.paidBefore && p.paysVat !== 'onRevenue'
      ? ` If this period's goods or service were delivered by ${through}: ${methodChanged(
          through,
          'onRevenue',
          p.paysVat ? 'unknown' : 'deduction'
        )} Otherwise:`
      : '';
  // No 8 % by hand either, where it paid VAT on revenue by then.
  const byHand = p.paidBefore
    ? ''
    : ` If ${
        p.paysVat === 'onRevenue'
          ? 'it paid VAT by deduction until then, their accountant confirms 8% and '
          : ''
      }the Human says this period's goods or service were delivered by ${String(
        p.through
      )}, draft it by hand with create_draft_sales_invoice and deliveredOn. The period still stays due: before you change the tax, tell the Human to choose "Entered another way" for it on Home, under Recurring documents that weren’t entered; then it isn't drafted again. If a second draft was made, its billedTwice names the one made by hand: once the Human confirms that both are for the same delivery, discard only the second (discard_draft), and the Human says so on Home.`;
  return new AgentToolError(
    err.code,
    `${lines}: the 8% VAT rate ended on ${String(p.through)} (${String(
      p.basis
    )}), and this document is dated ${String(
      p.day
    )}. The period stays due until it is drafted. Draft the periods up to ${String(
      p.through
    )} first, since a changed template changes them too.${early} ${change} and call draft_due_recurring again.${byHand}`,
    err.details
  );
}

/** An 8 % line of an invoice dated after the cut, with the owner's sentence. */
export interface VatCutNoteLine {
  line: number;
  item: string;
  tax: string;
  usual: string | null;
  /** The day that decides, and what it is the date of. */
  day: string;
  of: VatCutLine['of'];
  /** After the cut's last day; false: delivered while it ran. */
  ended: boolean;
  words: Words;
}

export interface VatCutNote {
  side: 'sales' | 'purchase';
  invoiceDate: string;
  through: string;
  basis: string;
  /** Whether any line's day is after the cut. */
  ended: boolean;
  lines: VatCutNoteLine[];
  /** For the agent: every sentence, in English. */
  message: string;
}

const NOTHING: Words = { en: '', vi: '', pl: '' };
const gap = (words: string) => (words ? ` ${words}` : '');

function wordsOf(
  r: VatCutReading,
  l: VatCutLine,
  printed: boolean,
  vat: boolean | null
): Words {
  const onRevenue = vat === true;
  const first = vat === null ? CONFIRM_METHOD : NOTHING;
  const at = dmy(l.day);
  const last = dmy(r.cut.through);
  const en = `Line ${l.line}, ${l.item}`;
  const vi = `Dòng ${l.line}, ${l.item}`;
  const pl = `Wiersz ${l.line}, ${l.item}`;
  const basis = r.cut.basis;
  if (r.side === 'purchase')
    return printed
      ? {
          en: `${en}: the supplier’s invoice is dated ${at} and charges 8%, which ended on ${last} (${basis}). Pacioli kept it as issued. 8% can still be right if the goods or service were delivered by ${last}. If they were delivered later, ask the supplier to correct it. Ask your accountant whether the input VAT can be deducted.`,
          vi: `${vi}: hóa đơn của nhà cung cấp ghi ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Pacioli giữ nguyên như hóa đơn. Mức 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}. Nếu giao sau ngày đó, hãy đề nghị nhà cung cấp điều chỉnh hoặc thay thế hóa đơn. Hãy hỏi kế toán về việc khấu trừ thuế đầu vào.`,
          pl: `${pl}: faktura dostawcy ma datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Pacioli zostawiło ją tak, jak ją wystawiono. 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}. Jeśli później, poproś dostawcę o korektę. Zapytaj księgowego, czy VAT naliczony można odliczyć.`,
        }
      : {
          en: `${en}: this bill is dated ${at} in the books and charges 8%, which ended on ${last} (${basis}). Check the date printed on the supplier’s invoice. If it is ${last} or earlier, 8% is right: ask your agent to add that date. If it is later, 8% can still be right if the goods or service were delivered by ${last}; if not, ask the supplier to correct it. Ask your accountant whether the input VAT can be deducted.`,
          vi: `${vi}: hóa đơn mua này ghi sổ ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Hãy xem ngày in trên hóa đơn của nhà cung cấp. Nếu là ngày ${last} hoặc sớm hơn thì 8% là đúng: hãy bảo trợ lý thêm ngày đó. Nếu muộn hơn, 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}; nếu không, hãy đề nghị nhà cung cấp điều chỉnh hoặc thay thế hóa đơn. Hãy hỏi kế toán về việc khấu trừ thuế đầu vào.`,
          pl: `${pl}: ta faktura zakupu ma w księgach datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Sprawdź datę na fakturze dostawcy. Jeśli to ${last} lub wcześniej, 8% jest poprawne: poproś agenta o dodanie tej daty. Jeśli później, 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}; jeśli nie, poproś dostawcę o korektę. Zapytaj księgowego, czy VAT naliczony można odliczyć.`,
        };
  const on = onRevenue
    ? {
        en: ' whether the reduction in your percentage still applies',
        vi: ' xem mức giảm tỷ lệ trên doanh thu có còn áp dụng không',
        pl: ', czy nadal można obliczać VAT według obniżonego procentu przychodu',
      }
    : {
        en: ': 10% may apply',
        vi: ': có thể phải áp dụng 10%',
        pl: ': może obowiązywać 10%',
      };
  if (!l.ended)
    return l.of === 'shipment'
      ? {
          en: `${en}: 8% is kept, because the goods left on ${at} (the posted shipment), while the rate still applied. The invoice is dated later; it should have been issued on delivery, and a late one can be fined. This reading isn’t checked by an accountant yet.`,
          vi: `${vi}: giữ 8% vì hàng đã xuất ngày ${at} (theo phiếu giao hàng đã ghi sổ), khi thuế suất này còn hiệu lực. Hóa đơn ghi ngày sau đó; đúng ra phải lập khi giao hàng, và lập muộn có thể bị phạt. Cách hiểu này chưa được kế toán xác nhận.`,
          pl: `${pl}: zostaje 8%, bo towar wydano ${at} (zaksięgowane wydanie), gdy stawka jeszcze obowiązywała. Faktura ma późniejszą datę; należało ją wystawić przy wydaniu, a za spóźnioną grozi kara. Księgowy jeszcze tego nie sprawdził.`,
        }
      : {
          en: `${en}: 8% is kept, because whoever drafted this says the goods or service were delivered on ${at}. No shipment in the books shows it: check that date before you approve, and keep the delivery note or acceptance record. The day money was received doesn’t count. If this is a service billed after monthly reconciliation, ask your accountant${on.en}. An invoice issued after delivery can be fined as late. This reading isn’t checked by an accountant yet.`,
          vi: `${vi}: giữ 8% vì người lập hóa đơn khai rằng đã giao hàng hoặc hoàn thành dịch vụ ngày ${at}. Không có phiếu giao hàng nào trên sổ thể hiện việc này: hãy kiểm tra ngày đó trước khi duyệt, và lưu phiếu giao hàng hoặc biên bản nghiệm thu. Ngày nhận tiền không được tính. Nếu là dịch vụ lập hóa đơn sau khi đối soát hằng tháng, hãy hỏi kế toán${on.vi}. Hóa đơn lập sau khi giao có thể bị phạt vì lập muộn. Cách hiểu này chưa được kế toán xác nhận.`,
          pl: `${pl}: zostaje 8%, bo osoba, która to przygotowała, podaje, że towar lub usługę dostarczono ${at}. Żadne wydanie w księgach tego nie pokazuje: sprawdź tę datę przed zatwierdzeniem i zachowaj dowód wydania lub protokół odbioru. Dzień otrzymania pieniędzy się nie liczy. Jeśli to usługa rozliczana po miesięcznym uzgodnieniu, zapytaj księgowego${on.pl}. Za fakturę wystawioną po dostawie może grozić kara. Księgowy jeszcze tego nie sprawdził.`,
        };
  // Issued already (an imported e-invoice): the books keep what it says.
  if (printed && onRevenue)
    return {
      en: `${en}: the VAT invoice already issued to the customer is dated ${at} and charges 8%, which ended on ${last} (${basis}). Pacioli kept it as issued. ${ON_REVENUE.en}`,
      vi: `${vi}: hóa đơn GTGT đã lập cho khách ghi ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Pacioli giữ nguyên như hóa đơn. ${ON_REVENUE.vi}`,
      pl: `${pl}: faktura VAT wystawiona już klientowi ma datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Pacioli zostawiło ją tak, jak ją wystawiono. ${ON_REVENUE.pl}`,
    };
  if (printed)
    return {
      en: `${en}: the VAT invoice already issued to the customer is dated ${at} and charges 8%, which ended on ${last} (${basis}). Pacioli kept it as issued. 8% can still be right if the goods or service were delivered by ${last}. If they were delivered later, the issued invoice itself must be corrected, and the company owes the difference. Ask your accountant.`,
      vi: `${vi}: hóa đơn GTGT đã lập cho khách ghi ngày ${at}, thuế suất 8%, đã hết hiệu lực sau ngày ${last} (${basis}). Pacioli giữ nguyên như hóa đơn. Mức 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}. Nếu giao sau ngày đó, phải lập hóa đơn điều chỉnh hoặc thay thế cho chính hóa đơn đã lập, và công ty phải nộp phần chênh lệch. Hãy hỏi kế toán.`,
      pl: `${pl}: faktura VAT wystawiona już klientowi ma datę ${at} i stawkę 8%, która skończyła się ${last} (${basis}). Pacioli zostawiło ją tak, jak ją wystawiono. 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}. Jeśli później, trzeba skorygować samą fakturę, a firma dopłaca różnicę. Zapytaj księgowego.`,
    };
  const usual = l.usual ? ` (${l.usual})` : '';
  // Said to be delivered in time, and a shipment shows another day.
  const day = l.of === 'shipment' && l.stated ? dmy(l.stated) : null;
  const said = day
    ? {
        en: ` Whoever drafted this says that it was delivered on ${day}, but a posted shipment shows goods of this line leaving on ${at}.`,
        vi: ` Người lập hóa đơn khai rằng đã giao hàng ngày ${day}, nhưng phiếu giao hàng đã ghi sổ cho thấy có hàng của dòng này xuất ngày ${at}.`,
        pl: ` Osoba, która to przygotowała, podaje, że dostarczono to ${day}, ale zaksięgowane wydanie pokazuje, że towar z tej pozycji wydano ${at}.`,
      }
    : { en: '', vi: '', pl: '' };
  if (onRevenue)
    return {
      en: `${en}: this sale charges 8% VAT, but that rate ended on ${last} (${basis}) and the day that counts is ${at}.${said.en} ${ON_REVENUE.en}`,
      vi: `${vi}: hóa đơn bán này tính thuế GTGT 8%, nhưng thuế suất đó đã hết hiệu lực sau ngày ${last} (${basis}), còn ngày tính thuế là ${at}.${said.vi} ${ON_REVENUE.vi}`,
      pl: `${pl}: ta sprzedaż ma VAT 8%, ale ta stawka skończyła się ${last} (${basis}), a liczy się dzień ${at}.${said.pl} ${ON_REVENUE.pl}`,
    };
  return {
    en: `${en}: this sale charges 8% VAT, but that rate ended on ${last} (${basis}) and the day that counts is ${at}.${
      said.en
    }${gap(
      first.en
    )} The usual rate is 10%${usual}. If 8% is wrong, the company owes the difference: don’t approve it, and ask your agent to correct it.`,
    vi: `${vi}: hóa đơn bán này tính thuế GTGT 8%, nhưng thuế suất đó đã hết hiệu lực sau ngày ${last} (${basis}), còn ngày tính thuế là ${at}.${
      said.vi
    }${gap(
      first.vi
    )} Thuế suất thông thường là 10%${usual}. Nếu 8% là sai, công ty phải nộp phần chênh lệch: đừng duyệt, và hãy bảo trợ lý sửa lại.`,
    pl: `${pl}: ta sprzedaż ma VAT 8%, ale ta stawka skończyła się ${last} (${basis}), a liczy się dzień ${at}.${
      said.pl
    }${gap(
      first.pl
    )} Zwykła stawka to 10%${usual}. Jeśli 8% jest błędne, firma dopłaca różnicę: nie zatwierdzaj i poproś agenta o poprawkę.`,
  };
}

/** The same for a line on the company's own 8 % template, to a person. */
function ownWordsOf(
  r: VatCutReading,
  l: VatCutLine,
  doc: { posted: boolean; atTill: boolean; vat: boolean | null }
): Words {
  const first = doc.vat === null ? CONFIRM_METHOD : NOTHING;
  const day = dmy(l.day);
  const last = dmy(r.cut.through);
  const { basis } = r.cut;
  const usual = l.usual ? ` (${l.usual})` : '';
  if (doc.vat)
    return {
      en: `Line ${l.line}, ${l.item}: this sale charges 8% VAT with the company's own tax template ${l.tax}, but that rate ended on ${last} (${basis}) and the day that counts is ${day}. ${ON_REVENUE.en}`,
      vi: `Dòng ${l.line}, ${l.item}: hóa đơn bán này tính thuế GTGT 8% theo mẫu thuế riêng của công ty ${l.tax}, nhưng thuế suất đó đã hết hiệu lực sau ngày ${last} (${basis}), còn ngày tính thuế là ${day}. ${ON_REVENUE.vi}`,
      pl: `Wiersz ${l.line}, ${l.item}: ta sprzedaż ma VAT 8% z własnego szablonu podatku firmy ${l.tax}, ale ta stawka skończyła się ${last} (${basis}), a liczy się dzień ${day}. ${ON_REVENUE.pl}`,
    };
  const en = `Line ${l.line}, ${
    l.item
  }: this sale charges 8% VAT with the company's own tax template ${
    l.tax
  }, but that rate ended on ${last} (${basis}) and the day that counts is ${day}.${gap(
    first.en
  )} 8% can still be right if the goods or service were delivered by ${last}. If they were not, the usual rate is 10%${usual}`;
  const vi = `Dòng ${l.line}, ${
    l.item
  }: hóa đơn bán này tính thuế GTGT 8% theo mẫu thuế riêng của công ty ${
    l.tax
  }, nhưng thuế suất đó đã hết hiệu lực sau ngày ${last} (${basis}), còn ngày tính thuế là ${day}.${gap(
    first.vi
  )} Mức 8% vẫn có thể đúng nếu hàng đã giao hoặc dịch vụ đã hoàn thành chậm nhất ngày ${last}. Nếu không, thuế suất thông thường là 10%${usual}`;
  const pl = `Wiersz ${l.line}, ${
    l.item
  }: ta sprzedaż ma VAT 8% z własnego szablonu podatku firmy ${
    l.tax
  }, ale ta stawka skończyła się ${last} (${basis}), a liczy się dzień ${day}.${gap(
    first.pl
  )} 8% może nadal być poprawne, jeśli towar lub usługę dostarczono najpóźniej ${last}. Jeśli nie, zwykła stawka to 10%${usual}`;
  if (doc.atTill)
    return {
      en: `${en}. Change the item's tax before the next sale.`,
      vi: `${vi}. Hãy đổi thuế của mặt hàng trước lần bán tiếp theo.`,
      pl: `${pl}. Zmień podatek pozycji przed następną sprzedażą.`,
    };
  if (doc.posted)
    return {
      en: `${en}, the invoice has to be corrected and the company owes the difference. Ask your accountant.`,
      vi: `${vi}, phải điều chỉnh hoặc thay thế hóa đơn và công ty phải nộp phần chênh lệch. Hãy hỏi kế toán.`,
      pl: `${pl}, fakturę trzeba skorygować, a firma dopłaca różnicę. Zapytaj księgowego.`,
    };
  return {
    en: `${en} and the company owes the difference: don't approve it, and ask your agent to correct it.`,
    vi: `${vi} và công ty phải nộp phần chênh lệch: đừng duyệt, và hãy bảo trợ lý sửa lại.`,
    pl: `${pl} i firma dopłaca różnicę: nie zatwierdzaj i poproś agenta o poprawkę.`,
  };
}

/** A sale dated in the cut whose goods left after it (cutShippedLater). */
function lateWordsOf(
  r: VatCutReading,
  l: VatCutLine,
  onRevenue: boolean | null
): Words {
  const date = dmy(r.invoiceDate);
  const shipped = dmy(l.day);
  const last = dmy(l.through);
  const { basis } = l;
  const or = onRevenue === null ? IF_ON_REVENUE : { en: '', vi: '', pl: '' };
  const what = onRevenue
    ? ON_REVENUE
    : {
        en: `10% may apply to what passes to the buyer after that day, unless the 8% relief is extended. ${WHEN_PASSED.en}${or.en}`,
        vi: `Phần hàng chuyển giao cho bên mua sau ngày đó có thể phải áp dụng 10%, trừ khi chính sách giảm thuế GTGT xuống 8% được gia hạn. ${WHEN_PASSED.vi}${or.vi}`,
        pl: `Do towaru, który przechodzi na nabywcę po tym dniu, może mieć zastosowanie 10%, chyba że przedłużono stosowanie stawki 8%. ${WHEN_PASSED.pl}${or.pl}`,
      };
  return {
    en: `Line ${l.line}, ${l.item}: this sale is dated ${date} and charges 8%, but the goods left on ${shipped} (the posted shipment), after that rate ended on ${last} (${basis}). ${what.en} Don't date an invoice earlier than the day it is issued.`,
    vi: `Dòng ${l.line}, ${l.item}: hóa đơn bán này ghi ngày ${date}, thuế suất 8%, nhưng hàng xuất ngày ${shipped} (theo phiếu giao hàng đã ghi sổ), khi thuế suất đó đã hết hiệu lực sau ngày ${last} (${basis}). ${what.vi} Không ghi ngày hóa đơn sớm hơn ngày thực tế lập.`,
    pl: `Wiersz ${l.line}, ${l.item}: ta sprzedaż ma datę ${date} i stawkę 8%, ale towar wydano ${shipped} (zaksięgowane wydanie), po tym, jak ta stawka skończyła się ${last} (${basis}). ${what.pl} Nie wpisuj na fakturze daty wcześniejszej niż dzień wystawienia.`,
  };
}

/**
 * The note on an invoice dated after the cut with 8 % lines, or on a draft
 * whose goods left after it; else null.
 */
export async function vatCutNote(doc: Doc): Promise<VatCutNote | null> {
  const pack = await vatCutReading(doc);
  const own = await ownCutReading(doc);
  const late = pack || own ? null : await cutShippedLater(doc);
  const r = pack ?? own ?? late;
  if (!r) return null;
  const printed = Boolean(
    r.side === 'purchase' ? doc.invoiceDate : doc.invoiceNumber
  );
  const { submitted, tillSession } = doc as Invoice;
  const { vat } =
    r.side === 'sales'
      ? await taxOnRevenueOn(doc.fyo, r.invoiceDate)
      : { vat: false };
  const is = { posted: !!submitted, atTill: !!tillSession, vat };
  const lines = [
    ...(pack?.lines ?? []).map((l) => ({
      l,
      words: wordsOf(r, l, printed, vat),
    })),
    ...(own?.lines ?? []).map((l) => ({
      l,
      words:
        l.ended && !printed
          ? ownWordsOf(r, l, is)
          : wordsOf(r, l, printed, vat),
    })),
    ...(late?.lines ?? []).map((l) => ({
      l,
      words: lateWordsOf(r, l, vat),
    })),
  ]
    .sort((a, b) => a.l.line - b.l.line)
    .map(({ l, words }) => ({
      line: l.line,
      item: l.item,
      tax: l.tax,
      usual: r.side === 'sales' && vat ? null : l.usual,
      day: l.day,
      of: l.of,
      ended: l.ended,
      words,
    }));
  return {
    side: r.side,
    invoiceDate: r.invoiceDate,
    through: r.cut.through,
    basis: r.cut.basis,
    ended: lines.some((l) => l.ended),
    lines,
    message: lines.map((l) => l.words.en).join(' '),
  };
}

/** `{ vatCut }` for an answer, only when there is something to say. */
export async function vatCutField(doc: Doc): Promise<{ vatCut?: VatCutNote }> {
  const note = await vatCutNote(doc);
  return note ? { vatCut: note } : {};
}

/**
 * An invoice made from a shipment that left while 8 % applied, dated after
 * it ended, whose lines take the usual rate because their items have moved
 * to it: nothing refuses that, so the answer says it. Lines whose tax the
 * caller stated are left alone. Some goods always took the usual rate, so it
 * only asks.
 */
export async function vatCutShipped(
  doc: Doc,
  stated: readonly { line: number }[] = []
): Promise<{
  vatCutShipped?: { shippedOn: string; lines: number[]; message: string };
}> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || !doc.backReference)
    return {};
  if (!isVietnamCompany(fyo) || doc.isReturn) return {};
  const spans = await vatCutSpans(fyo);
  if (!vatCutDay(spans, vatInvoiceDate(doc)).ended) return {};
  const usual = usualTemplate(VAT_CUT_OUT);
  const rows = ((doc.items ?? []) as Doc[])
    .map((row, i) => ({ row, line: i + 1 }))
    .filter(
      ({ row, line }) =>
        row.tax === usual && !stated.some((x) => x.line === line)
    );
  if (!rows.length || !(await fyo.db.exists(ModelNameEnum.Tax, VAT_CUT_OUT)))
    return {};
  const shippedOn = await shipmentDay(fyo, doc, rows[0].row);
  const cut = shippedOn && vatCutDay(spans, shippedOn);
  if (!cut || !cut.inForce) return {};
  // It had no 8 % then: vatOnDirectSale says what is wrong.
  if ((await paysVatOn(fyo, shippedOn)) === 'onRevenue') return {};
  const lines = rows.map((r) => r.line);
  const again = lines
    .map((line) => `{ line: ${line}, tax: "${VAT_CUT_OUT}" }`)
    .join(', ');
  return {
    vatCutShipped: {
      shippedOn,
      lines,
      message: `${rows
        .map((r) => `line ${r.line}, ${String(r.row.item ?? '')}`)
        .join(
          '; '
        )}: the goods left on ${shippedOn}, while the 8% VAT rate applied (to ${
        cut.through
      }), but take ${String(
        usual
      )} now. If they were at 8% then, discard this draft and draft it again with lineTaxes [${again}]. Goods that already took ${String(
        usual
      )} then stay as they are. If you don't know, ask the Human.`,
    },
  };
}

/**
 * At the till, with the price: the items still at 8 % after that rate ended.
 * The till goes on selling (its tax is the item's, which a cashier can't
 * change); the page tells the cashier to tell the owner.
 */
export async function vatCutAtTill(
  sale: Doc
): Promise<{ vatCut?: { through: string; items: string[] } }> {
  const pack = await vatCutReading(sale);
  const own = await ownCutReading(sale);
  const items = [
    ...new Set(
      [...(pack?.lines ?? []), ...(own?.lines ?? [])]
        .filter((l) => l.ended)
        .sort((a, b) => a.line - b.line)
        .map((l) => l.item)
    ),
  ];
  const { through } = (pack ?? own)?.cut ?? {};
  return items.length && through ? { vatCut: { through, items } } : {};
}

/** A posted 8 % invoice of a VAT list, dated after the rate ended. */
export interface VatCutListed {
  schemaName: 'SalesInvoice' | 'PurchaseInvoice';
  name: string;
  party: string;
  invoiceDate: string;
  /** Whether 8 % ended before the day that decides, for any of its lines. */
  ended: boolean;
  lines: { line: number; day: string; of: VatCutLine['of']; ended: boolean }[];
}

/**
 * The invoices of a VAT list at 8 % that are dated after the rate ended:
 * those to check before the return is filed. They are only named; every
 * figure stays as posted. Credit notes keep the original's rate and aren't.
 */
export async function vatCutListed(
  fyo: Fyo,
  kind: 'sales' | 'purchase',
  rows: { invoice: string; party: string; rate: string; isReturn: boolean }[]
): Promise<VatCutListed[]> {
  const schemaName = kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice';
  const out: VatCutListed[] = [];
  for (const row of rows) {
    if (row.rate !== VN_VAT_CUT_CATEGORY || row.isReturn) continue;
    // Two rows at 8% (issue 289: one on the company's own template).
    if (out.some((d) => d.name === row.invoice)) continue;
    const r = await vatCutReading(
      await fyo.doc.getDoc(schemaName, row.invoice)
    );
    if (r)
      out.push({
        schemaName,
        name: row.invoice,
        party: row.party,
        invoiceDate: r.invoiceDate,
        ended: r.lines.some((l) => l.ended),
        lines: r.lines.map(({ line, day, of, ended }) => ({
          line,
          day,
          of,
          ended,
        })),
      });
  }
  return out;
}

export const VAT_CUT_LISTED_NOTE =
  "Posted at 8% and dated after the rate's last day. `ended`: 8% had ended by the day that decides (a bill goes by its own date); 8% can still be right if the goods or service were delivered by the last day, so ask the accountant before the return is filed. false: a sale delivered while the rate applied; the return counts it by its posting date, so ask the accountant whether its VAT belongs in the return for the period of delivery. No figure is changed here.";
