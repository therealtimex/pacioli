/**
 * English: the reference language. Every other language has the same keys
 * and the same {placeholders}; plural keys take this language's own forms
 * (`.one`, `.other` here).
 */
import { language } from './types';

export default language({
  code: 'en',
  name: 'English',
  locale: 'en-US',
  review: 'native',
  numbers: { group: ',', decimal: '.', minimumGroupingDigits: 1 },
  dates: 'iso',
  messages: {
    'field.legalRegistrationNumber': 'UEN or registration number',
    'field.receivedByPeppol': 'Received through Peppol',
    'field.supplierDocumentUuid': 'Supplier document UUID',
    'field.supplierReference': 'Supplier’s bill number',
    'field.invoiceSeries': 'VAT invoice series (ký hiệu)',
    'field.invoiceNumber': 'VAT invoice number (số hóa đơn)',
    'field.documentUuid': 'Document UUID',
    'invoiceNow.identityIndividual': 'Individual (NA in the file)',
    'invoiceNow.identityMissing': 'Not recorded',
    'invoiceNow.yes': 'Yes',
    'invoiceNow.no': 'No',
    'field.partyGstRegistrationNumber': "Customer GST Reg. No.",
    'own.refused.srcaSNoCustomerGst':
      "This sale has a line on SRCA-S (customer accounting), and the customer has no GST registration number. A customer-accounting tax invoice must show it. Record the customer's GST registration number, or use another GST code if this sale isn't under customer accounting. Nothing was changed.",
    'own.refused.invoiceNowPrepared':
      'This InvoiceNow file has been prepared. You cannot cancel this invoice. Ask your agent to draft a credit note to correct it.',
    'settings.log.action.confirm_invoicenow_legacy_identity':
      'Older invoice legal identities confirmed',

    'app.title': 'Pacioli',
    'app.subtitle': 'Approvals',
    'app.signOut': 'Sign out',
    'app.newBuild':
      'A new version of Pacioli is available. Reload to use it (anything typed but not sent on this page is lost).',
    'app.reload': 'Reload',
    'app.language': 'Language',
    'app.theme': 'Theme',
    'app.theme.system': 'Like this device',
    'app.theme.light': 'Light',
    'app.theme.dark': 'Dark',
    'summary.agentReasonMore':
      'Open the document to read the agent’s whole reason.',
    'app.loading': 'Loading…',
    'app.retry': 'Try again',
    'app.back': 'All approvals',
    'app.error': 'Something went wrong: {message}',
    'app.unreachable': 'Cannot reach the Pacioli server. Is it running?',
    'app.signedInAs': 'Signed in as {name}',

    'signin.title': 'Sign in',
    'signin.intro':
      'An agent drafts the books; nothing posts until you approve it. To approve or reject, sign in with the approver key. The agent never has this key.',
    'signin.where.file':
      'The approver key is in this file, on the computer running Pacioli:',
    'signin.where.copy':
      'To put it on your clipboard without showing it, run this command in a terminal on that computer, then paste here:',
    'signin.where.copyButton': 'Copy the command',
    'signin.where.copied':
      'Command copied. Run it in a terminal, then paste the key here.',
    'signin.where.copyFailed':
      'Could not copy. Select the command and copy it.',
    'signin.where.env':
      'This server takes its approver key from the PACIOLI_APPROVER_TOKEN setting it was started with, not from a file. Ask whoever started it.',
    'signin.where.plugin':
      'This Pacioli was installed as a RealTimeX plugin. Its approver key was shown once, at setup. If you don’t have it, reset it on the setup page.',
    'signin.where.setupLink': 'Open the setup page',
    'signin.where.unknown':
      'The key is in the file approver.token in Pacioli’s data folder, on the computer running Pacioli.',
    'signin.os.macos': 'macOS',
    'signin.os.linux': 'Linux',
    'signin.os.windows': 'Windows (PowerShell)',
    'signin.token': 'Paste your sign-in key',
    'signin.name': 'Your name',
    'signin.nameHelp': 'Recorded with every decision you make.',
    'signin.where.line':
      'The owner’s approver key is kept on the computer that runs Pacioli.',
    'signin.where.title': 'Where is it?',
    'signin.cashierLabel':
      'Cashier? Paste the sign-in key the owner gave you; no name needed.',
    'signin.as': 'Signing in as {name}',
    'signin.notYou': 'Not you?',
    'signin.submit': 'Sign in',
    'signin.checking': 'Checking…',
    'signin.session':
      'The key is kept only in this browser tab until you sign out or close it.',
    'signin.needToken': 'Paste the approver key or the cashier’s sign-in.',
    'signin.needName': 'Enter your name.',
    'signin.wrongToken': 'That key was refused.',
    'signin.agentToken':
      'That is the agent’s key. It can’t approve anything: use the approver key.',
    'signin.disabled': 'The server cannot take decisions: {message}',
    'signin.expired': 'Your key was refused; sign in again.',

    'list.title': 'Approvals',
    'list.filter': 'Status',
    'list.empty': 'Nothing here.',
    'list.emptyPending': 'Nothing is waiting for your approval.',
    'list.col.status': 'Status',
    'list.refresh': 'Refresh',
    'list.cut': 'Showing {shown} of {count}.',

    'filter.approved': 'Approved',
    'filter.rejected': 'Rejected',
    'filter.superseded': 'Superseded',

    'action.submit': 'Post',
    'action.cancel': 'CANCEL',

    'status.pending': 'Pending',
    'status.approved': 'Approved',
    'status.rejected': 'Rejected',
    'status.superseded': 'Superseded',
    'status.posted': 'Posted',
    'status.madeOfficial': 'Made official',
    'status.partly-posted': 'Partly posted',
    'status.stale': 'Changed since request',
    'status.outOfDate': 'Out of date',
    'status.cantPost': 'Can’t post',
    // r27: lapsed (lead's discard rule, master c7f83aff).
    // r39: unused approvals; an invoice's due date.
    'status.askedAgain': 'Asked again',
    'status.unused': 'Not used',
    'filter.unused': 'Not used',
    'unused.posted': 'Not used: {document} was posted under another approval.',
    'unused.postedBy': 'Not used: {document} was posted under approval {by}.',
    'unused.postedThenCancelled':
      'Not used: {document} was posted under another approval, and has since been cancelled.',
    'unused.postedByThenCancelled':
      'Not used: {document} was posted under approval {by}, and has since been cancelled.',
    'unused.cancelled':
      'Not used: {document} was cancelled under another approval.',
    'unused.cancelledBy':
      'Not used: {document} was cancelled under approval {by}.',
    'unused.discarded': 'Not used: {document} was discarded.',
    'unused.open': 'Open {id}',
    'unused.nothing': 'This approval authorises nothing now.',
    'field.dueDate': 'Due',
    'status.lapsed': 'Lapsed',
    'lapsed.title':
      'This approval cannot post: its draft was discarded after its submit was refused.',
    'lapsed.batchKeyReplacedTitle':
      'This batch cannot post: one of its drafts was discarded after the approver key it was approved with was replaced.',
    'lapsed.batchTitle':
      'This batch cannot post: one of its drafts was discarded after its submit was refused.',
    'lapsed.what': '{document} was discarded {at} by {by}.',
    'lapsed.whatAt': '{document} was discarded {at}.',
    'lapsed.batchWhole':
      'A batch lapses whole: its other drafts post only under a new batch or approval.',
    'lapsed.next':
      'The decision and its signature stay as they were. To post, a new approval is needed.',
    'lapsed.refusals': 'The refused submits:',
    'lapsed.refusedOther': '{at}, {document}: the server refused it.',
    'lapsed.short': 'Draft discarded after a refused submit: cannot post',
    // r28: refusal codes in words; accounts on groups; received, not invoiced.
    'refusal.BUSINESS_RULE_VIOLATION':
      'a rule of the books refused it when it was posted',
    'refusal.VALIDATION_ERROR':
      'its content was refused as incomplete or invalid when it was posted',
    'refusal.PERIOD_LOCKED':
      'its date is in a closed period, so it could not be posted',
    'refusal.POSTING_REFUSED': 'the posting gate refused to post it',
    'refusal.APPROVAL_STALE':
      'a price or discount rule changed after the approval, so its prices no longer held when it was posted',
    'refusal.ACCOUNT_DISABLED':
      'it posts to an account that was disabled after the approval, so it could not be posted',
    'lapsed.refusedKnown': '{at}, {document}: {reason}.',
    'lapsed.serverWords': "The server's words",
    'nav.groupRefs': 'Accounts on groups',
    'nav.rnb': 'Received, not invoiced',
    'groupRefs.title': 'Accounts that point at a group',
    'groupRefs.intro':
      'A group account holds accounts, not entries: a posting that takes one is refused. These settings and masters name a group, so each must point at one of its accounts.',
    'groupRefs.none': 'No setting or master names a group account.',
    'groupRefs.some.one':
      '{count} setting or master names a group account. Point it at one of the group’s accounts before a posting takes it.',
    'groupRefs.some.other':
      '{count} settings and masters name a group account. Point each at one of the group’s accounts before a posting takes it.',
    'groupRefs.col.where': 'Where',
    'groupRefs.col.field': 'Field',
    'groupRefs.col.group': 'Group account',
    'groupRefs.col.fix': 'How to fix it',
    'groupRefs.col.document': 'Document',
    'groupRefs.fix.tool': 'An agent can fix it with',
    'groupRefs.fix.tax':
      'An agent can change the row with update_tax_template; a template that posted documents used is frozen, so it makes a new one with create_tax_template.',
    'groupRefs.fix.none':
      'No agent tool changes this yet: change it in the company’s settings or the master yourself.',
    'groupRefs.entriesTitle': 'Entries already on groups',
    'groupRefs.entriesNone': 'No entries are on accounts that are groups now.',
    'groupRefs.entriesCount.one':
      '{count} entry is on an account that is a group now.',
    'groupRefs.entriesCount.other':
      '{count} entries are on accounts that are groups now.',
    'groupRefs.entriesHelp':
      'Nothing changes them: they were posted before the account became a group. A cancellation can still undo one.',
    'groupRefs.schema.AccountingSettings': 'Accounting settings',
    'groupRefs.schema.InventorySettings': 'Inventory settings',
    'groupRefs.schema.POSSettings': 'Point of sale settings',
    'groupRefs.schema.Defaults': 'Defaults',
    'groupRefs.schema.Item': 'Item',
    'groupRefs.schema.PaymentMethod': 'Payment method',
    'groupRefs.schema.Party': 'Party',
    'groupRefs.schema.Tax': 'Tax template',
    'groupRefs.schema.LoyaltyProgram': 'Loyalty program',
    'groupRefs.schema.FixedAsset': 'Fixed asset',
    'groupRefs.schema.AllocationSchedule': 'Schedule',
    'rnb.title': 'Goods received, not yet invoiced',
    'rnb.intro':
      'By receipt, as at a date: what was received, what its invoices billed and what is still open, against the balance of the received-not-invoiced account.',
    'rnb.ties':
      'On {date} the receipts still open and the entries no receipt explains add up to the balance of {account}.',
    'rnb.noTie':
      'On {date} they do not add up to the balance of {account}: the difference is {difference}.',
    'rnb.noTieHelp':
      'Look at the entries no receipt explains, and the price differences, below.',
    'rnb.disagree':
      'The server and this page’s own sums disagree on whether it ties. Do not rely on this page until it is checked.',
    'rnb.openTotal': 'Still open on receipts',
    'rnb.unattributedTotal': 'Not explained by a receipt',
    'rnb.explained': 'Together',
    'rnb.balance': 'Balance of {account}',
    'rnb.difference': 'Difference (together − balance)',
    'rnb.receipts': 'Receipts',
    'rnb.receiptsNone': 'No receipt is open on {date}.',
    'rnb.col.receipt': 'Receipt',
    'rnb.col.party': 'Supplier',
    'rnb.col.invoices': 'Invoices',
    'rnb.col.received': 'Received',
    'rnb.col.billed': 'Billed',
    'rnb.col.open': 'Open',
    'rnb.col.document': 'Document',
    'rnb.col.amount': 'Amount',
    'rnb.noInvoice': 'None yet',
    'rnb.priceDifferences': 'Billed at another rate:',
    'rnb.priceDifference':
      '{item}, {invoice}: {quantity} at {invoiceRate}, received at {receiptRate}; difference {difference}',
    'rnb.discountsNotCleared':
      "Discount still here, from invoices posted before Pacioli took it off what the goods cost (a preview: VN-Q12 is open):",
    'rnb.discountNotCleared':
      "{invoice}: {discount}. Ask your agent to draft its correction; it posts after approval.",
    'rnb.discountNotClearedDraft':
      "{invoice}: {discount}. Its correction {draft} is a draft, waiting for approval.",
    'rnb.discountNotClearedStale':
      "{invoice}: {discount}. Its correction {draft} can't post: the goods moved since it was drafted. Ask your agent to discard it and draft it again.",
    'rnb.unattributed': 'Not explained by a receipt',
    'rnb.unattributedNone':
      'Every entry on the account is explained by a receipt.',
    'rnb.receiptCount.one': '{count} receipt',
    'rnb.receiptCount.other': '{count} receipts',
    'rnb.unattributedHelp':
      'Entries on the account that no receipt explains: an invoice billed without a receipt, or a journal entry.',
    'rnb.toStockTie': 'Stock and the ledger',
    // r30 (#45): a party's statement; what is overdue.
    'nav.overdue': 'Overdue',
    'nav.collections': 'Collections',
    // #91: donors and acknowledgment letters.
    'nav.donors': 'Donors',
    'donors.title': 'Donors',
    'donors.intro':
      'Contributions by donor for a calendar year, the value of goods or services given in return, and the acknowledgment letters US donors need (IRS Publication 1771). Nothing here posts or changes a document.',
    'donors.preview': 'Preview: review with a US tax preparer',
    'donors.year': 'Year',
    'donors.check.title': 'Letters check',
    'donors.check.help':
      'A letter is needed for a contribution of 250 or more, and a disclosure for a contribution over 75 when the donor got something in return.',
    'donors.check.ok': 'Nothing to send for {year}.',
    'donors.check.needsAck': 'needs a letter',
    'donors.check.needsDisclosure':
      'needs a disclosure of the {value} given in return',
    'donors.none':
      'No contributions in {year}. Ask your agent to mark the income accounts that hold donations as contribution accounts.',
    'donors.status.due': 'Letter due',
    // issue 220: review the exact gift settlement before making a letter.
    'donors.status.held': 'Letter on hold',
    'donors.status.manual': 'Earlier letter needs manual correction',
    'donors.check.manualTitle': 'Letters needing manual correction',
    'donors.check.manual': 'Earlier letter {letter} said {prior}; this gift now counts as {current} because its settlement was forgiven. Correct or withdraw that letter with the donor outside Pacioli; have a US nonprofit preparer review the wording.',
    'donors.settlement.manualCorrection': 'Gift {gift} is now fully forgiven. Earlier letter {letter} counted {prior}; the current amount is 0.00. Correct or withdraw it with the donor outside Pacioli, with a US nonprofit preparer’s review.',
    'donors.settlement.otherGifts': 'A new letter may cover the other positive gifts, but it does not correct this forgiven gift by leaving it out.',
    'donors.settlement.heldTitle': 'Letters on hold',
    'donors.settlement.heldCheck': 'Review each settlement before making a letter for the affected donor.',
    'donors.settlement.review': 'Review settlement',
    'donors.settlement.heldLetter': 'This letter is on hold while a gift settlement is unresolved. Review it below.',
    'donors.settlement.title': 'Settlement review',
    'donors.settlement.status.unknown': 'Unresolved — not counted in the letter',
    'donors.settlement.status.processor_fee': 'Processor fee — count the donor’s gross charge',
    'donors.settlement.status.forgiven': 'Forgiven — excluded from the letter',
    'donors.settlement.gift': 'Gift',
    'donors.settlement.source': 'Settlement',
    'donors.settlement.amount': 'Amount for this gift',
    'donors.settlement.evidenceShown': 'Evidence: {evidence}',
    'donors.settlement.change': 'Change decision',
    'donors.settlement.ownerOnly': 'An owner must review this settlement.',
    'donors.settlement.question': 'What does the evidence show for these {amount}?',
    'donors.settlement.choice.processor_fee': 'Processor fee — count the donor’s gross charge',
    'donors.settlement.choice.forgiven': 'Forgiven — do not count it in the letter',
    'donors.settlement.evidence': 'Evidence note',
    'donors.settlement.evidenceHelp': 'Name the record or message that supports this decision.',
    'donors.settlement.markUnknown': 'Set back to unresolved',
    'donors.settlement.choose': 'Choose a settlement purpose.',
    'donors.settlement.needsEvidence': 'Enter an evidence note of at least 3 characters.',
    'donors.settlement.reason': 'Settlement purpose, set on the Donors page',
    'donors.settlement.saved': 'Settlement review saved. Earlier letters remain unchanged; make a replacement if marked for correction.',
    'donors.settlement.unresolvedTotal': 'Unresolved, not counted: {amount}',
    'donors.settlement.forgivenTotal': 'Forgiven, excluded: {amount}',
    'donors.settlement.unresolvedLine': 'Unresolved, not counted: {amount}',
    'donors.settlement.forgivenLine': 'Forgiven, excluded: {amount}',
    'donors.status.sent': 'Letter made {date}',
    'donors.letter': 'Letter (PDF)',
    'donors.letterHelp':
      'Making the letter records it for this year, and the check clears. The letter is in English.',
    'donors.letterReason': 'Donor letter for {year}, from the Donors page',
    'donors.letterDone': 'Letter for {party} saved and recorded ({name}).',
    'donors.col.document': 'Document',
    'donors.col.date': 'Date',
    'donors.col.amount': 'Received',
    'donors.col.value': 'Given in return',
    'donors.col.deductible': 'Deductible',
    'donors.col.letter': 'Letter',
    'donors.acknowledged.yes': 'Made',
    'donors.acknowledged.no': 'Not made',
    'donors.value.edit': 'Value in return',
    'donors.value.label': 'Value',
    'donors.value.description': 'What was given',
    'donors.value.placeholder': 'e.g. 2 festival tickets',
    'donors.value.save': 'Save',
    'donors.value.cancel': 'Cancel',
    'donors.value.invalid':
      'Enter an amount of 0 or more, with at most 2 decimals.',
    'donors.value.reason': 'Value in return, set on the Donors page',
    'donors.value.done': 'Value in return saved for {document}.',
    'donors.inLetter': 'In the letter',
    'donors.netReceived': 'Net received in {year}: {amount}',
    'donors.adjustments': 'Adjustments',
    'donors.adjustmentsHelp':
      'Refunds and gifts returned in full are taken off Net received. A credit note in the gift’s own year is taken off that gift, in the letter too; one in a later year isn’t, and is listed here.',
    'donors.notInLetter': 'Not in the letter: check with your tax preparer.',
    // Issue 219.
    'donors.receivedOnly':
      'Letters and this list count the money received in the year. On the accrual method, Form 990 and its Schedules A and B count gifts differently, so don’t copy these totals there.',
    'donors.writtenOff':
      '{document}: {amount} of what counts as received was written off, not paid. That is right if it was a card company’s fee. If you forgave it, the letter says too much: ask your tax preparer before you send it.',
    'donors.check.toCorrect':
      'its letter says {amount} received and no longer matches: make a new one',
    'donors.status.correct': 'Letter to correct',
    'donors.changedHow':
      'A letter made earlier no longer matches what is here. It stays as it was sent. To correct it, make a new letter here and send it to the donor, saying that it replaces the earlier one.',
    'donors.pledgedHelp':
      'Invoiced but not paid by the year’s end. A letter counts only what was received.',
    'donors.pledged': 'Pledged, not yet received',
    'donors.value.needsDescription':
      'Say what was given: the letter describes it with its value.',
    'donors.lessReturn': 'less {document} ({amount})',
    'donors.returnedInFull': 'returned in full:',
    'donors.inKind.title': 'In-kind contributions',
    'donors.inKind.help':
      'Letters for gifts of goods come later. They describe the gift without a value.',
    'donors.inKind.notChecked':
      'In-kind contributions are not in this check yet.',
    // Task 91b: Product/UX's follow-up round.
    'donors.notUs':
      'Donors and their letters are for a company in the United States.',
    'donors.check.needsAckAndDisclosure':
      'needs a letter with a disclosure of the {value} given in return',
    'donors.acknowledged.changed': 'Made for {amount}, changed since',
    'donors.value.editFor': 'Value in return, {document}',
    'donors.value.overGift': 'More than the gift',
    'donors.missing.address':
      "The letters are missing the company's address. Ask your agent to set it.",
    'donors.missing.ein':
      "The letters are missing the company's EIN. Ask your agent to set it.",
    'donors.missing.both':
      "The letters are missing the company's address and EIN. Ask your agent to set them.",
    'donors.laterCreditNote':
      ', a credit note on {gift} (a {year} gift). The {year} letter isn’t changed: check with your tax preparer.',
    'donors.status.madeNothingNow':
      'Letter made {date} for {amount}; nothing received now',
    'donors.unattributed.one':
      '{count} entry on contribution accounts names no donor ({total}):',
    'donors.unattributed.other':
      '{count} entries on contribution accounts name no donor ({total}):',
    'donors.unattributedHow':
      'Ask your agent to reverse it and enter it again with the donor on the line.',
    'contacts.statement': 'Statement',
    // r36: what a single approval signed it posts.
    'signedPosting.title': 'What posts to the ledger',
    'signedPosting.help':
      'Signed with the decision: the ledger rows the approver approves. The draft posts exactly these, or not at all.',
    'signedPosting.col.account': 'Account',
    'signedPosting.col.party': 'Party',
    'signedPosting.col.debit': 'Debit',
    'signedPosting.col.credit': 'Credit',
    'signedPosting.col.total': 'Total',
    'signedPosting.sameContent':
      'The draft is unchanged since the request: these are still its lines.',
    'signedPosting.partyNote':
      'The signed rows name the document’s party on each account.',
    'signedPosting.differsTitle': 'The draft now posts differently.',
    'signedPosting.differs':
      '{account}: approved {approved}, now {now}. This approval is stale: ask the agent to request approval again.',
    'signedPosting.movedTitle': 'Pacioli now posts only the money that moved.',
    'signedPosting.movedIn': 'When approval was requested, this payment was to post {whole} into {account} and {back} back out. It now posts {now} in, once. The balance, the debt settled and the write-off are the same. This approval is stale: ask the agent to request approval again.',
    'signedPosting.movedOut': 'When approval was requested, this payment was to post {whole} out of {account} and {back} back in. It now posts {now} out, once. The balance, the debt settled and the write-off are the same. This approval is stale: ask the agent to request approval again.',
    'signedPosting.movedNone': 'When approval was requested, this payment was to post {whole} in and out of {account}. No money moved, so it now posts nothing there. The balance, the debt settled and the write-off are the same. This approval is stale: ask the agent to request approval again.',
    'signedPosting.vatDirectTitle':
      'The VAT method in Settings is now direct, so this VAT goes into the cost.',
    'signedPosting.vatDeductedTitle': 'This company can now deduct this VAT.',
    'signedPosting.vatDeducted':
      'When approval was requested, this bill’s VAT was in the cost. Since the VAT method or tax group in Settings was changed, {amount} goes to {account}. What you owe the supplier is the same. This approval is stale: ask the agent to request approval again.',
    'signedPosting.vatInCostTitle':
      'Pacioli now puts VAT you can’t deduct in the cost.',
    'signedPosting.discountMovedTitle': 'The discount now follows the goods',
    'signedPosting.discountMoved':
      'When approval was requested, {amount} of this bill’s discount was to come off {account}. It now comes off where the goods went: {to}. What you owe the supplier is the same. This approval is stale: ask the agent to request approval again.',
    'signedPosting.vatInCost':
      'When approval was requested, this bill was to post {amount} to {account}. That VAT now goes into the cost of what was bought. What you owe the supplier is the same. This approval is stale: ask the agent to request approval again.',
    'books.oldWriteOffs': "Money in and money out each include {amount} that didn't move: differences closed on payments. The balance is right.",
    'books.correctedTax.paid': "Corrected: before Pacioli was updated for this company on {date}, this book showed the period's VAT and the VAT paid {amount} higher. The closing amount is the same.",
    'books.correctedTax.payable': 'Corrected: before Pacioli was updated for this company on {date}, this book showed the VAT payable {amount} higher.',
    'books.correctedTax.refunded': 'Corrected: before Pacioli was updated for this company on {date}, this book showed the input VAT and the VAT refunded {amount} higher. The closing amount is the same.',
    'books.correctedTax.keep': "Keep any copy you signed. If that year's statements were already filed, ask your accountant to correct and explain it in the books of the year you found it.",
    'books.writeOffCosts.notPaid': "Costs include {amount} that customers didn't pay. The sale counts as revenue in full, even though this part wasn't collected. Whether it can be deducted depends on the reason: ask your accountant.",
    'books.writeOffCosts.letOff': '{amount} that suppliers or customers let off lowers the costs here. It may count as revenue instead: ask your accountant.',
    'books.writeOffCosts.letOffIncome': '{amount} that suppliers or customers let off lowers the costs here. It may count as other income instead: ask your accountant.',
    'books.writeOffCosts.notPaidBack': "Costs include {amount} that suppliers didn't pay back. Whether it can be deducted depends on the reason: ask your accountant.",
    'signedPosting.roundedApart': 'Shown rounded, so the totals are {difference} apart. The books keep the exact amounts, which balance.',
    'forms.oldWriteOffs': "Account {account}: debits and credits each include {amount} that didn't move: differences closed on payments. The balance is right.",
    'signedPosting.pricingTitle':
      'Posting would refuse this draft as it stands.',
    'signedPosting.pricing':
      'Its rows are the same, but its pricing or loyalty redemption changed since the request: {why}. This approval is stale: ask the agent to update the draft and request approval again.',
    'signedPosting.closingTitle': 'This close is out of date.',
    'signedPosting.closingWayOut': 'Reject it, and your agent drafts the close again.',
    'signedPosting.closingApprovedTitle': 'This close won’t post.',
    'signedPosting.closingApprovedWayOut': 'Your agent discards it and drafts the close again, for your approval.',
    'signedPosting.householdYearStartTitle': 'This entry isn’t needed: a household business has no year start (4212 to 4211).',
    'signedPosting.householdYearStartWayOut': 'Reject it, and your agent discards it. Nothing takes its place.',
    'signedPosting.householdYearStartWayOutApproved': 'It won’t post. Your agent discards it, and nothing takes its place.',
    'signedPosting.closingWayOutVn': "Reject it, and your agent discards this draft and the year's other closing drafts, the year start's too, and drafts the close again.",
    'signedPosting.closingApprovedWayOutVn': "Your agent discards it and the year's other closing drafts, the year start's too, and drafts the close again, for your approval.",
    'vnClose.opening': 'Since {entryOf} was drafted, entries in the year {from} – {to} were posted or cancelled, and',
    'vnClose.notMoved': "{account} now has {now} for the year, which {entry} doesn't move.",
    'vnClose.moved': '{account} for the year now comes to {now}, but {entry} moves {moved} from it.',
    'vnClose.several.one': "the year's figures for {count} account aren't what {entry} moves:",
    'vnClose.several.other': "the year's figures for {count} accounts aren't what {entry} moves:",
    'vnClose.line': '{account}: now {now}, the entry moves {moved}',
    'vnClose.more.one': 'and {count} more account.',
    'vnClose.more.other': 'and {count} more accounts.',
    'vnClose.result': "the year's result now comes to {now}, but {entry} moves {moved} from {from} to {to}.",
    'vnClose.profit': 'a profit of {amount}',
    'vnClose.lossNow': 'a loss of {amount}',
    'vnClose.lossMoved': 'a loss of {amount}',
    'vnClose.side.debit': '{amount} (a debit)',
    'vnClose.side.credit': '{amount} (a credit)',
    'vnClose.thisEntry': 'the entry',
    'vnClose.thisEntryOf': 'it',
    'vnClose.namedEntry': '{name}',
    'vnClose.namedEntryOf': '{name}',
    'closeUnit.notAlone': "Year-end close {name} can't be approved on its own.",
    'closeUnit.otherEntry': '{name} ({entry}), from the same close, is out of date:',
    'closeUnit.entry.income': 'revenue to 911',
    'closeUnit.entry.expense': 'costs to 911',
    'closeUnit.entry.both': 'revenue and costs to 911',
    'closeUnit.entry.result': 'the result, 911 to 4212',
    'closeUnit.entry.yearStart': 'the year start, 4212 to 4211',
    'closeUnit.wayOut': "Reject it and {others}, and your agent discards the year's closing drafts, including the one dated the next year's first day, and drafts the close again.",
    'closeUnit.yearStartWaits': 'It moves the result of {name}, which is out of date:',
    'closeUnit.wayOutApproved': "Reject {others}, and your agent discards the year's closing drafts, the year start's too, and drafts the close again, for your approval.",
    'closeUnit.refused.one': "Nothing was approved. Once {ids} is rejected, the agent discards the year's closing drafts, the year start's too, and drafts the close again.",
    'closeUnit.refused.other': "Nothing was approved. Once {ids} are rejected, the agent discards the year's closing drafts, the year start's too, and drafts the close again.",
    'batch.itemState.missing': 'deleted',
    'batch.itemState.cancelled': 'cancelled',
    'batch.itemState.submitted': 'already posted',
    'batch.itemState.changed': 'changed since the request',
    'batch.itemState.postsDifferently': 'posts differently',
    'batch.itemState.moneyMoved': 'now posts only the money that moved',
    'batch.itemState.discountMoved':
      'now takes its discount off where the goods went',
    'batch.itemState.vatDeducted': 'now posts its VAT to be deducted',
    'batch.itemState.vatInCost':
      'now posts its VAT in the cost',
    'batch.itemState.pricingChanged': 'pricing changed',
    'batch.itemState.closeOutOfDate': 'close out of date',
    'batch.itemState.distributionOutOfDate': 'income distribution out of date',
    'drift.rule.gone': 'pricing rule {rule} on {item} no longer exists',
    'drift.rule.off': 'pricing rule {rule} on {item} is switched off',
    'drift.rule.couponOnly':
      'pricing rule {rule} on {item} now applies only with a coupon code',
    'drift.rule.changed':
      'pricing rule {rule} on {item} changed since the draft',
    'drift.rule.notApplicable':
      'pricing rule {rule} no longer applies to {item} (dates, quantity or amount)',
    // Issue 327: a till session's sales need more uses than are left.
    'couponShort.allows.one': 'Coupon {code} allows {count} use.',
    'couponShort.allows.other': 'Coupon {code} allows {count} uses.',
    'couponShort.used.one': 'It has been used {count} time',
    'couponShort.used.other': 'It has been used {count} times',
    'couponShort.more.one': 'this batch has {count} more sale with it ({names})',
    'couponShort.more.other': 'this batch has {count} more sales with it ({names})',
    'couponShort.usedAndHere': '{used}, and {here}.',
    'couponShort.here.one': 'This batch has {count} sale with it ({names}).',
    'couponShort.here.other': 'This batch has {count} sales with it ({names}).',
    'couponShort.elsewhere.one': '{count} sale with it is waiting in another till session.',
    'couponShort.elsewhere.other': '{count} sales with it are waiting in other till sessions.',
    'couponShort.approve': 'Ask your agent to raise its limit to {limit}, then approve this batch. If you have rejected the batch already, choose “{button}” on the session’s page after that.',
    'couponShort.postAgain': 'Ask your agent to raise its limit to {limit}, then choose “{button}” on the batch’s page.',
    'couponShort.nothingApproved': 'Nothing was approved.',
    'block.couponsShort': 'a coupon has too few uses left for its sales',
    'drift.coupon.gone': 'coupon {code} no longer exists',
    'drift.coupon.off': 'coupon {code} is switched off',
    'drift.coupon.usedUp': 'coupon {code} is used up',
    'drift.coupon.notApplicable':
      'coupon {code} no longer applies (dates or amounts)',
    'drift.loyaltyPoints':
      'the customer has {balance} loyalty points to redeem on {date} now, not the {points} this draft redeems',
    'drift.loyaltyProgram.gone': 'loyalty program {program} no longer exists',
    'drift.loyaltyProgram.off': 'loyalty program {program} is switched off',
    'drift.loyaltyProgram.usedUp': 'loyalty program {program} is used up',
    'drift.loyaltyProgram.usedUpOf':
      'loyalty program {program} is used up ({used} of {limit} uses)',
    'signedPosting.pricingSwitchOn':
      'Its rows are the same, but its pricing or loyalty redemption changed since the request: {why}. This approval is stale: ask the agent to update the draft and request approval again, or switch {names} back on.',
    'signedPosting.nothing': 'nothing',
    'signedPosting.accountParty': '{account} ({party})',
    'signedPosting.notRecorded':
      'Not recorded: approvals made before 2026-12 signed the document, not what it posts.',
    'statement.title': 'Statement',
    'statement.pdf.view': 'View PDF',
    'statement.pdf.hide': 'Hide PDF',
    'statement.pdf.print': 'Print',
    'statement.pdf.save': 'Save PDF',
    'statement.pdf.failed': 'The statement PDF was not made ({message}).',
    'statement.pdf.frameTitle': 'Statement PDF: {party}',
    'statement.titleOf': 'Statement: {party}',
    'statement.intro':
      'What a customer or supplier owes, or is owed, from the ledger: the opening balance, each document with a running balance, the closing balance, and the ageing.',
    'statement.party': 'Customer or supplier',
    'statement.show': 'Show',
    'statement.ask': 'Enter a customer or supplier.',
    'statement.side.label': 'Side',
    'statement.side.receivable': 'As a customer (receivable)',
    'statement.side.payable': 'As a supplier (payable)',
    'statement.sideLine.receivable': 'Receivable, {from} – {to}',
    'statement.sideLine.payable': 'Payable, {from} – {to}',
    'statement.col.date': 'Date',
    'statement.col.document': 'Document',
    'statement.col.kind': 'Kind',
    'statement.col.amount': 'Amount',
    'statement.col.balance': 'Balance',
    'statement.opening': 'Opening balance',
    'statement.closing': 'Closing balance',
    'statement.none': 'No documents in this period.',
    'statement.emptyPeriod': 'Nothing with {party} from {from} to {to}',
    'statement.emptyPeriodHelp': 'Pick another period.',
    'statement.partyUnknown':
      'No customer or supplier is called {party}: check the name.',
    'statement.against': 'against {document}',
    'statement.kind.Invoice': 'Invoice',
    'statement.kind.CreditNote': 'Credit note',
    'statement.kind.DebitNote': 'Debit note',
    'statement.kind.Receive': 'Payment received',
    'statement.kind.Pay': 'Payment made',
    'statement.kind.Payment': 'Payment',
    'statement.kind.Journal': 'Journal entry',
    'statement.ageing': 'Ageing as at {date}',
    'statement.ageingHelp':
      'Open documents by days overdue, counted from each invoice’s due date (its date when it has none). "On account" is what settles no document.',
    'statement.notDueYet': 'not due yet',
    'statement.dueOn': 'due {date}',
    'statement.bucket.notDue': 'Not due',
    'statement.bucket.1-30': '1–30 days',
    'statement.bucket.31-60': '31–60 days',
    'statement.bucket.61-90': '61–90 days',
    'statement.bucket.over90': 'Over 90 days',
    'statement.bucket.onAccount': 'On account',
    'statement.bucket.total': 'Total',
    'statement.daysOverdue.one': '{count} day overdue',
    'statement.daysOverdue.other': '{count} days overdue',
    'statement.problem.title':
      'This statement does not add up. Do not send it until it is checked:',
    'statement.problem.difference':
      'The ageing does not add up to the closing balance (the server says so too).',
    'statement.problem.running':
      'A running balance is not the one before it plus its line.',
    'statement.problem.closing':
      'The opening balance plus the lines is not the closing balance.',
    'statement.problem.ageing':
      'The ageing buckets and on account do not add up to the total and the closing balance.',
    'overdue.title': 'Overdue',
    'overdue.intro':
      'Open invoices past due as at a date, by customer or supplier, with days overdue and what is outstanding. Sending a reminder is outside Pacioli.',
    'overdue.side.label': 'Whose',
    'overdue.side.receivable': 'Customers',
    'overdue.side.payable': 'Suppliers',
    'overdue.minDays': 'At least this many days overdue',
    'overdue.minDaysRefused': 'Enter a whole number of days from 1 to {max}.',
    // Task vf1 (issue 153): a view's refusal of a field, by its rule.
    'fieldRefused.required': 'Fill this in.',
    'fieldRefused.minLength.one': 'Enter at least {min} character.',
    'fieldRefused.minLength.other': 'Enter at least {min} characters.',
    'fieldRefused.maxLength.one': 'Enter at most {max} character.',
    'fieldRefused.maxLength.other': 'Enter at most {max} characters.',
    'fieldRefused.year': 'Enter a year, such as {year}.',
    'fieldRefused.pattern': 'Enter it in the form the field shows.',
    'fieldRefused.date': 'Enter a date.',
    'fieldRefused.calendarDate': 'Enter a date that exists on the calendar.',
    'fieldRefused.wholeRange': 'Enter a whole number from {min} to {max}.',
    'fieldRefused.wholeAtLeast': 'Enter a whole number of at least {min}.',
    'fieldRefused.wholeAtMost': 'Enter a whole number of at most {max}.',
    'fieldRefused.whole': 'Enter a whole number.',
    'fieldRefused.number': 'Enter a number above zero, such as 2 or 1.5.',
    'fieldRefused.positive': 'Enter an amount above zero.',
    'fieldRefused.decimals': 'Use at most {max} decimal places.',
    'fieldRefused.money': 'Enter an amount, such as {example}.',
    'fieldRefused.boolean': 'Choose yes or no.',
    'fieldRefused.enum': 'Choose one of the options.',
    'fieldRefused.minItems.one': 'Choose at least {min} option.',
    'fieldRefused.minItems.other': 'Choose at least {min} options.',
    'fieldRefused.maxItems.one': 'Choose at most {max} option.',
    'fieldRefused.maxItems.other': 'Choose at most {max} options.',
    'fieldRefused.onOrAfter':
      'Pick an end date on or after the start date, {date}.',
    'fieldRefused.unknown':
      'Nothing in your books is called “{value}”. Pick one from the list.',
    'fieldRefused.fallback':
      'This value can’t be used here. Change it and try again.',
    'overdue.dueHelp':
      'Days overdue count from each invoice’s due date (its payment terms, or set on the draft); an invoice with no due date counts from its date.',
    'overdue.none.receivable.one':
      'No customer has an invoice at least {count} day overdue on {date}.',
    'overdue.none.receivable.other':
      'No customer has an invoice at least {count} days overdue on {date}.',
    'overdue.none.payable.one':
      'No supplier has an invoice at least {count} day overdue on {date}.',
    'overdue.none.payable.other':
      'No supplier has an invoice at least {count} days overdue on {date}.',
    'overdue.summary.receivable.one':
      '{count} customer with overdue invoices on {date}: {total} outstanding.',
    'overdue.summary.receivable.other':
      '{count} customers with overdue invoices on {date}: {total} outstanding.',
    'overdue.summary.payable.one':
      '{count} supplier with overdue invoices on {date}: {total} outstanding.',
    'overdue.summary.payable.other':
      '{count} suppliers with overdue invoices on {date}: {total} outstanding.',
    'overdue.col.document': 'Document',
    'overdue.col.date': 'Date',
    'overdue.col.due': 'Due',
    'overdue.col.days': 'Days overdue',
    'overdue.col.outstanding': 'Outstanding',
    // Issue 236 round 3: the Collections page and a customer's page.
    'collections.title': 'Collections',
    'collections.intro':
      'Who to call this week, and why: the invoices to chase first, in order, from how each customer usually pays. Sending a reminder is outside Pacioli.',
    'collections.everythingOverdue': 'Everything overdue',
    'collections.within': 'Due within (days)',
    'collections.withinRefused':
      'Enter a whole number of days from 1 to {max}.',
    'collections.none': 'Nothing to chase this week.',
    'collections.noHistory':
      'Fewer than 3 invoices paid in the last {days} days, so there is no usual delay yet: each invoice is expected on its due date.',
    'collections.callThisWeek': 'Call this week: {shown} of {count}',
    'collections.showAll': 'Show all',
    'collections.showFewer': 'Show the first 3',
    'collections.totals': 'The whole list, including any not shown:',
    'collections.groupTotal': '{group} {count}, {total}',
    'collections.group.A': 'Later than usual',
    'collections.group.B': 'Overdue',
    'collections.group.C': 'Due soon',
    'collections.creditLeft':
      'Their credit on account, {amount}, covers part of it.',
    'collections.noContact': 'No phone or email recorded',
    'collections.howTheyPay': 'How they pay',
    'collections.stretch.title': 'Paying later than before',
    'collections.stretch.line':
      '{party}: {recent} days late on average in the last 90 days, {prior} before ({difference} more).',
    'collections.stretch.open': '{open} open, {overdue} overdue.',
    'collections.apart.title': 'Set apart ({count})',
    'collections.apart.recorded': 'a payment is being recorded:',
    'collections.apart.credit':
      'their credit on account covers it ({amount} of it used).',
    'collections.notEnoughHistory.one':
      '{count} customer has too little history to tell whether they pay later than before.',
    'collections.notEnoughHistory.other':
      '{count} customers have too little history to tell whether they pay later than before.',
    'collections.onTime': 'on time',
    'collections.daysLate.one': '{count} day late',
    'collections.daysLate.other': '{count} days late',
    'collections.daysEarly.one': '{count} day early',
    'collections.daysEarly.other': '{count} days early',
    'collections.usual.customer.one': 'Usually pays {delay} ({count} invoice).',
    'collections.usual.customer.other':
      'Usually pays {delay} ({count} invoices).',
    'collections.usual.company':
      'Too few invoices of their own; customers here usually pay {delay}.',
    'collections.overdueDays.one': '{count} day overdue.',
    'collections.overdueDays.other': '{count} days overdue.',
    'collections.dueOn': 'Due {date}.',
    'collections.expect': 'Expected around {date}.',
    'collections.party.intro':
      'How this customer pays, from the payments recorded against their invoices. Read-only.',
    'collections.party.none': 'Nothing recorded for this customer yet.',
    'collections.party.noFigure':
      'No payment from them in the last {days} days, so no figure of their own.',
    'collections.party.figure.one':
      'On average {days} days after the due date ({count} invoice); below 0 is early.',
    'collections.party.figure.other':
      'On average {days} days after the due date ({count} invoices); below 0 is early.',
    'collections.party.onTime': '{percent}% paid on time or early, by amount.',
    'collections.party.noDelay':
      'No usual delay yet: an invoice is expected on its due date.',
    'collections.party.open': '{open} open, {overdue} of it overdue.',
    'collections.party.statement': 'Statement',
    'collections.party.events': 'Payments from {from} to {to}',
    'collections.party.noEvents': 'No payments in this period.',
    'collections.party.withoutCash.one':
      '{count} invoice settled without cash (an advance allocated, an offset or a write-off): {amount}, not counted.',
    'collections.party.withoutCash.other':
      '{count} invoices settled without cash (an advance allocated, an offset or a write-off): {amount}, not counted.',
    'collections.col.date': 'Paid',
    'collections.col.invoice': 'Invoice',
    'collections.col.document': 'Settled by',
    'collections.col.due': 'Due',
    'collections.col.days': 'Days late',
    'collections.col.amount': 'Amount',
    'collections.col.weight': 'Counted',
    'collections.noCash': 'no cash',
    'overdue.toCollections': 'Who to call first',
    // r27: #19, links between invoices and receipts or shipments.
    'links.title': 'Receipts, shipments and invoices',
    'links.madeFrom': 'Made from',
    'links.transfers': 'Received or shipped under it:',
    'links.invoices': 'Invoices made from it:',
    'links.notReceived': 'Not yet received (in the stock unit)',
    'links.notShipped': 'Not yet shipped (in the stock unit)',
    'links.allReceived': 'All of it has been received.',
    'links.allShipped': 'All of it has been shipped.',
    'links.col.item': 'Item',
    'links.col.quantity': 'Quantity',
    // r27: #20, where a batch or serial number is.
    'nav.stockTrace': 'Batches and serials',
    'stock.trace.title': 'Batches and serial numbers',
    'stock.trace.intro':
      'Where a batch or a serial number is as at a date, from the stock ledger, and how it moved. Look up an item to list its batches and serial numbers.',
    'stock.trace.intro.owner': 'Where a batch or a serial number is as at a date, and how it moved. Look up an item to list its batches and serial numbers.',
    'stock.trace.kind': 'Look up',
    'stock.trace.kind.item': 'Item',
    'stock.trace.kind.batch': 'Batch',
    'stock.trace.kind.serial': 'Serial number',
    'stock.trace.find': 'Find',
    'stock.trace.ask': 'Enter an item, a batch or a serial number.',
    'stock.trace.notFound': 'Not found: {value}',
    'stock.trace.made': 'Made',
    'stock.trace.expires': 'Expires',
    'stock.trace.where': 'Where it is on {date}',
    'stock.trace.noneHere': 'None of it is in stock on {date}.',
    'stock.trace.notInStock': 'Not in stock',
    'stock.trace.status': 'Status',
    'stock.trace.inconsistent':
      'Its stored status ({status}) and the stock ledger disagree. Tell whoever keeps the stock.',
    'stock.trace.disagree': 'status and ledger disagree',
    'stock.trace.movements': 'Movements',
    'stock.trace.noMovements': 'No movements to this date.',
    'stock.trace.document': 'Document',
    'stock.trace.batches': 'Batches',
    'stock.trace.serials': 'Serial numbers ({inStock} in stock)',
    'stock.trace.noBatches': 'No batches for this item.',
    'stock.trace.noSerials': 'No serial numbers for this item.',
    'stock.serialStatus.Active': 'Active (in stock)',
    'stock.serialStatus.Inactive': 'Inactive (not received)',
    'stock.serialStatus.Delivered': 'Delivered',
    'status.invalid': 'INVALID',
    'status.unverifiable': 'Needs a new request',

    'flag.unbalanced': 'Totals do not balance',
    'flag.unbalancedDocs': 'Unbalanced document',
    'flag.integrity': 'Integrity problem',
    'flag.vatWrongSide': 'Wrong tax template',
    'flag.vatCut': '8% VAT has ended',
    'flag.vatCutLeft': '8% VAT may have applied',
    'flag.vatNotDeducted': 'VAT can’t be deducted',
    'flag.vatOnDirectSale':
      'VAT added to a sale',
    'flag.vatInCostLeft':
      'Leaves an amount on 3389',
    'vatCut.titleEnded': '8% VAT after the rate ended',
    'vatCut.titleKept': '8% VAT kept on a later invoice',
    'vatNotDeducted.title':
      'VAT you can’t deduct',
    'vatNotDeducted.who.micro':
      'This company pays VAT as a percentage of revenue (tax group {group}), so it can’t deduct the VAT on purchases.',
    'vatNotDeducted.who.household':
      'A household business can’t deduct the VAT on purchases.',
    'vatNotDeducted.who.landlord':
      'An individual landlord can’t deduct the VAT on purchases.',
    'vatNotDeducted.who.direct':
      'This company is on the direct VAT method, so it can’t deduct the VAT on purchases.',
    'vatNotDeducted.puts':
      'This puts {amount} on account 133 as if it could. That VAT belongs in the cost.',
    'vatNotDeducted.putsMany':
      'These {count} documents put {amount} in all on account 133 as if it could. That VAT belongs in the cost.',
    'vatNotDeducted.approvedEntry':
      'An approved journal entry can’t be changed or discarded. Let it post, then ask your agent to cancel it and draft it again with the VAT on the expense or asset account instead of 133. If its month is closed by then, or it is for goods in stock, ask your accountant first.',
    'vatNotDeducted.eachListed': 'For each document listed:',
    'vatNotDeducted.each': 'Reject this batch. Then, for each document listed:',
    'vatNotDeducted.incomeTax':
      'If it stays there, costs are too low and the income tax comes out too high.',
    'vatNotDeducted.reject.entry':
      'Reject it, and ask your agent to put the VAT on the expense or asset account instead of 133. For goods in stock, ask your accountant first.',
    'vatNotDeducted.template':
      'It comes from the recurring template {name}: ask your agent to change that too, or the next one is the same.',
    'vatNotDeducted.draft.entry':
      'Ask your agent to put the VAT on the expense or asset account instead of 133. For goods in stock, ask your accountant first.',
    'vatOnSale.title':
      'VAT added to a sale',
    'vatOnSale.see':
      'See what to do',
    'vatOnSale.who.direct':
      'This company is on the direct VAT method, so VAT isn’t added to its prices and a sale has no VAT line.',
    'vatOnSale.who.micro':
      'In this company’s tax group, VAT is a percentage of revenue, so it isn’t added to the price and a sale has no VAT line.',
    'vatOnSale.who.household':
      'You pay VAT as a percentage of revenue, so it isn’t added to the price and a sale has no VAT line.',
    'vatOnSale.books':
      'This invoice books {amount} as VAT owed (33311).',
    'vatOnSale.booksMany':
      'These {count} invoices book {amount} in all as VAT owed (33311).',
    'vatOnSale.since':
      'If the goods were delivered, or the service completed, before {day}, when you still deducted VAT, this VAT is right. Keep it, and ask your agent to put that day on the invoice. Ask your accountant whether this VAT belongs on the return for the period of delivery.',
    'vatOnSale.sinceTaxpayer':
      'If the goods were delivered, or the service completed, before {day}, when your business was of another type, ask your accountant who gives the invoice for this sale, and with which VAT.',
    'vatOnSale.askMethod':
      'Delivered or completed on {day}, when you paid VAT as a percentage of revenue, but invoiced after you began to deduct VAT. Before you change anything, ask your accountant whether this sale’s VAT is a percentage of revenue or the rate on the invoice.',
    'vatOnSale.askTaxpayer':
      'Delivered or completed on {day}, but invoiced after a change to or from a household business or a landlord. Before you change anything, ask your accountant who gives the invoice for this sale, and with which VAT.',
    'vatOnSale.askMethodMany':
      'Delivered or completed when you paid VAT as a percentage of revenue, but invoiced after you began to deduct VAT. Before you change anything, ask your accountant whether the VAT on these sales is a percentage of revenue or the rate on the invoice.',
    'vatOnSale.askTaxpayerMany':
      'Delivered or completed before a change to or from a household business or a landlord, but invoiced after it. Before you change anything, ask your accountant who gives the invoice for these sales, and with which VAT.',
    'vatOnSale.documentDay':
      '{name}, delivered {day}',
    'vatOnSale.issued':
      'The customer already has invoice {number}. Ask your accountant before you decide: that invoice has to be put right first, and the VAT on it may have to be paid.',
    'vatOnSale.issuedMany':
      'For these, the customer already has an invoice. Ask your accountant before you decide: that invoice has to be put right first, and the VAT on it may have to be paid.',
    'vatOnSale.document':
      '{name}, invoice {number}',
    'vatOnSale.reject':
      'If the customer already has an invoice with VAT, ask your accountant first. If not, reject this, and ask your agent to enter the sale without a tax, at the full price the customer pays.',
    'vatOnSale.change':
      'If the customer already has an invoice with VAT, ask your accountant first. If not, ask your agent to enter the sale without a tax, at the full price the customer pays.',
    'vatOnSale.items':
      'The item has a tax of its own: your agent takes it off first, and sets the item’s price to that full price. That also changes the price at the till.',
    'vatOnSale.itemsGroup':
      'In the item’s group there is a tax too, which your agent can’t change: your agent makes the item again without a group, at that full price, and sells that one from now on.',
    'vatOnSale.prices':
      'A price list or pricing rule has an amount for this item too: your agent raises it by the same tax.',
    'vatOnSale.till':
      'Till sales are paid and counted, so don’t reject the session for this. Approve it, and give your accountant the list “{list}” in Reports.',
    'vatOnSale.tillItems':
      'Ask your agent to take the tax off the items sold and set their price to what the customer pays, so that the next sales are right.',
    'vatInCost.title':
      'VAT in the cost',
    'vatInCost.is':
      'The VAT on this bill, {amount}, is part of the cost.',
    'vatInCost.selfOwed':
      '{vat} of this is VAT that you have to pay to the tax office yourself; the supplier didn’t charge it. You can’t deduct it, so it is part of the cost. If it isn’t declared yet, ask your accountant on which return to declare it, and by when.',
    'vatInCost.isMany':
      'The VAT on these {count} bills, {amount} in all, is part of the cost.',
    'vatInCost.priceMore':
      '{item}: this bill is {amount} more than receipt {receipts}, with VAT. That would stay on goods received not yet invoiced (3389). Check both against the supplier’s invoice, and ask your agent to correct the wrong one. If some of the goods are already sold, ask your accountant first.',
    'vatInCost.priceLess':
      '{item}: this bill is {amount} less than receipt {receipts}, with VAT. That would stay on goods received not yet invoiced (3389). Check both against the supplier’s invoice, and ask your agent to correct the wrong one. If some of the goods are already sold, ask your accountant first.',
    'vatInCost.otherReceipt':
      '{item} came in with {receipts}, but this bill wasn’t made from that receipt. {amount} would stay on goods received not yet invoiced (3389). Ask your agent to discard this bill and make it from the receipt.',
    'vatInCost.otherReceiptPrice':
      '{item} came in with {receipts}, but this bill wasn’t made from that receipt. A difference would stay on goods received not yet invoiced (3389). Ask your agent to discard this bill and make it from the receipt.',
    'vatInCost.receiptsFit':
      '{item}: several receipts fit ({receipts}). Tell your agent which one brought these goods, and ask it to make the bill from that receipt. Otherwise the VAT would stay on goods received not yet invoiced (3389).',
    'vatInCost.severalReceipts':
      '{item} came in with {receipts}, and a bill can be made from only one receipt. A difference would stay on goods received not yet invoiced (3389). Ask your agent to cancel these receipts, record them again at the price including VAT, and make the bill again. If some of the goods are already sold, ask your accountant first.',
    'vatInCost.notReceived':
      '{item}: no receipt is recorded yet. Once this bill is posted, ask your agent to make the receipt from it, so the goods come in at the price including VAT.',
    'vatInCost.billed':
      '{item}: receipt {receipts} has a bill already, and units that no bill is for now. If this bill is for those, don’t receive the goods again. Its VAT isn’t added to them: once it is posted, ask your accountant about what stays on goods received not yet invoiced (3389). If these goods came in another delivery that isn’t recorded yet, ask your agent to make the receipt from this bill once it is posted.',
    'vatInCost.noted':
      '{item}: the goods came in with {receipts}, and a debit note took {units} of them off their bill. If this bill is for those, don’t receive the goods again. At the first bill’s price nothing else is needed. At another price, the difference stays on goods received not yet invoiced (3389): ask your accountant where it goes. If these goods came in another delivery that isn’t recorded yet, ask your agent to make the receipt from this bill once it is posted.',
    'vatInCost.priceAgain':
      '{item}: this bill has another price than receipt {receipts}. If the supplier’s bill says so, keep it. The goods keep their first price, and {amount} stays on goods received not yet invoiced (3389): ask your accountant where it goes.',
    'vatInCost.earlierYear':
      '{amount} of the VAT is on goods that left the stock in an earlier financial year. This bill would put it in this year’s cost. Ask your accountant before it is posted.',
    'vatInCost.reject':
      'To have it corrected, reject it first.',
    'vatInCost.rejectBatch':
      'To have these corrected, reject this batch first.',
    'vatInCost.approved':
      'This is approved already, so ask your agent not to post it until this is settled.',
    'vatCutLeft.title': '10% VAT on goods delivered while 8% applied',
    'vatCutLeft.approval':
      'Check which rate these had when they were delivered. If it was 10%, this note is no reason to reject: some goods and services never had 8%. If it was 8%, the customer would pay too much VAT: reject this request and ask your agent to draft the invoice again at 8%.',
    'vatCutLeft.batch':
      'Check which rate these had when they were delivered. If it was 10%, this note is no reason to reject: some goods and services never had 8%. If it was 8%, the customer would pay too much VAT: reject this batch and ask your agent to draft that invoice again at 8%.',
    'vatCutLeft.draft':
      'Check which rate these had when they were delivered. If it was 10%, this note changes nothing: some goods and services never had 8%. If it was 8%, the customer would pay too much VAT: ask your agent to draft the invoice again at 8%.',
    'vatCutLeft.issued':
      'Check which rate these had when they were delivered. If it was 10%, this note is no reason to reject: some goods and services never had 8%. If it was 8%, the customer was charged too much VAT, and the VAT invoice already issued to them must itself be corrected or replaced. Pacioli keeps this draft as issued: rejecting it doesn’t correct that invoice. Ask your accountant.',
    'vatCutLeft.part':
      'Where only part of a line had left by then, that part goes on its own invoice at 8%, and the rest on another at 10%.',
    'vatCutLeft.unchecked': 'This reading isn’t checked by an accountant yet.',
    'vatReturn.cutTitle':
      '8% after it ended',
    'vatReturn.cutWhy':
      'These invoices charge 8% VAT and are dated after that rate’s last day. The return counts them as posted. 8% can still be right if the goods or service were delivered by that day. Ask your accountant before you file. If a supplier’s bill is wrong, the supplier corrects it.',
    'vatReturn.cutKept':
      'These sales keep 8% because they were delivered while it applied. The return counts them by their posting date. Ask your accountant whether their VAT belongs in the return for the period of delivery.',
    'vatCutRow.showAll':
      'Show all {n}',
    'vatCutRow.fewer':
      'Show fewer',
    'vatMethodRow.title': 'VAT method',
    'vatMethodRow.notSaved':
      'Not saved. Purchases are posted as if the company deducts VAT.',
    'vatMethodRow.saved': '{method}, from {date}.',
    'vatMethodRow.savedNow': 'Saved: {method}, from {date}.',
    'vatMethodRow.name.deduction': 'Deduction',
    'vatMethodRow.name.direct': 'Direct',
    'vatMethodRow.option.deduction':
      'Deduction. VAT on purchases is taken off VAT on sales.',
    'vatMethodRow.option.direct':
      'Direct. VAT is a percentage of revenue. VAT on purchases is part of the cost.',
    'vatMethodRow.choose': 'Choose the VAT method',
    'vatMethodRow.notSure':
      'Not sure? Look at your last VAT return: form 01/GTGT is deduction, 04/GTGT is direct. If you haven’t filed one yet, ask your accountant.',
    'vatMethodRow.required': 'Choose one of the two.',
    'vatMethodRow.from': 'Applies from',
    'vatMethodRow.january':
      'A change normally starts on 1 January. Check the day with your accountant.',
    'vatMethodRow.firstDay':
      'Did the company use the other method earlier? Choose the day this one began.',
    'vatMethodRow.wrongDay':
      'Choose {date}, or the first day of a later month.',
    'vatMethodRow.firstReason': 'First choice of the VAT method',
    'vatMethodRow.months.direct':
      'This changes the VAT return for {months}: form 01/GTGT isn’t given for those months any more.',
    'vatMethodRow.months.deduction':
      'This changes the VAT return for {months}: form 01/GTGT is given for those months.',
    'vatMethodRow.filed':
      'If you have filed 01/GTGT for one of these months, ask your accountant before you save.',
    'vatMethodRow.filedPurchases':
      'If you have filed 01/GTGT with the VAT of these purchases, ask your accountant before you save.',
    'vatMethodRow.left':
      '{amount} of VAT was not deducted by {date}. It should equal [43] of your last return. Ask your accountant where it goes.',
    'vatMethodRow.started':
      'VAT on what you bought before {date} stays in its cost, also for goods still in stock. It can’t be deducted.',
    'vatMethodRow.noteBefore.vat':
      'The VAT method isn’t saved for the days before {date}. They are counted as if this company deducts VAT.',
    'vatMethodRow.noteBefore.cit':
      'The VAT method isn’t saved for the days before {date}. If this company was on the direct method then, the VAT on its purchases belongs in the costs, and this tax may be too high.',
    'vatMethodRow.note.vat': 'Made as if this company deducts VAT.',
    'vatMethodRow.note.cit':
      'If this company is on the direct VAT method, the VAT on its purchases belongs in the costs, and this tax may be too high.',
    'nav.purchaseVat': 'VAT to check',
    'nav.about.purchaseVat':
      'Posted purchases and sales whose VAT isn’t right for how you pay VAT.',
    'purchaseVat.title': 'VAT to check',
    'purchaseVat.intro':
      'For your accountant: posted purchases and sales whose VAT isn’t right for how you pay VAT. Nothing is changed by itself.',
    'purchaseVat.none': 'There is no posted purchase or sale with VAT to check.',
    'purchaseVat.toCost': 'VAT to move into the cost',
    'purchaseVat.balance': 'Account 133 now has {amount}.',
    'purchaseVat.lower':
      'Account 133 has less than this list. Some of it was already moved or set off by an entry that isn’t linked to its purchase. Check that first, so that nothing is moved twice.',
    'purchaseVat.earlier':
      'Account 133 also has VAT from before {date}, so its balance doesn’t show what was already moved. Look for entries that aren’t linked to a purchase, so that nothing is moved twice.',
    'purchaseVat.steps': 'What to do',
    'purchaseVat.askFirst':
      'First three questions: was the VAT return of its month or quarter filed? Is the month closed? Is that year’s income tax return filed? With one yes, your accountant decides, and nothing is cancelled.',
    'purchaseVat.again':
      'Three times no: cancel the bill (its payments and debit notes first; its receipt stays), and record it again as the supplier printed it, with its own dates. The VAT then goes into the cost.',
    'purchaseVat.entry':
      'Otherwise your accountant makes an entry in an open month. It credits 1331 and is linked to the purchase, which takes it off this list.',
    'purchaseVat.earlierYear':
      'A cost of an earlier financial year isn’t simply a cost of this year. Your accountant may correct that year’s return.',
    'purchaseVat.step.cost': 'debit the cost account it went to.',
    'purchaseVat.step.goods':
      'for the part already sold, debit 632. For the rest, take the goods out of stock and bring them in again at the price with VAT, both against 1331; never an entry on a stock account. A stock movement can’t be linked. It comes off this list by itself, the oldest bill first.',
    'purchaseVat.step.asset':
      'debit the asset account it went to. Then register the VAT as an asset of its own, with the same first day and life.',
    'purchaseVat.step.prepaid':
      'debit 242. Then make a second schedule from that entry.',
    'purchaseVat.step.entry':
      'debit the account its cost went to, and link that entry. For goods, follow the step for goods.',
    'purchaseVat.kind.cost': 'Services and costs',
    'purchaseVat.kind.goods': 'Goods',
    'purchaseVat.kind.asset': 'Fixed asset',
    'purchaseVat.kind.prepaid': 'Prepaid cost',
    'purchaseVat.kind.entry': 'Journal entry',
    'purchaseVat.toDeduct': 'VAT to move out of the cost',
    'purchaseVat.deductAgain':
      'These bills were posted while another method was saved. Three times no: cancel each bill and record it again. Its VAT then goes to account 133. Otherwise your accountant decides whether it can still be deducted, and makes an entry in an open month. It debits 1331 and is linked to the purchase, which takes it off this list.',
    'purchaseVat.tooMuch': 'moved too much',
    'purchaseVat.debitBack':
      'For a journal entry marked “moved too much”: it moved this much more than its linked purchases need now, for example because one was sent back. First check whether it also moved the VAT of a purchase it isn’t linked to. If it did, change nothing, not for that purchase either, and tell your accountant: both have to be linked. If not, and the three answers are no for the entry’s own month, cancel the entry, and make it again if something is still to be moved. Otherwise your accountant makes the opposite entry in an open month, for the amount shown and on the account that entry used. It debits 1331 and is linked to that entry, which takes it off this list. Goods taken out of stock and brought in again at the price with VAT aren’t listed. If your VAT method or tax group was put right since, tell your accountant about them.',
    'purchaseVat.creditBack':
      'For a journal entry marked “moved too much”: it moved this much more than its linked purchases need now, for example because one was sent back. First check whether it also moved the VAT of a purchase it isn’t linked to. If it did, change nothing, not for that purchase either, and tell your accountant: both have to be linked. If not, and the three answers are no for the entry’s own month, cancel the entry, and make it again if something is still to be moved. Otherwise your accountant makes the opposite entry in an open month, for the amount shown and on the account that entry used. It credits 1331 and is linked to that entry, which takes it off this list.',
    'purchaseVat.document': 'Document',
    'purchaseVat.date': 'Date',
    'purchaseVat.supplier': 'Supplier',
    'purchaseVat.what': 'What it was',
    'purchaseVat.vat': 'VAT',
    'purchaseVat.total': 'Total',
    'purchaseVat.closed': 'Month closed',
    'purchaseVat.lessNote': 'less debit note',
    'vatMethodRow.purchases.direct.one':
      '{count} posted purchase keeps its VAT ({amount}) on account 133. After you save, it is listed under “VAT to check” in Reports.',
    'vatMethodRow.purchases.direct.other':
      '{count} posted purchases keep their VAT ({amount}) on account 133. After you save, they are listed under “VAT to check” in Reports.',
    'vatMethodRow.purchases.deduction.one':
      '{count} posted purchase keeps its VAT ({amount}) in its cost. After you save, it is listed under “VAT to check” in Reports.',
    'vatMethodRow.purchases.deduction.other':
      '{count} posted purchases keep their VAT ({amount}) in their cost. After you save, they are listed under “VAT to check” in Reports.',
    'purchaseVat.count.one': '{count} document, {amount} of VAT.',
    'purchaseVat.count.other': '{count} documents, {amount} of VAT.',
    'salesVat.title':
      'Sales with VAT added',
    'salesVat.why':
      'On their day you paid VAT as a percentage of revenue, so this VAT isn’t owed in this way.',
    'salesVat.askFirst':
      'First three questions for each sale: does the customer have an invoice with VAT? Was the VAT return of its month or quarter filed? Is the month closed? With one yes, your accountant decides, and nothing is cancelled.',
    'salesVat.again':
      'Three times no, and not sold at the till: cancel the sale (its payments and credit notes first). Record it again without a tax, at the full price the customer paid, and then its payment.',
    'salesVat.entry':
      'Otherwise your accountant can make an entry in an open month of the same financial year: debit 33311, credit 511, for the VAT shown. It is linked to the sale, which takes it off this list.',
    'salesVat.entrySession':
      'For a till session one entry is enough, linked to any one of its sales.',
    'salesVat.ownVat':
      'The VAT you do owe, your percentage of the full price, is a second entry: debit 511, credit 33311.',
    'salesVat.issued':
      'If the customer has an invoice with VAT, make no entry yet. That invoice has to be put right first, and the VAT on it may have to be paid.',
    'salesVat.earlierYear':
      'If the sale’s financial year has ended, your accountant decides how that year’s return is corrected.',
    'salesVat.items':
      'These items still put VAT on the next sale. Ask your agent to take the tax off and set the price to what the customer pays. An amount in a price list or a pricing rule goes up by the same tax.',
    'salesVat.item':
      '{item}: without {tax}, at {rate}',
    'salesVat.itemNoPrice':
      '{item}: without {tax}',
    'salesVat.itemGroup':
      'Its group {group} has a tax too: your agent makes this item again without a group, at this price.',
    'salesVat.since':
      'If a sale’s goods were delivered, or its service completed, before {day}, when you still deducted VAT, its VAT is right: leave the sale as it is. It stays on this list. Ask your accountant whether its VAT belongs on the return for the period of delivery.',
    'salesVat.sinceTaxpayer':
      'If a sale’s goods were delivered, or its service completed, before {day}, when your business was of another type, leave the sale as it is. Ask your accountant who gives the invoice for it, and with which VAT.',
    'salesVat.askedTitle':
      'Ask your accountant first',
    'salesVat.others':
      'The other sales',
    'salesVat.othersSteps':
      'What to do with the other sales',
    'salesVat.askRow':
      'ask your accountant first',
    'salesVat.customer':
      'Customer',
    'salesVat.session':
      'Till session {name}',
    'salesVat.hasInvoice':
      'customer has invoice {number}',
    'salesVat.lessNote':
      'less credit note',
    'salesVat.yearEnded':
      'Financial year ended',
    'salesVat.count.one':
      '{count} row, {amount} of VAT.',
    'salesVat.count.other':
      '{count} rows, {amount} of VAT.',
    'salesVat.sales.one':
      '{count} sale; an entry can link',
    'salesVat.sales.other':
      '{count} sales; an entry can link',
    'vatCutRow.title':
      '8% VAT rate',
    'vatCutRow.applies':
      'Applies to {date} ({basis})',
    'vatCutRow.ended':
      'Ended on {date} ({basis})',
    'vatCutRow.help':
      'After that day, new sales at 8% are refused unless the goods or service were delivered by then. Suppliers’ bills are kept as issued.',
    'vatCutRow.none':
      'Nothing in the books uses 8%.',
    'vatCutRow.still':
      'Still on 8%:',
    'vatCutRow.list.items':
      'Items ({n}):',
    'vatCutRow.list.recurring':
      'Recurring documents ({n}):',
    'vatCutRow.list.orders':
      'Open orders ({n}):',
    'vatCutRow.list.quotes':
      'Open quotes ({n}):',
    'vatCutRow.list.drafts':
      'Drafts dated after it ended ({n}):',
    'vatCutRow.more':
      ' and {n} more',
    'vatCutRow.next':
      'Ask your accountant which rate each item takes next (10% is the usual one), then tell your agent to change them once 8% has ended.',
    'vatCutRow.formHelp':
      'Record this only when the State has published it. It lets sales use 8% on those days. It changes no document already made.',
    'vatCutRow.cleared':
      'No extension. Saving takes back what was recorded.',
    'vatCutRow.row':
      'Extension {n}',
    'vatCutRow.through':
      'Last day at 8%',
    'vatCutRow.from':
      'First day at 8% (optional)',
    'vatCutRow.fromHelp':
      'Leave empty when there is no gap: it then starts the day after the rate ended.',
    'vatCutRow.basis':
      'Resolution or decree',
    'vatCutRow.basisHelp':
      'With its number, as in Decree 174/2025/NĐ-CP.',
    'vatCutRow.add':
      'Add an extension',
    'vatCutRow.remove':
      'Remove',
    'vatCutRow.removeLabel':
      'Remove extension {n}',
    'vatCutRow.need.through':
      'Give the last day.',
    'vatCutRow.need.basis':
      'Give the resolution or decree.',
    'vatCutRow.wrong.from':
      'The first day must come after the rate’s last day so far, and within a year. Check the year.',
    'vatCutRow.wrong.through':
      'The last day must come on or after the first, within two years of it, and after the rate’s last day so far. Check the year.',
    'vatCutRow.wrong.basis':
      'Give the text’s number too.',
    'vatCutRow.saved':
      'Saved. Recorded as {id}.',
    'till.vatCut.title':
      '8% VAT has ended',
    'till.vatCut.body':
      'Still sold at 8%, which ended on {date}: {items}. You can go on selling. Tell the owner: these items need another tax.',

    'batch.title': 'Batch {id}',
    'batch.action':
      'Approving posts every document below to the ledger, each exactly as listed when the agent asked.',
    'batch.requested': 'Requested by {who} at {at}',
    'batch.reason': 'Agent’s reason',
    'batch.documents': 'Documents',
    'batch.posted': 'Posted {posted} of {documents}',
    'batch.dates': 'Dates',
    'batch.hash': 'Batch hash',
    'batch.integrity': 'Integrity',
    'batch.integrityOk': 'Verified: every document hashes to the batch hash',
    'batch.integrityBad': 'FAILED: {problem}. Do not approve.',
    'batch.summary': 'What this batch posts, by account',
    'batch.col.account': 'Account',
    'batch.col.debit': 'Debit',
    'batch.col.credit': 'Credit',
    'batch.total': 'Total',
    'batch.unbalanced':
      'The totals do not balance: debit {debit}, credit {credit}, difference {difference}. Do not approve until this is explained.',
    'batch.unbalancedPartial':
      'Documents summarised in part: {count} (listed below). They can explain a difference; check them.',
    'batch.partial': 'Summarised in part',
    'batch.notCovered':
      'No longer covered by this batch: {count}. Approving will be refused; ask the agent to request again.',
    'batch.hasRefused':
      'An entry in this batch can’t be posted now, so approving will be refused. Open the batch to see why.',
    'batch.notCurrent':
      'Documents changed since the request: {count}. Approving will be refused; ask the agent to request again.',
    'batch.closesStale': 'Year-end closes out of date: {count}.',
    'batch.closesStaleWayOut': 'Reject the batch, and your agent drafts the close again.',
    'batch.householdYearStartWayOut': 'Reject the batch, and your agent discards this entry. Nothing takes its place.',
    'batch.householdYearStartRest': 'It then asks for approval of the rest again.',
    'settled.only': '{document} settles {amount} of {invoice}, which owes only {owes}.',
    'settled.onlyAfter': '{document} settles {amount} of {invoice}, which owes only {owes} after the documents before it in this batch.',
    'settled.nothing': '{document} settles {amount} of {invoice}, which owes nothing more.',
    'settled.nothingAfter': '{document} settles {amount} of {invoice}, which owes nothing more after the documents before it in this batch.',
    'settled.cancelled': '{document} settles {invoice}, which was cancelled.',
    'settled.refund.only': '{document} refunds {amount} of {invoice}, which has only {owes} left to refund.',
    'settled.refund.onlyAfter': '{document} refunds {amount} of {invoice}, which has only {owes} left to refund after the documents before it in this batch.',
    'settled.refund.nothing': '{document} refunds {amount} of {invoice}, which has nothing left to refund.',
    'settled.refund.nothingAfter': '{document} refunds {amount} of {invoice}, which has nothing left to refund after the documents before it in this batch.',
    'settled.tie.only': '{document} ties {amount} of {invoice}, of which only {owes} isn’t tied yet.',
    'settled.tie.nothing': '{document} ties {amount} of {invoice}, of which nothing is left to tie.',
    'settled.tie.cancelled': '{document} ties {invoice}, which was cancelled.',
    'settled.reject': 'Nothing was approved. Reject this request.',
    'settled.rejectBatch': 'Nothing was approved. Reject the batch.',
    'settled.again': '{name} is then drafted again for {owes} or less.',
    'settled.part': '{name} is then drafted again with {owes} or less for {invoice}.',
    'settled.without': '{name} is then drafted again without {invoice}.',
    'settled.discard': '{name} is then discarded.',
    'settled.rest': 'The rest of the batch is asked for again.',
    'batch.unbalancedDocs':
      'Documents that do not balance as they would post: {count}. The ledger would refuse them. Reject the batch and ask the agent to fix them.',
    'batch.docList': 'Documents in posting order',
    'batch.col.position': '#',
    'batch.col.document': 'Document',
    'batch.col.hash': 'Content hash',
    'batch.col.posted': 'Posted',
    'batch.open': 'Show content',
    'batch.close': 'Hide content',
    'batch.expandAll': 'Show all',
    'batch.collapseAll': 'Hide all',
    'batch.noSnapshot':
      'The stored content was not returned for this document.',

    'doc.unbalanced':
      'This document does not balance: debit {debit}, credit {credit}.',
    // Task dw2 v2 (issue 245): a discounted batch item's lines.
    'doc.linesInBatch':
      'Its ledger lines aren’t shown here: worked out from the document alone, they leave the discount out. What it posts, discount included, is in the batch’s signed rows under “{posts}”.',
    'doc.unbalancedShort': 'Does not balance',
    'doc.cancel':
      'CANCEL: approving writes reversing ledger entries for everything below.',
    'doc.post': 'Approving posts this draft to the ledger exactly as shown.',
    'doc.lines': 'Ledger lines',
    'doc.linesIn': 'Ledger lines (amounts in {currency})',
    // Task ac1 (issue 253): a line's own discount, in its row.
    'doc.lineDiscount.off': 'Discount {how}',
    'doc.lineDiscount.each': '{amount} off each unit',
    'doc.lineDiscount.net': 'After discount',
    'doc.items': 'Items',
    'doc.taxes': 'Taxes',
    'doc.references': 'Against',
    'doc.col.account': 'Account',
    'doc.col.party': 'Party',
    'doc.col.debit': 'Debit',
    'doc.col.credit': 'Credit',
    'doc.col.currency': 'Currency',
    'doc.col.foreign': 'Foreign amount',
    'doc.col.rate': 'Rate',
    'doc.col.item': 'Item',
    'doc.col.quantity': 'Qty',
    'doc.col.rate2': 'Rate',
    'doc.col.amount': 'Amount',
    'doc.col.tax': 'Tax',
    'doc.col.taxRate': 'Rate %',
    'doc.col.stated': 'Stated',
    'doc.col.type': 'Type',
    'doc.col.name': 'Name',
    'doc.total': 'Total',
    'line.exchangeDifference': 'exchange difference',
    'line.fxAdjustment': 'FX adjustment',
    'line.loyaltyPoints': 'loyalty points redeemed: {count}',
    'line.loyaltyPointsBack': 'loyalty points given back: {count}',
    'pointsBack.title': 'Loyalty points',
    'pointsBack.count.one': '{shown} point',
    'pointsBack.count.other': '{shown} points',
    'pointsBack.gives':
      'Pays back {money}. The other {value} was paid with points, so it gives back {points}.',
    'pointsBack.givesOnly':
      'All {value} of it was paid with points, so it gives back {points} and no money.',
    'pointsBack.givesNone':
      'Pays back {money}. The other {value} was paid with points, but it gives back no points: they only go back whole, and this part doesn’t make one. If more of {sale} is coming back, return it all together.',
    'pointsBack.drafted':
      'When it was drafted, it paid back {money} and gave back {points}. It was worked out again with the other returns of {sale} as they stand now.',
    'pointsBack.draftedInBatch':
      'When it was drafted, it paid back {money} and gave back {points}. It was worked out again with the returns of {sale} before it, those in this batch included.',
    'pointsBack.now':
      'This changed after approval was asked for: it would now pay back {money} and give back {points}. It can’t post until approval is asked for again.',
    'pointsBack.asDrafted':
      'These are the draft’s figures. They are worked out again when approval is asked for.',
    'pointsBack.stays':
      'All the goods of {sale} are back, but {value} paid with points isn’t given back ({points}): a discount or tax on a return was changed, so the goods came to less than on the sale.',
    'pointsBack.until': 'The last day to use them: {date}.',
    'pointsBack.expired':
      'They have expired. The last day to use them was {date}.',
    'pointsBack.noExpiry': 'They don’t expire.',
    'pointsBack.worthToday':
      'They were worth {value} on {sale}. In {program}, the customer’s program today, they are worth {worth}.',
    'pointsBack.use.none':
      'The customer is in no loyalty program now, so they can’t use these points until they join one.',
    'pointsBack.use.off':
      '{program} is switched off, so the customer can’t use these points. Switch it on, or move the customer to another program.',
    'pointsBack.use.ended':
      '{program} has ended, so the customer can’t use these points. Extend it, or move the customer to another program.',
    'pointsBack.use.usedUp':
      '{program} has reached its use limit, so the customer can’t use these points. Raise the limit, or move the customer to another program.',
    'pointsSpent.title': 'Loyalty points already used',
    'pointsSpent.cancel':
      'The customer has used points that {sale} gave them. Once it is cancelled, no sale gives these points:',
    'pointsSpent.cancelDone':
      'The customer had used points that {sale} gave them before it was cancelled. No sale gives these points now:',
    'pointsSpent.return':
      'The customer has used points that {sale} gave them. Once these goods are back, no sale gives these points:',
    'pointsSpent.returnDone':
      'The customer had used points that {sale} gave them before these goods came back. No sale gives these points now:',
    'pointsSpent.used': '{points} used on {sale}.',
    'pointsSpent.usedWorth': '{points} used on {sale}, worth {value}.',
    'pointsSpent.inBatch':
      'The batch is judged in the order it posts, top to bottom: after the points the documents above this one earn, use or take back.',
    'pointsSpent.stays':
      'Those sales don’t change, and the points aren’t taken off what the customer earns later.',
    'pointsBack.cancel':
      'Cancelling takes back the {points} this return gave the customer.',
    'partial.writeoff':
      'Write-off or payment taxes are not itemised in these lines.',
    'partial.discount': 'Discounts are not itemised in these lines.',
    // Issue 245 round 2 (task dw2): the Amounts box.
    'amounts.title': 'Amounts',
    'amounts.lines': 'Lines, before discount',
    'amounts.discountBefore': 'Discount on the whole invoice, before tax',
    'amounts.discountBeforePercent':
      'Discount on the whole invoice, before tax ({percent}%)',
    'amounts.discountAfter': 'Discount on the whole invoice, after tax',
    'amounts.discountsLines': 'Discounts on the lines, before tax',
    'amounts.discountsBothPercent':
      'Discounts before tax: on the lines, and {percent}% off the whole invoice',
    // Task ac1 (issue 253): a line's own discount, as entered.
    'amounts.lineDiscount': '{item}: discount',
    'amounts.lineDiscountEach': '{item}: discount on each unit',
    'amounts.beforeTax': 'Total before tax',
    'amounts.tax': 'Tax',
    'amounts.total': 'Total',
    // Task ac1 (issue 245): a payment with a write-off, named by its figures.
    'paymentMoney.received': '{amount} received',
    'paymentMoney.paid': '{amount} paid',
    'paymentMoney.writtenOff': '{amount} written off',
    'paymentMoney.settled': '{amount} settled',
    'amounts.settled': 'Debt settled',
    'amounts.writtenOff': 'Written off',
    'amounts.received': 'Money received',
    'amounts.paidOut': 'Money paid out',
    'amounts.workedOut': 'Worked out from this document’s own figures.',
    'amounts.asEntered':
      'The discount as entered on the document. This box doesn’t break down its effect on the tax and the total.',
    'amounts.uncheckedSigned':
      'The breakdown can’t be checked from the figures shown. Check the totals above and the signed ledger rows before you decide.',
    'amounts.unchecked':
      'The breakdown can’t be checked from the figures shown. Check the totals above.',
    'settles.settled': 'Settled',
    'partial.foreign':
      'Foreign-currency lines are shown in the document currency.',

    'field.date': 'Date',
    'field.entryType': 'Entry type',
    'entryType.ClosingEntry': 'Closing Entry',
    'entryType.ExchangeRateRevaluation': 'Exchange Rate Revaluation',
    'entryType.DepreciationEntry': 'Depreciation Entry',
    'entryType.OpeningEntry': 'Opening Entry',
    'entryType.WriteOffEntry': 'Write Off Entry',
    'entryType.ExciseEntry': 'Excise Entry',
    'entryType.ContraEntry': 'Contra Entry',
    'entryType.CreditNote': 'Credit Note',
    'entryType.DebitNote': 'Debit Note',
    'entryType.CreditCardEntry': 'Credit Card Entry',
    'entryType.CashEntry': 'Cash Entry',
    'entryType.BankEntry': 'Bank Entry',
    'entryType.JournalEntry': 'Journal Entry',
    'batch.closesWayOutLinked': "Reject this batch and {others}, and your agent discards the year's closing drafts, including the one dated the next year's first day, and drafts the close again.",
    'vatReturn.refused.notVnd': "The VAT return 01/GTGT is in VND, and this company keeps its books in {currency}. Pacioli doesn't prepare it from {currency} books yet: that needs each document's amount in VND.",
    'einv.noSymbol.seriesSince': 'Not issued: when it was approved, no e-invoice series (ký hiệu) was set, so it has no symbol ({rule}). Setting a series since then didn’t change it: it was approved without one, so it can’t be issued.',
    'distChecks.wages.noCodeLinked': 'No payroll code is stated for {party}, so Pacioli can’t tell whether they were paid wages in {year}. If they work in the business, state their payroll code on {card}.',
    'distChecks.proportion.others': 'Distributions',
    'cardClearing.payout.waiting': 'Waiting for approval.',
    'cardClearing.payout.approved': 'Approved: post it from its page.',
    'cardClearing.refused.aboveClearingDraftedFlat': 'A payout of {gross} on {date} is more than {account} can still pay out: {available}. Its balance is {balance}, and {drafted} is already drafted as payouts. More can’t come out than was taken in; a chargeback or a reserve is its own journal entry. Nothing was drafted.',
    'cardClearing.refused.aboveClearingFlat': 'A payout of {gross} on {date} is more than {account}’s balance: {balance}. More can’t come out than was taken in; a chargeback or a reserve is its own journal entry. Nothing was drafted.',
    'cardClearing.payout.doneNoFees': 'Payout {name} drafted for {date}: {gross} off {account}, {net} to {bank}.',
    'cardClearing.settings.saveOn': 'Save card clearing',
    'scheduleC.refused.notUs': 'Schedule C is for US sole proprietors and single-member LLCs; this company isn’t in the US.',
    'settings.orgType.sElectionHeld': 'The S election is already set from {date}. To start it this year, choose {c} to take it back, then choose {s} from this year.',
    'payrollTaxes.note.f940_deposit_to_earlier_year': '{amount} deposited on {date} went to {year}’s FUTA first (FUTA is paid oldest first, and {year}’s was still owed), not to this quarter. If {year}’s was paid some other way, record that payment against FUTA Payable, dated when it was made.',
    'payrollTaxes.f940Year.outside': 'If {year}’s was paid outside FUTA Payable, record that payment against FUTA Payable and line 13 here rises by it.',
    'payrollTaxes.f940Year.rest': 'FUTA is paid oldest first, so {rest} of the deposits made from {from} went to {year} beyond what {thisYear}’s quarters owe, and line 13 here is lower by as much.',
    'payrollTaxes.f940Year.tookRest': 'FUTA is paid oldest first, so {took} of the deposits made from {from} went to {year} before this year, and {rest} more went to {year} beyond what {thisYear}’s quarters owe; line 13 here is lower by {total} in all.',
    'payrollTaxes.f940Year.took': 'FUTA is paid oldest first, so {took} of the deposits made from {from} went to {year} before this year, and line 13 here is lower by as much.',
    'payrollTaxes.f940Year.formPaid': '{year}’s Form 940 is {form} ({shortfall} more than FUTA Payable’s {year} postings: a credit reduction the books didn’t accrue), and {paid} of it was paid by its due date ({due}).',
    'payrollTaxes.f940Year.form': '{year}’s Form 940 is {form} ({shortfall} more than FUTA Payable’s {year} postings: a credit reduction the books didn’t accrue).',
    'field.referenceNumber': 'Reference',
    'field.referenceDate': 'Reference date',
    'field.remark': 'Remark',
    'field.revaluationBasis': 'Revaluation basis',
    'field.paymentType': 'Payment type',
    'field.party': 'Party',
    'field.paymentMethod': 'Method',
    'field.amount': 'Amount',
    'field.cashAccount': 'Cash or bank account',
    'field.partyAccount': 'Party account',
    'field.outstandingAmount': 'Outstanding',
    'field.outstandingIn': 'Still owed ({currency})',
    'field.currency': 'Currency',
    'field.exchangeRate': 'Exchange rate',
    // Issue 276: a rate for đồng, as the bank prints it (lib/bankRate).
    'rate.dongFor': '{rate} VND for 1 {currency}',
    'rate.for': '{rate} {books} for 1 {currency}',
    // Issue 318: an approval's lines in another currency.
    'foreignLines.title': 'Amounts in another currency',
    'foreignLines.titleCancel':
      'Amounts in another currency, as the entry posted them',
    'foreignLines.line': '{account}: {amount} at {rate} gives {worked}.',
    'foreignLines.noRate':
      '{account}: {amount}, entered as {entered}; no rate was given.',
    'foreignLines.will': 'It will post at {posted}.',
    'foreignLines.posted': 'It posted at {posted}.',
    'foreignLines.would': 'It would have posted at {posted}.',
    'foreignLines.gain': 'Exchange gain in this entry: {amount}.',
    'foreignLines.loss': 'Exchange loss in this entry: {amount}.',
    'foreignLines.rounding': 'Rounding difference in this entry: {amount}.',
    'foreignLines.why':
      'What leaves an account in another currency, or pays off a debt or an invoice in one, is posted at the rate it has in your books.',
    'foreignLines.more': 'and {n} more',
    'field.referenceId': 'Reference id',
    'field.clearanceDate': 'Clearance date',
    'field.writeoff': 'Write-off',
    'field.returnAgainst': 'Return against',
    'field.returnReason': 'Reason',
    'field.netTotal': 'Net total',
    'field.grandTotal': 'Grand total',
    'field.baseGrandTotal': 'Grand total (company currency)',

    'single.title': 'Approval {id}',
    'single.hash': 'Content hash',
    'single.integrityOk':
      'Verified: the content below hashes to the content hash',
    'single.integrityBad':
      'FAILED: the content does not hash to the content hash; this approval was changed outside Pacioli. Do not approve.',
    'single.current': 'Document now',
    'single.currentSame': 'Unchanged since the request ({status})',
    'single.currentChanged':
      'CHANGED since the request ({status}); approving will be refused',
    'single.currentNotCovered':
      'No longer covered by the request ({status}); it has to be asked for again',
    'single.currentMissing': 'The document no longer exists',

    'decide.title': 'Your decision',
    'decide.approve': 'Approve',
    'decide.reject': 'Reject',
    'decide.reason': 'Reason (required, stored with the decision)',
    'decide.asLabel': 'Deciding as',
    'decide.asHuman': 'Human',
    'decide.signedInName': 'signed in as {name}',
    'decide.nameLooksLikeId':
      '“{name}” looks like an agent’s or a Delegate’s id, but this decision records a Human named “{name}”. To decide for someone else, choose Delegate.',
    'decide.asDelegate': 'Delegate',
    'decide.delegateId': 'Delegate id',
    'decide.delegateIdHelp':
      'Who decides, e.g. pacioli-lead. Recorded as the approver id.',
    'decide.authority': 'On whose authority',
    'decide.authorityHelp':
      'Recorded at the start of the reason, e.g. “the Human’s standing delegation of 2026-11-26”.',
    'decide.needDelegateId': 'Give the Delegate’s id.',
    'decide.needAuthority': 'Say on whose authority the Delegate decides.',
    'decide.confirmAs': 'As {label}',
    'approverKind.human': 'Human',
    'approverKind.delegate': 'Delegate',
    'approverKind.system': 'Pacioli',
    'decision.label': '{kind}: {id}',
    'decide.needReason': 'Give a reason.',
    'decide.needName':
      'Your sign-in has no name to record. Sign out and sign in again with your name, or choose Delegate.',
    'decide.incomplete':
      'This decision is missing something it needs. Check the fields above.',
    'decide.blocked': 'Approve is not offered:',
    // task os1: the stop of an approval's or a batch's page, 2+ reasons.
    'stop.titleSingle': 'This request can’t go ahead, for these reasons:',
    'stop.titleBatch': 'This batch can’t go ahead, for these reasons:',
    // task os1 (S3-1): DecidePanel's line when the page's stop says why.
    'decide.blockedAbove': 'Approve isn’t offered.',
    'decide.blockedAboveLink': 'See why at the top of the page',
    'decide.confirmTitle': 'Confirm: {decision} {id}?',
    'decide.confirmBatch':
      '{documents}. Total debit {debit}, total credit {credit}.',
    'decide.confirmSingle': '{schemaName} {name}.',
    'decide.confirmReason': 'Reason: {reason}',
    'decide.confirmApprove': 'Yes, approve',
    'decide.confirmReject': 'Yes, reject',
    'decide.cancel': 'Go back',
    'decide.sending': 'Sending…',
    'decide.trying': 'Checking that it posts. With thousands of documents this can take several minutes; keep this page open.',
    'decide.postRefused': '{document} can’t be posted: {reason} Nothing was approved.',
    'decide.postRefusedAt': '{document}, number {at} of {of} in the batch, can’t be posted: {reason} Nothing was approved.',
    'decide.mayWaitFor': 'It may be waiting for: {documents}.',
    'decide.postThatFirst': 'Post that first, then approve again. Or go back and reject, and have them asked for in one batch, in the order they post.',
    'decide.postOtherFirst': 'If it waits for another document, post that one first, then approve again. Otherwise go back and reject.',
    'decide.refusalReasonOnApprove': 'That reason is for rejecting. Say why you approve.',
    'decide.wouldRefuse': 'It can’t be posted: {reason}',
    // Issue 328: a cancel, tried before it is approved.
    'decide.tryingCancel': 'Checking that it can be cancelled. With thousands of documents this can take several minutes; keep this page open.',
    'decide.cancelRefused': '{document} can’t be cancelled: {reason} Nothing was approved.',
    'decide.cancelDiscardFirst': 'Ask your agent to discard each draft listed here first: {documents}.',
    'decide.cancelCancelFirst': 'Ask your agent to cancel each posted document listed here first: {documents}.',
    'decide.cancelLeaveWaiting': 'Go back and leave this request waiting. Once that is put right, approve this same request.',
    'decide.keepIsFinal': 'If something else must go first, leave this request waiting. If you choose “Keep this document”, its cancellation can’t be asked for again.',
    'decide.reading': 'The connection ended before the answer came. Reading what was decided; this can take several minutes.',
    'decide.noAnswer': 'No answer from Pacioli, so it isn’t known yet whether {id} was decided. It may still be working on it. Check again before you do anything else.',
    'decide.stillWaiting': 'Nothing was decided: {id} is still waiting. You can send it again, or go back.',
    'decide.readDecision': 'Check the decision',
    'decide.recorded': 'Recorded: {decision} by {who} ({kind}).',
    'decide.replayed': 'This was already decided; nothing changed.',
    'decide.refused': 'The server refused the decision: {message}',
    'decide.already.title': 'Already decided',
    'decide.already.rejectedOnYou': 'Already rejected by you on {date} at {when}, on another screen. Decisions are final.',
    'decide.already.rejectedYou': 'Already rejected by you at {when}, on another screen. Decisions are final.',
    'decide.already.approvedOnYou': 'Already approved by you on {date} at {when}, on another screen. Decisions are final.',
    'decide.already.approvedYou': 'Already approved by you at {when}, on another screen. Decisions are final.',
    'decide.already.show': 'Show the decision',
    'decide.already.askAgent': 'If the document should be reconsidered, ask the agent to request a new approval.',
    'decide.already.rejectedOn': 'Already rejected by {name} on {date} at {when}, on another screen. Decisions are final.',
    'decide.already.rejected': 'Already rejected by {name} at {when}, on another screen. Decisions are final.',
    'decide.already.approvedOn': 'Already approved by {name} on {date} at {when}, on another screen. Decisions are final.',
    'decide.already.approved': 'Already approved by {name} at {when}, on another screen. Decisions are final.',
    'decide.already': 'Already decided; it cannot be decided again here.',
    'decide.notPending':
      'This request is {status}; only a pending request can be decided.',

    'review.documents': 'Documents',
    'openingBeside.title':
      'Another opening entry exists',
    'openingBeside.stockTitle':
      'Opening stock may be counted twice',
    'openingBeside.others':
      'Besides this one: {entries}.',
    'openingBeside.posted':
      '{name} of {date} (posted)',
    'openingBeside.draft':
      '{name} of {date} (a draft)',
    'openingBeside.none':
      'No account is in both.',
    'openingBeside.both':
      'In both entries. Check that the same balance isn’t entered twice:',
    'openingBeside.row':
      '{account}: {here} here, {there} in {entry}',
    'openingBeside.debit':
      '{amount} debit',
    'openingBeside.credit':
      '{amount} credit',
    'openingBeside.stockInBoth':
      '{entries} also holds stock. If it’s the same stock, it would be counted twice.',
    'openingBeside.stockReceived':
      '{value} of stock is in the opening and was also received item by item ({receipts}), so it may be counted twice.',
    'openingBeside.step':
      'If it’s the same balance, don’t approve: ask whoever sent this to correct it.',
    'review.memberAgreement.from':
      'This sale counts as business with members under {party}’s written agreement, from {began}.',
    'review.memberAgreement.fromTo':
      'This sale counts as business with members under {party}’s written agreement, from {began} to {ended}.',
    'review.memberAgreement.missing':
      'No written agreement with {party} is recorded for {date}',
    'review.memberAgreement.missingIn':
      '{name}: no written agreement with {party} is recorded for {date}',
    'review.memberAgreement.nothing':
      'The owner recorded that nothing is in writing with {party} in {year}, so this counts as business with others',
    'review.memberAgreement.nothingFor':
      '{name}: the owner recorded that nothing is in writing with {party} in {year}, so this counts as business with others',
    'review.memberAgreement.incomeFrom':
      'This income counts as business with members under {party}’s written agreement, from {began}.',
    'review.memberAgreement.incomeFromTo':
      'This income counts as business with members under {party}’s written agreement, from {began} to {ended}.',
    'review.memberAgreement.nobody':
      'This income is marked for members, but the entry names no member',
    'review.memberAgreement.nobodyIn':
      '{name}: income is marked for members, but the entry names no member',
    'review.memberAgreement.nobodyThen':
      'After it is posted, the owner names the member or marks it with others. Until then, the year’s income can’t be split.',
    'review.memberAgreement.several':
      'This income is marked for members, but the entry is with several parties: {party}',
    'review.memberAgreement.severalIn':
      '{name}: income is marked for members, but the entry is with several parties: {party}',
    'review.memberAgreement.severalThen':
      'Not all of them are members with a written agreement recorded for that date, so Pacioli can’t tell whose part is whose. Don’t approve it as it is: ask your agent for one entry for each party. Once it is posted, the year’s income can’t be split until it is cancelled and entered again that way, or the owner marks it with others.',
    'review.memberAgreement.returned':
      'This credit note is for {original} of {date}, and counts as that sale does.',
    'review.memberAgreement.rule':
      'Business with members counts only under a written agreement with the member (Law on Cooperatives, Art. 4).',
    'review.caNotOverThreshold.title':
      'Customer accounting at S$10,000 or less',
    'review.caNotOverThreshold.factOption':
      'The SRCA-S lines come to S${value} before GST. At this value customer accounting applies only when the supplier applies it to that customer regardless of value under IRAS’s option, with a written agreement jointly notified to the Comptroller and the yearly conditions met; otherwise these goods are standard-rated (SR).',
    'review.caNotOverThreshold.step':
      'If there’s no such agreement, ask your accountant before you approve.',
    'review.posts': 'What posts to the ledger',
    'review.verification': 'Verification',
    'review.verificationHint': 'What ties this request to what was signed: hashes, signatures and checks.',
    'review.showEveryLine': 'Show every line',
    'review.hideEveryLine': 'Hide every line',
    'review.showLines': 'Show lines',
    'review.hideLines': 'Hide lines',
    'decide.decidingAs': 'Deciding as {name}',
    'decide.forSomeoneElse': 'Deciding for someone else?',
    'decide.forMyself': 'Decide as myself',
    'decide.quickLabel': 'Tap a reason, or write your own',
    'decide.quick.checked': 'Checked against the source documents',
    'decide.quick.bank': 'Matches the bank statement',
    'decide.quick.keep': 'Keep this document: it shouldn’t be cancelled',
    'decide.needRejectReason': 'Say in your own words why you reject it.',
    'decide.approveCancel': 'Approve the cancellation',
    'decide.keepDocument': 'Keep this document',
    'decide.confirmApproveCancel': 'Yes, cancel it',
    'decide.confirmKeep': 'Yes, keep this document',
    'after.approvedByYou': 'Approved by you at {at}',
    'after.rejectedByYou': 'Rejected by you at {at}',
    'after.approvedBy': 'Approved by {who} at {at}',
    'after.rejectedBy': 'Rejected by {who} at {at}',
    'after.agentNext': 'Your agent posts it next',
    'after.agentCancelNext': 'Your agent cancels it next',
    'after.postedOne': 'Posted',
    'after.cancelledOne': 'Cancelled',
    'after.next': 'Next: {what}',
    'after.caughtUp': 'You’re all caught up',
    'settles.title': 'What this payment settles',
    'distChecks.title': 'For your tax preparer',
    'distChecks.intro': 'Checked when this distribution was asked for. They don’t stop the approval and aren’t part of what you sign: your tax preparer reads them.',
    'distChecks.name.proportion': 'In proportion to shares',
    'distChecks.name.wages': 'The shareholder’s wages',
    'distChecks.name.aaa': 'Accumulated adjustments account (AAA)',
    'distChecks.status.listed': 'Listed',
    'distChecks.status.clear': 'Clear',
    'distChecks.status.unknown': 'Can’t be told',
    'distChecks.proportion.listed': 'After this one, the distributions in the fiscal year {from} to {to} don’t follow the shares held: a difference is over 1 percentage point. An S corporation has one class of stock, so its distributions should follow the shares.',
    'distChecks.proportion.clear': 'After this one, the distributions in the fiscal year {from} to {to} follow the shares held, within 1 percentage point.',
    'distChecks.proportion.unattributed': '{amount} of this year’s distributions name no shareholder and aren’t counted here (Schedule K line 16d only). Naming the shareholder on the entry counts it.',
    'distChecks.proportion.distributions': 'Distributions, this one included',
    'distChecks.proportion.ofDistributions': 'Of the distributions',
    'distChecks.proportion.ofShares': 'Of the shares (by days held)',
    'distChecks.proportion.difference': 'Difference',
    'distChecks.proportion.points': '{points} pp',
    'distChecks.wages.noPayroll': 'No wages were paid in {year}: no payroll run is in the books. If {party} works in the business, part of this may have to be wages.',
    'distChecks.wages.none': '{party} (payroll code {code}) was paid no wages in {year} (W-2 box 1). If they work in the business, part of this may have to be wages.',
    'distChecks.wages.paid': '{party} (payroll code {code}) was paid {wages} in wages in {year} (W-2 box 1). Whether that is reasonable pay for the work is your tax preparer’s to judge.',
    'distChecks.wages.unread': '{party} (payroll code {code}): their W-2 wages for {year} can’t be read from the payroll runs.',
    'distChecks.wages.caution': 'Payments to a shareholder who works as an officer must be treated as wages to the extent they are reasonable pay for the work.',
    'distChecks.aaa.listed': 'The AAA for the fiscal year from {from} is {aaa} before this one (the year so far); this one goes {beyond} beyond it. The rest comes from earnings and profits, if any (a dividend), or reduces stock basis.',
    'distChecks.aaa.clear': 'The AAA for the fiscal year from {from} is {aaa} before this one (the year so far) and {after} after it: this one doesn’t go beyond it.',
    'distChecks.aaa.noOpening': 'The opening AAA for the fiscal year from {from} isn’t stated, so whether this goes beyond the AAA can’t be told. The owner states it on the S corporation card in Settings.',
    'distChecks.aaa.unknown': 'Whether this goes beyond the AAA for the fiscal year from {from} can’t be told from the books yet.',
    'distChecks.source.proportion': 'IRC §1361(b)(1)(D): one class of stock',
    'distChecks.source.wages': 'Form 1120-S instructions, line 7',
    'distChecks.source.aaa': 'Form 1120-S, Schedule M-2, column (a)',
    'distChecks.sourceLabel': 'Rule: {source}',
    'settles.now': 'Owed now',
    'settles.this': 'This payment',
    'settles.after': 'Owed after',
    'settles.over': 'Pays {amount} more than is owed',
    'settles.notOwed': 'not posted',
    'cancel.danger': 'Approving cancels {name}. What it posted is reversed, and it can’t be used again.',
    'cancel.cancelled': 'Cancelled',
    'cancel.replacement': 'Replacement',
    'cancel.noReplacement': 'No replacement is linked to this request.',
    'cancel.replacementGone': 'It no longer exists.',
    'batch.actionTill': 'Approving posts every document below to the ledger, each exactly as recorded at the till.',
    'cancel.toCancel': 'To cancel',
    'cancel.kept': 'Kept',
    'status.cancelled': 'Cancelled',
    'action.cancelRequest': 'Cancel request',
    'after.keptByYou': 'You kept the invoice at {at} (the cancellation was rejected)',
    'after.keptBy': '{who} kept the invoice at {at} (the cancellation was rejected)',
    'after.agentConfirmNext': 'Your agent confirms the order next',
    'after.confirmedOne': 'Confirmed',
    'after.nextCancel': 'Next: cancel {what}',
    'settles.stillOwed': 'Still owed',
    'decide.needKeepReason': 'Say in your own words why you keep this document.',
    'decide.keepReasonOnApprove': 'That reason is for keeping this document.',
    'decision.title': 'Decision',
    'decision.approve': 'Approved',
    'decision.reject': 'Rejected',
    'decision.by': '{decision} by {who} ({kind}) at {at}',
    'decision.reason': 'Reason: {reason}',
    'decision.signatureValid': 'Signature valid',
    'decision.signatureInvalid':
      'SIGNATURE INVALID: this decision was not made through the approver surface.',
    'decision.signatureUnknown': 'Signature not checked',
    'decision.signatureEarlierKey':
      "Decided with an earlier approver key, replaced since: Pacioli can't check this signature with today's key.",
    'decision.signatureNoKey':
      "No approver key was recorded with this decision, and today's key doesn't verify it: Pacioli can't check this signature.",
    'decision.approveAgain':
      "It doesn't post as it stands: request approval again, and approve the new request.",
    'decision.approveAgainAgent':
      "It doesn't post as it stands: ask the agent to request approval again, then approve the new request.",
    'decision.approveAgainTill':
      "It doesn't post as it stands: ask for approval again on its till session page, then approve the new batch. Its till session:",
    // Product/UX r173 S4 3: a newer request exists: approve that one.
    'decision.approveAgainNewer':
      "It doesn't post as it stands: request approval again, then approve {id} instead.",
    'decision.approveAgainAgentNewer':
      "It doesn't post as it stands: ask the agent to request approval again, then approve {id} instead.",
    'decision.approveAgainTillNewer':
      "It doesn't post as it stands: ask for approval again on its till session page, then approve {id} instead. Its till session:",
    'decision.posted': 'Posted at {at} by {by}',

    'block.integrity': 'the batch fails its integrity check',
    'block.invalid': 'the record is invalid',
    'block.notCurrent': 'documents changed since the request',
    'block.unbalancedDocs': 'some documents do not balance',
    'block.unbalancedDoc': 'the document does not balance',
    'block.snapshot': 'the stored content does not match its hash',
    'block.stale': 'the document changed since the request',
    'block.pricingDrift':
      'its pricing or loyalty redemption changed since the request',
    'block.closingStale': 'the year-end close is out of date',
    'block.vatWrongSide': 'A line has the other side’s tax template (said above).',
    'vatSide.sales': 'Line {line}’s tax is {tax}, the purchase template (input VAT, 1331). A sales invoice takes {takes}.',
    'vatSide.salesNoVat': 'Line {line}’s tax is {tax}, the purchase template. A sales invoice takes {takes}.',
    'vatSide.purchase': 'Line {line}’s tax is {tax}, the sales template (output VAT, 33311). A purchase invoice takes {takes}.',
    'vatSide.purchaseNoVat': 'Line {line}’s tax is {tax}, the sales template. A purchase invoice takes {takes}.',
    'vatSide.purchaseOwnVat': 'Line {line}’s tax, {tax}, posts to {account}, the VAT on sales. The VAT return would then leave this VAT out of [24]. Use {takes}.',
    'vatSide.salesOwnVat': 'Line {line}’s tax, {tax}, posts to {account}, the VAT on purchases. The VAT return would then leave this sale out. Use {takes}.',
    'vatSide.purchaseOwnGst': 'Line {line}’s tax, {tax}, posts to {account}, the GST on sales. The GST return would then be wrong. Use {takes}.',
    'vatSide.salesOwnGst': 'Line {line}’s tax, {tax}, posts to {account}, the GST on purchases. The GST return would then be wrong. Use {takes}.',
    'vatSide.purchaseCode': 'Line {line}’s tax, {tax}, is a code for sales. On a purchase, use {takes}.',
    'vatSide.salesCode': 'Line {line}’s tax, {tax}, is a code for purchases. On a sale, use {takes}.',
    'vatSide.purchaseOrder': 'Line {line}’s tax, {tax}, is for sales, and this is a purchase order. Use {takes}.',
    'vatSide.salesOrder': 'Line {line}’s tax, {tax}, is for purchases, and this is a sales order. Use {takes}.',
    'vatSide.oneOf': 'one of {list}',
    'vatSide.wayOutPick': 'Reject it, and your agent drafts it again with the right one.',
    'vatSide.wayOutApprovedPick': 'It was approved before Pacioli checked the template’s side, so it can’t go on. Ask your agent to change line {line} to the right one and ask you again; this approval then shows “Changed since request”.',
    'vatSide.wayOutTill': 'Reject it, and have your agent correct the tax of {item}. Then discard this sale at the till and ring it up again in the next session, with the same day, amount and way of paying.',
    'vatSide.wayOutTillApproved': 'It was approved before Pacioli checked the template’s side, so it can’t post.',
    'vatSide.customerReturn': 'If this is a customer’s own invoice for goods they returned, don’t record it as a bill. Record a credit note against the sale. If Pacioli issued that sale’s e-invoice, ask your accountant first: the credit note would issue another one.',
    'vatSide.wayOut': 'Reject it, and your agent drafts it again with {takes}.',
    'vatSide.wayOutApproved': 'It was approved before Pacioli checked the template’s side, so it can’t post. Ask your agent to change line {line} to {takes} and ask you again; this approval then shows “Changed since request”.',
    'vatSide.cantPost': 'It can’t post as it stands (said above).',

    // Read-only views (WP5)
    'nav.home': 'Home',
    'nav.approvals': 'Approvals',
    'nav.trialBalance': 'Trial balance',
    'nav.profitAndLoss': 'Profit & loss',
    'nav.balanceSheet': 'Balance sheet',
    'nav.generalLedger': 'General ledger',
    'csv.download': 'Download CSV',
    'csv.empty': 'The server sent no CSV.',
    'pl.title': 'Profit and loss',
    'pl.account': 'Account',
    'pl.total': 'Total',
    'pl.compareTotal': 'Comparison total',
    'pl.compareColumn': 'Comparison {label}',
    'pl.periodicity': 'Periods',
    'pl.periodicity.monthly': 'Monthly',
    'pl.periodicity.quarterly': 'Quarterly',
    'pl.periodicity.yearly': 'Yearly',
    'pl.compare': 'Compare with',
    'pl.compare.none': 'No comparison',
    'pl.compare.previousPeriod': 'Previous period',
    'pl.compare.previousYear': 'Previous year',
    'pl.compareRange': 'Comparison: {from} to {to}.',
    'cmp.firstYearBefore': 'The year before is the first fiscal year, {start} – {end}: {length}, not 12 months, so the two columns cover different lengths of time.',
    'cmp.noEarlierYear': 'There’s no earlier year in these books to compare with.',
    'cmp.monthsAndDays': '{months} and {days}',
    'cmp.months.one': '{count} month',
    'cmp.months.other': '{count} months',
    'cmp.days.one': '{count} day',
    'cmp.days.other': '{count} days',
    'pl.range': '{from} to {to}',
    'pl.compareGroup': 'Comparison: {from} to {to}',
    'pl.totalIncome': 'Total income',
    'pl.totalExpense': 'Total expense',
    'pl.netProfit': 'Net profit',
    'bs.title': 'Balance sheet',
    'bs.date': 'As at',
    'bs.compare': 'Compare with',
    'bs.compare.none': 'No comparison',
    'bs.compare.previousPeriodEnd': 'Previous period end',
    'bs.compare.sameDateLastYear': 'Same date last year',
    'bs.compare.date': 'A date…',
    'bs.compareDate': 'Comparison date',
    'bs.equityOut.title': 'Capital counted outside equity on this date: {count}',
    'bs.equityOut.underLiabilities': 'under Liabilities',
    'bs.equityOut.underAssets': 'under Assets',
    'bs.equityOut.countDebt': 'as debt',
    'bs.equityOut.countAssets': 'against assets',
    'bs.equityOut.countBoth': 'as debt or against assets',
    'bs.equityOut.way': 'These are equity by their names, but this sheet counts them {counting}. Nothing posted is wrong. Your accountant moves each balance with a journal entry to an equity account; the agent can draft it for approval. Then the old account can be disabled.',
    'bs.equityOut.wayNoGroupOwner': 'These are equity by their names, but this sheet counts them {counting}. Your chart has no Equity group to move them to yet: add one first, then your accountant moves each balance with a journal entry.',
    'bs.equityOut.wayNoGroupApprover': 'These are equity by their names, but this sheet counts them {counting}. The chart has no Equity group to move them to yet: the owner adds one first, then the accountant moves each balance with a journal entry.',
    'bs.equityOut.addButton': 'Add an Equity group…',
    'bs.equityOut.reason': 'Equity group added from the Balance Sheet',
    'bs.equityOut.added': 'Equity group {group} added. Nothing was moved.',
    'bs.equityOut.alreadyThere': 'The Equity group was already there.',
    'bs.equityOut.movedSince': '{account} counted outside equity on this date ({balance}); its balance has been moved since.',
    'bs.equityOut.dialogTitle': 'Add an Equity group',
    'bs.equityOut.dialogWhat': 'This adds to the chart of accounts, for good:',
    'bs.equityOut.dialogNothingMoves': 'Nothing is moved or posted. Your existing accounts stay where they are.',
    'bs.equityOut.dialogNext': 'Next, your accountant moves each balance with a journal entry to one of these accounts.',
    'bs.equityOut.addSend': 'Add the Equity group',
    'bs.balanced': 'Balanced: assets {assets} = liabilities and equity {both}.',
    'bs.unbalanced':
      'Not balanced: assets {assets}, liabilities and equity {both}.',
    'bs.compareUnbalanced': 'The comparison as at {date} does not balance.',
    'bs.asAt': 'As at {date}, the period from {start}.',
    'bs.compareAsAt': 'compared with {date}',
    'bs.balance': 'Balance at {date}',
    'bs.asset': 'Assets',
    'bs.liability': 'Liabilities',
    'bs.equity': 'Equity',
    'bs.totalAsset': 'Total assets',
    'bs.totalLiability': 'Total liabilities',
    'bs.totalEquity': 'Total equity',
    'bs.totalLiabilityAndEquity': 'Total liabilities and equity',
    'bs.profitBroughtForward': 'Profit brought forward',
    'bs.profitForPeriod': 'Profit for the period',
    'chart.empty': 'Nothing is booked this year yet.',
    'chart.emptyNext':
      'Ask your agent to record your invoices and bills; they show here once you approve them.',
    'chart.emptyLink': 'Open Approvals',
    'chart.range':
      '{from} to {to}, in {currency}. From the profit and loss and the bank ledgers.',
    'chart.range.owner': '{from} to {to}, in {currency}. From your books.',
    'chart.notStarted': 'The fiscal year has not started yet.',
    'chart.incomeExpense': 'Income and expenses by month',
    'chart.legend': 'Legend',
    'chart.income': 'Income',
    'chart.expense': 'Expenses',
    'chart.expenseHatched': 'Expenses (hatched)',
    'chart.figures': 'Show the figures',
    'chart.month': 'Month',
    'chart.netByMonth': 'Net profit by month',
    'chart.netHint': 'Above the line: profit. Below it, in red: loss.',
    'chart.net': 'Net profit',
    'chart.cashByMonth': 'Cash in the bank accounts at each month end',
    'chart.cashHint':
      'All the bank accounts above together, in the company currency.',
    'chart.noBank': 'No bank account in use yet.',
    'chart.bankFailed': 'The bank accounts could not be read (see above).',
    'chart.cash': 'Cash',
    'chart.monthEnd': 'Month end',
    'chart.total': 'Total',
    'gl.title': 'General ledger',
    'gl.documentType': 'Document type',
    'gl.anyType': 'Any',
    'gl.document': 'Document',
    'gl.emptyFiltered': 'Nothing from {from} to {to} matches the filters',
    'gl.emptyFilteredHelp': 'Clear the filters, or pick another period.',
    'gl.clear': 'Clear filters',
    'gl.opening': 'Opening balance',
    'gl.closing': 'Closing balance',
    'gl.totals': 'In the period',
    'gl.debitCredit': 'debit {debit}, credit {credit}',
    'gl.broughtForward': 'Brought forward',
    'gl.carriedForward': 'Carried forward',
    'gl.previous': 'Previous page',
    'gl.next': 'Next page',
    'gl.shown': 'Lines {first} to {last} of {count}',
    'filters.toggle': 'Filters',
    // Task ls1 (issue 148): the lists' search box.
    'search.approvals.label': 'Document number, party or request',
    'search.quotes.label': 'Quote number or customer',
    'search.orders.label': 'Order number, customer or supplier',
    'search.empty': 'Nothing matches “{text}”.',
    'search.emptyHelp':
      'Try part of the name or number. Capitals and accents don’t matter.',
    'search.clear': 'Clear search',
    'filters.set.one': '{count} filter set',
    'filters.set.other': '{count} filters set',
    'pager.label': 'Pages',
    'pager.range': '{first}–{last} of {total}',
    'pager.shown': 'Showing {first}–{last}',
    'state.loaded': 'Loaded',
    'state.notLoaded': 'Didn’t load',
    'state.failed': 'This didn’t load. Nothing was changed.',
    'report.emptyPeriod': 'Nothing posted from {from} to {to}',
    'report.emptyPeriodHelp': 'Pick another period.',
    'pl.emptyPeriod': 'No income or expenses from {from} to {to}',
    'gl.count.one': '{count} line',
    'gl.count.other': '{count} lines',
    'gl.balanceHint': 'Choose an account or a group to see its running balance.',
    'ledger.toTrialBalance': 'Open the trial balance',
    'gl.accountUnknown':
      'No account is called {account}: pick it from the list, or give its number.',
    'budgets.totalsFor': 'Totals for {range}.',
    'projects.unknown': 'No project has this name: remove it, or add another.',
    'settingsRow.change': 'Change',
    'settingsRow.changeLabel': 'Change {label}',
    'settingsRow.save': 'Save',
    'settingsRow.cancel': 'Cancel',
    'settingsRow.saved': 'Saved.',
    'settingsRow.notSaved': 'Not saved',
    'settingsRow.busy': 'Save or cancel this change first.',
    'settingsRow.agent': 'Set by your agent',
    'settingsRow.fixed': 'Fixed',
    'settingsRow.open': 'Open',
    'settingsRow.openLabel': 'Open {label}',
    // task set3 (issue 142): Settings' groups and the agent's read-only rows.
    'settings.second.short':
      'Whether someone else must approve a draft made in the approval pages.',
    'settings.second.same':
      'That is already the setting: choose the other one, or Cancel.',
    'settings.second.onChoice': 'On: someone else must approve',
    'settings.second.offChoice': 'Off: whoever made the draft may approve it',
    'settings.threshold.short':
      'Purchase orders above this wait for a Human’s approval.',
    'settings.threshold.noneChoice': 'None: no purchase order needs a sign-off',
    'settings.threshold.aboveChoice': 'Above an amount',
    'settings.threshold.zeroHelpRow':
      '0 means every purchase order with a positive total needs a sign-off.',
    'settings.threshold.same':
      'That is already the setting: change it, or Cancel.',
    'settings.zone.short': 'Times on these pages are shown in this zone.',
    'settings.orgType.short':
      'It decides the chart of accounts and the company’s reports.',
    'settings.orgType.short.owner': 'It decides your books, forms and taxes.',
    'settings.household.what':
      'Decides which book Pacioli keeps for the household business.',
    'settings.household.value': '{status}, from {date}',
    'settings.household.unset': 'Not set yet',
    'settings.cit.title': 'CIT return choices',
    'settings.cit.what':
      'Saved on the CIT return page: the accounts it leaves out or caps, and each year’s rate.',
    'settings.cit.open': 'CIT return',
    'settings.cit.rate': '{year}: rate {rate}%',
    'settings.who.title': 'Who approves',
    'settings.who.onlyYou': 'Only you ({name})',
    'settings.who.owner': 'the owner',
    'settings.lock.title': 'Books closed up to',
    'settings.lock.none': 'Not closed yet',
    'settings.lock.open': 'Month end',
    'settings.lock.what': 'Nothing dated on or before this day can post.',
    'settings.draftsFor.what':
      'Who counts as having asked for the agent’s drafts, for the second-approver rule.',
    'settings.owners.shareholder': '{party}: {shares} shares ({percent}%)',
    'settings.owners.noShareholders': 'No shareholders recorded yet',
    'settings.owners.partner': '{party}: {percent}',
    'settings.owners.partnerSplit':
      '{party}: {profit} of profit, {loss} of losses',
    'settings.owners.noPartners': 'No partners recorded yet',
    'settings.owners.charter':
      'In force from {date}: {use} of the surplus goes by use',
    'settings.owners.noCharter': 'No charter recorded yet',
    'settings.owners.members': 'Members',
    'settings.owners.membersValue':
      'The register of members and their capital.',
    'settings.owners.units': 'Units and owners',
    'settings.owners.unitsValue': 'The register of units and who owns each.',
    'settings.owners.associationUnset': 'Not chosen yet',
    'household.taxStatusChange': 'Change',
    'household.taxStatusChangeLabel': 'Change the tax status in Settings',
    'credentials.draftsFor.moved':
      'Whom the agent drafts for is set in Settings, under Approvals.',
    'credentials.draftsFor.movedLink': 'Open it in Settings',
    'settings.cit.nonDeductible.one': '{count} non-deductible account',
    'settings.cit.nonDeductible.other': '{count} non-deductible accounts',
    'settings.cit.interest.one': '{count} interest-expense account',
    'settings.cit.interest.other': '{count} interest-expense accounts',
    'settings.cit.interestIncome.one': '{count} interest-income account',
    'settings.cit.interestIncome.other': '{count} interest-income accounts',
    'settings.who.value.one': 'You ({name}) and {count} named approver',
    'settings.who.value.other': 'You ({name}) and {count} named approvers',
    'settings.group.tax': 'Tax',
    'settings.group.owners': 'Owners and members',
    'settings.group.approvals': 'Approvals',
    'settings.group.selling': 'Selling',
    'settings.group.stock': 'Stock',
    'settings.group.accounts': 'Accounts Pacioli posts to',
    'settings.group.people': 'Your agent and people',
    // Issue 362: the backups and their room.
    'settings.group.backups': 'Backups',
    'settings.backups.label': 'This company file',
    'settings.backups.automatic': 'Automatic copies: {count} · {size}',
    'settings.backups.otherFiles':
      'Other files Pacioli does not remove: {count} · {size}',
    'settings.backups.help':
      'The other files are not all copies of your books.',
    'settings.backups.checked': 'Checked {when}',
    'settings.backups.failed': 'Couldn’t check backup copies.',
    'settings.agentSet.notSet': 'Not set: ask your agent',
    'settings.agentSet.partPay.title': 'Part payments',
    'settings.agentSet.partPay.what':
      'On: an invoice can be paid in several payments. Off: each payment settles whole invoices.',
    'settings.agentSet.terms.title': 'Payment terms',
    'settings.agentSet.terms.what':
      'An invoice falls due this many days after its date, unless the customer or supplier has terms of their own.',
    'settings.agentSet.terms.value': 'Sales: {sales} · Purchases: {purchase}',
    'settings.agentSet.terms.none': 'due on the invoice date',
    'settings.agentSet.terms.noneAtAll':
      'None: no default; a customer’s or supplier’s own terms still apply',
    'settings.agentSet.numbers.title': 'Document numbers',
    'settings.agentSet.numbers.what':
      'The number the next document of each kind will take.',
    'settings.agentSet.numbers.line': '{type}: next {name}',
    'settings.agentSet.pricing.title': 'Discounts and pricing',
    'settings.agentSet.pricing.what':
      'Which price and discount tools invoices can use.',
    'settings.agentSet.pricing.value':
      'Pricing rules: {rules} · Coupons: {coupons} · Discounts: {discounts}',
    'settings.agentSet.till.title': 'Till',
    'settings.agentSet.till.what': 'Where cashiers take payments in person.',
    'settings.agentSet.stock.valuation': 'Stock valuation',
    'settings.agentSet.stock.valuationWhat':
      'How the cost of stock sold is worked out.',
    'settings.agentSet.stock.fixedWhy':
      'Fixed once stock has posted: changing it would revalue what is already in the books.',
    'settings.agentSet.stock.fifo': 'First in, first out (FIFO)',
    'settings.agentSet.stock.movingAverage': 'Moving average',
    'settings.agentSet.stock.location': 'Default location',
    'settings.agentSet.stock.locationWhat':
      'Where stock goes when a document names no place.',
    'settings.agentSet.stock.accounts': 'Stock accounts',
    'settings.agentSet.stock.accountsWhat':
      'Where stock receipts and sales are booked.',
    'settings.agentSet.stock.inHand': 'Stock in hand: {account}',
    'settings.agentSet.stock.notBilled': 'Received, not billed yet: {account}',
    'settings.agentSet.stock.cogs': 'Cost of goods sold: {account}',
    'settings.agentSet.acc.exchange': 'Exchange gain, loss and revaluation',
    'settings.agentSet.acc.exchangeWhat':
      'Where differences in exchange rates are booked.',
    'settings.agentSet.acc.gain': 'Gain: {account}',
    'settings.agentSet.acc.loss': 'Loss: {account}',
    'settings.agentSet.acc.revaluation': 'Revaluation: {account}',
    'settings.agentSet.acc.discount': 'Discounts',
    'settings.agentSet.acc.discountWhat': 'Where invoice discounts are booked.',
    'settings.agentSet.acc.writeOff': 'Write-off and round-off',
    'settings.agentSet.acc.writeOffWhat':
      'Where unpaid amounts you write off, and rounding, are booked.',
    'settings.agentSet.acc.writeOffLine': 'Write-off: {account}',
    'settings.agentSet.acc.roundOffLine': 'Round-off: {account}',
    'settings.agentSet.acc.payroll': 'Payroll mapping',
    'settings.agentSet.acc.payrollWhat':
      'How a payroll sheet’s columns are booked.',
    'settings.agentSet.people.agentKey': 'Agent key',
    'settings.agentSet.people.agentKeyValue':
      'How your agent signs in to these books.',
    'settings.agentSet.people.signIns': 'Sign-ins',
    'settings.agentSet.people.signInsValue': 'Named approvers and viewers.',
    'settings.agentSet.people.cashiers': 'Cashiers',
    'settings.agentSet.terms.days.one': '{count} day',
    'settings.agentSet.terms.days.other': '{count} days',
    'settings.agentSet.till.count.one': '{count} till',
    'settings.agentSet.till.count.other': '{count} tills',
    // task set3 P3b (Product/UX P3a): card clearing's saved line and value.
    'settings.cardClearing.on': 'Card clearing is on for “{method}”.',
    'settings.cardClearing.fees': 'Its fees post to {fees}.',
    // task set3 P3b (G3 S10e item 3): a foundation's refusals in words.
    'foundation.refused.notOnDay':
      'On {date} the company isn’t a private foundation, so no investment value is recorded for that day.',
    'foundation.refused.from': 'It is a private foundation from {date}.',
    'foundation.refused.notInYear':
      'In {year} the company isn’t a private foundation, so there’s no Form 990-PF figure to record.',
    'foundation.refused.noSuchYear':
      'No fiscal year of the company begins in {year}.',
    'foundation.refused.beforeTheForm':
      'The Form 990-PF figures don’t go back to {year}: choose a later year.',
    // task set3 P3: verifier P2 follow-ups.
    'settings.draftsFor.named': 'a named approver ({id})',
    // task set3 P3: card clearing, a change row.
    'settings.cardClearing.short':
      'Card sales wait on a clearing account until the processor’s payout reaches the bank.',
    'settings.cardClearing.short.owner': 'Money from card sales is kept apart until the card processor pays it into the bank.',
    'settings.cardClearing.alreadyOn':
      '“{method}” is already on card clearing: type another method, or Cancel.',
    // task set3 P3: an association's kind and late-fee rows.
    'settings.association.what':
      'Sets how the Form 1120-H preview measures the 85% homes test.',
    'settings.association.choose': 'Choose a kind, or Cancel.',
    'settings.association.same':
      'That is already the kind: choose the other one, or Cancel.',
    'lateFee.what':
      'The fee charged on an overdue assessment; your agent drafts late fees by this rule.',
    'lateFee.choice.none': 'No late fee',
    'lateFee.choice.charge': 'Charge a late fee',
    'lateFee.same': 'That is already the rule: change a field, or Cancel.',
    'lateFee.sameNone':
      'There is no rule to clear: choose Charge a late fee, or Cancel.',
    'company.title': 'Company',
    'company.notSet': 'Not set',
    'company.saved': 'Saved.',
    'company.unchanged': 'Nothing changed: this is what was already saved.',
    'company.savedReadFailed': '{saved} The page couldn’t read the settings again: reload it to see them.',
    'company.lapsed.one': '{count} approved invoice now needs approval again.',
    'company.lapsed.other': '{count} approved invoices now need approval again.',
    'company.lapsedNext': 'Ask your agent to request approval for them again.',
    'company.lapsedSee': 'See them in Approvals, under “Changed since request”',
    'company.lapse.address.one': 'Approved invoices that aren’t posted yet carry the company’s address. Saving a new one means {count} approved invoice will need approval again.',
    'company.lapse.address.other': 'Approved invoices that aren’t posted yet carry the company’s address. Saving a new one means {count} approved invoices will need approval again.',
    'company.lapse.taxCode.one': 'Approved invoices waiting to be posted print this tax code on their e-invoice. Saving a new one means {count} approved invoice will need approval again.',
    'company.lapse.taxCode.other': 'Approved invoices waiting to be posted print this tax code on their e-invoice. Saving a new one means {count} approved invoices will need approval again.',
    'company.lapse.email.one': 'Approved invoices waiting to be posted print this email on their e-invoice. Saving a new one means {count} approved invoice will need approval again.',
    'company.lapse.email.other': 'Approved invoices waiting to be posted print this email on their e-invoice. Saving a new one means {count} approved invoices will need approval again.',
    'company.lapse.name.one': 'Approved invoices waiting to be posted print this name on their e-invoice. Saving a new one means {count} approved invoice will need approval again.',
    'company.lapse.name.other': 'Approved invoices waiting to be posted print this name on their e-invoice. Saving a new one means {count} approved invoices will need approval again.',
    'company.name.label': 'Name',
    'company.name.help': 'On every invoice and report.',
    'company.name.field': 'New name',
    'company.tax.label.vn': 'Tax code (MST)',
    'company.tax.label.us': 'EIN',
    'company.tax.label.sg': 'UEN and GST registration number',
    'company.tax.label.in': 'GSTIN',
    'company.tax.label.pl': 'NIP',
    'company.tax.label.default': 'Tax code',
    'company.tax.help.vn': '10 digits, or 13 for a dependent unit, such as 0101234567 or 0101234567-001.',
    'company.tax.help.vnHousehold': '10 digits, 13 for a dependent unit, or the owner’s 12-digit personal identification number.',
    'company.tax.help.us': '9 digits, such as 12-3456789.',
    'company.tax.help.in': '15 characters, such as 27AAPFU0939F1ZV.',
    'company.tax.help.pl': '10 digits, such as 123-456-32-18.',
    'company.tax.refused.TAX_CODE_VN_SHAPE': 'A Vietnamese tax code (MST) is 10 digits, or 13 for a dependent unit, such as 0101234567 or 0101234567-001.',
    'company.tax.refused.TAX_CODE_VN_HOUSEHOLD_SHAPE': 'A household business’s tax code is 10 digits, 13 for a dependent unit, or the owner’s 12-digit personal identification number.',
    'company.tax.refused.TAX_CODE_EIN_SHAPE': 'An EIN is 9 digits, such as 12-3456789.',
    'company.tax.refused.TAX_CODE_GSTIN_SHAPE': 'This isn’t a GSTIN: one is 15 characters (the state code, the PAN, the entity number, a letter or digit, and a check character), such as 27AAPFU0939F1ZV.',
    'company.tax.refused.TAX_CODE_NIP_SHAPE': 'A NIP is 10 digits, such as 123-456-32-18.',
    'company.tax.refused.TAX_CODE_NIP_CHECK': 'This NIP’s last digit doesn’t match the others, so a digit is wrong. Check it against the company’s registration.',
    'company.tax.sgValue': 'UEN {uen} · GST registration number {gst}',
    'company.tax.what': 'Printed on every invoice and return.',
    'company.tax.whatSg': 'Printed on tax invoices and the GST F5 return.',
    'company.tax.emptyClears': 'Leave it empty to remove it.',
    'company.emptyClears': 'Leave it empty to remove it.',
    'company.address.label': 'Address',
    'company.address.help': 'Printed on every invoice.',
    'company.address.addressLine1': 'Address line 1',
    'company.address.addressLine2': 'Address line 2 (optional)',
    'company.address.city': 'City or town',
    'company.address.state': 'State or province (optional)',
    'company.address.postalCode': 'Postal code (optional)',
    'company.address.country': 'Country',
    'company.address.required': 'Fill this in.',
    'company.email.label': 'Email',
    'company.email.help': 'Printed on invoices, so customers can write back.',
    'company.phone.label': 'Phone',
    'company.phone.help': 'Printed on invoices.',
    'company.country.label': 'Country',
    'company.currency.label': 'Currency',
    'company.fiscalYear.label': 'Fiscal year',
    'company.fiscalYear.value': '{start} to {end}',
    'company.fiscalYear.why': 'Set when the company was made. Every year runs the same months.',
    'company.chart.label': 'Chart of accounts',
    'company.chart.why': 'It comes with the organization type.',
    'company.fixedWhy': 'Set when the company was made.',
    'company.zone.countryChosen': 'Save to use the country’s time zone.',
    'company.zone.utcChosen': 'Save to go back to UTC.',
    'company.orgType.pickAnother': 'Choose a type other than the one the company has.',
    'company.log.change': '{what}: {before} → {after}',
    'company.log.noChange': 'Company details: no change',
    'needsYou.heading': 'Needs you',
    'needsYou.none': 'Nothing needs you right now.',
    'needsYou.actionName': '{action}: {title}',
    'statusBand.label': 'Where your books are',
    'nav.bank': 'Bank',
    'nav.vat': 'VAT lists',
    'nav.activity': 'Agent activity',
    'period.from': 'From',
    'period.to': 'To',
    'period.apply': 'Show',
    'period.toBeforeFrom': 'To is before From.',
    'date.placeholder': 'YYYY-MM-DD',
    'date.pick': 'Pick a date',
    'date.format': 'Type the date as {pattern}, for example 2026-12-31.',
    'date.noSuchDay':
      "There's no such day as {date}. Type a date that exists, for example 2026-12-31.",
    'statement.columns': 'Columns',
    'statement.columns.none': 'One column',
    'statement.columns.monthly': 'By month',
    'statement.columns.quarterly': 'By quarter',
    'statement.columns.yearly': 'By year',
    'statement.columns.costCenter': 'By cost centre',
    'statement.columns.project': 'By project',
    'statement.cooperative': 'Cooperatives must use Circular 71/2024 for years from 2025. The statements here follow Circular 133. Don’t file them.',
    'statement.frame': '{title}: scrolls sideways when wider than the page',
    'statement.openLedger': '{amount}: the ledger of {account}, {column}',
    'statement.openPl': '{amount}: the profit and loss behind it, {column}',
    'pl.withClosingEntries':
      'Closing entries are counted here, as the balance sheet counts them.',
    'cf.tieOut':
      'Cash at the start {opening} + net change {change} = cash at the end {closing}, as the cash accounts say.',
    'cf.tieOutBroken':
      "Cash at the start {opening} + net change {change} isn't the cash at the end, {closing}, that the cash accounts say. Check the classification below.",
    'cf.tieOutBrought':
      'Cash at the start {opening} + opening balances brought in {brought} + net change {change} = cash at the end {closing}, as the cash accounts say.',
    'cf.tieOutBroughtBroken':
      "Cash at the start {opening} + opening balances brought in {brought} + net change {change} isn't the cash at the end, {closing}, that the cash accounts say. Check the classification below.",
    'cf.tieOutEntry': '{entry}, {date}',
    'cf.openingIncludesOne': "{amount} (includes {entries}'s opening balances)",
    'cf.openingIncludesMany':
      '{amount} (includes the opening balances of {entries})',
    'cf.tieOutColumns': 'How each column adds up',
    'cf.tieOutColumnsBroken': "How each column adds up: one doesn't tie out",
    'side.dr': 'Dr',
    'side.cr': 'Cr',
    'home.waitingCount': '{what} waiting',
    // #86 S4 (lead r173): how many of them changed since the request.
    'list.and': ' and ',
    'count.batch.one': '{count} batch',
    'count.batch.other': '{count} batches',
    'count.single.one': '{count} single approval',
    'count.single.other': '{count} single approvals',
    'count.document.one': '{count} document',
    'count.document.other': '{count} documents',
    'posting.next': 'Approved. The agent posts it next ({tool}).',
    'posting.advancing':
      'Posted {posted} of {documents}. The agent posts the rest ({tool}).',
    'summary.cancel': 'cancellation',
    'summary.agentReason': 'Agent: {reason}',
    'summary.agentReasonHint':
      'The agent’s reason when it created this entry. It is not part of the content you approve.',
    'tb.title': 'Trial balance',
    'tb.format': 'Layout',
    'tb.format.plain': 'Accounts',
    'tb.format.tt133': 'TT133 (Bảng CĐSPS)',
    'tb.col.account': 'Account',
    'tb.col.opening': 'Opening',
    'tb.col.period': 'In the period',
    'tb.col.closing': 'Closing',
    'tb.empty': 'No postings in this period.',
    'tb.unbalanced':
      'The trial balance does not balance. Tell the developers; the books need checking.',
    'ledger.title': 'Ledger',
    'ledger.pick': 'Open an account from the trial balance.',
    'ledger.opening': 'Opening balance',
    'ledger.openingEntry': 'Opening entry',
    'ledger.openingIncludes': 'includes the opening entry',
    'ledger.closing': 'Closing balance',
    'ledger.totals': 'Totals for the period',
    'ledger.empty': 'No postings on this account in the period.',
    'ledger.filters': 'As the statement counts it:',
    'ledger.filter.costCenter': 'cost centre {name}',
    'ledger.filter.noCostCenter': 'no cost centre',
    'ledger.filter.project': 'project {name}',
    'ledger.filter.noProject': 'no project',
    'ledger.filter.closingExcluded': 'closing entries left out',
    'ledger.filter.sinceFiscalYear':
      'opening from {date}, the start of the fiscal year',
    'ledger.filter.movement': 'movement in the period {amount}',
    'ledger.filter.inCashFlow': '(in the cash flow: {amount})',
    'ledger.filter.clear': 'Show the whole ledger',
    'ledger.col.date': 'Date',
    'ledger.col.document': 'Document',
    'ledger.col.party': 'Party',
    'ledger.col.remark': 'Remark',
    'ledger.col.balance': 'Balance',
    'ledger.col.foreign': 'Amount ({currency})',
    'ledger.col.foreignBalance': 'Balance ({currency})',
    'ledger.problems':
      'This ledger does not add up as returned. Tell the developers.',
    'ledger.problemRunning': 'The running balance is wrong at {doc} ({date}).',
    'ledger.problemTotals': 'The totals are not the sum of the lines.',
    'ledger.problemClosing':
      'The closing balance is not the opening plus the lines.',
    'ledger.problemRunningForeign':
      'The running foreign-currency balance is wrong at {doc} ({date}).',
    'ledger.problemClosingForeign':
      'The foreign-currency closing balance is not the opening plus the lines.',
    'ledger.group':
      'A group account: the lines of its leaf accounts ({accounts}).',
    'ledger.groupOwn':
      'Also lines posted on the group itself or on a subgroup: {accounts}.',
    'docStatus.Draft': 'Draft',
    'docStatus.Submitted': 'Posted',
    'docStatus.Cancelled': 'Cancelled',
    'docStatus.Paid': 'Posted · paid',
    'docStatus.Unpaid': 'Posted · unpaid',
    'docStatus.PartlyPaid': 'Posted · partly paid',
    'docStatus.Applied': 'Posted · applied',
    'docStatus.RefundDue': 'Posted · refund due',
    'docStatus.Refunded': 'Posted · refunded',
    'docStatus.RefundDue.supplier': 'Posted · refund to receive',
    'docStatus.Refunded.supplier': 'Posted · refund received',
    'docType.SalesInvoice': 'Sales invoice',
    'docType.SalesInvoice.return': 'Credit note',
    'docType.PurchaseInvoice': 'Purchase invoice',
    'docType.PurchaseInvoice.return': 'Debit note',
    'docType.Payment': 'Payment',
    'docType.Payment.Receive': 'Payment received',
    'docType.Payment.Pay': 'Payment made',
    'docType.JournalEntry': 'Journal entry',
    'docType.Shipment': 'Shipment',
    'docType.PurchaseReceipt': 'Purchase receipt',
    'docType.StockMovement': 'Stock movement',
    'docType.StockMovement.MaterialReceipt': 'Material receipt',
    'docType.StockMovement.MaterialIssue': 'Material issue',
    'docType.StockMovement.MaterialTransfer': 'Stock transfer',
    'docType.StockMovement.Manufacture': 'Manufacture',
    'docType.SalesQuote': 'Quote',
    'docType.Shipment.return': 'Sales return',
    'docType.PurchaseReceipt.return': 'Purchase return',
    'paymentType.Receive': 'Money in',
    'paymentType.Pay': 'Money out',
    'page.notFound':
      'This can’t be found: it may have been discarded, or the link is out of date.',
    'docPage.draft': 'A draft: it has posted nothing.',
    'docPage.cancelled':
      'Cancelled: its postings were reversed (struck through below).',
    'docPage.ledger': 'Ledger entries',
    'docPage.noLedger': 'No ledger entries.',
    'docPage.reverted':
      'Struck-through rows were reversed by the cancellation.',
    'docPage.approvals': 'Approvals',
    'docPage.noApprovals': 'No approval names this document.',
    'docPage.inBatch': 'document {position} of {count} in the batch',
    'docPage.settlements': 'Settlements',
    'docPage.settledBy': 'Settled by journal entries:',
    'docPage.notSettledByJe': 'No posted journal entry settles this invoice.',
    // Issue 231: the Related records card and the link picker.
    'linkedRecords.title': 'Related records',
    'linkedRecords.bankLine': 'Bank line',
    'linkedRecords.how.settles': 'Settles',
    'linkedRecords.how.settlesLine': 'Settles (line {line})',
    'linkedRecords.how.revalues': 'Revalues',
    'linkedRecords.how.revaluesLine': 'Revalues (line {line})',
    'linkedRecords.how.corrects': 'Corrects the discount of',
    'linkedRecords.how.linked': 'Linked',
    'linkedRecords.how.bankLine': 'From the bank',
    'linkedRecords.how.linkedHere': 'Linked from',
    'linkedRecords.how.correctedBy': 'Discount corrected by',
    'linkedRecords.how.movesPartOf': 'Moves to a later year a part of',
    'linkedRecords.how.partMovedBy': 'Part moved to a later year by',
    'linkedRecords.total': 'total {amount}',
    'linkedRecords.totalWord': 'total',
    'linkedRecords.col.how': 'How',
    'linkedRecords.col.record': 'Record',
    'linkedRecords.col.date': 'Date',
    'linkedRecords.col.detail': 'Party or remark',
    'linkedRecords.col.amount': 'Amount',
    'linkedRecords.col.signed': 'Part of the approval',
    'linkedRecords.status.draft': 'draft',
    'linkedRecords.status.cancelled': 'cancelled',
    'linkedRecords.status.missing': 'gone',
    'linkedRecords.change.added': 'added since the request',
    'linkedRecords.change.removed': 'removed since the request',
    'linkedRecords.changedSince': 'The links changed after approval was asked, so the request is stale. Below are the links it signed, with the changes marked.',
    'linkedRecords.signed': 'Part of the approval',
    'linkedRecords.notSigned': 'Not part of the approval',
    'linkedRecords.hint.form': 'Optional: link the invoice, payment, entry or bank line this entry adjusts, so whoever approves it sees why.',
    'linkedRecords.hint.own': 'Nothing is linked yet. Link the invoice, payment, entry or bank line this entry adjusts, so whoever approves it sees why.',
    'linkedRecords.hint.agent': 'Nothing is linked: no record says what this entry adjusts. {agent} drafted it and links its records.',
    'linkedRecords.hint.person': 'Nothing is linked: no record says what this entry adjusts. {person} drafted it and can link its records.',
    'linkedRecords.hint.unknown': 'Nothing is linked: no record says what this entry adjusts.',
    'linkedRecords.pick.title': 'Link records',
    'linkedRecords.pick.type': 'Type of record',
    'linkedRecords.pick.search': 'Find a posted record',
    'linkedRecords.pick.searchHelp': 'Searches posted records by number, party or amount.',
    'linkedRecords.pick.searching': 'Searching…',
    'linkedRecords.pick.none': 'No posted record matches.',
    'linkedRecords.pick.add': 'Link {name}',
    'linkedRecords.pick.remove': 'Remove {name}',
    'linkedRecords.pick.chosen': 'To link',
    'linkedRecords.pick.max': 'At most 20 linked records.',
    'linkedRecords.pick.save': 'Save links',
    'linkedRecords.pick.saving': 'Saving…',
    'linkedRecords.pick.saved': 'Links saved. If approval was already asked, ask again: the request is stale now.',
    'linkedRecords.refused.JOURNAL_LINK_NOT_FOUND': 'There is no such record.',
    'linkedRecords.refused.JOURNAL_LINK_TWICE': 'Linked already.',
    'linkedRecords.refused.JOURNAL_LINK_TOO_MANY': 'At most 20 linked records.',
    'linkedRecords.refused.JOURNAL_LINK_DRAFT': "A draft can't be linked: link it once it is posted.",
    'linkedRecords.refused.JOURNAL_LINK_SELF': "An entry can't link itself.",
    'linkedRecords.refused.JOURNAL_LINK_SETTLED_BY_LINE': 'A line of this entry settles or revalues it already, so it is related without a link.',
    'linkedRecords.refused.JOURNAL_LINK_BANK_LINE': "This entry's own bank line is related already, without a link.",
    'linkedRecords.refused.JOURNAL_LINK_CORRECTS': 'This entry corrects its discount, so it is related already, without a link.',
    'linkedRecords.refused.notLinked': 'Not linked: {message}',
    'ownFiles.attach': 'Attach a file',
    'ownFiles.types': 'PDF, PNG, JPEG, WebP, XML, CSV or Excel, at most 10 MB each.',
    'ownFiles.none': 'No files yet. Attach what this draft was made from (a receipt, an invoice, a sheet) for the approver to check.',
    'ownFiles.sending': 'Attaching {n} of {count}: {file}',
    'ownFiles.attached': 'Files attached: {count}.',
    'ownFiles.already': '{file} is already attached, as {as}: nothing was sent again.',
    'ownFiles.renamed': 'This draft already has a file named {file}, so the new one was attached as {as}.',
    'ownFiles.chipRenamed': '{file} is chosen already, so this one will be attached as {as}.',
    'ownFiles.chosenAgain': '{file} is chosen already.',
    'ownFiles.removed': '{file} removed from the draft.',
    'ownFiles.putBackAs': '{file} is back: the same file as before, so nothing approved changes.',
    'ownFiles.notAttached': 'These files were not attached:',
    'ownFiles.pick.type': 'This type isn’t taken. Make it a PDF, or use an image, XML, CSV or Excel file.',
    'ownFiles.pick.size': 'Larger than 10 MB. Make it smaller (a PDF at a lower resolution, or split it) and attach it again.',
    'ownFiles.pick.empty': 'The file is empty.',
    'ownFiles.remove': 'Remove',
    'ownFiles.removeNamed': 'Remove {file}',
    'ownFiles.missing': 'Missing',
    'ownFiles.missingOwn': 'The file is gone from the company’s folder. Its record and hash are intact: put back a copy with this SHA-256, or remove it.',
    'ownFiles.missingOther': 'The file is gone from the company’s folder. It can only come back from a copy that has this SHA-256.',
    'ownFiles.putBack': 'Put the file back',
    'ownFiles.putBackNamed': 'Put {file} back',
    'ownFiles.signedMissing': 'A file this approval signed is missing from the company’s folder. What was signed is intact (its hash); the copy is gone.',
    'ownFiles.waiting': 'A request for approval waits on this draft. Changing its files or linked records sends it back for approval.',
    'ownFiles.ask.title': 'Approval',
    'ownFiles.ask.stale': 'The draft changed since its last request, so that request can no longer post it. Ask again.',
    'ownFiles.refused.notYours': 'Only who drafted it changes its files here.',
    'ownFiles.refused.notSame': 'Not the same file: its SHA-256 differs from the one this draft names. Nothing was sent.',
    'ownFiles.missingPosted': 'The file is gone from the company’s folder. The posted record and its hash are intact: put back a copy with this SHA-256; nothing the record says changes.',
    'ownFiles.refused.notSamePosted': 'Not the same file: its SHA-256 differs from the one this record names. Nothing was stored.',
    'ownFiles.refused.type': 'This type isn’t taken. Make it a PDF, or use an image, XML, CSV or Excel file.',
    'ownFiles.refused.mismatch': 'Its content isn’t what its name says (the first bytes don’t match). Save it again in its own format.',
    'ownFiles.refused.size': 'Larger than 10 MB. Make it smaller and attach it again.',
    'ownFiles.refused.notDraft': 'It isn’t a draft any more: files are attached to drafts only.',
    'ownFiles.onDraftPage': 'A request for approval now exists: change its files on the draft’s page, which says what a change does to the request.',
    'ownFiles.openDraft': 'Open the draft',
    'ownFiles.attachedBy': 'Attached by {who}',
    'ownFiles.attachedAtBy': 'Attached {at} by {who}',
    'ownFiles.putBackBy': 'Put back by {who}',
    'ownFiles.putBackAtBy': 'Put back {at} by {who}',
    'settles.label': 'Settles',
    'settles.party': 'All for {party}',
    // Issue 317: a refund of a credit or debit note, and what to check first.
    'settles.titleRefund': 'What this refund settles',
    'settles.thisRefund': 'This refund',
    'settles.thisTie': 'Tied by this',
    'settles.payBack.now': 'To pay back now',
    'settles.payBack.after': 'To pay back after',
    'settles.payBack.stillOwed': 'Still to pay back',
    'settles.getBack.now': 'To get back now',
    'settles.getBack.after': 'To get back after',
    'settles.getBack.stillOwed': 'Still to get back',
    'settles.overRefund': 'Refunds {amount} more than is left to refund',
    'settles.before': 'Refunded before: {doc}, {date}, {amount}',
    'settle.tiedBy': 'tied by {entry}',
    'refundCheck.title': 'Check this refund before you approve',
    'refundCheck.batchTitle': 'Check these {count} refunds before you approve',
    'refundCheck.see': 'See what to check',
    'refundCheck.maybe.customer': '{party} may have been refunded already: {doc} of {date} paid them {amount} and isn’t tied to a credit note.',
    'refundCheck.maybe.supplier': '{party} may have paid you back already: {doc} of {date} brought in {amount} and isn’t tied to a debit note.',
    'refundCheck.less.customer': 'Unpaid invoices aside, {account} shows {owed} owed to {party}, less than the {notes} their credit notes say.',
    'refundCheck.less.supplier': 'Unpaid bills aside, {account} shows {owed} owed to you by {party}, less than the {notes} their debit notes say.',
    'refundCheck.also.customer': '{doc} of {date} also paid {party} {amount} and isn’t tied to a credit note. Check that it wasn’t this refund.',
    'refundCheck.also.supplier': '{doc} of {date} also brought in {amount} from {party} and isn’t tied to a debit note. Check that it wasn’t this refund.',
    'refundCheck.left': '{left} of it isn’t tied.',
    'refundCheck.sameAmount': '{doc} of {date} already refunded {note} with the same amount, {amount}. Check that this isn’t the same refund.',
    'refundCheck.unposted.customer': 'Another refund to {party} {state}: {doc} of {date}, {amount}. Check that it isn’t the same one.',
    'refundCheck.unposted.supplier': 'Another refund from {party} {state}: {doc} of {date}, {amount}. Check that it isn’t the same one.',
    'refundCheck.unpostedTie.customer': 'Another entry that ties a refund to {party} {state}: {doc} of {date}, {amount}. Check that it isn’t for the same refund.',
    'refundCheck.unpostedTie.supplier': 'Another entry that ties a refund from {party} {state}: {doc} of {date}, {amount}. Check that it isn’t for the same refund.',
    'refundCheck.state.drafted': 'is drafted too',
    'refundCheck.state.waiting': 'is waiting for approval too',
    'refundCheck.state.approved': 'is approved and not posted yet',
    'refundCheck.state.inBatch': 'is in this batch too',
    'refundCheck.toRefund.customer': 'This payment names no credit note. Still to refund to {party}: {notes}.',
    'refundCheck.toRefund.supplier': 'This payment names no debit note. Still to get back from {party}: {notes}.',
    'refundCheck.noneToRefund.customer': 'This payment names no credit note, and none of {party}’s is still to be refunded.',
    'refundCheck.noneToRefund.supplier': 'This payment names no debit note, and {party} owes nothing back on any.',
    'refundCheck.unexplained.customer': 'The account still shows {owed} owed to {party}. Check that {doc} wasn’t for something else, such as a deposit.',
    'refundCheck.unexplained.supplier': 'The account still shows {owed} owed to you by {party}. Check that {doc} wasn’t for something else, such as a deposit.',
    'refundCheck.tie': 'No money moves. {doc} of {date} was the refund of {note}.',
    'refundCheck.heldTax': 'This moves {amount} of tax held until payment on {date}, not on {due}, when it fell due. If the tax return for that period is already filed, ask your accountant.',
    'refundCheck.withheldTax': '{amount} is left on the debit note after this. It may be the tax you withheld from {party}. Don’t ask them for it and don’t write it off: ask your accountant.',
    'refundCheck.short.others': 'There may be another refund for {party}.',
    'refundCheck.short.deposit': '{doc} may have been for something else than a refund to or from {party}.',
    'refundCheck.short.notes': 'This names no credit or debit note, and {party} has some still to refund.',
    // #69 D1 (ui r124): an invoice's payments and credits, its history.
    'settle.title': 'Payments and credits',
    'settle.titleNote': 'Applied and refunded',
    'settle.applied': 'Took {amount} off',
    'settle.none': 'Nothing paid or credited yet.',
    'settle.noneNote': 'Nothing refunded yet.',
    'settle.col.date': 'Date',
    'settle.col.document': 'Document',
    'settle.col.how': 'How',
    'settle.col.amount': 'Amount',
    'settle.col.inCurrency': 'In {currency}',
    'settle.kind.payment': 'Payment',
    'settle.kind.creditNote': 'Credited',
    'settle.kind.journal': 'Journal entry',
    'settle.kind.revaluation': 'Restated at the closing rate',
    'settle.kind.loyalty': 'Loyalty points',
    'settle.owed': 'Still owed',
    'settle.owedBack': 'Still owed back',
    'settle.due': 'Due {date}',
    'settle.noTie':
      "These lines don't add up to what is still owed. The figure shown is the one the books hold: check the invoice before relying on it.",
    'settle.waiting': 'Not posted yet:',
    'settle.review.payment': 'Review the payment',
    'settle.review.creditNote': 'Review the credit note',
    'settle.review.journal': 'Review the journal entry',
    'settle.review.revaluation': 'Review the revaluation',
    'settle.review.approval': 'Review the approval',
    'settle.waitingPending': 'Waiting for your approval',
    'settle.waitingApproved': 'Approved: your agent posts it next',
    'settle.waitingRejected': 'Rejected',
    'settle.noApproval': 'No approval open',
    'settle.seeApproval': 'See the approval',
    'history.title': 'History',
    'history.drafted': 'Drafted',
    'history.requested': 'Approval asked',
    'history.requestedAgain': 'Approval asked again',
    'history.approved': 'Approved',
    'history.rejected': 'Rejected',
    'history.posted': 'Posted',
    'history.cancelled': 'Cancelled',
    'history.confirmed': 'Confirmed',
    'history.by': 'by {by}',
    'history.byUnknown': "who drafted it isn't recorded",
    'settle.overdue.one': '{count} day overdue',
    'settle.overdue.other': '{count} days overdue',
    'bank.title': 'Bank',
    'bank.col.account': 'Account',
    'bank.col.ledger': 'Ledger balance',
    'bank.col.ledger.owner': 'In your books',
    'bank.col.statement': 'Statement balance',
    'bank.col.state': 'Reconciliation',
    'bank.col.description': 'Description',
    'bank.col.in': 'Money in',
    'bank.col.out': 'Money out',
    'bank.col.match': 'Matched to',
    'bank.differs': 'Differs by {difference}',
    'bank.matches': 'Reconciles',
    'bank.noStatement': 'No statement yet',
    'bank.noBalances': 'Statement imported without balances',
    'bank.ledgerAt': 'Books on {date}: {balance}',
    'bank.drafted': 'draft, not posted yet',
    'bank.unreconciledCount': 'Statement lines not matched yet: {count}',
    'bank.lines': 'Statement lines: {account}',
    'bank.status.all': 'All',
    'bank.status.unreconciled': 'Not matched',
    'bank.status.reconciled': 'Matched',
    'bank.unmatched': 'Not matched',
    'bank.reconciled': 'Reconciled',
    'bank.pick': 'Choose an account to see its statement lines.',
    'cardClearing.title': 'Card takings waiting',
    'cardClearing.what': 'Card sales wait on a clearing account until the card processor pays them out to the bank. This page shows what is still waiting, and drafts the payout from the bank line it came in on.',
    'cardClearing.what.owner': 'Money from card sales waits here until the card processor pays it into the bank. This page shows what is still waiting, and drafts the payout from the bank line it came in on.',
    'cardClearing.none': 'No card method yet. The owner turns card clearing on in Settings.',
    'cardClearing.method': 'Card method',
    'cardClearing.pickMethod': 'Choose a card method.',
    'cardClearing.state.on': '{method} is on card clearing: its takings wait on {account}.',
    'cardClearing.state.noAccount': '{method} posts to no account, so card clearing isn’t on for it.',
    'cardClearing.state.never': '{method} posts to {account}, which isn’t a clearing account: card clearing was never turned on for it.',
    'cardClearing.state.moved': '{method} now posts to {account}, not to its clearing account {clearing}: it was moved off card clearing.',
    'cardClearing.noneOn': 'No card method is on card clearing yet:',
    'cardClearing.turnOn': 'The owner turns card clearing on',
    'cardClearing.inSettings': 'in Settings.',
    'cardClearing.cardName': 'Card',
    'cardClearing.cardNameBoth': 'Card',
    'cardClearing.draftedHelp': 'Each is approved on its own page, then posted from there; until it is posted, its takings still count as waiting.',
    'cardClearing.asOf': 'On',
    'cardClearing.on': '{method}: card takings on {account}',
    'cardClearing.balance': 'Balance on {date}',
    'cardClearing.available': 'Can still be paid out',
    'cardClearing.oldest': 'The oldest takings still waiting are from {date}: {days} days ago.',
    'cardClearing.nothingWaiting': 'Nothing is waiting: every day’s takings are paid out.',
    'cardClearing.days': 'Days with takings still waiting, oldest first',
    'cardClearing.col.date': 'Day of the sales',
    'cardClearing.col.taken': 'Taken',
    'cardClearing.col.waiting': 'Still waiting',
    'cardClearing.drafted': 'Payouts drafted, not posted yet',
    'cardClearing.draftedLine': 'on {date}: {gross}',
    'cardClearing.payout.title': 'Draft the payout',
    'cardClearing.payout.what': 'When the processor’s payout reaches the bank, pick its line on the bank statement. The payout is drafted and waits for approval: nothing posts until it is approved.',
    'cardClearing.payout.bank': 'Bank account it came in on',
    'cardClearing.payout.pickBank': 'Choose the bank account',
    'cardClearing.payout.noBank': 'There’s no bank account to choose: a card method’s clearing account isn’t offered, because the payout moves the money out of it into the bank. Your agent adds the bank account the processor pays into.',
    'cardClearing.payout.line': 'The payout’s line on the statement',
    'cardClearing.payout.noLines': '{bank} has no unmatched money-in line. Import the statement with the payout first.',
    'cardClearing.payout.lineMissing': 'Pick the payout’s line.',
    'cardClearing.payout.fees': 'Processor’s fees taken from it (optional)',
    'cardClearing.payout.feesHelp': 'The line’s amount plus the fees comes off the clearing account; the fees post to card clearing’s fee account.',
    'cardClearing.payout.feesBad': 'An amount, e.g. 12.50.',
    'cardClearing.payout.remark': 'Note (optional)',
    'cardClearing.payout.send': 'Draft the payout',
    'cardClearing.payout.done': 'Payout {name} drafted for {date}: {gross} off {account}, {net} to {bank}, fees {fees}.',
    'cardClearing.payout.waits': 'It waits for approval as {id}; nothing is posted yet.',
    'cardClearing.payout.open': 'Open the approval',
    'cardClearing.payout.second': 'This company requires a second approver, so someone other than you decides it.',
    'cardClearing.line.drafted': 'already matched to a draft',
    'cardClearing.line.reconciled': 'already reconciled',
    'cardClearing.refused.aboveClearing': 'A payout of {gross} on {date} is more than {account} can still pay out: {available}. Its balance is {balance}, and the lowest it reaches from {date} on is {lowest}, on {lowestOn}. More can’t come out than was taken in; a chargeback or a reserve is its own journal entry. Nothing was drafted.',
    'cardClearing.refused.aboveClearingDrafted': 'A payout of {gross} on {date} is more than {account} can still pay out: {available}. Its balance is {balance}, the lowest it reaches from {date} on is {lowest}, on {lowestOn}, and {drafted} is already drafted as payouts. More can’t come out than was taken in; a chargeback or a reserve is its own journal entry. Nothing was drafted.',
    'cardClearing.refused.lineNotOpen': 'That bank line is {status}: a payout is drafted from an unmatched line only. Nothing was drafted.',
    'cardClearing.refused.notCard': '“{method}” isn’t a card method: Cash, Bank and Transfer, and a method that takes cash, aren’t card money. Leave the name empty to use “Card”, or name a second processor, e.g. “Card (Processor B)”. Nothing was changed.',
    'cardClearing.refused.methodInSession': 'The method “{method}” has payments in till sessions not posted yet: {sessions}. Close and post them first, then turn card clearing on. Nothing was changed.',
    'cardClearing.refused.tillOpen': 'The till has session {session} not posted. Close and post it first, then turn card clearing on. Nothing was changed.',
    'cardClearing.refused.accountClosed': '{account} is closed, so card takings can’t wait on it or under it. Open it again in the chart of accounts, or ask your accountant. Nothing was changed.',
    'cardClearing.refused.notClearing': '{account} is there, but card takings can’t wait on it: a clearing account is a Bank-type asset account that isn’t a heading. Change it in the chart of accounts, or ask your accountant. Nothing was changed.',
    'cardClearing.refused.notFee': '{account} is there, but card fees can’t post to it: a fee account is an expense account that isn’t a heading. Change it in the chart of accounts, or ask your accountant. Nothing was changed.',
    'cardClearing.refused.parentHasPostings': 'Card clearing’s account goes under {account}, which has postings of its own, so it can’t hold a sub-account. Ask your accountant where card takings should go. Nothing was changed.',
    'cardClearing.refused.parentIsClearing': '{account} is kept as one Bank-type account where card takings go, so a second processor’s account can’t go under it. Ask your accountant where its card takings should go. Nothing was changed.',
    'cardClearing.refused.chartUnknown': 'This company’s chart of accounts has no place for card clearing’s accounts (the bank accounts or the expenses heading it goes under). Ask your accountant. Nothing was changed.',
    'cardClearing.settings.title': 'Card clearing',
    'cardClearing.settings.what': 'With card clearing on, card sales wait on a clearing account until the processor’s payout reaches the bank, and the processor’s fees post to their own account. Only the owner turns it on, with a reason; it is recorded. It can’t be turned off here.',
    'cardClearing.settings.noMethods': 'No card method yet.',
    'cardClearing.settings.page': 'See card takings waiting',
    'cardClearing.settings.method': 'Card method (optional)',
    'cardClearing.settings.methodHelp': 'Leave it empty for “Card”. Name another only for a second card processor, e.g. “Card (Processor B)”.',
    'cardClearing.settings.save': 'Turn card clearing on',
    'cardClearing.settings.done': 'Card clearing is on for “{method}”: its card sales wait on {clearing} until the processor pays out, and its fees post to {fees}.',
    'cardClearing.settings.made': '{account} was made.',
    'cardClearing.settings.used': '{account} was already there and is used.',
    'cardClearing.settings.itself': '{clearing} already has the type Bank, so it is the clearing account itself; no sub-account was made.',
    'cardClearing.settings.heading': '{group} had no postings of its own, so it is now a heading, with {clearing} under it.',
    'cardClearing.settings.methodMade': 'The method “{method}” was made.',
    'cardClearing.settings.methodElsewhere': '“{method}” posts to {account} and was left as it is, so its card sales don’t wait on {clearing}. To take them on {clearing}, ask your agent to point “{method}” there.',
    'cardClearing.settings.noAccount': 'no account',
    'cardClearing.settings.nonprofit': 'Fees on donations may be fundraising costs: your preparer can reclassify them from {fees} for the Form 990.',
    'cardClearing.settings.before': 'Card takings from before stay on the account they posted to; moving them is a journal entry, if you want one.',
    'bank.truncated': 'The first {shown} of {total} lines are shown.',
    'bank.lineCount.one': '{count} line',
    'bank.lineCount.other': '{count} lines',
    'bank.noAccounts': 'No bank accounts yet',
    'bank.noAccountsHelp':
      'A bank account shows here once your agent adds it to the chart of accounts.',
    'bank.empty.all': 'No statement lines on this account yet',
    'bank.empty.unreconciled': 'Every line on this account is matched',
    'bank.empty.reconciled': 'No matched lines on this account yet',
    // issue 109 (ui r141): the VAT return 01/GTGT page.
    'nav.revenueTax': 'Tax on revenue',
    'nav.vatReturn': 'VAT return (01/GTGT)',
    'nav.gstF5': 'GST F5 return',
    'nav.einvoices': 'E-invoices',
    'einv.state.notYet': 'Not issued yet',
    'einv.stateHelp.notSent': 'Approved and posted in the books, but not sent to the provider:',
    'einv.refusedTodoReader': 'The owner can try again, or cancel the invoice in the books and draft it again.',
    'einv.unknownCause.timeout': "The provider didn't answer in time.",
    'einv.unknownCause.unreachable': "Pacioli couldn't reach the provider.",
    'einv.unknownCause.interrupted': 'Pacioli stopped while sending it.',
    'einv.unknownCause.lookupNone': 'The provider said it has this invoice, but couldn’t find it when asked.',
    'einv.unknownCause.oddAnswer': "The provider's answer said neither issued nor refused.",
    'einv.unknownCause.unclear': "Pacioli couldn't tell what the provider did.",
    'einv.unknownTodoReader': "When the owner tries again, Pacioli first asks the provider whether it has this invoice, and sends it only if not: it's never issued twice.",
    'einv.retry.done.issued': 'Tried again: issued.',
    'einv.retry.done.refused': "Tried again: refused again; see the provider's words.",
    'einv.retry.done.unknown': 'Tried again: still no answer from the provider. Try again later.',
    'einv.retry.done.queued': 'Queued again: it goes to the provider within a minute.',
    'einv.retry.done.sending': 'Being sent to the provider now. This page reads again in a moment.',
    'einv.retry.done.still': 'Still being sent. This page has stopped reading by itself: reload it in a minute to see the result.',
    'einv.noneForDates': 'No e-invoice for these dates.',
    'einv.card.refused': 'The provider refused it: open it to see why.',
    'einv.card.unknown': 'No answer from the provider: open it to see what happens next.',
    'einv.card.refusedCancelled': 'Refused, then cancelled in the books: nothing to do.',
    'einv.card.unknownCancelled': 'No answer from the provider, then cancelled in the books: nothing to do.',
    'einv.card.why': 'See why',
    'credentials.read.einvoice': 'E-invoice, {invoice}',
    'einv.title': 'E-invoices',
    'einv.heading': 'E-invoice for',
    'einv.back': 'All e-invoices',
    'einv.off': "Pacioli doesn't issue e-invoices for this company yet: keep issuing them in your provider's software.",
    'einv.settings': 'Issued through {provider}, template {template}, series {series} (invoices dated in {year} print {symbol}), for sales invoices dated from {from}.',
    'einv.settingsNoSymbol': 'Issued through {provider}, template {template}, series {series}, for sales invoices dated from {from}.',
    'einv.symbolIssue.templateMissing': 'No template (mẫu số) is set, so Pacioli can’t say the symbol the invoices will print (Circular 91/2026 Art. 4).',
    'einv.symbolIssue.template': 'The template (mẫu số) isn’t one digit from 1 to 9, so Pacioli can’t say the symbol the invoices will print (Circular 91/2026 Art. 4).',
    'einv.symbolIssue.templateDigit': 'The series starts with a digit other than the template’s: a symbol is a one-digit template, then the series with each invoice’s year (Circular 91/2026 Art. 4), so one of the two is wrong.',
    'einv.symbolIssue.seriesLength': 'The series (ký hiệu) isn’t four characters without the year, nor six with the year’s two digits after the first letter, so Pacioli can’t say the symbol the invoices will print (Circular 91/2026 Art. 4 and Appendix I).',
    'einv.symbolFault.templateMissing': 'No template (mẫu số) is set',
    'einv.symbolFault.template': 'The template (mẫu số) isn’t one digit from 1 to 9',
    'einv.symbolIssue.both': '{template} and the series (ký hiệu) isn’t four characters without the year, nor six with the year’s two digits after the first letter, so Pacioli can’t say the symbol the invoices will print (Circular 91/2026 Art. 4 and Appendix I).',
    'einv.symbolCheck': 'Check the template and series with your provider before invoices are approved. The owner sets them in Settings.',
    'einv.symbolCheckOwnerLink': 'Set them in Settings.',
    'einv.noSymbol.series': 'Not issued: when it was approved, no e-invoice series (ký hiệu) was set, so it has no symbol ({rule}). Setting the series now doesn’t change it: it was approved without one, so it can’t be issued.',
    'einv.noSymbol.template': 'Not issued: when it was approved, no e-invoice template (mẫu số) was set, so it has no symbol ({rule}). Setting the template now doesn’t change it: it was approved without one, so it can’t be issued.',
    'einv.noSymbol.both': 'Not issued: when it was approved, no e-invoice template (mẫu số) or series (ký hiệu) was set, so it has no symbol ({rule}). Setting them now doesn’t change it: it was approved without them, so it can’t be issued.',
    'einv.noSymbol.pair': 'Not issued: when it was approved, its e-invoice template and series made no symbol ({rule}): {faults}. Changing them now doesn’t change it: it was approved with them, so it can’t be issued.',
    'einv.noSymbol.pairNamed': 'Not issued: when it was approved, its template {template} and series {series} made no symbol ({rule}): {faults}. Changing them now doesn’t change it: it was approved with them, so it can’t be issued.',
    'einv.noSymbol.pairSigned': 'Not issued: it was approved with the symbol {symbol}, and today’s checks refuse its series: {faults}. It won’t be sent with that symbol.',
    'einv.noSymbol.fault.template': 'the template isn’t one digit from 1 to 9',
    'einv.noSymbol.fault.templateDigit': 'the series starts with a digit other than the template’s',
    'einv.noSymbol.fault.seriesLength': 'the series isn’t four characters without the year, nor six with the year’s two digits after the first letter',
    'einv.noSymbol.fault.seriesFirst': 'the series doesn’t start with C or K',
    'einv.noSymbol.fault.seriesKind': 'the letter after the year isn’t one of T, D, L, M, N, B, G, H, X, F',
    'einv.noSymbol.fault.seriesLetters': 'the series’ last two characters aren’t letters',
    'einv.noSymbol.wayOut': 'To issue it: the owner {fix} {settings}; then {redo}.',
    'einv.noSymbol.wayOutNoSettings': 'To issue it: {redo}.',
    'einv.noSymbol.fix.series': 'sets the series',
    'einv.noSymbol.fix.template': 'sets the template',
    'einv.noSymbol.fix.both': 'sets both',
    'einv.noSymbol.fix.pair': 'corrects them',
    'einv.noSymbol.inSettings': 'in Settings',
    'einv.noSymbol.now.series': 'The series is set now (invoices dated in {year} print {symbol}).',
    'einv.noSymbol.now.template': 'The template is set now (invoices dated in {year} print {symbol}).',
    'einv.noSymbol.now.both': 'The template and series are set now (invoices dated in {year} print {symbol}).',
    'einv.noSymbol.now.pair': 'The template and series make a symbol now (invoices dated in {year} print {symbol}).',
    'einv.noSymbol.redo': 'this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner’s approval',
    'einv.noSymbol.redoCreditNote': 'this credit note is cancelled (nothing was issued; its invoice’s e-invoice stays issued) and a new credit note is drafted against the invoice, both for the owner’s approval',
    'einv.noSymbol.stale': 'Invoices approved but not posted yet go stale when the template or series changes, and need approving again.',
    'einv.noSymbol.seriesYear': 'Not issued: when it was approved, its series was {series}, which names {named}, but it is dated in {year}, so it has no symbol for its own year ({rule}). Nothing in Settings needs changing: the series is now kept without its year.',
    'einv.noSymbol.seriesYearPlain': 'Not issued: when it was approved, its series named another year than the invoice’s date, so it has no symbol for its own year ({rule}). Nothing in Settings needs changing: the series is now kept without its year.',
    'einv.noSymbol.next': 'The new one’s symbol comes from Settings: {symbol} for a date in {year}.',
    'einv.noSymbol.nextCreditNote': 'The new credit note’s symbol comes from Settings: {symbol} for a date in {year}.',
    'einvSettings.title': 'E-invoices (Vietnam)',
    'einvSettings.open': 'Change the template or series…',
    'einvSettings.read.none': 'No template or series yet. If you issue e-invoices, your provider gives them: set them here before you start.',
    'einvSettings.read.noneOn': 'No template or series yet. E-invoicing is on, but invoices can’t be issued until they’re set.',
    'einvSettings.read.templateOnly': 'Template (mẫu số) {template}, no series yet: invoices can’t print a symbol until the series is set.',
    'einvSettings.read.templateOnlyOn': 'Template (mẫu số) {template}, no series yet. E-invoicing is on, but invoices can’t be issued until the series is set.',
    'einvSettings.read.seriesOnly': 'Series (ký hiệu) {series}, no template yet: invoices can’t print a symbol until the template (mẫu số) is set.',
    'einvSettings.read.seriesOnlyOn': 'Series (ký hiệu) {series}, no template yet. E-invoicing is on, but invoices can’t be issued until the template (mẫu số) is set.',
    'einvSettings.read.pair': 'Template (mẫu số) {template}, series (ký hiệu) {series}: invoices print {symbol}.',
    'einvSettings.read.pairYear': 'Template (mẫu số) {template}, series (ký hiệu) {series}: invoices dated in {year} print {symbol}.',
    'einvSettings.read.pairYearNext': 'Template (mẫu số) {template}, series (ký hiệu) {series}: invoices dated in {year} print {symbol}; from 1 January, {next}.',
    'einvSettings.read.stored': 'Template (mẫu số) {template}, series (ký hiệu) {series}.',
    'einvSettings.read.hasYearRead': 'The series is stored as {stored}, with the year in it. Pacioli now takes the year from each invoice’s date, so it reads {read}. Saving here stores {read}.',
    'einvSettings.read.hasYearPlain': 'The series is stored as {stored}, with the year in it. Pacioli now takes the year from each invoice’s date. Saving here stores it without the year.',
    'einvSettings.read.on': 'E-invoicing is on.',
    'einvSettings.read.onBroken': 'E-invoicing is on, but invoices can’t be issued until the template and series are corrected.',
    'einvSettings.read.off': 'E-invoicing isn’t on yet. The provider and the day it starts are set up with your provider, not here.',
    'einvSettings.onChange': 'E-invoicing is on. Sales invoices posted from now on print the new template and series, with their own year. Those already posted keep {now}, including any still waiting to be issued. An invoice approved but not yet posted takes the new series and must be approved again before it posts.',
    'einvSettings.onChangeFirst': 'E-invoicing is on. Sales invoices posted from now on print the new template and series, with their own year. An invoice approved but not yet posted takes the new series and must be approved again before it posts.',
    'einvSettings.heldStay': 'Invoices already posted without a symbol aren’t issued by this: the E-invoices page lists them, with what to do.',
    'einvSettings.fault.template': 'The template is one digit from 1 to 9; “{template}” isn’t.',
    'einvSettings.fault.seriesLength': 'The series is four characters without the year, such as CTAA, or six with the year’s two digits after the first letter, such as C26TAA; “{series}” is neither.',
    'einvSettings.fault.templateDigit': 'The series “{series}” starts with {digit}, but the template is {template}. Enter the series without the template and the year (such as CTAA), or check both with your provider.',
    'einvSettings.form.template': 'Template (mẫu số)',
    'einvSettings.form.templateHelp': 'One digit from 1 to 9, as your provider gives it.',
    'einvSettings.form.series': 'Series (ký hiệu), without the year',
    'einvSettings.form.seriesHelp': 'As your provider gives it, without the year: such as CTAA. Typed with the year (C26TAA or 1C26TAA), it’s kept as CTAA. Each invoice prints the template, then the series with the invoice’s own year: 1C26TAA in 2026, 1C27TAA in 2027.',
    'einvSettings.form.clearOff': 'Leave both empty to clear them.',
    'einvSettings.form.bothNeededOn': 'While e-invoicing is on, both are needed.',
    'einvSettings.form.save': 'Save the template and series',
    'einvSettings.form.cancel': 'Cancel',
    'einvSettings.saved.off': 'Saved: template {template}, series {series}; invoices dated in {year} print {symbol}. Recorded as {id}.',
    'einvSettings.saved.on': 'Saved: template {template}, series {series}. Sales invoices posted from now on and dated in {year} print {symbol}. Recorded as {id}.',
    'einvSettings.saved.storedAs': 'Saved: template {template}, series stored as {stored}, without the year; each invoice adds its own ({symbol} in {year}). Recorded as {id}.',
    'einvSettings.saved.cleared': 'The template and series are cleared: invoices print no symbol until they’re set again. Recorded as {id}.',
    'einvSettings.saved.templateOnly': 'Saved: template {template}, no series: invoices print no symbol until the series is set. Recorded as {id}.',
    'einvSettings.saved.seriesOnly': 'Saved: series {series}, no template: invoices print no symbol until the template is set. Recorded as {id}.',
    'einvSettings.refused.templateMissing': 'The template (mẫu số) can’t be left empty while e-invoicing is on. It’s one digit from 1 to 9, from your provider.',
    'einvSettings.refused.seriesMissing': 'The series (ký hiệu) can’t be left empty while e-invoicing is on. Enter the series your provider gives, without the year, such as CTAA.',
    'einvSettings.refused.bothMissing': 'The template (mẫu số) and series (ký hiệu) can’t be left empty while e-invoicing is on. Enter a one-digit template and the series without the year, such as 1 and CTAA.',
    'einvSettings.refused.templateInvalid': 'The template (mẫu số) is one digit from 1 to 9; “{template}” isn’t.',
    'einvSettings.refused.templateDigit': 'The series “{series}” starts with {digit}, but the template is {template}. Enter the series without the template and the year (such as CTAA), or check both with your provider.',
    'einvSettings.refused.seriesLength': 'The series (ký hiệu) is four characters without the year, such as CTAA, or six with the year’s two digits after the first letter, such as C26TAA (kept as CTAA); “{series}” is neither.',
    'einvSettings.refused.copySeries': 'Copy the series from your provider.',
    'einvSettings.refused.notAvailable': 'E-invoice settings are for a company in Vietnam.',
    'einvSettings.refused.nothing': 'Nothing was saved.',
    'einvSettings.series.first': 'The series (ký hiệu) starts with C or K: C for invoices with the tax authority’s code, K without.',
    'einvSettings.series.firstIs': '“{series}” starts with {letter}.',
    'einvSettings.series.kind': 'The letter after the year is the invoice’s kind, one of T, D, L, M, N, B, G, H, X, F.',
    'einvSettings.series.kindIs': '“{series}” has {letter}.',
    'einvSettings.series.kindIsSecond': '“{series}” has {letter}, its second letter.',
    'einvSettings.series.letters': 'The last two characters are letters the seller chooses (YY when none is needed).',
    'einvSettings.series.lettersIs': '“{series}” ends in {letter}.',
    'einvSettings.series.cite': '(Circular 91/2026 Art. 4 and Appendix I)',
    'einvSettings.preview.storedAsYear': 'Would be stored as {stored}, without the year: each invoice adds its own.',
    'einvSettings.preview.storedAs': 'Would be stored as {stored}.',
    'einvSettings.preview.refused': 'Saving this pair would be refused.',
    'einvSettings.preview.same': 'That is the template and series already saved ({template} and {series}): saving changes nothing.',
    'einvSettings.preview.symbol': 'Invoices dated in {year} would print {symbol}.',
    'einvSettings.preview.symbolNext': 'Invoices dated in {year} would print {symbol}; from 1 January, {next}.',
    'einvSettings.preview.readSame': 'Saved as {stored}, read as {read}: invoices already print {symbol}. Saving stores {read} and changes nothing they print.',
    'einvSettings.preview.noSeries': 'No series: invoices print no symbol until one is set.',
    'einvSettings.preview.noTemplate': 'No template: invoices print no symbol until one is set.',
    'einvSettings.preview.nothingYet': 'Nothing is saved yet.',
    // issue 120 SG5: a Singapore company's UEN and GST registration number.
    'sgIds.title': 'UEN and GST registration number (Singapore)',
    'sgIds.uen': 'UEN',
    'sgIds.uenHelp': "The company's Unique Entity Number, as ACRA issued it.",
    'sgIds.gst': 'GST registration number',
    'sgIds.gstHelp':
      "Often the same as the UEN. Leave it empty if the company isn't GST-registered.",
    'sgIds.warn.SG_UEN_SHAPE':
      "Saved, but this doesn't look like a UEN: one is 9 or 10 letters and digits ending in a letter, such as 201888888A. Check it against the company's ACRA BizFile record.",
    'sgIds.warn.SG_GST_NUMBER_SHAPE':
      "Saved, but this doesn't look like a GST registration number: it is usually the company's UEN, or a number such as M21234567K. Check the company's GST registration letter.",
    // issue 120 sweep-3b (Product/UX g3 S10e): a stored value's warning, at
    // any time; "Saved, but" follows a save only.
    'sgIds.warnStored.SG_UEN_SHAPE':
      "This doesn't look like a UEN: one is 9 or 10 letters and digits ending in a letter, such as 201888888A. Check it against the company's ACRA BizFile record.",
    'sgIds.warnStored.SG_GST_NUMBER_SHAPE':
      "This doesn't look like a GST registration number: it is usually the company's UEN, or a number such as M21234567K. Check the company's GST registration letter.",
    'sgIds.save': 'Save',
    'sgIds.saved': 'Saved. Recorded as {id}.',
    'sgIds.unchanged': 'Nothing changed: these are the numbers already saved.',
    'sgIds.notSet': 'Not set',
    // issue 120, the sweep after SG5 (Product/UX): a field of only dashes or
    // spaces, and the Settings log row.
    'sgIds.blankUen':
      'Type the UEN, such as 201888888A, or leave the field empty to clear it.',
    'sgIds.blankGst':
      'Type the GST registration number, such as M21234567K, or leave the field empty to clear it.',
    'sgIds.log.change': '{what}: {before} → {after}',
    'sgIds.log.noChange': 'UEN and GST registration number: no change',
    'sgGst.option': '{code} - {desc}',
    'sgGst.desc.SR': 'Standard-rated supplies (9%)',
    'sgGst.desc.ZR': 'Zero-rated supplies',
    'sgGst.desc.ES33': 'Exempt supplies under Regulation 33',
    'sgGst.desc.ESN33': 'Exempt supplies not under Regulation 33',
    'sgGst.desc.OS': 'Out-of-scope supplies',
    'sgGst.desc.TX': 'Standard-rated purchases (9%), for taxable supplies',
    'sgGst.desc.ZP': 'Zero-rated purchases from GST-registered suppliers',
    'sgGst.desc.EP': 'Exempt purchases',
    'sgGst.desc.OP': 'Out-of-scope purchases',
    'sgGst.desc.NR': 'Purchases from suppliers not registered for GST',
    'sgGst.desc.SRLVG': 'Imported low-value goods to customers not registered for GST (9%)',
    'sgGst.desc.SRCA-S': 'Goods under customer accounting: the customer accounts for the GST',
    'sgGst.desc.ME': 'Imports with GST suspended (Major Exporter Scheme or another approved scheme)',
    'sgGst.desc.TXCA':
      'Goods bought under customer accounting: you account for the GST and claim it back (9%)',
    'sgGst.desc.TXRC-TS':
      'Imported services and low-value goods under reverse charge: you account for the GST and claim it back (9%)',
    'sgGst.refuse.otherSide.sale': '{code} is a code for purchases. On a sale, use SR, ZR, ES33, ESN33, OS, SRLVG or SRCA-S. Nothing was saved.',
    'sgGst.refuse.otherSide.purchase':
      '{code} is a code for sales. On a purchase, use TX, ZP, EP, OP, NR, ME, TXCA or TXRC-TS. Nothing was saved.',
    'sgGst.refuse.notRegisteredTwoSided':
      '{code} is for a GST-registered business: you account for the GST and claim it back. This company has no GST registration number in Settings: add it first if the company is registered, or leave the line without a GST code. Nothing was saved.',
    'sgGst.refuse.notRegistered': '{code} charges GST, and this company has no GST registration number in Settings. Leave the line without a GST code, or add the number in Settings if the company is registered. Nothing was saved.',
    'einv.symbolCheckOwner': 'Check the template and series with your provider before invoices are approved.',
    'einv.sandbox': "This is the provider's test account: nothing issued here is a real invoice.",
    'einv.counts': 'E-invoices by state',
    'einv.all': 'All',
    'einv.from': 'From',
    'einv.to': 'To',
    'einv.fromAfterTo': '"To" is before "From".',
    'einv.none': 'No sales invoice has an e-invoice yet.',
    'einv.noneInState': 'No e-invoice in this state for these dates.',
    'einv.truncated': 'The first {shown} of {total} are shown. Narrow the dates to see the rest.',
    'einv.missing': "A sales invoice that isn't listed isn't one Pacioli issues: a draft, a cancelled invoice, a credit note, a till sale, one dated before e-invoicing started, one approved before e-invoicing covered it, or one issued elsewhere. Its own page says why.",
    'einv.col.invoice': 'Invoice',
    'einv.col.date': 'Date',
    'einv.col.customer': 'Customer',
    'einv.col.total': 'Total',
    'einv.col.state': 'State',
    'einv.state.issued': 'Issued',
    'einv.state.awaiting-code': "Issued, awaiting the tax authority's code",
    'einv.state.queued': 'Queued',
    'einv.state.sending': 'Sending',
    'einv.state.refused': 'Refused',
    'einv.state.unknown': 'Not known',
    'einv.state.not-queued-yet': 'Next in line',
    'einv.state.not-issued': 'Not issued',
    'einv.stateHelp.issued': 'The provider issued it, and the tax authority gave it its code.',
    'einv.stateHelp.awaiting-code': "The provider issued it; the tax authority's code isn't back yet. Pacioli checks again on its own and never sends it twice.",
    'einv.stateHelp.queued': 'Approved and posted; it goes to the provider within a minute.',
    'einv.stateHelp.sending': 'Being sent to the provider now.',
    'einv.stateHelp.refused': 'Approved and posted in the books, but not issued: the provider refused it.',
    'einv.stateHelp.unknown': "Approved and posted, but Pacioli can't tell whether the provider issued it (no answer came back). It isn't sent again on its own.",
    'einv.stateHelp.not-queued-yet': 'Approved and posted; the next round, within a minute, queues it.',
    'einv.stateHelp.not-issued': "Pacioli doesn't issue an e-invoice for this invoice.",
    'einv.reason.einvoicing-off': 'E-invoicing is off for this company.',
    'einv.reason.draft': "It's a draft. Once approved and posted, it's issued.",
    'einv.reason.cancelled': "It's cancelled in the books.",
    'einv.reason.no-date': 'It has no date.',
    'einv.reason.before-einvoice-from': "It's dated before the day e-invoicing started. Issue it in your provider's software.",
    'einv.reason.till-sale': "It's a till sale. Pacioli doesn't issue e-invoices from the till yet.",
    'einv.reason.paid-in-points': 'It was partly paid with loyalty points. Whether the points lower the e-invoice’s total is a question for your accountant, so Pacioli doesn’t issue it. Issue it in your provider’s software, as they advise.',
    'einv.reason.has-series': 'It already has an e-invoice series or number: it was issued elsewhere (imported).',
    'einv.reason.not-signed': "It was approved before e-invoicing covered it, so its approval didn't sign an e-invoice. Issue it in your provider's software.",
    'einv.reason.no-symbol': 'Not issued: when it was approved, its e-invoice template and series made no symbol (Circular 91/2026 Art. 4).',
    'einv.noSymbol.rule': 'Circular 91/2026 Art. 4: a one-digit template, then the series with each invoice’s year, such as 1 and CTAA: 1C27TAA in 2027',
    'einv.reason.original-not-issued-here': "It's a credit note for an invoice Pacioli didn't issue. Issue its adjusting e-invoice in your provider's software.",
    'einv.reason.original-pending': "It's a credit note posted while the invoice it corrects was still being issued, before Pacioli issued adjusting e-invoices. Issue its adjusting e-invoice in your provider's software.",
    'einv.reason.original-refused': "It's a credit note posted while the provider had refused the invoice it corrects, so there's nothing to adjust. Cancel the credit note, have the invoice issued, then make the credit note again.",
    'einv.reasonAdjusting.not-signed': 'It’s a credit note posted before Pacioli issued adjusting e-invoices, so its approval signed none. Issue its adjusting e-invoice in your provider’s software.',
    'einv.code.PACIOLI_NO_PROVIDER': "Nothing was sent: the company's e-invoice provider isn't installed in Pacioli.",
    'einv.code.PACIOLI_NO_CREDENTIALS': 'Nothing was sent: the provider account isn’t set. Store the provider’s username and password in RealTimeX secrets for this company, as {user} and {password}, then try again.',
    'einv.code.PACIOLI_NOT_POSTED': 'Nothing was sent: the invoice is no longer posted in the books.',
    'einv.code.PACIOLI_SERIES_REFUSED': 'Nothing was sent: the invoice was approved with a series that today’s checks refuse. Cancel it and draft it again under the series in Settings.',
    'einv.providerSaid': 'The provider said:',
    'einv.refusedTodo': "What to do: if the provider's words are about the account or the connection, fix that and try again. If they're about the company's e-invoice settings (the series or the template), correct them, then cancel the invoice in the books and draft it again: trying again sends what was approved. If they're about the invoice itself (a wrong buyer tax code, for example), cancel it in the books (nothing was issued) and draft it again with the right details.",
    'einv.unknownTodo': "When you try again, Pacioli first asks the provider whether it has this invoice, and sends it only if not: it's never issued twice.",
    'einv.cancelledNoRetry': "This invoice is cancelled in the books, so there's nothing to issue and nothing to try again.",
    'einv.adjusts': 'The adjusting e-invoice for',
    'einv.waitingFor': 'Waiting for {invoice}’s e-invoice: this one goes to the provider once that one is issued. If that one was refused or isn’t known, open it (linked above) and try it again first.',
    'einv.adjustedBy': 'Adjusted by',
    'einv.list.adjusts': 'Adjusts {invoice}',
    'einv.list.waiting': 'Waiting for {invoice}',
    'einv.series': 'Series',
    'einv.number': 'Number',
    'einv.issuedAt': 'Issued on',
    'einv.lookupCode': 'Lookup code',
    'einv.authorityCode': "Tax authority's code",
    'einv.authorityCodeWaiting': 'Not back yet',
    'einv.provider': 'Provider',
    'einv.attempts': 'Sends',
    'einv.invoiceFacts': 'The invoice',
    'einv.events': 'What happened',
    'einv.event.queued': 'Queued',
    'einv.event.sending': 'Sent to the provider',
    'einv.event.looking-up': 'Asked the provider whether it has it',
    'einv.event.issued': 'Issued',
    'einv.event.awaiting-code': "Issued; the tax authority's code to come",
    'einv.event.authority-code': "The tax authority's code came back",
    'einv.event.refused': 'Refused by the provider',
    'einv.event.unknown': 'No answer: outcome not known',
    'einv.event.not-found': "The provider doesn't have it",
    'einv.event.not-sent': 'Not sent',
    'einv.event.interrupted': 'Interrupted (the server stopped while sending)',
    'einv.event.retry': 'Tried again by the owner',
    'einv.retry.title': 'Try again',
    'einv.retry.what': 'Queues it again. Pacioli first asks the provider whether it already has this invoice, and sends it only if not. Your name and reason are recorded.',
    'einv.retry.reasonRequired': 'Say why you try it again.',
    'einv.retry.send': 'Try issuing it again',
    'einv.card.title': 'E-invoice',
    'einv.card.open': 'Open the e-invoice',
    'vatReturn.title': 'VAT return 01/GTGT',
    'vatReturn.preview': 'Preview: a Vietnamese accountant must review this before it is used. Pacioli never files or submits a tax return.',
    'vatReturn.declares': 'Declares',
    'vatReturn.monthly': 'Monthly',
    'vatReturn.quarterly': 'Quarterly',
    'vatReturn.year': 'Year',
    'vatReturn.month': 'Month',
    'vatReturn.quarter': 'Quarter',
    'vatReturn.quarterN': 'Quarter {n}',
    'vatReturn.print': 'Print (or save as PDF)',
    'vatReturn.refused.beforeForm': 'This period is before July 2026. Its return uses the forms in force before Circular 89/2026, which Pacioli hasn’t checked against their text, so it gives no return for it. Choose a period from July 2026.',
    'vatReturn.refused.notByDeduction': "Tax group {group} pays VAT as a percentage of revenue, so this company doesn't file 01/GTGT, the deduction method's return. It files 04/GTGT (the form's name is a preview until an accountant confirms it), which Pacioli doesn't prepare yet.",
    'vatReturn.refused.household': 'A household business can’t use the deduction method, so it doesn’t file 01/GTGT. It declares VAT on 01/CNKD (the form’s name is a preview until an accountant confirms it).',
    'vatReturn.refused.landlord': 'An individual landlord can’t use the deduction method, so 01/GTGT isn’t their return. The VAT on rent is declared on 01/BĐS, on the Rent and tax page.',
    'vatReturn.refused.direct':
      'This company is on the direct VAT method, so it doesn’t file 01/GTGT, the deduction method’s return. It files 04/GTGT (the form’s name is a preview until an accountant confirms it), which Pacioli doesn’t prepare yet.',
    'vatReturn.vatInCost': '{amount} of VAT is on purchases dated when this company couldn’t deduct it. It is in their cost, so it isn’t in [24] or [25]. Their value without VAT is in [23].',
    'vatReturn.percentDays': 'From {from} to {to} the company was in tax group {group}, which pays VAT as a percentage of revenue. This return’s figures include those days.',
    'vatReturn.directDays':
      'From {from} to {to} the company was on the direct VAT method. This return’s figures include those days.',
    'vatReturn.percentDaysAsk': 'Ask an accountant how to declare them before you use this return.',
    'vatReturn.refused.notVietnam': 'The VAT return 01/GTGT is for a Vietnamese company whose chart has 1331 and 33311 (Circular 133 or Circular 99).',
    'vatReturn.notTheirs.microNoGroup': 'No tax group applies to this period: groups 1 and 2 pay VAT as a percentage of revenue (04/GTGT), groups 3 and 4 by deduction (01/GTGT, read here). The form names are a preview until an accountant confirms them.',
    'vatReturn.notTheirs.microRecorded': 'No tax group applies to this period: tax group {group} is recorded and applies from {date}. Groups 1 and 2 pay VAT as a percentage of revenue (04/GTGT), groups 3 and 4 by deduction (01/GTGT, read here). The form names are a preview until an accountant confirms them.',
    'vatReturn.notTheirs.microPercent': 'Tax group {group} pays VAT as a percentage of revenue, so this company files 04/GTGT, not 01/GTGT (the form’s name is a preview until an accountant confirms it). This page reads 01/GTGT, the deduction method’s return.',
    'vatReturn.notTheirs.household': 'A household business doesn’t file 01/GTGT: it declares VAT on 01/CNKD (the form’s name is a preview until an accountant confirms it). This page reads 01/GTGT, the deduction method’s return.',
    'vatReturn.ticked': 'Yes (ticked)',
    'vatReturn.notTicked': 'No',
    'vatReturn.vndFrom': "In VND, from each document: {asEntered} entered in VND, {converted} converted at their own rates.",
    'vatReturn.rateChanged': "{document}: the VND rate was {old} ({oldSource}); it is now {rate} ({source}).",
    'vatReturn.ledgerCurrency': "Ledger check in {currency}: the invoices as posted, compared with the ledger. The form above is in VND.",
    'vatReturn.col.postedInvoices': "Invoices as posted",
    "vatReturn.notFilled.23": "Foreign contractor VAT is not included without the contractor details. Ask your agent or accountant to prepare it from each payment document in VND.",
    'vatReturn.notFilled.22': "is 0 in this preview. Ask your accountant for the amount carried forward on the last filed return, then ask your agent to include it in the preview.",
    'vatReturn.refused.missingRates': "These {count} documents need their VND rates: {documents}. Record each rate and its source with set_vnd_rates, then open the return again.",
    'vatReturn.missingRates.fact.one': "{count} document has no VND rate yet. The return cannot be shown.",
    'vatReturn.missingRates.fact.other': "These {count} documents have no VND rates yet. The return cannot be shown.",
    'vatReturn.missingRates.owner': "Record each document’s VND rate, then open the return again. Your agent can record them too.",
    'vatReturn.missingRates.more.one': "and {count} more document",
    'vatReturn.missingRates.more.other': "and {count} more documents",
    'vatReturn.period': '{declares}, {from} – {to}, in {currency}',
    'vatReturn.col.indicator': 'Indicator',
    'vatReturn.col.label': 'Line',
    'vatReturn.col.value': 'Amount',
    'vatReturn.source.ledgerOf':
      'From the ledger ({accounts} less {output} the day before the period)',
    'vatReturn.source.ledger': 'From the ledger (1331 less 33311 the day before the period)',
    'vatReturn.source.ledger.owner': 'From your books, the day before the period',
    'vatReturn.source.stated': 'As stated',
    'vatReturn.source.statedOver': 'As stated (the ledger gives {amount})',
    'vatReturn.secondary': 'Secondary source',
    'vatReturn.secondaryTitle': 'Lines from a secondary source',
    'vatReturn.secondaryWhy': '{lines} include the 8% sales (net {net}, VAT {vat}) with their reduced tax: the form has no 8% line. Putting them there follows secondary practitioner guidance, not the signed text: check it.',
    'vatReturn.notFilledTitle': 'What the books don’t tell (not filled)',
    'vatReturn.notFilled.23a.owner': 'Imports: the books don’t mark an imported purchase. VAT paid at customs is on no purchase invoice, so the check against your books shows it as a difference.',
    'vatReturn.notFilled.23a': 'Imports: the books don’t mark an imported purchase, and VAT paid at customs (33312) is on no purchase invoice, so it shows as a ledger difference on 1331.',
    'vatReturn.notFilled.32b': 'Sales not counted in the VAT taxable price (note 3): the books don’t tell them apart, so 0 in [27].',
    'vatReturn.notFilled.34a': 'Sales outside the scope of VAT law (note 4): the books don’t tell them apart, so 0 in [34].',
    'vatReturn.ledgerTitle': 'The tie to the ledger',
    'vatReturn.ledgerTitle.owner': 'Does it match your books?',
    'vatReturn.ties': 'Ties to the ledger',
    'vatReturn.ties.owner': 'It matches your books',
    'vatReturn.differs': 'Differs from the ledger',
    'vatReturn.differs.owner': 'It differs from your books',
    'vatReturn.col.account': 'Account · line',
    'vatReturn.col.ledger': 'Ledger',
    'vatReturn.col.declared': 'Return',
    'vatReturn.col.difference': 'Difference',
    'vatReturn.differencesTitle': 'Entries that make the difference (not an invoice in the VAT lists)',
    'vatReturn.difference': '33311 {output}, 1331 {input}',
    'vatReturn.settlementsTitle': 'Settling VAT, left out',
    'vatReturn.settlement.offset': '1331 offset against 33311',
    'vatReturn.settlement.payment': 'VAT paid',
    'vatReturn.issuesTitle': 'To look at',
    'vatReturn.issue.noCategory': 'Sales invoices with no VAT category, {net}: left out of every line. Give each its category (VAT-…-OUT), or ask your accountant which line it belongs on.',
    'vatReturn.formula.positive': 'given as a positive amount',
    'vatReturn.notOver': 'This period ends {date}; figures can still change.',
    'vatReturn.issue.BILLS_ON_SALES_VAT':
      'These bills put purchase VAT on {account}, so [24] and [25] are {vat} too low and [23] {vat} too high. If this return isn’t filed yet, have each one cancelled and recorded again with a purchase tax. If one is paid, its payments are cancelled first and recorded again after. If the return is filed or the month is closed, ask your accountant before changing anything.',
    'vatReturn.issue.BILLS_ON_SALES_VAT.notes':
      'These debit notes put purchase VAT on {account}, so [24] and [25] are {vat} too high and [23] {vat} too low. They return bills of another period with the same tax, so ask your accountant before changing anything.',
    'vatReturn.issue.BILLS_VAT_HELD':
      'These bills hold purchase VAT on {account} until it is paid: {vat}. This return counts it in [24] and [25] in the bill’s month, because a purchase on credit can be deducted before it is paid. If a payment is past its due date, or the VAT is held for another reason, ask your accountant before you file.',
    'vatReturn.issue.BILLS_VAT_MOVED_WRONG':
      'These bills are paid, but their payments moved another amount than their VAT from {account}: {vat} is right. This return counts that in [24] and [25] in the bill’s month, so its lines are right. The books aren’t: Month end names each bill and says how to put it right.',
    'vatReturn.issue.BILLS_OWE_VAT':
      'These bills carry VAT that you have to pay to the tax office yourself, such as on a service from abroad. This return already deducts {vat} of it, in [24] and [25], but none of that VAT is in [28], so the books differ from this return. It can be deducted only if you have declared and paid it. Ask your accountant before you file.',
    'vatReturn.issue.BILLS_OWE_VAT.notes':
      'These debit notes take back VAT that you have to pay to the tax office yourself. {vat} of it is taken off [24] and [25] but not off [28], so the books differ from this return. They return bills of another period, so ask your accountant before changing anything.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT':
      'These sales put their VAT on {account}, so this return leaves them out: {net} before tax and {vat} VAT. If it isn’t filed yet and no e-invoice was issued for them, have them cancelled and recorded again with a sales tax. If one is paid, its payments are cancelled first and recorded again after. If the return is filed, the month is closed or an e-invoice was issued, ask your accountant before you file or change anything.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT.notes':
      'These credit notes put sales VAT on {account}, so this return doesn’t take them off: {net} before tax and {vat} VAT. They return sales of another period with the same tax, so ask your accountant before changing anything.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT_COUNTED':
      'These sales put their VAT on {account}, so [28] is {vat} too low, and the sales before tax, [30] or [32], {vat} too high. If this return isn’t filed yet and no e-invoice was issued for them, have them cancelled and recorded again with a sales tax. If one is paid, its payments are cancelled first and recorded again after. If the return is filed, the month is closed or an e-invoice was issued, ask your accountant before you file or change anything.',
    'vatReturn.issue.SALES_ON_PURCHASE_VAT_COUNTED.notes':
      'These credit notes put sales VAT on {account}, so [28] is {vat} too high, and the sales before tax, [30] or [32], {vat} too low. They return sales of another period with the same tax, so ask your accountant before changing anything.',
    'vatReturn.issue.saleAtTill':
      'A sale made at the till can’t be cancelled. If its period isn’t over, return it at the till and ring it up again. If it is over, ask your accountant.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE':
      'These sales use a tax template of the company’s own that doesn’t show which line they belong on, so this return leaves them out: {net} before tax and {vat} VAT. A template is clear only with one row whose VAT goes to 33311, at once or when the invoice is paid, at 10%, 8% or 5%, and 8% only on days when it applied. They are right in the books, so don’t cancel them. Ask your accountant which lines they belong on, and add them before you file.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.owner':
      'These sales use a tax template of the company’s own that doesn’t show which line they belong on, so this return leaves them out: {net} before tax and {vat} VAT. A template is clear only with one rate, 10%, 8% or 5%, that goes to the VAT on sales, and 8% only on days when it applied. They are right in the books, so don’t cancel them. Ask your accountant which lines they belong on, and add them before you file.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.notes':
      'These credit notes use the company’s own tax template, so this return doesn’t take them off: {net} before tax and {vat} VAT. A template is clear only with one row whose VAT goes to 33311, at once or when the invoice is paid, at 10%, 8% or 5%, and 8% only on days when it applied. They are right in the books, so don’t cancel them. Ask your accountant which lines to take them off before you file.',
    'vatReturn.issue.SALES_ON_OWN_TEMPLATE.notes.owner':
      'These credit notes use the company’s own tax template, so this return doesn’t take them off: {net} before tax and {vat} VAT. A template is clear only with one rate, 10%, 8% or 5%, that goes to the VAT on sales, and 8% only on days when it applied. They are right in the books, so don’t cancel them. Ask your accountant which lines to take them off before you file.',
    'vatReturn.issue.SALES_ON_UNKNOWN_TEMPLATE':
      'These sales use a tax template this return doesn’t know, so it leaves them out: {net} before tax and {vat} VAT. Ask your accountant which lines they belong on, and add them before you file.',
    'vatReturn.issue.SALES_ON_UNKNOWN_TEMPLATE.notes':
      'These credit notes use a tax template this return doesn’t know, so it doesn’t take them off: {net} before tax and {vat} VAT. Ask your accountant which lines to take them off before you file.',
    'vatReturn.issue.SALES_WITH_CHARGE':
      'These sales have a charge that isn’t VAT, so this return leaves those lines out: {net}, and {charge} of charge. Ask your accountant which lines they belong on. Money you collect for others isn’t part of your price, but a surcharge of your own is, and it can need VAT.',
    'vatReturn.issue.SALES_WITH_CHARGE.notes':
      'These credit notes have a charge that isn’t VAT, so this return doesn’t take those lines off: {net}, and {charge} of charge. Ask your accountant which lines to take them off. Money you collect for others isn’t part of your price, but a surcharge of your own is, and it can need VAT.',
    'vatReturn.issue.SALES_BESIDE_HELD_VAT':
      'These sales have a tax or charge on {account}, where you also hold VAT, so Pacioli can’t tell whether it is VAT. This return leaves those lines out: {net}, and {charge} on that account. Ask your accountant before you file whether it is VAT, and which lines they belong on.',
    'vatReturn.issue.SALES_BESIDE_HELD_VAT.notes':
      'These credit notes have a tax or charge on {account}, where you also hold VAT, so Pacioli can’t tell whether it is VAT. This return doesn’t take those lines off: {net}, and {charge} on that account. Ask your accountant before you file whether it is VAT, and which lines to take them off.',
    'vatReturn.issue.SALES_BESIDE_CHARGE':
      'Earlier versions of Pacioli counted these sales wrongly in this return: {netBefore} before tax and {vatBefore} VAT. Now it is {net} and {vat}. If you have filed this period, compare it with the return you filed, and ask your accountant whether to correct it. If VAT was carried forward in [43], check the returns after it too.',
    'vatReturn.issue.SALES_BESIDE_CHARGE.lines':
      'Earlier versions of Pacioli put part of these sales on the wrong lines of this return. The totals are the same: {net} before tax and {vat} VAT. If you have filed this period, compare each line with the return you filed, and ask your accountant whether to correct it.',
    'vatReturn.issue.EARLIER_PERIOD_CHANGED':
      'An earlier period has changed. In [22], use [43] of the last return you filed, not the figure from the books. Otherwise the same VAT can be counted twice, here and in [37] or [38].',
    'vatReturn.changes.what':
      'This version counts invoices that earlier versions left out or put on other lines, so {period} has changed. “Before” is what version {version} would have shown. It isn’t a record of what you filed.',
    'vatReturn.changes.filedOrNot':
      'If this return isn’t filed yet, use the new figures. If you filed it, compare them with the return you filed: if you added these invoices by hand then, there may be nothing left to correct.',
    'vatReturn.changes.tooLittle':
      'If they were missing, {amount} too little VAT was declared for {period}. Ask your accountant soon about a supplementary return for that period. The extra tax is paid with late-payment interest, and it matters that this is done before the tax office announces an inspection.',
    'vatReturn.changes.tooMuch':
      'If this VAT was missing, {amount} too much was declared as payable for {period}. Don’t file that period again before you ask your accountant. Missed purchase VAT is normally declared in the return of the period when you find it, in [38], and before the tax office announces an inspection.',
    'vatReturn.changes.tooMuchSales':
      'If they were missing, {amount} too much VAT was declared for {period}. Ask your accountant about a supplementary return for that period, and about the tax paid too much.',
    'vatReturn.changes.selfPaid':
      '{amount} of this is VAT that you have to pay to the tax office yourself on a purchase, such as a service from abroad. It isn’t in [28]. It can be deducted only if you have declared and paid it. Ask your accountant before you deduct it, or correct a return you filed.',
    'vatReturn.changes.more':
      'This period has other changes too, and each may have to be corrected in a different return. If it is filed, ask your accountant soon.',
    'vatReturn.changes.paidMonth':
      'If you declared the VAT of these sales in the month when the customer paid, that return has to be corrected too. Otherwise the tax is paid twice.',
    'vatReturn.changes.carried':
      'The tax to pay for {period} doesn’t change, only the VAT carried forward: {before} before, {now} now. If this return is filed, ask your accountant. The difference is normally declared in the return of the period when you find it: [38] if the VAT carried forward goes up, [37] if it goes down.',
    'vatReturn.changes.both':
      'This period has changes in both sales and purchase VAT, and they may have to be corrected in different returns. If it is filed, ask your accountant how to correct each.',
    'vatReturn.changes.title':
      'The figures for {period} have changed',
    'vatReturn.changes.link':
      'Figures changed: see why',
    'vatReturn.changes.some':
      '{shown} of {count} changed lines',
    'vatReturn.changes.showAll':
      'Show all {count}',
    'vatReturn.changes.showFewer':
      'Show fewer',
    'vatReturn.changes.allDocuments':
      'All invoices: {count}',
    'vatReturn.changes.earlier':
      '[22] has changed too, because of an earlier period: see the note under it in the return. What follows is about {period} alone.',
    'vatReturn.changes.quarter':
      'quarter {n} of {year}',
    'vatReturn.changes.before':
      'Before',
    'vatReturn.changes.now':
      'Now',
    'vatReturn.changes.why.ownTemplate':
      'Sales on your own tax templates: {net} before tax, {vat} VAT.',
    'vatReturn.changes.why.inputVat':
      'Purchase VAT on 1332, or held until the bill is paid: {vat}.',
    'vatReturn.changes.why.inputVat.owner':
      'Purchase VAT on fixed assets, or held until the bill is paid: {vat}.',
    'vatReturn.changes.why.reverseCharge':
      'Bills with VAT that isn’t paid to the supplier: their value in [23] is now what the supplier is paid.',
    'vatReturn.changes.why.mixedSale':
      'Sales with a line on a tax for purchases: their other lines now keep their own VAT.',
    'vatReturn.changes.why.besideCharge':
      'Sales with more than one tax template: each line of the sale now has its own value and VAT.',
    'vatReturn.issue.ledgerDiffers': 'The ledger differs from the return: see the tie to the ledger.',
    'vatReturn.issue.ledgerDiffers.owner': 'The return doesn’t match your books: see “Does it match your books?”.',
    // issue 99 (task 99): Schedule C.
    'nav.scheduleC': 'Schedule C',
    'nav.form1120': 'Form 1120',
    'nav.form1120s': 'Form 1120-S',
    'nav.form1065': 'Form 1065',
    'scheduleC.title': 'Schedule C (Form 1040)',
    'scheduleC.preview': 'Preview: review with a US preparer. Not a filing. Pacioli never files a tax return.',
    'f1120.title': 'Form 1120 (U.S. Corporation Income Tax Return)',
    'f1120.formYear': 'Form 1120 {year}: U.S. Corporation Income Tax Return',
    'f1120.shortYear': 'This tax year is {months} months ({from} to {to}), not 12. Your preparer decides how it is filed.',
    'f1120.notFinal': 'Not final',
    'f1120.notFinalWhy': 'Accounts on no line: {n}. Line 28 isn’t final until each is on a line.',
    'f1120.badDepreciation': 'Enter dollars, such as 7000 or 7000.00, or leave it empty.',
    'f1120.taxDepreciationGiven': 'Line 20 uses the tax depreciation from the link, for this view only: {amount}. The books’ depreciation is reconciled on Schedule M-1 (line 5a or 8a).',
    'f1120.useBooksDepreciation': 'Use the books’ depreciation',
    // issue 143 (task set4): the tax depreciation card, saved per year.
    'taxDep.title': 'Tax depreciation for {year}',
    'taxDep.saved': 'Line {line} uses the figure saved for {year}: {amount}.',
    'taxDep.savedFrom': 'From: {source} · Saved on {date}',
    'taxDep.fromLink': 'Line {line} uses {amount} from the link, for this view only.',
    'taxDep.fromLinkSaved': 'The figure saved for {year} is {amount}.',
    'taxDep.fromLinkNone': 'Nothing is saved for {year}.',
    'taxDep.none': 'Line {line} uses the books’ depreciation: no tax depreciation is saved for {year}.',
    'taxDep.useSaved': 'Use the saved figure',
    'taxDep.set': 'Set',
    'taxDep.change': 'Change',
    'taxDep.choose': 'What line {line} uses',
    'taxDep.choiceFigure': 'A figure from Form 4562',
    'taxDep.choiceBooks': 'The books’ depreciation (nothing saved)',
    'taxDep.amount': 'Tax depreciation',
    'taxDep.amountHelp': 'The year’s depreciation from Form 4562, less any on Form 1125-A or Form 8825.',
    'taxDep.source': 'Where it comes from',
    'taxDep.sourceExample': 'Form 4562, {year}, from our preparer',
    'taxDep.aaa': 'Saving changes the AAA carried into the years after {year}.',
    'taxDep.save': 'Save',
    'taxDep.cancel': 'Cancel',
    'taxDep.savedNotice': 'Saved. Both forms, their print and CSV, and your agent use {amount} for {year} until you change it.',
    'taxDep.clearedNotice': 'Cleared: line {line} uses the books’ depreciation for {year}. The figure was {amount}, from {source}.',
    'taxDep.sameNotice': 'Nothing changed: that’s already what {year} uses.',
    'taxDep.needAmount': 'Enter dollars, such as 7000 or 7000.00.',
    'taxDep.needSource': 'Say where the figure comes from, for example Form 4562, {year}.',
    'taxDep.sourceTooLong': 'Keep where it comes from to 140 characters.',
    'taxDep.notOwner': 'Only the owner saves this figure. A figure here applies to this view only.',
    'taxDep.forThisView': 'Tax depreciation for this view',
    'taxDep.show': 'Show',
    'taxDep.reason': 'Tax depreciation for {year}, set on the form’s page',
    'settings.taxDep.title': 'Tax depreciation (Form {form})',
    'settings.taxDep.what': 'Saved on the Form {form} page, a year at a time: the Form 4562 total line {line} uses in place of the books’ depreciation.',
    'settings.taxDep.value': '{year}: {amount}',
    'settings.taxDep.earlier.one': '(and {count} earlier year)',
    'settings.taxDep.earlier.other': '(and {count} earlier years)',
    'settings.taxDep.unset': 'Nothing saved',
    'settings.taxDep.open': 'Form {form}',
    // issue 120 (task cs1): Singapore's Form C-S account lists row.
    'settings.group.lenders': 'Lenders',
    'settings.covenants.intro': 'What each lender requires of your books (its covenants). Only you change them. The lender pack tests them at any month end you ask for, and the weekly brief says when one was not met or cash is forecast below a lender’s minimum.',
    'settings.covenants.title': 'Covenants with {lender}',
    'settings.covenants.add': 'Add a lender’s covenants',
    'settings.covenants.what': 'Minimum cash, current ratio, quick ratio, debt to equity and debt service cover: what the lender requires and how often it tests it.',
    'settings.covenants.none': 'None added',
    'settings.covenants.savedOn': 'Saved {day} ({id})',
    'settings.covenants.lender': 'Lender',
    'settings.covenants.lenderFixed': 'Another name is another lender: add it as a new lender.',
    'settings.covenants.measures': 'What the lender tests',
    'settings.covenants.measuresHelp': 'Tick each covenant in the facility letter, with its limit and how often it is tested.',
    'settings.covenants.measure.minimumCash': 'Minimum cash',
    'settings.covenants.measure.currentRatio': 'Current ratio',
    'settings.covenants.measure.quickRatio': 'Quick ratio',
    'settings.covenants.measure.debtToEquity': 'Debt to equity',
    'settings.covenants.measure.dscr': 'Debt service cover (DSCR)',
    'settings.covenants.atLeast': 'at least',
    'settings.covenants.atMost': 'at most',
    'settings.covenants.comparatorOf': '{measure}: at least or at most',
    'settings.covenants.thresholdOf': '{measure}: the limit',
    'settings.covenants.frequencyOf': '{measure}: how often it is tested',
    'settings.covenants.frequency.monthly': 'tested monthly',
    'settings.covenants.frequency.quarterly': 'tested quarterly',
    'settings.covenants.frequency.annually': 'tested yearly',
    'settings.covenants.basisLabel': 'Debt to equity: the debt counted',
    'settings.covenants.basis.totalLiabilities': 'all liabilities',
    'settings.covenants.basis.borrowings': 'loans only',
    'settings.covenants.unread': 'The chart of accounts couldn’t be read. Close and open the row to try again.',
    'settings.covenants.otherAccounts': 'Other accounts (optional)',
    'settings.covenants.list.loanAccounts': 'Loan accounts',
    'settings.covenants.list.interestAccounts': 'Interest accounts',
    'settings.covenants.list.incomeTaxAccounts': 'Income tax accounts',
    'settings.covenants.list.depreciationAccounts': 'Depreciation accounts',
    'settings.covenants.list.amortisationAccounts': 'Amortisation accounts',
    'settings.covenants.listHelp.loanAccounts': 'Where this lender’s loans are.',
    'settings.covenants.listHelp.interestAccounts': 'Where the interest on these loans is expensed.',
    'settings.covenants.listHelp.incomeTaxAccounts': 'Leave empty to use the accounts of type Tax.',
    'settings.covenants.listHelp.depreciationAccounts': 'Leave empty to use the accounts of type Depreciation.',
    'settings.covenants.listHelp.amortisationAccounts': 'Only if the lender adds amortisation back.',
    'settings.covenants.group': '{name} (group)',
    'settings.covenants.listHelpVn.incomeTaxAccounts': 'Leave empty to use account 821 (income tax expense).',
    'settings.covenants.listHelpVn.depreciationAccounts': 'Leave empty to use account 214: the depreciation each entry credits to it against an expense.',
    'settings.covenants.stale': 'Saved but not in the chart now: {names}. Untick them or save again without them.',
    'settings.covenants.debtService': 'Repayments due in the next 12 months (optional)',
    'settings.covenants.debtServiceHelp': 'Principal and interest from your repayment schedule, and the day you stated it. It is shown as projected, not from the books.',
    'settings.covenants.debtServiceAmount': 'Amount',
    'settings.covenants.debtServiceOn': 'Stated on',
    'settings.covenants.note': 'Note (optional)',
    'settings.covenants.saved': 'Saved ({id}).',
    'settings.covenants.term': '{measure} {comparator} {threshold}, {frequency}',
    'settings.covenants.groupMeaning': 'A group (marked “group”) counts every account under it, including ones added later.',
    'settings.covenants.termBasis': '{measure} {comparator} {threshold} ({basis}), {frequency}',
    'settings.covenants.problem.notNumber': 'Type a number, such as {example}.',
    'settings.covenants.problem.twoWays': 'This can be read two ways. Type {grouped} for the whole number, or {decimal} for a decimal.',
    'settings.covenants.problem.tooManyDecimals': 'At most 6 decimals.',
    'settings.covenants.problem.tooLong': 'This number is too long.',
    'settings.covenants.readAs': 'Read as {value}',
    'settings.covenants.ticked': 'Ticked: {names}',
    'settings.covenants.nothingTicked': 'Nothing ticked',
    'settings.covenants.lineNone': 'Nothing tested',
    'settings.covenants.lineUnreadable': 'The saved terms can’t be read, so nothing is tested: change them and save again',
    'settings.covenants.problem.noLender': 'Give the lender’s name.',
    'settings.covenants.problem.takenLender': 'This lender is already here: change its own row.',
    'settings.covenants.problem.notPositive': 'Give a number above 0, such as {example}.',
    'settings.covenants.problem.needsAccounts': 'Tick at least one account in “{list}”: the ticked covenants read them.',
    'settings.covenants.problem.noDate': 'Give the day you stated the repayments.',
    'settings.covenants.refused.notInChart': '“{name}” isn’t in the chart of accounts now. Untick it and save again.',
    'settings.covenants.refused.rootType': '“{name}” can’t be in “{list}”.',
    'settings.covenants.refused.measureTwice': 'A covenant is ticked twice.',
    'settings.covenants.refused.basisOnlyDebt': 'Only debt to equity takes a basis.',
    'settings.covenants.refused.needsAccounts': 'Tick at least one account in “{list}”: the ticked covenants read them.',
    'settings.sgCit.title': 'Form C-S account lists',
    'settings.sgCit.what': 'Which accounts Form C-S Part B adds back or takes out. Your agent uses these lists every year unless you tell it otherwise for one answer.',
    'settings.sgCit.line.nonDeductible': 'Non-deductible: {list}',
    'settings.sgCit.line.nonTaxable': 'Non-taxable: {list}',
    'settings.sgCit.line.separateSource': 'Separate-source: {list}',
    'settings.sgCit.savedOn': '(saved {date})',
    'settings.sgCit.none': 'none',
    'settings.sgCit.list.nonDeductible': 'Non-deductible expense accounts',
    'settings.sgCit.list.nonTaxable': 'Non-taxable income accounts',
    'settings.sgCit.list.separateSource': 'Separate-source income accounts',
    'settings.sgCit.help.nonDeductible': 'Expenses the return adds back (item 4): fines, private expenses, S-plate car costs, and expenses that earn rent or interest. Tax Expenses isn’t here: the return adds it back already.',
    'settings.sgCit.help.nonTaxable': 'Income the return takes out (item 3), such as a gain on selling a fixed asset or a grant that isn’t taxable. Income outside Direct Income only.',
    'settings.sgCit.help.separateSource': 'Income taxed as a source of its own (item 2), beside interest, such as rent. Income outside Direct Income only.',
    'settings.sgCit.listIn.nonDeductible': 'the non-deductible list',
    'settings.sgCit.listIn.nonTaxable': 'the non-taxable list',
    'settings.sgCit.listIn.separateSource': 'the separate-source list',
    'settings.sgCit.inOther': 'In {list}',
    'settings.sgCit.stale': 'Saved, but no longer among the accounts this list can hold (renamed, removed or moved in the chart): {names}.',
    'settings.sgCit.quoted': '“{name}”',
    'settings.sgCit.disabledMark': '{name} (disabled)',
    'settings.sgCit.leaveOut': 'Leave out {names}',
    'settings.sgCit.unread': 'The chart couldn’t be read, so the accounts can’t be ticked here. Cancel and open it again to try again.',
    'settings.sgCit.noAccounts': 'The chart has no account of this kind.',
    'settings.sgCit.saved': 'Saved. Recorded as {id}.',
    'settings.sgCit.refused.notInChart': '“{name}” isn’t in the chart of accounts any more. Leave it out, or tick the account it became.',
    'settings.sgCit.refused.notExpense': '“{name}” isn’t an expense account. This list holds expense accounts only.',
    'settings.sgCit.refused.notIncome': '“{name}” isn’t an income account. This list holds income accounts only.',
    'settings.sgCit.refused.taxExpenses': '“{name}” is Tax Expenses, is under it or holds it, and the return adds Tax Expenses back already. Tick other expense accounts.',
    'settings.sgCit.refused.directIncome': '“{name}” is Direct Income (your trade’s revenue), is under it or holds it. Tick income accounts outside it.',
    'settings.sgCit.refused.twoLists': '“{name}” is also in {other}: an account can be in one list only. Take it out of one of them.',
    'f1120.taxDepreciationSaved': 'Line 20 uses the tax depreciation saved for {year}: {amount}. The books’ depreciation is reconciled on Schedule M-1 (line 5a or 8a).',
    'f1120.taxDepreciationNone': 'Line 20 uses the books’ depreciation: no tax depreciation is saved or given for {year}.',
    'f1120s.taxDepreciationSaved': 'Line 14 uses the tax depreciation saved for {year}: {amount}. The books’ depreciation is reconciled on Schedule M-1.',
    'f1120s.taxDepreciationNone': 'Line 14 uses the books’ depreciation: no tax depreciation is saved or given for {year}.',
    'f1120.page1Title': 'Page 1: income and deductions',
    'f1120.mealsTitle': 'Meals (line 26)',
    'f1120.meals': 'Meals: {total}, of which {percent}% is deductible ({deductible}); {notDeductible} is not.',
    'f1120.tieTitle': 'Line 28 and the books',
    'f1120.tie': 'The books’ net income is {books}; line 28 is {line28}.',
    'f1120.diff.outside': '{account}: {amount}, never on Form 1120.',
    'f1120.diff.meals': 'Meals: {amount}, the {percent}% that isn’t deductible.',
    'f1120.diff.unmapped': '{account}: {amount}, on no line yet.',
    'f1120.diff.any': '{account}: {amount}.',
    'f1120.diff.depreciationMore': 'Tax depreciation: {amount} more than the books’ depreciation, so line 28 is that much less.',
    'f1120.diff.depreciationLess': 'Tax depreciation: {amount} less than the books’ depreciation, so line 28 is that much more.',
    'f1120.ties': 'Every difference is explained.',
    'f1120.tieNotFinal': 'Line 28 leaves out the accounts on no line, so it isn’t final: it is once each is on a line.',
    'f1120.tieMiss.more': 'Line 28 is {amount} more than the books’ net income and the differences named, and that isn’t explained yet.',
    'f1120.tieMiss.less': 'Line 28 is {amount} less than the books’ net income and the differences named, and that isn’t explained yet.',
    'f1120.unmappedTitle': 'Accounts on no line',
    'f1120.unmappedWhy': 'Pacioli doesn’t guess these. Ask your agent to put each on a line, or leave them to your preparer.',
    'f1120.outsideTitle': 'Never on Form 1120',
    'f1120.schedulesTitle': 'Which schedules are required',
    'f1120.schedules.required': 'Schedules L, M-1 and M-2 are required.',
    'f1120.schedules.small': 'Total receipts and total assets are both under {limit}: Schedule K question 13 is Yes, and Schedules L, M-1 and M-2 aren’t required (shown anyway). Question 13 asks for the year’s cash distributions, {cash}, and the book value of property distributions, {property}.',
    'f1120.schedules.m3': 'Total assets at the year’s end are {limit} or more: Schedule M-3 is required instead of Schedule M-1, and Schedules L and M-2 are required. Pacioli doesn’t build Schedule M-3.',
    'f1120.scheduleLTitle': 'Schedule L: balance sheets per books',
    'f1120.col.beginning': 'Beginning of year',
    'f1120.col.end': 'End of year',
    'f1120.net': 'net {amount}',
    'f1120.lTies': 'Total assets match total liabilities and equity at both dates.',
    'f1120.scheduleM1Title': 'Schedule M-1: books to return',
    'f1120.m3Instead': 'This corporation files Schedule M-3 instead; Pacioli doesn’t build M-3.',
    'f1120.onLine': 'Line {line}: {amount}',
    'f1120.onScheduleLine': '{schedule}, line {line}: {amount}',
    'f1120.onScheduleColumn': '{schedule}, column ({column}): {amount}',
    'f1120.m1Ties': 'Line 10 equals page 1, line 28.',
    'f1120.m1Miss.more': 'Line 10 is {amount} more than page 1, line 28.',
    'f1120.m1Miss.less': 'Line 10 is {amount} less than page 1, line 28.',
    'f1120.m1Unmapped': 'The accounts on no line are in the books’ income but not on page 1: choose their lines.',
    'f1120.scheduleM2Title': 'Schedule M-2: unappropriated retained earnings',
    'f1120.m2Item': 'Line {line}: {date}, {account}, {amount} ({reference})',
    'f1120.m2NotCounted': 'Not counted this year',
    'f1120.m2Ties': 'Line 8 equals Schedule L, line 25 at the year’s end.',
    'f1120.m2Miss.more': 'Line 8 is {amount} more than Schedule L, line 25 at the year’s end.',
    'f1120.m2Miss.less': 'Line 8 is {amount} less than Schedule L, line 25 at the year’s end.',
    'f1120.fromLastYearTitle': 'Declared before this year, paid in it',
    'f1120.payment': '{date}: {amount} ({reference})',
    'f1120.estimatedTitle': 'Estimated tax paid (Schedule J, line 14)',
    'f1120.noTaxAccount': 'No federal income tax account is named, so no payment is counted: ask your agent which account holds it.',
    'f1120.afterFourth': 'after the 4th installment',
    'f1120.installmentN': 'installment {n}',
    'f1120.installmentLine': 'Installment {n}: due {due}, paid {paid}',
    'f1120.movedFrom': 'Printed as {printed}; moved past a weekend or legal holiday.',
    'f1120.estimatedTotal': 'Line 14: {amount}',
    'f1120.earlierYearTitle': 'Paid on an earlier year’s tax: not line 14',
    'f1120.toExpenseTitle': 'Paid straight to the expense: not in line 14',
    'f1120.toExpenseWhy': 'A payment booked to the expense isn’t read as an estimated tax payment. Move it to an asset account such as Prepaid Federal Income Tax, or your preparer enters it.',
    'f1120.preparer.lines-29a-36': 'Lines 29a to 36',
    'f1120.preparer.schedule-j-line-13': 'Schedule J, line 13',
    'f1120.preparer.form-2220': 'Form 2220 (Schedule J, line 14)',
    'f1120.preparer.form-4562': 'Form 4562',
    'f1120.preparer.distribution-never-declared': 'Counted as a dividend, never declared',
    'f1120.preparer.schedule-m2-line-1': 'Carried from last year’s return',
    'f1120.preparer.charitable-limit': 'The charitable contributions limit',
    'f1120.preparer.form-1125-a': 'Form 1125-A',
    'f1120.preparer.form-1125-e': 'Form 1125-E',
    'f1120.preparer.loans-due-within-a-year': 'Loans due within a year (Schedule L, lines 17 and 20)',
    'f1120.preparer.meals-exceptions': 'Meals exceptions',
    'f1120.preparer.short-tax-year': 'A short tax year',
    'f1120.preparer.stock-distributions': 'Stock distributions',
    'f1120.refused.typeOn': 'Form 1120 is for a US C corporation on the tax year’s last day. On {date} this company’s organization type was {type}.',
    'f1120.refused.typeLastDay': 'Form 1120 is for a US C corporation on the tax year’s last day. On that day this company’s organization type was {type}.',
    'f1120.refused.noType': 'not set',
    'f1120.refused.itsReturn': 'Its return is',
    'f1120.refused.ifWrong': 'If that type is wrong, the owner changes it in Settings.',
    'f1120.refused.later': 'The IRS hasn’t published the {year} Form 1120 yet; Pacioli adds it when it does. Choose {years}.',
    'f1120.refused.earlier': 'Pacioli has Form 1120 for {years} only: the form’s lines and rules come from that year’s IRS form and instructions. Choose {years}.',
    'f1120.refused.noFiscalYear': 'No fiscal year of this company begins in {year}, so there is no Form 1120 for it: a return covers the calendar year or a fiscal year that begins in that year.',
    'f1120.line.1a': 'Gross receipts or sales',
    'f1120.line.1b': 'Returns and allowances',
    'f1120.line.1c': 'Balance. Subtract line 1b from line 1a',
    'f1120.line.2': 'Cost of goods sold (attach Form 1125-A)',
    'f1120.line.3': 'Gross profit. Subtract line 2 from line 1c',
    'f1120.line.4': 'Dividends and inclusions (Schedule C, line 23)',
    'f1120.line.5': 'Interest',
    'f1120.line.6': 'Gross rents',
    'f1120.line.7': 'Gross royalties',
    'f1120.line.8': 'Capital gain net income (attach Schedule D (Form 1120))',
    'f1120.line.9': 'Net gain or (loss) from Form 4797, Part II, line 17 (attach Form 4797)',
    'f1120.line.10': 'Other income (see instructions—attach statement)',
    'f1120.line.11': 'Total income. Add lines 3 through 10',
    'f1120.line.12': 'Compensation of officers (see instructions—attach Form 1125-E)',
    'f1120.line.13': 'Salaries and wages (less employment credits)',
    'f1120.line.14': 'Repairs and maintenance',
    'f1120.line.15': 'Bad debts',
    'f1120.line.16': 'Rents',
    'f1120.line.17': 'Taxes and licenses',
    'f1120.line.18': 'Interest (see instructions)',
    'f1120.line.19': 'Charitable contributions',
    'f1120.line.20': 'Depreciation from Form 4562 not claimed on Form 1125-A or elsewhere on return (attach Form 4562)',
    'f1120.line.21': 'Depletion',
    'f1120.line.22': 'Advertising',
    'f1120.line.23': 'Pension, profit-sharing, etc., plans',
    'f1120.line.24': 'Employee benefit programs',
    'f1120.line.25': 'Energy efficient commercial buildings deduction (attach Form 7205)',
    'f1120.line.26': 'Other deductions (attach statement)',
    'f1120.line.27': 'Total deductions. Add lines 12 through 26',
    'f1120.line.28': 'Taxable income before net operating loss deduction and special deductions. Subtract line 27 from line 11',
    'f1120.line.29a': 'Net operating loss deduction (see instructions)',
    'f1120.line.29b': 'Special deductions (Schedule C, line 24)',
    'f1120.line.29c': 'Add lines 29a and 29b',
    'f1120.line.30': 'Taxable income. Subtract line 29c from line 28',
    'f1120.line.31': 'Total tax (Schedule J, line 12)',
    'f1120.line.32': 'First installment of section 1062 applicable net tax liability',
    'f1120.line.33': 'Total payments, credits, and section 1062 applicable net tax liability (Schedule J, line 23)',
    'f1120.line.34': 'Estimated tax penalty',
    'f1120.line.35': 'Amount owed',
    'f1120.line.36': 'Overpayment',
    'f1120s.title': 'Form 1120-S (U.S. Income Tax Return for an S Corporation)',
    'f1120s.formYear': 'Form 1120-S {year}: U.S. Income Tax Return for an S Corporation',
    'f1120s.taxDepreciationGiven': 'Line 14 uses the tax depreciation from the link, for this view only: {amount}. The books’ depreciation is reconciled on Schedule M-1.',
    'f1120s.notFinalWhy': 'Accounts on no line: {n}. Line 22 and Schedule K line 18 aren’t final until each is on a line.',
    'f1120s.mealsTitle': 'Meals (line 20)',
    'f1120s.kTitle': 'Schedule K: shareholders’ pro rata share items',
    'f1120s.tieTitle': 'Schedule K line 18 and the books',
    'f1120s.tie': 'The books’ net income is {books}; Schedule K line 18 is {line18}.',
    'f1120s.diff.outside': '{account}: {amount}, never in line 18.',
    'f1120s.diff.nondeductible': 'Nondeductible expenses: {amount} (Schedule K line 16c), in the books but not in line 18.',
    'f1120s.diff.taxExempt': 'Tax-exempt income: {amount} (Schedule K line 16a), in the books but not in line 18.',
    'f1120s.diff.depreciationMore': 'Tax depreciation: {amount} more than the books’ depreciation, so line 18 is that much less.',
    'f1120s.diff.depreciationLess': 'Tax depreciation: {amount} less than the books’ depreciation, so line 18 is that much more.',
    'f1120s.tieNotFinal': 'Line 18 leaves out the accounts on no line, so it isn’t final: it is once each is on a line.',
    'f1120s.tieMiss.more': 'Schedule K line 18 is {amount} more than the books’ net income and the differences named, and that isn’t explained yet.',
    'f1120s.tieMiss.less': 'Schedule K line 18 is {amount} less than the books’ net income and the differences named, and that isn’t explained yet.',
    'f1120s.outsideTitle': 'Never on Form 1120-S',
    'f1120s.schedules.small': 'Total receipts and total assets are both under {limit}: Schedule B question {question} is Yes, and Schedules L and M-1 aren’t required (shown anyway). Schedule M-2 is required.',
    'f1120s.m1Ties': 'Line 8 equals Schedule K line 18.',
    'f1120s.m1Miss.more': 'Line 8 is {amount} more than Schedule K line 18.',
    'f1120s.m1Miss.less': 'Line 8 is {amount} less than Schedule K line 18.',
    'f1120s.m1Unmapped': 'The accounts on no line are in the books’ income but not in Schedule K line 18: choose their lines.',
    'f1120s.m2Title': 'Schedule M-2: the accumulated adjustments account and other accounts',
    'f1120s.m2ColA': 'Column (a), AAA',
    'f1120s.m2OtherColumns': 'Columns (b) to (d): previously taxed income, accumulated earnings and profits, other adjustments.',
    'f1120s.opening.stated': 'Line 1 as stated by the owner: {amount}.',
    'f1120s.opening.rolled': 'Line 1 is last year’s line 8: {amount}.',
    'f1120s.opening.firstSYear': 'Line 1 is 0: the first year as an S corporation.',
    'f1120s.opening.unknown': 'Line 1 isn’t known: the owner states the AAA at the start of the year in Settings, on the S corporation card.',
    'f1120s.opening.open': 'State the opening AAA',
    'f1120s.distTitle': 'The year’s distributions',
    'f1120s.dist': '{date}: {amount}, {kind}, to {party} ({reference})',
    'f1120s.distNoParty': '{date}: {amount}, {kind}, naming no shareholder ({reference})',
    'f1120s.distKind.cash': 'cash',
    'f1120s.distKind.property': 'property',
    'f1120s.distKind.stock': 'stock',
    'f1120s.k1Title': 'Schedule K-1: each shareholder’s share',
    'f1120s.k1None': 'No K-1s yet: the shareholders aren’t recorded for every day of the year.',
    'f1120s.k1Share': 'Share of the year: {percent}% ({days} share-days: shares held × days).',
    'f1120s.k1Box': 'Box {box}',
    'f1120s.k1Distributions': 'Box 16 code D (distributions): {amount}',
    'f1120s.checksTitle': 'Distribution checks for your tax preparer',
    'f1120s.checks.statePayroll': 'State their payroll code',
    'f1120s.refused.typeOn': 'Form 1120-S is for a US S corporation throughout the tax year. On {date} this company’s organization type was {type}.',
    'f1120s.refused.notUs': 'Form 1120-S is for a US S corporation; this company isn’t a US company.',
    'f1120s.refused.ended': 'Its S status ended inside this tax year. The year an S status ends is two short tax years; that’s for your preparer.',
    'f1120s.refused.fromInside': 'It is an S corporation from {date}, inside this tax year. An S election takes effect at the start of a tax year, so that date is for your preparer to check.',
    'f1120s.refused.fromLater': 'It is an S corporation from {date}: choose {year} or later.',
    'f1120s.refused.later': 'The IRS hasn’t published the {year} Form 1120-S yet; Pacioli adds it when it does. Choose {years}.',
    'f1120s.refused.earlier': 'Pacioli has Form 1120-S for {years} only: the form’s lines and rules come from that year’s IRS form and instructions. Choose {years}.',
    'f1120s.refused.noFiscalYear': 'No fiscal year of this company begins in {year}, so there is no Form 1120-S for it: a return covers the calendar year or a fiscal year that begins in that year.',
    'f1065.title': 'Form 1065 (U.S. Return of Partnership Income)',
    'f1065.formYear': 'Form 1065 {year}: U.S. Return of Partnership Income',
    'f1065.notFinalWhy': 'Accounts on no line: {n}. Line 23 and the partners’ K-1s aren’t final until each is on a line.',
    'f1065.checksTitle': 'Checks on these figures',
    'f1065.check.box1Total': 'Box 1 doesn’t add up to line 23',
    'f1065.check.itemLTotal': 'Item L doesn’t tie to the books’ capital',
    'f1065.check.m1Tie': 'Schedule M-1 doesn’t tie',
    'f1065.check.capitalStock': 'Capital stock or dividends in a partnership',
    'f1065.check.capitalNotNamed': 'Capital rows with no partner named',
    'f1065.check.drawingsNotNamed': 'Drawings rows with no partner named',
    'f1065.check.gpNotNamed': 'Guaranteed payments with no partner named',
    'f1065.check.notAPartner': '{partner} isn’t a recorded partner',
    'f1065.check.agentDrafts': 'Your agent can draft the correction for your approval.',
    'f1065.mealsTitle': 'Meals (line {line})',
    'f1065.kTitle': 'Schedule K: partners’ distributive share items',
    'f1065.analysisTitle': 'Analysis of Net Income (Loss)',
    'f1065.analysis.line1': 'Line 1, net income (loss): {amount}',
    'f1065.analysis.generalPartners': 'Line 2, general partners: {amount}',
    'f1065.analysis.limitedPartners': 'Line 2, limited partners: {amount}',
    'f1065.analysis.llcMembers': 'Line 2, LLC members: {amount}',
    'f1065.tieTitle': 'The Analysis of Net Income, line 1, and the books',
    'f1065.tie': 'The books’ net income is {books}; the Analysis of Net Income, line 1, is {line1}.',
    'f1065.diff.guaranteedPayments': 'Guaranteed payments: {amount}, an expense in the books and a partner item on line 1.',
    'f1065.diff.outside': '{account}: {amount}, never in line 1.',
    'f1065.diff.nondeductible': 'Nondeductible expenses: {amount}, in the books but not in line 1.',
    'f1065.diff.taxExempt': 'Tax-exempt income: {amount}, in the books but not in line 1.',
    'f1065.diff.unmapped': '{account}: {amount}, on no line yet.',
    'f1065.tieNotFinal': 'Line 1 leaves out the accounts on no line, so it isn’t final: it is once each is on a line.',
    'f1065.tieMiss.more': 'Line 1 is {amount} more than the books’ net income and the differences named, and that isn’t explained yet.',
    'f1065.tieMiss.less': 'Line 1 is {amount} less than the books’ net income and the differences named, and that isn’t explained yet.',
    'f1065.outsideTitle': 'Never on Form 1065',
    'f1065.q4Title': 'Schedule B, question 4: a small partnership',
    'f1065.q4.a': '(a) Total receipts {amount}, under {limit}: holds.',
    'f1065.q4.aNot': '(a) Total receipts {amount}, not under {limit}: doesn’t hold.',
    'f1065.q4.b': '(b) Total assets {amount}, under {limit}: holds.',
    'f1065.q4.bNot': '(b) Total assets {amount}, not under {limit}: doesn’t hold.',
    'f1065.m3.required': 'Schedule M-3: required.',
    'f1065.m3.notRequired': 'Schedule M-3: not required.',
    'f1065.m1Ties': 'Line 9 equals the Analysis of Net Income, line 1.',
    'f1065.m1Miss.more': 'Line 9 is {amount} more than the Analysis of Net Income, line 1.',
    'f1065.m1Miss.less': 'Line 9 is {amount} less than the Analysis of Net Income, line 1.',
    'f1065.m2Title': 'Schedule M-2: the partners’ capital accounts',
    'f1065.m2ItemsTitle': 'What makes up the lines',
    'f1065.m2Item': '{date}: line {line}, {amount}, {party} ({reference})',
    'f1065.m2ItemNoParty': '{date}: line {line}, {amount} ({reference})',
    'f1065.m2ItemNoReference': '{date}: line {line}, {amount}',
    'f1065.m2ItemPartyNoReference': '{date}: line {line}, {amount}, {party}',
    'f1065.m2Ties': 'Line 9 equals Schedule L, line 21 (the partners’ capital).',
    'f1065.m2Miss.more': 'Line 9 is {amount} more than Schedule L, line 21.',
    'f1065.m2Miss.less': 'Line 9 is {amount} less than Schedule L, line 21.',
    'f1065.k1Title': 'Schedule K-1, one for each partner',
    'f1065.k1.notRecorded': 'Not a recorded partner',
    'f1065.k1.itemJ': 'Item J: shares of profit, loss and capital',
    'f1065.k1.capital': 'Capital',
    'f1065.k1.selfEmployment': 'Box 14, code A (self-employment earnings): {amount}',
    'f1065.k1.selfEmploymentListed': 'Box 14, code A (self-employment earnings): for your preparer',
    'f1065.k1.itemL': 'Item L: the partner’s capital account (book figures)',
    'f1065.itemL.beginning': 'Beginning capital account',
    'f1065.itemL.contributed': 'Capital contributed during the year',
    'f1065.itemL.currentYear': 'Current year net income (loss)',
    'f1065.itemL.otherChange': 'Other increase (decrease)',
    'f1065.itemL.withdrawals': 'Withdrawals and distributions',
    'f1065.itemL.ending': 'Ending capital account',
    'f1065.itemL.perBooks': 'Per the books',
    'f1065.preparer.tax-basis-capital': 'Capital on the tax basis',
    'f1065.preparer.special-allocations': 'Special allocations',
    'f1065.preparer.liabilities-and-built-in-gain': 'Liabilities and built-in gain',
    'f1065.preparer.other-schedules': 'Other schedules',
    'f1065.preparer.due-date': 'The due date',
    'f1065.preparer.self-employment': 'Self-employment earnings',
    'f1065.preparer.health-insurance': 'Partners’ health insurance',
    'f1065.preparer.varying-interests': 'Shares that changed in the year',
    'f1065.preparer.property-distribution': 'Distributions of property',
    'f1065.preparer.property-contribution': 'Property contributed',
    'f1065.preparer.drawings-still-owed': 'Owed to partners at the year’s end',
    'f1065.preparer.earlier-years-not-closed': 'Earlier years not closed',
    'f1065.preparer.form-1125-a': 'Form 1125-A (cost of goods sold)',
    'f1065.preparer.form-4562': 'Form 4562 (depreciation)',
    'f1065.preparer.meals-exceptions': 'Meals exceptions',
    'f1065.preparer.short-tax-year': 'A short tax year',
    'f1065.refused.typeOn': 'Form 1065 is for a US partnership on every day of the tax year. On {date} this company’s organization type was {type}.',
    'f1065.refused.notUs': 'Form 1065 is for a US partnership; this company isn’t a US company.',
    'f1065.refused.later': 'The IRS hasn’t published the {year} Form 1065 yet; Pacioli adds it when it does. Choose {years}.',
    'f1065.refused.earlier': 'Pacioli has Form 1065 for {years} only: the form’s lines and rules come from that year’s IRS form and instructions. Choose {years}.',
    'f1065.refused.noFiscalYear': 'No fiscal year of this company begins in {year}, so there is no Form 1065 for it: a return covers the calendar year or a fiscal year that begins in that year.',
    // task u126 (Product/UX u126 B-S3-3): the year's split, on Form 1065.
    'f1065.alloc.interim': 'How {year} is split: at each change of shares (an interim closing of the books).',
    'f1065.alloc.proration': 'How {year} is split: by days, as the partners selected in writing on {date}.',
    'f1065.alloc.change': 'Change it in Settings',
    'f1120s.preparer.lines-23a-28': 'Tax and payments (lines 23a–28)',
    'f1120s.preparer.m2-columns-b-d': 'Schedule M-2, columns (b)–(d)',
    'f1120s.preparer.meals-exceptions': 'Meals exceptions',
    'f1120s.preparer.property-distributions': 'Distributions of property',
    'f1120s.preparer.distributions-not-named': 'Distributions naming no shareholder',
    'f1120s.preparer.distributions-declared-not-paid': 'Declared, not paid by the year’s end',
    'f1120s.preparer.distributions-declared-before': 'Declared before the year, paid in it',
    'f1120s.preparer.distribution-counted-earlier': 'Declared in the year, paid in an earlier year',
    'f1120s.preparer.distributions-paid-over-declared': 'Paid more than declared',
    'f1120s.preparer.distributions-paid-over-declared-unnamed': 'Paid more than declared, naming no one',
    'f1120s.preparer.opening-owed-to-shareholders': 'Owed to shareholders at the year’s start',
    'f1120s.preparer.net-negative-adjustment': 'A net negative adjustment',
    'f1120s.preparer.shareholder-loans': 'Loans to shareholders',
    'f1120s.preparer.shareholder-payable-debit': 'A shareholder’s debit on a payable: advance or loan?',
    'f1120s.preparer.shareholder-tax-paid': 'Tax paid for a shareholder',
    'f1120s.preparer.stock-movements': 'Shares issued or bought back',
    'f1120s.preparer.section-1377a2-election': 'The section 1377(a)(2) election',
    'f1120s.preparer.short-tax-year': 'A short tax year',
    'f1120s.preparer.capital-gains': 'Capital gains (Schedule D)',
    'f1120s.preparer.rental-real-estate': 'Rental real estate (Form 8825)',
    'f1120s.preparer.form-4562': 'Depreciation (Form 4562)',
    'f1120s.preparer.form-1125-a': 'Cost of goods sold (Form 1125-A)',
    'f1120s.preparer.form-1125-e': 'Officers’ compensation (Form 1125-E)',
    'f1120s.preparer.distribution-returned': 'A distribution returned',
    'f1120s.preparer.c-year-dividend-returned': 'A C-year dividend returned',
    'f1120s.line.1a': 'Gross receipts or sales',
    'f1120s.line.1b': 'Less returns and allowances',
    'f1120s.line.1c': 'Balance. Subtract line 1b from line 1a',
    'f1120s.line.2': 'Cost of goods sold (attach Form 1125-A)',
    'f1120s.line.3': 'Gross profit. Subtract line 2 from line 1c',
    'f1120s.line.4': 'Net gain (loss) from Form 4797, Part II, line 17 (attach Form 4797)',
    'f1120s.line.5': 'Other income (loss) (see instructions—attach statement)',
    'f1120s.line.6': 'Total income (loss). Add lines 3 through 5',
    'f1120s.line.7': 'Compensation of officers (see instructions—attach Form 1125-E)',
    'f1120s.line.8': 'Salaries and wages (less employment credits)',
    'f1120s.line.9': 'Repairs and maintenance',
    'f1120s.line.10': 'Bad debts',
    'f1120s.line.11': 'Rents',
    'f1120s.line.12': 'Taxes and licenses',
    'f1120s.line.13': 'Interest (see instructions)',
    'f1120s.line.14': 'Depreciation from Form 4562 not claimed on Form 1125-A or elsewhere on return (attach Form 4562)',
    'f1120s.line.15': 'Depletion (do not deduct oil and gas depletion)',
    'f1120s.line.16': 'Advertising',
    'f1120s.line.17': 'Pension, profit-sharing, etc., plans',
    'f1120s.line.18': 'Employee benefit programs',
    'f1120s.line.19': 'Energy efficient commercial buildings deduction (attach Form 7205)',
    'f1120s.line.20': 'Other deductions (attach statement)',
    'f1120s.line.21': 'Total deductions. Add lines 7 through 20',
    'f1120s.line.22': 'Ordinary business income (loss). Subtract line 21 from line 6',
    'f1120s.line.23a': 'Excess net passive income or LIFO recapture tax (see instructions)',
    'f1120s.line.23b': 'Tax from Schedule D (Form 1120-S)',
    'f1120s.line.23c': 'Add lines 23a and 23b (see instructions for additional taxes)',
    'f1120s.line.24a': "Current year's estimated tax payments and preceding year's overpayment credited to the current year",
    'f1120s.line.24b': 'Tax deposited with Form 7004',
    'f1120s.line.24c': 'Credit for federal tax paid on fuels (attach Form 4136)',
    'f1120s.line.24d': 'Elective payment election amount from Form 3800',
    'f1120s.line.24z': 'Add lines 24a through 24d',
    'f1120s.line.25': 'Estimated tax penalty (see instructions)',
    'f1120s.line.26': 'Amount owed',
    'f1120s.line.27': 'Overpayment',
    'f1120s.line.28': 'Enter amount from line 27: Credited to 2026 estimated tax, Refunded',
    'scheduleC.year': 'Tax year',
    'scheduleC.print': 'Print',
    'scheduleC.received1099Help': 'The 1099‑NEC and 1099‑K forms you received for the year, as on the forms. They’re saved for the year, matched to line 1, and never booked.',
    'scheduleC.badAmount': 'Type the amount as on the form, above 0, e.g. 5000.00.',
    'scheduleC.refused.notSoleProprietor': 'Schedule C is for a US sole proprietor or single-member LLC. This company’s organization type is another; the owner can change it in Settings.',
    'scheduleC.refused.year': 'Pacioli has Schedule C for 2026 only: the form’s lines and rules come from that year’s IRS form and instructions. Choose 2026.',
    'scheduleC.formYear': 'Schedule C (Form 1040) {year}: Profit or Loss From Business',
    'scheduleC.period': '{from} – {to}, in {currency}',
    'scheduleC.part.I': 'Part I: Income',
    'scheduleC.part.II': 'Part II: Expenses',
    'scheduleC.part.III': 'Part III: Cost of goods sold',
    'scheduleC.col.line': 'Line',
    'scheduleC.col.label': 'As printed on the form',
    'scheduleC.col.amount': 'Amount',
    'scheduleC.listed': 'For the preparer',
    'scheduleC.mealsLine': '{total} of meals at {percent}%: {deductible}',
    'scheduleC.note.13': 'The books’ depreciation: the book figure. Tax depreciation and its elections are the preparer’s.',
    'scheduleC.note.30': 'Not computed: the business use of the home is the preparer’s (Form 8829 or the simplified method).',
    'scheduleC.note.31': 'Line 29 less line 30; line 30 isn’t taken here.',
    'scheduleC.note.35': 'The stock accounts at the start of the year.',
    'scheduleC.note.36-39': 'Worked out: line 42 plus line 41 less line 35. The books don’t split purchases, labor, materials and other costs.',
    'scheduleC.note.41': 'The stock accounts at the end of the year.',
    'scheduleC.note.42': 'The cost of goods sold accounts on line 4.',
    'scheduleC.by.company': 'set for this company',
    'scheduleC.by.group': 'as its group {group}',
    'scheduleC.by.type': 'by its account type',
    'scheduleC.by.standard': 'the Standard chart’s account',
    'scheduleC.by.name': 'by its name',
    'scheduleC.tieTitle': 'Line 31 and the profit and loss',
    'scheduleC.tie': 'The year’s net profit in the profit and loss is {pl}; line 31 is {line31}.',
    'scheduleC.diff.meals': '{amount}: the {percent}% of meals that isn’t deductible',
    'scheduleC.diff.outside': '{amount}: {account}, never on Schedule C',
    'scheduleC.diff.unmapped': '{amount}: {account}, on no line',
    'scheduleC.diff.any': '{amount}: {account}',
    'scheduleC.ties': 'Every difference is explained.',
    'scheduleC.unplaced': 'Accounts on no line yet: {n}. Line 31 leaves them out, so it isn’t final until each is placed.',
    'scheduleC.unplacedLower': 'Accounts on no line yet: {n}. Leaving them out makes line 31 {amount} lower, so it isn’t final until each is placed.',
    'scheduleC.unplacedHigher': 'Accounts on no line yet: {n}. Leaving them out makes line 31 {amount} higher, so it isn’t final until each is placed.',
    'scheduleC.notFinal': 'Not final: accounts on no line yet: {n} (the list below)',
    'scheduleC.above': 'Line 31 is {amount} above the profit and loss’s net profit.',
    'scheduleC.below': 'Line 31 is {amount} below the profit and loss’s net profit.',
    'scheduleC.overLine1': 'The forms come to {amount} more than line 1. Check that every payment they report is in the books. A 1099‑K counts gross, so refunds, fees and sales tax can explain part of it. Pacioli doesn’t change line 1.',
    'scheduleC.mealsBefore': 'meals before halving: {amount}',
    'scheduleC.notTie': '{amount} is not explained. Tell your accountant.',
    'scheduleC.unmappedTitle': 'Accounts on no line',
    'scheduleC.unmappedWhy': 'Pacioli doesn’t guess these. Ask your agent to put each on a line (for example: put Coworking Desk on line 20b), or leave them to your preparer.',
    'scheduleC.outsideTitle': 'Never on Schedule C',
    'scheduleC.preparerTitle': 'For the preparer',
    'scheduleC.preparer.home-office': 'Home office (line 30)',
    'scheduleC.preparer.vehicle': 'Vehicle method (line 9)',
    'scheduleC.preparer.depreciation': 'Depreciation (line 13)',
    'scheduleC.preparer.self-employment-tax': 'Self-employment tax (Schedule SE)',
    'scheduleC.preparer.meals-80-percent': 'Meals at 80% or 100%',
    'scheduleC.onLine': 'line {line}: {amount}',
    'scheduleC.drawsTitle': 'Owner’s draws',
    'scheduleC.drawsWhy': 'What the owner took out is equity, never an expense on Schedule C.',
    'scheduleC.received1099Title': '1099 forms received',
    // issue 172 (task us2): Schedule C's header answers.
    'scheduleC.hdr.title': 'Questions on Schedule C for {year}',
    'scheduleC.hdr.f': 'F. Accounting method',
    'scheduleC.hdr.cash': 'Cash',
    'scheduleC.hdr.accrual': 'Accrual',
    'scheduleC.hdr.methodOther': 'Other',
    'scheduleC.hdr.otherIs': 'Other: {words}',
    'scheduleC.hdr.otherLabel': 'Which method?',
    'scheduleC.hdr.otherNeeded': 'Say which method, in up to 60 characters, for example "hybrid".',
    'scheduleC.hdr.inv': 'Inventory (section 471(c))',
    'scheduleC.hdr.invInventory': 'Kept as inventory (Part III)',
    'scheduleC.hdr.invSupplies': 'Treated as materials and supplies',
    'scheduleC.hdr.invBooks': 'Follows the books\' own treatment',
    'scheduleC.hdr.i': 'I. Payments that need Forms 1099',
    'scheduleC.hdr.iYes': 'Yes. Suppliers marked as needing a 1099 and paid enough to need one: {n}.',
    'scheduleC.hdr.iNo': 'No: none of the suppliers marked as needing a 1099 was paid enough to need one.',
    'scheduleC.hdr.iNoneMarked': 'No supplier is marked as needing a 1099, so the books show none. If the business paid contractors, mark them on the Forms 1099 page, or ask your agent to.',
    'scheduleC.hdr.iUnknown': 'Not known: the 1099 totals can\'t be read for {year}.',
    // task n99 (issue 172 follow-ups): the Forms 1099 page.
    'nav.form1099': 'Forms 1099',
    'nav.about.form1099': 'What each supplier marked as needing a 1099 was paid in a year, against the IRS threshold.',
    'form1099.title': 'Forms 1099',
    'form1099.intro': 'What the business paid each supplier marked as needing a 1099, by payment date.',
    'form1099.year': 'Payments made in',
    'form1099.preview': 'A preview: check each total and threshold against the IRS instructions before you file. Pacioli doesn’t file with the IRS or print the forms. Card payments count here too: card processors report those on Form 1099‑K, so take them out of a supplier’s total before you file.',
    'form1099.print': 'Print',
    'form1099.need': 'Need a 1099 for {year}',
    'form1099.needNone': 'No supplier marked as needing a 1099 was paid enough in {year} to need one.',
    'form1099.below': 'Below the threshold',
    'form1099.col.party': 'Supplier',
    'form1099.col.formBox': 'Form and box',
    'form1099.col.tin': 'TIN',
    'form1099.col.payments': 'Payments',
    'form1099.col.refunds': 'Refunds',
    'form1099.col.total': 'Paid in {year}',
    'form1099.col.actions': 'Actions',
    'form1099.formBox': '1099‑{form} box {box}, {label}',
    'form1099.tinEnding': 'Ending in {last4}',
    'form1099.tinMissing': 'No TIN on file: the form needs one.',
    'form1099.negative': 'Refunds in {year} came to more than was paid.',
    'form1099.thresholds': 'Thresholds used',
    'form1099.thresholdLine': '{formBox}: {amount} or more',
    'form1099.source': 'From the IRS instructions for Forms 1099‑MISC and 1099‑NEC, revision 12/2026.',
    'form1099.unmarked': 'Paid in {year}, not marked',
    'form1099.unmarkedHelp': 'These suppliers were paid in {year} but aren’t marked as needing a 1099. A contractor, a landlord or an attorney often needs one; most incorporated suppliers don’t.',
    'form1099.empty': 'No supplier is marked as needing a 1099, and no supplier was paid in {year}.',
    'form1099.noTable': 'Pacioli has the IRS thresholds for 2026 only, so it can’t say who needs a 1099 for {year}. Your agent can read {year}’s totals with the thresholds you give it.',
    'form1099.notUs': 'Forms 1099 are for US companies; this company isn’t in the United States.',
    'form1099.notUsd': 'The company’s currency is {currency}: the IRS thresholds are in US dollars, and these totals are in {currency}.',
    'form1099.printLine': 'Forms 1099 for {year}, {company}. A preview, not filed.',
    'form1099.paid': 'Paid {amount}',
    'form1099.mark': 'Mark',
    'form1099.change': 'Change',
    'form1099.markOther': 'Mark a supplier',
    'form1099.changeFor': 'Change: {party}',
    'form1099.markFor': 'Mark: {party}',
    'form1099.ownerOnly': 'Only the owner marks suppliers as needing a 1099.',
    'form1099.reason': 'Marked on the Forms 1099 page: {party}',
    'form1099.f.title': 'Mark {party}',
    'form1099.f.party': 'Supplier',
    'form1099.f.needs': 'Needs a 1099',
    'form1099.f.yes': 'Yes',
    'form1099.f.no': 'No',
    'form1099.f.form': 'Form',
    'form1099.f.box': 'Box',
    'form1099.f.boxOption': '{box}, {label}',
    'form1099.f.tin': 'TIN (SSN, EIN or ITIN)',
    'form1099.f.tinShow': 'Show',
    'form1099.f.tinHide': 'Hide',
    'form1099.f.tinShowLabel': 'Show the TIN',
    'form1099.f.tinHideLabel': 'Hide the TIN',
    'form1099.f.tinOnFile': 'On file: ending in {last4}.',
    'form1099.f.tinNone': 'None on file.',
    'form1099.f.tinKeep': 'Leave it empty to keep what’s on file.',
    'form1099.f.tinRemove': 'Remove the TIN on file',
    'form1099.f.save': 'Save',
    'form1099.f.cancel': 'Cancel',
    'form1099.f.nothing': 'Nothing changed.',
    'form1099.saved.marked': 'Saved: {party} is marked for {formBox}.',
    'form1099.saved.unmarked': 'Saved: {party} no longer needs a 1099. Its form, box and TIN are kept.',
    'form1099.r.party': 'Type the supplier’s name.',
    'form1099.r.notSupplier': '{party} isn’t a supplier. Only a supplier is marked as needing a 1099.',
    'form1099.r.noParty': 'There’s no supplier named {party}. Pick one from the list.',
    'form1099.r.tin': 'A TIN is 9 digits: an SSN, EIN or ITIN. Dashes and spaces are fine. Type it again.',
    'form1099.r.form': 'Choose the form.',
    'form1099.r.box': 'Choose the box.',
    'form1099.r.notSaved': 'This couldn’t be saved, and nothing changed. Try again; if it keeps failing, ask your agent to look at the server’s log.',
    'scheduleC.hdr.iLink': 'See the 1099 payments for {year}',
    'scheduleC.hdr.iNoneMarkedApprover': 'No supplier is marked as needing a 1099, so the books show none. If the business paid contractors, ask the owner to mark them on the Forms 1099 page, or ask your agent to.',
    'scheduleC.hdr.iNoneMarkedViewer': 'No supplier is marked as needing a 1099, so the books show none. If the business paid contractors, the owner or the agent marks the suppliers who need a 1099.',
    'scheduleC.hdr.j': 'J. Forms 1099 filed, or to be filed',
    'scheduleC.hdr.yes': 'Yes',
    'scheduleC.hdr.no': 'No',
    'scheduleC.hdr.jNotAsked': 'Asked only when line I is Yes.',
    'scheduleC.hdr.notSet': 'Not set',
    'scheduleC.hdr.notSetLine': 'Not set. Pacioli doesn\'t assume an answer.',
    'scheduleC.hdr.statedFor': 'Stated for {year}; it carries to later years until you change it.',
    'scheduleC.hdr.savedOn': 'Saved on {date}.',
    'scheduleC.hdr.ownerOnly': 'Only the owner states these.',
    'scheduleC.hdr.set': 'Set',
    'scheduleC.hdr.change': 'Change',
    'scheduleC.hdr.save': 'Save',
    'scheduleC.hdr.cancel': 'Cancel',
    'scheduleC.hdr.saved': 'Saved. Recorded as {id}.',
    'scheduleC.hdr.unchanged': 'Nothing changed.',
    'scheduleC.hdr.reason': 'Schedule C\'s answers for {year}, on the Schedule C page',
    'scheduleC.received1099Total': '1099‑NEC {nec}, 1099‑K {k}: together {total}, against gross receipts (line 1) of {line1}.',
    'scheduleC.received1099Why': 'From the forms saved for the year, as on paper. Refunds and fees are shown apart, never taken off; Pacioli doesn’t change line 1.',
    'scheduleC.rcv.empty': 'No form saved for {year}.',
    'scheduleC.rcv.add': 'Add a form',
    'scheduleC.rcv.formCol': 'Form',
    'scheduleC.rcv.payerCol': 'Payer',
    'scheduleC.rcv.amountCol': 'Amount',
    'scheduleC.rcv.noteCol': 'Note',
    'scheduleC.rcv.actions': 'Change or remove',
    'scheduleC.rcv.payer': 'Payer, as on the form',
    'scheduleC.rcv.amount': 'Amount, as on the form',
    'scheduleC.rcv.note': 'Note (optional)',
    'scheduleC.rcv.byAgent': 'Recorded by the agent',
    'scheduleC.rcv.change': 'Change',
    'scheduleC.rcv.remove': 'Remove',
    'scheduleC.rcv.save': 'Save',
    'scheduleC.rcv.cancel': 'Cancel',
    'scheduleC.rcv.changeName': 'Change {form} from {payer}',
    'scheduleC.rcv.removeName': 'Remove {form} from {payer}',
    'scheduleC.rcv.removeTitle': 'Remove {form} from {payer}?',
    'scheduleC.rcv.removeWhat': 'Nothing in the books changes. The removal is recorded, and the form’s history stays.',
    'scheduleC.rcv.ownerOnly': 'Only the owner changes these.',
    'scheduleC.rcv.saved': 'Saved. Recorded as {id}.',
    'scheduleC.rcv.unchanged': 'Nothing changed.',
    'scheduleC.rcv.needPayer': 'Type who sent the form.',
    'scheduleC.rcv.payerLong': 'Keep the payer to 200 characters.',
    'scheduleC.rcv.noteLong': 'Keep the note to 300 characters.',
    'scheduleC.rcv.tooMany': 'Pacioli keeps up to 50 forms a year. Remove one before adding another.',
    'scheduleC.rcv.gone': 'That form is no longer saved; the list has been read again.',
    'scheduleC.rcv.reason': 'The 1099 forms received for {year}, from the Schedule C page',
    'scheduleC.rcv.over': 'The forms come to {amount} more than line 1. The match is in the summary below.',
    'scheduleC.rcv.toStatement': 'Go to the statement to attach',
    'scheduleC.rcv.fig.nec': '1099‑NEC forms',
    'scheduleC.rcv.fig.k': '1099‑K forms',
    'scheduleC.rcv.fig.together': 'Together',
    'scheduleC.rcv.fig.line1': 'Gross receipts (line 1)',
    'scheduleC.rcv.fig.difference': 'Difference',
    'scheduleC.rcv.fig.refunds': 'Refunds (line 2), shown apart',
    'scheduleC.rcv.fig.fees': 'Fees (line 10), shown apart',
    'scheduleC.rcv.kNote': 'The Schedule C instructions ask for a statement only for Forms 1099‑NEC. For a 1099‑K they point to the form’s Instructions for Payee and IRS.gov/Gig. How a 1099‑K is matched is your preparer’s.',
    'scheduleC.rcv.statementTitle': 'Statement to attach (1099‑NEC above line 1)',
    'scheduleC.rcv.statementWhy': 'The Schedule C instructions (2026), line 1, say:',
    'scheduleC.rcv.statementDraft': 'A draft with the figures. The explanation is yours or your preparer’s.',
    'scheduleC.rcv.copy': 'Copy the draft',
    'scheduleC.rcv.copied': 'Copied.',
    'scheduleC.rcv.copyFailed': 'The browser didn’t allow copying. The draft is selected: copy it with your keyboard.',
    'scheduleC.se.title': 'Self-employment tax so far (Schedule SE)',
    'scheduleC.se.titlePast': 'Self-employment tax for {year} (Schedule SE)',
    'scheduleC.se.link': 'Self-employment tax so far and the 1040-ES dates',
    'scheduleC.se.linkPast': 'Self-employment tax for {year} and the 1040-ES dates',
    'scheduleC.se.period': 'Preview: review with a US preparer. Not a filing. From this business’s profit, {from} to {to}.',
    'scheduleC.se.notFinal': 'Not final: accounts on no Schedule C line yet: {n}. Placing them can change this, and whether there is any tax.',
    'scheduleC.se.toList': 'Go to the list',
    'scheduleC.se.noProfit': 'No profit so far, so there is no self-employment tax from this business.',
    'scheduleC.se.noProfitPast': 'No profit in {year}, so there is no self-employment tax from this business.',
    'scheduleC.se.noProfitUnplaced': 'Without those accounts, this business shows no profit.',
    'scheduleC.se.under': 'Net earnings are {amount}, under {floor}: no self-employment tax from this business so far.',
    'scheduleC.se.underPast': 'Net earnings are {amount}, under {floor}: no self-employment tax from this business.',
    'scheduleC.se.underUnplaced': 'Without those accounts, net earnings are {amount}, under {floor}.',
    'scheduleC.se.fig.line31': 'Net profit so far (Schedule C line 31)',
    'scheduleC.se.fig.line31Past': 'Net profit (Schedule C line 31)',
    'scheduleC.se.fig.net': 'Net earnings ({rate} of it)',
    'scheduleC.se.fig.socialSecurity': 'Social security ({rate}, up to {limit})',
    'scheduleC.se.fig.medicare': 'Medicare ({rate})',
    'scheduleC.se.fig.tax': 'Self-employment tax on this profit',
    'scheduleC.se.fig.half': 'Half of it, deductible on your return',
    'scheduleC.se.datesTitle': 'Form 1040-ES payment dates for {year}',
    'scheduleC.se.col.payment': 'Payment',
    'scheduleC.se.col.due': 'Due',
    'scheduleC.se.col.state': 'Status',
    'scheduleC.se.payment.1': '1st',
    'scheduleC.se.payment.2': '2nd',
    'scheduleC.se.payment.3': '3rd',
    'scheduleC.se.payment.4': '4th',
    'scheduleC.se.state.passed': 'Passed',
    'scheduleC.se.state.next': 'Next',
    'scheduleC.se.state.later': 'Later',
    'scheduleC.se.datesNote': 'Dates only. Whether you must pay, and how much, is worked out on your personal return.',
    'scheduleC.se.leavesOut': 'What this leaves out: {items} and {n} more',
    'scheduleC.se.outName.wages': 'wages from a job',
    'scheduleC.se.outName.other-businesses': 'other businesses',
    'scheduleC.se.outName.spouse': 'a spouse’s business',
    'scheduleC.se.outName.additional-medicare': 'the Additional Medicare Tax',
    'scheduleC.se.outName.church': 'church income',
    'scheduleC.se.outName.optional-methods': 'the optional methods',
    'scheduleC.se.outName.line-31': 'your preparer’s changes to line 31',
    'scheduleC.se.outName.not-subject': 'income the tax doesn’t apply to',
    'scheduleC.se.out.wages': 'Wages from a job. They use up part of the year’s social security limit first, so that part can be lower.',
    'scheduleC.se.out.other-businesses': 'Your other businesses, farms and partnerships. One Schedule SE adds them together, so a loss in one lowers the others, and the $400 test is on the total.',
    'scheduleC.se.out.spouse': 'A spouse’s business. Each spouse has their own Schedule SE, and a business you run together may be split.',
    'scheduleC.se.out.additional-medicare': 'The 0.9% Additional Medicare Tax. It can apply when wages and self-employment earnings together are over $250,000 (married filing jointly), $125,000 (married filing separately) or $200,000 (others).',
    'scheduleC.se.out.church': 'Church employee income, and the rules for ministers and members of religious orders.',
    'scheduleC.se.out.optional-methods': 'The farm and nonfarm optional methods.',
    'scheduleC.se.out.line-31': 'What your preparer still changes on line 31: the home office isn’t taken off, and depreciation is the books’ figure, not the tax figure.',
    'scheduleC.se.out.not-subject': 'Schedule C income this tax doesn’t apply to: a statutory employee’s, and a notary public’s fees.',
    'scheduleC.se.source': 'From the {year} Schedule SE and its instructions, the Social Security Administration’s notice for {year} and Form 1040-ES ({year}), checked {checked}.',
    'scheduleC.source': 'From the IRS’s form and instructions, checked {checked}:',
    'scheduleC.line.1': 'Gross receipts or sales',
    'scheduleC.line.2': 'Returns and allowances',
    'scheduleC.line.3': 'Subtract line 2 from line 1',
    'scheduleC.line.4': 'Cost of goods sold (from line 42)',
    'scheduleC.line.5': 'Gross profit',
    'scheduleC.line.6': 'Other income',
    'scheduleC.line.7': 'Gross income',
    'scheduleC.line.8': 'Advertising',
    'scheduleC.line.9': 'Car and truck expenses',
    'scheduleC.line.10': 'Commissions and fees',
    'scheduleC.line.11': 'Contract labor',
    'scheduleC.line.12': 'Depletion',
    'scheduleC.line.13': 'Depreciation and section 179 expense deduction',
    'scheduleC.line.14': 'Employee benefit programs (other than on line 19)',
    'scheduleC.line.15': 'Insurance (other than health)',
    'scheduleC.line.16a': 'Interest: mortgage (paid to banks, etc.)',
    'scheduleC.line.16b': 'Interest: vehicle loan',
    'scheduleC.line.16c': 'Interest: other',
    'scheduleC.line.17': 'Legal and professional services',
    'scheduleC.line.18': 'Office expense',
    'scheduleC.line.19': 'Pension and profit-sharing plans',
    'scheduleC.line.20a': 'Rent or lease: vehicles, machinery, and equipment',
    'scheduleC.line.20b': 'Rent or lease: other business property',
    'scheduleC.line.21': 'Repairs and maintenance',
    'scheduleC.line.22': 'Supplies (not included in Part III)',
    'scheduleC.line.23': 'Taxes and licenses',
    'scheduleC.line.24a': 'Travel',
    'scheduleC.line.24b': 'Deductible meals',
    'scheduleC.line.25': 'Utilities',
    'scheduleC.line.26': 'Wages (less employment credits)',
    'scheduleC.line.27a': 'Energy efficient commercial buildings deduction (Form 7205)',
    'scheduleC.line.27b': 'Other expenses (from line 48)',
    'scheduleC.line.28': 'Total expenses before expenses for business use of home',
    'scheduleC.line.29': 'Tentative profit or (loss)',
    'scheduleC.line.30': 'Expenses for business use of your home',
    'scheduleC.line.31': 'Net profit or (loss)',
    'scheduleC.line.35': 'Inventory at beginning of year',
    'scheduleC.line.36-39': 'Purchases, labor, materials and other costs (lines 36 to 39, together)',
    'scheduleC.line.40': 'Add lines 35 through 39',
    'scheduleC.line.41': 'Inventory at end of year',
    'scheduleC.line.42': 'Cost of goods sold',
    'vatReturn.notFilled.37': 'Not in the books: 0.',
    'vatReturn.notFilled.38': 'Not in the books: 0.',
    'vatReturn.notFilled.39a': 'Not in the books: 0.',
    'vatReturn.notFilled.40b': 'Not in the books: 0.',
    'vatReturn.line.21': 'Nothing bought or sold in the period',
    'vatReturn.line.22': 'Deductible VAT carried forward from the previous period',
    'vatReturn.line.23': 'Value of goods and services bought',
    'vatReturn.line.24': 'VAT on goods and services bought',
    'vatReturn.line.25': 'VAT on goods and services bought, deductible this period',
    'vatReturn.line.26': 'Goods and services sold, not subject to VAT',
    'vatReturn.line.27': 'Goods and services sold, subject to VAT',
    'vatReturn.line.28': 'VAT on goods and services sold subject to VAT',
    'vatReturn.line.29': 'Goods and services sold at 0%',
    'vatReturn.line.30': 'Goods and services sold at 5%',
    'vatReturn.line.31': 'VAT at 5%',
    'vatReturn.line.32': 'Goods and services sold at 10%',
    'vatReturn.line.33': 'VAT at 10%',
    'vatReturn.line.32a': 'Goods and services sold, not declared for tax (KKKNT)',
    'vatReturn.line.34': 'Total sales of goods and services',
    'vatReturn.line.35': 'Total VAT on goods and services sold',
    'vatReturn.line.36': 'VAT arising in the period',
    'vatReturn.line.37': 'Decrease adjustment (earlier periods)',
    'vatReturn.line.38': 'Increase adjustment (earlier periods)',
    'vatReturn.line.39a': 'Deductible VAT taken over in the period',
    'vatReturn.line.40a': 'VAT payable on production and business in the period',
    'vatReturn.line.40b': 'Input VAT of investment projects offset against VAT payable',
    'vatReturn.line.40': 'VAT still payable for the period',
    'vatReturn.line.41': 'VAT not fully deducted this period',
    'vatReturn.line.42': 'VAT refund requested',
    'vatReturn.line.43': 'Deductible VAT carried forward to the next period',
    // issue 120 SG7: Singapore's GST F5 return page (a preview).
    // issue 120 (task inf0, lic): confirming older invoices’ UEN.
    // Issue 120 (task gn1): the owner corrects a customer's GST registration number.
    'partyGst.title': 'Correct a customer’s GST registration number',
    'partyGst.lead': 'Use this only when the number on record is wrong. Check the right one on the customer’s GST registration. Only you can do this.',
    'partyGst.now': 'On record now: {number}',
    'partyGst.nowNone': 'No GST registration number on record.',
    'partyGst.noneNote': 'There’s nothing to correct. Adding a number is your agent’s to do, and it’s always allowed.',
    'partyGst.moved': 'The number on record changed while this page was open. The number now is shown above; check it, then confirm again.',
    'partyGst.movedNone': 'The number on record was removed while this page was open, so there’s nothing to correct now.',
    'partyGst.choice': 'What to do',
    'partyGst.correct': 'Correct it',
    'partyGst.remove': 'Remove it: the customer was never GST-registered',
    'partyGst.number': 'Right GST registration number',
    'partyGst.effects': 'What this does',
    'partyGst.changes': 'Changes',
    'partyGst.change.new': 'New invoices, credit notes and drafts use the new number.',
    'partyGst.change.newRemove': 'New invoices, credit notes and drafts show no GST registration number.',
    'partyGst.change.drafts': 'Approved drafts that need approving again: {count}',
    'partyGst.change.reprint': 'Posted sales with no number kept, which will reprint with the new one: {count}',
    'partyGst.change.reprintRemove': 'Posted sales with no number kept, which will reprint without a number: {count}',
    'partyGst.change.purchasesRemove': 'Posted purchases from this party, whose prints will show no number; the InvoiceNow check flags those in its scope for the supplier’s missing GST number: {count}',
    'partyGst.change.purchases': 'Posted purchases from this party, whose prints and the GST purchase listing will show the new number: {count}',
    'partyGst.f5.title': 'Customer-accounting sales the GST F5 will flag: {count}',
    'partyGst.f5.body': 'Customer accounting (SRCA-S) applies only to a GST-registered customer. Those not already credited need a credit note and a new standard-rated invoice, through your agent. You can still confirm.',
    'partyGst.keeps': 'Doesn’t change',
    'partyGst.keepsLine': 'Posted sales issued with {number}, which keep it: {count}',
    'partyGst.keepsNone': 'No posted sale was issued with {number}.',
    'partyGst.mark.prepared': 'InvoiceNow file prepared',
    'partyGst.notListed': 'Only the newest {count} are listed.',
    'partyGst.fixOne': 'To fix one, ask your agent for a credit note against it and a new invoice.',
    'partyGst.summary.correct': 'Records {to} instead of {from} for new documents. Posted sales keep the number they were issued with.',
    'partyGst.summary.remove': 'Removes {from}: new documents show no number. Posted sales keep the number they were issued with.',
    'partyGst.confirm': 'Confirm',
    'partyGst.confirmCorrect': 'Correct the number',
    'partyGst.confirmRemove': 'Remove the number',
    'partyGst.done.headingCorrect': 'Number corrected',
    'partyGst.done.headingRemove': 'Number removed',
    'partyGst.done.now': 'The GST registration number on record is now {number}.',
    'partyGst.done.nowNone': '{party} has no GST registration number on record now.',
    'partyGst.done.shape': 'It’s saved, but it doesn’t look like a GST registration number. Check it against the customer’s GST registration.',
    'partyGst.done.kept': 'Posted sales issued with {number}: {count}. They keep it.',
    'partyGst.done.next': 'Next: for each one that needs the right number, ask your agent for a credit note against it and a new invoice.',
    'partyGst.done.back': 'Back to {page}',
    'partyGst.error.choice': 'Choose to correct the number or remove it.',
    'partyGst.error.empty': 'Type the right number.',
    'partyGst.error.same': 'That’s the number on record already.',
    'partyGst.error.number': 'This number can’t be saved. Check it and type it again.',
    'invoiceNowConfirm.title': 'Confirm older invoices’ UEN',
    'invoiceNowConfirm.sides.sales': 'Customer',
    'invoiceNowConfirm.sides.purchase': 'Supplier',
    'invoiceNowConfirm.sides.both': 'Customer and supplier',
    'invoiceNowConfirm.lead':
      'These invoices were posted before Pacioli kept the UEN with each one. Check it on the original invoice and confirm it here. Only you can, and it’s final.',
    'invoiceNowConfirm.documents': 'Documents ({count})',
    'invoiceNowConfirm.sales': 'Sales ({count})',
    'invoiceNowConfirm.purchases': 'Purchases ({count})',
    'invoiceNowConfirm.more':
      'And {count} more after these: confirm them next.',
    'invoiceNowConfirm.choice': 'Who issued or received these invoices?',
    'invoiceNowConfirm.business': 'A business',
    'invoiceNowConfirm.number': 'UEN or registration number, as on the invoice',
    'invoiceNowConfirm.numberHint':
      'An overseas business’s registration number is fine.',
    'invoiceNowConfirm.gstNumber':
      'Customer’s GST registration number, as on the invoice',
    'invoiceNowConfirm.gstNumberHint':
      'Only if the sales invoices showed one; leave it empty if not. It’s stored on the sales only.',
    'invoiceNowConfirm.individual': 'An individual',
    'invoiceNowConfirm.individualSales':
      'A customer who is a private person: InvoiceNow files NA for them.',
    'invoiceNowConfirm.individualPurchases':
      'A sole proprietor without a UEN: InvoiceNow uses their GST registration number, which is checked separately.',
    'invoiceNowConfirm.partyNow': 'On the party now: {value}',
    'invoiceNowConfirm.partyNowIndividual': 'an individual',
    'invoiceNowConfirm.partyNowUen':
      'On the party now: UEN or registration number {value}',
    'invoiceNowConfirm.partyNowGst':
      'On the party now: GST registration number {value}',
    'invoiceNowConfirm.summary.business':
      'Confirms UEN or registration number {number} for {count} documents. You can’t change it afterwards.',
    'invoiceNowConfirm.summary.businessOne':
      'Confirms UEN or registration number {number} for 1 document. You can’t change it afterwards.',
    'invoiceNowConfirm.summary.businessGst':
      'Confirms UEN or registration number {number} and customer GST registration number {gst} for {count} documents. You can’t change it afterwards.',
    'invoiceNowConfirm.summary.businessGstOne':
      'Confirms UEN or registration number {number} and customer GST registration number {gst} for 1 document. You can’t change it afterwards.',
    'invoiceNowConfirm.summary.businessGstSome':
      'Confirms UEN or registration number {number} for {count} documents, and customer GST registration number {gst} for the sales among them ({sales}). You can’t change it afterwards.',
    'invoiceNowConfirm.summary.gstNoSales':
      'The GST registration number isn’t stored this time: none of the ticked documents is a sale.',
    'invoiceNowConfirm.summary.individual':
      'Confirms {count} documents as an individual’s (no number). You can’t change it afterwards.',
    'invoiceNowConfirm.summary.individualOne':
      'Confirms 1 document as an individual’s (no number). You can’t change it afterwards.',
    'invoiceNowConfirm.confirm': 'Confirm',
    'invoiceNowConfirm.error.choice': 'Choose a business or an individual.',
    'invoiceNowConfirm.error.number':
      'Type the UEN or registration number from the original invoice.',
    'invoiceNowConfirm.error.gst':
      'This GST registration number can’t be stored on these documents. Check it on the original sales invoices, or leave it empty.',
    'invoiceNowConfirm.error.documents': 'Tick at least one document.',
    'invoiceNowConfirm.dropped':
      '{numbers} no longer need this (already confirmed, or their file was prepared), so they’re off the list. Nothing was saved. Confirm again for the rest.',
    'invoiceNowConfirm.error.notSaved':
      'Nothing was saved: one of these documents can’t be confirmed here now. Check the list, then confirm again.',
    'invoiceNowConfirm.done.heading': 'Confirmed',
    'invoiceNowConfirm.done.business':
      'UEN or registration number {number} is now stored on {count} documents.',
    'invoiceNowConfirm.done.businessOne':
      'UEN or registration number {number} is now stored on 1 document.',
    'invoiceNowConfirm.done.businessGst':
      'UEN or registration number {number} and customer GST registration number {gst} are now stored on {count} documents.',
    'invoiceNowConfirm.done.businessGstOne':
      'UEN or registration number {number} and customer GST registration number {gst} are now stored on 1 document.',
    'invoiceNowConfirm.done.businessGstSome':
      'UEN or registration number {number} is now stored on {count} documents, and customer GST registration number {gst} on the sales among them ({sales}).',
    'invoiceNowConfirm.done.individual':
      '{count} documents are now stored as an individual’s.',
    'invoiceNowConfirm.done.individualOne':
      '1 document is now stored as an individual’s.',
    'invoiceNowConfirm.done.remaining':
      '{count} more of this party’s documents still need it.',
    'invoiceNowConfirm.backToF5': 'Back to the GST F5 return',
    'invoiceNowConfirm.empty': 'Nothing left to confirm for {party}.',
    'gstF5.title': 'GST F5 return (preview)',
    'gstF5.tabTitle': 'GST F5 return {from} – {to}',
    'gstF5.preview': 'Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return.',
    'gstF5.year': 'Financial year',
    'gstF5.period': 'Period',
    'gstF5.quarters': 'Quarters',
    'gstF5.months': 'Months',
    'gstF5.otherDates': 'Other dates',
    'gstF5.print': 'Print (or save as PDF)',
    'gstF5.refused.before2024': 'This period starts before 1 January 2024. Pacioli reads IRAS’s rules from 2024 only, so it gives no F5 for it. Choose a period from January 2024, or ask your accountant about earlier periods.',
    'gstF5.refused.notSingapore': 'The GST F5 return is for a Singapore company, and this company isn’t set up as one.',
    'gstF5.state.notRegistered': 'This company has no GST registration number in Settings, so it has no GST F5 return to file.',
    'gstF5.state.addNumber': 'Add the GST registration number',
    'gstF5.state.ownerAdds': 'The owner adds it in Settings.',
    'gstF5.state.notEnded': 'This period ends on {date}, so its figures can still change.',
    'gstF5.state.uncoded.one': '{count} line has no GST code, so the boxes may be incomplete.',
    'gstF5.state.uncoded.other': '{count} lines have no GST code, so the boxes may be incomplete.',
    'gstF5.state.seeLines': 'See the lines',
    'gstF5.state.issues.one': '{count} thing to look at before you file',
    'gstF5.state.issues.other': '{count} things to look at before you file',
    'gstF5.state.seeIssues.one': 'See it',
    'gstF5.state.seeIssues.other': 'See them',
    'gstF5.invoiceNow.title': 'InvoiceNow',
    'gstF5.invoiceNow.body':
      'A company that registered for GST voluntarily on or after 1 April 2026 (a newly incorporated company: on or after 1 November 2025) must send its invoice data to IRAS through InvoiceNow. Pacioli doesn’t send invoice data, so such a company needs an InvoiceNow-Ready Solution beside Pacioli. Other GST-registered businesses join from 1 April 2028 or later, by size.',
    'gstF5.box17.yesValue': 'Yes · {value}',
    'gstF5.box17.yes': 'Yes',
    'gstF5.box17.no': 'No',
    'gstF5.issue.caNotRegistered':
      'Coded SRCA-S (customer accounting), but the customer {party} has no GST registration number.',
    'gstF5.issue.caNotRegisteredWhy':
      'IRAS applies customer accounting only to a GST-registered customer; a sale to anyone else is standard-rated (SR). Check the customer’s number, or ask your accountant about the code.',
    'gstF5.issue.caThreshold':
      'Its customer-accounting lines come to {value} before GST: S$10,000 or less.',
    'gstF5.issue.caThresholdWhyOption':
      'IRAS applies customer accounting above S$10,000, unless the supplier applies it to that customer regardless of value under IRAS’s option, with a written agreement jointly notified to the Comptroller and the yearly conditions met. Check the code with your accountant.',
    'gstF5.notFromBooksNote':
      'Pacioli fills Boxes 1 to 9, 13 and 17 from the books. Boxes 10 to 12, 14 to 16 and 18 to 21 aren’t in the books, so they are muted: answer them yourself, or ask your accountant.',
    'gstF5.notFromBooksNote14':
      'Pacioli fills Boxes 1 to 9, 13, 14 and 17 from the books. Boxes 10 to 12, 15, 16 and 18 to 21 aren’t in the books, so they are muted: answer them yourself, or ask your accountant.',
    'gstF5.col.box': 'Box',
    'gstF5.col.toEnter': 'To enter',
    'gstF5.notFromBooks': 'Not from the books',
    'gstF5.fromBooks': 'from {amount} in the books',
    'gstF5.box8.payable': 'payable to IRAS',
    'gstF5.box8.claimable': 'claimable from IRAS',
    'gstF5.box8.nil': 'nil: nothing to pay or claim',
    'gstF5.box.1': 'Total value of standard-rated supplies',
    'gstF5.box.2': 'Total value of zero-rated supplies',
    'gstF5.box.3': 'Total value of exempt supplies',
    'gstF5.box.4': 'Total value of boxes (1) + (2) + (3)',
    'gstF5.box.5': 'Total value of taxable purchases',
    'gstF5.box.6': 'Output tax due',
    'gstF5.box.7': 'Input tax and refunds claimed',
    'gstF5.box.8': 'Net GST to be paid to or claimed from IRAS',
    'gstF5.box.9': 'Total value of goods imported under the MES/ A3PL/ other approved schemes',
    'gstF5.box.10': 'Did you claim GST you refunded to tourists?',
    'gstF5.box.11': 'Did you make any bad debt relief claims and/or refund claims for reverse charge transactions?',
    'gstF5.box.12': 'Did you make any pre-registration claims?',
    'gstF5.box.13': 'Revenue',
    'gstF5.box.14': 'Did you import services and/or Low-Value Goods subject to GST under reverse charge?',
    'gstF5.box.15': 'Did you operate an electronic marketplace to supply remote services subject to GST on behalf of third-party suppliers?',
    'gstF5.box.16': 'Are you a redeliverer or electronic marketplace operator supplying imported Low-Value Goods on behalf of third-party suppliers?',
    'gstF5.box.17': 'Did you supply imported Low-Value Goods that is subject to GST?',
    'gstF5.box.18': 'Net GST per box 8 above',
    'gstF5.box.19': 'Deferred import GST payable',
    'gstF5.box.20': 'Total tax to be paid to or claimed from IRAS',
    'gstF5.box.21': 'Total value of goods imported under this scheme',
    'gstF5.box13Caveat': 'Every income account, as the books have it. IRAS asks for the main revenue, without non-operating income such as gains on disposals and grants: your accountant takes those out.',
    'gstF5.tieTitle': 'How boxes 6 and 7 tie to the books',
    'gstF5.tieIntro':
      'Boxes 6 and 7 are the GST accounts’ movements in the period. Each is checked against the GST on the invoice lines that charge it: SR or SRLVG on sales, TX on purchases.',
    'gstF5.tieIntroTwoSided':
      '{codes} purchases are in both: the GST to pay in Box 6, the same GST to claim in Box 7.',
    'gstF5.ties': 'Ties to the books',
    'gstF5.differs': 'Differs from the books',
    'gstF5.tie.account': 'Account',
    'gstF5.tie.boxCode': 'Box {box} · {code}',
    'gstF5.tie.books': 'In the books',
    'gstF5.tie.fromLines': 'On the invoice lines',
    'gstF5.tie.difference': 'Difference',
    'gstF5.differencesTitle': 'Entries that make the difference',
    'gstF5.difference': '{date}, {account} {amount}',
    'gstF5.settlementsTitle': 'Left out of Boxes 6 and 7: entries that only pay, refund or offset GST',
    'gstF5.settlement.payment': '{date}, GST paid to IRAS, {amount}',
    'gstF5.settlement.refund': '{date}, GST refunded by IRAS, {amount}',
    'gstF5.settlement.offset': '{date}, GST-Input offset against GST-Output, {amount}',
    'gstF5.uncodedTitle': 'Lines with no GST code ({count})',
    'gstF5.uncoded.line': 'line {line}',
    'gstF5.uncoded.draft': 'Draft',
    'gstF5.uncoded.posted': 'Posted',
    'gstF5.uncoded.otherTemplate': 'Its tax template, {tax}, isn’t one of the IRAS codes.',
    'gstF5.uncoded.namedAsCode':
      'Its tax template, {tax}, has an IRAS code’s name but isn’t set up as that code.',
    'gstF5.uncoded.draftWay': 'A draft isn’t in the return until it is posted: give the line its GST code before posting it.',
    'gstF5.uncoded.draftFact': 'A draft isn’t in the return until it is posted with a GST code.',
    'gstF5.uncoded.leftOutSale': 'It is left out of Boxes 1 to 4 (Box 13 still counts it as revenue).',
    'gstF5.uncoded.leftOutPurchase': 'It is left out of Box 5.',
    'gstF5.uncoded.postedWay': 'A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve.',
    'gstF5.issuesTitle': 'To look at',
    'gstF5.issue.discount': 'An invoice-level discount of {amount}.',
    'gstF5.issue.discountAfterTax': 'A discount of {amount}, given after tax.',
    'gstF5.issue.discountWhy': 'IRAS counts a supply at its discounted price, but this GST was computed before the discount, so the boxes include the undiscounted amount. Ask your accountant to adjust them.',
    'gstF5.issue.boxes': 'Boxes affected: {boxes}.',
    'gstF5.issue.noBox': 'None of its lines is in a box Pacioli fills, so no box changes.',
    'gstF5.issue.points.one': '{count} loyalty point',
    'gstF5.issue.points.other': '{count} loyalty points',
    'gstF5.issue.loyalty': 'Redeems {points}, worth {value}.',
    'gstF5.issue.loyaltyNoValue': 'Redeems {points}.',
    'gstF5.issue.loyaltyWhy': 'GST was charged on the full lines. If the business’s own points count as a discount, IRAS would want GST on the price after the points; Pacioli hasn’t confirmed that. Ask your accountant to confirm, and to adjust the boxes if so.',
    'gstF5.issue.ledgerDiffers': 'The GST accounts don’t match the invoices’ GST. Boxes 6 and 7 are the accounts’ movements, so they include the entries named under the tie. If one isn’t GST of this period, your accountant takes it out of Box 6 or 7.',
    'gstF5.issue.box13Negative': 'Box 13 (revenue) is {value} for this period: the income accounts went down more than up, for example when credit notes exceed sales. IRAS doesn’t accept a negative revenue figure: ask your accountant what to enter.',
    'gstF5.issue.accountMissing': 'The chart has no {account} account, where Box {box} is read from, so Box {box} is 0. If the company posts this GST to another account, ask your accountant for Box {box}.',
    'gstF5.csv.label': 'Label',
    'gstF5.csv.inBooks': 'Amount in the books',
    // Issue 120, InvoiceNow slice 1 (its screen): the readiness on the F5 page.
    'gstF5.invoiceNow.status.companyAndDocuments':
      'Not ready: your company’s details and {n} of {documents} lack data InvoiceNow needs.',
    'gstF5.invoiceNow.status.company':
      'Not ready: your company’s details lack data InvoiceNow needs.',
    'gstF5.invoiceNow.status.documents.one':
      'Not ready: {count} of {documents} lacks data InvoiceNow needs.',
    'gstF5.invoiceNow.status.documents.other':
      'Not ready: {count} of {documents} lack data InvoiceNow needs.',
    'gstF5.invoiceNow.status.documentsTotal.one': '{count} invoice or purchase',
    'gstF5.invoiceNow.status.documentsTotal.other':
      '{count} invoices and purchases',
    'gstF5.invoiceNow.status.uncoded.one':
      '{count} invoice or purchase has lines with no GST code, so whether it’s in InvoiceNow’s scope isn’t known yet.',
    'gstF5.invoiceNow.status.uncoded.other':
      '{count} invoices or purchases have lines with no GST code, so whether they’re in InvoiceNow’s scope isn’t known yet.',
    'gstF5.invoiceNow.status.ready.one':
      'The {count} invoice or purchase in InvoiceNow’s scope has the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
    'gstF5.invoiceNow.status.ready.other':
      'The {count} invoices and purchases in InvoiceNow’s scope have the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
    // Issue 120, reversed invoices: ready, naming the reversed ones.
    'gstF5.invoiceNow.status.readyExcept.one':
      'The {count} invoice or purchase in InvoiceNow’s scope has the data Pacioli checks, except {reversed}. Pacioli sends no files.',
    'gstF5.invoiceNow.status.readyExcept.other':
      'The {count} invoices and purchases in InvoiceNow’s scope have the data Pacioli checks, except {reversed}. Pacioli sends no files.',
    'gstF5.invoiceNow.status.readyExcept.reversed.one': '{count} reversed one',
    'gstF5.invoiceNow.status.readyExcept.reversed.other':
      '{count} reversed ones',
    'gstF5.invoiceNow.status.readyExcept.allReversed.one':
      'The {count} invoice or purchase in InvoiceNow’s scope is reversed, so it gets no InvoiceNow file.',
    'gstF5.invoiceNow.status.readyExcept.allReversed.other':
      'The {count} invoices and purchases in InvoiceNow’s scope are reversed, so none gets an InvoiceNow file.',
    'gstF5.invoiceNow.status.none':
      'No posted invoices or purchases in this period are in InvoiceNow’s scope.',
    'gstF5.invoiceNow.status.alsoUncoded.one':
      '{count} other has lines with no GST code.',
    'gstF5.invoiceNow.status.alsoUncoded.other':
      '{count} others have lines with no GST code.',
    'gstF5.invoiceNow.status.seeMissing': 'See what’s missing',
    'gstF5.invoiceNow.status.seeDocuments.one': 'See it',
    'gstF5.invoiceNow.status.seeDocuments.other': 'See them',
    'gstF5.invoiceNow.status.readFrom':
      'Read from {date}: documents dated before it are outside InvoiceNow.',
    'gstF5.invoiceNowData.title': 'InvoiceNow data',
    'gstF5.invoiceNowData.lead':
      'This section only checks the data. The agent can make InvoiceNow files for some sales; Pacioli sends nothing.',
    'gstF5.invoiceNowData.readFrom':
      'Read from {date}: documents dated before it are outside InvoiceNow.',
    'gstF5.invoiceNowData.company.title': 'Your company',
    'gstF5.invoiceNowData.company.addInSettings': 'Add it in Settings',
    'gstF5.invoiceNowData.company.askAgent': 'Ask your agent to add it.',
    'gstF5.invoiceNowData.company.ownerAdds': 'The owner adds it.',
    'gstF5.invoiceNowData.company.ownerAsksAgent':
      'The owner asks the agent to add it.',
    'gstF5.invoiceNowData.company.peppolWay':
      'It’s the ID your InvoiceNow Access Point registers for your company: usually 0195:SGUEN and your UEN. Ask your agent to add it.',
    'gstF5.invoiceNowData.company.peppolWayViewer':
      'It’s the ID your InvoiceNow Access Point registers for your company: usually 0195:SGUEN and your UEN. The owner asks the agent to add it.',
    'gstF5.invoiceNowData.company.peppolFormWay':
      'It’s the ID your InvoiceNow Access Point registers for your company, in IMDA’s form: usually 0195:SGUEN and your UEN. Ask your agent to set it again.',
    'gstF5.invoiceNowData.company.peppolFormWayViewer':
      'It’s the ID your InvoiceNow Access Point registers for your company, in IMDA’s form: usually 0195:SGUEN and your UEN. The owner asks the agent to set it again.',
    'gstF5.invoiceNowData.company.waiting.one':
      '{count} invoice or purchase waits only on these.',
    'gstF5.invoiceNowData.company.waiting.other':
      '{count} invoices and purchases wait only on these.',
    'gstF5.invoiceNowData.correction.title': 'Need a correction ({count})',
    'gstF5.invoiceNowData.correction.way':
      'Posted without it, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    'gstF5.invoiceNowData.correction.wayViewer':
      'Posted without it, so they can’t be edited. The agent can correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which the owner approves.',
    'gstF5.invoiceNowData.correction.wayRate':
      'Posted with GST at a rate other than their codes’, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    'gstF5.invoiceNowData.correction.wayRateViewer':
      'Posted with GST at a rate other than their codes’, so they can’t be edited. The agent can correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which the owner approves.',
    'gstF5.invoiceNowData.correction.wayRateMixed':
      'Posted without it or with GST at a rate other than their codes’, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    'gstF5.invoiceNowData.correction.wayRateMixedViewer':
      'Posted without it or with GST at a rate other than their codes’, so they can’t be edited. The agent can correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which the owner approves.',
    'gstF5.invoiceNowData.correction.wayPosted':
      'Already posted, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    'gstF5.invoiceNowData.correction.wayPostedViewer':
      'Already posted, so they can’t be edited. The agent can correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which the owner approves.',
    'gstF5.invoiceNowData.correction.note':
      'Ask your accountant how to correct this note.',
    // Issue 120, reversed invoices: the partial line and the tail.
    'gstF5.invoiceNowData.reversed.notYetCredited':
      'Not yet credited: {left} of {total} ({notes} so far).',
    'gstF5.invoiceNowData.reversed.money': '{currency} {amount}',
    'gstF5.invoiceNowData.reversed.count.one':
      '{count} reversed document gets no InvoiceNow file:',
    'gstF5.invoiceNowData.reversed.count.other':
      '{count} reversed documents get no InvoiceNow file:',
    'gstF5.invoiceNowData.reversed.countUnlisted.one':
      '{count} reversed document gets no InvoiceNow file.',
    'gstF5.invoiceNowData.reversed.countUnlisted.other':
      '{count} reversed documents get no InvoiceNow file.',
    'gstF5.invoiceNowData.reversed.creditNotes.one': 'credit note',
    'gstF5.invoiceNowData.reversed.creditNotes.other': 'credit notes',
    'gstF5.invoiceNowData.reversed.debitNotes.one': 'debit note',
    'gstF5.invoiceNowData.reversed.debitNotes.other': 'debit notes',
    'gstF5.invoiceNowData.reversed.leavingCredit':
      'Its credit note {name} also gets no InvoiceNow file: {lacks}',
    'gstF5.invoiceNowData.reversed.leavingDebit':
      'Its debit note {name} also gets no InvoiceNow file: {lacks}',
    'gstF5.invoiceNowData.customer.title': 'Check the customer ({count})',
    'gstF5.invoiceNowData.customer.notes':
      'Ask your accountant how to correct these notes.',
    'gstF5.invoiceNowData.customer.showAll': 'Show all {count} customers',
    'gstF5.invoiceNowData.customer.showFirst':
      'Show the first {count} customers only',
    'gstF5.invoiceNowData.customer.way':
      'If the customer is a business, correct each one as above. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
    'gstF5.invoiceNowData.customer.wayViewer':
      'If the customer is a business, each one is corrected as above. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
    'gstF5.invoiceNowData.customer.wayAlone':
      'If the customer is a business, ask your agent to correct each one with a credit note and a new invoice, which you approve. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
    'gstF5.invoiceNowData.customer.wayAloneViewer':
      'If the customer is a business, the agent can correct each one with a credit note and a new invoice, which the owner approves. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
    'gstF5.invoiceNowData.details.title': 'Need details added ({count})',
    'gstF5.invoiceNowData.details.way':
      'Ask your agent to add the missing details. These documents pick them up at once.',
    'gstF5.invoiceNowData.details.waySupplierGst':
      'Ask your agent to add each supplier’s GST registration number. These documents pick them up at once.',
    'gstF5.invoiceNowData.details.wayViewer':
      'The owner asks the agent to add them.',
    'gstF5.invoiceNowData.details.waySupplierGstViewer':
      'The owner asks the agent to add each supplier’s GST registration number.',
    'gstF5.invoiceNowData.details.wayNotSigned':
      'Your agent can’t add these to posted documents.',
    'gstF5.invoiceNowData.details.wayNotSignedViewer':
      'The agent can’t add these to posted documents.',
    // Issue 120 L20: the owner's confirm page has landed, so the owner's
    // lines (details.confirmOwner, confirm.wayOwner) link to it.
    'gstF5.invoiceNowData.details.confirmOwner':
      'You confirm it from the original invoice; your agent can’t.',
    'gstF5.invoiceNowData.details.confirmViewer':
      'The owner confirms it from the original invoice.',
    'gstF5.invoiceNowData.details.notSignedConfirm':
      'A change to the customer now won’t reach it: you confirm the number on the same page as the UEN.',
    'gstF5.invoiceNowData.details.notSignedConfirmViewer':
      'A change to the customer now won’t reach it: the owner confirms the number on the same page as the UEN.',
    // Issue 120 in1c (Product/UX's as-built S3-1): the older documents
    // whose only lack is the owner's confirmation of the UEN, by party.
    'gstF5.invoiceNowData.confirm.title': 'Confirm older UENs ({count})',
    'gstF5.invoiceNowData.confirm.showAll':
      'Show all {count} customers and suppliers',
    'gstF5.invoiceNowData.confirm.showFirst':
      'Show the first {count} customers and suppliers only',
    'gstF5.invoiceNowData.confirm.suppliers.showAll':
      'Show all {count} suppliers',
    'gstF5.invoiceNowData.confirm.suppliers.showFirst':
      'Show the first {count} suppliers only',
    'gstF5.invoiceNowData.confirm.wayOwner':
      'You confirm each UEN from the original invoice; your agent can’t.',
    'gstF5.invoiceNowData.confirm.wayViewer':
      'The owner confirms each UEN from the original invoice.',
    'gstF5.invoiceNowData.confirm.link': 'Confirm the UEN',
    'gstF5.invoiceNowData.confirm.linkLabel': 'Confirm the UEN for {party}',
    'gstF5.invoiceNowData.confirm.rowLack.customer.one':
      'The customer’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
    'gstF5.invoiceNowData.confirm.rowLack.customer.other':
      'The customer’s UEN isn’t recorded: these documents were posted before Pacioli kept UENs.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.one':
      'The supplier’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
    'gstF5.invoiceNowData.confirm.rowLack.supplier.other':
      'The supplier’s UEN isn’t recorded: these documents were posted before Pacioli kept UENs.',
    'gstF5.invoiceNowData.showAll': 'Show all {count}',
    'gstF5.invoiceNowData.showFirst': 'Show the first {count} only',
    'gstF5.invoiceNowData.notListed.one':
      '{count} more isn’t listed here. Your agent can list it.',
    'gstF5.invoiceNowData.notListed.other':
      '{count} more aren’t listed here. Your agent can list them.',
    'gstF5.invoiceNowData.notListedViewer.one':
      '{count} more isn’t listed here. The agent can list it.',
    'gstF5.invoiceNowData.notListedViewer.other':
      '{count} more aren’t listed here. The agent can list them.',
    'gstF5.invoiceNowData.outOfScope':
      'Not in InvoiceNow’s scope: {count} ({reasons}).',
    'gstF5.invoiceNowData.reasonCount': '{reason} {count}',
    'gstF5.invoiceNowData.reason.outOfScopeSupply': 'out-of-scope supply',
    'gstF5.invoiceNowData.reason.reverseCharge': 'reverse charge',
    'gstF5.invoiceNowData.reason.exemptPurchase': 'exempt purchase',
    'gstF5.invoiceNowData.reason.outOfScopePurchase': 'out-of-scope purchase',
    'gstF5.invoiceNowData.reason.nonRegisteredSupplier':
      'supplier not registered for GST',
    'gstF5.invoiceNowData.reason.blockedInputTax': 'blocked input tax',
    'gstF5.invoiceNowData.reason.importPermit': 'import permit',
    'gstF5.invoiceNowData.reason.unknown': 'other',
    'gstF5.invoiceNowData.notChecked': 'Not checked: {parts}.',
    'gstF5.invoiceNowData.drafts.one': '{count} draft',
    'gstF5.invoiceNowData.drafts.other': '{count} drafts',
    'gstF5.invoiceNowData.cancelled.one': '{count} cancelled',
    'gstF5.invoiceNowData.cancelled.other': '{count} cancelled',
    'gstF5.invoiceNowData.lack.companyNoUen': 'Your company has no UEN.',
    'gstF5.invoiceNowData.lack.companyNoPeppolId':
      'Your company has no Peppol ID.',
    'gstF5.invoiceNowData.lack.companyPeppolIdForm':
      'Your company’s Peppol ID isn’t in IMDA’s form.',
    'gstF5.invoiceNowData.lack.companyNoAddress':
      'Your company has no address.',
    'gstF5.invoiceNowData.lack.companyNoAddressFixed':
      'Your company had no address when it was posted.',
    'gstF5.invoiceNowData.lack.companyNoStreet':
      'Your company’s address has no street line.',
    'gstF5.invoiceNowData.lack.companyNoStreetFixed':
      'Your company’s address had no street line when it was posted.',
    'gstF5.invoiceNowData.lack.companyNoPostalCode':
      'Your company’s address has no postal code.',
    'gstF5.invoiceNowData.lack.companyNoPostalCodeFixed':
      'Your company’s address had no postal code when it was posted.',
    'gstF5.invoiceNowData.lack.companyNoCountry':
      'Your company’s address has no country.',
    'gstF5.invoiceNowData.lack.companyNoCountryFixed':
      'Your company’s address had no country when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoName.customer': 'It names no customer.',
    'gstF5.invoiceNowData.lack.partyNoAddress.customer':
      'The customer has no address.',
    'gstF5.invoiceNowData.lack.partyNoAddress.customerFixed':
      'The customer had no address when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoStreet.customer':
      'The customer’s address has no street line.',
    'gstF5.invoiceNowData.lack.partyNoStreet.customerFixed':
      'The customer’s address had no street line when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.customer':
      'The customer’s address has no postal code.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.customerFixed':
      'The customer’s address had no postal code when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoCountry.customer':
      'The customer’s address has no country.',
    'gstF5.invoiceNowData.lack.partyNoCountry.customerFixed':
      'The customer’s address had no country when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoName.supplier': 'It names no supplier.',
    'gstF5.invoiceNowData.lack.partyNoAddress.supplier':
      'The supplier has no address.',
    'gstF5.invoiceNowData.lack.partyNoAddress.supplierFixed':
      'The supplier had no address when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoStreet.supplier':
      'The supplier’s address has no street line.',
    'gstF5.invoiceNowData.lack.partyNoStreet.supplierFixed':
      'The supplier’s address had no street line when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.supplier':
      'The supplier’s address has no postal code.',
    'gstF5.invoiceNowData.lack.partyNoPostalCode.supplierFixed':
      'The supplier’s address had no postal code when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoCountry.supplier':
      'The supplier’s address has no country.',
    'gstF5.invoiceNowData.lack.partyNoCountry.supplierFixed':
      'The supplier’s address had no country when it was posted.',
    'gstF5.invoiceNowData.lack.supplierNoGstNumber':
      'The supplier has no GST registration number.',
    'gstF5.invoiceNowData.lack.customerGstNumberNotSigned':
      'The customer’s GST registration number wasn’t kept with it when it was posted.',
    'gstF5.invoiceNowData.lack.customerNoGstNumber':
      'The customer has no GST registration number, which a customer-accounting sale needs.',
    'gstF5.invoiceNowData.lack.noExchangeRate':
      'It is in another currency with no exchange rate, so its totals in SGD can’t be worked out.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.one':
      'Line {lines} has no GST code.',
    'gstF5.invoiceNowData.lack.lineNoGstCode.other':
      'Lines {lines} have no GST code.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.one':
      'Line {lines} has a tax template that isn’t an IRAS GST code.',
    'gstF5.invoiceNowData.lack.lineNotSgGstCode.other':
      'Lines {lines} have a tax template that isn’t an IRAS GST code.',
    'gstF5.invoiceNowData.lack.lineNoItemName.one':
      'Line {lines} has no item name.',
    'gstF5.invoiceNowData.lack.lineNoItemName.other':
      'Lines {lines} have no item name.',
    'gstF5.invoiceNowData.lack.lineNegative.one':
      'Line {lines} has a negative price or quantity, which an invoice can’t carry.',
    'gstF5.invoiceNowData.lack.lineNegative.other':
      'Lines {lines} have a negative price or quantity, which an invoice can’t carry.',
    'gstF5.invoiceNowData.lack.partyNoLegalId.customer':
      'The customer had no UEN when it was posted.',
    'gstF5.invoiceNowData.lack.partyNoLegalId.supplier':
      'The supplier had no UEN when it was posted.',
    'gstF5.invoiceNowData.lack.partyLegalIdNotConfirmed.customer':
      'The customer’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
    'gstF5.invoiceNowData.lack.partyLegalIdNotConfirmed.supplier':
      'The supplier’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
    'gstF5.invoiceNowData.lack.noUuid':
      'It has no document UUID, which every posted invoice should have. Report this as a fault in Pacioli.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.one':
      'Line {lines} is in a unit with no UN/ECE unit code.',
    'gstF5.invoiceNowData.lack.lineNoUnitCode.other':
      'Lines {lines} are in units with no UN/ECE unit code.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.one':
      'Line {lines} was posted with GST at a rate other than its code’s. The accountant says which GST template the correction should use.',
    'gstF5.invoiceNowData.lack.lineRateMismatch.other':
      'Lines {lines} were posted with GST at rates other than their codes’. The accountant says which GST template the correction should use.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.one':
      'Line {lines} was posted with GST at a rate other than its code’s.',
    'gstF5.invoiceNowData.lack.lineRateMismatchFact.other':
      'Lines {lines} were posted with GST at rates other than their codes’.',
    'gstF5.invoiceNowData.lack.unknown':
      'Something InvoiceNow needs is missing.',
    'orgType.tt133': 'Small or medium enterprise (Circular 133/2016)',
    'orgType.tt99': 'Enterprise on Circular 99/2025',
    'orgType.brings.tt99': 'Circular 99/2025 brings its own chart of accounts and its statements: B01-DN, B02-DN and B03-DN. Moving from Circular 200/2014? Ask your agent to prepare the opening entry from your last TT200 trial balance: it drafts it for you to look over and approve, and nothing posts until you do.',
    'orgType.brings.household': 'Circular 152/2025: the books for your tax status (S1a-HKD, S2a-HKD, or S2b-HKD to S2e-HKD; S3a-HKD for other taxes) on the Accounting books page, and the revenue book and the 1-billion threshold on the Household books and tax page. You choose the tax status there after the company is made.',
    'orgType.bringsMade.household': 'Circular 152/2025: the books for your tax status (S1a-HKD, S2a-HKD, or S2b-HKD to S2e-HKD; S3a-HKD for other taxes) on the Accounting books page, and the revenue book and the 1-billion threshold on the Household books and tax page, where you choose the tax status.',
    'orgType.brings.nonprofit': 'Nonprofit: for a 501(c)(3) organization. Net assets instead of equity, and the Statement of activities and Statement of financial position. Payroll computes no FUTA, which a 501(c)(3) organization doesn’t owe; another kind of 501(c) organization owes FUTA and isn’t supported yet.',
    'orgType.brings.micro': 'Circular 58/2026: the books, and for tax groups 2 and 4 the statements B01-DNSN and B02-DNSN, by your tax group (the VAT method and the CIT method). A fiscal year that began before 1 July 2026 is on Circular 132/2018.',
    'setup.typeBrings': 'What it brings',
    'orgType.micro': 'Micro-enterprise (Circular 58/2026)',
    'orgType.household': 'Household business (Circular 152/2025)',
    'orgType.cooperative': 'Cooperative (preview)',
    'orgType.sole-proprietor': 'Sole proprietor or single-member LLC',
    'orgType.partnership': 'Partnership or multi-member LLC',
    'orgType.s-corp': 'S corporation',
    'orgType.c-corp': 'C corporation',
    'orgType.nonprofit': 'Nonprofit',
    'orgType.private-foundation': 'Private foundation (files Form 990-PF)',
    'orgType.brings.private-foundation': 'A 501(c)(3) that makes grants from its own investments, such as a family or company foundation. It keeps the nonprofit chart, and adds accounts for investments, grants payable and the excise tax.',
    'orgType.foundationNotCovered': 'Not covered yet: private operating foundations, exempt operating foundations, and charitable trusts treated as foundations. For those, work with your US preparer.',
    'orgType.inSentence.private-foundation': 'private foundation',
    'orgType.inSentence.nonprofit': 'nonprofit',
    'setup.orgType': 'Organization type',
    'setup.chartLater': 'Later, a type with another chart can be chosen only while nothing uses this chart’s accounts: once an entry is posted, the chart stays.',
    'setup.microEligibilityBasis': 'Decree 80/2021 Art. 5(1), as published, marked in force. We found no later amendment, but only secondary sources say so: a question for your accountant.',
    'setup.microEligibility': 'Who is a micro-enterprise (Decree 80/2021 Art. 5(1)), a note and never a check: on average at most 10 insured employees over the year, and the year’s total revenue or the total capital within the sector’s limit. Agriculture, forestry, fisheries; industry and construction: revenue up to 3 billion đồng or capital up to 3 billion đồng. Trade and services: revenue up to 10 billion đồng or capital up to 3 billion đồng. The company declares its own size (Art. 10): Pacioli doesn’t check it.',
    'setup.orgTypeNotYet': '{type}: not available yet',
    'setup.chartOfType': 'Chart of accounts: {chart}. The type decides it.',
    'setup.orgTypesLater': 'Not available yet, each tracked in a Pacioli issue: {list}.',
    'setup.issueRef': 'issue {issue}',
    'setup.countryHelpTypes': 'The country proposes the currency, fiscal year and date format below, and its organization types: the type decides the chart of accounts. You can change the currency and the fiscal year.',
    'settings.orgType.chartStays': 'The chart of accounts stays: {chart}.',
    'settings.orgType.chartChanges': 'The chart of accounts changes to {chart}: every account is replaced by its accounts, with the default accounts. Pacioli refuses while anything is posted or a record uses an account.',
    'settings.orgType.chartBecomes': 'The chart of accounts becomes {chart}. If this company’s chart is another, every account is replaced by its accounts, with the default accounts; Pacioli refuses while anything is posted or a record uses an account.',
    'settings.orgType.changedChart': 'Organization type: {type}; chart of accounts: {chart}. Recorded as {id}.',
    'setup.issue.typeNoPack': 'This type has no pack in Pacioli yet. Choose one that has.',
    'setup.issue.typeRequired': 'Choose the organization type.',
    'settings.orgType.title': 'Organization type',
    'settings.orgType.what': 'It decides the chart of accounts. A change replaces the chart with the type’s, only while nothing is posted and no record uses its accounts.',
    'settings.orgType.whatKeeps':
      'This type keeps the chart of accounts, {chart}, underneath: no account is replaced, and posted entries stay where they are.',
    'settings.orgType.whatToday':
      'The change takes effect today.',
    'settings.orgType.householdToday': 'This takes effect today: from today Circular 133’s books and forms stop for this company, and it keeps Circular 152’s household books instead.',
    'settings.orgType.none': 'none set',
    'settings.orgType.new': 'Type',
    'settings.orgType.change': 'Change the type',
    'settings.orgType.confirm': 'Change the organization type to {type}?',
    'settings.orgType.confirmWhat': 'If the type’s chart isn’t this company’s, every account is replaced by the type’s chart, with the default accounts. Pacioli refuses while anything is posted or a record uses an account.',
    'settings.orgType.changed': 'Organization type: {type}. Recorded as {id}.',
    'settings.orgType.log': 'Organization type: {from} → {to}',
    'settings.orgType.logChart': '(chart: {from} → {to})',
    'settings.orgType.ownChart': 'the company’s own chart',
    'settings.orgType.refused.POSTED_ENTRIES': 'The type can’t change: the chart would change ({from} → {to}), and this company has posted entries, which stay on the accounts they were posted to. Nothing was changed.',
    'settings.orgType.refused.ACCOUNTS_IN_USE': 'The type can’t change: the chart would change ({from} → {to}), and its accounts are in use ({inUse}). Pacioli replaces a chart only while nothing uses it. Nothing was changed.',
    'settings.orgType.refused.PACK_NOT_YET': '{type} has no pack in Pacioli yet: it comes with issue {issue}. Nothing was changed.',
    'settings.orgType.refused.UNKNOWN_TYPE': 'This company’s country has no such type. Nothing was changed.',
    'settings.orgType.held': 'From {date}: {type}',
    'settings.orgType.heldWhy': 'A change into or out of micro waits for a fiscal year’s start (Circular 58/2026 Art. 4(3)–(4)): this year has posted entries. Until then the type stays as it is now.',
    'settings.orgType.heldSet': 'Set to change to {type} from {date}, the start of a fiscal year: this year has posted entries. Until then the type stays {now}. Recorded as {id}.',
    'settings.orgType.heldAlready': 'Nothing changed: the type is already set to change to {type} from {date}. Until then it stays {now}.',
    'settings.orgType.takenBack': 'The change waiting for {date} is taken back: the type stays {now}. Recorded as {id}.',
    'settings.orgType.takeBackHelp': 'Choosing the type it has now takes back the change to {type} from {date}.',
    'settings.orgType.confirmTakeBack': 'Take back the change to {type} from {date}?',
    'settings.orgType.takeBackSend': 'Yes, take it back',
    'settings.orgType.confirmWaitsNow': 'A change into or out of micro takes effect at the start of a fiscal year. Nothing is posted in this fiscal year yet, so this one takes effect from its start, {date} (Circular 58/2026 Art. 4(3)–(4)).',
    'settings.orgType.confirmWaitsNext': 'A change into or out of micro takes effect at the start of a fiscal year. This fiscal year has postings, so this one takes effect on {date}, the next one’s start; until then the type stays as it is (Circular 58/2026 Art. 4(3)–(4)).',
    'settings.orgType.logFrom': 'Organization type: {from} → {to}, from {date}',
    'settings.orgType.logTakenBack': 'Taken back: the change to {type} from {date}; the type stays {stays}',
    'settings.microGroup.log': 'Tax group: {from} → {to}, from {date}',
    'settings.microGroup.logGroup': '{group} ({words})',
    'books.micro.span': 'From {from} to {to}: tax group {group} ({words}); this company keeps {books}.',
    'books.micro.spanNoGroup': 'From {from} to {to}: no tax group is set, so none of Circular 58’s books is kept.',
    'books.micro.setGroup': 'Set the tax group',
    'home.microSize.title': 'This company may be too large for a micro-enterprise',
    'home.microSize.capital': 'By the books, capital is over the limit, and there is no full year’s revenue to go by. If the company no longer qualifies, its accounting rules change from {from}.',
    'home.microSize.any': 'By the books, revenue and capital are over the limits. If it no longer qualifies, its accounting rules change from {from}.',
    'home.microSize.action': 'See the figures',
    'home.unchecked.microSize': 'the micro-enterprise size limits',
    'microSize.title': 'This company may be too large for a micro-enterprise',
    'microSize.titleSome': 'Check the size limits for your main business',
    'microSize.limit.tradeServices': 'Trade and services: revenue up to {revenue} or capital up to {capital}.',
    'microSize.limit.agricultureIndustryConstruction': 'Agriculture, forestry, fisheries, industry and construction: revenue up to {revenue} or capital up to {capital}.',
    'microSize.over': 'Over the limits.',
    'microSize.within': 'Within the limits.',
    'microSize.next': 'If it no longer qualifies, its accounting rules change from {from}.',
    'microSize.nextSome': 'If the books are within the limits for your main business, there is nothing to do here. If they are over and the company no longer qualifies, its accounting rules change from {from}.',
    'microSize.more': 'More about this',
    'microSize.keeps': 'Until the fiscal year ends on {until}, the company keeps Circular 58’s books. From {from} a company that no longer qualifies uses Circular 133 or Circular 99 (Circular 58/2026, Art. 4(2)). Ask an accountant before you change.',
    'microSize.last': 'Last fiscal year, {from} to {to}: revenue {revenue}, capital {capital}.',
    'microSize.lastCapital': 'Capital on {date}: {capital}. Pacioli has no full year’s revenue to go by, so capital alone counts.',
    'microSize.soFar': 'This fiscal year so far, {from} to {to}: revenue {revenue}, capital {capital}. These can still change.',
    'microSize.unknown': 'Pacioli doesn’t know the main business or how many insured employees there are (at most {n} on average). The company declares its own size (Decree 80/2021, Art. 5 and 10).',
    'microSize.settings': 'Choose the organization type in Settings',
    'microSize.failed': 'Pacioli couldn’t check this company’s size against the micro-enterprise limits. Reload the page to try again.',
    'microUntaken.title': 'Entries in none of your required books',
    'microUntaken.allIn': 'From {from} to {to}, every entry is in at least one of the books your tax group requires.',
    'microUntaken.allInGroupDays': 'From {from} to {to}, on the days with a tax group, every entry is in at least one of the books it requires.',
    'microUntaken.usual': 'This is usual: each book asks for some entries only. They are all in the ledger. Closing entries aren’t counted.',
    'microUntaken.noneInNoBook': 'Every one of them fits an optional book.',
    'microUntaken.accounts': 'accounts {accounts}',
    'microUntaken.more': 'Show more entries',
    'microUntaken.count.one': 'From {from} to {to}, {count} entry is in none of the books your tax group requires.',
    'microUntaken.count.other': 'From {from} to {to}, {count} entries are in none of the books your tax group requires.',
    'microUntaken.wouldHold.one': '(optional) would hold {count} of them.',
    'microUntaken.wouldHold.other': '(optional) would hold {count} of them.',
    'microUntaken.inNoBook.one': '{count} is in no Circular 58 book, the optional ones included. Look at it with an accountant:',
    'microUntaken.inNoBook.other': '{count} are in no Circular 58 book, the optional ones included. Look through them with an accountant:',
    'settings.microGroup.title': 'Tax group (Circular 58/2026)',
    'settings.microGroup.what': 'A micro-enterprise keeps Circular 58’s books by its tax group: its VAT method and its CIT method under tax law (Art. 4(1)). The group changes on the day the methods do.',
    'settings.microGroup.state': 'Tax group {group} ({words}), from {date}',
    'settings.microGroup.tt132Wait':
      'This fiscal year began on {start}, on Circular 132/2018, so it has no tax group: Circular 58’s groups start with {date}.',
    'settings.microGroup.notYet':
      'Circular 58’s tax groups apply for this company from {date}.',
    'settings.microGroup.next':
      'From {date}: tax group {group} ({words}).',
    'settings.microGroup.recorded':
      'Recorded from {recorded}; applies from {date}, when Circular 58’s books start.',
    'settings.microGroup.choose': 'The tax group',
    'settings.microGroup.option': 'Group {group}: {words}',
    'settings.microGroup.from': 'From',
    'settings.microGroup.required': 'Choose a group.',
    'settings.microGroup.save': 'Set the tax group',
    'settings.microGroup.saved': 'Tax group {group} ({words}) from {date}. Recorded as {id}.',
    'settings.microGroup.refused.TT132_YEAR':
      'The tax group applies from {date}: Circular 58/2026’s tax groups start with this company’s first fiscal year under it, and {from} is in a Circular 132/2018 year. Nothing was changed.',
    'settings.microGroup.refused.BEFORE_BOOKS_START':
      'The tax group applies from {date}: {from} is before this company’s books start (Circular 58/2026). Nothing was changed.',
    'settings.microGroup.ownerOnly': 'Only the owner sets the tax group.',
    'settings.orgType.refused.CHANGE_PENDING': 'The type is already set to change to {held} from {date}. Take that change back first (choose {now}). Nothing was changed.',
    'settings.orgType.sElectionRule': 'An S election takes effect from the first day of a tax year: the one the IRS accepted it for (IRC §1362(b); Instructions for Form 2553, “When To Make the Election” and Item E).',
    'settings.orgType.sElectionFrom': 'When the S election takes effect',
    'settings.orgType.sElectionThisYear': 'From {date}, the start of this fiscal year',
    'settings.orgType.sElectionNextYear': 'From {date}, the start of the next fiscal year',
    'settings.orgType.sElectionLate': 'A late election for this year is recorded the same way; whether the IRS accepts it for this year is your preparer’s matter (Form 2553 is due no more than 2 months and 15 days after the year begins; a later one needs relief for reasonable cause).',
    'settings.orgType.sElectionMissing': 'Choose when the S election takes effect: from this fiscal year’s start or the next’s.',
    'settings.orgType.confirmSElectionThisYear': 'The company is recorded as an S corporation from {date}, the start of this fiscal year.',
    'settings.orgType.confirmSElectionNextYear': 'The company is recorded as an S corporation from {date}, the start of the next fiscal year. Until then the type stays {now}.',
    'settings.orgType.sElectionDone': 'Changed to {type} from {date}, the start of this fiscal year. Recorded as {id}.',
    'settings.orgType.sElectionSet': 'Set to change to {type} from {date}, the start of the next fiscal year. Until then the type stays {now}. Recorded as {id}.',
    'settings.orgType.heldWhySElection': 'An S election takes effect from the first day of a tax year (IRC §1362(b)), and this one was recorded from the next fiscal year’s start. Until then the type stays as it is now.',
    'settings.orgType.refused.S_ELECTION_FROM_NEEDED': 'An S election takes effect from the first day of a tax year (IRC §1362(b)): choose this fiscal year’s start ({thisYear}) or the next’s ({nextYear}). Nothing was changed.',
    'settings.orgType.refused.S_ELECTION_FROM_NOT_HERE': 'A fiscal year’s start is chosen only for a change into S corporation. Nothing was changed.',
    'settings.orgType.refused.TYPE_CHANGED_THIS_YEAR': 'This fiscal year already has a change of type, on {changedOn}, so an S election can’t go back to {thisYear} over it. Choose the next fiscal year’s start, or ask your preparer how the year is split. Nothing was changed.',
    'settings.orgType.foundationRule': 'A private foundation’s return (Form 990-PF) covers a whole tax year, so the change starts on a fiscal year’s first day.',
    'settings.orgType.foundationFrom': 'When the change takes effect',
    'settings.orgType.foundationPreparerInto': 'Whether the IRS treats the organization as a private foundation from that day is a question for your US preparer.',
    'settings.orgType.foundationPreparerOut': 'Whether the IRS stops treating the organization as a private foundation from that day is a question for your US preparer.',
    'settings.orgType.foundationFromMissing': 'Choose when the change takes effect: from this fiscal year’s start or the next’s.',
    'settings.orgType.confirmFoundationThisYear': 'The company is recorded as a {type} from {date}, the start of this fiscal year.',
    'settings.orgType.confirmFoundationNextYear': 'The company is recorded as a {type} from {date}, the start of the next fiscal year. Until then the type stays {now}.',
    'settings.orgType.foundationDone': 'Changed to {type} from {date}, the start of this fiscal year. Recorded as {id}.',
    'settings.orgType.foundationSet': 'Set to change to {type} from {date}, the start of the next fiscal year. Until then the type stays {now}. Recorded as {id}.',
    'settings.orgType.foundationAccounts': 'Added for the private foundation: {accounts}.',
    'settings.orgType.heldWhyFoundation': 'A change into or out of private foundation starts on a fiscal year’s first day, and this one was recorded from {date}. Until then the type stays {now}.',
    'settings.orgType.foundationAccountsStay': 'The accounts added for the private foundation stay in the chart.',
    'settings.orgType.refused.FOUNDATION_FROM_NEEDED': 'A change to private foundation starts on a fiscal year’s first day: choose {thisYear} or {nextYear}. Nothing was changed.',
    'settings.orgType.refused.FOUNDATION_FROM_NEEDED_OUT': 'A change from private foundation to nonprofit starts on a fiscal year’s first day: choose {thisYear} or {nextYear}. Nothing was changed.',
    'settings.orgType.refused.TYPE_CHANGED_THIS_YEAR_FOUNDATION': 'The type already changed on {changedOn} in this fiscal year, so this change can’t start before it, on {thisYear}. Choose the next fiscal year’s start, or ask your US preparer how the year is split. Nothing was changed.',
    'settings.orgType.refused.FOUNDATION_ACCOUNT_CONFLICT': '{account} has a number or a name that a private foundation’s accounts need. Give it another number or name in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays {now} and no account was added.',
    'settings.orgType.refused.FOUNDATION_ACCOUNT_CLOSED': '{account} is closed, and a private foundation needs it open. Open it again in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays {now} and no account was added.',
    'settings.orgType.refused.FOUNDATION_CHART_UNKNOWN': 'This company’s chart has no place for a private foundation’s accounts: it needs {chart}. Ask your accountant. Nothing was changed.',
    'settings.orgType.refused.clash.numberRoot': '{account} is under {accountUnder}, and a private foundation needs the number {number} for “{needs}”, under {needsUnder}. Give {account} another number in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays {now} and no account was added.',
    'settings.orgType.refused.clash.numberKind': '{account} is {accountIs} under {accountUnder}, and a private foundation needs the number {number} for {needsIs}, “{needs}”. Give {account} another number in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays {now} and no account was added.',
    'settings.orgType.refused.clash.name': 'An account named “{needs}” is there with another number. Give it the number {number}, or rename it, in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays {now} and no account was added.',
    'settings.orgType.clashIs.group': 'a group',
    'settings.orgType.clashIs.account': 'an account',
    'settings.orgType.clashFor.group': 'a group',
    'settings.orgType.clashFor.account': 'an account',
    'sCorp.shareholders.title': 'Shareholders',
    'sCorp.shareholders.on': 'On',
    'sCorp.shareholders.onDay': 'Who holds the shares on {date}',
    'sCorp.shareholders.who': 'Who holds the shares',
    'sCorp.shareholders.name': 'Shareholder',
    'sCorp.shareholders.shares': 'Shares',
    'sCorp.shareholders.percent': 'Share of the total',
    'sCorp.shareholders.pct': '{percent}%',
    'sCorp.shareholders.total': 'Total',
    'sCorp.shareholders.none': 'No shareholders on {date}.',
    'sCorp.changes.title': 'Changes, latest first',
    'sCorp.changes.withdraw': 'Withdraw…',
    'sCorp.changes.withdrawWhat': 'Withdrawing keeps the change in the audit history, and it no longer counts. Only the latest change of each shareholder can be withdrawn.',
    'sCorp.changes.withdrawSend': 'Withdraw this change',
    'sCorp.changes.keep': 'Keep it',
    'sCorp.changes.help': 'A change is never rewritten: to correct an earlier one, withdraw the later changes, latest first, then record them again in date order.',
    'sCorp.change.issued': 'The issue to {party} on {date}: {party} holds {shares} shares from then.',
    'sCorp.change.transferred': 'The transfer on {date} from {from} to {to}: it counts from {counts}.',
    'sCorp.change.correction': 'The correction of {party} from {date}: {shares} shares.',
    'sCorp.record.title': 'Record a change',
    'sCorp.record.open': 'Record a change…',
    'sCorp.form.cancel': 'Cancel',
    'sCorp.record.kind': 'What happened',
    'sCorp.record.issued': 'New shares issued to a shareholder',
    'sCorp.record.transferred': 'Shares sold or given by one shareholder to another',
    'sCorp.record.party': 'Shareholder',
    'sCorp.record.from': 'From (the seller)',
    'sCorp.record.to': 'To (the buyer)',
    'sCorp.record.partyHelp': 'A party in this company, by its name as the lists show it. A new shareholder is added as a party by your agent: ask it to add them (with this exact name), then record the shares here.',
    'sCorp.record.partyMissing': 'Name the shareholder.',
    'sCorp.record.sameParty': 'A transfer goes to another shareholder.',
    'sCorp.record.shares': 'Shares',
    'sCorp.record.sharesBad': 'A whole number of shares, 1 or more.',
    'sCorp.record.dateIssue': 'Day of the issue',
    'sCorp.record.dateSale': 'Day of the sale',
    'sCorp.record.dateMissing': 'Give the day.',
    'sCorp.record.counts': 'A transfer on {date} counts from {counts}: the seller holds the shares on the day of the sale.',
    'sCorp.record.save': 'Record the change',
    'sCorp.saved.issued': '{shares} new shares issued to {party} on {date}. Recorded as {id}.',
    'sCorp.saved.transferred': '{shares} shares transferred from {from} to {to} on {date}; the transfer counts from {counts}. Recorded as {id}.',
    'sCorp.saved.withdrawn': 'Withdrawn: {change} Recorded as {id}.',
    'sCorp.aaa.title': 'Opening AAA',
    'sCorp.aaa.open': 'State an opening AAA…',
    'sCorp.aaa.what': 'The accumulated adjustments account at the start of a fiscal year: the previous year’s closing figure (Schedule M-2, line 8, column (a)), as filed. Form 1120-S starts the year’s AAA from it; Pacioli never guesses it.',
    'sCorp.aaa.stated': 'Fiscal year from {date}: {amount}',
    'sCorp.aaa.none': 'None stated yet.',
    'sCorp.aaa.year': 'Fiscal year (the year it begins in)',
    'sCorp.aaa.yearBad': 'A year, e.g. 2026.',
    'sCorp.aaa.amount': 'Opening AAA (may be negative)',
    'sCorp.aaa.first': 'If {year} is the company’s first year as an S corporation, state 0. Leave it empty to clear a figure stated before.',
    'sCorp.aaa.amountBad': 'Dollars and cents, e.g. 12500.00 or -300.00.',
    'sCorp.aaa.save': 'State the opening AAA',
    'sCorp.saved.aaa': 'Opening AAA for the fiscal year from {date}: {amount}. Recorded as {id}.',
    'sCorp.saved.aaaCleared': 'The opening AAA for the fiscal year from {date} is cleared. Recorded as {id}.',
    'sCorp.codes.title': 'Shareholders on the payroll',
    'sCorp.codes.open': 'Set a payroll code…',
    'sCorp.codes.what': 'Which payroll employee is which shareholder, by the anonymous code on the payroll sheet. Form 1120-S checks that a shareholder who works for the company is paid wages.',
    'sCorp.codes.stated': '{party}: payroll code {code}',
    'sCorp.codes.none': 'No shareholder is matched to a payroll employee yet.',
    'sCorp.codes.party': 'Shareholder',
    'sCorp.codes.code': 'Their code on the payroll sheet',
    'sCorp.codes.help': 'Letters, digits, - and _, up to 40: the code, never a name or an ID number. Leave it empty to clear the code stated before.',
    'sCorp.codes.codeBad': 'Use the code from the payroll sheet: letters, digits, - and _, up to 40.',
    'sCorp.codes.save': 'Save the payroll code',
    'sCorp.saved.code': '{party}’s payroll code is {code}. Recorded as {id}.',
    'sCorp.saved.codeCleared': '{party} has no payroll code now. Recorded as {id}.',
    'sCorp.ownerOnly': 'Only the owner records shareholders, the opening AAA and payroll codes.',
    'sCorp.refused.notYet': 'On {day} this company isn’t an S corporation ({type}); it is one from {from}. Use {from} or a later day. Nothing was changed.',
    'sCorp.refused.notAnSCorp': 'On {day} this company isn’t an S corporation ({type}); these are recorded for an S corporation only, from the day it is one. Nothing was changed.',
    'sCorp.refused.outOfOrder': '{party} already has a later change: {later} Changes are never rewritten: withdraw the later ones, latest first, record the change of {date}, then record them again. Nothing was changed.',
    'sCorp.refused.notHeld': '{party} holds {held} shares on {date}, so can’t transfer {shares}. Nothing was changed.',
    'sCorp.refused.notLatest': 'Changes are withdrawn latest first; withdraw this one first: {later} Nothing was changed.',
    'sCorp.refused.aaaBeforeBooks': 'Fiscal year {year} began before this company’s books, which begin on {books}. State {previous}’s closing AAA as the opening for fiscal year {first} (0 if {first} is the company’s first year). Nothing was changed.',
    'sCorp.refused.codeTaken': 'That payroll code is already stated for {party}: one code is one employee. Nothing was changed.',
    'sCorp.refused.noParty': '“{party}” isn’t a party in this company. A new shareholder is added as a party by your agent: ask it to add them (with this exact name), then record the shares again. Nothing was changed.',
    'partners.title': 'Partners',
    'partners.today.title': 'Partners today',
    'partners.today.partner': 'Partner',
    'partners.today.type': 'Type',
    'partners.today.profit': 'Profit',
    'partners.today.losses': 'Losses',
    'partners.today.since': 'Partner since',
    'partners.today.none': 'No partners are recorded. Record every partner from the partnership’s first day, with their shares adding up to 100%.',
    'partners.today.left': 'Left: {party}, last day {date}.',
    'partners.type.general': 'General partner',
    'partners.type.limited': 'Limited partner',
    'partners.type.llcMember': 'LLC member',
    'partners.typeIn.general': 'general',
    'partners.typeIn.limited': 'limited',
    'partners.typeIn.llcMember': 'LLC member',
    'partners.change.from': 'From {date}',
    'partners.change.share': '{party} ({type}): {percent} of profit and losses',
    'partners.change.shares': '{party} ({type}): {profit} of profit, {loss} of losses',
    'partners.change.left': '{party} left on {date}: no share from {from}.',
    'partners.changes.capital': 'A partner who leaves keeps their capital on Partners’ Capital until it’s paid out; a payout names them.',
    'partners.changes.title': 'Changes',
    'partners.changes.withdraw': 'Withdraw…',
    'partners.changes.withdrawWhat': 'Withdrawing takes this change back: the shares before it count again. It stays in the audit history, marked withdrawn.',
    'partners.changes.withdrawSend': 'Withdraw this change',
    'partners.changes.keep': 'Keep it',
    'partners.changes.help': 'Changes are withdrawn latest first. To correct an earlier one, withdraw the later ones, record the correction, then record them again.',
    // task u126 (issue 123): how Form 1065 splits a year with a change.
    'partners.alloc.title': 'Splitting a year when shares change',
    'partners.alloc.what': 'When the shares change during a year, Form 1065 splits that year at each change (an interim closing of the books), unless the partners agreed in writing to prorate by days: record that here for the year. The books’ own year-end close splits the year by days, so the return can differ from the books. Your US preparer checks which the return uses.',
    'partners.alloc.year.interim': '{year}: an interim closing of the books.',
    'partners.alloc.year.proration': '{year}: proration by days, selected in writing on {date}.',
    'partners.alloc.others': 'Any other year: an interim closing of the books.',
    'partners.alloc.none': 'Every year uses an interim closing of the books.',
    'partners.alloc.open': 'Record the method for a year…',
    'partners.alloc.taxYear': 'Tax year',
    'partners.alloc.method': 'How the year is split',
    'partners.alloc.interim': 'An interim closing of the books (the default)',
    'partners.alloc.proration': 'Proration by days, on the partners’ written selection',
    'partners.alloc.selectedOn': 'Date of the partners’ written selection',
    'partners.alloc.selectedOnHelp': 'By the return’s due date with extensions: {due}.',
    'partners.alloc.whyProration': 'Where the written selection is kept',
    'partners.alloc.whyInterim': 'Why',
    'partners.alloc.whyHelpProration': 'For example: partners’ consent, in the minute book. It is also the reason in the log.',
    'partners.alloc.whyHelpInterim': 'For example: the partners kept the default. It is also the reason in the log.',
    'partners.alloc.yearSpan': '{year} ({from} – {to})',
    'partners.alloc.save': 'Record the method',
    'partners.alloc.cancel': 'Cancel',
    'partners.alloc.dateMissing': 'Give the date the partners selected proration in writing. Without it, the year uses an interim closing.',
    'partners.alloc.dateLate': 'A selection for {year} must be made by {due}, the return’s due date with extensions. A later one doesn’t count, so {year} stays on an interim closing.',
    'partners.alloc.dateEarly': 'A selection for {year} is made in that year or after it; this date is before it starts on {from}.',
    'partners.alloc.whyMissing': 'Say where the written selection is kept, or why, so it can be checked later.',
    'partners.alloc.saved': 'Recorded: {what} Log entry {id}.',
    'partners.alloc.savedNoId': 'Recorded: {what}',
    'partners.alloc.same': 'Nothing changed: {what}',
    'partners.notes.title': 'How Pacioli uses these shares',
    'partners.notes.accounts':
      "All partners share one Partners' Capital account and one Partners' Drawings account. Each row names its partner, so the ledger by partner shows each partner's own balance (book figures).",
    'partners.notes.guaranteedPayments':
      'Guaranteed payments are what the partnership pays a partner for work or for the use of their capital, whatever the profit (Schedule K-1 boxes 4a and 4b).',
    'partners.notes.split':
      "When the shares change during a year, Pacioli's year-end close splits the books' result by days. The Form 1065 preview splits the year at each change instead (an interim closing of the books, the default under the section 706 regulations), unless the owner records that the partners selected proration by days in writing for that year. Your US preparer checks which the return uses.",
    'partners.record.openFirst': 'Record the partners…',
    'partners.record.open': 'Record a change of partners…',
    'partners.record.titleFirst': 'The partners',
    'partners.record.title': 'A change of partners',
    'partners.record.from': 'From',
    'partners.record.fromHelpFirst': 'The first day these shares count: usually the partnership’s first day in these books.',
    'partners.record.fromHelp': 'The first day the new shares count. It must come after the latest change ({date}).',
    'partners.record.fromMissing': 'Give the first day these shares count.',
    'partners.record.afterLatest': 'From must come after {date}, the latest change. For an earlier day, withdraw the changes from that day on, latest first, then record them again from it.',
    'partners.record.partner': 'Partner',
    'partners.record.type': 'Type',
    'partners.record.profit': 'Share of profit (%)',
    'partners.record.losses': 'Share of losses (%)',
    'partners.record.sameAsProfit': 'Same as profit',
    'partners.record.remove': 'Remove',
    'partners.record.removeOne': 'Remove {party}',
    'partners.record.add': 'Add a partner',
    'partners.record.help': 'Give every partner from that day. A partner you leave out has left: their last day is the day before.',
    'partners.record.partyHelp': 'A party in this company, by its name as the lists show it. A new partner is added as a party by your agent: ask it to add them (with this exact name), then record the partners here.',
    'partners.record.totals': 'Profit {profit} · Losses {losses}',
    'partners.record.notWhole': 'The shares of {which} add up to {total}, not 100%.',
    'partners.record.ofProfit': 'profit',
    'partners.record.ofLosses': 'losses',
    'partners.record.partyMissing': 'Name the partner.',
    'partners.record.twice': '{party} is named twice: give each partner once.',
    'partners.record.shareBad': 'A share is a percentage from 0 to 100, with at most two decimals (such as 33.33).',
    'partners.record.save': 'Record these partners',
    'partners.saved.recorded': 'Shares from {date} saved. Recorded as {id}.',
    'partners.saved.left': '{party} left: their last day is {date}.',
    'partners.saved.withdrawn': 'Withdrawn: the change from {date}. Recorded as {id}.',
    'partners.refused.noParty': '“{party}” isn’t a party in this company. Ask your agent to add them as a party (with this exact name), then record the partners again. Nothing was changed.',
    'forms.statement.trialBalanceTT133': 'trial balance (TT133)',
    'forms.tie.columns': 'Line {line}: {leftColumn} is {leftAmount} and {rightColumn} is {rightAmount}, a difference of {difference}.',
    'forms.pdf': 'Save as PDF',
    'credentials.read.form': 'Statutory form {form}',
    'credentials.read.formPdf': 'Statutory form {form} (PDF)',
    'nav.pitReturn': 'PIT returns (05/KK, 05/QTT)',
    'nav.citQuarters': 'CIT by quarter',
    'nav.citReturn': 'CIT return',
    'pitReturn.title': 'PIT returns 05/KK-TNCN and 05/QTT-TNCN',
    'pitReturn.runsFrom': 'The books keep payroll per account, never per person, so these returns are made from the payroll runs of the quarter or the year, which you give below: one employee per line, by an anonymous code. A whole year pasted once serves its quarters too. Pacioli reads only the columns below, to work the return out, and keeps none of it. A name or any other column stays on this page.',
    'pitReturn.region': 'Minimum-wage region',
    'pitReturn.regionChoose': 'Choose the region',
    'pitReturn.regionN': 'Region {region}',
    'pitReturn.regionHelp': 'The company’s region (vùng): it caps the unemployment insurance, so the taxable income.',
    'pitReturn.runs': 'The payroll runs for {period}',
    'pitReturn.runsHelp': 'Paste from a spreadsheet, or a CSV, with a header row. Its headings can be the ones below, in English, Vietnamese or Polish, or as the template writes them; the first four are needed. Amounts in whole đồng: “25,000,000”, “25.000.000” and a final “.00” are read alike.',
    'pitReturn.runColumnsTitle': 'The columns',
    'pitReturn.runColNeeded': 'needed',
    'pitReturn.runCol.month': 'Month',
    'pitReturn.runColWhat.month': 'The payroll month: 2026-10, or just 10.',
    'pitReturn.runCol.code': 'Code',
    'pitReturn.runColWhat.code': 'The employee’s anonymous code, such as NV001: never a name or an ID number.',
    'pitReturn.runCol.grossPay': 'Gross pay',
    'pitReturn.runColWhat.grossPay': 'The month’s pay before tax and insurance, with any tax-exempt part in it.',
    'pitReturn.runCol.dependants': 'Dependants',
    'pitReturn.runColWhat.dependants': 'How many dependants are registered (0 when empty).',
    'pitReturn.runCol.insuranceSalary': 'Insurance salary',
    'pitReturn.runColWhat.insuranceSalary': 'The salary insurance is paid on, when it isn’t the gross pay.',
    'pitReturn.runCol.taxExemptPay': 'Tax-exempt pay',
    'pitReturn.runColWhat.taxExemptPay': 'The part of the pay exempt from tax; it is left out of the taxable income.',
    'pitReturn.runCol.resident': 'Resident',
    'pitReturn.runColWhat.resident': 'yes or no: no for a non-resident, taxed at a flat 20% (yes when empty).',
    'pitReturn.show': 'Show the return',
    'pitReturn.template': 'Download a template',
    'pitReturn.problemsTitle': 'Nothing was sent. Correct the runs:',
    'pitReturn.problem.line': 'Line {line}: {problem}',
    'pitReturn.problem.region': 'Choose the minimum-wage region.',
    'pitReturn.problem.empty': 'Paste the payroll runs: a header row, then one employee per line.',
    'pitReturn.problem.columns': 'the header has no {columns}.',
    'pitReturn.problem.month': '“{month}” is not a month of {quarter}: write the month as {example} or {number}.',
    'pitReturn.problem.code': '“{code}” is not an anonymous code: letters, digits, “-” and “_”, no spaces, no run of 9 or more digits (never a name, an ID or a bank detail).',
    'pitReturn.problem.amount': '{column} is not an amount in whole đồng.',
    'pitReturn.problem.dependants': 'dependants “{value}” is not a number from 0 to 20.',
    'pitReturn.problem.resident': 'resident “{value}” is not yes or no.',
    'pitReturn.problem.twice': '{code} is in {month} twice.',
    'pitReturn.refused.beforeForm': 'Pacioli gives this return from 2026-Q3, under Circular 89/2026. Earlier quarters use the forms in force before it, which Pacioli hasn’t checked.',
    'pitReturn.refused.quarterly': '05/KK-TNCN declares a quarter, not a month (Circular 89/2026 Art. 22.1(a)).',
    "pitReturn.refused.notVietnam": "This return is for a company in Vietnam.",
    'pitReturn.people.one': '{count} person',
    'pitReturn.people.other': '{count} people',
    'pitReturn.period': 'The quarter from {from} to {to}, in {currency}.',
    'pitReturn.line.15': 'Total employees paid',
    'pitReturn.line.16': 'Of which: residents with a labour contract',
    'pitReturn.line.17': 'Total people with tax withheld',
    'pitReturn.line.18': 'Residents',
    'pitReturn.line.19': 'Non-residents',
    'pitReturn.line.20': 'Total taxable income paid',
    'pitReturn.line.21': 'Residents',
    'pitReturn.line.22': 'Non-residents',
    'pitReturn.line.29': 'Taxable income paid to people subject to withholding',
    'pitReturn.line.30': 'Residents',
    'pitReturn.line.31': 'Non-residents',
    'pitReturn.line.32': 'Assessable income',
    'pitReturn.line.33': 'Residents',
    'pitReturn.line.34': 'Non-residents',
    'pitReturn.line.35': 'Personal income tax to withhold in the period',
    'pitReturn.line.42': 'Total personal income tax withheld',
    'pitReturn.line.43': 'Residents',
    'pitReturn.line.44': 'Non-residents',
    'pitReturn.secondaryWhy': '{lines}: the form doesn’t define who is “subject to withholding”; read here as the people tax was withheld from. A Vietnamese accountant confirms it.',
    'pitReturn.notFilled.23': 'Life and other non-compulsory insurance bought from insurers not set up in Vietnam: the runs don’t carry it, so 0.',
    'pitReturn.notFilled.24': 'Exempt income by kind: the runs don’t tell it. Their tax-exempt pay is left out of [20]; the accountant says whether any of it belongs in [24]–[28].',
    'pitReturn.notFilled.36': 'Tax exempted (high-tech and digital-industry staff, and others): not in the runs, so 0 and [42] = [35].',
    'pitReturn.peopleTitle': 'People',
    'pitReturn.peopleWhat': 'By their anonymous codes, recalculated from the runs.',
    'pitReturn.col.code': 'Code',
    'pitReturn.col.months': 'Months',
    'pitReturn.col.taxable': 'Taxable income',
    'pitReturn.col.assessable': 'Assessable income',
    'pitReturn.col.tax': 'Tax withheld',
    'pitReturn.nonResident': 'Non-resident',
    'pitReturn.ledgerTitle': 'Against the ledger ({account})',
    'pitReturn.ledgerTotals': 'Withheld in the ledger: {ledger}; declared in [{line}]: {declared}.',
    'pitReturn.col.month': 'Payroll month',
    'pitReturn.col.fromRuns': 'From the runs',
    'pitReturn.ledger.late': 'Posted after their payroll month',
    'pitReturn.ledger.otherQuarter': 'Posted in this quarter for another quarter’s payroll (left out)',
    'pitReturn.ledger.differences': 'Neither a withholding nor a payment',
    'pitReturn.ledger.payments': 'Payments of the tax (left out)',
    'pitReturn.ledger.withheld': 'payroll {month}, posted {date}: {amount}',
    'pitReturn.ledger.paid': 'paid {date}: {amount}',
    'pitReturn.ledger.difference': '{date}: {amount}',
    'pitReturn.issue.PIT_POSTED_LATE': 'Some withholdings were posted after their payroll month: the return counts them in the payroll month. An accountant confirms the month the pay was paid in.',
    'pitReturn.issue.PIT_OTHER_QUARTER': 'Some entries posted in this quarter are for another quarter’s payroll, so they are left out.',
    'pitReturn.issue.LEDGER_DIFFERS': 'The ledger differs from the payroll in some months.',
    'pitReturn.choosePeriod': 'Period',
    'pitReturn.monthsUsed': 'Months with payroll: {months}.',
    'pitReturn.monthsLeft': 'The other months you pasted ({months}) aren’t part of {period}, so they were left out.',
    'pitReturn.nothingToCheck': 'Nothing here needs a second look.',
    'pitReturn.goLedger': 'See the ledger',
    'pitReturn.problem.otherMonths': 'None of these lines is for {period}: they are for months {months}.',
    'pitReturn.problem.residency': '{code} is a resident here or on line {line}, but not on both. Use the same answer on every line.',
    'pitReturn.refused.tooLarge': 'This is more payroll than Pacioli can read at once (1 MB, about 800 employees for a whole year). Nothing was read. The quarters still work: choose one, and only its months are sent.',
    'pitReturn.issue.PIT_OTHER_YEAR': 'Some entries posted in this year are for another year’s payroll, so they are left out.',
    'pitYear.period': 'The year from {from} to {to}, in {currency}.',
    'pitYear.monthsMissing': 'Months with no payroll: {months}.',
    'pitYear.check.missing': 'Months you gave no payroll for: {months}. If anyone was paid then, add them: these aren’t the whole year’s figures without them.',
    'pitReturn.check.missing': 'Months you gave no payroll for: {months}. If anyone was paid then, add them: these aren’t the whole quarter’s figures without them.',
    'pitYear.check.quarters': 'What you filed differs from the payroll for {quarters}. Check the payroll, or ask an accountant whether the quarter needs a corrected return.',
    'pitYear.goPayroll': 'Go to the payroll',
    'pitYear.goQuarters': 'See the four quarters',
    'pitYear.line.21': 'People with a family deduction',
    'pitYear.notFilled.20': 'People relieved under a double tax treaty: the payroll doesn’t tell, so 0.',
    'pitYear.notFilled.25': 'Life and other non-compulsory insurance bought from insurers not set up in Vietnam: the payroll doesn’t carry it, so 0.',
    'pitYear.notFilled.26': 'Exempt income by kind: the payroll doesn’t tell it. Its tax-exempt pay is left out of [22]; the accountant says whether any of it belongs here.',
    'pitYear.notFilled.37': 'Settling the tax on behalf of employees who authorise it: it needs each person’s authorisation (form 08/UQ-QTT-TNCN) and their tax worked out again for the year. Pacioli doesn’t do it: the accountant does.',
    'pitYear.quartersTitle': 'The four quarters, and what was filed',
    'pitYear.quartersWhat': 'You can type the tax withheld on each return you filed, to compare it. It stays on this page and isn’t saved. The difference is filed less payroll.',
    'pitYear.filed': 'Filed',
    'pitYear.filedFor': 'Tax withheld, as filed for {quarter}',
    'pitYear.filedWrong': 'Not an amount in whole đồng.',
    'pitYear.from42': '[42] on the filed 05/KK-TNCN',
    'pitYear.fromOld': 'The total tax withheld on the form used before July 2026',
    'pitYear.total': 'The year',
    'pitYear.ledgerOther': 'Posted in this year for another year’s payroll (left out)',
    'pitYear.annexTitle': 'Employees: annex 05-1/BK-QTT-TNCN',
    'pitYear.annexWhat': 'Residents, by their anonymous codes, worked out again from the payroll.',
    'pitYear.nonResidents.one': '{count} non-resident isn’t in this annex, but is in the form: tax of {tax}, in [33] and [35]. They go on annex 05-2, which Pacioli doesn’t prepare.',
    'pitYear.nonResidents.other': '{count} non-residents aren’t in this annex, but are in the form: tax of {tax}, in [33] and [35]. They go on annex 05-2, which Pacioli doesn’t prepare.',
    'pitYear.nonResidentsNoTax.one': '{count} non-resident isn’t in this annex, but is in the form; no tax was withheld. They go on annex 05-2, which Pacioli doesn’t prepare.',
    'pitYear.nonResidentsNoTax.other': '{count} non-residents aren’t in this annex, but are in the form; no tax was withheld. They go on annex 05-2, which Pacioli doesn’t prepare.',
    'pitYear.totalPeople.one': '{count} employee',
    'pitYear.totalPeople.other': '{count} employees',
    'pitYear.showAll': 'Show all {count}',
    'pitYear.col.12': 'Taxable income',
    'pitYear.col.15': 'Dependants',
    'pitYear.col.16': 'Family deduction',
    'pitYear.col.18': 'Insurance',
    'pitYear.col.20': 'Assessable income',
    'pitYear.col.21': 'Tax withheld',
    'pitYear.annexNotFilledTitle': 'What the annex leaves to the accountant',
    'pitYear.annexNotFilled.07': 'Name, tax code and ID number: Pacioli keeps only an anonymous code. The accountant fills them in from the payroll records.',
    'pitYear.annexNotFilled.10': 'Who authorised you to settle for them, and foreigners leaving within the year: the payroll doesn’t tell.',
    'pitYear.annexNotFilled.13': 'Income exempt by treaty or under a petroleum contract: 0 for everyone, as the payroll doesn’t tell, so these columns aren’t shown.',
    'pitYear.annexNotFilled.17': 'Deductions for charity and voluntary pension: the payroll doesn’t tell, so 0.',
    'pitYear.annexNotFilled.22': 'The result of settling on a person’s behalf: part of [37]–[45], which the accountant does.',
    'citQuarters.title': 'Provisional CIT by quarter',
    // issue 112: a household business's page.
    'household.pitStaff': 'If you pay staff, the tax withheld from their pay has a return of its own:',
    'nav.household': 'Household books and tax',
    'household.title': 'Household books and tax',
    'household.preview': 'A preview from your books. Pacioli files nothing: the tax below is worked out from your books, for you and your accountant to check.',
    'household.moneyIn': 'Money in',
    'household.moneyOut': 'Money out',
    'household.cashNote': 'Cash and bank, for the period. Money moved between them (the till’s cash banked) is neither in nor out.',
    'household.threshold': 'Revenue against the 1-billion threshold',
    'household.thresholdNoYear': 'The threshold is checked for 2026 and 2027; Pacioli shows no threshold for this year.',
    'household.revenueToDate': 'Revenue in {year} up to {day}: {amount}',
    'household.revenueToToday': 'Revenue in {year} up to today ({day}): {amount}',
    'household.status.under': 'Under the threshold',
    'household.status.near': 'Nearing the threshold',
    'household.status.crossed': 'Over the threshold',
    'household.status.overAllYear': 'Over the threshold all year',
    'household.limit': 'Threshold {amount} a year; {percent}% reached ({basis})',
    'household.crossedOn': 'Over it since {day}.',
    'household.einvoiceRegisterBy': 'Register for e-invoices by {by}: 30 days after the end of {quarter}, the quarter your revenue for the year passed 1 billion đồng (Decree 141/2026 Art. 1(2)). Calendar days: the date isn’t moved for a weekend or holiday.',
    'household.taxStatusCorrection': 'This corrects the entry from {day}: it was a mistake',
    'household.taxStatusCorrectionHelp': 'Only today, the day it was entered. The old entry is kept, and the correction is recorded with your reason. To change your method, leave this unticked.',
    'household.taxStatusCorrectionHint': 'If the entry from {day} was a mistake made today, tick “This corrects the entry” and save again.',
    'household.taxStatusCorrectionTick': 'To correct it, tick “This corrects the entry” and save again.',
    'household.taxStatusTakeBack': 'Take back “{status}” from {day}',
    'household.taxStatusTakeBackPick': 'To take back “{status}” from {day}, choose another status. You can do this until {until}.',
    'household.taxStatusTakeBackHelp': 'You can do this until {until}, as long as you haven’t filed a 2027 return with it. Pacioli doesn’t know what you filed. The old entry is kept, and this is recorded with your reason.',
    'household.taxStatusTakenBack': 'Taken back. From {day}: {status}. Recorded in the actions log.',
    'household.taxStatusTakeBackTick': 'An entry from {day} is already there. To replace it, tick “Take back” above, then save.',
    'household.priorYearOver': 'Last year ({year}) the revenue was {amount}, over the threshold.',
    'household.taxStatus': 'Tax status',
    'household.since': 'since {day}',
    'household.pdf': 'Download the book (PDF)',
    'household.bookEmpty': 'No revenue in this period.',
    'home.household.crossed': 'Revenue went over 1 billion đồng on {day}: e-invoices with the tax authority’s code are now required.',
    'home.household.overAllYear': 'Revenue was over 1 billion đồng last year: e-invoices with the tax authority’s code are required.',
    'home.household.near': 'Revenue this year is at {percent}% of the 1-billion threshold.',
    'home.household.open': 'See the household books',
    'household.taxStatusUnsetOwner': 'Not set yet. Set it with Change.',
    'household.taxStatusUnsetOther': 'Not set yet. The owner sets it in Settings.',
    'household.taxStatusChoose': 'Set the tax status',
    'household.taxStatusName.notSubject': 'Not subject to VAT or PIT',
    'household.taxStatusName.revenuePercent': 'VAT and PIT as a % of revenue',
    'household.taxStatusName.taxableIncome': 'VAT as a % of revenue, PIT on taxable income',
    'household.taxStatusNone': 'no status chosen',
    'household.partSpan': '{from} – {to}',
    'household.otherBooks': 'This status’s other books, for these days (on Accounting books):',
    'household.bookNote.VN-S1a-HKD': 'One line for each day of till sales, and one for each other document (an invoice outside the till, a journal entry). A return reduces the revenue.',
    'household.bookNote.VN-S2a-HKD': 'Revenue by the sector group you chose for each business line, with the VAT and PIT for the book’s days (a preview). A business line with no group is under its own name, with no tax; revenue with no item, or an item with no line, is under “(chưa phân ngành nghề)”.',
    'household.bookNote.VN-S2b-HKD': 'Revenue by sector group, as in S2a-HKD, with only the VAT for each group: the PIT is worked out on your income, in S2c-HKD (Accounting books).',
    'household.technicalNote': 'Notes on the layout',
    'household.notHouseholdOn': 'On {date} this company wasn’t a household business (its type was {type}), so it can’t have a household tax status from that day. Choose a day from which it is one.',
    'household.notHouseholdUntil': 'On {date} this company wasn’t a household business yet (its type was {type}); it is one from {from}. Choose {from} or a later day.',
    'household.notHousehold': 'This company isn’t a household business (its type is {type}), so it keeps no household business books. The owner sets the type in Settings, on the organization type card.',
    'household.taxStatusRequired': 'Choose a status.',
    'household.taxStatusFrom': 'Takes effect from',
    'household.taxStatusSave': 'Save the tax status',
    'household.taxStatusSaved': 'Tax status saved and recorded in the actions log.',
    'household.revenueLines': 'Revenue in the period',
    'household.bookNeedsStatusOwner': 'Choose the tax status first: it decides which book the household keeps (S1a-HKD or S2a-HKD). Until then, these are the period’s revenue lines.',
    'household.bookNeedsStatusOther': 'No tax status yet. The owner chooses it, and it decides which book the household keeps (S1a-HKD or S2a-HKD). These are the period’s revenue lines.',
    'household.bookLater': 'Pacioli has no book for this status here: these are the period’s revenue lines.',
    'household.statusChanged': 'The tax status changed on {day}: {status} from then. Each status has its own book below, for its own days.',
    'householdTax.title': 'Tax for {quarter} (preview)',
    'householdTax.quarter': 'Quarter',
    'householdTax.needsStatus': 'Choose the tax status first, with Change above: it decides which tax is worked out here.',
    'householdTax.notSubject': 'Not subject to VAT or PIT: nothing to pay for this quarter.',
    'householdTax.needsStatusOther': 'No tax status yet: the owner chooses it in Settings, and it decides which tax is worked out here.',
    'householdTax.nothingYet': 'Due by {date}. Nothing is worked out yet: no business line has a sector group for {year}.',
    'householdTax.unchanged': 'Nothing changed: the sector groups are as they were. Nothing was recorded.',
    'householdTax.askedIgnored': 'The address asked for {quarter}, which can’t be shown; this is the quarter due next.',
    'householdTax.payBy': 'To pay by {date}:',
    'householdTax.vat': 'VAT',
    'householdTax.pit': 'PIT',
    'householdTax.summaryWithout': '(without {what})',
    'householdTax.soFar': 'so far, to {date}',
    'householdTax.noGroupOwner': 'No sector group for {year} yet for {lines}, so their tax isn’t in the figures. Groups are chosen for each year: choose one for each.',
    'householdTax.noGroupOther': 'No sector group for {year} yet for {lines}, so their tax isn’t in the figures. The owner chooses the groups for each year on this page.',
    'householdTax.noLineOwner': 'Revenue of {amount} has items with no business line, so its tax isn’t in the figures. Ask your agent to give those items a business line; then choose its group here.',
    'householdTax.noLineOther': 'Revenue of {amount} has items with no business line, so its tax isn’t in the figures.',
    'householdTax.col.group': 'Sector group',
    'householdTax.col.revenue': 'Revenue (quarter)',
    'householdTax.col.vat': 'VAT',
    'householdTax.col.vatSpan': 'VAT ({span})',
    'householdTax.col.pit': 'PIT',
    'householdTax.col.pitProvisional': 'Provisional PIT',
    'householdTax.col.pitProvisionalSpan': 'Provisional PIT ({span})',
    'householdTax.mustSwitchChange': 'Change the status in Settings',
    'householdTax.reductionOff': '30% off PIT (Decree 398/2026)',
    'householdTax.reductionPayBack': '30% paid back (form 03)',
    'householdTax.reductionNet': 'PIT after the reduction',
    'householdTax.reductionToPay': 'PIT to pay',
    'householdTax.ratesBoth': 'VAT {vat}% · PIT {pit}%',
    'householdTax.ratesVat': 'VAT {vat}%',
    'householdTax.noLineShort': 'revenue with no business line',
    'householdTax.vatOf': 'the VAT of {group}',
    'householdTax.total': 'Total',
    'householdTax.totalWithout': 'Total, without {what}',
    'householdTax.allowanceWent': 'The 1 billion allowance went: {list}.',
    'householdTax.choose': 'Choose sector groups',
    'householdTax.change': 'Change sector groups',
    'householdTax.saved': 'Sector groups saved and recorded in the actions log.',
    'householdTax.formTitle': 'Sector groups for {year}',
    'householdTax.lastYear': 'These are your {last} groups. Check each one: no tax is worked out for {year} until you save.',
    'householdTax.covers': 'What each group covers',
    'householdTax.noLines': 'No business line yet: your items have none. Your agent gives each item its business line.',
    'householdTax.lineRevenue': 'Revenue this year so far: {amount}',
    'householdTax.chooseGroup': 'Choose a group',
    'householdTax.formNoLine': 'Revenue with no business line: {amount}. Your agent gives those items a business line first.',
    'householdTax.allowance': 'The 1 billion allowance',
    'householdTax.modeLowest': 'Lowest tax: on your highest PIT rate first, following your revenue all year',
    'householdTax.modeOwn': 'My own amounts',
    'householdTax.prefilled': 'Filled with today’s lowest-tax split. Amounts you save stay the same as revenue grows.',
    'householdTax.amountFor': 'PIT {pit}%, revenue {amount}',
    'householdTax.placed': 'Placed {placed} of {limit}',
    'householdTax.amountBad': 'Amounts are whole đồng, such as 600,000,000.',
    'householdTax.overLimit': 'The amounts add up to more than {limit}.',
    'householdTax.allowanceOne': 'Your groups have one PIT rate, so there is nothing to choose: the 1 billion allowance comes off your revenue as it comes.',
    'householdTax.save': 'Save the sector groups',
    'householdTax.cancel': 'Cancel',
    'householdTax.cut.title': 'Revenue invoiced with the VAT cut, {period}',
    'householdTax.cut.intro': 'For each group, enter the revenue whose invoices show the temporary VAT cut (Decree 174/2025): the amount before the cut. Pacioli doesn’t check which sales can have it. Leave a group empty if none of its invoices show it.',
    'householdTax.cut.month': 'Month',
    'householdTax.cut.late': 'The return for {period} was due by {date}. An amount you enter now is for an adjusted return: put the invoices right first (Decree 174/2025 Art. 1(5)), and ask your accountant.',
    'householdTax.cut.row': 'Revenue {amount} · VAT {full}%, {after}% with the cut',
    'householdTax.cut.all': 'All of it',
    'householdTax.cut.allOf': 'All of it: {group}',
    'householdTax.cut.off': 'The cut on these amounts: {amount}',
    'householdTax.cut.enteredBy': 'Entered by {who}. Clear an amount to take it back.',
    'householdTax.cut.before': 'When {period} began, this household wasn’t subject to VAT here yet. Ask your accountant whether sales from before it was can have the cut.',
    'householdTax.cut.others': 'Save is for {period} only. What you typed for {others} isn’t saved with it: save each one on its own.',
    'householdTax.cut.save': 'Save the amounts',
    'householdTax.cut.saved': 'Amounts saved and recorded in the actions log.',
    'householdTax.cut.unchanged': 'Nothing changed: the amounts are as they were. Nothing was recorded.',
    'householdTax.cut.enter': 'Enter revenue invoiced with the VAT cut',
    'householdTax.cut.change': 'Change revenue invoiced with the VAT cut',
    'householdTax.cut.rowOff': 'VAT cut (Decree 174/2025)',
    'householdTax.cut.rowNet': 'VAT after the cut',
    // issue 112 (task vn12): the income tax by each method, side by side.
    'nav.cooperativeRevenueTax': 'Cooperative tax on revenue',
    'nav.about.cooperativeRevenueTax': 'Preview CIT on taxable revenue for a cooperative.',
    'coopRevenue.title': 'Cooperative CIT on revenue',
    'coopRevenue.intro': 'A preview under Decree 320/2025 Art. 12(5). The owner must confirm the method and sort revenue by activity.',
    'coopRevenue.notCoop': 'This page is for a Vietnamese cooperative.',
    'coopRevenue.quarter': 'Quarter',
    'coopRevenue.through': 'Figures through {date}; the quarter is still open.',
    'coopRevenue.askedIgnored': 'This page cannot show {quarter}, so it shows an available quarter.',
    'coopRevenue.method': 'Your method for {year}',
    'coopRevenue.confirmed': 'The owner confirmed the revenue method for this year.',
    'coopRevenue.declined': 'The owner stated that the revenue method does not apply for this year.',
    'coopRevenue.notConfirmed': 'The revenue method has not been confirmed for this year.',
    'coopRevenue.savedBy': 'Saved {date} by {name}.',
    'coopRevenue.ownerMustConfirm': 'The owner must confirm the method before any CIT figure appears.',
    'coopRevenue.ownerMustChange': 'Only the owner can confirm or change this annual choice.',
    'coopRevenue.confirmMethod': 'Confirm the method and activities for {year}',
    'coopRevenue.changeMethod': 'Review or change choices for {year}',
    'coopRevenue.result': 'CIT on revenue — preview',
    'coopRevenue.noFigure': 'Confirm the annual method before Pacioli shows a CIT figure.',
    'coopRevenue.noRevenue': 'No revenue is recorded for this quarter.',
    'coopRevenue.preview': 'Preview only; no tax is filed or posted.',
    'coopRevenue.incomplete': 'Incomplete provisional subtotal — not an amount to pay.',
    'coopRevenue.excluded': 'Beside this subtotal: {unsorted} still to sort, {exempt} claimed exempt, and {financial} of account 515 still to identify.',
    'coopRevenue.reviewYear': 'Review choices for {year}',
    'coopRevenue.review': 'Review what remains to sort',
    'coopRevenue.formTitle': 'Method and activities for {year}',
    'coopRevenue.eligibleQuestion': 'For {year}, does this cooperative record revenue but cannot determine the costs and income of these activities?',
    'coopRevenue.chooseAnswer': 'Choose an answer',
    'coopRevenue.yes': 'Yes, I confirm this annual tax-method statement',
    'coopRevenue.no': 'No, this method does not apply',
    'coopRevenue.answerRequired': 'Choose yes or no before saving.',
    'coopRevenue.formIntro': 'Classify each business line for this year. An empty activity stays outside the subtotal. An exemption claim needs a reason and legal basis.',
    'coopRevenue.kindHeading': 'Activity',
    'coopRevenue.kind.services': 'Services, including identified interest',
    'coopRevenue.kind.educationHealthArts': 'Education, health or performing arts services',
    'coopRevenue.kind.goods': 'Goods production or trading',
    'coopRevenue.kind.otherActivity': 'Other activities',
    'coopRevenue.rate': '{percent}%',
    'coopRevenue.toSort': 'Still to sort',
    'coopRevenue.exemptClaim': 'Claim the whole line exempt for this year',
    'coopRevenue.exemptReason': 'Why is it exempt?',
    'coopRevenue.exemptBasis': 'Legal basis for exemption',
    'coopRevenue.exemptNeedsReason': 'Give the reason for the exemption claim.',
    'coopRevenue.exemptNeedsBasis': 'Give the legal basis for the exemption claim.',
    'coopRevenue.needsItemLine': '{amount} has no business line on its item. Ask your bookkeeper to add one before classifying it here.',
    'coopRevenue.financialTitle': 'Account 515: identify interest',
    'coopRevenue.financialIntro': 'Select only vouchers that are deposit or loan interest. Other 515 income stays to sort.',
    'coopRevenue.isInterest': 'This voucher is interest',
    'coopRevenue.saveReason': 'Reason for this annual choice',
    'coopRevenue.reasonRequired': 'Give a reason before saving.',
    'coopRevenue.save': 'Save annual choice',
    'coopRevenue.cancel': 'Cancel',
    'coopRevenue.saved': 'Saved. The preview has been refreshed.',
    'coopRevenue.savedRemaining': 'Saved. The preview was refreshed; {count} item(s) still need attention.',
    'coopRevenue.activities': 'Taxable activities after the annual confirmation',
    'coopRevenue.revenue': 'Taxable revenue',
    'coopRevenue.cit': 'CIT preview',
    'coopRevenue.leftOut': 'What this leaves out',
    'coopRevenue.noneLeftOut': 'No revenue is left out by the current choices.',
    'coopRevenue.noLine': 'No business line',
    'coopRevenue.unknownYear': 'Unknown sale year',
    'coopRevenue.needsSale': 'The original sale is missing from the books; ask the bookkeeper to find it.',
    'coopRevenue.needsItem': 'The item needs a business line before this revenue can be sorted.',
    'coopRevenue.needsKind': 'Choose an activity for the sale year {year}.',
    'coopRevenue.sortYear': 'Sort {year}',
    'coopRevenue.exemptBecause': 'Claimed exempt: {reason}. Basis: {basis}.',
    'coopRevenue.financialUnsorted': '515 income has not been identified as interest.',
    'coopRevenue.unresolvedCounts': '{financial} unidentified 515 voucher(s) and {returns} earlier-year return(s) withheld from this subtotal.',
    'coopRevenue.returnWithheld': 'Return of sale {sale} from {year}, withheld from this CIT subtotal.',
    'coopRevenue.returnWithheldUnknownYear': 'Return of sale {sale}, withheld from this CIT subtotal.',
    'coopRevenue.returnReason.saleMissing': 'The original sale is not in the books.',
    'coopRevenue.returnReason.beforeMethod': 'The sale year is before this revenue method applies.',
    'coopRevenue.returnReason.methodMissing': 'The sale year has no eligible revenue-method attestation.',
    'coopRevenue.returnReason.profitMethod': 'The sale year was not attested for the revenue method.',
    'coopRevenue.identifyInterest': 'Identify interest',
    'coopRevenue.profitLink': '03/TNDN: profit-method comparison preview',
    'coopRevenue.profitDestination': 'Profit-method comparison preview. This 03/TNDN figure is not another amount to pay and is not the return for the cooperative revenue-method choice.',
    'coopRevenue.profitSheetTitle': '03/TNDN — profit-method comparison only',
    'coopRevenue.profitFormTitle': 'Profit-method inputs for comparison',
    'coopRevenue.profitSaveShow': 'Save and show profit-method comparison',
    'coopRevenue.profitShow': 'Show profit-method comparison',
    'coopRevenue.profitSheetHelp': 'The formal rows below reproduce the profit-method return for comparison. They are not a filing or payment instruction for this cooperative’s chosen revenue method.',
    'coopRevenue.profitStatusChecking': 'Checking this cooperative’s saved tax method before showing 03/TNDN.',
    'coopRevenue.profitStatusFailed': 'The saved tax method could not be read. The 03/TNDN preview is hidden until this check succeeds.',
    'coopRevenue.profitStatusRetry': 'Try reading the method again',
    'coopRevenue.lawTitle': 'Why these rates?',
    'coopRevenue.law': 'Decree 320/2025 Art. 12(5): services and identified interest 5%; education, health and performing arts services 2%; goods 1%; other activities 2%. Revenue claimed exempt under Art. 4 is outside this preview.',
    'coopRevenue.noFiling': 'This preview does not file, pay or post tax. Confirm the method, exemption and return with your Vietnamese accountant.',
    'revenueTax.title': 'Tax on revenue',
    'revenueTax.intro': 'VAT and corporate income tax worked out on what you sold, for a company in tax group 1, 2 or 3.',
    'revenueTax.quarter': 'Quarter',
    'revenueTax.askedIgnored': 'This page can’t show {quarter}, so it shows the current quarter.',
    'revenueTax.soFar': 'Worked out to {date}; the quarter isn’t over.',
    'revenueTax.group': 'Tax group {group}',
    'revenueTax.vat': 'VAT',
    'revenueTax.cit': 'Corporate income tax',
    'revenueTax.without': 'Without {what}',
    'revenueTax.toSortShort': 'revenue still to sort',
    'revenueTax.financialShort': 'financial income',
    'revenueTax.col.kind': 'Kind of business',
    'revenueTax.col.revenue': 'Revenue',
    'revenueTax.rate': '{percent}%',
    'revenueTax.rates': 'VAT {vat}% · CIT {cit}%',
    'revenueTax.ratesNoVat': 'VAT: no figure yet · CIT {cit}%',
    'revenueTax.total': 'Total',
    'revenueTax.notInFigure': 'not worked out',
    'revenueTax.noLine': 'Items with no business line',
    'revenueTax.needsLine': 'Ask your agent to give these items a business line.',
    'revenueTax.needsKind': 'No kind of business chosen yet.',
    'revenueTax.saleYear': '{line}, returned from a sale in {year}',
    'revenueTax.saleGone': '{line}, returned from a sale not in the books',
    'revenueTax.needsSale': 'Its rate follows the sale’s, which isn’t known. Ask your accountant.',
    'revenueTax.noRevenue': 'No revenue in these days.',
    'revenueTax.notMicro': 'This page is for a micro-enterprise (Circular 58/2026).',
    'revenueTax.law': 'Where the rates come from',
    'revenueTax.choose': 'Choose kinds of business for {year}',
    'revenueTax.change': 'Change kinds of business for {year}',
    'revenueTax.formTitle': 'Kinds of business for {year}',
    'revenueTax.formIntro': 'Each kind has its own rates. Your choice changes the tax worked out for the whole year, earlier quarters too.',
    'revenueTax.covers': 'What each kind covers',
    'revenueTax.chooseKind': 'Choose a kind',
    'revenueTax.lastYear': 'These are your {last} kinds. Check each one: no tax is worked out for {year} until you save.',
    'revenueTax.lineRevenue': 'Revenue in {year}: {amount}',
    'revenueTax.noLines': 'No business line yet: your items have none. Ask your agent to give each item its business line.',
    'revenueTax.formNoLine': 'Revenue with no business line: {amount}. Your agent gives those items a business line first.',
    'revenueTax.mustChoose': 'Choose what each business line is first. The tax is worked out after that.',
    'revenueTax.ownerChooses': 'The company’s owner chooses the kinds of business. No tax is worked out until then.',
    'revenueTax.allEmpty': 'Choose a kind for at least one line.',
    'revenueTax.savedPart.one': 'Saved and recorded in the actions log. {count} line still has no kind, so its revenue isn’t in the tax below.',
    'revenueTax.savedPart.other': 'Saved and recorded in the actions log. {count} lines still have no kind, so their revenue isn’t in the tax below.',
    'revenueTax.noFigure': 'no figure yet',
    'revenueTax.save': 'Save the kinds of business',
    'revenueTax.saved': 'Saved and recorded in the actions log. The figures below use your choice.',
    'revenueTax.unchanged': 'Nothing changed: these kinds were already saved.',
    'revenueTax.fromVat': 'See the VAT worked out on revenue',
    'methods.title': 'Two ways to work out income tax',
    'methods.intro': "From your books, side by side. Pacioli doesn't recommend either one. It's a preview: nothing is changed or filed.",
    'methods.year': 'Year',
    'methods.yearSoFar': '{year} so far',
    'methods.noRates': "Pacioli doesn't have the confirmed rates for this year yet, so it shows no tax.",
    'methods.revenueYear': 'Revenue in {year}: {amount}.',
    'methods.revenueSoFar': 'Revenue in {year} so far, to {date}: {amount}.',
    'methods.vat': 'VAT is the same either way: {amount}.',
    'methods.vatNone': "VAT is the same either way, but some of it can't be worked out yet.",
    'methods.under': "Revenue in {year} was 1 billion or less, so there's no income tax either way.",
    'methods.underSoFar': "Revenue in {year} so far is 1 billion or less, so there's no income tax either way yet. That changes once the year passes 1 billion.",
    'methods.unconfirmed': "One point of the law isn't confirmed: whether the tax-free 1 billion also comes off when tax is on income. Pacioli reads the Decree and the form as saying it doesn't. This can change which way costs less, and tax on income holds for 2 years. Ask an accountant or the tax office before choosing.",
    'methods.onRevenue': 'Tax on revenue',
    'methods.onIncome': 'Tax on income',
    'methods.holds': 'Once chosen, it holds for {years} years in a row',
    'methods.notOpen': 'Not open to you for {year}: revenue over {limit}',
    'methods.lockedHead': 'Open to you again from {date}',
    'methods.unsureHead': "Whether it's open to you for {year} isn't confirmed",
    'methods.resultReduced': 'Income tax after the 30% reduction',
    'methods.result': 'Income tax',
    'methods.if.noAllowance': "if the 1 billion doesn't come off",
    'methods.if.allowance': 'if the 1 billion does come off',
    'methods.ifHead.noAllowance': "If the 1 billion doesn't come off",
    'methods.ifHead.allowance': 'If the 1 billion does come off',
    'methods.noGroup': "No figure yet: {lines} has no sector group, so its rate isn't known.",
    'methods.noLine': "No figure yet: {amount} of revenue has no business line on its item, so its rate isn't known.",
    'methods.toGroups': 'Choose the sector groups',
    'methods.noCosts': 'No figure: your books hold no costs for {year}, so the tax would be on all the revenue.',
    'methods.noCostsSoFar': 'No figure yet: your books hold no costs for {year} so far, so the tax would be on all the revenue.',
    'methods.revenue': 'Revenue',
    'methods.taxFree': 'Tax-free amount',
    'methods.taxed': 'Taxed',
    'methods.loss': 'Below zero, so not taxed',
    'methods.groupTax': 'Tax: {group}, {percent}%',
    'methods.incomeTax': 'Tax at {percent}%',
    'methods.taxBefore': 'Income tax',
    'methods.reduction': '30% reduction',
    'methods.costs': 'Costs in your books',
    'methods.costsNeed': "Every cost needs an invoice or receipt. Pacioli can't check that.",
    'methods.costsMonths': 'No costs in: {months}. If some are missing, the tax here is too high.',
    'methods.costsOutside': "Another {amount} isn't a cost the law takes off here, so it isn't counted.",
    'methods.revenueNeeds': "Needs a sector group for each kind of sale. Costs don't change it.",
    'methods.choice.title': 'Choosing for {year}',
    'methods.choice.choice': 'Both ways are open to you for {year}.',
    'methods.choice.choiceSoFar': "On {before}'s revenue so far, {revenue}, both ways are open to you for {year}. That changes if {before} ends over 3 billion.",
    'methods.choice.unsure': "Tax on income is open to you for {year}. Whether tax on revenue still is isn't confirmed: revenue in {before} was {revenue}, and Pacioli hasn't read the signed law for revenue from 3 to 10 billion. Ask an accountant.",
    'methods.choice.unsureSoFar': "Tax on income is open to you for {year}. Whether tax on revenue still is isn't confirmed: revenue in {before} so far is {revenue}, and Pacioli hasn't read the signed law for revenue from 3 to 10 billion. If {before} ends over 10 billion, only tax on income is open. Ask an accountant.",
    'methods.choice.incomeOnly': 'For {year} only tax on income is open to you: revenue in {before} was {revenue}, over {limit}.',
    'methods.choice.incomeOnlySoFar': 'For {year} only tax on income is open to you: revenue in {before} so far is {revenue}, over {limit}.',
    'methods.choice.locked': "You're on tax on income, which holds for 2 years in a row. You can choose again from {date}.",
    'methods.choice.notInTable': "Pacioli doesn't have the confirmed rules for {year} yet.",
    'methods.choice.how': 'The first tax return for {year}, due {date}, has a box for the way you choose. Ask your tax office whether it needs telling before that.',
    'methods.choice.made': 'The choice for {year} is already made.',
    'methods.toSettings': 'Go to the tax status in Settings',
    'methods.link': 'Compare the two ways to work out income tax',
    // issue 138 (task vn9): the owner's money on the Household page.
    'ownerMoney.title': 'The owner’s money in {year}',
    'ownerMoney.soFar': 'So far, up to {day}.',
    'ownerMoney.putIn': 'Put in',
    'ownerMoney.takenOut': 'Taken out',
    'ownerMoney.kind.takenOut': 'Cash taken out',
    'ownerMoney.kind.personalSpending': 'Personal and family spending',
    'ownerMoney.kind.ownerPay': 'Pay to the owner or household members',
    'ownerMoney.kind.unstated': 'No record of what for',
    'ownerMoney.notCost': 'None of this counts as a cost or a sale of the business.',
    'ownerMoney.none': 'No money put in or taken out by the owner is recorded for {year}.',
    'ownerMoney.askOwner': 'Is this your own money?',
    'ownerMoney.askOther': 'Is this the owner’s own money?',
    'ownerMoney.unanswered': 'To answer: {count}',
    'ownerMoney.costsIntro': 'Booked as costs of the business. Their descriptions suggest they may be the owner’s own money.',
    'ownerMoney.salesIntro': 'Booked as sales or other income. Their descriptions suggest they may be money the owner put in.',
    'ownerMoney.mine': 'It’s mine',
    'ownerMoney.owners': 'The owner’s',
    'ownerMoney.business': 'The business’s',
    'ownerMoney.answerLabel': '{answer}: {entry}, {amount}',
    'ownerMoney.isOwners': 'Answered: the owner’s money ({by}). It still counts as booked until the agent corrects it and the correction is approved.',
    'ownerMoney.isBusiness': 'Answered: the business’s ({by}). It stays as booked.',
    'ownerMoney.undo': 'Undo',
    'ownerMoney.undoLabel': 'Undo the answer: {entry}',
    'ownerMoney.correctionWaiting': 'A correction is waiting for approval.',
    'ownerMoney.correctionApproved': 'The correction is approved. The agent makes it next.',
    'ownerMoney.correctionOpen': 'Open the request',
    'ownerMoney.showAll': 'Show all ({count})',
    'ownerMoney.taxIfAll': 'Personal income tax for {year} is {now} as booked. If all {count} are the owner’s, it would be {then}. This is for all of them together, not tax you owe.',
    'ownerMoney.taxIfThis': 'Personal income tax for {year} is {now} as booked. If this one is the owner’s, it would be {then}. It isn’t tax you owe.',
    'ownerMoney.sameIfAll': 'Personal income tax for {year} stays {now}, even if all {count} are the owner’s.',
    'ownerMoney.sameIfThis': 'Personal income tax for {year} stays {now}, even if this one is the owner’s.',
    'ownerMoney.effectNone': 'The effect on personal income tax isn’t worked out: that needs tax on taxable income, in a year Pacioli has rates for.',
    'ownerMoney.answered': 'Answered: the business’s ({count})',
    'ownerMoney.notSaved': 'Your answer wasn’t saved. {why}',
    'ownerMoney.notRead': 'It’s saved, but the page couldn’t be updated. {why}',
    'ownerMoney.said': 'Answer saved. {entry}: {answer}.',
    'ownerMoney.saidUndone': 'Answer taken back: {entry}.',
    'ownerMoney.reason': 'Answered on the Household page',
    'ownerMoney.fromReturn': 'See these entries',
    'householdReturns.title': 'Returns for {year} (preview)',
    'householdReturns.year': 'Year',
    'householdReturns.askedIgnored': '“{asked}” has no return here, so the next one due is shown.',
    'householdReturns.noEarlyReturn': 'No return for the periods before {period}: its return covers the year from 1 January.',
    'householdReturns.dueBy': 'due by {date}',
    'householdReturns.next': 'Next',
    'householdReturns.bankMissing': 'Accounts without details: {n}',
    'householdReturns.bankNoneShort': 'No bank account in the chart.',
    'householdReturns.kindBank': 'Bank account',
    'householdReturns.kindWallet': 'E-wallet',
    'householdReturns.setBy': 'Entered by {who}, {when}',
    'householdReturns.bank.account': 'Account (ledger)',
    'householdReturns.bank.number': 'Number',
    'householdReturns.bank.holder': 'Holder',
    'householdReturns.bank.institution': 'Bank or e-wallet',
    'householdReturns.bank.status': 'Status',
    'householdReturns.bank.noDetailsOwner': 'No details yet: ask your agent to record this account’s number, holder and bank.',
    'householdReturns.bank.noDetails': 'No details yet.',
    'householdReturns.taxpayer': 'Taxpayer',
    'householdReturns.taxCode': 'Tax code',
    'householdReturns.notSet': 'Not set',
    'householdReturns.setInSettings': 'Set it in Settings',
    'householdReturns.pitMethod': 'PIT worked out on',
    'householdReturns.pitOnRevenue': 'revenue (a % of it)',
    'householdReturns.pitOnIncome': 'taxable income (not worked out here)',
    'householdReturns.due': 'Due by',
    'householdReturns.tieRevenue': 'The figures don’t tie to the books: the rows add up to {rows}, but the revenue is {revenue}. They are shown as worked out.',
    'householdReturns.tiePit': 'Row {row}: PIT {shown}, but ([15] − [16]) × {percent}% is {worked}.',
    'householdReturns.givenBackTitle': 'Given back on the 01/CNKD for {period}',
    'householdReturns.toGroups': 'Choose the groups on the tax card',
    'householdReturns.toVatCut': 'Change the amounts on the tax card',
    'householdReturns.col.group': 'Sector group',
    'householdReturns.col.tknRevenue': '(2) Revenue',
    'householdReturns.zeros': '{codes}: 0 in every row (all revenue is taxed at its group’s rate).',
    'householdReturns.vat': 'VAT',
    'householdReturns.pit': 'PIT',
    'householdReturns.notCovered': 'What Pacioli doesn’t work out',
    'householdReturns.reductionTitle': '30% off PIT (Decree 398/2026, form 01)',
    'householdReturns.payBackTitle': '30% paid back (Decree 398/2026, form 03)',
    'householdReturns.reductionAmount': 'Reduction',
    'householdReturns.payBack': 'Paid back',
    'householdReturns.pitAfter': 'PIT to pay',
    'householdReturns.cutTitle': 'The VAT cut (Decree 174/2025, form 01): preview, not a filing',
    'householdReturns.cutList': 'The form goes with the return and asks for each product or service by name. Pacioli only knows the sector groups, so list each one yourself.',
    'householdReturns.cutRevenue': '(3) Revenue',
    'householdReturns.cutPercent': '(4) VAT %',
    'householdReturns.cutAfter': '(5) % after the cut',
    'householdReturns.cutAmount': '(6) VAT cut',
    'householdReturns.cutTotal': 'Total [07], [08]',
    'householdReturns.qtt.line': 'Code and line',
    'householdReturns.qtt.amount': 'Amount (đồng)',
    'householdReturns.qtt.reductionTitle': '30% off [13] (Decree 398/2026)',
    'householdReturns.qtt.stillDue': 'Still due after it',
    'householdReturns.qtt.overpaid': 'Paid more than due',
    'householdReturns.qtt.sectionB': 'B. Stock over the year ({n} items)',
    'householdReturns.qtt.noStock': 'No stock over the year.',
    'householdReturns.qtt.noStockLedger': 'No items in the stock ledger, but the stock accounts hold {amount} on {date}: goods kept by journal entries aren’t listed.',
    'householdReturns.qtt.bTotal': 'Total',
    'householdReturns.qtt.tieRevenue': '[09] {shown} doesn’t match the year’s revenue in the books, {worked}.',
    'householdReturns.qtt.tieLine4': '[13] {shown} doesn’t match S2c-HKD line 4, {worked}.',
    'householdReturns.qtt.tieNoLine4': '[13] {shown}, but S2c-HKD has no line 4 for the year.',
    'householdReturns.qtt.tieStock': 'Section B: opening + in − out = {shown}, but the closing stock is {worked}.',
    'householdReturns.qtt.tieBook': 'S2c-HKD doesn’t tie to the ledger: open the book to see where.',
    'citQuarters.show': 'Show the quarters',
    'citQuarters.estimate': 'The year’s estimated CIT',
    'citQuarters.estimateHelp': 'Optional, in whole đồng. The books don’t know it: with it (or the finalised tax), the quarters are measured against 80% of it.',
    'citQuarters.finalised': 'The year’s CIT as finalised',
    'citQuarters.finalisedHelp': 'The tax for the year from 03/TNDN, its [E] (Reports → CIT return): the 80% is then measured against it. Leave empty until the return is final.',
    'citQuarters.priorYearField': 'An earlier year’s tax booked in Q1',
    'citQuarters.priorYearHelp': 'A finalisation shortfall for an earlier year, set aside on 3334 in Q1: it isn’t this year’s provisional tax. The amount saved on the CIT return page fills in here. Leave empty if there is none, or give 0 for none in this view.',
    'citQuarters.problem.year': 'Choose a year from 2026.',
    'citQuarters.problem.amount': 'An amount in whole đồng, 0 or more.',
    'citQuarters.problem.priorAboveQ1': 'More than Q1 set aside on 3334: the earlier year’s tax is part of Q1’s set-aside.',
    'citQuarters.problem.savedPriorAboveQ1': 'The amount saved on the CIT return page is more than Q1 set aside on 3334. Change it there, or give another amount here (0 for none) for this view.',
    'citQuarters.problem.savedPriorAboveQ1NotOwner': 'The owner’s amount saved on the CIT return page is more than Q1 set aside on 3334. Give another amount here (0 for none) for this view.',
    'citQuarters.refused.notVietnam': 'This is for a company in Vietnam keeping its books in VND.',
    'citQuarters.heading': 'Provisional corporate income tax, {year}',
    'citQuarters.what': 'What each quarter set aside on 3334 and what was paid for it, in {currency}. There is no quarterly return: the tax is paid by quarter and finalised for the year.',
    'citQuarters.deadline': 'Quarters that ended before July 2026 have no date here: Pacioli hasn’t read the rule for them. Ask your accountant.',
    'citQuarters.col.quarter': 'Quarter',
    'citQuarters.col.setAside': 'Set aside',
    'citQuarters.col.paid': 'Paid',
    'citQuarters.col.unpaid': 'Not paid yet',
    'citQuarters.ofWhichPriorYear': 'of which an earlier year’s: {amount}',
    'citQuarters.ofWhichAfter': 'of which after 31 December: {amount}',
    'citQuarters.opening': 'Owed on 1 January, from an earlier year: {amount}; paid first: {paid}.',
    'citQuarters.priorYear': 'An earlier year’s tax booked in Q1: {amount}; paid {paid}, not yet {unpaid}. Left out of the 80%.',
    'citQuarters.perQuarter': 'No fixed share per quarter: each quarter’s amount comes from its results (Circular 89/2026 Art. 21.3(b)).',
    'citQuarters.yearTitle': 'The year',
    'citQuarters.setAside': 'Set aside in the year',
    'citQuarters.paid': 'Paid for the year',
    'citQuarters.ahead': 'Paid ahead',
    'citQuarters.percent': '{percent}%',
    'citQuarters.ofEstimate': '{percent} of the estimate',
    'citQuarters.ofFinalised': '{percent} of the finalised tax',
    'citQuarters.shareOfEstimate': 'Needed: {percent}% of the estimate, {amount}',
    'citQuarters.shareOfFinalised': 'Needed: {percent}% of the finalised tax, {amount}',
    'citQuarters.meets': 'Reached',
    'citQuarters.short': 'Not reached',
    'citQuarters.shareWhy': 'The four quarters’ payments must reach 80% of the year’s finalised tax by the last day to pay for the fourth quarter. Interest runs on what is short then, from the next day until it is paid (Decree 252/2026 Art. 24(3)). Before finalisation it is measured against the estimate.',
    'citQuarters.notMeasured': 'The 80% isn’t measured: give the year’s estimated CIT, or its finalised tax, to check it.',
    'citQuarters.priorYearCaveat': 'Q1’s set-aside may include an earlier year’s tax (a finalisation shortfall is usually booked in Q1). It isn’t this year’s provisional tax, and its payment would count toward this year’s 80% here. If there is one, give it above.',
    'citQuarters.ledgerTitle': 'Against the ledger ({account})',
    'citQuarters.ledgerCheck': 'Opening {opening} + set aside {setAside} − paid in the year {paid} = closing {closing}.',
    'citQuarters.ledger.entriesTitle': 'Set aside',
    'citQuarters.ledger.paymentsTitle': 'Payments',
    'citQuarters.ledger.differencesTitle': 'Neither set aside nor a payment (left out)',
    'citQuarters.ledger.setAside': 'Q{quarter}, {date}: {amount}',
    'citQuarters.ledger.reduced': 'Q{quarter}, {date}: {amount} less',
    'citQuarters.ledger.paid': 'paid {date}: {amount} ({settles})',
    'citQuarters.ledger.paidAfter': 'paid {date}, after 31 December: {amount} ({settles})',
    'citQuarters.ledger.difference': '{date}: {amount}',
    'citQuarters.settles.opening': 'opening',
    'citQuarters.settles.priorYearInQ1': 'earlier year',
    'citQuarters.settles.Q1': 'Q1',
    'citQuarters.settles.Q2': 'Q2',
    'citQuarters.settles.Q3': 'Q3',
    'citQuarters.settles.Q4': 'Q4',
    'citQuarters.settles.ahead': 'ahead',
    'citQuarters.settles.restOfYear': 'rest of the year',
    'citQuarters.settles.notThisYear': 'not this year',
    'citQuarters.finalisation': 'The year’s return, 03/TNDN, is a page of its own:',
    'citQuarters.issue.shortEstimate': 'Paid by {date}: {paid}. That is below 80% of the estimated tax ({required}), short by {shortfall}. The rule is on the finalised tax.',
    'citQuarters.issue.shortFinalised': 'Paid by {date}: {paid}. That is below 80% of the finalised tax ({required}), short by {shortfall}.',
    'citQuarters.issue.openEstimate': 'Paid so far: {paid}. To reach 80% of the estimated tax ({required}), another {shortfall} is due by {date}. The rule is on the finalised tax.',
    'citQuarters.issue.openFinalised': 'Paid so far: {paid}. To reach 80% of the finalised tax ({required}), another {shortfall} is due by {date}.',
    'citQuarters.issue.paidSince': 'Paid since then: {late}. Still short: {still}.',
    'citQuarters.issue.paidAll': 'Paid since then: {late}. Nothing is still short; interest may have run until it was paid.',
    'citQuarters.issue.paidSetAside': 'Paid since then for what was set aside in {year}: {late}.',
    'citQuarters.issue.otherPaid': 'Another {other} of this tax was paid in {next}. If any of it was for the rest of {year}’s tax, booked in {next}, it isn’t counted here, so what is still short isn’t known. To count it, give that tax as an earlier year’s on the {next} CIT return.',
    'citQuarters.issue.interest': 'Interest runs on it from the next day until it is paid.',
    'citQuarters.reachedLate': 'Reached late',
    'citQuarters.payBy': 'Pay by {date}',
    'citQuarters.payHoliday': 'Pay on the first working day after 30 April and 1 May {year}',
    'taxDue.both': 'The form and any tax to pay are both due by {date}.',
    'taxDue.was': 'The form and any tax to pay were both due by {date}.',
    'taxDue.holiday': 'The form and any tax to pay are both due on the first working day after the holidays of 30 April and 1 May {year}.',
    'taxDue.note': 'Weekends are already skipped. Tết or another public holiday moves the date to the next working day.',
    'citQuarters.issue.CIT_Q1_MAY_INCLUDE_PRIOR_YEAR': 'Q1’s set-aside may include an earlier year’s tax: if so, give it above, so it is left out of the 80%.',
    'citQuarters.issue.LEDGER_DIFFERS': 'Some entries on 3334 are neither tax set aside nor a payment: the quarters leave them out.',
    'citQuarters.issue.exemptionCheck': 'The books show no revenue or result for {prior}. If the company was set up in {year}, Decree 141/2026 Art. 2 point c goes by its expected revenue: at most 1 billion đồng in the year exempts it from CIT, unless it is a subsidiary or linked company of one that doesn’t qualify. The tax here is not changed.',
    'citQuarters.issue.priorTt132': '{prior} is in a fiscal year that began before 1 July 2026, still on Circular 132. Pacioli keeps no B02-DNSN for it, so {prior}’s revenue isn’t read here: take it from the statements filed for {prior} to check the exemption for {year} (at most 1 billion đồng, Decree 141/2026). No exemption is applied.',
    'citQuarters.issue.mayBeExempt': '{prior}’s total revenue on the books is {total}, at most 1 billion đồng: under Decree 141/2026 Art. 2 the company’s {year} income may be exempt from CIT, unless it is a subsidiary or a linked company of an enterprise that doesn’t qualify (only you know). The tax here is not changed: confirm with an accountant.',
    'citReturn.title': 'CIT return (03/TNDN)',
    'citReturn.period': 'From {from} to {to}, in {currency}.',
    'citReturn.notOver': 'The year isn’t over: these are the books so far.',
    'citReturn.from.A1': 'From {form} line {line} (the profit before tax).',
    'citReturn.from.G1': 'An overpayment on 3334 at 1 January.',
    'citReturn.b4.none': 'No account named: 0. Tick the expense accounts that aren’t deductible above.',
    'citReturn.b4.cash': 'Purchases of 5 million đồng or more paid in cash may not be deductible (Decree 320/2025, Art. 9(1), amended by Decree 441/2026). Pacioli names those it finds and doesn’t add them here; it can’t find one entered only as a journal entry. Ask your accountant.',
    'citReturn.c2.fund': 'Income put into the indivisible fund is exempt (Decree 320/2025, Art. 4(12)). Pacioli doesn’t fill it in. Ask your accountant.',
    'citReturn.b4.accounts': '(accounts {list})',
    'citReturn.b4.already': '{list} already counted under an earlier account: once in [B4].',
    'citReturn.g2.window': 'Paid for this year from {from} to {to} (the form’s note 3).',
    'citReturn.g2.none': 'No payment for the year in that time.',
    'citReturn.stated': 'Rate you gave',
    'citReturn.result.payable': 'Still to pay for {year}: {amount}',
    'citReturn.result.overpaid': 'Paid more than the tax for {year}: {amount} over',
    'citReturn.result.settled': 'Nothing more to pay for {year}: the tax is paid.',
    'citReturn.loss': 'A loss of {amount} this year: no tax ([C4] is 0). The loss is carried to later years on appendix 03-2.',
    'citReturn.source': 'Lines and formulas from Circular 89/2026/TT-BTC, form 03/TNDN; the rates from Decree 320/2025, Art. 11.',
    'citReturn.provisionalTitle': 'The 80% paid during the year',
    'citReturn.provisional.meets': 'The provisional payments reach {percent} of the tax ({amount}).',
    'citReturn.provisional.short': 'The provisional payments don’t reach {percent} of the tax ({amount}).',
    'citReturn.appendicesTitle': 'Appendices (none filled)',
    'citReturn.appendicesWhy': 'The books don’t tell them: an accountant prepares those that apply.',
    'citReturn.appendix.03-2': '03-2/TNDN: losses carried forward',
    'citReturn.appendix.03-3': '03-3A, 03-3C, 03-3D/TNDN: tax incentives',
    'citReturn.appendix.03-4': '03-4/TNDN: tax paid abroad',
    'citReturn.appendix.03-5': '03-5/TNDN: real-estate transfers',
    'citReturn.appendix.03-6': '03-6/TNDN: the science and technology fund',
    'citReturn.appendix.03-8': '03-8, 03-8A, 03-8B, 03-8C/TNDN: tax allocated to provinces',
    'citReturn.appendix.03-9': '03-9/TNDN: provisional tax on real estate sold by progress',
    'citReturn.why.adjustments': 'Adjustments for tax the books don’t mark: an accountant fills them.',
    'citReturn.why.relatedParties': 'Related-party pricing and interest: not in the books.',
    'citReturn.why.abroad': 'Tax paid abroad (appendix 03-4): not in the books.',
    'citReturn.why.losses': 'Losses carried forward (appendix 03-2): from earlier years’ returns, not the books.',
    'citReturn.why.fund': 'The science and technology fund (appendix 03-6).',
    'citReturn.why.incentives': 'Tax incentives (appendices 03-3A, 03-3C, 03-3D).',
    'citReturn.why.treaties': 'Exemptions under tax treaties.',
    'citReturn.why.realEstate': 'Real-estate transfers (appendices 03-5, 03-9): the books don’t tell them apart; all taxable income is in [B14].',
    'citReturn.issue.rate.lower': '{prior}’s total revenue was {total} (sales, financial revenue and other income), so the {rate}% rate may apply.',
    'citReturn.issue.rate.differs': 'You gave {given}%, but {prior}’s total revenue was {total} (sales, financial revenue and other income), which points to {rate}%.',
    'citReturn.issue.rate.differsSoFar': 'You gave {given}%, but the books already show revenue of {total} in {months} of {prior}’s 12 months, which points to at least {rate}%.',
    'citReturn.issue.rate.nothingBooked': 'The books show nothing for {prior}, so Pacioli can’t tell whether 15% or 17% applies. A company that started in {year} goes by its revenue in {year}: at most 3 billion đồng for 15%, at most 50 billion for 17%.',
    'citReturn.issue.rate.someMonths': 'The books have entries in only {months} of {prior}’s 12 months (revenue of {total}), so Pacioli can’t tell whether 15% or 17% applies. A company that started during {prior} divides that year’s revenue by its months in operation and multiplies by 12. The month it was founded, converted, merged or split counts as a whole month (Art. 11(4)(a)).',
    'citReturn.issue.rate.leftOut': '{prior}’s revenue leaves out exchange differences that have no VND amount yet, so Pacioli can’t tell whether 15% or 17% applies.',
    'citReturn.issue.rate.tt132': '{prior} is in a fiscal year still on Circular 132, for which Pacioli keeps no B02-DNSN, so it can’t tell whether 15% or 17% applies: take {prior}’s revenue from the statements filed for it.',
    'citReturn.issue.rate.atGeneral': 'The tax here is at the general 20%; give the rate above once an accountant confirms it.',
    'citReturn.issue.rate.atGiven': 'The tax here is at the {given}% you gave: check it before you file.',
    'citReturn.issue.rate.related': 'A related party is marked for {year}. The 15% and 17% rates aren’t for a subsidiary or a related company, unless the company it’s related to is within the same limits itself. Is it? The books can’t tell. If it isn’t, your rate is 20%. No figure here is changed.',
    'citReturn.issue.rate.cooperative': 'The 15% and 17% rates are open to a cooperative on the same test as a company (Decree 320/2025, Art. 2(1)(d) and Art. 11). If yours works in farming, forestry, fishery or salt-making, it may pay less. Income from growing, raising and processing produce and from salt may be exempt (Art. 4(1)); in a disadvantaged area all its income may be exempt (Art. 4(2)); elsewhere the rest may be taxed at 10% (Art. 19(2)(d)). The books can’t tell which applies: ask an accountant. No figure here is changed.',
    'citReturn.issue.paidLate': 'Paid for {year} after {date}, so not in [G2] (the form’s note 3):',
    'citReturn.rate': 'CIT rate (%)',
    'citReturn.rateHelp': 'Leave empty for the general 20%. By the year before’s total revenue: 15% up to 3 billion đồng, 17% above that and up to 50 billion. Give one only once an accountant confirms it.',
    'citReturn.accounts': 'Expense accounts that aren’t deductible ([B4])',
    'citReturn.accountsHelp': 'Tick those whose year’s amounts aren’t deductible, such as fines. An account takes its sub-accounts. The chart marks none by itself.',
    'citReturn.accountsNone': 'The chart has no expense account with a number.',
    'citReturn.accountsUnread': 'The chart couldn’t be read, so the accounts can’t be ticked here.',
    'citReturn.accountsOther': 'Also named, not in the list: {list}.',
    'citReturn.leaveOut': 'Leave out {list}',
    'citReturn.interest.interestAccounts': 'Accounts that hold loan interest',
    'citReturn.interest.interestAccountsHelp': 'Tick the financial expense (635) accounts that hold interest on loans. An account takes its sub-accounts.',
    'citReturn.interest.interestIncomeAccounts': 'Accounts that hold interest on deposits and on loans the company made',
    'citReturn.interest.interestIncomeAccountsHelp': 'Tick the financial income (515) accounts that hold interest earned on deposits and on loans the company made: that interest is taken off the interest expense. Leave out exchange gains and dividends. With none ticked, nothing is taken off.',
    'citReturn.interest.singleInterestAccounts': '{code} has no sub-accounts. Pacioli leaves out the exchange losses it posted itself, on payments, transfers and revaluations. Everything else on it counts, exchange losses entered by hand too: if some of that isn’t loan interest, ask your accountant for the loan interest alone.',
    'citReturn.interest.singleInterestIncomeAccounts': '{code} has no sub-accounts. Pacioli leaves out the exchange gains it posted itself, on payments, transfers and revaluations. Everything else on it counts, dividends and exchange gains entered by hand too: if some of that isn’t interest, ask your accountant for the interest alone.',
    'citReturn.interest.noAccountInterestAccounts': 'The chart has no 635 account, so there’s no interest expense to cap.',
    'citReturn.interest.noAccountInterestIncomeAccounts': 'The chart has no 515 account, so nothing is taken off the interest expense.',
    'citReturn.priorYearHelp': 'A finalisation shortfall for an earlier year, set aside on 3334 in Q1: it is left out of [G2]. Leave empty if there is none.',
    'citReturn.show': 'Show the return',
    'citReturn.saveAndShow': 'Save and show the return',
    'citReturn.choices.tagSaved': 'Saved',
    'citReturn.choices.tagLink': 'From the link (not saved)',
    'citReturn.choices.tagEdited': 'Changed, not saved yet',
    'citReturn.choices.fromLink': 'This view uses choices from the link: {list}. The saved choices haven’t changed.',
    'citReturn.choices.useSaved': 'Use the saved choices',
    'citReturn.choices.notOwner': 'Only the owner saves these choices. Your changes apply to this view only.',
    'citReturn.choices.saveFailed': 'Your choices weren’t saved: {why} The return below uses them for this view only.',
    'citReturn.choices.saved': 'Saved. The return, its print and its CSV use these choices until you change them.',
    'citReturn.choices.reason': 'Saved on the CIT return page',
    'citReturn.choices.name.nonDeductibleAccounts': 'the non-deductible accounts',
    'citReturn.choices.name.interestAccounts': 'the loan-interest accounts',
    'citReturn.choices.name.interestIncomeAccounts': 'the interest-income accounts',
    'citReturn.choices.name.rate': 'the rate',
    'citReturn.choices.name.priorYearInQ1': 'the earlier year’s tax in Q1',
    'citReturn.problem.rate': 'A percent above 0 and at most 50, such as 15 or 17.',
    'citReturn.problem.accounts': 'An account number has no comma.',
    'citReturn.problem.accountMissing': '{code} isn’t in this company’s chart.',
    'citReturn.problem.accountNotExpense': '{code} isn’t an expense account.',
    'citReturn.problem.notUnder635': '{code} isn’t under 635. Tick the 635 accounts that hold loan interest.',
    'citReturn.problem.notUnder515': '{code} isn’t under 515. Tick the 515 accounts that hold interest on deposits and loans.',
    'citReturn.cap.title': 'Interest cap (Decree 255/2026, Art. 16(3))',
    'citReturn.cap.why': 'Shown because a party was related to the company in the year. The cap is for a company with related-party transactions: with none in the year, it doesn’t apply.',
    'citReturn.cap.help': 'Not for credit institutions or insurers, nor for ODA loans, preferential loans the Government borrowed abroad and lends on, and loans for national target programmes or the State’s social welfare projects (such as resettlement, worker, student and social housing).',
    'citReturn.cap.prompt': 'Tick the accounts that hold loan interest above to see the cap.',
    'citReturn.cap.row.profit': 'Net profit from business activities',
    'citReturn.cap.row.interestAccountsTotal': 'On the ticked 635 accounts',
    'citReturn.cap.row.exchangeLosses': 'less exchange losses Pacioli posted',
    'citReturn.cap.row.interestIncomeAccountsTotal': 'On the ticked 515 accounts',
    'citReturn.cap.row.exchangeGains': 'less exchange gains Pacioli posted',
    'citReturn.cap.row.interestExpense': 'Interest expense',
    'citReturn.cap.row.interestIncome': 'less interest income from deposits and loans',
    'citReturn.cap.row.netInterest': 'Net interest expense',
    'citReturn.cap.row.depreciation': 'Depreciation',
    'citReturn.cap.row.base': 'Base: profit + net interest expense + depreciation',
    'citReturn.cap.row.cap': 'Cap: 30% of the base',
    'citReturn.cap.row.over': 'Over the cap',
    'citReturn.cap.incomeNone': 'None ticked: nothing is taken off.',
    'citReturn.cap.over': 'By law, the {over} over the cap isn’t deductible this year; it can be carried forward for up to 5 years. The form above still deducts it: where it goes on 03/TNDN is for your accountant.',
    'citReturn.cap.baseZero': 'The base is 0 or below, so the cap is 0. Ask your accountant how Art. 16(3) applies.',
    'citReturn.cap.within': 'This year’s net interest expense is within the cap.',
    'citReturn.cap.exchangeLeftOut.one': 'Exchange differences Pacioli posted on payments, transfers and revaluations ({count} entry: {list}) are left out: they aren’t interest. One on a foreign-currency loan may count as interest: ask your accountant.',
    'citReturn.cap.exchangeLeftOut.other': 'Exchange differences Pacioli posted on payments, transfers and revaluations ({count} entries: {list}) are left out: they aren’t interest. One on a foreign-currency loan may count as interest: ask your accountant.',
    'citReturn.refused.formNotVerified': '{year} is before 2026: its return uses the earlier form, which Pacioli hasn’t checked, so there’s no 03/TNDN for it here.',
    'citReturn.chooseYear': 'Choose a year from {first}',
    'citReturn.ticked': 'Ticked: {codes}',
    'citReturn.tickedNone': 'Nothing ticked',
    'citReturn.refused.calendarYearOnly': 'This company’s fiscal year doesn’t start on 1 January: the 03/TNDN here reads calendar years only.',
    'citReturn.refused.tt132Year': '{year} is still on Circular 132 for a micro-enterprise: its fiscal year began before 1 July 2026. Pacioli doesn’t keep Circular 132’s statements, so there’s no 03/TNDN for {year} here. From the next year, it’s read from the company’s B02-DNSN.',
    'citReturn.refused.typeChanged': 'The company became a micro-enterprise during {year}, so that year’s books are partly on another circular. There’s no 03/TNDN for {year} here: its accountant prepares it.',
    'citReturn.refused.noTaxGroup': 'No tax group is set for all of {year}. Set the company’s tax group from 1 January {year} in Settings, and the return follows it.',
    'citReturn.refused.noTaxGroupByOwner': 'No tax group is set for all of {year}. The owner sets the company’s tax group from 1 January {year} in Settings, and the return follows it.',
    'citReturn.refused.taxGroupChanged': 'For part of {year} the company paid corporate income tax as a % of revenue (tax group 1 or 3), so 03/TNDN doesn’t cover the whole year. There’s no return for {year} here: its accountant prepares it.',
    'citReturn.refused.citOnRevenue': 'In its tax group the company pays corporate income tax as a % of revenue, not on taxable income, so 03/TNDN doesn’t apply. Which return it files isn’t known yet (a question for the accountant). Its tax on revenue is on the Tax on revenue page.',
    'citReturn.refused.foreignBooks': 'This company keeps its books in another currency. Its 03/TNDN needs its income statement in đồng (B02-DNSN), and Pacioli doesn’t work one out from books kept in another currency, so there’s no return here. Ask your accountant to prepare it from the books in đồng or the statements in VND.',
    'citQuarters.refused.tt132Year': '{year} is still on Circular 132 for a micro-enterprise: its fiscal year began before 1 July 2026. Pacioli doesn’t keep Circular 132’s statements, so there are no quarters for {year} here. From the next year, they’re read from the company’s own books.',
    'citQuarters.refused.typeChanged': 'The company became a micro-enterprise during {year}, so that year’s books are partly on another circular. There are no quarters for {year} here: its accountant works them out.',
    'citQuarters.refused.noTaxGroup': 'No tax group is set for all of {year}. Set the company’s tax group from 1 January {year} in Settings, and the quarters follow it.',
    'citQuarters.refused.noTaxGroupByOwner': 'No tax group is set for all of {year}. The owner sets the company’s tax group from 1 January {year} in Settings, and the quarters follow it.',
    'citQuarters.refused.taxGroupChanged': 'For part of {year} the company paid corporate income tax as a % of revenue (tax group 1 or 3), so these quarters wouldn’t cover the whole year. There are none for {year} here: its accountant works them out.',
    'citQuarters.refused.citOnRevenue': 'In its tax group the company pays corporate income tax as a % of revenue, not on taxable income, so there are no quarters on profit here. Its tax on revenue is on the Tax on revenue page.',
    'citQuarters.refused.foreignBooks': 'This company keeps its books in another currency. Its quarters need its figures in đồng, and Pacioli doesn’t work them out from books kept in another currency, so there are no quarters here. Ask your accountant to work them out from the books in đồng or the statements in VND.',
    'citReturn.refused.taxGroupLink': 'Set the tax group',
    'citReturn.refused.revenueTaxLink': 'Open Tax on revenue',
    'citReturn.refused.nextYearLink': 'Show {year}',
    'citReturn.line.A1': 'Accounting profit before CIT',
    'citReturn.line.B1': 'Increases to profit before tax (B1 = B2+B3+B4+B5+B6+B7)',
    'citReturn.line.B4': 'Expenses not deductible for taxable income',
    'citReturn.line.B8': 'Decreases to profit before tax (B8 = B9+B10+B11+B12)',
    'citReturn.line.B13': 'Total taxable income (B13 = A1 + B1 − B8)',
    'citReturn.line.B14': 'Taxable income from business',
    'citReturn.line.C1': 'Taxable income (C1 = B14)',
    'citReturn.line.C4': 'Assessable income (C4 = C1 − C2 − C3)',
    'citReturn.line.C6': 'Assessable income after the science and technology fund (C6 = C4 − C5 = C7 + C8)',
    'citReturn.line.C7': 'Assessable income at the general rate',
    'citReturn.line.C7a': 'General rate (%)',
    'citReturn.line.C8': 'Assessable income at another rate without incentives',
    'citReturn.line.C8a': 'Other rate without incentives (%)',
    'citReturn.line.C9': 'CIT from business at rates without incentives (C9 = C7 × C7a + C8 × C8a)',
    'citReturn.line.C17': 'CIT payable from business (C17 = C9 − C10 − C14 − C15 − C16)',
    'citReturn.line.E': 'CIT payable for the year (E = E1 + E2 + E5)',
    'citReturn.line.E1': 'CIT from business',
    'citReturn.line.G': 'CIT paid provisionally (G = G1 + G2 + G3 + G4 + G5)',
    'citReturn.line.G1': 'Overpaid the year before, carried over',
    'citReturn.line.G2': 'Paid provisionally in the year',
    'citReturn.line.H': 'Difference between the tax payable and the tax paid provisionally',
    'citReturn.line.H1': 'Difference for business (H1 = E1 + E5 − G2)',
    'citReturn.line.I': 'CIT still to pay by the filing deadline (I = E − G = I1 + I2)',
    'citReturn.line.I1': 'CIT still to pay for business (I1 = E1 + E5 − G1 − G2)',
    'vat.title': 'VAT invoice lists',
    'vat.kind.sales': 'Sales (bán ra)',
    'vat.kind.purchase': 'Purchases (mua vào)',
    'vat.emptySales': 'No sales invoices from {from} to {to}',
    'vat.emptyPurchase': 'No purchase invoices from {from} to {to}',
    'vat.accounts': 'VAT read from {accounts}',
    'vat.inCostAll': 'This company can’t deduct this VAT. It is in the cost.',
    'vat.inCostSome': 'This company can’t deduct {amount} of this VAT. It is in the cost.',
    'vat.inCostRow': 'in the cost',
    'vat.col.rate': 'Rate',
    'vat.col.invoices': 'Invoices',
    'vat.col.net': 'Net',
    'vat.col.vat': 'VAT',
    'vat.col.invoice': 'Invoice',
    'vat.col.number': 'Series / number',
    'vat.col.taxId': 'Tax code',
    'vat.return': 'credit note',
    // Task vp1 (issue 154): a line with no VAT template; the count over the
    // VAT invoice list and the GST register.
    'vat.rate.none': 'No VAT rate',
    'invoiceList.count.invoices.one': '{count} invoice',
    'invoiceList.count.invoices.other': '{count} invoices',
    'invoiceList.count.lines.one': '{count} line',
    'invoiceList.count.lines.other': '{count} lines',
    'activity.title': 'Agent activity',
    'activity.col.when': 'When',
    'activity.col.tool': 'Tool',
    'activity.col.agent': 'Agent',
    'activity.col.what': 'Touched',
    'activity.col.reason': 'Agent’s reason',
    'activity.status.completed': 'Done',
    'activity.status.failed': 'Failed',
    'activity.status.pending': 'In progress',
    'activity.more': 'Older actions',
    'activity.empty': 'No agent actions yet',
    'activity.emptyHelp':
      'Each change your agent makes to the books shows here, with its reason.',
    // #11: drafts made in the approval UI, self-approval, Settings.
    'filter.selfApproved': 'Self-approved',
    'new.journalEntry': 'New journal entry',
    'decision.selfBadge': 'Self-approved',
    'draft.title.journalEntry': 'New journal entry',
    'draft.intro':
      'You draft it here, and nothing posts until it is approved. If you approve your own draft, the decision records it as self-approved.',
    'draft.date': 'Date',
    'draft.remark': 'Remark',
    'draft.reference': 'Reference number (optional)',
    'draft.lines': 'Lines',
    'draft.col.account': 'Account',
    'draft.col.party': 'Party (receivable or payable lines)',
    'draft.col.debit': 'Debit',
    'draft.col.credit': 'Credit',
    'draft.line': 'Line {n}',
    'draft.addLine': 'Add a line',
    'draft.removeLine': 'Remove line {n}',
    'draft.totals': 'Total debit {debit} · total credit {credit}',
    'draft.difference': 'Difference {difference}',
    'draft.balanced': 'Balanced',
    'draft.save': 'Save draft',
    'draft.saving': 'Saving…',
    'draft.saved': 'Saved as draft {name}. Nothing has posted.',
    'draft.openDraft': 'Open the draft',
    'draft.fix': 'Fix the fields marked below.',
    'draft.refused': 'The server refused the draft: {message}',
    'draft.approvePost': 'Approve and post',
    'draft.confirm.title': 'Approve and post your own draft {name}?',
    'draft.confirm.own':
      'You drafted this entry. Approving it yourself is recorded as self-approved, with your name.',
    'draft.confirm.posts': 'What posts',
    'draft.confirm.files': 'Files signed with it',
    'draft.confirm.noFiles': 'No files: none is attached to this draft.',
    'draft.confirm.reason': 'Reason (required, stored with the decision)',
    'draft.confirm.send': 'Yes, approve and post',
    'draft.confirm.cancel': 'Go back',
    'draft.confirm.sending': 'Approving and posting…',
    'draft.issue.date': 'Give the date.',
    'draft.issue.twoLines': 'A journal entry needs at least two lines.',
    'draft.issue.account': 'Choose the account.',
    'draft.issue.amountFormat': 'A plain amount, e.g. 1500000 or 12.50.',
    'draft.issue.amountWhole': 'Whole amounts only in this currency.',
    'draft.issue.amountDecimals': 'At most {decimals} decimal places.',
    'draft.issue.oneSide': 'Debit or credit, not both.',
    'draft.issue.amount': 'Give a debit or a credit.',
    'draft.issue.balance':
      'Debits {debit} and credits {credit} differ by {difference}.',
    'decision.selfApproved':
      'Drafted and approved by {name} ({kind}, self-approved) at {at}',
    'new.salesInvoice': 'New sales invoice',
    'new.purchaseInvoice': 'New purchase invoice',
    'nav.settings': 'Settings',
    'draft.sales.title': 'New sales invoice',
    'draft.sales.party': 'Customer',
    'draft.sales.partyHelp': 'The customer’s name as it is in the books.',
    'draft.sales.rate': 'Unit price',
    'draft.sales.account': 'Receivable account (optional)',
    'draft.sales.accountHelp':
      'Leave it empty for the customer’s default. A customer with no default receivable account needs one here.',
    'draft.sales.another': 'New sales invoice',
    'draft.purchase.title': 'New purchase invoice',
    'draft.purchase.party': 'Supplier',
    'draft.purchase.partyHelp': 'The supplier’s name as it is in the books.',
    'draft.purchase.rate': 'Unit cost',
    'draft.purchase.account': 'Payable account (optional)',
    'draft.purchase.accountHelp':
      'Leave it empty for the supplier’s default. A supplier with no default payable account needs one here.',
    'draft.purchase.invoiceSeries':
      'VAT invoice series (ký hiệu, optional)',
    'draft.purchase.invoiceNumber':
      'VAT invoice number (số hóa đơn, optional)',
    'draft.purchase.vatInvoiceHelp':
      'From the seller’s VAT invoice, if there is one: the series with or without the template digit (1C26TAA or C26TAA), and the number. Pacioli records each VAT invoice once.',
    'draft.issue.vatInvoicePair':
      'Give the series and the number together.',
    'draft.issue.vatInvoiceInBooks':
      'This VAT invoice is already in the books as {document}.',
    'draft.purchase.another': 'New purchase invoice',
    'draft.items': 'Items',
    'draft.col.item': 'Item',
    'draft.col.quantity': 'Quantity',
    'draft.col.tax': 'Tax',
    'draft.col.description': 'Description (optional)',
    'draft.noTax': 'No tax',
    'draft.subtotal': 'Quantity × price, before tax: {amount}',
    'draft.taxByCore':
      'Tax and the totals are worked out when you save; you see them before you approve.',
    'draft.terms': 'Terms (optional)',
    'draft.supplierReference': 'Supplier’s bill number (optional)',
    'draft.supplierReferenceHelp':
      'The number as printed on the supplier’s bill. A repeat is flagged as a possible duplicate, never refused.',
    'draft.issue.party': 'Give the name.',
    'draft.issue.oneItem': 'An invoice needs at least one item.',
    'draft.issue.item': 'Give the item.',
    'draft.issue.quantity': 'A quantity above zero, e.g. 2 or 1.5.',
    'draft.issue.rate': 'Give the price.',
    'own.ask': 'Ask for approval',
    'own.request': 'Request',
    'own.postNow': 'Post it',
    'own.openApproval': 'Open the approval',
    'own.asked':
      'Asked for approval: {id} waits for an approver. Whoever drafted it posts it from its page once it is approved.',
    'own.secondOn':
      'This company requires a second approver: someone other than you approves your drafts. Ask for approval.',
    'own.postedSelf':
      'Approved by you (self-approved) and posted: {name}, approval {id}.',
    'own.posted': 'Approved and posted: {name}, approval {id}.',
    'own.postedHere': 'Posted: {name}.',
    'own.readyToPost':
      'Approved and drafted in the approval UI: post it from here.',
    'own.draftedInUi': 'drafted in the UI',
    'own.draftedBy': 'Drafted in the approval UI by {name}',
    'own.reasonLabel': 'Reason given',
    'own.requestAgainText':
      "Drafted here and approved with an earlier approver key: it doesn't post as it stands. Ask for approval again, then approve the new request.",
    'own.requestAgain': 'Ask for approval again',
    'own.twoMakers':
      'Both of them made this batch.',
    'own.askedAgainFor': 'Asked again by {by} at {at}, for {drafter}’s draft.',
    'own.askedAgainBy': 'Asked again by {by} at {at}.',
    'own.earlierKey': '{id} was approved with an earlier approver key.',
    'own.earlierInvalid':
      '{id} was approved, but its signature doesn’t verify under today’s key.',
    'own.requestedAgain': 'Asked for approval again:',
    'own.requestFailed': 'Not asked for approval: {message}',
    'own.failed': 'Not approved or posted: {message}',
    'own.note.self':
      'You drafted this. Approving it yourself is recorded as self-approved, with your name.',
    'own.note.second':
      'You drafted this, and this company requires a second approver: someone else must approve it. Your approval would be refused.',
    'own.note.cashiersSecond':
      'You counted or asked for this closing, and this company requires a second approver: someone else must approve it. Your approval would be refused.',
    'own.note.cashiersSelf':
      'You counted or asked for this closing. Approving it yourself is recorded as self-approved, with your name.',
    'own.note.cashiersWayOut':
      'If there is no other approver, reject this batch. Then {name} signs in at the till and asks for approval again on the session’s page, and you can approve that one.',
    'own.note.countedWayOut':
      'If there is no other approver, the owner can add one under Sign-ins, or turn “Require a second approver” off in Settings. This batch can then be approved.',
    'own.note.twoWayOut':
      'If only the two of you can approve, reject this batch. Then {name} asks for approval again on the session’s page, and {second} can approve that one.',
    'own.note.delegate':
      'A Delegate cannot approve a draft its own principal made ({name}). A Human, or another approver, decides it.',
    'own.refused.selfApproval':
      'A Delegate cannot approve a draft the same principal made. A Human, or another approver, must decide it. Nothing was decided.',
    'own.refused.secondApprover':
      'This company requires a second approver: you can’t approve what you drafted, or what the agent drafted for you. Nothing was approved or posted.',
    'own.refused.agentsRequest':
      'An agent asked for this approval, so the agent posts it. The approval UI posts only drafts a person made here. Nothing was posted.',
    'own.refused.pending': 'It is not approved yet. Nothing was posted.',
    'own.refused.rejected': 'It was rejected. Nothing was posted.',
    'own.refused.stale':
      'The draft changed after it was approved. Ask for approval again. Nothing was posted.',
    'own.refused.invalid':
      'The approval’s signature does not verify. Nothing was posted; tell whoever runs this server.',
    // #95 (ui r138): named approvers and viewers, their sign-ins and refusals.
    'signin.person.approver':
      'This is a named approver’s sign-in: you decide, post and draft under the name the owner gave it. No name to type.',
    'signin.person.viewer':
      'This is a viewer’s sign-in: you read the books under the name the owner gave it. No name to type.',
    'viewer.banner':
      'Signed in as {name}, viewer: you can read the books, not change them.',
    'app.role.viewer': 'Viewer',
    'app.role.namedApprover': 'Approver (own sign-in)',
    'credentials.refused.viewerNotAllowed':
      'A viewer sign-in only reads the books: statements, ledgers, budgets and the approvals list. Deciding, posting, drafting and settings need an approver.',
    'credentials.refused.ownerOnly':
      'Only the owner (the company’s approver key) does this: making or revoking sign-ins, settings, the period lock, companies, the agent key and cashiers. Your approver sign-in decides, posts and drafts.',
    'credentials.refused.readNotRecorded':
      'This read could not be recorded, so it was not answered: every read by a viewer or a named approver is recorded. Try again; if it keeps failing, tell the owner.',
    'credentials.refused.nameMismatch':
      'The owner’s approver key decides as {name} (as the owner set it), not as {given}. Decide as {name}, or as a Delegate; another person decides with their own approver sign-in. Nothing was decided.',
    'credentials.refused.viewerTokenInvalid':
      'This viewer sign-in was revoked or isn’t known: ask the owner for a new one.',
    'credentials.refused.approverTokenInvalid':
      'This approver sign-in was revoked or isn’t known: ask the owner for a new one.',
    'decision.credential.owner': 'Decided with the owner’s approver key.',
    'decision.credential.person':
      'Decided with their own approver sign-in, {id}.',
    'decision.credential.named':
      'Decided with {name}’s own approver sign-in, {id}.',
    'decision.credential.revoked': '(sign-in revoked {date})',
    'lapsed.revokedTitle':
      'This approval cannot post: the sign-in that approved it was revoked.',
    'lapsed.revokedBatchTitle':
      'This batch cannot post: the sign-in that approved it was revoked.',
    'lapsed.revokedRecord': 'Recorded:',
    'lapsed.revoked':
      '{document} was approved with a named approver’s sign-in that was revoked before it posted ({at}). It posts nothing. Ask for it again: another approver decides the new request.',
    'settings.signIns.title': 'Sign-ins for other people',
    'settings.signIns.intro':
      'Named approvers decide, post and draft under their own name; viewers read the books. Make or revoke a sign-in, and see what each one read.',
    'settings.signIns.open': 'Open sign-ins',
    'credentials.title': 'Sign-ins',
    'credentials.intro':
      'People with a sign-in of their own. A named approver decides, posts and drafts under their own name; a viewer reads the books and changes nothing. Only you, the owner, make and revoke them.',
    'credentials.reasonRequired': 'Say why.',
    'credentials.owner.title': 'Your name as the owner',
    'credentials.owner.intro':
      'The approver key decides as a Human under this name. Once it’s set, a decision with the key under another name is refused; a Delegate decides under its own id.',
    'credentials.owner.is': 'The approver key decides as {name}.',
    'credentials.owner.unset':
      'Not set: the approver key decides under the name typed at sign-in.',
    'credentials.owner.name': 'Full name',
    'credentials.owner.saved': 'The approver key now decides as {name}.',
    'credentials.make.title': 'Make a sign-in',
    'credentials.make.kind': 'What the person does',
    'credentials.kind.approver': 'Approver',
    'credentials.kind.viewer': 'Viewer',
    'credentials.kindHelp.approver':
      'Decides, posts and drafts, under their own name. Not settings, sign-ins, companies, cashiers or the agent key. What they read is recorded.',
    'credentials.kindHelp.viewer':
      'Reads the statements, ledgers, budgets and the approvals list, and changes nothing. What they read is recorded.',
    'credentials.make.name': 'Full name',
    'credentials.make.nameHelp':
      'The person the sign-in is for: their decisions and reads are recorded under this name.',
    'credentials.make.nameRequired': 'Enter the person’s full name.',
    'credentials.make.nameBad': 'Use 1 to 140 characters, on one line.',
    'credentials.make.send.approver': 'Make the approver sign-in',
    'credentials.make.send.viewer': 'Make the viewer sign-in',
    'credentials.made.title.approver': '{name}’s approver sign-in',
    'credentials.made.title.viewer': '{name}’s viewer sign-in',
    'credentials.made.once':
      'This is shown once. It can’t be shown again: if it’s lost, revoke it and make a new one.',
    'credentials.made.token': 'The sign-in',
    'credentials.made.tokenHelp.approver':
      'Give it to the person, never to an agent. Anyone with it decides under their name.',
    'credentials.made.tokenHelp.viewer':
      'Give it to the person. Anyone with it reads the books under their name.',
    'credentials.made.added.approver': '{name} can now sign in as an approver.',
    'credentials.made.added.viewer': '{name} can now sign in as a viewer.',
    'credentials.agentNow':
      'From now on your agent needs this company’s agent key on this computer too: a person signs in here with their own sign-in. Without the key, its calls are refused.',
    'credentials.list': 'Who has a sign-in',
    'credentials.group.you': 'You and your agent',
    'credentials.none': 'No named approvers or viewers yet.',
    'credentials.col.name': 'Name',
    'credentials.col.kind': 'Kind',
    'credentials.col.made': 'Made',
    'credentials.col.state': 'State',
    'credentials.madeBy': '{at}, by {by}',
    'credentials.active': 'Active',
    'credentials.revokedAt': 'Revoked {at} by {by}: {reason}',
    'credentials.revoke': 'Revoke',
    'credentials.revokeTitle': 'Revoke {name}’s sign-in?',
    'credentials.revokeWhat.approver':
      'From their next step it’s refused. Requests they approved that haven’t posted lapse: each needs a new decision. Their decisions stay as recorded. This can’t be undone.',
    'credentials.revokeWhat.viewer':
      'From their next step it’s refused. What they read stays recorded. This can’t be undone.',
    'credentials.revoked': '{name}’s sign-in is revoked.',
    'credentials.lapsed':
      'These requests need a new decision: {name} approved them, and they hadn’t posted.',
    'credentials.reads.open': 'Reads',
    'credentials.reads.title': 'What {name} read',
    'credentials.reads.intro':
      'Newest first, 100 at a time. Each read was recorded before it was answered.',
    'credentials.reads.total.one': '{count} read recorded',
    'credentials.reads.total.other': '{count} reads recorded',
    'credentials.reads.none': 'Nothing read yet.',
    'credentials.reads.col.at': 'When',
    'credentials.reads.col.what': 'What',
    'credentials.reads.newer': 'Newer',
    'credentials.reads.older': 'Older',
    'credentials.reads.page': 'Page {page} of {pages}',
    'credentials.reads.close': 'Close',
    // #95 P2 (core-dev 0cd70773): whom the agent drafts for.
    'approval.draftedFor.owner':
      'Drafted by the agent for the owner (as the owner set it).',
    'approval.draftedFor.person':
      'Drafted by the agent for {id} (as the owner set it).',
    'approval.draftedFor.unknown':
      'Drafted by the agent; Pacioli doesn’t know for whom.',
    // #95 r139: Product/UX's look at r138.
    'approval.draftedFor.named':
      'Drafted by the agent for {name} ({id}), as the owner set it.',
    'credentials.read.approvals':
      'Approvals list',
    'credentials.read.approval':
      'Approval {id}',
    'credentials.read.batch':
      'Batch {id}',
    'credentials.read.ledger':
      'Ledger of {account}',
    'credentials.read.sources':
      'Source files of {doc}',
    'credentials.read.sourceFile':
      'A source file',
    'credentials.read.statement':
      'A party statement (PDF)',
    'credentials.read.accounts':
      'Chart of accounts',
    'credentials.read.session':
      'Signed in',
    'credentials.read.whoami':
      'Checked who’s signed in',
    'credentials.read.company':
      'The company’s details',
    'credentials.read.counts':
      'The count of waiting requests',
    'credentials.read.times':
      '×{count}',
    'credentials.reads.hidden.one':
      '{count} of the app’s own reads hidden (signing in, the company’s details, the menu’s count).',
    'credentials.reads.hidden.other':
      '{count} of the app’s own reads hidden (signing in, the company’s details, the menu’s count).',
    'credentials.reads.showAll':
      'Show all',
    'credentials.reads.hideBackground':
      'Hide the app’s own reads',
    'credentials.revokeLapses.one':
      'If you revoke it, {count} request {name} approved lapses before it posts: {ids}.',
    'credentials.revokeLapses.other':
      'If you revoke it, {count} requests {name} approved lapse before they post: {ids}.',
    'credentials.revokeLapsesNone':
      'Nothing {name} approved is waiting to post: nothing lapses.',
    'credentials.revokeLapsesLookup':
      'Looked up on this page in the approvals list. When you revoke, the server decides what lapses and says so.',
    'sources.viewer':
      'Source files aren’t shown to a viewer.',
    'route.blocked.owner':
      'That page is for the owner.',
    'route.blocked.viewer':
      'That page isn’t for a viewer: a viewer reads the books.',
    'inbox.tab.waitingAll':
      'Waiting',
    'inbox.tab.waitingAllCount':
      'Waiting ({count})',
    'till.ownerRunHelpNamed':
      'This till can approve and post as well as sell. Anyone at this screen acts as {name}: sign out before leaving it.',
    'credentials.draftsFor.title': 'Whom your agent drafts for',
    'credentials.draftsFor.intro':
      'Your agent’s key is the company’s, not a person’s. Say whose work it drafts: that person approving an agent’s request is then approving their own work, which is refused when a second approver is required. This is your statement; Pacioli can’t check it.',
    'credentials.draftsFor.warn':
      'A second approver is required, but you haven’t said whom your agent drafts for. Until you do, a person can approve what they had the agent draft.',
    'credentials.draftsFor.is': 'Your agent drafts for {who}.',
    'credentials.draftsFor.unset':
      'Not said: Pacioli doesn’t know whom your agent drafts for.',
    'credentials.draftsFor.revoked':
      'That sign-in was revoked {at}: choose again.',
    'credentials.draftsFor.owner': 'You (the owner)',
    'credentials.draftsFor.ownerInline': 'you, the owner',
    'credentials.draftsFor.none': 'Not said',
    'credentials.draftsFor.change': 'Change',
    'credentials.draftsFor.save': 'Save',
    'credentials.draftsFor.saved': 'Your agent now drafts for {who}.',
    'credentials.draftsFor.cleared':
      'Not said any more: Pacioli doesn’t know whom your agent drafts for.',
    'settings.title': 'Settings',
    // Issue 247 (task st247): Settings' tabs, This device and Active company.
    'settings.tab.device': 'This device',
    'settings.tab.company': 'Active company',
    'settings.tab.label': 'Settings for',
    'settings.intro.owner':
      'Choose what works on this device, or manage your active company.',
    'settings.intro.device': 'Choose what works on this device.',
    'settings.focusMissed':
      'The setting that link points to isn’t shown for this company. Here are its settings.',
    'settings.jump.label': 'Jump to section',
    'settings.jump.choose': 'Choose a section',
    'settings.device.intro':
      'These choices apply here right away. They don’t change the company’s records.',
    'settings.device.look': 'Appearance and language',
    'settings.device.theme.help':
      'Like this device follows the device’s own light or dark setting.',
    'settings.device.sidebar': 'Sidebar',
    'settings.device.sidebar.help':
      'Whether the sidebar is open on a wide screen. On a small screen, Menu is always there.',
    'settings.device.sidebar.shown': 'Shown',
    'settings.device.sidebar.hidden': 'Hidden',
    'settings.device.saved': 'Saved on this device',
    'settings.device.name.label': 'Remembered owner sign-in name',
    'settings.device.name.help':
      'Filled in for you when the owner signs in here. It doesn’t change who is signed in now.',
    'settings.device.name.none': 'No name remembered',
    'settings.device.name.save': 'Save name',
    'settings.device.name.forget': 'Forget',
    'settings.device.name.saved': 'Name saved on this device.',
    'settings.device.name.forgotten': 'This device no longer remembers a name.',
    'settings.device.name.empty': 'Type a name to remember, or press Forget.',
    'settings.device.name.notKept':
      'This device couldn’t store that, so it isn’t remembered here.',
    'settings.device.notices.label': 'Hidden currency notices',
    'settings.device.notices.none': 'No notices hidden on this device.',
    'settings.device.notices.reset': 'Show notices again',
    'settings.device.notices.cleared':
      'Hidden notices will show again where they apply.',
    'settings.device.notices.notCleared':
      'This device couldn’t clear them. Try again, or reload the page.',
    'settings.device.app': 'App',
    'settings.device.version': 'Version {version}',
    'settings.device.versionUnknown': 'Version not known',
    'settings.device.upToDate': 'Up to date',
    'settings.device.newer': 'A newer build is ready.',
    'settings.device.reload': 'Reload to update',
    'settings.device.storage.title':
      'This device may not remember your choices',
    'settings.device.storage.text':
      'Its storage can’t be used right now (a private window, or blocked). Your choices apply on this page until you leave or reload it.',
    'settings.device.reloadAsk.title': 'Reload with a change not saved?',
    'settings.device.reloadAsk.text':
      'A change in Active company isn’t saved yet. Reloading drops it.',
    'settings.device.reloadAsk.back': 'Go back to the change',
    'settings.device.reloadAsk.anyway': 'Reload anyway',
    'settings.device.notices.count.one':
      '{count} currency notice is hidden for your sign-in on this device.',
    'settings.device.notices.count.other':
      '{count} currency notices are hidden for your sign-in on this device.',
    'settings.on': 'On',
    'settings.off': 'Off',
    'settings.second.title': 'Require a second approver',
    'settings.second.what':
      'When it is on, nobody approves a draft they made in the approval UI: someone else must. Drafts an agent makes are not affected; they always need an approver.',
    'settings.second.state': 'Now: {state}',
    'settings.second.switch': 'Ask a second person to approve',
    'settings.reason': 'Reason (required, stored with the change)',
    'settings.reasonHelp': 'Recorded as an approver action by {name} (Human).',
    'settings.changed':
      'Require a second approver is now {state} (recorded as {id}).',
    'settings.unchanged': 'Nothing changed: the setting was already that way.',
    'settings.refused': 'Not changed: {message}',
    'settings.confirm.on': 'Turn on Require a second approver?',
    'settings.confirm.off': 'Turn off Require a second approver?',
    'settings.confirm.onWhat':
      'From now on nobody can approve their own draft, and a self-approval given earlier that is not posted yet will not post.',
    'settings.confirm.offWhat':
      'A person may then approve a draft they made in the UI; each such decision is recorded as self-approved.',
    'settings.confirm.send': 'Yes, change it',
    'settings.log.title': 'Approver actions',
    'settings.log.empty': 'No changes yet.',
    'settings.log.keyReplaced': 'Approver key replaced: {from} → {to}',
    'settings.log.keyReplacedReason':
      'Pacioli started with a different approver key. Approvals decided with the earlier key post nothing until they are asked for again and approved.',
    'settings.log.id': 'Id',
    'settings.log.at': 'When',
    'settings.log.who': 'Who',
    'settings.log.reason': 'Reason',
    'settings.log.change': 'Change',
    // #35 in #11's steps: a closed period, a batch post that stopped.
    'own.refused.periodLocked':
      'The books are closed until {lockDate}, that day included; this is dated {date}. It cannot be approved or posted unless an approver reopens the period. Nothing was approved or posted.',
    'own.refused.periodLockedPlain':
      'This is dated in a closed period. It cannot be approved or posted unless an approver reopens the period. Nothing was approved or posted.',
    'own.batchStopped':
      'Not all posted. Documents posted: {posted}. Stopped at {doc}: {reason}',
    // v0.3 (r14): month end (#35), quotes (#12), prices and units (#14, #17).
    'nav.monthEnd': 'Month end',
    'nav.quotes': 'Quotes',
    'nav.prices': 'Prices & units',
    // Task hm6 (G3 area 6): Home on its template.
    'home.intro': '{country} · {currency} · fiscal year {from} to {to}',
    'home.approval.oneTitle': '1 approval waiting',
    'home.approval.oneDetail': '{what} for {who}, asked {when}.',
    'home.approval.oneDetailNoParty': '{what}, asked {when}.',
    'home.approval.oldestDetail': 'Oldest: {what} for {who}, asked {when}.',
    'home.approval.oldestDetailNoParty': 'Oldest: {what}, asked {when}.',
    'home.approval.review': 'Review it',
    'home.approval.reviewAll': 'Review them',
    'home.approval.waitedToday': 'Today',
    'home.approval.writtenOff':
      '{settled} is settled, of which {writtenOff} is written off.',
    'home.approval.oldestUnit': 'the oldest has waited',
    'home.approval.askedUnit': 'the oldest was asked',
    'home.approval.failed':
      'Pacioli couldn’t read what waits for your approval. Nothing was changed.',
    'home.approval.documents.one': 'document',
    'home.approval.documents.other': 'documents',
    'home.approval.waited.one': '{count} day',
    'home.approval.waited.other': '{count} days',
    'home.approval.changedAtLeast':
      'At least {count} of them changed since the request.',
    'home.approval.changed.one': '{count} of them changed since the request.',
    'home.approval.changed.other': '{count} of them changed since the request.',
    'home.close.title': 'Close {month}',
    'home.close.ready': '{month} is ready to close',
    'home.close.open': 'Still open: {what}.',
    'home.close.readyDetail':
      'Nothing is open: no drafts, approvals or bank lines left.',
    'home.close.behind': '{month} ended over a month ago.',
    'home.close.action': 'Open month end',
    'home.close.item.trialBalance': 'the trial balance doesn’t balance',
    'home.close.item.trialBalance.owner': 'the books don’t add up',
    'home.close.unit.one': 'open item',
    'home.close.unit.other': 'open items',
    'home.close.item.drafts.one': '{count} draft not posted',
    'home.close.item.drafts.other': '{count} drafts not posted',
    'home.close.item.approvals.one': '{count} approval not decided',
    'home.close.item.approvals.other': '{count} approvals not decided',
    'home.close.item.bank.one': '{count} bank line not matched',
    'home.close.item.bank.other': '{count} bank lines not matched',
    'home.return.today': 'Due today.',
    'home.return.unit': 'due',
    'home.return.action': 'Open the return',
    'home.return.inDays.one': 'In {count} day.',
    'home.return.inDays.other': 'In {count} days.',
    'home.threshold.title': 'The e-invoice threshold',
    'home.threshold.ofUnit': 'of 1 billion đồng',
    'home.threshold.crossedUnit': 'went over',
    'home.overdue.action': 'See who owes',
    'home.overdue.title.one': '{count} customer overdue',
    'home.overdue.title.other': '{count} customers overdue',
    'home.overdue.oldest.one': 'Oldest: {invoice}, {count} day overdue.',
    'home.overdue.oldest.other': 'Oldest: {invoice}, {count} days overdue.',
    'home.agent.title': 'Connect your agent',
    'home.agent.detail':
      'It records sales, bills and bank lines. Nothing is posted until you approve it.',
    'home.agent.action': 'Connect it',
    'home.uncheckedLine': 'Pacioli couldn’t check {what}.',
    'home.unchecked.close': 'month end',
    'home.unchecked.overdue': 'overdue invoices',
    'home.unchecked.household': 'the household’s returns',
    'home.band.closed': 'Books closed',
    'home.band.to': 'To {date}',
    'home.band.notYet': 'Not yet',
    'home.band.stillOpen': '{month} still open',
    'home.band.upToDate': 'Up to date',
    'home.band.booksStart': 'The books start {date}',
    'home.band.bank': 'Bank reconciled',
    'home.band.bankLink': 'Bank',
    'home.band.noStatement': 'No bank statement yet',
    'home.band.differs': '{account}: the statement and the books differ',
    'home.band.differsMany.one':
      '{count} account: the statement and the books differ',
    'home.band.differsMany.other':
      '{count} accounts: the statement and the books differ',
    'home.band.linesOpen.one': '{count} bank line to match',
    'home.band.linesOpen.other': '{count} bank lines to match',
    'home.band.accounts.one': '{count} account',
    'home.band.accounts.other': '{count} accounts',
    'home.band.return': 'Next return',
    'home.band.due': 'Due {date}',
    'home.band.agent': 'Your agent',
    'home.band.lastRecorded': 'Last recorded {when}',
    'home.band.notConnected': 'Not connected',
    'home.band.nothingYet': 'Nothing recorded yet',
    'home.band.connectAbove': 'Connect it under Needs you',
    'home.band.activity': 'Agent activity',
    'home.year.title': 'Year so far',
    'home.year.income': 'Income',
    'home.year.expense': 'Expenses',
    'home.year.net': 'Net profit',
    'home.year.cash': 'Cash in bank',
    'home.year.thisMonth': 'This month:',
    'home.year.openBook': 'Open {book}',
    'home.year.booksDiffer': 'A book’s total can differ from these figures: its form leaves some income or expenses out.',
    'home.year.noExpenseBook': 'You keep no book of expenses, so there is none to open for expenses and net profit.',
    'home.year.openPl': 'See what’s in these figures in Profit and loss',
    'home.year.toDate': 'Year to date',
    'home.year.noLoss': 'No month with a loss',
    'home.year.lossMonths.one': '{count} month with a loss',
    'home.year.lossMonths.other': '{count} months with a loss',
    'home.year.cashNote.one': 'In the books today, {count} account',
    'home.year.cashNote.other': 'In the books today, {count} accounts',
    'home.monthEnd': 'Month end',
    'docPage.fromQuote': 'Made from quote',
    'settings.log.more': 'Show older',
    'close.title': 'Month end',
    'close.intro':
      'Check what is still open in a period, then close the books up to its last day. Nothing dated on or before the closing date can be posted or cancelled until an approver reopens it.',
    'close.lockedTo': 'The books are closed up to {date}, that day included.',
    'close.notLocked': 'The books are not closed for any period yet.',
    'close.lastChange': 'Last change by {who} at {at}: {reason}',
    'close.controlFindings': 'Open control findings: {count} ({kinds}). They don’t stop the close.',
    'close.controlFindingsLink': 'Review them',
    'close.check.title': 'Before closing: what is still open',
    'close.ready':
      'Ready to close {from} – {to}: nothing open, and the trial balance balances.',
    'close.ready.owner': 'Ready to close {from} – {to}: nothing open, and the books add up.',
    // Issue 312: ready, but goods have a wrong amount: never an all clear.
    'close.readyReview':
      'Closing checks passed for {from} – {to}: nothing open, and the trial balance balances. Review the notice below before closing.',
    'close.readyReview.owner':
      'Closing checks passed for {from} – {to}: nothing open. Read the notice below before you close.',
    'close.notReady': 'Not ready to close {from} – {to}. Open: {count}.',
    // v121 (issue 124): what the period's statements leave out, apart from ready.
    'close.leftOut.higher':
      "{form} leaves out {account}, {amount} in this period, so its profit is {amount} higher than the books' income less expenses, and won't agree with the equity on {position}. Allocate or close {account} before relying on the profit.",
    'close.leftOut.lower':
      "{form} leaves out {account}, {amount} in this period, so its profit is {amount} lower than the books' income less expenses, and won't agree with the equity on {position}. Allocate or close {account} before relying on the profit.",
    'close.leftOut.position':
      "{form} leaves out {account}, a balance of {amount} at {date}, so its totals don't include it. Clear or transfer it before relying on the statement.",
    'close.openingStock.twice':
      'Opening stock worth {amount} is counted twice: it’s in the opening balances and was also received item by item. Ask your agent to draft the entry that takes it out.',
    'close.openingStock.changed':
      'The opening stock has changed since {entries} took it out, so stock in the books doesn’t match the items. Ask your agent to undo {entries} and draft it again.',
    'close.openingStock.first':
      'This has to be put right before the books are closed for {date}.',
    'close.openingStock.reopen':
      '{date} is already closed (the books are closed up to {lock}), so reopen the books first.',
    'close.openingStock.waiting':
      'Opening stock worth {amount} is counted twice until {entries} posts. It’s waiting for approval or posting.',
    'close.leftOut.unread': '{form} could not be read for this period: {message}',
    'close.item.drafts': 'Drafts not posted: {count}',
    'close.item.drafts.ok': 'No drafts left unposted.',
    'close.item.approvals': 'Approvals still open: {count}',
    'close.item.approvals.ok': 'No approvals still open.',
    'close.item.bank': 'Bank statement lines not reconciled: {count}',
    'close.item.bank.ok': 'Every bank statement line is reconciled.',
    'close.item.trialBalance': 'The trial balance does not balance.',
    'close.item.trialBalance.owner': 'The books don’t add up. Show this to your accountant.',
    'close.item.trialBalance.ok': 'The trial balance balances.',
    'close.item.trialBalance.ok.owner': 'The books add up.',
    'close.item.yearStart': 'Last year’s result isn’t right on account 4211.',
    'close.item.yearStart.owner': 'Last year’s profit isn’t carried over right.',
    'close.item.unnamed': 'Something else isn’t right. Ask your agent to check this month and tell you why.',
    'close.yearStart.title': 'Last year’s result isn’t right on account 4211 (undistributed profit of earlier years)',
    'close.yearStart.askTitle': 'Entries between accounts 4212 and 4211 to ask your accountant about',
    'close.yearStart.loss': 'a loss of {amount}',
    'close.yearStart.moved': 'At the start of the year on {date}, {entries} moved {moved} from 4212 to 4211.',
    'close.yearStart.own': 'This also evened out another year’s start; for this year’s start alone, {own} was moved.',
    'close.yearStart.right': 'The right amount is {right}.',
    'close.yearStart.missing': 'At the start of the year on {date}, last year’s result, {right}, wasn’t moved from 4212 to 4211.',
    'close.yearStart.back': '{amount} has to go back to 4212.',
    'close.yearStart.more': '{amount} still has to go to 4211.',
    'close.yearStart.sinceEntry': 'It was set right after this period by {entries}, so there is nothing to correct in the books. Only the split between 4211 and 4212 was wrong, not the profit. If you have handed in a balance sheet for this period, ask your accountant.',
    'close.yearStart.sinceLater': 'The start of a later year has set it right: leave the entries as they are. Only the split between 4211 and 4212 was wrong, not the profit. If you have handed in a balance sheet for this period, ask your accountant.',
    'close.yearStart.ask': 'Between 4212 and 4211, an amount was moved by {entries} in the year from {date}. Pacioli can’t tell whether that is last year’s result. Ask your accountant.',
    'close.yearStart.byMoved': 'After this period, {entries} moved {amount} from 4212 to 4211.',
    'close.yearStart.moreLoss': 'A loss of {amount} still has to go to 4211.',
    'close.yearStart.backLoss': 'A loss of {amount} has to go back to 4212.',
    'close.yearStart.filed': 'If the financial statements of the year that starts on {dates} are filed already, ask your accountant first: the correction may belong in the year the error is found.',
    'close.yearStart.do': 'Otherwise ask your agent to draft the year start of {dates}. It moves only what is missing or too much. Then approve it.',
    'close.yearStart.locked': 'The books are closed to {lock}: they have to be reopened first.',
    'home.close.item.yearStart': 'last year’s result isn’t right on 4211',
    'home.close.item.yearStart.owner': 'last year’s profit isn’t carried over right',
    'home.close.item.unnamed': 'something to check with your agent',
    'home.close.review': '{month}: closing checks passed',
    'home.close.reviewDetail': 'Nothing is open. Read the notice on Month end before you close.',
    'close.needsReview': 'Needs review before closing {from} – {to}. To review: {count}.',
    'close.reviewSince': 'Review it',
    'close.item.yearStartSince': 'Last year’s result wasn’t right on account 4211. It was corrected later.',
    'close.item.yearStartSince.owner': 'Last year’s profit wasn’t carried over right. It was corrected later.',
    'close.yearStart.sinceTitle': 'Last year’s result wasn’t right on account 4211 (undistributed profit of earlier years) in this period. It was corrected later.',
    'close.yearStart.mayClose': 'If you have checked this period’s figures, you can choose “{action}”.',
    'close.confirm.since': 'Last year’s result wasn’t right on account 4211 in this period. It was corrected later, so nothing stays open.',
    'home.close.unitReview': 'item to review',
    'home.close.toReview': 'To review: {what}.',
    'home.close.item.yearStartSince': 'last year’s result on 4211, corrected later',
    'home.close.item.yearStartSince.owner': 'last year’s profit, corrected later',
    'close.drafts': 'Drafts dated in the period: {count}',
    'close.approvals': 'Approvals still open for the period: {count}',
    'close.batchInPeriod': 'documents in the period: {count}',
    'close.bank': 'Bank statement lines not reconciled: {count}',
    'close.col.document': 'Document',
    'close.col.description': 'Description',
    'close.openBank': 'Open the bank page',
    'close.tbBalanced': 'The trial balance for the period balances.',
    'close.tbNotBalanced': 'The trial balance for the period does not balance.',
    'close.tbNotBalanced.owner': 'The books for the period don’t add up.',
    'close.openTb': 'Open the trial balance',
    'close.tbSplit': 'Debit balances at the start {opening}, debits in the period {period}, debit balances at the end {closing}.',
    'close.tbOpeningIncludes': 'As on the trial balance, the start includes the opening entry the books start with:',
    // Issue 186: balances in another currency at no revaluation's rate.
    'close.equityOut': "Capital counted outside equity at the period's end: {count}",
    'close.equityOutLink': 'See it on the Balance Sheet',
    'lateBills.title': 'Bills with a part in the wrong year’s costs: {count}. It stops nothing here, but correct it before a return for either year is filed.',
    'close.openAfterReturns.title':
      'Receipts with goods sent back to the supplier, and an amount left on goods received, not yet invoiced: {count}. It stops nothing here.',
    'close.openAfterReturns.why':
      'These receipts have the same goods at several prices, or some of them for free, and some went back. Everything is billed or sent back, and the debit notes are in. The amount below won’t clear by itself.',
    'close.openAfterReturns.more':
      '{receipt} ({party}), {items}: the goods you kept, sold or used cost too little by {amount}.',
    'close.openAfterReturns.less':
      '{receipt} ({party}), {items}: the goods you kept, sold or used cost too much by {amount}.',
    'close.openAfterReturns.ask':
      'Ask your accountant for one journal entry for each receipt, and show them the details below. If there is an entry already, have it checked before another one is made.',
    'close.openAfterReturns.details': 'Details for your accountant',
    'close.openAfterReturns.debitCost':
      '{receipt}: debit {cost}, credit {account}, {amount}.',
    'close.openAfterReturns.creditCost':
      '{receipt}: debit {account}, credit {cost}, {amount}.',
    'close.openAfterReturns.rule':
      'Date the entry in a period that is still open, and put the receipt’s number in its remark. Only entries with that number, or a bill’s or debit note’s, count here, and only from their date on. If the right entry is in already, but without a number or with a later date, don’t make it again: the receipt can stay listed, but nothing is left to do.',
    'close.openAfterReturns.stock':
      'If some of these goods are still in stock or were used, your accountant then shares the amount. Goods in stock go out and in again on one day, in at their right value, with {cost} as the other account, not {account}. For goods used, it goes to the account they were used on.',
    'close.heldVat.title': 'Invoices whose payments moved the wrong amount of held VAT: {count}. It stops nothing here.',
    'close.heldVat.row': '{invoice}: its payments and entries moved {moved} of VAT from {held} to {account}, but {right} is right. The entry, if one is needed: {amount}, debit {debit}, credit {credit}.',
    'close.heldVat.first': 'If an entry was made for this already without a link to the invoice, cancel that entry first. If its month is locked, your accountant reverses it with a new entry, also without a link.',
    'close.heldVat.again': 'Then cancel the invoice’s last payment, or the entry that settled it, and enter it again with the same date and amount.',
    'close.heldVat.entry': 'If the month is locked, the year’s financial statements are filed or the payment is matched to the bank, your accountant makes the entry named above instead, an entry of its own that is linked to the invoice. Without the link, the VAT return can count it wrongly.',
    'wrongAmounts.title': "Goods whose bill has VAT or a discount in the wrong place in the books, or that Pacioli can't check: {count}. It stops nothing here.",
    'close.noSchedule': 'Accounts with a balance paid or received in advance and no schedule: {count}. You can still close the month.',
    'close.noScheduleLink': 'See the accounts',
    'close.rates.title': 'Balances in another currency to check: {count}',
    'close.rates.see': 'See them',
    'close.rates.help': 'No revaluation dated {date} was found for these, or they changed after it. If an exchange rate hasn’t changed, there’s nothing to do. Otherwise, ask your agent to revalue them.',
    'close.rates.owes': '{amount} owed',
    'close.rates.locked': 'The books are closed up to {lock}, so nothing dated {date} can be posted now.',
    'close.rates.helpLocked': 'No revaluation dated {date} was found for these, or they changed after it. If an exchange rate hasn’t changed, there’s nothing to do. Otherwise, reopen the books to a date before {date}, at the bottom of this page, then ask your agent to revalue them.',
    'close.rates.helpAskOwner': 'No revaluation dated {date} was found for these, or they changed after it. If an exchange rate hasn’t changed, there’s nothing to do. Otherwise, ask the owner to reopen the books to a date before {date}, then ask your agent to revalue them.',
    'close.rates.ownerCanClose': 'The owner can still close the period.',
    'close.rates.closingAgain': 'The year’s closing entries are already posted. After a revaluation, ask your agent to draft closing entries again, so the exchange gain or loss is closed too.',
    'close.rates.canClose': 'You can still close the period.',
    'close.rates.accounts': 'Accounts ({count})',
    'close.rates.invoices': 'Open invoices ({count})',
    'close.rates.balance': 'Balance',
    'close.rates.inBooks': 'In the books',
    'close.rates.revaluation': 'Revaluation',
    'close.rates.noneFound': 'None found',
    'close.rates.changedSince': 'Changed since',
    'close.rates.owed': 'Still owed',
    'close.rates.showAll': 'Show all ({count})',
    'close.yearEnd':
      "{date} is the fiscal year's last day. Closing entries posted: {posted}. Closing entries in draft: {drafts}.",
    'close.yearEndFirst': '{end} is the last day of the first fiscal year, {start} – {end}. Closing entries posted: {posted}. Closing entries in draft: {drafts}.',
    'close.change.title': 'Close or reopen the books',
    'close.reason': 'Reason (required, recorded in the audit log)',
    'close.reasonHelp':
      'Recorded with your name ({name}, Human). A reopening needs at least 10 characters.',
    'close.closeTo': 'Close the books up to {date}',
    'close.alreadyClosed':
      'This period is already closed (the books are closed up to {date}).',
    'close.reopen.title': 'Reopen',
    'close.reopen.what':
      'Move the closing date back, or remove it. Documents dated after the new date can be posted or cancelled again.',
    'close.reopen.to': 'Closed up to (earlier date)',
    'close.reopen.remove': 'Remove the lock',
    'close.reopen.send': 'Reopen…',
    'close.issue.reason': 'Give the reason.',
    'close.issue.reopenReason':
      'A reopening needs a reason of at least 10 characters.',
    'close.issue.reopenDate': 'Choose the earlier date, or remove the lock.',
    'close.issue.notEarlier':
      'To reopen, the date must be before the current closing date.',
    'close.confirm.closeTitle': 'Close the books up to {date}?',
    'close.confirm.closeWhat':
      'Nothing dated on or before {date}, in this period or any earlier one, can be posted or cancelled until an approver reopens it.',
    'close.confirm.stillOpen':
      'Still open in this period: {count}. Once closed, those drafts and approvals cannot post until it is reopened.',
    'close.confirm.openList': 'What stays open:',
    'close.reviewOpen.one': 'Review the {count} open item',
    'close.reviewOpen.other': 'Review the {count} open items',
    'close.closeAnyway': 'Close anyway…',
    'close.confirm.closeSend': 'Yes, close the books',
    'close.confirm.moveTitle': 'Reopen: closed up to {date} only?',
    'close.confirm.moveWhat':
      'Documents dated after {date} up to {lock} can be posted or cancelled again.',
    'close.confirm.removeTitle': 'Remove the lock?',
    'close.confirm.removeWhat':
      'No period stays closed: documents dated up to {lock} can be posted or cancelled again.',
    'close.confirm.reopenSend': 'Yes, reopen',
    'close.done.closed': 'The books are now closed up to {date}.',
    'close.done.moved': 'Reopened: the books are now closed up to {date} only.',
    'close.done.removed': 'Reopened: no period is closed now.',
    'close.done.unchanged':
      'Nothing changed: the books were already closed that way.',
    'close.refused': 'Not changed: {message}',
    'close.historyCount.one': '{count} change',
    'close.historyCount.other': '{count} changes',
    'close.history.title': 'Closing and reopening, the audit history',
    'close.history.empty': 'The books have never been closed.',
    'close.history.change': 'Change',
    'close.history.lock': 'Closed: {before} → {after}',
    'close.history.reopen': 'Reopened: {before} → {after}',
    'close.history.none': 'not closed',
    'quotes.title': 'Quotes',
    'quotes.intro':
      'Sales quotes, newest first, with the invoices and orders made from each. A quote never posts.',
    'quotes.filter.all': 'All',
    // #75 task 75 v2: open, nothing made from it (no invoice, no order).
    'quotes.filter.open': 'Open',
    'quotes.filter.notInvoiced': 'Not invoiced',
    'quotes.filter.invoiced': 'Invoiced',
    'quotes.empty': 'No quotes here.',
    'quotes.col.quote': 'Quote',
    'quotes.col.customer': 'Customer',
    'quotes.col.total': 'Total',
    'quotes.col.invoices': 'Invoices and orders',
    // #75 task 75 v2: no invoice and no order made from it.
    'quotes.nothingYet': 'None yet',
    // #75: a quote that became an order, then the order's name, linked.
    'quotes.ordered': 'Ordered:',
    // #75 task 75 v2 (lead): the order it became is still a draft.
    'quotes.orderDrafted': 'Order drafted:',
    'quotes.orderedMore.one': 'and {count} more',
    'quotes.orderedMore.other': 'and {count} more',
    'quotes.truncated': 'Showing the newest: {count}.',
    'quotes.count.one': '{count} quote',
    'quotes.count.other': '{count} quotes',
    'quotes.back': 'All quotes',
    'quotes.heading': 'Quote',
    'quotes.neverPosts':
      'A quote never posts: it has no approval and no ledger entries. An invoice made from it is approved and posted like any invoice.',
    'quotes.priceList': 'Price list',
    'quotes.terms': 'Terms',
    'quotes.invoicesTitle': 'Invoices made from this quote',
    'quotes.noInvoices': 'None yet.',
    'quotes.ordersTitle': 'Orders made from this quote',
    'quotes.noOrders': 'None yet.',
    'prices.title': 'Prices & units',
    'prices.intro':
      "Price lists give a line its rate when an agent drafts it; units let a line be entered in boxes, packs or other units and stored in the item's stock unit. Read-only here.",
    'prices.tab.prices': 'Price lists',
    'prices.tab.units': 'Units',
    'prices.empty': 'No price lists yet.',
    'prices.col.list': 'Price list',
    'prices.col.for': 'For',
    'prices.col.rates': 'Rates',
    'prices.col.state': 'State',
    'prices.for.Sales': 'Sales',
    'prices.for.Purchases': 'Purchases',
    'prices.for.Both': 'Sales and purchases',
    'prices.enabled': 'In use',
    'prices.disabled': 'Not in use',
    'prices.back': '← Prices & units',
    'prices.noRates': 'This list has no rates.',
    'prices.rateCount.one': '{count} rate',
    'prices.rateCount.other': '{count} rates',
    'units.title': 'Units',
    'units.col.unit': 'Unit',
    'units.col.quantities': 'Quantities',
    'units.whole': 'Whole numbers only',
    'units.fractions': 'Fractions allowed',
    'units.conversions': 'Item conversions',
    'units.noConversions': 'No item has another unit yet.',
    'units.col.conversion': 'Conversion',
    'units.factor': '1 {unit} = {factor} {stockUnit}',
    'units.how':
      "A line entered in another unit is stored and posted in the item's stock unit: quantity × factor, rate ÷ factor.",
    'unit.line': '{quantity} {unit} at {rate}',
    'unit.asEntered': 'As entered: {entered} ({stock})',
    'unit.asEnteredUnsigned': 'As entered, not signed: {entered} ({stock})',
    'unit.stock': '= {quantity} {unit}',
    'unit.stockRate': '= {rate} per {unit}',
    // r15: cash flow, equity, statutory forms, tax templates, contacts and leads.
    'nav.reports': 'Reports',
    'nav.lists': 'Lists',
    'nav.cashFlow': 'Cash flow',
    'nav.changesInEquity': 'Changes in equity',
    'nav.statutoryForms': 'Statutory forms',
    'nav.taxTemplates': 'Tax templates',
    'nav.contacts': 'Contacts & leads',
    'docPage.contacts': 'Contacts of {party}',
    // Issue 239 round 4: the cash bridge tab and the drivers page.
    'bridge.word.depreciation.up': "depreciation added back {amount}",
    'bridge.word.depreciation.down': "depreciation taken back {amount}",
    'bridge.word.provisions.up': "provisions added back {amount}",
    'bridge.word.provisions.down': "provisions released {amount}",
    'bridge.word.unrealisedExchange.up': "unrealised exchange losses added back {amount}",
    'bridge.word.unrealisedExchange.down': "unrealised exchange gains taken out {amount}",
    'bridge.word.unrealisedExchangeOnCash.up': "unrealised exchange losses on cash added back {amount}",
    'bridge.word.unrealisedExchangeOnCash.down': "unrealised exchange gains on cash taken out {amount}",
    'bridge.word.realisedExchange.up': "exchange losses on loans and investments added back {amount}",
    'bridge.word.realisedExchange.down': "exchange gains on loans and investments taken out {amount}",
    'bridge.word.realisedExchangeOnCash.up': "realised exchange losses on cash added back {amount}",
    'bridge.word.realisedExchangeOnCash.down': "realised exchange gains on cash taken out {amount}",
    'bridge.word.disposalGainLoss.up': "loss on assets sold added back {amount}",
    'bridge.word.disposalGainLoss.down': "gain on assets sold taken out {amount}",
    'bridge.word.restrictedLongLivedContributions.up': "gifts for long-lived assets added back {amount}",
    'bridge.word.restrictedLongLivedContributions.down': "gifts for long-lived assets moved to financing {amount}",
    'bridge.word.receivables.up': "customers paid down {amount}",
    'bridge.word.receivables.down': "customers owe {amount} more",
    'bridge.word.otherReceivables.up': "other receivables and advances fell {amount}",
    'bridge.word.otherReceivables.down': "other receivables and advances rose {amount}",
    'bridge.word.inventories.up': "stock fell {amount}",
    'bridge.word.inventories.down': "stock rose {amount}",
    'bridge.word.prepaid.up': "prepaid expenses fell {amount}",
    'bridge.word.prepaid.down': "prepaid expenses rose {amount}",
    'bridge.word.payables.up': "suppliers waited for {amount} more",
    'bridge.word.payables.down': "suppliers were paid down {amount}",
    'bridge.word.taxes.up': "taxes owed rose {amount}",
    'bridge.word.taxes.down': "taxes owed fell {amount}",
    'bridge.word.employees.up': "staff were owed {amount} more",
    'bridge.word.employees.down': "staff were paid down {amount}",
    'bridge.word.accruals.up': "accrued expenses rose {amount}",
    'bridge.word.accruals.down': "accrued expenses fell {amount}",
    'bridge.word.otherPayables.up': "other payables rose {amount}",
    'bridge.word.otherPayables.down': "other payables fell {amount}",
    'bridge.word.temporary.up': "opening balance accounts gave {amount}",
    'bridge.word.temporary.down': "opening balance accounts took {amount}",
    'bridge.word.fixedAssets.up': "cash back from fixed assets {amount}",
    'bridge.word.fixedAssets.down': "equipment bought {amount}",
    'bridge.word.fixedAssetDisposals.up': "assets sold for {amount}",
    'bridge.word.fixedAssetDisposals.down': "asset sales cost {amount}",
    'bridge.word.investments.up': "investments recovered {amount}",
    'bridge.word.investments.down': "investments made {amount}",
    'bridge.word.loansGiven.up': "loans given were repaid {amount}",
    'bridge.word.loansGiven.down': "loans given {amount}",
    'bridge.word.restrictedLongLivedReceipts.up': "gifts for long-lived assets received {amount}",
    'bridge.word.restrictedLongLivedReceipts.down': "gifts for long-lived assets returned {amount}",
    'bridge.word.borrowings.up': "loans brought in {amount}",
    'bridge.word.borrowings.down': "loans repaid {amount}",
    'bridge.word.ownerContributions.up': "owners put in {amount}",
    'bridge.word.ownerContributions.down': "capital returned to owners {amount}",
    'bridge.word.distributions.up': "distributions came back {amount}",
    'bridge.word.distributions.down': "owners took {amount}",
    'bridge.word.otherEquity.up': "other equity movements brought in {amount}",
    'bridge.word.otherEquity.down': "other equity movements took {amount}",
    'bridge.word.exchangeEffect.up': "exchange rates added to cash {amount}",
    'bridge.word.exchangeEffect.down': "exchange rates took off cash {amount}",
    'nav.why': "Why a figure changed",
    'why.title': "Why did {subject} change?",
    'why.subject.totalIncome': "Revenue",
    'why.subject.totalExpense': "Expenses",
    'why.subject.netProfit': "Net profit",
    'why.name.from': "{subject} from {party}",
    'why.name.for': "{subject} for {party}",
    'why.against.budget': "against the budget",
    'why.against.previousYear': "on the same period last year",
    'why.against.month': "on {month}",
    'why.against.previousPeriod': "on the previous period",
    'why.word.new': "new",
    'why.word.favourable': "favourable",
    'why.word.unfavourable': "unfavourable",
    'why.flag.new': "(new)",
    'why.flag.gone': "(gone)",
    'why.say.rose': "{name} rose {amount}{paren} {against}",
    'why.say.fell': "{name} fell {amount}{paren} {against}",
    'why.say.same': "{name} did not change {against}",
    'why.say.step': "{name} was {amount} in cash this period",
    'why.say.withDrivers': "{head}: {drivers}.",
    'why.say.alone': "{head}.",
    'why.say.rest': "the rest {amount}",
    'why.say.notExplained': "{name} moved {amount}{percent}, {under}, so it is not explained.",
    'why.say.sameNotExplained': "{name} did not change {against}, so it is not explained.",
    'why.say.noComparison': "{name}: there's no earlier year in these books to compare with.",
    'why.under.percent': "under the {percent}% test",
    'why.under.amount': "under the {amount} amount test",
    'why.under.both': "under both the {percent}% test and the {amount} amount test",
    'why.rule.sentence': "We explain a change when it is at least {percent}% and at least {currency} {amount} ({why}).",
    'why.rule.income': "{share}% of this period's income",
    'why.rule.expense': "{share}% of this period's expenses",
    'why.rule.floor': "the floor for {currency}",
    'why.rule.title': "Which changes are explained",
    'why.noKey.party': "no customer or supplier",
    'why.noKey.costCenter': "no cost centre",
    'why.noKey.project': "no project",
    'why.statementMoves': "moved by the statement",
    'why.remainder.notFromItemLines': "not from item lines",
    'why.remainder.notFromStockMoves': "not from stock moves",
    'why.pv.more': "{amount} from more sold",
    'why.pv.fewer': "{amount} from fewer sold",
    'why.pv.higher': "{amount} from a higher price",
    'why.pv.lower': "{amount} from a lower price",
    'why.pv.priceOnly': "{amount} from price, with no quantity before",
    'why.pv.note': "Volume is valued at the earlier price, and price on this period's volume; there is no separate mix effect.",
    'why.pv.totalNew': "of which new products {amount}",
    'why.pv.totalGone': "of which products no longer sold {amount}",
    'why.splitBy': "Split by",
    'why.dimension.account': "Account",
    'why.dimension.party': "Customer or supplier",
    'why.dimension.costCenter': "Cost centre",
    'why.dimension.project': "Project",
    'why.dimension.document': "Document",
    'why.dimension.item': "Product",
    'why.col.now': "Now",
    'why.col.before': "Before",
    'why.col.actual': "Actual",
    'why.col.budget': "Budget",
    'why.col.change': "Change",
    'why.col.percent': "%",
    'why.col.volume': "Volume",
    'why.col.price': "Price",
    'why.rest': "The rest ({count})",
    'why.restLess': "Show fewer",
    'why.restShow': "Show the rest",
    'why.more': "{count} more rows. Download CSV for all of them.",
    'why.total': "Total",
    'why.upsDowns': "Up {ups} · down {downs}",
    'why.drivers': "What drove it",
    'why.showAnyway': "Show the drivers anyway",
    'why.empty': "Nothing here moved in either period.",
    'why.emptyStatus': "No drivers: nothing moved.",
    'why.narrow': "Narrow to {label}",
    'why.openDocument': "Open {label}",
    'why.base.previousPeriod': "Against the previous period, {from} – {to}",
    'why.base.previousYear': "Against the same period last year, {from} – {to}",
    'why.base.budget': "Against the budget {budget}",
    'why.base.none': "No earlier period to compare with",
    'why.range': "{from} – {to}",
    'why.trail': "Where you are",
    'why.trail.documents': "documents",
    'why.changeLink': "Why did {subject} change: {amount}",
    'why.compareHint': "Turn on Compare with to see what changed and why.",
    'why.changeHidden': "No Change column with a cost centre or project filter, or with the closing entries kept in: why a figure changed reads the whole account.",
    'why.stepLink': "why?",
    'why.stepLinkLabel': "Why did cash move on {step}: {amount}",
    'why.budgetLinkLabel': "Why does {account} differ from the budget: {amount}",
    'bridge.tabs': "What the page shows",
    'bridge.tab.statement': "Statement",
    'bridge.tab.bridge': "From profit to cash",
    'bridge.col.step': "Step",
    'bridge.col.amount': "Cash effect",
    'bridge.accounts': "Accounts behind it",
    'bridge.say.notTied': "The cash flow statement does not tie out (difference {difference}), so these steps do not explain all of the cash.",
    'bridge.say.profit': "Profit was {amount}",
    'bridge.say.loss': "There was a loss of {amount}",
    'bridge.say.netAssetsSame': "Net assets did not change",
    'bridge.say.netAssetsFell': "Net assets fell {amount}",
    'bridge.say.netAssetsGrew': "Net assets grew {amount}",
    'bridge.say.cashSame': "and cash did not change",
    'bridge.say.cashFellBut': "but cash fell {amount}",
    'bridge.say.cashFellAnd': "and cash fell {amount}",
    'bridge.say.cashRoseBut': "but cash rose {amount}",
    'bridge.say.cashRoseAnd': "and cash rose {amount}",
    'bridge.say.head': "{profit}, {cash}",
    'bridge.say.steps': ": {steps}",
    'bridge.say.end': ".",
    'bridge.say.rest': "other steps together {amount}",
    'bridge.say.label': "{label}: {amount}",
    'bridge.stepsBroken': "The steps don't add up to the change in cash: the difference is {difference}.",
    'bridge.startDiffers': "The books start inside this range, so the profit here is the cash flow statement's, {start}, which leaves out what the opening brings in; the profit and loss shows {pl}.",
    'bridge.vn.note': "B03 starts from profit before tax (code 01), not net profit, and shows corporate income tax paid on its own line (16 on B03-DNN). Its working capital lines group accounts by number: Trade payables and Taxes, apart in the statement view, can share one code. Every code is the cash flow statement re-sorted (21 to 36 show cash that moved); 50, 60, 61 and 70 are the same totals.",
    'bridge.vn.link': "See {form} for the same dates",
    'cf.title': 'Cash flow statement',
    'cf.method':
      'Indirect method: from the profit, adjusted for non-cash items, gains and losses whose cash is shown under investing or financing, and working capital.',
    'cf.line': 'Line',
    'cf.operating': 'Operating activities',
    'cf.netProfit': 'Profit for the period',
    'cf.operatingTotal': 'Net cash from operating activities',
    'cf.investing': 'Investing activities',
    'cf.investingTotal': 'Net cash from investing activities',
    'cf.financing': 'Financing activities',
    'cf.financingTotal': 'Net cash from financing activities',
    'cf.unclassified': 'Not classified',
    'cf.unclassifiedTotal': 'Total not classified',
    'cf.netCashFromActivities': 'Net cash from all activities',
    'cf.exchangeEffect': 'Effect of exchange rate changes on cash',
    'cf.netChange': 'Net change in cash',
    'cf.openingCash': 'Cash at the beginning',
    'cf.openingBalances': 'Opening balances brought in',
    'cf.closingCash': 'Cash at the end',
    'cf.line.depreciation': 'Depreciation and amortisation',
    'cf.line.provisions': 'Provisions',
    'cf.line.unrealisedExchange': 'Unrealised exchange differences',
    'cf.line.unrealisedExchangeOnCash':
      'Unrealised exchange differences on cash',
    'cf.line.realisedExchange':
      'Realised exchange differences on loans and investments',
    'cf.line.realisedExchangeOnCash': 'Realised exchange differences on cash',
    'cf.line.disposalGainLoss': 'Gain or loss on disposal of fixed assets',
    'cf.line.restrictedLongLivedContributions':
      'Contributions restricted to long-lived assets',
    'cf.line.restrictedLongLivedReceipts':
      'Collections of contributions restricted to long-lived assets',
    'cf.line.receivables': 'Trade receivables',
    'cf.line.otherReceivables': 'Other receivables, advances and deposits',
    'cf.line.inventories': 'Inventories',
    'cf.line.prepaid': 'Prepaid expenses',
    'cf.line.payables': 'Trade payables',
    'cf.line.taxes': 'Taxes',
    'cf.line.employees': 'Payable to employees',
    'cf.line.accruals': 'Accrued expenses',
    'cf.line.otherPayables': 'Other payables',
    'cf.line.temporary': 'Opening balance (temporary) accounts',
    'cf.line.fixedAssets': 'Property, plant and equipment',
    'cf.line.fixedAssetDisposals': 'Proceeds from disposal of fixed assets',
    'cf.line.investments': 'Investments',
    'cf.line.loansGiven': 'Loans and advances given',
    'cf.line.borrowings': 'Borrowings',
    'cf.line.ownerContributions': 'Owner contributions',
    'cf.line.distributions': 'Draws and dividends paid',
    'cf.line.otherEquity': 'Other equity movements',
    'cf.basis.title': 'How the lines are classified',
    'cf.basis.chart': 'Chart: {chart}. Cash accounts: {cash}.',
    'cf.basis.accounts': 'Balance sheet accounts and their lines: {count}',
    'cf.basis.section': 'Section and line',
    'cf.basis.source': 'Classified by',
    'cf.basis.unclassified': 'Accounts not classified: {count}',
    'cf.basis.entries':
      'Closing entries left out: {closing}. Revaluation entries left out: {revaluation}. Company settings used: {settings}.',
    'cf.section.cash': 'Cash',
    'cf.section.operating': 'Operating',
    'cf.section.investing': 'Investing',
    'cf.section.financing': 'Financing',
    'cf.section.unclassified': 'Not classified',
    'cf.source.company': "The company's setting",
    'cf.source.chart': 'The chart of accounts',
    'cf.source.accountType': 'The account type',
    'cf.source.equity': 'An equity account',
    'cf.source.equityRoot': 'Under equity',
    'cf.source.null': 'Not classified',
    'ce.title': 'Changes in equity',
    'ce.movement': 'Movement',
    'ce.col.capital': 'Capital',
    'ce.col.sharePremium': 'Additional paid-in capital',
    'ce.col.otherEquity': 'Other equity',
    'ce.col.retainedEarnings': 'Retained earnings',
    'ce.col.unclosedProfit': 'Profit not yet closed',
    'ce.row.opening': 'Opening balance',
    'ce.openingBroughtIn':
      'The opening balance includes the opening balances brought in on {date} ({entries}), where the books start.',
    'ce.row.profit': 'Profit for the period',
    'ce.row.contributions': 'Owner contributions',
    'ce.row.distributions': 'Draws and dividends',
    'ce.row.others': 'Other movements',
    'ce.row.profitClosed': 'Profit closed to equity',
    'ce.row.closing': 'Closing balance',
    'ce.basis.title': 'How the equity accounts are classified',
    'ce.basis.chart': 'Chart: {chart}. Closing entries in the period: {count}.',
    'ce.basis.accounts': 'Equity accounts: {count}',
    'ce.basis.component': 'Component',
    'ce.basis.movement': 'Its movements are',
    'ce.movementKind.contributions': 'Contributions',
    'ce.movementKind.distributions': 'Distributions',
    'ce.movementKind.others': 'Other',
    'forms.title': 'Statutory forms',
    'forms.none.title': 'No statutory forms for this company',
    'forms.none.what':
      'Pacioli has statutory forms for companies in Vietnam and India, and Form 990 lines for a US nonprofit. Your Trial balance, Profit & loss and Balance sheet are under Reports.',
    'forms.choose': 'Form',
    // issue 111 C2 (task vn11): the forms page's statements in VND.
    'forms.vnd.currency': 'Currency',
    'forms.vnd.year': 'Fiscal year',
    'forms.vnd.noYear': 'No fiscal year has ended yet. Statements in VND are for a whole year that has ended; the first ends on {date}.',
    'forms.vnd.askTitle': 'Rates for the statements in VND, {start} – {end}',
    'forms.vnd.changeTitle': 'Change the rates for {start} – {end}',
    'forms.vnd.askIntro': 'The books are kept in {from}. Give the year’s rates once: this year’s B01-DN, B02-DN and B03-DN all use them. You can save part now and the rest later.',
    'forms.vnd.askOwner': 'The books are kept in {from}. The owner gives these rates once for the year; until then the statements in VND can’t be shown. Still missing:',
    'forms.vnd.f.closingRate': 'Rate at the year’s end, {end} (VND per {from})',
    'forms.vnd.f.averageRate': 'The year’s average rate (VND per {from})',
    'forms.vnd.f.openingRate': 'The year’s opening rate, at {start}, the year before’s last day (VND per {from})',
    'forms.vnd.f.comparativeAverageRate': 'The year before’s average rate (VND per {from})',
    'forms.vnd.f.comparativeOpeningRate': 'The year before’s opening rate (VND per {from})',
    'forms.vnd.f.spotRates': 'Rate on {date}, a day equity moved (VND per {from})',
    'forms.vnd.f.equityAtStart': 'Account {account} in VND at {date}',
    'forms.vnd.fromStatement': '(from the statement for {start} – {end})',
    'forms.vnd.workedOutAbove': 'Last year’s statement gives {worked}: {gap} more than the figure saved.',
    'forms.vnd.workedOutBelow': 'Last year’s statement gives {worked}: {gap} less than the figure saved.',
    'forms.vnd.workedOutField': 'Worked out from the statement for {start} – {end}: {dong}. Type a figure only to use another.',
    'forms.vnd.chainStops': 'Not worked out from last year’s statement: the rates for {start} – {end} aren’t complete.',
    'forms.vnd.openYear': 'Open {start} – {end}',
    'forms.vnd.line.workedOutAbove': '{account} at the start: {used} used; last year’s statement gives {worked}, {gap} more.',
    'forms.vnd.line.workedOutBelow': '{account} at the start: {used} used; last year’s statement gives {worked}, {gap} less.',
    'forms.vnd.line.fromStatement': 'Equity at the start is worked out from the statement for {start} – {end}.',
    'forms.vnd.fromYearBefore': '(saved for the year before)',
    'forms.vnd.savedOn': '(saved on {date})',
    'forms.vnd.equityBooks': 'The books show {usd} {from} at {date}.',
    'forms.vnd.equityStale': 'Saved before as {dong} VND, when the books showed another figure: give it again.',
    'forms.vnd.moved': 'Equity moved by {usd} on {date}.',
    'forms.vnd.read.rate': 'Read as {rate}: {usd} {from} = {dong} VND.',
    'forms.vnd.read.implied': 'Read as {dong} VND: {rate} VND per {from} against the books’ {usd} {from}.',
    'forms.vnd.read.dong': 'Read as {dong} VND.',
    'forms.vnd.r.twoWays': 'This can be read as {grouped} or {decimal}. Amounts in VND are whole đồng: write {plain}.',
    'forms.vnd.r.empty': 'Type the amount in VND.',
    'forms.vnd.r.format': 'This isn’t an amount we can read. Write it like {example}.',
    'forms.vnd.r.decimals': 'Amounts in VND are whole đồng, with no decimals.',
    'forms.vnd.r.long': 'At most 15 digits.',
    'forms.vnd.doubt': '{rate} is far from the year’s other rates. Is a digit missing, or one too many?',
    'forms.vnd.earlier': 'Earlier rates',
    'forms.vnd.earlierLine': '{what}: {value}, saved on {date}',
    'forms.vnd.clearedValue': 'cleared',
    'forms.vnd.changeNote': 'Anything already printed with the rates saved on {date} keeps the old figures. Saving changes the statements in VND from now on.',
    'forms.vnd.save': 'Save rates',
    'forms.vnd.cancel': 'Cancel',
    'forms.vnd.stillMissing.one': '{count} still missing after this save.',
    'forms.vnd.stillMissing.other': '{count} still missing after this save.',
    'forms.vnd.nothingMissing': 'Nothing missing after this save.',
    'forms.vnd.nothingTyped': 'No rate typed yet.',
    'forms.vnd.nothingChanged': 'Nothing changed: these are the rates already saved.',
    'forms.vnd.saved': 'Rates saved, recorded as {id}.',
    'forms.vnd.change': 'Change rates',
    'forms.vnd.header': 'Presented in VND, translated from the books in {from}.',
    'forms.vnd.line.closingRate': 'Assets and liabilities: {rate}, the rate at {date}.',
    'forms.vnd.line.averageRate': 'Income and expenses: {rate}, the year’s average.',
    'forms.vnd.line.openingRate': 'The year’s start: {rate}, the rate at {date}.',
    'forms.vnd.line.comparativeAverageRate': 'The year before: {rate}, its average.',
    'forms.vnd.line.spotRates': 'Capital at the rate on each day it moved: {list}.',
    'forms.vnd.line.equityAtStart': 'Equity at {date}: {list}.',
    'forms.vnd.line.saved': 'Rates saved by the owner on {date}.',
    'forms.vnd.line.savedReplacing': 'Rates saved by the owner on {date}, replacing rates saved on {earlier}.',
    'forms.vnd.line.yearBefore': 'The year’s opening and comparative rates are those saved for the year before.',
    'forms.notApplies': 'not for this company',
    // core2 r135 (issue 110): the interim statements.
    'forms.interim.periods': "Periods of this fiscal year:",
    'forms.interim.period.Q1': "Q1",
    'forms.interim.period.Q2': "Q2",
    'forms.interim.period.Q3': "Q3",
    'forms.interim.period.Q4': "Q4",
    'forms.interim.period.Q5': "Q5",
    'forms.interim.period.H1': "First half",
    'forms.interim.choosePeriod': "{form} is an interim statement, for one quarter of the fiscal year (the fourth too) or its first half. Choose one of the periods above.",
    'forms.interim.reads': "An interim statement for {period}: {from} – {to}.",
    // v121 (issue 121): an opening inside the quarter that brings in the year's income and expense as one sum.
    'forms.interim.indeterminate': "The books start on {date} with an opening entry that brings in this year's income and expenses up to that day as one sum, so Pacioli can't tell how much of it falls in {period}. The figures for that period on those accounts, and the totals built from them, are left out (—) rather than shown wrong; the year to date is complete. To have them, take the income and expenses out of the opening entry {entries} of {date}: bring in those up to the end of the previous quarter as an opening entry dated {from}, and the rest as entries dated in {period}.",
    // core2 r136 (Product/UX r135 S4): the period mid-sentence.
    'forms.interim.periodIn.Q1': 'Q1',
    'forms.interim.periodIn.Q2': 'Q2',
    'forms.interim.periodIn.Q3': 'Q3',
    'forms.interim.periodIn.Q4': 'Q4',
    'forms.interim.periodIn.Q5': "Q5",
    'forms.interim.periodIn.H1': 'the first half',
    // core2 r136b: the set, beside the form's Vietnamese name.
    'forms.interim.set.full': 'full',
    'forms.interim.set.condensed': 'condensed',
    'forms.interim.reading.halfYearColumns': "A question for your accountant: the form prints a quarter's columns and the year to date's. For the first half, Pacioli shows both pairs, which hold the same six months. If it takes only one pair, Pacioli will drop the second.",
    'forms.interim.reading.total100': "A question for your accountant: the printed B01a-DN sums 100 (current assets) without 160 (other current assets), while the annual B01-DN and the condensed B01b-DN include it. Pacioli includes it, as the annual form does.",
    // core2 r137 (Product/UX r136b S3): r136's readings, in the page's words.
    'forms.interim.reading.financialAndOther': "A question for your accountant: the condensed B02b-DN's 31 reads \"financial income and other income\". Pacioli takes B02-DN's 22 (financial income) and 31 (other income) together.",
    'forms.interim.reading.reclassified62': "A question for your accountant: B03b-DN's 62 (the effect of reclassifying cash equivalents at the period's end) isn't on the annual B03-DN. Pacioli leaves it empty: it doesn't tell cash equivalents from other deposits.",
    'forms.interim.reading.numberingB09a': "A question for your accountant: the printed B09a-DN goes from section IV to VI, with no V. Pacioli keeps the numbering as printed.",
    // core2 r137: a fiscal year, or the one before, not 12 months (Q-110-11).
    'forms.interim.reading.longYear': "A question for your accountant: this fiscal year, or the one before it, isn't 12 months long (a first year may run up to 15 months). Circular 99 counts quarters from the year's first day, but doesn't say what a fifth quarter is or what last year's columns compare with. Pacioli counts quarters to the year's end, and leaves last year's figures out where those days fall in this year.",
    'forms.otherType.tt99': '{form} is a Circular 99/2025 statement, for a company of that type. This company’s type: {type}. Its own forms are in the list.',
    'forms.otherType.tt58': '{form} is a Circular 58/2026 statement, for a micro-enterprise. This company’s type: {type}. Its own forms are in the list.',
    'forms.filing.unknown': 'No tax group is set for this year, so whether it is submitted isn’t known: tax groups 2 and 4 submit it, 1 and 3 don’t.',
    'forms.filing.none': 'Tax group {group} doesn’t submit it (Circular 58/2026 Art. 10(1)(b)): it is kept with the books.',
    'forms.filing.due': 'Submitted to the competent authority within 90 days of the fiscal year’s end (tax groups 2 and 4, Circular 58/2026 Art. 10(1)(a)): due {date}.',
    'forms.fill.see': 'See note {note} ({what}).',
    'forms.earlierTypeLink': 'Read {from} – {to}',
    'forms.earlierTypeLine': 'Until {to}, this company’s type was {type}: its statements for those days are read with a period ending by {to}.',
    'forms.noteName.VN-B09-DNN-VI': 'Notes (B09-DNN) VI: notes to the income statement',
    'forms.noteName.VN-B09-DNN-V13': "Notes (B09-DNN) V.13: reconciliation of owners' equity",
    'forms.noteName.VN-B09-DNN-V11': 'Notes (B09-DNN) V.11: borrowings and finance lease liabilities',
    'forms.noteName.VN-B09-DNN-V10': 'Notes (B09-DNN) V.10: taxes payable to the State',
    'forms.noteName.VN-B09-DNN-V01': 'Notes (B09-DNN) V.1: cash and cash equivalents',
    'forms.noteName.VN-B09-DNN-V02': 'Notes (B09-DNN) V.2: financial investments',
    'forms.noteName.VN-B09-DNN-V04': 'Notes (B09-DNN) V.4: inventories',
    'forms.noteName.VN-B09-DNN-V06': 'Notes (B09-DNN) V.6: investment property movements',
    'forms.noteName.VN-B09-DNN-V07': 'Notes (B09-DNN) V.7: construction in progress',
    'forms.noteName.VN-B09-DNN-V08': 'Notes (B09-DNN) V.8: other assets',
    'forms.noteName.VN-B09-DNN-V12': 'Notes (B09-DNN) V.12: provisions',
    'forms.noteName.VN-B09-DNN-V09': 'Notes (B09-DNN) V.9: payables',
    'forms.noteName.VN-B09-DNN-V05': 'Notes (B09-DNN) V.5: fixed asset movements',
    'forms.noteName.VN-B09-DNN-V03': 'Notes (B09-DNN) V.3: receivables',
    'forms.noteName.VN-B09-DN-V01': 'Notes (B09-DN) V.1: cash and cash equivalents',
    'forms.noteName.VN-B09-DN-V02': 'Notes (B09-DN) V.2: financial investments',
    'forms.noteName.VN-B09-DN-V03': 'Notes (B09-DN) V.3: receivables from customers',
    'forms.noteName.VN-B09-DN-V04': 'Notes (B09-DN) V.4, V.5: other receivables and shortages',
    'forms.noteName.VN-B09-DN-V07': 'Notes (B09-DN) V.7, V.8: inventories and long-term assets in progress',
    'forms.noteName.VN-B09-DN-V09': 'Notes (B09-DN) V.9–V.11, V.13: fixed asset and investment property movements',
    'forms.noteName.VN-B09-DN-V12': 'Notes (B09-DN) V.12.1: biological assets, except grown livestock',
    'forms.noteName.VN-B09-DN-V12B': 'Notes (B09-DN) V.12.2: grown livestock for recurring yields',
    'forms.noteName.VN-B09-DN-V14': 'Notes (B09-DN) V.14, V.15: prepaid expenses and other assets',
    'forms.noteName.VN-B09-DN-V16': 'Notes (B09-DN) V.16: borrowings and finance lease liabilities',
    'forms.noteName.VN-B09-DN-V17': 'Notes (B09-DN) V.17: payables to suppliers',
    'forms.noteName.VN-B09-DN-V18': 'Notes (B09-DN) V.18, V.20–V.22: dividends, accrued expenses, other payables and unearned revenue',
    'forms.noteName.VN-B09-DN-V19': 'Notes (B09-DN) V.19: taxes payable to the State',
    'forms.noteName.VN-B09-DN-V23': 'Notes (B09-DN) V.23, V.26: bonds issued and deferred tax',
    'forms.noteName.VN-B09-DN-V25': 'Notes (B09-DN) V.25: provisions',
    'forms.noteName.VN-B09-DN-V27': "Notes (B09-DN) V.27 a): reconciliation of owners' equity",
    'forms.noteName.VN-B09-DN-V29': 'Notes (B09-DN) V.29: exchange differences',
    'forms.noteName.VN-B09-DN-VII': 'Notes (B09-DN) VII: notes to the income statement',
    'forms.fill.prepares': 'The accountant prepares this table; Pacioli does not fill it yet.',
    'forms.fill.writes': 'The accountant writes this note.',
    'forms.fill.term': 'The accountant fills this in; Pacioli keeps no due dates, so the amount is in the short-term part.',
    'forms.fill.overdue': 'The accountant fills this in; Pacioli does not tell overdue or doubtful debts here.',
    'forms.fill.deposits': 'The accountant fills this in; Pacioli does not separate deposits of up to 3 months.',
    'forms.fill.noAccount': 'The accountant fills in the detail; the chart has no account of its own for it, so it is in the total.',
    'forms.fill.interest': 'The accountant fills this in from the loan records; interest is inside account 635.',
    'forms.fill.detail': 'The accountant fills in the detail; Pacioli gives the total.',
    'forms.fill.property': 'The accountant fills this in; the sale of investment property is inside accounts 511 and 632.',
    'forms.fill.taxOwed': 'The accountant fills this in; a tax the State owes shows as a negative in part a).',
    'forms.fill.pledged': 'The accountant fills this in; Pacioli does not record what is pledged.',
    'forms.fill.stock': 'The accountant fills this in; Pacioli does not judge the condition of stock.',
    'forms.fill.impairment': 'The accountant fills this in; Pacioli does not measure a fall in value.',
    'forms.fill.register': 'The accountant fills this in from the asset register.',
    'forms.fill.fairValue': 'The accountant fills this in; Pacioli does not keep fair or recoverable values.',
    'forms.fill.investmentProvision': 'The accountant fills this in; account 2292 covers every investment, and is under c).',
    'forms.fill.debtProvision': 'The accountant fills this in; account 2293 covers every kind of receivable.',
    'forms.fill.taxSetOff': 'The accountant fills this in; Pacioli does not set deferred tax off.',
    'forms.fill.restrictedCash': 'The accountant fills this in; Pacioli does not separate restricted cash, so it is in V.1.',
    'forms.fill.movedKind': 'Counted as both a decrease and an increase; the accountant reviews it.',
    'forms.fill.translation': 'The accountant fills this in; Pacioli does not translate statements kept in another currency.',
    'forms.fill.related': 'The accountant fills this in; Pacioli knows only the related parties marked for tax, and does not read them here.',
    'forms.tt132NotPrinted': 'This period is in a fiscal year still on Circular 132/2018 (it began before 1 July 2026), so Pacioli shows Circular 58’s statement on screen but doesn’t print it or save it as a file: a printed Circular 58 statement would look filed under the wrong circular. Which statement this year files is a question for your accountant.',
    'forms.refused': 'The server refused this ({code}); nothing was saved or changed.',
    'forms.otherType.tt133': '{form} is a Circular 133/2016 form, for a company of that type. This company’s type: {type}. Its own forms are in the list.',
    'forms.otherType.noType': 'not set',
    'forms.otherType.household': '{form} is a Circular 133/2016 form for an enterprise. A household business is not one: it keeps Circular 152/2025’s books (S1a-HKD or S2a-HKD), on its own page.',
    'forms.hiddenChart.household': 'A household business is not an enterprise, so no statutory form here is its own. Its books (Circular 152/2025) are on the household page.',
    'forms.householdLink': 'Open the household page',
    'forms.otherType.micro': '{form} is a Circular 133/2016 form. A micro-enterprise keeps Circular 58/2026’s books and statements instead (for a fiscal year that began before 1 July 2026, Circular 132/2018’s), by its tax group.',
    'forms.hiddenChart.micro': 'A micro-enterprise keeps Circular 58/2026’s books and statements, by its tax group, so Circular 133’s forms aren’t its own. Its statements, B01-DNSN and B02-DNSN, are in the list below (tax groups 2 and 4 submit them).',
    'cit.hiddenChart.another': 'Corporate income tax isn’t read here for this company’s type: it’s read from B02-DNN, a Circular 133 form, which isn’t this company’s.',
    'cit.hiddenChart.household': 'A household business doesn’t file corporate income tax (03/TNDN, or by quarter): it isn’t an enterprise. Its books and taxes are on the household page.',
    'cit.hiddenChart.micro': 'This company is now a micro-enterprise, so this year isn’t read from B02-DNN. A micro-enterprise’s corporate income tax is read from its Circular 58/2026 statements (B02-DNSN); a fiscal year that began before 1 July 2026, on Circular 132/2018’s books, isn’t read.',
    'forms.booksLinkPlain': 'Open Accounting books',
    'forms.chooseOne': 'Choose a form',
    'forms.asOf': 'As of',
    'forms.preview':
      'Preview, needs local review: check every figure against its trace before you file it.',
    'forms.layoutNotes': 'Notes on the layout (in English)',
    'forms.foundation990Lines': 'These are Form 990 lines, kept for reference. A private foundation files Form 990-PF instead; Pacioli doesn’t prepare its summary yet.',
    'forms.col.line': 'Line',
    'forms.col.code': 'Code',
    'forms.col.note': 'Note',
    'forms.col.trace': 'Where it comes from',
    'forms.checkLines': 'Pacioli’s checks, not part of the printed form',
    'forms.notesOf': 'Notes ({form})',
    'forms.showTrace': 'See its source',
    'forms.hideTrace': 'Hide',
    'forms.traceOf': 'Line {code}: where each figure comes from',
    'forms.formula': '= {formula}',
    'forms.fromStatement': 'From the {statement}, {path}: {value}',
    'forms.none': 'Not filled: {reason}',
    'forms.noAccounts': 'No account has a figure here.',
    'forms.term.prefixes': 'Accounts {codes}',
    'forms.term.accounts': 'Accounts {accounts}',
    'forms.term.rootTypes': 'Every account of type {types}',
    'forms.term.exclude': 'except {codes}',
    'forms.term.byParty': 'by party',
    'forms.term.subtracted': 'subtracted',
    'forms.measure.balance': 'closing balance',
    'forms.measure.openingBalance': 'opening balance',
    'forms.measure.movement': 'movement (debits − credits)',
    'forms.measure.debitMovement': 'debits in the period',
    'forms.measure.creditMovement': 'credits in the period',
    'forms.side.debit': 'debit balances only',
    'forms.side.credit': 'credit balances only',
    'forms.statement.profitAndLoss': 'profit and loss',
    'forms.statement.balanceSheet': 'balance sheet',
    'forms.statement.cashFlow': 'cash flow statement',
    'forms.statement.changesInEquity': 'changes in equity',
    'forms.coverage.title': 'Coverage of the chart of accounts',
    'forms.coverage.ok':
      'Every account is taken by a line, once, on both sides, and nothing with a figure is left out.',
    'forms.coverage.unmapped': 'Accounts no line takes: {count}',
    'forms.coverage.overlapping':
      'Accounts two lines take on the same side: {count}',
    'forms.coverage.oneSided': 'Accounts taken on one side only: {count}',
    'forms.coverage.leftOut': 'Figures left out of the form: {count}',
    'tax.title': 'Tax templates',
    'tax.none.title': 'No tax templates yet',
    'tax.tillItems':
      'The till can’t sell these items yet: the tax set on them is for purchases. Have your agent correct each item’s tax (update_item):',
    'tax.none.what':
      'A tax template names a tax’s account and rate, so invoice lines can charge it. To add one, ask your agent: say the tax, its rate and the account it goes to.',
    'tax.intro':
      "The tax templates invoice lines name: each row's account and rate, where a template is used, and its changes. Read-only here.",
    'tax.intro.owner': 'The tax rates used on invoice lines, where each is used, and its changes. You can only read them here.',
    'tax.total': 'Total {rate}',
    'tax.frozen.posted': 'Frozen: used on a posted document',
    'tax.frozen.order': 'Frozen: used on a confirmed order',
    'tax.frozen.document': 'Frozen: used on a document',
    'tax.reserved': 'Reserved name',
    'tax.usedBy': 'Documents using it: {count} (lines: {lines})',
    'tax.defaultFor': 'Default for items: {count}',
    'tax.show': 'Where used and history',
    'tax.hide': 'Hide',
    'tax.usedByTitle': 'Used by',
    'tax.history': 'History',
    'tax.noHistory':
      'No recorded changes (a template set up with the company).',
    'tax.kind.TaxTemplateAdded': 'Added:',
    'tax.kind.TaxTemplateChanged': 'Changed:',
    'tax.status.draft': 'draft',
    'tax.status.posted': 'posted',
    'tax.status.confirmed': 'confirmed',
    'tax.status.closed': 'closed',
    'tax.status.cancelled': 'cancelled',
    'tax.status.missing': 'missing',
    'contacts.title': 'Contacts & leads',
    'contacts.tab.contacts': 'Contacts',
    'contacts.tab.leads': 'Leads',
    'contacts.party': 'Customer or supplier',
    'contacts.companyOnly': 'The company only',
    'contacts.company': 'The company, as documents print it',
    'contacts.role.Customer': 'Customer',
    'contacts.role.Supplier': 'Supplier',
    'contacts.role.Both': 'Customer and supplier',
    'contacts.email': 'Email',
    'contacts.phone': 'Phone',
    'contacts.mobile': 'Mobile',
    'contacts.address': 'Address',
    'contacts.historyOf': "Changes to {name}'s contacts",
    'contacts.historyCompany': "Changes to the company's contacts",
    'contacts.noHistory': 'No recorded changes.',
    'contacts.leadStatus': 'Status',
    'contacts.noLeads': 'No leads here.',
    'contacts.leadCount.one': '{count} lead',
    'contacts.leadCount.other': '{count} leads',
    'contacts.lead': 'Lead',
    'contacts.customer': 'Customer made from it',
    'contacts.notCustomer': 'Not a customer yet',
    'lead.status.Open': 'Open',
    'lead.status.Replied': 'Replied',
    'lead.status.Interested': 'Interested',
    'lead.status.Opportunity': 'Opportunity',
    'lead.status.Quotation': 'Quotation',
    'lead.status.DonotContact': 'Do not contact',
    'lead.status.Converted': 'Converted to a customer',
    // r16: printing (#6), the signed unit (#51), a form that does not tie.
    'print.send': 'Print (PDF)',
    'print.draft': 'Print the draft (PDF, marked DRAFT)',
    // lead r58: the page count by plural rules ("1 page", not "1 pages").
    'print.saved.one':
      'Saved {file} ({count} page). Nothing is kept on the server.',
    'print.saved.other':
      'Saved {file} ({count} pages). Nothing is kept on the server.',
    'print.savedDraft.one':
      'Saved {file} ({count} page), marked DRAFT: it is not posted.',
    'print.savedDraft.other':
      'Saved {file} ({count} pages), marked DRAFT: it is not posted.',
    'print.fontMissing':
      'Not printed: the document has characters the built-in font cannot show ({characters}). Add the font {font} to the folder {folder} and print again. A PDF is never made with blank boxes.',
    'print.failed': 'Not printed: {message}',
    'print.bad':
      'Not printed: the file received is not a whole PDF. Try again.',
    // issue 120 SG6 (Product/UX S2-1): under the done line, what a
    // Singapore tax invoice still lacks; {lines} as the page lists them.
    'print.sgLacks.lead':
      'Before you send it, this tax invoice lacks what IRAS asks one to show:',
    'print.sgLacks.leadCredit':
      'Before you send it, this credit note lacks what IRAS asks one to show:',
    'print.sgLacks.companyAddress':
      'The company’s address. The agent can add it; then print again.',
    'print.sgLacks.partyAddress':
      'The customer’s address ({party}). The agent can add it; then print again.',
    // A posted invoice keeps the addresses it was posted with (issue 50).
    'print.sgLacks.companyAddressFixed':
      'The company’s address. This invoice was posted without it and keeps the addresses it was posted with. The agent can add the address for later invoices, and correct this one with a credit note and a new invoice, for the owner to approve.',
    'print.sgLacks.partyAddressFixed':
      'The customer’s address ({party}). This invoice was posted without it and keeps the addresses it was posted with. The agent can add the address for later invoices, and correct this one with a credit note and a new invoice, for the owner to approve.',
    // A posted credit note keeps them too: corrected through the accountant.
    'print.sgLacks.companyAddressFixedCredit':
      'The company’s address. This credit note was posted without it and keeps the addresses it was posted with. The agent can add the address for later documents; ask your accountant how to correct this one.',
    'print.sgLacks.partyAddressFixedCredit':
      'The customer’s address ({party}). This credit note was posted without it and keeps the addresses it was posted with. The agent can add the address for later documents; ask your accountant how to correct this one.',
    // Issue 120 SG9a part 2: an SRCA-S invoice's customer has no GST number.
    'print.sgLacks.partyGstNumber':
      'The customer’s GST registration number ({party}). IRAS asks a customer-accounting tax invoice to show it. The agent can add it; then print again.',
    // Issue 120 L26: a posted document the owner's confirm page lists.
    'print.sgLacks.partyGstNumberConfirm':
      'The customer’s GST registration number ({party}). IRAS asks a customer-accounting tax invoice to show it. The agent can add it; then print again. Or the owner can confirm the number from the original document on the page Confirm older invoices’ UEN.',
    'print.sgLacks.partyGstNumberConfirmOwner':
      'The customer’s GST registration number ({party}). IRAS asks a customer-accounting tax invoice to show it. The agent can add it; then print again. Or confirm the number from the original document yourself.',
    'print.sgLacks.uncodedPosted.one':
      'A GST code on line {lines}, so its GST shows “—”. A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve.',
    'print.sgLacks.uncodedPosted.other':
      'A GST code on lines {lines}, so their GST shows “—”. A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve.',
    'print.sgLacks.uncodedDraft.one':
      'A GST code on line {lines}: give it one before the invoice is posted.',
    'print.sgLacks.uncodedDraft.other':
      'A GST code on lines {lines}: give each one before the invoice is posted.',
    'print.sgLacks.reason':
      'The reason for the credit. This credit note was saved before Pacioli asked for one, so state it on the credit note before you send it.',
    'print.sgLacks.gstBeforeDiscount':
      'GST on the discounted price. This invoice was saved before Pacioli checked this, and its GST was worked out before the discount. Ask your accountant how to correct it.',
    // A credit note: the invoice it credits was saved before the check.
    'print.sgLacks.gstBeforeDiscountCredit':
      'GST on the discounted price. The invoice this credits was saved before Pacioli checked this, and its GST was worked out before the discount. Ask your accountant how to correct it.',
    // issue 120 SG6b-2 (Product/UX Q4, Q5, Q6, S3-3): the page's two
    // prints of a Singapore tax invoice; the first is named only when both
    // show. After the simplified print, its own lead; after the full one,
    // the way out when only the customer's address is lacking.
    'print.sgFull': 'Print tax invoice (PDF)',
    'print.sgSimplified': 'Print simplified tax invoice',
    'print.sgLacks.leadSimplified':
      'Before you hand it over, this simplified tax invoice lacks what IRAS asks one to show:',
    'print.sgLacks.simplifiedWayOut':
      'A simplified tax invoice doesn’t need the customer’s address: Print simplified tax invoice prints one now.',
    'unit.lineStock': '{quantity} at {rate} in the stock unit',
    'forms.tie.title':
      'This form does not tie: check the figures before you file it.',
    'forms.tie.line':
      '{column}: line {left} is {leftAmount} and line {right} is {rightAmount}, a difference of {difference}.',
    'forms.tie.missing': 'This note leaves out an account with a balance: check it before you file.',
    'forms.loansMade.counted': '{account} is counted as loans made, under other receivables ({line}). The long-term part is for your accountant.',
    'forms.loansMade.stays': '{account} stays with held-to-maturity investments ({line}), because its name doesn’t say it is loans. If it is, your accountant moves it to other receivables ({receivables}).',
    'forms.tie.seeLeftOut': 'See the figures left out of the form ({count})',
    'forms.tie.seeCoverage': 'See the coverage report',
    // r17: source files (#36).
    'sources.title': 'Source files',
    'sources.signed':
      'These files are part of what is approved: they were signed with the request, and adding, replacing or removing one makes the approval stale.',
    'sources.unsigned':
      'The files attached to the draft now. This approval was requested before files were signed, so they are not part of what it approves.',
    // r27: a stale approval's files, approved and current side by side.
    'sources.changedSince':
      "The draft's files changed since the request, so this approval is stale. Each changed file is shown twice: the approved file, as signed with the request, and the current one on the draft.",
    'sources.unchanged': 'Unchanged since the request',
    'sources.changedFiles': 'Changed since the request',
    'sources.approvedFile': 'Approved file',
    'sources.currentFile': 'Current file',
    'sources.noneApproved': 'None: added since the request.',
    'sources.noneCurrent': 'None: removed from the draft since the request.',
    'sources.notSigned': 'Not signed',
    'sources.notServed':
      'This version is no longer on the draft, and the request that signed it can no longer post (rejected, superseded or lapsed), so the server no longer serves it.',
    'sources.state.approved':
      'The approved file: the version signed with the request, kept while the request can still post.',
    'sources.state.attached': 'The current file: the version on the draft now.',
    'sources.view': 'View',
    'sources.save': 'Save',
    'sources.close': 'Close',
    'sources.failed': 'Not opened: {message}',
    'sources.fileChanged':
      'The stored file no longer matches its hash, so it is not shown. Tell whoever runs this server; do not approve on the strength of it.',
    'sources.hashMismatch':
      'The file received does not match its hash, so it is not shown.',
    'sources.attached': 'Attached: {note}',
    'sources.attachedAt': 'Attached {at}: {note}',
    'sources.attachedBy': 'Attached by {who}: {reason}',
    'sources.attachedAtBy': 'Attached {at} by {who}: {reason}',
    'sources.removed': 'Files removed: {count}',
    'sources.size.b': 'bytes',
    'sources.size.kb': 'KB',
    'sources.size.mb': 'MB',
    // r18: the company setup page (#25).
    'setup.title': 'Set up your company',
    'setup.intro':
      'Pacioli has no company yet. Create it here, once: the country sets its currency, chart of accounts and fiscal year, which you can change before you confirm.',
    'setup.companyName': 'Company name',
    'setup.country': 'Country',
    'setup.currency': 'Currency',
    'setup.chart': 'Chart of accounts',
    // #89 v2 (Product/UX S3 2): under the chart field, for the United States.
    'setup.chartNonprofitHelp':
      'Nonprofit (net assets): for a 501(c)(3) organization, such as a charity. Net assets instead of equity, and the Statement of activities and Statement of financial position. Payroll computes no FUTA, which a 501(c)(3) organization doesn’t owe; another kind of 501(c) organization owes FUTA and isn’t supported yet. The chart can’t be changed later.',
    'setup.fiscalYear': 'Fiscal year',
    'setup.who': 'Who creates it',
    'setup.token': 'Approver key',
    'setup.create': 'Create the company…',
    'setup.confirm.title': 'Create this company?',
    'setup.confirm.send': 'Yes, create it',
    'setup.failed': 'Not created: {message}',
    'setup.noCurrency':
      'This country has no default currency: give its three-letter code.',
    'setup.issue.name': "Give the company's name.",
    'setup.issue.country': 'Choose a country.',
    'setup.issue.currency': 'A three-letter currency code, e.g. VND.',
    'setup.issue.currencyWithdrawnEuro':
      '{code} is no longer in use: {country} has used the euro (EUR) since 1 January {year}. Choose EUR.',
    // issue 168 (task cur2, piece 2): a company kept in a currency no longer in use.
    'currencyWithdrawn.title': 'This company’s books are in a currency no longer in use',
    'currencyWithdrawn.euroNow': 'This company keeps its books in {code}. {country} has used the euro since 1 January {year}, so everything from that day must be booked in euro. Pacioli can’t change a company’s currency: set up a company in euro, and ask your accountant how to bring {year} across.',
    'currencyWithdrawn.euro': 'This company keeps its books in {code}, which {country} replaced with the euro on 1 January {year}. Pacioli can’t change a company’s currency: ask your accountant how to carry these books into a euro company.',
    'currencyWithdrawn.replaced': 'This company keeps its books in {code}, which was withdrawn in {since}; {country} now uses {replacement}. Pacioli can’t change a company’s currency: ask your accountant how to carry these books into a company in {replacement}.',
    'currencyWithdrawn.newCompany': 'Set up a company in euro',
    'currencyWithdrawn.dismiss': 'Dismiss',
    'setup.issue.currencyWithdrawn':
      '{code} was withdrawn in {since}, and {country} now uses {replacement}. Choose {replacement}.',
    'setup.issue.currencyUnknown':
      '{code} isn’t a currency this setup knows. Give the three-letter code of one of the countries offered, such as VND or USD.',
    'setup.issue.currencyRequired':
      '{country} has no currency of its own. Give a three-letter code.',
    'setup.issue.start': "Give the fiscal year's first day.",
    'setup.issue.chart': "Choose one of the country's charts.",
    'setup.issue.token': 'Give the approver key.',
    'setup.refused.token': 'That isn’t the approver key.',
    'setup.refused.agent':
      'That is the agent’s key: agents don’t make the company.',
    'setup.refused.exists':
      'A company exists already: setup creates it once. Sign in instead.',
    'setup.refused.notConfigured':
      'The server has no approver key set; tell whoever runs it.',
    'setup.refused.invalid': 'The server refused a field.',
    'setup.countryHelp':
      'The country proposes the currency, chart, fiscal year and date format below; change any of the first three.',
    'setup.fiscalYearStart': 'First day',
    'setup.fiscalYearEnd': 'Last day',
    'setup.fiscalYearHelp':
      'Give either day: the other follows, one year apart.',
    'setup.dateFormat': 'Date format',
    'setup.dateFormatHelp': "Set by the country; it can't be changed here.",
    'setup.tokenHelp':
      'The approver key you saved (it is also in the approver.token file in the data folder). It stays in this browser tab only.',
    'setup.tokenFromAbove':
      'Filled from the key shown above. It stays in this browser tab only.',
    'setup.tokenShownElsewhere':
      'The key was already shown (on /setup or before a reload): give the one you saved.',
    'setup.confirm.what':
      "This creates the company's books: the company, its chart of accounts and its fiscal year, as below. It is done once.",
    'setup.issue.end':
      'No one-year fiscal year ends that day; give the first day instead.',
    'setup.issue.saved': 'Save the approver key first, then tick the box.',
    'setup.refused.claim': 'Show the approver key above first, and save it.',
    'setup.claim.title': 'Your approver key',
    'setup.claim.once': 'Pacioli shows it once.',
    'setup.claim.save': 'Save it in your password manager before you go on.',
    'setup.claim.use':
      'You create the company with it, then sign in and approve with it.',
    'setup.claim.never':
      'Never give it to an agent, paste it into a chat, or save it where an agent can read it. An agent that has it can approve its own work.',
    'setup.claim.show': 'Show my approver key',
    'setup.claim.copy': 'Copy',
    'setup.claim.copied': 'Copied.',
    'setup.claim.copyFailed': 'Could not copy: select it and copy it yourself.',
    'setup.claim.notAgain':
      'This page will not show it again. After a reload it is gone: you give the one you saved.',
    'setup.claim.saved': 'I saved it in my password manager.',
    'setup.claim.shown':
      'The approver key was already shown. Give the one you saved below.',
    'setup.claim.browserOnly':
      'The key is shown only to this page, opened in a browser on this computer.',
    'setup.dateFormatExample': '{pattern} (e.g. {example})',
    'sources.pdf.prev': 'Previous page',
    'sources.pdf.next': 'Next page',
    'sources.pdf.page': 'Page {n} of {count}',
    'sources.pdf.zoomIn': 'Zoom in',
    'sources.pdf.zoomOut': 'Zoom out',
    'sources.pdf.fit': 'Fit width',
    'sources.pdf.loading': 'Opening the PDF…',
    'sources.pdf.failed': 'This PDF cannot be read.',
    'sources.pdf.unreadable':
      'This PDF cannot be shown: it may be damaged. Save it to open it elsewhere.',
    // r20: fixed assets (#37) and prepaid and deferred schedules (#38).
    'nav.closing': 'Closing',
    'nav.controlFindings': 'Control findings',
    'nav.assets': 'Fixed assets',
    'nav.schedules': 'Prepaid & deferred',
    'tie.account': 'Account',
    'tie.ledger': 'Ledger',
    'tie.difference': 'Difference',
    'assets.title': 'Fixed asset register',
    'assets.intro':
      'Fixed assets as at a date: cost, accumulated depreciation, net book value, and how the register ties to the ledger.',
    'assets.intro.owner': 'What the business owns and uses for years, as at a date: what it cost, how much has been written off, what is left, and whether this list matches your books.',
    'assets.asOf': 'As at',
    'assets.none': 'No fixed assets appear in this register view as at {date}.',
    'assets.ties': 'The register ties to the ledger as at {date}.',
    'assets.noTie': 'The register does not tie to the ledger as at {date}.',
    'assets.noTieHelp':
      "Each account's ledger and register balances and the difference are below: usually an entry posted to the account by hand, not through the register.",
    'assets.asset': 'Asset',
    'assets.inService': 'In service from',
    'assets.cost': 'Cost',
    'assets.accumulated': 'Accumulated depreciation',
    'assets.nbv': 'Net book value',
    'assets.life': 'Useful life: {months} months',
    'assets.opening':
      'Brought in as at {date} with {amount} already depreciated; {months} months left.',
    'assets.disposed': 'Disposed of on {date}:',
    'assets.unposted': 'Depreciation to this date not yet posted: {amount}',
    'assets.totals': 'Totals',
    'assets.totalsHelp': 'Assets not disposed of',
    'assets.tie.title': 'Tie to the ledger',
    'assets.tie.register': 'Register',
    'assets.tie.asset': 'Asset account',
    'assets.tie.accumulated': 'Accumulated depreciation account',
    // Task fa4 (issue 246 round 4): accounts with a balance and no asset here.
    'assets.whyFor':
      'Why: {account}',
    'assets.unregistered.line.none':
      '{account}: the ledger holds {amount}, and no asset is registered on it.',
    'assets.unregistered.line.later':
      '{account}: the ledger holds {amount}, and {asset} comes into the register on {date}.',
    'assets.unregistered.line.laterSeveral':
      '{account}: the ledger holds {amount}, and its registered assets come into the register later, the first on {date}.',
    'assets.unregistered.line.credit':
      '{account}: the ledger holds a credit of {amount}, and no asset is registered on it.',
    'assets.unregistered.line.wrongSide':
      '{account}: the ledger holds {amount} on the wrong side.',
    'assets.unregistered.state.none':
      "Doesn't tie: no registered asset",
    'assets.unregistered.state.later':
      "Doesn't tie: not in the register yet",
    'assets.unregistered.state.wrongSide':
      "Doesn't tie: balance on the wrong side",
    'assets.unregistered.help':
      "Ask your agent to review these accounts and register any eligible assets. Entries can be matched to an asset only after it is registered. Land, and assets still being built, can't be registered yet, so their accounts will continue to appear here.",
    // Task fa2b (issue 246 round 2b): matching posted entries naming no asset.
    'assets.match.banner.agreesTitle':
      "The register agrees with the ledger as at {date}, but it can't be relied on yet.",
    'assets.match.state.reconciled': 'Ties',
    'assets.match.state.assetDiffers': "Doesn't tie",
    'assets.match.state.unreconciled': "Doesn't tie: entries name no asset",
    'assets.match.state.contradicted': "Doesn't tie",
    'assets.match.state.indeterminate': "Agrees, but can't be relied on",
    'assets.match.line.asset':
      "{account}: the register's cost differs from the ledger by {difference}.",
    'assets.match.line.unreconciled':
      '{account}: the register differs from the ledger by {difference}, exactly what posted entries naming no asset hold.',
    'assets.match.line.contradicted':
      "{account}: the register differs from the ledger by {difference}, and entries naming no asset don't explain it.",
    'assets.match.line.indeterminate':
      '{account}: the ledger and the register agree, but entries naming no asset make it unclear which asset holds what.',
    'assets.match.line.lapsed.one': '{count} match no longer counts.',
    'assets.match.line.lapsed.other': '{count} matches no longer count.',
    'assets.match.reviewLink.one': 'Review {count} entry naming no asset',
    'assets.match.reviewLink.other': 'Review {count} entries naming no asset',
    'assets.match.why': 'Why',
    'assets.match.loadFailed':
      "The entries naming no asset and the matches couldn't be checked.",
    'assets.match.retry': 'Try again',
    'assets.match.section.title':
      '{account}: entries naming no asset and matches',
    'assets.match.entries.title': 'Entries naming no asset',
    'assets.match.col.date': 'Date',
    'assets.match.col.entry': 'Entry',
    'assets.match.col.remaining': 'Not yet matched',
    'assets.match.col.suggestion': "Pacioli's suggestion",
    'assets.match.col.action': 'Review',
    'assets.match.fit.exact': "Fits {asset}'s schedule for {month}",
    'assets.match.fit.split': 'The {month} schedule of {count} assets',
    'assets.match.fit.reversal': 'Reverses an entry of {asset}',
    'assets.match.fit.ambiguous':
      "{count} assets fit: Pacioli can't tell which",
    'assets.match.fit.none': 'No schedule fits',
    'assets.match.mixed':
      "Dated before a later asset's opening: it may be that asset's history.",
    'assets.match.not.OPENING_ENTRY':
      "The opening entry that starts the books: the assets' history, held by their openings. It isn't matched.",
    'assets.match.not.HAND_BOOKED_DISPOSAL':
      "It credits a fixed asset account, so it looks like a disposal, which can't be matched yet. Leave it, or ask an accountant.",
    'assets.match.not.NOT_JOURNAL_ENTRY':
      'Only journal entries can be matched.',
    'assets.match.not.MATCH_LAPSED':
      'Its match no longer counts: take that match back first, then review it again.',
    'assets.match.not.partial':
      'Partly matched: {matched} to {assets}. {remaining} still names no asset. To change it, take that match back and match the whole entry again.',
    'assets.match.noEligible':
      'No asset on {account} can take it: see why in Details.',
    'assets.match.review': 'Review',
    'assets.match.details': 'Details',
    'assets.match.close': 'Close',
    'assets.match.confirm': 'Confirm match',
    'assets.match.saving': 'Saving…',
    'assets.match.cancel': 'Cancel',
    'assets.match.takeBack': 'Take back',
    'assets.match.review.title': 'Review {entry}',
    'assets.match.review.detailsTitle': '{entry}: details',
    'assets.match.review.reference': 'reference {ref} of {date}',
    'assets.match.review.asPosted': 'As posted',
    'assets.match.review.debit': 'debit {amount}',
    'assets.match.review.credit': 'credit {amount}',
    'assets.match.review.scope':
      "A match is about what {entry} holds on {account} naming no asset: {amount}, net of its lines there. The entry itself doesn't change; Pacioli checks it and its posted record again when you confirm.",
    'assets.match.review.partial':
      'Partly matched: {left} will still name no asset and stays listed.',
    'assets.match.review.suggestion':
      "Pacioli's suggestion, filled in for you to check. Nothing counts until you confirm.",
    'assets.match.review.ambiguous':
      "{assets} fit equally. Pacioli can't tell which, so nothing is filled in.",
    'assets.match.review.none':
      "No schedule fits this amount. Each asset's schedule for {month} is shown to help; choose only what you know.",
    'assets.match.review.matchTo': 'Match to',
    'assets.match.review.asset': 'Asset {n}',
    'assets.match.review.amount': 'Amount {n}',
    'assets.match.review.choose': 'Choose an asset',
    'assets.match.review.option': '{name} ({asset}): {month} schedule {amount}',
    'assets.match.review.remove': 'Remove asset {n}',
    'assets.match.review.removeShort': 'Remove',
    'assets.match.review.add': 'Add another asset',
    'assets.match.review.notOffered.one': 'Not offered ({count})',
    'assets.match.review.notOffered.other': 'Not offered ({count})',
    'assets.match.review.duplicate':
      '{name} already has depreciation booked for {month}: {entries}.',
    'assets.match.review.recheck': 'I checked {entry} as it is now.',
    'assets.match.review.byMatch': 'a match',
    'assets.match.review.duplicateCheck':
      'I checked: {entry} is not a second booking of {month} for these assets.',
    'assets.match.review.closed':
      "{date} is in a closed period. Nothing is posted and {entry} doesn't change, but the register for that period will read differently from any copy made before.",
    'assets.match.review.note': 'Note: why, and what shows it',
    'assets.match.review.noteHelp':
      'At least {min} characters. It is kept with the match.',
    'assets.match.review.yourName':
      "Recorded as {name}'s own decision. You or a named approver can take it back.",
    'assets.match.review.suggestionOnly': "Pacioli's suggestion (not decided):",
    'assets.match.review.eligibleLine':
      '{name}: {month} schedule {schedule}; booked {booked}; net book value {nbv}',
    'assets.match.posted.party': 'party {v}',
    'assets.match.posted.costCenter': 'cost centre {v}',
    'assets.match.posted.project': 'project {v}',
    'assets.match.posted.donorRestriction': 'donor restriction {v}',
    'assets.match.posted.allocationSchedule': 'allocation schedule {v}',
    'assets.match.posted.fixedAsset': 'asset {v}',
    'assets.match.sum.now': 'Naming no asset now',
    'assets.match.sum.allocated': 'Allocated here',
    'assets.match.sum.left': 'Left naming no asset after this',
    'assets.match.impact.title': 'What changes for {name}',
    'assets.match.impact.accumulated':
      'Accumulated depreciation at {date}: {before} → {after}',
    'assets.match.impact.nbv': 'Net book value: {before} → {after}',
    'assets.match.impact.booked':
      'Depreciation booked in all: {before} → {after} (most it can take: {cap})',
    'assets.match.impact.schedule': 'Its schedule for {month}: {amount}',
    'assets.match.err.title':
      'Nothing was recorded yet. Fix these, then confirm again:',
    'assets.match.err.asset': 'Choose an asset.',
    'assets.match.err.twice':
      'This asset is already in another row: give one amount per asset.',
    'assets.match.err.notEligible':
      "This asset can't take the entry now: choose another.",
    'assets.match.err.noLonger':
      "{name} can't take this entry any more: choose another asset or remove the row.",
    'assets.match.err.shape':
      'Type the amount in digits, with a point before any decimals (at most {n}): for example 2000000 or -2000000.',
    'assets.match.err.decimals':
      'At most {n} decimals in the company currency.',
    'assets.match.err.zero':
      '0 matches nothing: give an amount, or remove the row.',
    'assets.match.err.signDepreciation':
      '{entry} books depreciation, so each amount is positive.',
    'assets.match.err.signReversal':
      '{entry} reverses depreciation, so each amount is negative (with a minus sign).',
    'assets.match.err.overCap':
      "This would bring {name}'s depreciation to {after}, more than its cost less residual value ({cap}).",
    'assets.match.err.belowFloor':
      'This would take off more than the depreciation booked for {name} after its start ({booked}).',
    'assets.match.err.over':
      'These add up to {total}, more than the {remaining} that {entry} holds naming no asset.',
    'assets.match.err.acknowledge':
      "Tick that you checked the month's other entries, or remove that asset.",
    'assets.match.err.recheck':
      'Tick that you checked {entry} as it is now: it changed since you opened it.',
    'assets.match.err.changedStale':
      "{entry}'s new details couldn't be loaded: press Try again above first, then check it before you confirm.",
    'assets.match.err.note':
      'Say why, and what shows it, in at least {min} characters.',
    'assets.match.refused.nothing': 'Nothing was recorded.',
    'assets.match.refused.nameMismatch':
      "Nothing was recorded. The owner's sign-in records decisions as {name}, the name the owner set. Decide as {name}, or let the other person use their own named approver sign-in.",
    'assets.match.refused.forbidden':
      'Nothing was recorded. Only the owner or a named approver can match entries or take matches back.',
    'assets.match.refused.changed':
      "{entry} changed since you opened it: Pacioli's posted record of it is different now, or it was matched or cancelled meanwhile. What is shown below is as it is now: check it before you confirm again.",
    'assets.match.refused.changedStale':
      "{entry} changed since you opened it, and its new details couldn't be loaded. Nothing was recorded. What is shown below may be out of date: press Try again above, then check it before you confirm.",
    'assets.match.refused.NEEDS_PERSON':
      "Nothing was recorded. A match is a person's review: the owner or a named approver records it.",
    'assets.match.refused.NOTE_TOO_SHORT':
      'Nothing was recorded. Say why, and what shows it, in at least 10 characters.',
    'assets.match.refused.REQUIRED':
      'Nothing was recorded. Read the entry again and give at least one asset and amount.',
    'assets.match.refused.UNKNOWN_ACKNOWLEDGEMENT':
      'Nothing was recorded. Only the duplicate-month warning can be accepted: reload the page and try again.',
    'assets.match.refused.NOT_EXACT_MONEY':
      'Nothing was recorded. An amount has more decimals than the company currency: correct it.',
    'assets.match.refused.ZERO_AMOUNT':
      'Nothing was recorded. An amount of 0 matches nothing: give an amount or remove the row.',
    'assets.match.refused.DUPLICATE_ASSET':
      'Nothing was recorded. {asset} is given twice: one amount per asset.',
    'assets.match.refused.MIXED_SIGNS':
      'Nothing was recorded. Every amount takes the sign of {entry}: positive for depreciation, negative for a reversal.',
    'assets.match.refused.OVER_REMAINING':
      'Nothing was recorded. The amounts add up to more than {entry} holds naming no asset ({remaining}).',
    'assets.match.refused.NOT_FOUND':
      'Nothing was recorded. The entry or an asset no longer exists.',
    'assets.match.refused.NOT_MATCHABLE':
      "Nothing was recorded. {entry} can't be matched (an opening entry or a disposal booked by hand). Leave it, or ask an accountant.",
    'assets.match.refused.NOTHING_TO_MATCH':
      'Nothing was recorded. {entry} holds nothing naming no asset now.',
    'assets.match.refused.MATCH_EXISTS':
      'Nothing was recorded. {entry} already has a match on this account: take it back first, with a note, then match it again.',
    'assets.match.refused.NOT_ON_ACCOUNT':
      "Nothing was recorded. {asset}'s accumulated depreciation is on another account: choose an asset on this one.",
    'assets.match.refused.BEFORE_OPENING':
      "Nothing was recorded. {asset} was brought in with an opening that already covers {entry}'s date: that is its history, not depreciation after it.",
    'assets.match.refused.BEFORE_IN_SERVICE':
      'Nothing was recorded. {asset} was not yet in use on the date of {entry}.',
    'assets.match.refused.ASSET_DISPOSED':
      "Nothing was recorded. {asset} has a posted disposal, which a match can't change. Cancel the disposal first, or ask an accountant.",
    'assets.match.refused.DEPRECIATION_DRAFT_PENDING':
      'Nothing was recorded. {asset} has depreciation in a draft not posted ({drafts}). Post or discard it first: otherwise that draft would book the same month twice.',
    'assets.match.refused.ASSET_DRAFT_PENDING':
      'Nothing was recorded. {asset} is in a draft not posted ({drafts}), such as its disposal. Post or discard it first.',
    'assets.match.refused.OVER_DEPRECIATED':
      "Nothing was recorded. This would take {asset}'s depreciation beyond its cost less residual value, or below what is booked for it after its start. Check the amounts, or take back the related match first.",
    'assets.match.refused.DUPLICATE_PERIOD':
      "Nothing was recorded. {asset} already has depreciation booked that month ({entries}).",
    'assets.match.refused.NOTHING_TO_UNDO':
      'Nothing was recorded. The match of {entry} was already taken back, by {who} on {when}. {entry} has no match on this account now.',
    'assets.match.refused.nothingThere':
      'Nothing was recorded. {entry} has no match on this account now.',
    'assets.match.refused.MATCH_CHANGED':
      'Nothing was recorded. The match of {entry} you opened had already been taken back. {who} has since matched {entry} to {assets}, on {when}.',
    'assets.match.refused.MATCH_REQUIRED':
      "Nothing was recorded. The request didn't say which match of {entry} to take back: copy your note, reload the page and take the match back again.",
    'assets.match.refused.then.lapsed': 'That match no longer counts.',
    'assets.match.refused.then.takeBack':
      'To take that match back, press Take back on it.',
    'assets.match.refused.then.trySee': 'Press Try again to see it.',
    'assets.match.refused.then.tick':
      "If {entry} isn't a second booking, tick that you checked and confirm again.",
    'assets.match.refused.then.tryTick':
      'Press Try again, then check those entries before you confirm.',
    'assets.match.noAnswer.match':
      "No answer came from the server, so it isn't known whether your match of {entry} was recorded. Press Refresh and look at {entry} before you try again.",
    'assets.match.noAnswer.back':
      "No answer came from the server, so it isn't known whether the match of {entry} was taken back. Press Refresh and look at it before you try again.",
    'assets.match.noAnswer.gone':
      '{entry} is no longer listed here as naming no asset. No answer came when you confirmed, so your match may have been recorded: look for {entry} under Matched entries.',
    'assets.match.noAnswer.notNow':
      "{entry} can't be matched here now: its details below are as it is now. No answer came when you confirmed, so your match may have been recorded: look for {entry} under Matched entries.",
    'assets.match.noAnswer.backGone':
      'The match of {entry} has been taken back. No answer came when you did it, so it may have been you, or someone else meanwhile.',
    'assets.match.recorded.gone':
      "{entry} is no longer listed here as naming no asset. Your match of it was recorded, but it doesn't count now: it was taken back, or something it relied on changed.",
    'assets.match.recorded.notNow':
      "{entry} can't be matched here now: its details below are as it is now. Your match of it was recorded, but it doesn't count now: it was taken back, or something it relied on changed.",
    'assets.match.said.matched': 'Matched {entry} to {assets}.',
    'assets.match.said.partial':
      'Matched {allocated} of {entry} to {assets}; {left} still names no asset.',
    'assets.match.said.gone':
      '{entry} is no longer listed here: it was cancelled, matched, or now names its asset. Nothing was recorded.',
    'assets.match.said.notNow':
      "{entry} changed meanwhile and can't be matched here now: its details below are as it is now. Nothing was recorded.",
    'assets.match.said.back':
      'Took back the match of {entry}. It names no asset again.',
    'assets.match.said.backPartial':
      'Took back the match of {amount} on {entry}: that amount names no asset again.',
    'assets.match.noAnswer.fix': 'Fix these, then confirm again:',
    'assets.match.noAnswer.notMatched':
      '{entry} has no match here as of this Refresh. You can confirm it again.',
    'assets.match.noAnswer.notTaken':
      'The match of {entry} still stands as of this Refresh, so it was not taken back by then. You can take it back again.',
    'assets.match.standing.go': "Go to {entry}'s current match",
    'assets.match.standing.mark': 'Current match',
    'assets.match.said.backCounting':
      'Took back the match of {entry}. It was counting again by then, so booked depreciation changed. {changes}.',
    'assets.match.said.backStopped':
      'Took back the match of {entry}. It had stopped counting since you opened it, so no booked depreciation changed.',
    'assets.match.said.change': '{name}: from {before} to {after}',
    'assets.match.said.backLapsed':
      'Took back the match of {entry}, which no longer counted.',
    'assets.match.matched.title': 'Matched entries',
    'assets.match.matched.by': 'Matched by {who} on {when}',
    'assets.match.matched.partial': 'Partial: {left} still names no asset',
    'assets.match.matched.duplicate': 'Duplicate month accepted',
    'assets.match.matched.closedBadge': 'Closed period',
    'assets.match.matched.closed':
      'Matched in a closed period: the register for that period reads differently from copies made before.',
    'assets.match.back.note': 'Why take it back? At least 10 characters.',
    'assets.match.back.send': 'Take back match',
    'assets.match.history.title.one': 'Earlier decisions ({count})',
    'assets.match.history.title.other': 'Earlier decisions ({count})',
    'assets.match.history.matched':
      '{when}, {who}: matched {entry} to {assets}',
    'assets.match.history.unmatched':
      '{when}, {who}: took back the match of {entry}',
    'assets.match.lapsed.title': 'Matches that no longer count',
    'assets.match.lapsed.current':
      'Whether a match still counts is checked against the books as they are now, not as at the date above: this list is current.',
    'assets.match.lapsed.stale':
      "This list may be out of date: it couldn't be checked against the books just now. Whether a match still counts is checked against the books as they are now, not as at the date above. Try again to check it.",
    'assets.match.lapsed.nowAmount':
      'Now {amount} of {entry} names no asset on {account}.',
    'assets.match.lapsed.nowCancelled':
      '{entry} holds nothing on {account} now: it was cancelled.',
    'assets.match.lapsed.nowNotListed':
      "{entry} isn't listed as naming no asset on {account} at this date.",
    'assets.match.lapsed.cancelled':
      'The match of {entry} to {assets} on {account} no longer counts: {entry} was cancelled. It counts for no asset now. The owner or a named approver can take the match back to clear this.',
    'assets.match.lapsed.changed':
      'The match of {entry} to {assets} on {account} no longer counts: what {entry} holds on {account} changed since it was matched. It is listed as naming no asset again; review it, and match it again if it is still theirs.',
    'assets.match.lapsed.assetRemoved':
      'The match of {entry} to {assets} on {account} no longer counts: {asset} is no longer in the register. The owner or a named approver can take the match back to clear this.',
    'assets.match.lapsed.notOnAccount':
      "The match of {entry} to {assets} on {account} no longer counts: {asset}'s accumulated depreciation account is no longer {account}. The owner or a named approver can take the match back to clear this.",
    'assets.match.lapsed.beforeOpening':
      "The match of {entry} to {assets} on {account} no longer counts: {asset}'s opening now covers {date}, so counting the entry too would count it twice. The owner or a named approver can take the match back to clear this.",
    'assets.match.lapsed.beforeInService':
      'The match of {entry} to {assets} on {account} no longer counts: {asset} is now put in use after {date}. The owner or a named approver can take the match back to clear this.',
    'assets.match.lapsed.afterDisposal':
      "The match of {entry} to {assets} on {account} no longer counts: {entry} is dated after {asset}'s disposal. The owner or a named approver can take the match back to clear this.",
    'assets.match.sources.title': 'Where its depreciation comes from',
    'assets.match.sources.split':
      'Opening {opening} · Entries naming it {linked} · Matched by a person {matched}',
    'assets.match.sources.match':
      '{entry} ({date}): {amount}, matched by {who}',
    'assets.match.sources.lapsed':
      'A match of {entry} to this asset no longer counts.',
    'assets.match.sources.see': 'See {account}',
    'assets.match.orphan.title':
      "Lapsed matches on accounts this register doesn't list",
    'assets.match.orphan.line':
      '{account}: no asset in this register view uses this account.',
    'assets.match.orphan.section':
      'No asset in this register view uses {account}. The lapsed matches below no longer count in the books now. The owner or a named approver can take them back.',
    'assets.match.checking': 'Checking for matches that no longer count…',
    'assets.match.backDone':
      'Match taken back. No lapsed matches remain to review here.',
    'assets.match.backTaken': 'Match taken back.',
    'assets.match.checkedNone': 'No lapsed matches to review here.',
    'assets.match.backStale':
      "Match taken back. The list of lapsed matches couldn't be refreshed, so it may not be complete. Try again.",
    'assets.match.ineligible.BEFORE_OPENING':
      '{name}: brought in with an opening on {date}; this entry is part of that history.',
    'assets.match.ineligible.BEFORE_IN_SERVICE':
      '{name}: put in use on {date}, after this entry.',
    'assets.match.ineligible.ASSET_DISPOSED':
      "{name}: has a posted disposal ({date}); a match can't change it.",
    'assets.match.ineligible.DEPRECIATION_DRAFT_PENDING':
      '{name}: has depreciation in a draft not posted; post or discard it first.',
    'assets.match.ineligible.ASSET_DRAFT_PENDING':
      '{name}: is in a draft not posted, such as its disposal; post or discard it first.',
    'assets.match.ineligible.unknown': "{name}: can't take this entry.",
    'assets.status.notInService': 'Not in service',
    'assets.status.inService': 'In service',
    'assets.status.fullyDepreciated': 'Fully depreciated',
    'assets.status.disposed': 'Disposed of',
    'schedules.title': 'Prepaid and deferred',
    'schedules.intro':
      'Prepaid expense and deferred revenue schedules as at a date: the monthly amount, what is posted and what remains, and how they tie to the ledger.',
    'schedules.none': 'No schedules as at {date}.',
    'schedules.ties':
      "The schedules' remaining amounts tie to the ledger as at {date}.",
    'schedules.noTie':
      "The schedules' remaining amounts do not tie to the ledger as at {date}.",
    'schedules.noTieHelp':
      "Each balance account's ledger balance, the schedules' remaining and the difference are below: usually an entry posted to the account by hand, not through a schedule.",
    // issue 255 (balances with no schedule), issues 282 and 283.
    'schedules.without': 'Balances paid or received in advance with no schedule, as at {date}',
    'schedules.changed': 'Schedules changed by a cancellation or a return',
    'schedules.schedule': 'Schedule',
    'schedules.months': 'Months',
    'schedules.total': 'Total',
    'schedules.monthly': 'Monthly',
    'schedules.posted': 'Posted',
    'schedules.remaining': 'Remaining',
    'schedules.source': 'Source:',
    'schedules.opening': 'Brought in as at {date} with the remaining amount.',
    'schedules.unposted': 'Due to this date but not yet posted: {amount}',
    'schedules.monthsEnded': 'Months ended: {ended} of {months}',
    'schedules.tie.title': 'Tie to the ledger',
    'schedules.tie.balance': 'Balance account',
    'schedules.kind.prepaid': 'Prepaid expense',
    'schedules.kind.deferred': 'Deferred revenue',
    // r20: loyalty (#16), pricing rules and coupons (#15), a lead (#13).
    'nav.pricing': 'Pricing rules',
    'nav.loyalty': 'Loyalty',
    'lists.showDisabled': 'Show disabled ones too',
    'lists.enabled': 'Enabled',
    'lists.disabled': 'Disabled',
    'lists.usedOf': '{used} of {max} used',
    'lists.usedNoLimit': '{used} used, no limit',
    'loyalty.title': 'Loyalty programs',
    'loyalty.intro':
      'What customers earn on their invoices and what a point is worth. A customer’s points are on their contact page.',
    'loyalty.none': 'No loyalty programs.',
    'loyalty.dates': 'Earning from–to',
    'loyalty.pointValue': 'A point is worth',
    'loyalty.expiry': 'Points last',
    'loyalty.expiryDays': '{days} days after they are earned',
    'loyalty.noExpiry': 'Without expiry',
    'loyalty.customers': 'Customers enrolled',
    'loyalty.uses': 'Used',
    'loyalty.expenseAccount': 'Redemptions booked to',
    'loyalty.tiers': 'Tiers',
    'loyalty.tierUnnamed': '(no name)',
    'loyalty.tier':
      '{points} points per 1.00 of the invoice total, from {from}',
    'loyalty.customerTitle': 'Loyalty points: {party}',
    'loyalty.contact': 'Contact details',
    'loyalty.notEnrolled':
      'This customer is in no loyalty program and has no points.',
    'loyalty.program': 'Program',
    'loyalty.noProgram': 'none now',
    'loyalty.redeemable': 'Redeemable as at {date}',
    'loyalty.worth': 'Worth {amount}',
    'loyalty.invoice': 'Invoice',
    'loyalty.date': 'Date',
    'loyalty.points': 'Points',
    'loyalty.tierName': 'Tier',
    'loyalty.lastDay': 'Last day to use',
    'loyalty.uncovered':
      '{points} this customer used come from no sale any more: a sale was cancelled or returned after its points were used. They were used on {sales}. They aren’t taken off what the customer earns later.',
    'loyalty.invoiceTotal': 'Invoice total',
    'loyalty.redeemedValue': 'Value redeemed',
    'loyalty.state.active': 'Redeemable',
    'loyalty.state.expired': 'Expired',
    'loyalty.state.redeemed': 'Redeemed',
    'loyalty.state.later': 'After the date',
    'loyalty.state.takenBack': 'Taken back',
    'loyalty.state.notRedeemable': 'Not redeemable',
    'loyalty.returnOf': 'Return of {sale}',
    'loyalty.basis':
      'Amounts and the worth of a point are in the books’ currency. A sale in another currency counts at its own rate.',
    'loyalty.foreign.title':
      'Points on sales in another currency don’t match the program’s rule',
    'loyalty.foreign.amount': '{total} is {books} in the books.',
    'loyalty.foreign.points':
      'Points from it: {points}. By the rule: {right}.',
    'loyalty.foreign.unknown':
      'The program’s tiers have changed since this sale, so what it should have earned can’t be worked out.',
    'loyalty.foreign.used':
      '{count} of these points were used on posted sales. Nothing needs correcting in the accounts: they show what the customer really paid. If you want the difference back from the customer, ask your accountant first.',
    'loyalty.foreign.failed':
      'Couldn’t check the points on sales in another currency.',
    'loyalty.foreign.accountant':
      'If your accountant sets revenue aside for points not used yet, tell them about these sales.',
    'loyalty.foreign.open': 'Open a customer to see the sales and correct their points.',
    'loyalty.foreign.why':
      'Earlier versions counted these sales on their own amount; points already earned don’t change by themselves.',
    'loyalty.foreign.left':
      'Points left from it after returns: {points}. By the rule: {right}.',
    'loyalty.foreign.none':
      'It earned no points; the rule gives {right}. It may have earned none for another reason, such as the program being off then, so check that first.',
    'loyalty.foreign.showMore': 'Show more ({count} not shown)',
    'loyalty.foreign.customers.one': '{count} customer',
    'loyalty.foreign.customers.other': '{count} customers',
    'loyalty.state.corrected': 'Correction',
    'loyalty.foreign.sales.one': '{count} sale.',
    'loyalty.foreign.sales.other': '{count} sales.',
    'loyalty.foreign.only': 'Show only these sales',
    'loyalty.foreign.allEntries': 'Show all entries',
    'loyalty.foreign.usedStay':
      'The points above the rule were used on posted sales and stay.',
    'loyalty.correct.open': 'Correct points',
    'loyalty.correct.title': 'Correct the points of {sale}',
    'loyalty.correct.what':
      'This sale has {now} points left now. The correction is {points}, and then it has {left}.',
    'loyalty.correct.used':
      '{count} points above the rule stay: posted sales have used them.',
    'loyalty.correct.expired':
      'These points could be used until {date}. The customer can’t use them any more.',
    'loyalty.correct.documents':
      'It is entered on {documents}, so later returns and cancellations stay right.',
    'loyalty.correct.why':
      'I checked: the program was on then, and the sale earned no points because of its currency.',
    'loyalty.correct.needWhy': 'Check this first, then tick it.',
    'loyalty.correct.reason': 'Reason (kept with the correction)',
    'loyalty.correct.needReason': 'Say why.',
    'loyalty.correct.send': 'Correct points',
    'loyalty.correct.nothing': 'There is nothing to correct on {sale} any more.',
    'loyalty.correct.changed':
      'The points have changed since you opened this. Check the new number, then try again.',
    'loyalty.correct.done':
      'Corrected: {sale} now has {points} points left. Recorded as {id}. If your accountant sets revenue aside for points not used yet, give them the corrected numbers.',
    'loyalty.correct.part':
      'Correction of {document}, part of one correction: {total} in all',
    'loyalty.correct.ownerOnly': 'Only the owner can correct these points.',
    'loyalty.pointsLink': 'Loyalty points',
    'loyalty.entryCount.one': '{count} entry',
    'loyalty.entryCount.other': '{count} entries',
    'pricing.title': 'Pricing rules and coupons',
    'pricing.intro':
      'The discounts invoices take: each rule’s items, discount, priority and dates, and the coupon codes that unlock a rule, with their uses.',
    'pricing.tab.rules': 'Pricing rules',
    'pricing.tab.coupons': 'Coupon codes',
    'pricing.noRules': 'No pricing rules.',
    'pricing.noCoupons': 'No coupon codes.',
    'pricing.rule': 'Rule',
    'pricing.items': 'Items',
    'pricing.discount': 'Discount',
    'pricing.priority': 'Priority',
    'pricing.valid': 'Valid',
    'pricing.couponOnly': 'Needs a coupon',
    'pricing.quantity': 'Quantity {from} – {to}',
    'pricing.amount': 'Amount {from} – {to}',
    'pricing.discount.rate': 'Rate {value}',
    'pricing.discount.percentage': '{value}% off',
    'pricing.discount.amount': '{value} off per unit',
    'pricing.validity.always': 'Always',
    'pricing.validity.valid': 'In effect',
    'pricing.validity.notYet': 'Not yet',
    'pricing.validity.ended': 'Ended',
    'pricing.ruleCount.one': '{count} pricing rule',
    'pricing.ruleCount.other': '{count} pricing rules',
    'pricing.couponCount.one': '{count} coupon code',
    'pricing.couponCount.other': '{count} coupon codes',
    'pricing.coupon': 'Coupon',
    'pricing.uses': 'Uses',
    'pricing.remaining': 'Remaining',
    'pricing.usedUp': 'Used up',
    'pricing.noLimit': 'No limit',
    'lead.customer': 'Customer made from it',
    'lead.notConverted': 'Not converted yet',
    'pricing.quantityFrom': 'Quantity {from} or more',
    'pricing.quantityTo': 'Quantity up to {to}',
    'pricing.amountFrom': 'Amount {from} or more',
    'pricing.amountTo': 'Amount up to {to}',
    // r21 add: loyalty as at a date (#16).
    'loyalty.recordedAsOf': 'Recorded as at {date}',
    'loyalty.recordedHelp':
      'The entries to that date, expired points included.',
    'loyalty.balanceNow':
      'The customer’s balance in the books now, with entries dated later: {points}.',
    'loyalty.notRedeemable':
      '{points} of the points recorded are not redeemable as at {date}: they have expired by then, or are held for a redemption dated after it.',
    'loyalty.badDate': 'Not a valid date.',
    // r22: stock (#18).
    'nav.stock': 'Stock',
    'nav.stockBalance': 'Balance',
    'nav.stockLedger': 'Stock ledger',
    'nav.stockLedger.owner': 'Stock movements',
    'nav.stockTie': 'Tie to the ledger',
    'field.movementType': 'Movement',
    'field.backReference': 'From',
    'partial.stockNoPosting':
      'This stock document was recorded before its posting was signed; what it posts is not shown.',
    'stock.balance.title': 'Stock balance',
    'stock.balance.intro':
      'Quantity and value of each item at each place as at a date.',
    'stock.balance.none': 'No stock as at {date}.',
    'stock.ledger.title': 'Stock ledger',
    'stock.ledger.title.owner': 'Stock movements',
    'stock.ledger.intro':
      'Every stock entry in valuation order: what came in or went out, the value it adds, and the balance after it.',
    'stock.ledger.intro.owner': 'Everything that came in or went out, in order, with its value and what was left after it.',
    'stock.ledger.none': 'No stock entries.',
    'stock.ledger.range': '{from} – {to}: {count} entries',
    'stock.ledger.toOnly': 'To {to}: {count} entries',
    'stock.tie.title': 'Stock and the ledger',
    'stock.tie.intro':
      'The stock’s value against the ledger balance of the stock in hand accounts, as at a date.',
    'stock.tie.ties':
      'The stock’s value equals the stock in hand accounts’ balance as at {date}.',
    'stock.tie.noTie':
      'The stock’s value and the stock in hand accounts’ balance differ by {difference} as at {date}.',
    'stock.tie.noTieHelp':
      'Usually an entry posted to a stock account by hand, or a balance brought in without stock entries.',
    'stock.tie.stockValue': 'Stock value',
    'stock.tie.ledger': 'Stock in hand accounts (ledger)',
    'stock.tie.difference': 'Difference (stock value − ledger)',
    'stock.tie.kept':
      'Costs to check',
    'stock.tie.keptHelp':
      'These counted goods whose document was cancelled later. It can be on purpose. Later sales of the item even the difference out, so don’t correct it with a journal entry. If no goods are left, that amount stays on the stock account until more come in. Ask your accountant about it before the year end. The list can miss some: with average cost, or after a customer’s return was cancelled.',
    'stock.tie.keptRow':
      '{doc}, {date}: {item}, cost {cost}. Cancelled: {cancelled}.',
    'stock.tie.accounts': 'Stock in hand accounts',
    'stock.col.location': 'Location',
    'stock.col.value': 'Value',
    'stock.col.date': 'Date',
    'stock.col.valueChange': 'Value in or out',
    'stock.entry.discountInStock':
      "The purchase invoice's discount on goods still in stock",
    'stock.entry.notedInStock':
      'A debit note for goods still in stock: they keep their value',
    'stock.entry.otherLineInStock':
      'A difference in price for goods that went back to the supplier',
    'controlFindings.title': 'This may be a duplicate',
    'controlFindings.billExact': 'It looks like the same bill as {others}: {what}.',
    'controlFindings.billLikely': 'It may be the same bill as {others}: the same supplier and total, dated no more than a week apart.',
    'controlFindings.payment': 'It may be the same payment as {others}: the same supplier and amount, paid no more than 3 days apart, with money left on account.',
    'controlFindings.by.einvoice': 'the same e-invoice (the seller’s tax code, series and number)',
    'controlFindings.by.peppol': 'the same Peppol document',
    'controlFindings.by.billNumber': 'the same supplier’s bill number',
    'controlFindings.suppliers':
      'They are under different supplier records with the same tax ID ({suppliers}): the supplier may have been entered twice.',
    'controlFindings.afterBatch':
      'A warning only: it changes nothing you approve. If it is a duplicate, don’t post it twice: Reject sends the whole batch back, and the agent can ask again without this document; or cancel or return the one already posted.',
    'controlFindings.batch':
      'Documents in this batch that may be duplicates ({count}), each marked below:',
    'controlFindings.batchSummary.one':
      '{count} document may be a duplicate (see the documents below).',
    'controlFindings.batchSummary.other':
      '{count} documents may be duplicates (see the documents below).',
    'controlFindings.andSeparator': ' and ',
    'controlFindings.unavailable':
      'This document couldn’t be checked for duplicates, so no warning here doesn’t mean all is well.',
    'controlFindings.unavailableBatchAll':
      'The documents in this batch couldn’t be checked for duplicates, so no warning on them doesn’t mean all is well.',
    'controlFindings.unavailableBatchSome':
      'These documents couldn’t be checked for duplicates, so no warning on them doesn’t mean all is well:',
    'controlFindings.checkByHand':
      'See {party}’s statement around this date',
    'controlFindings.after': 'A warning only: it changes nothing you approve. If it is a duplicate, don’t post it twice: reject the draft, or cancel or return the one already posted.',
    // Issue 237 round 3: the Control findings page and the notes for every kind.
    'controlFindings.kind.DUPLICATE_BILL': 'Bills that may be duplicates',
    'controlFindings.kind.DUPLICATE_PAYMENT': 'Payments that may be duplicates',
    'controlFindings.kind.UNSUPPORTED_MANUAL_JE': 'Manual entries with nothing attached',
    'controlFindings.kind.UNUSUAL_PAIR': 'Accounts used together for the first time',
    'controlFindings.kind.PRICE_CREEP': 'Prices that went up',
    'controlFindings.noteTitle.UNSUPPORTED_MANUAL_JE': 'Nothing attached to this entry',
    'controlFindings.noteTitle.UNUSUAL_PAIR': 'These accounts haven’t been used together before',
    'controlFindings.noteTitle.PRICE_CREEP': 'This price went up',
    'controlFindings.noteBody.UNSUPPORTED_MANUAL_JE': 'Nothing shows where this entry comes from. Ask the agent to attach the source (an invoice, a receipt, a contract) before you approve it: once it is posted, the source can’t be added to it.',
    'controlFindings.noteBody.UNUSUAL_PAIR': 'No entry in the past year put these accounts together. Check that it is booked to the right accounts.',
    'controlFindings.noteBody.PRICE_CREEP': 'The supplier charges more for an item on this bill than on their earlier bills. A warning only: compare with those bills, and ask the supplier if it isn’t expected.',
    'controlFindings.seeAll': 'See all findings for {month}',
    'controlFindings.seeMonth': 'See {month}’s findings (posted documents)',
    'controlFindings.note.pairs': 'This entry has {pairs}.',
    'controlFindings.note.price': '{item} at {price}, {rise}% above {baseline}, {since}.',
    'controlFindings.page.alsoListed': 'Also listed under',
    'controlFindings.page.sign.history': 'Past sign-offs',
    'controlFindings.dismissedLine': 'Checked and dismissed by {by} on {when} ({category}): {note}',
    'controlFindings.otherSummary': 'Documents with other findings: {count} (see the documents below).',
    'controlFindings.marker.SELF_APPROVED': 'approved by the person who made it',
    'controlFindings.marker.POSTED_LATE': 'posted more than 10 days after its date, in a later month',
    'controlFindings.marker.UNUSUAL_PREPARER': 'made by someone who hasn’t made a manual entry recently',
    'controlFindings.marker.UNUSUAL_PAIR': 'puts accounts together that weren’t used together in the past year',
    'controlFindings.marker.SELDOM_USED_ACCOUNT': 'uses an account that is seldom used',
    'controlFindings.marker.PERIOD_END': 'dated in the last 3 days of a month',
    'controlFindings.marker.ROUND_AMOUNT': 'a round amount',
    'controlFindings.marker.LITTLE_DESCRIPTION': 'a description of under 10 characters',
    'controlFindings.category.notDuplicate': 'Not a duplicate',
    'controlFindings.category.expectedPrice': 'The price is expected',
    'controlFindings.category.supportElsewhere': 'The support is kept elsewhere',
    'controlFindings.category.correctAsBooked': 'Correct as booked',
    'controlFindings.category.somethingElse': 'Something else (say what in the note)',
    'controlFindings.page.title': 'Control findings',
    'controlFindings.page.intro': 'What the checks found in a period: possible duplicates, manual entries with nothing attached, accounts used together for the first time and price rises. Dismiss what you have checked, then sign off the review. Nothing here posts, approves or stops anything.',
    'controlFindings.page.introViewer': 'What the checks found in a period: possible duplicates, manual entries with nothing attached, accounts used together for the first time and price rises, with what the owner and approvers answered and their sign-offs. You can read this page, not change it.',
    'controlFindings.page.back': 'Month end',
    'controlFindings.page.period': '{from} to {to}',
    'controlFindings.page.filter': 'Show findings',
    'controlFindings.page.status.all': 'All ({count})',
    'controlFindings.page.status.open': 'Open ({count})',
    'controlFindings.page.status.dismissed': 'Dismissed ({count})',
    'controlFindings.page.status.resolved': 'Resolved ({count})',
    'controlFindings.page.badge.open': 'Open',
    'controlFindings.page.badge.dismissed': 'Dismissed',
    'controlFindings.page.badge.resolved': 'Resolved',
    'controlFindings.page.listTitle': 'Findings, {period}',
    'controlFindings.page.none': 'The checks found nothing in this period.',
    'controlFindings.page.noneWithStatus': 'No findings with this status in this period.',
    'controlFindings.page.line.billExact': '{documents} look like the same bill: {what}.',
    'controlFindings.page.line.billLikely': '{documents} may be the same bill: the same supplier and total, dated no more than a week apart.',
    'controlFindings.page.line.payment': '{documents} may be the same payment: the same supplier and amount, paid no more than 3 days apart.',
    'controlFindings.page.line.unsupported': '{document}, {amount}: nothing attached.',
    'controlFindings.page.line.pair': '{document}: {pairs}.',
    'controlFindings.page.pair': '{debit} debited with {credit} credited',
    'controlFindings.page.line.price': '{document}: {item} from {party} at {price}, {rise}% above {baseline}, {since}.',
    'controlFindings.page.since.recent': 'its recent price',
    'controlFindings.page.since.year': 'its price earlier in the year',
    'controlFindings.page.changes.added': '{count} new ({documents})',
    'controlFindings.page.changes.removed': '{count} no longer found ({documents})',
    'controlFindings.page.changes.now.open': '{count} open again ({documents})',
    'controlFindings.page.changes.now.dismissed': '{count} dismissed ({documents})',
    'controlFindings.page.changes.now.resolved': '{count} resolved ({documents})',
    'controlFindings.page.samePerson.approver': 'You approved {document}: the record will say so.',
    'controlFindings.page.samePerson.drafter': 'You made {document}: the record will say so.',
    'controlFindings.page.samePerson.both': 'You made and approved {document}: the record will say so.',
    'controlFindings.page.dismissedBy': 'Dismissed by {by} on {when}: {category}.',
    'controlFindings.page.resolvedBy': 'Resolved by {documents}.',
    'controlFindings.page.earlier': 'A finding with {documents} was dismissed by {by} on {when}; this one has another document, so it is open again.',
    'controlFindings.page.form.dismiss': 'Dismiss',
    'controlFindings.page.form.undo': 'Take back the dismissal',
    'controlFindings.page.form.category': 'What you found',
    'controlFindings.page.form.choose': 'Choose one',
    'controlFindings.page.form.categoryRequired': 'Choose what you found.',
    'controlFindings.page.form.note': 'Why you dismiss it',
    'controlFindings.page.form.undoNote': 'Why you take it back',
    'controlFindings.page.form.noteHelp': 'At least {min} characters. It is kept with the finding, with your name and the time, and can’t be changed.',
    'controlFindings.page.form.noteShort': 'Write at least {min} characters.',
    'controlFindings.page.form.sendDismiss': 'Dismiss this finding',
    'controlFindings.page.form.sendUndo': 'Take back the dismissal',
    'controlFindings.page.form.cancel': 'Cancel',
    'controlFindings.page.form.saidDismissed': 'Dismissed: {documents}.',
    'controlFindings.page.form.saidUndone': 'Open again: {documents}.',
    'controlFindings.page.sign.title': 'Sign off the review',
    'controlFindings.page.sign.titleViewer': 'Sign-offs',
    'controlFindings.page.sign.counts': '{all} findings for {period}: {open} open, {dismissed} dismissed, {resolved} resolved.',
    'controlFindings.page.sign.outOfDate': 'The last sign-off ({when}) is out of date: {changes}.',
    'controlFindings.page.sign.note': 'What you reviewed',
    'controlFindings.page.sign.noteRequired': 'Say what you reviewed.',
    'controlFindings.page.sign.confirm': 'Signing off records that you reviewed these {count} findings as they are now, with your name and the time.',
    'controlFindings.page.sign.confirmOpen': 'Signing off records that you reviewed these {count} findings as they are now, with your name and the time. The {open} open findings stay open.',
    'controlFindings.page.sign.send': 'Sign off',
    'controlFindings.page.sign.said': 'Signed off: {period}.',
    'controlFindings.page.sign.conflict': 'The findings changed since you read them: {changes}. Your note is kept: read the list again, then sign off.',
    'controlFindings.page.sign.conflictAnswers': 'someone answered a finding',
    'controlFindings.page.sign.past': 'Signed off by {by} on {when}',
    'controlFindings.page.sign.changedSince': 'Changed since: {changes}.',
    'controlFindings.page.sign.details': 'Record details',
    'controlFindings.page.sign.detailsBody': 'Digest {digest}, rules version {version}, signed as {kind}.',
    'controlFindings.page.cannot.noSeriesOrNumber': 'Bills without a series or number: {count}. The exact check couldn’t run on them.',
    'controlFindings.page.cannot.noSupplierTaxCode': 'Bills from a supplier without a tax code: {count}. The exact check couldn’t run on them.',
    'controlFindings.page.cannot.noSupplierBillNumber': 'Bills without the supplier’s bill number: {count}. The exact check couldn’t run on them.',
    'controlFindings.page.cannot.tooLittleHistory': 'Entries with less than 90 days of books before them: {count}. They couldn’t be compared with the past year.',
    'controlFindings.page.cannot.noPostingTime': 'Entries without a recorded posting time: {count}. Whether they were posted late couldn’t be checked.',
    'controlFindings.page.cannot.genericItem': 'Bill lines on a general item: {count}. Their prices couldn’t be compared.',
    'controlFindings.page.population.title': 'What was examined',
    'controlFindings.page.population.bills': 'Bills: {count} (and {drafts} drafts)',
    'controlFindings.page.population.payments': 'Payments: {count}',
    'controlFindings.page.population.entries': 'Manual entries: {count}, of which {supported} with their source',
    'controlFindings.page.population.lines': 'Bill lines priced: {count}',
    // Task fa3 (issue 246 round 3): depreciation a draft may book twice.
    'fixedAssetWarning.title': 'Depreciation may be booked twice',
    'fixedAssetWarning.titleBasis':
      "This draft's depreciation no longer matches the register",
    'fixedAssetWarning.unlinked':
      'Entries naming no fixed asset hold {amount} on this account. If any of it is depreciation for {assets}, this draft books it a second time.',
    'fixedAssetWarning.unlinkedMaybe':
      "Entries naming no fixed asset hold {amount} on this account. If any of it is depreciation for {assets}, this draft may book it a second time; it can't be told, as the draft may already count some of it (see below).",
    'fixedAssetWarning.inBatch':
      '{amount} of it is in drafts of this batch, not posted yet: they post under the same decision.',
    'fixedAssetWarning.entry': '{date}: {amount}',
    'fixedAssetWarning.entryInBatch':
      '{date}: {amount}, in this batch, not posted yet',
    'fixedAssetWarning.entryPartial':
      '{date}: {amount} still naming no asset ({unnamed}, of which a match took {matched})',
    'fixedAssetWarning.showMore': 'Show more entries ({count})',
    'fixedAssetWarning.showFewer': 'Show fewer entries',
    'fixedAssetWarning.beyond':
      'More entries ({count}) on the Fixed asset register',
    'fixedAssetWarning.basis.needs':
      '{asset}: this draft books {drafted}, but its schedule needs {due} to {date}: {schedule} by its schedule, less {booked} booked or drafted for it to {date} outside this draft.',
    'fixedAssetWarning.basis.nothing':
      '{asset}: this draft books {drafted}, but nothing more is due for it to {date}: its schedule reaches {schedule}, and {booked} is already booked or drafted for it to {date} outside this draft.',
    'fixedAssetWarning.basis.beyond':
      '{asset}: this draft books {drafted}, but nothing more is due for it to {date}: {booked} is already booked or drafted for it to {date} outside this draft, {beyond} more than the {schedule} its schedule reaches.',
    'fixedAssetWarning.basis.notInService':
      '{asset}: this draft books {drafted}, but the asset is in service only from {inService}, so nothing is due for it to {date}.',
    'fixedAssetWarning.basis.openingCovers':
      '{asset}: this draft books {drafted}, but its opening balance on {opening} already covers {date}, so nothing is due for it.',
    'fixedAssetWarning.basis.disposed':
      '{asset}: this draft books {drafted}, but it was disposed of on {disposalDate} ({entry}), so nothing more is due for it.',
    'fixedAssetWarning.basis.disposalDrafted':
      '{asset}: this draft books {drafted}, but its disposal is drafted for {disposalDate} ({entry}) and books its depreciation to that date, so nothing more is due for it here.',
    'fixedAssetWarning.basis.laterPart':
      '{asset}: this draft books {drafted}, but it needs {due}: {left} is due for it to {date}, and depreciation dated later (named below) already holds {held} of it.',
    'fixedAssetWarning.basis.laterAll':
      '{asset}: this draft books {drafted}, but nothing more is needed: {left} is due for it to {date}, and depreciation dated later (named below) already holds all of it.',
    'fixedAssetWarning.basis.laterOver':
      '{asset}: this draft books {drafted}, but nothing more is needed: {left} is due for it to {date}, but with the depreciation dated later (named below) it is already {beyond} above its schedule.',
    'fixedAssetWarning.basis.why':
      "Something changed after this draft was made: a match lapsed, an entry naming the asset was posted, drafted or cancelled, or the asset's details changed. Open drafts naming the asset, dated up to this draft's date, count as booked.",
    'fixedAssetWarning.basis.whyLater':
      "Something changed after this draft was made (a match lapsed, an entry naming the asset was posted, drafted or cancelled, or the asset's details changed), or drafting counted depreciation for the asset dated after this draft (named below), as older versions of Pacioli did. Open drafts naming the asset, dated up to this draft's date, count as booked.",
    'fixedAssetWarning.basis.unnamedAlso':
      'Entries naming no fixed asset are on this account too.',
    'fixedAssetWarning.wayOut.label': 'What to do',
    'fixedAssetWarning.wayOut.factDrafts':
      'Depreciation drafts dated after this one name {assets} ({entries}): while any of them is open, no match can be recorded.',
    'fixedAssetWarning.wayOut.factPosted':
      'Depreciation for {assets} dated after this draft is already posted ({entries}). Drafting the month again takes it into account.',
    'fixedAssetWarning.wayOut.factDraftsCounted':
      'Depreciation drafts dated after this one name {assets} ({entries}). Drafting the month again takes them into account.',
    'fixedAssetWarning.wayOut.checkEntries':
      'Check first what the amounts listed above, which name no fixed asset, are for.',
    'fixedAssetWarning.wayOut.ifNotTheirs.approval':
      'If none of them is depreciation for {assets}, this draft can be approved.',
    'fixedAssetWarning.wayOut.ifNotTheirs.batch':
      'If none of them is depreciation for {assets}, this note is no reason to reject the batch.',
    'fixedAssetWarning.wayOut.ifNotTheirs.draft':
      'If none of them is depreciation for {assets}, this draft can stay as it is.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.approval':
      "If any of them is, reject this request and go on with the next steps. Rejecting doesn't discard the draft.",
    'fixedAssetWarning.wayOut.ifTheirs.reject.batch':
      'If any of them is, reject this batch and go on with the next steps. It returns every document in it and discards none.',
    'fixedAssetWarning.wayOut.ifTheirs.reject.draft':
      'If any of them is, go on with the next steps. If this draft waits for approval, have that request rejected.',
    'fixedAssetWarning.wayOut.ifTheirs.rejectLater.draft':
      'If any of them is, go on with the next steps. If this draft or the later ones wait for approval, have those requests rejected.',
    'fixedAssetWarning.wayOut.checkLater':
      'Check the later entries named above first: if one of them books too much, have it corrected, and this draft may be right as it is.',
    'fixedAssetWarning.wayOut.ifNotRight.reject.approval':
      "Only if this draft still isn't right after that, reject this request and go on with the next steps. Rejecting doesn't discard the draft.",
    'fixedAssetWarning.wayOut.ifNotRight.reject.batch':
      "Only if this draft still isn't right after that, reject this batch and go on with the next steps. It returns every document in it and discards none.",
    'fixedAssetWarning.wayOut.ifNotRight.reject.draft':
      "Only if this draft still isn't right after that, go on with the next steps. If it waits for approval, have that request rejected.",
    'fixedAssetWarning.wayOut.ifNotRight.rejectLater.draft':
      "Only if this draft still isn't right after that, go on with the next steps. If it or the later ones wait for approval, have those requests rejected.",
    'fixedAssetWarning.wayOut.reject.approval':
      "Reject this request. Rejecting doesn't discard the draft.",
    'fixedAssetWarning.wayOut.reject.batch':
      'Reject this batch. It returns every document in it and discards none.',
    'fixedAssetWarning.wayOut.reject.draft':
      'If this draft waits for approval, have that request rejected.',
    'fixedAssetWarning.wayOut.rejectLater.draft':
      'If this draft or the later ones wait for approval, have those requests rejected.',
    'fixedAssetWarning.wayOut.discardAsk':
      'Have the draft discarded: while it is open, no match can be recorded.',
    'fixedAssetWarning.wayOut.discardSelf':
      'Discard the draft: while it is open, no match can be recorded.',
    'fixedAssetWarning.wayOut.discardLaterAsk':
      'Have this draft and those later drafts discarded: while this one is open, no match can be recorded. Discarding only this draft is not enough.',
    'fixedAssetWarning.wayOut.discardLaterSelf':
      'Discard this draft and those later drafts: while this one is open, no match can be recorded. Discarding only this draft is not enough.',
    'fixedAssetWarning.wayOut.match':
      'Match the entries to their assets on the Fixed asset register, or have an accountant cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several).',
    'fixedAssetWarning.wayOut.matchPosted':
      'Match the posted entries to their assets on the Fixed asset register, or have an accountant cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several).',
    'fixedAssetWarning.wayOut.batchDrafts':
      "The drafts of this batch that name no asset can't be matched while they are drafts: have each corrected to name the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several), or taken out of the batch (posted on its own, then matched), before the batch is requested again.",
    'fixedAssetWarning.wayOut.again': 'Then draft the month again.',
    'fixedAssetWarning.wayOut.againInOrder':
      'Then draft the months again in date order, this one first.',
    'fixedAssetWarning.laterEntry': '{name} ({date}, {amount})',
    'fixedAssetWarning.laterEntryMatch':
      '{name} ({date}, {amount}, matched to it)',
    'fixedAssetWarning.register': 'Open the Fixed asset register',
    'fixedAssetWarning.checked':
      'This note was last checked {time}. It is checked again each time Approve is pressed.',
    'fixedAssetWarning.checkedDraft': 'This note was last checked {time}.',
    'fixedAssetWarning.unavailableTitle': "Depreciation couldn't be checked",
    'fixedAssetWarning.unavailable':
      "Whether this draft books depreciation a second time couldn't be checked. That doesn't mean there is nothing to check: look at the Fixed asset register before approving.",
    'fixedAssetWarning.changed.appeared':
      'A depreciation warning appeared since this note was last checked. Nothing was sent: read it, then press Approve again.',
    'fixedAssetWarning.changed.changed':
      'The depreciation warning changed since this note was last checked. Nothing was sent: read it, then press Approve again.',
    'fixedAssetWarning.changed.gone':
      'The depreciation warning is gone since this note was last checked. Nothing was sent: press Approve again to go on.',
    'fixedAssetWarning.changed.unavailable':
      "The depreciation warning couldn't be checked. Nothing was sent: read the note, then press Approve again.",
    'fixedAssetWarning.batchIn':
      'Drafts in this batch whose depreciation may be booked twice ({count}), each with its note below:',
    'fixedAssetWarning.batchUnavailable':
      "Drafts whose depreciation couldn't be checked ({count}), each with its note below:",
    'receiptDiscount.stock':
      "This invoice's discount is on goods received with {receipt}. It clears them at the receipt's price and takes the discount off what they cost: {inStock} off the goods still in stock.",
    'receiptDiscount.sold':
      "This invoice's discount is on goods received with {receipt}. It clears them at the receipt's price and takes the discount off what they cost: {sold} off the cost of the goods already sold.",
    'receiptDiscount.both':
      "This invoice's discount is on goods received with {receipt}. It clears them at the receipt's price and takes the discount off what they cost: {inStock} off the goods still in stock and {sold} off the cost of those already sold.",
    'receiptDiscount.stockPosted':
      "This invoice's discount was on goods received with {receipt}. It cleared them at the receipt's price and took the discount off what they cost: {inStock} off the goods still in stock.",
    'receiptDiscount.soldPosted':
      "This invoice's discount was on goods received with {receipt}. It cleared them at the receipt's price and took the discount off what they cost: {sold} off the cost of the goods already sold.",
    'receiptDiscount.bothPosted':
      "This invoice's discount was on goods received with {receipt}. It cleared them at the receipt's price and took the discount off what they cost: {inStock} off the goods still in stock and {sold} off the cost of those already sold.",
    'receiptDiscount.row':
      "{item} at {location}: {left} of {units} still in stock",
    'receiptDiscount.why':
      "Vietnamese accounting takes a discount on goods bought off what the goods cost.",
    'receiptDiscount.corrects':
      "This entry corrects {invoice}. That invoice was posted before Pacioli took a discount before tax off what goods cost, so its discount on goods received with {receipt} stayed on goods received not yet invoiced. This entry clears it, and takes it off the goods still in stock and the cost of those already sold:",
    'receiptDiscount.correctsPosted':
      "This entry corrected {invoice}. That invoice was posted before Pacioli took a discount before tax off what goods cost, so its discount on goods received with {receipt} stayed on goods received not yet invoiced. This entry cleared it, and took it off the goods still in stock and the cost of those already sold:",
    'receiptDiscount.correctionRow':
      "{item} at {location}: {inStock} off the {left} of {units} units still in stock, {sold} off the cost of goods sold",
    'receiptDiscount.note':
      "This debit note takes back {rated} of the units received with {receipt} at the receipt's price: they didn't go back to the supplier at the price less the discount. So it clears goods received not yet invoiced at the full price, and their discount goes back onto what they cost: {where}.",
    'receiptDiscount.notePosted':
      "This debit note took back {rated} of the units received with {receipt} at the receipt's price: they hadn't gone back to the supplier at the price less the discount. So it cleared goods received not yet invoiced at the full price, and their discount went back onto what they cost: {where}.",
    'receiptDiscount.noteFor':
      'This debit note is for goods received with {receipt}.',
    'receiptDiscount.noteForPosted':
      'This debit note was for goods received with {receipt}.',
    'receiptDiscount.noteStays':
      '{noted} of its units are still in stock. They keep their value there until they go back to the supplier, and goods received not yet invoiced (3389) holds that value until then.',
    'receiptDiscount.noteStaysPosted':
      '{noted} of its units were still in stock when it posted. They keep their value there until they go back to the supplier, and goods received not yet invoiced (3389) holds that value until then.',
    'receiptDiscount.noteAtNet':
      "{atNet} of its units went back to the supplier at the price less the discount already, so they are taken back at that price.",
    'receiptDiscount.otherLineMore':
      'When the goods went back, Pacioli took them from another line of the bill than this note is for. So the goods you kept, sold or used cost {amount} more.',
    'receiptDiscount.otherLineLess':
      'When the goods went back, Pacioli took them from another line of the bill than this note is for. So the goods you kept, sold or used cost {amount} less.',
    'receiptDiscount.returnLineMore':
      'The debit note was for goods of another line of the bill, and not enough of those were in stock here. So the goods you kept, sold or used cost {amount} more.',
    'receiptDiscount.returnLineLess':
      'The debit note was for goods of another line of the bill, and not enough of those were in stock here. So the goods you kept, sold or used cost {amount} less.',
    'receiptDiscount.returnFor':
      'This return sends back goods received with {receipt}.',
    'receiptDiscount.returnForPosted':
      'This return sent back goods received with {receipt}.',
    'receiptDiscount.billFor':
      'This bill is for goods received with {receipt}.',
    'receiptDiscount.billForPosted':
      'This bill was for goods received with {receipt}.',
    'receiptDiscount.billLineMore':
      'Goods went back to the supplier before this bill came, at another price than the goods that this bill leaves out. So the goods you kept, sold or used cost {amount} more.',
    'receiptDiscount.billLineLess':
      'Goods went back to the supplier before this bill came, at another price than the goods that this bill leaves out. So the goods you kept, sold or used cost {amount} less.',
    'receiptDiscount.whereStock':
      "{inStock} onto the goods still in stock",
    'receiptDiscount.whereSold':
      "{sold} onto the cost of the goods already sold",
    'receiptDiscount.whereBoth':
      "{inStock} onto the goods still in stock and {sold} onto the cost of those already sold",
    'receiptDiscount.return':
      "This return sends back goods received with {receipt}, whose invoice took a discount off what they cost. Units not yet invoiced go back first, at the receipt's price; then invoiced ones, at the price less their discount:",
    'receiptDiscount.returnPosted':
      "This return sent back goods received with {receipt}, whose invoice took a discount off what they cost. Units not yet invoiced went back first, at the receipt's price; then invoiced ones, at the price less their discount:",
    'receiptDiscount.returnRow':
      "{item}: {unbilled} not yet invoiced at {rate}, {billed} invoiced at {net}",
    'receiptDiscount.back':
      "{back} of the discount is on units already sent back to the supplier: it stays on goods received not yet invoiced until the debit note takes them back.",
    'receiptDiscount.preview':
      "A preview: how Vietnamese rules apply here is still being confirmed (VN-Q12).",
    'receiptDiscount.vatBill':
      'This bill’s VAT is part of what the goods received with {receipt} cost, less any discount on it. It changes their cost by: {where}.',
    'receiptDiscount.vatBillPosted':
      'This bill’s VAT is part of what the goods received with {receipt} cost, less any discount on it. It changed their cost by: {where}.',
    'receiptDiscount.vatNote':
      'This debit note takes back {rated} of the units received with {receipt}, and with them the VAT their bill added to their cost. It changes the cost by: {where}.',
    'receiptDiscount.vatNotePosted':
      'This debit note took back {rated} of the units received with {receipt}, and with them the VAT their bill added to their cost. It changed the cost by: {where}.',
    'receiptDiscount.vatNoteAtNet':
      '{atNet} of its units went back to the supplier at the price with that VAT already, so they are taken back at that price.',
    'receiptDiscount.vatInStock':
      '{amount} on the goods still in stock',
    'receiptDiscount.vatSold':
      '{amount} in the cost of goods sold',
    'receiptDiscount.vatIssued':
      '{amount} on {account}',
    'receiptDiscount.vatMade':
      '{amount} in goods in stock made of them',
    'receiptDiscount.follows':
      "This invoice's discount is on goods received with {receipt}. It clears them at the receipt's price and takes the discount off what they cost, wherever they are now: {where}.",
    'receiptDiscount.followsPosted':
      "This invoice's discount was on goods received with {receipt}. It cleared them at the receipt's price and took the discount off what they cost, wherever they were then: {where}.",
    'receiptDiscount.where':
      "Where the discount goes: {where}.",
    'receiptDiscount.notExpense':
      "{account} isn't an expense account. If this cost is being spread over months, or is part of an asset, the schedule or the asset doesn't change by itself: ask your accountant.",
    'receiptDiscount.vatBack':
      '{back} is on units already sent back to the supplier: it stays on goods received not yet invoiced until the debit note takes them back.',
    'receiptDiscount.vatBillNone':
      'This bill’s VAT is part of what the goods received with {receipt} cost, less any discount on it. It changes nothing in their cost.',
    'receiptDiscount.vatBillNonePosted':
      'This bill’s VAT is part of what the goods received with {receipt} cost, less any discount on it. It changed nothing in their cost.',
    'receiptDiscount.none':
      'This invoice’s discount is on goods received with {receipt}. It changes nothing in what they cost.',
    'receiptDiscount.nonePosted':
      'This invoice’s discount is on goods received with {receipt}. It changed nothing in what they cost.',
    'receiptDiscount.vatCleared':
      '{cleared} is in the cost of these goods already: the debit note left it there. For that part, this bill only clears goods received not yet invoiced (3389).',
    'receiptDiscount.cleared':
      '{cleared} of the discount is off the cost of these goods already: the debit note left it so. For that part, this invoice only clears goods received not yet invoiced (3389).',
    'receiptDiscount.vatCarried':
      '{amount} of this goes to the cost of the goods sold or used: it is VAT of the units you keep, which the goods sent back carried.',
    'receiptDiscount.vatCarriedPosted':
      '{amount} of this went to the cost of the goods sold or used: it is VAT of the units you kept, which the goods sent back carried.',
    'receiptDiscount.carried':
      'This takes {amount} off the cost of the goods sold or used: it is discount on the units you keep, which the goods sent back carried.',
    'receiptDiscount.carriedPosted':
      'This took {amount} off the cost of the goods sold or used: it is discount on the units you kept, which the goods sent back carried.',
    'receiptDiscount.vatReturn':
      'This return sends back goods received with {receipt}, whose bill added its VAT to what they cost. Units not yet invoiced go back first, at the receipt’s price; then invoiced ones, at the price with their VAT:',
    'receiptDiscount.vatReturnPosted':
      'This return sent back goods received with {receipt}, whose bill added its VAT to what they cost. Units not yet invoiced went back first, at the receipt’s price; then invoiced ones, at the price with their VAT:',
    'stock.col.balanceQuantity': 'Quantity after',
    'stock.col.balanceValue': 'Value after',
    'stock.col.document': 'Document',
    'stock.col.refPrice': 'Reference price',
    'stock.total': 'Total',
    'stock.asAtMethod': 'As at {date}; valued by {method}.',
    'stock.toTie': 'Compare with the ledger',
    'stock.toBalance': 'The stock balance',
    'stock.fromDate': 'From',
    'stock.toDate': 'To',
    'stock.entries': 'Stock entries',
    'keepsCost.title':
      'Later documents that keep their cost',
    'keepsCost.cameIn':
      'If {doc} is cancelled, these keep a cost that counted it:',
    'keepsCost.wentOut':
      'Without {doc}, these would have cost something else. They keep the cost they have:',
    'keepsCost.row':
      '{doc}: {cost}.',
    'keepsCost.why.INVOICED':
      'It stays because it was invoiced ({invoices}).',
    'keepsCost.why.TILL_SALE':
      'It stays because it is a sale at the till.',
    'keepsCost.why.RETURNED':
      'It stays because goods of it were returned.',
    'keepsCost.why.CLOSED':
      'It stays because the books are closed up to {date}.',
    'keepsCost.why.USED_BY':
      'It keeps its cost because its goods went on into {by}, which stays.',
    'keepsCost.why.CAME_THROUGH':
      'It keeps its cost because its goods came through {by}, which stays.',
    'keepsCost.why.BILL_STANDS':
      "It stays because {by}, which stays, put its VAT, its discount or its correction of a cancelled bill's VAT where this document sent the goods.",
    'keepsCost.why.GOODS_WENT_OUT':
      'Nothing has to be done again for it.',
    'keepsCost.showAll':
      'Show all ({count})',
    'keepsCost.more':
      'There are {total} in all; {count} aren’t listed here.',
    'keepsCost.evensOut':
      'If a cost is wrong, the stock left is wrong by the same amount the other way, and later sales even it out.',
    'keepsCost.noneLeft':
      'If no goods are left, that amount stays on the stock account until more come in. Ask your accountant about it before the year end.',
    'keepsCost.noJournal':
      'Don’t correct it with a journal entry: the stock account would no longer match the stock.',
    'keepsCost.yearEnd':
      'If goods will be left at the year end, ask your accountant whether to take the stock out and bring it back at its right prices.',
    'partOfInvoice.title': 'One invoice for several deliveries',
    'partOfInvoice.is':
      'VAT invoice {series} {number} is entered in parts, one for each delivery: {parts}.',
    'partOfInvoice.together': 'Together they come to {amount}, VAT included.',
    'partOfInvoice.compare':
      'Compare this with the supplier’s invoice before you approve. If it is less, a delivery may still be missing; if it is more, don’t approve.',
    'notByBank.title':
      'Purchases of 5 million đồng or more, VAT included, not paid by bank',
    'notByBank.unchanged':
      'The form’s figures aren’t changed. Give this list to your accountant before you use the return.',
    'notByBank.off.vat':
      'VAT that may not be deductible: {amount}',
    'notByBank.off.cost':
      'Paid in cash in {year}, may not be deductible: {amount}',
    'notByBank.off.costBefore':
      'Paid in cash in {year}: {amount}. If these goods, assets or prepaid costs only became a cost in {next}, that part belongs here too; for an asset, in every year it is depreciated.',
    'notByBank.back':
      'VAT that can be deducted again: {amount}',
    'notByBank.toCheck':
      'To check, not added up',
    'notByBank.toCheckYear':
      'To check for {year}, not added up',
    'notByBank.undated':
      'Unpaid, without a due date, so Pacioli can’t tell the period: {count}',
    'notByBank.row':
      '{bill} of {day}, {party}: {why}.',
    'notByBank.rowNumbered':
      '{bill} (invoice {number}) of {day}, {party}: {why}.',
    'notByBank.itsVat':
      'VAT {amount}',
    'notByBank.itsCost':
      'Cost {amount}',
    'notByBank.method':
      '(the payment’s method says {method})',
    'notByBank.showAll':
      'Show the other {count}',
    'notByBank.lostVat':
      'VAT that can’t be deducted because of cash isn’t a deductible cost either.',
    'notByBank.limits':
      'This is how the books stand today. Pacioli reads which account the money left. It can’t see cash paid into the supplier’s own bank account, which counts as cash, or a due date in the contract that differs from the bill’s, unless somebody entered it on Pacioli’s VAT return page. Some cash purchases from people in disadvantaged areas are allowed for income tax. Purchases entered only as a journal entry aren’t listed.',
    'notByBank.limitsHousehold':
      'This is how the books stand today. Pacioli reads which account the money left. It can’t see cash paid into the supplier’s own bank account, which counts as cash. Purchases entered only as a journal entry aren’t listed.',
    'notByBank.unread':
      'Pacioli names purchases not paid by bank only in books kept in đồng, so these weren’t checked.',
    'notByBank.reason.paidInCash':
      'paid in cash on {on}',
    'notByBank.reason.pastDue':
      'due on {due} and not paid by bank',
    'notByBank.reason.paidByBankLater':
      'paid by bank on {on}, after its due date',
    'notByBank.reason.noDueDate':
      'no due date, so the period isn’t known',
    'notByBank.reason.otherAccount':
      'settled on {on} through {account}, which doesn’t say cash or bank',
    'notByBank.reason.otherAccountWithCash':
      'settled on {on} by an entry partly in cash ({account}), so Pacioli can’t tell how. To answer, the entry has to be split',
    'notByBank.reason.writtenOff':
      'partly written off on {on}',
    'notByBank.reason.paymentNamesNoBill':
      'due on {due}; a payment to this supplier names no bill and may be for this one',
    'notByBank.reason.paymentNamesNoBillUndated':
      'no due date; a payment to this supplier names no bill and may be for this one',
    'notByBank.reason.debitNote':
      'under 5 million only because of a debit note',
    'notByBank.reason.olderRule':
      'from before the 5 million rule, so an older limit may apply',
    'notByBank.reason.householdRule':
      'from before the rule of 5 March 2026, and the decree doesn’t say whether it counts for the whole year',
    'notByBank.namesNoBill': 'Cash, or money that may have been cash, paid to a supplier without naming a bill: {count}. It may be for a purchase of 5 million đồng or more that isn’t shown as paid.',
    'notByBank.namesNoBillRow': '{party}: {amount} in cash, last on {on} ({documents}).',
    'notByBank.namesNoBillUnclear': '{party}: {amount}, last on {on}, at least partly from an account that doesn’t say cash or bank ({documents}).',
    'purchaseAnswer.openPaid': 'Say how it was paid',
    'purchaseAnswer.openPaidLabel': 'Say how {bill} was paid',
    'purchaseAnswer.openDue': 'Give the due date in the contract',
    'purchaseAnswer.openDueLabel': 'Give the due date in the contract for {bill}',
    'purchaseAnswer.askPaid': 'How did {document} pay {bill}?',
    'purchaseAnswer.askDue': 'When was {bill} due by contract?',
    'purchaseAnswer.noneFits': 'If none of these fits, for example because you paid from your private account, don’t answer: the bill stays to check.',
    'purchaseAnswer.how.bank': 'From our bank account, by transfer or card',
    'purchaseAnswer.how.cash': 'In cash, also if paid into their bank account',
    'purchaseAnswer.how.setOffGoods': 'Set off against goods or services we sold them',
    'purchaseAnswer.how.setOffDebt': 'Set off against a loan or other money they owed us',
    'purchaseAnswer.how.thirdParty': 'A third party paid, or was paid',
    'purchaseAnswer.how.employee': 'An employee paid, and we paid them back',
    'purchaseAnswer.needs.setOffGoods': 'This counts as paid without cash if the contract provides for it and both sides signed a reconciliation. If the set-off went through a third party, all three signed the minutes.',
    'purchaseAnswer.needs.setOffDebt': 'This counts as paid without cash if the contract provides for it. For a loan, the written loan contract was made before, and the money went from the lender’s account to the borrower’s.',
    'purchaseAnswer.needs.thirdParty': 'This counts as paid without cash if the written contract provides for it, the third party operates lawfully, and the payment itself was made without cash.',
    'purchaseAnswer.needs.employee': 'This counts as paid without cash if the company’s rules allow it, the employee paid without cash, and the company paid the employee back without cash.',
    'purchaseAnswer.needsAll': 'If one of these points is missing, don’t answer: the bill stays to check.',
    'purchaseAnswer.when.date': 'On this day',
    'purchaseAnswer.when.after': 'A number of days after the invoice, also for this supplier’s other bills without a due date',
    'purchaseAnswer.when.none': 'No due date was agreed',
    'purchaseAnswer.noneNote': 'The bill stays to check: ask your accountant whether its VAT has to come off, and on which return.',
    'purchaseAnswer.dueDate': 'Due date in the contract',
    'purchaseAnswer.day.setOffGoods': 'Day the reconciliation or the minutes were signed',
    'purchaseAnswer.day.setOffDebt': 'Day the set-off was signed',
    'purchaseAnswer.day.thirdParty': 'Day on the bank document',
    'purchaseAnswer.day.employee': 'Day the employee was paid back',
    'purchaseAnswer.days': 'Days after the invoice',
    'purchaseAnswer.forBills': 'Bills of {party} this is for: {count}',
    'purchaseAnswer.most': 'At most {most} bills at a time: the first {most} are ticked. Answer for the others after this.',
    'purchaseAnswer.bill': '{bill} of {day}, {amount}',
    'purchaseAnswer.billDue': '{bill} of {day}, {amount}: due on {due}',
    'purchaseAnswer.inWriting': 'This is in a written contract or annex, signed before the bill was due. If an annex moved the due date, it was signed before the old one.',
    'purchaseAnswer.papers': 'Which contract or papers show it',
    'purchaseAnswer.changesNothing': 'Your answer is recorded with your name. It moves the bill in these lists. It changes no figure of a return and posts nothing.',
    'purchaseAnswer.save': 'Save the answer',
    'purchaseAnswer.cancel': 'Cancel',
    'purchaseAnswer.saved': 'Answer saved for {bills}.',
    'purchaseAnswer.undone': 'The answer for {bill} was taken back. The lists no longer go by it.',
    'purchaseAnswer.notSaved': 'Nothing was saved. {why}',
    'purchaseAnswer.wrong.choose': 'Choose an answer.',
    'purchaseAnswer.wrong.day': 'Enter the day.',
    'purchaseAnswer.wrong.dayRange': 'The day can’t be after today.',
    'purchaseAnswer.wrong.dueRange': 'The due date can’t be before the invoice.',
    'purchaseAnswer.wrong.days': 'Enter a number of whole days, up to 3650.',
    'purchaseAnswer.wrong.bills': 'Choose at least one bill.',
    'purchaseAnswer.wrong.writing': 'Only a day in a written contract or annex counts, signed before the bill was due. An annex signed after the old due date doesn’t count. Without one that counts, the bill stays to check.',
    'purchaseAnswer.wrong.most': 'Choose at most {most} bills.',
    'purchaseAnswer.wrong.papers': 'Say which contract or papers show it.',
    'purchaseAnswer.answered': 'Bills that go by an answer: {count}',
    'purchaseAnswer.answeredRow': '{bill} of {day}, {party}: {said} {by}',
    'purchaseAnswer.said.agreed': 'due on {due} by contract.',
    'purchaseAnswer.said.noneAgreed': 'no due date was agreed.',
    'purchaseAnswer.said.bank': '{amount} paid by bank with {document}.',
    'purchaseAnswer.said.cash': '{amount} paid in cash with {document}.',
    'purchaseAnswer.said.setOffGoods': '{amount} set off against goods or services on {on}, {document}.',
    'purchaseAnswer.said.setOffDebt': '{amount} set off against a loan or debt on {on}, {document}.',
    'purchaseAnswer.said.thirdParty': '{amount} paid through a third party on {on}, {document}.',
    'purchaseAnswer.said.employee': '{amount} paid by an employee, who was paid back on {on}, {document}.',
    'purchaseAnswer.said.restInCash': '{amount} paid in cash on {on} with {document} isn’t in these lists. Cash is allowed for it: after the set-off or the third party’s payment for {bills}, less than 5 million đồng was left to pay.',
    'purchaseAnswer.byPerson': 'Answered by {by}.',
    'purchaseAnswer.byDelegate': 'Answered by the Delegate {by}.',
    'purchaseAnswer.withPapers': 'Papers: {papers}',
    'purchaseAnswer.undo': 'Take back',
    'purchaseAnswer.undoLabel': 'Take back the answer for {bill}',
    'notByBank.show': 'Show bills',
    'notByBank.hide': 'Hide bills',
    'notByBank.count.paidInCash': 'Bills paid in cash: {count}',
    'notByBank.count.pastDue': 'Past due and not paid by bank: {count}',
    'notByBank.count.paidByBankLater': 'Paid by bank after the due date: {count}',
    'notByBank.count.noDueDate': 'Without a due date: {count}',
    'notByBank.count.otherAccount': 'Settled through another account: {count}',
    'notByBank.count.writtenOff': 'Partly written off: {count}',
    'notByBank.count.paymentNamesNoBill': 'With a payment that names no bill: {count}',
    'notByBank.count.debitNote': 'Under 5 million only because of a debit note: {count}',
    'notByBank.count.olderRule': 'An older limit may apply: {count}',
    'notByBank.count.householdRule': 'From before 5 March 2026: {count}',
    'home.payByBank.title.one': '{count} bill to pay by bank',
    'home.payByBank.title.other': '{count} bills to pay by bank',
    'home.payByBank.unit': 'next bank-payment deadline',
    'home.payByBank.late': 'Past due: {count}.',
    'home.payByBank.soon': 'Due soon: {count}.',
    'home.payByBank.vat': 'VAT that may come off: {amount} đồng.',
    'home.payByBank.drafted': 'A bank payment is already entered for: {count}.',
    'home.payByBank.action': 'Review bills',
    'home.unchecked.payByBank': 'bills to pay by bank',
    'notByBank.inTime': 'Still in time to pay by bank: {count}. VAT that may come off: {amount}',
    'notByBank.lateNote': 'Past due: if you pay these bills by bank by {last}, no VAT comes off this return for them. If you pay by bank later, their VAT comes off this return and can be deducted in the period you pay. What you pay in cash can’t be deducted.',
    'notByBank.maybePaid': 'A payment to this supplier names no bill and may be for this one: check that before you pay.',
    'notByBank.maybePaidTitle': 'May already be paid, so check before you pay. Not added up: {count}',
    'notByBank.laterReturn': 'It is due after this return’s period. If it isn’t paid by bank in time, its VAT comes off a later return.',
    'notByBank.draft.bank': 'Draft {document} pays it by bank.',
    'notByBank.draft.cash': 'Draft {document} pays it in cash. The VAT on what you pay in cash can’t be deducted.',
    'notByBank.draft.unknown': 'Draft {document} pays it from an account that doesn’t say cash or bank.',
    'notByBank.draftPart.bank': 'Draft {document} pays only {amount} of it by bank.',
    'notByBank.draftPart.cash': 'Draft {document} pays {amount} of it in cash. The VAT on what you pay in cash can’t be deducted.',
    'notByBank.draftPart.unknown': 'Draft {document} pays {amount} of it from an account that doesn’t say cash or bank.',
    'notByBank.posted.bank': '{document}, posted with the date {date}, pays {amount} by bank.',
    'notByBank.posted.cash': '{document}, posted with the date {date}, pays {amount} in cash. The VAT on what you pay in cash can’t be deducted.',
    'notByBank.posted.unknown': '{document}, posted with the date {date}, pays {amount} from an account that doesn’t say cash or bank.',
    'notByBank.paysLate': 'It is dated {date}, but this bill should be paid by bank by {by}.',
    'notByBank.reason.dueSoon': 'due on {due}; pay it by bank by then',
    'notByBank.reason.offTwicePastDue': 'goods sent back on {on}. Of the VAT that this return takes off for them, {amount} may already have come off because the bill was past due. Ask your accountant before you file, so that it doesn’t come off twice',
    'notByBank.reason.offTwiceCash': 'goods sent back on {on}. Of the VAT that this return takes off for them, {amount} may already have come off because the bill was paid in cash. Ask your accountant before you file, so that it doesn’t come off twice',
    'notByBank.count.dueSoon': 'Due soon: {count}',
    'notByBank.count.offTwicePastDue': 'Sent back after their VAT came off, past due: {count}',
    'notByBank.count.offTwiceCash': 'Sent back after their VAT came off, paid in cash: {count}',
    'cashCost.title':
      'Paying this in cash may cost you tax',
    'cashCost.both':
      'VAT of {vat} may not be deductible, and {cost} may not count as a cost for income tax: a supplier’s bills of one day come to 5 million đồng or more.',
    'cashCost.vat':
      'VAT of {vat} may not be deductible: a supplier’s bills of one day come to 5 million đồng or more.',
    'cashCost.cost':
      '{cost} may not count as a cost for income tax: a supplier’s bills of one day come to 5 million đồng or more.',
    'cashCost.check':
      'Ask your accountant about the bills below: an older limit may apply, or only a debit note brings them under 5 million.',
    'cashCost.checkHousehold':
      'Ask your accountant about the bills below: they are from before the rule of 5 March 2026, and the decree doesn’t say whether it counts for the whole year, or only a debit note brings them under 5 million.',
    'cashCost.transfer':
      'If this hasn’t been paid yet, a transfer from the business’s bank account to the supplier’s account keeps it deductible. Cash paid into the supplier’s account counts as cash.',
    'cashCost.transferHousehold':
      'If this hasn’t been paid yet, a transfer from the business’s bank account to the supplier’s account keeps it a deductible cost. Cash paid into the supplier’s account counts as cash.',
    'cashCost.part':
      'Only the part paid by transfer stays deductible. The part already paid in cash doesn’t become deductible again.',
    'cashCost.partHousehold':
      'Only the part paid by transfer stays a deductible cost. The part already paid in cash doesn’t become deductible again.',
    'cashCost.bill':
      '{bill} of {day}, {party}: {amount} in cash.',
    'cashCost.sameDay':
      'Counted together with {bills} of the same day.',
    'citReturn.b4.cashSeen':
      'Paid in cash in {year}: {amount}, not included here.',
    'citReturn.b4.cashList':
      'See the bills',
    'dateGoes.title': 'Once cancelled, this entry can’t be entered again on its date',
    'dateGoes.upTo': '{account} has entries up to {date}.',
    'dateGoes.filed':
      'If a return or report with these figures is filed, ask your accountant first.',
    'dateGoes.replaced':
      '{replacement} is to replace this entry. Only one of the two may stay in the books, or the amount counts twice. If you keep this document, {replacement} must not be posted, or has to be cancelled if it is posted already.',
    'dateGoes.above':
      'Otherwise a new entry can correct most mistakes: ask your agent for one, and leave this request waiting. Once that entry is posted, choose “{keep}”: with the cancel too, the mistake would be corrected twice.',
    'discountGoes.title': 'Discount before tax',
    'discountGoes.above':
      "This bill has a discount before tax. Pacioli can't enter that discount again yet. Ask your accountant before you approve.",
    'keptVat.above':
      'VAT can count twice in the cost of sales. Ask your accountant before you approve.',
    'keptVat.title': 'VAT of a cancelled bill',
    'beforeItsBill.title': 'Dated before a bill that was entered earlier',
    'beforeItsBill.titlePassed': 'Dated before goods that were entered earlier',
    'beforeItsBill.above':
      'If you post this, goods from a supplier’s bill can have a wrong cost: {bills}.',
    'beforeItsBill.see': 'See the details',
    'beforeItsBill.more': 'and {count} more',
    'costsNothing.below':
      '{item} at {location} goes out at a cost of 0: the stock there is worth less than nothing ({worth}).',
    'costsNothing.belowPosted':
      '{item} at {location} went out at a cost of 0: the stock there was worth less than nothing.',
    'costsNothing.madeUp':
      '{item} at {location} goes out at a cost of 0: its value made up for stock there that was worth less than nothing.',
    'costsNothing.madeUpPosted':
      '{item} at {location} went out at a cost of 0: its value made up for stock there that was worth less than nothing.',
    'costsNothing.several':
      'These goods go out at a cost of 0:',
    'costsNothing.severalPosted':
      'These goods went out at a cost of 0:',
    'costsNothing.belowRow':
      '{item} at {location}: the stock there is worth less than nothing ({worth})',
    'costsNothing.belowRowPosted':
      '{item} at {location}: the stock there was worth less than nothing',
    'costsNothing.madeUpRow':
      '{item} at {location}: its value made up for stock there that was worth less than nothing',
    'costsNothing.madeUpRowPosted':
      '{item} at {location}: its value made up for stock there that was worth less than nothing',
    'costsNothing.noAction':
      'The next goods in make up for it; you don’t have to do anything.',
    'costsNothing.noAmount':
      'That is why it posts no amount to the ledger.',
    'stock.refPriceHelp':
      'A shipment’s price is for reference only: it posts the stock’s cost, shown in its ledger lines.',
    'stock.movement.MaterialIssue': 'Material issue',
    'stock.movement.MaterialReceipt': 'Material receipt',
    'stock.movement.MaterialTransfer': 'Transfer',
    'stock.movement.Manufacture': 'Manufacture',
    'stock.valuation.FIFO': 'first in, first out (FIFO)',
    'stock.valuation.MovingAverage': 'moving average',
    // #22: the import source (approver pages) and the CSV imports page.
    'nav.csvImports': 'CSV imports',
    'importSource.from': 'Imported from {mapping}',
    'importSource.fromFile': 'Imported from a CSV file',
    'importSource.number': 'source number {number}',
    'importSource.on': 'on {date}',
    'importSource.unsigned':
      'Not part of what is approved: read from the import record.',
    'claimReceipts.without.one':
      '{count} of {lines} lines has no receipt (the remark says why).',
    'claimReceipts.without.other':
      '{count} of {lines} lines have no receipt (the remark says why).',
    'claimReceipts.onlyLine':
      'Its only line has no receipt (the remark says why).',
    'claimReceipts.batch.one':
      '{count} claim has lines without a receipt (see the documents below).',
    'claimReceipts.batch.other':
      '{count} claims have lines without a receipt (see the documents below).',
    'csvImports.title': 'CSV imports',
    'csvImports.intro':
      'The agent imports CSV files with a saved mapping (import_csv). This page shows the mappings and what was imported; it imports nothing.',
    'csvImports.mapping': 'Mapping',
    'csvImports.allMappings': 'All mappings',
    'csvImports.mappingsTitle': 'Saved mappings',
    'csvImports.noMappings':
      'No mapping is saved yet. The agent saves one with set_csv_mapping.',
    'csvImports.makes': 'Makes: {type}',
    'csvImports.type.Party': 'parties',
    'csvImports.type.Item': 'items',
    'csvImports.type.SalesInvoice': 'sales invoices (drafts)',
    'csvImports.type.PurchaseInvoice': 'purchase invoices (drafts)',
    'csvImports.delimiter': 'Separator: {value}',
    'csvImports.delimiter.comma': 'comma',
    'csvImports.delimiter.semicolon': 'semicolon',
    'csvImports.delimiter.tab': 'tab',
    'csvImports.dates': 'dates {format}',
    'csvImports.decimal': 'decimal sign "{sign}"',
    'csvImports.missing':
      'Required fields not mapped: {fields}. An import with this mapping is refused.',
    'csvImports.col.field': 'Field',
    'csvImports.col.from': 'From',
    'csvImports.col.notes': 'Notes',
    'csvImports.fromColumn': 'column "{column}"',
    'csvImports.fromConstant': 'always "{value}"',
    'csvImports.fromEmpty': 'left empty',
    'csvImports.inverted': 'sign reversed',
    'csvImports.ownDateFormat': 'dates {format}',
    'csvImports.historyTitle': 'Changes to {mapping}',
    'csvImports.added': 'Saved',
    'csvImports.changed': 'Changed',
    'csvImports.importsTitle': 'Imports',
    'csvImports.importCount.one': '{count} import',
    'csvImports.importCount.other': '{count} imports',
    'csvImports.importCountLatest': 'The latest {count} imports',
    'csvImports.noImports': 'Nothing has been imported yet.',
    'csvImports.col.when': 'When',
    'csvImports.col.mapping': 'Mapping',
    'csvImports.col.file': 'File',
    'csvImports.col.counts': 'Rows',
    'csvImports.col.documents': 'Made',
    'csvImports.dryRun': 'Dry run',
    'csvImports.noDocuments': 'none',
    'csvImports.lines.one': '{count} line',
    'csvImports.lines.other': '{count} lines',
    'csvImports.count.created.one': '{count} made',
    'csvImports.count.created.other': '{count} made',
    'csvImports.count.wouldCreate.one': '{count} would be made',
    'csvImports.count.wouldCreate.other': '{count} would be made',
    'csvImports.count.existing.one': '{count} already there',
    'csvImports.count.existing.other': '{count} already there',
    'csvImports.count.repeated.one': '{count} repeated in the file',
    'csvImports.count.repeated.other': '{count} repeated in the file',
    'csvImports.count.refused.one': '{count} refused',
    'csvImports.count.refused.other': '{count} refused',
    'csvImports.more.one': '{count} more',
    'csvImports.more.other': '{count} more',
    // #21: the till (lib/till.ts; the till routes, agent-tools/VIEW.md).
    'nav.till': 'Till',
    'nav.tillSell': 'Sell',
    'nav.tillClose': 'Close the till',
    'nav.tillSessions': 'Till sessions',
    'till.title': 'Till',
    'till.ownerRun': 'Anyone at this screen can approve.',
    'till.ownerRunNamed': 'Signed in as {name}.',
    'till.ownerRunHelp':
      'This till is signed in with the approver key, so it can approve and post as well as sell. Use it only in a shop the owner runs, and sign out before leaving it.',
    'till.toClose': 'Close the till',
    'till.toSessions': 'Till sessions',
    'till.toTill': 'Back to the till',
    'till.noTill':
      'No till is set up yet. A till is a POS profile with a cash account and its payment methods.',
    'till.pick': 'Till',
    'till.keys':
      'Keys: F2 scan or search · F4 total · F8 sale · F9 sale and print receipt · Esc clears the search.',
    'till.sessionLine': 'Session {session}, opened {at} by {cashier}',
    'till.salesCount.one': '{count} sale',
    'till.salesCount.other': '{count} sales',
    'till.open.title': 'Open {till}',
    'till.open.intro':
      'Count the cash in the drawer. Pacioli compares it with what the last session left: {amount}, the closing count of {session}.',
    'till.open.difference': 'Difference',
    'till.open.differenceHelp':
      'A difference is recorded with the opening, not posted. Nothing posts until the session’s closing is approved.',
    'till.open.send': 'Open the till',
    'till.open.introCashOut':
      'Count the cash in the drawer. Pacioli compares it with what the last session left: {amount}, the closing count of {session} less the {cashOut} taken out.',
    'till.open.introFirst':
      "Count the cash in the drawer. This is the till's first session, so there's no earlier count to compare it with.",
    'till.open.leftBy': 'Left by {session}',
    'till.open.differsMore':
      'The opening count is {amount} more than what {session} left ({expected}). It is recorded with the session.',
    'till.open.differsLess':
      'The opening count is {amount} less than what {session} left ({expected}). It is recorded with the session.',
    'till.diff.more': '{amount} more',
    'till.diff.less': '{amount} less',
    'till.diff.none': 'None',
    'till.session.openingDiffers':
      'Opening count {opening}: {difference} than {session} left ({expected}).',
    'till.session.openingSame':
      'Opening count {opening}: the same as what {session} left.',
    'till.session.openingFirst':
      "Opening count {opening}: the till's first session, so there's no earlier count to compare it with.",
    'till.count.denomination': 'Note or coin',
    'till.count.count': 'How many',
    'till.count.value': 'Value',
    'till.count.total': 'Counted',
    'till.updating': 'Updating the total…',
    'till.pay.cashReceived': '{method} received',
    'till.pay.quick': 'Quick cash amounts',
    'till.pay.quickLabel': 'Cash received: {amount}',
    'till.pay.exact': 'Exact {amount}',
    'till.pay.another': 'Pay another way:',
    'till.count.how': 'How to count',
    'till.count.byNote': 'By note',
    'till.count.byTotal': 'Total',
    'till.count.totalLabel': 'Cash counted in total',
    'till.count.totalBad':
      'Type the total as an amount, with no more decimals than the currency has.',
    'till.count.asTotal': 'Counted as a total: {amount}',
    'till.ownerRunAddCashier': 'Add a cashier',
    'till.ownerRunDismiss': 'Got it',
    'till.clear': 'Clear sale',
    'till.total.new': 'New total',
    'till.total.before': 'Previous total',
    'till.total.needCustomer': 'Choose a customer to see the total.',
    'till.total.fixLines': 'Fix the lines marked above to see the total.',
    'till.total.retry':
      'The total couldn’t be worked out. Press Total (F4) to try again.',
    'till.count.totalDigits': 'Type digits only, like 1180000.',
    'till.section.countsTotal': 'The count',
    'till.count.whole': 'Counts are whole numbers.',
    'till.scan.label': 'Scan or search an item',
    'till.scan.results': 'Items found',
    'till.scan.none': 'No item has the code or name “{code}”.',
    'till.scan.added': 'Added: {item}',
    'till.scan.available': '{quantity} {unit} available',
    'till.cart.empty': 'Nothing in this sale yet.',
    'till.cart.line': 'Line {n}',
    'till.cart.quantityOf': 'Quantity of {item}',
    'till.cart.rateOf': 'Rate of {item}',
    'till.cart.discountOf': 'Discount % on {item}',
    'till.cart.remove': 'Remove {item}',
    'till.col.item': 'Item',
    'till.col.quantity': 'Quantity',
    'till.col.rate': 'Rate',
    'till.col.discount': 'Discount %',
    'till.col.actions': 'Actions',
    'till.col.invoice': 'Invoice',
    'till.col.time': 'Time',
    'till.col.customer': 'Customer',
    'till.col.total': 'Total',
    'till.col.paidBy': 'Paid by',
    'till.col.method': 'Method',
    'till.col.account': 'Account',
    'till.col.opening': 'Opening',
    'till.col.taken': 'Taken',
    'till.col.refunded': 'Refunded',
    'till.col.expected': 'Expected',
    'till.col.session': 'Session',
    'till.col.till': 'Till',
    'till.col.cashier': 'Cashier',
    'till.col.opened': 'Opened',
    'till.col.closed': 'Closed',
    'till.col.sales': 'Sales',
    'till.col.status': 'Status',
    'till.col.tie': 'Ledger tie',
    'till.issue.empty': 'Add an item first.',
    'till.issue.quantity': 'The quantity must be a number above zero.',
    'till.issue.rate': 'The rate must be a number, zero or more.',
    'till.issue.discount': 'The discount is a percentage from 0 to 100.',
    'till.issue.stock': 'Only {available} {unit} available.',
    'till.customer': 'Customer',
    'till.customerRequiredDefault':
      'Choose a customer. This till’s default is “{name}”.',
    'till.wait.closing':
      "Session {session} is closed and waits for the owner's approval. Once the owner approves and posts it, you can open your own.",
    'till.wait.approved':
      'The closing of session {session} is approved. Once the owner posts it, you can open your own.',
    'till.wait.rejected':
      "The owner rejected the closing of session {session}. Ask the owner about it: you can open your own once it's approved and posted.",
    'till.wait.closingApprover':
      'Session {session} is closed. Approve its closing, then post it, and the till can open again.',
    'till.wait.approvedApprover':
      'The closing of session {session} is approved. Post it, and the till can open again.',
    'till.wait.rejectedApprover':
      "The closing of session {session} was rejected. Fix what's wrong, then ask for approval again on the session's page.",
    'till.wait.reviewClosing': 'Review the closing ({batch})',
    'till.wait.postClosing': 'Post the closing ({batch})',
    'till.wait.openSession': 'Go to session {session}',
    'till.customerDefault':
      'It’s this till’s default customer: ask the owner to fix it or to set another default.',
    'till.customerDefaultOwner':
      'It’s this till’s default customer: your agent can set another with set_till_settings.',
    'till.wait.sessionOpen':
      "This till's last session isn't posted yet. Once its closing is approved and posted, you can open a new one.",
    'till.coupon': 'Coupon code',
    'till.points': 'Loyalty points to redeem',
    'till.paper.title': 'Entering a paper receipt?',
    'till.paper.number': 'Paper receipt number',
    'till.paper.soldAt': 'Sold at',
    'till.paper.help':
      'For a sale written on paper while Pacioli couldn’t be reached: it is entered in this session, dated when it was sold.',
    'till.price': 'Total',
    'till.couponNotApplied': 'Coupon {code} was not applied: {message}',
    // Issue 327: no use of the coupon is left (lib/couponUses).
    'till.couponLimit.allows.one': 'Coupon {code} was not applied: it allows {count} use',
    'till.couponLimit.allows.other': 'Coupon {code} was not applied: it allows {count} uses',
    'till.couponLimit.used.one': '{count} has been used',
    'till.couponLimit.used.other': '{count} have been used',
    'till.couponLimit.held.one': '{count} is held by a sale waiting at a till',
    'till.couponLimit.held.other': '{count} are held by sales waiting at a till',
    'till.couponLimit.usedAndHeld': '{allows}; {used}, and {held}. The price is without it.',
    'till.couponLimit.usedOrHeld': '{allows}; {part}. The price is without it.',
    'till.pay.title': 'Payment',
    'till.pay.rest': 'The rest',
    'till.pay.due': 'Still to pay: {amount}',
    'till.pay.change': 'Change: {amount}',
    'till.pay.nonCashOver':
      'Only cash can be more than the total: lower the card or transfer amount.',
    'till.pay.badAmount': 'An amount isn’t a number.',
    'till.sell': 'Sale',
    'till.sellPrint': 'Sale and print receipt',
    'till.draftsOnly':
      'A sale is saved as drafts. Nothing posts until the session is closed and its approval is given.',
    'till.done': 'Sale {invoice} recorded. Change: {change}.',
    'till.print': 'Print receipt',
    'till.next': 'Next sale',
    'till.receipt.title': 'Receipt',
    'till.receipt.returnTitle': 'Refund receipt',
    'till.receipt.number': 'No. {number}',
    'till.receipt.session': 'session {session}, {till}',
    'till.receipt.customer': 'Customer: {customer}',
    'till.receipt.net': 'Before tax',
    'till.receipt.discount': 'Discount',
    'till.receipt.discountInclTax': 'Discount incl. tax',
    'till.receipt.discountInclGst': 'Discount incl. GST',
    'till.receipt.tax': 'Tax',
    'till.receipt.loyalty': 'Loyalty points ({points})',
    'till.receipt.total': 'Total',
    'till.receipt.change': 'Change',
    'till.receipt.notInvoice': 'This receipt is not a tax invoice.',
    'till.receipt.vatFollows':
      'The VAT invoice (e-invoice) is issued separately.',
    'till.receipt.thanks': 'Thank you.',
    'till.sales.title': 'Sales in this session',
    'till.sales.none': 'No sales in this session yet.',
    'till.sales.return': 'Return',
    'till.sales.paper': 'Paper {number}',
    'till.sales.discard': 'Discard',
    'till.sales.discarded': 'Discarded by {by}: {reason}',
    'till.discard.title': 'Discard sale {invoice}?',
    'till.discard.body':
      'Its invoice, payment and shipment drafts are discarded, and who did it and why is recorded. A sale of this session is undone this way, not by a return.',
    'till.discard.reason': 'Why',
    'till.discard.reasonNeeded': 'Say why, in a few words.',
    'till.discard.send': 'Discard the sale',
    'till.return.title': 'Return of an earlier sale',
    'till.return.notFound':
      'No till sale {invoice} to take back here: check the number on the receipt.',
    'till.return.invoice': 'Invoice number',
    'till.return.find': 'Find',
    'till.return.sameSession':
      '{invoice} is a sale of this session: discard it in the list above instead of returning it.',
    'till.return.redeemedPoints':
      '{invoice} can’t be returned in Pacioli yet, because it was paid with loyalty points.',
    'till.return.redeemedPointsDo':
      'Pay nothing back, and ask the owner.',
    'till.return.redeemedPointsDoOwner':
      'Pay nothing back.',
    'till.taxSale.what':
      '{invoice} can’t post: the tax of {item}, {tax}, is for purchases.',
    'till.taxSale.fix':
      'Have your agent set the tax of {item} to {takes} (update_item).',
    'till.taxSale.fixPick':
      'Have your agent set a sales tax on {item} (update_item).',
    'till.taxSale.open':
      'Once the item’s tax is right, discard {invoice} in the list below, ring it up again here, then close.',
    'till.taxSale.discard':
      'Discard {invoice}, then ask for approval again.',
    'till.taxSale.againHere':
      'The customer has paid already: ring it up with the same lines and payments ({paid}).',
    'till.taxSale.againNext':
      'The till has been counted, so ring the sale up again in the next session, with the same lines and payments ({paid}). The customer has paid already.',
    'till.taxSale.counts':
      'This count is then over by {cash}, and the next one short by it.',
    'till.taxSale.day':
      'Keep its day, {day}: open “{paper}” and enter it in “{field}”.',
    'till.taxSale.clears':
      'If the two counts are in different months, each month shows its own difference. Once both have posted, have your agent clear them with an entry for {cash}: debit {debit}, credit {credit}.',
    'till.taxSale.counted':
      '{invoice} was discarded after the till was counted, because the tax of {item}, {tax}, is for purchases.',
    'till.taxSale.paidBy':
      '{amount} by {method}',
    'till.taxSale.button':
      'Discard the sale',
    'till.taxSale.title':
      'Discard sale {invoice}?',
    'till.taxSale.body':
      'The sale and its payments are removed, and who did it and why is recorded.',
    'till.taxSale.endsApproval':
      'This ends the session’s approval: nothing more posts under it, and what is left has to be approved again.',
    'till.taxSale.waiting':
      'These sales wait with it: {sales}.',
    'till.held.what':
      '{invoice} is a return of {sale}, which was paid with loyalty points. Pacioli can’t post such a return yet. {paid} was paid back for it, {over} of it too much.',
    'till.held.whatOver':
      '{invoice} is a return of {sale} that gave back more than was paid for the goods, so it can’t post. {paid} was paid back for it, {over} of it too much.',
    'till.held.whatStale':
      '{invoice} is a return of {sale}. It was paid back {paid}, but with the sale’s other returns as they are now, it gives back {now}, so it can’t post as it was approved.',
    'till.held.staleThen':
      'Once it is discarded, make the return again in the next session, paid back the same way. It will give back {now}. The customer already has {paid}: hand over only {more}. If it was cash, the next count will be over by {paid}, because that money has left the drawer already.',
    'till.held.staleThenNothing':
      'Once it is discarded, make the return again in the next session, paid back the same way. It will give back {now}. Hand over nothing: the customer already has {paid}. If it was cash, the next count will be over by {now}, because that money has left the drawer already.',
    'till.changed.what':
      '{invoice}, a return of {sale}, was paid back {paid}, but it gives back {now} now, for example because an earlier return of {sale} in this session was discarded. It can’t post as it is.',
    'till.changed.handOver':
      'Discard it and record it again before closing the session. The customer already has {paid}: hand over only {more}.',
    'till.changed.whatPoints':
      '{invoice}, a return of {sale}, gives back {now} now, not the {saved} on its receipt, for example because an earlier return of {sale} in this session was discarded. Its money, {paid}, is the same. It can’t post as it is.',
    'till.changed.pointsToo':
      'Its loyalty points change too: {now} now, not the {saved} on its receipt.',
    'till.changed.samePoints':
      'Discard it and record it again before closing the session, so its receipt and the customer’s points agree. Hand over nothing.',
    'till.changed.short':
      'Discard it and record it again before closing the session. Hand over nothing: the customer already has {short} more than it gives back, so the count will be short by that.',
    'till.held.overThen':
      'Once it is discarded, make the return again so the books show it, paid back the same way. Hand over nothing: the customer already has the money. If it was cash, the next count will be over by the new return’s amount.',
    'till.held.outsidePositive':
      '{amount} of it was paid back by {method}. Discarding doesn’t record that. Then make the return again once, paid back by {method}. The customer already has that money: hand over only what the new return gives back beyond it. If the new return comes to less, record the difference when the bank line comes in, or with a journal entry the owner approves.',
    'till.held.inBatchPositive':
      '{invoice} in this batch is a return of {sale} that was saved with a positive quantity, so its discount and tax go the wrong way. It can’t post, so this batch can’t post all of its documents.',
    'till.held.positiveThen':
      'Once it is discarded, make the return again so the books show it, paid back the same way. The customer already has {paid}: hand over only what the new return gives back beyond that. If it was cash, the next count will be over, because that money has left the drawer already.',
    'till.held.whatPositive':
      '{invoice} is a return of {sale} that was saved with a positive quantity, so its discount and tax go the wrong way and it can’t post. {paid} was paid back for it.',
    'till.held.askOwner':
      'Ask the owner to discard it.',
    'till.held.discard':
      'Discard {invoice}, then close the session. What was paid back in cash will show as a shortage at the count.',
    'till.held.discardAsk':
      'Discard {invoice}, then ask for approval again. What was paid back in cash will show as a shortage.',
    'till.held.post':
      'Post the approved batch: it stops at {invoice}. Then discard {invoice} on this session’s page.',
    'till.held.keyReplaced':
      'The approver key in use now can’t check this session’s approval, and which key approved it wasn’t recorded. So its batch can’t post, and {invoice} can’t be discarded. This session can’t be finished yet.',
    'till.held.overKeyReplaced':
      'The key in use now can’t check this session’s approval, so nothing in it can post, and {invoice} can’t be discarded. This session can’t be finished yet.',
    'till.outsideBooks':
      '{amount} was paid back by {method} for {sale}. The return, {invoice}, couldn’t post and was discarded, and that didn’t record the money.',
    'till.outsideBooks.record':
      'If it isn’t in your books yet, record it when the bank line comes in, or with a journal entry the owner approves.',
    'till.outsideBooks.cash':
      '{amount} was paid back in cash for {sale}. The return, {invoice}, couldn’t post and was discarded, so your books don’t show the goods coming back.',
    'till.outsideBooks.again':
      'If it hasn’t been made again yet, make the return again once, paid back by {method}. Hand over nothing: the customer already has the money.',
    'till.outsideBooks.againCash':
      'If it hasn’t been made again yet, make the return again once, paid back in cash. Hand over nothing: the customer already has the money.',
    'till.outsideBooks.againPositiveCash':
      'If it hasn’t been made again yet, make the return again once, paid back in cash. The customer already has the {amount}: hand over only what the new return gives back beyond that.',
    'till.outsideBooks.againPositive':
      'If it hasn’t been made again yet, make the return again once, paid back by {method}. The customer already has the {amount}: hand over only what the new return gives back beyond that.',
    'till.outsideBooks.madeAgain':
      'It was made again as {again}. If the other {over} isn’t in your books yet, record it when the bank line comes in, or with a journal entry the owner approves.',
    'till.outsideBooks.otherWay':
      'It was made again as {again}, but recorded with another payment method than the money was paid back by. The owner or the accountant has to correct it.',
    'till.outsideBooks.cashAgain':
      '{invoice} was made again as {again}.',
    'till.outsideBooks.againStale':
      'If it hasn’t been made again yet, make the return again once, paid back by {method}: it gives back {now}. The customer already has the {amount}: hand over only {more}.',
    'till.outsideBooks.againStaleCash':
      'If it hasn’t been made again yet, make the return again once, paid back in cash: it gives back {now}. The customer already has the {amount}: hand over only {more}.',
    'till.outsideBooks.againStaleNothing':
      'If it hasn’t been made again yet, make the return again once, paid back by {method}: it gives back {now}. Hand over nothing: the customer already has the {amount}.',
    'till.outsideBooks.againStaleNothingCash':
      'If it hasn’t been made again yet, make the return again once, paid back in cash: it gives back {now}. Hand over nothing: the customer already has the {amount}.',
    'till.outsideBooks.staleOverCash':
      'The next count will be over by {over}, because that money has left the drawer already.',
    'till.outsideBooks.over':
      'Record the other {over} when the bank line comes in, or with a journal entry the owner approves.',
    'till.outsideBooks.overCash':
      'The next count will be over by the new return’s amount.',
    'till.held.outside':
      '{amount} of it was paid back by {method}. Discarding doesn’t record that: if it isn’t in your books yet, record it when the bank line comes in, or with a journal entry the owner approves.',
    'till.held.outsideOver':
      '{amount} of it was paid back by {method}. Discarding doesn’t record that. Then make the return again once, paid back by {method}. Hand over nothing: the customer already has the money. Record the other {over} when the bank line comes in, or with a journal entry the owner approves.',
    'till.held.discardKeyReplaced':
      'This session was approved with an approver key that has been replaced since, so nothing posts under that approval. Discarding {invoice} ends it for good, even if the old key comes back. Then ask for approval again: what is left needs a new one.',
    'till.held.discarded':
      '{invoice} was discarded. The session couldn’t be loaded again.',
    'till.held.inBatch':
      '{invoice} in this batch is a return of {sale}, which was paid with loyalty points. Pacioli can’t post such a return yet, so this batch can’t post all of its documents.',
    'till.held.inBatchOver':
      '{invoice} in this batch is a return of {sale} that gives back more than was paid for the goods. It can’t post, so this batch can’t post all of its documents.',
    'till.held.inBatchReject':
      'Reject this batch, then discard {invoice} on the session’s page.',
    'till.held.inBatchPost':
      'Post this batch first: it stops at {invoice}. Then discard {invoice} on the session’s page.',
    'till.held.inBatchSession':
      'The session’s page says what to do next.',
    'till.held.openSession':
      'Open session {session}',
    'till.held.after':
      'Discard {first} first. Then {invoice} can be discarded here too.',
    'till.held.openBatch': 'Open batch {batch}',
    'till.held.reject':
      'Reject the session’s batch, then discard {invoice} on this session’s page.',
    'till.held.button':
      'Discard the return',
    'till.held.title':
      'Discard return {invoice}?',
    'till.held.body':
      'The return and its refund are removed, and who did it and why is recorded. The {paid} has already been paid back. If it was cash, it shows as a shortage.',
    'till.held.bodyApproved':
      'The return and its refund are removed, and who did it and why is recorded. This ends the session’s approval: nothing more posts under it, and what is left needs a new one. The {paid} has already been paid back. If it was cash, it shows as a shortage.',
    'till.held.bodyKeyReplaced':
      'The return and its refund are removed, and who did it and why is recorded. This ends the session’s approval for good, even if the old key comes back: nothing more posts under it, and what is left needs a new one. The {paid} has already been paid back. If it was cash, it shows as a shortage.',
    'till.return.notPosted':
      '{invoice} isn’t posted yet. It can be returned once its session’s closing is approved and posted.',
    'till.return.of': 'Return against {invoice} ({customer})',
    'till.return.sold': 'Sold',
    'till.return.returnable': 'Can be returned',
    'till.return.quantity': 'Return',
    'till.return.quantityOf': 'Quantity of {item} to return',
    'till.return.tooMany':
      'A quantity is more than can be returned, or isn’t a number.',
    'till.return.refundBy': 'Refund by',
    'till.return.send': 'Record the return',
    'till.return.byPacioli':
      'Pacioli works out the refund from the original sale’s rates, discounts and taxes.',
    'till.notRecorded.title': 'Not recorded: no connection to Pacioli',
    'till.notRecorded.body':
      'Pacioli didn’t answer, so {what} may not be recorded. Everything you typed is still here.',
    'till.notRecorded.what.sale': 'this sale',
    'till.notRecorded.what.open': 'the opening',
    'till.notRecorded.what.close': 'the closing',
    'till.notRecorded.what.discard': 'the discard',
    'till.notRecorded.what.return': 'this return',
    'till.notRecorded.same':
      'Try again sends exactly the same request. If it did reach Pacioli, it isn’t recorded twice.',
    'till.notRecorded.paper':
      'If Pacioli stays out of reach, write a paper receipt and enter it later in this session.',
    'till.notRecorded.detail': 'What happened: {detail}',
    'till.notRecorded.key': 'Request {key}',
    'till.notRecorded.retry': 'Try again',
    // #79: a till's refusal read again (a wait, not an error).
    'till.wait.retry': 'Try again',
    'till.wait.toTill': 'Go to the till',
    'till.notRecorded.trying': 'Trying…',
    'till.close.title': 'Close the till',
    'till.close.none': 'No till session is open.',
    'till.close.pick': '{session}: {till}, {cashier}',
    'till.close.notOpen': 'This session is no longer open: {status}.',
    'till.close.toBatch': 'Its approval {batch}',
    'till.close.expected': 'Expected, by payment method',
    'till.close.nonCash':
      'Card and transfer amounts are checked against the bank statement, not counted here.',
    'till.close.count': 'Count the cash',
    'till.close.cashOutTo': 'Take cash out to',
    'till.close.noCashOut': 'No cash taken out',
    'till.close.cashOutAmount': 'Amount taken out',
    'till.close.cashOutBad': 'The amount taken out isn’t a number.',
    'till.close.cashOutAccount': 'Choose where the cash goes.',
    'till.close.cashOutMore': 'More is taken out than was counted.',
    'till.close.check': 'Check the count',
    'till.close.ownerCounts':
      'This is cashier {cashier}’s session',
    'till.close.ownerCountsSecond':
      'If you count and close it, you are recorded with {cashier} as having made the request. This company requires a second approver, so you won’t be able to approve it: another approver must. If {cashier} can still sign in, let them close it. If there is no other approver, the owner can add one under Sign-ins, or turn “Require a second approver” off in Settings, before or after closing.',
    'till.close.ownerCountsSelf':
      'This is cashier {cashier}’s session. If you count and close it, you are recorded with {cashier} as having made the request. You can still approve it; it is then recorded as approving your own work.',
    'till.close.ownerCountsUnknown':
      'This is cashier {cashier}’s session. If you count and close it, you are recorded with {cashier} as having made the request. If this company requires a second approver, you won’t be able to approve it.',
    'till.close.whoApproves':
      'Closing asks for one approval of the whole session. Anyone at this screen can give it; if the company requires a second approver, someone else must.',
    'till.close.send': 'Close and ask for approval',
    'till.close.confirmTitle': 'Close session {session}?',
    'till.close.confirmBody':
      'The session ends now: a sale after this goes to the next session. Pacioli drafts the closing entry and asks for one approval of the session’s drafts.',
    'till.close.confirmSend': 'Close the session',
    'till.section.title': 'Till session',
    'till.section.preview': 'Preview: what the approval will show',
    'till.section.previewHelp':
      'Worked out now from the session’s drafts. The approval shows what is stored when it is requested.',
    'till.section.fromSnapshots':
      'Worked out from the stored documents and the signed counts, not from the till’s screen.',
    'till.section.who': 'Session {session} · {till} · cashier {cashier}',
    'till.section.when': '{from} – {to}',
    'till.section.over': 'Cash over by {amount}',
    'till.section.short': 'Cash short by {amount}',
    'till.section.pointsReturn':
      '{paid} was paid back for {sale}, a sale paid with loyalty points. {over} of it was too much. The return, {invoice}, couldn’t post and was discarded, so the cash is short by {cash}.',
    'till.section.pointsReturnNotCash':
      '{paid} was paid back for {sale}, a sale paid with loyalty points. {over} of it was too much. The return, {invoice}, couldn’t post and was discarded.',
    'till.section.overReturn':
      '{paid} was paid back for goods of {sale}, {over} of it too much. The return, {invoice}, couldn’t post and was discarded, so the cash is short by {cash}.',
    'till.section.overReturnNotCash':
      '{paid} was paid back for goods of {sale}, {over} of it too much. The return, {invoice}, couldn’t post and was discarded.',
    'till.section.pointsReturnCounted':
      'These figures still count {invoice}, a return of {sale} that couldn’t post and was discarded, so they no longer hold. {paid} was paid back for it, {over} of it too much.',
    'till.section.even': 'The cash count equals what was expected.',
    'till.section.sales': 'Sales',
    'till.section.salesCount.one': '{count} sale',
    'till.section.salesCount.other': '{count} sales',
    'till.section.returns': 'Returns',
    'till.section.returnsCount.one': '{count} return',
    'till.section.returnsCount.other': '{count} returns',
    'till.section.discounts': 'Discounts',
    'till.section.taxes': 'Taxes',
    'till.section.loyalty': 'Loyalty redeemed',
    'till.section.loyaltyValue': '{points} · {amount}',
    'till.points.one': '{n} point',
    'till.points.other': '{n} points',
    'till.section.byMethod': 'By payment method',
    'till.section.cash': 'Cash',
    'till.section.opening': 'Opening count',
    'till.section.cashTaken': 'Cash taken',
    'till.section.cashRefunded': 'Cash refunded',
    'till.section.expected': 'Expected in the drawer',
    'till.section.closing': 'Closing count',
    'till.section.difference': 'Difference (counted − expected)',
    'till.section.entryOver':
      'The closing entry records the {amount} over in {account}.',
    'till.section.entryShort':
      'The closing entry records the {amount} short in {account}.',
    'till.section.cashOut': '{amount} taken out to {account}.',
    'till.section.counts': 'The counts by note and coin',
    'till.problem.title':
      'This till section doesn’t add up. Don’t approve it; ask for the session to be checked.',
    'till.problem.openingCount':
      'The opening count’s notes and coins don’t add up to its total.',
    'till.problem.closingCount':
      'The closing count’s notes and coins don’t add up to its total.',
    'till.problem.expected':
      'Expected cash isn’t the opening count plus cash taken less cash refunded.',
    'till.problem.difference':
      'The difference isn’t the closing count less expected cash.',
    'till.problem.overShort':
      'The closing entry’s over or short amount isn’t the difference.',
    'till.status.open': 'Open',
    'till.status.closingRequested': 'Awaiting approval',
    'till.status.approved': 'Approved',
    'till.status.posted': 'Posted',
    'till.status.rejected': 'Rejected',
    'till.sessions.title': 'Till sessions',
    'till.sessions.intro':
      'Each session from opening to closing, its approval, and once posted whether the ledger matches what was approved.',
    'till.sessions.intro.owner': 'Each session from opening to closing, its approval, and whether what went into your books matches what was approved.',
    'till.sessions.status': 'Status',
    'till.sessions.all': 'All',
    'till.sessions.none': 'No till sessions.',
    'till.sessions.count.one': '{count} session',
    'till.sessions.count.other': '{count} sessions',
    'till.sessions.noneFiltered': 'No till sessions with this status',
    'till.session.title': 'Till session {session}',
    'till.tie.notYet': 'Not posted yet',
    'till.tie.ties': 'Ties',
    'till.tie.differs': 'Differs',
    'till.tie.tiesLong':
      'The ledger equals what was approved for this session, to the last unit.',
    'till.tie.differsLong':
      'The ledger doesn’t equal what was approved for this session.',
    'till.tie.differsHelp':
      'Each difference is shown below. Usually an entry posted to the till’s accounts by hand after the session.',
    'till.tie.notYetLong':
      'The ledger is compared with the session once its batch is posted.',
    'till.tie.what': 'What',
    'till.tie.approved': 'Approved',
    'till.tie.ledger': 'Ledger',
    'till.tie.difference': 'Difference',
    'till.tie.row.sales': 'Sales invoices',
    'till.tie.row.returns': 'Returns',
    'till.tie.row.method': '{method} ({account})',
    'till.tie.row.cashAccount': 'Till cash account {account}',
    // r29: the core's shapes (master 87daa889).
    'till.tie.row.overShort': 'Cash over/short {account}',
    'till.tie.row.cashOut': 'Cash taken out to {account}',
    'till.tie.row.tax': 'Tax {account}',
    'till.return.pointsSale':
      '{invoice} was paid partly or wholly with loyalty points. Pacioli works out what to pay back and how many points the customer gets back: check them before you hand anything over.',
    'till.return.check':
      'Check what to pay back',
    'till.return.figures':
      'Pay back {amount} ({method}), and give back {points}.',
    'till.return.figuresNothing':
      'Pay back nothing, and give back {points}.',
    'till.return.figuresCredited':
      '{amount} of it lowers what the customer owes instead.',
    'till.return.figuresChanged':
      'These figures changed since they were shown. Nothing was recorded: check the new ones, and record the return again.',
    'till.return.confirm':
      'Record the return on these figures',
    'till.refusal.RETURN_POINTS_SALE_TWICE':
      'A till session already has a return of that sale, which was paid with loyalty points, and it isn’t posted yet. Nothing was recorded: pay nothing back. Return the rest once that session is posted.',
    'till.return.pointsInOtherSession':
      '{invoice} was paid with loyalty points, and till session {session} has a return of it ({earlier}) that isn’t posted yet. Return the rest here once that session is posted.',
    'till.refusal.RETURN_PREVIEW_NEEDED':
      'Check what to pay back first. Nothing was recorded: pay nothing back yet.',
    'till.refusal.RETURN_PREVIEW_CHANGED':
      'The return’s figures changed since they were shown. Nothing was recorded: pay nothing back yet, check the new figures, and record the return again.',
    'till.receipt.loyaltyBack':
      'Loyalty points given back ({points})',
    'till.receipt.loyaltyWorth':
      'Loyalty points ({points}, worth {worth} with tax)',
    'till.receipt.loyaltyBackWorth':
      'Loyalty points given back ({points}, worth {worth} with tax)',
    'till.section.loyaltyBack':
      'Loyalty given back',
    'till.tie.row.loyalty':
      'Loyalty points {account}',
    'till.tie.row.loyaltyPoints':
      'Loyalty points (in points)',
    'till.session.closedBy': 'Counted and closed by {name}, {at}.',
    'till.session.cashAccount': 'Cash account: {account}.',
    'till.session.superseded':
      'Batch {batch} was replaced by a newer request and can no longer be decided. The one to decide:',
    'till.session.asked': 'Asked for approval again:',
    'till.session.requestAgain': 'Ask for approval again',
    'till.session.asksAgain':
      '{name} closed this session. If you ask for approval again, you and {name} are both recorded as having made the request.',
    'till.session.counted':
      '{name} counted the cash of cashier {cashier}’s session. {name}, {cashier} and the approver who asks again are all recorded as having made the request.',
    'till.session.asksAgainSecond':
      'This company requires a second approver, so neither of you can approve it: a third person must. If {name} asks instead, you can approve it.',
    'batch.secondNow':
      '{name} made this request and approved it, and this company now requires a second approver. So it can’t post.',
    'batch.secondNowStep':
      'If there is another approver, ask for approval again on the till session’s page. They then approve the new request.',
    'batch.secondNowAlone':
      'If there is no other approver, don’t ask again yet. {rest}',
    'batch.secondNowOff':
      'The owner can add an approver under Sign-ins, or turn “Require a second approver” off in Settings: this batch can then post as it is. Once a newer request replaces it, it never posts.',
    'batch.secondNowHeld':
      'It also holds a return that can’t post. The owner can turn the requirement off in Settings, post this batch up to that return, and discard the return.',
    'till.session.secondNow':
      '{name} made this session’s request and approved it, and this company now requires a second approver. So it can’t post. If there is another approver, ask again, and they approve the new request. The old one is set aside.',
    'batch.requestedAt':
      'Requested at {at}',
    'own.refused.secondCashiers':
      'This company requires a second approver, and you counted this till or asked for its approval: someone else must approve it. Nothing was approved or posted.',
    'own.note.bothWayOutAsked':
      'Reject this batch first. Then {name} (at the till) or {counted} asks for approval again on the session’s page, and you can approve that one.',
    'own.note.bothWayOutCounted':
      'Reject this batch first. Then {name} (at the till) or you ask for approval again on the session’s page, and {second} can approve that one.',
    'till.session.cantYou':
      'This company requires a second approver, so you can’t approve it: another approver must.',
    'till.session.cantBoth':
      'This company requires a second approver: if you ask, neither you nor {name} can approve it.',
    'till.session.wayEither':
      'Let {cashier} (at the till) or {name} ask instead. Then you can approve it.',
    'till.session.wayCounter':
      'Let {name} ask instead. Then you can approve it.',
    'till.session.wayCashier':
      'Let {cashier} sign in at the till and ask instead. Then you can approve it.',
    'till.session.wayRejectFirst':
      'To approve it yourself, reject the waiting request first. {cashier} can then sign in at the till and ask, and you can approve that one.',
    'till.session.wayAskThenReject':
      'To approve it yourself, ask, then reject the new request. {cashier} can then sign in at the till and ask, and you can approve that one.',
    'till.session.wayStuck':
      'If {cashier} can still sign in at the till, you can approve it yourself: ask, then reject the new request. {cashier} then asks at the till, and you can approve that one.',
    'till.session.secondNowAlone':
      'If there is no other approver and {cashier} can’t sign in, don’t ask again yet. {rest}',
    'till.session.wayLast':
      'If that isn’t possible, the owner can add an approver under Sign-ins, or turn the requirement off in Settings.',
    'till.session.wayNone':
      'If there is none, the owner can add one under Sign-ins, or turn the requirement off in Settings.',
    'till.session.rejectedBy':
      '{name} rejected this request. Ask {name} why before you ask for approval again. The new request takes the session’s drafts as they are now.',
    'till.session.needsNew':
      'The session’s batch can’t post as it is, so someone has to ask for approval again.',
    'till.session.againHelp':
      'The session’s batch can no longer post as it is (it changed, was rejected, or was approved with an earlier approver key). Ask again: the new batch takes the session’s drafts as they are now, and the old one is set aside.',
    // #21 r33: the till routes (master b4224dc3).
    // r44: the core's default payment methods and unit, in words.
    'till.method.Cash': 'Cash',
    'till.method.Bank': 'Bank',
    'till.method.Transfer': 'Transfer',
    'till.method.Card': 'Card',
    'till.unit.Unit': 'pcs',
    'till.mainTill': 'Main till',
    'till.doneReturn': 'Return {invoice} recorded. Refunded: {refund}.',
    'till.doneReturnCredited':
      '{amount} was taken off what the sale still owed, so that part was not paid back.',
    'till.print.save': 'Save receipt PDF',
    'till.print.failed':
      'The receipt could not be printed ({message}). The sale is recorded: save the PDF and print it from there.',
    'till.print.noLink': 'The sale’s answer has no receipt link.',
    'till.receipt.sessionOnly': 'session {session}',
    'till.receipt.coupon': 'Coupon {code}',
    'till.close.warnings': 'Check before closing:',
    // Issue 120 SG6b-1: a GST-registered Singapore company’s till receipt, and
    // the till close’s items sold with no GST code (IRAS’s terms stay
    // English).
    'till.receipt.gstRegNo': 'GST Reg. No.: {number}',
    'till.receipt.uen': 'UEN: {uen}',
    'till.receipt.priceIncludesGst': 'Price Payable includes GST',
    'till.receipt.gstAlone': 'GST {rate}%',
    'till.receipt.gstWithBase': 'GST {rate}% on {base}',
    'till.receipt.markRated': '{rate}% {code}',
    'till.receipt.markExempt': 'Exempt {code}',
    'till.receipt.markOutOfScope': 'Out of scope {code}',
    'till.receipt.markCustomerAccounting': 'Customer accounting {code}',
    'till.receipt.markNone': 'no GST code',
    'till.close.sgUncoded.title':
      'Sold this session with no GST code (number of sales):',
    'till.close.sgUncoded.item': '{item}: {count}',
    'till.close.sgUncoded.wayOut':
      "Their receipts don't say the price includes GST, and the GST F5 leaves these sales out of Boxes 1 to 5. Ask your agent to give each item a GST code; later sales will use it.",
    'till.close.sgCustomerAccounting.title':
      'Sold this session under customer accounting, SRCA-S (number of sales):',
    'till.close.sgCustomerAccounting.wayOutOption':
      'Customer accounting needs a GST-registered customer and a sale above S$10,000 (unless you apply it to that customer regardless of value under IRAS’s option, with a written agreement jointly notified to the Comptroller and the yearly conditions met), so a till sale under SRCA-S is almost always a coding mistake: no GST was charged. Ask your agent to check each item’s GST code, and your accountant about these sales.',
    'till.close.nothing':
      'Nothing was sold in this session: closing it asks for no approval and posts nothing.',
    'till.close.nothingCounted': 'Counted: {amount}.',
    'till.close.sendEmpty': 'Close the session',
    'till.close.confirmBodyEmpty':
      'The session ends now: a sale after this goes to the next session. Nothing was sold and the count is even, so there is nothing to approve or post; the count is recorded.',
    'till.close.closedEmpty':
      'Session {session} is closed. Nothing was sold and the count ({amount}) is even, so there is nothing to approve or post.',
    'till.close.toSession': 'The session',
    'till.session.closedLeft':
      'Closed: nothing was left to approve or post, and the count ({amount}) was even.',
    'till.session.nothingLeft':
      'Nothing is left to approve or post, and the cash count is even. You can finish the session now.',
    'till.session.finish': 'Finish the session',
    'till.session.closedEmpty':
      'Closed with nothing to approve or post: nothing was sold, and the count ({amount}) was even.',
    'till.status.closed': 'Closed (nothing to post)',
    'till.refusal.detail': 'Pacioli: {message}',
    'till.refusal.ACCOUNT_DISABLED':
      'A document of this session, or the cash out, posts to a disabled account. Nothing was recorded: close again with another account, or ask for the account to be enabled.',
    'till.refusal.BATCH_APPROVED':
      'This session’s batch is approved: it posts as it is, and nothing in the session can change now.',
    'till.refusal.CASH_TENDERED_NOT_CASH':
      'Cash handed over goes with a cash payment, and this sale has none. Take it in cash, or leave the cash handed over out.',
    'till.refusal.CASH_TENDERED_SHORT':
      'The cash handed over is less than the cash part of the sale. Count it again.',
    'till.refusal.CASH_OUT_RECORDED':
      'Cash was taken out when this session was counted. Ask again with that cash-out.',
    'till.refusal.COUNT_RECORDED':
      'This session was counted already, with another count. The recorded count stands: ask again with it.',
    'till.refusal.DIFFERENCE_CHANGED':
      'The difference changed since the check (a sale or a return was recorded meanwhile). Check the count again, then close.',
    'till.refusal.DRAFT_TOTAL_CHANGED':
      'The total of a draft in this session changed since it was saved and paid, so the payment no longer matches it. Cancel that draft and record it again, then close. Nothing was posted.',
    'till.refusal.draftTotalChangedPoints':
      'It was paid with loyalty points, which may be worth another amount now: ring it up with the points or the payment it takes today. Or, if the value of a point was changed, set it back to what it was, and the session posts as it is.',
    'till.refusal.draftTotalChangedRefund':
      'Refund {document} was saved at {saved} but works out at {now} now, so the {paid} paid out no longer matches. Cancel the draft refund and record it again, then close the session. Nothing was posted.',
    'till.refusal.draftTotalChangedRefundCounted':
      'Refund {document} was saved at {saved} but works out at {now} now, so the {paid} paid out no longer matches. This session is already counted: reject its batch, discard the refund, close the session again, and record the refund in the next session. Nothing was posted.',
    'till.refusal.draftTotalChangedSale':
      'Sale {document} was saved at {saved} but works out at {now} now, so the {paid} paid no longer matches. Cancel the draft sale and record it again, then close the session. Nothing was posted.',
    'till.refusal.draftTotalChangedSaleCounted':
      'Sale {document} was saved at {saved} but works out at {now} now, so the {paid} paid no longer matches. This session is already counted: reject its batch, discard the sale, close the session again, and ring the sale up in the next session. Nothing was posted.',
    'till.refusal.HUMAN_ONLY':
      'A till session’s batch is decided by a person, never by a Delegate.',
    'till.refusal.IDEMPOTENCY_CONFLICT':
      'This request’s key was already used for another request. Nothing was recorded: send it again.',
    'till.refusal.IDEMPOTENCY_IN_PROGRESS':
      'The same request is still being recorded. Wait a moment, then try again.',
    'till.refusal.OVER_SHORT_MISMATCH':
      'The closing entry’s over or short doesn’t match the count’s difference. Close again to draft it anew.',
    'till.refusal.PAYMENT_MISMATCH':
      'The payments don’t add up to the total. Nothing was recorded.',
    'till.refusal.PAYMENT_REFUSED':
      'A payment of this session would stop its batch at posting (it was changed outside the till). Fix or discard that sale, then close again.',
    'till.refusal.PRICE_CHANGED':
      'The total changed since it was shown to the customer. Nothing was recorded: show the customer the new total.',
    'till.refusal.RETURN_EXCEEDS_SOLD':
      'More is asked back than is left to return on that sale. Nothing was recorded.',
    'till.refusal.RETURN_OVER_SALE':
      'Pay nothing back yet: nothing was recorded. These goods can’t be returned on their own, because that would give back more than is left of the sale. Return everything that is left of it in one return.',
    'till.refusal.returnOverEarlier':
      'Pay nothing back yet: nothing was recorded. Return everything that is left of {sale} in one return: it gives back {most}, which is what is left of the sale. {earlier}, an earlier return, gave back {gave} for goods that cost {paid}.',
    'till.refusal.returnOverAll':
      'Pay nothing back yet, and get the owner: nothing was recorded. This is everything that is left of {sale}, but it would give back more than the {most} that is left of it. It can’t be returned at the till.',
    'till.refusal.returnOverAllOwner':
      'Pay nothing back yet: nothing was recorded. This is everything that is left of {sale}, but it would give back more than the {most} that is left of it. It can’t be returned at the till: ask your accountant how to record it.',
    'till.refusal.returnOverNone':
      'Pay nothing back: nothing was recorded. Earlier returns of {sale} already gave back its whole price, so nothing is owed for what is left of it.',
    'till.refusal.RETURN_REDEEMED_POINTS':
      'That sale can’t be returned in Pacioli yet, because it was paid with loyalty points. Nothing was recorded: pay nothing back, and ask the owner.',
    'till.refusal.returnRedeemedPointsOwner':
      'That sale can’t be returned in Pacioli yet, because it was paid with loyalty points. Nothing was recorded: pay nothing back.',
    'till.refusal.SESSION_HOLDS_TAX_SALE':
      'The session holds a sale on a tax for purchases, which can’t post. The session’s page says which, and what to do.',
    'till.refusal.SESSION_HOLDS_POINTS_RETURN':
      'This session holds a return of a sale paid with loyalty points, which Pacioli can’t post yet. Open the session’s page to see what to do. Nothing was posted.',
    'till.refusal.RETURN_SOURCE_NOT_POSTED':
      'That sale hasn’t posted yet, so it can’t be returned. A sale of this session is discarded instead.',
    'till.refusal.SESSION_DOCUMENTS':
      'Some of this session’s documents can’t go into its batch as they are. Look at the session’s sales.',
    'till.refusal.SUPERSEDED':
      'This batch was replaced by a newer request: decide that one instead.',
    'till.refusal.SESSION_NOT_OPEN':
      'This session’s closing count is recorded: nothing more can join it.',
    'till.refusal.CASH_ACCOUNT_IS_GROUP':
      'The till’s cash account (point of sale settings) is a group account: point it at one of its accounts first.',
    'till.refusal.CASHIER_REQUIRED':
      'A till session needs the cashier’s name: sign in with your name.',
    'till.refusal.CASH_ACCOUNT_MISSING':
      'No till cash account is set, and the company has no cash account: set one in the point of sale settings first.',
    'till.refusal.INVALID_CASH_OUT':
      'Cash can be taken out only to an account (not a group) other than the till’s cash account.',
    'till.refusal.INVALID_COUNT':
      'Each count must be a whole number, 0 or more.',
    'till.refusal.IN_APPROVAL':
      'This sale is in a request for approval, so it can’t be discarded now.',
    'till.refusal.NOT_IN_SESSION':
      'That invoice is not a sale of this session.',
    'till.refusal.OVER_SHORT_ACCOUNT_MISSING':
      'The count is over or short, and the point of sale settings have no account for it: set the over and short accounts before closing.',
    'till.refusal.PAYMENT_SHARED':
      'A payment of this sale also pays other invoices, so it can’t be discarded on its own.',
    'till.refusal.SALE_POSTED':
      'This sale has posted: return it instead of discarding it.',
    'till.refusal.TILL_NOT_FOUND': 'That till does not exist.',
    'till.refusal.TILL_CUSTOMER_ACCOUNTING':
      'Goods under customer accounting (SRCA-S) need a tax invoice with the customer’s GST registration number, and a till receipt isn’t one. Nothing was recorded: sell them on a sales invoice or, for a return, make a credit note against the original invoice.',
    'till.refusal.customerAccountingItems':
      'Under customer accounting (SRCA-S): {items}. Such goods need a tax invoice with the customer’s GST registration number, and a till receipt isn’t one. Nothing was recorded: sell them on a sales invoice or, for a return, make a credit note against the original invoice.',
    'till.refusal.TILL_ITEM_TAX_SIDE':
      'Can’t be sold yet: {items}. The tax set there is for purchases. Nothing was recorded. You can sell the rest of this ticket without it. Ask the owner to correct the item’s tax.',
    'till.refusal.itemTaxSideOwner':
      'Can’t be sold yet: {items}. The tax set there is for purchases. Nothing was recorded. Have your agent correct the item’s tax (update_item): {fixes}. The rest of this ticket can be sold without it.',
    'till.refusal.itemTaxSideFix': '{item}: {takes} instead of {tax}',
    'till.refusal.itemTaxSideFixNone':
      '{item}: a sales template instead of {tax}',
    'till.refusal.itemQuoted': '“{item}”',
    'till.refusal.CUSTOMER_REQUIRED':
      'Choose a customer. If this till should have a default one, ask the owner to set it.',
    'till.refusal.CUSTOMER_REQUIRED_OWNER':
      'Choose a customer. Your agent can give this till a default one with set_till_settings.',
    'till.refusal.CUSTOMER_UNKNOWN':
      'There’s no customer named “{name}”. Check the name, or ask the owner to add the customer.',
    'till.refusal.CUSTOMER_UNKNOWN_OWNER':
      'There’s no customer named “{name}”. Check the name; your agent adds a customer with create_party.',
    'till.refusal.CUSTOMER_NO_RECEIVABLE':
      '“{name}” has no receivable account yet, so the till can’t sell to them. Ask the owner to set one, or choose another customer.',
    'till.refusal.CUSTOMER_NO_RECEIVABLE_OWNER':
      '“{name}” has no receivable account, so the till can’t sell to them. Your agent sets one with update_party_account; or choose another customer.',
    'till.refusal.SESSION_LOCKED':
      'This session has been counted for closing: its sales can’t be discarded now.',
    'till.refusal.SESSION_NOT_COUNTED':
      'The session is still open: count the cash for closing first.',
    'till.refusal.SESSION_NOT_FOUND': 'That till session does not exist.',
    'till.refusal.SESSION_POSTED':
      'This session has posted: its closing entry is in the books.',
    'batch.superseded':
      'A newer request replaced this batch, so it can no longer be decided. Decide the newer one:',
    // #43: budgets against actuals (read-only; lib/budgets.ts).
    'nav.budgets': 'Budgets',
    'budgets.title': 'Budgets',
    'budgets.intro':
      'Each budget against the books, by account and month. The agent drafts budgets (set_budget); a person makes one official in Approvals. This page shows them and changes nothing.',
    'budgets.none': 'No budget yet. The agent sets one with set_budget.',
    'budgets.listTitle': 'Budgets by fiscal year',
    'budgets.year': 'Fiscal year {range}',
    'budgets.accounts.one': '{count} account',
    'budgets.accounts.other': '{count} accounts',
    'budgets.lines.one': '{count} monthly amount',
    'budgets.lines.other': '{count} monthly amounts',
    'budgets.fromMonth': 'From month',
    'budgets.toMonth': 'To month',
    'budgets.figure': 'Each month shows',
    'budgets.figure.variance': 'Variance',
    'budgets.figure.actual': 'Actual',
    'budgets.figure.budget': 'Budget',
    'budgets.runningLabel': 'Months',
    'budgets.eachMonth': 'Each month',
    'budgets.ytd': 'Year to date',
    'budgets.help':
      'Actual is the ledger’s movement in each month, in the account’s own direction (expense and asset: debit − credit; income, liability and equity: credit − debit). Variance = actual − budget; its percent is of the budget. Income above budget and expenses under budget are favourable; income below budget and expenses over budget are unfavourable. A group is the sum of its accounts. Year-end closing entries are left out of income and expense, as in the profit and loss. Year to date counts from the budget’s first month.',
    'budgets.balanceSheetNote':
      'For balance sheet accounts (assets, liabilities, equity), actual is the net movement in the period, not the balance. It is marked neither favourable nor unfavourable: a movement on these accounts is neither good nor bad by itself.',
    'budgets.subtree': 'Only {account} and the accounts under it.',
    'budgets.allAccounts': 'Show all accounts',
    'budgets.noRows':
      'Nothing is budgeted or recorded on these accounts in these months.',
    'budgets.narrow':
      'On a narrow screen each account shows its totals for the months chosen. Choose up to three months to see them month by month.',
    'budgets.account': 'Account',
    'budgets.monthsEach': '{figure} by month',
    'budgets.monthsYtd': '{figure}, year to date by month',
    'budgets.total': 'Total {range}',
    'budgets.root.Income': 'Income',
    'budgets.root.Expense': 'Expenses',
    'budgets.root.Asset': 'Assets',
    'budgets.root.Liability': 'Liabilities',
    'budgets.root.Equity': 'Equity',
    'budgets.ownRow': '(posted on the group itself)',
    'budgets.notBudgeted': 'not budgeted',
    'budgets.disabled': 'Disabled',
    'budgets.onlyThis': 'Only this group',
    'budgets.over': 'over budget',
    'budgets.under': 'under budget',
    'budgets.above': 'above budget',
    'budgets.below': 'below budget',
    'budgets.favourable': 'favourable',
    'budgets.unfavourable': 'unfavourable',
    'budgets.draft': 'Draft',
    'budgets.setBefore': 'Set before budget approvals',
    'budgets.officialSince': 'Official since {date} · approved by {name}',
    'budgets.revisionLabel': 'Revision',
    'budgets.requestPending': 'Waiting for approval',
    'budgets.requestRejected': 'Rejected: {reason}',
    'budgets.requestNone': 'Not asked for approval yet',
    'budgets.requestLapsed': 'Its request lapsed',
    'budgets.baseGone': 'It revises {name}, which is no longer official',
    'budgets.replaced': 'Replaced {name} on {date}',
    'budgets.seeFigures': 'See its figures',
    'budgets.shownOfficial': 'Shown: {name}, the official budget since {date}, approved by {by}.',
    'budgets.shownSetBefore': 'Shown: {name}, set before budget approvals.',
    'budgets.shownDraft': 'Shown: {name}, a draft, not official yet.',
    'budgets.shownDraftRevises': 'Shown: {name}, a draft revising {base}, not official yet.',
    'budgets.shownSuperseded': 'Shown: {name}, superseded by {by} on {date}.',
    'budgets.accountsChange.one': '{count} account changes',
    'budgets.accountsChange.other': '{count} accounts change',
    'budgetApproval.badge': 'MAKE OFFICIAL',
    'budgetApproval.year': 'Fiscal year {range}',
    'budgetApproval.revises': 'Revises {name}: official since {date}, approved by {by}',
    'budgetApproval.revisesSetBefore': 'Revises {name}: set before budget approvals',
    'budgetApproval.revisesWas':
      'Revises {name}: official from {date} until {until}, approved by {by}',
    'budgetApproval.revisesSetBeforeReplaced':
      'Revises {name}: set before budget approvals, replaced on {until}',
    'budgetApproval.consequenceRevision': 'Once approved, this revision becomes the official budget for {year}; {base} is kept, as superseded. It posts nothing.',
    'budgetApproval.consequenceNew': 'Once approved, this becomes an official budget for {year}. It posts nothing.',
    'budgetApproval.beside.one':
      '{year} already has {count} official budget: {names}. This one would be official beside it, not instead of it.',
    'budgetApproval.beside.other':
      '{year} already has {count} official budgets: {names}. This one would be official beside them, not instead of them.',
    'budgetApproval.seeRevision': 'See this revision against actuals',
    'budgetApproval.seeBudget': 'See this budget against actuals',
    'budgetApproval.changesTitle': 'What changes, by account (the year)',
    'budgetApproval.linesTitle': 'By account (the year)',
    'budgetApproval.colAccount': 'Account',
    'budgetApproval.colOfficial': 'Official',
    'budgetApproval.colRevision': 'Revision',
    'budgetApproval.colDifference': 'Difference',
    'budgetApproval.colYear': 'The year',
    'budgetApproval.colMonth': 'Month',
    'budgetApproval.moved': 'months moved',
    'budgetApproval.dropped': 'dropped',
    'budgetApproval.added': 'new',
    'budgetApproval.monthsShow': 'Months that change',
    'budgetApproval.unchanged.one': '{count} account unchanged',
    'budgetApproval.unchanged.other': '{count} accounts unchanged',
    'budgetApproval.totals': 'Income {income} · expenses {expense} · net {net}',
    'budgetApproval.baseGone': "It revises {base}, which is no longer official: {by} was made official in its place. It can't be approved; reject it, and the agent can discard the draft.",
    'budgetApproval.personOnly': 'A budget is approved by a person.',
    'budgetApproval.confirmRevision': 'Make {name} the official budget for {year}. {base} is kept, as superseded. {changes}.',
    'budgetApproval.confirmNew': 'Make {name} an official budget for {year}. {changes}.',
    'budgets.on': 'on budget',
    'budgets.historyTitle': 'Changes to {budget}',
    'budgets.noHistory': 'No change is recorded.',
    'budgets.added': 'Created',
    'budgets.changed': 'Changed',
    'budgets.by': 'by {agent}',
    'budgets.why': 'Why: {reason}',
    'budgets.changedDates': 'The year changed from {before} to {after}.',
    'budgets.changedDescription': 'The description changed.',
    'budgets.lineAdded': 'added, {after} for the year',
    'budgets.lineRemoved': 'removed (was {before} for the year)',
    'budgets.lineChanged': '{before} → {after} for the year',
    'budgets.monthsChanged.one': '({count} month changed)',
    'budgets.monthsChanged.other': '({count} months changed)',
    'budgets.more.one': '{count} more account',
    'budgets.more.other': '{count} more accounts',
    // #93: projects compared (lib/projectComparison.ts).
    'nav.projectComparison': 'Projects compared',
    'budgets.toProjects': 'Compare projects (events) across years',
    'budgets.onlyYear':
      'Only {project}’s lines and entries in this budget’s year. The whole event, including deposits paid the year before:',
    'budgets.compareProject': 'Compare {project} across years',
    'projects.title': 'Projects compared',
    'projects.intro':
      'Projects side by side, such as an event year after year: for each account, each project’s budget, actual and actual as a percentage of budget, and the change from the project before it. The agent sets the budgets; this page shows them and changes nothing.',
    'projects.toBudgets': 'Back to Budgets',
    'projects.chosen': 'Projects to compare, in order',
    'projects.pick':
      'Choose the projects to compare, oldest first. Each one is compared with the one before it.',
    'projects.earlier': 'Move {project} earlier',
    'projects.later': 'Move {project} later',
    'projects.remove': 'Remove {project}',
    'projects.add': 'Add a project',
    'projects.addChoose': 'Choose a project…',
    'projects.none': 'No project yet. Projects are set up under',
    'projects.noneLink': 'Cost centres and projects',
    'projects.help':
      'A project’s figures cover the whole project, whatever the dates: every posted entry tagged with it, and every budget line naming it, in any fiscal year. So costs paid in the year before an event count for that event.',
    'projects.conflict':
      '{project} has budget lines in {budgets}, both for {year}, so its budget would count twice. Choose one budget for each year below; the other budgets always count.',
    'projects.overlap.two': '{project} has two budgets for {year}:',
    'projects.overlap.many': '{project} has {count} budgets for {year}:',
    'projects.countThese': 'Count these budgets',
    'projects.counted': 'Budgets counted where they overlap: {budgets}.',
    'projects.chooseAgain': 'Choose again',
    'projects.noRows': 'Nothing is budgeted or recorded for these projects.',
    'projects.frame': 'Projects compared, by account',
    'projects.percent': '% of budget',
    'projects.change': 'Change from {previous}',
    'projects.changePercent': 'Change %',
    'projects.changeFrom': 'Change from',
    'projects.figuresLine': 'Budget {budget} · Actual {actual} · {percent}',
    'projects.figuresNoBudget': 'No budget · Actual {actual}',
    'projects.changeLine': 'Change from {previous}: {amount} ({percent})',
    'projects.changeLineAmount': 'Change from {previous}: {amount}',
    'projects.section.income': 'Income',
    'projects.section.expense': 'Expenses',
    'projects.total.income': 'Total income',
    'projects.total.expense': 'Total expenses',
    'projects.net': 'Net (income − expenses)',
    'projects.noBudget': 'no budget',
    'projects.budgetsTitle': 'Budgets summed for each project',
    'projects.budgetsSummed': 'Budgets summed',
    'projects.budgetsOf': '{project}: {budgets}',
    'projects.budgetsNone': '{project}: no budget',
    'projects.whole':
      'Actual is in the account’s own direction: income is money earned (credit − debit), expenses are money spent (debit − credit). Year-end closing entries are left out. Totals include accounts with no budget: a total’s budget adds up the accounts that have one, while its actual counts every account, so an unbudgeted cost raises the total’s percentage. The net’s budget counts a section with no budget as 0. Percentages are rounded to one decimal; “—” means there is nothing to divide by.',
    // r45: an account disabled after the approval (postsToDisabled).
    'disabled.title': 'Posting would stop: an account is disabled',
    'disabled.item': '{document} posts to {accounts}, now disabled.',
    'disabled.titlePending': 'It can’t be approved: an account is disabled',
    'disabled.whatSingle':
      'Nothing approved has changed, so the approval still holds. Ask the agent to enable the account again, then post. Or ask it to discard the draft: the approval then lapses.',
    'disabled.whatBatch':
      'Nothing approved has changed, so the batch’s approval still holds. Ask the agent to enable the account again, then post. Or ask it to discard the draft: the whole batch then lapses, and its other documents need a new request.',
    'disabled.whatPending':
      'Approving is refused while the account is disabled. Ask the agent to enable it again, or to change the draft.',
    // Issue 354: why a request no longer covers its document.
    'staleCause.title':
      'This request no longer covers the document',
    'staleCause.titleBatch':
      'No longer covered by this batch: {count}',
    'staleCause.askedBeforeNumbers':
      'nobody edited it. It was asked for before v0.4.49, and an approval now also covers the VAT invoice’s series and number.',
    'staleCause.numbersNotCovered':
      'the request doesn’t cover the VAT invoice’s series and number. It was asked for before v0.4.49, or they were entered afterwards.',
    'staleCause.accountRateMoved':
      'nobody edited it. A line without a rate goes at its account’s rate, and entries posted or cancelled since the request changed that rate.',
    'staleCause.askAgain':
      'This request can no longer be used. Your agent can ask you again.',
    'staleCause.askAgainBatch':
      'The batch stops there. Your agent can ask again for the documents still open.',
    'cantPost.title':
      'Posting would stop: the goods or their value are no longer there',
    'cantPost.titlePending':
      'It can’t be approved now: posting would be refused',
    'cantPost.pendingSingle':
      'You can reject it. Or leave it waiting: if the reason goes away (the sale that took the goods is cancelled, say), it can be approved as it is.',
    'cantPost.pendingBatch':
      'You can reject the batch; the agent can then ask again for its other documents. Or leave it waiting: if the reason goes away (the sale that took the goods is cancelled, say), it can be approved as it is.',
    'cantPost.approvedSingle':
      'The approval still holds: if the reason goes away (the sale that took the goods is cancelled, say), it can be posted. If not, ask the agent to submit it and then to discard the draft: once the submit is refused, the draft can be discarded, and the approval lapses.',
    'cantPost.approvedBatch':
      'The batch’s approval still holds: if the reason goes away (the sale that took the goods is cancelled, say), it can be posted. If not, ask the agent to submit the batch and then to discard the draft: once the submit is refused, the draft can be discarded. The whole batch then lapses, and its other documents need a new request.',
    'cantPost.pendingTill':
      'It can be approved once the reason goes away: cancel what took the goods, say, and post that again after this session. If you reject it, the session can only ask again for the same documents.',
    'cantPost.approvedTill':
      'The approval still holds. Once the reason goes away (cancel what took the goods, say, and post that again after this session), post the batch.',
    // Issue 254: an invoice's reasons (agent-tools/invoicePostable.ts).
    'cantPost.titleDiscount':
      'Posting would stop: there is no discount account',
    'cantPost.titleAny':
      'Posting would stop: it would be refused now',
    'cantPost.discountWhy':
      'it takes a discount of {amount}, and the company has no discount account for it to post to.',
    'cantPost.discountSingle':
      'Ask your agent to set the discount account, or to take the discount off, and then to ask for approval again.',
    'cantPost.discountBatch':
      'Ask your agent to set the discount account, or to take the discount off, and then to ask for the whole batch’s approval again.',
    'cantPost.discountTill':
      'Ask your agent to set the discount account, and then ask for this session’s approval again.',
    'cantPost.rejectSingle':
      'You can also reject it.',
    'cantPost.rejectBatch':
      'You can also reject the batch.',
    'cantPost.invoice.pendingSingle':
      'Reject it. Your agent can then discard the draft and, if there is still something to bill or return, draft it again.',
    'cantPost.invoice.pendingBatch':
      'Reject the batch. Your agent can then discard that invoice or return, draft it again if there is still something to bill or return, and ask again for the other documents.',
    'cantPost.invoice.approvedSingle':
      'Ask your agent to submit it and then to discard the draft: once the submit is refused, the draft can be discarded, and the approval lapses.',
    'cantPost.invoice.approvedBatch':
      'Ask your agent to submit the batch and then to discard the draft: once the submit is refused, the draft can be discarded. The whole batch then lapses, and its other documents need a new request.',
    // Issue 354: an entry's lines in another currency.
    // Issue 354 (Product/UX): why, in the reader's language.
    'cantPost.entryWhy.moreThanBalance':
      '{account}: the line is for {amount}, more than the account’s balance of {available} in the posted entries. If an earlier entry is missing or still a draft, that one has to be posted first. Otherwise, ask your agent to give the exchange rate for the whole line.',
    'cantPost.entryWhy.laterEntries':
      '{account} has entries up to {latest}. A line in {currency} dated {date} would change the rate those were posted at: entries on such an account have to be posted in the order of their dates.',
    'cantPost.entryWhy.noGainAccount':
      'it has an exchange gain, and the company has no account for that. Ask your agent to set one in the accounting settings.',
    'cantPost.entryWhy.noLossAccount':
      'it has an exchange loss, and the company has no account for that. Ask your agent to set one in the accounting settings.',
    'cantPost.entry.pendingSingle':
      'Ask your agent to put it right as the reason says, or reject it. If the entry or its amounts change then, your agent asks you again.',
    'cantPost.entry.pendingBatch':
      'Ask your agent to put it right as the reason says, or reject the batch. If the entry or its amounts change then, your agent asks again for the whole batch.',
    'cantPost.entry.approvedSingle':
      'Ask your agent to put it right as the reason says. If the entry or its amounts change then, this approval no longer covers it, and your agent asks you again.',
    'cantPost.entry.approvedBatch':
      'Ask your agent to put it right as the reason says. If the entry or its amounts change then, this approval no longer covers it, and your agent asks again for the documents not posted yet.',
    'cantPost.openBatch': 'Open batch {batch} to decide it',
    'cantPost.before':
      'Documents that still post before it: {count}. Posting stops there; nothing after it posts.',
    'cantPost.beforeNone':
      'No document posts before it: posting stops there, and nothing after it posts.',
    'block.cantPost': 'posting would be refused now',
    'block.budgetBaseGone': 'the budget it revises is no longer official',
    'block.postsToDisabled': 'a document posts to a disabled account',
    // r40 (#24): India GST: the register, GSTR-1, GSTR-3B's warnings, refusals.
    'nav.gst': 'GST register',
    'gst.title': 'GST register',
    'gst.intro':
      'Posted sales or purchase invoices and notes, one row per GST category, their tax from the ledger. Read-only: the returns are filed on the GST portal.',
    'gst.notIndia': 'The GST register is for a company in India.',
    'gst.kind': 'Register',
    'gst.kind.sales': 'Sales',
    'gst.kind.purchase': 'Purchases',
    'gst.company': 'Company GSTIN {gstin} · state {state}',
    'gst.none': 'none',
    'gst.noRows': 'Nothing posted in this period.',
    'gst.issuesTitle': 'To fix before a return',
    'gst.col.invoice': 'Invoice',
    'gst.col.party': 'Party',
    'gst.col.placeOfSupply': 'Place of supply',
    'gst.col.supply': 'Category',
    'gst.col.taxableValue': 'Taxable value',
    'gst.col.cess': 'Cess',
    'gst.col.afterTax': 'After-tax adjustment',
    'gst.col.invoiceValue': 'Invoice value',
    'gst.col.rate': 'Rate',
    'gst.creditNote': 'Credit note against {against}',
    'gst.debitNote': 'Debit note against {against}',
    'gst.unregistered': 'unregistered',
    'gst.state.inter': 'inter-state',
    'gst.state.intra': 'intra-state',
    'gst.state.unknown': 'state unknown',
    'gst.rate': '{rate}%',
    'gst.supply.nil': 'Nil rated',
    'gst.supply.exempt': 'Exempt',
    'gst.supply.nonGst': 'Non-GST',
    'gst.noHsn': 'no HSN',
    'gst.total': 'Total ({count})',
    'gst.help':
      'The taxable value is what the tax was charged on. The after-tax adjustment is the rest of the invoice value: loyalty points redeemed, an invoice discount, the round-off. Taxable value + tax + adjustment = invoice value. Each tax is read from the ledger.',
    'gst.issue.PLACE_OF_SUPPLY_UNKNOWN':
      'no place of supply: the party has no state (no address and no GSTIN).',
    'gst.issue.IGST_ON_INTRA_STATE_SUPPLY':
      'IGST charged on a supply within one state: it should be CGST and SGST.',
    'gst.issue.CGST_ON_INTER_STATE_SUPPLY':
      'CGST and SGST charged on a supply between two states: it should be IGST.',
    'gst.issue.MIXED_TAX_HEADS': 'both IGST and CGST/SGST on one invoice.',
    'gst.issue.COMPANY_STATE_UNKNOWN':
      'the company’s state is not known: set its GSTIN or its address.',
    'gst.issue.AFTER_TAX_REDUCTION':
      'a reduction of a rupee or more after tax (loyalty points, an invoice discount): the tax was charged on the value before it.',
    'gst.issue.HSN_MISSING': 'an item has no HSN or SAC code.',
    'gst.issue.SHIPPING_BILL_MISSING':
      'an export of goods has no shipping bill: table 6A needs its port code, number and date.',
    'gst.issue.GST_JOURNAL_ENTRIES':
      'Journal entries on the GST accounts in this period: {count} (debit {debit}, credit {credit}). GSTR-3B is read from posted invoices only, so they are not in it: check whether any belongs in the return before filing.',
    'gst.refusal.PLACE_OF_SUPPLY_LOCKED':
      'The party’s place of supply can’t change: it has invoices posted before addresses were stored with them, and a past return reads the address as it is now.',
    'gst.refusal.GSTIN_LOCKED':
      'The party’s GSTIN can’t change while it has posted invoices or notes: a past return would move them between B2B and B2C. Create a new party for the new registration.',
    'gstr1.intro':
      'GSTR-1’s tables from the GST register, for the period. Each table’s CSV has the portal’s columns.',
    'gstr1.empty': 'Nothing in this table for the period.',
    'gstr1.table.b2b': '4A · B2B: to registered persons',
    'gstr1.table.b2cl':
      '5 · B2CL: large inter-state supplies to unregistered persons',
    'gstr1.table.b2cs': '7 · B2CS: other supplies to unregistered persons',
    'gstr1.table.exp': '6A · EXP: exports',
    'field.gstExport': 'Export',
    'field.shippingBill': 'Shipping bill',
    'gst.export.WPAY': 'with payment of IGST (WPAY)',
    'gst.export.WOPAY': 'under bond or LUT, without IGST (WOPAY)',
    'gst.shippingBill.value': 'No. {number}, {date}, port {port}',
    'gst.shippingBill.none':
      'not recorded yet: table 6A needs its port code, number and date',
    'gstr1.col.exportType': 'Export type',
    'gstr1.col.shippingBill': 'Shipping bill',
    'gstr1.col.urType': 'UR type',
    'gstr1.urType.B2CL': 'B2CL: a large inter-state supply',
    'gstr1.urType.EXPWP': 'EXPWP: an export with IGST paid',
    'gstr1.urType.EXPWOP': 'EXPWOP: an export without IGST',
    'gstr1.table.cdnr':
      '9B · CDNR: credit and debit notes to registered persons',
    'gstr1.table.cdnur':
      '9B · CDNUR: credit and debit notes to unregistered persons',
    'gstr1.table.nil': '8 · Nil rated, exempted and non-GST supplies',
    'gstr1.table.hsn': '12 · HSN summary',
    'gstr1.col.supplies': 'Supplies',
    'gstr1.col.quantity': 'Quantity',
    'gstr1.nil.inter.registered': 'Inter-state supplies to registered persons',
    'gstr1.nil.inter.unregistered':
      'Inter-state supplies to unregistered persons',
    'gstr1.nil.intra.registered': 'Intra-state supplies to registered persons',
    'gstr1.nil.intra.unregistered':
      'Intra-state supplies to unregistered persons',
    'gstr1.notFilledTitle': 'Tables Pacioli does not fill',
    'gstr1.tableNo': 'Table {table}',
    'gstr1.notFilled.6B_6C':
      'supplies to SEZ units and developers, and deemed exports: not recorded as such (exports are in 6A).',
    'gstr1.notFilled.11':
      'advances received and adjusted: GST on advances is not recorded.',
    'gstr1.notFilled.9A_9C_10':
      'amendments: a posted invoice is changed only by a credit or debit note, and a note only by another note.',
    'gstr1.notFilled.13': 'documents issued: not counted yet.',
    'gstr1.notFilled.14_15':
      'supplies through e-commerce operators: not recorded.',
    'forms.warningsTitle': 'To check before filing',
    // Task vn10 (issues 108 and 110): what B03's lines 21 to 36 can't place.
    'forms.cashLines.materials':
      'Materials from stock went into an asset. They are on line 21 as if paid for now, and off the change in inventories.',
    'forms.cashLines.bondPaid':
      'Cash was paid on bonds issued (343) in a period in which bonds were issued. It is on line 34, as a repayment. If it was the cost of issuing the bonds, take it off line 33 instead.',
    'forms.cashLines.stakeFromLoan':
      "A stake in another company was paid for straight from a loan, so no cash passed through your accounts. It is on no line. The circular doesn't say whether the loan and the stake belong on this form: ask your accountant before you file it.",
    'forms.cashLines.stakePaid':
      "Cash was paid to, or came back from, the seller of a stake in another company, and your books don't say exactly what it was for. It is on line 25 (B03-DN) or 23 (B03-DNN), as far as the stake goes. Link the payment to its invoice, or check the amount.",
    'forms.cashLines.soldApart':
      "A stake in another company or an investment property left your books in an entry that doesn't have all the cash. What you receive for it separately is in operating. It belongs on line 22 for property, and on 26 (B03-DN) or 24 (B03-DNN) for a stake, in the period you receive it. Correct the form before you file it.",
    'forms.cashLines.saleReceivedApart':
      "Part of what a buyer owed you for a stake in another company or an investment property sold on credit was settled without cash in this entry: you received it before the sale (an advance), or it was set off against another account (a deposit, or what you owe the buyer). It is on no investing line. Up to the amount beside it may be for the sale. If it came as cash, it belongs on line 22 for property, and on 26 (B03-DN) or 24 (B03-DNN) for a stake, in the period you received it. Correct the form before you file it.",
    'forms.cashLines.settledApart': 'up to {amount} may be for the sale',
    'forms.cashLines.saleReceivedUnclear':
      "A buyer who owes you for a stake in another company or an investment property sold on credit, and for other things too, paid you, and the receipt isn't linked to the sale. It is in operating. If it was for the sale, it belongs on line 22 for property, and on 26 (B03-DN) or 24 (B03-DNN) for a stake, up to what is still owed for the sale (beside it). Link the receipt to the sale's journal entry, or correct the form before you file it.",
    'forms.cashLines.owedForSale': '{amount} still owed for the sale',
    'forms.cashLines.fullForm':
      'The line numbers are those of {form}, the full form.',
    'forms.interest.counted':
      'Loan interest on this form is what these accounts hold: {list}.',
    'forms.interest.none':
      'Loan interest has no figure of its own on this form: your chart keeps it with other financial expenses, and Pacioli doesn’t guess which is which.',
    'forms.interest.ownerOnly':
      'The owner can choose the accounts that hold it.',
    'forms.interest.choose':
      'Choose the accounts that hold interest',
    'forms.interest.change':
      'Change the accounts',
    'forms.interest.help':
      'Tick the financial expense (635) accounts that hold interest on loans. An account takes its sub-accounts. The income statement, the cash flow statement and their notes then use it, for earlier years too.',
    'forms.interest.capToo':
      'The CIT page uses the same list for the interest cap.',
    'forms.interest.capMoves':
      'The CIT page uses the same list for the interest cap. Your company has a related party, so saving here also changes that cap.',
    'forms.interest.noAccount':
      'Your chart has no 635 account, so there is no loan interest to show.',
    'forms.interest.single':
      '635 has no sub-accounts. If you tick it, everything on it counts as loan interest, except the exchange differences Pacioli posted itself. To show interest alone, ask your agent to open a separate account for it, such as 6351, and to move the interest there.',
    'forms.interest.save':
      'Save',
    'forms.interest.saving':
      'Saving…',
    'forms.interest.cancel':
      'Cancel',
    'forms.interest.reason':
      'Saved on the statutory forms page',
    'forms.cashLines.interestUnclear':
      'Loan interest may have been paid here, and your books don’t say: the account it was paid from (such as 335) also holds other debts, or it was paid in advance (242). The cash is on that account’s line, not on the line for interest paid. A separate account for interest only, such as 3351, makes it certain.',
    'forms.cashLines.bondRepo':
      'Cash was paid or received for government bonds sold with a promise to buy them back (account 171). It is on lines 16 and 17, because the account does not say which side your company is on. If you sold the bonds, it belongs on lines 33 and 34. If you bought them, it belongs on 23 and 24. Your agent can record which it is, and the form then follows.',
    'forms.cashLines.preferredShares':
      'Cash was paid or received for preferred shares (account 41112). It is on lines 31 and 32, as equity. If your company must buy the shares back, they are a debt, and the cash belongs on lines 33 and 34. Your agent can record that, and the form then follows.',
    'forms.cashLines.incomeTax':
      'An investing or financing amount was set against income tax, with no cash. It is still on its line.',
    'forms.cashLines.assetOtherAccount':
      'Fixed assets were recorded against an account that is not a supplier’s, such as import duty. The amount is on line 21 as if paid now.',
    'forms.cashLines.foreignInvoice':
      'A foreign-currency invoice with fixed assets on it was paid. Line 21 has the assets at the invoice’s rate; the exchange difference is in operating.',
    'forms.cashLines.partlyCash':
      'A debt for fixed assets was settled against another account, not in cash. It is on line 21 as if paid.',
    'forms.cashLines.refund':
      'A supplier who took fixed assets back paid money that is not linked to the credit note. It is taken off line 21.',
    'forms.cashLines.unlinkedPayment':
      'A payment to a supplier with an unpaid invoice for fixed assets is not linked to an invoice. It is on line 21 as if it paid for the assets. Link it to the invoice it paid.',
    'forms.cashLines.paidInAdvance':
      'Fixed assets were billed by a supplier who had been paid in advance. The advance is on line 21 with the bill. It was paid in an earlier period, or is not linked to the bill.',
    'forms.cashLines.openAdvance':
      'A supplier was paid in advance and has no bill yet. The advance is in payables. If it was for building work, it belongs on line 21 in the period it was paid: correct the form before you file it. Pacioli moves it there when the contractor’s bill is posted. If it was for anything else, leave it.',
    'forms.cashLines.advanceFreed':
      'This entry shows that an earlier payment to the supplier has no bill yet. From this entry on it is an advance, in payables. If it was for building work, it belongs on line 21 in this period: correct the form before you file it. Pacioli moves it there when the contractor’s bill is posted. If it was for anything else, leave it.',
    'forms.cashLines.correctedHere':
      'Line 21 is put right here: this entry shows that an earlier payment, linked to nothing, paid for something other than Pacioli had taken it to. A form you have already filed stays as it is.',
    'forms.cashLines.advanceBilledLater':
      'An advance to a building contractor is on line 21 because of a bill dated after this period. Before the bill was posted it was in payables. A form you have already filed shows the old split; the totals are the same.',
    'forms.cashLines.moved': '{amount} moved from payables to line 21 by the bill',
    'forms.cashLines.assetByJournal':
      'A supplier owed for fixed assets and for other things was paid. The payment is on line 21, up to the amount of the assets.',
    'forms.statement.gstr3b': 'GSTR-3B',
    // #47: sales and purchase orders.
    'nav.orders': 'Orders',
    'docType.SalesOrder': 'Sales order',
    'docType.PurchaseOrder': 'Purchase order',
    'docType.Budget': 'Budget',
    'field.order': 'Order',
    'docPage.fromOrder': 'Made from order',
    'orders.title': 'Orders',
    'orders.intro':
      'Sales and purchase orders, and how far each line has come. An order never posts: the invoices, shipments and receipts made from it are approved like any other document.',
    'orders.side.label': 'Side',
    'orders.side.sales': 'Sales orders',
    'orders.side.purchase': 'Purchase orders',
    'orders.filter.label': 'Which orders',
    'orders.filter.open': 'Open',
    'orders.filter.toDeliver': 'To deliver or receive',
    'orders.filter.toBill': 'To bill',
    'orders.filter.all': 'All',
    'orders.empty.open':
      'No open orders: none confirmed with something left to deliver or bill.',
    'orders.empty.toDeliver': 'Nothing left to deliver or receive.',
    'orders.empty.toBill': 'Nothing left to bill.',
    'orders.empty.all': 'No orders yet.',
    'orders.count.one': '{count} order',
    'orders.count.other': '{count} orders',
    'orders.col.order': 'Order',
    'orders.col.customer': 'Customer',
    'orders.col.supplier': 'Supplier',
    'orders.col.expected': 'Expected',
    'orders.col.state': 'State',
    'orders.col.total': 'Total',
    'orders.col.left': 'Left',
    'orders.col.ordered': 'Ordered',
    'orders.col.delivered': 'Delivered',
    'orders.col.received': 'Received',
    'orders.col.billed': 'Billed',
    'orders.col.returned': 'Returned',
    'orders.col.lineLeft': 'Left',
    'orders.status.draft': 'Draft',
    'orders.status.confirmed': 'Confirmed',
    'orders.status.closed': 'Closed',
    'orders.status.cancelled': 'Cancelled',
    // #75 (task 75): goods ordered, nothing delivered (or billed) yet.
    'orders.state.open': 'Not delivered',
    'orders.state.partlyDone': 'Partly delivered or billed',
    'orders.state.delivered': 'Delivered, not all billed',
    'orders.state.billed': 'Billed, not all delivered',
    'orders.state.completed': 'Completed',
    // #75 (S3-5, lead ui r101): an order with nothing to deliver (services
    // only), sales or purchase alike.
    'orders.state.toBill': 'To bill',
    'orders.state.partlyBilled': 'Partly billed',
    'orders.state.purchase.open': 'Not received',
    'orders.state.purchase.partlyDone': 'Partly received or billed',
    'orders.state.purchase.delivered': 'Received, not all billed',
    'orders.state.purchase.billed': 'Billed, not all received',
    'orders.left.toDeliver.one': '{count} line to deliver',
    'orders.left.toDeliver.other': '{count} lines to deliver',
    'orders.left.toReceive.one': '{count} line to receive',
    'orders.left.toReceive.other': '{count} lines to receive',
    'orders.left.toBill.one': '{count} line to bill',
    'orders.left.toBill.other': '{count} lines to bill',
    'orders.left.none': 'Nothing left',
    'orders.lineLeft.toDeliver': '{quantity} to deliver',
    'orders.lineLeft.toReceive': '{quantity} to receive',
    'orders.lineLeft.toBill': '{quantity} to bill',
    'orders.notStock': 'Not a stock item: nothing to deliver',
    'orders.inDrafts': '{quantity} in drafts',
    'orders.returned.split.sales': '{delivery} goods back, {billing} credited',
    'orders.returned.split.purchase':
      '{delivery} goods sent back, {billing} debited',
    'orders.back': 'All orders',
    'orders.neverPosts':
      'An order never posts. What it makes (invoices, shipments, receipts) comes to you for approval like any other document.',
    'orders.ended.closed':
      'Closed: nothing more is expected on it. Why: {reason}',
    'orders.ended.cancelled': 'Cancelled. Why: {reason}',
    'orders.noReason': 'no reason given',
    'orders.expected.sales': 'To deliver by',
    'orders.expected.purchase': 'Expected by',
    'orders.rateInfo': 'rate {rate}, for information',
    'orders.paymentTerms': 'Payment terms',
    'orders.days': '{days} days',
    'orders.fromQuote': 'From quote',
    'orders.netTotal': 'Net total',
    'orders.grandTotal': 'Grand total',
    'orders.terms': 'Terms',
    'orders.documents': 'Made from this order',
    'orders.noDocuments': 'Nothing made from it yet.',
    'orders.made.draft': 'Draft',
    'orders.made.posted': 'Posted',
    'orders.made.cancelled': 'Cancelled',
    'orders.refusal.ORDER_QUANTITY_REFUSED':
      'Not requested: these documents would take an order line past what was ordered (counting what was delivered or billed before).',
    // #46: several companies.
    'nav.companies': 'Companies',
    'companies.title': 'Companies',
    'companies.intro':
      'Each company has its own books and its own two keys: an approver key for you, an agent key for its agent.',
    'companies.current': 'You are signed in to',
    'companies.switchHow':
      'To work in another company, sign out and sign in with that company’s approver key. Pacioli keeps no key for another company.',
    'companies.switch': 'Sign out to switch company',
    'companies.notOwner':
      'Only the installation owner (the first company’s approver key) sees every company and makes new ones.',
    'companies.list': 'Every company',
    'companies.group.current': 'Signed in to',
    'companies.col.name': 'Company',
    'companies.col.id': 'Id',
    'companies.col.country': 'Country',
    'companies.col.currency': 'Currency',
    'companies.thisOne': 'this one',
    'companies.brokenTitle': 'Folders that didn’t open',
    'companies.broken.incomplete':
      'incomplete: its folder is missing its file or its keys',
    'companies.broken.company_limit':
      'not opened: the most companies open at once was reached (PACIOLI_MAX_OPEN_COMPANIES)',
    'companies.broken.open_failed':
      'its file didn’t open (the reason is in the server’s log)',
    'companies.broken.duplicate_tokens':
      'its folder holds the same key as another folder, so it wasn’t opened: move all but one aside',
    'companies.broken.whatif_copy':
      'its file is a what-if copy, which never opens as a company’s books: put the company’s own file back, or restore it from a backup (backups/)',
    'companies.made': '{name} is made.',
    'companies.token.approverToken': 'Its approver key',
    'companies.token.approverTokenHelp':
      'Yours: you sign in to this company and approve with it. Never give it to an agent.',
    'companies.token.agentToken': 'Its agent key',
    'companies.token.agentTokenHelp':
      'For this company’s agent only: with it the agent drafts, never approves.',
    'companies.notAgain':
      'Shown on this page only. You can show them again from the list; each time is recorded.',
    'companies.saved': 'I saved both',
    'companies.new.title': 'New company',
    'companies.new.intro':
      'A company of its own on this installation, with its own books and keys.',
    'companies.new.advanced': 'Advanced',
    'companies.keyRule':
      'Any open company’s agent key and a further company’s approver key can be shown again here; each showing is recorded. Your own approver key and a cashier’s sign-in key are never shown again.',
    'companies.new.id': 'Its id',
    'companies.new.idHelp':
      'Lowercase letters, digits and hyphens, at most 40; it names the company’s folder.',
    'companies.new.idRequired': 'Give it an id.',
    'companies.new.idBad':
      'Lowercase letters, digits and hyphens only, at most 40, and not “main”.',
    'companies.new.nameRequired': 'Give the company’s name.',
    'companies.new.countryRequired': 'Give its country.',
    'companies.new.countryHelp':
      'In English, as the setup page names it, e.g. Vietnam, India, United States.',
    'companies.new.currencyHelp':
      'Optional: the country’s currency by default.',
    'companies.new.send': 'Make the company',
    'companies.refused.ownerOnly':
      'Only the installation owner (the first company’s approver key) makes companies.',
    'companies.refused.id':
      'That id can’t be used: lowercase letters, digits and hyphens, at most 40, not “main”.',
    'companies.refused.exists': 'A company with that id exists already.',
    'companies.refused.fields': 'A company needs its name and its country.',
    'companies.refused.limit':
      'As many companies as may be open at once are open. Ask whoever runs this installation.',
    'companies.refused.noDataDir':
      'This installation’s own company isn’t on a file yet, so no further company can be made.',
    'companies.col.actions': 'What you can do',
    'companies.col.archivedAt': 'Archived',
    'companies.rename': 'Rename',
    'companies.archive': 'Archive',
    'companies.unarchive': 'Unarchive',
    'companies.reveal': 'Show approver key',
    'companies.archivedTitle': 'Archived companies',
    'companies.archivedIntro':
      'Kept on disk, never opened. Unarchiving backs a company up first, then opens it again.',
    'companies.revealed': '{name}’s approver key',
    'companies.revealedNotAgain':
      'Shown on this page only. You can show it again from the list; each time is recorded.',
    'companies.revealedSaved': 'I saved it',
    'companies.new.chooseCountry': 'Choose its country',
    'companies.new.countryListHelp':
      'Its currency, chart of accounts and fiscal year follow the country; change them if you need to.',
    'companies.act.title.rename': 'Rename {name}',
    'companies.act.title.archive': 'Archive {name}',
    'companies.act.title.unarchive': 'Unarchive {name}',
    'companies.act.title.reveal': 'Show {name}’s approver key',
    'companies.act.what.rename':
      'The company’s name only; its id, books and keys stay.',
    // tools r124 (lead r122 S4): the workspace is free only when it holds one.
    'companies.act.what.archive':
      '{name} closes: its keys stop working and it no longer opens. Its books stay on disk. Approved work not yet posted stops this.',
    'companies.act.what.archiveLinked':
      '{name} closes: its keys stop working, it no longer opens, and workspace {slug} is free for another company. Its books stay on disk. Approved work not yet posted stops this.',
    'companies.act.what.unarchive':
      '{name} is backed up first, then opened again with its own keys, linked to no workspace.',
    'companies.act.what.reveal':
      'Its approver key is shown on this page only, and the showing is recorded. Whoever has it approves for {name}: never give it to an agent.',
    'companies.act.send.rename': 'Rename',
    'companies.act.send.archive': 'Archive',
    'companies.act.send.unarchive': 'Unarchive',
    'companies.act.send.reveal': 'Show it',
    'companies.act.reason': 'Reason',
    'companies.act.reasonHelp':
      'Recorded in the action log, with your name ({name}).',
    'companies.act.reasonRequired': 'Say why.',
    'companies.rename.name': 'Its new name',
    'companies.rename.required': 'Give its name.',
    'companies.rename.tooLong': 'At most 200 characters.',
    'companies.done.archived': '{name} is archived.',
    'companies.done.unarchived':
      '{name} is open again. Backed up first: {backup}',
    'companies.done.unarchivedNoBackup':
      '{name} is open again. No backup was needed: {reason}.',
    'companies.done.renamed': 'Renamed: {before} is now {after}.',
    'companies.pending.approvals': 'Approvals:',
    'companies.pending.batches': 'Batches:',
    'companies.pending.where':
      'They are that company’s: sign in with its approver key to post them, or reject them, then archive it.',
    'companies.refused.ownerFields': 'The action needs your name and a reason.',
    'companies.refused.notFound': 'There is no such company.',
    'companies.refused.archived': 'That company is archived.',
    'companies.refused.notArchived': 'That company isn’t archived.',
    'companies.refused.hasPending':
      'That company has approved work not yet posted.',
    'companies.refused.busy':
      'That company is still answering requests; nothing changed. Try again in a moment.',
    'companies.refused.mainNotArchivable':
      'This installation’s own company can’t be archived.',
    'companies.refused.mainTokenNotShown':
      'This installation’s own approver key isn’t shown here.',
    'companies.refused.confirmRequired':
      'Showing a key needs your confirmation.',
    'companies.refused.backupFailed':
      'The backup failed, so nothing was opened.',
    'companies.refused.notReady':
      'That company’s file is still opening; try again shortly.',
    'companies.refused.incomplete':
      'That company’s folder is missing a key; nothing was opened.',
    'companies.refused.tokenTaken':
      'A key of that company is another company’s; each company has its own.',
    'companies.refused.tokenRequired':
      'This installation keeps several companies: sign in with the company’s own key.',
    'companies.refused.mismatch': 'The key is for another company.',
    'companies.refused.archiveFailed':
      'Archiving failed after the company was closed: it stays closed and its keys are refused. Restart Pacioli to reopen it.',
    'companies.refused.duplicateTokens':
      'Another folder holds this company’s keys too, so nothing was opened. Move the copy aside, then unarchive again.',
    'companies.refused.whatIfCopy':
      'This company’s file is a what-if copy, which never opens as a company’s books, so nothing was opened. Put the company’s own file back, then unarchive again.',
    // #83 (lead r101): a company and its RealTimeX workspace.
    'companies.refused.workspaceSlug':
      'That isn’t a workspace name Pacioli can keep: use letters, digits, dots, dashes or underscores, at most 100 characters.',
    'companies.refused.companyBound':
      'This company is linked to a workspace already. Unlink it first.',
    'companies.refused.workspaceHasCompany':
      'That workspace already keeps another company’s books. A workspace keeps one company.',
    'companies.refused.companyNotBound':
      'This company isn’t linked to a workspace.',
    'companies.refused.workspaceHeader':
      'The call named a workspace Pacioli can’t read.',
    'companies.refused.workspaceNotSaved':
      'Pacioli couldn’t record the workspace. Try again shortly.',
    'companies.refused.agentKeyInEnv':
      'Main’s agent key is set in PACIOLI_AGENT_TOOL_TOKEN, in the environment Pacioli was started with, not kept in its data folder, so it can’t be replaced here. Change it there, then restart Pacioli.',
    'companies.refused.ownerActNotRecorded':
      'It was done, but Pacioli couldn’t record it in the owner’s log. Reload Companies to see where it stands; if the agent key was replaced, Show agent key gives the new one.',
    'companies.refused.workspaceRequired':
      'This company is linked to a workspace, and the call didn’t name one.',
    'companies.refused.workspaceMismatch':
      'This company is linked to another workspace.',
    'action.confirm': 'CONFIRM ORDER',
    'doc.confirmBudget':
      'Approving makes this budget official exactly as shown. It posts nothing.',
    'doc.confirm':
      'Approving lets this purchase order be confirmed exactly as shown. It posts nothing.',
    'list.actionFilter': 'Action',
    'list.action.all': 'Every action',
    'list.action.submit': 'Post',
    'list.action.cancel': 'Cancel',
    'list.action.confirm': 'Confirm an order',
    'confirm.title': 'Approve confirming {name}',
    'confirm.expected': 'Expected {date}',
    'confirm.rate': '{currency} at {rate} (the order’s own rate)',
    'confirm.col.unit': 'Unit',
    'confirm.taxRow': 'Tax {account} ({rate}%)',
    'confirm.taxRowNoRate': 'Tax {account}',
    'confirm.total': 'Total {currency}',
    'confirm.company.above':
      'In {currency}: {total}, above the sign-off threshold of {threshold}.',
    'confirm.company.notAbove':
      'In {currency}: {total}, not above the sign-off threshold of {threshold} now: no sign-off is needed any more.',
    'confirm.company.noThreshold':
      'In {currency}: {total}. No sign-off threshold is set now.',
    'confirm.company.unknown':
      'Its total in {currency} isn’t known (a foreign order with no rate).',
    'confirm.postsNothing':
      'Confirming an order posts nothing: no ledger entry is made, now or when it is confirmed.',
    'settings.threshold.title': 'Purchase order sign-off',
    'settings.threshold.what':
      'A purchase order whose total in the company currency is above this amount can be confirmed only after a Human approves it. Agents can’t change this.',
    'settings.threshold.state': 'Sign-off: {state}',
    'settings.threshold.none': 'off (no purchase order needs one)',
    'settings.threshold.zero': 'every purchase order with a positive total',
    'settings.threshold.above': 'purchase orders above {amount}',
    'settings.threshold.amount': 'Amount in {currency}',
    'settings.threshold.zeroHelp':
      '0 means every purchase order with a positive total needs a sign-off. Clear it to need none.',
    'settings.threshold.badAmount':
      'An amount of 0 or more, with at most 6 decimals.',
    'settings.threshold.set': 'Set the threshold',
    'settings.threshold.clear': 'Clear the threshold',
    'settings.threshold.changed': 'Sign-off is now {state} (recorded as {id}).',
    'settings.threshold.confirmSet': 'Set the sign-off threshold: {state}?',
    'settings.threshold.confirmClear': 'Clear the sign-off threshold?',
    'settings.threshold.confirmWhat':
      'It applies to every purchase order confirmed from now on; orders already confirmed keep their sign-off.',
    'orders.signOff.needed': 'Needs sign-off',
    'orders.signOff.approval': 'Its approval: {status}.',
    'orders.signOff.none':
      'Needs a Human’s approval before it can be confirmed; none has been requested yet.',
    'orders.signOff.used': 'Confirmed under approval',
    'orders.refusal.SIGN_OFF_NOT_NEEDED':
      'This purchase order needs no sign-off: its total in the company currency is not above the threshold (or no threshold is set). It can be confirmed without one.',
    'orders.refusal.APPROVAL_REQUIRED':
      'Confirming this purchase order needs a Human’s approval first: its total is above the sign-off threshold.',
    'orders.refusal.AMEND_NEEDS_SIGNOFF':
      'This change would need a new sign-off: an order confirmed with one may only be reduced, and one confirmed without may not go above the threshold. Nothing changed; order the rest on a second purchase order.',
    'orders.refusal.RATE_REQUIRED':
      'This purchase order is in another currency and has no exchange rate: set its rate so its total can be compared with the sign-off threshold.',
    'dims.costCenter': 'Cost centre: {name}',
    'dims.project': 'Project: {name}',
    'dims.donorRestriction': 'Donor restriction: {name}',
    'dims.purpose.member-goods': 'For members: goods supplied',
    'dims.purpose.member-services': 'For members: services',
    'dims.purpose.member-produce': 'For members: their produce stored, processed or sold',
    'dims.purpose.member-brokering': 'For members: brokering',
    'dims.purpose.member-loan': 'For members: internal loan',
    'dims.purpose.others': 'For business with others',
    'dims.purpose.fund': 'For the indivisible fund',
    'nav.dimensions': 'Cost centres & projects',
    'dims.title': 'Cost centres and projects',
    'dims.intro':
      'What a line’s cost centre and project can be. The agent makes and changes them with its tools, recorded; this page reads them.',
    'dims.costCenters': 'Cost centres',
    'dims.leavesOnly':
      'A line takes a cost centre that isn’t a group or disabled: groups hold other centres.',
    'dims.noCostCenters': 'No cost centres yet.',
    'dims.group': 'group',
    'dims.disabled': 'disabled',
    'dims.projects': 'Projects',
    'dims.noProjects': 'No projects yet.',
    'dims.col.project': 'Project',
    'dims.col.party': 'Party',
    'dims.col.status': 'Status',
    'dims.col.income': 'Income',
    'dims.col.cost': 'Cost',
    'dims.ytd': 'This year to date, {from} – {to}',
    'dims.toPl': 'Profit and loss by cost centre',
    'dims.unassigned':
      'Not assigned to a centre: income {income} · cost {cost}',
    'dims.open': 'open',
    'dims.closed': 'closed',
    'cashiers.refused.tokenInvalid':
      'This cashier sign-in doesn’t work: it was revoked, is unknown, or belongs to a company that isn’t open. Ask the approver for a new one.',
    'cashiers.refused.notAllowed':
      'A cashier sign-in reaches only the till; this needs the approver key.',
    'cashiers.refused.fields':
      'Give the cashier’s full name: at most 140 characters, no control characters.',
    'cashiers.refused.approverFields':
      'The action needs your name and a reason.',
    'cashiers.refused.notFound': 'There is no such cashier.',
    'cashiers.refused.revoked': 'That cashier’s sign-in is already revoked.',
    'cashiers.refused.noId': 'No free cashier id was found; try again.',
    'draft.col.costCenter': 'Cost centre (optional)',
    'draft.col.project': 'Project (optional)',
    'draft.dims.costCenterDefault':
      'The default (the item’s or account’s, if any)',
    'draft.dims.projectNone': 'None',
    'draft.dims.componentHelp': 'Needed when the line spends from the reserve fund.',
    'draft.dims.componentsNoneYet': 'No components yet. Ask your agent to add the reserve’s components, such as “Roof replacement”.',
    'draft.issue.itemTwice':
      'This item is on line {n} already, with the same cost centre and project: combine the lines, or give this one its own cost centre or project.',
    'dims.refused.group':
      'That cost centre is a group: choose one of the centres under it.',
    'dims.refused.disabled': 'That cost centre is disabled.',
    'dims.refused.projectClosed': 'That project is closed.',
    'dims.refused.projectDisabled': 'That project is disabled.',
    'dims.refused.balanceSheet':
      'A cost centre or project goes only on an income or expense line; this line’s account is neither.',
    // issue 104 P2 (core2 r178): COMPONENT_REQUIRED, at the line's Component.
    'dims.refused.componentRequired': 'This line spends from the reserve fund, so it must name its component, such as “Roof replacement”. Choose it in Component, or ask your agent to add one.',
    'dims.refused.inUse':
      'That cost centre or project is in use, so it can’t be changed that way.',
    'dims.refused.unknown': 'There is no such cost centre.',
    'dims.refused.projectUnknown': 'There is no such project.',
    'dims.refused.defaultUnknown':
      'The default cost centre given doesn’t exist.',
    'dims.refused.defaultGroup':
      'A default cost centre can’t be a group: choose one of the centres under it.',
    'dims.refused.defaultDisabled':
      'A default cost centre can’t be a disabled one.',
    'pl.groupBy': 'Columns',
    'pl.groupBy.none': 'By period',
    'pl.groupBy.costCenter': 'By cost centre',
    'pl.groupBy.project': 'By project',
    'pl.unassigned': 'Unassigned',
    'pl.groupedNote.costCenter':
      'A column for each cost centre found in these dates, then Unassigned (rows without one), then the total. A group’s own figure: choose By period and filter by the group.',
    'pl.groupedNote.project':
      'A column for each project found in these dates, then Unassigned (rows without one), then the total.',
    'report.costCenter': 'Cost centre',
    'report.project': 'Project',
    'hoa.draft.col.project': 'Component',
    'hoa.draft.dims.projectNone': 'None',
    'hoa.dims.project': 'Component: {name}',
    'hoa.report.project': 'Component',
    'hoa.ledger.filter.project': 'component {name}',
    'fundTransfer.title': 'Fund transfer',
    'fundTransfer.moves': 'Moves {amount} from the {from} to the {to}. Nothing is spent.',
    'report.dimAll': 'All',
    'report.dimNone': 'None set',
    'report.groupBy': 'Sum by',
    'report.groupBy.none': 'Nothing',
    'report.groupBy.costCenter': 'Cost centre',
    'report.groupBy.project': 'Project',
    'signin.cashier':
      'This is a cashier’s sign-in: you’ll see only the till, under your own name.',
    'app.signedInAsCashier': 'Cashier: {name}',
    'nav.tillCashiers': 'Cashiers',
    'nav.cardClearing': 'Card takings waiting',
    'cashiers.title': 'Cashiers',
    'cashiers.intro':
      'Each cashier signs in to the till with their own sign-in. Only the till opens with it: no approvals, no books. You can revoke one at any time.',
    'cashiers.list': 'This company’s cashiers',
    'cashiers.none':
      'No cashiers yet. Until you add one, the till opens only with your sign-in.',
    'cashiers.count.one': '{count} cashier',
    'cashiers.count.other': '{count} cashiers',
    'cashiers.col.name': 'Cashier',
    'cashiers.col.made': 'Added',
    'cashiers.col.state': 'Sign-in',
    'cashiers.madeBy': '{at}, by {by}',
    'cashiers.active': 'Active',
    'cashiers.revokedAt': 'Revoked {at} by {by}: {reason}',
    'cashiers.revoke': 'Revoke',
    'cashiers.revokeTitle': 'Revoke {name}’s sign-in?',
    'cashiers.revokeWhat':
      'From their next step the till refuses it. This can’t be undone: to let them back, add them again with a new sign-in.',
    'cashiers.revoked': '{name}’s sign-in is revoked.',
    'cashiers.added': '{name} added.',
    'cashiers.reasonRequired': 'Say why.',
    'cashiers.new.title': 'Add a cashier',
    'cashiers.new.intro':
      'You get their sign-in once, right after. Give it to them yourself; Pacioli never shows it again.',
    'cashiers.new.name': 'Cashier’s full name',
    'cashiers.new.nameRequired': 'Enter the cashier’s name.',
    'cashiers.new.nameBad': 'Use 1 to 140 characters, on one line.',
    'cashiers.new.send': 'Add the cashier',
    'cashiers.made.title': '{name}’s sign-in',
    'cashiers.made.once':
      'This is the only time it’s shown. Copy it now and give it to the cashier.',
    'cashiers.made.token': 'Cashier’s sign-in',
    'cashiers.made.tokenHelp':
      'Anyone with it can use the till as this cashier. If it’s lost, revoke it and add them again.',
    'cashiers.made.done': 'I’ve saved it',
    'till.refusal.SESSION_NOT_YOURS':
      'This session was opened by another cashier: only they can work in it.',
    'till.refusal.SESSION_NOT_YOURS_OWNER':
      'The owner opened this session: a cashier works only in a session they opened. Ask the owner to close it and approve its closing, then open your own.',
    // Lead r118: the session's own page, open or closed.
    'till.refusal.SESSION_NOT_YOURS_OWNER_VIEW':
      'The owner opened this session: a cashier sees only the sessions they opened.',
    'till.refusal.NOT_A_TILL_SALE':
      'This isn’t a sale made at the till: a cashier prints only the receipts of a session they opened.',
    'till.refusal.SESSION_CASHIER_ONLY':
      'This is a cashier’s session: the approver can close or discard it, but can’t sell or take a return in it.',
    'cashiers.someone': 'a cashier',
    'own.draftedByCashier':
      'Drafted at the till by {name}, with their cashier sign-in',
    'own.draftedAtTill': 'drafted at the till by a cashier',
    // Product/UX r173 S4 2: an owner's till batch.
    'own.countedForCashier':
      'Counted and closed by {counted}, for cashier {name}',
    'own.countedForCashierAsked':
      'Counted and closed by {counted}, for cashier {name}; asked for again by {second}',
    'own.draftedAtTillByTwo':
      'Closed at the till by {name}, asked for again by {second}',
    'own.draftedAtTillBy': 'Drafted at the till by {name}',
    'till.signInMark': 'cashier sign-in',
    'till.cashierOnly':
      '{name} opened this session with their cashier sign-in: only they sell or take returns in it. You can close it, or discard a sale in it.',
    'till.sessions.introCashier':
      'The sessions you opened with your sign-in, newest first: each from opening to closing, then the approver’s decision.',
    // #71 S2-6, S4-1 (ui r91 U1): the Menu, the account menu, tab titles.
    'app.menu': 'Menu',
    'app.sections': 'Sections',
    'app.accountOf': 'Account: {name}',
    'app.preferences': 'Language and theme',
    'page.document': 'Document',
    // #71 (ui r94): the sidebar's groups, Hide, the panel's Close, the role.
    'nav.group.trading': 'Trading',
    // Task vn12 piece 7: an owner's menu, without a chart of accounts.
    'nav.accountant': 'For your accountant',
    'accountant.intro': 'Pages with account numbers, for the person who checks your books.',
    'nav.books': 'Books and forms',
    'nav.tax': 'Tax',
    'nav.group.booksTax': 'Books and tax',
    'nav.about.schedules': 'Costs and income spread over several months.',
    'nav.about.stockTie': 'The stock’s value beside the stock accounts.',
    'nav.about.rnb': 'Goods received whose invoice hasn’t come yet.',
    'nav.group.books': 'Books',
    'nav.group.manage': 'Manage',
    // G3 S6 (D3): Reports' and Lists' own pages: intros, headings, one line per link.
    'reports.intro':
      'Statements, ledgers, tax returns and forms, each on its own page.',
    'lists.intro':
      'Prices, contacts, tax templates and the other lists your documents use.',
    'nav.part.statements': 'Statements',
    'nav.part.ledgers': 'Ledgers and books',
    'nav.part.tax': 'Tax returns and forms',
    'nav.part.planning': 'Planning',
    'nav.part.giving': 'Donations and grants',
    'nav.part.people': 'Customers and suppliers',
    'nav.part.selling': 'Selling',
    'nav.part.accounts': 'Accounts and tax',
    'nav.part.association': 'The association',
    'nav.part.cooperative': 'The cooperative',
    // task set5 (issue 147): the registers' pages under Lists.
    'nav.part.sCorporation': 'The S corporation',
    'nav.part.partnership': 'The partnership',
    'nav.shareholders': 'Shareholders',
    'nav.about.shareholders':
      'Who holds the company’s shares, and every change.',
    'nav.partners': 'Partners',
    'nav.about.partners':
      'The partners, their shares of profit and losses, and every change.',
    'shareholders.intro':
      'Who holds the company’s shares on any day, and every change.',
    'shareholders.notSCorp':
      'This company isn’t an S corporation, so it keeps no shareholders register. Its organization type is in Settings.',
    'shareholders.notSCorpApprover':
      'This company isn’t an S corporation, so it keeps no shareholders register. The owner sets its organization type in Settings.',
    'shareholders.aaaLink': 'Opening AAA in Settings',
    'partners.intro':
      'The partners and each one’s share of profit and of losses from the day a change counts. Form 1065 and each partner’s K-1 split the year by these shares.',
    'partners.notPartnership':
      'This company isn’t a partnership, so it keeps no partners register. Its organization type is in Settings.',
    'partners.notPartnershipApprover':
      'This company isn’t a partnership, so it keeps no partners register. The owner sets its organization type in Settings.',
    'partners.allocLink':
      'Splitting a year when shares change, in Settings',
    'partners.ownerOnly':
      'Only the owner records partners and their shares, each with a reason, and each change is in the log.',
    'settings.owners.andMore.one': 'and {count} more',
    'settings.owners.andMore.other': 'and {count} more',
    'distChecks.wages.pageLink': 'the Shareholders page',
    'f1065.check.recordPage': 'Record them on the Partners page',
    'f1065.refused.recordPartnersPage':
      'Record the partners on the Partners page',
    'nav.part.imports': 'Imports',
    'nav.about.household':
      'A household business’s income, costs and tax for the year.',
    'nav.about.profitAndLoss': 'Income, expenses and profit for a period.',
    'nav.about.balanceSheet': 'What the company owns and owes on a day.',
    'nav.about.cashFlow': 'Where cash came from and where it went.',
    'nav.about.changesInEquity': 'How the owners’ equity moved in a period.',
    'nav.about.trialBalance': 'Every account’s balance, debits beside credits.',
    'nav.about.generalLedger': 'Every posting, by account and date.',
    'nav.about.accountingBooks':
      'The accounting books Vietnam’s rules ask you to keep.',
    'nav.about.statutoryForms':
      'The official report forms, filled in from the books.',
    'nav.about.vat': 'Sales and purchases with their VAT, by invoice.',
    'nav.about.revenueTax': 'VAT and CIT as a % of revenue, by kind of business.',
    'nav.about.vatReturn': 'The VAT return 01/GTGT, from the books.',
    'nav.about.gstF5': 'Singapore’s GST return, from the books.',
    'nav.about.pitReturn': 'Personal income tax withheld from pay.',
    'nav.about.citQuarters': 'Corporate income tax paid ahead, by quarter.',
    'nav.about.citReturn': 'The year’s corporate income tax return.',
    'nav.about.scheduleC': 'A sole proprietor’s profit or loss (Form 1040).',
    'nav.about.form1120': 'A C corporation’s income tax return.',
    'nav.about.form1120s': 'An S corporation’s income tax return.',
    'nav.about.form1065': 'A partnership’s return of income.',
    'nav.about.gst': 'Invoices by GST category, with their tax.',
    'nav.about.payrollTaxes': 'US payroll taxes, a preview from the books.',
    'nav.about.budgets': 'Each budget against the books, by month.',
    'nav.about.projectComparison':
      'Projects side by side, such as an event each year.',
    'nav.about.donors':
      'Contributions by donor, and their acknowledgment letters.',
    'nav.about.restrictions':
      'Gifts restricted to a purpose or a time, and what’s left.',
    'nav.about.foundation':
      'What the foundation must distribute, its investments and grants.',
    'nav.about.prices': 'What you sell, its price lists and units.',
    'nav.about.pricing': 'Discounts by rule, and coupon codes.',
    'nav.about.loyalty': 'What customers earn and what a point is worth.',
    'nav.about.taxTemplates': 'The tax rates and accounts invoice lines use.',
    'nav.about.contacts': 'Customers, suppliers and leads.',
    'nav.about.groupRefs':
      'Settings that name a group account instead of one of its accounts.',
    'nav.about.dimensions': 'Tags for reports by department or project.',
    'nav.about.overdue': 'Invoices past due, by customer or supplier.',
    'nav.about.collections':
      'Who to call this week, and why: overdue and soon-due invoices, ranked.',
    'nav.about.units': 'The association’s units and their owners.',
    'nav.about.assessments': 'How the association bills its owners.',
    'nav.about.delinquent': 'Units with a fee past due, oldest debt first.',
    'nav.about.coopMembers': 'Who the cooperative’s members are.',
    'nav.about.memberBusiness':
      'How much of the business is done with members.',
    'nav.about.incomeDistribution': 'How the year’s income is distributed.',
    'nav.about.csvImports': 'The CSV mappings and what was imported with each.',
    'app.hideMenu': 'Hide menu',
    'app.closeMenu': 'Close menu',
    'app.role.owner': 'Owner',
    'app.role.approver': 'Approver',
    'app.role.cashier': 'Cashier',
    // #71 (task 71): Sales and Purchases; the waiting count (Approvals, Menu).
    'nav.sales': 'Sales',
    'nav.purchases': 'Purchases',
    'nav.waiting': '{count} waiting',
    'app.menuWaiting': '{count} waiting for approval',
    // #68 P2 (S1-1, S3-8, S3-11): the agent's refused calls and its key.
    // Issue 363: agents always need their key.
    'agentAccess.reason.agent_key_always':
      'Your agent was refused at {at}. This company’s agents always need their key, on this computer too.',
    'agentAccess.short.agent_key_always':
      'No agent key: this company’s agents always need it',
    'agentKey.always.title': 'Agents always need their key',
    'agentKey.always.on':
      'On: every call to this company needs its agent key, from the first one.',
    'agentKey.always.off':
      'Off: on this computer, agents can call without a key.',
    'agentKey.always.offNeeded': 'Off, but agents need the key now anyway:',
    'agentKey.always.because.several_companies':
      'Pacioli keeps several companies.',
    'agentKey.always.because.cashier_sign_ins':
      'This company has cashier sign-ins.',
    'agentKey.always.because.person_sign_ins':
      'This company has sign-ins for approvers or viewers.',
    'agentKey.always.review':
      'This company file doesn’t say that agents always need their key, but that was the last choice made here. Perhaps an older copy of the file was put back. Agents still need the key until you decide.',
    'agentKey.always.reviewOpen': 'Review agent access',
    'agentKey.always.unreadable':
      'Pacioli can’t read this setting, so agents need the key. Choose again.',
    'agentKey.always.noKey':
      'Pacioli has no agent key, so this can’t be turned on: no agent could work. Start Pacioli with its launcher, which makes the key.',
    'agentKey.always.turnOn': 'Turn on',
    'agentKey.always.turnOff': 'Turn off',
    'agentKey.always.keep': 'Keep requiring the key',
    'agentKey.always.confirm.on': 'Always ask agents for their key?',
    'agentKey.always.confirm.keep': 'Keep requiring the key?',
    'agentKey.always.confirm.off':
      'Stop always asking agents for their key?',
    'agentKey.always.onWhat':
      'Agents without this company’s key will stop until they connect.',
    'agentKey.always.onSeen':
      'An agent last sent this key at {at}. Other agents may not have it yet.',
    'agentKey.always.onNotSeen':
      'Pacioli hasn’t seen an agent send this key yet. Save the key for each agent first, then ask an agent to make a call.',
    'agentKey.always.offWhat':
      'Agents on this computer can then draft for {name} without a key.',
    'agentKey.always.offStill': 'Agents still need the key for now:',
    'agentKey.new.title':
      'Company created. Agents need this company’s key from their first call.',
    'agentKey.new.show': 'Show the agent key below, and copy it.',
    'agentKey.new.save':
      'In RealTimeX, save it under Settings, Secrets, as a Login item named {item}, with the key in its API key / Token field.',
    'agentKey.new.tell':
      'Tell the agent that helped you the item’s name, never the key. Ask it to make a call and to confirm that the call worked. This page says “Connected” when the key arrives.',
    'agentKey.new.home': 'Go to Home',
    'settings.agentKeyAlways.review': 'Key required · review needed',
    'settings.agentKeyAlways.offNeeded':
      'Off · the key is needed now for another reason',
    'settings.agentKeyAlways.manage': 'Manage',
    'settings.log.agentKeyAlways.on': 'Agents always need their key: turned on',
    'settings.log.agentKeyAlways.off': 'Agents always need their key: turned off',
    'settings.log.action.set_agent_key_always':
      'Agents always need their key: changed',
    'agentAccess.reason.cashier_sign_ins':
      'Your agent was refused at {at}. This company has cashier sign-ins, so your agent now needs its key on this computer too.',
    'agentAccess.reason.person_sign_ins':
      'Your agent was refused at {at}. This company has sign-ins for approvers or viewers, so your agent now needs its key on this computer too.',
    'agentAccess.reason.approver_key':
      'Your agent sent your approver key at {at}. Pacioli refused it here, but anyone holding that key can approve. Take it out of your agent, give the agent its agent key, and replace your approver key.',
    'agentAccess.reason.remote_bad_key':
      'An agent on another computer was refused at {at}: its key is missing or wrong.',
    'agentAccess.reason.no_key':
      'A call reached Pacioli at {at} without a company key. Since you keep several companies, every agent needs its own company’s key, your main company’s agent too.',
    'agentAccess.reason.unknown_key':
      'A call at {at} sent a key that belongs to no company here (an old or mistyped key).',
    'agentAccess.reason.archived_company':
      'The agent of {name} (archived) was refused at {at}: its company is archived.',
    'agentAccess.reason.unopened_company':
      'The agent of {name} was refused at {at}: its company’s folder didn’t open (see Companies).',
    'agentAccess.short.cashier_sign_ins':
      'No agent key: this company has cashier sign-ins',
    'agentAccess.short.person_sign_ins':
      'No agent key: this company has approver or viewer sign-ins',
    'agentAccess.short.approver_key': 'The approver key sent by the agent',
    'agentAccess.short.remote_bad_key':
      'From another computer: the key missing or wrong',
    'agentAccess.short.no_key': 'No company key sent',
    'agentAccess.short.unknown_key': 'A key that is no company’s',
    'agentAccess.short.archived_company': 'The key of {name} (archived)',
    'agentAccess.short.unopened_company':
      'The key of {name}, whose folder didn’t open',
    // #83 (lead r101): the company's key and the RealTimeX workspace.
    'agentAccess.reason.workspace_required':
      'This company’s agent key came at {at} without naming its RealTimeX workspace, so Pacioli refused it. If this company’s agent was working then, it left the workspace out: dismiss this. If not, someone else has the key: replace it on Companies.',
    'agentAccess.reason.workspace_mismatch':
      'This company’s agent key came at {at} from another RealTimeX workspace, so Pacioli refused it. If you moved this company to a new workspace, unlink the old one on Companies. If not, the key is somewhere it shouldn’t be: in RealTimeX, Settings → Secrets, keep it to this company’s workspace, or replace it on Companies.',
    'agentAccess.reason.workspace_has_company':
      'This company’s agent key came at {at} from a RealTimeX workspace that keeps another company’s books, so Pacioli refused it: a workspace keeps one company. Give this company a workspace of its own, and put its agent key there (in RealTimeX, Settings → Secrets).',
    'agentAccess.short.workspace_required':
      'No workspace named (this company has one)',
    'agentAccess.short.workspace_mismatch': 'From another workspace',
    'agentAccess.short.workspace_has_company':
      'From another company’s workspace',
    'agentAccess.count.one': '{count} refused call since {first}.',
    'agentAccess.count.other': '{count} refused calls since {first}.',
    'agentAccess.do.connect': 'Connect your agent',
    'agentAccess.do.connectAll': 'Connect your agents',
    'agentAccess.do.companies': 'Open Companies',
    'agentAccess.askOwner':
      'Only the installation’s owner can replace or unlink this company’s agent key: ask them to do it on Companies, then dismiss this.',
    'agentAccess.askOwnerHasCompany':
      'If you’d rather the owner link it to a new workspace, ask them on Companies.',
    'agentAccess.dismiss': 'Dismiss',
    'agentAccess.dismissTitle': 'Dismiss this alert?',
    'agentAccess.dismissWhat':
      'It goes from Home until the agent is refused again. The refused calls stay listed in Agent activity.',
    'agentAccess.details': 'Details',
    'agentAccess.howReplace': 'How to replace it',
    // lead r97 (Product/UX r3, S3 and S4): the approver key's alert once the
    // agent has called with its own key after the refusal.
    'agentAccess.reason.approver_key_connected':
      'Your agent now sends its agent key. Replace your approver key: anyone holding the old one can approve. Then dismiss this alert.',
    'agentAccess.dismissReplace':
      'Dismiss it once you’ve replaced your approver key.',
    'agentAccess.askOwnerKey.alert': 'Your agent sent your approver key at {at}. Pacioli refused it here, but anyone holding that key can approve. Take it out of your agent and give the agent its agent key. Then ask the installation’s owner for a new approver key (they make it from the main company’s sign-in), and dismiss this alert.',
    'agentAccess.askOwnerKey.connected': 'Your agent now sends its agent key. Ask the installation’s owner for a new approver key: anyone holding the old one can approve. Then dismiss this alert.',
    'agentAccess.askOwnerKey.dismiss': 'Dismiss it once the installation’s owner has given you a new approver key.',
    'agentAccess.closedByNewKey': 'Closed: Pacioli made a new approver key after this, so the key sent here no longer works.',
    'agentAccess.dismissWorkspace':
      'Dismiss it once this company’s agent key is only in its own workspace.',
    'agentAccess.refusedTitle': 'Refused before reaching the books',
    'agentAccess.refusedIntro':
      'Calls Pacioli refused because the agent’s key was missing or wrong, or came from the wrong workspace. Nothing was drafted.',
    'agentAccess.col.what': 'What happened',
    'agentAccess.col.times': 'Times',
    'agentKey.title': 'Connect your agent',
    'agentKey.intro':
      'Your agent drafts the books of {name} with its own key, the agent key. With it the agent can’t approve anything. Never give it your approver key.',
    'agentKey.inUse': 'Your agent last sent its key at {at}.',
    'agentKey.notSeen': 'Pacioli hasn’t seen your agent send its key yet.',
    'agentKey.connected': 'Connected: your agent sent its key at {at}.',
    'agentKey.connectedReplace':
      'Connected: your agent sent its key at {at}. Now replace your approver key.',
    'agentKey.connectedAskOwner': 'Connected: your agent sent its key at {at}. Now ask the installation’s owner for a new approver key.',
    'agentKey.key': 'The agent key',
    'agentKey.keyWhat':
      'Show it to copy it for your agent. Each time it’s shown is recorded, with your name and reason.',
    'agentKey.show': 'Show the agent key',
    'agentKey.hide': 'Hide it',
    'agentKey.shownAgain':
      'Shown now, on this page only. You can show it again here; each time is recorded.',
    'agentKey.where': 'Where to put it',
    'agentKey.where.own':
      'An agent of your own sends it with every call, as this header:',
    'agentKey.where.realtimex':
      'In RealTimeX: keep it in RealTimeX secrets, in a Login item named {item}, and give the agent that name.',
    'agentKey.where.fileQ': 'Where is it on this computer?',
    'agentKey.where.file':
      'In the file agent.token, in Pacioli’s data folder, next to approver.token.',
    'agentKey.never':
      'Never paste the key into a chat, and never give the agent your approver key.',
    'agentKey.confirm.title': 'Show the agent key?',
    'agentKey.confirm.what':
      'It’s shown on this page only. Whoever has it can draft for {name}, but not approve. The showing is recorded with your name and reason, never the key.',
    'agentKey.confirm.send': 'Show it',
    'cashiers.agent.willNeed':
      'This is the first cashier: once they exist, your agent needs its own key on this computer too. You connect it in the next step.',
    'cashiers.agent.keyInUse':
      'Your agent already sends its key: nothing changes for it.',
    'cashiers.agent.stepTitle': 'Next: connect your agent',
    'cashiers.agent.now':
      'From now on your agent needs this company’s agent key on this computer too. Without it, its calls are refused.',
    'companies.agentKey': 'Show agent key',
    'companies.revealedAgent': '{name}’s agent key',
    'companies.act.title.agentKey': 'Show {name}’s agent key',
    'companies.act.what.agentKey':
      'Its agent key is shown on this page only, for you to give to {name}’s agent. With it the agent drafts but can’t approve. You can show it again; each time is recorded.',
    'companies.act.send.agentKey': 'Show it',
    'companies.col.workspace': 'RealTimeX workspace',
    'companies.workspace.sinceFirstCall':
      'Linked {at}, by its agent’s first call naming it',
    'companies.workspace.sinceOwner': 'Linked {at}, by you',
    'companies.workspace.none':
      'Not linked yet: its agent’s first call that names a workspace links it to that one. Pacioli’s skill names the workspace it calls from.',
    'companies.workspace.how':
      'Each company’s agent key works from one RealTimeX workspace: the one you link it to, or the one its agent’s first call names (Pacioli’s skill names the workspace it calls from). A call that names no workspace links nothing. A workspace keeps one company’s books.',
    'companies.workspace.oneCompany':
      'With one company, no sign-ins and “Agents always need their key” off, Pacioli answers calls on this computer without any key, so the link keeps no one out.',
    'companies.workspace.refused.workspace_mismatch':
      'Its agent key came from another workspace, last at {at}.',
    'companies.workspace.refused.workspace_has_company':
      'Its agent key came from a workspace that keeps another company’s books, last at {at}.',
    'companies.workspace.refused.workspace_required':
      'Its agent key came without naming its workspace, last at {at}.',
    'companies.workspace.slug': 'The workspace’s slug',
    'companies.workspace.slugHelp':
      'Its id in RealTimeX: letters, digits, dots, dashes or underscores, at most 100 characters. A workspace made from Pacioli’s template names it in BOOKS.md; otherwise ask the agent in that workspace for its workspace slug.',
    'companies.workspace.slugRequired': 'Give the workspace’s slug.',
    'companies.replaceKey': 'Replace agent key',
    'companies.unlink': 'Unlink',
    'companies.link': 'Link to a workspace',
    'companies.act.title.replaceKey': 'Replace {name}’s agent key',
    'companies.act.what.replaceKey':
      '{name} gets a new agent key, shown now; you can show it again here, and each time is recorded. The old key is refused from the next call, wherever it is. Its workspace link stays. Recorded in your log.',
    'companies.act.what.replaceKeyUnlinked':
      '{name} gets a new agent key, shown now; you can show it again here, and each time is recorded. The old key is refused from the next call, wherever it is. It isn’t linked to a workspace yet. Recorded in your log.',
    'companies.act.then.replaceKey':
      'Then put the new key in workspace {slug}’s secret in RealTimeX (Settings → Secrets), in place of the old one.',
    'companies.act.then.replaceKeyUnlinked':
      'Then put the new key in the secret of its agent’s workspace in RealTimeX (Settings → Secrets), in place of the old one.',
    'companies.act.send.replaceKey': 'Replace it',
    'companies.act.title.unlink': 'Unlink {name} from {slug}',
    'companies.act.what.unlink':
      '{name} is no longer linked to workspace {slug}, and gets a new agent key, so the old workspace stops working. The new key is shown now; you can show it again here, and each time is recorded. Recorded in your log.',
    'companies.act.then.unlink':
      'Then put the new key in the secret of the workspace that keeps {name}’s books from now on (RealTimeX, Settings → Secrets), and delete the old workspace’s secret.',
    'companies.act.send.unlink': 'Unlink',
    'companies.act.title.link': 'Link {name} to a workspace',
    'companies.act.what.link':
      '{name}’s agent key will work from this workspace only, even before its agent’s first call naming it. The key stays the same. Recorded in your log.',
    'companies.act.send.link': 'Link',
    'companies.done.linked': '{name} is linked to workspace {slug}.',
    'companies.done.unlinked':
      '{name} is unlinked from workspace {slug}. Its new agent key is below.',
    'companies.done.unlinkedKeyKept':
      '{name} is unlinked from workspace {slug}, but its agent key is set in PACIOLI_AGENT_TOOL_TOKEN where Pacioli is started, so it was kept: that workspace’s next call would link it again. Link the new workspace now. Then set a new key in PACIOLI_AGENT_TOOL_TOKEN, restart Pacioli, and put that key in the new workspace’s secret.',
    'companies.done.unlinkStillLinked':
      '{name}’s agent key was replaced (it’s below), but Pacioli couldn’t remove the link, so it is still linked to workspace {slug}. Put the new key in that workspace’s secret, or try Unlink again.',
    'companies.replaced.putIn':
      'Put it in workspace {slug}’s secret in RealTimeX (Settings → Secrets): the Login item {item}, in its API key / Token field, in place of the old key, which no longer works.',
    'companies.replaced.putInNew':
      'Put it in the secret of the workspace that will keep this company’s books (RealTimeX, Settings → Secrets): a Login item {item}, the key in its API key / Token field, limited to that workspace. The old key no longer works.',
    'companies.workspace.refusedCount.one': '({count} refused call)',
    'companies.workspace.refusedCount.other': '({count} refused calls)',
    'companies.workspace.refusedSince.one':
      '({count} refused call since {since})',
    'companies.workspace.refusedSince.other':
      '({count} refused calls since {since})',
    'companies.workspace.refusedBefore.owner': 'Before you linked it:',
    'companies.workspace.refusedBefore.first_call': 'Before it was linked:',
    // tools r125 (follow-up S4 1): a tie's other refusals, after its line.
    'companies.workspace.refusedEarlier': 'Earlier:',
    'companies.workspace.contest':
      'Not linked: this company and {others} are both set to workspace {slug}, from the same moment (often a copied company folder), so Pacioli links neither and refuses that workspace’s calls. Link the company that keeps its books there; the other needs a workspace of its own.',
    'agentAccess.other.refused':
      '{name}’s agent was refused for its workspace.',
    // lead r113 (Product/UX's P4 look: S3, S4-1, S4-2, S4-3).
    'agentAccess.other.contest':
      '{names} are set to the same workspace, {slug}, so none of them is linked.',
    'agentAccess.other.refusedBefore':
      '{name}’s agent was refused for its workspace before it was linked.',
    'agentAccess.reason.workspace_tied':
      'This company’s agent key came at {at} from a RealTimeX workspace that two companies here are set to, so Pacioli refused it until the owner links one of them.',
    'agentAccess.askOwnerTied': 'Ask the owner on Companies.',
    // tools r116 (Product/UX on 99fbc137: the new S3, S4-2, S4-3).
    'agentAccess.reason.workspace_tied_settled':
      'This company’s agent key came at {at} from a RealTimeX workspace two companies here were set to, so Pacioli refused it. Since {linkedAt} this company is linked to that workspace, as the only company left set to it. If its agent works now, dismiss this.',
    'agentAccess.other.contestTwo':
      '{names} are set to the same workspace, {slug}, so neither is linked.',
    // tools r116 (lead r116 (2)): a row's actions in one disclosure.
    'companies.actions': 'Actions',
    'companies.actionsFor': 'Actions for {name}',
    'companies.workspace.contestRefusedOnce':
      '(1 refused call from it, at {since})',
    'agentAccess.short.workspace_tied':
      'From a workspace two companies are set to',
    'companies.workspace.refused.workspace_tied':
      'Its agent key came from a workspace two companies were set to, last at {at}.',
    'companies.workspace.contestRefused.one':
      '({count} refused call from it, at {since})',
    'companies.workspace.contestRefused.other':
      '({count} refused calls from it since {since})',
    'companies.workspace.sinceSettled.owner':
      'Linked {at}, by you, as the only company left set to it',
    'companies.workspace.sinceSettled.first_call':
      'Linked {at}, as the only company left set to it when the other company’s agent called from another workspace',
    // tools r124 (lead r122 S3): a tie of two ended by an archive.
    'companies.act.what.archiveTied':
      '{other} is then linked to workspace {slug}, as the only company left set to it.',
    'companies.workspace.sinceSettled.archive':
      'Linked {at}, as the only company left set to it when you archived {other}',
    'companies.workspace.sinceSettled.archiveUnnamed':
      'Linked {at}, as the only company left set to it when you archived the other company',
    'companies.act.what.linkTied':
      '{name} and {others} are both set to workspace {slug}. Link {name} to {slug}, and {others} needs a workspace of its own. Link it to another workspace, and {others} is linked to {slug}, as the only company left set to it.',
    'companies.done.linkSettled':
      '{name} is now linked to workspace {slug}, as the only company left set to it.',
    'companies.refused.workspaceContested':
      'Two other companies are set to that workspace: link one of them to it, or give this company another.',
    'companies.agents.before':
      'This is your first further company: from then on every agent needs its own company’s key, your main company’s agent too. You connect them in the next step.',
    'companies.agents.stepTitle': 'Connect your agents',
    'companies.agents.now':
      'You now keep several companies, so every agent needs its own company’s key, your main company’s agent too. Without it, its calls are refused.',
    'companies.agents.showMain': 'Show your main company’s agent key',
    'companies.agents.done': 'Done',
    // Task 70 (#70 S2-1): the approvals inbox.
    'inbox.tab.waiting': 'Waiting for you',
    'inbox.tab.waitingCount': 'Waiting for you ({count})',
    'inbox.tab.decided': 'Decided',
    'inbox.filter.label': 'Show',
    'inbox.filter.all': 'All decided',
    'inbox.reviewOldest': 'Review the oldest',
    'inbox.loadError':
      'Couldn’t load the approvals. Nothing was decided or posted.',
    'inbox.retry': 'Try again',
    'inbox.empty.waiting': 'You’re all caught up.',
    'inbox.empty.waitingAction': 'Nothing of this action is waiting for you.',
    'inbox.empty.decided': 'Nothing has been decided yet.',
    'inbox.empty.decidedFilter': 'Nothing decided matches this filter.',
    'inbox.toDecided': 'See what was decided',
    'inbox.partiesMore': '{first} and {count} more',
    'inbox.askedAt': 'Asked {when}',
    // Task 70 v2 (Product/UX S2 on v1): the decision, then who made it.
    'inbox.approvedBy': 'Approved by {name}',
    'inbox.rejectedBy': 'Rejected by {name}',
    'inbox.approvedByDelegate': 'Approved by the Delegate',
    'inbox.rejectedByDelegate': 'Rejected by the Delegate',
    'inbox.replacedBy': 'asked again as {id}',
    'inbox.new': 'New',
    'inbox.changedSingle':
      'This document changed since the request. Approving will be refused; ask the agent to request again.',
    'inbox.notCovered':
      'This request no longer covers the document. Approving will be refused; ask the agent to request again.',
    'inbox.atTill': 'at the till',
    'inbox.daysAgo.one': '{count} day ago',
    'inbox.daysAgo.other': '{count} days ago',
    'inbox.posted': 'Posted {posted} of {documents}',
    'inbox.agentNote': 'Agent:',
    'inbox.tillSession': 'Till closing',
    'inbox.pager.waiting.one': '{count} request waiting',
    'inbox.pager.waiting.other': '{count} requests waiting',
    'inbox.pager.decided.one': '{count} request decided',
    'inbox.pager.decided.other': '{count} requests decided',
    'inbox.n.SalesInvoice.one': '{count} sales invoice',
    'inbox.n.SalesInvoice.other': '{count} sales invoices',
    'inbox.n.SalesInvoice.return.one': '{count} credit note',
    'inbox.n.SalesInvoice.return.other': '{count} credit notes',
    'inbox.n.PurchaseInvoice.one': '{count} purchase invoice',
    'inbox.n.PurchaseInvoice.other': '{count} purchase invoices',
    'inbox.n.PurchaseInvoice.return.one': '{count} debit note',
    'inbox.n.PurchaseInvoice.return.other': '{count} debit notes',
    'inbox.n.Payment.one': '{count} payment',
    'inbox.n.Payment.other': '{count} payments',
    'inbox.n.Payment.Receive.one': '{count} payment received',
    'inbox.n.Payment.Receive.other': '{count} payments received',
    'inbox.n.Payment.Pay.one': '{count} payment made',
    'inbox.n.Payment.Pay.other': '{count} payments made',
    'inbox.n.JournalEntry.one': '{count} journal entry',
    'inbox.n.JournalEntry.other': '{count} journal entries',
    'inbox.n.Shipment.one': '{count} shipment',
    'inbox.n.Shipment.other': '{count} shipments',
    'inbox.n.Shipment.return.one': '{count} sales return',
    'inbox.n.Shipment.return.other': '{count} sales returns',
    'inbox.n.PurchaseReceipt.one': '{count} purchase receipt',
    'inbox.n.PurchaseReceipt.other': '{count} purchase receipts',
    'inbox.n.PurchaseReceipt.return.one': '{count} purchase return',
    'inbox.n.PurchaseReceipt.return.other': '{count} purchase returns',
    'inbox.n.StockMovement.one': '{count} stock movement',
    'inbox.n.StockMovement.other': '{count} stock movements',
    // #84 P2: times in the company's zone (zone.ts, format.ts when/zoned).
    'time.zoned': '{time} ({zone})',
    'time.heading': '{heading} ({zone})',
    'settings.zone.title': 'Time zone',
    'settings.zone.what':
      'The times on this company’s pages (approvals, history, the till, alerts) are shown in this zone, whatever the browser’s is. Posting and due dates are calendar dates: they don’t change. Agents can’t change this.',
    'settings.zone.source.set': 'Picked for this company.',
    'settings.zone.source.country': 'The country’s time zone.',
    'settings.zone.source.fallback':
      'UTC until you pick one: the company’s country has several time zones, or none.',
    'settings.zone.field': 'Time zone (IANA name)',
    'settings.zone.help':
      'A place name such as Asia/Ho_Chi_Minh or America/New_York; the list suggests them.',
    'settings.zone.set': 'Use this time zone',
    'settings.zone.useCountry': 'Use the country’s',
    'settings.zone.badName': 'Give a time zone, e.g. Asia/Ho_Chi_Minh.',
    'settings.zone.confirmSet': 'Show this company’s times in {zone}?',
    'settings.zone.confirmCountry': 'Go back to the country’s time zone?',
    'settings.zone.confirmWhat':
      'From now on every time on this company’s pages is shown in it, for everyone who signs in to it. Stored times and calendar dates don’t change.',
    'settings.zone.changed': 'Times are now shown in {zone}. Recorded as {id}.',
    'settings.zone.change': 'Time zone: {from} → {to}',
    'settings.zone.fromCountry': '{zone}, the country’s',
    'settings.zone.fallbackWords': 'UTC (none picked)',
    // ui r135 (Product/UX S3s, S4s on #84 P2).
    'settings.zone.source.fallbackSeveral':
      'UTC until you pick one: {country} has several time zones.',
    'settings.zone.source.fallbackNone':
      'UTC until you pick one: {country} has no single time zone.',
    'settings.zone.backToUtc': 'Go back to UTC',
    'settings.zone.confirmUtc': 'Show this company’s times in UTC again?',
    'settings.zone.confirmUtcWhat':
      '{country} has no single time zone, so times are in UTC until you pick one.',
    'settings.zone.useComputer': 'Use {zone}, this computer’s time zone',
    // ui r136 (Product/UX S3 1, S4 1): a name checked before the confirmation; a country with several zones.
    'settings.zone.confirmUtcWhatSeveral':
      '{country} has several time zones, so times are in UTC until you pick one.',
    'setup.timeZoneAskSeveral':
      '{country} has several time zones. Pick the company’s (optional): without one, times are shown in UTC until you pick it in Settings.',
    'zone.unknown':
      'Pacioli doesn’t know “{name}” as a time zone. Type the city the zone is named after (Ho Chi Minh, New York) or pick one from the list.',
    'zone.offset':
      '“{name}” is an offset, not a place. Type the city the zone is named after (Ho Chi Minh, New York) or pick one from the list.',
    'zone.est':
      '“{name}” is Panama’s time all year, with no daylight saving, not US Eastern time. For US Eastern time type New York (America/New_York).',
    'zone.mst':
      '“{name}” is Phoenix’s time all year, with no daylight saving, not US Mountain time. For US Mountain time type Denver (America/Denver).',
    'home.zone.fallbackSeveral':
      'Times on these pages are in UTC until you pick this company’s time zone: {country} has several time zones.',
    'home.zone.fallbackNone':
      'Times on these pages are in UTC until you pick this company’s time zone: {country} has no single time zone.',
    // ui r135 (S4 7): the log's other actions, in words.
    'settings.log.action.withdraw_shareholding': "Shareholding withdrawn",
    'settings.log.action.withdraw_partner_shares': "Partner shares withdrawn",
    'settings.log.action.name_distribution_entry': "Year’s distribution entry named: {name}",
    'settings.log.action.withdraw_distribution_entry': "Year’s distribution entry withdrawn: {name}",
    'settings.log.action.mark_cooperative_purposes': "What lines were for, recorded: {name}",
    'settings.log.action.withdraw_cooperative_purpose': "What a line was for, withdrawn: {name}",
    'settings.log.action.record_member_agreement': "Member’s written agreement recorded: {name}",
    'settings.log.action.record_no_member_agreement': "Nothing in writing with a member, recorded: {name}",
    'settings.log.action.withdraw_member_agreement': "What was recorded about a member’s written agreement, withdrawn: {name}",
    'settings.log.action.state_cooperative_year': "Stated for splitting the year’s income: {name}",
    'settings.log.action.withdraw_cooperative_year': "Withdrawn for splitting the year’s income: {name}",
    'settings.log.action.withdraw_cooperative_member': "Cooperative member withdrawn: {name}",
    'settings.log.action.withdraw_cooperative_charter': "Charter rules withdrawn",
    'settings.log.action.set_vat_method': "VAT method set",
    'settings.log.action.set_tax_depreciation': "Tax depreciation set",
    'settings.log.action.set_shareholding': "Shareholding set",
    'settings.log.action.set_sg_cit_choices': "Form C-S account lists set",
    'settings.log.action.set_schedule_c_choices': "Schedule C answers set",
    'settings.log.action.set_received_1099': "1099 forms received set",
    'settings.log.action.set_party_1099': "1099 reporting set: {name}",
    'settings.log.action.set_partnership_allocation': "Splitting a year set",
    'settings.log.action.set_partner_shares': "Partner shares set",
    'settings.log.action.set_owner_approver_name': "Owner’s name set",
    'settings.log.action.set_micro_business_kinds': "Business kinds set",
    'settings.log.action.set_late_fee_rule': "Late fee rule set",
    'settings.log.action.set_landlord_year': "Rental year set",
    'settings.log.action.set_investment_valuation': "Investment valuation set",
    'settings.log.action.set_household_tax_status': "Household tax status set",
    'settings.log.action.correct_household_tax_status': "Household tax status corrected",
    'settings.log.action.set_household_tax_setup': "Household tax setup saved",
    'settings.log.action.set_household_vat_cut': "VAT cut revenue set",
    'settings.log.action.answer_household_owner_money': "Owner’s money answered",
    'settings.log.action.set_form_990pf_figure': "Form 990-PF figure set",
    'settings.log.action.set_form_1120h_count': "Form 1120-H count set",
    'settings.log.action.set_fct_choices': "Foreign contractor tax choices set",
    'settings.log.action.set_party_foreign_contractor': "Foreign contractor terms set: {name}",
    'settings.log.action.set_fct_tax_for_payment': "Contractor tax linked to a payment",
    'settings.log.action.set_fct_declare_by_month': "How the company declares set",
    'settings.log.action.set_einvoice_settings': "E-invoice settings saved",
    'settings.log.action.einvoice_retry': "E-invoice sent again",
    'settings.log.action.correct_loyalty_points': "Loyalty points corrected",
    'settings.log.action.set_covenants': "Covenants set",
    'settings.log.action.set_cooperative_charter': "Charter rules set",
    'settings.log.action.record_cooperative_member': "Cooperative member recorded: {name}",
    'settings.log.action.set_cit_return_choices': "CIT return choices set",
    'settings.log.action.set_association_kind': "Association kind set",
    'settings.log.action.set_annual_filing': "Annual filing set",
    'settings.log.action.set_agent_drafts_for': "Whom the agent drafts for set",
    'settings.log.action.make_budget_official': "Budget made official: {name}",
    'settings.log.action.credential_create': "Sign-in made: {name}",
    'settings.log.action.credential_revoke': "Sign-in revoked: {name}",
    'settings.log.action.set_vnd_statement_rates': "VND statement rates set",
    'settings.log.action.record_vnd_rates': "VND rates recorded",
    'settings.log.action.set_related_party': "Related party set: {name}",
    'settings.log.action.correct_party_gst_registration_number': "GST number corrected: {name}",
    'settings.log.action.set_s_corp_opening_aaa': "Opening AAA set",
    'settings.log.action.set_shareholder_payroll_code': "Payroll code set: {name}",
    'settings.log.action.add_equity_group': 'Equity group added: {name}',
    'settings.log.action.answer_purchase_payment': 'Purchase payment answered',
    'settings.log.action.answer_control_finding': 'Control finding answered',
    'settings.log.action.match_fixed_asset_entry': 'Fixed asset entry matched',
    'settings.log.action.unmatch_fixed_asset_entry': 'Fixed asset match taken back',
    'settings.log.action.sign_off_control_findings': 'Control findings signed off',
    'settings.log.action.set_vat_cut_extensions':
      '8% VAT rate extension recorded',
    'settings.log.action.set_tax_filing_frequency': 'Tax filing frequency set',
    'settings.log.action.set_cooperative_revenue_choice': 'Cooperative revenue tax choices saved',
    'settings.log.action.cashier_create': 'Cashier added: {name}',
    'settings.log.action.cashier_revoke': 'Cashier revoked: {name}',
    'settings.log.action.agent_refusals_dismissed':
      'Agent’s refused calls dismissed',
    'settings.log.action.agent_token_shown': 'Agent key shown',
    'settings.log.action.agent_token_replaced': 'Agent key replaced: {id}',
    'settings.log.action.company_create': 'Company created: {id}',
    'settings.log.action.company_archive': 'Company archived: {id}',
    'settings.log.action.company_unarchive': 'Company brought back: {id}',
    'settings.log.action.company_rename': 'Company renamed: {id}',
    'settings.log.action.company_token_shown': 'Approver key shown: {id}',
    'settings.log.action.workspace_bound': 'Workspace linked: {id}',
    'settings.log.action.workspace_unbound': 'Workspace unlinked: {id}',
    'settings.log.action.decide_cancel': 'Cancellation decided: {name}',
    'home.zone.fallback':
      'Times on these pages are in UTC until you pick this company’s time zone (its country has several, or none).',
    'home.zone.pick': 'Pick the time zone',
    'setup.timeZone': 'Time zone',
    'setup.timeZoneCountry':
      '{zone}, from the country. You can change it later in Settings.',
    'setup.timeZoneAsk':
      '{country} has no single time zone. Pick the company’s (optional): without one, times are shown in UTC until you pick it in Settings.',
    'setup.timeZoneNone': 'UTC until you pick one in Settings',
    // A place's own name in this language; any other zone: its IANA name's last part.
    'zone.city.Asia/Ho_Chi_Minh': 'Ho Chi Minh',
    'zone.city.Asia/Saigon': 'Ho Chi Minh',
    'zone.city.Asia/Kolkata': 'Kolkata',
    'zone.city.Asia/Calcutta': 'Kolkata',
    'zone.city.Asia/Tokyo': 'Tokyo',
    'zone.city.Asia/Shanghai': 'Shanghai',
    'zone.city.Asia/Singapore': 'Singapore',
    'zone.city.Europe/Zurich': 'Zurich',
    'zone.city.Europe/Warsaw': 'Warsaw',
    'zone.city.Europe/London': 'London',
    'zone.city.Europe/Paris': 'Paris',
    'zone.city.America/New_York': 'New York',
    'zone.city.America/Los_Angeles': 'Los Angeles',
    // #89: the US nonprofit pack (reportingPack "us-nonprofit"): t() reads
    // np.<key> first for a pack company (ui/src/lib/session.ts).
    'np.nav.profitAndLoss': 'Statement of activities',
    'np.nav.balanceSheet': 'Financial position',
    'np.pl.title': 'Statement of activities',
    'np.pl.netProfit': 'Change in net assets',
    'np.bs.title': 'Statement of financial position',
    'np.bs.balanced':
      'Balanced: assets {assets} = liabilities and net assets {both}.',
    'np.bs.unbalanced':
      'Not balanced: assets {assets}, liabilities and net assets {both}.',
    'np.bs.equity': 'Net assets',
    'np.bs.totalEquity': 'Total net assets',
    'np.bs.totalLiabilityAndEquity': 'Total liabilities and net assets',
    'np.bs.profitBroughtForward': 'Change in net assets brought forward',
    'np.bs.profitForPeriod': 'Change in net assets for the period',
    'np.chart.range':
      '{from} to {to}, in {currency}. From the statement of activities and the bank ledgers.',
    'np.chart.netByMonth': 'Change in net assets by month',
    'np.chart.netHint': 'Above the line: net assets grew. Below it: they fell.',
    'np.chart.net': 'Change in net assets',
    'np.statement.openPl':
      '{amount}: the statement of activities behind it, {column}',
    'np.pl.withClosingEntries':
      'Closing entries are counted here, as the statement of financial position counts them.',
    'np.nav.changesInEquity': 'Changes in net assets',
    'np.cf.method':
      'Indirect method: from the change in net assets, adjusted for non-cash items, gains and deficits whose cash is shown under investing or financing, and working capital.',
    // Issue 239 round 4: the bridge tab and the drivers page.
    'np.bridge.tab.bridge': "From net assets to cash",
    'np.bridge.startDiffers': "The books start inside this range, so the change in net assets here is the cash flow statement's, {start}, which leaves out what the opening brings in; the statement of activities shows {pl}.",
    'np.why.subject.netProfit': "Change in net assets",
    'np.cf.netProfit': 'Change in net assets for the period',
    'np.cf.line.disposalGainLoss':
      'Gain or deficit on disposal of fixed assets',
    'np.cf.line.otherEquity': 'Other net asset movements',
    'np.cf.line.ownerContributions':
      'Entries made directly to net assets: increases',
    'np.cf.line.distributions':
      'Entries made directly to net assets: decreases',
    'np.cf.basis.accounts':
      'Financial position accounts and their lines: {count}',
    'np.cf.source.equity': 'A net assets account',
    'np.cf.source.equityRoot': 'Under net assets',
    'np.ce.title': 'Statement of changes in net assets',
    'np.ce.col.capital': 'Contributed net assets',
    'np.ce.col.sharePremium': 'Other contributed net assets',
    'np.ce.col.otherEquity': 'With donor restrictions',
    'np.ce.col.retainedEarnings': 'Without donor restrictions',
    'np.ce.col.unclosedProfit': 'Change in net assets not yet closed',
    'np.ce.row.profit': 'Change in net assets',
    'np.ce.row.contributions': 'Entries made directly to net assets: increases',
    'np.ce.row.distributions': 'Entries made directly to net assets: decreases',
    'np.ce.row.profitClosed': 'Closed to net assets without donor restrictions',
    'np.ce.basis.title': 'How the net assets accounts are classified',
    'np.ce.basis.accounts': 'Net assets accounts: {count}',
    'np.forms.statement.profitAndLoss': 'statement of activities',
    'np.forms.statement.balanceSheet': 'statement of financial position',
    'np.forms.statement.changesInEquity': 'changes in net assets',
    'np.budgets.help':
      'Actual is the ledger’s movement in each month, in the account’s own direction (expense and asset: debit − credit; revenue, liability and net assets: credit − debit). Variance = actual − budget: above zero is over budget, below zero under budget. A group is the sum of its accounts. Year-end closing entries are left out of revenue and expense, as in the statement of activities.',
    'np.budgets.balanceSheetNote':
      'For financial position accounts (assets, liabilities, net assets), actual is the net movement in the period, not the balance.',
    'np.budgets.root.Equity': 'Net assets',
    // #89 v2 (Product/UX S4 1, 2, 4).
    'np.chart.incomeExpense': 'Revenue and support and expenses by month',
    'np.chart.income': 'Revenue and support',
    'np.pl.totalIncome': 'Total revenue and support',
    'np.pl.totalExpense': 'Total expenses',
    'np.ce.basis.chart':
      'Chart: United States - Nonprofit (net assets). Closing entries in the period: {count}.',
    'np.cf.basis.chart':
      'Chart: United States - Nonprofit (net assets). Cash accounts: {cash}.',
    // #90 (task 90ui): donor restrictions on the owner's pages.
    'statement.columns.netAssetClass': 'By donor restriction',
    'statement.columns.fund': 'By fund',
    'fundStmt.plTitle': 'Statement of revenues, expenses and changes in fund balances',
    'fundStmt.bsTitle': 'Balance sheet by fund',
    'fundStmt.revenues': 'Revenues',
    'fundStmt.expenses': 'Expenses',
    'fundStmt.totalRevenues': 'Total revenues',
    'fundStmt.totalExpenses': 'Total expenses',
    'fundStmt.excess': 'Excess (deficit) of revenues over expenses',
    'fundStmt.changes': 'Changes in fund balances',
    'fundStmt.start': 'Fund balance at start',
    'fundStmt.transfers': 'Transfers in (out)',
    'fundStmt.otherChanges': 'Other changes in fund balances',
    'fundStmt.end': 'Fund balance at end',
    'fundStmt.assets': 'Assets',
    'fundStmt.liabilities': 'Liabilities',
    'fundStmt.totalAssets': 'Total assets',
    'fundStmt.totalLiabilities': 'Total liabilities',
    'fundStmt.fundBalances': 'Fund balances',
    'fundStmt.total': 'Total',
    'fundStmt.dueFrom': 'Due from {fund}',
    'fundStmt.dueTo': 'Due to {fund}',
    'fundStmt.notBalanced': 'In at least one fund, assets less liabilities isn’t its fund balance. Ask your agent to check which fund each account belongs to.',
    'fundStmt.notBalancedFund': 'In the {fund}, assets less liabilities is {net}, but its fund balance is {balance}. Ask your agent to check which fund each account belongs to.',
    'nav.units': 'Units and owners',
    'propUnits.title': 'Units',
    'propUnits.col.unit': 'Unit',
    'propUnits.col.share': 'Share',
    'propUnits.col.area': 'Area (sq ft)',
    'propUnits.col.home.condominium': 'Used as a home',
    'propUnits.col.home.residential': 'Zoned residential',
    'propUnits.col.home.none': 'Counts toward the homes test',
    'propUnits.col.unitOwner': 'Unit owner on {date}',
    'propUnits.noKind': 'Choose the kind of association in Settings, under Association: a condominium counts the area of its units used as homes, a residential association its lots zoned residential.',
    'propUnits.noKindViewer': 'The kind of association isn’t chosen yet. The owner chooses it in Settings.',
    'propUnits.toSettings': 'Open Settings',
    'propUnits.sharesTotal': 'The shares add up to {total}%, not 100%.',
    'propUnits.disabled': 'Not in use',
    'propUnits.showDisabled': 'Show units not in use',
    'propUnits.none': 'No units yet. Add the first one below, or ask your agent to add them.',
    'propUnits.count.one': '{count} unit',
    'propUnits.count.other': '{count} units',
    'propUnits.yes': 'Yes',
    'propUnits.no': 'No',
    'propUnits.ownerUntil': '{name}, until {date}',
    'propUnits.ownerFrom': '{name}, from {date}',
    'propUnits.reasonExample': 'For example, the deed for Unit 101.',
    'propUnits.add.title': 'Add a unit',
    'propUnits.add.name': 'Unit',
    'propUnits.add.nameHelp': 'Such as “Unit 101”',
    'propUnits.add.nameMissing': 'Enter the unit.',
    'propUnits.add.share': 'Share (%)',
    'propUnits.add.shareHelp': 'Fill in if the assessments are split by share. Up to 4 decimal places.',
    'propUnits.add.area': 'Area (sq ft, optional)',
    'propUnits.add.areaBad': 'Enter the area as a number, such as 850.',
    'propUnits.add.owner': 'Unit owner (optional)',
    'propUnits.add.ownerFrom': 'Owner from',
    'propUnits.add.fromMissing': 'Enter the date the owner owns it from.',
    'propUnits.add.partyMissing': 'Enter the unit owner.',
    'propUnits.add.save': 'Add the unit',
    'propUnits.add.done': '{unit} added.',
    'propUnits.add.exists': '{unit} already exists. Use another name.',
    'propUnits.owner.title': 'Record a change of owner',
    'propUnits.owner.unit': 'Unit',
    'propUnits.owner.choose': 'Choose a unit',
    'propUnits.owner.unitMissing': 'Choose the unit.',
    'propUnits.owner.party': 'New unit owner',
    'propUnits.owner.from': 'From',
    'propUnits.owner.save': 'Record the change',
    'propUnits.owner.done': '{unit}’s owner from {date} is {party}.',
    'propUnits.withdraw.title': 'Withdraw the latest change',
    'propUnits.withdraw.help': 'For a change of owner recorded by mistake. It withdraws the unit’s latest one, the one with the latest From date; it stays in the unit’s history, marked “Withdrawn”.',
    'propUnits.withdraw.willPrevious': 'It withdraws {unit}’s owner from {date} ({party}). From {date} its owner will be {previous}.',
    'propUnits.withdraw.willNone': 'It withdraws {unit}’s owner from {date} ({party}). {unit} will have no owner recorded.',
    'propUnits.withdraw.willBilled': '{list} still bill {party}; they stay as they are.',
    'propUnits.withdraw.willBilledOne': '{list} still bills {party}; it stays as it is.',
    'propUnits.withdraw.none': '{unit} has no owner change to withdraw.',
    'propUnits.withdraw.save': 'Withdraw it',
    'propUnits.withdraw.donePrevious': 'Withdrew {unit}’s owner from {date} ({party}). From {date} its owner is {previous}, as before.',
    'propUnits.withdraw.doneNone': 'Withdrew {unit}’s owner from {date} ({party}). {unit} has no owner recorded now.',
    'propUnits.withdraw.billedSingle': 'A posted invoice still bills {party} for {unit}: {list}. Ask your agent for a credit note.',
    'propUnits.withdraw.billedSinglePrevious': 'A posted invoice still bills {party} for {unit}: {list}. Ask your agent for a credit note, and to bill {previous} instead.',
    'propUnits.withdraw.billedSeveral': '{n} posted invoices still bill {party} for {unit}: {list}. Ask your agent for credit notes.',
    'propUnits.withdraw.billedSeveralPrevious': '{n} posted invoices still bill {party} for {unit}: {list}. Ask your agent for credit notes, and to bill {previous} instead.',
    'propUnits.withdraw.refusedNone': '{unit} has no owner change to withdraw. Nothing was saved.',
    'propUnits.refused.notAssociation': 'Units are for a homeowners’ or condo association’s books; this company isn’t one (Settings, Type of organization).',
    'propUnits.refused.share': 'A share is from 0% to 100%, with at most 4 decimal places.',
    'propUnits.refused.ownersOutOfOrder': '{unit}’s owner from {date} is already {owner}. Pick another date. Nothing was saved.',
    'propUnits.refused.noParty': '{party} isn’t a party in the books. Ask your agent to add them first.',
    'propUnits.refused.noPartyAdd': '{party} isn’t a party in the books yet. Leave the owner empty to add the unit now; once your agent has added {party}, record the owner here.',
    'propUnits.refused.noUnit': '{unit} isn’t a unit in the books.',
    'unitLedger.title': '{unit}: ledger',
    'unitLedger.titlePlain': 'Unit ledger',
    'unitLedger.owners': 'Owners',
    'unitLedger.ownersNone': 'No owner recorded.',
    'unitLedger.ownerWithdrawn': '{name}, from {date}: withdrawn',
    'unitLedger.back': 'All units',
    'unitLedger.none': 'Nothing has been billed for this unit yet.',
    'unitLedger.lineCount.one': '{count} invoice',
    'unitLedger.lineCount.other': '{count} invoices',
    'unitLedger.col.date': 'Date',
    'unitLedger.col.invoice': 'Invoice',
    'unitLedger.col.unitOwner': 'Unit owner',
    'unitLedger.col.billed': 'Billed',
    'unitLedger.col.paid': 'Paid',
    'unitLedger.col.outstanding': 'Outstanding',
    'unitLedger.creditNote': 'credit note against {invoice}',
    'unitLedger.paidBack': '{amount} of this note paid back or used',
    'unitLedger.notMatched': '{amount} credit not matched to a payment on this note',
    'unitLedger.creditBalance': 'Credit balance for {unit}: {amount}',
    'unitLedger.outstanding': 'Outstanding for {unit}: {amount}',
    'unitLedger.allUnits': 'All units',
    'unitLedger.tie': 'Units’ outstanding {units} + invoices that name no unit {noUnit}{without} − receipts and other credits not yet applied {unapplied} = {balance}, the balance of {account}.',
    'unitLedger.tieOff': 'Units’ outstanding {units} + invoices that name no unit {noUnit}{without} − receipts and other credits not yet applied {unapplied} come to {sum}, but the balance of {account} is {balance}: a difference of {diff}. Ask your agent to find it.',
    'unitLedger.tie.without': ' + owed or paid back without an invoice {amount}',
    'unitLedger.tie.withoutNote': 'No unit’s ledger shows the {amount} owed or paid back without an invoice, and the delinquent units leave it out. It can be a charge or an opening balance entered without an invoice, a payment that the bank returned (its invoice still shows as paid), a refund that isn’t matched with its credit note, or an amount moved to this owner from another one. Ask your agent which it is.',
    'settings.association.title': 'Association',
    'settings.association.kind': 'Kind of association',
    'settings.association.kind.condominium': 'Condominium management association',
    'settings.association.kind.residential': 'Residential real estate management association',
    'settings.association.kindNone': 'Not chosen',
    'settings.association.help': 'Sets how the Form 1120-H preview measures the 85% homes test: a condominium counts its units’ area used as homes; a residential association counts its lots zoned residential.',
    'settings.association.confirmKind': 'Each unit’s tick for “{old}” will then mean “{new}”. Review the units after the change.',
    'settings.association.save': 'Save the kind',
    'settings.association.done': 'The kind of association is now {label}.',
    'settings.association.refusedNotAssociation':
      'This company isn’t set up as a homeowners’ or condo association, so it has no kind of association. Its type is in Settings, Organization type.',
    'pl.class.withoutDonorRestrictions': 'Without donor restrictions',
    'pl.class.withDonorRestrictions': 'With donor restrictions',
    'pl.groupedNote.netAssetClass':
      'Two columns, without donor restrictions and with them (a row that names a restriction), then the total. A release moves an amount from with to without: its line reads + in one column and − in the other, 0 in the total.',
    'bs.netAssets.withoutDonorRestrictions':
      'Of which without donor restrictions',
    'bs.netAssets.withDonorRestrictions': 'Of which with donor restrictions',
    'nav.restrictions': 'Donor restrictions',
    'restrictions.title': 'Donor restrictions',
    'restrictions.intro':
      'Gifts a donor restricted to a purpose or a time: what came in, what has been released, and what is left. A release is a draft: it posts only once approved.',
    'restrictions.asOf': 'As of',
    'restrictions.status': 'Show',
    'restrictions.status.open': 'Open (not fully released)',
    'restrictions.status.released': 'Fully released',
    'restrictions.status.all': 'All',
    'restrictions.kind.Purpose': 'Purpose',
    'restrictions.kind.Time': 'Time',
    'restrictions.availableFrom': 'Can be released from {date}',
    'restrictions.donor': 'Donor',
    'restrictions.noDonor': 'No donor named',
    'restrictions.retired': 'Retired',
    'restrictions.due': 'Due for release',
    'restrictions.contributed': 'Received',
    'restrictions.released': 'Released',
    'restrictions.otherAmount': 'Other (refunds, opening)',
    'restrictions.left': 'Left',
    'restrictions.pendingTitle': 'Draft',
    'restrictions.pending.one': '{count} release draft: {amount}',
    'restrictions.pending.other': '{count} release drafts: {amount}',
    'restrictions.entries': 'Entries ({count})',
    'restrictions.entry.gift': 'Gift',
    'restrictions.entry.release': 'Release',
    'restrictions.entry.opening': 'Opening balance',
    'restrictions.entry.adjusted': 'Other',
    'restrictions.totals': 'All shown',
    'restrictions.none':
      'No open restrictions. Your agent records a restricted gift by naming its restriction on the income line.',
    'restrictions.noneAll': 'No donor restrictions here.',
    'restrictions.noneAllReleased': 'No open restrictions. Every donor restriction here has been fully released or retired.',
    'restrictions.showAll': 'Show all restrictions',
    'restrictions.release': 'Release',
    'restrictions.releaseLabel': 'Release from “{restriction}”',
    'restrictions.release.title': 'Release from “{restriction}”',
    'restrictions.release.amount': 'Amount',
    'restrictions.release.amountHint': 'Left: {left}.',
    'restrictions.release.date': 'Date',
    'restrictions.release.remark': 'Note (optional): what it was spent on',
    'restrictions.release.save': 'Save release draft',
    'restrictions.release.saving': 'Saving…',
    'restrictions.release.cancel': 'Cancel',
    'restrictions.form.add': 'Add restriction',
    'restrictions.form.titleNew': 'New donor restriction',
    'restrictions.form.titleEdit': 'Change “{name}”',
    'restrictions.form.edit': 'Change',
    'restrictions.form.save': 'Save changes',
    'restrictions.form.name': 'Name',
    'restrictions.form.nameHint': "How you'll find it on lines and in the list. It can't be changed once saved.",
    'restrictions.form.purpose': 'Purpose',
    'restrictions.form.purposeHint': "The donor's words: what the gift is for, or when.",
    'restrictions.form.kind': 'Kind',
    'restrictions.form.kindPurpose': 'For a purpose: released when the purpose is met.',
    'restrictions.form.kindTime': 'For a time: released from a day.',
    'restrictions.form.availableFrom': 'Available from',
    'restrictions.form.availableFromHint': 'The day the gift can be released. Releases dated earlier are refused.',
    'restrictions.form.donor': 'Donor (optional)',
    'restrictions.form.longLived': 'For long-lived assets',
    'restrictions.form.longLivedHint': 'Gifts to buy or build land, buildings or equipment: their cash is a financing inflow on the cash flow statement.',
    'restrictions.form.retired': 'Retired',
    'restrictions.form.retiredHint': 'No new gift can name it. What’s left can still be released or returned, and its figures stay.',
    'restrictions.form.saved.added': 'Restriction “{name}” added.',
    'restrictions.form.saved.changed': 'Restriction “{name}” changed.',
    'restrictions.form.saved.retired': 'Restriction “{name}” retired.',
    'restrictions.form.saved.back': 'Restriction “{name}” can be used again.',
    'restrictions.form.refusal.taken': 'A restriction named “{name}” already exists.',
    'restrictions.form.refusal.needDay': 'A time restriction needs the day it can be released from.',
    'restrictions.form.refusal.noDonor': "Donor “{name}” doesn't exist.",
    'restrictions.form.needName': 'Enter a name.',
    'restrictions.form.needPurpose': 'Enter the purpose.',
    'restrictions.form.reason': 'Donor restriction, set on the Donor restrictions page',
    'restrictions.releaseCard.facts': 'Releases {amount} from “{restriction}” on {date}: {leftNow} is left now, {leftAfter} after this release. The {amount} moves from net assets with donor restrictions to net assets without donor restrictions. Total net assets stay the same.',
    'restrictions.releaseCard.more': 'Together they come to more than is left after this release, so whichever posts last will be refused.',
    'restrictions.releaseCard.another': 'Another release of {amount} from it is waiting for approval.',
    'restrictions.releaseCard.others.one': '{count} other release ({amount}) from it is waiting for approval.',
    'restrictions.releaseCard.others.other': '{count} other releases ({amount}) from it are waiting for approval.',
    'restrictions.release.waitsNote':
      'This makes a draft. It waits for approval and posts only once approved.',
    'restrictions.release.saved':
      'Release draft {name} saved ({amount}). It waits for approval: nothing posts until it is approved.',
    'restrictions.release.openDraft': 'Open the draft',
    'restrictions.release.needAmount': 'Enter the amount to release.',
    'restrictions.release.needDate': 'Enter the date.',
    'restrictions.release.badAmount': 'Enter an amount above 0.',
    'restrictions.refusal.RESTRICTION_EXCEEDED':
      'A release of {amount} from "{restriction}" is more than is left on {date} ({left}).',
    'restrictions.refusal.lineExceeded':
      'Taking {amount} from "{restriction}" is more than is left on {date} ({left}).',
    'restrictions.refusal.RESTRICTION_NOT_YET_AVAILABLE':
      '"{restriction}" can be released from {availableFrom}.',
    'restrictions.refusal.RESTRICTION_NOT_ALLOWED':
      'Only an income line or net assets with donor restrictions can name a restriction.',
    'restrictions.refusal.RESTRICTION_REQUIRED':
      'Net assets with donor restrictions need the restriction they belong to.',
    'restrictions.refusal.RESTRICTION_DISABLED': '“{restriction}” is retired: no new gift can name it. If this gift is for the same purpose, bring it back first on Donor restrictions; otherwise choose the restriction the donor gave it for.',
    'restrictions.refusal.RESTRICTION_NOT_FOUND':
      '"{restriction}" doesn\'t exist.',
    'restrictions.refusal.PACK_REQUIRED':
      'Donor restrictions are for a company on the US nonprofit chart.',
    'draft.col.donorRestriction': 'Donor restriction',
    'draft.restrictionNone': 'Without donor restrictions',
    'restrictions.invoice.notIncome': 'This line’s item doesn’t post to an income account, so it can’t name a donor restriction. Enter the gift on an item that posts to income; if this line isn’t a restricted gift, choose Without donor restrictions.',
    'restrictions.invoice.notIncomeAt': 'This line’s item posts to {account}, not to an income account, so it can’t name a donor restriction. Enter the gift on an item that posts to income; if this line isn’t a restricted gift, choose Without donor restrictions.',
    'restrictions.invoice.discounted': 'A pricing rule gives this line’s item a discount, so the line can’t name a donor restriction: the restriction would record more than was given. Enter the gift on an item without a discount, at the amount actually given.',
    'taxChosen.title':
      'Tax chosen by Pacioli',
    'taxChosen.line':
      'Line {line}',
    'taxChosen.mark':
      'Line {line}: chosen by Pacioli',
    'taxChosen.counterpart.bill':
      'The item’s own tax is for sales, so Pacioli used the purchase template of the same rate and kind. Check it against the supplier’s invoice.',
    'taxChosen.counterpart.sale':
      'The item’s own tax is for purchases, so Pacioli used the sales template of the same rate and kind. Check that it is right for this sale.',
    'taxChosen.order.bill':
      'The item’s own tax is for sales, so Pacioli used the tax on order {order}.',
    'taxChosen.order.sale':
      'The item’s own tax is for purchases, so Pacioli used the tax on order {order}.',
    'taxChosen.orderCounterpart.bill':
      'The tax on order {order} is for sales, so Pacioli used the purchase template of the same rate and kind. Check it against the supplier’s invoice.',
    'taxChosen.orderCounterpart.sale':
      'The tax on order {order} is for purchases, so Pacioli used the sales template of the same rate and kind. Check that it is right for this sale.',
    'taxChosen.orderDiffers.bill':
      'Order {order} says {orderTax}, and the item’s tax is {itemTax}. Pacioli used the order’s. Check it against the supplier’s invoice.',
    'taxChosen.orderDiffers.sale':
      'Order {order} says {orderTax}, and the item’s tax is {itemTax}. Pacioli used the order’s. Check that it is the right rate for these goods.',
    'taxChosen.orderOnly.bill':
      'The item has no tax, so Pacioli used the one on order {order}, {orderTax}. Check it against the supplier’s invoice.',
    'taxChosen.orderOnly.sale':
      'The item has no tax, so Pacioli used the one on order {order}, {orderTax}. Check that it is the right rate for these goods.',
    'taxChosen.itemCutEnded.bill':
      'Order {order} says {orderTax}, but the goods were received on {received}, after the 8% rate ended on {through}. Pacioli used {tax}, the item’s. If the supplier’s invoice shows 8%, ask your agent to use that.',
    'taxChosen.itemCutEnded.sale':
      'Order {order} says {orderTax}, but the 8% rate ended on {through}, and the day that counts is {day}. Pacioli used {tax}, the item’s. Check that it is the right rate for these goods.',
    'taxChosen.itemCutEnded.part':
      '{early} of the {units} were received by {through}: for 8% on those, ask your agent to bill them apart.',
    'taxChosen.itemCutOutside.bill':
      'Order {order} says {orderTax}, but Pacioli knows of no 8% rate on {day}. It used {tax}, the item’s. Check it against the supplier’s invoice.',
    'taxChosen.itemCutOutside.sale':
      'Order {order} says {orderTax}, but Pacioli knows of no 8% rate on {day}. It used {tax}, the item’s. Check that it is the right rate for these goods.',
    'taxChosen.itemOrderNoGst.bill':
      'Order {order} says {orderTax}, which needs a GST registration number, and this company has none in Settings. Pacioli used {tax}, the item’s. Check it against the supplier’s invoice.',
    'taxChosen.itemOrderNoGst.sale':
      'Order {order} says {orderTax}, which needs a GST registration number, and this company has none in Settings. Pacioli used {tax}, the item’s. Check that it is the right rate for these goods.',
    'taxChosen.itemOrderOther.bill':
      'The tax on order {order}, {orderTax}, is for sales, and no purchase template clearly stands for it. Pacioli used {tax}, the item’s. Check it against the supplier’s invoice.',
    'taxChosen.itemOrderOther.sale':
      'The tax on order {order}, {orderTax}, is for purchases, and no sales template clearly stands for it. Pacioli used {tax}, the item’s. Check that it is the right rate for these goods.',
    'taxChosen.itemOrderNone.bill':
      'Order {order} has no tax on this line. Pacioli used {tax}, the item’s. Check it against the supplier’s invoice.',
    'taxChosen.itemOrderNone.sale':
      'Order {order} has no tax on this line. Pacioli used {tax}, the item’s. Check that it is the right rate for these goods.',
    'draft.lineRefusal.itemDefaultTaxPurchase':
      'Item {item} has the tax template {tax} by default, which is for sales. For this purchase, choose {takes}, or another tax template.',
    'draft.lineRefusal.itemDefaultTaxSale':
      'Item {item} has the tax template {tax} by default, which is for purchases. For this sale, choose {takes}, or another tax template.',
    'draft.lineRefusal.itemDefaultTaxPurchaseNone':
      'Item {item} has the tax template {tax} by default, which is for sales. For this purchase, choose a purchase tax template.',
    'draft.lineRefusal.itemDefaultTaxSaleNone':
      'Item {item} has the tax template {tax} by default, which is for purchases. For this sale, choose a sales tax template.',
    'draft.lineRefusal.itemTaxOnRevenue':
      'Item {item} has the tax template {tax} of its own, but you pay VAT as a percentage of revenue, so a sale has no VAT line. Don’t choose another tax. Ask your agent to take the tax off this item and set its price to what the customer pays. That also changes its price at the till.',
    'draft.lineRefusal.itemTaxOnRevenueGroup':
      'Item {item} sells with the tax template {tax}, and its item group {group} has a tax your agent can’t change, but you pay VAT as a percentage of revenue, so a sale has no VAT line. Don’t choose another tax. Ask your agent to make this item again without a group, at the price the customer pays.',
    'draft.lineRefusal.itemDefaultTax':
      'Item {item} has the tax template {tax} by default, and the books put it on every line of this item. Choose {tax}, or another tax template, for this line.',
    'draft.lineRefusal.discountsOff': 'Pricing rule {rule} gives this item a discount, but discounts are off in this company’s accounting settings, so this line can’t be saved. Ask your agent to turn discounts on, with a discount account, or to disable the rule.',
    'draft.lineRefusal.couponOnly': 'Pricing rule {rule} gives this item a discount only with a coupon code, and this invoice has none of its codes. Pacioli would still give the discount, so this line can’t be saved. Ask your agent to save the invoice with the rule’s coupon code, or to disable the rule.',
    'draft.lineRefusal.freeItems': 'Pricing rule {rule} adds free items, which Pacioli doesn’t take on invoices, so this line can’t be saved. Ask your agent to disable the rule.',
    'draft.lineRefusal.freeItemAdded': 'A pricing rule added a free item, {item}, to this invoice. Pacioli doesn’t take free items on invoices, so the invoice can’t be saved. Ask your agent to disable the rule that adds it.',
    'draft.lineRefusal.otherUnit': 'Pricing rule {rule} prices this item per {stockUnit}, and this line’s unit is {unit}, so it can’t be saved. Ask your agent to enter this line in {stockUnit}.',
    // task 108b (issue 108): the Accounting books page.
    'nav.accountingBooks': 'Accounting books',
    'books.title': 'Accounting books',
    'books.intro':
      'The books Circular 133 asks a small or medium company to keep, read from the ledger in the circular’s own columns. A preview: Pacioli never files.',
    'books.intro.tt99': 'The books Circular 99/2025 asks an enterprise to keep, read from the ledger in the forms’ own columns (the circular gives its forms for reference: a company may design its own). A preview: Pacioli never files.',
    'books.formsLink': 'The statutory forms',
    'books.earlierTypeLine': 'Until {to}, this company’s type was {type}: its books for those days are read with a period ending by {to}.',
    'forms.booksLink': 'Accounting books (Circular 133)',
    'forms.booksLink.tt99': 'Accounting books (Circular 99)',
    'books.all': 'All books',
    'books.unknown': 'There is no book {book} to open here.',
    'books.intro.household': 'The books Circular 152/2025 asks a household business to keep, filled from your books in the circular’s own columns: S1a-HKD, S2a-HKD, or S2b-HKD to S2e-HKD, by its tax status, and S3a-HKD for other taxes. A household is not an enterprise, so Circular 133’s books are not listed. A preview: Pacioli never files.',
    'books.notOwn.household': '{book} is a Circular 133/2016 book for an enterprise. A household business is not one: its books are below.',
    'books.intro.micro': 'The books Circular 58/2026 asks a micro-enterprise to keep, by its tax group, filled from your books in the circular’s own columns. Circular 133’s books are not listed: they are not a micro-enterprise’s. A preview: Pacioli never files.',
    'books.micro.tt132': 'This fiscal year began on {date}, before 1 July 2026, so it is on Circular 132/2018, not Circular 58/2026 (Art. 12). Pacioli has no Circular 132 books: Circular 58’s show the figures only.',
    'books.micro.tt132NotPrinted': 'This period is in a fiscal year still on Circular 132/2018 (it began before 1 July 2026), so Pacioli shows Circular 58’s book on screen but doesn’t print it: a printed Circular 58 book would look filed under the wrong circular. Print a period from a fiscal year that begins on or after 1 July 2026.',
    'books.micro.noGroup': 'No tax group is set, so none of Circular 58’s books is kept yet: the group (the VAT and CIT methods) decides which (Art. 4(1)). The owner sets it in Settings, on the organization type card.',
    'books.micro.group': 'Today, {date}: tax group {group} ({words}); this company keeps {books}.',
    'books.micro.groupOn': 'On {date}: tax group {group} ({words}); this company keeps {books}.',
    'books.micro.tt132Wait':
      'This fiscal year began on {date}, before 1 July 2026, so it is on Circular 132/2018 (Art. 12). Pacioli has no Circular 132 books, and Circular 58’s tax groups start with {first}, so no book is shown for this year.',
    'books.micro.notYet':
      'Circular 58’s tax groups apply for this company from {first}, so no book is shown before then.',
    'books.micro.next':
      'From {date}: tax group {group} ({words}); this company keeps {books}.',
    'books.micro.noGroupFrom':
      'No tax group is set from {date} yet: the group (the VAT and CIT methods) decides which of Circular 58’s books the company keeps (Art. 4(1)). The owner sets it in Settings, on the organization type card.',
    'books.micro.from':
      'From {date}',
    'books.micro.optional':
      'Every tax group may also keep {books} (Circular 58/2026 Art. 9(1)).',
    'books.micro.noGroupYet':
      'No tax group yet',
    'books.micro.notKeptBy':
      'Not kept by tax group {group}',
    'books.micro.notKeptPeriod':
      'Nothing to show: {book} is kept in tax group {groups} (Circular 58/2026), and from {from} to {to} this company is in no group that keeps it.',
    'books.notOwn.micro': '{book} is a Circular 133/2016 book. A micro-enterprise keeps Circular 58/2026’s books instead (for a fiscal year that began before 1 July 2026, Circular 132/2018’s).',
    'books.noneYet': 'None of this company’s own books is in Pacioli yet.',
    'books.notApplies': 'Doesn’t apply to this company',
    'books.others': 'Other circulars’ books ({n}): they don’t apply to this company',
    'books.others.household': 'Books no tax status of yours keeps this fiscal year ({n})',
    'books.statusDays': 'Opened on the days your tax status keeps this book this fiscal year, {from} to {to}: another status’s days would mix in its figures. Choose another period above.',
    'books.statusDaysMixed': 'Your tax status keeps this book from {from} to {to}. This period also takes in another status’s days, so its figures mix.',
    'books.statusDaysOutside': 'Your tax status keeps this book from {from} to {to}. This period is outside those days: what it shows is from another status’s days.',
    'books.statusDaysLink': 'Open it on those days',
    'books.choose': 'Book',
    'books.account': 'Account',
    'books.accountHint': 'e.g. {code}',
    'books.party': 'Party',
    'books.narrow': 'Show',
    'books.pdf': 'Save as PDF',
    'books.preview':
      'A preview: a local accountant hasn’t reviewed this book’s layout yet.',
    'books.source': 'Layout read from:',
    'books.empty': 'Nothing in this book for the period.',
    'books.row.closing': 'Closing balance',
    'books.row.quarterToDate': 'Total from the quarter’s start',
    'books.row.monthClosing': 'The month’s closing balance',
    'books.row.monthTotal': 'The month’s total',
    'books.row.total': 'Total',
    'books.row.movements': 'The period’s entries',
    'books.row.opening': 'Opening balance',
    'books.row.priceDifference': 'Weighted-average cost less the ledger’s',
    'books.row.payablePit': 'Personal income tax payable',
    'books.row.pitReduction': 'PIT reduced by 30% (Decree 398/2026)',
    'books.row.payableVat': 'VAT payable',
    'books.row.payableVatCutBack': 'The VAT cut to 31/12/2026 isn’t taken off: if you filed with it, less comes back',
    'books.row.payableVatCut': 'The VAT cut to 31/12/2026 isn’t taken off: up to a fifth may not be owed, if the invoice shows the cut',
    'books.row.groupVatCutOff': 'The VAT cut taken off',
    'books.row.payableVatFull': 'Before the cut: VAT at the full rate',
    'books.row.payableVatCutOff': 'The VAT cut taken off, for the revenue the owner entered as invoiced with it (Decree 174/2025)',
    'books.row.payableVatCutRest': 'Some revenue is at the full rate: nothing is entered for it, the amount no longer fits the books, or this book’s dates cover only part of the period entered',
    'books.row.groupPit': 'Personal income tax',
    'books.row.taxWorkedOut': 'Tax worked out from the revenue above',
    'books.row.groupCit': 'Corporate income tax',
    'books.row.taxWorkedOutPart': 'Tax worked out from the revenue above, not all of it: some revenue has no figure for this tax',
    'books.row.taxNotCounted': 'Financial income, not in the corporate income tax above; interest on deposits and loans is taxed too',
    'books.row.taxWorkedOut.vat': 'VAT worked out from the revenue above',
    'books.row.taxWorkedOutPart.vat': 'VAT worked out from the revenue above, not all of it: some revenue has no figure for this tax',
    'books.row.payable.vat': 'VAT booked for the period',
    'books.row.taxWorkedOut.cit': 'Corporate income tax worked out from the revenue above',
    'books.row.taxWorkedOutPart.cit': 'Corporate income tax worked out from the revenue above, not all of it: some revenue has no figure for this tax',
    'books.row.payable.cit': 'Corporate income tax booked for the period',
    'books.row.taxNotBooked': 'What is booked differs from the tax worked out above. Pacioli doesn’t book this tax itself: your accountant or agent does',
    'books.row.groupVat': 'VAT',
    'books.row.groupTotal': 'Total',
    'books.row.closingPayable': 'Tax payable at the end',
    'books.row.closingCarried': 'Deductible VAT carried forward',
    'books.row.refunded': 'VAT refunded',
    'books.row.paid': 'Tax paid',
    'books.row.payable': 'Tax payable',
    'books.row.openingPayable': 'Tax payable at the start',
    'books.row.openingCarried': 'Deductible VAT carried in',
    'books.row.totalOut': 'Paid out in the period',
    'books.row.totalIn': 'Received in the period',
    'books.layout.VN-S12-DNN': 'For 131 and 331: one section per account and party (rows without a party in their own section), each with its opening balance, the rows split by contra account (E) and the balance after each row (4 Debit, 5 Credit). Column 1 (the early-payment discount term) is blank: Pacioli keeps none. In đồng only.',
    'books.layout.VN-S09-DNN': 'From the fixed asset register, one section per kind of asset: the assets in use at some time in the period. B and C are the asset’s purchase entry (blank when it came in with the opening, or none matches); E (country of manufacture) is blank; 2 and 3 are the straight-line rate and a year’s charge; 4 is the depreciation written off with the disposal; I, K and L are the disposal’s entry, date and remark.',
    'books.layout.VN-S13-DNN':
      'For 131 and 331: one section per account, party and currency, each row in the currency and in đồng. Column 1 is the rate each row was posted at (đồng = rate × the foreign amount): for a payment, the debt’s book rate, which may differ from the bank’s rate that day. A row’s foreign amount is the ledger’s own, an invoice’s or credit note’s total, or, for an advance with no invoice, the voucher’s one cash or bank line in that currency (the row says so). A revaluation is in đồng only. Any other row says “no foreign amount recorded” and the check names it. To keep the foreign amount on the ledger itself, set up an account in the currency (a USD sub-account of 131 or 331) before its first entry. Column 2 (the early-payment discount term) is blank: Pacioli keeps none.',
    'books.layout.VN-S14-DNN':
      'For 136, 138, 141, 334, 336 and 338: one section per account, party and currency, each row in the currency and in đồng. Column 1 is the rate each row was posted at (đồng = rate × the foreign amount). A row’s foreign amount is the ledger’s own or, for an entry with no invoice, the voucher’s one cash or bank line in that currency (the row says so). A revaluation is in đồng only. Any other row says “no foreign amount recorded” and the check names it. To keep the foreign amount on the ledger itself, set up an account in the currency before its first entry.',
    'books.layout.VN-S05-DNN': 'Deposits in đồng (1121), one section per bank account, headed by the account’s name (it should name the bank and the account number). Column 3 is what’s left at the bank after each row. Foreign currency deposits (1122) aren’t in this book.',
    'books.layout.VN-S04b-DNN': 'The cash book with the contra account (F), for the accountant: cash in đồng (1111), one section per cash fund, the balance (3) after each row.',
    'books.layout.VN-S04a-DNN': 'Cash in đồng (1111), one section per cash fund. Column 3 is the cash at each day’s end, on the day’s last row. Foreign currency cash (1112) isn’t in this book.',
    'books.layout.VN-S03b-DNN': 'One section per level-1 account with a balance or a movement, its sub-accounts’ rows in it, by month: each month’s total, its closing balance and the total from the quarter’s start. Balances sit in Debit or Credit by their side. Column E (the journal’s page) is blank; G is the row’s line in S03a-DNN. A year not closed through 911 carries its income and expenses into the next year’s opening.',
    'books.layout.VN-S03a-DNN': 'Every entry of the period, row by row, debit rows first, one row per account; column H is the row’s own account. Pacioli keeps no special journals, so every entry is here, and it has no pages: “Cộng” is the period’s total.',
    'books.sourceSecondary': 'Its layout is read from a copy of the circular’s forms in a legal database, not from the Official Gazette:',
    'books.layoutTitle': 'How this book is read',
    'books.problem.party': 'No party named “{party}”: choose one from the list.',
    'books.problem.accountOnly': '{book} shows {accounts} only.',
    'books.problem.accountMatches': 'Code {account} matches several accounts: give the account’s name.',
    'books.problem.account': 'No account {account} in this chart.',
    'books.check.title': 'The book’s checks',
    'books.check.ties': 'ties',
    'books.check.differs': 'doesn’t tie',
    'books.check.alertTitle': 'This book doesn’t tie to the ledger',
    'books.check.noticeTitle': 'Some rows to look at',
    'books.check.noticeWhy':
      'The book ties to the ledger. Some rows have no foreign amount, or one of the foreign balance and the đồng is 0 without the other: they are listed under the book. Look at them before relying on the foreign amounts.',
    'books.check.toLookAt': 'to look at',
    'books.check.why':
      'Its figures differ from the trial balance for the same period. The differences are listed under the book: look at those entries before relying on it.',
    'books.check.journal-balances-and-equals-trial-balance':
      'Debits = credits = the trial balance’s movements',
    'books.check.sections-equal-trial-balance':
      'Each section’s balances and movements = the trial balance’s',
    'books.check.register-equals-ledger':
      'The register’s cost and depreciation = the accounts’ balances',
    'books.check.foreign-sections-equal-party-book':
      'Each party’s đồng, across its currencies and what is in đồng only, = its party book section',
    'books.check.foreign-amounts-recorded':
      'Every row has its foreign amount',
    'books.check.foreign-balance-equals-open-invoices':
      'The foreign balance = what the open invoices still owe + the rows that name no invoice',
    'books.check.foreign-zero-dong-left':
      'The foreign balance and the đồng reach 0 together',
    'books.check.toLookAtCount': '({count} to look at)',
    'books.foreign.missing.noForeignLine':
      'the voucher has no cash or bank line in a foreign currency',
    'books.foreign.missing.twoForeignLines':
      'the voucher has more than one line in a foreign currency',
    'books.foreign.missing.otherLines':
      'the voucher has another line on the account, or another party',
    'books.foreign.missing.extraLines':
      'the voucher has another line (a fee, an exchange line made by hand)',
    'books.foreign.missing.amountsDiffer':
      'the money line’s đồng differ (a fee or a split)',
    'books.foreign.missing.invoiceRows':
      'the invoice’s rows on the account are not its whole total',
    'books.foreign.missing.adjustment':
      'an adjustment in đồng only on a foreign-currency account',
    'books.foreign.missing.notKept': 'the document keeps no foreign amount',
    'books.foreign.inOpening': 'in the opening balance, with no row of its own',
    'books.foreign.zeroForeign.debit':
      '{zero}, {amount} left on the debit side',
    'books.foreign.zeroForeign.credit':
      '{zero}, {amount} left on the credit side',
    'books.foreign.zeroDong.debit': '{amount} left on the debit side, {zero}',
    'books.foreign.zeroDong.credit': '{amount} left on the credit side, {zero}',
    'books.about.VN-S03a-DNN':
      'Every entry in date order, each line with its account and its debit or credit: the book the ledger is posted from.',
    'books.about.VN-S03b-DNN':
      'Each account’s opening balance, its entries month by month with the contra account, and its closing balance.',
    'books.about.VN-S04a-DNN':
      'The cashier’s book: cash received and paid, voucher by voucher, and what is left in the fund.',
    'books.about.VN-S04b-DNN':
      'The accountant’s cash book: the same cash, with the contra account of each receipt and payment.',
    'books.about.VN-S05-DNN':
      'Money deposited at and withdrawn from each bank account, and what is left.',
    'books.about.VN-S09-DNN':
      'Each fixed asset: when it came into use, its cost, its depreciation, and when and why it left.',
    'books.about.VN-S12-DNN':
      'What each customer owes and what is owed to each supplier, entry by entry, with the balance.',
    'books.name.VN-S03a-DNN': 'General journal',
    'books.about.VN-S13-DNN':
      'What each customer owes and what is owed to each supplier in a foreign currency, entry by entry, in the currency and in đồng.',
    'books.about.VN-S14-DNN':
      'Other debts in a foreign currency (advances, deposits, other receivables and payables), in the currency and in đồng.',
    'books.name.VN-S03b-DNN': 'General ledger',
    'books.name.VN-S04a-DNN': 'Cash book',
    'books.name.VN-S04b-DNN': 'Cash book (accounting detail)',
    'books.name.VN-S05-DNN': 'Bank book',
    'books.name.VN-S09-DNN': 'Fixed asset register',
    'books.name.VN-S12-DNN': 'Receivables and payables by party',
    'books.col.postingDate': 'Posting date',
    'books.name.VN-S13-DNN':
      'Receivables and payables by party, in a foreign currency',
    'books.name.VN-S14-DNN':
      'Other debts in a foreign currency',
    'books.col.number': 'Number',
    'books.col.date': 'Date',
    'books.col.description': 'Description',
    'books.col.postedToLedger': 'Posted to the ledger',
    'books.col.journalLine': 'Line',
    'books.col.journalPage': 'Page',
    'books.col.account': 'Account',
    'books.col.contraAccount': 'Contra account',
    'books.col.discountTerm': 'Discount term',
    'books.col.debit': 'Debit',
    'books.col.credit': 'Credit',
    'books.col.voucherDate': 'Voucher date',
    'books.col.receipt': 'Receipt',
    'books.col.payment': 'Payment',
    'books.col.in': 'In',
    'books.col.out': 'Out',
    'books.col.deposited': 'In (deposited)',
    'books.col.withdrawn': 'Out (withdrawn)',
    'books.col.balance': 'Balance',
    'books.col.note': 'Note',
    'books.col.seq': 'No.',
    'books.col.assetName': 'Asset',
    'books.col.madeIn': 'Country of manufacture',
    'books.col.inServiceMonth': 'In use from',
    'books.col.assetCode': 'Asset code',
    'books.col.cost': 'Cost',
    'books.col.depreciationRate': 'Rate (%)',
    'books.col.annualDepreciation': 'A year',
    'books.col.depreciationToDecrease': 'Depreciation to the decrease',
    'books.col.decreaseReason': 'Reason',
    'books.group.voucher': 'Voucher',
    'books.col.exchangeRate':
      'Exchange rate',
    'books.col.foreignCurrency':
      'Foreign currency',
    'books.col.inDong':
      'In đồng',
    'books.group.voucherNumber': 'Voucher number',
    'books.group.movements': 'Movements',
    'books.group.amount': 'Amount',
    'books.group.generalJournal': 'General journal',
    'books.group.depreciation': 'Depreciation',
    'books.group.increase': 'Increase: voucher',
    'books.group.decrease': 'Decrease: voucher',
    'credentials.read.book': 'Accounting book {book}',
    'books.group.movementsDebit':
      'Movements, debit',
    'books.group.movementsCredit':
      'Movements, credit',
    'books.group.balanceDebit':
      'Balance, debit',
    'books.group.balanceCredit':
      'Balance, credit',
    'credentials.read.bookPdf': 'Accounting book {book} (PDF)',
    // task 103p (issue 103 round 4): US payroll taxes.
    'nav.payrollTaxes': 'Payroll taxes',
    'payrollTaxes.title': 'Payroll taxes (US)',
    'payrollTaxes.preview': 'Preview from the books, not filed or paid. A US preparer reviews it before Form 941 is filed or a deposit is made: Pacioli never files or pays.',
    'payrollTaxes.previewYear': 'Preview from the books, not filed or paid. A US preparer reviews it before Form 940 or the W-2s and W-3 are filed or a deposit is made: Pacioli never files or pays.',
    'payrollTaxes.noFuta': 'No Form 940: this company is on the nonprofit chart, which is for 501(c)(3) organizations, and a 501(c)(3) organization owes no FUTA, so Pacioli computes none. Another kind of 501(c) organization owes FUTA and isn’t supported yet.',
    'payrollTaxes.quarter': 'Quarter',
    'payrollTaxes.quarterName': 'Q{quarter}',
    'payrollTaxes.stated': 'Your deposit schedule',
    'payrollTaxes.statedNone': 'As the books say',
    'payrollTaxes.statedHelp': "Only needed when the books don't go back to July 1 two years ago (the lookback period). It isn't saved: it stays in this page's address.",
    'payrollTaxes.show': 'Show',
    'payrollTaxes.needsStated': "The books don't go back far enough to tell monthly from semiweekly. Choose your deposit schedule above to see due dates and late deposits.",
    'payrollTaxes.refused.notUs': 'Payroll taxes are for a company in the United States.',
    'payrollTaxes.refused.year': "That year's US payroll rates aren't in Pacioli yet, so nothing is shown. They're added from the year's Publication 15.",
    'payrollTaxes.heading': 'Q{quarter} {year}',
    'payrollTaxes.what': 'Wages paid {from} – {to}, in US dollars, by pay date.',
    'payrollTaxes.scheduleTitle': 'When the taxes are due',
    'payrollTaxes.schedule.monthly': 'Monthly',
    'payrollTaxes.schedule.semiweekly': 'Semiweekly',
    'payrollTaxes.schedule.unknown': 'Not known yet',
    'payrollTaxes.why.lookbackMonthly': 'Monthly: taxes of {amount} in the lookback period ({from} – {to}) are $50,000 or less (IRS Publication 15).',
    'payrollTaxes.why.lookbackSemiweekly': 'Semiweekly: taxes of {amount} in the lookback period ({from} – {to}) are over $50,000 (IRS Publication 15).',
    'payrollTaxes.why.statedMonthly': "Monthly, as you stated: the books don't go back to {from}.",
    'payrollTaxes.why.statedSemiweekly': "Semiweekly, as you stated: the books don't go back to {from}.",
    'payrollTaxes.why.carried': 'Semiweekly: taxes reached $100,000 in one deposit period in {year}, so the company is a semiweekly depositor this year too.',
    'payrollTaxes.why.unknown': "The books don't go back to {from}, so the schedule can't be read from them.",
    'payrollTaxes.why.nextDay': 'Taxes reached $100,000 on {days}: due the next business day.',
    'payrollTaxes.why.nextDaySwitch': 'Taxes reached $100,000 on {days}: due the next business day, and the company is semiweekly from {since} for the rest of {year} and all of {next}.',
    'payrollTaxes.schedule.switch': "Monthly until {until}, semiweekly from {since}",
    'payrollTaxes.why.switched': "Taxes reached $100,000 on {day}, so the company is semiweekly from {since} for the rest of {year} and all of {next} (that day's taxes were due the next business day).",
    'payrollTaxes.why.before': 'Before that, {why}',
    'payrollTaxes.why.nextDayLater': 'Later in {year}, taxes reached $100,000 on {days} (due the next business day), and the company is semiweekly from {since} for the rest of {year} and all of {next}.',
    'payrollTaxes.priorZero': "The quarter before ({prior}) had no taxes. Pacioli doesn't count that as under $2,500; if your preparer does, this quarter's taxes may be paid with the return and none of them is late.",
    'payrollTaxes.pastDue': "Still unpaid from {quarter}: {amount} past due.",
    'payrollTaxes.pastDueOpen': "Open {quarter}",
    'payrollTaxes.duesTitle': 'Deposits due',
    'payrollTaxes.duesNotFiled': "From the books' deposits: a preview, not a record of what the IRS received.",
    'payrollTaxes.noDues': 'No Form 941 taxes this quarter.',
    'payrollTaxes.noDuesUnknown': 'No due dates until the schedule is known.',
    'payrollTaxes.noPenalty': "No penalty is worked out, and the IRS's small-shortfall rule ($100 or 2%) isn't applied: that's the preparer's call.",
    'payrollTaxes.col.wagesPaid': 'Wages paid',
    'payrollTaxes.col.due': 'Due',
    'payrollTaxes.col.amount': 'Taxes',
    'payrollTaxes.col.state': 'Deposit',
    'payrollTaxes.kind.monthly': 'Monthly deposit',
    'payrollTaxes.kind.semiweekly': 'Semiweekly deposit',
    'payrollTaxes.kind.next-day': '$100,000: next business day',
    'payrollTaxes.kind.with-return': 'Under $2,500: may be paid with the return',
    'payrollTaxes.status.paid': 'Paid on time',
    'payrollTaxes.status.late': 'Paid {days} days late, on {paidOn}',
    'payrollTaxes.status.short': 'Short: {paid} paid, {days} days past due',
    'payrollTaxes.status.unpaid': 'Unpaid, {days} days past due',
    'payrollTaxes.status.open': 'Not due yet',
    'payrollTaxes.status.none': 'Nothing to pay',
    'payrollTaxes.formTitle': 'Form 941 for Q{quarter} {year}, a preview',
    'payrollTaxes.col.line': 'Line',
    'payrollTaxes.col.wages': 'Wages',
    'payrollTaxes.col.tax': 'Amount',
    'payrollTaxes.line.1': "Employees paid in the pay period that includes the 12th of the quarter's last month",
    'payrollTaxes.line.2': 'Wages, tips and other pay',
    'payrollTaxes.line.3': 'Federal income tax withheld',
    'payrollTaxes.line.5a': 'Taxable Social Security wages (12.4%)',
    'payrollTaxes.line.5b': 'Taxable Social Security tips (12.4%)',
    'payrollTaxes.line.5c': 'Taxable Medicare wages and tips (2.9%)',
    'payrollTaxes.line.5d': 'Wages subject to Additional Medicare (0.9%)',
    'payrollTaxes.line.5e': 'Social Security and Medicare taxes',
    'payrollTaxes.line.5f': 'Section 3121(q) tax due on unreported tips',
    'payrollTaxes.line.6': 'Total taxes before adjustments',
    'payrollTaxes.line.7': 'Fractions of cents',
    'payrollTaxes.line.8': 'Sick pay',
    'payrollTaxes.line.9': 'Tips and group-term life insurance',
    'payrollTaxes.line.10': 'Total taxes after adjustments',
    'payrollTaxes.line.11': 'Qualified small business payroll tax credit',
    'payrollTaxes.line.12': 'Total taxes after credits',
    'payrollTaxes.line.13': 'Deposits for this quarter',
    'payrollTaxes.line.14': 'Balance due',
    'payrollTaxes.line.15a': 'Overpayment',
    'payrollTaxes.balanceDue': 'Balance due by the books: {amount}. A preview, not filed: pay only after your preparer checks it.',
    'payrollTaxes.overpaid': 'Overpaid by the books: {amount}. A preview, not filed: your preparer decides whether it is refunded or applied to the next return.',
    'payrollTaxes.balanceNone': 'Nothing due or overpaid by the books. A preview, not filed: your preparer checks it.',
    'payrollTaxes.w3.notPerPerson': 'Nothing here is per person: each employee’s W-2 stays with your payroll provider.',
    'payrollTaxes.w3.tie.box_2_runs.off': 'Box 2 from the ledger ({actual}) differs from the runs’ federal tax withheld ({expected}) by {difference}: a posting outside the runs.',
    'payrollTaxes.w3.tie.box_2_runs.ok': 'Box 2 ({actual}) equals the runs’ federal tax withheld.',
    'payrollTaxes.w3.tie.off': 'Box {box} ({actual}) differs from the four Forms 941 ({expected}) by {difference}.',
    'payrollTaxes.w3.tie.ok': 'Box {box} ({actual}) ties to the four Forms 941.',
    'payrollTaxes.w3.tiesTitle': 'The W-3 against the four Forms 941',
    'payrollTaxes.w3.localityRow': '{locality}: local wages (box 18) {wages}; local income tax (box 19) {tax}',
    'payrollTaxes.w3.stateRow': '{state}: state wages (box 16) {wages}; state income tax (box 17) {tax}',
    'payrollTaxes.w3.cUnknown': 'Not known: the company keeps no employee totals (a choice on its payroll mapping).',
    'payrollTaxes.w3.box.c': 'Total number of Forms W-2',
    'payrollTaxes.w3.box.7': 'Social security tips',
    'payrollTaxes.w3.box.6': 'Medicare tax withheld',
    'payrollTaxes.w3.box.5': 'Medicare wages and tips',
    'payrollTaxes.w3.box.4': 'Social security tax withheld',
    'payrollTaxes.w3.box.3': 'Social security wages',
    'payrollTaxes.w3.box.2': 'Federal income tax withheld',
    'payrollTaxes.w3.box.1': 'Wages, tips, other compensation',
    'payrollTaxes.w3.col.box': 'Box',
    'payrollTaxes.w3.what': 'The year’s totals from the runs and the ledger; each W-2 is your payroll provider’s. A preview, not filed.',
    'payrollTaxes.w3.title': 'W-3 totals for {year}',
    'payrollTaxes.f940.tie.states.off': 'Runs not given a state: {runs}, with {wages} of FUTA wages. Line 11 leaves them out.',
    'payrollTaxes.f940.tie.states.ok': 'Every run’s FUTA wages are one state’s.',
    'payrollTaxes.f940.tie.bases.off': 'A run lacks its gross pay or FUTA wages, so lines 3 and 7 leave it out. Import that run again with them.',
    'payrollTaxes.f940.tie.bases.ok': 'Every run has its gross pay and FUTA wages.',
    'payrollTaxes.f940.tie.outside_runs.off': '{actual} was posted to FUTA Payable outside the imported runs, so its wages aren’t on lines 3 and 7. Check that entry.',
    'payrollTaxes.f940.tie.outside_runs.ok': 'Every amount accrued on FUTA Payable comes from an imported run.',
    'payrollTaxes.f940.tie.futa_runs.off': 'The runs’ entries on FUTA Payable ({actual}) differ from their FUTA columns ({expected}) by {difference}.',
    'payrollTaxes.f940.tie.futa_runs.ok': 'The runs’ entries on FUTA Payable ({actual}) equal their FUTA columns.',
    'payrollTaxes.f940.tie.futa_account.short': 'FUTA Payable is short by exactly the credit reduction (line 11, {amount}): the provider accrued FUTA at 0.6% only. Accrue {amount} by a journal entry (payroll tax expense to FUTA Payable) and deposit it with the fourth quarter’s FUTA.',
    'payrollTaxes.f940.tie.futa_account.off': 'Line 12 ({expected}) differs from FUTA Payable’s postings ({actual}) by {difference}.',
    'payrollTaxes.f940.tie.futa_account.ok': 'Line 12 ({expected}) equals FUTA Payable’s postings for the year.',
    'payrollTaxes.f940.tiesTitle': 'Form 940 against the books',
    'payrollTaxes.status.carried': 'Carried ($500 or less)',
    'payrollTaxes.f940.col.amountDue': 'To deposit',
    'payrollTaxes.f940.col.carriedIn': 'Carried in',
    'payrollTaxes.f940.col.liability': 'Liability',
    'payrollTaxes.f940.depositsWhat': 'A quarter’s FUTA of $500 or less is carried to the next; the fourth quarter’s deposit includes the credit reduction (Schedule A). A preview, not filed.',
    'payrollTaxes.f940.depositsTitle': 'FUTA deposits by quarter',
    'payrollTaxes.f940.part5': 'Part 5: FUTA tax liability by quarter (line 12 is over $500)',
    'payrollTaxes.f940.unallocatedRow': '{run}: FUTA wages {wages}; states: {states}',
    'payrollTaxes.f940.unallocatedDo': 'Import such a run again as one run per state, or give your preparer each state’s FUTA wages for Schedule A.',
    'payrollTaxes.note.w2_runs_without_totals': 'Only {kept} of the year’s {total} runs kept employee totals ({runs} didn’t: imported before the company chose it, or by a mapping without it), so the W-2s don’t add up to the W-3.',
    'payrollTaxes.note.holidays_unknown': 'Due dates in {years} are moved past weekends only: that year’s legal holidays aren’t in Pacioli yet. Check the date with your preparer.',
    'payrollTaxes.note.f940_credit_reduction': 'The credit reduction ({rates}) is from the Department of Labor’s list for {year}. It’s owed with the fourth quarter’s deposit and counted in Part 5’s fourth quarter.',
    'payrollTaxes.note.f940_early_deposits': 'Deposits of {amount} to FUTA Payable made before {before} paid no earlier year’s FUTA, so line 13 leaves them out. If one was an overpayment you applied to this year, add it yourself.',
    'payrollTaxes.f940.nothingDue': 'Nothing due',
    'payrollTaxes.f940.asLine4': 'As line 4.',
    'payrollTaxes.f940.unallocated': 'These runs carry FUTA wages in several states’ columns, or in none, so they aren’t given a state and line 11 leaves them out.',
    'payrollTaxes.f940.scheduleARow': '{state}: FUTA wages {wages} × {rate} = {amount}',
    'payrollTaxes.f940.scheduleA': 'Schedule A (Form 940): the credit reduction by state',
    'payrollTaxes.f940.overpaid': 'Overpaid by the books (line 15): {amount}. A preview, not filed: your preparer decides whether it is refunded or applied to the next return.',
    'payrollTaxes.f940.balanceDue': 'Balance due by the books (line 14): {amount}, with the fourth quarter’s deposit. A preview, not filed: deposit only after your preparer checks it.',
    'payrollTaxes.f940.line6Here': 'Here: line 3 less line 7 (the provider’s FUTA wages), since lines 4 and 5 aren’t in the books.',
    'payrollTaxes.w3.boxes8to14': 'Boxes 8 to 14 (allocated tips, dependent care, nonqualified plans, box 12 codes, box 13, box 14) need each employee’s benefits: they are your payroll provider’s.',
    'payrollTaxes.f940.line910Here': '0 here: Pacioli assumes every FUTA wage was subject to state unemployment tax, paid on time; it holds no state returns. Your preparer confirms it.',
    'payrollTaxes.f940.noAccount': 'No Form 940 here: this chart has no FUTA Payable account. If the company pays FUTA, add the account and map the runs’ FUTA to it.',
    'payrollTaxes.f940.line1bYes': 'Yes: Schedule A (Form 940) goes with it',
    'payrollTaxes.f940.line2Yes': 'Yes: Schedule A (Form 940) goes with it',
    'payrollTaxes.f940.notInBooks': 'Not in the books: it needs each employee’s year (exempt payments, and what passed $7,000). Your preparer fills it.',
    'payrollTaxes.f940.line.17': 'Total tax liability for the year (lines 16a + 16b + 16c + 16d = line 17)',
    'payrollTaxes.f940.line.16d': '4th quarter (October 1 – December 31)',
    'payrollTaxes.f940.line.16c': '3rd quarter (July 1 – September 30)',
    'payrollTaxes.f940.line.16b': '2nd quarter (April 1 – June 30)',
    'payrollTaxes.f940.line.16a': '1st quarter (January 1 – March 31)',
    'payrollTaxes.f940.line.15': 'Overpayment (line 13 − line 12, if line 13 is more)',
    'payrollTaxes.f940.line.14': 'Balance due (line 12 − line 13, if line 12 is more)',
    'payrollTaxes.f940.line.13': 'FUTA tax deposited for the year, including any overpayment applied from a prior year',
    'payrollTaxes.f940.line.12': 'Total FUTA tax after adjustments (lines 8 + 9 + 10 + 11)',
    'payrollTaxes.f940.line.11': 'If credit reduction applies, the total from Schedule A (Form 940)',
    'payrollTaxes.f940.line.10': 'If SOME of the taxable FUTA wages were excluded from state unemployment tax, or you paid any state unemployment tax late',
    'payrollTaxes.f940.line.9': 'If ALL of the taxable FUTA wages you paid were excluded from state unemployment tax (line 7 × 0.054)',
    'payrollTaxes.f940.line.8': 'FUTA tax before adjustments (line 7 × 0.006)',
    'payrollTaxes.f940.line.7': 'Total taxable FUTA wages (line 3 − line 6)',
    'payrollTaxes.f940.line.6': 'Subtotal (line 4 + line 5)',
    'payrollTaxes.f940.line.5': 'Total of payments made to each employee in excess of $7,000',
    'payrollTaxes.f940.line.4': 'Payments exempt from FUTA tax',
    'payrollTaxes.f940.line.3': 'Total payments to all employees',
    'payrollTaxes.f940.line.2': 'If you paid wages in a state that is subject to credit reduction',
    'payrollTaxes.f940.line.1b': 'If you had to pay state unemployment tax in more than one state: a multi-state employer',
    'payrollTaxes.f940.line.1a': 'If you had to pay state unemployment tax in one state only, its abbreviation',
    'payrollTaxes.f940.col.amount': 'Amount',
    'payrollTaxes.f940.title': 'Form 940 for {year} (FUTA)',
    'payrollTaxes.yearHeading': 'The year {year}',
    'payrollTaxes.part.year': 'Year (Form 940 and W-3)',
    'payrollTaxes.part.quarter': 'Quarter (Form 941)',
    'payrollTaxes.part.label': 'Show',
    'payrollTaxes.line16Title': 'Line 16: your deposit schedule this quarter',
    'payrollTaxes.box.under-2500': 'Line 12 is under $2,500 (this quarter or last) with no $100,000 day: the taxes may be paid with the return.',
    'payrollTaxes.box.monthly': 'Monthly depositor for the entire quarter: the tax by month.',
    'payrollTaxes.box.semiweekly': 'Semiweekly depositor for some or all of the quarter: Schedule B, the tax by pay day.',
    'payrollTaxes.box.unknown': 'Not known until the deposit schedule is known: both the months and the pay days are shown.',
    'payrollTaxes.tiesTitle': 'Does it tie to the books?',
    'payrollTaxes.tieOk': 'Ties',
    'payrollTaxes.tieOff': 'Check',
    'payrollTaxes.tie.line_3.ok': 'Line 3 ({actual}) is the federal tax withheld in the payroll runs.',
    'payrollTaxes.tie.line_3.off': "Line 3's entries ({actual}) differ from the payroll runs' federal tax withheld ({expected}) by {difference}.",
    'payrollTaxes.tie.line_7.ok': 'Social Security and Medicare in the books ({actual}) match line 5e within rounding ({difference} on line 7).',
    'payrollTaxes.tie.line_7.off': 'Social Security and Medicare in the books ({actual}) differ from line 5e ({expected}) by {difference}: more than rounding, or a run lacks its wage columns.',
    'payrollTaxes.tie.outside_runs.ok': 'Every amount on the Form 941 accounts came from an imported payroll run.',
    'payrollTaxes.tie.outside_runs.off': "{actual} was posted to the Form 941 accounts outside an imported payroll run, so its wages aren't on lines 2 and 5. Check those entries.",
    'payrollTaxes.tie.bases.ok': 'Every payroll run has its wage columns (federal, Social Security, Medicare).',
    'payrollTaxes.tie.bases.off': 'A payroll run lacks a wage column, so lines 2 and 5 leave it out. Import the run with its wage columns.',
    'payrollTaxes.notInBooks': "Lines 5f, 8, 9 and 11 are 0: they aren't in the books. Line 13 applies no overpayment from an earlier quarter.",
    'payrollTaxes.agenciesTitle': "What's owed, by agency",
    'payrollTaxes.noAgencies': 'No payroll tax accounts yet: set up payroll with the us-payroll preset.',
    'payrollTaxes.col.agency': 'Agency',
    'payrollTaxes.col.opening': 'At the start',
    'payrollTaxes.col.accrued': 'Added',
    'payrollTaxes.col.paid': 'Paid or corrected',
    'payrollTaxes.col.owed': 'Owed at the end',
    'payrollTaxes.agency.irs941': 'IRS: Form 941 (income tax withheld, Social Security, Medicare)',
    'payrollTaxes.agency.irs940': 'IRS: Form 940 (federal unemployment, FUTA)',
    'payrollTaxes.agency.state': 'State: {code} (unemployment and income tax withheld)',
    'payrollTaxes.agency.locality': 'Locality: {code} (income tax withheld)',
    'payrollTaxes.deposits': 'Deposits: {list}',
    'payrollTaxes.paidWhat': '“Paid or corrected” counts deposits from a bank or cash account and corrections without one.',
    'payrollTaxes.read.form941': 'Form 941, Q{quarter} {year}',
    'payrollTaxes.read.schedule': 'Payroll tax deposit schedule, {year}',
    'payrollTaxes.read.scheduleQuarter': 'Payroll tax deposit schedule, Q{quarter} {year}',
    'payrollTaxes.read.liabilities': 'Payroll taxes owed by agency',
    // issue 105 piece 105-7 (task f105): the Foundation page.
    'nav.foundation': 'Foundation',
    'foundation.title': 'Foundation',
    'foundation.intro':
      "Your private foundation's year: what it must distribute, the month-end values of its investments, and its grants.",
    'foundation.year': 'Fiscal year',
    'foundation.notThisYear':
      "In {year} this company isn't a private foundation; it's one from {date}. Choose {firstYear} or later.",
    'foundation.recordedByYou': "Recorded by you, from '{source}'",
    'foundation.recordedBy': "Recorded by {name}, from '{source}'",
    'foundation.dist.title': 'Minimum distribution',
    'foundation.dist.headline': 'To distribute by {date}: {amount}',
    'foundation.dist.met':
      "{year}'s minimum distribution is met: nothing more to distribute by {date}.",
    'foundation.dist.reason':
      '5% of the average value of investments and cash not used for charitable work: {mir}{tax}; less what was distributed in {year}, {distributed}.',
    'foundation.dist.reasonOwn':
      "5% of the average value of investments and cash not used for charitable work: {mir}{tax}; less what was distributed in {year} for {year}'s own amount, {distributed} (the first {first} went to {last}'s amount).",
    'foundation.dist.reasonCarried':
      '5% of the average value of investments and cash not used for charitable work: {mir}{tax}; less what was distributed in {year}, {distributed}; less extra distributions carried from earlier years, {carried}.',
    'foundation.dist.reasonOwnCarried':
      "5% of the average value of investments and cash not used for charitable work: {mir}{tax}; less what was distributed in {year} for {year}'s own amount, {distributed} (the first {first} went to {last}'s amount); less extra distributions carried from earlier years, {carried}.",
    'foundation.dist.shortYear':
      '{year} is a short year ({days} days), so the 5% is taken for {days} of {ofYear} days: {amount}.',
    'foundation.dist.yearInProgress':
      "{year} isn't over: these figures use the month ends to {month} and what's been distributed so far.",
    'foundation.dist.cantYet':
      "The minimum distribution can't be worked out yet: {clauses}.",
    'foundation.dist.clause.noMonth': 'no month of {year} has ended yet',
    'foundation.dist.clause.months': 'values are missing for {months}',
    'foundation.dist.clause.allMonths':
      'values are missing for every month of {year}',
    'foundation.dist.clause.allMonthsSoFar':
      'values are missing for every month of {year} so far',
    'foundation.dist.clause.opening':
      "last year's undistributed amount isn't known",
    'foundation.dist.clause.previous':
      "{last}'s minimum distribution isn't worked out yet",
    'foundation.dist.clause.otherAssets': "other assets (line 1c) aren't known",
    'foundation.dist.clause.debt': "debt for investments (line 2) isn't known",
    'foundation.dist.end.noMonth': 'It can be worked out once {month} ends.',
    'foundation.dist.end.previous':
      "Choose {last} under Fiscal year to see what it's missing.",
    'foundation.dist.end.record': 'The owner records them below.',
    'foundation.dist.end.recordOne': 'The owner records it below.',
    'foundation.dist.end.opening':
      "Ask your preparer for last year's figure; the owner records it below.",
    'foundation.dist.end.openingMore':
      "Ask your preparer for last year's figure; the owner records them below.",
    'foundation.warn.due':
      "{year}'s minimum distribution is due by {date}: {amount}. Distributed so far: {distributed}; left: {left}.",
    'foundation.warn.late':
      "{year}'s minimum distribution wasn't fully made by {date}: {left} is still undistributed. A 30% tax on that amount may apply. Distribute it as soon as you can, and talk to your US preparer.",
    'foundation.warn.expiring':
      "{amount} of extra distributions from {year} can't be used after this year.",
    'foundation.figures.title': 'Form 990-PF: figures from your preparer',
    'foundation.figures.lead':
      "For {year}, the figures the books don't hold. Your preparer gives them; the owner records them here.",
    'foundation.figures.opening': 'Carried into {year} from {last}',
    'foundation.figures.undistributed': 'Undistributed income from {last}',
    'foundation.figures.excess':
      "Extra distributions (the form's excess distributions carryover)",
    'foundation.figures.excessYear': 'From {year}',
    'foundation.figures.fromBooks': "From Pacioli's {last} figures.",
    'foundation.figures.otherAssets': 'Other assets (line 1c)',
    'foundation.figures.debt': 'Debt for investments (line 2)',
    'foundation.figures.amount': 'Amount',
    'foundation.figures.source': 'Where it comes from',
    'foundation.figures.sourceExample':
      "Preparer's worksheet for the {year} return",
    'foundation.figures.confirm': 'Record this figure',
    'foundation.figures.recorded': '{amount} · {by}',
    'foundation.figures.saved': 'Recorded for {year}: {label}, {amount}.',
    'foundation.figures.ownerRecords':
      'The owner records these figures, from your preparer.',
    'foundation.figures.needAmount': 'Enter an amount, for example 3200.00.',
    'foundation.figures.belowZero': "It can't be below 0.00.",
    'foundation.figures.needSource': 'Say where it comes from.',
    'foundation.figures.reason': 'Form 990-PF figures from the preparer',
    'foundation.values.title': 'Investment values',
    'foundation.values.lead':
      "The value at each month's end, from the custodian statements. The minimum distribution needs every month's value.",
    'foundation.values.gap':
      "No value recorded for {month}. The minimum distribution needs every month's value.",
    'foundation.values.nothingHeld':
      '{month}: no investment account held anything, so no value is needed.',
    'foundation.values.record': 'Record values',
    'foundation.values.change': 'Change values',
    'foundation.values.formTitle':
      '{month} values from the custodian statement',
    'foundation.values.valueAt': 'Value at {date}',
    'foundation.values.source': 'Where it comes from',
    'foundation.values.sourceExample': 'Custodian A statement, January 2026',
    'foundation.values.confirm': 'Record these values',
    'foundation.values.cancel': 'Cancel',
    'foundation.values.partly': '{n} recorded before this one was refused:',
    'foundation.values.ownerRecords':
      'The owner records the values, from the custodian statements.',
    'foundation.values.needOne':
      'Enter a value and where it comes from for at least one account.',
    'foundation.values.needSource':
      'Say where the value for {account} comes from.',
    'foundation.values.needValue': 'Enter the value for {account}.',
    'foundation.values.notAmount':
      "{value} isn't an amount, for example 412000.00.",
    'foundation.values.belowZero': "A value can't be below 0.00.",
    'foundation.values.reason':
      'Investment values from the custodian statement',
    'foundation.grants.title': 'Grants',
    'foundation.grants.lead': 'All grants to date.',
    'foundation.grants.line':
      'Approved {date} · {amount} · paid {paid} · {left} left',
    'foundation.grants.reduced': 'reduced {amount}',
    'foundation.grants.waiting': '{amount} waiting for approval',
    'foundation.grants.awaiting':
      "Approved by the board {date} · {amount} · not counted yet: its commitment entry isn't posted",
    'foundation.grants.rejected':
      "Approved by the board {date} · {amount} · its commitment entry was rejected, so it isn't counted. Ask your agent to discard it, which removes the grant, and to draft the grant again if the board's decision stands.",
    'foundation.grants.rejectedViewer':
      "Approved by the board {date} · {amount} · its commitment entry was rejected, so it isn't counted.",
    'foundation.grants.history': 'History',
    'foundation.grants.hideHistory': 'Hide history',
    'foundation.grants.historyOf': 'History, {grantee}',
    'foundation.grants.hideHistoryOf': 'Hide history, {grantee}',
    'foundation.grants.none':
      'No grants recorded yet. When the board approves a grant, ask your agent to record it; the commitment entry comes to you to approve.',
    'foundation.grants.noneViewer': 'No grants recorded yet.',
    'foundation.entry.kind.commitment': 'Commitment',
    'foundation.entry.kind.payment': 'Payment',
    'foundation.entry.kind.reduction': 'Reduction',
    'foundation.entry.state.posted': 'posted',
    'foundation.entry.state.waiting': 'waiting for approval',
    'foundation.entry.state.cancelled': 'cancelled, not counted',
    'foundation.entry.state.recorded':
      'recorded with no entry (nothing was booked as payable)',
    'foundation.figures.otherAssetsHint.one':
      '{accounts} has a balance. Your preparer decides how much of it counts toward the minimum and how much is used for charitable work. Record their figure, or 0.',
    'foundation.figures.otherAssetsHint.other':
      '{accounts} have balances. Your preparer decides how much of them counts toward the minimum and how much is used for charitable work. Record their figure, or 0.',
    'foundation.figures.debtHint.one':
      "{accounts} has a balance, so the debt taken on to buy investments isn't known. Record your preparer's figure, or 0 if none of it was for investments.",
    'foundation.figures.debtHint.other':
      "{accounts} have balances, so the debt taken on to buy investments isn't known. Record your preparer's figure, or 0 if none of it was for investments.",
    'foundation.values.valued.one':
      '{month}: every investment account has a value ({count} account, {total}).',
    'foundation.values.valued.other':
      '{month}: every investment account has a value ({count} accounts, {total}).',
    'foundation.values.missingOne':
      '{month}: no value recorded for {accounts}, which held investments that month.',
    'foundation.values.missingMany':
      '{month}: no value recorded for {accounts}, which each held investments that month.',
    'foundation.values.noBalance.one':
      '{accounts} had no balance in the books that month, so it needs none.',
    'foundation.values.noBalance.other':
      '{accounts} had no balance in the books that month, so they need none.',
    'foundation.values.saved.one': 'Recorded for {date}: {count} value.',
    'foundation.values.saved.other': 'Recorded for {date}: {count} values.',
    'foundation.grants.headline.one':
      '{count} grant: {approved} approved, {paid} paid, {left} left to pay.',
    'foundation.grants.headline.other':
      '{count} grants: {approved} approved, {paid} paid, {left} left to pay.',
    'foundation.grants.headlineReduced.one':
      '{count} grant: {approved} approved, {paid} paid, {reduced} reduced, {left} left to pay.',
    'foundation.grants.headlineReduced.other':
      '{count} grants: {approved} approved, {paid} paid, {reduced} reduced, {left} left to pay.',
    'foundation.grants.awaitingMore.one':
      "; {count} more is waiting for its commitment entry to be approved, so it isn't counted yet.",
    'foundation.grants.awaitingMore.other':
      "; {count} more are waiting for their commitment entries to be approved, so they aren't counted yet.",
    // PRODUCTUX-3 S2-1, S3-4, S4-1: rejected commitments, "Change this figure", the tax clause.
    'foundation.grants.rejectedMore.one':
      "; {count} more isn't counted: its commitment entry was rejected",
    'foundation.grants.rejectedMore.other':
      "; {count} more aren't counted: their commitment entries were rejected",
    'foundation.grants.onlyRejected.one':
      "{count} grant isn't counted: its commitment entry was rejected.",
    'foundation.grants.onlyRejected.other':
      "{count} grants aren't counted: their commitment entries were rejected.",
    'foundation.entry.state.rejected': 'rejected',
    'foundation.figures.change': 'Change this figure',
    'foundation.dist.taxClause': '; less the excise tax, {tax}',
    'foundation.grants.onlyAwaiting.one':
      "{count} grant is waiting for its commitment entry to be approved, so it isn't counted yet.",
    'foundation.grants.onlyAwaiting.other':
      "{count} grants are waiting for their commitment entries to be approved, so they aren't counted yet.",
    // task k113 (issue 113 C7): a cooperative's owner pages.
    'coop.check.title':
      'Cooperative checks (preview)',
    'coop.check.intro':
      'Checked when this was asked for. They don’t stop the approval and aren’t part of what you sign: read them before you decide.',
    'coop.check.status.listed':
      'Check this',
    'coop.check.status.clear':
      'Clear',
    'coop.check.status.notChecked':
      'Not checked',
    'coop.check.rule':
      'Law on Cooperatives 2023, Art. {articles}',
    'coop.check.name.memberCap':
      'Share of capital: {party}',
    'coop.check.name.associatesCap':
      'Associate members’ share of capital',
    'coop.check.name.foreignCap':
      'Members with foreign investment',
    'coop.check.name.art90':
      'Capital returned',
    'coop.check.name.transferRule':
      'Capital transferred between members',
    'coop.check.name.indivisibleDisposal':
      'Indivisible asset {asset}',
    'coop.kindIn.cooperative':
      'a cooperative',
    'coop.kindIn.union':
      'a union of cooperatives',
    'coop.check.memberCap.above':
      '{party} would hold {percent} of the capital contributed, above the {limit} one member may hold in {kind}.',
    'coop.check.memberCap.within':
      '{party} would hold {percent} of the capital contributed. One member may hold at most {limit}.',
    'coop.check.associatesCap.above':
      'Associate members with capital would hold {percent} together, above the {limit} they may hold together.',
    'coop.check.associatesCap.within':
      'Associate members with capital would hold {percent} together. Together they may hold at most {limit}.',
    'coop.check.capEnding':
      'The charter capital also counts capital committed and not yet paid, which Pacioli doesn’t know: check the share against it before approving.',
    'coop.check.foreignCap':
      'Members with foreign investment may hold at most {limit} together. Pacioli doesn’t record which members have foreign investment, so this isn’t checked. If any member has foreign investment, ask your accountant to check this.',
    'coop.check.art90.lead':
      'Approve it only once the member has met their financial obligations to the cooperative.',
    'coop.check.art90.owes':
      'On {date}, {party} still owes the cooperative {amount} in unpaid invoices and other open items.',
    'coop.check.art90.owed':
      'On {date}, the cooperative owes {party} {amount}.',
    'coop.check.art90.nothing':
      'On {date}, nothing is open between {party} and the cooperative on its receivable and payable accounts.',
    'coop.check.art90.only':
      'Pacioli sees only those accounts, so ask your accountant about any other obligation, such as a loan.',
    'coop.check.transferRule':
      'From {from} to {to}: approve it only if the charter allows members to transfer capital to each other. Pacioli found no rule in the Law on Cooperatives 2023 on transferring capital from one member to another, so ask your accountant how to treat it.',
    'coop.check.indivisibleDisposal':
      'Selling or liquidating an indivisible asset needs the General Meeting’s approval (Art. 88): approve this only if the General Meeting has. The proceeds go to the indivisible fund (Art. 84).',
    'coop.check.indivisibleDisposal.notInFund':
      'This draft puts them in {account}, not in the fund.',
    'coop.check.serverWords':
      'In Pacioli’s English words:',
    'field.memberTransaction':
      'Business with',
    'coop.business.internal':
      'a member (internal)',
    'coop.business.external':
      'others (external)',
    'mb.notMembers':
      'Counted with others, though marked With members, because they weren’t official members on the invoices’ dates: {parties}. The Income distribution page lists the invoices.',
    'nav.memberBusiness':
      'Business with members',
    'mb.title':
      'Business with members',
    'mb.preview':
      'A preview until a Vietnamese accountant has reviewed it. From posted sales and purchase invoices, by their mark, before tax, in {currency}.',
    'mb.ratio':
      '{percent} of revenue was with members',
    'mb.noRevenue':
      'No revenue in this period, so no share of business with members yet.',
    'mb.ratioCosts':
      '{percent} of costs was with members',
    'mb.noCosts':
      'No costs in this period, so no share of business with members yet.',
    'mb.min':
      'The charter’s lowest: {percent}.',
    'mb.noMin':
      'The charter sets no lowest share.',
    'mb.below':
      'Below the charter’s lowest share of business with members ({min}). This is listed, not refused: tell your accountant.',
    'mb.col.side':
      'Invoices',
    'mb.col.internal':
      'With members',
    'mb.col.external':
      'With others',
    'mb.col.unmarked':
      'Of which not marked',
    'mb.col.total':
      'Total',
    'mb.revenue':
      'Sales (revenue)',
    'mb.costs':
      'Purchases (costs)',
    'mb.unmarkedTitle':
      'Counted as business with others because they carry no mark',
    'mb.unmarkedWhy':
      'Invoices from before the mark count as business with others, as the law has it when the two aren’t kept apart (Law on Cooperatives 2023, Art. 85).',
    'assets.indivisible':
      'Indivisible',
    'assets.cameFrom':
      'Came from: {source}',
    'assets.book.title':
      'Indivisible assets and the indivisible fund on {date} (preview)',
    'assets.book.cameFrom':
      'Came from',
    'assets.book.assets':
      'Assets',
    'assets.book.cost':
      'Cost',
    'assets.book.bookValue':
      'Book value',
    'assets.book.total':
      'All indivisible assets',
    'assets.book.none':
      'No indivisible assets yet. Ask your agent to mark an asset Indivisible.',
    'assets.book.noSource':
      '“Came from” not filled in',
    'assets.book.noSourceHelp':
      'Ask your agent to fill in “Came from” on each asset.',
    'assets.book.funds':
      'Indivisible funds',
    'assets.book.fund':
      'Fund',
    'assets.book.balance':
      'Balance',
    'assets.book.noFunds':
      'The charter marks no fund indivisible.',
    'assets.book.footer':
      'Never divided among members while the cooperative operates (Law on Cooperatives 2023, Art. 87).',
    'coop.source.stateLand':
      'Land the State allocated free of land-use fees',
    'coop.source.indivisibleFund':
      'Bought or built with the indivisible fund',
    'coop.source.stateSupport':
      'State support',
    'coop.source.gift':
      'A gift',
    'coop.source.communityWorks':
      'Works handed over to the cooperative',
    'coop.source.charter':
      'Made indivisible by the charter',
    'coop.preview':
      'Pacioli keeps a cooperative’s members, their capital, business with members, its indivisible assets and the year’s income distribution. Circular 71/2024’s own statements come later. Until a Vietnamese accountant has reviewed it, every figure is a preview.',
    'coop.charter.title':
      'The charter’s rules',
    'coop.charter.what':
      'Each change takes effect from its date and is recorded with who decided it.',
    'coop.charter.none':
      'No charter recorded yet. Record its rules so that Pacioli can check the funds and the income distribution.',
    'coop.charter.inForce':
      'In force since {date}: {kind}',
    'coop.kind.cooperative':
      'Cooperative',
    'coop.kind.union':
      'Union of cooperatives',
    'coop.charter.kind':
      'Kind',
    'coop.charter.funds':
      'Funds',
    'coop.charter.fundName':
      'Name',
    'coop.charter.fromMembers':
      'Share of income from members',
    'coop.charter.fromOthers':
      'Share of income from others',
    'coop.charter.indivisible':
      'Indivisible',
    'coop.charter.indivisibleHelp':
      'Never divided among members',
    'coop.charter.account':
      'Account',
    'coop.charter.yes':
      'Yes',
    'coop.charter.no':
      'No',
    'coop.charter.noFunds':
      'No funds named.',
    'coop.charter.useShare':
      'Share paid out by use',
    'coop.charter.useShareHelp':
      'Of income from members left after the funds, the share paid out by each member’s use of the cooperative’s products and services. At least 51%; the rest is paid by capital.',
    'coop.charter.externalBasis':
      'Income from others is paid out',
    'coop.charter.basis.capital':
      'by capital',
    'coop.charter.basis.use':
      'by use',
    'coop.charter.useMeasure':
      'Use is measured by',
    'coop.charter.measure.sales':
      'Sales to members',
    'coop.charter.measure.purchases':
      'Purchases from members',
    'coop.charter.minInternal':
      'Lowest share of business with members',
    'coop.charter.minInternalHelp':
      'The charter’s lowest share of the year’s business that must be with members. Leave it empty for none.',
    'coop.charter.minNone':
      'None set',
    'coop.charter.decidedBy':
      'Decided by {who}',
    'coop.charter.changes':
      'Changes',
    'coop.charter.changeFrom':
      'From {date}',
    'coop.charter.record':
      'Record the charter’s rules',
    'coop.charter.recordChange':
      'Record a change to the rules',
    'coop.charter.from':
      'Takes effect from',
    'coop.charter.fromHelp':
      'The whole set of rules applies from this day. One change per day.',
    'coop.charter.addFund':
      'Add a fund',
    'coop.charter.removeFund':
      'Remove',
    'coop.charter.removeFundOne':
      'Remove the fund {name}',
    'coop.charter.fundMissing':
      'Give the fund a name.',
    'coop.charter.fundTwice':
      'The fund {name} is named twice: give each fund once.',
    'coop.charter.percentBad':
      'A percentage from 0 to 100, with at most two decimals (such as 5 or 12.5).',
    'coop.charter.dateMissing':
      'Choose the day the rules take effect from.',
    'coop.charter.save':
      'Save the rules',
    'coop.charter.saved':
      'The charter’s rules from {date} are recorded (action {id}).',
    'coop.charter.withdraw':
      'Withdraw this change',
    'coop.charter.withdrawWhat':
      'The rules from the change before it apply again. The change stays in the history, marked withdrawn.',
    'coop.charter.withdrawn':
      'The change from {date} was withdrawn (action {id}).',
    'coop.withdrawSend':
      'Withdraw',
    'coop.keep':
      'Keep it',
    'coop.members.title':
      'Members',
    'coop.members.what':
      'Admitting a member is the cooperative’s decision: only you record it here, with who decided and why. Capital comes from posted entries on the members’ capital account.',
    'coop.members.none':
      'No members yet. Admitting the first one adds the account for members’ capital.',
    'coop.members.member':
      'Member',
    'coop.members.kind':
      'Kind',
    'coop.members.since':
      'Since',
    'coop.members.capital':
      'Capital',
    'coop.members.share':
      'Share',
    'coop.members.actions':
      'Actions',
    'coop.members.total':
      'Capital contributed on {date}: {amount}',
    'coop.members.left':
      'Members who left',
    'coop.members.leftLine':
      '{party}: left on {date}',
    'coop.members.leftHolds':
      '{party}: left on {date}, still holds {amount} of members’ capital',
    'coop.memberKind.official':
      'Official member',
    'coop.memberKind.associateCapital':
      'Associate member with capital',
    'coop.memberKind.associate':
      'Associate member without capital',
    'coop.members.changes':
      'Changes',
    'coop.members.change.kind':
      '{party}: {kind} from {date}',
    'coop.members.change.left':
      '{party}: left on {date}',
    'coop.members.decidedBy':
      'decided by {who}',
    'coop.members.admit':
      'Admit a member',
    'coop.members.changeKind':
      'Change kind',
    'coop.members.changeKindOf':
      'Change {party}’s kind',
    'coop.members.leave':
      'Record leaving',
    'coop.members.leaveOf':
      'Record {party} leaving',
    'coop.members.partyMissing':
      'Give the member’s name, as a party in the books.',
    'coop.members.lastDay':
      'Last day as a member',
    'coop.members.lastDayHelp':
      'Their capital is settled on that day; from the next day they’re no longer a member.',
    'coop.members.dateMissing':
      'Choose the day.',
    'coop.members.afterLatest':
      'Choose a day after {date}, {party}’s latest change. To correct that change, withdraw it first.',
    'coop.members.save':
      'Save',
    'coop.members.saved.admit':
      '{party} is admitted from {date}: {kind} (action {id}).',
    'coop.members.saved.change':
      '{party} from {date}: {kind} (action {id}).',
    'coop.members.saved.leave':
      '{party}’s leaving on {date} is recorded (action {id}).',
    'coop.members.withdraw':
      'Withdraw',
    'coop.members.withdrawWhat':
      'The member’s change before it applies again. The change stays in the history, marked withdrawn.',
    'coop.members.withdrawn':
      '{party}’s change from {date} was withdrawn (action {id}).',
    'coop.members.account':
      'Members’ capital is on {account}.',
    'setup.coopNote':
      'A preview. Pacioli keeps a cooperative’s books on Circular 133’s accounts, with the rules of the Law on Cooperatives 2023 read so far: the charter, members and their capital, business with members, and indivisible assets. Circular 71/2024’s own accounts and statements aren’t in Pacioli yet. After setup, record the charter in Settings and admit the members under Lists, Members.',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.card.title':
      'Cooperative (preview)',
    'coop.card.members':
      'Members: {count} · capital contributed: {amount}',
    'coop.card.noMembers':
      'No members yet: admit them on the Members page.',
    'nav.coopMembers':
      'Members',
    'coop.members.viewerWhat':
      'The members as the owner recorded them. Capital comes from posted entries on the members’ capital account.',
    'coop.members.filter':
      'Find a member',
    'coop.members.noMatch':
      'No member’s name has “{text}”.',
    'coop.members.totalOn':
      'Capital contributed on {date}',
    'coop.members.showAll':
      'Show all changes ({count})',
    'coop.members.showLatest':
      'Show the latest {count} only',
    'coop.members.charterLink':
      'Charter in Settings',
    'coop.check.status.above':
      'Above',
    'coop.check.status.within':
      'Within',
    'coop.check.withinFold':
      'Within the limits: {count}',
    'mb.unmarkedShowAll':
      'Show all ({count})',
    'mb.unmarkedAct':
      'A posted invoice can’t take the mark, so these stay counted with others. If one of them was with a member, ask the agent to correct it with a credit note and a new invoice, which takes the mark.',
    'nav.incomeDistribution':
      'Income distribution',
    'dist.title':
      'Income distribution',
    'dist.preview':
      'A preview until a Vietnamese accountant has reviewed it.',
    'dist.check.title':
      'Have your accountant check this split first',
    'dist.check.fact':
      'Pacioli splits the year’s income by what each amount was for. Only costs directly related to business with members come off the income from members (Decree 113/2024, Art. 20; from 1 February 2027, Decree 440/2026, Art. 24). Your accountant must still check the split before members are paid or it goes to the tax office. The rules leave these points open, and the answers can change the amounts for the funds and for each member:',
    'dist.check.point.management':
      'Management costs: may they also be shared between members and others when income is distributed, and on what basis? Pacioli uses the basis you stated.',
    'dist.check.point.produce':
      'Members’ produce that the cooperative buys and resells: is that income from members or from others? Pacioli counts it as from others, unless you marked it as with members.',
    'dist.check.point.loss':
      'A loss on business with members or with others: does the income from the other side bear it? Pacioli takes it off that income, so no more than the year’s income is paid out.',
    'dist.check.point.tax':
      'Income tax: how much belongs to members’ income, to others’ and to the indivisible fund’s? Pacioli uses the amounts you stated.',
    'dist.check.point.exempt':
      'Income that forms the indivisible fund is exempt from income tax (Decree 320/2025, Art. 4). How much is exempt this year? Pacioli doesn’t work it out, so ask whether the tax in your books allows for it.',
    'dist.check.factNotSeparable':
      'You stated that this year’s income can’t be separated, so everything except the indivisible fund’s own income counts as from others (Law 17/2023, Art. 85). Your accountant must still check this before members are paid or it goes to the tax office. The rules leave these points open:',
    'dist.check.postedOldSplit':
      '{entry} was split the way Pacioli did it before, so its amounts differ from the figures here; it stays as posted, Pacioli proposes no correcting entry, and your accountant decides what to do, above all if members were already paid or the split went to the tax office.',
    'dist.check.page':
      'Don’t approve the distribution, or give this split to the tax office, before your accountant has checked it.',
    'dist.check.approval':
      'Don’t approve this, or give the split to the tax office, before your accountant has checked it. If the split is wrong, reject this request, correct the sides, the basis or the tax on the Income distribution page, and ask your agent to draft it again. If Pacioli still can’t give your accountant’s split, ask your agent to draft your accountant’s amounts as an ordinary journal entry. The General Meeting of members must have passed the amounts you post.',
    'dist.check.batch':
      'Don’t approve this batch, or give the split to the tax office, before your accountant has checked {entry}. If its split is wrong, reject the batch and ask your agent to request the other documents again without it. Correct the sides, the basis or the tax on the Income distribution page, and ask your agent to draft the distribution again. If Pacioli still can’t give your accountant’s split, ask your agent to draft your accountant’s amounts as an ordinary journal entry. The General Meeting of members must have passed the amounts you post.',
    'dist.check.approved':
      'It’s approved but not posted yet. Ask your agent not to post it, alone or with its batch, and don’t give the split to the tax office, before your accountant has checked it. If the split is wrong, correct the sides, the basis or the tax on the Income distribution page. Once the amounts change, Pacioli refuses to post this one, and your agent can then discard it and draft it again. If Pacioli still can’t give your accountant’s split, leave this one unposted and ask your agent to draft your accountant’s amounts as an ordinary journal entry. The General Meeting of members must have passed the amounts you post.',
    'dist.check.posted':
      '{entry} is already posted. Have your accountant check its split before members are paid from it or the split goes to the tax office.',
    'dist.check.own':
      'If your accountant’s amounts are already posted as an ordinary journal entry, this year is done. Say which entry it was, so that Pacioli doesn’t draft or post another and credit members twice.',
    'dist.check.done':
      'If your accountant’s amounts for {year} are already posted as an ordinary journal entry, that year is done. Don’t approve or post this one: members would be credited twice. On the Income distribution page, name that entry, and Pacioli refuses this one.',
    'dist.year':
      'Fiscal year',
    'dist.yearOption':
      '{year} ({from} – {to})',
    'dist.inProgress':
      '{year} hasn’t ended yet, so these figures can still change.',
    'dist.entries':
      'The year’s distribution entry',
    'dist.entry.none':
      'Not drafted yet. The agent drafts it as one journal entry, and it posts only after approval.',
    'dist.entry.current':
      'Draft {entry}, dated {date}, matches the figures below.',
    'dist.entry.posted':
      'Posted as {entry}, dated {date}.',
    'dist.entry.postedMoved':
      'Posted as {entry}, dated {date}. The books have changed since: {fact}. The posted entry stays as it is.',
    'dist.entry.stale':
      'Draft {entry}, dated {date}, no longer matches the books: {fact}. Posting it would be refused.',
    'dist.entry.stalePosted':
      'Draft {entry} can’t post: {year}’s distribution is already posted ({entries}).',
    'dist.entry.staleRefused':
      'Draft {entry} can’t post: {reason}',
    'dist.entry.approval':
      'Approval {id}',
    'dist.entry.noApproval':
      'No approval asked for yet.',
    'dist.wayOut.RejectAgain':
      'Reject its approval; the agent drafts it again.',
    'dist.wayOut.RejectReplaced':
      'Reject its approval; the draft above takes its place.',
    'dist.wayOut.RejectOnly':
      'Reject its approval; the agent discards it.',
    'dist.wayOut.DiscardAgain':
      'The agent discards it and drafts it again.',
    'dist.wayOut.DiscardReplaced':
      'The agent discards it; the draft above takes its place.',
    'dist.wayOut.DiscardOnly':
      'The agent discards it.',
    'dist.wayOut.ApprovedAgain':
      'To clear it, the agent tries to post it, Pacioli refuses, and the agent then discards it and drafts it again.',
    'dist.wayOut.ApprovedReplaced':
      'To clear it, the agent tries to post it, Pacioli refuses, and the agent then discards it; the entry above takes its place.',
    'dist.wayOut.ApprovedOnly':
      'To clear it, the agent tries to post it, Pacioli refuses, and the agent then discards it.',
    'dist.fact.income':
      'the year’s income after tax is now {now}, not {was}',
    'dist.fact.share':
      '{name}’s share is now {now}, not {was}',
    'dist.fact.rows':
      'it has rows that aren’t the distribution’s ({accounts})',
    'dist.refusal.loss':
      '{year} ends in a loss of {amount}, so there is nothing to distribute. The loss is carried forward (Law on Cooperatives 2023, Art. 89).',
    'dist.refusal.nothing':
      '{year} ends with no income after tax, so there is nothing to distribute.',
    'dist.refusal.noCharter':
      'No charter is recorded by {date}, the last day of {year}, so its funds and shares aren’t known.',
    'dist.refusal.noBasis':
      'In {year}, no member used the cooperative’s services through invoices marked With members or held capital, so there is no one to distribute to.',
    'dist.refusal.charterLink':
      'Record the charter’s rules in Settings',
    'dist.heading':
      '{year}’s income after tax: {amount}',
    'dist.split':
      'From members {members} · from others {others}',
    'dist.splitFund':
      'From members {members} · from others {others} · the indivisible fund’s own {fund}',
    'dist.basis':
      'Before income tax: members {members}, others {others}, the indivisible fund {fund}. Income tax: {tax}. Management and other shared costs of {shared} are already taken off.',
    'dist.refusal.notKnown':
      'The income of {year} can’t be split yet: Pacioli doesn’t know for every amount whether it is from members, from others or the indivisible fund’s. The owner says so with their accountant.',
    // Issue 265 step 5: what the owner still has to say, and has said.
    'dist.q.title':
      '{year}’s income can’t be split yet',
    'dist.q.count':
      'Still to answer: {count}. Ask your accountant before you answer.',
    'dist.q.ownerOnly':
      'The owner answers these.',
    'dist.q.record': 'Record',
    'dist.q.choose': 'Choose',
    'dist.q.missing':
      'Fill this in.',
    'dist.q.recorded': 'Recorded.',
    'dist.q.done':
      'Nothing holds up the split any more: {year}’s income is split.',
    'dist.q.doneInterest':
      'One question is still open below, about interest. Answer it before the distribution is drafted.',
    'dist.q.lastReason':
      'Use the last reason: “{reason}”',
    'dist.q.takenBack': 'Taken back.',
    'dist.q.same':
      'Nothing changed: that was already recorded.',
    'dist.q.reaches.posted':
      'It also counts in {year}, whose distribution is already posted ({entry}). That entry stays as it is. Ask your accountant whether it needs a correction, above all if members were already paid.',
    'dist.q.reaches.draft':
      'If {year}’s draft {entry} no longer matches, Pacioli refuses to post it, and this page says, under {year}, how to clear it.',
    'dist.q.closed.posted':
      '{year}’s distribution is already posted ({entry}), so the year’s own answers can’t change. The entry stays as it is. If an answer was wrong, ask your accountant what to do, above all if members were already paid.',
    'dist.q.closed.named':
      'You named {entry} as {year}’s distribution, so the year’s own answers can’t change. If an answer was wrong, ask your accountant what to do. Withdraw the name only if {entry} wasn’t the distribution: otherwise Pacioli could draft another, and members would be credited twice.',
    'dist.q.moved':
      'The year’s figures have changed since you answered on {date}. Check your answer and record it again.',
    'dist.q.costsToo':
      'If this isn’t business with members, its costs aren’t either (Decree 113/2024, Art. 20; from 1 February 2027, Decree 440/2026, Art. 24). Check their marks too.',
    'dist.q.block.agreements':
      'Members’ written agreements ({count})',
    'dist.q.block.lines':
      'What these amounts were for ({count})',
    'dist.q.block.management': 'Management costs',
    'dist.q.block.tax': 'Income tax',
    'dist.q.agreements.why':
      'Business with a member counts as with members only under a written agreement on its date (Law 17/2023, Art. 4). Pacioli has none recorded for these members.',
    'dist.q.agreements.only':
      'Record only an agreement you have in writing, with the dates written in it. If it was signed after business it should cover, ask your accountant first.',
    'dist.q.agreements.business':
      'Documents: {count} · {amount} · from {first} to {last}',
    'dist.q.agreements.by':
      'goes by invoice {name} of {date}',
    'dist.q.agreements.kind':
      'What is in writing with {name}?',
    'dist.q.agreements.kindIn':
      'What is in writing with {name} for {year}?',
    'dist.q.agreements.written':
      'A written agreement',
    'dist.q.agreements.none':
      'Nothing in writing in {year}',
    'dist.q.agreements.noneWhat':
      '{name}’s business in {year} then counts as with others, and not in their use of the cooperative.',
    'dist.q.agreements.began':
      'Agreement began',
    'dist.q.agreements.ended':
      'Agreement ended (empty: still in force)',
    'dist.q.agreements.order':
      'It can’t end before it began.',
    'dist.q.lines.account':
      '{account} · amounts: {count} · {amount}',
    'dist.q.lines.all':
      'The same for all of these',
    'dist.q.lines.what':
      'What was {name} for?',
    'dist.q.lines.returned':
      'Your answer on the original counts for its return {name} too.',
    'dist.q.lines.none':
      'Pacioli can’t take one answer for this amount. Ask your accountant how it should be entered, and your agent to correct it.',
    'dist.q.lines.whole':
      'This answer counts for all of {account} in the year.',
    'dist.q.lines.as':
      'Who are you naming?',
    'dist.q.lines.member': 'The member',
    'dist.q.lines.household':
      'The member whose household it was for',
    'dist.q.lines.shared':
      'Shared as management costs are',
    'dist.q.lines.missing':
      'Answer at least one amount.',
    'dist.q.lines.record':
      'Record these answers ({count})',
    'dist.q.why.mark':
      'This cost needs a purpose: Pacioli can’t tell from the account.',
    'dist.q.why.confirm':
      'This account can hold more than one kind of income or cost. Say what this was.',
    'dist.q.why.nobody':
      'This income is marked for members, but no member is named. Say which member it is from, or choose business with others.',
    'dist.q.why.several':
      'This income is marked for members, but the entry names several parties, and not all of them count as members under an agreement. Ask your agent to have it cancelled and entered again, one entry for each party, or choose business with others.',
    'dist.q.why.sale':
      'Pacioli finds no invoice for these goods, so it can’t tell who bought them.',
    'dist.q.why.loss':
      'An indivisible asset was sold at a loss. The rules Pacioli knows give only a gain to the indivisible fund, and don’t say who bears a loss. Ask your accountant.',
    'dist.q.why.lines':
      'Pacioli can’t match this amount to the document’s lines.',
    'dist.q.why.interest':
      'You said some of the year’s interest is the indivisible fund’s. Say which.',
    'dist.q.share.open':
      'Share this account as management costs are',
    'dist.q.share.what':
      'The circular names only account 642. Share {account} the same way only if your accountant says so. It counts for the whole account in the year, except lines you gave a purpose.',
    'dist.q.management.why':
      'Management costs (account 642, selling costs too): the rules don’t say on what basis to share them, or whether they may be shared when income is distributed. Which part do members bear? Ask your accountant.',
    'dist.q.management.part':
      'The members’ part',
    'dist.q.management.whole':
      'Out of',
    'dist.q.management.revenue':
      'The year’s revenue in the books: {amount}.',
    'dist.q.management.shares':
      'Members bear {members}, others {others}.',
    'dist.q.management.bad':
      'Enter two whole numbers, the first no larger than the second.',
    'dist.q.management.words':
      'The basis in your words, such as “by revenue”',
    'dist.q.tax.why':
      'How much of the year’s income tax belongs to members’ income, to others’ and to the indivisible fund’s? Pacioli doesn’t work this out. Enter 0 where there is none.',
    'dist.q.tax.members': 'Members’ income',
    'dist.q.tax.others': 'Others’ income',
    'dist.q.tax.fund': 'The indivisible fund’s',
    'dist.q.tax.bad': 'Enter an amount.',
    'dist.q.tax.sum':
      'These add up to {sum}, not {tax}.',
    'dist.q.tax.fits':
      'These add up to {tax}, the year’s income tax.',
    'dist.q.notSeparable.open':
      'Can’t separate this year?',
    'dist.q.notSeparable.what':
      'If your books can’t tell members’ income from others’, all of it counts as income from others, except the indivisible fund’s own (Law 17/2023, Art. 85). Income from members becomes 0, and members are paid from the others’ part, as your charter says. The tax office and the State use this separation to decide on tax relief and support, so ask your accountant what you could lose. You still answer income tax, what may be the indivisible fund’s and, if your charter pays by use, the members’ written agreements.',
    'dist.q.notSeparable.record':
      'It can’t be separated',
    'dist.q.interest.ask':
      'Is any of the year’s interest ({amount}) on the indivisible fund’s savings?',
    'dist.q.interest.what':
      'This doesn’t hold up the split. Until you answer, none of it counts as the indivisible fund’s. Answer before the distribution is drafted: after that, this page no longer asks.',
    'dist.q.interest.yes':
      'Yes. Pacioli then asks which lines.',
    'dist.q.interest.no': 'No',
    'dist.a.title':
      'Your answers ({count})',
    'dist.a.whoWhen':
      '{by}, {at}: {reason}',
    'dist.a.who': '{by}: {reason}',
    'dist.a.takeBack': 'Take back',
    'dist.a.takeBackOf':
      'Take back: {answer}',
    'dist.a.takeBackPosted':
      '{year}’s distribution is already posted, so this page won’t ask for this answer again.',
    'dist.a.nothing':
      'Nothing in writing with {name} in {year}',
    'dist.a.agreement':
      'Written agreement with {name} from {began}, still in force',
    'dist.a.agreementTo':
      'Written agreement with {name} from {began} to {ended}',
    'dist.a.mark':
      '{document}, {account}, {amount}: {purpose}',
    'dist.a.markMember':
      '{document}, {account}, {amount}: {purpose} (member: {name})',
    'dist.a.markHousehold':
      '{document}, {account}, {amount}: {purpose} (household of {name})',
    'dist.a.unreadable':
      'Pacioli can’t read this answer for {year}, so it doesn’t count.',
    'dist.a.tax':
      'Income tax: members {members}, others {others}, the indivisible fund {fund}',
    'dist.a.management':
      'Management costs: members bear {a} of {b} ({words})',
    'dist.a.list':
      'Accounts given one side: {accounts}',
    'dist.a.notSeparable':
      '{year}’s income can’t be separated',
    'dist.a.interestYes':
      'Some of the year’s interest is the indivisible fund’s',
    'dist.a.interestNo':
      'None of the year’s interest is the indivisible fund’s',
    'dist.monthEnd.needs':
      '{year}’s income distribution still needs answers: {count}. This doesn’t stop the close.',
    'dist.monthEnd.link': 'Answer them',
    'coop.members.agreement':
      'Written agreement: {agreements}',
    'dist.refusal.splitCorrected':
      'Pacioli’s split between members, others and the indivisible fund was corrected since, and the income of {year} can’t be split yet: not every amount has a side.',
    'dist.refusal.noFund':
      '{year} has income of the indivisible fund, and the charter names no indivisible fund for it to go to.',
    'dist.funds':
      'Funds',
    'dist.col.fund':
      'Fund',
    'dist.col.ownIncome':
      'Its own income',
    'dist.col.fromMembers':
      'From members',
    'dist.col.fromOthers':
      'From others',
    'dist.col.amount':
      'Amount',
    'dist.indivisible':
      'Indivisible',
    'dist.fundsTotal':
      'Funds in all',
    'dist.leftMembers':
      'Income from members left after the funds: {total} less {funds} leaves {left}.',
    'dist.membersSplit':
      '{useShare} of it goes by use ({byUse}) and {capShare} by capital ({byCapital}). Labour contribution isn’t counted.',
    'dist.leftOthers':
      'Income from others left after the funds: {total} less {funds} leaves {left}.',
    'dist.othersByUse':
      'It goes by use, as the charter says.',
    'dist.othersByCapital':
      'It goes by capital, as the charter says.',
    'dist.fb.MEMBERS_NO_INCOME':
      'Business with members made a loss this year, so nothing is paid out as income from members, and income from others bears that loss.',
    'dist.fb.OTHERS_NO_INCOME':
      'Business with others made a loss this year, so nothing is paid out as income from others, and income from members bears that loss. The indivisible fund bears only what members’ income can’t.',
    'dist.fact.split':
      'Pacioli’s split between members, others and the indivisible fund was corrected since',
    'dist.fact.membership':
      'business with {parties} now counts as with others, because they weren’t official members on the invoices’ dates',
    'dist.entry.staleSplit':
      'Draft {entry}, dated {date}, no longer matches the split between members and others: {fact}. Posting it would be refused.',
    'dist.entry.postedSplit':
      'Posted as {entry}, dated {date}. The split between members and others has changed since: {fact}. The posted entry stays as it is.',
    'dist.differs.title':
      'Where the posted entry differs from the figures now',
    'dist.differs.who':
      'Fund or member',
    'dist.differs.was':
      'As posted',
    'dist.differs.now':
      'Now',
    'dist.entry.postedNotKnown':
      'Posted as {entry}, dated {date}. Pacioli can’t say whether it matches the split between members, others and the indivisible fund, because not every amount of {year} has a side yet. The posted entry stays as it is.',
    'dist.approval.staleSplit':
      'This income distribution no longer matches the split between members and others: {fact}. Posting it would be refused, so it can’t be approved.',
    'dist.approval.staleSplitApproved':
      'This income distribution no longer matches the split between members and others: {fact}.',
    'dist.notCounted.party':
      '{party}: {invoices}. In the members register: {membership}.',
    'dist.notCounted.invoice':
      '{name} of {date}, {amount}',
    'dist.notCounted.rest':
      '{count} more, {amount}',
    'dist.notCounted.since':
      '{kind} from {date}',
    'dist.notCounted.left':
      'last day as a member {date}',
    'dist.notCounted.never':
      'not recorded as a member',
    'dist.notCounted.fix':
      'If the register is wrong, for example a joining date that is too late, correct it there.',
    'dist.notCounted.link':
      'Open the members register',
    'dist.named.who':
      'Recorded by {by}: {reason}',
    'dist.named.none':
      'You can name it here once it is posted, dated after the year’s end, and takes the income out of account 421. If it is dated within the year, ask your accountant whether it was only provisional.',
    'dist.named.name':
      'Name the year’s entry',
    'dist.named.entry':
      'Which entry was the year’s distribution?',
    'dist.named.choose':
      'Choose an entry',
    'dist.named.option':
      '{entry} · {date} · {amount} · to {to}',
    'dist.named.optionLate':
      '{entry} · {date} · {amount} · to {to} · more than a year after the year ended',
    'dist.named.several':
      'If it was posted in several entries, choose the one that credits the members.',
    'dist.named.entryMissing':
      'Choose the entry.',
    'dist.named.save':
      'This was the distribution',
    'dist.named.saved':
      'Recorded: {entry} was {year}’s distribution. Pacioli won’t draft or post another for that year.',
    'dist.named.withdraw':
      'Withdraw this',
    'dist.named.withdrawWhat':
      'The entry stays posted, but it no longer counts as {year}’s distribution, so Pacioli can draft one again.',
    'dist.named.withdrawn':
      'Withdrawn: {entry} no longer counts as {year}’s distribution. It stays posted.',
    'dist.check.named':
      '{entry} was the year’s distribution, by your accountant’s amounts. The figures below are Pacioli’s own, and can differ from it. Don’t pay members or file by them.',
    'dist.entry.named':
      '{entry}, dated {date}, was the year’s distribution. It is an ordinary journal entry, not Pacioli’s draft.',
    'coop.refusal.DISTRIBUTION_ENTRY_UNFIT':
      '{entry} can’t be the year’s distribution. It must be a posted journal entry dated after {date} that takes income out of account 421, and not a closing entry.',
    'coop.refusal.DISTRIBUTION_ENTRY_OTHER_YEAR':
      '{entry} is already recorded as {year}’s distribution. Withdraw that first.',
    'coop.refusal.DISTRIBUTION_POSTED':
      'The year’s distribution is already posted ({entries}).',
    'dist.fb.OUTSIDE_AGREEMENT':
      'Business of {amount} before tax is marked With members, but on dates the member’s written agreement doesn’t cover. It counts as business with others (Art. 4).',
    'dist.notInUse':
      'This income counts as from members, but not in their use: Pacioli counts use from invoices. Ask your accountant whether your charter counts it.',
    'dist.outsideAgreement.party':
      '{party}: {invoices}. Written agreement: {agreements}.',
    'dist.outsideAgreement.from':
      'from {began}',
    'dist.outsideAgreement.fromTo':
      'from {began} to {ended}',
    'dist.outsideAgreement.nothing':
      'nothing in writing in {year}',
    'dist.fb.NOT_MEMBER_THAT_DAY':
      'Business of {amount} before tax is marked With members, but the customer or supplier, or the member named for it, wasn’t an official member on its date. It counts as business with others (Art. 4).',
    'dist.fb.NO_MEMBER_SALES':
      'No sales are marked With members this year, so all of the income counts as from others (Art. 85).',
    'dist.fb.NO_USE':
      'No member’s use is recorded this year, so all of it goes by capital ({byCapital}).',
    'dist.fb.NO_CAPITAL':
      'No member held capital this year, so all of it goes by use ({byUse}).',
    'dist.fb.OTHERS_BY_USE':
      'The charter pays it by capital, but no member held capital this year, so it goes by use.',
    'dist.fb.OTHERS_BY_CAPITAL':
      'The charter pays it by use, but no member’s use is recorded this year, so it goes by capital.',
    'dist.fb.UNNAMED_CAPITAL':
      'The members’ capital account has {amount} on rows naming no member; it isn’t in anyone’s capital-days.',
    'dist.members':
      'Members’ shares',
    'dist.col.member':
      'Member',
    'dist.col.byUse':
      'By use',
    'dist.col.byCapital':
      'By capital',
    'dist.col.total':
      'Total',
    'dist.useBasis':
      '{use} use · {percent}',
    'dist.capBasis':
      '{percent} of capital-days',
    'dist.capitalDays':
      'Capital-days are capital held × days held.',
    'dist.rowsTotal':
      'Members shown',
    'dist.allMembers':
      'All members',
    'dist.byCapitalParts':
      '{members} from members’ income, {others} from others’',
    'dist.footer':
      'The funds’ {funds} and the members’ {members} make {total}, the year’s income after tax.',
    'dist.showAll':
      'Show all {count} members',
    'dist.showFirst': 'Show the first {count} only',
    'dist.kindLeft':
      'Left',
    'dist.approval.stale':
      'This income distribution no longer matches the books: {fact}. Posting it would be refused, so it can’t be approved.',
    'dist.approval.stalePosted':
      '{year}’s distribution is already posted ({entries}), so this draft can’t post as well, and can’t be approved.',
    'dist.approval.staleRefused':
      'This draft can’t post, so it can’t be approved: {reason}',
    'dist.approval.wayOutAgain':
      'Reject it; the agent drafts it again.',
    'dist.approval.wayOutDiscard':
      'Reject it; the agent discards it.',
    'dist.approval.wayOutReplaced':
      'Reject it; draft {entry} already matches the books and takes its place.',
    'dist.approval.replacedLink': 'Approval {id}',
    'dist.approval.title':
      'This distribution is out of date.',
    'dist.approval.link':
      'See {year}’s income distribution',
    'block.distributionStale':
      'the income distribution is out of date',
    // task g113 (issue 113 follow-ups; plan team/task/g113/plan.md).
    'dist.entry.approvalState.pending':
      '{approval} is waiting for a decision.',
    'dist.entry.approvalState.approved':
      '{approval} is approved.',
    'dist.entry.approvalState.rejected':
      '{approval} was rejected.',
    'dist.postedMovedNote':
      'The figures below are the books as they are now, not {entry} as posted.',
    'dist.postedMovedAsk':
      'Ask your accountant whether the difference needs an adjusting entry.',
    'dist.approval.wayOutApprovedAgain':
      'It won’t post. To clear it, the agent tries to post it, Pacioli refuses, and the agent then discards it and drafts it again, for your approval.',
    'dist.approval.wayOutApprovedReplaced':
      'It won’t post. To clear it, the agent tries to post it, Pacioli refuses, and the agent then discards it; draft {entry} already matches the books and takes its place.',
    'dist.approval.wayOutApprovedDiscard':
      'It won’t post. To clear it, the agent tries to post it, Pacioli refuses, and the agent then discards it.',
    'dist.monthEndStays':
      'Until then it stays open here, and the period isn’t ready to close.',
    'dist.fact.posted':
      '{year}’s distribution is already posted ({entries})',
    'dist.approval.staleApproved':
      'This income distribution no longer matches the books: {fact}.',
    'dist.approval.stalePostedApproved':
      '{year}’s distribution is already posted ({entries}).',
    'dist.approval.staleRefusedApproved':
      'This draft no longer fits the year: {reason}',
    'coop.refusal.nothingSaved':
      'Nothing was saved.',
    'coop.refusal.NOT_A_COOPERATIVE':
      'This company isn’t a cooperative on {date}, so it has no charter or members on that day. To keep a cooperative’s books, change its organization type to Cooperative in Settings.',
    'coop.refusal.CHARTER_PERCENT_INVALID':
      'A share is a percentage from 0 to 100, with at most two decimals (such as 5 or 12.5).',
    'coop.refusal.CHARTER_FUND_TWICE':
      'The fund {name} is named twice: give each fund once.',
    'coop.refusal.CHARTER_FUNDS_OVER.members':
      'The funds take {percent} of income from members; together they can take at most 100%.',
    'coop.refusal.CHARTER_FUNDS_OVER.others':
      'The funds take {percent} of income from others; together they can take at most 100%.',
    'coop.refusal.CHARTER_INDIVISIBLE_LOW':
      'The indivisible funds take at least {floor} of income from others for {kind} (Law on Cooperatives 2023, Art. 84). {percent} is below that.',
    'coop.refusal.CHARTER_USE_SHARE_LOW':
      'At least {floor} of income from members, after the funds, is paid out by use (Law on Cooperatives 2023, Art. 86). {percent} is below that.',
    'coop.refusal.CHARTER_DATE_TAKEN':
      'The charter already has rules taking effect from {date}. Give a different date.',
    'coop.refusal.CHARTER_DATE_TAKENLatest':
      'The charter already has rules taking effect from {date}. Give a different date, or withdraw that change first.',
    'coop.refusal.CHARTER_NOT_LATEST':
      'Only the latest change can be withdrawn: the rules from {latest} came after the ones from {from}. Withdraw that first.',
    'coop.refusal.CHARTER_CHANGE_UNKNOWN':
      'That change of the charter isn’t in force any more. Reload the page to see the changes as they are now.',
    'coop.refusal.MEMBER_ALREADY':
      '{party} is already a member: {kind} since {date}. To change their kind, use Change kind.',
    'coop.refusal.MEMBER_NOT_ADMITTED.change':
      '{party} isn’t a member, so there’s nothing to change. Admit them first.',
    'coop.refusal.MEMBER_NOT_ADMITTED.leave':
      '{party} isn’t a member, so there’s no leaving to record. Admit them first.',
    'coop.refusal.MEMBER_DATES_ORDER':
      '{party}’s latest change is from {date}; a new one must be later. To correct the latest, withdraw it first.',
    'coop.refusal.MEMBER_CHANGE_NOT_LATEST':
      'Only {party}’s latest change can be withdrawn: the change from {latest} came after the one from {from}. Withdraw that first.',
    'coop.refusal.MEMBER_CHANGE_UNKNOWN':
      'That member change isn’t in force any more. Reload the page to see the changes as they are now.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL':
      'Posted members’ capital rows name {party} {when} ({entries}). {what} would leave them naming someone who didn’t hold capital on their dates. {way}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.on':
      'on {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.fromTo':
      'from {from} to {to}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.more':
      '{entries} and {count} more',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.leave':
      'Recording {date} as their last day',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.change':
      'Changing their kind to associate member without capital from {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.what.withdraw':
      'Withdrawing their change from {date}',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.leave':
      'Give a date on or after {last}, or, if those entries were wrong, ask your agent to reverse them first.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.change':
      'Give a date after {last}, or, if those entries were wrong, ask your agent to reverse them first.',
    'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL.way.withdraw':
      'If that change was wrong, ask your agent to reverse those entries first; then withdraw it, record the right change, and have the entries drafted again.',
    'coop.refusal.ACCOUNT_CLOSED':
      'The account {account} is closed. Open it again in the chart of accounts first.',
    'coop.refusal.CHART_UNKNOWN':
      'A cooperative’s account goes beside TT133’s {leaf}, and this company has no account {leaf}.',
    'assets.book.jump':
      'Indivisible assets and fund',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.members.notCoop':
      'This company isn’t a cooperative, so it keeps no members register.',
    // task k113 (Product/UX PRODUCTUX-1): members page, one card.
    'coop.members.partyHelp':
      'A party in this company, by its name as the lists show it. A new member is added as a party by your agent: ask it to add them (with this exact name), then admit them here.',
    'coop.members.partyUnknown':
      '“{party}” isn’t a party in this company yet. Ask your agent to add them as a party with this exact name, then admit them again. Nothing was saved.',
    'coop.members.rowsTotal':
      'The members above',
    'coop.members.leftHeld':
      'Still held by members who left',
    'coop.members.withdrawOf':
      'Withdraw {party}’s change from {date}',
    // task u104 (issue 104 P6): assessments, delinquent units, late fees.
    'nav.assessments': 'Assessments',
    'nav.delinquent': 'Delinquent units',
    'assess.title': 'Assessment schedules',
    'assess.intro': 'How the association bills its owners, and what has been drafted. Your agent drafts the invoices; you approve them.',
    'assess.introViewer': 'How the association bills its owners, and what has been drafted.',
    'assess.howToAsk': 'To bill a period that’s due, ask your agent: “draft the assessments due”. The invoices come to you for approval as one batch.',
    'assess.none': 'No assessment schedule yet. Ask your agent to set one up: how much per unit (or in all, split by share), how often, the billing day and the days to pay.',
    'assess.noneViewer': 'No assessment schedule yet.',
    'assess.special': 'Special assessment',
    'assess.ended': 'Ended',
    'assess.dueNotDrafted': 'Due and not drafted yet: {periods}',
    'assess.dueSkipped.title': 'Units skipped, still to bill:',
    'assess.dueSkipped.unit': '{unit}: {why}, in {periods}',
    'assess.dueSkipped.next': 'Fix each first (a unit’s owner is recorded on Units and owners), then ask your agent to “draft the assessments due”: it bills these units.',
    'assess.next': 'Next period: {period}',
    'assess.term.amount': 'Amount',
    'assess.term.billed': 'Billed',
    'assess.term.due': 'Due',
    'assess.term.runs': 'Runs',
    'assess.term.item': 'Item',
    'assess.basis.equal.monthly': '{amount} per unit, each month',
    'assess.basis.share.monthly': '{amount} each month, split by each unit’s share',
    'assess.basis.equal.quarterly': '{amount} per unit, each quarter',
    'assess.basis.share.quarterly': '{amount} each quarter, split by each unit’s share',
    'assess.basis.equal.yearly': '{amount} per unit, each year',
    'assess.basis.share.yearly': '{amount} each year, split by each unit’s share',
    'assess.billed.day': 'On day {day} of the month',
    'assess.billed.last': 'On the month’s last day',
    'assess.dueSameDay': 'On the day billed',
    'assess.dueDays.one': '{count} day after billing',
    'assess.dueDays.other': '{count} days after billing',
    'assess.runs.from': 'From {from}',
    'assess.runs.fromUntil': 'From {from} until {until}',
    'assess.drafted.title': 'Periods drafted',
    'assess.drafted.none': 'Nothing drafted yet.',
    'assess.part.posted': '{n} posted',
    'assess.part.waiting': '{n} waiting for approval',
    'assess.part.discarded': '{n} discarded',
    'assess.part.cancelled': '{n} cancelled',
    'assess.part.skipped': '{n} skipped',
    'assess.skip.unit': '{unit}: {why}',
    'assess.skip.whole': 'Nothing drafted: {why}.',
    'assess.skip.code.UNIT_NO_OWNER': 'no unit owner',
    'assess.skip.code.NO_ACTIVE_UNITS': 'no active units',
    'assess.skip.code.SHARE_MISSING': 'a unit has no share',
    'assess.skip.code.SHARES_DONT_ADD_UP': 'the shares don’t add up to 100%',
    'assess.skip.code.PERIOD_LOCKED': 'the period is closed',
    'assess.skip.next': 'Once that’s fixed, ask your agent to draft {period} again.',
    'assess.showAll': 'Show all {count} periods',
    'assess.showLatest': 'Show the latest 12',
    'delinq.title': 'Delinquent units',
    'delinq.intro': 'Units with an assessment or fee past due, from the ledger, oldest debt first. Each unit opens its ledger.',
    'delinq.summary.one': '{count} unit has {overdue} overdue as at {date} ({total} outstanding in all).',
    'delinq.summary.other': '{count} units have {overdue} overdue as at {date} ({total} outstanding in all).',
    'delinq.none': 'No unit has anything overdue as at {date}.',
    'delinq.col.unit': 'Unit',
    'delinq.col.owners': 'Owners',
    'delinq.col.overdue': 'Overdue in all',
    'delinq.col.lastPaid': 'Last paid',
    'delinq.col.lateFees': 'Late fees',
    'delinq.noPayment': 'No payment yet',
    'delinq.totals': 'All listed units',
    'delinq.ruleAgent': 'Your agent drafts late fees by this rule; they come to you for approval.',
    'delinq.noRule': 'No late-fee rule yet: no late fees are drafted.',
    'delinq.setRule': 'Set one in Settings, Association',
    'delinq.changeRule': 'Change it in Settings, Association',
    'lateFee.title': 'Late fees',
    'lateFee.rule.both': 'Late fee: {amount}, or {percent}% of the overdue assessment if more, charged once per assessment {grace}{min}.',
    'lateFee.rule.amount': 'Late fee: {amount}, charged once per assessment {grace}{min}.',
    'lateFee.rule.percent': 'Late fee: {percent}% of the overdue assessment, charged once per assessment {grace}{min}.',
    'lateFee.grace.one': 'unpaid {count} day after its due date',
    'lateFee.grace.other': 'unpaid {count} days after its due date',
    'lateFee.graceNone': 'unpaid after its due date',
    'lateFee.min': ', when at least {minimum} of it is overdue',
    'lateFee.none': 'No late-fee rule: no late fees are drafted.',
    'lateFee.note': 'This is your association’s own rule. Your governing documents and your state’s law may limit late fees; check them before you set it.',
    'lateFee.field.grace': 'Days of grace after the due date',
    'lateFee.field.amount': 'Flat fee',
    'lateFee.field.percent': 'Percent of what’s overdue',
    'lateFee.field.minimum': 'Only when at least this is overdue',
    'lateFee.field.item': 'Item the fee bills',
    'lateFee.help.optional': 'Leave empty for none.',
    'lateFee.help.percent': 'With a flat fee, the larger is charged. Leave empty for none.',
    'lateFee.help.item': 'Items that post to 4200 Late fees and fines.',
    'lateFee.noItem': 'No item posts to 4200 Late fees and fines yet. Ask your agent to add one (for example “Late fee”); then set the rule here.',
    'lateFee.err.fee': 'Give a flat fee, a percent, or both.',
    'lateFee.err.amount': 'An amount such as 25.00.',
    'lateFee.err.percent': 'A percent from 0.0001 to 100, such as 10 or 1.5.',
    'lateFee.err.grace': 'A whole number of days, 0 to 365.',
    'lateFee.err.item': 'Choose the item.',
    'lateFee.save': 'Save the late-fee rule',
    'lateFee.clear': 'Clear the rule',
    'lateFee.done': 'Saved. {rule}',
    'lateFee.cleared': 'The late-fee rule is cleared: no late fees are drafted.',
    'unitLedger.withdrawnBilled.one': '{invoices} still bills {name}, whose ownership was withdrawn: ask your agent for a credit note.',
    'unitLedger.withdrawnBilled.other': '{invoices} still bill {name}, whose ownership was withdrawn: ask your agent for credit notes.',
    'unitLedger.withdrawnBilledFact.one': '{invoices} still bills {name}, whose ownership was withdrawn.',
    'unitLedger.withdrawnBilledFact.other': '{invoices} still bill {name}, whose ownership was withdrawn.',
    "pitReturn.foreignInput": "Payroll figures stay in VND. For each run with tax withheld, give its payroll journal entry so the ledger check can use that entry’s VND rate.",
    "pitReturn.runCol.journalEntry": "Payroll journal entry",
    "pitReturn.runColWhat.journalEntry": "The journal entry for this payroll run; required when tax is withheld on foreign-currency books.",
    "pitReturn.problem.journalEntry": "Give a valid payroll journal entry name.",
    "pitReturn.refused.entryRequired": "Give the payroll journal entry for every run with tax withheld. Each entry supplies its own VND rate.",
    "pitReturn.refused.entryInvalid": "Check {document}: give a live payroll entry for {period} that records tax withheld.",
    "pitReturn.ledgerCurrency": "This comparison is in {currency}. The tax form above stays in VND.",
    "pitReturn.foreignLedgerTotals": "The books withhold {ledger}; the payroll runs converted at their entry rates give {declared}.",
    "pitReturn.entryRate": "— {rate} VND for one {currency}; source: {source}.",
    "pitReturn.lineRate": "The entry’s own line rate",
    "pitReturn.rateChanged": "Previously {rate}; source: {source}.",
    "pitReturn.issue.PIT_RATE_CHANGED": "A recorded VND rate changed. The entries above name the old and current rates; their posted ledger amounts stay unchanged.",
    "pitReturn.problem.entryRequired": "{code} ({month}): give its payroll journal entry.",
    "pitReturn.issue.PIT_PAYROLL_DRAFT": "These entries are drafts: the ledger counts them once they are approved and posted.",
    "vatReturn.issue.fctDeduction": "Contractor VAT in [24] is {declared} VND; the source documents debit 1331 by {booked} VND. Ask your accountant to check the deduction.",
    "vatReturn.issue.fctUndecided": "Contractor details are incomplete for {parties}; their VAT is left out until their terms are set on the Foreign contractors page.",
    "citVnd.units": "Form and choices: VND. Ledger check: {currency}.",
    "citVnd.counts": "{entered} documents as entered in VND; {converted} converted at each document’s rate.",
    "citVnd.sources": "VND rate sources",
    "citVnd.now": "Current rate",
    "citVnd.before": "First recorded rate",
    "citVnd.rateDetails": "Show or hide rate details",
    "citVnd.lineRate": "The VND journal line’s own rate",
    "citVnd.showAll": "Show all {count}",
    "citVnd.exchangeTitle": "Exchange differences left out",
    "citVnd.exchangeHelp": "Generated exchange differences are left out of the VND result and tax until an accountant confirms their treatment.",
    "citVnd.exchangeTotals.one": "{count} line: gains {gains} {currency}; losses {losses} {currency}.",
    "citVnd.exchangeTotals.other": "{count} lines: gains {gains} {currency}; losses {losses} {currency}.",
    "citVnd.exchange.gain": "gain",
    "citVnd.exchange.loss": "loss",
    "citVnd.capOmission": "The cap also leaves out these exchange differences.",
    "citVnd.ledgerTitle": "Ledger check · {account} · {currency}",
    "citVnd.ledger.opening": "Opening balance",
    "citVnd.ledger.setAside": "CIT set aside",
    "citVnd.ledger.fctWithheld": "Contractor CIT withheld",
    "citVnd.ledger.paidInYear": "Own CIT paid in the year",
    "citVnd.ledger.fctPaidInYear": "Contractor CIT paid in the year",
    "citVnd.ledger.closing": "Closing balance",
    "citVnd.ledger.entries": "CIT entries",
    "citVnd.ledger.payments": "Payments",
    "citVnd.ledger.differences": "Other movements to check",
    "citVnd.q1Help": "Enter VND, not the {currency} ledger amount. Q1 set aside: {amount} VND.",
    "citVnd.amountHelp": "Enter whole VND. The estimate and finalised tax stay in VND.",
    "citVnd.priorIncomplete": "The prior-year revenue leaves out generated exchange differences. Ask an accountant to confirm the exemption; no exemption is applied here.",
    // issue 139 (task hh5): an individual landlord's page and type.
    "nav.landlord": "Rent and tax",
    "nav.about.landlord": "Your leases, the year’s rent and the tax on it.",
    "landlord.title": "Rent and tax",
    "landlord.preview": "A preview: Pacioli works out your rent tax from the leases your agent records, and files nothing. Check it with your accountant before you file or pay.",
    "landlord.periodLabel": "Return",
    "landlord.periodOption": "{period} · due {date}",
    "landlord.period.H1": "First half of {year}",
    "landlord.period.H2": "Second half of {year}",
    "landlord.period.year": "Year {year}",
    "landlord.notLandlord": "This page is for an individual landlord. This company is {type}, so it has no lease register here.",
    "landlord.notLandlordOwner": "If you rent out property as an individual, change the organization type to individual landlord in Settings, under Company.",
    "landlord.toSettings": "Open Settings",
    "landlord.empty": "No leases yet",
    "landlord.emptyHelp": "Ask your agent to record your properties and leases. The year’s rent and tax appear here once there is one.",
    "landlord.saved": "Saved: the figures now follow your choice.",
    "landlord.withheld": "Shown again once your figures are read: they follow the choice you just saved.",
    "landlord.unchanged": "Nothing changed: that is already your choice.",
    "landlord.taxTitle": "{period}: 01/BĐS (preview)",
    "landlord.yearRent": "Rent for {year} from all your leases: {amount}",
    "landlord.status.over": "Over 1 billion: taxed",
    "landlord.status.under": "1 billion or less: no tax",
    "landlord.threshold": "The year’s rent against 1 billion đồng",
    "landlord.limit": "{percent}% of the {amount} a year below which rent isn’t taxed (Decree 68/2026, with Decree 141/2026’s 1 billion).",
    "landlord.vat": "VAT",
    "landlord.pit": "PIT",
    "landlord.payBy": "file and pay by {date}",
    "landlord.ownerChooses": "Only the owner chooses these, on this page.",
    "landlord.choose": "Choose the filing and allowance",
    "landlord.change": "Change the filing and allowance",
    "landlord.linesCaption": "Part A of 01/BĐS, box by box",
    "landlord.line.10": "Rent on the leases you file for",
    "landlord.line.11": "Allowance deducted (of the 1 billion)",
    "landlord.line.12": "VAT due: 5% of [10]",
    "landlord.line.13": "PIT on rent: 5% of [10] less [11]",
    "landlord.line.14": "Penalties and compensation received",
    "landlord.line.15": "PIT on them: 5% of [14]",
    "landlord.line.16": "PIT due: [13] + [15]",
    "landlord.line.17": "PIT exempt",
    "landlord.line.18": "PIT to pay: [16] − [17]",
    "landlord.line.19": "Total to pay: [12] + [18]",
    "landlord.paymentsTitle": "Part B: where to pay, by property location",
    "landlord.col.place": "Location",
    "landlord.col.due": "Due",
    "landlord.formTitle": "Your choices for {year}",
    "landlord.filing": "How often you file",
    "landlord.filingTwice": "Twice a year: by {first} for the first half, by {second} for the second",
    "landlord.filingOnce": "Once a year: by {date}",
    "landlord.filingNeeded": "Choose once or twice a year.",
    "landlord.allowance": "Which leases take the 1 billion allowance",
    "landlord.allowanceHelp": "All rent is taxed at 5%, so this changes where the tax is paid, not how much. Leave all empty for Pacioli’s spread.",
    "landlord.allowanceTenant": "{address}, filed by {tenant}: {amount}, as its contract states",
    "landlord.allowanceRent": "Rent this year: {amount}",
    "landlord.placed": "Placed {placed} of {limit}, the contracts’ amounts included",
    "landlord.suggest": "Pacioli’s suggestion",
    "landlord.overLimit": "The amounts add up to more than {limit}. Lower one before saving.",
    "landlord.amountBad": "Amounts are whole đồng, such as 300,000,000.",
    "landlord.save": "Save my choices",
    "landlord.cancel": "Cancel",
    "landlord.bkTitle": "{period}: 01/BK-BĐS, lease by lease",
    "landlord.bkNone": "No lease of yours is on the appendix for this period: your tenants file for all of them.",
    "landlord.bk.lease": "Lease [03]–[08]",
    "landlord.bk.09": "Rent",
    "landlord.bk.10": "Allowance deducted",
    "landlord.bk.11": "Penalties, compensation",
    "landlord.bk.12": "VAT",
    "landlord.bk.13": "PIT",
    "landlord.bk.contractValue": "contract value {amount}",
    "landlord.bk.total": "Total",
    "landlord.bk.20": "PIT exempt",
    "landlord.bk.21": "VAT to pay",
    "landlord.bk.22": "PIT to pay",
    "landlord.tenantTitle": "{period}: leases your tenant files for",
    "landlord.tenant.lease": "Lease",
    "landlord.tenant.rent": "Rent this period",
    "landlord.tenant.allowance": "Deducted by the contract",
    "landlord.tenant.vat": "VAT the tenant pays (year)",
    "landlord.tenant.pit": "PIT the tenant pays (year)",
    "landlord.reg.title": "Leases and properties",
    "landlord.reg.agent": "Your agent adds and changes leases and properties; the figures above come from them.",
    "landlord.reg.leases": "Leases",
    "landlord.reg.lease": "Property and tenant",
    "landlord.reg.term": "Term",
    "landlord.reg.rent": "Rent",
    "landlord.reg.files": "Who files",
    "landlord.reg.deposit": "Deposit held",
    "landlord.reg.rentMonthly": "{amount} a month",
    "landlord.reg.rentEvery": "{amount} every {months} months",
    "landlord.reg.rentAhead": "{amount} paid ahead for {months} months",
    "landlord.reg.tenantFiles": "Your tenant",
    "landlord.reg.youFile": "You",
    "landlord.reg.kind.organization": "organization",
    "landlord.reg.kind.individual": "individual",
    "landlord.reg.properties": "Properties",
    "landlord.reg.property": "Property",
    "landlord.reg.typeCol": "Kind",
    "landlord.reg.share": "Your share",
    "landlord.reg.prop.house": "House",
    "landlord.reg.prop.apartment": "Apartment",
    "landlord.reg.prop.shortTerm": "Short stays",
    "landlord.reg.prop.commercial": "Shop, office or warehouse",
    "landlord.reg.prop.land": "Land",
    "landlord.reg.prop.otherKind": "Other",
    "orgType.landlord": "Individual landlord (rents out real estate)",
    "orgType.brings.landlord": "A lease register instead of enterprise books: your properties and leases, the year’s rent against 1 billion đồng, and the VAT and PIT on it as 01/BĐS with 01/BK-BĐS, on the Rent and tax page. A preview: Pacioli files nothing.",
    "forms.otherType.landlord": "{form} is a Circular 133/2016 form for an enterprise. An individual landlord is not one: its rent and tax are on its own page.",
    "forms.hiddenChart.landlord": "An individual landlord is not an enterprise, so no statutory form here is its own. Its rent, 01/BĐS and 01/BK-BĐS are on the Rent and tax page.",
    "forms.landlordLink": "Open Rent and tax",
    "cit.hiddenChart.landlord": "An individual landlord doesn’t file corporate income tax: it isn’t an enterprise. The PIT on its rent is on the Rent and tax page.",
    "vatReturn.notTheirs.landlord": "An individual landlord doesn’t file 01/GTGT: the VAT on rent is declared on 01/BĐS, on the Rent and tax page. This page reads 01/GTGT, the deduction method’s return.",
    "books.intro.landlord": "An individual landlord keeps a lease register, not enterprise books: Circular 133’s books are not listed. Its rent and tax are on the Rent and tax page. A preview: Pacioli never files.",
    "books.notOwn.landlord": "{book} is a Circular 133/2016 book for an enterprise. An individual landlord is not one: its leases are on the Rent and tax page.",
    // issue 128 (task fc1): the owner's foreign contractor choices.
    // issue 111 (task vn11): the Related parties page.
    'nav.vndRates': 'VND rates',
    'nav.about.vndRates':
      'The đồng rate of each document, for returns in VND when your books are in another currency.',
    'rates.title': 'VND rates',
    'rates.intro':
      'Your books are in {currency}, and Vietnamese returns are in VND. Each document in another currency needs its đồng rate.',
    'rates.preview':
      'A preview: an accountant in Vietnam must confirm the rates before you file. Nothing posted in your books changes.',
    'rates.notHere':
      'This page is for a company in Vietnam that keeps its books in another currency.',
    'rates.tab.missing': 'Missing ({count})',
    'rates.tab.recorded': 'Recorded ({count})',
    'rates.none': 'Every document from {from} to {to} has its rate.',
    'rates.lost.one': '{page} needs {count} document this page couldn’t find: {documents}. It may have been cancelled since. Open {page} again. If it still names the document, ask your agent to record its rate.',
    'rates.lost.other': '{page} needs {count} documents this page couldn’t find: {documents}. They may have been cancelled since. Open {page} again. If it still names them, ask your agent to record their rates.',
    'rates.noneNamed': 'Every document the return needs has its rate.',
    'rates.noneRecorded': 'No rates recorded for documents from {from} to {to} yet.',
    'rates.ownerOnly': 'The owner, or the owner’s agent, records the rates.',
    'rates.chooseFirst': 'Choose which rate to use above, then type each day’s rate.',
    'rates.method': 'Which rate',
    'rates.which.single':
      'One rate for both: the average of your bank’s transfer buying and selling rates',
    'rates.which.split':
      'Buying rate for money in, selling rate for money out. Each should be within 1% of the average',
    'rates.which.law':
      'Circular 133 (Article 52) and Circular 99 (account 413) allow one rate, the average or within 1% of it. They are about keeping books; we found no rule for returns when the books are in another currency. Ask your accountant.',
    'rates.line.single': 'One average rate',
    'rates.line.split': 'Buying for money in, selling for money out',
    'rates.source.both': 'Where the rate comes from',
    'rates.source.in': 'Where the money-in rate comes from',
    'rates.source.out': 'Where the money-out rate comes from',
    'rates.source.help':
      'Without a date, for example “Vietcombank, transfer buying rate”. Each day’s date is added.',
    'rates.dateWords': 'Words in place of the date (optional)',
    'rates.dateWords.help':
      'For a weekly or monthly average, for example “average for August 2026”. It is added for every day instead of its date.',
    'rates.setup.done': 'Done',
    'rates.setup.change': 'Change',
    'rates.side.in': 'Money in',
    'rates.side.out': 'Money out',
    'rates.field.both': 'Đồng for one {currency}, {date}',
    'rates.field.in': 'Đồng for one {currency}, money in, {date}',
    'rates.field.out': 'Đồng for one {currency}, money out, {date}',
    'rates.column': 'Type the đồng for one unit of the currency.',
    'rates.result': '{rate} đồng. {amount} = {dong} đồng',
    'rates.perUnit': '{rate} đồng for one {currency}',
    'rates.ask': 'Is {document} money in or money out? It doesn’t say.',
    'rates.advance':
      '{amount} of it was paid earlier, on {date} ({payment}). That part should keep that day’s rate, but Pacioli uses one rate for the whole document: ask your accountant.',
    'rates.source.another': 'Another source for this day',
    'rates.source.day': 'Source, with its date',
    'rates.source.sameAgain': 'Use the source above the list',
    'rates.doubt.far':
      'This is more than 5% away from the rate for {date}: {rate} đồng for one {currency}.',
    'rates.doubt.swapped':
      'This is higher than the day’s money-out rate, {rate}. A bank buys for less than it sells: are the two swapped?',
    'rates.sure': 'The rate is right',
    'rates.showAll': 'Show all ({count})',
    'rates.more': 'Show {count} more days',
    'rates.moreRows': 'Show {count} more',
    'rates.daysShown': '{shown} of {total} days shown',
    'rates.contractorTax':
      'Foreign contractor tax may need another rate. The Tax Department has answered that it uses the customs rate; we found no article that says so. Ask your accountant.',
    'rates.save': 'Save the rates',
    'rates.limit':
      'One save takes up to {max} documents; these rates cover {count}. Clear some days’ rates and save them next.',
    'rates.noneLeft': 'Every document here has its rate now.',
    'rates.openReturn': 'Open {page}',
    'rates.changeFor': 'Change the rate for {date}, {rate}',
    'rates.new': 'Đồng for one {currency}',
    'rates.why': 'Why (optional)',
    'rates.why.help': 'The earlier rate stays in each document’s history.',
    'rates.leave.title': 'Leave without saving?',
    'rates.leave.yes': 'Leave',
    'rates.leave.stay': 'Stay',
    'rates.r.empty': 'Type the rate.',
    'rates.r.format': 'This isn’t a number we can read. Write it like {example}.',
    'rates.r.zero': 'The rate must be more than zero.',
    'rates.r.decimals': 'At most 9 digits after the decimal mark.',
    'rates.r.long':
      'This number is too long for a rate. Type the đồng for one {currency}, like {example}.',
    'rates.r.twoWays':
      'This can be read two ways. For {grouped}, type {plain}. For {decimal}, type {decimal}.',
    'rates.r.source': 'Say where the rate comes from.',
    'rates.r.sourceLong': 'A source can have at most {max} characters.',
    'rates.r.none': 'No rate typed yet.',
    'rates.r.meanwhile':
      '{document} got a rate after you opened this page: {rate} ({source}), recorded by {who}. Nothing was saved, and the other rates you typed are still here. {document} is under Recorded now; save again for the others.',
    'rates.r.meanwhileAgain':
      '{document} got another rate after you opened this page: {rate} ({source}), recorded by {who}. Nothing was saved. Save again to replace it.',
    'vatReturn.missingRates.open': 'Record the VND rates',
    'vatReturn.missingRates.others': 'The owner records the rates.',
    'rates.forReturn.one':
      'For {page}, {period}: {count} document without a rate',
    'rates.forReturn.other':
      'For {page}, {period}: {count} documents without a rate',
    'rates.forPeriod.one':
      '{page}, {period}. From {from} to {to}, {count} document has no rate',
    'rates.forPeriod.other':
      '{page}, {period}. From {from} to {to}, {count} documents have no rate',
    'rates.willHave.one':
      '{ready} of {count} document will have its rate',
    'rates.willHave.other':
      '{ready} of {count} documents will have their rate',
    'rates.saved.one':
      'Saved: {count} document has its rate. Record {id}.',
    'rates.saved.other':
      'Saved: {count} documents have their rate. Record {id}.',
    'rates.left.one':
      '{count} document is left.',
    'rates.left.other':
      '{count} documents are left.',
    'rates.changes.one':
      'This changes {count} document’s rate',
    'rates.changes.other':
      'This changes the rate of {count} documents',
    'rates.leave.what.one':
      'You typed {count} rate that isn’t saved. Leaving drops it.',
    'rates.leave.what.other':
      'You typed {count} rates that aren’t saved. Leaving drops them.',
    'rates.quarter': 'Q{n} {year}',
    'rates.month': '{n}/{year}',
    'nav.relatedParties': 'Related parties',
    'nav.about.relatedParties': 'Who is related to your company, for the interest cap on the CIT return.',
    'relYear.title': 'Transactions with related parties',
    'relYear.open': 'Transactions with them in {year}',
    'relYear.yearSoFar': '{year}, so far',
    'relYear.heading': '{year}',
    'relYear.headingSoFar': '{year} so far, to {date}',
    'relYear.what': 'In VND, before VAT, at the amounts in your books. For Appendix I, which is filed with the CIT return.',
    'relYear.none': 'No party was related to your company in {year}.',
    'relYear.toList': 'Go to Related parties',
    'relYear.left': 'To place on the form by hand: {sums}.',
    'relYear.leftLink': 'See which documents',
    'relYear.sold': 'sold {amount}',
    'relYear.bought': 'bought {amount}',
    'relYear.s1': '1. Who they are (section I)',
    'relYear.country': 'Country: {country}',
    'relYear.noCountry': 'No country',
    'relYear.taxId': 'Tax ID: {taxId}',
    'relYear.noTaxId': 'No tax ID',
    'relYear.noTransactions': 'No transactions in the year',
    'relYear.fixCountry': 'A party’s country comes from its address. Ask your agent to add the address.',
    'relYear.fixTaxId': 'Write a missing tax ID on the form yourself. A foreign party without one: the form asks you to say why.',
    'relYear.s3': '2. Sold to them and bought from them (section III)',
    'relYear.col.row': 'Row',
    'relYear.col.sold': 'Sold to them (3)',
    'relYear.col.bought': 'Bought from them (7)',
    'relYear.row.II': 'All related transactions',
    'relYear.row.1': 'Goods',
    'relYear.row.1.1': 'Goods that became fixed assets',
    'relYear.row.1.2': 'Other goods',
    'relYear.row.2': 'Services',
    'relYear.row.2.4.2': 'Interest',
    'relYear.kinds': 'Still to split over rows {rows}: {sums}',
    'relYear.otherColumns': 'The total also has what isn’t on a row yet. The form’s other columns, such as compared prices and the method, are for your accountant.',
    'relYear.rowOne': 'Row I of the form, all your company’s transactions, isn’t on this page: its column 3 is the revenue in section 4 below, and its column 7 is all the year’s costs.',
    'relYear.likely': 'These are on row 1.2 because they’re set as products, but none of them moved in stock this year. If one is a service, count it under row 2 on the form instead.',
    'relYear.s3left': '3. To place on the form by hand',
    'relYear.sort': 'Services to split by kind',
    'relYear.sortHow': 'The books don’t say which kind each one is. Your accountant puts each on one of the rows {rows}.',
    'relYear.unplaced': 'Not on any row',
    'relYear.why.otherIncome': 'Posted as other income. If it’s a fixed asset you sold, it goes on row 1.1.',
    'relYear.why.discount': 'A discount on the whole invoice. Take it off the rows its lines are on.',
    'relYear.why.invoiceRest': 'What the invoice posted beyond its lines, such as rounding or points used.',
    'relYear.why.entry': 'Not an invoice, so the books don’t say what it was for. If it wasn’t a sale or purchase, take it off the total too.',
    'relYear.why.financial': 'On a financial account you didn’t tick as interest on the CIT return. If it’s interest, it goes on row 2.4.2. If it’s a dividend or an exchange difference, take it off the total.',
    'relYear.why.severalParties': 'The entry names more than one party, so only this party’s own amount is shown, with any VAT in it.',
    'relYear.s2': '4. Whether you need the pricing file (section II, line 2a)',
    'relYear.revenue': 'Revenue in the year',
    'relYear.all': 'All related transactions, sold and bought',
    'relYear.under': 'the line asks for less than {limit}',
    'relYear.limits': 'Both must be under. The law has other conditions and other cases too, so ask your accountant before you tick it.',
    'relYear.limitsSoFar': 'The year isn’t over, so both can still grow. Both must be under. The law has other conditions and other cases too, so ask your accountant before you tick it.',
    'relYear.interestFrom.paid.ticked': 'Interest paid is what’s on the accounts you ticked on the CIT return.',
    'relYear.interestFrom.paid.all': 'Interest paid is all of 635, because no account is ticked on the CIT return yet. An exchange difference on 635 isn’t interest: take it off row 2.4.2 and the total.',
    'relYear.interestFrom.earned.ticked': 'Interest earned is what’s on the accounts you ticked there.',
    'relYear.interestFrom.earned.all': 'Interest earned is all of 515: no account is ticked there for it. A dividend or an exchange difference on 515 isn’t interest: take it off row 2.4.2 and the total.',
    'relYear.checkThese': 'Check these',
    'relYear.loansWhy': 'The form’s rows are sales and purchases, and interest is on row 2.4.2. Money borrowed or lent has no row of its own, so it’s listed here. Loans on 1388 or 3388 aren’t listed: the books don’t tell them from other debts.',
    'relYear.capitalWhy': 'Money put in, paid out or invested as an owner isn’t a sale or a purchase, so the form has no row for it. Ask your accountant if you bought or sold a share in a company.',
    'relYear.check.one': 'To check: {count} product that may be a service.',
    'relYear.check.other': 'To check: {count} products that may be services.',
    'relYear.s5': '5. Not counted above',
    'relYear.loans': 'Loan principal',
    'relYear.loan.borrowed': 'borrowed {amount}',
    'relYear.loan.repaid': 'repaid {amount}',
    'relYear.loan.lent': 'lent {amount}',
    'relYear.loan.collected': 'collected {amount}',
    'relYear.capital': 'Capital, profit shares and investments',
    'relYear.debit': 'debit {amount}',
    'relYear.credit': 'credit {amount}',
    'relYear.several': 'Parts of entries with several parties',
    'relYear.severalHow': 'These entries name a related party and another party too, and the books don’t say whose these amounts are. If interest, a cost or income was with the related party, add it on the form: interest goes on row 2.4.2. Loans and capital have no row.',
    'relYear.notInTotal': 'The total leaves out the amounts under “{heading}” below. If any of them was with a related party, add it before you compare.',
    'relYear.accruals': 'Invoices on an accrued cost (335)',
    'relYear.accrualsHow': 'If the entry that accrued the cost named this party too, the amount is in the total twice: take it off once.',
    'relYear.accrualsSaid': 'To check: a cost on 335 may be in the total twice.',
    'relYear.nameless': 'Interest on entries that name nobody',
    'relYear.namelessHow': 'If any of it was with a related party, add it to row 2.4.2 on the form. Interest on an entry that names only parties who aren’t related isn’t listed.',
    'relYear.interest.paid': 'paid {amount}',
    'relYear.interest.earned': 'earned {amount}',
    'relYear.interest.earnedWhole': 'interest earned {amount}',
    'relYear.interest.paidWhole': 'interest paid {amount}',
    'relYear.source': 'Form: Appendix I of Decree 255/2026/NĐ-CP. A payment or an offset isn’t a transaction, so it isn’t listed. Goods moved without an invoice count once they’re invoiced.',
    'relYear.refused.calendar': 'Your company’s fiscal year doesn’t start on 1 January. This page reads calendar years only, as the CIT return does.',
    'relYear.refused.early': 'This form applies from 2026.',
    'relYear.refused.micro': 'Pacioli doesn’t read the year’s transactions with related parties for a micro-enterprise yet, as it doesn’t read its CIT return. Ask your accountant whether you file Appendix I.',
    'relYear.refused.company': 'This page is for a company in Vietnam that files a CIT return.',
    'relYear.docs.one': '{count} document',
    'relYear.docs.other': '{count} documents',
    'related.title': 'Related parties',
    'related.intro': 'The customers, suppliers and others related to your company, for the CIT return.',
    'related.preview': 'A preview: an accountant must confirm the relationships before you file.',
    'related.notVietnam': 'Related parties here are for companies in Vietnam; this company isn’t in Vietnam.',
    'related.list': 'Marked as related',
    'related.none': 'No party is marked as related.',
    'related.ended': 'Ended {until}',
    'related.dates.both': 'Related from {since} until {until}',
    'related.dates.since': 'Related from {since}',
    'related.dates.until': 'Related until {until}',
    'related.dates.none': 'No dates: related the whole time',
    'related.mark': 'Mark a related party',
    'related.ownerOnly': 'Only the owner marks related parties.',
    'related.f.title': 'Relationship with {party}',
    'related.f.party': 'Party',
    'related.f.relationship': 'Relationships',
    'related.f.another': 'Change these',
    'related.f.several': 'Tick all that apply, as on Appendix I.',
    'related.f.since': 'Related from (optional)',
    'related.f.until': 'Related until (optional)',
    'related.f.datesHelp': 'Leave a date empty if it has no start or no end you know of: with both empty, every year counts.',
    'related.f.add': 'Add {party} and save',
    'related.f.adding': '{party} will be added when you save, so it can also be picked as a customer or supplier.',
    'related.years.shows': 'The interest cap will now show on the CIT return for {years}.',
    'related.years.hides': 'The interest cap will no longer show on the CIT return for {years}.',
    'related.years.filed': 'If you have already filed one, ask your accountant first.',
    'related.remove.help': 'Marked by mistake? Remove the mark. If the relationship has ended, fill in “Related until” instead: the interest cap still applies to that year.',
    'related.remove.button': 'Remove this mark',
    'related.remove.ask': 'Remove the mark from {party}?',
    'related.remove.ended': 'Only if it was never related. Its relationship and dates are cleared. If the relationship has ended, keep the mark and fill in “Related until”.',
    'related.remove.yes': 'Remove the mark',
    'related.remove.no': 'Keep it',
    'related.saved.marked': 'Saved: {party} is marked as related. Recorded as {id}.',
    'related.saved.added': 'Saved: {party} was added and marked as related. Recorded as {id}.',
    'related.saved.removed': 'Saved: {party} is no longer marked as related. Recorded as {id}.',
    'related.stale': 'The page couldn’t be read again, so the list below is from before your save.',
    'related.backToCit': 'Back to the CIT return',
    'related.r.party': 'Type the party’s name.',
    'related.r.noParty': 'There’s no customer or supplier named {party}. Pick one from the list, or add it.',
    'related.r.similar': '{other} already has this name, apart from capitals or spaces. Pick it from the list.',
    'related.r.lead': 'An open lead is named {other}. Ask your agent to convert it to a customer, then pick it here.',
    'related.r.relationship': 'Tick at least one relationship.',
    'related.r.date': 'Give the date as YYYY-MM-DD, or leave it empty.',
    'related.r.until': '“Related until” is before “Related from”. Correct one of them.',
    'related.group.ownership': 'Ownership',
    'related.group.money': 'Loans and transfers',
    'related.group.people': 'Who runs it',
    'related.group.branches': 'Branches and banks',
    'related.rel.dHelp': 'Not (d): a bank or other credit institution that takes no part in running, controlling or owning the borrower, and isn’t under the same control as it. Nor a wholly State-owned debt-trading organization with no such part in it.',
    'citReturn.cap.none': 'The interest cap isn’t shown because no party is marked as related for this year.',
    'citReturn.cap.except': 'When the cap doesn’t apply',
    'related.rel.a': '(a) Holds 25% or more of this company’s contributed capital, directly or indirectly, or this company holds that much of its capital',
    'related.rel.b': '(b) The same third party holds 25% or more of the contributed capital of both companies, directly or indirectly',
    'related.rel.c': '(c) The largest shareholder of this company, holding 10% or more of its shares, directly or indirectly, or the other way round',
    'related.rel.d': '(d) Lends to or guarantees this company, or the other way round: the debt to the lender or guarantor is at least 25% of the borrower’s contributed capital, and more than half of its medium- and long-term debt',
    'related.rel.dd': '(đ) Appoints more than half of this company’s managers or controllers, or one who decides its financial policies or business, or the other way round',
    'related.rel.e': '(e) The same third party appointed more than half of the managers of both companies, or one manager at each who decides its financial policies or business',
    'related.rel.g': '(g) Both companies are run or controlled by people who are family of each other',
    'related.rel.h': '(h) One is the head office and the other its permanent establishment, or both are permanent establishments of the same foreign organization or person',
    'related.rel.i': '(i) Controlled by the same individual as this company, through that person’s capital or by running it',
    'related.rel.k': '(k) Any other case where it manages, controls or decides for this company in fact, or the other way round',
    'related.rel.l': '(l) In the tax period: a transfer of 25% or more of this company’s contributed capital; or money or assets worth 10% or more of it, lent to or borrowed from a person who runs or controls this company, or their family',
    'related.rel.m': '(m) A credit institution of which this company is a subsidiary, parent or affiliate, or the other way round',
    'related.rel.de': '(đ) or (e): choose which',
    // issue 109 (task vn11): the contractor tax return 01/NTNN, by month.
    'nav.contractorReturn': 'Contractor tax return (01/NTNN)',
    'nav.about.contractorReturn': 'The tax you withheld from foreign contractors in a month, from the books.',
    'fctTerms.backToReturn': 'Back to the contractor tax return',
    'fctReturn.title': 'Contractor tax return (01/NTNN)',
    'fctReturn.intro': 'The tax to withhold from foreign contractors for the payments in a month.',
    'fctReturn.basis': 'The form is declared for each payment, and the form and the tax are both due within 10 days after it. Don’t wait for the end of the month: ask your accountant before you pay.',
    'fctReturn.basisMonth': 'If the company has registered to declare by month, both are due by {date} instead.',
    'fctReturn.monthWith': '{month} · has payments or tax',
    'fctReturn.empty': 'No payments to foreign contractors in {month}.',
    'fctReturn.noneMarked': 'No supplier is marked as a foreign contractor.',
    'fctReturn.openContractors': 'Open Foreign contractors',
    'fctReturn.latest': 'Go to the latest month with payments, {month}',
    'fctReturn.total': 'Tax for {month}',
    'fctReturn.vat': 'VAT',
    'fctReturn.cit': 'CIT',
    'fctReturn.sum': 'Total',
    'fctReturn.noTotal': 'No total yet: nobody paid this month has all their terms decided.',
    'fctReturn.without': 'Without {names}: some of their terms aren’t decided.',
    'fctReturn.withoutCount.one': 'Without {count} contractor: some of their terms aren’t decided.',
    'fctReturn.withoutCount.other': 'Without {count} contractors: some of their terms aren’t decided.',
    'fctReturn.booksDiffer': 'The books have a different tax for {party}.',
    'fctReturn.low': 'The tax for {party} may be too low: its tax isn’t all in this month’s books.',
    'fctReturn.lowWhy': 'The price includes the taxes, so the tax is worked out on what was paid and the tax recorded this month. If some of it is in another month’s entry, the figures here are too low.',
    'fctReturn.lowNext': 'Look for this contractor’s tax entry in the next month. If it’s there, ask your accountant which figures to file. If there is none and the terms are right, ask your agent to record the missing tax.',
    'fctReturn.high': 'The tax for {party} may be too high: this month’s books have more tax than these figures ask for.',
    'fctReturn.highWhy': 'The price includes the taxes, so the tax is worked out on what was paid and the tax recorded this month. If some of that tax is for a payment in another month, the figures here are too high.',
    'fctReturn.taxOnly': '{party} has tax recorded this month and no payment, so these figures aren’t a whole payment’s.',
    'fctReturn.taxOnlyWhy': 'The tax is likely for a payment in another month, whose figures are then too low. Ask your accountant which return it goes on.',
    'fctReturn.lowNextNet': 'The tax may be in another month’s entry. Look for it there first, so that it isn’t recorded twice. If it isn’t there and the terms are right, ask your agent to record the missing tax.',
    'fctReturn.taxOnlyNextNet': 'The tax is likely for a payment in another month, so the entry may be right. Ask your accountant before you change it.',
    'fctReturn.loose': '{account} also has tax with no contractor on it, so this total may be too low.',
    'fctReturn.reinsurer': 'If {party} is a reinsurer, its tax isn’t on this form: it goes on 01/TBH, by quarter, and this total is too high.',
    'fctReturn.see': 'See why',
    'fctReturn.seeFor': 'See why: {party}',
    'fctReturn.leftOut': 'Not in the return until their terms are decided:',
    'fctReturn.leftOutOne': '{party}, paid {paid}. Not decided: {missing}.',
    'fctReturn.decide': 'Decide it',
    'fctReturn.decideFor': 'Decide it: {party}',
    'fctReturn.ownerDecides': 'The owner decides these.',
    'fctReturn.missing.vatGroup': 'VAT rate',
    'fctReturn.missing.citLine': 'CIT rate',
    'fctReturn.missing.priceIncludesTax': 'whether the price includes the taxes',
    'fctReturn.missing.treatyCitReliefPercent': 'treaty relief',
    'fctReturn.col.5': 'Paid to the contractor',
    'fctReturn.col.6': 'Paid on',
    'fctReturn.col.7': 'Amount the VAT is worked out on',
    'fctReturn.col.8': 'VAT rate',
    'fctReturn.col.9': 'VAT',
    'fctReturn.col.10': 'Amount the CIT is worked out on',
    'fctReturn.col.11': 'CIT rate',
    'fctReturn.col.12': 'CIT relief under a tax treaty',
    'fctReturn.col.13': 'CIT',
    'fctReturn.col.14': 'Total tax',
    'fctReturn.grossedUp': 'The price excludes the taxes, so they’re added to what was paid.',
    'fctReturn.ties': 'The books have the same tax: VAT {vat} on {vatAccount}, CIT {cit} on {citAccount}.',
    'fctReturn.differs.vat': 'VAT: {account} has {books} in the books, and this return has {expected}.',
    'fctReturn.differs.cit': 'CIT: {account} has {books} in the books, and this return has {expected}.',
    'fctReturn.differs.next': 'Check the terms first. If they’re right, some of the tax may be for a payment in another month: look there before you ask your agent to correct the entry. If you aren’t sure which is wrong, ask your accountant.',
    'fctReturn.withheldIn': 'The books’ tax is in',
    'fctReturn.withheldNowhere': 'No entry this month withholds tax for this contractor.',
    'fctReturn.changedSince': 'These terms were changed on {date}, after this month ended. If you’ve already filed it, the figures here may not be the ones you filed.',
    'fctReturn.terms': 'See the terms',
    'fctReturn.termsFor': 'See the terms: {party}',
    'fctReturn.idle': 'Nothing paid this month: {names}.',
    'fctReturn.look.unattributed': '({date}) puts {amount} on {account} with no contractor. If it’s a contractor’s tax, ask your agent to correct the entry so it names the contractor.',
    'fctReturn.look.shared': '({date}) settles {names} together, so its amounts are shared between them in proportion. One entry for each contractor keeps their figures exact.',
    'fctReturn.look.rateChanged': 'had its VND rate changed. The figures here use the new one.',
    'fctReturn.look.possible': 'Suppliers paid in a currency other than đồng and not marked as contractors. Buying goods from abroad is often no contractor’s work: mark only those you withhold tax for.',
    'fctReturn.form.unit': 'in đồng',
    'fctReturn.form.1': 'Contractor',
    'fctReturn.form.2': 'Tax code in Vietnam (if any)',
    'fctReturn.form.contract': 'Contract',
    'fctReturn.form.3': 'Number',
    'fctReturn.form.4': 'Date',
    'fctReturn.form.work': 'VAT: {vat}. CIT: {cit}.',
    'fctReturn.basisOpen': 'Each payment’s own return is under its date below.',
    'fctReturn.basisMonthNot': 'The dates under the payments then don’t apply.',
    'fctReturn.dueByMonth': 'The company declares by month: the form and the tax for this month are both due by {date}.',
    'fctReturn.holiday': 'These dates already skip weekends. A public holiday moves a date to the next working day too.',
    'fctReturn.due': 'Due {date}',
    'fctReturn.wasDue': 'Was due {date}',
    'fctReturn.ownReturn': 'This payment’s return',
    'fctReturn.ownReturnFor': 'This payment’s return: {name}',
    'fctReturn.noFiguresYet': 'No figures yet',
    'fctReturn.elsewhere': 'Not counted here, because reinsurance is declared by quarter on another form, 01/TBH: {names}. Pacioli doesn’t prepare that form.',
    'fctReturn.onlyElsewhere': 'Nothing in {month} goes on this form.',
    'fctReturn.answer': 'Say whether it is',
    'fctReturn.answerFor': 'Say whether it is reinsurance: {party}',
    'fctReturn.accountant': 'For your accountant:',
    'fctReturn.accountant.columns': 'Columns (2) to (4) are empty here: the contractor’s tax code in Vietnam, and the contract’s number and date.',
    'fctReturn.accountant.kinds': 'A contractor with several kinds of work needs a line for each.',
    'fctReturn.accountant.airlines': 'Foreign airlines and shipping lines have forms of their own (01/HKNN, 01/VTNN).',
    'fctReturn.accountant.final': 'When a contract ends, a final return (02/NTNN) is needed only if its tax has changed.',
    'fctReturn.payment': 'Payment',
    'fctReturn.payment.intro': 'The tax to withhold from the foreign contractors this payment pays.',
    'fctReturn.payment.total': 'Tax for this payment',
    'fctReturn.payment.due': 'The form and the tax for this payment are both due by {date}.',
    'fctReturn.payment.wasDue': 'The form and the tax for this payment were both due by {date}.',
    'fctReturn.payment.byMonth': 'The company declares by month, so this payment goes on the return for {month}, due by {date}.',
    'fctReturn.payment.ifMonth': 'If the company has registered to declare by month, it goes on the month’s return instead.',
    'fctReturn.payment.onlyElsewhere': 'This payment doesn’t go on this form.',
    'fctReturn.payment.noTotal': 'No total yet: some of the terms aren’t decided.',
    'fctReturn.payment.notCompared': 'These figures come from what was paid. They aren’t compared with the books, which don’t say which payment the tax in {names} is for.',
    'fctReturn.withoutFigures': 'Without {party}: no figures for this payment yet.',
    'fctReturn.noFigures.title': 'No figures for this payment yet',
    'fctReturn.noFigures.byMonth': 'No figures of its own, and none needed',
    'fctReturn.noFigures.apart': '{party}’s price includes the taxes, and the books don’t say which payment the tax in these entries is for.',
    'fctReturn.noFigures.none': '{party}’s price includes the taxes, and no tax for this payment is recorded this month. Without it, the tax can’t be worked out.',
    'fctReturn.noFigures.payment': 'Payment:',
    'fctReturn.noFigures.others': 'Other payments this month without tax:',
    'fctReturn.noFigures.tax': 'Tax entries:',
    'fctReturn.noFigures.file': 'To file:',
    'fctReturn.noFigures.see': 'To see the figures here:',
    'fctReturn.noFigures.file.apart': 'ask your accountant which payment the tax is for. They can fill in the form from these entries.',
    'fctReturn.noFigures.file.none': 'ask your accountant what to file. They can fill in the form from this entry.',
    'fctReturn.noFigures.see.apart': 'once you know, ask your agent to record each payment with its own tax in one entry. That means cancelling these entries first, and the owner approves each step.',
    'fctReturn.noFigures.see.none': 'look for the tax entry in the next month first, so that the tax isn’t recorded twice. Then ask your agent to record the payment and its tax in one entry. That means cancelling what’s there first, and the owner approves each step.',
    'fctReturn.noFigures.closed': 'The books are closed for these dates, so the owner must reopen them before that.',
    'fctReturn.gone': '{name} pays no foreign contractor in {month}. It may have been cancelled.',
    'fctReturn.toMonth': 'See {month}',
    'fctReturn.form.payment': 'One payment: {name} of {date}. The form and the tax are both due by {due}.',
    'fctReturn.declares': 'Set how the company declares',
    'fctReturn.byMonth.title': 'How the company declares',
    'fctReturn.byMonth.each': 'For each payment. That’s the rule unless the company has registered to declare by month.',
    'fctReturn.byMonth.in': 'By month, for:',
    'fctReturn.byMonth.since': '{month} on',
    'fctReturn.byMonth.others': 'Every other month is declared for each payment.',
    'fctReturn.byMonth.changeFor': 'Change how the company declares',
    'fctReturn.byMonth.help': 'Say it only if the company has registered with the tax office to declare by month. It changes the due dates on this page, not the tax.',
    'fctReturn.byMonth.none': 'Declared for each payment.',
    'fctReturn.byMonth.row': 'Months declared by month, {n}',
    'fctReturn.byMonth.from': 'First month',
    'fctReturn.byMonth.stop': 'Last month',
    'fctReturn.byMonth.pick': 'Choose a month',
    'fctReturn.byMonth.still': 'Still by month',
    'fctReturn.byMonth.add': 'It declares by month',
    'fctReturn.byMonth.again': 'It started again later',
    'fctReturn.byMonth.remove': 'Remove',
    'fctReturn.byMonth.removeFor': 'Remove months {n}',
    'fctReturn.byMonth.saved': 'Saved. The due dates on this page follow it. Recorded as {id}.',
    'fctReturn.byMonth.same': 'Nothing changed.',
    'fctReturn.link.title': 'Which payment is this tax for?',
    'fctReturn.link.entry': '{date}: VAT {vat}, CIT {cit}',
    'fctReturn.link.help': 'Say which of the contractor’s payments each tax entry holds the tax for. The return then counts that tax as that payment’s.',
    'fctReturn.link.several': 'One payment can have several tax entries, if its tax was recorded in parts.',
    'fctReturn.link.openOther': 'Open {name}’s return',
    'fctReturn.link.openEntry': 'Open {name}',
    'fctReturn.link.open': 'Open the entry',
    'fctReturn.link.thisPayment': '(this payment)',
    'fctReturn.link.paid': 'Paid {date}: {paid}',
    'fctReturn.link.neither': 'Neither, or not sure',
    'fctReturn.link.neitherNow': 'Neither: take the link away',
    'fctReturn.link.refused': 'Not saved for {entry}: it or its payment changed a moment ago. Read the page again to see what can be linked now.',
    'fctReturn.link.readAgain': 'Read the page again',
    'fctReturn.link.stillOpen': 'No payment is named yet for {names}.',
    'fctReturn.link.refusedAfter': '{error} Saved before this one: {names}.',
    'fctReturn.link.saveAll': 'Save all',
    'fctReturn.link.postsNothing': 'Only the owner can save this. It posts nothing and changes no entry, but it can change this month’s figures.',
    'fctReturn.link.staleHere': 'The link the owner saved on {date} for {entry} no longer holds: {why}. It isn’t used.',
    'fctReturn.link.someDay': 'an earlier day',
    'fctReturn.link.why.withholdingGone': '{entry} has been cancelled, or is no longer posted in these months',
    'fctReturn.link.why.paymentGone': '{payment} has been cancelled, or is no longer posted in these months',
    'fctReturn.link.why.notOnlyTax': '{entry} no longer only withholds {party}’s tax',
    'fctReturn.link.why.notPaying': '{payment} no longer pays {party}',
    'fctReturn.link.why.dates': '{entry} is no longer dated from {payment}’s day to the end of the month after it',
    'fctReturn.link.below': 'say below which payment each tax entry is for.',
    'fctReturn.link.ownerSays': 'the owner can say on this page which payment the tax is for.',
    'fctReturn.link.cannot.pays': '{name} pays the contractor too, so it can’t be linked to another payment.',
    'fctReturn.link.cannot.shared': '{name} holds several contractors’ tax, so linking it would split it.',
    'fctReturn.link.cannot.before': '{name} is dated before this payment, so it can’t hold its tax.',
    'fctReturn.link.cannot.elsewise': '{name} can’t be linked to this payment.',
    'fctReturn.link.cannotThen': 'For it: once you know, ask your agent to record each payment with its own tax in one entry. That means cancelling these entries first, and the owner approves each step.',
    'fctReturn.link.b': 'Its tax is in {entry}, as the owner said on {date}.',
    'fctReturn.link.changeFor': 'Change which entry holds the tax of {name}',
    'fctReturn.link.moved.in': 'Changed by a link saved on {date}: {entry}, posted on {posted}, holds the tax for {payment}, paid on {paid}, so it counts here and not in {other}.',
    'fctReturn.link.moved.out': 'Changed by a link saved on {date}: {entry}, posted here on {posted}, holds the tax for {payment}, paid on {paid}, so it counts in {other} and not here.',
    'fctReturn.link.vatStays': 'Its VAT stays on the VAT return for {month}, the month it was withheld, so the two returns show this VAT in different months.',
    'fctReturn.link.filedBefore': 'If you filed this month before that day, ask your accountant whether it needs a supplementary return.',
    'fctReturn.link.lost': 'The link saved on {date} between {entry} and {payment} no longer holds: {why}. The return doesn’t use it.',
    'fctReturn.link.line': 'Tax in {entry}, as the owner said',
    'fctReturn.link.lineMoved': 'Tax in {entry}, posted {date}, as the owner said',
    'fctReturn.link.lineLost': 'The owner’s link to {entry} no longer holds',
    'fctReturn.link.savedHere': 'Saved: the tax in {entry} is this payment’s. Recorded as {id}.',
    'fctReturn.link.savedElsewhere': 'Saved: the tax in {entry} is for {payment}. Recorded as {id}.',
    'fctReturn.link.savedRemoved': 'Saved: the tax in {entry} is no longer linked to a payment. Recorded as {id}.',
    'fctReturn.link.savedSame': 'Nothing changed for {entry}.',
    'fctReturn.link.stillNone': 'This payment still has no figures.',
    'fctReturn.byMonth.r.from': 'Choose the first month.',
    'fctReturn.byMonth.r.order': 'The last month can’t be before the first.',
    'fctReturn.byMonth.r.again': 'It can start again only after at least one month declared for each payment.',
    'fctReturn.byMonth.r.months': 'Pacioli can’t save these months. Check the first and last month.',
    // issue 111 (task vn11): the Foreign contractors page.
    'nav.contractorTax': 'Foreign contractors',
    'nav.about.contractorTax':
      'The foreign suppliers you withhold tax for, and the terms their tax is worked out from.',
    'fctTerms.title': 'Foreign contractors',
    'fctTerms.intro':
      'The foreign suppliers you withhold tax for, and the terms their tax is worked out from.',
    'fctTerms.preview':
      'A preview: a Vietnamese accountant must review the terms and the tax before you use them.',
    'fctTerms.notVietnam':
      'Foreign contractor tax is for companies in Vietnam; this company isn’t in Vietnam.',
    'fctTerms.rateUsed':
      'For an invoice in another currency, Pacioli works out this tax at the payment’s exchange rate. Whether the tax return needs another rate is under review: ask your accountant before you file.',
    'fctTerms.vatCut':
      'For 2026, the VAT is at the full rate. Whether the temporary VAT cut reaches a contractor whose tax is withheld isn’t settled: ask your accountant.',
    'fctTerms.notVndBooks':
      'Your books are in {currency}, so Pacioli doesn’t draft this tax with a payment. The returns still use these terms.',
    'fctTerms.marked': 'Contractors you withhold tax for',
    'fctTerms.none': 'You don’t withhold tax for any supplier yet.',
    'fctTerms.col.party': 'Supplier',
    'fctTerms.col.vat': 'VAT',
    'fctTerms.col.cit': 'CIT',
    'fctTerms.col.price': 'Contract price',
    'fctTerms.col.relief': 'CIT relief',
    'fctTerms.col.actions': 'Actions',
    'fctTerms.price.includes': 'Includes the taxes',
    'fctTerms.price.excludes': 'Excludes the taxes',
    'fctTerms.price.excludesOn': 'Excludes the taxes; yours go to {account}',
    'fctTerms.note.undecided':
      'Until this is decided, no tax is drafted with their payments and they’re left out of the returns.',
    'fctTerms.note.account':
      'Until you choose the account for the tax you bear, no tax is drafted with their payments.',
    'fctTerms.note.kind': 'Whether this is reinsurance isn’t decided. Reinsurance is declared on another form (01/TBH), and until you decide, the tax is counted on 01/NTNN.',
    'fctTerms.note.reinsurance': 'Reinsurance: its tax is declared by quarter on 01/TBH, not on the contractor tax return. Pacioli doesn’t prepare 01/TBH.',
    'fctTerms.changed': 'Changed {date} by {who}.',
    'fctTerms.changedWhy': 'Changed {date} by {who}: {why}',
    'fctTerms.changedByAgent': 'Changed {date} by the agent {who}.',
    'fctTerms.changedByAgentWhy': 'Changed {date} by the agent {who}: {why}',
    'fctTerms.others': 'Other suppliers that may be foreign contractors',
    'fctTerms.othersHelp':
      'Not marked, but VAT was withheld for them, they’re on your VAT return’s list, terms were saved for them, or they were paid in a foreign currency.',
    'fctTerms.why.withheld': 'VAT withheld',
    'fctTerms.why.onVatReturn': 'On your VAT return’s list',
    'fctTerms.why.currency': 'Paid in {currency}',
    'fctTerms.showAll': 'Show all ({count})',
    'fctTerms.mark': 'Mark',
    'fctTerms.markFor': 'Mark: {party}',
    'fctTerms.change': 'Change',
    'fctTerms.changeFor': 'Change: {party}',
    'fctTerms.markOther': 'Mark another supplier',
    'fctTerms.ownerOnly': 'Only the owner changes these terms.',
    'fctTerms.f.title': 'Terms for {party}',
    'fctTerms.f.party': 'Supplier',
    'fctTerms.f.withhold': 'Do you withhold tax when you pay them?',
    'fctTerms.f.yes': 'Yes',
    'fctTerms.f.no': 'No',
    'fctTerms.f.vat': 'VAT rate',
    'fctTerms.f.cit': 'CIT rate',
    'fctTerms.f.undecided': 'Not decided yet',
    'fctTerms.f.kind': 'Is it reinsurance?',
    'fctTerms.f.reinsurance': 'Yes, reinsurance',
    'fctTerms.f.securitiesTransfer': 'No, a transfer of securities',
    'fctTerms.f.kindHelp': 'The rate is the same. Reinsurance is declared by quarter on another form, 01/TBH, which Pacioli doesn’t prepare.',
    'fctTerms.f.price': 'Contract price',
    'fctTerms.f.includes': 'Includes the taxes (they receive less)',
    'fctTerms.f.excludes': 'Excludes the taxes (you pay them on top)',
    'fctTerms.f.account': 'Account for the tax you bear',
    'fctTerms.f.relief': 'Treaty relief on CIT, in percent',
    'fctTerms.f.reliefHelp':
      'Leave 0 unless the contractor’s treaty notice has been filed.',
    'fctTerms.f.why': 'Why (optional)',
    'fctTerms.f.posted':
      'Payments already posted keep the tax they were posted with.',
    'fctTerms.f.save': 'Save',
    'fctTerms.f.cancel': 'Cancel',
    'fctTerms.months.range': '{from} to {to}',
    'fctTerms.months.change':
      'These returns will change if you open them again: {months}.',
    'fctTerms.months.all': 'Show every month',
    'fctTerms.months.filed':
      'If you have already filed any of them, ask your accountant first.',
    'fctTerms.saved.nothing': 'Nothing changed.',
    'fctTerms.saved.marked': 'Saved: {party}’s terms. Recorded as {id}.',
    'fctTerms.saved.unmarked':
      'Saved: you no longer withhold tax for {party}. The terms are kept. Recorded as {id}.',
    'fctTerms.stale':
      'The page couldn’t be read again, so the terms below are from before your save.',
    'fctTerms.backToVat': 'Back to the VAT return',
    'fctTerms.r.party': 'Type the supplier’s name.',
    'fctTerms.r.noParty':
      'There’s no supplier named {party}. Pick one from the list.',
    'fctTerms.r.relief': 'Type a whole percent from 0 to 100.',
    'fctTerms.r.account': 'This account can’t take the tax. Choose another.',
    'fctTerms.vat.goods.name': 'Goods',
    'fctTerms.vat.services.name': 'Services',
    'fctTerms.vat.productionTransportConstructionWithMaterials.name':
      'Production, transport, services with goods, construction with materials',
    'fctTerms.vat.other.name': 'Other activities',
    'fctTerms.vat.notSubject.name': 'Not subject to this VAT',
    'fctTerms.cit.services.name': 'Services',
    'fctTerms.cit.hotelRestaurantCasinoManagement.name':
      'Managing restaurants, hotels or casinos',
    'fctTerms.cit.servicesWithGoodsUnsplit.name':
      'Services with goods, values not split',
    'fctTerms.cit.goods.name': 'Goods supplied or distributed in Vietnam',
    'fctTerms.cit.royalties.name': 'Royalties',
    'fctTerms.cit.aircraftShipLease.name':
      'Leasing aircraft, their engines and parts, or ships',
    'fctTerms.cit.machineryLease.name':
      'Leasing drilling rigs, machinery, equipment or vehicles',
    'fctTerms.cit.interest.name': 'Loan interest',
    'fctTerms.cit.securitiesReinsurance.name':
      'Securities transfers, reinsurance ceded abroad',
    'fctTerms.cit.derivatives.name': 'Derivative financial services',
    'fctTerms.cit.capitalTransfer.name': 'Capital transfers',
    'fctTerms.cit.constructionTransportOther.name':
      'Construction, transport and other activities',
    'fctTerms.cit.notSubject.name': 'Not subject to this CIT',
    'fct.contractors.setTerms': 'Set the terms',
    'fct.contractors.seeTerms': 'See the terms',
    'fct.contractors.setTermsFor': 'Set the terms: {party}',
    'fct.contractors.seeTermsFor': 'See the terms: {party}',
    'fct.contractors.title': 'Foreign contractors',
    'fct.contractors.nothingToInclude':
      "Nothing was saved: the box is ticked, but there's no contractor to include (none is marked and no supplier is ticked). Tick a supplier above if one is listed, or untick the box to save the list as off.",
    'fct.contractors.on': "Put foreign contractors' VAT in [23] and [24]",
    'fct.contractors.help':
      'When on, the VAT you withheld for the contractors below goes into [23] and [24] in the month you withheld it. The choice stays for later years until you change it.',
    'fct.contractors.lineOff':
      "off: foreign contractors' VAT is not in [23] and [24]",
    'fct.contractors.lineOn': 'on, for {names}',
    'fct.contractors.lineOnMore': 'on, for {names} and {count} more',
    'fct.contractors.markedTitle':
      'Marked as foreign contractors (always included when on)',
    'fct.contractors.othersTitle':
      'Other suppliers with VAT withheld (tick to include)',
    'fct.contractors.terms':
      'VAT {vat}%, CIT {cit}%, {price}, treaty relief {treaty}%',
    'fct.contractors.priceIncludes': 'price includes the taxes',
    'fct.contractors.priceExcludes': 'price excludes the taxes (you bear them)',
    'fct.contractors.undecided':
      'Not decided yet: {fields}. Until then its VAT is left out.',
    'fct.contractors.withheldHere': 'VAT withheld in this period',
    'fct.term.vatRate': 'VAT rate',
    'fct.term.citRate': 'CIT rate',
    'fct.term.price': 'whether the price includes the taxes',
    'fct.change': 'Change',
    'fct.show': 'Show',
    'fct.payments.title': "Payments of foreign contractors' CIT",
    'fct.payments.help':
      "Tick the payments from {account} that pay CIT you withheld for a foreign contractor. They're left out of your own quarters, the 80% and the annual return's G2.",
    'fct.payments.afterYearEnd': 'paid after 31 December',
    'fct.payments.withParty': "with {party}'s payable",
    'fct.payments.none': 'No payment from {account} in {year} could be one.',
    'fct.gone': "Saved, but no longer there: {names}. They're left out.",
    'fct.from.saved': 'Saved on {date}.',
    'fct.from.savedFor':
      'Saved for {year}; used for later years until you change it.',
    'fct.from.none': 'Nothing saved yet.',
    'fct.notOwner': 'Only the owner changes this list.',
    'fct.saveAndShow': 'Save and show',
    'fct.saved': 'Saved. Recorded as {id}.',
    'fct.unchanged': 'Nothing changed: this is already the saved list.',
    'fct.saveFailed': "The list wasn't saved: {why}",
    'fct.reason.contractors': 'Saved on the VAT return page',
    'fct.reason.payments': 'Saved on the CIT by quarter page',
    'fct.ofWhich': 'of which foreign contractors: {amount}',
    'fct.tieEntries': "Foreign contractors' VAT withheld, left out of [28]",
    'fct.tieEntry': '{parties}: VAT withheld {vat}',
    'fct.chooseAbove': '{party}: see Foreign contractors above',
    'fct.choosePayments': "Go to Payments of foreign contractors' CIT",
    'fct.choosePaymentsThere':
      "Go to Payments of foreign contractors' CIT on the CIT by quarter page",
    'fct.issue.contractorGone':
      'A saved foreign contractor no longer exists: {parties}. It is left out.',
    'fct.issue.paymentGone':
      "A saved payment of foreign contractors' CIT is no longer a payment from {account} in the year: {names}. It is left out.",
    'vatReturn.notFilled.23choose':
      'Foreign contractor VAT is not included: no foreign contractors are chosen. Choose them under Foreign contractors above.',
    'vatReturn.notFilled.23ask':
      'Foreign contractor VAT is not included: no foreign contractors are chosen. Ask the owner to choose them.',
    'citQuarters.issue.CIT_FCT_PAYMENTS_UNSTATED':
      'CIT withheld for a foreign contractor is on 3334 this year, and no payments are chosen as paying it: any such payment counts here as your own CIT, toward the 80%.',
    // issue 235 round 4 (task vn12): how often VAT/GST is filed.
    'citTrueUp.title': '{year}: CIT trued up by 31 December',
    'citTrueUp.what':
      'CIT for the year booked by 31 December above the four quarters (Dr 821 / Cr 3334). The tax calendar moves it, up to Q4’s amount, from Q4 to what is left for the year, due with the return.',
    'citTrueUp.none': 'none stated',
    'citTrueUp.stated': 'Stated by the owner: {amount}.',
    'citTrueUp.amount': 'Amount (VND)',
    'citTrueUp.help': 'Leave it empty for none. Only the owner saves it.',
    'citTrueUp.save': 'Save',
    'citTrueUp.saved': 'Saved. Recorded as {id}.',
    'citTrueUp.same': 'Nothing changed, so nothing was recorded.',
    'citTrueUp.reason': 'Saved on the CIT return page',
    'gstF5.halves': 'Six-month periods',
    'taxFiling.title': 'How often tax is filed',
    'taxFiling.titleVat': 'How often VAT is filed',
    'taxFiling.titleGst': 'GST accounting period',
    'taxFiling.noneVat':
      'Not saved. The tax calendar can’t date VAT until it is.',
    'taxFiling.noneGst':
      'Not saved. The tax calendar can’t date GST until it is.',
    'taxFiling.monthly': 'Monthly',
    'taxFiling.quarterly': 'Quarterly',
    'taxFiling.periodOf': '{n}-month periods',
    'taxFiling.line': '{often} from {month}',
    'taxFiling.span': '{from} to {to}',
    'taxFiling.now': '(in force now)',
    'taxFiling.ended': '(until {month})',
    'taxFiling.later': '(starts later)',
    'taxFiling.calendarVat':
      'The tax calendar dates VAT from this. VAT before the first month is listed there without a date.',
    'taxFiling.calendarGst':
      'The tax calendar dates GST from this. GST before the first period is listed there without a date.',
    'taxFiling.change': 'Change',
    'taxFiling.changeVat': 'Change how often VAT is filed',
    'taxFiling.changeGst': 'Change the GST accounting period',
    'taxFiling.help':
      'Choose how often first, then when it starts. Each line runs until the next one starts.',
    'taxFiling.cleared':
      'No lines: saving clears it, and the tax calendar won’t date this tax.',
    'taxFiling.row': 'Line {n}',
    'taxFiling.oftenLabel': 'How often',
    'taxFiling.periodLabel': 'Period',
    'taxFiling.pickOften': 'Choose',
    'taxFiling.from': 'Starting',
    'taxFiling.fromThen': 'Changed from',
    'taxFiling.pickStart': 'Choose when it starts',
    'taxFiling.remove': 'Remove',
    'taxFiling.removeFor': 'Remove line {n}',
    'taxFiling.add': 'Add how often',
    'taxFiling.addChange': 'Add a change',
    'taxFiling.r.often': 'Choose how often for this line.',
    'taxFiling.r.start':
      'Choose when this line starts: the start it had doesn’t fit how often, or the line before it.',
    'taxFiling.reason': 'Saved on the return page',
    'taxFiling.saved': 'Saved. Recorded as {id}.',
    'taxFiling.same': 'Nothing changed, so nothing was recorded.',
    'taxFiling.save': 'Save',
    'taxFiling.cancel': 'Cancel',
  },
});
