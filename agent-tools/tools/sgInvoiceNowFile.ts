/**
 * #120 InvoiceNow 3b-6 (the coordinator's L19): `get_invoicenow_file`, the
 * agent's read tool for one stored InvoiceNow file's exact text, for the
 * agent to hand to the owner. Singapore only; no approval and no record.
 * The work is getInvoiceNowFile in agent-tools/sgInvoiceNow/prepare.ts.
 */
import { getInvoiceNowFile } from '../sgInvoiceNow/prepare';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';

const input = s.object({
  name: s.string({
    min: 1,
    max: 200,
    description:
      'The stored file’s record name, the document’s number and its version, such as INF-SINV-1001-v1: files[].file in prepare_invoicenow_files’s manifest.',
  }),
});
type Args = InferShape<typeof input.shape>;

export const getInvoiceNowFileTool: ReadTool = {
  name: 'get_invoicenow_file',
  kind: 'read',
  input,
  description:
    'Singapore (issue 120, InvoiceNow slice 3b): one InvoiceNow file Pacioli prepared and stored, by its record name (`name`, such as INF-SINV-1001-v1: files[].file in prepare_invoicenow_files’s manifest), read-only. Answer: {name, schemaName, document, documentUuid, version, fileType (Invoice or CreditNote), sha256, size, preparedAt, supersedes (the version it revises, or null), fileName (the name the manifest gives, such as INF-SINV-1001-v1.xml), xml}. `xml` is the stored text exactly, never rebuilt: Buffer.from(xml, "utf8") is the file’s bytes, and their SHA-256 is `sha256`. Hand the file to the owner, under fileName, for their InvoiceNow Access Point; Pacioli sends nothing to IRAS or an Access Point. Refused: an unknown name (NOT_FOUND, details.reason INVOICENOW_FILE_NOT_FOUND); a company outside Singapore (BUSINESS_RULE_VIOLATION, INVOICENOW_NOT_SINGAPORE).',
  run: ({ fyo }, args: Args) => getInvoiceNowFile(fyo, args.name),
};
