import { SchemaStub } from '../../types';
import Party from './Party.json';
import SalesInvoice from './SalesInvoice.json';
import TaxDetail from './TaxDetail.json';

/**
 * Pacioli (#30): US sales tax. A tax template row names its jurisdiction;
 * a customer may be exempt, and a sales invoice keeps the exemption it was
 * made with.
 */
export default [TaxDetail, Party, SalesInvoice] as SchemaStub[];
