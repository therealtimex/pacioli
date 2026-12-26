/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 192: a till draft that posting never stopped at, approved under an
 * approver key replaced since. Posting is tried in every way under the new
 * key, as it is, in a closed period and with its account disabled. None of
 * the refusals may be written down for the approval: a written one lets go of
 * the draft. Synthetic companies only.
 */
import type { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import type { Test } from 'tape';
import { eventsOf } from '../approvalEvents';
import { invokeAgentTool } from '../invoke';
import { dateToISO } from '../money';

type Any = any;
const SI = 'SalesInvoice';
let seq = 0;

export async function madeOnPurpose(
  t: Test,
  x: {
    fyo: Fyo;
    name: string;
    batch: string;
    newKey: string;
    discard: () => Promise<{ code: string } | null>;
    post: () => Promise<unknown>;
  }
): Promise<void> {
  const { fyo, name, batch } = x;
  process.env.PACIOLI_APPROVER_TOKEN = x.newKey;
  const call = (tool: string, input: Any) =>
    invokeAgentTool(fyo, tool, {
      idempotencyKey: `on-purpose-${tool}-${++seq}`,
      agentId: 'on-purpose-agent',
      reason: 'issue 192 test',
      ...input,
    });
  const code = async (run: () => Promise<unknown>) => {
    try {
      const out = (await run()) as Any;
      const stopped = (out?.result ?? out)?.stoppedAt;
      return `stopped ${String(stopped?.code ?? JSON.stringify(stopped))}`;
    } catch (e) {
      return String((e as Any).code ?? e);
    }
  };
  const doc = (await fyo.doc.getDoc(SI, name)) as Any;
  const day = dateToISO(doc.date as Date) as string;
  const account = await fyo.doc.getDoc('Account', String(doc.items[0].account));
  const lock = (lockDate: string | null) =>
    setPeriodLock(fyo, {
      lockDate,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'made up for issue 192',
      reopen: !lockDate,
    });
  const states: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ['as it is', () => Promise.resolve(), () => Promise.resolve()],
    ['its period closed', () => lock(day.slice(0, 10)), () => lock(null)],
    [
      'its account disabled',
      () => account.setAndSync('disabled', true),
      () => account.setAndSync('disabled', false),
    ],
  ];
  const written = async () =>
    (await eventsOf(fyo, batch)).filter((e) => e.kind === 'submitRefused')
      .length;
  for (const [state, set, unset] of states) {
    await set();
    try {
      for (const [way, run] of [
        [
          'submit_document',
          () => call('submit_document', { schemaName: SI, name }),
        ],
        ['submit_batch', () => call('submit_batch', { batchId: batch })],
        ["the till's post", x.post],
      ] as [string, () => Promise<unknown>][]) {
        const before = await written();
        const said = await code(run);
        const now = (await written()) - before;
        t.equal(
          now,
          0,
          `on purpose: ${state}, ${way}: ${said}, written ${now}`
        );
      }
      const no = await x.discard();
      t.equal(
        no?.code,
        'SESSION_LOCKED',
        `on purpose: ${state}: ${no ? 'locked' : 'DISCARDED'}`
      );
      if (!no) return;
    } finally {
      await unset();
    }
  }
}
