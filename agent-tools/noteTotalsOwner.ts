/**
 * Issue 413: the owner's word on a note whose total Frappe Books worked out
 * (noteTotals.ts). It puts the note aside, or takes that back; nothing is
 * posted and no document changes. One approver action and one NoteTotal
 * AuditRecord tied to it for each note, all in one transaction.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { CopyAct } from './companyCopy';
import { validationError } from './errors';
import {
  NOTE_ANSWERED,
  NOTE_ANSWERS,
  NoteAnswer,
  NoteOnList,
  notesToLookAt,
} from './noteTotals';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';

export async function answerNoteTotals(
  fyo: Fyo,
  body: Record<string, unknown>,
  by: CopyAct
): Promise<NoteOnList[]> {
  const asked = Array.isArray(body.notes) ? (body.notes as Asked[]) : [];
  if (!asked.length) throw refused('notes', 'the notes that it is about');
  const answer = body.answer as NoteAnswer;
  const list = await notesToLookAt(fyo, { answered: true });
  // Every one is looked at before the first is written.
  const its = asked.map((one) => {
    const note = list.find(
      (n) => n.schemaName === one?.schemaName && n.note === one?.note
    );
    if (!note) throw refused('notes', `${String(one?.note)} isn't on the list`);
    const can: readonly NoteAnswer[] = note.answer
      ? ['open']
      : NOTE_ANSWERS[note.state];
    // The state that the owner saw: it may be another by now.
    if (one.state !== note.state || !can.includes(answer))
      throw refused(
        one.state !== note.state ? 'notes' : 'answer',
        `${note.note} is ${note.state} now: ${can.join(' or ')}`
      );
    return note;
  });
  if (new Set(its).size !== its.length)
    throw refused('notes', 'a note is there twice');
  await withDbTransaction(fyo, async () => {
    for (const note of its) await record(fyo, note, answer, by);
  });
  return notesToLookAt(fyo, { answered: true });
}

interface Asked {
  schemaName?: unknown;
  note?: unknown;
  state?: unknown;
}

const refused = (field: string, message: string) =>
  validationError([{ field, message: `${message}. Nothing was saved.` }]);

async function record(
  fyo: Fyo,
  its: NoteOnList,
  answer: NoteAnswer,
  by: CopyAct
) {
  const said = { state: its.state, answer };
  const actionId = await recordApproverAction(fyo, {
    action: NOTE_ANSWERED,
    ...by,
    detail: { schemaName: its.schemaName, name: its.note, ...said },
  });
  await fyo.doc
    .getNewDoc(ModelNameEnum.AuditRecord, {
      name: `approver-action:${actionId}#${its.note}`,
      run: `approver-action:${actionId}`,
      source: NOTE_ANSWERED,
      kind: 'NoteTotal',
      referenceType: APPROVER_ACTION,
      referenceName: actionId,
      targetType: its.schemaName,
      targetName: its.note,
      before: JSON.stringify(its.answer ?? null),
      after: JSON.stringify({ ...said, by: by.approverId, reason: by.reason }),
      note: `${NOTE_ANSWERED} by ${by.approverId} (owner): ${by.reason}`,
    })
    .sync();
}
