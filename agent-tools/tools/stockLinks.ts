/**
 * #19, the agent side of models/inventory/stockLinks.ts: a receipt or a
 * shipment drafted from a posted invoice, and the invoice drafted from a
 * posted receipt or shipment. The core drafts; nothing posts here. The draft
 * goes through the usual approval (request_approval, the Human approves,
 * submit_document).
 *
 * The core's refusals keep their code in `details.linkCode` (NOT_FOUND,
 * NOT_POSTED, NOTHING_TO_TRANSFER, NOTHING_TO_INVOICE, ALREADY_LINKED,
 * LOCATION_REQUIRED, VALIDATION_ERROR).
 *
 * Quantities. The core clamps an invoice's remaining quantity at 0 when a
 * linked receipt or shipment posts more than it, so the tools keep a linked
 * document within the invoice: a second draft from an invoice is refused
 * while one is open, a linked draft changed past the invoice's remaining
 * quantity is refused, and submit checks it again
 * (`assertTransferWithinInvoice`).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { StatedLineTax } from 'models/baseModels/Tax/lineTaxes';
import { withDbTransaction } from 'models/dbTransaction';
import type { ReturnedGoods } from 'models/inventory/stockLinks';
import {
  StockLinkError,
  draftInvoiceFromStockTransfer,
  draftStockTransferFromInvoice,
} from 'models/inventory/stockLinks';
import {
  draftStockReturnForInvoiceReturn,
  latestFirst,
} from 'models/inventory/invoiceReturnStock';
import { goodsBackOf } from 'models/inventory/goodsBack';
import { leftToTransfer } from 'models/inventory/quantities';
import { stockDatesUpdatedAt } from 'models/inventory/stockOrder';
import {
  draftStockReturn,
  lineView,
  waysOut,
} from 'models/inventory/stockReturn';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { ChosenTax } from 'models/baseModels/Tax/counterpartTax';
import { toCalendarDate } from 'utils/dates';
import { AgentToolError, AgentToolErrorCode, validationError } from '../errors';
import {
  PURCHASE_INVOICE,
  conflict,
  loadDoc,
  loadRaw,
  serializeInvoice,
} from '../helpers';
import { INVOICE_OF, TRANSFER_OF, linkedTo } from '../stockLinkView';
import { lineTaxesSpec, lineTaxIssues, viaLineTaxes } from '../lineTaxes';
import { microGroupOnDeducts } from '../micro';
import { dateToISO } from '../money';
import { staysNote } from '../goodsBackNote';
import { otherGoodsBack } from '../otherGoodsBack';
import { InferShape, s, writeFields } from '../spec';
import { outflowRefusal, quantityRefusal } from '../outflowsPostable';
import { dateNoteOf } from '../datedAsInvoice';
import { chosenIn, withNotes } from '../taxChosen';
import { countsAsExempt } from '../taxExemption';
import {
  assertSaleInCut,
  deliveredOnInput,
  deliveredOnIssues,
  deliveredOnSaid,
  vatCutShipped,
} from '../vatCut';
import { withControlFindings } from '../controls/findings';
import { maybeInvoiced, maybeShipped } from '../maybeTwice';
import { WriteTool } from '../types';
import { undoesNote } from '../undoesRejected';
import {
  assertVatInvoiceOnce,
  partOfInvoiceInput,
  vatInvoiceInput,
  vatInvoiceIssues,
} from './invoices';
import { PURCHASE_RECEIPT, serializeStockDocument } from './stock';

const LINK_CODES: Record<string, AgentToolErrorCode> = {
  NOT_FOUND: 'NOT_FOUND',
  NOT_POSTED: 'CONFLICT',
  ALREADY_LINKED: 'CONFLICT',
  NOTHING_TO_TRANSFER: 'BUSINESS_RULE_VIOLATION',
  NOTHING_TO_INVOICE: 'BUSINESS_RULE_VIOLATION',
  LOCATION_REQUIRED: 'VALIDATION_ERROR',
  VALIDATION_ERROR: 'BUSINESS_RULE_VIOLATION',
  // #61 part 2: a note's goods return.
  ALREADY_RETURNED: 'CONFLICT',
  NOTHING_TO_RETURN: 'BUSINESS_RULE_VIOLATION',
  // Issue 364: goods that go back before they are billed.
  BILLED: 'BUSINESS_RULE_VIOLATION',
  TOO_MANY: 'BUSINESS_RULE_VIOLATION',
  NOT_THERE: 'BUSINESS_RULE_VIOLATION',
  SERIAL_NUMBERS: 'BUSINESS_RULE_VIOLATION',
  CORRECTED_ALREADY: 'BUSINESS_RULE_VIOLATION',
  INVOICE_SENT: 'BUSINESS_RULE_VIOLATION',
  NOT_ON_IT: 'VALIDATION_ERROR',
  WHICH_LINE: 'VALIDATION_ERROR',
  DATE: 'VALIDATION_ERROR',
  ASK_IF_CORRECTED: 'VALIDATION_ERROR',
  ASK_IF_INVOICED: 'VALIDATION_ERROR',
};

/** The core's StockLinkError as the agent sees it; its code kept. */
function linkToolError(error: StockLinkError, sourceField: string) {
  const { field: own, ...more } = error.details ?? {};
  const field =
    typeof own === 'string'
      ? own
      : error.code === 'LOCATION_REQUIRED' ||
        (error.code === 'NOT_FOUND' && /^Location /.test(error.message))
      ? 'location'
      : sourceField;
  return new AgentToolError(
    LINK_CODES[error.code] ?? 'BUSINESS_RULE_VIOLATION',
    `${field}: ${error.message}`,
    {
      field,
      linkCode: error.code,
      ...more,
      issues: [{ field, message: error.message }],
    }
  );
}

