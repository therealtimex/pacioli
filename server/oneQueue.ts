/**
 * Issues 401 and 303: whoever touches an open company's file, to write or to
 * read, holds that company's write queue (agent-tools/writeQueue.ts). A company
 * file has one connection, so a write beside the queue would be part of
 * whatever act runs then: told done, and undone with it. A read would see what
 * is only tried or half posted. What must be answered beside the queue comes
 * from memory (agent-tools/lastRead.ts).
 *
 * While an act has the queue, any other statement is refused. It never waits
 * here: the act could be waiting for the same answer. Without an act nothing
 * can go wrong yet: tests refuse it all the same, and in use the log says so.
 */
import { DatabaseHandler } from 'fyo/core/dbHandler';
import type { Fyo } from 'fyo';
import { CompanyContext, currentCompany } from '../agent-tools/companyContext';
import { AgentToolError } from '../agent-tools/errors';
import {
  againstTheQueue,
  atEndOfActs,
  atStartOfActs,
  hasAnyWriteQueue,
  hasWriteQueue,
  isQueueHeld,
} from '../agent-tools/writeQueue';
import { noteEnd } from '../agent-tools/ledgerEnd';
import { noteBooksWrite } from '../agent-tools/booksMark';
import { keepLastRead, readAgain } from '../agent-tools/lastRead';
import { giveMoments, inOnePiece, moment } from '../agent-tools/moments';
import { companies } from './companies';

/** How long an act goes on before others get a moment. */
const TURN_MS = 30;

const said = new Set<string>();
/** The refusals made here. */
const refusals = new WeakSet<object>();
function refuseOutside(fyo: Fyo, what: string): void {
  const company = companies().find((c) => c.fyo() === fyo);
  if (!company || hasWriteQueue(company.id)) return;
  const words = `Outside the write queue: ${what}`;
  if (isQueueHeld(company.id)) {
    // eslint-disable-next-line no-console
    console.error('[pacioli]', new Error(`${words}, during an act`));
    const refusal = new AgentToolError(
      'SERVICE_UNAVAILABLE',
      'Pacioli is working on something else in this company. This was not read and nothing was saved; try again when that has ended.',
      { reason: 'company_busy' }
    );
    refusals.add(refusal);
    throw refusal;
  }
  // The opening of a file, a command, a spec.
  if (!currentCompany()) return;
  if (said.has(what)) return;
  againstTheQueue(words);
  // In use it goes on: said once.
  said.add(what);
}

/** Settings that couldn't be read after a refused write. */
async function readRefused(company: CompanyContext): Promise<void> {
  try {
    await company.fyo()?.doc.readUnread();
  } catch {
    // Nor can they now: they stay marked, and the act says so itself.
  }
}

export function watchWrites(): void {
  giveMoments(TURN_MS);
  keepLastRead();
  atStartOfActs((company) => inOnePiece(() => readRefused(company)));
  // Its answer has gone out by then: whoever got it finds the queue free.
  atEndOfActs((company) =>
    inOnePiece(async () => {
      await readAgain(company);
      // Issue 361: what it wrote into the record is saved by now.
      const fyo = company.fyo();
      if (fyo) await noteEnd(fyo);
    })
  );
  DatabaseHandler.touching = refuseOutside;
  DatabaseHandler.written = noteBooksWrite;
  DatabaseHandler.pausing = () => (hasAnyWriteQueue() ? moment() : undefined);
}

/**
 * A refusal that nobody waits for must not end the server in the middle of
 * somebody's act: that statement did nothing, and the log has it. Any other
 * error that nobody caught ends it, as before.
 */
export function goOnAfterRefusals(): void {
  process.on('unhandledRejection', (error) => {
    if (!refusals.has(error as object)) throw error;
  });
}
