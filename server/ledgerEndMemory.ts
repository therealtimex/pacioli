/**
 * Issue 361: the notes of the ledger record's end (agent-tools/ledgerEnd.ts
 * says why), 0600, beside the company file:
 *
 * - `ledger-record.json`: after each act. It isn't waited for until the disk
 *   has it (10 ms and more), so a power cut can leave it empty.
 * - `ledger-record-earlier.json`: the same, and safely on the disk: once a
 *   minute at most, at a stop, and with whatever is found or accepted. Where
 *   the first can't be read this one holds, at worst a minute behind.
 *
 * One that can't be read at all, as when it belongs to another account, counts
 * as an empty one.
 *
 * Each is written whole under a name of its own and then put in place: two
 * servers can have one data folder.
 */
import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { runInCompany } from '../agent-tools/companyContext';
import { EndMemory, noteEnd, setEndMemory } from '../agent-tools/ledgerEnd';
import { ifQueueIsFree } from '../agent-tools/writeQueue';
import { companies } from './companies';
import { END_FILES, syncFolder } from './rulesMemory';

const SAFELY_EVERY_MS = 60_000;
/** When each company file's was last written safely. */
const safelyAt = new Map<string, number>();

function put(file: string, text: string, safely: boolean): void {
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, `${text}\n`);
      if (safely) fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
  if (safely) syncFolder(path.dirname(file));
}

/** Which couldn't be read: said once. */
const unread = new Set<string>();

const memory: EndMemory = {
  read(company) {
    const dir = path.dirname(company);
    return END_FILES.flatMap((name) => {
      const file = path.join(dir, name);
      try {
        const text = fs.readFileSync(file, 'utf8');
        unread.delete(file);
        return [text];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        if (!unread.has(file))
          // eslint-disable-next-line no-console
          console.error(`[pacioli] ${file} can't be read:`, error);
        unread.add(file);
        return [''];
      }
    });
  },
  write(company, text, safely) {
    const [each, earlier] = END_FILES.map((name) =>
      path.join(path.dirname(company), name)
    );
    const now = performance.now();
    const last = safelyAt.get(company);
    const isDue = last === undefined || now - last >= SAFELY_EVERY_MS;
    try {
      put(each, text, false);
    } finally {
      // Where one can't be written, perhaps the other can.
      if (safely || isDue) {
        put(earlier, text, true);
        safelyAt.set(company, now);
      }
    }
  },
};

/** The server keeps them; outside a server nothing is noted. */
export function keepEndMemory(): void {
  safelyAt.clear();
  setEndMemory(memory);
}

/** At a stop. An act that was cut off is left as it is: the note is behind. */
export async function noteEndsAtStop(): Promise<void> {
  for (const company of companies()) {
    const fyo = company.fyo();
    if (!fyo) continue;
    try {
      await runInCompany(company, () =>
        ifQueueIsFree(() => noteEnd(fyo, { safely: true }))
      );
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[pacioli] company ${company.id}: the end of the ledger record was not noted at the stop:`,
        error
      );
    }
  }
}
