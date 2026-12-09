import { SchemaStub } from '../../types';
import AccountingSettings from './AccountingSettings.json';
import Invoice from './Invoice.json';

/**
 * Pacioli (Spike 04): e-invoice references (ký hiệu, số, ngày hóa đơn).
 * #114: the company's tax code and its e-invoice settings (off until
 * einvoiceFrom is set).
 */
export default [Invoice, AccountingSettings] as SchemaStub[];
