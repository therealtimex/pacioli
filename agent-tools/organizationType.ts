/**
 * #107/#98 (core r95): changing the organization's type, an approver action
 * (POST /api/approvals/settings `organizationType`, the owner's, like the
 * second-approver switch), recorded as `set_organization_type`. No agent
 * tool changes it.
 *
 * Refused, with nothing changed:
 * - a type not of the company's country (VALIDATION_ERROR, reason
 *   UNKNOWN_TYPE), or one without a pack yet (PACK_NOT_YET, naming its
 *   issue), as at setup;
 * - when the type's chart is not the company's, once there are posted
 *   entries (BUSINESS_RULE_VIOLATION, POSTED_ENTRIES): they stay on the
 *   accounts they were posted to;
 * - when the chart would change and anything names an account, posted or
 *   not (ACCOUNTS_IN_USE), naming what.
 *
 * With nothing recorded yet, a change of chart replaces it with the type's,
 * as setup makes it (setup/replaceChart.ts), in the same transaction as the
 * setting and its record.
 *
 * #116 (116-1, tools r142): every change also adds a dated row
 * (OrganizationTypeChange, models/organizationType.ts).
 * - A change into or out of `micro` is the regime choice of Circular
 *   58/2026 Art. 4(3)–(4): kept for a whole fiscal year, changed only at
 *   the next one's start. So it takes effect at the next fiscal year's
 *   start, or at this one's when nothing is posted in it yet (no live
 *   ledger row dated in it); until then the type stays and the settings
 *   show the change waiting (`organizationTypeChange`).
 * - While one waits, only taking it back (the type of today) is accepted;
 *   any other change is refused (CHANGE_PENDING), naming the day.
 * - Any other change takes effect today, as before.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  chartOfType,
  checkOrganizationType,
  companyCountryCode,
  fiscalYearStartOn,
  nextFiscalYearStart,
  offeredOrganizationTypes,
  organizationTypeDef,
  OrganizationTypeDef,
  organizationTypeOn,
  OrganizationTypeRefusal,
  ORGANIZATION_TYPE_CHANGE,
  ORGANIZATION_TYPE_FIELD,
  pendingOrganizationType,
} from 'models/organizationType';
import { companyToday } from 'models/companyTimeZone';
import { toCalendarDate } from 'utils/dates';
import { ModelNameEnum } from 'models/types';
import { accountUsers, replaceChart } from 'setup/replaceChart';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import { AgentToolError } from './errors';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was changed.';

/**
 * The settings' answer: the type today, and the country's list; #116: with
 * `organizationTypeChange` ({value, effectiveFrom}) only while a change
 * waits for its day.
 */
export async function organizationTypeSettings(fyo: Fyo) {
  const today = await companyToday(fyo);
  const pending = await pendingOrganizationType(fyo, today);
  return {
    organizationType: await organizationTypeOn(fyo, today),
    organizationTypes: offeredOrganizationTypes(await companyCountryCode(fyo)),
    ...(pending
      ? {
          organizationTypeChange: {
            value: pending.toType,
            effectiveFrom: pending.effectiveFrom,
          },
        }
      : {}),
  };
}

/**
 * Whether the year has activity: a live ledger row dated on or after
 * `from` (the fiscal year's start). core-dev's reading S3-1: not the year's
 * own opening (an Opening Entry) nor its year start (a Closing Entry dated
 * `from`, Vietnam's 4212 → 4211, core r100): neither changes with the
 * regime, since TT133's ledger stays underneath. Once r100 merges,
 * `yearStartEntryNames(fyo, { date: from })` (models/closing/yearEnd.ts)
 * gives the second set.
 */
async function postedSince(fyo: Fyo, from: string): Promise<boolean> {
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'entryType', 'date'],
    filters: {
      entryType: ['in', ['Opening Entry', 'Closing Entry']],
      submitted: true,
      cancelled: false,
    },
  })) as { name: string; entryType: string; date: unknown }[];
  const skip = entries
    .filter(
      (e) =>
        e.entryType === 'Opening Entry' ||
        (e.entryType === 'Closing Entry' &&
          toCalendarDate(e.date as Date | string) === from)
    )
    .map((e) => e.name);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: {
      date: ['>=', from],
      reverted: false,
      ...(skip.length ? { referenceName: ['not in', skip] } : {}),
    },
    limit: 1,
  })) as unknown[];
  return rows.length > 0;
}

/**
 * The chart the company has now, by the type's chart names: the US
 * nonprofit pack, Vietnam's TT133 (911 and 4212), else the Standard chart
 * for a US company; null when it is none of a type's.
 */
async function currentChart(
  fyo: Fyo,
  type: string | null
): Promise<string | null> {
  const def = type ? organizationTypeDef(type) : undefined;
  if (def?.chart) return chartOfType(def);
  const code = await companyCountryCode(fyo);
  if (code === 'us')
    return (await reportingPack(fyo)) === US_NONPROFIT
      ? chartOfType(organizationTypeDef('nonprofit')!)
      : getCOAList()[0].name;
  return null;
}

