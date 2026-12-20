/**
 * Issue 234, round 2 (RFC research/advisory/10 §4 I1; plan
 * team/task/tz1/234/PLAN-234-r2.md A3): open a what-if copy as a Fyo of its
 * own, with the what-if gate.
 *
 * Never `createServerFyo` (which gives the approvals gate) and never
 * `openCompany` (whose repairs write beside the file, and whose refusal of
 * a copy is the point of round 1). In order:
 * 1. the marker, read only (a file without one is not a copy:
 *    WHATIF_MARKER_MISSING);
 * 2. the app version the copy was last opened with, read only: another
 *    version's copy is refused (WHATIF_OUTDATED) before anything connects,
 *    since connecting would migrate it and back it up beside itself;
 *    refresh_whatif makes it again from the books;
 * 3. connect (a same-version file has nothing to migrate, so nothing is
 *    backed up) and initialise.
 * The caller closes it. Only this file imports ./gate.ts (I1).
 */
import BetterSqlite3 from 'better-sqlite3';
import { DatabaseManager } from 'backend/database/manager';
import { AgentToolError } from 'agent-tools/errors';
import { readMarker } from 'agent-tools/whatif/builder';
import { Fyo } from 'fyo';
import { registerPostingGate } from 'models/posting/gate';
import { initializeInstance } from 'setup/initialization';
import packageJson from '../../package.json';
import { ServerAuthDemux } from '../core';
import { whatIfGate } from './gate';

/** The app version a SQLite file was last opened with, read only. */
export function fileAppVersion(file: string): string | null {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    const row = db
      .prepare(
        "SELECT value FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = 'version'"
      )
      .get() as { value?: unknown } | undefined;
    return row?.value === undefined || row.value === null
      ? null
      : String(row.value);
  } finally {
    db.close();
  }
}

export async function openWhatIfFyo(file: string): Promise<Fyo> {
  const marker = readMarker(file);
  if (!marker)
    throw new AgentToolError(
      'CONFLICT',
      `${file} holds no what-if copy marker: it is not a copy, and it is not opened as one (WHATIF_MARKER_MISSING).`,
      { reason: 'WHATIF_MARKER_MISSING' }
    );
  const version = fileAppVersion(file);
  if (version !== packageJson.version)
    throw new AgentToolError(
      'CONFLICT',
      `The what-if copy "${marker.copyId}" was made by Pacioli ${String(
        version
      )}, and this is ${
        packageJson.version
      }: it is not opened (WHATIF_OUTDATED), so nothing in it changes. Make it again from the books with refresh_whatif {copyId: "${
        marker.copyId
      }"}; its entries are posted again in the new copy.`,
      {
        reason: 'WHATIF_OUTDATED',
        copyId: marker.copyId,
        copyVersion: version,
        appVersion: packageJson.version,
      }
    );
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: ServerAuthDemux,
    isElectron: false,
    isTest: false,
  });
  fyo.store.appVersion = packageJson.version;
  fyo.store.platform = process.platform;
  fyo.store.language = 'English';
  registerPostingGate(fyo, whatIfGate);
  try {
    const countryCode = await fyo.db.connectToDatabase(file);
    await initializeInstance(file, false, countryCode, fyo);
  } catch (e) {
    await fyo.close().catch(() => undefined);
    throw e;
  }
  return fyo;
}