async function viaCore<T>(fn: () => Promise<T>, field: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof StockLinkError) throw linkToolError(error, field);
    throw error;
  }
}

const fromInvoiceInput = (what: string, invoiceLabel: string) =>
  s.object({
    ...writeFields,
    invoice: s.string({
      max: 200,
      description: `The posted ${invoiceLabel}, e.g. "${
        what === 'receipt' ? 'PINV-1001' : 'SINV-1001'
      }".`,
    }),
    date: s.optional(
      s.date(`The ${what}'s date, YYYY-MM-DD. Default: the invoice's date; then \`dateNote\` says so. Ask the Human on which day the goods ${
        what === 'receipt' ? 'came in' : 'leave or left'
      }.`)
    ),
    location: s.optional(
      s.string({
        max: 140,
        description:
          "Every line's location. Default: the invoice's automatic-transfer location, else Inventory Settings' default location.",
      })
    ),
  });

function fromInvoiceTool(invoiceType: 'SalesInvoice' | 'PurchaseInvoice') {
  const receipt = invoiceType === PURCHASE_INVOICE;
  const transferType = TRANSFER_OF[invoiceType];
  const input = fromInvoiceInput(
    receipt ? 'receipt' : 'shipment',
    receipt ? 'purchase invoice' : 'sales invoice'
  );
  const tool: WriteTool = {
    name: receipt
      ? 'draft_receipt_from_invoice'
      : 'draft_shipment_from_invoice',
    kind: 'write',
    description: `#19: draft a ${
      receipt ? 'purchase receipt' : 'shipment'
    } for what a posted ${receipt ? 'purchase' : 'sales'} invoice has not ${
      receipt ? 'received' : 'shipped'
    } yet, linked to it (backReference). It posts nothing: request_approval, the approver approves, then submit_document. Change it with update_draft_stock_document (not past the invoice's remaining quantity). Refused while another draft from the invoice is open (CONFLICT). Without \`date\` it takes the invoice's, and \`dateNote\` says so: do as it says before request_approval${
      receipt ? '' : ", and the approval page shows it too (`datedAsInvoice`)"
    }. The core's refusals keep their code in details.linkCode: NOT_FOUND, NOT_POSTED, NOTHING_TO_TRANSFER, LOCATION_REQUIRED, VALIDATION_ERROR (a return).${
      receipt
        ? ''
        : ' Issue 405: `maybeShipped` ({ count, shipments }) names posted shipments to the same customer with the same item, from 31 days before the invoice on, or of its order, with units that no other invoice has: one may have been these goods already. Give the Human the `words` of each and wait for the answer before request_approval; if it was, discard_draft. If only some of them were, lower the quantity on the draft instead (update_draft_stock_document). The approval shows them too (`maybeTwice`).'
    }`,
    input,
    async run(ctx, raw: InferShape<typeof input.shape>, call) {
      const { fyo } = ctx;
      if (
        call.reference &&
        (await loadRaw(fyo, transferType, call.reference.name))
      ) {
        const doc = await loadDoc(
          fyo,
          transferType,
          call.reference.name,
          'idempotencyKey'
        );
        return {
          result: await fromInvoiceResult(fyo, doc, !raw.date),
          reference: call.reference,
        };
      }
      // An open draft from the invoice refuses a second, unless nothing is
      // left to transfer (the core then says NOTHING_TO_TRANSFER).
      const invoiceRow = await loadRaw(fyo, invoiceType, raw.invoice);
      const left = leftToTransfer(invoiceRow ?? {}) > 0;
      const open = left
        ? (await linkedTo(fyo, transferType, raw.invoice)).filter(
            (d) => d.status === 'Draft'
          )
        : [];
      if (open.length) {
        throw conflict(
          `${raw.invoice} already has a draft ${
            receipt ? 'receipt' : 'shipment'
          }: ${open
            .map((d) => d.name)
            .join(
              ', '
            )}. Post, change or discard it; two would post more than the invoice.`,
          { field: 'invoice', drafts: open }
        );
      }
      const saved = await withDbTransaction(fyo, async () => {
        const drafted = await viaCore(
          () =>
            draftStockTransferFromInvoice(fyo, {
              invoiceType,
              invoice: raw.invoice,
              date: raw.date,
              location: raw.location,
            }),
          'invoice'
        );
        await call.attach(drafted.schemaName, drafted.name);
        return loadDoc(fyo, drafted.schemaName, drafted.name, 'idempotencyKey');
      });
      return {
        result: await fromInvoiceResult(fyo, saved, !raw.date),
        reference: { schemaName: transferType, name: saved.name as string },
      };
    },
  };
  return tool;
}

