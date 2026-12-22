/**
 * Pacioli (issue 265, task co1 round 2 step 2): what the owner states for a
 * cooperative's fiscal year. One kind so far: "this entry was the year's
 * distribution", for a distribution an accountant posted as an ordinary
 * journal entry. That entry then counts wherever a posted distribution
 * does, so members aren't credited twice.
 *
 * Whether the entry still stands is read each time, never stored: a
 * statement about a cancelled entry has lapsed.
 */
import type { Fyo } from 'fyo';
import { readStatementValue } from 'models/cooperative/statementValues';
import { ModelNameEnum } from 'models/types';

export const COOP_YEAR_STATEMENT = 'CooperativeYearStatement';
export const DISTRIBUTION_ENTRY = 'distribution-entry';

export interface NamedDistribution {
  /** The row, and the approver action that made it. */
  row: string;
  change: string;
  fiscalYear: string;
  entry: string;
  approverId: string;
  reason: string;
  /** The entry was cancelled since, so the statement no longer counts. */
  lapsed: boolean;
}

/** The owner's named distributions not withdrawn, oldest first. */
export async function namedDistributions(
  fyo: Fyo,
  fiscalYear?: string
): Promise<NamedDistribution[]> {
  if (!fyo.schemaMap[COOP_YEAR_STATEMENT]) return [];
  const rows = (await fyo.db.getAllRaw(COOP_YEAR_STATEMENT, {
    fields: ['name', 'fiscalYear', 'entry', 'approverId', 'reason', 'actionId'],
    filters: {
      kind: DISTRIBUTION_ENTRY,
      withdrawn: false,
      ...(fiscalYear ? { fiscalYear } : {}),
    },
  })) as Record<string, unknown>[];
  const out: NamedDistribution[] = [];
  for (const r of rows.sort((a, b) => Number(a.name) - Number(b.name))) {
    const entry = String(r.entry ?? '');
    const live = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
      filters: { name: entry, submitted: true, cancelled: false },
    })) as unknown[];
    out.push({
      row: String(r.name),
      change: String(r.actionId ?? ''),
      fiscalYear: String(r.fiscalYear ?? ''),
      entry,
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
      lapsed: !live.length,
    });
  }
  return out;
}

/**
 * The fiscal years whose list of costs by side names the account. A list is
 * kept by the account's name, so a rename would leave it out (core-dev).
 */
export async function costListYearsNaming(
  fyo: Fyo,
  account: string
): Promise<string[]> {
  if (!fyo.schemaMap[COOP_YEAR_STATEMENT]) return [];
  const rows = (await fyo.db.getAllRaw(COOP_YEAR_STATEMENT, {
    fields: ['fiscalYear', 'value'],
    filters: { kind: 'cost-list', withdrawn: false },
  })) as Record<string, unknown>[];
  const years = rows
    .filter((r) =>
      readStatementValue('cost-list', r.value)?.items.some(
        (i) => i.account === account
      )
    )
    .map((r) => String(r.fiscalYear ?? ''));
  return [...new Set(years)].sort();
}
