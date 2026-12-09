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
    'status.partly-posted': 'Partly posted',
    'status.stale': 'Changed since request',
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
    'lapsed.batchTitle':
      'This batch cannot post: one of its drafts was discarded after its submit was refused.',
    'lapsed.what': '{document} was discarded {at} by {by}.',
    'lapsed.whatAt': '{document} was discarded {at}.',
    'lapsed.batchWhole':
      'A batch lapses whole: its other drafts post only under a new batch or approval.',
    'lapsed.next':
      'The decision and its signature stay as they were. To post, a new approval is needed.',
    'lapsed.refusals': 'The refused submits:',
    'lapsed.refused': '{at}, {document}: {code}: {message}',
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
    'rnb.unattributed': 'Not explained by a receipt',
    'rnb.unattributedNone':
      'Every entry on the account is explained by a receipt.',
    'rnb.unattributedHelp':
      'Entries on the account that no receipt explains: an invoice billed without a receipt, or a journal entry.',
    'rnb.toStockTie': 'Stock and the ledger',
    // r30 (#45): a party's statement; what is overdue.
    'nav.overdue': 'Overdue',
    // #91: donors and acknowledgment letters.
    'nav.donors': 'Donors',
    'donors.title': 'Donors',
    'donors.intro':
      'Contributions by donor for a calendar year, the value of goods or services given in return, and the acknowledgment letters US donors need (IRS Publication 1771). Nothing here posts or changes a document.',
    'donors.preview': 'Preview: review with a US tax preparer',
    'donors.year': 'Year',
    'donors.check.title': 'Letters to send',
    'donors.check.help':
      'A letter is needed for a contribution of 250 or more, and a disclosure for a contribution over 75 when the donor got something in return.',
    'donors.check.ok': 'Nothing to send for {year}.',
    'donors.check.needsAck': 'needs a letter',
    'donors.check.needsDisclosure':
      'needs a disclosure of the {value} given in return',
    'donors.none':
      'No contributions in {year}. Ask your agent to mark the income accounts that hold donations as contribution accounts.',
    'donors.status.due': 'Letter due',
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
    'signedPosting.same': 'The draft still posts exactly this.',
    // #87 S4 (lead r173): over "It doesn't post as it stands": the content.
    'signedPosting.sameContent':
      'The draft is unchanged since the request: these are still its lines.',
    'signedPosting.partyNote':
      'The signed rows name the document’s party on each account.',
    'signedPosting.differsTitle': 'The draft now posts differently.',
    'signedPosting.differs':
      '{account}: approved {approved}, now {now}. This approval is stale: ask the agent to request approval again.',
    'signedPosting.pricingTitle':
      'Posting would refuse this draft as it stands.',
    'signedPosting.pricing':
      'Its rows are the same, but its pricing or loyalty redemption changed since the request: {why}. This approval is stale: ask the agent to update the draft and request approval again.',
    'batch.itemState.missing': 'deleted',
    'batch.itemState.cancelled': 'cancelled',
    'batch.itemState.submitted': 'already posted',
    'batch.itemState.changed': 'changed since the request',
    'batch.itemState.postsDifferently': 'posts differently',
    'batch.itemState.pricingChanged': 'pricing changed',
    'drift.rule.gone': 'pricing rule {rule} on {item} no longer exists',
    'drift.rule.off': 'pricing rule {rule} on {item} is switched off',
    'drift.rule.couponOnly':
      'pricing rule {rule} on {item} now applies only with a coupon code',
    'drift.rule.changed':
      'pricing rule {rule} on {item} changed since the draft',
    'drift.rule.notApplicable':
      'pricing rule {rule} no longer applies to {item} (dates, quantity or amount)',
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
    'batch.notCurrent':
      'Documents changed since the request: {count}. Approving will be refused; ask the agent to request again.',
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
    'doc.unbalancedShort': 'Does not balance',
    'doc.cancel':
      'CANCEL: approving writes reversing ledger entries for everything below.',
    'doc.post': 'Approving posts this draft to the ledger exactly as shown.',
    'doc.lines': 'Ledger lines',
    'doc.linesIn': 'Ledger lines (amounts in {currency})',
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
    'partial.writeoff':
      'Write-off or payment taxes are not itemised in these lines.',
    'partial.discount': 'Discounts are not itemised in these lines.',
    'partial.foreign':
      'Foreign-currency lines are shown in the document currency.',

    'field.date': 'Date',
    'field.entryType': 'Entry type',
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
    'field.referenceId': 'Reference id',
    'field.clearanceDate': 'Clearance date',
    'field.writeoff': 'Write-off',
    'field.returnAgainst': 'Return against',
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
    'decide.confirmTitle': 'Confirm: {decision} {id}?',
    'decide.confirmBatch':
      '{documents}. Total debit {debit}, total credit {credit}.',
    'decide.confirmSingle': '{schemaName} {name}.',
    'decide.confirmReason': 'Reason: {reason}',
    'decide.confirmApprove': 'Yes, approve',
    'decide.confirmReject': 'Yes, reject',
    'decide.cancel': 'Go back',
    'decide.sending': 'Sending…',
    'decide.recorded': 'Recorded: {decision} by {who} ({kind}).',
    'decide.replayed': 'This was already decided; nothing changed.',
    'decide.refused': 'The server refused the decision: {message}',
    'decide.already': 'Already decided; it cannot be decided again here.',
    'decide.notPending':
      'This request is {status}; only a pending request can be decided.',

    'review.documents': 'Documents',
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
    'decide.quick.keep': 'Keep the invoice: it shouldn’t be cancelled',
    'decide.needRejectReason': 'Say in your own words why you reject it.',
    'decide.approveCancel': 'Approve the cancellation',
    'decide.keepInvoice': 'Keep the invoice',
    'decide.confirmApproveCancel': 'Yes, cancel it',
    'decide.confirmKeep': 'Yes, keep the invoice',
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
    'decide.needKeepReason': 'Say in your own words why you keep the invoice.',
    'decide.keepReasonOnApprove': 'That reason is for keeping the invoice.',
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
    'pl.compareRange':
      'Comparison: {from} to {to}, its periods as the server gives them.',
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
    'chart.title': 'This fiscal year',
    'chart.range':
      '{from} to {to}, in {currency}. From the profit and loss and the bank ledgers.',
    'chart.notStarted': 'The fiscal year has not started yet.',
    'chart.incomeExpense': 'Income and expenses by month',
    'chart.legend': 'Legend',
    'chart.income': 'Income',
    'chart.expense': 'Expenses',
    'chart.expenseHatched': 'Expenses (hatched)',
    'chart.figures': 'Show the figures',
    'chart.month': 'Month',
    'chart.netByMonth': 'Net profit by month',
    'chart.netHint': 'Above the line: profit. Below it: loss.',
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
    'statement.columns': 'Columns',
    'statement.columns.none': 'One column',
    'statement.columns.monthly': 'By month',
    'statement.columns.quarterly': 'By quarter',
    'statement.columns.yearly': 'By year',
    'statement.columns.costCenter': 'By cost centre',
    'statement.columns.project': 'By project',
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
    'home.fiscalYear': 'fiscal year',
    'home.waiting': 'Waiting for approval',
    'home.waitingCount': '{what} waiting',
    // #86 S4 (lead r173): how many of them changed since the request.
    'home.waitingCountChanged':
      '{what} waiting, {changed} of them changed since the request',
    'home.bankHidden.one':
      '{count} bank account with nothing in it yet isn’t shown.',
    'home.bankHidden.other':
      '{count} bank accounts with nothing in them yet aren’t shown.',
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
    'home.bank': 'Bank accounts',
    'home.allBank': 'All bank lines',
    'home.activity': 'The agent’s latest actions',
    'home.allActivity': 'All activity',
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
    'settles.label': 'Settles',
    'settles.party': 'All for {party}',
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
    'bank.truncated': 'The first {shown} of {total} lines are shown.',
    // issue 109 (ui r141): the VAT return 01/GTGT page.
    'nav.vatReturn': 'VAT return (01/GTGT)',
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
    'vatReturn.refused.notVietnam': 'The VAT return 01/GTGT is for a Vietnamese company on Circular 133 only.',
    'vatReturn.ticked': 'Yes (ticked)',
    'vatReturn.notTicked': 'No',
    'vatReturn.period': '{declares}, {from} – {to}, in {currency}',
    'vatReturn.col.indicator': 'Indicator',
    'vatReturn.col.label': 'Line',
    'vatReturn.col.value': 'Amount',
    'vatReturn.source.ledger': 'From the ledger (1331 less 33311 the day before the period)',
    'vatReturn.source.stated': 'As stated',
    'vatReturn.source.statedOver': 'As stated (the ledger gives {amount})',
    'vatReturn.secondary': 'Secondary source',
    'vatReturn.secondaryTitle': 'Lines from a secondary source',
    'vatReturn.secondaryWhy': '{lines} include the 8% sales (net {net}, VAT {vat}) with their reduced tax: the form has no 8% line. Putting them there follows a secondary source (MISA’s help), not the signed text: check it.',
    'vatReturn.notFilledTitle': 'What the books don’t tell (not filled)',
    'vatReturn.notFilled.23a': 'Imports: the books don’t mark an imported purchase, and VAT paid at customs (33312) is on no purchase invoice, so it shows as a ledger difference on 1331.',
    'vatReturn.notFilled.32b': 'Sales not counted in the VAT taxable price (note 3): the books don’t tell them apart, so 0 in [27].',
    'vatReturn.notFilled.34a': 'Sales outside the scope of VAT law (note 4): the books don’t tell them apart, so 0 in [34].',
    'vatReturn.ledgerTitle': 'The tie to the ledger',
    'vatReturn.ties': 'Ties to the ledger',
    'vatReturn.differs': 'Differs from the ledger',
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
    'vatReturn.issue.ledgerDiffers': 'The ledger differs from the return: see the tie to the ledger.',
    // issue 99 (task 99): Schedule C.
    'nav.scheduleC': 'Schedule C',
    'scheduleC.title': 'Schedule C (Form 1040)',
    'scheduleC.preview': 'Preview: review with a US preparer. Not a filing. Pacioli never files a tax return.',
    'scheduleC.year': 'Tax year',
    'scheduleC.print': 'Print',
    'scheduleC.received1099Help': 'The 1099-NEC and 1099-K forms you received for the year: their totals, as on the forms. The books record none; they are listed against line 1, never booked.',
    'scheduleC.nec': '1099-NEC total',
    'scheduleC.k': '1099-K total',
    'scheduleC.apply': 'Apply',
    'scheduleC.badAmount': 'Type an amount such as 5000.00, or leave it empty.',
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
    'scheduleC.notTie': '{amount} is not explained. Tell your accountant.',
    'scheduleC.unmappedTitle': 'Accounts on no line',
    'scheduleC.unmappedWhy': 'Pacioli doesn’t guess these: the agent sets their line (set_account_schedule_c_line), or the preparer places them.',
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
    'scheduleC.received1099Total': 'Together {total}, against gross receipts (line 1) of {line1}.',
    'scheduleC.received1099Why': 'From the forms you received, as typed. A 1099-K counts card and app payments gross (refunds, fees and sales tax included), so it may differ from line 1.',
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
    'orgType.tt133': 'Small or medium enterprise (Circular 133/2016)',
    'orgType.tt99': 'Enterprise on Circular 99/2025',
    'orgType.micro': 'Micro-enterprise (Circular 58/2026)',
    'orgType.household': 'Household business (Circular 152/2025)',
    'orgType.cooperative': 'Cooperative (Circular 71/2024)',
    'orgType.sole-proprietor': 'Sole proprietor or single-member LLC',
    'orgType.partnership': 'Partnership or multi-member LLC',
    'orgType.s-corp': 'S corporation',
    'orgType.c-corp': 'C corporation',
    'orgType.nonprofit': 'Nonprofit',
    'setup.orgType': 'Organization type',
    'setup.orgTypeNotYet': '{type}: not yet (issue {issue})',
    'setup.chartOfType': 'Chart of accounts: {chart}. The type decides it.',
    'setup.issue.typeNoPack': 'This type has no pack in Pacioli yet. Choose one that has.',
    'setup.issue.typeRequired': 'Choose the organization type.',
    'settings.orgType.title': 'Organization type',
    'settings.orgType.what': 'It decides the chart of accounts. A change replaces the chart with the type’s, only while nothing is posted and no record uses its accounts.',
    'settings.orgType.state': 'Now: {type}',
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
    'forms.statement.trialBalanceTT133': 'trial balance (TT133)',
    'forms.tie.columns': 'Line {line}: {leftColumn} is {leftAmount} and {rightColumn} is {rightAmount}, a difference of {difference}.',
    'forms.pdf': 'Save as PDF',
    'credentials.read.form': 'Statutory form {form}',
    'credentials.read.formPdf': 'Statutory form {form} (PDF)',
    'vat.title': 'VAT invoice lists',
    'vat.kind.sales': 'Sales (bán ra)',
    'vat.kind.purchase': 'Purchases (mua vào)',
    'vat.accounts': 'VAT read from {accounts}',
    'vat.col.rate': 'Rate',
    'vat.col.invoices': 'Invoices',
    'vat.col.net': 'Net',
    'vat.col.vat': 'VAT',
    'vat.col.invoice': 'Invoice',
    'vat.col.number': 'Series / number',
    'vat.col.taxId': 'Tax code',
    'vat.return': 'credit note',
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
    'credentials.owner.change': 'Change the name',
    'credentials.owner.set': 'Set the name',
    'credentials.owner.name': 'Full name',
    'credentials.owner.save': 'Save the name',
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
    'home.monthEnd': 'Month end',
    'docPage.fromQuote': 'Made from quote',
    'settings.log.more': 'Show older',
    'close.title': 'Month end',
    'close.intro':
      'Check what is still open in a period, then close the books up to its last day. Nothing dated on or before the closing date can be posted or cancelled until an approver reopens it.',
    'close.lockedTo': 'The books are closed up to {date}, that day included.',
    'close.notLocked': 'The books are not closed for any period yet.',
    'close.lastChange': 'Last change by {who} at {at}: {reason}',
    'close.check.title': 'Before closing: what is still open',
    'close.ready':
      'Ready to close {from} – {to}: nothing open, and the trial balance balances.',
    'close.notReady': 'Not ready to close {from} – {to}. Open: {count}.',
    'close.item.drafts': 'Drafts not posted: {count}',
    'close.item.drafts.ok': 'No drafts left unposted.',
    'close.item.approvals': 'Approvals still open: {count}',
    'close.item.approvals.ok': 'No approvals still open.',
    'close.item.bank': 'Bank statement lines not reconciled: {count}',
    'close.item.bank.ok': 'Every bank statement line is reconciled.',
    'close.item.trialBalance': 'The trial balance does not balance.',
    'close.item.trialBalance.ok': 'The trial balance balances.',
    'close.drafts': 'Drafts dated in the period: {count}',
    'close.approvals': 'Approvals still open for the period: {count}',
    'close.batchInPeriod': 'documents in the period: {count}',
    'close.bank': 'Bank statement lines not reconciled: {count}',
    'close.col.document': 'Document',
    'close.col.description': 'Description',
    'close.openBank': 'Open the bank page',
    'close.tbBalanced': 'The trial balance for the period balances.',
    'close.tbNotBalanced': 'The trial balance for the period does not balance.',
    'close.openTb': 'Open the trial balance',
    'close.yearEnd':
      "{date} is the fiscal year's last day. Closing entries posted: {posted}. Closing entries in draft: {drafts}.",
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
    'quotes.back': '← All quotes',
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
    'forms.choose': 'Form',
    'forms.notApplies': 'not for this company',
    'forms.asOf': 'As of',
    'forms.preview':
      'Preview, needs local review: check every figure against its trace before you file it.',
    'forms.col.line': 'Line',
    'forms.col.code': 'Code',
    'forms.col.note': 'Note',
    'forms.col.trace': 'Where it comes from',
    'forms.showTrace': 'Show where it comes from',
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
    'tax.intro':
      "The tax templates invoice lines name: each row's account and rate, where a template is used, and its changes. Read-only here.",
    'tax.total': 'Total {rate}',
    'tax.frozen': 'Frozen: used on a posted document',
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
    'unit.lineStock': '{quantity} at {rate} in the stock unit',
    'forms.tie.title':
      'This form does not tie: check the figures before you file it.',
    'forms.tie.line':
      '{column}: line {left} is {leftAmount} and line {right} is {rightAmount}, a difference of {difference}.',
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
      'Nonprofit (net assets): for an association or charity. Net assets instead of equity, and the Statement of activities and Statement of financial position. The chart can’t be changed later.',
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
    'nav.assets': 'Fixed assets',
    'nav.schedules': 'Prepaid & deferred',
    'tie.account': 'Account',
    'tie.ledger': 'Ledger',
    'tie.difference': 'Difference',
    'assets.title': 'Fixed asset register',
    'assets.intro':
      'Fixed assets as at a date: cost, accumulated depreciation, net book value, and how the register ties to the ledger.',
    'assets.asOf': 'As at',
    'assets.none': 'No fixed assets in the register as at {date}.',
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
    'loyalty.expires': 'Expires',
    'loyalty.invoiceTotal': 'Invoice total',
    'loyalty.state.active': 'Redeemable',
    'loyalty.state.expired': 'Expired',
    'loyalty.state.redeemed': 'Redeemed',
    'loyalty.state.later': 'After the date',
    'loyalty.pointsLink': 'Loyalty points',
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
    'stock.ledger.intro':
      'Every stock entry in valuation order: what came in or went out, the value it adds, and the balance after it.',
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
    'stock.tie.accounts': 'Stock in hand accounts',
    'stock.col.location': 'Location',
    'stock.col.value': 'Value',
    'stock.col.date': 'Date',
    'stock.col.valueChange': 'Value in or out',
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
    'till.section.loyaltyValue': '{points} points · {amount}',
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
    'till.sessions.status': 'Status',
    'till.sessions.all': 'All',
    'till.sessions.none': 'No till sessions.',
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
    'till.session.closedBy': 'Counted and closed by {name}, {at}.',
    'till.session.cashAccount': 'Cash account: {account}.',
    'till.session.superseded':
      'Batch {batch} was replaced by a newer request and can no longer be decided. The one to decide:',
    'till.session.asked': 'Asked for approval again:',
    'till.session.requestAgain': 'Ask for approval again',
    'till.session.againHelp':
      'The session’s batch can no longer post as it is (it changed, was rejected, or was approved with an earlier approver key). Ask again: the new batch takes the session’s drafts as they are now, and the old one is set aside.',
    // #21 r33: the till routes (master b4224dc3).
    // r44: the core's default payment methods and unit, in words.
    'till.method.Cash': 'Cash',
    'till.method.Bank': 'Bank',
    'till.method.Transfer': 'Transfer',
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
    'till.close.nothing':
      'Nothing was sold in this session: closing it asks for no approval and posts nothing.',
    'till.close.nothingCounted': 'Counted: {amount}.',
    'till.close.sendEmpty': 'Close the session',
    'till.close.confirmBodyEmpty':
      'The session ends now: a sale after this goes to the next session. Nothing was sold and the count is even, so there is nothing to approve or post; the count is recorded.',
    'till.close.closedEmpty':
      'Session {session} is closed. Nothing was sold and the count ({amount}) is even, so there is nothing to approve or post.',
    'till.close.toSession': 'The session',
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
    'till.refusal.COUNT_RECORDED':
      'This session was counted already, with another count. The recorded count stands: ask again with it.',
    'till.refusal.DIFFERENCE_CHANGED':
      'The difference changed since the check (a sale or a return was recorded meanwhile). Check the count again, then close.',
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
      'Each budget against the books, by account and month. The agent sets budgets (set_budget); this page shows them and changes nothing.',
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
    'budgets.cumulative': 'Running total',
    'budgets.help':
      'Actual is the ledger’s movement in each month, in the account’s own direction (expense and asset: debit − credit; income, liability and equity: credit − debit). Variance = actual − budget: above zero is over budget, below zero under budget. A group is the sum of its accounts. Year-end closing entries are left out of income and expense, as in the profit and loss.',
    'budgets.balanceSheetNote':
      'For balance sheet accounts (assets, liabilities, equity), actual is the net movement in the period, not the balance.',
    'budgets.subtree': 'Only {account} and the accounts under it.',
    'budgets.allAccounts': 'Show all accounts',
    'budgets.noRows':
      'Nothing is budgeted or recorded on these accounts in these months.',
    'budgets.narrow':
      'On a narrow screen each account shows its totals for the months chosen. Choose up to three months to see them month by month.',
    'budgets.account': 'Account',
    'budgets.monthsEach': '{figure} by month',
    'budgets.monthsRunning': '{figure}, running total by month',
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
    'budgets.over': 'over budget by {amount}',
    'budgets.under': 'under budget by {amount}',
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
      'Nothing approved has changed, so the approval still holds. Ask the agent to enable the account again (set_account_disabled), then post. Or ask it to discard the draft: the approval then lapses.',
    'disabled.whatBatch':
      'Nothing approved has changed, so the batch’s approval still holds. Ask the agent to enable the account again (set_account_disabled), then post. Or ask it to discard the draft: the whole batch then lapses, and its other documents need a new request.',
    'disabled.whatPending':
      'Approving is refused while the account is disabled. Ask the agent to enable it again (set_account_disabled), or to change the draft.',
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
    'forms.statement.gstr3b': 'GSTR-3B',
    // #47: sales and purchase orders.
    'nav.orders': 'Orders',
    'docType.SalesOrder': 'Sales order',
    'docType.PurchaseOrder': 'Purchase order',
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
    'orders.back': '← Orders',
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
    'draft.issue.itemTwice':
      'This item is on line {n} already, with the same cost centre and project: combine the lines, or give this one its own cost centre or project.',
    'dims.refused.group':
      'That cost centre is a group: choose one of the centres under it.',
    'dims.refused.disabled': 'That cost centre is disabled.',
    'dims.refused.projectClosed': 'That project is closed.',
    'dims.refused.projectDisabled': 'That project is disabled.',
    'dims.refused.balanceSheet':
      'A cost centre or project goes only on an income or expense line; this line’s account is neither.',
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
    'cashiers.title': 'Cashiers',
    'cashiers.intro':
      'Each cashier signs in to the till with their own sign-in. Only the till opens with it: no approvals, no books. You can revoke one at any time.',
    'cashiers.list': 'This company’s cashiers',
    'cashiers.none':
      'No cashiers yet. Until you add one, the till opens only with your sign-in.',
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
    'nav.group.books': 'Books',
    'nav.group.manage': 'Manage',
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
      'In RealTimeX: keep it in RealTimeX secrets, and give the agent the item’s name.',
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
      'With one company and no cashiers, Pacioli answers calls on this computer without any key, so the link keeps no one out until you add a company or a cashier.',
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
    'inbox.atTill': 'at the till',
    'inbox.daysAgo.one': '{count} day ago',
    'inbox.daysAgo.other': '{count} days ago',
    'inbox.posted': 'Posted {posted} of {documents}',
    'inbox.agentNote': 'Agent:',
    'inbox.tillSession': 'Till closing',
    'inbox.shown': 'Showing {shown} of {total}',
    'inbox.showMore': 'Show more',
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
    'settings.zone.state': 'Now: {zone}',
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
    'restrictions.status.open': 'Open (something left)',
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
    'restrictions.refusal.RESTRICTION_DISABLED': '"{restriction}" is retired.',
    'restrictions.refusal.RESTRICTION_NOT_FOUND':
      '"{restriction}" doesn\'t exist.',
    'restrictions.refusal.PACK_REQUIRED':
      'Donor restrictions are for a company on the US nonprofit chart.',
    'draft.col.donorRestriction': 'Donor restriction',
    'draft.restrictionNone': 'Without donor restrictions',
  },
});
