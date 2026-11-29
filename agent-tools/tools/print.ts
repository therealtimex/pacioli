/**
 * Printing (#6), the agent side: what a document prints, read-only.
 * `get_print_data` returns the print model (agent-tools/print/printModel.ts),
 * the stored values a PDF of the document shows. The PDF itself comes with
 * the engine.
 */
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { PRINTABLE, printModel } from '../print/printModel';

const input = s.object({
  schemaName: s.enum(PRINTABLE, 'SalesInvoice, PurchaseInvoice or Payment.'),
  name: s.string({ max: 200, description: 'The document name.' }),
});

export const getPrintDataTool: ReadTool = {
  name: 'get_print_data',
  kind: 'read',
  description:
    "What a sales invoice, purchase invoice (credit and debit notes included) or payment prints: its stored values only (lines, taxes, totals at the currency's minor unit; never recomputed), the company's and party's name, tax ID, email, phone and address with its printable lines, and `watermark`: DRAFT for a draft, CANCELLED for a cancelled document, null once submitted. Unknown document NOT_FOUND on name.",
  input,
  async run(ctx, i: InferShape<typeof input.shape>) {
    return printModel(ctx.fyo, i.schemaName, i.name);
  },
};
