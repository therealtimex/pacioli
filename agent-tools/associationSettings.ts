/**
 * core r138 (#104 P6, the lead's routes-104-p6 item 5): a homeowners' or
 * condo association's kind (Form 1120-H Item A) in GET/POST
 * /api/approvals/settings, the owner's, beside update_hoa_settings (the
 * agent's). GET gives `association` only for an association; POST
 * `associationKind` sets it and records the owner's action
 * (set_association_kind), in the settings route's one transaction.
 */
import type { Fyo } from 'fyo';
import { AgentToolError } from './errors';
import { recordApproverAction } from './selfApproval';
import { associationKindOf, KIND_LABELS } from './tools/hoaUnits';
import { lateFeeRule, lateFeeRuleView } from './tools/hoaDelinquency';
import { numbersUp } from './tools/hoaAssessments';
import { reportingPack, US_HOA } from 'models/statements/packWords';

const SETTINGS = 'HoaSettings';

export type AssociationKind = keyof typeof KIND_LABELS;

export interface AssociationSettings {
  /** Form 1120-H Item A; null until the owner chooses. */
  associationKind: AssociationKind | null;
  associationKindLabel: string | null;
  /** #104 P4 (task d104): the late-fee rule with W8's words; null until set. */
  lateFeeRule?: ReturnType<typeof lateFeeRuleView>['lateFeeRule'];
  /** W8's note, always shown under the rule. */
  lateFeeNote?: string;
  /**
   * task u104 (#104 P6): the items a late fee may bill (their income
   * account is 4200 Late fees and fines or under it), for Settings'
   * select. setLateFeeRule refuses any other (LATE_FEE_ITEM_NOT_4200).
   */
  lateFeeItems?: string[];
}

export interface AssociationKindResult extends AssociationSettings {
  changed: boolean;
  /** The owner's ApproverAction; null when nothing changed. */
  actionId: string | null;
}

const settingsOf = (kind: AssociationKind | null): AssociationSettings => ({
  associationKind: kind,
  associationKindLabel: kind ? KIND_LABELS[kind] : null,
});

/** GET settings: `association` for an association, nothing otherwise. */
export async function associationSettings(
  fyo: Fyo
): Promise<{ association?: AssociationSettings }> {
  if ((await reportingPack(fyo)) !== US_HOA) return {};
  return {
    association: {
      ...settingsOf(await associationKindOf(fyo)),
      ...lateFeeRuleView(await lateFeeRule(fyo)),
      lateFeeItems: await lateFeeItems(fyo),
    },
  };
}

/** Sales items whose income account is 4200 or under it, by name. */
async function lateFeeItems(fyo: Fyo): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw('Item', {
    fields: ['name', 'incomeAccount', 'for'],
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; incomeAccount?: string | null; for?: string }[];
  const out: string[] = [];
  for (const r of rows) {
    if (r.for === 'Purchases' || !r.incomeAccount) continue;
    if ((await numbersUp(fyo, r.incomeAccount)).includes('4200'))
      out.push(r.name);
  }
  return out;
}

/** POST settings `associationKind`: the owner's. */
export async function setAssociationKind(
  fyo: Fyo,
  kind: AssociationKind,
  by: { approverId: string; approverKind: string; reason: string }
): Promise<AssociationKindResult> {
  if ((await reportingPack(fyo)) !== US_HOA)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      "The kind of association is for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
      { reason: 'NOT_AN_ASSOCIATION', field: 'associationKind' }
    );
  const before = await associationKindOf(fyo);
  if (before === kind)
    return { ...settingsOf(kind), changed: false, actionId: null };
  const doc = await fyo.doc.getDoc(SETTINGS);
  await doc.setAndSync('associationKind', kind);
  const actionId = await recordApproverAction(fyo, {
    action: 'set_association_kind',
    approverId: by.approverId,
    approverKind: by.approverKind as 'human' | 'delegate',
    reason: by.reason,
    detail: {
      before: { associationKind: before },
      after: { associationKind: kind },
    },
  });
  return { ...settingsOf(kind), changed: true, actionId };
}
