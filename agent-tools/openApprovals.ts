import type { Fyo } from 'fyo';
import { lapseOf } from './approvalEvents';
import {
  AGENT_APPROVAL,
  approverToken,
  browserOf,
  getApproval,
} from './approvals';
import {
  AGENT_APPROVAL_BATCH,
  batchBrowserOf,
  getBatch,
  getBatchItems,
} from './batches';
import { browserRows } from './signInUsers';

export interface LapsedApproval {
  id: string;
  kind: 'approval' | 'batch';
  schemaName: string;
  name: string;
}

/** A single approval that is approved, not used and not lapsed; else null. */
async function openSingle(
  fyo: Fyo,
  a: Record<string, unknown>
): Promise<LapsedApproval | null> {
  if (a.consumedAt || (await lapseOf(fyo, String(a.name)))) return null;
  return {
    id: String(a.name),
    kind: 'approval',
    schemaName: String(a.referenceType),
    name: String(a.referenceName),
  };
}
/** An approved batch with an item not posted, not lapsed; else null. */
async function openBatch(fyo: Fyo, id: string): Promise<LapsedApproval | null> {
  const open = (await getBatchItems(fyo, id)).find((i) => !i.consumedAt);
  if (!open || (await lapseOf(fyo, id))) return null;
  return { id, kind: 'batch', schemaName: open.schemaName, name: open.name };
}

/**
 * Issue 414 U3.2b (Product/UX): the document of each approval, so a list of
 * what lapses names documents beside the ids; a batch by its first item and
 * how many it has.
 */
export async function documentsOfApprovals(
  fyo: Fyo,
  ids: string[]
): Promise<
  Record<string, { schemaName: string; name: string; items?: number }>
> {
  const out: Record<
    string,
    { schemaName: string; name: string; items?: number }
  > = {};
  const singles = ids.filter((id) => !id.startsWith('APB-'));
  if (singles.length)
    for (const a of (await fyo.db.getAllRaw(AGENT_APPROVAL, {
      fields: ['name', 'referenceType', 'referenceName'],
      filters: { name: ['in', singles] },
    })) as Record<string, unknown>[])
      out[String(a.name)] = {
        schemaName: String(a.referenceType),
        name: String(a.referenceName),
      };
  for (const id of ids.filter((i) => i.startsWith('APB-'))) {
    const items = await getBatchItems(fyo, id);
    if (items[0])
      out[id] = {
        schemaName: items[0].schemaName,
        name: items[0].name,
        items: items.length,
      };
  }
  return out;
}

const SINGLE = ['name', 'referenceType', 'referenceName', 'consumedAt'];
const approved = async (
  fyo: Fyo,
  table: string,
  fields: string[],
  by: Record<string, string> = {}
) =>
  (await fyo.db.getAllRaw(table, {
    fields,
    filters: { ...by, status: 'approved' },
  })) as Record<string, unknown>[];
const byId = (x: LapsedApproval, y: LapsedApproval) => x.id.localeCompare(y.id);

/**
 * Lead r93 answer 1: what a named approver approved that hasn't posted: a
 * single approval approved with their credential, not used, not lapsed;
 * a batch approved with it, with an item not posted, not lapsed.
 */
export async function openApprovalsOf(
  fyo: Fyo,
  approverCredential: string
): Promise<LapsedApproval[]> {
  const by = { approverCredential };
  const out: (LapsedApproval | null)[] = [];
  for (const a of await approved(fyo, AGENT_APPROVAL, SINGLE, by))
    out.push(await openSingle(fyo, a));
  for (const b of await approved(fyo, AGENT_APPROVAL_BATCH, ['name'], by))
    out.push(await openBatch(fyo, String(b.name)));
  return out.filter((o): o is LapsedApproval => o !== null).sort(byId);
}

/**
 * Issue 414: the same by the browser (SIB-…) it was approved in, also where an
 * older Pacioli dropped which one that was.
 */
export async function openApprovalsByBrowser(
  fyo: Fyo
): Promise<Map<string, LapsedApproval[]>> {
  const out = new Map<string, LapsedApproval[]>();
  if (!(await browserRows(fyo)).length) return out;
  const key = approverToken();
  const add = (browser: string | null, open: LapsedApproval | null) => {
    if (browser && open)
      out.set(browser, [...(out.get(browser) ?? []), open].sort(byId));
  };
  for (const a of await approved(fyo, AGENT_APPROVAL, SINGLE)) {
    if (a.consumedAt) continue;
    const record = await getApproval(fyo, String(a.name));
    const browser = record && (await browserOf(fyo, key, record));
    if (browser) add(browser, await openSingle(fyo, a));
  }
  for (const b of await approved(fyo, AGENT_APPROVAL_BATCH, ['name'])) {
    const record = await getBatch(fyo, String(b.name));
    const browser = record && (await batchBrowserOf(fyo, key, record));
    if (browser) add(browser, await openBatch(fyo, String(b.name)));
  }
  return out;
}
