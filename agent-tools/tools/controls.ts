/**
 * Issue 237: continuous controls monitoring, the read tool. The engine is
 * agent-tools/controls/. Read-only: a finding names documents and never
 * changes, holds or blocks one.
 */
import { DUPLICATE_BILL, DUPLICATE_PAYMENT } from '../controls/duplicates';
import { UNSUPPORTED_MANUAL_JE, UNUSUAL_PAIR } from '../controls/journal';
import { PRICE_CREEP } from '../controls/prices';
import { RULES, Rule, controlLog } from '../controls/findings';
import { fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const findingsInput = s.object({
  fromDate: s.date('First day of the period (inclusive).'),
  toDate: s.date('Last day of the period (inclusive).'),
  rules: s.optional(
    s.array(s.enum(RULES, 'A rule to read.'), {
      min: 1,
      max: RULES.length,
      description: `Only these rules (${RULES.join(', ')}); all unless given.`,
    })
  ),
  status: s.optional(
    s.enum(
      ['open', 'all'] as const,
      'open (the default): open findings only; all: dismissed and resolved ones too.'
    )
  ),
  document: s.optional(
    s.string({
      max: 140,
      description:
        'Only the findings whose documents include this one (its name, e.g. PINV-1001).',
    })
  ),
});

export const getControlFindingsTool: ReadTool = {
  name: 'get_control_findings',
  kind: 'read',
  description: `Issue 237, rounds 1 to 3: the controls' findings for a period, deterministic, read-only. A finding never changes, holds or blocks a posting, and you never dismiss one or sign off a period: a person does (the owner or a named approver), on the Control findings page under Month end; ask them. Rules: ${DUPLICATE_BILL}, purchase invoices (posted or draft, not returns) that look like the same supplier bill, \`strength\` exact (a shared supplier's document key, \`facts.matchedBy\`: einvoice, Vietnam's seller's tax code + series + number; peppol, Singapore's supplierDocumentUuid; billNumber, the supplier's bill number, supplierReference, compared as letter and digit runs with leading zeros dropped, keyed by the supplier's tax id or else the party) or likely (the same supplier, party or tax id, the same currency and grand total, seller's dates at most 7 days apart, not naming different purchase receipts or orders; bills are joined transitively); ${DUPLICATE_PAYMENT}, posted payments to one supplier (a party with role Supplier or Both; told by the accounts: Cr cash or bank, Dr a payable) with the same amount at most 3 days apart, at least one leaving money on account; a draft payment is not checked until it is posted. A group is a finding when it has a document dated in fromDate..toDate. ${UNSUPPORTED_MANUAL_JE} (round 2): posted journal entries of origin manual (drafted by create_draft_journal_entry, or a person's UI draft) or unknown, with nothing backing them: no link to a record that is not a journal entry, no line naming a document, no bank line naming it, no stored source file (Opening Entries are left out, counted in population.journalEntries.manualOrUnknown.openingEntries); \`markers\` (and \`facts.markers\`) say what else is unusual: PERIOD_END (the last 3 days of a month or the fiscal year), POSTED_LATE (posted more than 10 days after its date and after its month), ROUND_AMOUNT (a multiple of 1,000, of 1,000,000 in VND), LITTLE_DESCRIPTION (a remark under 10 characters), SELDOM_USED_ACCOUNT (an account with at most 2 documents in the year before; \`facts.seldomUsedAccounts\`), UNUSUAL_PREPARER (the drafter made no other manual entry in the year before), SELF_APPROVED, UNUSUAL_PAIR; most markers first. ${UNUSUAL_PAIR} (round 2): a manual or unknown entry using a (debit, credit) account pair, neither a cash account, that no posted document used in the 365 days before (\`facts.pairs\`); with under 90 days of ledger it is not judged (cannotCheck tooLittleHistory). Both name the entry's origin, drafter, approver and postedOn in \`facts\`; resolved when the entry is cancelled (\`resolvedBy\` names the entry that links it, its replacement). ${PRICE_CREEP} (round 2): a posted purchase invoice line whose net unit price (the discounted amount before tax ÷ quantity, in the bill's currency) rose: JUMP, more than 10% above the median of that supplier's previous up to 3 prices for the item and currency; DRIFT, more than 15% above the oldest price of the 365-day history when it is at least 180 days back; each reason with baseline, risePercent (1 decimal) and impact (the extra on this line, in its currency); \`facts.invoiceDiscountNotSpread\` when the bill also has a discount on its total; resolved by a cancel; lines on Vietnam's generic import item are cannotCheck genericItem. \`status\` open (default) or all (dismissed and resolved too); dismissed: the latest answer on the fingerprint is a person's dismissal (\`answers\`: each finding's full history, with category, note, who, when, \`samePerson\`/\`samePersonAs\` when they approved or drafted a document of it); a new group whose documents include a dismissed finding's names it in \`facts.earlierDismissal\` and is open; resolved: every bill of the group but one cancelled or fully returned, or for payments one cancelled or the supplier's amount on account back to 0 at toDate, with \`resolvedBy\`. Each finding: rule, strength, \`fingerprint\` (stable while its documents and key facts are), status, \`subject\` (each document's name, party, date, currency, amount, state draft/posted/cancelled/returned, a payment's \`unallocated\`), \`facts\`, \`suppliers\` when it spans two supplier records with one tax id, and \`reason\` (en, vi): use it for the owner's sentence. Also \`ruleSet\` (versions and settings), \`population\` (bills and payments examined in the period; \`journalEntries\`: every posted entry in the period by origin class, manual (by agent or person), unknown, imported, recurring and generated (\`by\` the tool, field or entry type), summing to \`total\`, and the manual or unknown ones examined and supported; \`purchaseInvoiceLines\` examined for prices), \`cannotCheck\` per rule, with counts (DUPLICATE_BILL: bills that can't match exactly, noSeriesOrNumber, noSupplierTaxCode, noSupplierBillNumber; UNUSUAL_PAIR: tooLittleHistory; UNSUPPORTED_MANUAL_JE: noPostingTime, unsupported entries whose posting time isn't known, so POSTED_LATE can't be judged; PRICE_CREEP: genericItem) \`counts\` per rule and status (open, dismissed, resolved), always the whole period's; \`digest\`, the sha256 of the period's canonical list (every finding of every status, by fingerprint), the same through any filter; and \`signOffs\` for exactly fromDate..toDate, newest first, each with the list as signed, and \`changedSince\` with \`changes\` (added, removed, changed) when the books moved since. Remedies are the existing tools, each with its own approval: discard a draft, cancel or return a posted bill, a refund or settlement for money on account.`,
  input: findingsInput,
  async run(ctx, args: InferShape<typeof findingsInput.shape>) {
    if (args.toDate < args.fromDate)
      throw fieldError(
        'toDate',
        `must be on or after fromDate (${args.fromDate})`
      );
    return controlLog(ctx.fyo, {
      fromDate: args.fromDate,
      toDate: args.toDate,
      ...(args.rules ? { rules: args.rules as Rule[] } : {}),
      ...(args.status ? { status: args.status } : {}),
      ...(args.document ? { document: args.document } : {}),
    });
  },
};
