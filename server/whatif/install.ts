/**
 * Issue 234, round 2 (plan team/task/tz1/234/PLAN-234-r2.md A5): the server
 * hands the copy opener to agent-tools, which never imports `server/`, as
 * it hands over the company list (server/companies.ts setCompanyLister).
 */
import { setWhatIfOpener } from 'agent-tools/whatif/session';
import { openWhatIfFyo } from './open';

export function installWhatIfOpener(): void {
  setWhatIfOpener(openWhatIfFyo);
}
