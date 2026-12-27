import type { Fyo } from 'fyo';
import { lapseOf } from './approvalEvents';
import { AGENT_APPROVAL } from './approvals';
import { AGENT_APPROVAL_BATCH, getBatchItems } from './batches';

export interface LapsedApproval {
  id: string;
  kind: 'approval' | 'batch';
  schemaName: string;
  name: string;
}

/**
 * Lead r93 answer 1: what a named approver approved that hasn't posted: a
 * single approval approved with their credential, not used, not lapsed;
 * a batch approved with it, with an item not posted, not lapsed.
 */
export const openApprovalsOf = (fyo: Fyo, credential: string) =>
  openApprovalsBy(fyo, { approverCredential: credential });
/** Issue 414: the same, of what was approved in one browser (SIB-…). */
export const openApprovalsIn = (fyo: Fyo, browser: string) =>
  openApprovalsBy(fyo, { approverDevice: browser });

async function openApprovalsBy(
  fyo: Fyo,
  by: { approverCredential: string } | { approverDevice: string }
): Promise<LapsedApproval[]> {
  const out: LapsedApproval[] = [];
  const singles = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name', 'referenceType', 'referenceName', 'consumedAt'],
    filters: { ...by, status: 'approved' },
  })) as Record<string, unknown>[];
  for (const a of singles) {
    if (a.consumedAt) continue;
    if (await lapseOf(fyo, String(a.name))) continue;
    out.push({
      id: String(a.name),
      kind: 'approval',
      schemaName: String(a.referenceType),
      name: String(a.referenceName),
    });
  }
  const batches = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields: ['name'],
    filters: { ...by, status: 'approved' },
  })) as { name: string }[];
  for (const b of batches) {
    const open = (await getBatchItems(fyo, b.name)).find((i) => !i.consumedAt);
    if (!open) continue;
    if (await lapseOf(fyo, b.name)) continue;
    out.push({
      id: b.name,
      kind: 'batch',
      schemaName: open.schemaName,
      name: open.name,
    });
  }
  return out.sort((x, y) => x.id.localeCompare(y.id));
}
