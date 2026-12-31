/**
 * Issue 340: one VAT invoice for several deliveries, each delivery's bill
 * made from its own goods receipt. The parts are the bills with the same
 * seller, series and number (agent-tools/imports/vatInvoices.ts areParts):
 * nothing records them. `partOfInvoice` names them beside a bill, with their
 * sum, for the owner to compare with the paper. Read live, for display only:
 * not in contentHash, the snapshot or the signature.
 *
 * Issue 465: one of them can be a bill without a goods receipt, the `rest`
 * (restOf): a service, or units that never came. Issue 425: the agent gives the
 * paper's total for each further bill, and for a draft that becomes more beside
 * another; more than that is refused, and nothing keeps it.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { getCurrencyMinorUnit } from 'utils/currency';
import type { QueryFilter } from 'utils/db/types';
import { SCALE, ZERO, abs, formatUnits, parseUnits } from './decimal';
import type { Units } from './decimal';
import { fieldError } from './errors';
import { areParts, restOf } from './imports/vatInvoices';
import { roundingRoom } from './roundingRoom';
import type { RoundedBill } from './roundingRoom';
import { vatInvoicesInBooks } from './vatInvoicesInBooks';
import type { KeyedInvoice } from './vatInvoicesInBooks';
import type { PartOfInvoiceView } from './viewTypes';

const PI = ModelNameEnum.PurchaseInvoice;
/**
 * So much more than the paper is no more, however few the bills: a supplier may
 * round in another way. More bills round more: roundingRoom.ts.
 */
const ROUNDING: Record<string, string> = { VND: '5' };
const totalOf = (p: KeyedInvoice) => parseUnits(p.grandTotal ?? '') ?? ZERO;
const sumOf = (parts: KeyedInvoice[]) =>
  parts.reduce((a, p) => a + totalOf(p), ZERO);

/** What each bill rounds: its lines, their tax and its discounts. */
async function roundedOf(
  fyo: Fyo,
  parts: KeyedInvoice[]
): Promise<RoundedBill[]> {
  const parent = ['in', parts.map((p) => p.name)] as [string, string[]];
  const lines = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: [
      ...['parent', 'item', 'quantity', 'rate', 'tax'],
      ...['itemDiscountAmount', 'itemDiscountPercent'],
    ],
    filters: { parent },
  })) as Record<string, string | number | null>[];
  const bills = (await fyo.db.getAllRaw(PI, {
    fields: ['name', 'discountAmount', 'discountPercent'],
    filters: { name: parent },
  })) as Record<string, string | number | null>[];
  const taxes = [...new Set(lines.flatMap((l) => (l.tax ? [l.tax] : [])))];
  const details = taxes.length
    ? ((await fyo.db.getAllRaw('TaxDetail', {
        fields: ['parent', 'rate'],
        filters: { parent: ['in', taxes as string[]] },
      })) as { parent: string; rate: number }[])
    : [];
  const units = (x: unknown) => parseUnits(x) ?? ZERO;
  return bills.map((b) => ({
    isDiscounted:
      units(b.discountAmount) !== ZERO || units(b.discountPercent) !== ZERO,
    lines: lines
      .filter((l) => l.parent === b.name)
      .map((l) => ({
        item: String(l.item),
        quantity: units(l.quantity),
        rate: units(l.rate),
        taxRates: details
          .filter((d) => d.parent === l.tax && Number(d.rate))
          .map((d) => String(d.rate)),
        isDiscounted:
          units(l.itemDiscountAmount) !== ZERO ||
          units(l.itemDiscountPercent) !== ZERO,
      })),
  }));
}

/**
 * Why a right bill can be refused: the sum has no debit notes in it, as goods
 * that went back stay on the invoice. One for goods that never were on it looks
 * the same, so a person decides. Bills entered again can go wrong (issue 483).
 */
async function notesNotCounted(
  fyo: Fyo,
  parts: KeyedInvoice[]
): Promise<string> {
  const notes = (await fyo.db.getAllRaw(PI, {
    fields: ['name', 'returnAgainst', 'grandTotal'],
    filters: {
      returnAgainst: ['in', parts.map((p) => p.name)],
      ...{ submitted: true, cancelled: false },
    },
    ...{ orderBy: 'name', order: 'asc' },
  })) as { name: string; returnAgainst: string; grandTotal: string }[];
  if (!notes.length) return '';
  const each = notes
    .map(
      (n) =>
        `${n.name} on ${n.returnAgainst}, ${formatUnits(
          abs(parseUnits(n.grandTotal) ?? ZERO)
        )}`
    )
    .join('; ');
  return ` Pacioli adds the bills without subtracting debit notes (${each}). Goods returned after invoicing still count towards the original invoice total. Did a debit note correct an earlier bill that included goods the supplier never invoiced on this invoice? This new bill may be right even though Pacioli refuses it. Show the Human both totals and the note. Ask how the accountant wants the difference handled. Don't cancel a bill or debit note, or lower this bill's units, to make it fit.`;
}

