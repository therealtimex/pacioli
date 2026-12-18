/**
 * Issue 231 part 2: the typed door to local-app/backupSources.js, which
 * keeps a company's attached source files with its backups. The launcher
 * runs the same file before any TypeScript is loaded, so there is one copy
 * of the rule.
 */
export interface KeepSourcesResult {
  /** Hashes copied by this call. */
  kept: string[];
  /** How many were kept already (not read again). */
  already: number;
  /** Files left out: their content no longer matches their name. */
  skipped: string[];
  /** Files that couldn't be kept (sha256 null: the folder couldn't be read). */
  failed: { sha256: string | null; error: string }[];
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared = require('../../local-app/backupSources') as {
  keepSources: (
    sourcesFolder: string,
    backupsFolder: string,
    options?: { log?: (m: string) => void }
  ) => KeepSourcesResult;
};

/** Copies the files of `sourcesFolder` not kept yet into `<backupsFolder>/sources/`. */
export function keepSourcesWithBackups(
  sourcesFolder: string,
  backupsFolder: string,
  options: { log?: (m: string) => void } = {}
): KeepSourcesResult {
  return shared.keepSources(sourcesFolder, backupsFolder, options);
}