async function fromInvoiceResult(fyo: Fyo, doc: Doc, noDate: boolean) {
  // Issue 405: goods that were shipped on their own already.
  const maybe =
    doc.schemaName === PURCHASE_RECEIPT
      ? null
      : await maybeShipped(doc);
  const made = await serializeStockDocument(fyo, doc);
  // Task small75: nobody said that it is this day.
  const dateNote =
    noDate && made.date
      ? dateNoteOf(made.date, doc.schemaName === PURCHASE_RECEIPT)
      : null;
  return {
    ...made,
    ...(dateNote ? { dateNote } : {}),
    ...(maybe ? { maybeShipped: maybe } : {}),
    next: `${
      dateNote ? 'ask the Human the day (dateNote), then ' : ''
    }request_approval { schemaName, name }, then submit_document once approved`,
  };
}

const fromTransferInput = (what: 'receipt' | 'shipment') =>
  s.object({
    ...writeFields,
    [what]: s.string({
      max: 200,
      description: `The posted ${
        what === 'receipt' ? 'purchase receipt' : 'shipment'
      }, e.g. "${what === 'receipt' ? 'PREC-1001' : 'SHPM-1001'}".`,
    }),
    date: s.optional(
      s.date(
        `The invoice's date, YYYY-MM-DD. Default: the ${what}'s date${
          what === 'receipt' ? ', or invoiceDate when that is later' : ''
        }. The lines keep the ${what}'s rates.`
      )
    ),
    lineTaxes: lineTaxesSpec(
      `the ${what}'s lines with an item and a quantity, in order`,
      "takes its order line's tax, else the item's, for this side"
    ),
    ...(what === 'shipment'
      ? deliveredOnInput
      : {
          ...vatInvoiceInput,
          ...partOfInvoiceInput,
          invoiceDate: s.optional(
            s.date(
              "Issue 340, a company in Vietnam: the date printed on the supplier's invoice, YYYY-MM-DD, never a guess: leave it out and ask when you don't have it. It decides whether the VAT is deducted and whether 8% still applies. The return the VAT is in goes by the bill's own `date`, which without one is the later of this date and the receipt's. The approval shows and signs it. Default: the bill's date."
            )
          ),
        }),
  });

/** The items of the invoice's lines, as StockTransfer.getInvoice takes them. */
const invoicedItems = (transfer: Doc) =>
  ((transfer.items as Doc[] | undefined) ?? [])
    .filter((r) => r.item && r.quantity)
    .map((r) => String(r.item));