/** The live bills with the bill's VAT invoice, itself among them. */
async function withItsNumber(doc: Doc): Promise<KeyedInvoice[]> {
  if (
    doc.schemaName !== PI ||
    doc.cancelled ||
    !doc.invoiceSeries ||
    !doc.invoiceNumber
  )
    return [];
  return vatInvoicesInBooks(
    doc.fyo,
    PI,
    String(doc.party),
    String(doc.invoiceSeries),
    String(doc.invoiceNumber)
  );
}

/**
 * Stock items' units on a bill that no goods receipt made from it has, and no
 * debit note took off: those of goods that went back aren't units that never
 * came.
 */
async function unitsToCome(
  fyo: Fyo,
  bill: string
): Promise<{ item: string; units: number }[]> {
  const itemsOf = async (schemaName: string, parents: string[]) =>
    parents.length
      ? ((await fyo.db.getAllRaw(schemaName, {
          fields: ['item', 'quantity'],
          filters: { parent: ['in', parents] },
          orderBy: 'idx',
          order: 'asc',
        })) as { item: string; quantity: number }[])
      : [];
  const live = { submitted: true, cancelled: false };
  const namesOf = async (schemaName: string, filters: QueryFilter) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'returnAgainst'],
        filters: { ...filters, ...live },
      })) as { name: string; returnAgainst: string | null }[]
    ).filter((r) => !r.returnAgainst || 'returnAgainst' in filters);
  const RECEIPT = ModelNameEnum.PurchaseReceipt;
  const receipts = (await namesOf(RECEIPT, { backReference: bill })).map(
    (r) => r.name
  );
  const wentBack = receipts.length
    ? await namesOf(RECEIPT, { returnAgainst: ['in', receipts] })
    : [];
  const notes = await namesOf(PI, { returnAgainst: bill });
  const unitsOn = async (schemaName: string, docs: { name: string }[]) => {
    const units = new Map<string, number>();
    for (const r of await itemsOf(
      schemaName,
      docs.map((d) => d.name)
    ))
      units.set(
        r.item,
        (units.get(r.item) ?? 0) + Math.abs(Number(r.quantity))
      );
    return units;
  };
  const back = await unitsOn('PurchaseReceiptItem', wentBack);
  const credited = await unitsOn('PurchaseInvoiceItem', notes);
  const left = new Map<string, number>();
  for (const r of await itemsOf('PurchaseInvoiceItem', [bill]))
    left.set(r.item, (left.get(r.item) ?? 0) + Number(r.quantity));
  for (const r of await itemsOf('PurchaseReceiptItem', receipts))
    left.set(r.item, (left.get(r.item) ?? 0) - Number(r.quantity));
  const out: { item: string; units: number }[] = [];
  for (const [item, billed] of left) {
    const never = (credited.get(item) ?? 0) - (back.get(item) ?? 0);
    const units = billed - Math.max(0, never);
    if (
      item &&
      units > 0.0000001 &&
      Number(await fyo.getValue(ModelNameEnum.Item, item, 'trackItem'))
    )
      out.push({ item, units: Math.round(units * 1e6) / 1e6 });
  }
  return out;
}

export async function partOfInvoiceNote(
  doc: Doc
): Promise<PartOfInvoiceView | null> {
  const parts = await withItsNumber(doc);
  const rest = restOf(parts);
  if (!areParts(parts) && !rest) return null;
  const series = String(doc.invoiceSeries);
  const number = String(doc.invoiceNumber);
  const currency = String(doc.currency);
  const together = parts.every((p) => p.currency === currency)
    ? formatUnits(sumOf(parts))
    : null;
  const others = parts.map((p) => p.name).filter((n) => n !== doc.name);
  const toCome =
    rest && rest.name === doc.name ? await unitsToCome(doc.fyo, rest.name) : [];
  // Where their amount waits until they come in.
  const waitsOn = String(
    doc.fyo.singles.InventorySettings?.stockReceivedButNotBilled ?? ''
  );
  const isRest = rest
    ? ` ${rest.name} has no goods receipt: it is the rest of the invoice, or the same invoice entered again.`
    : '';
  const coming = toCome.length
    ? ` Not in yet: ${toCome
        .map((x) => `${x.units} of ${x.item}`)
        .join(
          ', '
        )}. Their amount waits on the account ${waitsOn} until they do: receive them from this bill with draft_receipt_from_invoice once it is posted. If they never come, the supplier has to correct the invoice, and the Human asks the accountant about its VAT.`
    : '';
  return {
    party: String(doc.party),
    series,
    number,
    parts: parts.map((p) => p.name),
    together,
    currency,
    ...(rest ? { rest: rest.name } : {}),
    ...(toCome.length ? { toCome, waitsOn } : {}),
    message: `Part of VAT invoice ${series} ${number}, with ${others.join(
      ', '
    )}.${isRest}${
      together ? ` Together ${together} ${currency}, VAT included.` : ''
    } Tell the Human to compare this with the supplier's invoice.${coming}`,
  };
}

