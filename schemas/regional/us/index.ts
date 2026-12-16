import { SchemaStub } from '../../types';
import Account from './Account.json';
import AccountingSettings from './AccountingSettings.json';
import Party from './Party.json';
import SalesInvoice from './SalesInvoice.json';
import TaxDetail from './TaxDetail.json';
import ScheduleCChoice from './ScheduleCChoice.json';
import Received1099 from './Received1099.json';

/**
 * Pacioli (#30): US sales tax. A tax template row names its jurisdiction;
 * a customer may be exempt, and a sales invoice keeps the exemption it was
 * made with.
 *
 * #91 (task 91b): the organisation's EIN (AccountingSettings.taxId), which a
 * donor acknowledgment letter prints; set by update_accounting_settings ein.
 *
 * #99: the Schedule C line of an income or expense account
 * (Account.scheduleCLine), set by set_account_schedule_c_line.
 *
 * #172 (task us2): the owner's answers on Schedule C's header (line F,
 * 471(c), line J), append-only (ScheduleCChoice).
 *
 * #174 (task us6): the 1099-NEC and 1099-K forms received, per year,
 * append-only (Received1099).
 */
export default [
  TaxDetail,
  Party,
  SalesInvoice,
  AccountingSettings,
  Account,
  ScheduleCChoice,
  Received1099,
] as SchemaStub[];
