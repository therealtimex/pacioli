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
const recorders = new AsyncLocalStorage<RecordedAct[]>();

/** Each act that is recorded while `run` runs, in order. */
export async function whatIsRecorded<T>(
  run: () => Promise<T>
): Promise<{ result: T; does: RecordedAct[] }> {
  const does: RecordedAct[] = [];
  return { result: await recorders.run(does, run), does };
}

/** Says it to whoever listens. As it is stored, so nothing changes it later. */
export function noteAct(action: string, detail: Record<string, unknown>) {
  recorders
    .getStore()
    ?.push(JSON.parse(JSON.stringify({ action, detail })) as RecordedAct);
}
