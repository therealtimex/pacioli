import { Patch } from '../database/types';
import invoiceNowStored from './invoiceNowStored';
import addUOMs from './addUOMs';
import createInventoryNumberSeries from './createInventoryNumberSeries';
import fixRoundOffAccount from './fixRoundOffAccount';
import testPatch from './testPatch';
import updateSchemas from './updateSchemas';
import vatMovesNotPaid from './vatMovesNotPaid';
import vatReturnRules from './vatReturnRules';
import vatReturnRules298 from './vatReturnRules298';
import vatReturnRules299 from './vatReturnRules299';
import vatReturnRules390 from './vatReturnRules390';
import vatReturnRules391 from './vatReturnRules391';
import vatReturnRules423 from './vatReturnRules423';
import vatReturnWaits from './vatReturnWaits';
import vatBelow33311 from './vatBelow33311';
import vatUnpaidCarried from './vatUnpaidCarried';
import setPaymentReferenceType from './setPaymentReferenceType';
import fixLedgerDateTime from './v0_21_0/fixLedgerDateTime';
import reversalDays from './v0_21_0/reversalDays';
import fixItemHSNField from './fixItemHSNField';
import createPaymentMethods from './createPaymentMethods';
import repairReturnPostings from './repairReturnPostings';
import stockDatesByDay from './stockDatesByDay';
import otherGoodsAsked, {
  goodsBackSaid,
  returnsWorked,
  worthAloneSaid,
} from './otherGoodsAsked';

export default [
  {
    name: 'invoiceNowStored120',
    version: '0.37.0',
    priority: -100,
    patch: invoiceNowStored,
  },
  { name: 'testPatch', version: '0.5.0-beta.0', patch: testPatch },
  {
    name: 'updateSchemas',
    version: '0.5.0-beta.0',
    patch: updateSchemas,
    priority: 100,
  },
  {
    name: 'addUOMs',
    version: '0.6.0-beta.0',
    patch: addUOMs,
  },
  {
    name: 'fixRoundOffAccount',
    version: '0.6.3-beta.0',
    patch: fixRoundOffAccount,
  },
  {
    name: 'createInventoryNumberSeries',
    version: '0.6.6-beta.0',
    patch: createInventoryNumberSeries,
  },
  {
    name: 'setPaymentReferenceType',
    version: '0.20.1',
    patch: setPaymentReferenceType,
  },
  {
    name: 'fixLedgerDateTime',
    version: '0.21.2',
    patch: fixLedgerDateTime,
  },
  {
    // Pacioli: only for a file that never was opened to the end by a version
    // with the step above; v0.21.1 was the first.
    name: 'reversalDays',
    version: '0.21.0',
    patch: reversalDays,
  },
  { name: 'fixItemHSNField', version: '0.24.0', patch: fixItemHSNField },
  {
    name: 'createPaymentMethods',
    version: '0.25.1',
    patch: createPaymentMethods,
  },
  {
    // Pacioli (Spike 03 / WP1.2): Frappe Books v0.37.0 files and Pacioli
    // files from before the return-posting fix. Refuses to open the file if
    // the repair cannot be made safely (see the patch).
    name: 'repairReturnPostings',
    version: '0.37.0',
    patch: repairReturnPostings,
  },
  {
    // Pacioli (issue 184): the time this file began to store stock dates as
    // days. The name is read in models/inventory/stockOrder.ts.
    name: 'stockDatesByDay184',
    version: '0.37.0',
    patch: stockDatesByDay,
  },
  {
    // Pacioli (issue 279): the time this file began to read VAT that only
    // moves between its own accounts as not paid. The name is read in
    // agent-tools/books/correctedTax.ts.
    name: 'vatMovesNotPaid279',
    version: '0.37.0',
    patch: vatMovesNotPaid,
  },
  {
    // Pacioli (issues 289 and 291): the time this file began to count own
    // sales templates, 1332 and held VAT in the VAT return. The name is read
    // in agent-tools/vatReturnChanges.ts. A patch that hasn't run only runs
    // while the app's version (package.json) isn't above its own: raise both
    // together, or older files lose the comparison without a word.
    name: 'vatReturnRules289',
    version: '0.37.0',
    patch: vatReturnRules,
  },
  {
    // Pacioli (issue 299): the time this file began to give each line of a
    // sale its own template's tax in the VAT return. Read and kept up like
    // the one above.
    name: 'vatReturnRules299',
    version: '0.37.0',
    patch: vatReturnRules299,
  },
  {
    // Pacioli (issue 298): the time this file stopped deducting the VAT on a
    // foreign contractor's bill. Read and kept up like the one above.
    name: 'vatReturnRules298',
    version: '0.37.0',
    patch: vatReturnRules298,
  },
  {
    // Pacioli (issue 390): the time this file stopped taking contractors' VAT
    // off [22] from the books. Read and kept up like the one above.
    name: 'vatReturnRules390',
    version: '0.37.0',
    patch: vatReturnRules390,
  },
  {
    // Pacioli (issue 391): the time this file began to count [22] from the
    // books with contractors' VAT on 1331 and refunds. Kept up like the above.
    name: 'vatReturnRules391',
    version: '0.37.0',
    patch: vatReturnRules391,
  },
  {
    // Pacioli (issue 379): the time from which a debit note and a goods
    // return at two prices ask whether they are the same goods. The name is
    // read in agent-tools/draftedBefore.ts. Kept up like the above.
    name: 'otherGoodsAsked379',
    version: '0.37.0',
    patch: otherGoodsAsked,
  },
  {
    // Pacioli (issue 380): the time from which a goods return says what value
    // it leaves where no goods are. The name is read in
    // agent-tools/draftedBefore.ts. Kept up like the above.
    name: 'worthAloneSaid380',
    version: '0.37.0',
    patch: worthAloneSaid,
  },
  {
    // Pacioli (issue 426): the time from which this file's goods returns are
    // worked out as from v0.4.78. It runs once in a file: a later release that
    // changes their value again needs one of its own, and the latest counts. The name is read in
    // agent-tools/staleCause.ts. Kept up like the above.
    name: 'returnsWorked426',
    version: '0.37.0',
    patch: returnsWorked,
  },
  {
    // Pacioli (issue 423): the time this file stopped taking tax that the
    // supplier isn't paid off [23]. Read and kept up like the ones above.
    name: 'vatReturnRules423',
    version: '0.37.0',
    patch: vatReturnRules423,
  },
  {
    // Pacioli: the time this file stopped counting VAT twice that waits on an
    // account below 1331. Read and kept up like the ones above.
    name: 'vatReturnWaits',
    version: '0.37.0',
    patch: vatReturnWaits,
  },
  {
    // Pacioli (issue 435): the time this file stopped taking unpaid VAT off
    // [22]. Read and kept up like the ones above.
    name: 'vatUnpaidCarried',
    version: '0.37.0',
    patch: vatUnpaidCarried,
  },
  {
    // Pacioli (issue 427): the time this file began to count VAT on sales on
    // accounts below 33311. Read and kept up like the ones above.
    name: 'vatBelow33311',
    version: '0.37.0',
    patch: vatBelow33311,
  },
  {
    // Pacioli (issue 425): the time from which a bill's page says that posting
    // it makes the file need v0.4.90. Read in agent-tools/goodsBackSince.ts.
    // Kept up like the above.
    name: 'goodsBackSaid425',
    version: '0.37.0',
    patch: goodsBackSaid,
  },
] as Patch[];