/** `{ partOfInvoice }` for an answer, only on a part. */
export async function partOfInvoiceField(
  doc: Doc
): Promise<{ partOfInvoice?: PartOfInvoiceView }> {
  const note = await partOfInvoiceNote(doc);
  return note ? { partOfInvoice: note } : {};
}

/**
 * Issue 465, on a saved draft, in its transaction: all the bills with its VAT
 * invoice against the total printed on it. More is never right: refused. Less
 * can be, with a part still to come: said.
 */
export async function againstPaper(
  doc: Doc,
  paper: string | undefined,
  kept: string,
  /** The draft's total before a change. */
  was?: string
): Promise<{ invoiceStillMisses?: { amount: string; message: string } }> {
  const field = 'partOfInvoiceTotal';
  const parts = await withItsNumber(doc);
  if (parts.length < 2) return {};
  if (!paper) {
    const now = parts.find((p) => p.name === doc.name);
    if (was !== undefined && now && totalOf(now) > (parseUnits(was) ?? ZERO))
      throw fieldError(
        field,
        `is required, as ${String(
          doc.name
        )} would become more and is one part of the invoice ${String(
          doc.invoiceSeries
        )} ${String(
          doc.invoiceNumber
        )}: the total to pay printed on it, VAT included. Read it there or ask the Human for it, never add it up from the bills. ${kept}`
      );
    return {};
  }
  const currency = String(doc.currency);
  const other = parts.find((p) => p.currency !== currency);
  if (other)
    throw fieldError(
      field,
      `${other.name}, another part of this invoice, is in ${String(
        other.currency
      )}, and one invoice has one currency. ${kept}`
    );
  const whole = parseUnits(paper) ?? ZERO;
  const together: Units = sumOf(parts);
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const least = parseUnits(ROUNDING[currency] ?? '0.05') ?? ZERO;
  const rounds = roundingRoom(
    await roundedOf(doc.fyo, parts),
    decimals,
    together > whole ? 'more' : 'less'
  );
  const spare = rounds > least ? rounds : least;
  // Shown rounded down: never as much as what is refused.
  const unit = 10n ** BigInt(SCALE - decimals);
  const names = parts.map((p) => p.name).join(', ');
  if (together > whole + spare)
    throw fieldError(
      field,
      `the bills with this invoice's number (${names}) would come to ${formatUnits(
        together
      )} ${currency} with VAT, more than the ${formatUnits(
        whole
      )} on the invoice. That is ${formatUnits(
        together - whole
      )} more, and rounding on these bills can make only ${formatUnits(
        spare - (spare % unit)
      )} of it. Compare the goods, the prices and the discount with the supplier's invoice, and never change its total to get past this. Goods that aren't on it get no bill with its number.${await notesNotCounted(
        doc.fyo,
        parts
      )} Does this bill have more units than the invoice has left, or is the invoice's discount not on it yet? Then give update_draft_invoice the right units and the discount together with the series, the number, partOfInvoice and partOfInvoiceTotal, in one call. A bill that isn't saved yet: draft it first without the series and the number. Are the goods, units, prices, VAT rates and discount all as on the invoice, and the totals still differ? Then change nothing to make it fit: tell the Human both totals and ask how the accountant wants this bill entered. ${kept}`,
      'BUSINESS_RULE_VIOLATION'
    );
  if (whole <= together + spare) return {};
  const amount = formatUnits(whole - together);
  return {
    invoiceStillMisses: {
      amount,
      message: `The bills with this invoice's number (${names}) come to ${amount} ${currency} less than the invoice, VAT included. Tell the Human what is still missing.`,
    },
  };
}
