/**
 * Issue 268: the note of what was withdrawn (agent-tools/withdrawnNote.ts says
 * why): `withdrawn.json`, 0600, in the company's folder (`main`'s in the data
 * folder). With `main` in memory (no data folder) nothing is kept.
 */
import fs from 'fs';
import {
  NotedWithdrawal,
  setWithdrawnMemory,
  WithdrawnMemory,
} from '../agent-tools/withdrawnNote';
import { besideCompanyFile } from './agentKeyMemory';
import { writeNoteFile } from './askingNote';

export const WITHDRAWN_FILE = 'withdrawn.json';

const isEntry = (x: Partial<NotedWithdrawal> | null): x is NotedWithdrawal =>
  typeof x?.act?.name === 'string' &&
  Array.isArray(x.approvals) &&
  Array.isArray(x.documents);

const memory: WithdrawnMemory = {
  read(id) {
    const file = besideCompanyFile(id, WITHDRAWN_FILE);
    if (!file || !fs.existsSync(file)) return null;
    const { withdrawn } = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      withdrawn?: Partial<NotedWithdrawal>[];
    };
    if (!Array.isArray(withdrawn))
      throw new Error(`${WITHDRAWN_FILE} doesn't say what was withdrawn`);
    return withdrawn.filter(isEntry);
  },
  write(id, all) {
    const file = besideCompanyFile(id, WITHDRAWN_FILE);
    if (file) writeNoteFile(file, { withdrawn: all });
  },
};

/** A company was just made here: an earlier one's note says nothing of it. */
export function newWithdrawnNote(id: string): void {
  const file = besideCompanyFile(id, WITHDRAWN_FILE);
  if (file && fs.existsSync(file)) memory.write(id, []);
}

/** The server keeps it; outside a server nothing is remembered. */
export function keepWithdrawnNote(): void {
  setWithdrawnMemory(memory);
}
