/**
 * Issue 360: what a person's device shows of a change is compared with what
 * it does when they confirm it. An act that records a clock's time, or a new
 * row's name, would do something else each time: nobody could confirm it.
 */
import type { Fyo } from 'fyo';
import type { Test } from 'tape';
import { withDbTransaction } from 'models/dbTransaction';
import { RecordedAct, whatIsRecorded } from '../recordedAct';

/** Runs it twice at one signed time, and undoes both: what each records. */
export async function triedTwice(
  fyo: Fyo,
  run: () => Promise<unknown>
): Promise<RecordedAct[][]> {
  const each: RecordedAct[][] = [];
  for (let i = 0; i < 2; i++) {
    // So that the clock says something else.
    await new Promise((done) => setTimeout(done, 5));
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

/**
 * In a spec that makes many of a kind: the first of each that goes through is
 * tried twice before it is done. `all` says that each named kind was, that it
 * recorded something, and the same both times.
 */
export function firstOfEach() {
  const tried = new Map<string, RecordedAct[][]>();
  return {
    async run<T>(fyo: Fyo, kind: string, act: () => Promise<T>): Promise<T> {
      if (!tried.has(kind))
        try {
          const does = await triedTwice(fyo, act);
          // A route answers a refusal, and what changes nothing says nothing.
          if (does[0].length) tried.set(kind, does);
        } catch {
          // Refused: the spec says how, and the next one is tried.
        }
      return act();
    },
    all(t: Test, kinds: string[]) {
      for (const kind of kinds) {
        const [one, two] = tried.get(kind) ?? [];
        t.ok(one?.length, `${kind}: tried, and it records something`);
        t.deepEqual(two, one, `${kind}: the same at one signed time`);
      }
    },
  };
}