function fromTransferTool(transferType: 'Shipment' | 'PurchaseReceipt') {
  const receipt = transferType === PURCHASE_RECEIPT;
  const field = receipt ? 'receipt' : 'shipment';
  const invoiceType = INVOICE_OF[transferType];
  const input = fromTransferInput(field);
  const tool: WriteTool = {
    name: receipt
      ? 'draft_invoice_from_receipt'
      : 'draft_invoice_from_shipment',
    kind: 'write',
    description: `#19: draft the ${
      receipt ? 'purchase' : 'sales'
    } invoice for a posted ${
      receipt ? 'purchase receipt' : 'shipment'
    } that was not made from an invoice: its lines (item, unit, quantity, rate, batch), linked to it (backReference), posting to the party's default account. It posts nothing: request_approval, the approver approves, then submit_document. The core's refusals keep their code in details.linkCode: NOT_FOUND, NOT_POSTED, ALREADY_LINKED (made from an invoice, or one exists${
      receipt
        ? "; the message says when some of it can or can't be billed again"
        : ''
    }), NOTHING_TO_INVOICE, VALIDATION_ERROR (a return, or the party has no default account). Issues 256 and 261: goods that came from an order take its line's tax, not the item's. An item has one tax template, and in Vietnam and Singapore a template is for sales or for purchases; a tax for ${
      receipt ? 'sales' : 'purchases'
    } is replaced by the one ${
      receipt ? 'purchase' : 'sales'
    } template of the same rate and kind. An order's 8% that had ended for these goods gives way to the item's tax. Whatever Pacioli chose is in taxChosen (tell the Human; the approver sees it too). When none or several fit, it is refused with details.reason LINE_TAX_NEEDED and, per line, why and what fits: ${
      receipt
        ? "look at the supplier's invoice"
        : 'check which tax the sale takes'
    }, then call again with lineTaxes. The item is never changed.${
      receipt
        ? " Issue 346, Vietnam: when the supplier bills one delivery in parts, call this again for the same receipt with the next bill's own series and number: the draft has the units that no bill is for yet; when the bill is for fewer, correct the quantity with update_draft_invoice. Issue 343, Vietnam: when the supplier bills units again that a posted debit note took off, call this for the same receipt with the new bill's own series and number: the draft has those units, and any never billed, at the receipt's price; correct the quantity when the bill is for fewer; `billedAgain` names the receipt, the units and the notes (tell the Human). `notBilled`: items left out, and why. At another price, the goods keep the old one and the difference stays on goods received, not yet invoiced: tell the Human that the accountant puts it right. Issue 340, Vietnam: give the supplier's VAT invoice with it, `invoiceSeries`, `invoiceNumber` and `invoiceDate`, as printed: without them the same invoice can be entered again from a list, a claim or by hand. One that is in the books already is refused as CONFLICT, saying what to do. `controlFindings` when the bill looks like another: tell the Human."
        : ' Issue 321, Vietnam: `vatOnDirectSale` (this company pays VAT as a percentage of revenue, and the draft adds VAT): tell the Human its message, act on its `steps` before request_approval, and change an item only when the owner agrees. Issue 405: `maybeInvoiced` ({ count, invoices }) names posted invoices of the same customer with the same item, from 31 days before the shipment on, or of its order, with units that no other shipment has: one may be for these goods already. Give the Human the `words` of each and wait for the answer before request_approval; if it is, discard_draft. If only some of them were, lower the quantity on the draft instead (update_draft_invoice).'
    }`,
    input,
    async run(ctx, args: Record<string, unknown>, call) {
      const { fyo } = ctx;
      const raw = args as Record<string, string | undefined>;
      const lineTaxes = (args.lineTaxes as StatedLineTax[] | undefined) ?? [];
      const source = raw[field] as string;
      if (
        call.reference &&
        (await loadRaw(fyo, invoiceType, call.reference.name))
      ) {
        const doc = await loadDoc(
          fyo,
          invoiceType,
          call.reference.name,
          'idempotencyKey'
        );
        return {
          // Saved with the draft: not worked out again, since the item or the
          // order may have changed since.
          result: await fromTransferResult(
            fyo,
            doc,
            chosenIn(call.checkpointed),
            lineTaxes,
            raw.deliveredOn
          ),
          reference: call.reference,
        };
      }
      // A receipt or shipment that isn't there is the core's to refuse.
      if (lineTaxes.length && (await loadRaw(fyo, transferType, source))) {
        const transfer = await loadDoc(fyo, transferType, source, field);
        const transferDate =
          toCalendarDate(transfer.date as Date | string) ?? '';
        const issues = await lineTaxIssues(
          fyo,
          invoicedItems(transfer),
          lineTaxes,
          {
            schemaName: invoiceType,
            date: raw.date ?? transferDate,
            party: transfer.party as string,
            ...(receipt
              ? {}
              : {
                  shipmentDate: transferDate,
                  isExemptSale: await countsAsExempt(
                    fyo,
                    transfer.party as string
                  ),
                }),
          }
        );
        if (issues.length) throw validationError(issues);
      }
      const { deliveredOn } = raw;
      const dayIssues = await deliveredOnIssues(fyo, {
        schemaName: invoiceType,
        date: raw.date,
        deliveredOn,
      });
      if (dayIssues.length) throw validationError(dayIssues);
      const vatInvoice = receipt
        ? await vatInvoiceOf(fyo, source, raw, args.partOfInvoice === true)
        : undefined;
      let chosen: ChosenTax[] = [];
      let notBilled: string[] | undefined;
      let returned: ReturnedGoods[] | undefined;
      const saved = await withDbTransaction(fyo, async () => {
        const drafted = await viaLineTaxes(
          () =>
            viaCore(
              () =>
                draftInvoiceFromStockTransfer(fyo, {
                  transferType,
                  transfer: source,
                  date: raw.date,
                  lineTaxes,
                  deliveredOn,
                  vatInvoice,
                  microDeductsVat: (date) => microGroupOnDeducts(fyo, date),
                }),
              field
            ),
          lineTaxes
        );
        chosen = drafted.taxChosen;
        notBilled = drafted.notBilled;
        returned = drafted.returned;
        await call.attach(drafted.schemaName, drafted.name);
        if (chosen.length) await call.checkpoint({ taxChosen: chosen });
        const doc = await loadDoc(
          fyo,
          drafted.schemaName,
          drafted.name,
          'idempotencyKey'
        );
        await assertSaleInCut(doc, { field: () => 'lineTaxes', deliveredOn });
        return doc;
      });
      const name = saved.name as string;
      return {
        result: {
          ...(await fromTransferResult(
            fyo,
            saved,
            chosen,
            lineTaxes,
            deliveredOn
          )),
          ...(notBilled ? { notBilled } : {}),
          ...(returned ? { returned } : {}),
          // Issue 340: as a typed bill's (237): a warning, never a refusal.
          ...(await withControlFindings(fyo, {
            schemaName: invoiceType,
            name,
          })),
        },
        reference: { schemaName: invoiceType, name },
      };
    },
  };
  return tool;
}

