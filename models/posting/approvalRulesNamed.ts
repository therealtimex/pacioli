/**
 * Issue 359: whether this company file has approval rules, as far as the
 * core has to know. The rules themselves, their signatures and what they ask
 * for are the approval store's (agent-tools/approvalRules.ts).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

/** What records a version of the rules it was made under. */
const NAMING_TABLES = ['AgentApproval', 'AgentApprovalBatch', 'ApproverAction'];

/** A version as something names it, which may be no version at all. */
export interface NamedPair {
  version: unknown;
  hash: unknown;
}

/** Each version and hash that decisions and recorded changes name. */
export async function namedRulesVersions(fyo: Fyo): Promise<NamedPair[]> {
  const named: NamedPair[] = [];
  for (const table of NAMING_TABLES) {
    const pairs = (await fyo.db.getAllRaw(table, {
      fields: ['rulesVersion', 'rulesHash'],
      groupBy: ['rulesVersion', 'rulesHash'],
      orderBy: ['rulesVersion', 'rulesHash'],
      order: 'asc',
    })) as { rulesVersion: unknown; rulesHash: unknown }[];
    // A row that names none has 0, or nothing if it is older than the column.
    for (const { rulesVersion: version, rulesHash: hash } of pairs)
      if (version || hash !== null) named.push({ version, hash });
  }
  return named;
}

/** Whether the company has, or had, approval rules. Signed or not. */
export async function hasApprovalRules(fyo: Fyo): Promise<boolean> {
  const rows = await fyo.db.getAllRaw(ModelNameEnum.ApprovalRuleSet, {
    fields: ['name'],
    limit: 1,
  });
  return rows.length > 0 || (await namedRulesVersions(fyo)).length > 0;
}
