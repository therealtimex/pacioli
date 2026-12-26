/**
 * Issue 310: what a company file put back from a backup can't know. An older
 * file has a person whom the owner has removed since, with a signature that
 * still fits, a higher limit, or questions still on. So a note beside the file
 * counts the owner's acts on people, limits and the switch, keeps whether
 * questions are stopped, and the numbers of the last message given out and of
 * the last answer recorded.
 *
 * It is written just before the change is committed. A stop in between leaves
 * the note ahead of the file, which blocks: the safe side.
 */
import type { Fyo } from 'fyo';
import { beforeCommit } from 'models/dbTransaction';
import { currentCompanyId } from '../companyContext';

export interface AskingNote {
  acts: number;
  lastMessage: number;
  lastReply: number;
  stopped: boolean;
}
/** `nowhere`: a company in memory, of which there is no older file. */
export type NoteRead = AskingNote | 'nothing' | 'unreadable' | 'nowhere';

export const isNote = (n: NoteRead): n is AskingNote => typeof n === 'object';

export interface NoteMemory {
  /** Null: there is none. Undefined: nowhere to keep it. Throws: unreadable. */
  read(companyId: string): AskingNote | null | undefined;
  write(companyId: string, note: AskingNote): void;
}
let memory: NoteMemory | null = null;
export function setAskingNote(m: NoteMemory | null): void {
  memory = m;
}

export function readNote(): NoteRead {
  if (!memory) return 'nowhere';
  try {
    const note = memory.read(currentCompanyId());
    return note === undefined ? 'nowhere' : note ?? 'nothing';
  } catch {
    return 'unreadable';
  }
}

/** With this transaction, as the last thing before it commits. */
export function writeNoteWith(fyo: Fyo, note: AskingNote): void {
  const id = currentCompanyId();
  beforeCommit(fyo, () => memory?.write(id, note));
}
