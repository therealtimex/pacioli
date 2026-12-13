import { SchemaStub } from '../../types';
import Party from './Party.json';
import Invoice from './Invoice.json';
import PurchaseInvoice from './PurchaseInvoice.json';
import AccountingSettings from './AccountingSettings.json';

/** #120 SG5: a Singapore company's UEN and GST registration number. */
export default [
  AccountingSettings,
  Party,
  Invoice,
  PurchaseInvoice,
] as SchemaStub[];