async function fromTransferResult(
  fyo: Fyo,
  doc: Doc,
  chosen: ChosenTax[],
  lineTaxes: readonly StatedLineTax[],
  deliveredOn?: string
) {
  // Issue 405: an invoice of its own may be for the same goods already.
  const maybe =
    doc.schemaName === PURCHASE_INVOICE
      ? null
      : await maybeInvoiced(doc);
  return {
    ...(await serializeInvoice(fyo, doc)),
    ...(maybe ? { maybeInvoiced: maybe } : {}),
    ...(await deliveredOnSaid(doc, deliveredOn)),
    ...(chosen.length ? { taxChosen: withNotes(doc.schemaName, chosen) } : {}),
    // Issue 258: goods that left at 8 %, taking the usual rate now.
    ...(await vatCutShipped(doc, lineTaxes)),
    ...datedBeforeInvoice(doc),
    next: `${
      doc.fieldMap.invoiceSeries &&
      doc.schemaName === PURCHASE_INVOICE &&
      !doc.invoiceNumber
        ? ASK_VAT_INVOICE
        : ''
    }request_approval { schemaName, name }, then submit_document once approved`,
  };
}

/** Issue 340: a bill dated before the supplier's invoice was made. */
function datedBeforeInvoice(doc: Doc): { dateNote?: string } {
  if (doc.schemaName !== PURCHASE_INVOICE || !doc.invoiceDate) return {};
  const own = dateToISO(doc.date) ?? '';
  const printed = dateToISO(doc.invoiceDate) ?? '';
  return own < printed && own.slice(0, 7) !== printed.slice(0, 7)
    ? {
        dateNote: `The bill is dated ${own}, before the supplier's invoice (${printed}). If the company deducts VAT and the two dates are in different VAT periods, the VAT is deducted a period too early. Tell the Human, and unless there is a reason, date the bill ${printed} with update_draft_invoice.`,
      }
    : {};
}

/** Issue 340: without them, the same invoice can be entered a second time. */
const ASK_VAT_INVOICE =
  "This bill has no VAT invoice series and number, so Pacioli can't tell when the same invoice comes in again. Look on the supplier's invoice or ask the Human for them (never take them from a list's row because its total fits), and add them with update_draft_invoice; a supplier who gave no VAT invoice has none. Then ";

/** Issue 340: the supplier's VAT invoice for a receipt's bill, not in the books yet. */
async function vatInvoiceOf(
  fyo: Fyo,
  receipt: string,
  raw: Record<string, string | undefined>,
  part: boolean
) {
  const given = {
    invoiceSeries: raw.invoiceSeries,
    invoiceNumber: raw.invoiceNumber,
  };
  const issues = vatInvoiceIssues(fyo, PURCHASE_INVOICE, given);
  if (raw.invoiceDate && !fyo.getField(PURCHASE_INVOICE, 'invoiceDate'))
    issues.push({
      field: 'invoiceDate',
      message:
        "is the date on a supplier's VAT invoice, for a company in Vietnam. Leave it out",
    });
  if (issues.length) throw validationError(issues);
  const { invoiceSeries: series, invoiceNumber: number } = given;
  // A receipt that isn't there is the core's to refuse.
  const row = await loadRaw(fyo, PURCHASE_RECEIPT, receipt);
  const others =
    row && series && number
      ? await assertVatInvoiceOnce(
          fyo,
          PURCHASE_INVOICE,
          String(row.party),
          series,
          number,
          { receipt, part, date: raw.invoiceDate }
        )
      : {};
  return { series, number, date: raw.invoiceDate ?? others.date };
}

/* ------------------------------------------------------------------ */
/* #61 part 2: a credit or debit note's goods return                   */
/* ------------------------------------------------------------------ */

const noteReturnInput = s.object({
  ...writeFields,
  invoiceType: s.enum(
    ['SalesInvoice', 'PurchaseInvoice'] as const,
    'SalesInvoice for a credit note (its goods come back on Shipment returns), PurchaseInvoice for a debit note (PurchaseReceipt returns).'
  ),
  note: s.string({
    max: 200,
    description:
      'The posted credit or debit note (create_draft_credit_note, then posted), e.g. "SINV-1010".',
  }),
  date: s.optional(
    s.date("The returns' date, YYYY-MM-DD. Default: the note's date.")
  ),
});

/** The note's draft returns, as the tools show stock documents. */
async function noteReturnsOf(
  fyo: Fyo,
  transferType: string,
  names: { name: string; returnAgainst: string }[]
) {
  const out = [];
  for (const d of names) {
    const doc = await loadDoc(fyo, transferType, d.name, 'note');
    out.push(await serializeStockDocument(fyo, doc));
  }
  return out;
}

const NOTE_RETURN_NEXT =
  'request_approval for each return (or request_batch_approval for them all), then submit_document once approved';
const NOTE_RETURN_RESUMED_NEXT =
  "This call was resumed after an interruption: notReturned and warnings (OTHER_RETURNS) from its first run aren't repeated (null, not empty). Before asking approval, check the note's lines against these drafts and get_stock_ledger, and look for other returns of the same shipments or receipts; tell the Human what doesn't go back. Then request_approval for each return (or request_batch_approval for them all), then submit_document once approved";

