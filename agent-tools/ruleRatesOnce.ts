/**
 * Issue 378, once per company file: from this version on, the rules count
 * foreign documents at the books' rate (ruleForeign.ts). The same signed rule
 * asks for more than before, so, as in ruleMoneyOnce.ts:
 * - **an older Pacioli may not open the file again** (`minAppVersion`): it
 *   would count a false rate, and post what this one held;
 * - the moment is kept, as an audit record. A foreign document approved
 *   before it was judged with less, so it is added up again at posting.
 * Both in one transaction. Nothing in a file without rules.
 */
import type { Fyo } from 'fyo';
import { MIN_APP_VERSION } from 'backend/database/neededVersion';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { needVersion, RATES_NEED } from './needVersion';
import { hasRules } from './ruleMoneyOnce';

const SOURCE = 'pacioli:issue-378';

/** When this file's rules began to count at the books' rate; null: not yet. */
export async function ratesCountedSince(fyo: Fyo): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['created'],
    filters: {
      kind: 'SettingChanged',
      source: SOURCE,
      targetType: ModelNameEnum.SystemSettings,
      targetName: MIN_APP_VERSION,
    },
    orderBy: 'created',
    order: 'asc',
    limit: 1,
  })) as { created: unknown }[];
  const at = new Date(String(rows[0]?.created));
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** Raises and marks, once. Returns the moment, or null without rules. */
export async function countRatesOnce(fyo: Fyo): Promise<string | null> {
  const had = await ratesCountedSince(fyo);
  if (had) {
    // Marked by a build numbered before the release: raised once it is.
    await needVersion(fyo, RATES_NEED);
    return had;
  }
  if (!(await hasRules(fyo))) return null;
  await withDbTransaction(fyo, async () => {
    await needVersion(fyo, RATES_NEED);
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `rules-count-rates-${Date.now()}`,
        run: SOURCE,
        source: SOURCE,
        kind: 'SettingChanged',
        targetType: ModelNameEnum.SystemSettings,
        targetName: MIN_APP_VERSION,
        after: JSON.stringify({ needs: RATES_NEED }),
        note: "Approval rules count foreign documents at no more than 5 percent below the books' rate (issue 378).",
      })
      .sync();
  });
  return ratesCountedSince(fyo);
}
