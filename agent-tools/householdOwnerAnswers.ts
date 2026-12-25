/**
 * Pacioli (issue 138, task vn9 piece 2): what the owner, or a named
 * approver, answered about an entry that may be the owner's own money:
 * theirs, or the business's. Each answer adds a HouseholdOwnerAnswer row,
 * recorded as `answer_household_owner_money`; the latest counts, and
 * `undone` takes it back.
 *
 * **An answer changes nothing in the books.** It posts, approves and
 * cancels nothing; an entry that is the owner's is corrected by the agent
 * and approved as any other. Set on the page only (POST
 * /api/approvals/household-owner-answer): no agent tool sets one, the
 * agent reads them with get_household_owner_money.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { listApprovalRecords } from './approvals';
import { AgentToolError } from './errors';
import { overruledBy } from './rejectedCancels';
import { recordApproverAction } from './selfApproval';

export const HOUSEHOLD_OWNER_ANSWER = 'HouseholdOwnerAnswer';
export const OWNER_ANSWERS = ['owner', 'business', 'undone'] as const;
export type OwnerAnswer = typeof OWNER_ANSWERS[number];

export interface OwnerAnswerRow {
  answer: 'owner' | 'business';
  by: string;
  at: string | null;
}

/** The answer in force for each document ("JournalEntry:JV-1001"). */
export async function ownerAnswers(
  fyo: Fyo
): Promise<Map<string, OwnerAnswerRow>> {
  const rows = (await fyo.db.getAllRaw(HOUSEHOLD_OWNER_ANSWER, {
    fields: [
      'name',
      'referenceType',
      'referenceName',
      'answer',
      'approverId',
      'created',
    ],
  })) as Record<string, unknown>[];
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  const out = new Map<string, OwnerAnswerRow>();
  for (const r of rows) {
    const key = `${String(r.referenceType)}:${String(r.referenceName)}`;
    if (r.answer === 'owner' || r.answer === 'business')
      out.set(key, {
        answer: r.answer,
        by: String(r.approverId),
        at: r.created ? new Date(r.created as string).toISOString() : null,
      });
    else out.delete(key);
  }
  return out;
}

/**
 * The cancel an agent asked for that still waits or is approved, if any. Not
 * one that a rejection overrules (issue 328): it cancels nothing.
 */
export async function correctionOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<{ approval: string; status: 'pending' | 'approved' } | null> {
  const all = await listApprovalRecords(fyo, {
    schemaName,
    name,
    action: 'cancel',
  });
  const live = all.find(
    (a) =>
      a.status === 'pending' ||
      (a.status === 'approved' && !overruledBy(a, all))
  );
  return live
    ? {
        approval: live.id,
        status: live.status === 'approved' ? 'approved' : 'pending',
      }
    : null;
}

/**
 * Record an answer. `asked` says whether Pacioli asks about the document
 * (householdOwnerMoney's list for its year): nothing else takes one.
 */
export async function setOwnerAnswer(
  fyo: Fyo,
  input: {
    schemaName: string;
    name: string;
    answer: OwnerAnswer;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  asked: () => Promise<boolean>
): Promise<{
  schemaName: string;
  name: string;
  answer: 'owner' | 'business' | null;
  changed: boolean;
  actionId: string | null;
}> {
  const { schemaName, name, answer } = input;
  const before =
    (await ownerAnswers(fyo)).get(`${schemaName}:${name}`)?.answer ?? null;
  const after = answer === 'undone' ? null : answer;
  const same = { schemaName, name, answer: after };
  if (!(await asked()))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${name} isn't one of the entries Pacioli asks about: it isn't posted, it was cancelled, or its description doesn't suggest the owner's own money. Nothing was changed.`,
      { reason: 'NOT_ASKED', field: 'name', schemaName, name }
    );
  if (before === after) return { ...same, changed: false, actionId: null };
  const correction = await correctionOf(fyo, schemaName, name);
  if (correction)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${name} is already being corrected: ${correction.approval} asks to cancel it. Decide that request first. Nothing was changed.`,
      { reason: 'CORRECTION_WAITING', approval: correction.approval }
    );
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'answer_household_owner_money',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { schemaName, name, answer, before },
    });
    await fyo.doc
      .getNewDoc(HOUSEHOLD_OWNER_ANSWER, {
        referenceType: schemaName,
        referenceName: name,
        answer,
        approverId: input.approverId,
        actionId: id,
      } as DocValueMap)
      .sync();
    return id;
  });
  return { ...same, changed: true, actionId };
}
