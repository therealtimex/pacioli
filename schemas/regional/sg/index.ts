import { SchemaStub } from '../../types';
import Party from './Party.json';
import Invoice from './Invoice.json';
import PurchaseInvoice from './PurchaseInvoice.json';
import AccountingSettings from './AccountingSettings.json';
import SgCitChoice from './SgCitChoice.json';

/**
 * #120 SG5: a Singapore company's UEN and GST registration number.
 * #120 CIT slice 2b (task c2b): the owner's saved account lists for Form C-S
 * Part B (SgCitChoice, append-only; the latest per list is in force).
 */
export default [
  AccountingSettings,
  Party,
  Invoice,
  PurchaseInvoice,
  SgCitChoice,
] as SchemaStub[];