export async function setOrganizationType(
  fyo: Fyo,
  input: {
    value: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  value: string;
  changed: boolean;
  actionId: string | null;
  /** #116: the day it takes effect (null: no change). */
  effectiveFrom: string | null;
}> {
  const code = await companyCountryCode(fyo);
  const country = String(fyo.singles.AccountingSettings?.country ?? code);
  let def: OrganizationTypeDef;
  try {
    def = checkOrganizationType({ name: country, code }, input.value, NOTHING);
  } catch (e) {
    if (e instanceof OrganizationTypeRefusal)
      throw new AgentToolError('VALIDATION_ERROR', e.message, {
        field: ORGANIZATION_TYPE_FIELD,
        reason: e.reason,
        ...(e.issue ? { issue: e.issue } : {}),
      });
    throw e;
  }
  const today = await companyToday(fyo);
  const before = await organizationTypeOn(fyo, today);
  const pending = await pendingOrganizationType(fyo, today);
  if (pending) {
    if (pending.toType === def.value)
      return {
        value: def.value,
        changed: false,
        actionId: null,
        effectiveFrom: pending.effectiveFrom,
      };
    if (def.value !== before)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The organization type is already set to change from ${
          before ?? 'none'
        } to ${pending.toType} on ${
          pending.effectiveFrom
        }, the start of the next fiscal year. Set it back to ${
          before ?? 'none'
        } first to take that change back. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'CHANGE_PENDING',
          pending: {
            value: pending.toType,
            effectiveFrom: pending.effectiveFrom,
          },
        }
      );
    // Taken back: from that day the type stays as it is.
    const actionId = await withDbTransaction(fyo, async () => {
      const id = await recordApproverAction(fyo, {
        action: 'set_organization_type',
        approverId: input.approverId,
        approverKind: input.approverKind,
        reason: input.reason,
        detail: {
          from: pending.toType,
          to: def.value,
          effectiveFrom: pending.effectiveFrom,
          takenBack: true,
        },
      });
      await changeRow(fyo, {
        effectiveFrom: pending.effectiveFrom,
        fromType: pending.toType,
        toType: def.value,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      });
      return id;
    });
    return {
      value: def.value,
      changed: true,
      actionId,
      effectiveFrom: pending.effectiveFrom,
    };
  }
  if (before === def.value)
    return {
      value: def.value,
      changed: false,
      actionId: null,
      effectiveFrom: null,
    };

  const from = await currentChart(fyo, before);
  const to = chartOfType(def)!;
  const chartChanges = from !== to;

  if (chartChanges) {
    const posted = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['name'],
        limit: 1,
      }
    )) as unknown[];
    const fromWords = from ?? "the company's own chart";
    if (posted.length)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The organization type can't change from ${before ?? 'none'} to ${
          def.value
        }: the chart would change (${fromWords} → ${to}), and this company has posted entries, which stay on the accounts they were posted to. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'POSTED_ENTRIES',
          chart: { from, to },
        }
      );
    const users = await accountUsers(fyo);
    if (users.length)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The organization type can't change from ${before ?? 'none'} to ${
          def.value
        }: the chart would change (${fromWords} → ${to}), and its accounts are in use (${users
          .map((u) => `${u.count} ${u.label}`)
          .join(
            ', '
          )}). Pacioli replaces a chart only while nothing uses it. ${NOTHING}`,
        {
          field: ORGANIZATION_TYPE_FIELD,
          reason: 'ACCOUNTS_IN_USE',
          chart: { from, to },
          inUse: users.map((u) => ({ schemaName: u.schema, count: u.count })),
        }
      );
  }

  // #116: the regime choice (into or out of micro) waits for a fiscal
  // year's start: this one's when nothing is posted in it, else the next.
  let effectiveFrom = today;
  if (before === 'micro' || def.value === 'micro') {
    const yearStart = await fiscalYearStartOn(fyo, today);
    effectiveFrom = (await postedSince(fyo, yearStart))
      ? nextFiscalYearStart(yearStart)
      : yearStart;
  }

  const actionId = await withDbTransaction(fyo, async () => {
    const replaced = chartChanges ? await replaceChart(fyo, to) : null;
    if (effectiveFrom <= today)
      await fyo.singles.AccountingSettings!.setAndSync(
        ORGANIZATION_TYPE_FIELD,
        def.value
      );
    const id = await recordApproverAction(fyo, {
      action: 'set_organization_type',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        from: before,
        to: def.value,
        effectiveFrom,
        ...(replaced ? { chart: { from, to }, ...replaced } : {}),
      },
    });
    await changeRow(fyo, {
      effectiveFrom,
      fromType: before,
      toType: def.value,
      approverId: input.approverId,
      reason: input.reason,
      actionId: id,
    });
    return id;
  });
  return { value: def.value, changed: true, actionId, effectiveFrom };
}

/** #116: the dated row of a change (OrganizationTypeChange). */
async function changeRow(
  fyo: Fyo,
  row: {
    effectiveFrom: string;
    fromType: string | null;
    toType: string;
    approverId: string;
    reason: string;
    actionId: string | null;
  }
): Promise<void> {
  await fyo.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: row.effectiveFrom,
      fromType: row.fromType,
      toType: row.toType,
      approverId: row.approverId,
      reason: row.reason,
      actionId: row.actionId,
    })
    .sync();
}
