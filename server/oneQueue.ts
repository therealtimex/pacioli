/**
 * Issue 401: every write to an open company holds that company's write queue
 * (agent-tools/invoke.ts). A company file has one connection, so one that
 * doesn't would be part of whatever act runs then: told done, and undone with
 * it. Tests refuse such a write; in use it is said in the log.
 */
import { DatabaseHandler } from 'fyo/core/dbHandler';
import { currentCompany } from '../agent-tools/companyContext';
import { againstTheQueue, hasWriteQueue } from '../agent-tools/invoke';
import { companies } from './companies';

export function watchWrites(): void {
  DatabaseHandler.writing = (fyo, what) => {
    // Outside a request: the opening of a file, a command, a spec.
    if (!currentCompany()) return;
    const company = companies().find((c) => c.fyo() === fyo);
    if (company && !hasWriteQueue(company.id))
      againstTheQueue(`Outside the write queue: ${what}`);
  };
}
