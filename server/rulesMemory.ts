/**
 * Issue 359, part 4: the copy of the approval rules beside each company file
 * (agent-tools/keptRules.ts says why): `approval-rules.json`, 0600, in the
 * company's folder (`main`'s in the data folder), written whole and then put
 * in place. With `main` in memory (no data folder) nothing is kept.
 */
import fs from 'fs';
import path from 'path';
import { setRulesMemory } from '../agent-tools/keptRules';
import { besideCompanyFile } from './agentKeyMemory';

export const RULES_FILE = 'approval-rules.json';

/** The new name too is on the disk then; not every system can (Windows). */
function syncFolder(dir: string): void {
  let fd: number | null = null;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch {
    // The copy itself is whole; at worst the last one is found again.
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/** The server keeps the copies; outside a server nothing is kept. */
export function keepRulesMemory(): void {
  setRulesMemory({
    read(id) {
      const file = besideCompanyFile(id, RULES_FILE);
      if (!file) return undefined;
      try {
        return fs.readFileSync(file, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    write(id, text) {
      const file = besideCompanyFile(id, RULES_FILE);
      if (!file) return;
      const tmp = `${file}.tmp`;
      const fd = fs.openSync(tmp, 'w', 0o600);
      try {
        fs.writeFileSync(fd, `${text}\n`);
        fs.fchmodSync(fd, 0o600);
        // On the disk before it replaces the last one: a copy cut short by a
        // power failure would stop approvals until the owner confirms.
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
      syncFolder(path.dirname(file));
    },
  });
}

/**
 * A company was just made at this place: a copy found there is of another one
 * that was here before. It is moved aside, never deleted.
 */
export function setAsideKeptRules(id: string): void {
  const file = besideCompanyFile(id, RULES_FILE);
  if (!file || !fs.existsSync(file)) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const { dir, name, ext } = path.parse(file);
  fs.renameSync(file, path.join(dir, `${name}.before-${stamp}${ext}`));
}
