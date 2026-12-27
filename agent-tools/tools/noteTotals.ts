/** Issue 413: notes whose total Frappe Books worked out (../noteTotals.ts). */
import { notesToLookAt } from '../noteTotals';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';

const input = s.object({
  party: s.optional(
    s.string({ max: 200, description: 'Only the notes of this party.' })
  ),
});

export const getNoteTotalsTool: ReadTool = {
  name: 'get_note_totals',
  kind: 'read',
  description:
    "Issue 413: the credit and debit notes made in Frappe Books whose total it worked out wrongly, or whose total can't be told, until the owner has answered each; empty for every other company. Each has `state`: `mended` (put right when the file was opened: the other side has to be told), `toCorrect` (the balance is off by `balanceOff`), `gaveTooMuch` (the books go by a paper that gave more than is right), `unproven`, or `discountsCancel` (the note gave too much and its invoice took too little off); `paper` and `right`, the total it says and the sum of its goods and taxes less its discount; `raisesBalance`: it counts the wrong way round, so look at these first. Tell the Human the `words`, and `left.words` when it is there; propose no write-off of what is left. `entry`, when there is one, is ready for create_draft_journal_entry: pass its `input` on unchanged, only as its `note` says, and only when the Human asks. `clearedBefore`: entries and payments since the note that may have been for it already; show the Human each and ask before you draft. Never cancel such a note and never make a second one. Only the owner answers a note, in Pacioli; once the entry is posted, it leaves the list by itself. It reads only.",
  input,
  async run({ fyo }, { party }: InferShape<typeof input.shape>) {
    return { notes: await notesToLookAt(fyo, { party }) };
  },
};
