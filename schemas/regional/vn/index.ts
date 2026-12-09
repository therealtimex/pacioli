import { SchemaStub } from '../../types';
import AccountingSettings from './AccountingSettings.json';
import Invoice from './Invoice.json';
import SalesInvoice from './SalesInvoice.json';

/**
 * Pacioli (Spike 04): e-invoice references (ký hiệu, số, ngày hóa đơn).
 * #114: the company's tax code and its e-invoice settings (off until
 * einvoiceFrom is set).
 * #114 round 2: a sales invoice's e-invoice snapshot, signed by its approval
 * (models/einvoice/einvoiceBlock.ts).
 */
export default [Invoice, AccountingSettings, SalesInvoice] as SchemaStub[];
