/**
 * discard_draft (Spike 06 WP8.2): delete a draft that must never post.
 *
 * Only a draft that was never submitted, and that no open approval covers:
 * - a single approval that is pending, or approved and not used;
 * - a batch that is pending, or approved with this draft not yet posted
 *   (an approved batch is a decision to post it, so the draft stays until
 *   the batch is posted or the draft is refused at posting).
 * A rejected or superseded approval or batch does not stop it.
 *
 * Before the delete, the call saves the draft's content hash, its stored
 * rows hash and its content (the same projection an approval would show)
 * with `checkpoint`, so the agent action log keeps them even if the process
 * stops between the delete and the end of the call.
 */
import { Fyo } from 'fyo';
import {
  POSTABLE_SCHEMAS,
  approvalContent,
  contentHashOf,
  listApprovalRecords,
  loadProjected,
} from '../approvals';
import { AGENT_APPROVAL_BATCH_ITEM, getBatch, sourceHashOf } from '../batches';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const discardInput = s.object({
  ...writeFields,
  schemaName: s.enum(POSTABLE_SCHEMAS, 'Type of the draft to delete.'),
  name: s.string({
    max: 200,
    description: 'Document name, e.g. "JV-1015".',
  }),
});

interface Discarded {
  discarded: { schemaName: string; name: string };
  contentHash: string | null;
  sourceHash: string | null;
  snapshot: Record<string, unknown> | null;
}

function refuse(
  draftCode: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return new AgentToolError('CONFLICT', message, {
    field: 'name',
    draftCode,
    ...extra,
  });
}

/** The open approvals and batches that would post this draft. */
async function openApprovals(fyo: Fyo, schemaName: string, name: string) {
  const approvals = (await listApprovalRecords(fyo, { schemaName, name }))
    .filter(
      (a) =>
        a.status === 'pending' || (a.status === 'approved' && !a.consumedAt)
    )
    .map((a) => ({ id: a.id, action: a.action, status: a.status }));

  const items = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['name', 'batch', 'consumedAt'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { name: string; batch: string; consumedAt: string | null }[];
  const batches: { id: string; status: string; item: string }[] = [];
  for (const i of items) {
    if (i.consumedAt) continue;
    const batch = await getBatch(fyo, i.batch);
    if (batch && (batch.status === 'pending' || batch.status === 'approved'))
      batches.push({ id: batch.id, status: batch.status, item: i.name });
  }
  return { approvals, batches };
}

export const discardDraft: WriteTool = {
  name: 'discard_draft',
  kind: 'write',
  description:
    "Delete a draft that must never post (a duplicate, or one drafted wrong). Only a draft that was never submitted, and that no pending or approved approval or batch covers: reject or let the approver reject those first (a rejected or superseded one is fine). Refused with CONFLICT and details.draftCode: DRAFT_SUBMITTED, DRAFT_CANCELLED, DRAFT_IN_APPROVAL (naming the approvals and batches) or DRAFT_LINKED (a bank line drafted it, or another record points to it). The agent action log keeps the draft's content hash and content as it was. The name is not reused, so the number series has a gap.",
  input: discardInput,
  async run(ctx, input: InferShape<typeof discardInput.shape>, call) {
    const { fyo } = ctx;
    const { schemaName, name } = input;

    if (!(await fyo.db.exists(schemaName, name))) {
      // An earlier attempt of this call deleted it: answer as it would have.
      const saved = call.checkpointed as Discarded | null;
      if (
        saved?.discarded?.schemaName === schemaName &&
        saved.discarded.name === name
      )
        return { result: saved, reference: { schemaName, name } };
      throw fieldError(
        'name',
        `${schemaName} "${name}" does not exist`,
        'NOT_FOUND'
      );
    }

    const state = (await fyo.db.get(schemaName, name, [
      'submitted',
      'cancelled',
    ])) as { submitted?: boolean | number; cancelled?: boolean | number };
    if (state.cancelled)
      throw refuse(
        'DRAFT_CANCELLED',
        `${schemaName} ${name} was posted and cancelled; it is not a draft, and its ledger rows and their reversal stay.`
      );
    if (state.submitted)
      throw refuse(
        'DRAFT_SUBMITTED',
        `${schemaName} ${name} is posted; it is not a draft. To reverse it, request approval to cancel it.`
      );

    const open = await openApprovals(fyo, schemaName, name);
    if (open.approvals.length || open.batches.length) {
      const named = [
        ...open.approvals.map((a) => `${a.id} (${a.status})`),
        ...open.batches.map((b) => `${b.id} (${b.status})`),
      ].join(', ');
      throw refuse(
        'DRAFT_IN_APPROVAL',
        `${schemaName} ${name} is in ${named}, which would post it. A pending one must be rejected first; an approved batch posts it, so it cannot be discarded. Nothing was deleted.`,
        { approvals: open.approvals, batches: open.batches }
      );
    }

    // A bank line drafted to it points to it (core's bank model keeps the
    // link). Releasing the line is the bank model's to do, not this tool's.
    const field =
      schemaName === 'Payment'
        ? 'payment'
        : schemaName === 'JournalEntry'
        ? 'journalEntry'
        : null;
    const lines = field
      ? ((await fyo.db.getAllRaw('BankStatementLine', {
          fields: ['name', 'status'],
          filters: { [field]: name },
        })) as { name: string; status: string }[])
      : [];
    if (lines.length) {
      throw refuse(
        'DRAFT_LINKED',
        `${schemaName} ${name} was drafted from bank line ${lines
          .map((l) => `${l.name} (${l.status})`)
          .join(
            ', '
          )}, which points to it. A draft a bank line points to cannot be discarded yet. Nothing was deleted.`,
        { bankLines: lines }
      );
    }

    // The draft as an approval would show it. A draft too broken to project
    // can still be discarded; its stored rows hash is kept.
    let snapshot: Record<string, unknown> | null = null;
    let contentHash: string | null = null;
    try {
      snapshot = approvalContent(
        await loadProjected(fyo, schemaName, name),
        'submit'
      );
      contentHash = contentHashOf(snapshot);
    } catch {
      snapshot = null;
    }
    const out: Discarded = {
      discarded: { schemaName, name },
      contentHash,
      sourceHash: await sourceHashOf(fyo, schemaName, name),
      snapshot,
    };

    await call.attach(schemaName, name);
    await call.checkpoint(out);
    const doc = await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    try {
      await doc.delete();
    } catch (err) {
      // Not deleted: the call must not keep a checkpoint saying it was.
      await call.clearCheckpoint();
      if (await fyo.db.exists(schemaName, name)) {
        const why = err instanceof Error ? err.message : String(err);
        throw refuse(
          'DRAFT_LINKED',
          `${schemaName} ${name} could not be deleted: another record still points to it (${why}). Nothing was deleted.`
        );
      }
      throw err;
    }

    return { result: out, reference: { schemaName, name } };
  },
};
