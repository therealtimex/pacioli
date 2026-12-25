/**
 * Issue 360: what a request records while it runs, so that a person's device
 * shows and signs what a change does, with before and after, and not only
 * what was asked (passkeyChanges.ts).
 */
import { AsyncLocalStorage } from 'async_hooks';

/** An approver action, or a configuration change's audit record. */
export interface RecordedAct {
  action: string;
  detail: Record<string, unknown>;
}
const recorders = new AsyncLocalStorage<{ does: RecordedAct[]; at: string }>();

/** Each act that is recorded while `run` runs, in order. `at`: see timeOfAct. */
export async function whatIsRecorded<T>(
  run: () => Promise<T>,
  at: string
): Promise<{ result: T; does: RecordedAct[] }> {
  const does: RecordedAct[] = [];
  return { result: await recorders.run({ does, at }, run), does };
}

/** Says it to whoever listens. As it is stored, so nothing changes it later. */
export function noteAct(action: string, detail: Record<string, unknown>) {
  recorders
    .getStore()
    ?.does.push(JSON.parse(JSON.stringify({ action, detail })) as RecordedAct);
}

/**
 * The time that an act writes into what it records. While it is tried and
 * when it is confirmed, it is the one that was signed: with the clock's, it
 * would do something else each time, and nobody could ever confirm it.
 */
export const timeOfAct = (): string =>
  recorders.getStore()?.at ?? new Date().toISOString();
