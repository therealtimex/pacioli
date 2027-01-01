/**
 * Issue 376: which company file was at this place last, the books or a copy
 * (agent-tools/companyCopy.ts says why): `company-copy.json`, 0600, in the
 * company's folder (`main`'s in the data folder). With `main` in memory (no
 * data folder) nothing is kept.
 */
import fs from 'fs';
import {
  companyCopy,
  Place,
  PlaceMemory,
  setPlaceMemory,
} from '../agent-tools/companyCopy';
import { runInCompany } from '../agent-tools/companyContext';
import { serialized } from '../agent-tools/invoke';
import { besideCompanyFile } from './agentKeyMemory';
import { newAskingNote } from './askingNote';
import { newWithdrawnNote } from './withdrawnNote';
import { companies } from './companies';

export const PLACE_FILE = 'company-copy.json';

const memory: PlaceMemory = {
  read(id) {
    const file = besideCompanyFile(id, PLACE_FILE);
    if (!file) return undefined;
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        return { was: 'nothing' };
      throw error;
    }
    const p = JSON.parse(text) as Partial<Record<string, unknown>> | null;
    if (p?.was === 'books') return { was: 'books' };
    if (
      p?.was === 'copy' &&
      typeof p.id === 'string' &&
      typeof p.name === 'string' &&
      Array.isArray(p.ownKeys) &&
      p.ownKeys.every((k): k is string => typeof k === 'string')
    )
      return { was: 'copy', id: p.id, name: p.name, ownKeys: p.ownKeys };
    throw new Error(`${PLACE_FILE} says neither the books nor a copy`);
  },
  write(id, place) {
    const file = besideCompanyFile(id, PLACE_FILE);
    if (!file) return;
    const tmp = `${file}.tmp`;
    const at = new Date().toISOString();
    fs.writeFileSync(tmp, `${JSON.stringify({ ...place, at })}\n`, {
      mode: 0o600,
    });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, file);
  },
};

/** The server keeps it; outside a server nothing is remembered. */
export function keepPlaceMemory(): void {
  setPlaceMemory(memory);
}

/** A company was just made here: what was here before is another one. */
export function newCompanyHere(id: string): void {
  const books: Place = { was: 'books' };
  memory.write(id, books);
  newAskingNote(id);
  newWithdrawnNote(id);
}

/** At the start: each open company's place is noted, and what waits is said. */
export async function noteCompanyPlaces(): Promise<void> {
  for (const company of companies()) {
    const fyo = company.fyo();
    if (!fyo) continue;
    const { mark, undecided } = await runInCompany(company, () =>
      serialized(() => companyCopy(fyo))
    );
    if (undecided)
      // eslint-disable-next-line no-console
      console.log(
        `[pacioli] ${company.id}: read only until the owner decides whether this company file is a copy (${undecided})`
      );
    else if (mark)
      // eslint-disable-next-line no-console
      console.log(
        `[pacioli] ${company.id}: this company file is marked as a copy ("${mark.name}"); it sends nothing`
      );
  }
}
