import { SalesInvoice as BaseSalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import { assertExportPostable } from './exports';

/**
 * Pacioli (#52): an Indian company's sales invoice. An export
 * (`gstExport` WPAY / WOPAY) is checked at submit, before anything else
 * the submit does (models/regionalModels/in/exports.ts); an invoice that
 * isn't one, and whose note returns none, submits as before.
 */
export class SalesInvoice extends BaseSalesInvoice {
  gstExport?: string | null;

  async beforeSubmit() {
    await assertExportPostable(this);
    await super.beforeSubmit();
  }
}