export const draftStockReturnForNote: WriteTool = {
  name: 'draft_stock_return_for_note',
  kind: 'write',
  description:
    "#61: after a credit or debit note for stocked goods is posted, draft its goods return: one DRAFT return per shipment (or receipt) that delivered the returned invoice, the latest first, each against its source (returnAgainst) and at its cost (a customer return comes back at its shipment's cost, a purchase return goes out at its receipt's rate, issue 415: where the goods came in at several prices, that of the line the note is for). Each is capped at what its source delivered less earlier returns, drafts included. Returns `drafts` (each as a stock document, `returnAgainst` and `isReturn`), `notReturned` (what can't go back, each with its message: a line invoiced and never delivered, a part beyond what was delivered, units the supplier billed again since, an item with serial numbers) and `warnings` (OTHER_RETURNS: returns made against those sources by hand, from no note; if one was for this note's goods, the two take them back twice, and only the Human can tell before approving; AMOUNT_STAYS, issue 380: what stays off after a return entered once others of the goods were sold). A call resumed after an interruption (resumed: true) gives its drafts, latest first, with notReturned and warnings null: not repeated, so check the note against get_stock_ledger and other returns of its sources before approving. It posts nothing: request_approval (or request_batch_approval), the approver approves, then submit_document. Refused, with nothing drafted (the core's code in details.linkCode): NOT_FOUND; NOT_POSTED (the note is a draft or cancelled: CONFLICT); ALREADY_RETURNED (its goods are drafted or returned already: CONFLICT); NOTHING_TO_RETURN (no stocked lines, or nothing delivered to return: BUSINESS_RULE_VIOLATION); VALIDATION_ERROR (an invoice that returns none: BUSINESS_RULE_VIOLATION).",
  input: noteReturnInput,
  async run(ctx, raw: InferShape<typeof noteReturnInput.shape>, call) {
    const { fyo } = ctx;
    const transferType = TRANSFER_OF[raw.invoiceType];
    // A call resumed after a crash: the drafts were made with its first
    // one attached; they are the returns whose backReference is the note.
    if (
      call.reference &&
      (await loadRaw(fyo, transferType, call.reference.name))
    ) {
      const made = (
        (await fyo.db.getAllRaw(transferType, {
          fields: ['name', 'returnAgainst'],
          filters: { backReference: raw.note, cancelled: false },
        })) as { name: string; returnAgainst: string }[]
      ).filter((r) => r.returnAgainst);
      // verifier-2 r85 note 1 (lead r105): latest source first, as the core
      // ordered them (its date, then as entered, then name).
      const sources = new Map<string, { date: string; created: string }>();
      for (const r of made) {
        const src = await loadRaw(fyo, transferType, r.returnAgainst);
        // As ISO text (a raw read may give a Date, whose String() starts
        // with the weekday and doesn't sort).
        const iso = (v: unknown) =>
          v instanceof Date ? v.toISOString() : String(v ?? '');
        sources.set(r.returnAgainst, {
          date: iso(src?.date),
          created: iso(src?.created),
        });
      }
      const order = latestFirst(
        [...sources].map(([name, s]) => ({ name, ...s })),
        await stockDatesUpdatedAt(fyo)
      ).map((s) => s.name);
      made.sort(
        (a, b) =>
          order.indexOf(a.returnAgainst) - order.indexOf(b.returnAgainst)
      );
      return {
        result: {
          note: raw.note,
          drafts: await noteReturnsOf(fyo, transferType, made),
          // Not known on a resumed call (the first run's answer was lost,
          // and the core can't recompute them without drafting): null,
          // never [], so "nothing" isn't read into it.
          notReturned: null,
          warnings: null,
          resumed: true,
          next: NOTE_RETURN_RESUMED_NEXT,
        },
        reference: call.reference,
      };
    }
    const out = await viaCore(
      () =>
        withDbTransaction(fyo, async () => {
          const r = await draftStockReturnForInvoiceReturn(fyo, {
            invoiceType: raw.invoiceType,
            creditNote: raw.note,
            date: raw.date,
          });
          if (r.drafts[0])
            await call.attach(r.drafts[0].schemaName, r.drafts[0].name);
          return r;
        }),
      'note'
    );
    const stays = [];
    for (const d of out.drafts)
      stays.push(
        ...(await worthStays(await loadDoc(fyo, transferType, d.name, 'note')))
      );
    return {
      result: {
        note: raw.note,
        drafts: await noteReturnsOf(fyo, transferType, out.drafts),
        notReturned: out.notReturned,
        warnings: [...out.warnings, ...stays],
        next: NOTE_RETURN_NEXT,
      },
      ...(out.drafts[0]
        ? {
            reference: {
              schemaName: out.drafts[0].schemaName,
              name: out.drafts[0].name,
            },
          }
        : {}),
    };
  },
};

/* ------------------------------------------------------------------ */
/* Issue 364: goods that go back before they are billed               */
/* ------------------------------------------------------------------ */

