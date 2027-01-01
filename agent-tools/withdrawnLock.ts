/**
 * Issue 268, rule 9: after a withdrawal with "it waits", the draft stays as the
 * person saw it until somebody has decided on it again: an agent neither
 * changes nor discards it. A lapse alone would set it free. Held also where no
 * new request could be made. A person's own discard isn't asked here.
 */
import type { Fyo } from 'fyo';
import { listApprovalRecords } from './approvals';
import { AGENT_APPROVAL_BATCH_ITEM, getBatch } from './batches';
import { AgentToolError } from './errors';
import { askAgainWords, whoDecidesAfter } from './lastDecision';
import type { Withdrawal } from './withdrawals';
import { isBefore, numberOf, withdrawalsIn } from './withdrawals';

/** The withdrawal that a draft waits after, if nobody has decided since. */
export async function waitsAfter(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<Withdrawal | null> {
  const isIt = (d: { schemaName: string; name: string }) =>
    d.schemaName === schemaName && d.name === name;
  const w = (await withdrawalsIn(fyo)).find(
    (x) => x.action !== 'cancel' && x.documents.some(isIt)
  );
  if (!w || w.documents.find(isIt)!.then !== 'wait') return null;
  const decided = await decidedAfter(fyo, w, { schemaName, name }, [
    'approved',
    'rejected',
  ]);
  return decided ? null : w;
}

/** A request for the document, made after `w`, that was decided so. */
export async function decidedAfter(
  fyo: Fyo,
  w: Withdrawal,
  { schemaName, name }: { schemaName: string; name: string },
  statuses: string[]
): Promise<string | null> {
  for (const a of await listApprovalRecords(fyo, { schemaName, name }))
    if (
      a.action === w.action &&
      statuses.includes(a.status) &&
      !isBefore(w, { id: a.id, isBatch: false })
    )
      return a.id;
  const held = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['batch'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { batch: string }[];
  for (const { batch } of held) {
    const b = await getBatch(fyo, batch);
    if (
      b &&
      w.action === 'submit' &&
      statuses.includes(b.status) &&
      !isBefore(w, { id: b.id, isBatch: true })
    )
      return b.id;
  }
  return null;
}

/** For each of the agent's tools that changes or discards a draft. */
export async function assertNotWaitingAfterWithdrawal(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<void> {
  const w = await waitsAfter(fyo, schemaName, name);
  if (!w) return;
  const who = whoDecidesAfter(w);
  const number = numberOf(w);
  throw new AgentToolError(
    'APPROVAL_WITHDRAWN',
    `${schemaName} ${name}: ${w.approverId} withdrew its approval (${
      number ? `${number}: ` : ''
    }“${w.reason}”), and the draft waits as it is for ${who} to decide${
      w.newRequest ? ` in ${w.newRequest.id}` : ''
    }. Nothing was changed.${
      w.newRequest
        ? ''
        : ` ${await askAgainWords(fyo, { schemaName, name }, w.action)}.`
    } If it has to change, tell the Human: once ${who} rejects it, you can.`,
    {
      field: 'name',
      reason: 'WAITS_AFTER_WITHDRAWAL',
      withdrawal: w.id,
      ...(w.newRequest ? { newRequest: w.newRequest.id } : {}),
    }
  );
}
