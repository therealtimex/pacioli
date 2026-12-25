/**
 * Issue 375, once per company file: from this version on, the rules on
 * payments count journal entries that move money. The same signed rule asks
 * for more than before, so:
 * - **an older Pacioli may not open the file again** (`minAppVersion`): it
 *   would read the same rule more narrowly, and post what this one held;
 * - requests for entries made within the longest window a rule can have
 *   are counted again (`recountEntries`), so they add up by their parties;
 * - the moment is kept, as the audit record of the raise. Decisions made
 *   before it were judged with less, so they are judged again in full at
 *   posting; the rules' page tells the owner once.
 * All three in one transaction, and the record is the one mark of "done".
 * Until it is there, the rules can't be trusted (`rulesInForce` refuses).
 */
import type { Fyo } from 'fyo';
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { Version } from 'utils/version';
import { MAX_TOGETHER } from './approvalRuleShape';
import { recountEntries } from './ruleTogether';

/** The release whose rules count money (a test asks the changelog). */
export const MONEY_NEED = '0.4.56';
const SOURCE = 'pacioli:issue-375';
const DAY = 86_400_000;

/**
 * `minAppVersion` at least MONEY_NEED, or this very version while it is
 * numbered below it (before the release), so no older Pacioli opens it.
 */
async function raiseNeeded(
  fyo: Fyo
): Promise<{ before: string; after: string }> {
  const rows = await fyo.db.getSingleValues({
    fieldname: MIN_APP_VERSION,
    parent: ModelNameEnum.SystemSettings,
  });
  const before = rows[0]?.value ? String(rows[0].value) : '0.0.0';
  const needs = Version.gt(MONEY_NEED, RUNNING) ? RUNNING : MONEY_NEED;
  const after = Version.gt(needs, before) ? needs : before;
  if (after !== before) {
    await fyo.db.update(ModelNameEnum.SystemSettings, {
      [MIN_APP_VERSION]: after,
    });
    await fyo.singles.SystemSettings?.set(MIN_APP_VERSION, after);
  }
  return { before, after };
}

/** When this file's rules began to count money, or null: not yet. */
export async function moneyCountedSince(fyo: Fyo): Promise<string | null> {
  return (await moneyMark(fyo))?.since ?? null;
}

/**
 * The mark: when, and the rules in force then (their stored name), whose
 * owner is told until they save the rules again; null when the first rules
 * were saved by this version, with nothing to tell.
 */
export async function moneyMark(
  fyo: Fyo
): Promise<{ since: string; rules: string | null } | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['created', 'after'],
    filters: {
      kind: 'SettingChanged',
      source: SOURCE,
      targetType: ModelNameEnum.SystemSettings,
      targetName: MIN_APP_VERSION,
    },
    orderBy: 'created',
    order: 'asc',
    limit: 1,
  })) as { created: unknown; after: unknown }[];
  if (!rows.length) return null;
  const at = new Date(String(rows[0].created));
  if (Number.isNaN(at.getTime())) return null;
  let rules: string | null = null;
  try {
    const after = JSON.parse(String(rows[0].after)) as { rules?: unknown };
    rules = typeof after?.rules === 'string' ? after.rules : null;
  } catch {
    rules = null;
  }
  return { since: at.toISOString(), rules };
}

/** The stored name of a version of the rules (approvalRules.ts `write`). */
export const rulesNameOf = (v: { version: number; hash: string }) =>
  `RULES-${String(v.version).padStart(4, '0')}-${v.hash.slice(0, 12)}`;

/** The newest version stored, as the owner last saved it; null: none. */
async function newestRules(fyo: Fyo): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApprovalRuleSet, {
    fields: ['name', 'version'],
    orderBy: 'version',
    order: 'desc',
    limit: 1,
  })) as { name: unknown }[];
  return row ? String(row.name) : null;
}

export const hasRules = async (fyo: Fyo) =>
  (
    await fyo.db.getAllRaw(ModelNameEnum.ApprovalRuleSet, {
      fields: ['name'],
      limit: 1,
    })
  ).length > 0;

/**
 * Raises, recounts and marks, once; nothing in a file without rules. Returns
 * when the rules began to count money, or null without rules.
 */
export async function countMoneyOnce(
  fyo: Fyo,
  /** The owner is saving the first rules this version sees: nothing to tell. */
  saving = false
): Promise<string | null> {
  const had = await moneyCountedSince(fyo);
  if (had) {
    // Lead's reading 2, S4 1: marked by a build numbered before MONEY_NEED
    // (a trial file), the version is raised still, once this one is.
    if (!Version.gt(MONEY_NEED, RUNNING)) await raiseNeeded(fyo);
    return had;
  }
  if (!(await hasRules(fyo))) return had;
  const told = saving ? null : await newestRules(fyo);
  await withDbTransaction(fyo, async () => {
    const { before, after } = await raiseNeeded(fyo);
    const since = new Date(Date.now() - (MAX_TOGETHER + 1) * DAY).toISOString();
    const recounted = await recountEntries(fyo, since);
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `rules-count-money-${Date.now()}`,
        run: SOURCE,
        source: SOURCE,
        kind: 'SettingChanged',
        targetType: ModelNameEnum.SystemSettings,
        targetName: MIN_APP_VERSION,
        before: JSON.stringify(before),
        after: JSON.stringify({ minAppVersion: after, rules: told }),
        note: `Approval rules on payments count journal entries that move money on a bank or cash account (issue 375); ${recounted} requests for entries counted again.`,
      })
      .sync();
  });
  return moneyCountedSince(fyo);
}
