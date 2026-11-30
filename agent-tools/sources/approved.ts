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
 */
import { Fyo } from 'fyo';
import { SourceLink } from './store';

const HEX64 = /^[0-9a-f]{64}$/;

interface Snapshotted {
  referenceType: string;
  referenceName: string;
  snapshot: string;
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
  sha: string
): Promise<{ link: SourceLink; schemaName: string; name: string } | null> {
  for (const r of rows) {
    const link = signedFile(r.snapshot, sha);
    if (link && (await isDraft(fyo, r.referenceType, r.referenceName)))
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
  const approvals = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['referenceType', 'referenceName', 'snapshot', 'consumedAt'],
    filters: { status: ['in', ['pending', 'approved']], snapshot: like },
  })) as unknown as (Snapshotted & { consumedAt: unknown })[];
  const fromApprovals = await firstLive(
    fyo,
    approvals.filter((a) => !a.consumedAt),
    sha
  );
  if (fromApprovals) return fromApprovals;

  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: [
      'batch',
      'referenceType',
      'referenceName',
      'snapshot',
      'consumedAt',
    ],
    filters: { snapshot: like },
  })) as unknown as (Snapshotted & { batch: string; consumedAt: unknown })[];
  const open = items.filter((i) => !i.consumedAt);
  if (!open.length) return null;
  const live = new Set(
    (
      (await fyo.db.getAllRaw('AgentApprovalBatch', {
        fields: ['name'],
        filters: {
          name: ['in', [...new Set(open.map((i) => i.batch))]],
          status: ['in', ['pending', 'approved']],
        },
      })) as { name: string }[]
    ).map((b) => b.name)
  );
  return firstLive(
    fyo,
    open.filter((i) => live.has(i.batch)),
    sha
  );
}
