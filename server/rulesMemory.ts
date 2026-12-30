/**
 * Issue 359, part 4: the copy of the approval rules beside each company file
 * (agent-tools/keptRules.ts says why): `approval-rules.json`, 0600, in the
 * company's folder (`main`'s in the data folder), written whole and then put
 * in place. With `main` in memory (no data folder) nothing is kept.
 */
import fs from 'fs';
import path from 'path';
import { RulesMemory, setRulesMemory } from '../agent-tools/keptRules';
import { othersIn } from '../agent-tools/ledgerEnd';
import { setPasskeysMemory } from '../agent-tools/passkeyMemory';
import { setSignInsMemory } from '../agent-tools/signInsBeside';
import { besideCompanyFile } from './agentKeyMemory';

export const RULES_FILE = 'approval-rules.json';
/** Issue 360: the same for the passkeys' chain (agent-tools/passkeyCopy.ts). */
export const PASSKEYS_FILE = 'approval-passkeys.json';
/** Issue 414: and for the users' sign-ins (agent-tools/signInsBeside.ts). */
export const SIGN_INS_FILE = 'sign-ins.json';
/** Its counts of tries by slot, written whole once a second at most. */
export const SIGN_IN_SLOTS_FILE = 'sign-in-slots.json';
/** Issue 361: and for the end of the ledger record (ledgerEndMemory.ts). */
export const END_FILES = ['ledger-record.json', 'ledger-record-earlier.json'];

/** The new name too is on the disk then; not every system can (Windows). */
export function syncFolder(dir: string): void {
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

function besideFile(name: string): RulesMemory {
  return {
    read(id) {
      const file = besideCompanyFile(id, name);
      if (!file) return undefined;
      try {
        return fs.readFileSync(file, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    write(id, text) {
      const file = besideCompanyFile(id, name);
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
  };
}

/** The server keeps the copies; outside a server nothing is kept. */
export function keepRulesMemory(): void {
  setRulesMemory(besideFile(RULES_FILE));
  setPasskeysMemory(besideFile(PASSKEYS_FILE));
  setSignInsMemory(besideFile(SIGN_INS_FILE), besideFile(SIGN_IN_SLOTS_FILE));
}

/**
 * A company was just made at this place: a copy found there is of another one
 * that was here before. It is moved aside, never deleted. The end notes of
 * other company files in the folder stay.
 */
export function setAsideKeptRules(id: string, dbPath: string): void {
  const notes: { file: string; aside: string }[] = [];
  for (const kept of [
    ...[RULES_FILE, PASSKEYS_FILE, SIGN_INS_FILE, SIGN_IN_SLOTS_FILE],
    ...END_FILES,
  ]) {
    const file = besideCompanyFile(id, kept);
    if (!file || !fs.existsSync(file)) continue;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const { dir, name, ext } = path.parse(file);
    const aside = path.join(dir, `${name}.before-${stamp}${ext}`);
    fs.renameSync(file, aside);
    if (END_FILES.includes(kept)) notes.push({ file, aside });
  }
  // Once all are out of the way: the company is made, whatever comes of this.
  for (const { file, aside } of notes)
    try {
      const others = othersIn(
        fs.readFileSync(aside, 'utf8'),
        path.basename(dbPath)
      );
      if (others) fs.writeFileSync(file, `${others}\n`, { mode: 0o600 });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[pacioli] ${aside} can't be read; what it says of other company files isn't kept:`,
        error
      );
    }
}
