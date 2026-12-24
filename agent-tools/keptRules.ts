/**
 * Issue 359, part 4: the copy of the approval rules beside the company file.
 *
 * It holds the version Pacioli last ran this company with, as stored in the
 * file. An older company file put back has older rules, or none; without the
 * copy nothing would say so. approvalRules.ts compares the two at every use.
 *
 * The server keeps it (server/rulesMemory.ts). Outside a server, and for a
 * company in memory only, there is nowhere to keep one, and the file counts.
 */
import { currentCompanyId } from './companyContext';

export interface RulesMemory {
  /** Null: none kept yet; undefined: nowhere to keep one. */
  read(companyId: string): string | null | undefined;
  write(companyId: string, text: string): void;
}
let memory: RulesMemory | null = null;
export function setRulesMemory(m: RulesMemory | null): void {
  memory = m;
}

/** `unreadable`: there is something, and it isn't a version of the rules. */
export type KeptRules =
  | { at: 'nowhere' | 'none' | 'unreadable' }
  | { at: 'kept'; row: Record<string, unknown> };

export function keptRules(): KeptRules {
  try {
    const text = memory?.read(currentCompanyId());
    if (text === undefined) return { at: 'nowhere' };
    if (text === null) return { at: 'none' };
    const row = JSON.parse(text) as unknown;
    return typeof row === 'object' && row !== null && !Array.isArray(row)
      ? { at: 'kept', row: row as Record<string, unknown> }
      : { at: 'unreadable' };
  } catch {
    return { at: 'unreadable' };
  }
}

/** Throws when it can't be written. */
export function keepRules(row: Record<string, unknown>): void {
  memory?.write(currentCompanyId(), JSON.stringify(row));
}
