/**
 * Pacioli (issue 243, piece 3; lead LEAD-OK Q3 and the names of 12-19): the
 * owner adds an Equity group to an Indian or Guatemalan company set up
 * before its chart had one. `POST /api/approvals/settings` with
 * `addEquityGroup: true`, the settings' owner gate; the owner as a Human
 * only, never a Delegate, and no agent tool does it.
 * - It only adds: a root of type Equity and its accounts, in one
 *   transaction with its record (`add_equity_group`). No account is moved
 *   or retyped and nothing is posted; the accountant's journal entry moves
 *   each balance (list_account_type_mismatches says how).
 * - India: "Equity" with "Equity Share Capital" and "Other Equity",
 *   Schedule III's own words (I.1.a and I.1.b), which the old Liability
 *   names don't clash with. Guatemala: "Patrimonio Neto" with "Capital
 *   Social", "Utilidades Retenidas (patrimonio)" and "Resultados del
 *   Ejercicio (patrimonio)". No accountant in either country has reviewed
 *   the names yet.
 * - Refused, nothing changed: a chart that has an Equity group
 *   (NOTHING_TO_ADD); a chart that is neither of the two as set up before
 *   (UNKNOWN_CHART): there create_account adds equity accounts under a
 *   group the owner makes.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { withDbTransaction } from 'models/dbTransaction';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';

export const ADD_EQUITY_GROUP_ACTION = 'add_equity_group';
const FIELD = 'addEquityGroup';
const NOTHING = 'Nothing was changed.';

export interface EquityGroupPlan {
  chart: 'India' | 'Guatemala';
  root: string;
  accounts: string[];
}

const PLANS: (EquityGroupPlan & { marker: (names: Set<string>) => boolean })[] =
  [
    {
      chart: 'India',
      root: 'Equity',
      accounts: ['Equity Share Capital', 'Other Equity'],
      marker: (n) =>
        n.has('Source of Funds (Liabilities)') &&
        n.has('Application of Funds (Assets)'),
    },
    {
      chart: 'Guatemala',
      root: 'Patrimonio Neto',
      accounts: [
        'Capital Social',
        'Utilidades Retenidas (patrimonio)',
        'Resultados del Ejercicio (patrimonio)',
      ],
      marker: (n) => n.has('Patrimonio - 3') && n.has('Pasivos - 2'),
    },
  ];

async function chartNow(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'rootType', 'isGroup'],
  })) as { name: string; rootType: string; isGroup: unknown }[];
  return {
    names: new Set(rows.map((r) => r.name)),
    equityGroup: rows.some((r) => r.rootType === 'Equity' && !!r.isGroup),
  };
}

/**
 * What adding would add: null when the chart has an Equity group or is
 * neither of the two charts.
 */
export async function equityGroupPlan(
  fyo: Fyo
): Promise<EquityGroupPlan | null> {
  const { names, equityGroup } = await chartNow(fyo);
  if (equityGroup) return null;
  const plan = PLANS.find((p) => p.marker(names));
  if (!plan || [plan.root, ...plan.accounts].some((a) => names.has(a)))
    return null;
  return { chart: plan.chart, root: plan.root, accounts: plan.accounts };
}

export async function addEquityGroup(
  fyo: Fyo,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  changed: true;
  actionId: string;
  root: string;
  accounts: string[];
  words: string;
}> {
  const { names, equityGroup } = await chartNow(fyo);
  if (equityGroup)
    throw fieldError(
      FIELD,
      `The chart has an Equity group already: post capital and reserves to its accounts. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'NOTHING_TO_ADD' }
    );
  const plan = await equityGroupPlan(fyo);
  if (!plan)
    throw fieldError(
      FIELD,
      `This is for an Indian or Guatemalan company whose chart was set up without an Equity group; this chart isn't one of them${
        PLANS.some((p) => p.marker(names))
          ? ' (an account already has one of the names it would add)'
          : ''
      }. create_account adds equity accounts under an Equity group. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'UNKNOWN_CHART' }
    );
  const actionId = await withDbTransaction(fyo, async () => {
    // A root has no parent: Account requires one once setup is complete,
    // so the root is made as setup (and setup/replaceChart.ts) makes it,
    // with setupComplete off for that one sync and set back whatever
    // happens; the transaction undoes the rest on a failure.
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    await settings.setAndSync('setupComplete', false);
    try {
      await fyo.doc
        .getNewDoc(ModelNameEnum.Account, {
          name: plan.root,
          rootType: 'Equity',
          isGroup: true,
        })
        .sync();
    } finally {
      await settings.setAndSync('setupComplete', true);
    }
    for (const name of plan.accounts)
      await fyo.doc
        .getNewDoc(ModelNameEnum.Account, {
          name,
          parentAccount: plan.root,
          rootType: 'Equity',
          isGroup: false,
        })
        .sync();
    return recordApproverAction(fyo, {
      action: ADD_EQUITY_GROUP_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      // `name`: the action log's words name the group (Settings).
      detail: {
        chart: plan.chart,
        name: plan.root,
        root: plan.root,
        accounts: plan.accounts,
      },
    });
  });
  return {
    changed: true,
    actionId,
    root: plan.root,
    accounts: plan.accounts,
    words: `Added the Equity group ${plan.root} with ${plan.accounts.join(
      ', '
    )}. Nothing was moved: a journal entry from each capital or reserve account kept under another group to one of these moves its balance; then the old account can be disabled.`,
  };
}
