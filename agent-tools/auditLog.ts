/**
 * Configuration changes made through agent tools (chart of accounts, #7;
 * number series, #9; addresses and contacts, #10; tax templates, #8; an
 * item's rate and description, update_item; payroll mappings, #39; CSV import mappings, #22; budgets, #43) each
 * leave an `AuditRecord`: what changed, before and
 * after, by which agent and why. The record is insert-only (core:
 * models/baseModels/AuditRecord) and its name is derived from the call's
 * idempotency key, so a call writes at most one record per target and a
 * resumed call finds the record it wrote.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { noteAct } from './recordedAct';
import { AGENT_TOOL_CALL } from './store';

export type ConfigAuditKind =
  | 'AccountAdded'
  | 'AccountChanged'
  | 'AccountDeleted'
  // Issue 497: remove_bank_line.
  | 'BankLineRemoved'
  | 'NumberSeriesChanged'
  | 'SettingChanged'
  | 'ContactChanged'
  | 'TaxTemplateAdded'
  | 'TaxTemplateChanged'
  | 'ItemChanged'
  | 'SourceAttached'
  | 'SourceRemoved'
  | 'PayrollMappingAdded'
  | 'PayrollMappingChanged'
  | 'CsvMappingAdded'
  | 'CsvMappingChanged'
  | 'BudgetAdded'
  | 'BudgetChanged'
  // Issue 233 round 2: a draft budget discarded.
  | 'BudgetDiscarded'
  | 'PartyGstChanged'
  | 'Party1099Changed'
  // Issue 407: a US customer's sales tax exemption.
  | 'PartySalesTaxExemptionChanged'
  // #111 P4: a Vietnamese party's foreign contractor tax defaults.
  | 'PartyFctChanged'
  // #111 (task vn11): the owner's mark of a related party.
  | 'RelatedPartyChanged'
  // Issue 111 (task vn11): the owner's VND rates for documents.
  | 'VndRatesRecorded'
  | 'RecurringTemplateChanged'
  // #52: set_shipping_bill (the Human's delete is the core's ShippingBillDeleted).
  | 'ShippingBillAdded'
  | 'ShippingBillChanged'
  // #42 P4 (lead r114): cost centres and projects.
  | 'CostCenterAdded'
  | 'CostCenterChanged'
  | 'ProjectAdded'
  | 'ProjectChanged'
  // #91: donor acknowledgments.
  | 'AccountContributionChanged'
  // #105-4: the part of an expense counted as an investment expense.
  | 'AccountInvestmentShareChanged'
  // #99: an account's Schedule C line.
  | 'AccountScheduleCLineChanged'
  // #174 (task us6): record_1099_received.
  | 'Received1099Changed'
  | 'AccountForm1120LineChanged'
  | 'AccountForm1120SLineChanged'
  | 'ContributionValueChanged'
  | 'DonorSettlementPurposeChanged'
  | 'DonorLetterRecorded'
  // #90: donor restrictions.
  | 'DonorRestrictionAdded'
  | 'DonorRestrictionChanged'
  // #104 P3a: a homeowners' association's units and settings.
  | 'PropertyUnitAdded'
  | 'UnitOwnerRecorded'
  // core r140 (#104 follow-up): the owner withdraws a unit's latest owner.
  | 'UnitOwnerWithdrawn'
  | 'HoaSettingsChanged'
  // #104 P3b: an association's assessment schedule.
  | 'AssessmentScheduleCreated'
  // #139 (task hh5): the property master and lease register.
  | 'RentalPropertyAdded'
  | 'RentalPropertyChanged'
  | 'LeaseAdded'
  | 'LeaseChanged'
  // Issue 231: a draft journal entry's linked records.
  | 'JournalLinksChanged'
  // Issue 231 part 3: a missing file put back on a posted record, by a
  // person (server/routes/uiDrafts.ts; written there, not by a tool).
  | 'SourcePutBack'
  // Issue 234 round 1: a what-if copy made, made again, deleted (expiry
  // writes its own WhatIfRemoved, agent-tools/whatif/registry.ts).
  | 'WhatIfCreated'
  | 'WhatIfRefreshed'
  | 'WhatIfRemoved';

export interface ConfigAudit {
  /** The tool that made the change, e.g. `rename_account`. */
  tool: string;
  kind: ConfigAuditKind;
  /** The idempotency key of the call (its AgentToolCall row). */
  key: string;
  agentId: string;
  reason: string;
  targetType: string;
  targetName: string;
  before: unknown;
  after: unknown;
}

export function configAuditName(key: string, targetName: string): string {
  return `agent-tool:${key}#${targetName}`;
}

export async function recordConfigAudit(
  fyo: Fyo,
  a: ConfigAudit
): Promise<string> {
  const name = configAuditName(a.key, a.targetName);
  noteAct(a.kind, {
    target: `${a.targetType} ${a.targetName}`,
    before: a.before ?? null,
    after: a.after ?? null,
  });
  const record = fyo.doc.getNewDoc(ModelNameEnum.AuditRecord, {
    name,
    run: `agent-tool:${a.key}`,
    source: a.tool,
    kind: a.kind,
    referenceType: AGENT_TOOL_CALL,
    referenceName: a.key,
    targetType: a.targetType,
    targetName: a.targetName,
    before: JSON.stringify(a.before ?? null),
    after: JSON.stringify(a.after ?? null),
    note: `${a.tool} by ${a.agentId}: ${a.reason}`,
  });
  await record.sync();
  return name;
}

/**
 * The audit records of a target, oldest first (for the read tools). With
 * `withTime`, each also says when it was recorded (`at`, ISO): sweep 12-19
 * item 28, verifier v1 S2, so a file's card can say when it was put back.
 * The agent tools' reads leave it out and don't change.
 */
export async function configAuditsFor(
  fyo: Fyo,
  targetType: string,
  targetName: string,
  options: { withTime?: boolean } = {}
) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'source', 'kind', 'before', 'after', 'note', 'created'],
    filters: { targetType, targetName },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    auditRecord: r.name as string,
    tool: r.source as string,
    kind: r.kind as string,
    before: parseJSON(r.before),
    after: parseJSON(r.after),
    note: (r.note as string) ?? null,
    ...(options.withTime ? { at: auditTime(r.created) } : {}),
  }));
}

function auditTime(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value ? value : null;
}

function parseJSON(value: unknown) {
  if (typeof value !== 'string') return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
