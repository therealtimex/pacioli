import { SchemaStub } from '../../types';
import AccountingSettings from './AccountingSettings.json';
import Address from './Address.json';
import ExportLut from './ExportLut.json';
import Party from './Party.json';
import SalesInvoice from './SalesInvoice.json';
import ShippingBill from './ShippingBill.json';

/**
 * #52: exports. A sales invoice says whether it is an export (`gstExport`);
 * the company keeps its LUTs (`exportLuts`) and a default; a shipping bill
 * is a record of its own, linked to its invoice (the invoice doesn't link
 * back). ExportLut and ShippingBill are whole schemas that only an Indian
 * company has: a regional stub whose name isn't an app schema is added as
 * it is (`getRegionalCombinedSchemas`).
 */
export default [
  AccountingSettings,
  Address,
  Party,
  SalesInvoice,
  ExportLut,
  ShippingBill,
] as SchemaStub[];