const stockReturnInput = s.object({
  ...writeFields,
  against: s.object({
    schemaName: s.enum(
      ['PurchaseReceipt', 'Shipment'] as const,
      'PurchaseReceipt: goods go back to the supplier. Shipment: a customer brings goods back.'
    ),
    name: s.string({
      max: 200,
      description: 'The posted receipt or shipment, e.g. "PREC-1001".',
    }),
  }),
  lines: s.array(
    s.object({
      line: s.optional(
        s.string({
          max: 200,
          description:
            "The receipt's or shipment's line, as `details.lines[].line` of a refusal or `returned.lines[].line` of its document names it. Needed when the item is on several lines with different prices, places or batches.",
        })
      ),
      item: s.optional(
        s.string({ max: 200, description: 'The item, when no line is named.' })
      ),
      batch: s.optional(s.string({ max: 200 })),
      quantity: s.quantity('How many went back, in the stock unit.'),
    }),
    { min: 1, max: 200 }
  ),
  date: s.optional(
    s.date('The day the return posts on, YYYY-MM-DD. Default: today.')
  ),
  wentBackOn: s.optional(
    s.date(
      'The day the goods really went back, when `date` is a later one (its month is closed, or a bill was posted since). It is written on the return.'
    )
  ),
  note: s.optional(
    s.string({
      max: 1000,
      description: "Why they went back, in the owner's language.",
    })
  ),
  stockCorrected: s.optional(
    s.boolean(
      "The Human's answer when the call was refused with ASK_IF_CORRECTED: whether the stock was corrected for these goods already, by an entry or a stock count. Never your guess."
    )
  ),
  invoiceSent: s.optional(
    s.boolean(
      'Vietnam, a Shipment: the Human\'s answer to "Has an e-invoice for this delivery been sent already?", also one that isn\'t in Pacioli. Ask it first; never guess.'
    )
  ),
});

const STOCK_RETURN_NEXT =
  'request_approval { schemaName, name }, then submit_document once approved. The bill or invoice made from it afterwards offers the goods kept';

function assertNoInvoiceSent(
  fyo: Fyo,
  against: { schemaName: string; name: string },
  sent: boolean | undefined
): void {
  if (against.schemaName !== 'Shipment' || !isVietnamCompany(fyo)) return;
  if (sent === false) return;
  throw new StockLinkError(
    sent ? 'INVOICE_SENT' : 'ASK_IF_INVOICED',
    sent
      ? `An e-invoice for ${against.name} was sent, so its goods are billed. Enter that invoice as it was sent (draft_invoice_from_shipment), then the credit note (create_draft_credit_note), then the goods with draft_stock_return_for_note. The seller corrects the e-invoice, unless both agreed that the buyer issues one. Nothing was drafted`
      : `Ask the Human first: "Has an e-invoice for this delivery (${against.name}) been sent already?", then call again with invoiceSent. Nothing was drafted`,
    { field: 'invoiceSent' }
  );
}

