/**
 * #36 follow-up (lead tools-task r8, item 1): the approved version of a
 * replaced source file.
 *
 * Replacing a draft's file after its approval request makes the approval
 * stale; the approver must then be able to open what they approved and
 * compare it with what replaced it. So the file route also serves a hash
 * that the signed snapshot (content shape 4, `sourceFiles`) of a live
 * approval names:
 * - an AgentApproval that is pending or approved and not consumed;
 * - an AgentApprovalBatchItem not consumed, in a batch pending or approved;
 * and in both, only while the document is still a draft (a discarded draft's
 * approval has lapsed, a posted one's is used).
 * Rejected, superseded, consumed and lapsed approvals name nothing that is
 * served. Read-only: this reads the approval records, it never changes them.
 *
 * Lead tools-task r9 (verifier-2 r11 note 3): the status column alone is not
 * trusted. Each candidate goes through the approval core's own reading,
 * unchanged (`describeApproval`, `describeBatch`): one whose snapshot no
 * longer hashes to its content hash, whose batch fails its integrity check,
 * or whose decision signature does not verify (`effectiveStatus: invalid`)
 * serves nothing, nor one posted or lapsed by the discard rule.
 */
import { Fyo } from 'fyo';
import { describeApproval, getApproval } from '../approvals';
import { describeBatch, getBatch } from '../batches';
import { SourceLink } from './store';

const HEX64 = /^[0-9a-f]{64}$/;

interface Snapshotted {
  /** The AgentApproval's name, or the batch item's batch. */
  id: string;
  referenceType: string;
  referenceName: string;
  snapshot: string;
}

/** What the approval core says of an approval or a batch (unchanged). */
const LIVE_APPROVAL = new Set(['pending', 'approved', 'stale']);
const LIVE_BATCH = new Set(['pending', 'approved', 'partly-posted', 'stale']);

async function approvalVerifies(fyo: Fyo, id: string): Promise<boolean> {
  const record = await getApproval(fyo, id);
  if (!record) return false;
  return LIVE_APPROVAL.has(
    (await describeApproval(fyo, record)).effectiveStatus
  );
}

async function batchVerifies(fyo: Fyo, id: string): Promise<boolean> {
  const batch = await getBatch(fyo, id);
  if (!batch) return false;
  return LIVE_BATCH.has((await describeBatch(fyo, batch)).effectiveStatus);
}

/** The snapshot's source file with that hash, if it signs one. */
function signedFile(snapshot: string, sha: string): SourceLink | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(snapshot);
  } catch {
    return null;
  }
  const files = (parsed as { sourceFiles?: unknown } | null)?.sourceFiles;
  if (!Array.isArray(files)) return null;
  const f = files.find(
    (x) => x && typeof x === 'object' && (x as SourceLink).sha256 === sha
  ) as SourceLink | undefined;
  if (!f || typeof f.fileName !== 'string' || typeof f.mediaType !== 'string')
    return null;
  return {
    fileName: f.fileName,
    mediaType: f.mediaType,
    bytes: Number(f.bytes),
    sha256: sha,
  };
}

async function isDraft(fyo: Fyo, schemaName: string, name: string) {
  if (!fyo.schemaMap[schemaName]) return false;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['submitted', 'cancelled'],
    filters: { name },
  })) as { submitted: unknown; cancelled: unknown }[];
  return Boolean(row) && !row.submitted && !row.cancelled;
}

async function firstLive(
  fyo: Fyo,
  rows: Snapshotted[],
  sha: string,
  verifies: (fyo: Fyo, id: string) => Promise<boolean>
): Promise<{ link: SourceLink; schemaName: string; name: string } | null> {
  const checked = new Map<string, boolean>();
  for (const r of rows) {
    const link = signedFile(r.snapshot, sha);
    if (!link || !(await isDraft(fyo, r.referenceType, r.referenceName)))
      continue;
    if (!checked.has(r.id)) {
      // A record the core cannot read (or project) serves nothing.
      let ok = false;
      try {
        ok = await verifies(fyo, r.id);
      } catch {
        ok = false;
      }
      checked.set(r.id, ok);
    }
    if (checked.get(r.id))
      return { link, schemaName: r.referenceType, name: r.referenceName };
  }
  return null;
}

/**
 * The file a live approval signed under that hash, with the document it
 * belongs to; null when no live approval names it.
 */
export async function approvedSourceFile(fyo: Fyo, sha: string) {
  if (!HEX64.test(sha)) return null;
  const like = ['like', `%${sha}%`] as [string, string];
  const approvals = (
    (await fyo.db.getAllRaw('AgentApproval', {
      fields: [
        'name',
        'referenceType',
        'referenceName',
        'snapshot',
        'consumedAt',
      ],
      filters: { status: ['in', ['pending', 'approved']], snapshot: like },
    })) as unknown as (Omit<Snapshotted, 'id'> & {
      name: string;
      consumedAt: unknown;
    })[]
  )
    .filter((a) => !a.consumedAt)
    .map((a) => ({ ...a, id: a.name }));
  const fromApprovals = await firstLive(fyo, approvals, sha, approvalVerifies);
  if (fromApprovals) return fromApprovals;

  const items = (
    (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields: [
        'batch',
        'referenceType',
        'referenceName',
        'snapshot',
        'consumedAt',
      ],
      filters: { snapshot: like },
    })) as unknown as (Omit<Snapshotted, 'id'> & {
      batch: string;
      consumedAt: unknown;
    })[]
  )
    .filter((i) => !i.consumedAt)
    .map((i) => ({ ...i, id: i.batch }));
  if (!items.length) return null;
  const live = new Set(
    (
      (await fyo.db.getAllRaw('AgentApprovalBatch', {
        fields: ['name'],
        filters: {
          name: ['in', [...new Set(items.map((i) => i.id))]],
          status: ['in', ['pending', 'approved']],
        },
      })) as { name: string }[]
    ).map((b) => b.name)
  );
  return firstLive(
    fyo,
    items.filter((i) => live.has(i.id)),
    sha,
    batchVerifies
  );
}
