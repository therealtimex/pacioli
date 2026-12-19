/**
 * Issue 237: continuous controls monitoring, the read tool. The engine is
 * agent-tools/controls/. Read-only: a finding names documents and never
 * changes, holds or blocks one.
 */
import { DUPLICATE_BILL, DUPLICATE_PAYMENT } from '../controls/duplicates';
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
      'open (the default): open findings only; all: resolved ones too.'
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
  description: `Issue 237, round 1: the controls' findings for a period, deterministic, read-only. A finding never changes, holds or blocks a posting, and you never dismiss one: a person does (round 3). Rules: ${DUPLICATE_BILL}, purchase invoices (posted or draft, not returns) that look like the same supplier bill, \`strength\` exact (a shared supplier's document key, \`facts.matchedBy\`: einvoice, Vietnam's seller's tax code + series + number; peppol, Singapore's supplierDocumentUuid; billNumber, the supplier's bill number, supplierReference, compared as letter and digit runs with leading zeros dropped, keyed by the supplier's tax id or else the party) or likely (the same supplier, party or tax id, the same currency and grand total, seller's dates at most 7 days apart, not naming different purchase receipts or orders; bills are joined transitively); ${DUPLICATE_PAYMENT}, posted payments to one supplier (a party with role Supplier or Both; told by the accounts: Cr cash or bank, Dr a payable) with the same amount at most 3 days apart, at least one leaving money on account; a draft payment is not checked until it is posted. A group is a finding when it has a document dated in fromDate..toDate. \`status\` open (default) or all; resolved: every bill of the group but one cancelled or fully returned, or for payments one cancelled or the supplier's amount on account back to 0 at toDate, with \`resolvedBy\`. Each finding: rule, strength, \`fingerprint\` (stable while its documents and key facts are), status, \`subject\` (each document's name, party, date, currency, amount, state draft/posted/cancelled/returned, a payment's \`unallocated\`), \`facts\`, \`suppliers\` when it spans two supplier records with one tax id, and \`reason\` (en, vi): use it for the owner's sentence. Also \`ruleSet\` (versions and settings), \`population\` (bills and payments examined in the period), \`cannotCheck\` (bills that can't match exactly: noSeriesOrNumber, noSupplierTaxCode, noSupplierBillNumber) and \`counts\` per rule and status, always the whole period's. Remedies are the existing tools, each with its own approval: discard a draft, cancel or return a posted bill, a refund or settlement for money on account.`,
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
