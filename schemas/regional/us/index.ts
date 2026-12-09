import { SchemaStub } from '../../types';
import AccountingSettings from './AccountingSettings.json';
import Party from './Party.json';
import SalesInvoice from './SalesInvoice.json';
import TaxDetail from './TaxDetail.json';

/**
 * Pacioli (#30): US sales tax. A tax template row names its jurisdiction;
 * a customer may be exempt, and a sales invoice keeps the exemption it was
 * made with.
 *
 * #91 (task 91b): the organisation's EIN (AccountingSettings.taxId), which a
 * donor acknowledgment letter prints; set by update_accounting_settings ein.
 */
export default [
  TaxDetail,
  Party,
  SalesInvoice,
  AccountingSettings,
] as SchemaStub[];
