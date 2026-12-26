/**
 * Issue 401: every write to an open company holds that company's write queue
 * (agent-tools/invoke.ts). A company file has one connection, so one that
 * doesn't would be part of whatever act runs then: told done, and undone with
 * it. Tests refuse such a write; in use it is said in the log.
 */
import { DatabaseHandler } from 'fyo/core/dbHandler';
import { currentCompany, MAIN_COMPANY } from '../agent-tools/companyContext';
import { hasWriteQueue, watchWaits } from '../agent-tools/invoke';
import { companies } from './companies';

const REFUSE = Symbol.for('pacioli.test.refuseUnqueuedWrites');

function wrong(what: string): void {
  const error = new Error(what);
  // eslint-disable-next-line no-console
  console.error('[pacioli]', error);
  if ((globalThis as Record<symbol, unknown>)[REFUSE]) throw error;
}

export function watchWrites(): void {
  DatabaseHandler.writing = (fyo, what) => {
    // Outside a request: the opening of a file, a command, a spec.
    if (!currentCompany()) return;
    const company = companies().find((c) => c.fyo() === fyo);
    if (company && !hasWriteQueue(company.id))
      wrong(`Outside the write queue: ${what}`);
  };
  // Only main's requests act in other companies (the owner's list of them).
  watchWaits((has, wants) => {
    if (has !== MAIN_COMPANY)
      wrong(`${has} has its write queue and waits for ${wants}'s`);
  });
}
