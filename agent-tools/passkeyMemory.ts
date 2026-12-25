/**
 * Issue 360: where the copy of the passkeys' chain beside the company file is
 * read and written. passkeyCopy.ts says what is in it; here is only whether
 * there is one, for whoever must not go by the file alone.
 */
import { currentCompanyId } from './companyContext';
import type { RulesMemory } from './keptRules';

let memory: RulesMemory | null = null;
export function setPasskeysMemory(m: RulesMemory | null): void {
  memory = m;
}
export const passkeysMemory = () => memory;

/**
 * It is there, whatever it says, also when it can't be read: only a company
 * with passkeys has one. Not for a company that has no folder.
 */
export function passkeysBeside(): boolean {
  try {
    return typeof memory?.read(currentCompanyId()) === 'string';
  } catch {
    return true;
  }
}
