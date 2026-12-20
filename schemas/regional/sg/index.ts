import { SchemaStub } from '../../types';
import Party from './Party.json';
import Invoice from './Invoice.json';
import PurchaseInvoice from './PurchaseInvoice.json';
import AccountingSettings from './AccountingSettings.json';
import SgCitChoice from './SgCitChoice.json';
import TaxFilingChoice from './TaxFilingChoice.json';

/**
 * #120 SG5: a Singapore company's UEN and GST registration number.
 * #120 CIT slice 2b (task c2b): the owner's saved account lists for Form C-S
 * Part B (SgCitChoice, append-only; the latest per list is in force).
 * #235 round 4 (task vn12): the GST accounting period the owner saved on the
 * GST F5 page (TaxFilingChoice, append-only; the latest is in force).
 */
export default [
  AccountingSettings,
  Party,
  Invoice,
  PurchaseInvoice,
  SgCitChoice,
  TaxFilingChoice,
] as SchemaStub[];