export const draftStockReturnTool: WriteTool = {
  name: 'draft_stock_return',
  kind: 'write',
  description:
    "Issue 364: draft the return of goods that go back BEFORE they are billed: to a supplier, against its posted purchase receipt, or from a customer, against its posted shipment. One DRAFT (returnAgainst, isReturn), as draft_stock_return_for_note makes for goods that are billed; it posts nothing: request_approval, the approver approves, then submit_document. Goods go back at the price of their own line; a customer's at what the shipment took out. The result shows `posting`, `left` per line after it, and `warnings`: DRAFT_BILL (a bill for these goods is a draft: look at its quantities), EARLIER_YEAR (tell the Human to ask the accountant before it is approved), NOTE_LATER (what to do if more of these goods go back later with a debit note), NOTE_WAITS (a debit note for goods at another price waits for its goods, or is drafted: ask the Human the message's question before you ask approval). Refused with details.linkCode: BILLED or TOO_MANY (for goods that are billed: the debit or credit note first, then draft_stock_return_for_note; `most` can go back now), WHICH_LINE (several prices, places or batches: `lines` has them; ask the Human which goods went back, never guess, and name the `line`), NOT_THERE (sold, used or moved since: the message has the two ways out, both for the Human or the accountant to choose), ASK_IF_CORRECTED and ASK_IF_INVOICED (a question for the Human first), DATE (before the receipt, in closed books, or before a posted bill or goods return of the same receipt when the goods came in at several prices or a bill has VAT in their cost or a discount: the message has the day to give, and wentBackOn keeps the real one), NOT_ON_IT (the item or line isn't on it), CORRECTED_ALREADY and INVOICE_SENT (after those answers), SERIAL_NUMBERS. Don't use it for goods the supplier or you billed already, or to correct a wrong receipt nobody billed: cancel that one. Issue 389: if a person rejected cancelling the document that this takes back, only a person can approve it: `undoes` in the answer says so ([{ schemaName, name, rejected, at, by, reason, words }]: the document, and the request that was rejected); tell the Human first.",
  input: stockReturnInput,
  async run(ctx, raw: InferShape<typeof stockReturnInput.shape>, call) {
    const { fyo } = ctx;
    const { schemaName, name } = raw.against;
    if (
      call.reference &&
      (await loadRaw(fyo, schemaName, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        schemaName,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: {
          ...(await serializeStockDocument(fyo, doc)),
          left: await leftAgainst(fyo, schemaName, name),
          // The first run's answer was lost: not known, never "none".
          warnings: null,
          resumed: true,
          next: STOCK_RETURN_NEXT,
        },
        reference: call.reference,
      };
    }
    const issues = raw.lines.flatMap((l, i) =>
      l.line || l.item
        ? []
        : [{ field: `lines[${i}]`, message: 'name a line or an item' }]
    );
    if (issues.length) throw validationError(issues);
    const { drafted, saved } = await viaCore(async () => {
      assertNoInvoiceSent(fyo, raw.against, raw.invoiceSent);
      return withDbTransaction(fyo, async () => {
        const made = await draftStockReturn(fyo, {
          transferType: schemaName,
          transfer: name,
          lines: raw.lines,
          date: raw.date,
          wentBackOn: raw.wentBackOn,
          note: raw.note,
          isCorrected: raw.stockCorrected,
        });
        const doc = await loadDoc(
          fyo,
          made.schemaName,
          made.name,
          'idempotencyKey'
        );
        const refusal =
          (await outflowRefusal(doc)) ?? (await quantityRefusal(doc));
        if (refusal)
          throw new StockLinkError(
            'NOT_THERE',
            `it couldn't post: ${refusal} ${
              schemaName === PURCHASE_RECEIPT ? waysOut(fyo, name) : ''
            }`.trim(),
            { field: 'lines' }
          );
        await call.attach(made.schemaName, made.name);
        return { drafted: made, saved: doc };
      });
    }, 'against.name');
    return {
      result: {
        ...(await serializeStockDocument(fyo, saved)),
        left: drafted.left,
        warnings: [
          ...drafted.notes,
          ...(await noteWaits(saved)),
          ...(await worthStays(saved)),
        ],
        ...(await undoesNote(fyo, saved)),
        next: STOCK_RETURN_NEXT,
      },
      reference: { schemaName, name: drafted.name },
    };
  },
};

/** Issue 380: what stays off after a goods return entered late. */
async function worthStays(saved: Doc) {
  const { stays, unsure } = await staysNote(saved);
  const amounts = stays.map(({ words, ...its }) => ({
    code: 'AMOUNT_STAYS' as const,
    name: String(saved.name),
    ...its,
    message: `Tell the Human: ${
      words.en
    } If the goods did go back, this return can be approved. Its approval page says the same.${
      its.kind === 'untilSold'
        ? ''
        : " What puts it right is for the accountant to enter: don't draft it yourself unless the Human asks you to, and then each through its own approval."
    }`,
  }));
  if (!unsure) return amounts;
  const message = `First ask the Human which place the goods left from. If it isn't the one on this return, discard the draft and enter it again with the right one. If it is, tell the Human: ${unsure.en} Then this return can be approved. Its approval page says the same.`;
  return [
    ...amounts,
    { code: 'PLACES_UNSURE' as const, name: String(saved.name), message },
  ];
}

/** Issue 379: a debit note for goods at another price waits for its goods. */
async function noteWaits(saved: Doc) {
  const other = await otherGoodsBack(saved);
  if (!other) return [];
  const { drafts } = other;
  const posted = other.names.filter((x) => !drafts.includes(x)).join(', ');
  const notYet = drafts.join(', ');
  const message = `Ask the Human: ${other.words.en}\nFor you: ${[
    posted &&
      `if they are the same goods, discard this draft, and give the goods return of ${posted} the date of this draft, the day they went back.`,
    notYet &&
      `${notYet}: not posted yet. If they are the same goods, discard this draft and keep its date: once the debit note is approved and posted, draft its goods return (draft_stock_return_for_note) with that date, and the rest, if more went back, again as it went back. If the supplier's paper has this return's price, the debit note is the wrong one: discard it and draft it again for the bill's line at that price (lines: [{ item, line, quantity }]); then this return can be approved. If the bill has no line at that price, the accountant decides. If a request holds the one to discard, discard_draft says how to free it.`,
  ]
    .filter(Boolean)
    .join(' ')}`;
  return [
    {
      code: 'NOTE_WAITS' as const,
      notes: other.names,
      ...(drafts.length ? { drafts } : {}),
      message,
    },
  ];
}

async function leftAgainst(
  fyo: Fyo,
  schemaName: 'PurchaseReceipt' | 'Shipment',
  name: string
) {
  const { lines } = await goodsBackOf(fyo, schemaName, { name, date: '' });
  return lines.map((l) => lineView(fyo, l));
}

export const draftReceiptFromInvoice = fromInvoiceTool('PurchaseInvoice');
export const draftShipmentFromInvoice = fromInvoiceTool('SalesInvoice');
export const draftInvoiceFromReceipt = fromTransferTool('PurchaseReceipt');
export const draftInvoiceFromShipment = fromTransferTool('Shipment');
