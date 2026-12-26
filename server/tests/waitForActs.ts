/**
 * Issue 303: a spec that starts a server and also reads or writes in the
 * company's file directly, while something of the server may still run by
 * itself (a page that loads, the e-invoice worker). As anybody else it waits
 * for the act that has the queue then; the server would refuse it, and the
 * spec would fail now and then. Call it after each startServer.
 */
import { currentCompany } from 'agent-tools/companyContext';
import { hasWriteQueue, isQueueHeld } from 'agent-tools/writeQueue';
import { DatabaseHandler } from 'fyo/core/dbHandler';

export function waitForItsActs(company = 'main') {
  const { touching, pausing } = DatabaseHandler;
  // Not an act that the spec began itself: it would wait for its own end.
  const isSpec = () => !currentCompany() && !hasWriteQueue(company);
  const untilFree = async () => {
    while (isQueueHeld(company)) await new Promise((d) => setImmediate(d));
  };
  DatabaseHandler.touching = (of, what) =>
    isSpec() ? undefined : touching?.(of, what);
  DatabaseHandler.pausing = () =>
    isSpec() && isQueueHeld(company) ? untilFree() : pausing?.();
}
