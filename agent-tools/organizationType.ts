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
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  chartOfType,
  checkOrganizationType,
  companyCountryCode,
  offeredOrganizationTypes,
  organizationTypeDef,
  OrganizationTypeDef,
  OrganizationTypeRefusal,
  ORGANIZATION_TYPE_FIELD,
  storedOrganizationType,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { accountUsers, replaceChart } from 'setup/replaceChart';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import { AgentToolError } from './errors';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was changed.';

/** The settings' answer: the type, and the country's list. */
export async function organizationTypeSettings(fyo: Fyo) {
  return {
    organizationType: await storedOrganizationType(fyo),
    organizationTypes: offeredOrganizationTypes(await companyCountryCode(fyo)),
  };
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
): Promise<{ value: string; changed: boolean; actionId: string | null }> {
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
  const before = await storedOrganizationType(fyo);
  if (before === def.value)
    return { value: def.value, changed: false, actionId: null };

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

  const actionId = await withDbTransaction(fyo, async () => {
    const replaced = chartChanges ? await replaceChart(fyo, to) : null;
    await fyo.singles.AccountingSettings!.setAndSync(
      ORGANIZATION_TYPE_FIELD,
      def.value
    );
    return recordApproverAction(fyo, {
      action: 'set_organization_type',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        from: before,
        to: def.value,
        ...(replaced ? { chart: { from, to }, ...replaced } : {}),
      },
    });
  });
  return { value: def.value, changed: true, actionId };
}
