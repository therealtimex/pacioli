/**
 * Issues 359 and 360: the oldest Pacioli that may open a company file, raised
 * by what an older one would ignore (backend/database/neededVersion.ts reads
 * it before the file is opened).
 */
export { needsJust, needVersion, wouldNeed } from 'models/needVersion';

/**
 * The release that brings the passkeys: 0.4.55 to 0.4.58 know the rules and
 * would take a decision without one. A test asks the changelog (testPasskeyTables360).
 */
export const PASSKEYS_NEED = '0.4.59';

/**
 * Issue 378: the release whose rules count foreign documents at the books'
 * rate (ruleRatesOnce.ts). A test asks the changelog (testRatesOnce378).
 */
export const RATES_NEED = '0.4.61';

/**
 * Issue 376: the release that knows a company file marked as a copy. An older
 * one would send its e-invoices. A test asks the changelog (testCompanyCopy376).
 */
export const COPY_NEED = '0.4.63';

/**
 * Issue 361: the release that keeps the record of ledger and stock rows. An
 * older one would post without it, and each row would then be a finding. A
 * test asks the changelog (testBooksCheck361).
 */
export const LEDGER_NEED = '0.4.67';

/**
 * The release that asks when a provider holds another sale's e-invoice under
 * an invoice's id. An older one would take it as issued on "Try again". A test
 * asks the changelog (testEInvoiceOtherSale).
 */
export const OTHER_EINVOICE_NEED = '0.4.68';

/**
 * The release whose record has the documents too, for a file whose own has
 * them: an older one would write a document without it.
 */
export const DOCUMENTS_NEED = '0.4.70';

/**
 * Issue 419: the release that knows that an account got its number for VAT
 * late. An older one would take [22] of the next return from the books. A test
 * asks the changelog (testVatNumbers419).
 */
export const VAT_NUMBERS_NEED = '0.4.78';

/**
 * Issue 268: the release that knows a withdrawn approval. An older one lets
 * others approve it again, and leaves its payment out of the rules' sums. A
 * test asks the changelog (testWithdrawVersion268).
 */
export const WITHDRAW_NEED = '0.4.100';
