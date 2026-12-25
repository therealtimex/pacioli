/**
 * Issue 360: what a person's device shows of a change is compared with what
 * it does when they confirm it. An act that records a clock's time, or a new
 * row's name, would do something else each time: nobody could confirm it.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { RecordedAct, whatIsRecorded } from '../recordedAct';

/** Runs it twice at one signed time, and undoes both: what each records. */
export async function triedTwice(
  fyo: Fyo,
  run: () => Promise<unknown>
): Promise<RecordedAct[][]> {
  const each: RecordedAct[][] = [];
  for (let i = 0; i < 2; i++) {
    const undo = new Error('only tried');
    try {
      await withDbTransaction(fyo, async () => {
        const at = '2026-01-02T03:04:05.678Z';
        each.push((await whatIsRecorded(run, at)).does);
        throw undo;
      });
    } catch (error) {
      if (error !== undo) throw error;
    }
  }
  return each;
}
