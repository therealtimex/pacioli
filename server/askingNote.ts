/**
 * Issue 310: the note of what the owner said about asking people
 * (agent-tools/asking/note.ts says why): `asking.json`, 0600, in the company's
 * folder (`main`'s in the data folder). It names nobody. With `main` in memory
 * (no data folder) nothing is kept.
 */
import fs from 'fs';
import path from 'path';
import { NoteMemory, setAskingNote } from '../agent-tools/asking/note';
import { besideCompanyFile } from './agentKeyMemory';

export const ASKING_FILE = 'asking.json';

const isCount = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0;

/** Writes a note beside a company file: all of it, or as it was before. */
export function writeNoteFile(file: string, value: object): void {
  const tmp = `${file}.tmp`;
  const at = new Date().toISOString();
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, `${JSON.stringify({ ...value, at })}\n`);
    fs.fchmodSync(fd, 0o600);
    // On the disk before it takes the old one's place: after a crash an
    // empty note would stop every question for nothing.
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  // So that a loss of power doesn't bring the old one back. Windows can't.
  if (process.platform === 'win32') return;
  const folder = fs.openSync(path.dirname(file), 'r');
  try {
    fs.fsyncSync(folder);
  } finally {
    fs.closeSync(folder);
  }
}

const memory: NoteMemory = {
  read(id) {
    const file = besideCompanyFile(id, ASKING_FILE);
    if (!file) return undefined;
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const n = JSON.parse(text) as Partial<Record<string, unknown>> | null;
    if (n && isCount(n.acts) && isCount(n.lastMessage))
      if (isCount(n.lastReply) && typeof n.stopped === 'boolean')
        return {
          acts: n.acts,
          lastMessage: n.lastMessage,
          lastReply: n.lastReply,
          stopped: n.stopped,
        };
    throw new Error(`${ASKING_FILE} doesn't say what the owner did last`);
  },
  write(id, note) {
    const file = besideCompanyFile(id, ASKING_FILE);
    if (!file) return;
    writeNoteFile(file, note);
  },
};

/** A company was just made here: an earlier one's note says nothing of it. */
export function newAskingNote(id: string): void {
  const file = besideCompanyFile(id, ASKING_FILE);
  if (file && fs.existsSync(file))
    memory.write(id, {
      ...{ acts: 0, lastMessage: 0, lastReply: 0 },
      stopped: true,
    });
}

/** The server keeps it; outside a server nothing is remembered. */
export function keepAskingNote(): void {
  setAskingNote(memory);
}
