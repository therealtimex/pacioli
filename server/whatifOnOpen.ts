/**
 * Issue 234 (round 1): at boot, each open company's what-if copies not used
 * for PACIOLI_WHATIF_TTL_DAYS go, each an AuditRecord WhatIfRemoved in its
 * books, and what a crash left mid-copy goes too
 * (agent-tools/whatif/registry.ts expireCopies). Never stops the start.
 */
import { runInCompany } from '../agent-tools/companyContext';
import { serialized } from '../agent-tools/invoke';
import { expireCopies, whatIfTtlDays } from '../agent-tools/whatif/registry';
import { companies } from './companies';

export async function expireWhatIfCopies(): Promise<void> {
  for (const company of companies()) {
    const fyo = company.fyo();
    if (!fyo) continue;
    try {
      const removed = await runInCompany(company, () =>
        serialized(() => expireCopies(fyo, company.id))
      );
      if (removed.length)
        console.log(
          `[pacioli] company ${company.id}: what-if copies ${removed.join(
            ', '
          )} removed (not used for ${whatIfTtlDays()} days)`
        );
    } catch (e) {
      console.error(
        `[pacioli] company ${company.id}: what-if copies not checked for expiry:`,
        e
      );
    }
  }
}
