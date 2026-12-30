/* eslint-disable no-console */
/**
 * Pacioli headless server entry point: `yarn server`.
 *
 * Starts the accounting core (fyo + models + backend) in this Node process
 * against PACIOLI_DB and serves HTTP on 127.0.0.1:PACIOLI_PORT.
 */
import path from 'path';
import { startServer } from './app';
import { mainRefusal } from './companies';
import { readConfig } from './config';
import { agentKeyWords } from './agentKeyMemory';
import { RELEASE_DIR } from './keyRelease';
import { goOnAfterRefusals } from './oneQueue';

async function main() {
  goOnAfterRefusals();
  const config = readConfig();
  // `Show keys once` without the Local App: its file and records are beside
  // the company file (local-app/start.js names its data folder itself).
  if (!process.env[RELEASE_DIR]?.trim() && config.dbPath !== ':memory:')
    process.env[RELEASE_DIR] = path.dirname(config.dbPath);
  const running = await startServer(config);
  if (running.setupPending) {
    console.log(
      `[pacioli] no company at ${config.dbPath}: waiting for the setup page ` +
        `(POST /api/setup/company)`
    );
  } else if (mainRefusal()) {
    // Issue 234, issue 359: the reason is logged already. The server stays, at
    // the company list, which says it too; the other companies are open.
    console.log('[pacioli] no main company is open');
  } else {
    const { core } = running;
    console.log(
      `[pacioli] ${core.created ? 'created' : 'opened'} "${
        core.companyName
      }" ` + `(${core.countryCode || '-'}, ${core.currency}) at ${core.dbPath}`
    );
    if (core.created) console.log(`[pacioli] ${await agentKeyWords()}`);
  }
  console.log(`[pacioli] listening on ${running.url}`);

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) {
      return;
    }

    stopping = true;
    console.log(`[pacioli] ${signal}: closing`);
    await running.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));
}

main().catch((error) => {
  console.error('[pacioli] failed to start:', error);
  process.exit(1);
});
