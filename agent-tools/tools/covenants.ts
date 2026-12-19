/**
 * Issue 241, round 2: the owner's covenant sets, read. The owner saves them
 * on the approver surface (POST /api/approvals/settings `covenants`); the
 * agent reads them here and never saves one (set_covenants is owner-only).
 */
import { covenantSetsRead, withoutRow } from '../covenants';
import { s } from '../spec';
import { ReadTool } from '../types';

const covenantsInput = s.object({});

export const getCovenantsTool: ReadTool = {
  name: 'get_covenants',
  kind: 'read',
  description:
    "Issue 241: the owner's covenant sets, one per lender, read-only. Each set: `lender`, `covenants` (each {measure: currentRatio, quickRatio, debtToEquity, dscr or minimumCash; comparator >= or <=; threshold, a decimal string: a ratio, or an amount for minimumCash; testFrequency monthly, quarterly or annually; basis totalLiabilities or borrowings for debtToEquity}), the account lists as saved (`loanAccounts`, `interestAccounts`, and `incomeTaxAccounts`, `depreciationAccounts`, `amortisationAccounts`, null when not named: the lender pack's defaults apply), `leaves` (each named list expanded to its leaf accounts, so a group's later children count), `nextTwelveMonthsDebtService` (the owner's stated schedule, or null), `note`, and the set's version: `actionId` (the approver action that saved it) and `savedOn`. A set with no covenants is a lender no longer tested. Only the owner saves a set (POST /api/approvals/settings `covenants`); never ask a Delegate to.",
  input: covenantsInput,
  async run(ctx) {
    const sets = await covenantSetsRead(ctx.fyo);
    return {
      count: sets.length,
      sets: sets.map(withoutRow),
    };
  },
};
