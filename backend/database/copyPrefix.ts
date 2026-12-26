/** Issue 376: the typed door to local-app/copyPrefix.js, as backupSources.ts. */
import type { Database } from 'better-sqlite3';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared = require('../../local-app/copyPrefix') as {
  copyPrefix: (db: Database) => string;
  isCopyOf: (base: string, own: string) => boolean;
};
export const { copyPrefix, isCopyOf } = shared;
